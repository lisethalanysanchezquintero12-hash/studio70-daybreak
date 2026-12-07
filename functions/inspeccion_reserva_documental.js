"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  obtenerBucketPrivado,
  verificarMetadata,
  leerDocumentoPrivado,
} = require("./almacenamiento_documental");

const {
  validarReserva,
} = require("./reservas_documentales");

const {
  evaluarAntiguedadReserva,
} = require("./antiguedad_reserva_documental");

const {
  validarVencimiento,
} = require("./vencimientos_mensajeros");

const {
  TIPOS_DOCUMENTOS,
} = require("./documentos_mensajeros");

/**
 * Inspecciona la integridad del archivo reservado.
 * @param {Object} app Parametro app.
 * @param {Object} registro Parametro registro.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function inspeccionarArchivoReservado(app, registro) {
  const bucket = obtenerBucketPrivado(app);

  const antiguedad = evaluarAntiguedadReserva(registro);

  if (!antiguedad.antiguedadSuficiente) {
    throw new HttpsError(
        "failed-precondition",
        "La reserva todavia es reciente.",
    );
  }

  if (registro.generacionStorage !== null ||
      registro.fechaAlmacenamiento !== null ||
      registro.fechaFallo !== null) {
    throw new HttpsError(
        "data-loss",
        "Estado de reserva inconsistente.",
    );
  }

  const preliminar = {...registro};

  delete preliminar.generacionStorage;

  validarReserva(preliminar);

  const vencimiento = validarVencimiento(
      registro.tipo,
      registro.fechaVencimiento,
  );

  if (vencimiento !== registro.fechaVencimiento ||
      registro.requiereVencimiento !==
        TIPOS_DOCUMENTOS[registro.tipo].vence) {
    throw new HttpsError(
        "data-loss",
        "Vencimiento documental inconsistente.",
    );
  }

  const archivo = bucket.file(registro.rutaPrivada);

  let metadata;

  try {
    [metadata] = await archivo.getMetadata();
  } catch (error) {
    if (error && error.code === 404) {
      return {
        versionId: registro.versionId,
        resultado: "ausente",
        generacionStorage: null,
      };
    }

    throw new HttpsError(
        "unavailable",
        "No fue posible comprobar el almacenamiento.",
    );
  }

  verificarMetadata(metadata, preliminar, bucket.name);

  const almacenado = {
    ...preliminar,
    generacionStorage: metadata.generation,
  };

  let contenido;

  try {
    contenido = await leerDocumentoPrivado(
        app,
        almacenado,
    );

    return {
      versionId: registro.versionId,
      resultado: "verificado",
      generacionStorage: metadata.generation,
    };
  } finally {
    if (Buffer.isBuffer(contenido)) {
      contenido.fill(0);
    }
  }
}

module.exports = {
  inspeccionarArchivoReservado,
};
