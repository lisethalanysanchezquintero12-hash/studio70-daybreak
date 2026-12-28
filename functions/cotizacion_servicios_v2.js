"use strict";
const {
  cotizarIndividual, cotizarCombo, MAX_ENTREGAS, TARIFAS_COMBO,
} = require("./tarifas_v2");

const normal = (s) => typeof s === "string" ?
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().trim().replace(/\s+/g, " ") : "";
const zona = (s) => normal(s).replace(/ /g, "_");
const idValido = (s) => typeof s === "string" &&
    s.trim().length > 0 && s.length <= 300 && s === s.trim();

/**
 * La zona se resuelve exclusivamente a partir de Places del servidor.
 * @param {Array} componentes Componentes oficiales de direccion.
 * @param {string} direccion Direccion oficial.
 * @return {string} Zona.
 */
function zonaVerificada(componentes, direccion) {
  if (!Array.isArray(componentes)) throw new RangeError("Zona no verificada.");
  const get = (t) => componentes.filter((c) =>
    Array.isArray(c?.types) && c.types.includes(t));
  const vals = (t) => get(t).map((c) => zona(c.longText));
  const pais = get("country");
  if (!pais.some((c) => c.shortText === "CO" ||
    normal(c.longText) === "colombia") ||
    !vals("administrative_area_level_1").includes("antioquia")) {
    throw new RangeError("Direccion fuera de cobertura.");
  }
  const municipios = [...vals("administrative_area_level_2"),
    ...vals("locality")].filter((z) => Object.hasOwn(TARIFAS_COMBO, z));
  const admin = vals("administrative_area_level_2");
  if (admin.length && !admin.some((z) => Object.hasOwn(TARIFAS_COMBO, z))) {
    throw new RangeError("Municipio no cubierto.");
  }
  const padres = [...new Set(municipios.filter((z) =>
    z !== "san_antonio_de_prado"))];
  const tipos = ["locality", "administrative_area_level_2",
    "administrative_area_level_3", "administrative_area_level_4",
    "sublocality", "sublocality_level_1", "sublocality_level_2",
    "sublocality_level_3", "sublocality_level_4", "neighborhood"];
  const especial = tipos.some((t) =>
    vals(t).includes("san_antonio_de_prado"));
  if (padres.length > 1 ||
      (especial && padres.some((z) => z !== "medellin"))) {
    throw new RangeError("Municipio ambiguo.");
  }
  if (especial) {
    if (!municipios.length) throw new RangeError("Municipio no verificado.");
    return "san_antonio_de_prado";
  }
  if (normal(direccion).includes("san antonio de prado")) {
    throw new RangeError("Corregimiento no verificado.");
  }
  if (padres.length !== 1) throw new RangeError("Zona no cubierta.");
  return padres[0];
}

/**
 * Para una ruta practicamente nula no se crea una orden cobrable.
 * @param {number} metros Distancia de Google.
 * @return {Object} Tarifa.
 */
function individualOperativo(metros) {
  const r = cotizarIndividual(metros);
  if (r.comisionEmpresa <= 0) throw new RangeError("Ruta demasiado corta.");
  return r;
}

/**
 * Verifica una cotizacion individual v2 persistida.
 * @param {Object} c Cotizacion.
 * @return {boolean} Validez.
 */
function verificarIndividual(c) {
  try {
    const r = individualOperativo(c.distanciaMetros);
    return c.versionTarifa === 2 && c.modalidad === "individual" &&
      c.precioTotal === r.precioTotal &&
      c.comisionEmpresa === r.comisionEmpresa &&
      c.gananciaMensajero === r.gananciaMensajero &&
      c.moneda === "COP";
  } catch (_) {
    return false;
  }
}

/**
 * Construye la peticion de ruta con paradas en el orden solicitado.
 * @param {Object} origen Punto de recogida.
 * @param {Array} destinos Puntos verificados.
 * @return {Object} Peticion a Google Routes.
 */
function peticionRuta(origen, destinos) {
  const punto = (u) => ({location: {latLng: {
    latitude: u.latitud, longitude: u.longitud,
  }}});
  return {
    origin: punto(origen),
    destination: punto(destinos[destinos.length - 1]),
    intermediates: destinos.slice(0, -1).map(punto),
    travelMode: "TWO_WHEELER",
    computeAlternativeRoutes: false,
    polylineQuality: "OVERVIEW",
    polylineEncoding: "ENCODED_POLYLINE",
    languageCode: "es",
    units: "METRIC",
  };
}

/**
 * Crea una cotizacion privada que todavia no se puede despachar.
 * @param {Object} d Dependencias.
 * @return {Function} Callable.
 */
function crearCotizarCombo(d) {
  const {db, HttpsError, verificarEntorno, verificarUbicacion,
    controlarConsumo, cabeceras, fetchFn, serverTimestamp, timestamp} = d;
  const fail = (code, msg) => {
    throw new HttpsError(code, msg);
  };
  return async (req) => {
    verificarEntorno();
    const uid = req.auth?.uid;
    if (!uid || req.auth.token?.firebase?.sign_in_provider !== "password" ||
        req.auth.token?.email_verified !== true) {
      fail("unauthenticated", "Inicia sesion con tu cuenta verificada.");
    }
    const b = req.data;
    if (!b || typeof b !== "object" || Array.isArray(b) ||
        Object.keys(b).length !== 2 || !idValido(b.origenPlaceId) ||
        !Array.isArray(b.destinosPlaceId) ||
        b.destinosPlaceId.length < 2 ||
        b.destinosPlaceId.length > MAX_ENTREGAS ||
        !b.destinosPlaceId.every(idValido) ||
        b.destinosPlaceId.includes(b.origenPlaceId)) {
      fail("invalid-argument", "Selecciona una recogida y de 2 a 10 entregas.");
    }
    const perfil = (await db.collection("clientes").doc(uid).get()).data();
    if (perfil?.activo !== true || perfil.uid !== uid) {
      fail("permission-denied", "Tu cuenta no esta habilitada.");
    }
    await controlarConsumo(uid);
    const ids = [b.origenPlaceId, ...b.destinosPlaceId];
    // No repetir consultas a Places para el mismo identificador.
    const unique = [...new Set(ids)];
    const verificados = await Promise.all(unique.map(async (id) => {
      const u = await verificarUbicacion(id, null, true);
      if (!u || typeof u.placeId !== "string" ||
          !Number.isFinite(u.latitud) || !Number.isFinite(u.longitud) ||
          Math.abs(u.latitud) > 90 || Math.abs(u.longitud) > 180 ||
          typeof u.direccion !== "string" || !u.direccion) {
        fail("failed-precondition", "Direccion sin verificar.");
      }
      return [id, u];
    }));
    const map = new Map(verificados);
    const origen = map.get(ids[0]);
    const destinos = ids.slice(1).map((id) => map.get(id));
    let tarifa;
    try {
      tarifa = cotizarCombo(origen.zonaTarifa,
          destinos.map((u) => u.zonaTarifa));
    } catch (_) {
      fail("failed-precondition",
          "Una direccion no pertenece a la cobertura del combo.");
    }
    const resp = await fetchFn("https://routes.googleapis.com/" +
      "directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await cabeceras()),
        "X-Goog-FieldMask": "routes.distanceMeters,routes.duration," +
          "routes.polyline.encodedPolyline,routes.legs.distanceMeters," +
          "routes.legs.duration",
      },
      body: JSON.stringify(peticionRuta(origen, destinos)),
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) fail("unavailable", "No fue posible calcular la ruta.");
    const r = (await resp.json()).routes?.[0];
    const duracionOk = (s) => typeof s === "string" &&
      /^\d+(\.\d{1,9})?s$/.test(s);
    if (!r || !Number.isSafeInteger(r.distanceMeters) ||
        r.distanceMeters <= 0 || !duracionOk(r.duration) ||
        !Array.isArray(r.legs) || r.legs.length !== destinos.length ||
        r.legs.some((l) => !Number.isSafeInteger(l?.distanceMeters) ||
          l.distanceMeters < 0 || !duracionOk(l.duration)) ||
        typeof r.polyline?.encodedPolyline !== "string" ||
        !r.polyline.encodedPolyline) {
      fail("failed-precondition", "Ruta de entregas incompleta.");
    }
    const entregas = tarifa.entregas.map((e, i) => ({
      ...e, destino: destinos[i], distanciaMetros: r.legs[i].distanceMeters,
      duracion: r.legs[i].duration,
    }));
    const ref = db.collection("cotizaciones_combos_v2").doc();
    const vence = Date.now() + 15 * 60 * 1000;
    const datos = {...tarifa, entregas, origen,
      usuarioId: uid, distanciaMetros: r.distanceMeters,
      distanciaKm: r.distanceMeters / 1000, duracion: r.duration,
      estado: "vigente", utilizada: false,
      fechaCreacion: serverTimestamp(), fechaVencimiento: timestamp(vence)};
    await ref.create(datos);
    return {
      ...tarifa, entregas, origen, exitoso: true,
      cotizacionId: ref.id, fechaVencimiento: vence,
      distanciaMetros: r.distanceMeters, distanciaKm: r.distanceMeters / 1000,
      duracion: r.duration, polyline: r.polyline.encodedPolyline,
    };
  };
}

module.exports = {
  zonaVerificada, individualOperativo, verificarIndividual,
  peticionRuta, crearCotizarCombo,
};
