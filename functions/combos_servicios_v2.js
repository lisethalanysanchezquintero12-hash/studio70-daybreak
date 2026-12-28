"use strict";

const {cotizarCombo} = require("./tarifas_v2");
const {HttpsError} = require("firebase-functions/v2/https");
const {verificarFuncionesOperativas} = require("./entorno_studio70");

const exigir = (condicion, mensaje, codigo = "failed-precondition") => {
  if (!condicion) throw new HttpsError(codigo, mensaje);
};
const texto = (v, max) => typeof v === "string" &&
  v.trim().length > 0 && v.trim().length <= max;
const esNumerada = (tipo) => typeof tipo === "string" &&
  /^entrega_(?:[1-9]|10)$/.test(tipo);
const demo = () => process.env.GCLOUD_PROJECT === "demo-studio70-mejoras" &&
  process.env.FUNCTIONS_EMULATOR === "true" &&
  process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:15001" &&
  process.env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:15000" &&
  process.env.STUDIO70_PRODUCCION_HABILITADA !== "true";

/**
 * Impide operar combos en produccion o desde clientes antiguos.
 * @param {Object} datos Datos de la llamada.
 * @param {*} db Instancia Firestore.
 */
function exigirDemo(datos, db) {
  exigir(datos && datos.versionCombo === 1,
      "Version de combo no compatible.");
  if (db) {
    verificarFuncionesOperativas(db);
    return;
  }
  // Compatibilidad de pruebas unitarias antiguas: sin db solo se admite DEMO.
  exigir(demo(), "Contexto operativo de combo no autorizado.");
}

/**
 * Recalcula la tarifa exclusivamente desde datos privados del servidor.
 * @param {Object} c Cotizacion privada.
 * @return {Object} Tarifa verificada.
 */
function verificarTarifa(c) {
  exigir(c && c.versionTarifa === 2 && c.modalidad === "combo" &&
    Array.isArray(c.entregas) && c.origen?.zonaTarifa === "medellin",
  "Cotizacion combo inconsistente.");
  let r;
  try {
    r = cotizarCombo(c.origen.zonaTarifa,
        c.entregas.map((e) => e.destino?.zonaTarifa));
  } catch (_) {
    throw new HttpsError("failed-precondition", "Zonas de combo invalidas.");
  }
  exigir(["zonaOrigen", "cantidadEntregas", "precioTotal",
    "comisionEmpresa", "gananciaMensajero", "moneda"].every(
      (k) => c[k] === r[k]) &&
    Number.isSafeInteger(c.distanciaMetros) && c.distanciaMetros > 0 &&
    c.distanciaKm === c.distanciaMetros / 1000 &&
    c.entregas.every((e, i) => e.orden === i + 1 &&
      e.zona === r.entregas[i].zona && e.precio === r.entregas[i].precio &&
      texto(e.destino.direccion, 1000) &&
      Number.isFinite(e.destino.latitud) &&
      Number.isFinite(e.destino.longitud) &&
      Number.isSafeInteger(e.distanciaMetros) && e.distanciaMetros >= 0),
  "Importe o ruta del combo inconsistente.");
  return r;
}

/**
 * Proyecta la parada actual al contrato del servicio existente.
 * @param {Object} e Entrega.
 * @return {Object} Campos actuales.
 */
function camposParada(e) {
  return {
    destino: e.destino,
    direccionEntrega: e.destino.direccion,
    municipioEntrega: e.destino.municipio,
    barrioEntrega: e.destino.barrio,
    departamentoEntrega: e.destino.departamento,
    nombre: e.nombre,
    telefono: e.telefono,
    descripcion: e.descripcion,
    nombreReceptorAutorizado: e.nombreReceptorAutorizado,
  };
}

/**
 * Construye una sola solicitud con contactos por parada.
 * @param {Object} c Cotizacion.
 * @param {Object} datos Datos del cliente.
 * @param {Object} informacion Contacto principal.
 * @param {Object} contactos Contactos del contrato anterior.
 * @return {Object} Campos de la solicitud.
 */
function preparar(c, datos, informacion, contactos) {
  verificarTarifa(c);
  exigir(datos.versionContactos === 1 && Array.isArray(datos.entregas) &&
    datos.entregas.length === c.cantidadEntregas,
  "Completa los contactos de cada entrega.", "invalid-argument");
  const entregas = c.entregas.map((e, i) => {
    const d = datos.entregas[i];
    exigir(d && Object.keys(d).length === 5 && d.orden === i + 1 &&
      texto(d.nombre, 100) && texto(d.telefono, 30) &&
      /^\+?[0-9]{7,15}$/.test(d.telefono.replace(/[\s()-]/g, "")) &&
      texto(d.descripcion, 500) && texto(d.nombreReceptorAutorizado, 100),
    "Contacto de entrega invalido.", "invalid-argument");
    return {
      ...e, nombre: d.nombre.trim(), telefono: d.telefono.trim(),
      descripcion: d.descripcion.trim(),
      nombreReceptorAutorizado: d.nombreReceptorAutorizado.trim(),
      estado: "pendiente",
    };
  });
  const primera = entregas[0];
  exigir(["nombre", "telefono", "descripcion"].every(
      (k) => informacion[k] === primera[k]) &&
    contactos.nombreReceptorAutorizado === primera.nombreReceptorAutorizado,
  "El primer contacto no coincide.", "invalid-argument");
  return {
    versionTarifa: 2, modalidad: "combo", versionCombo: 1,
    cantidadEntregas: entregas.length, entregasCompletadas: 0,
    entregaActual: 1, entregas,
  };
}

/**
 * Comprueba el progreso y la secuencia de paradas.
 * @param {Object} s Solicitud.
 */
function validarProgreso(s) {
  exigir(s.versionCombo === 1 && s.versionEvidencias === 1 &&
    s.modalidad === "combo" && Array.isArray(s.entregas) &&
    s.entregas.length === s.cantidadEntregas &&
    Number.isInteger(s.cantidadEntregas) && s.cantidadEntregas >= 2 &&
    s.cantidadEntregas <= 10 &&
    Number.isInteger(s.entregasCompletadas) && s.entregasCompletadas >= 0 &&
    s.entregasCompletadas <= s.cantidadEntregas &&
    s.entregaActual ===
      Math.min(s.entregasCompletadas + 1, s.cantidadEntregas) &&
    s.entregas.every((e, i) => e.orden === i + 1 &&
      e.estado === (i < s.entregasCompletadas ? "entregado" : "pendiente")) &&
    (s.estado === "entregado") ===
      (s.entregasCompletadas === s.cantidadEntregas),
  "Progreso de combo inconsistente.");
}

/**
 * Autoriza unicamente la fotografia de la etapa actual.
 * @param {Object} s Solicitud.
 * @param {string} tipo Tipo.
 * @param {*} db Instancia Firestore.
 */
function validarTipoEvidencia(s, tipo, db) {
  if (s.modalidad !== "combo") {
    exigir(!esNumerada(tipo), "Evidencia numerada requiere combo.");
    return;
  }
  exigirDemo(s, db);
  validarProgreso(s);
  exigir(tipo === "recogida" ||
    (s.estado === "en_camino" && tipo === "entrega_" + s.entregaActual),
  "La evidencia no corresponde a la parada actual.");
}

/**
 * Calcula una entrega sin tocar dinero ni estado global antes de la ultima.
 * @param {Object} s Solicitud.
 * @param {Object} datos Datos del mensajero.
 * @param {*} fecha Fecha del servidor.
 * @return {Object} Avance.
 */
function avanzar(s, datos, fecha) {
  validarProgreso(s);
  const orden = datos.ordenEntrega;
  exigir(Number.isInteger(orden) && orden >= 1 &&
    orden <= s.cantidadEntregas && texto(datos.nombreReceptorReal, 100),
  "Indica la parada y el receptor real.", "invalid-argument");
  const receptor = datos.nombreReceptorReal.trim();
  if (orden <= s.entregasCompletadas) {
    exigir(s.entregas[orden - 1].nombreReceptorReal === receptor,
        "La entrega ya tiene otro receptor.", "already-exists");
    return {repetida: true, orden};
  }
  exigir(s.estado === "en_camino" && orden === s.entregaActual,
      "No puedes saltar entregas.");
  const entregas = s.entregas.map((e, i) => i === orden - 1 ? {
    ...e, estado: "entregado", nombreReceptorReal: receptor,
    fechaEntrega: fecha,
  } : e);
  const final = orden === s.cantidadEntregas;
  const entregaActual = final ? orden : orden + 1;
  return {repetida: false, orden, final, campos: {
    entregas, entregasCompletadas: orden, entregaActual,
    ...camposParada(entregas[entregaActual - 1]),
  }};
}

module.exports = {exigirDemo, verificarTarifa, preparar,
  validarProgreso, validarTipoEvidencia, esNumerada, avanzar};
