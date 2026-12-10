"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {FieldPath} = require("firebase-admin/firestore");
const sharp = require("sharp");

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const {
  uidValido,
} = require("./registros_documentales");

const {
  verificarEntornoDocumental,
  recuperarDocumentoRegistrado,
} = require("./coordinador_documental");

const {
  resumirVersion,
} = require("./validacion_version_documental");

const {
  consumirLecturaDocumental,
} = require("./limites_lectura_documental");

const {
  TAMANO_MAXIMO,
} = require("./documentos_mensajeros");

const ESTADOS_ACTIVOS = [
  "asignado",
  "recogido",
  "en_camino",
];

/**
 * Autoriza la consulta de un servicio propio.
 * @param {Object} db Firestore.
 * @param {string} uid Cliente autenticado.
 * @param {string} servicioId Servicio solicitado.
 * @return {Promise<Object>} Asignacion autorizada.
 */
async function obtenerAsignacion(db, uid, servicioId) {
  const snap = await db.collection("solicitudes")
      .doc(servicioId).get();

  const datos = snap.data();

  if (!snap.exists || datos.usuarioId !== uid ||
      !ESTADOS_ACTIVOS.includes(datos.estado) ||
      !uidValido(datos.mensajeroId) ||
      datos.mensajeroId === ADMIN_UID) {
    throw new HttpsError(
        "permission-denied",
        "Identificacion no disponible para este servicio.",
    );
  }

  return datos;
}

/**
 * Normaliza una placa sin divulgar otros datos.
 * @param {*} valor Placa almacenada.
 * @return {string|null} Placa valida.
 */
function normalizarPlaca(valor) {
  if (typeof valor !== "string") {
    return null;
  }

  const placa = valor.trim().toUpperCase();

  return /^[A-Z]{3}[0-9]{2}[A-Z0-9]$/.test(placa) ?
    placa : null;
}

/**
 * Consulta exclusivamente la identidad del mensajero asignado.
 * @param {Object} app Firebase.
 * @param {Object} db Firestore.
 * @param {Object} request Solicitud autenticada.
 * @return {Promise<Object>} Identidad limitada.
 */
async function consultarIdentidadRastreo(app, db, request) {
  verificarEntornoDocumental(app, db);

  const uid = request.auth?.uid;

  if (!uidValido(uid)) {
    throw new HttpsError(
        "unauthenticated",
        "Debes iniciar sesion.",
    );
  }

  const datos = request.data;

  if (!datos || typeof datos !== "object" ||
      Array.isArray(datos) ||
      Object.keys(datos).length !== 1 ||
      typeof datos.servicioId !== "string" ||
      !/^[a-zA-Z0-9]{20}$/.test(datos.servicioId)) {
    throw new HttpsError(
        "invalid-argument",
        "Codigo de servicio no valido.",
    );
  }

  const servicioId = datos.servicioId;
  const asignacion = await obtenerAsignacion(
      db, uid, servicioId,
  );

  const mensajeroId = asignacion.mensajeroId;

  await consumirLecturaDocumental(
      db, uid, "foto_perfil",
  );

  const perfil = await db.collection("mensajeros")
      .doc(mensajeroId).get();

  if (!perfil.exists ||
      perfil.data().rol !== "mensajero" ||
      perfil.data().activo !== true) {
    throw new HttpsError(
        "permission-denied",
        "Mensajero no disponible.",
    );
  }

  const p = perfil.data();

  const nombre = typeof p.nombre === "string" ?
    p.nombre.trim().slice(0, 100) : "";

  if (!nombre) {
    throw new HttpsError(
        "failed-precondition",
        "Identidad del mensajero no disponible.",
    );
  }

  const tipos = ["moto", "carro", "bicicleta", "a_pie"];

  const tipoVehiculo = tipos.includes(p.tipoVehiculo) ?
    p.tipoVehiculo : null;

  let placa = normalizarPlaca(p.placa);

  if (!placa && tipoVehiculo !== "bicicleta" &&
      tipoVehiculo !== "a_pie") {
    const privado = await db
        .collection("datos_privados_mensajeros")
        .doc(mensajeroId).get();

    if (privado.exists &&
        privado.data().mensajeroId === mensajeroId &&
        privado.data().esquemaVersion === 1) {
      placa = normalizarPlaca(privado.data().placa);
    }
  }

  let fotoBase64 = null;

  const consulta = db
      .collection("documentacion_mensajeros")
      .doc(mensajeroId)
      .collection("documentos")
      .doc("foto_perfil")
      .collection("versiones")
      .where("estadoAlmacenamiento", "==", "almacenado")
      .orderBy("fechaAlmacenamiento", "desc")
      .orderBy(FieldPath.documentId(), "desc")
      .limit(1);

  const resultado = await consulta.get();

  if (!resultado.empty) {
    const snapshot = resultado.docs[0];
    const registro = snapshot.data();

    const resumen = resumirVersion(
        snapshot, mensajeroId, "foto_perfil", new Date(),
    );

    if (resumen.estado === "aprobado" &&
        resumen.vigente === true &&
        registro.revisadoPor === ADMIN_UID &&
        ["image/jpeg", "image/png"].includes(resumen.formato)) {
      const recuperado = await recuperarDocumentoRegistrado(
          app, db, {
            mensajeroId,
            tipo: "foto_perfil",
            versionId: snapshot.id,
            formato: registro.formato,
            rutaPrivada: registro.rutaPrivada,
          },
      );

      if (!Buffer.isBuffer(recuperado.contenido) ||
          recuperado.contenido.length < 1 ||
          recuperado.contenido.length > TAMANO_MAXIMO ||
          recuperado.contenido.length !== resumen.tamano ||
          recuperado.versionId !== snapshot.id ||
          recuperado.tipo !== "foto_perfil" ||
          recuperado.formato !== resumen.formato) {
        throw new HttpsError(
            "data-loss",
            "Fotografia no valida.",
        );
      }

      const imagen = await sharp(
          recuperado.contenido,
          {limitInputPixels: 16000000},
      )
          .rotate()
          .resize(128, 128, {fit: "cover"})
          .jpeg({quality: 80})
          .toBuffer();

      const actual = await consulta.get();

      if (actual.empty ||
          actual.docs[0].id !== snapshot.id ||
          !actual.docs[0].updateTime.isEqual(snapshot.updateTime)) {
        throw new HttpsError(
            "aborted",
            "La fotografia ha cambiado.",
        );
      }

      fotoBase64 = imagen.toString("base64");
    }
  }

  const perfilActual = await perfil.ref.get();

  if (!perfilActual.exists ||
      !perfilActual.updateTime.isEqual(perfil.updateTime)) {
    throw new HttpsError(
        "aborted",
        "El perfil ha cambiado. Intenta nuevamente.",
    );
  }

  const final = await obtenerAsignacion(
      db, uid, servicioId,
  );

  if (final.mensajeroId !== mensajeroId) {
    throw new HttpsError(
        "aborted",
        "La asignacion ha cambiado.",
    );
  }

  return {
    correcto: true,
    nombre,
    placa,
    tipoVehiculo,
    fotoBase64,
  };
}

module.exports = {
  consultarIdentidadRastreo,
};
