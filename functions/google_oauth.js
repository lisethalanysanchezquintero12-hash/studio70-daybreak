const {GoogleAuth} = require("google-auth-library");

const PROYECTO_GOOGLE = "studio-70-d91e3";

const auth = new GoogleAuth({
  projectId: PROYECTO_GOOGLE,
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});

/**
 * Obtiene las cabeceras OAuth para Google Maps Platform.
 * @return {Promise<Object>} Cabeceras de autenticacion.
 */
async function obtenerCabecerasGoogle() {
  try {
    const cliente = await auth.getClient();
    cliente.quotaProjectId = PROYECTO_GOOGLE;

    const resultado = await cliente.getAccessToken();

    if (!resultado.token) {
      throw new Error("Token OAuth no disponible");
    }

    return {
      "Authorization": "Bearer " + resultado.token,
      "X-Goog-User-Project": PROYECTO_GOOGLE,
    };
  } catch {
    throw new Error("Autenticacion Google no disponible");
  }
}

module.exports = {obtenerCabecerasGoogle};
