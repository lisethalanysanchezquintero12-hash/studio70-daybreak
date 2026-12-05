"use strict";

const {
  HttpsError,
} = require("firebase-functions/v2/https");

const {
  TAMANO_MAXIMO,
  tipoDocumentoValido,
  validarDocumento,
} = require("./documentos_mensajeros");

const {
  validarVencimiento,
} = require("./vencimientos_mensajeros");

const LIMITE_BASE64 =
  Math.ceil(TAMANO_MAXIMO / 3) * 4;

const CAMPOS_SUBIDA = new Set([
  "tipo",
  "contenidoBase64",
  "fechaVencimiento",
]);

/**
 * Rechaza una entrada documental invalida.
 * @param {string} mensaje Parametro mensaje.
 */
function rechazar(mensaje) {
  throw new HttpsError(
      "invalid-argument",
      mensaje,
  );
}

/**
 * Comprueba los campos permitidos de la solicitud.
 * @param {Object} datos Parametro datos.
 * @param {Array<string>} permitidos Parametro permitidos.
 */
function validarCampos(datos, permitidos) {
  if (!datos ||
      typeof datos !== "object" ||
      Array.isArray(datos)) {
    rechazar("Solicitud documental no valida.");
  }

  const prototipo = Object.getPrototypeOf(datos);

  if (prototipo !== Object.prototype &&
      prototipo !== null) {
    rechazar("Solicitud documental no valida.");
  }

  for (const campo of Object.keys(datos)) {
    if (!permitidos.has(campo)) {
      rechazar("La solicitud contiene campos no autorizados.");
    }
  }
}

/**
 * Decodifica y valida el archivo Base64.
 * @param {string} valor Parametro valor.
 * @return {Buffer} Resultado de la operacion.
 */
function decodificarArchivoBase64(valor) {
  if (typeof valor !== "string" ||
      valor.length === 0 ||
      valor.length > LIMITE_BASE64 ||
      valor.length % 4 !== 0) {
    rechazar("Contenido Base64 no valido.");
  }

  let relleno = 0;

  if (valor.endsWith("==")) {
    relleno = 2;
  } else if (valor.endsWith("=")) {
    relleno = 1;
  }

  const longitudUtil = valor.length - relleno;

  for (let i = 0; i < longitudUtil; i++) {
    const c = valor.charCodeAt(i);

    const permitido =
      (c >= 65 && c <= 90) ||
      (c >= 97 && c <= 122) ||
      (c >= 48 && c <= 57) ||
      c === 43 ||
      c === 47;

    if (!permitido) {
      rechazar("Contenido Base64 no valido.");
    }
  }

  const tamanoEsperado =
    (valor.length / 4) * 3 - relleno;

  if (tamanoEsperado < 1 ||
      tamanoEsperado > TAMANO_MAXIMO) {
    rechazar("El archivo supera el limite permitido.");
  }

  const contenido = Buffer.from(
      valor,
      "base64",
  );

  if (contenido.length !== tamanoEsperado ||
      contenido.toString("base64") !== valor) {
    rechazar("Codificacion Base64 no valida.");
  }

  return contenido;
}

/**
 * Valida los datos de una solicitud de subida.
 * @param {Object} datos Parametro datos.
 * @return {Object} Resultado de la operacion.
 */
function validarSolicitudSubida(datos) {
  validarCampos(datos, CAMPOS_SUBIDA);

  if (!Object.hasOwn(datos, "tipo") ||
      !tipoDocumentoValido(datos.tipo)) {
    rechazar("Tipo de documento no autorizado.");
  }

  if (!Object.hasOwn(datos, "contenidoBase64")) {
    rechazar("No se recibio el archivo.");
  }

  const fecha = validarVencimiento(
      datos.tipo,
      Object.hasOwn(datos, "fechaVencimiento") ?
        datos.fechaVencimiento : null,
  );

  const contenido = decodificarArchivoBase64(
      datos.contenidoBase64,
  );

  const validacion = validarDocumento(
      datos.tipo,
      contenido,
  );

  return {
    tipo: datos.tipo,
    contenido,
    fechaVencimiento: fecha,
    formato: validacion.formato,
    tamano: contenido.length,
  };
}

module.exports = {
  LIMITE_BASE64,
  decodificarArchivoBase64,
  validarSolicitudSubida,
};
