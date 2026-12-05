"use strict";

const {createHmac} = require("node:crypto");
const {HttpsError} = require("firebase-functions/v2/https");

/**
 * Genera el indice HMAC de la cedula.
 * @param {string} numeroCedula Parametro numeroCedula.
 * @return {string} Resultado de la operacion.
 */
function generarIndiceCedula(numeroCedula) {
  if (
    typeof numeroCedula !== "string" ||
    !/^[1-9]\d{4,9}$/.test(numeroCedula)
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Numero de identificacion no valido.",
    );
  }

  const clave = process.env.CEDULA_HMAC_KEY;

  if (
    typeof clave !== "string" ||
    !/^[a-f0-9]{64}$/.test(clave)
  ) {
    throw new HttpsError(
        "failed-precondition",
        "Configuracion de seguridad no disponible.",
    );
  }

  const identificador = createHmac(
      "sha256",
      Buffer.from(clave, "hex"),
  )
      .update("studio70:cedula:v1:", "utf8")
      .update(numeroCedula, "utf8")
      .digest("hex");

  return "cedula_v1_" + identificador;
}

module.exports = {
  generarIndiceCedula,
};
