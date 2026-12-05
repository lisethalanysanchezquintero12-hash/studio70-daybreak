const {randomUUID, createHash} = require("node:crypto");
const {HttpsError} = require("firebase-functions/v2/https");

const {
  validarDocumento,
  tipoDocumentoValido,
} = require("./documentos_mensajeros");

const {
  validarVencimiento,
} = require("./vencimientos_mensajeros");

const ESTADOS_DOCUMENTO = Object.freeze({
  PENDIENTE: "pendiente",
  APROBADO: "aprobado",
  RECHAZADO: "rechazado",
});

const EXTENSIONES = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "application/pdf": "pdf",
});

/**
 * Valida el identificador del mensajero.
 * @param {string} uid Identificador.
 * @return {boolean} Resultado.
 */
function uidValido(uid) {
  return typeof uid === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(uid);
}

/**
 * Valida el identificador de una version.
 * @param {string} versionId Identificador.
 * @return {boolean} Resultado.
 */
function versionValida(versionId) {
  return typeof versionId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
        .test(versionId);
}

/**
 * Genera la huella digital del archivo.
 * @param {Buffer} contenido Archivo.
 * @return {string} Huella SHA-256.
 */
function calcularHuella(contenido) {
  if (!Buffer.isBuffer(contenido) ||
      contenido.length === 0) {
    throw new HttpsError(
        "invalid-argument",
        "Contenido de archivo no valido.",
    );
  }

  return createHash("sha256")
      .update(contenido)
      .digest("hex");
}

/**
 * Construye la ruta privada del archivo.
 * @param {string} uid Mensajero.
 * @param {string} tipo Tipo documental.
 * @param {string} versionId Version.
 * @param {string} formato Formato MIME.
 * @return {string} Ruta privada.
 */
function construirRutaPrivada(
    uid,
    tipo,
    versionId,
    formato,
) {
  if (!uidValido(uid) ||
      !tipoDocumentoValido(tipo) ||
      !versionValida(versionId) ||
      typeof formato !== "string" ||
      !Object.hasOwn(EXTENSIONES, formato)) {
    throw new HttpsError(
        "invalid-argument",
        "Identificadores documentales no validos.",
    );
  }

  const extension = EXTENSIONES[formato];

  return `documentos_privados/${uid}/${tipo}/${versionId}.${extension}`;
}

/**
 * Prepara un registro documental pendiente.
 * @param {string} uid Mensajero.
 * @param {string} tipo Tipo documental.
 * @param {Buffer} contenido Archivo.
 * @param {?string} fechaVencimiento Vencimiento.
 * @return {Object} Registro preliminar.
 */
function prepararRegistroDocumento(
    uid,
    tipo,
    contenido,
    fechaVencimiento,
) {
  if (!uidValido(uid)) {
    throw new HttpsError(
        "invalid-argument",
        "Identificador de mensajero no valido.",
    );
  }

  const archivo = validarDocumento(tipo, contenido);

  const vencimiento = validarVencimiento(
      tipo,
      fechaVencimiento,
  );

  const versionId = randomUUID();

  const rutaPrivada = construirRutaPrivada(
      uid,
      tipo,
      versionId,
      archivo.formato,
  );

  return {
    esquemaVersion: 1,
    mensajeroId: uid,
    tipo,
    versionId,
    formato: archivo.formato,
    tamano: archivo.tamano,
    sha256: calcularHuella(contenido),
    rutaPrivada,
    fechaVencimiento: vencimiento,
    requiereVencimiento: archivo.requiereVencimiento,
    estado: ESTADOS_DOCUMENTO.PENDIENTE,
    revisadoPor: null,
    fechaRevision: null,
    motivoRechazo: null,
  };
}

module.exports = {
  ESTADOS_DOCUMENTO,
  uidValido,
  versionValida,
  calcularHuella,
  construirRutaPrivada,
  prepararRegistroDocumento,
};
