"use strict";

const {
  obtenerServiciosActivos,
} = require("./capacidad_mensajeros");

/**
 * Calcula las autorizaciones GPS de los servicios restantes.
 * @param {Object} mensajero Perfil operativo.
 * @param {Array<string>} activos Lista resultante.
 * @param {string} servicioId Servicio modificado.
 * @param {string} usuarioId Cliente propietario.
 * @return {Object} Campos de autorizacion.
 */
function camposAutorizacionGps(
    mensajero, activos, servicioId, usuarioId,
) {
  const anteriores = obtenerServiciosActivos(mensajero);
  const mapa = mensajero.clientesPorServicioActivo;

  if (typeof usuarioId !== "string" ||
      usuarioId.length === 0 ||
      usuarioId.length > 128) {
    throw new RangeError("Cliente invalido");
  }

  if (mapa !== undefined &&
      (!mapa || typeof mapa !== "object" ||
      Array.isArray(mapa))) {
    throw new RangeError("Mapa GPS invalido");
  }

  if (mapa === undefined &&
      anteriores.some((id) => id !== servicioId)) {
    throw new RangeError("Autorizacion anterior pendiente");
  }

  if (mapa !== undefined) {
    const claves = Object.keys(mapa);

    if (claves.length !== anteriores.length ||
        !anteriores.every((id) => {
          return Object.hasOwn(mapa, id) &&
            typeof mapa[id] === "string" &&
            mapa[id].length > 0 &&
            mapa[id].length <= 128;
        })) {
      throw new RangeError("Mapa GPS inconsistente");
    }

    if (anteriores.includes(servicioId) &&
        mapa[servicioId] !== usuarioId) {
      throw new RangeError("Propietario GPS inconsistente");
    }
  }

  const resultado = {};

  for (const id of activos) {
    if (id === servicioId) {
      resultado[id] = usuarioId;
    } else {
      if (!mapa || !Object.hasOwn(mapa, id)) {
        throw new RangeError("Servicio sin propietario GPS");
      }

      resultado[id] = mapa[id];
    }
  }

  return {
    clientesPorServicioActivo: resultado,
    clientesGpsAutorizados: [
      ...new Set(Object.values(resultado)),
    ],
  };
}

module.exports = {
  camposAutorizacionGps,
};
