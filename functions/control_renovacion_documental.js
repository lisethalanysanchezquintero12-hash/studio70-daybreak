"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  verificarFirestoreOperativo,
} = require("./entorno_studio70");

const {
  tipoDocumentoValido,
} = require("./documentos_mensajeros");

/**
 * Obtiene la referencia de control de renovacion documental.
 * @param {Object} db Instancia de Firestore.
 * @param {string} mensajeroId Identificador del mensajero.
 * @param {string} tipo Tipo de documento.
 * @return {Object} Referencia documental autorizada.
 */
function referenciaControlRenovacion(db, mensajeroId, tipo) {
  verificarFirestoreOperativo(db);

  if (typeof mensajeroId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(mensajeroId) ||
      !tipoDocumentoValido(tipo)) {
    throw new HttpsError(
        "invalid-argument",
        "Identidad documental no valida.",
    );
  }

  return db
      .collection("documentacion_mensajeros")
      .doc(mensajeroId)
      .collection("documentos")
      .doc(tipo);
}

module.exports = {
  referenciaControlRenovacion,
};
