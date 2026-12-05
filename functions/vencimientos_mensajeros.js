const {HttpsError} = require("firebase-functions/v2/https");

const {
  TIPOS_DOCUMENTOS,
  tipoDocumentoValido,
} = require("./documentos_mensajeros");

const DIAS_ALERTA = 30;
const MILISEGUNDOS_DIA = 86400000;
const ZONA_HORARIA = "America/Bogota";

/**
 * Obtiene la fecha actual en Colombia.
 * @param {Date} ahora Fecha de referencia.
 * @return {string} Fecha YYYY-MM-DD.
 */
function fechaActualColombia(ahora = new Date()) {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_HORARIA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(ahora);

  const valores = {};

  for (const parte of partes) {
    valores[parte.type] = parte.value;
  }

  return `${valores.year}-${valores.month}-${valores.day}`;
}

/**
 * Comprueba que una fecha exista realmente.
 * @param {string} fecha Fecha YYYY-MM-DD.
 * @return {boolean} Resultado.
 */
function fechaValida(fecha) {
  if (typeof fecha !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    return false;
  }

  const anio = Number(fecha.substring(0, 4));

  if (anio < 1900 || anio > 9999) {
    return false;
  }

  const valor = new Date(fecha + "T00:00:00.000Z");

  return Number.isFinite(valor.getTime()) &&
    valor.toISOString().substring(0, 10) === fecha;
}

/**
 * Valida la fecha de vencimiento de un documento.
 * @param {string} tipo Tipo de documento.
 * @param {?string} fecha Fecha de vencimiento.
 * @return {?string} Fecha validada.
 */
function validarVencimiento(tipo, fecha) {
  if (!tipoDocumentoValido(tipo)) {
    throw new HttpsError(
        "invalid-argument",
        "Tipo de documento no autorizado.",
    );
  }

  if (!TIPOS_DOCUMENTOS[tipo].vence) {
    if (fecha !== null && fecha !== undefined) {
      throw new HttpsError(
          "invalid-argument",
          "Este documento no requiere vencimiento.",
      );
    }

    return null;
  }

  if (!fechaValida(fecha)) {
    throw new HttpsError(
        "invalid-argument",
        "La fecha de vencimiento no es valida.",
    );
  }

  return fecha;
}

/**
 * Calcula la vigencia documental.
 * @param {string} tipo Tipo de documento.
 * @param {?string} fecha Fecha de vencimiento.
 * @param {Date} ahora Fecha de referencia.
 * @return {Object} Estado del documento.
 */
function estadoVencimiento(tipo, fecha, ahora = new Date()) {
  const vencimiento = validarVencimiento(tipo, fecha);

  if (vencimiento === null) {
    return {
      estado: "sin_vencimiento",
      diasRestantes: null,
      vigente: true,
    };
  }

  const hoy = fechaActualColombia(ahora);

  const diasRestantes = Math.round(
      (
        Date.parse(vencimiento + "T00:00:00.000Z") -
        Date.parse(hoy + "T00:00:00.000Z")
      ) / MILISEGUNDOS_DIA,
  );

  let estado = "vigente";

  if (diasRestantes < 0) {
    estado = "vencido";
  } else if (diasRestantes <= DIAS_ALERTA) {
    estado = "proximo_a_vencer";
  }

  return {
    estado,
    diasRestantes,
    vigente: diasRestantes >= 0,
  };
}

module.exports = {
  DIAS_ALERTA,
  ZONA_HORARIA,
  fechaActualColombia,
  fechaValida,
  validarVencimiento,
  estadoVencimiento,
};
