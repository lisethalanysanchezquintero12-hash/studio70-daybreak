"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
process.env.GCLOUD_PROJECT = "demo-studio70-mejoras";
process.env.FUNCTIONS_EMULATOR = "true";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:15001";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:15000";
const motor = require("./evidencias_servicios");
const proteccion = require("./proteccion_estados_evidencias");
const sid = "ABCDEFGHIJKLMNOPQRST";
const uid = "mensajero_1";
const servicio = (final = true) => ({
  modalidad: "combo", versionCombo: 1, versionEvidencias: 1,
  cantidadEntregas: 2, entregasCompletadas: final ? 2 : 0,
  entregaActual: final ? 2 : 1, estado: final ? "entregado" : "en_camino",
  mensajeroId: uid,
  entregas: [
    {orden: 1, estado: final ? "entregado" : "pendiente"},
    {orden: 2, estado: final ? "entregado" : "pendiente"},
  ],
});
function record(tipo, hash) {
  return {
    version: 1, servicioId: sid, mensajeroId: uid, tipo,
    estado: "almacenada", contentType: "image/jpeg",
    sha256: hash, sha256Original: hash,
    generacion: "123", tamano: 1200, ancho: 640, alto: 480,
    fechaAlmacenamiento: {toMillis: () => 1000 + Number(tipo.match(/\d+/)?.[0] || 0)},
    rutaPrivada: motor.rutaPrivada(sid, tipo, hash),
  };
}
function mockDb(map) {
  return {
    projectId: "demo-studio70-mejoras",
    collection: (name) => ({doc: (id) => ({collection: (sub) => ({doc: (type) => ({path: `${name}/${id}/${sub}/${type}`})})})}),
  };
}
function snap(value) { return {exists: !!value, data: () => value}; }
function txFor(map) { return {get: async (ref) => snap(map.get(ref.path))}; }
function seed() {
  const m = new Map();
  m.set(`evidencias_servicios/${sid}/fotografias/recogida`, record("recogida", "a".repeat(64)));
  m.set(`evidencias_servicios/${sid}/fotografias/entrega_1`, record("entrega_1", "b".repeat(64)));
  m.set(`evidencias_servicios/${sid}/fotografias/entrega_2`, record("entrega_2", "c".repeat(64)));
  return m;
}
test("01 combo no puede usar cierre generico entregado", async () => {
  const s = servicio(true);
  const m = seed();
  await assert.rejects(() => proteccion.exigirEvidencias({
    db: mockDb(m), transaction: txFor(m), servicioId: sid,
    solicitud: s, nuevoEstado: "entregado",
  }), (e) => e.code === "failed-precondition");
});
test("02 cierre combo exige todas las fotos", async () => {
  const m = seed();
  const result = await proteccion.exigirEvidenciasCombo({
    db: mockDb(m), transaction: txFor(m), servicioId: sid,
    solicitud: servicio(true),
  });
  assert.equal(result.length, 3);
});
test("03 cierre combo rechaza foto faltante", async () => {
  const m = seed();
  m.delete(`evidencias_servicios/${sid}/fotografias/entrega_2`);
  await assert.rejects(() => proteccion.exigirEvidenciasCombo({
    db: mockDb(m), transaction: txFor(m), servicioId: sid,
    solicitud: servicio(true),
  }));
});
test("04 cierre combo rechaza foto repetida", async () => {
  const m = seed();
  m.set(`evidencias_servicios/${sid}/fotografias/entrega_2`, record("entrega_2", "b".repeat(64)));
  await assert.rejects(() => proteccion.exigirEvidenciasCombo({
    db: mockDb(m), transaction: txFor(m), servicioId: sid,
    solicitud: servicio(true),
  }));
});
