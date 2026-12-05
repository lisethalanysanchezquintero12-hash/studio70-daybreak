"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {FieldPath} = require("firebase-admin/firestore");

const {
  ADMIN_UID,
  ACCIONES_DOCUMENTALES,
  validarIdentidadDocumental,
  autorizarAccionDocumental,
} = require("./autorizacion_documental");

const {
  verificarEntornoDocumental,
  recuperarDocumentoRegistrado,
} = require("./coordinador_documental");

const {
  TAMANO_MAXIMO,
} = require("./documentos_mensajeros");

const {
  resumirVersion,
} = require("./validacion_version_documental");

const {
  consumirLecturaDocumental,
} = require("./limites_lectura_documental");

const TIPO = "foto_perfil";

/**
 * Recupera exclusivamente la foto propia del mensajero.
 * @param {Object} app Aplicacion Firebase.
 * @param {Object} db Firestore.
 * @param {Object} solicitud Solicitud autenticada.
 * @return {Promise<Object>} Fotografia verificada.
 */
async function procesarFotoPerfilMensajero(
    app,
    db,
    solicitud,
) {
  verificarEntornoDocumental(app, db);

  const autenticacion = solicitud?.auth;

  const uid = validarIdentidadDocumental(
      autenticacion,
  );

  if (uid === ADMIN_UID) {
    throw new HttpsError(
        "permission-denied",
        "Funcion reservada al mensajero.",
    );
  }

  const datos = solicitud.data;

  if (!datos ||
      typeof datos !== "object" ||
      Array.isArray(datos) ||
      Object.keys(datos).length !== 0) {
    throw new HttpsError(
        "invalid-argument",
        "La solicitud no admite parametros.",
    );
  }

  await autorizarAccionDocumental(
      db,
      autenticacion,
      uid,
      ACCIONES_DOCUMENTALES.CONSULTAR,
  );

  await consumirLecturaDocumental(
      db,
      uid,
      TIPO,
  );

  const consulta = db
      .collection("documentacion_mensajeros")
      .doc(uid)
      .collection("documentos")
      .doc(TIPO)
      .collection("versiones")
      .where("estadoAlmacenamiento", "==", "almacenado")
      .orderBy("fechaAlmacenamiento", "desc")
      .orderBy(FieldPath.documentId(), "desc")
      .limit(1);

  const resultado = await consulta.get();

  if (resultado.empty) {
    return {
      correcto: true,
      existe: false,
      tipo: TIPO,
    };
  }

  const snapshot = resultado.docs[0];
  const registro = snapshot.data();

  const resumen = resumirVersion(
      snapshot,
      uid,
      TIPO,
      new Date(),
  );

  if (!["image/jpeg", "image/png"]
      .includes(resumen.formato)) {
    throw new HttpsError(
        "failed-precondition",
        "Formato de fotografia no permitido.",
    );
  }

  const recuperado = await recuperarDocumentoRegistrado(
      app,
      db,
      {
        mensajeroId: uid,
        tipo: TIPO,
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
      recuperado.tipo !== TIPO ||
      recuperado.formato !== resumen.formato) {
    throw new HttpsError(
        "data-loss",
        "Contenido de fotografia no valido.",
    );
  }

  await autorizarAccionDocumental(
      db,
      autenticacion,
      uid,
      ACCIONES_DOCUMENTALES.CONSULTAR,
  );

  const actual = await consulta.get();

  if (actual.empty ||
      actual.docs[0].id !== snapshot.id ||
      !actual.docs[0].updateTime.isEqual(
          snapshot.updateTime,
      )) {
    throw new HttpsError(
        "aborted",
        "La fotografia ha cambiado. Intenta nuevamente.",
    );
  }

  return {
    correcto: true,
    existe: true,
    tipo: TIPO,
    mensajeroId: uid,
    versionId: snapshot.id,
    formato: resumen.formato,
    tamano: resumen.tamano,
    estado: resumen.estado,
    contenidoBase64:
        recuperado.contenido.toString("base64"),
  };
}

module.exports = {
  procesarFotoPerfilMensajero,
};
