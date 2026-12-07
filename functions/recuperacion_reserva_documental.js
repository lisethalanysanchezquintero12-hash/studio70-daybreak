"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  verificarEntornoDocumentalOperativo,
} = require("./entorno_studio70");

const {
  FieldValue,
} = require("firebase-admin/firestore");

const {
  verificarEntorno,
  referenciaVersion,
} = require("./reservas_documentales");

const {
  obtenerBucketPrivado,
  generacionValida,
} = require("./almacenamiento_documental");

const {
  leerControlRenovacion,
  exigirPropietarioReserva,
  liberarControl,
} = require("./bloqueo_renovacion_documental");

const {
  evaluarAntiguedadReserva,
} = require("./antiguedad_reserva_documental");

const {
  inspeccionarArchivoReservado,
} = require("./inspeccion_reserva_documental");

/**
 * Recupera una reserva con archivo verificado.
 * @param {Object} app Parametro app.
 * @param {Object} db Parametro db.
 * @param {Object} identificadores Parametro identificadores.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function recuperarReservaDocumental(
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
   * Exige una identidad documental valida.
   * @param {Object} registro Parametro registro.
   */
  function validarIdentidad(registro) {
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
  }

  /**
   * Exige antiguedad suficiente de la reserva.
   * @param {Object} registro Parametro registro.
   */
  function validarAntiguedad(registro) {
    const resultado =
      evaluarAntiguedadReserva(registro);

    if (!resultado.antiguedadSuficiente) {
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

        validarIdentidad(registro);
        validarAntiguedad(registro);

        const control = await leerControlRenovacion(
            tx,
            db,
            registro,
        );

        exigirPropietarioReserva(
            control,
            registro,
        );

        return {
          registro,
          updateTime: snapshot.updateTime,
        };
      },
  );

  const inspeccion =
    await inspeccionarArchivoReservado(
        app,
        inicial.registro,
    );

  if (inspeccion.resultado === "ausente") {
    throw new HttpsError(
        "failed-precondition",
        "Archivo ausente. Se conserva la reserva.",
    );
  }

  if (inspeccion.resultado !== "verificado" ||
      inspeccion.versionId !==
        inicial.registro.versionId ||
      !generacionValida(
          inspeccion.generacionStorage,
      )) {
    throw new HttpsError(
        "data-loss",
        "Resultado de inspeccion no valido.",
    );
  }

  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);

    if (!snapshot.exists) {
      throw new HttpsError(
          "not-found",
          "La reserva documental no existe.",
      );
    }

    if (!inicial.updateTime.isEqual(
        snapshot.updateTime,
    )) {
      throw new HttpsError(
          "aborted",
          "La reserva cambio durante la recuperacion.",
      );
    }

    const registro = snapshot.data();

    validarIdentidad(registro);
    validarAntiguedad(registro);

    if (registro.estado !== "pendiente" ||
        registro.generacionStorage !== null ||
        registro.fechaAlmacenamiento !== null ||
        registro.fechaFallo !== null) {
      throw new HttpsError(
          "data-loss",
          "Estado documental inconsistente.",
      );
    }

    const control = await leerControlRenovacion(
        tx,
        db,
        registro,
    );

    exigirPropietarioReserva(
        control,
        registro,
    );

    liberarControl(
        tx,
        control,
        registro,
    );

    tx.update(ref, {
      estadoAlmacenamiento: "almacenado",
      generacionStorage:
        inspeccion.generacionStorage,
      fechaAlmacenamiento:
        FieldValue.serverTimestamp(),
    });
  });

  return {
    correcto: true,
    mensajeroId: inicial.registro.mensajeroId,
    tipo: inicial.registro.tipo,
    versionId: inicial.registro.versionId,
    estadoAlmacenamiento: "almacenado",
    recuperado: true,
  };
}

module.exports = {
  recuperarReservaDocumental,
};
