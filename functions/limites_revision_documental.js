"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  FieldValue,
} = require("firebase-admin/firestore");

const {
  verificarEntorno,
} = require("./reservas_documentales");

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const {
  obtenerPeriodos,
} = require("./intentos_documentales");

const LIMITES_REVISION = Object.freeze({
  minuto: 10,
  dia: 300,
});

/**
 * Lee y valida el contador del periodo.
 * @param {Object} snapshot Parametro snapshot.
 * @param {string} periodo Parametro periodo.
 * @param {number} limite Parametro limite.
 * @return {number} Resultado de la operacion.
 */
function leerContador(
    snapshot,
    periodo,
    limite,
) {
  if (!snapshot.exists) {
    return 0;
  }

  const datos = snapshot.data();

  if (!datos ||
      datos.propietario !== ADMIN_UID ||
      datos.operacion !== "revision" ||
      datos.periodo !== periodo ||
      !Number.isSafeInteger(datos.total) ||
      datos.total < 0 ||
      datos.total > limite) {
    throw new HttpsError(
        "data-loss",
        "Contador de revision documental no valido.",
    );
  }

  return datos.total;
}

/**
 * Contabiliza una revision documental.
 * @param {Object} db Parametro db.
 * @param {string} uid Parametro uid.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function consumirRevisionDocumental(
    db,
    uid,
) {
  verificarEntorno(db);

  if (uid !== ADMIN_UID) {
    throw new HttpsError(
        "permission-denied",
        "Revision reservada al administrador.",
    );
  }

  const {dia, minuto} = obtenerPeriodos();

  const minutoId = String(minuto);

  const referencia = db
      .collection("limites_revision_documental")
      .doc(uid);

  const controles = [
    {
      ref: referencia.collection("dias").doc(dia),
      periodo: dia,
      limite: LIMITES_REVISION.dia,
      mensaje:
          "Limite diario de revisiones alcanzado.",
    },
    {
      ref: referencia.collection("minutos").doc(minutoId),
      periodo: minutoId,
      limite: LIMITES_REVISION.minuto,
      mensaje:
          "Demasiadas revisiones. Espera un momento.",
    },
  ];

  return db.runTransaction(async (tx) => {
    const snapshots = await tx.getAll(
        ...controles.map((control) => control.ref),
    );

    const totales = controles.map(
        (control, indice) => leerContador(
            snapshots[indice],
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
        propietario: uid,
        operacion: "revision",
        periodo: control.periodo,
        total: totales[i] + 1,
        ultimaActualizacion:
            FieldValue.serverTimestamp(),
      });
    }

    return {
      autorizado: true,
      dia: dia,
      minuto: minuto,
      revisionesDiariasRestantes:
          LIMITES_REVISION.dia - totales[0] - 1,
      revisionesMinutoRestantes:
          LIMITES_REVISION.minuto - totales[1] - 1,
    };
  });
}

module.exports = {
  LIMITES_REVISION,
  consumirRevisionDocumental,
};
