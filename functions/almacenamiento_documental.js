const {HttpsError} = require("firebase-functions/v2/https");
const {getStorage} = require("firebase-admin/storage");

const {
  prepararRegistroDocumento,
  construirRutaPrivada,
  calcularHuella,
} = require("./registros_documentales");

const {
  TAMANO_MAXIMO,
} = require("./documentos_mensajeros");

const {
  CONFIGURACION,
  verificarStorageOperativo,
} = require("./entorno_studio70");

const BUCKET_PRUEBAS = CONFIGURACION.bucketLocal;

/**
 * Obtiene exclusivamente el bucket operativo autorizado.
 * @param {Object} app Aplicacion Firebase Admin.
 * @return {Object} Bucket autorizado.
 */
function obtenerBucketPrivado(app) {
  const nombreBucket = verificarStorageOperativo(app);

  return getStorage(app).bucket(nombreBucket);
}

/**
 * Comprueba la generacion de un objeto almacenado.
 * @param {string} generacion Generacion.
 * @return {boolean} Resultado.
 */
function generacionValida(generacion) {
  return typeof generacion === "string" &&
    /^[1-9][0-9]{0,29}$/.test(generacion);
}

/**
 * Verifica los metadatos del archivo privado.
 * @param {Object} metadata Metadatos de Storage.
 * @param {Object} registro Registro documental.
 * @param {string} bucketEsperado Bucket autorizado.
 */
function verificarMetadata(
    metadata,
    registro,
    bucketEsperado = BUCKET_PRUEBAS,
) {
  if (bucketEsperado !== CONFIGURACION.bucketLocal &&
      bucketEsperado !== CONFIGURACION.bucketProduccion) {
    throw new HttpsError(
        "failed-precondition",
        "Bucket documental no autorizado.",
    );
  }

  if (!metadata ||
      metadata.name !== registro.rutaPrivada ||
      metadata.bucket !== bucketEsperado ||
      metadata.contentType !== registro.formato ||
      Number(metadata.size) !== registro.tamano ||
      !generacionValida(metadata.generation) ||
      metadata.cacheControl !== "private, no-store" ||
      Object.hasOwn(
          metadata.metadata || {},
          "firebaseStorageDownloadTokens",
      )) {
    throw new HttpsError(
        "data-loss",
        "Metadatos del archivo privado no validos.",
    );
  }

  if (registro.generacionStorage !== undefined &&
      metadata.generation !== registro.generacionStorage) {
    throw new HttpsError(
        "data-loss",
        "La generacion del archivo no coincide.",
    );
  }
}

/**
 * Comprueba la integridad del contenido.
 * @param {Buffer} contenido Archivo recuperado.
 * @param {Object} registro Registro documental.
 */
function verificarIntegridad(contenido, registro) {
  if (!Buffer.isBuffer(contenido) ||
      contenido.length !== registro.tamano ||
      contenido.length > TAMANO_MAXIMO ||
      calcularHuella(contenido) !== registro.sha256) {
    throw new HttpsError(
        "data-loss",
        "La integridad del archivo no coincide.",
    );
  }
}

/**
 * Guarda una nueva version documental privada.
 * @param {Object} app Aplicacion Firebase Admin.
 * @param {string} uid Mensajero.
 * @param {string} tipo Tipo documental.
 * @param {Buffer} contenido Archivo.
 * @param {?string} fechaVencimiento Vencimiento.
 * @return {Promise<Object>} Registro almacenado.
 */
async function guardarDocumentoPrivado(
    app,
    uid,
    tipo,
    contenido,
    fechaVencimiento,
) {
  const registro = prepararRegistroDocumento(
      uid,
      tipo,
      contenido,
      fechaVencimiento,
  );

  return guardarVersionPreparada(
      app,
      registro,
      contenido,
  );
}

/**
 * Guarda exactamente una version preparada por el servidor.
 * @param {Object} app Aplicacion Firebase Admin.
 * @param {Object} registro Registro preliminar.
 * @param {Buffer} contenido Archivo.
 * @return {Promise<Object>} Registro almacenado.
 */
async function guardarVersionPreparada(
    app,
    registro,
    contenido,
) {
  const bucket = obtenerBucketPrivado(app);

  if (!registro ||
      registro.generacionStorage !== undefined ||
      registro.estado !== "pendiente") {
    throw new HttpsError(
        "invalid-argument",
        "Registro preliminar no valido.",
    );
  }

  const comprobacion = prepararRegistroDocumento(
      registro.mensajeroId,
      registro.tipo,
      contenido,
      registro.fechaVencimiento,
  );

  const rutaEsperada = construirRutaPrivada(
      registro.mensajeroId,
      registro.tipo,
      registro.versionId,
      registro.formato,
  );

  if (registro.rutaPrivada !== rutaEsperada ||
      registro.formato !== comprobacion.formato ||
      registro.tamano !== comprobacion.tamano ||
      registro.sha256 !== comprobacion.sha256 ||
      registro.fechaVencimiento !==
        comprobacion.fechaVencimiento ||
      registro.requiereVencimiento !==
        comprobacion.requiereVencimiento) {
    throw new HttpsError(
        "data-loss",
        "El archivo no coincide con el registro preparado.",
    );
  }

  verificarIntegridad(contenido, registro);

  const archivo = bucket.file(registro.rutaPrivada);

  const [existe] = await archivo.exists();

  if (existe) {
    throw new HttpsError(
        "already-exists",
        "La ruta documental ya existe.",
    );
  }

  await archivo.save(contenido, {
    resumable: false,
    metadata: {
      contentType: registro.formato,
      cacheControl: "private, no-store",
    },
    preconditionOpts: {
      ifGenerationMatch: 0,
    },
  });

  const [metadata] = await archivo.getMetadata();

  verificarMetadata(metadata, registro, bucket.name);

  const registroAlmacenado = {
    ...registro,
    generacionStorage: metadata.generation,
  };

  const version = bucket.file(registro.rutaPrivada, {
    generation: registroAlmacenado.generacionStorage,
  });

  const [contenidoGuardado] = await version.download();

  verificarIntegridad(
      contenidoGuardado,
      registroAlmacenado,
  );

  return registroAlmacenado;
}

/**
 * Recupera una version documental privada.
 * @param {Object} app Aplicacion Firebase Admin.
 * @param {Object} registro Registro del servidor.
 * @return {Promise<Buffer>} Archivo verificado.
 */
async function leerDocumentoPrivado(app, registro) {
  const bucket = obtenerBucketPrivado(app);

  if (!registro ||
      !generacionValida(registro.generacionStorage) ||
      !Number.isInteger(registro.tamano) ||
      registro.tamano < 1 ||
      registro.tamano > TAMANO_MAXIMO ||
      typeof registro.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(registro.sha256)) {
    throw new HttpsError(
        "invalid-argument",
        "Registro documental no valido.",
    );
  }

  const rutaEsperada = construirRutaPrivada(
      registro.mensajeroId,
      registro.tipo,
      registro.versionId,
      registro.formato,
  );

  if (rutaEsperada !== registro.rutaPrivada) {
    throw new HttpsError(
        "invalid-argument",
        "Ruta documental no valida.",
    );
  }

  const archivo = bucket.file(rutaEsperada, {
    generation: registro.generacionStorage,
  });

  const [metadata] = await archivo.getMetadata();

  verificarMetadata(metadata, registro, bucket.name);

  const [contenido] = await archivo.download();

  verificarIntegridad(contenido, registro);

  return contenido;
}

module.exports = {
  obtenerBucketPrivado,
  generacionValida,
  verificarMetadata,
  verificarIntegridad,
  guardarDocumentoPrivado,
  guardarVersionPreparada,
  leerDocumentoPrivado,
};
