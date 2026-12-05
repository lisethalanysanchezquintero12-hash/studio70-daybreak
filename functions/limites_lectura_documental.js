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

const {
  obtenerPeriodos,
} = require("./intentos_documentales");

const LIMITES_LECTURA = Object.freeze({
  consulta_datos_privados: Object.freeze({
    minuto: 30,
    dia: 1000,
  }),
  modificacion_datos_privados: Object.freeze({
    minuto: 10,
    dia: 300,
  }),
  consulta: Object.freeze({
    minuto: 30,
    dia: 1000,
  }),
  visualizacion: Object.freeze({
    minuto: 20,
    dia: 500,
  }),
  foto_perfil: Object.freeze({
    minuto: 30,
    dia: 1000,
  }),
});

const LIMITES_LECTURA_GLOBAL = Object.freeze({
  consulta_datos_privados: Object.freeze({
    minuto: 120,
    dia: 10000,
  }),
  modificacion_datos_privados: Object.freeze({
    minuto: 10,
    dia: 300,
  }),
  consulta: Object.freeze({
    minuto: 120,
    dia: 10000,
  }),
  visualizacion: Object.freeze({
    minuto: 20,
    dia: 500,
  }),
  foto_perfil: Object.freeze({
    minuto: 120,
    dia: 10000,
  }),
});

/**
 * Lee y valida el contador del periodo.
 * @param {Object} snapshot Parametro snapshot.
 * @param {string} uid Parametro uid.
 * @param {string} operacion Parametro operacion.
 * @param {string} periodo Parametro periodo.
 * @param {number} limite Parametro limite.
 * @return {number} Resultado de la operacion.
 */
function leerContador(
    snapshot,
    uid,
    operacion,
    periodo,
    limite,
) {
  if (!snapshot.exists) {
    return 0;
  }

  const datos = snapshot.data();

  if (!datos ||
      datos.propietario !== uid ||
      datos.operacion !== operacion ||
      datos.periodo !== periodo ||
      !Number.isSafeInteger(datos.total) ||
      datos.total < 0 ||
      datos.total > limite) {
    throw new HttpsError(
        "data-loss",
        "Contador de lectura documental no valido.",
    );
  }

  return datos.total;
}

/**
 * Contabiliza una operacion de lectura.
 * @param {Object} db Parametro db.
 * @param {string} uid Parametro uid.
 * @param {string} operacion Parametro operacion.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function consumirLecturaDocumental(
    db,
    uid,
    operacion,
) {
  verificarEntorno(db);

  if (!uidValido(uid)) {
    throw new HttpsError(
        "invalid-argument",
        "Identificador de usuario no valido.",
    );
  }

  if (typeof operacion !== "string" ||
      !Object.hasOwn(LIMITES_LECTURA, operacion)) {
    throw new HttpsError(
        "invalid-argument",
        "Operacion de lectura no valida.",
    );
  }

  if ((operacion === "visualizacion" ||
      operacion === "modificacion_datos_privados") &&
      uid !== ADMIN_UID) {
    throw new HttpsError(
        "permission-denied",
        "Visualizacion reservada al administrador.",
    );
  }

  const limites = LIMITES_LECTURA[operacion];

  const limitesGlobales =
      LIMITES_LECTURA_GLOBAL[operacion];

  const {dia, minuto} = obtenerPeriodos();

  const minutoId = String(minuto);

  const referencia = db
      .collection("limites_lectura_documental")
      .doc(uid)
      .collection("operaciones")
      .doc(operacion);

  const referenciaGlobal = db
      .collection("limites_lectura_documental_global")
      .doc(operacion);

  const controles = [
    {
      ref: referencia.collection("dias").doc(dia),
      propietario: uid,
      periodo: dia,
      limite: limites.dia,
      mensaje: "Limite diario de lectura alcanzado.",
    },
    {
      ref: referencia.collection("minutos").doc(minutoId),
      propietario: uid,
      periodo: minutoId,
      limite: limites.minuto,
      mensaje: "Demasiadas consultas. Espera un momento.",
    },
    {
      ref: referenciaGlobal.collection("dias").doc(dia),
      propietario: "global",
      periodo: dia,
      limite: limitesGlobales.dia,
      mensaje: "Limite diario de lectura del sistema alcanzado.",
    },
    {
      ref: referenciaGlobal.collection("minutos").doc(minutoId),
      propietario: "global",
      periodo: minutoId,
      limite: limitesGlobales.minuto,
      mensaje: "Sistema ocupado. Intenta mas tarde.",
    },
  ];

  return db.runTransaction(async (tx) => {
    const snapshots = await tx.getAll(
        ...controles.map((control) => control.ref),
    );

    const totales = controles.map(
        (control, indice) => leerContador(
            snapshots[indice],
            control.propietario,
            operacion,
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
        operacion: operacion,
        periodo: control.periodo,
        total: totales[i] + 1,
        ultimaActualizacion:
            FieldValue.serverTimestamp(),
      });
    }

    return {
      autorizado: true,
      operacion: operacion,
      dia: dia,
      minuto: minuto,
      lecturasDiariasRestantes:
          limites.dia - totales[0] - 1,
      lecturasMinutoRestantes:
          limites.minuto - totales[1] - 1,
    };
  });
}

module.exports = {
  LIMITES_LECTURA,
  LIMITES_LECTURA_GLOBAL,
  consumirLecturaDocumental,
};
