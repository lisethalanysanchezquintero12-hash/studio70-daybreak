"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const exigir = (ok, codigo, mensaje) => {
  if (!ok) throw new HttpsError(codigo, mensaje);
};
const coordenadas = (d) => d && Number.isFinite(d.latitud) &&
  Number.isFinite(d.longitud) && Math.abs(d.latitud) <= 90 &&
  Math.abs(d.longitud) <= 180;

/**
 * Determina el destino real de la etapa desde datos privados.
 * @param {Object} s Solicitud.
 * @param {Object} m Perfil de mensajero.
 * @param {Object} g GPS registrado.
 * @param {string} uid Identidad.
 * @param {number} ahora Hora.
 * @return {Object} Etapa y puntos.
 */
function etapa(s, m, g, uid, ahora) {
  exigir(s && m?.activo === true && m.rol === "mensajero" &&
      s.mensajeroId === uid, "permission-denied", "Servicio no autorizado.");
  exigir(["asignado", "recogido", "en_camino"].includes(s.estado),
      "failed-precondition", "Servicio no activo.");
  exigir(coordenadas(g) &&
      typeof g.ultimaActualizacion?.toMillis === "function" &&
      ahora - g.ultimaActualizacion.toMillis() >= -5000 &&
      ahora - g.ultimaActualizacion.toMillis() < 90000,
  "failed-precondition", "Esperando GPS reciente.");
  const recogida = s.estado === "asignado";
  const destino = recogida ? s.origen : s.destino;
  exigir(coordenadas(destino), "failed-precondition", "Destino no disponible.");
  const orden = s.modalidad === "combo" ? s.entregaActual : 1;
  if (s.modalidad === "combo") {
    require("./combos_servicios_v2").validarProgreso(s);
  }
  return {
    estado: s.estado, orden, tipo: recogida ? "recogida" : "entrega",
    origen: {latitud: g.latitud, longitud: g.longitud},
    destino: {latitud: destino.latitud, longitud: destino.longitud},
    direccion: typeof destino.direccion === "string" ? destino.direccion : "",
  };
}

/**
 * Peticion de ruta vial de la etapa actual.
 * @param {Object} e Etapa.
 * @return {Object} Cuerpo para Google.
 */
function peticion(e) {
  const punto = (d) => ({location: {latLng: {
    latitude: d.latitud, longitude: d.longitud,
  }}});
  return {
    origin: punto(e.origen),
    destination: punto(e.destino),
    travelMode: "TWO_WHEELER",
    computeAlternativeRoutes: false,
    polylineQuality: "OVERVIEW",
    polylineEncoding: "ENCODED_POLYLINE",
    languageCode: "es", units: "METRIC",
  };
}

/**
 * Callable con dependencias inyectables para pruebas sin red.
 * @param {Object} d Dependencias.
 * @return {Function} Handler.
 */
function crearRuta(d) {
  return async (req) => {
    const uid = req.auth?.uid;
    exigir(uid, "unauthenticated", "Inicia sesion.");
    const id = req.data?.servicioId;
    exigir(typeof id === "string" && /^[A-Za-z0-9]{20}$/.test(id) &&
      Object.keys(req.data).length === 1,
    "invalid-argument", "Servicio no valido.");
    d.verificarEntorno();
    const leer = async () => {
      const [s, m, g] = await d.db.getAll(
          d.db.collection("solicitudes").doc(id),
          d.db.collection("mensajeros").doc(uid),
          d.db.collection("ubicaciones_mensajeros").doc(uid),
      );
      return etapa(s.data(), m.data(), g.data(), uid, Date.now());
    };
    const e = await leer();
    await d.controlarConsumo(uid);
    const respuesta = await d.fetchFn(
        "https://routes.googleapis.com/directions/v2:computeRoutes", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...await d.cabeceras(),
            "X-Goog-FieldMask": "routes.distanceMeters,routes.duration," +
                "routes.polyline.encodedPolyline",
          },
          body: JSON.stringify(peticion(e)),
          signal: AbortSignal.timeout(10000),
        },
    );
    exigir(respuesta.ok, "unavailable", "Ruta vial no disponible.");
    const r = (await respuesta.json()).routes?.[0];
    exigir(r && Number.isSafeInteger(r.distanceMeters) &&
      r.distanceMeters >= 0 && typeof r.duration === "string" &&
      /^\d+(\.\d{1,9})?s$/.test(r.duration) &&
      typeof r.polyline?.encodedPolyline === "string" &&
      r.polyline.encodedPolyline.length > 0 &&
      r.polyline.encodedPolyline.length <= 200000,
    "failed-precondition", "Google no devolvio una ruta valida.");
    const actual = await leer();
    exigir(actual.estado === e.estado && actual.orden === e.orden &&
      actual.destino.latitud === e.destino.latitud &&
      actual.destino.longitud === e.destino.longitud,
    "aborted", "La etapa cambio. Actualiza el recorrido.");
    return {exitoso: true, servicioId: id, ...e,
      distanciaMetros: r.distanceMeters, duracion: r.duration,
      polyline: r.polyline.encodedPolyline};
  };
}

module.exports = {etapa, peticion, crearRuta};
