"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

/**
 * @return {void} Comprueba el entorno DEMO de Google.
 */
function validarEntornoGoogleDemo() {
  const proyecto = process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT;

  if (
    proyecto !== "demo-studio70-mejoras" ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:15001"
  ) {
    throw new HttpsError(
        "failed-precondition",
        "Google externo solo esta habilitado en DEMO autorizado.",
    );
  }
}

/**
 * @param {string} nombre Nombre de la variable de clave.
 * @return {Object} Cabecera autenticada para Google.
 */
function obtenerClave(nombre) {
  validarEntornoGoogleDemo();

  const clave = process.env[nombre];

  if (typeof clave !== "string" || !clave.trim()) {
    throw new HttpsError(
        "failed-precondition",
        "Credencial Google no configurada.",
    );
  }

  return {"X-Goog-Api-Key": clave.trim()};
}

/**
 * @return {Promise<Object>} Cabeceras para Google Places.
 */
async function obtenerCabecerasPlaces() {
  return obtenerClave("STUDIO70_GOOGLE_PLACES_API_KEY");
}

/**
 * @return {Promise<Object>} Cabeceras para Google Routes.
 */
async function obtenerCabecerasRoutes() {
  return obtenerClave("STUDIO70_GOOGLE_ROUTES_API_KEY");
}

module.exports = {
  obtenerCabecerasPlaces,
  obtenerCabecerasRoutes,
};
