"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {Timestamp} = require("firebase-admin/firestore");

const ANTIGUEDAD_MINIMA_MS = 15 * 60 * 1000;

/**
 * Evalua la antiguedad de una reserva.
 * @param {Object} registro Parametro registro.
 * @param {Date} [ahora] Parametro ahora.
 * @return {Object} Resultado de la operacion.
 */
function evaluarAntiguedadReserva(registro, ahora = new Date()) {
  if (!(ahora instanceof Date) ||
      !Number.isFinite(ahora.getTime())) {
    throw new HttpsError(
        "invalid-argument",
        "Fecha de evaluacion no valida.",
    );
  }

  if (!registro ||
      registro.estadoAlmacenamiento !== "reservado") {
    throw new HttpsError(
        "failed-precondition",
        "El documento no tiene una reserva pendiente.",
    );
  }

  if (!(registro.fechaReserva instanceof Timestamp)) {
    throw new HttpsError(
        "data-loss",
        "Fecha de reserva no valida.",
    );
  }

  const antiguedadMs =
    ahora.getTime() - registro.fechaReserva.toMillis();

  if (!Number.isFinite(antiguedadMs) ||
      antiguedadMs < 0) {
    throw new HttpsError(
        "data-loss",
        "Antiguedad documental inconsistente.",
    );
  }

  return {
    antiguedadMs,
    antiguedadMinimaMs: ANTIGUEDAD_MINIMA_MS,
    antiguedadSuficiente:
      antiguedadMs >= ANTIGUEDAD_MINIMA_MS,
  };
}

module.exports = {
  ANTIGUEDAD_MINIMA_MS,
  evaluarAntiguedadReserva,
};
