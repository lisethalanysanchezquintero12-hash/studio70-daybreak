"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const {
  uidValido,
  versionValida,
} = require("./registros_documentales");

const {
  tipoDocumentoValido,
} = require("./documentos_mensajeros");

const DECISIONES_DOCUMENTALES = Object.freeze({
  APROBAR: "aprobar",
  RECHAZAR: "rechazar",
});

const LONGITUD_MINIMA_MOTIVO = 5;
const LONGITUD_MAXIMA_MOTIVO = 300;

/**
 * Valida los datos de una decision documental.
 * @param {Object} datos Parametro datos.
 * @return {Object} Resultado de la operacion.
 */
function validarSolicitudRevision(datos) {
  const campos = [
    "mensajeroId",
    "tipo",
    "versionId",
    "decision",
    "motivoRechazo",
  ];

  if (!datos ||
      typeof datos !== "object" ||
      Array.isArray(datos) ||
      Object.keys(datos).length !== campos.length ||
      !campos.every(
          (campo) => Object.hasOwn(datos, campo),
      )) {
    throw new HttpsError(
        "invalid-argument",
        "Solicitud de revision no valida.",
    );
  }

  if (!uidValido(datos.mensajeroId) ||
      datos.mensajeroId === ADMIN_UID ||
      !tipoDocumentoValido(datos.tipo) ||
      !versionValida(datos.versionId)) {
    throw new HttpsError(
        "invalid-argument",
        "Identificadores documentales no validos.",
    );
  }

  if (!Object.values(DECISIONES_DOCUMENTALES)
      .includes(datos.decision)) {
    throw new HttpsError(
        "invalid-argument",
        "Decision documental no valida.",
    );
  }

  let motivoRechazo = null;

  if (datos.decision ===
      DECISIONES_DOCUMENTALES.APROBAR) {
    if (datos.motivoRechazo !== null) {
      throw new HttpsError(
          "invalid-argument",
          "Una aprobacion no requiere motivo de rechazo.",
      );
    }
  } else {
    if (typeof datos.motivoRechazo !== "string" ||
        datos.motivoRechazo.length >
          LONGITUD_MAXIMA_MOTIVO ||
        // eslint-disable-next-line no-control-regex -- Bloqueo C0.
        /[\u0000-\u001f\u007f-\u009f]/u.test(
            datos.motivoRechazo,
        )) {
      throw new HttpsError(
          "invalid-argument",
          "Motivo de rechazo no valido.",
      );
    }

    motivoRechazo = datos.motivoRechazo.trim();

    if (motivoRechazo.length <
        LONGITUD_MINIMA_MOTIVO ||
        motivoRechazo.length >
        LONGITUD_MAXIMA_MOTIVO) {
      throw new HttpsError(
          "invalid-argument",
          "El motivo debe contener entre 5 y 300 caracteres.",
      );
    }
  }

  return {
    mensajeroId: datos.mensajeroId,
    tipo: datos.tipo,
    versionId: datos.versionId,
    decision: datos.decision,
    motivoRechazo,
  };
}

module.exports = {
  DECISIONES_DOCUMENTALES,
  LONGITUD_MINIMA_MOTIVO,
  LONGITUD_MAXIMA_MOTIVO,
  validarSolicitudRevision,
};
