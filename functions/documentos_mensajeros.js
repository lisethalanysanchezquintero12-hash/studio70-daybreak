const {HttpsError} = require("firebase-functions/v2/https");

const TAMANO_MAXIMO = 5 * 1024 * 1024;

const TIPOS_DOCUMENTOS = Object.freeze({
  foto_perfil: {vence: false},
  cedula_frontal: {vence: false},
  cedula_trasera: {vence: false},
  licencia_conduccion: {vence: true},
  tarjeta_propiedad: {vence: false},
  soat: {vence: true},
  tecnomecanica: {vence: true},
});

/**
 * Comprueba si el tipo de documento esta autorizado.
 * @param {string} tipo Tipo de documento.
 * @return {boolean} Resultado.
 */
function tipoDocumentoValido(tipo) {
  return typeof tipo === "string" &&
    Object.hasOwn(TIPOS_DOCUMENTOS, tipo);
}

/**
 * Identifica la firma inicial de un archivo.
 * @param {Buffer} contenido Contenido binario.
 * @return {?string} Tipo MIME detectado.
 */
function detectarFormato(contenido) {
  if (!Buffer.isBuffer(contenido)) {
    return null;
  }

  const firmaPng = Buffer.from([
    0x89, 0x50, 0x4e, 0x47,
    0x0d, 0x0a, 0x1a, 0x0a,
  ]);

  if (contenido.length >= 8 &&
      contenido.subarray(0, 8).equals(firmaPng)) {
    return "image/png";
  }

  if (contenido.length >= 3 &&
      contenido[0] === 0xff &&
      contenido[1] === 0xd8 &&
      contenido[2] === 0xff) {
    return "image/jpeg";
  }

  if (contenido.length >= 5 &&
      contenido.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf";
  }

  return null;
}

/**
 * Valida las condiciones preliminares de un documento.
 * @param {string} tipo Tipo de documento.
 * @param {Buffer} contenido Contenido binario.
 * @return {Object} Informacion validada.
 */
function validarDocumento(tipo, contenido) {
  if (!tipoDocumentoValido(tipo)) {
    throw new HttpsError(
        "invalid-argument",
        "Tipo de documento no autorizado.",
    );
  }

  if (!Buffer.isBuffer(contenido) ||
      contenido.length === 0) {
    throw new HttpsError(
        "invalid-argument",
        "El archivo esta vacio o no es valido.",
    );
  }

  if (contenido.length > TAMANO_MAXIMO) {
    throw new HttpsError(
        "invalid-argument",
        "El archivo supera el limite permitido de 5 MiB.",
    );
  }

  const formato = detectarFormato(contenido);

  if (!formato) {
    throw new HttpsError(
        "invalid-argument",
        "Formato de archivo no autorizado.",
    );
  }

  if (tipo === "foto_perfil" &&
      formato === "application/pdf") {
    throw new HttpsError(
        "invalid-argument",
        "La fotografia debe ser JPG o PNG.",
    );
  }

  return {
    tipo,
    formato,
    tamano: contenido.length,
    requiereVencimiento: TIPOS_DOCUMENTOS[tipo].vence,
  };
}

module.exports = {
  TAMANO_MAXIMO,
  TIPOS_DOCUMENTOS,
  tipoDocumentoValido,
  detectarFormato,
  validarDocumento,
};
