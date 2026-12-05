const {
  initializeApp,
  applicationDefault,
  getApps,
} = require("firebase-admin/app");

const {getMessaging} = require("firebase-admin/messaging");
const {fidValido} = require("./identificadores_fcm");

const {HttpsError} = require("firebase-functions/v2/https");

const {
  CONFIGURACION,
  verificarFuncionesLocales,
} = require("./entorno_studio70");

const PROYECTO_FCM = CONFIGURACION.proyectoFcmPruebas;
const NOMBRE_APP = "studio70_fcm_servidor";

/**
 * Verifica que el envio real este autorizado.
 * @param {Object} db Base de datos operativa.
 * @return {boolean} Resultado de la validacion.
 */
function envioRealHabilitado(db) {
  if (process.env.STUDIO70_FCM_REAL !== "true") {
    return false;
  }

  try {
    verificarFuncionesLocales(db);
    return true;
  } catch (error) {
    if (error instanceof HttpsError &&
        error.code === "failed-precondition") {
      return false;
    }

    throw error;
  }
}

/**
 * Obtiene la instancia exclusiva de mensajeria FCM.
 * @param {Object} db Base de datos operativa.
 * @return {Object} Instancia de mensajeria.
 */
function obtenerMensajeria(db) {
  if (!envioRealHabilitado(db)) {
    throw new Error("Envio FCM real no autorizado.");
  }

  const existente = getApps().find(
      (app) => app.name === NOMBRE_APP,
  );

  const app = existente || initializeApp({
    credential: applicationDefault(),
    projectId: PROYECTO_FCM,
  }, NOMBRE_APP);

  if (app.options.projectId !== PROYECTO_FCM) {
    throw new Error("Proyecto FCM incorrecto.");
  }

  return getMessaging(app);
}

/**
 * Envia una notificacion de nuevo servicio.
 * @param {Object} db Base de datos operativa.
 * @param {string} fid Identificador del dispositivo.
 * @param {string} servicioId Identificador del servicio.
 * @return {Promise<string>} Identificador del mensaje.
 */
async function enviarNuevoServicio(db, fid, servicioId) {
  if (!fidValido(fid)) {
    throw new Error("Identificador FCM invalido.");
  }

  if (typeof servicioId !== "string" ||
      !/^[A-Za-z0-9]{20}$/.test(servicioId)) {
    throw new Error("Identificador de servicio invalido.");
  }

  const mensajeria = obtenerMensajeria(db);

  return mensajeria.send({
    fid: fid,
    notification: {
      title: "STUDIO 70 - Nuevo servicio",
      body: "Tienes un nuevo domicilio disponible. Ingresa a la app.",
    },
    data: {
      tipo: "nuevo_servicio",
      servicioId: servicioId,
    },
    android: {
      priority: "high",
      ttl: 60000,
      notification: {
        channelId: "studio70_nuevos_servicios_v1",
        sound: "default",
        tag: servicioId,
      },
    },
  });
}

module.exports = {
  envioRealHabilitado,
  enviarNuevoServicio,
};
