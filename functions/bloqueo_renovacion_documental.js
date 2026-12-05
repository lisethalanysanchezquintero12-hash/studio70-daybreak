"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  FieldValue,
} = require("firebase-admin/firestore");

const {
  referenciaControlRenovacion,
} = require("./control_renovacion_documental");

/**
 * Comprueba el identificador de version.
 * @param {string} versionId Parametro versionId.
 * @return {boolean} Resultado de la operacion.
 */
function versionValida(versionId) {
  return typeof versionId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
        .test(versionId);
}

/**
 * Exige una identidad documental valida.
 * @param {Object} registro Parametro registro.
 */
function validarIdentidad(registro) {
  if (!registro || !versionValida(registro.versionId)) {
    throw new HttpsError(
        "invalid-argument",
        "Version documental no valida.",
    );
  }
}

/**
 * Lee y valida el control de renovacion.
 * @param {Object} tx Parametro tx.
 * @param {Object} db Parametro db.
 * @param {Object} registro Parametro registro.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function leerControlRenovacion(tx, db, registro) {
  validarIdentidad(registro);

  const ref = referenciaControlRenovacion(
      db,
      registro.mensajeroId,
      registro.tipo,
  );

  const snapshot = await tx.get(ref);

  if (!snapshot.exists) {
    return {
      ref,
      versionActiva: null,
    };
  }

  const datos = snapshot.data();

  if (datos.esquema !== 1 ||
      datos.mensajeroId !== registro.mensajeroId ||
      datos.tipo !== registro.tipo ||
      (datos.versionActiva !== null &&
       !versionValida(datos.versionActiva))) {
    throw new HttpsError(
        "data-loss",
        "Control documental inconsistente.",
    );
  }

  return {
    ref,
    versionActiva: datos.versionActiva,
  };
}

/**
 * Exige que no exista una reserva activa.
 * @param {Object} control Parametro control.
 */
function exigirControlLibre(control) {
  if (control.versionActiva !== null) {
    throw new HttpsError(
        "failed-precondition",
        "Existe una carga documental en proceso.",
    );
  }
}

/**
 * Comprueba la titularidad de la reserva.
 * @param {Object} control Parametro control.
 * @param {Object} registro Parametro registro.
 */
function exigirPropietarioReserva(control, registro) {
  validarIdentidad(registro);

  if (control.versionActiva !== registro.versionId) {
    throw new HttpsError(
        "failed-precondition",
        "La version no posee la reserva activa.",
    );
  }
}

/**
 * Registra la ocupacion del control en la transaccion.
 * @param {Object} tx Parametro tx.
 * @param {Object} control Parametro control.
 * @param {Object} registro Parametro registro.
 */
function ocuparControl(tx, control, registro) {
  validarIdentidad(registro);
  exigirControlLibre(control);

  tx.set(control.ref, {
    esquema: 1,
    mensajeroId: registro.mensajeroId,
    tipo: registro.tipo,
    versionActiva: registro.versionId,
    fechaActualizacion: FieldValue.serverTimestamp(),
  });
}

/**
 * Libera el control en la transaccion.
 * @param {Object} tx Parametro tx.
 * @param {Object} control Parametro control.
 * @param {Object} registro Parametro registro.
 */
function liberarControl(tx, control, registro) {
  exigirPropietarioReserva(control, registro);

  tx.update(control.ref, {
    versionActiva: null,
    fechaActualizacion: FieldValue.serverTimestamp(),
  });
}

module.exports = {
  leerControlRenovacion,
  exigirControlLibre,
  exigirPropietarioReserva,
  ocuparControl,
  liberarControl,
};
