"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const ENTORNOS = Object.freeze({
  LOCAL: "local",
  PRODUCCION: "produccion",
});

const CONFIGURACION = Object.freeze({
  proyectoLocal: "demo-studio70-restauracion",
  proyectoProduccion: "studio-70-d91e3",
  proyectoFcmPruebas: "studio-70-fcm-pruebas",
  firestoreLocal: "127.0.0.1:8281",
  authLocal: "127.0.0.1:9199",
  storageLocal: "127.0.0.1:9198",
  storageLocalHttp: "http://127.0.0.1:9198",
  bucketLocal: "demo-studio70-restauracion.appspot.com",
  bucketProduccion: "studio-70-d91e3.firebasestorage.app",
});

/**
 * Rechaza operaciones en entornos no autorizados.
 */
function rechazarEntorno() {
  throw new HttpsError(
      "failed-precondition",
      "Entorno operativo no autorizado.",
  );
}

/**
 * Identifica el entorno operativo sin habilitarlo.
 * @param {Object} db Instancia Firestore.
 * @return {string} Entorno identificado.
 */
function identificarEntorno(db) {
  if (!db) {
    rechazarEntorno();
  }

  if (db.projectId === CONFIGURACION.proyectoLocal) {
    return ENTORNOS.LOCAL;
  }

  if (db.projectId === CONFIGURACION.proyectoProduccion) {
    return ENTORNOS.PRODUCCION;
  }

  rechazarEntorno();
}

/**
 * Autoriza exclusivamente Firestore local.
 * @param {Object} db Instancia Firestore.
 * @return {string} Entorno autorizado.
 */
function verificarFirestoreLocal(db) {
  const entorno = identificarEntorno(db);

  if (entorno !== ENTORNOS.LOCAL ||
      process.env.FIRESTORE_EMULATOR_HOST !==
        CONFIGURACION.firestoreLocal) {
    rechazarEntorno();
  }

  return entorno;
}

/**
 * Autoriza exclusivamente Cloud Functions locales.
 * @param {Object} db Instancia Firestore.
 * @return {string} Entorno autorizado.
 */
function verificarFuncionesLocales(db) {
  const entorno = verificarFirestoreLocal(db);

  if (process.env.FUNCTIONS_EMULATOR !== "true") {
    rechazarEntorno();
  }

  return entorno;
}

/**
 * Autoriza exclusivamente el bucket documental local.
 * @param {Object} app Aplicacion Firebase Admin.
 * @return {string} Bucket autorizado.
 */
function verificarStorageLocal(app) {
  if (!app ||
      !app.options ||
      app.options.projectId !== CONFIGURACION.proyectoLocal ||
      process.env.STORAGE_EMULATOR_HOST !==
        CONFIGURACION.storageLocalHttp ||
      process.env.FIREBASE_STORAGE_EMULATOR_HOST !==
        CONFIGURACION.storageLocal) {
    rechazarEntorno();
  }

  return CONFIGURACION.bucketLocal;
}

/**
 * Comprueba la habilitacion explicita de produccion.
 */
function verificarHabilitacionProduccion() {
  if (process.env.STUDIO70_PRODUCCION_HABILITADA !== "true") {
    rechazarEntorno();
  }

  const variablesEmuladores = [
    "FIRESTORE_EMULATOR_HOST",
    "FIREBASE_AUTH_EMULATOR_HOST",
    "STORAGE_EMULATOR_HOST",
    "FIREBASE_STORAGE_EMULATOR_HOST",
    "FUNCTIONS_EMULATOR",
    "FIREBASE_EMULATOR_HUB",
    "PUBSUB_EMULATOR_HOST",
    "DATABASE_EMULATOR_HOST",
    "FIREBASE_DATABASE_EMULATOR_HOST",
    "FIREBASE_DEBUG_MODE",
    "FIREBASE_DEBUG_FEATURES",
  ];

  for (const nombre of variablesEmuladores) {
    if (Object.hasOwn(process.env, nombre)) {
      rechazarEntorno();
    }
  }

  if (process.env.STUDIO70_FCM_REAL === "true") {
    rechazarEntorno();
  }

  const proyectos = [
    process.env.GCLOUD_PROJECT,
    process.env.GOOGLE_CLOUD_PROJECT,
  ];

  if (!proyectos.some(
      (proyecto) => proyecto === CONFIGURACION.proyectoProduccion,
  )) {
    rechazarEntorno();
  }

  for (const proyecto of proyectos) {
    if (proyecto !== undefined &&
        proyecto !== CONFIGURACION.proyectoProduccion) {
      rechazarEntorno();
    }
  }
}

/**
 * Autoriza Firestore segun el entorno operativo.
 * @param {Object} db Instancia Firestore.
 * @return {string} Entorno autorizado.
 */
function verificarFirestoreOperativo(db) {
  const entorno = identificarEntorno(db);

  if (entorno === ENTORNOS.LOCAL) {
    return verificarFirestoreLocal(db);
  }

  verificarHabilitacionProduccion();

  return ENTORNOS.PRODUCCION;
}

/**
 * Autoriza Functions segun el entorno operativo.
 * @param {Object} db Instancia Firestore.
 * @return {string} Entorno autorizado.
 */
function verificarFuncionesOperativas(db) {
  const entorno = identificarEntorno(db);

  if (entorno === ENTORNOS.LOCAL) {
    return verificarFuncionesLocales(db);
  }

  verificarHabilitacionProduccion();

  if (!process.env.K_SERVICE ||
      !process.env.K_REVISION) {
    rechazarEntorno();
  }

  return ENTORNOS.PRODUCCION;
}

/**
 * Selecciona el bucket documental autorizado.
 * @param {Object} app Aplicacion Firebase Admin.
 * @return {string} Bucket autorizado.
 */
function verificarStorageOperativo(app) {
  if (!app || !app.options) {
    rechazarEntorno();
  }

  if (app.options.projectId === CONFIGURACION.proyectoLocal) {
    return verificarStorageLocal(app);
  }

  if (app.options.projectId !== CONFIGURACION.proyectoProduccion) {
    rechazarEntorno();
  }

  verificarHabilitacionProduccion();

  if (app.options.storageBucket !== CONFIGURACION.bucketProduccion) {
    rechazarEntorno();
  }

  return CONFIGURACION.bucketProduccion;
}

/**
 * Comprueba Firestore y Storage como un unico entorno.
 * @param {Object} app Aplicacion Firebase Admin.
 * @param {Object} db Instancia Firestore.
 * @return {Object} Entorno y bucket autorizados.
 */
function verificarEntornoDocumentalOperativo(app, db) {
  const entorno = identificarEntorno(db);

  if (!app ||
      !app.options ||
      app.options.projectId !== db.projectId) {
    rechazarEntorno();
  }

  verificarFirestoreOperativo(db);

  const bucket = verificarStorageOperativo(app);

  const bucketEsperado = entorno === ENTORNOS.LOCAL ?
    CONFIGURACION.bucketLocal :
    CONFIGURACION.bucketProduccion;

  if (bucket !== bucketEsperado) {
    rechazarEntorno();
  }

  return Object.freeze({
    entorno,
    bucket,
  });
}


/**
 * Comprueba Authentication y Firestore en un entorno autorizado.
 * @param {Object} app Aplicacion Firebase Admin.
 * @param {Object} db Instancia Firestore.
 * @return {string} Entorno autorizado.
 */
function verificarAuthOperativo(app, db) {
  const entorno = verificarFuncionesOperativas(db);

  if (!app ||
      !app.options ||
      app.options.projectId !== db.projectId) {
    rechazarEntorno();
  }

  if (entorno === ENTORNOS.LOCAL &&
      process.env.FIREBASE_AUTH_EMULATOR_HOST !==
        CONFIGURACION.authLocal) {
    rechazarEntorno();
  }

  return entorno;
}

module.exports = {
  ENTORNOS,
  CONFIGURACION,
  identificarEntorno,
  verificarFirestoreLocal,
  verificarFuncionesLocales,
  verificarStorageLocal,
  verificarFirestoreOperativo,
  verificarFuncionesOperativas,
  verificarStorageOperativo,
  verificarEntornoDocumentalOperativo,
  verificarAuthOperativo,
};
