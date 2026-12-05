const {HttpsError} = require("firebase-functions/v2/https");

const {
  tipoDocumentoValido,
} = require("./documentos_mensajeros");

const {
  estadoVencimiento,
} = require("./vencimientos_mensajeros");

/**
 * Determina si se permite una nueva version documental.
 * @param {string} tipo Parametro tipo.
 * @param {?Object} anterior Parametro anterior.
 * @param {?string} fechaNueva Parametro fechaNueva.
 * @param {Date} [ahora] Parametro ahora.
 * @return {Object} Resultado de la operacion.
 */
function validarRenovacionDocumental(
    tipo,
    anterior,
    fechaNueva,
    ahora = new Date(),
) {
  if (!tipoDocumentoValido(tipo)) {
    throw new HttpsError(
        "invalid-argument",
        "Tipo de documento no autorizado.",
    );
  }

  const nuevaVigencia = estadoVencimiento(
      tipo,
      fechaNueva,
      ahora,
  );

  if (!nuevaVigencia.vigente) {
    throw new HttpsError(
        "invalid-argument",
        "El nuevo documento debe estar vigente.",
    );
  }

  if (anterior === null) {
    return {
      permitido: true,
      operacion: "primer_envio",
    };
  }

  if (!anterior ||
      anterior.tipo !== tipo ||
      anterior.estadoAlmacenamiento !== "almacenado") {
    throw new HttpsError(
        "data-loss",
        "Estado documental inconsistente.",
    );
  }

  const vigenciaAnterior = estadoVencimiento(
      tipo,
      anterior.fechaVencimiento,
      ahora,
  );

  switch (anterior.estado) {
    case "rechazado":
      return {
        permitido: true,
        operacion: "correccion",
      };

    case "pendiente":
      throw new HttpsError(
          "failed-precondition",
          "El documento esta pendiente de revision.",
      );

    case "aprobado":
      if (vigenciaAnterior.vigente) {
        throw new HttpsError(
            "failed-precondition",
            "El documento aprobado continua vigente.",
        );
      }

      return {
        permitido: true,
        operacion: "renovacion",
      };

    default:
      throw new HttpsError(
          "data-loss",
          "Estado de revision desconocido.",
      );
  }
}

module.exports = {
  validarRenovacionDocumental,
};
