"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const motor = require("./evidencias_servicios");
const combos = require("./combos_servicios_v2");
const {verificarFuncionesOperativas} = require("./entorno_studio70");

/**
 * Protege el flujo de evidencias del servicio.
 * @param {*} db Instancia de Firestore.
 * @return {void} Comprueba el entorno operativo.
 */
function verificarEntorno(db) {
  verificarFuncionesOperativas(db);
}

/**
 * Protege el flujo de evidencias del servicio.
 * @param {*} snap Documento de evidencia.
 * @param {string} servicioId Identificador del servicio.
 * @param {string} mensajeroId UID del mensajero.
 * @param {string} tipo Tipo de fotografia.
 * @return {Object} Registro de evidencia validado.
 */
function validarRegistro(
    snap,
    servicioId,
    mensajeroId,
    tipo,
) {
  if (!snap.exists) {
    throw new HttpsError(
        "failed-precondition",
        tipo === "recogida" ?
          "Debes tomar la fotografia de recogida." :
          "Debes tomar la fotografia de entrega.",
    );
  }

  const registro = snap.data();

  if (
    registro.version !== 1 ||
    registro.servicioId !== servicioId ||
    registro.mensajeroId !== mensajeroId ||
    registro.tipo !== tipo ||
    registro.estado !== "almacenada" ||
    registro.contentType !== "image/jpeg" ||
    typeof registro.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(registro.sha256) ||
    typeof registro.sha256Original !== "string" ||
    !/^[a-f0-9]{64}$/.test(registro.sha256Original) ||
    typeof registro.generacion !== "string" ||
    !/^[0-9]+$/.test(registro.generacion) ||
    !Number.isSafeInteger(registro.tamano) ||
    registro.tamano <= 0 ||
    registro.tamano > motor.MAX_RESULTADO ||
    !Number.isSafeInteger(registro.ancho) ||
    !Number.isSafeInteger(registro.alto) ||
    registro.ancho <= 0 ||
    registro.alto <= 0 ||
    registro.ancho > motor.MAX_LADO ||
    registro.alto > motor.MAX_LADO ||
    typeof registro.fechaAlmacenamiento?.toMillis !==
      "function"
  ) {
    throw new HttpsError(
        "failed-precondition",
        "La evidencia fotografica no esta confirmada.",
    );
  }

  const rutaEsperada = motor.rutaPrivada(
      servicioId,
      tipo,
      registro.sha256,
  );

  if (registro.rutaPrivada !== rutaEsperada) {
    throw new HttpsError(
        "data-loss",
        "Ruta fotografica inconsistente.",
    );
  }

  return registro;
}

/**
 * Protege el flujo de evidencias del servicio.
 * @param {Object} datos Datos del combo y transaccion.
 * @return {Promise<Array<Object>>} Evidencias validadas.
 */
async function exigirEvidenciasCombo({db, transaction, servicioId, solicitud}) {
  combos.exigirDemo(solicitud, db);
  combos.validarProgreso(solicitud);
  if (
    solicitud.entregasCompletadas !==
      solicitud.cantidadEntregas ||
      solicitud.estado !== "entregado") {
    throw new HttpsError("failed-precondition",
        "El combo no ha completado todas las entregas.");
  }
  const tipos = ["recogida", ...Array.from({length: solicitud.cantidadEntregas},
      (_, i) => "entrega_" + (i + 1))];
  const fotos = db.collection("evidencias_servicios").doc(servicioId)
      .collection("fotografias");
  const snaps = await Promise.all(
      tipos.map((tipo) => transaction.get(fotos.doc(tipo))),
  );
  const registros = snaps.map((snap, i) => validarRegistro(
      snap, servicioId, solicitud.mensajeroId, tipos[i]));
  for (let i = 0; i < registros.length; i++) {
    for (let j = 0; j < i; j++) {
      try {
        motor.validarNoReutilizada(registros[i], registros[j]);
      } catch {
        throw new HttpsError("failed-precondition",
            "Las fotografias del combo deben ser diferentes.");
      }
    }
    if (i > 0 && registros[i].fechaAlmacenamiento.toMillis() <
        registros[i - 1].fechaAlmacenamiento.toMillis()) {
      throw new HttpsError("data-loss", "Orden fotografico inconsistente.");
    }
  }
  return registros;
}

/**
 * Protege el flujo de evidencias del servicio.
 * @param {Object} datos Datos del servicio y su estado.
 * @return {Promise<void>} Verifica las evidencias requeridas.
 */
async function exigirEvidencias({
  db,
  transaction,
  servicioId,
  solicitud,
  nuevoEstado,
}) {
  // Compatibilidad con servicios anteriores.
  if (solicitud.versionEvidencias === undefined) {
    return;
  }

  verificarEntorno(db);

  if (solicitud.versionEvidencias !== 1) {
    throw new HttpsError(
        "failed-precondition",
        "Version de evidencias no compatible.",
    );
  }

  if (nuevoEstado === "cancelado") return;

  if (solicitud.modalidad === "combo") {
    combos.exigirDemo(solicitud, db);
    combos.validarProgreso(solicitud);
    if (nuevoEstado === "entregado") {
      throw new HttpsError("failed-precondition",
          "Un combo solo puede finalizar mediante completarEntregaCombo.");
    }
    if (nuevoEstado !== "recogido" && nuevoEstado !== "en_camino") {
      throw new HttpsError(
          "failed-precondition",
          "Estado no permitido para el combo.",
      );
    }
  }

  if (![
    "recogido",
    "en_camino",
    "entregado",
  ].includes(nuevoEstado)) {
    throw new HttpsError(
        "failed-precondition",
        "Estado fotografico no compatible.",
    );
  }

  motor.validarServicioId(servicioId);

  const mensajeroId = solicitud.mensajeroId;

  if (
    typeof mensajeroId !== "string" ||
    mensajeroId.length === 0 ||
    mensajeroId.length > 128 ||
    mensajeroId.includes("/")
  ) {
    throw new HttpsError(
        "failed-precondition",
        "Mensajero de evidencia incorrecto.",
    );
  }

  const fotos = db
      .collection("evidencias_servicios")
      .doc(servicioId)
      .collection("fotografias");

  const recogidaSnap = await transaction.get(
      fotos.doc("recogida"),
  );

  const recogida = validarRegistro(
      recogidaSnap,
      servicioId,
      mensajeroId,
      "recogida",
  );

  if (nuevoEstado !== "entregado") {
    return;
  }

  const entregaSnap = await transaction.get(
      fotos.doc("entrega"),
  );

  const entrega = validarRegistro(
      entregaSnap,
      servicioId,
      mensajeroId,
      "entrega",
  );

  try {
    motor.validarNoReutilizada(
        entrega,
        recogida,
    );
  } catch {
    throw new HttpsError(
        "failed-precondition",
        "Las fotografias deben ser diferentes.",
    );
  }

  if (
    entrega.fechaAlmacenamiento.toMillis() <
    recogida.fechaAlmacenamiento.toMillis()
  ) {
    throw new HttpsError(
        "data-loss",
        "Orden fotografico inconsistente.",
    );
  }
}

module.exports = {
  exigirEvidencias,
  exigirEvidenciasCombo,
};
