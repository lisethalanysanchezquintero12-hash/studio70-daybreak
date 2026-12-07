"use strict";

// Importes enteros en COP. Este modulo no expone endpoints.
const MONTOS_RECARGA = Object.freeze([10000, 20000, 30000]);

function validarSaldo(saldo) {
  if (!Number.isSafeInteger(saldo) || saldo < 0) {
    throw new RangeError("Saldo invalido");
  }
  return saldo;
}

function validarImporte(importe) {
  if (!Number.isSafeInteger(importe) || importe <= 0) {
    throw new RangeError("Importe invalido");
  }
  return importe;
}

function acreditar(saldo, importe) {
  return validarSaldo(validarSaldo(saldo) + validarImporte(importe));
}

function debitar(saldo, importe) {
  return validarSaldo(validarSaldo(saldo) - validarImporte(importe));
}

function validarRecarga(importe) {
  if (!MONTOS_RECARGA.includes(importe)) {
    throw new RangeError("Monto de recarga invalido");
  }
  return importe;
}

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
