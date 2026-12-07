"use strict";

// Importes enteros en COP. Este modulo no expone endpoints.
const MONTOS_RECARGA = Object.freeze([10000, 20000, 30000]);

/**
 * Valida un saldo entero no negativo en COP.
 * @param {number} saldo Saldo a validar.
 * @return {number} Saldo validado.
 */
function validarSaldo(saldo) {
  if (!Number.isSafeInteger(saldo) || saldo < 0) {
    throw new RangeError("Saldo invalido");
  }
  return saldo;
}

/**
 * Valida un importe entero positivo.
 * @param {number} importe Importe en COP.
 * @return {number} Importe validado.
 */
function validarImporte(importe) {
  if (!Number.isSafeInteger(importe) || importe <= 0) {
    throw new RangeError("Importe invalido");
  }
  return importe;
}

/**
 * Acredita un importe al saldo.
 * @param {number} saldo Saldo anterior.
 * @param {number} importe Importe a acreditar.
 * @return {number} Saldo resultante.
 */
function acreditar(saldo, importe) {
  return validarSaldo(validarSaldo(saldo) + validarImporte(importe));
}

/**
 * Debita un importe sin permitir saldos negativos.
 * @param {number} saldo Saldo anterior.
 * @param {number} importe Importe a debitar.
 * @return {number} Saldo resultante.
 */
function debitar(saldo, importe) {
  return validarSaldo(validarSaldo(saldo) - validarImporte(importe));
}

/**
 * Valida los montos autorizados de recarga.
 * @param {number} importe Importe solicitado.
 * @return {number} Importe autorizado.
 */
function validarRecarga(importe) {
  if (!MONTOS_RECARGA.includes(importe)) {
    throw new RangeError("Monto de recarga invalido");
  }
  return importe;
}

/**
 * Valida la comision empresarial del diez por ciento.
 * @param {number} precio Precio total del servicio.
 * @param {number} comision Comision calculada.
 * @return {number} Comision validada.
 */
function validarComision(precio, comision) {
  validarImporte(precio);
  validarImporte(comision);
  if (comision !== Math.round(precio * 0.10)) {
    throw new RangeError("Comision inconsistente");
  }
  return comision;
}

module.exports = {
  MONTOS_RECARGA,
  validarSaldo,
  acreditar,
  debitar,
  validarRecarga,
  validarComision,
};
