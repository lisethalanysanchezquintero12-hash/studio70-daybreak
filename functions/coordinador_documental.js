const {HttpsError} = require("firebase-functions/v2/https");

const {
  verificarEntornoDocumentalOperativo,
} = require("./entorno_studio70");

const {
  validarDocumento,
} = require("./documentos_mensajeros");

const {
  validarVencimiento,
} = require("./vencimientos_mensajeros");

const {
  normalizarImagenDocumental,
} = require("./imagenes_documentales");

const {
  procesarPDFDocumental,
} = require("./procesamiento_pdf");

let procesamientoImagenActivo = false;

/**
 * Normaliza una imagen con control de concurrencia.
 * @param {string} tipo Parametro tipo.
 * @param {Buffer} archivo Parametro archivo.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function procesarImagenControlada(tipo, archivo) {
  if (procesamientoImagenActivo) {
    throw new HttpsError(
        "resource-exhausted",
        "Procesamiento ocupado. Intenta nuevamente.",
    );
  }

  procesamientoImagenActivo = true;

  try {
    return await normalizarImagenDocumental(
        tipo,
        archivo,
    );
  } finally {
    procesamientoImagenActivo = false;
  }
}


const {
  autorizarAccionDocumental,
  ACCIONES_DOCUMENTALES,
} = require("./autorizacion_documental");

const {
  consumirCuotaDocumental,
} = require("./cuotas_documentales");


const {
  prepararRegistroDocumento,
} = require("./registros_documentales");

const {
  obtenerBucketPrivado,
  guardarVersionPreparada,
  leerDocumentoPrivado,
} = require("./almacenamiento_documental");

const {
  verificarEntorno,
  referenciaVersion,
  reservarVersionDocumental,
  confirmarVersionDocumental,
} = require("./reservas_documentales");

/**
 * Comprueba el entorno de Firestore y Storage.
 * @param {Object} app Aplicacion Firebase Admin.
 * @param {Object} db Firestore.
 */
function verificarEntornoDocumental(app, db) {
  verificarEntorno(db);
  verificarEntornoDocumentalOperativo(app, db);
  obtenerBucketPrivado(app);
}

/**
 * Coordina la reserva y el almacenamiento documental.
 * @param {Object} app Aplicacion Firebase Admin.
 * @param {Object} db Firestore.
 * @param {string} uid Mensajero.
 * @param {string} tipo Tipo documental.
 * @param {Buffer} contenido Archivo.
 * @param {?string} fechaVencimiento Vencimiento.
 * @return {Promise<Object>} Resultado documental.
 */
async function registrarDocumentoPrivado(
    app,
    db,
    uid,
    tipo,
    contenido,
    fechaVencimiento,
) {
  verificarEntornoDocumental(app, db);

  if (!Buffer.isBuffer(contenido)) {
    throw new HttpsError(
        "invalid-argument",
        "Contenido documental no valido.",
    );
  }

  const archivo = Buffer.from(contenido);

  const registro = prepararRegistroDocumento(
      uid,
      tipo,
      archivo,
      fechaVencimiento,
  );

  // La reserva debe completarse antes de escribir en Storage.
  await reservarVersionDocumental(db, registro);

  let almacenado;

  try {
    almacenado = await guardarVersionPreparada(
        app,
        registro,
        archivo,
    );

    const verificado = await leerDocumentoPrivado(
        app,
        almacenado,
    );

    verificado.fill(0);
  } catch {
    // Conservar la reserva y su bloqueo.
    // Storage pudo completar la escritura aunque
    // la respuesta no llegara al servidor.
    throw new HttpsError(
        "unavailable",
        "La carga requiere recuperacion documental.",
    );
  } finally {
    archivo.fill(0);
  }

  // No marcar como fallido ni eliminar el archivo
  // si el resultado de la confirmacion es incierto.
  try {
    await confirmarVersionDocumental(db, almacenado);
  } catch {
    throw new HttpsError(
        "unavailable",
        "La confirmacion documental requiere recuperacion.",
    );
  }

  return {
    mensajeroId: almacenado.mensajeroId,
    tipo: almacenado.tipo,
    versionId: almacenado.versionId,
    formato: almacenado.formato,
    tamano: almacenado.tamano,
    fechaVencimiento: almacenado.fechaVencimiento,
    requiereVencimiento: almacenado.requiereVencimiento,
    estado: "pendiente",
    estadoAlmacenamiento: "almacenado",
  };
}

/**
 * Recupera una version confirmada desde el servidor.
 * @param {Object} app Aplicacion Firebase Admin.
 * @param {Object} db Firestore.
 * @param {Object} identificadores Identificadores documentales.
 * @return {Promise<Object>} Documento recuperado.
 */
async function recuperarDocumentoRegistrado(
    app,
    db,
    identificadores,
) {
  verificarEntornoDocumental(app, db);

  if (!identificadores ||
      typeof identificadores !== "object") {
    throw new HttpsError(
        "invalid-argument",
        "Identificadores documentales no validos.",
    );
  }

  const ref = referenciaVersion(
      db,
      identificadores,
  );

  const snapshot = await ref.get();

  if (!snapshot.exists) {
    throw new HttpsError(
        "not-found",
        "La version documental no existe.",
    );
  }

  const registro = snapshot.data();

  if (registro.estadoAlmacenamiento !== "almacenado") {
    throw new HttpsError(
        "failed-precondition",
        "El documento no tiene almacenamiento confirmado.",
    );
  }

  if (registro.mensajeroId !== identificadores.mensajeroId ||
      registro.tipo !== identificadores.tipo ||
      registro.versionId !== identificadores.versionId ||
      registro.formato !== identificadores.formato ||
      registro.rutaPrivada !== identificadores.rutaPrivada) {
    throw new HttpsError(
        "data-loss",
        "Los identificadores documentales no coinciden.",
    );
  }

  const contenido = await leerDocumentoPrivado(
      app,
      registro,
  );

  return {
    versionId: registro.versionId,
    tipo: registro.tipo,
    formato: registro.formato,
    tamano: registro.tamano,
    contenido,
  };
}

/**
 * Registra un documento con autorizacion y cuota.
 * @param {Object} app Aplicacion Firebase Admin.
 * @param {Object} db Firestore.
 * @param {Object} autenticacion Identidad autenticada.
 * @param {string} mensajeroId Propietario documental.
 * @param {string} tipo Tipo documental.
 * @param {Buffer} contenido Archivo.
 * @param {?string} fechaVencimiento Vencimiento.
 * @return {Promise<Object>} Resultado.
 */
async function registrarDocumentoAutorizado(
    app,
    db,
    autenticacion,
    mensajeroId,
    tipo,
    contenido,
    fechaVencimiento,
) {
  verificarEntornoDocumental(app, db);

  await autorizarAccionDocumental(
      db,
      autenticacion,
      mensajeroId,
      ACCIONES_DOCUMENTALES.SUBIR,
  );

  // Validar formato y tamano antes de copiar el archivo.
  const validacion = validarDocumento(
      tipo,
      contenido,
  );

  const vencimiento = validarVencimiento(
      tipo,
      fechaVencimiento,
  );

  const archivo = Buffer.from(contenido);

  let procesado;

  if (validacion.formato === "application/pdf") {
    procesado = await procesarPDFDocumental(
        tipo,
        archivo,
    );
  } else {
    procesado = await procesarImagenControlada(
        tipo,
        archivo,
    );
  }

  if (!procesado ||
      procesado.tipo !== tipo ||
      !Buffer.isBuffer(procesado.contenido) ||
      procesado.tamano !== procesado.contenido.length ||
      procesado.tamanoOriginal !== archivo.length) {
    throw new HttpsError(
        "internal",
        "Resultado de procesamiento no valido.",
    );
  }

  const formatoEsperado =
    validacion.formato === "application/pdf" ?
      "application/pdf" : "image/jpeg";

  const validacionFinal = validarDocumento(
      tipo,
      procesado.contenido,
  );

  if (procesado.formato !== formatoEsperado ||
      validacionFinal.formato !== formatoEsperado) {
    throw new HttpsError(
        "internal",
        "Formato procesado no valido.",
    );
  }

  // Comprobar nuevamente la autorizacion antes de escribir.
  await autorizarAccionDocumental(
      db,
      autenticacion,
      mensajeroId,
      ACCIONES_DOCUMENTALES.SUBIR,
  );

  // Contabilizar el mayor tamano.
  const bytesCuota = Math.max(
      archivo.length,
      procesado.contenido.length,
  );

  const cuota = await consumirCuotaDocumental(
      db,
      mensajeroId,
      tipo,
      bytesCuota,
  );

  // La cuota consumida no se devuelve automaticamente.
  // La huella SHA-256 se calcula sobre el archivo procesado.
  const resultado = await registrarDocumentoPrivado(
      app,
      db,
      mensajeroId,
      tipo,
      procesado.contenido,
      vencimiento,
  );

  return {
    ...resultado,
    cuota: cuota,
  };
}

/**
 * Recupera un documento previa autorizacion.
 * @param {Object} app Aplicacion Firebase Admin.
 * @param {Object} db Firestore.
 * @param {Object} autenticacion Identidad autenticada.
 * @param {Object} identificadores Identificadores documentales.
 * @return {Promise<Object>} Documento.
 */
async function recuperarDocumentoAutorizado(
    app,
    db,
    autenticacion,
    identificadores,
) {
  verificarEntornoDocumental(app, db);

  if (!identificadores ||
      typeof identificadores !== "object" ||
      Array.isArray(identificadores)) {
    throw new HttpsError(
        "invalid-argument",
        "Identificadores documentales no validos.",
    );
  }

  const ids = {...identificadores};

  await autorizarAccionDocumental(
      db,
      autenticacion,
      ids.mensajeroId,
      ACCIONES_DOCUMENTALES.CONSULTAR,
  );

  return recuperarDocumentoRegistrado(
      app,
      db,
      ids,
  );
}

module.exports = {
  verificarEntornoDocumental,
  registrarDocumentoPrivado,
  recuperarDocumentoRegistrado,
  registrarDocumentoAutorizado,
  recuperarDocumentoAutorizado,
};
