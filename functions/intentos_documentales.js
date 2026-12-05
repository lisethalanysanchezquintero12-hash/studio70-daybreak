"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  FieldValue,
} = require("firebase-admin/firestore");

const {
  uidValido,
} = require("./registros_documentales");

const {
  verificarEntorno,
} = require("./reservas_documentales");

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const LIMITES_INTENTOS = Object.freeze({
  USUARIO_MINUTO: 5,
  USUARIO_DIA: 40,
  GLOBAL_MINUTO: 30,
  GLOBAL_DIA: 1000,
});

/**
 * Calcula los periodos de contabilizacion.
 * @param {number} [ahora] Parametro ahora.
 * @return {Object} Resultado de la operacion.
 */
function obtenerPeriodos(ahora = Date.now()) {
  if (!Number.isSafeInteger(ahora) ||
      ahora < 0 ||
      ahora > 253402300799999) {
    throw new HttpsError(
        "internal",
        "Tiempo del servidor no valido.",
    );
  }

  const fechaColombia = new Date(
      ahora - 5 * 60 * 60 * 1000,
  );

  return {
    dia: fechaColombia.toISOString().slice(0, 10),
    minuto: Math.floor(ahora / 60000),
  };
}

/**
 * Lee y valida el contador del periodo.
 * @param {Object} snapshot Parametro snapshot.
 * @param {string} propietario Parametro propietario.
 * @param {string} periodo Parametro periodo.
 * @param {number} limite Parametro limite.
 * @return {number} Resultado de la operacion.
 */
function leerContador(
    snapshot,
    propietario,
    periodo,
    limite,
) {
  if (!snapshot.exists) {
    return 0;
  }

  const datos = snapshot.data();

  if (!datos ||
      datos.propietario !== propietario ||
      datos.periodo !== periodo ||
      !Number.isSafeInteger(datos.total) ||
      datos.total < 0 ||
      datos.total > limite) {
    throw new HttpsError(
        "data-loss",
        "Contador de intentos no valido.",
    );
  }

  return datos.total;
}

/**
 * Contabiliza un intento documental.
 * @param {Object} db Parametro db.
 * @param {string} uid Parametro uid.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function consumirIntentoDocumental(db, uid) {
  verificarEntorno(db);

  if (!uidValido(uid) || uid === ADMIN_UID) {
    throw new HttpsError(
        "invalid-argument",
        "Identificador documental no valido.",
    );
  }

  // El tiempo se obtiene exclusivamente del servidor.
  const {dia, minuto} = obtenerPeriodos();

  const minutoId = String(minuto);

  const globalRef = db
      .collection("intentos_documentales_global")
      .doc("control");

  const usuarioRef = db
      .collection("intentos_documentales_usuarios")
      .doc(uid);

  const controles = [
    {
      ref: globalRef.collection("dias").doc(dia),
      propietario: "global",
      periodo: dia,
      limite: LIMITES_INTENTOS.GLOBAL_DIA,
      mensaje: "Limite documental diario del sistema alcanzado.",
    },
    {
      ref: globalRef.collection("minutos").doc(minutoId),
      propietario: "global",
      periodo: minutoId,
      limite: LIMITES_INTENTOS.GLOBAL_MINUTO,
      mensaje: "Sistema ocupado. Intenta nuevamente en un momento.",
    },
    {
      ref: usuarioRef.collection("dias").doc(dia),
      propietario: uid,
      periodo: dia,
      limite: LIMITES_INTENTOS.USUARIO_DIA,
      mensaje: "Alcanzaste tu limite diario de intentos.",
    },
    {
      ref: usuarioRef.collection("minutos").doc(minutoId),
      propietario: uid,
      periodo: minutoId,
      limite: LIMITES_INTENTOS.USUARIO_MINUTO,
      mensaje: "Espera un momento antes de enviar otro documento.",
    },
  ];

  return db.runTransaction(async (tx) => {
    // Todas las lecturas se realizan antes de escribir.
    const snapshots = await tx.getAll(
        ...controles.map((control) => control.ref),
    );

    const totales = controles.map(
        (control, indice) => leerContador(
            snapshots[indice],
            control.propietario,
            control.periodo,
            control.limite,
        ),
    );

    for (let i = 0; i < controles.length; i++) {
      if (totales[i] >= controles[i].limite) {
        throw new HttpsError(
            "resource-exhausted",
            controles[i].mensaje,
        );
      }
    }

    // Evitar consumir un periodo anterior si la
    // transaccion se retrasa o debe reintentarse.
    const periodoActual = obtenerPeriodos();

    if (periodoActual.dia !== dia ||
        periodoActual.minuto !== minuto) {
      throw new HttpsError(
          "aborted",
          "El periodo cambio. Intenta nuevamente.",
      );
    }

    for (let i = 0; i < controles.length; i++) {
      const control = controles[i];

      tx.set(control.ref, {
        propietario: control.propietario,
        periodo: control.periodo,
        total: totales[i] + 1,
        ultimaActualizacion: FieldValue.serverTimestamp(),
      });
    }

    return {
      autorizado: true,
      dia: dia,
      minuto: minuto,
      intentosDiariosRestantes:
        LIMITES_INTENTOS.USUARIO_DIA - totales[2] - 1,
      intentosMinutoRestantes:
        LIMITES_INTENTOS.USUARIO_MINUTO - totales[3] - 1,
    };
  });
}

module.exports = {
  LIMITES_INTENTOS,
  obtenerPeriodos,
  consumirIntentoDocumental,
};
