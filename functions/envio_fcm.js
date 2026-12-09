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
  verificarFuncionesOperativas,
} = require("./entorno_studio70");

const NOMBRE_APP = "studio70_fcm_servidor";

/**
 * Verifica que el envio real este autorizado.
 * @param {Object} db Base de datos operativa.
 * @return {boolean} Resultado de la validacion.
 */
function envioRealHabilitado(db) {
  try {
    if (db.projectId === CONFIGURACION.proyectoLocal) {
      if (process.env.STUDIO70_FCM_REAL !== "true" ||
          process.env.STUDIO70_FCM_PRODUCCION === "true") {
        return false;
      }

      verificarFuncionesLocales(db);
      return true;
    }

    if (db.projectId !== CONFIGURACION.proyectoProduccion ||
        process.env.STUDIO70_FCM_PRODUCCION !== "true" ||
        process.env.STUDIO70_FCM_REAL === "true") {
      return false;
    }

    verificarFuncionesOperativas(db);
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
 * Obtiene el proyecto FCM autorizado para el entorno.
 * @param {Object} db Base de datos operativa.
 * @return {string} Proyecto autorizado.
 */
function proyectoFcmAutorizado(db) {
  if (!envioRealHabilitado(db)) {
    throw new HttpsError(
        "failed-precondition",
        "Envio FCM no autorizado.",
    );
  }

  return db.projectId === CONFIGURACION.proyectoLocal ?
    CONFIGURACION.proyectoFcmPruebas :
    CONFIGURACION.proyectoProduccion;
}

/**
 * Obtiene la instancia exclusiva de mensajeria FCM.
 * @param {Object} db Base de datos operativa.
 * @return {Object} Instancia de mensajeria.
 */
function obtenerMensajeria(db) {
  const proyecto = proyectoFcmAutorizado(db);
  const nombre = `${NOMBRE_APP}_${proyecto}`;

  const existente = getApps().find(
      (app) => app.name === nombre,
  );

  const app = existente || initializeApp({
    credential: applicationDefault(),
    projectId: proyecto,
  }, nombre);

  if (app.options.projectId !== proyecto) {
    throw new HttpsError(
        "failed-precondition",
        "Proyecto FCM no autorizado.",
    );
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
  proyectoFcmAutorizado,
  envioRealHabilitado,
  enviarNuevoServicio,
};
