"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  resumirVersion,
} = require("./consulta_documental");

const {
  DECISIONES_DOCUMENTALES,
  validarSolicitudRevision,
} = require("./revision_documental");

/**
 * Valida el estado previo a una decision documental.
 * @param {Object} snapshot Parametro snapshot.
 * @param {Object} solicitud Parametro solicitud.
 * @param {Date} [ahora] Parametro ahora.
 * @return {Object} Resultado de la operacion.
 */
function validarEstadoRevision(
    snapshot,
    solicitud,
    ahora = new Date(),
) {
  const datos = validarSolicitudRevision(solicitud);

  if (!snapshot || !snapshot.exists) {
    throw new HttpsError(
        "not-found",
        "La version documental no existe.",
    );
  }

  const registro = snapshot.data();

  if (!registro ||
      snapshot.id !== datos.versionId ||
      registro.versionId !== datos.versionId ||
      registro.mensajeroId !== datos.mensajeroId ||
      registro.tipo !== datos.tipo) {
    throw new HttpsError(
        "data-loss",
        "La identidad documental no coincide.",
    );
  }

  if (registro.estadoAlmacenamiento !== "almacenado") {
    throw new HttpsError(
        "failed-precondition",
        "El almacenamiento documental no esta confirmado.",
    );
  }

  const resumen = resumirVersion(
      snapshot,
      datos.mensajeroId,
      datos.tipo,
      ahora,
  );

  if (registro.estado !== "pendiente") {
    throw new HttpsError(
        "failed-precondition",
        "El documento ya no esta pendiente de revision.",
    );
  }

  if (registro.revisadoPor !== null ||
      registro.fechaRevision !== null ||
      registro.motivoRechazo !== null) {
    throw new HttpsError(
        "data-loss",
        "El registro contiene una revision inconsistente.",
    );
  }

  if (datos.decision ===
      DECISIONES_DOCUMENTALES.APROBAR &&
      resumen.requiereVencimiento &&
      resumen.vigente !== true) {
    throw new HttpsError(
        "failed-precondition",
        "No se puede aprobar un documento vencido.",
    );
  }

  return {
    mensajeroId: datos.mensajeroId,
    tipo: datos.tipo,
    versionId: datos.versionId,
    estadoAnterior: "pendiente",
    estadoNuevo:
        datos.decision === DECISIONES_DOCUMENTALES.APROBAR ?
          "aprobado" :
          "rechazado",
    motivoRechazo: datos.motivoRechazo,
  };
}

module.exports = {
  validarEstadoRevision,
};
