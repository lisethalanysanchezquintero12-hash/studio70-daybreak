"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

/**
 * Valida y normaliza los datos privados del mensajero.
 * @param {Object} datos Parametro datos.
 * @return {Object} Resultado de la operacion.
 */
function validarDatosMensajero(datos) {
  const campos = [
    "numeroCedula",
    "placa",
    "marca",
    "referencia",
    "modelo",
    "cilindraje",
  ];

  if (
    !datos ||
    typeof datos !== "object" ||
    Array.isArray(datos) ||
    Object.keys(datos).length !== campos.length ||
    !campos.every((campo) =>
      Object.prototype.hasOwnProperty.call(datos, campo),
    )
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Los datos personales y vehiculares no son validos.",
    );
  }

  for (const campo of campos) {
    if (typeof datos[campo] !== "string") {
      throw new HttpsError(
          "invalid-argument",
          "Formato de datos incorrecto.",
      );
    }
  }

  const numeroCedula = datos.numeroCedula.trim();
  const placa = datos.placa.trim().toUpperCase();
  const marca = datos.marca.trim();
  const referencia = datos.referencia.trim();
  const modelo = datos.modelo.trim();
  const cilindraje = datos.cilindraje.trim();

  if (!/^[1-9]\d{4,9}$/.test(numeroCedula)) {
    throw new HttpsError(
        "invalid-argument",
        "Ingresa un numero de cedula valido.",
    );
  }

  if (!/^[A-Z]{3}\d{2}[A-Z0-9]$/.test(placa)) {
    throw new HttpsError(
        "invalid-argument",
        "Ingresa una placa de motocicleta valida.",
    );
  }

  if (
    marca.length < 2 ||
    marca.length > 50 ||
    // eslint-disable-next-line no-control-regex -- Bloqueo C0.
    /[\x00-\x1F\x7F]/.test(marca)
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Ingresa una marca valida.",
    );
  }

  if (
    referencia.length < 1 ||
    referencia.length > 80 ||
    // eslint-disable-next-line no-control-regex -- Bloqueo C0.
    /[\x00-\x1F\x7F]/.test(referencia)
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Ingresa una referencia valida.",
    );
  }

  const anioActual = new Date().getFullYear();

  if (
    !/^\d{4}$/.test(modelo) ||
    Number(modelo) < 1900 ||
    Number(modelo) > anioActual + 1
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Ingresa un modelo valido.",
    );
  }

  if (
    !/^\d{1,4}$/.test(cilindraje) ||
    Number(cilindraje) < 1 ||
    Number(cilindraje) > 3000
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Ingresa un cilindraje valido.",
    );
  }

  return {
    numeroCedula,
    placa,
    marca,
    referencia,
    modelo: Number(modelo),
    cilindraje: Number(cilindraje),
  };
}

module.exports = {
  validarDatosMensajero,
};
