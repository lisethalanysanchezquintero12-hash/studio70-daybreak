"use strict";

const crypto = require("node:crypto");
const sharp = require("sharp");

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_RESULTADO = 1024 * 1024;
const MAX_PIXELES = 20000000;
const MAX_LADO = 1280;

const TIPOS = Object.freeze([
  "recogida",
  "entrega",
]);

/**
 * Genera un error controlado.
 * @param {string} codigo Codigo interno.
 * @return {Error} Error.
 */
function error(codigo) {
  const resultado = new Error(codigo);
  resultado.code = codigo;
  return resultado;
}

/**
 * Valida el tipo de evidencia.
 * @param {string} tipo Tipo.
 * @return {string} Tipo validado.
 */
function validarTipo(tipo) {
  if (
    !TIPOS.includes(tipo) &&
    !(typeof tipo === "string" &&
      /^entrega_(?:[1-9]|10)$/.test(tipo))
  ) {
    throw error("TIPO_INVALIDO");
  }
  return tipo;
}

/**
 * Valida un identificador de servicio.
 * @param {string} servicioId Identificador.
 * @return {string} Identificador validado.
 */
function validarServicioId(servicioId) {
  if (
    typeof servicioId !== "string" ||
    !/^[A-Za-z0-9]{20}$/.test(servicioId)
  ) {
    throw error("SERVICIO_INVALIDO");
  }
  return servicioId;
}

/**
 * Decodifica una imagen base64 canonica.
 * @param {string} contenido Contenido.
 * @return {Buffer} Imagen.
 */
function decodificar(contenido) {
  if (
    typeof contenido !== "string" ||
    contenido.length === 0
  ) {
    throw error("CONTENIDO_INVALIDO");
  }

  if (
    contenido.length >
    Math.ceil(MAX_BYTES / 3) * 4
  ) {
    throw error("IMAGEN_DEMASIADO_GRANDE");
  }

  if (
    contenido.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(contenido)
  ) {
    throw error("BASE64_INVALIDO");
  }

  const bytes = Buffer.from(contenido, "base64");

  if (
    bytes.length === 0 ||
    bytes.toString("base64") !== contenido
  ) {
    throw error("BASE64_INVALIDO");
  }

  if (bytes.length > MAX_BYTES) {
    throw error("IMAGEN_DEMASIADO_GRANDE");
  }

  return bytes;
}

/**
 * Calcula SHA256.
 * @param {Buffer} bytes Contenido.
 * @return {string} Huella.
 */
function huella(bytes) {
  if (!Buffer.isBuffer(bytes)) {
    throw error("BYTES_INVALIDOS");
  }

  return crypto
      .createHash("sha256")
      .update(bytes)
      .digest("hex");
}

/**
 * Procesa una evidencia fotografica.
 * @param {string} contenidoBase64 Imagen.
 * @return {Promise<object>} Imagen normalizada.
 */
async function prepararImagen(contenidoBase64) {
  const original = decodificar(contenidoBase64);

  let metadata;

  try {
    metadata = await sharp(original, {
      limitInputPixels: MAX_PIXELES,
      failOn: "warning",
    }).metadata();
  } catch {
    throw error("IMAGEN_INVALIDA");
  }

  if (!["jpeg", "png", "webp"].includes(metadata.format)) {
    throw error("FORMATO_NO_PERMITIDO");
  }

  if (
    !Number.isSafeInteger(metadata.width) ||
    !Number.isSafeInteger(metadata.height) ||
    metadata.width < 320 ||
    metadata.height < 240 ||
    metadata.width * metadata.height > MAX_PIXELES ||
    (metadata.pages || 1) !== 1
  ) {
    throw error("DIMENSIONES_INVALIDAS");
  }

  let resultado;

  try {
    resultado = await sharp(original, {
      limitInputPixels: MAX_PIXELES,
      failOn: "warning",
    })
        .rotate()
        .resize({
          width: MAX_LADO,
          height: MAX_LADO,
          fit: "inside",
          withoutEnlargement: true,
        })
        .flatten({
          background: "#ffffff",
        })
        .toColourspace("srgb")
        .jpeg({
          quality: 75,
          mozjpeg: true,
        })
        .toBuffer({
          resolveWithObject: true,
        });
  } catch {
    throw error("PROCESAMIENTO_INVALIDO");
  }

  if (
    resultado.data.length === 0 ||
    resultado.data.length > MAX_RESULTADO
  ) {
    throw error("RESULTADO_DEMASIADO_GRANDE");
  }

  return {
    bytes: resultado.data,
    sha256: huella(resultado.data),
    sha256Original: huella(original),
    contentType: "image/jpeg",
    tamano: resultado.data.length,
    ancho: resultado.info.width,
    alto: resultado.info.height,
  };
}

/**
 * Valida el estado requerido.
 * @param {string} tipo Tipo de evidencia.
 * @param {string} estado Estado del servicio.
 * @return {string} Estado siguiente.
 */
function validarTransicion(tipo, estado) {
  validarTipo(tipo);

  // Las entregas numeradas necesitan contexto de combo.
  if (/^entrega_(?:[1-9]|10)$/.test(tipo)) {
    throw error("ESTADO_INCOMPATIBLE");
  }

  if (tipo === "recogida" && estado === "asignado") {
    return "recogido";
  }

  if (tipo === "entrega" && estado === "en_camino") {
    return "entregado";
  }

  throw error("ESTADO_INCOMPATIBLE");
}

/**
 * Construye una ruta privada e inmutable.
 * @param {string} servicioId Servicio.
 * @param {string} tipo Tipo.
 * @param {string} sha256 Huella.
 * @return {string} Ruta.
 */
function rutaPrivada(servicioId, tipo, sha256) {
  validarServicioId(servicioId);
  validarTipo(tipo);

  if (
    typeof sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(sha256)
  ) {
    throw error("HUELLA_INVALIDA");
  }

  return [
    "evidencias_servicios",
    servicioId,
    tipo,
    `${sha256}.jpg`,
  ].join("/");
}

/**
 * Rechaza reutilizacion exacta de una fotografia.
 * @param {object} nueva Nueva evidencia.
 * @param {object} anterior Evidencia anterior.
 */
function validarNoReutilizada(nueva, anterior) {
  if (!anterior) {
    return;
  }

  if (
    nueva.sha256 === anterior.sha256 ||
    nueva.sha256Original === anterior.sha256Original
  ) {
    throw error("FOTOGRAFIA_REUTILIZADA");
  }
}

module.exports = {
  MAX_BYTES,
  MAX_RESULTADO,
  MAX_LADO,
  validarTipo,
  validarServicioId,
  decodificar,
  huella,
  prepararImagen,
  validarTransicion,
  rutaPrivada,
  validarNoReutilizada,
};
