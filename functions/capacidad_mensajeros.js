"use strict";

const MAX_SERVICIOS_ACTIVOS = 10;

/**
 * Valida un identificador de servicio.
 * @param {string} id Identificador.
 * @return {boolean} Resultado.
 */
function idValido(id) {
  return typeof id === "string" &&
    /^[A-Za-z0-9]{20}$/.test(id);
}

/**
 * Obtiene los servicios activos del mensajero.
 * Mantiene compatibilidad con el esquema anterior.
 * @param {Object} mensajero Perfil operativo.
 * @return {Array<string>} Servicios activos.
 */
function obtenerServiciosActivos(mensajero) {
  if (!mensajero || typeof mensajero !== "object") {
    throw new TypeError("Mensajero invalido");
  }

  const anterior = mensajero.servicioActualId;
  const lista = mensajero.serviciosActivosIds;

  if (lista === undefined) {
    if (anterior == null) return [];

    if (!idValido(anterior)) {
      throw new RangeError("Servicio anterior invalido");
    }

    return [anterior];
  }

  if (!Array.isArray(lista) ||
      lista.length > MAX_SERVICIOS_ACTIVOS ||
      !lista.every(idValido) ||
      new Set(lista).size !== lista.length) {
    throw new RangeError("Servicios activos inconsistentes");
  }

  if (anterior != null && !lista.includes(anterior)) {
    throw new RangeError("Servicio anterior inconsistente");
  }

  return [...lista];
}

/**
 * Comprueba si puede aceptar otro servicio.
 * @param {Object} mensajero Perfil operativo.
 * @return {boolean} Resultado.
 */
function tieneCapacidad(mensajero) {
  try {
    return obtenerServiciosActivos(mensajero).length <
      MAX_SERVICIOS_ACTIVOS;
  } catch (_) {
    return false;
  }
}

/**
 * Comprueba la pertenencia de un servicio activo.
 * @param {Object} mensajero Perfil operativo.
 * @param {string} servicioId Identificador.
 * @return {boolean} Resultado.
 */
function tieneServicioActivo(mensajero, servicioId) {
  return obtenerServiciosActivos(mensajero).includes(servicioId);
}

/**
 * Agrega un servicio sin superar el limite.
 * @param {Object} mensajero Perfil operativo.
 * @param {string} servicioId Identificador.
 * @return {Array<string>} Lista resultante.
 */
function agregarServicioActivo(mensajero, servicioId) {
  if (!idValido(servicioId)) {
    throw new RangeError("Servicio invalido");
  }

  const activos = obtenerServiciosActivos(mensajero);

  if (activos.includes(servicioId)) {
    return activos;
  }

  if (activos.length >= MAX_SERVICIOS_ACTIVOS) {
    throw new RangeError("Limite de servicios alcanzado");
  }

  return [...activos, servicioId];
}

/**
 * Retira exclusivamente el servicio finalizado.
 * @param {Object} mensajero Perfil operativo.
 * @param {string} servicioId Identificador.
 * @return {Array<string>} Lista resultante.
 */
function retirarServicioActivo(mensajero, servicioId) {
  const activos = obtenerServiciosActivos(mensajero);

  if (!activos.includes(servicioId)) {
    throw new RangeError("Servicio activo no encontrado");
  }

  return activos.filter((id) => id !== servicioId);
}

/**
 * Genera campos compatibles con el esquema anterior.
 * @param {Array<string>} activos Servicios activos.
 * @return {Object} Campos operativos.
 */
function camposServiciosActivos(activos) {
  const lista = obtenerServiciosActivos({
    serviciosActivosIds: activos,
  });

  return {
    serviciosActivosIds: lista,
    servicioActualId: lista[0] || null,
  };
}

module.exports = {
  MAX_SERVICIOS_ACTIVOS,
  obtenerServiciosActivos,
  tieneCapacidad,
  tieneServicioActivo,
  agregarServicioActivo,
  retirarServicioActivo,
  camposServiciosActivos,
};
