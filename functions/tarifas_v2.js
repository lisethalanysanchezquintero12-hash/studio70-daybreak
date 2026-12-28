"use strict";

const PRECIO_KILOMETRO = 1500;
const COMISION_EMPRESA = 0.10;
const MAX_ENTREGAS = 10;
const TARIFAS_COMBO = Object.freeze({
  medellin: 11000,
  envigado: 14000,
  sabaneta: 15000,
  san_antonio_de_prado: 18000,
  bello: 10000,
  copacabana: 15000,
});

/**
 * Calcula montos enteros en COP; conserva el total de la transaccion.
 * @param {number} precioTotal Precio del servicio.
 * @return {Object} Montos.
 */
function distribuir(precioTotal) {
  if (!Number.isSafeInteger(precioTotal) || precioTotal <= 0) {
    throw new RangeError("Precio invalido.");
  }
  const comisionEmpresa = Math.round(precioTotal * COMISION_EMPRESA);
  return {precioTotal, comisionEmpresa,
    gananciaMensajero: precioTotal - comisionEmpresa, moneda: "COP"};
}

/**
 * Calcula la tarifa individual con distancia vial positiva, sin minimo.
 * @param {number} distanciaMetros Distancia verificada de la ruta.
 * @return {Object} Precio y distribucion.
 */
function cotizarIndividual(distanciaMetros) {
  if (!Number.isSafeInteger(distanciaMetros) || distanciaMetros <= 0 ||
      distanciaMetros > Number.MAX_SAFE_INTEGER / PRECIO_KILOMETRO) {
    throw new RangeError("Distancia vial invalida.");
  }
  return {
    versionTarifa: 2,
    modalidad: "individual",
    distanciaMetros,
    ...distribuir(Math.round(distanciaMetros * PRECIO_KILOMETRO / 1000)),
  };
}

/**
 * Tarifa de un combo, con una sola recogida y destinos de zona verificada.
 * Esta funcion NO valida direcciones ni se expone al cliente.
 * @param {string} zonaOrigenVerificada Zona resuelta por el servidor.
 * @param {Array<string>} zonasEntregaVerificadas Zonas en orden.
 * @return {Object} Precio y desglose.
 */
function cotizarCombo(zonaOrigenVerificada, zonasEntregaVerificadas) {
  if (zonaOrigenVerificada !== "medellin") {
    throw new RangeError("El combo debe comenzar en Medellin.");
  }
  if (!Array.isArray(zonasEntregaVerificadas) ||
      zonasEntregaVerificadas.length < 2 ||
      zonasEntregaVerificadas.length > MAX_ENTREGAS) {
    throw new RangeError("El combo requiere entre 2 y 10 entregas.");
  }
  const entregas = [];
  for (const zona of zonasEntregaVerificadas) {
    if (typeof zona !== "string" || !Object.hasOwn(TARIFAS_COMBO, zona)) {
      throw new RangeError("Zona de entrega no cubierta.");
    }
    entregas.push({
      orden: entregas.length + 1, zona, precio: TARIFAS_COMBO[zona],
    });
  }
  const total = entregas.reduce((sum, e) => sum + e.precio, 0);
  return {
    versionTarifa: 2,
    modalidad: "combo",
    zonaOrigen: zonaOrigenVerificada,
    cantidadEntregas: entregas.length,
    entregas,
    ...distribuir(total),
  };
}

module.exports = {
  PRECIO_KILOMETRO,
  COMISION_EMPRESA,
  MAX_ENTREGAS,
  TARIFAS_COMBO,
  cotizarIndividual,
  cotizarCombo,
};
