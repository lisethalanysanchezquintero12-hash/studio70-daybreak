"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  verificarEntornoDocumentalOperativo,
} = require("./entorno_studio70");

const {
  verificarEntorno,
  referenciaVersion,
} = require("./reservas_documentales");

const {
  obtenerBucketPrivado,
} = require("./almacenamiento_documental");

const {
  leerControlRenovacion,
  exigirPropietarioReserva,
} = require("./bloqueo_renovacion_documental");

const {
  inspeccionarArchivoReservado,
} = require("./inspeccion_reserva_documental");

const {
  evaluarAntiguedadReserva,
} = require("./antiguedad_reserva_documental");

/**
 * Inspecciona una reserva sin liberarla.
 * @param {Object} app Parametro app.
 * @param {Object} db Parametro db.
 * @param {Object} identificadores Parametro identificadores.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function diagnosticarReservaDocumental(
    app,
    db,
    identificadores,
) {
  verificarEntorno(db);
  verificarEntornoDocumentalOperativo(app, db);
  obtenerBucketPrivado(app);

  if (!identificadores ||
      typeof identificadores !== "object" ||
      Array.isArray(identificadores)) {
    throw new HttpsError(
        "invalid-argument",
        "Identificadores no validos.",
    );
  }

  const ids = {...identificadores};
  const ref = referenciaVersion(db, ids);

  /**
   * Consulta la reserva y comprueba su control.
   * @return {Promise<Object>} Resultado de la operacion.
   */
  async function consultarReserva() {
    return db.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref);

      if (!snapshot.exists) {
        throw new HttpsError(
            "not-found",
            "La reserva documental no existe.",
        );
      }

      const registro = snapshot.data();

      const campos = [
        "mensajeroId",
        "tipo",
        "versionId",
        "formato",
        "rutaPrivada",
      ];

      for (const campo of campos) {
        if (registro[campo] !== ids[campo]) {
          throw new HttpsError(
              "data-loss",
              "Identidad documental inconsistente.",
          );
        }
      }

      const antiguedad =
        evaluarAntiguedadReserva(registro);

      if (!antiguedad.antiguedadSuficiente) {
        throw new HttpsError(
            "failed-precondition",
            "La reserva todavia es reciente.",
        );
      }

      const control = await leerControlRenovacion(
          tx,
          db,
          registro,
      );

      exigirPropietarioReserva(control, registro);

      return {
        registro,
        updateTime: snapshot.updateTime,
      };
    });
  }

  const inicial = await consultarReserva();

  const inspeccion = await inspeccionarArchivoReservado(
      app,
      inicial.registro,
  );

  const final = await consultarReserva();

  if (!inicial.updateTime.isEqual(final.updateTime)) {
    throw new HttpsError(
        "aborted",
        "La reserva cambio durante la inspeccion.",
    );
  }

  return {
    mensajeroId: inicial.registro.mensajeroId,
    tipo: inicial.registro.tipo,
    versionId: inicial.registro.versionId,
    resultado: inspeccion.resultado,
    generacionStorage: inspeccion.generacionStorage,
    estadoAlmacenamiento: "reservado",
    permiteLiberacionAutomatica: false,
  };
}

module.exports = {
  diagnosticarReservaDocumental,
};
