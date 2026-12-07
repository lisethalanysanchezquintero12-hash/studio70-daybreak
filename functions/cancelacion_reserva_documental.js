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
  evaluarAntiguedadReserva,
} = require("./antiguedad_reserva_documental");

const {
  inspeccionarArchivoReservado,
} = require("./inspeccion_reserva_documental");

/**
 * Prepara una cancelacion documental controlada.
 * No elimina archivos ni reutiliza versiones.
 * @param {Object} app Aplicacion Firebase.
 * @param {Object} db Firestore.
 * @param {Object} identificadores Identidad documental.
 * @return {Promise<Object>} Resultado.
 */
async function cancelarReservaAusente(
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
        "Identificadores documentales no validos.",
    );
  }

  const ids = {...identificadores};
  const ref = referenciaVersion(db, ids);

  /**
   * Valida la identidad y el estado de la reserva.
   * @param {Object} registro Registro documental.
   * @return {void}
   */
  function validarRegistro(registro) {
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

    if (registro.estadoAlmacenamiento !== "reservado" ||
        registro.estado !== "pendiente" ||
        registro.generacionStorage !== null ||
        registro.fechaAlmacenamiento !== null ||
        registro.fechaFallo !== null) {
      throw new HttpsError(
          "failed-precondition",
          "La reserva no puede cancelarse.",
      );
    }

    const antiguedad =
      evaluarAntiguedadReserva(registro);

    if (!antiguedad.antiguedadSuficiente) {
      throw new HttpsError(
          "failed-precondition",
          "La reserva todavia es reciente.",
      );
    }
  }

  const inicial = await db.runTransaction(
      async (tx) => {
        const snapshot = await tx.get(ref);

        if (!snapshot.exists) {
          throw new HttpsError(
              "not-found",
              "La reserva documental no existe.",
          );
        }

        const registro = snapshot.data();

        validarRegistro(registro);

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
      },
  );

  const inspeccion = await inspeccionarArchivoReservado(
      app,
      inicial.registro,
  );

  if (inspeccion.resultado !== "ausente" ||
      inspeccion.versionId !== ids.versionId ||
      inspeccion.generacionStorage !== null) {
    throw new HttpsError(
        "failed-precondition",
        "La reserva no presenta un archivo ausente.",
    );
  }

  // Una ausencia en Storage no garantiza que una
  // escritura anterior haya terminado definitivamente.
  // Conservar la reserva hasta disponer de un bloqueo
  // de almacenamiento verificado.

  throw new HttpsError(
      "failed-precondition",
      "Cancelacion deshabilitada por seguridad.",
  );
}


module.exports = {
  cancelarReservaAusente,
};
