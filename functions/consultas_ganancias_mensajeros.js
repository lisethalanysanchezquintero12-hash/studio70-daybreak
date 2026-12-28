"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {getApp} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {getFirestore} = require("firebase-admin/firestore");
const motorRetiros = require("./retiros_ganancias");

/**
 * Restringe la consulta al entorno local autorizado.
 */
function verificarEntorno() {
  if (
    getApp().options.projectId !== "demo-studio70-mejoras" ||
    process.env.GCLOUD_PROJECT !== "demo-studio70-mejoras" ||
    process.env.FUNCTIONS_EMULATOR !== "true" ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:15001" ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:15000"
  ) {
    throw new HttpsError(
        "failed-precondition",
        "Consulta no habilitada en este entorno.",
    );
  }
}

/**
 * Consulta las ganancias privadas del mensajero autenticado.
 * @param {object} request Solicitud callable.
 * @return {Promise<object>} Resumen de ganancias.
 */
async function consultarGananciasMensajero(request) {
  verificarEntorno();

  if (!request.auth) {
    throw new HttpsError(
        "unauthenticated",
        "Debes iniciar sesion.",
    );
  }

  const uid = request.auth.uid;
  const token = request.auth.token || {};
  const firebase = token.firebase || {};

  const datos = request.data === undefined ? {} : request.data;

  if (
    typeof uid !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(uid) ||
    firebase.sign_in_provider !== "password"
  ) {
    throw new HttpsError(
        "permission-denied",
        "Identidad operativa requerida.",
    );
  }

  if (
    datos === null ||
    typeof datos !== "object" ||
    Array.isArray(datos) ||
    Object.keys(datos).length !== 0
  ) {
    throw new HttpsError(
        "invalid-argument",
        "La consulta no admite parametros.",
    );
  }

  const auth = getAuth(getApp());
  const db = getFirestore(getApp());

  let identidad;

  try {
    identidad = await auth.getUser(uid);
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      throw new HttpsError(
          "permission-denied",
          "Identidad no autorizada.",
      );
    }

    throw new HttpsError(
        "unavailable",
        "No fue posible verificar la identidad.",
    );
  }

  if (
    identidad.disabled ||
    !identidad.providerData.some(
        (p) => p.providerId === "password",
    )
  ) {
    throw new HttpsError(
        "permission-denied",
        "Identidad no autorizada.",
    );
  }

  const perfilRef = db.collection("mensajeros").doc(uid);
  const gananciasRef = db.collection("ganancias_mensajeros").doc(uid);

  return db.runTransaction(async (tx) => {
    const perfil = await tx.get(perfilRef);

    if (!perfil.exists || perfil.data().activo !== true) {
      throw new HttpsError(
          "permission-denied",
          "Mensajero activo requerido.",
      );
    }

    const ganancias = await tx.get(gananciasRef);
    const registro = ganancias.exists ? ganancias.data() : {};
    const saldo = ganancias.exists ? registro.saldo : 0;

    if (!Number.isSafeInteger(saldo) || saldo < 0) {
      throw new HttpsError(
          "failed-precondition",
          "Saldo de ganancias inconsistente.",
      );
    }

    if (
      registro.moneda !== undefined &&
      registro.moneda !== "COP"
    ) {
      throw new HttpsError(
          "failed-precondition",
          "Moneda de ganancias inconsistente.",
      );
    }

    if (
      registro.mensajeroId !== undefined &&
      registro.mensajeroId !== uid
    ) {
      throw new HttpsError(
          "failed-precondition",
          "Titular de ganancias inconsistente.",
      );
    }

    // STUDIO70_RESUMEN_RETIROS_ANDROID_V1
    let resumen;

    try {
      resumen = motorRetiros.resumirGanancias({
        saldo,
        reservadoRetiros: registro.reservadoRetiros,
        moneda: "COP",
      });
    } catch (_) {
      throw new HttpsError(
          "failed-precondition",
          "Resumen de ganancias inconsistente.",
      );
    }

    return {
      exitoso: true,
      saldoGanancias: saldo,
      moneda: "COP",
      pagosBilleteraHabilitados:
        perfil.data().pagosBilleteraHabilitados === true,
      saldoDisponible: resumen.saldoDisponible,
      reservadoRetiros: resumen.reservadoRetiros,
      saldoTotal: resumen.saldoTotal,
      retiroMinimo: resumen.retiroMinimo,
      puedeRetirar: resumen.puedeRetirar,
    };
  });
}

module.exports = {
  consultarGananciasMensajero,
};
