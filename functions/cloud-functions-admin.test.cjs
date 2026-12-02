const {test, after} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

process.env.GCLOUD_PROJECT = "demo-studio70-security";
process.env.GOOGLE_CLOUD_PROJECT = "demo-studio70-security";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8181";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:65534";

process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: "demo-studio70-security"
});

globalThis.fetch = async () => {
  throw new Error("Conexion externa bloqueada.");
};

const funciones = require("./index.js");
const {getFirestore} = require("firebase-admin/firestore");
const {getApp, deleteApp} = require("firebase-admin/app");

const db = getFirestore();
const ADMIN = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";
const referencias = [];

function referencia(coleccion, id) {
  const ref = id
    ? db.collection(coleccion).doc(id)
    : db.collection(coleccion).doc();

  referencias.push(ref);
  return ref;
}

async function crearServicio(estado, activo = true) {
  const solicitud = referencia("solicitudes");
  const rastreo = referencia("rastreo", solicitud.id);
  const disponible = referencia(
    "servicios_disponibles", solicitud.id
  );

  let mensajero = null;

  if (estado !== "pendiente") {
    mensajero = referencia(
      "mensajeros", "admin-test-" + randomUUID()
    );

    await mensajero.set({
      nombre: "Mensajero de prueba",
      rol: "mensajero",
      activo,
      disponible: false,
      servicioActualId: solicitud.id
    });
  }

  await solicitud.set({
    estado,
    usuarioId: "cliente-" + randomUUID(),
    mensajeroId: mensajero ? mensajero.id : null,
    precioTotal: 12000,
    comisionEmpresa: 1200,
    gananciaMensajero: 10800
  });

  await rastreo.set({estado});

  if (estado === "pendiente") {
    await disponible.set({estado: "disponible"});
  }

  return {
    solicitud,
    rastreo,
    disponible,
    mensajero
  };
}

function cambiar(servicioId, nuevoEstado, uid = ADMIN) {
  return funciones.cambiarEstadoServicioAdmin.run({
    auth: {uid, token: {}},
    data: {servicioId, nuevoEstado}
  });
}

async function verificarEstado(servicio, estado) {
  const solicitud = await servicio.solicitud.get();
  const rastreo = await servicio.rastreo.get();

  assert.equal(solicitud.data().estado, estado);
  assert.equal(rastreo.data().estado, estado);
}

test("01 - Cancelar servicio pendiente", async () => {
  const s = await crearServicio("pendiente");

  const r = await cambiar(s.solicitud.id, "cancelado");

  assert.equal(r.exitoso, true);
  await verificarEstado(s, "cancelado");

  assert.equal((await s.disponible.get()).exists, false);

  const datos = (await s.solicitud.get()).data();

  assert.equal(datos.canceladoPor, ADMIN);
  assert.ok(datos.fechaCancelacion);
});

test("02 - Cancelar asignado libera mensajero", async () => {
  const s = await crearServicio("asignado");

  await cambiar(s.solicitud.id, "cancelado");
  await verificarEstado(s, "cancelado");

  const m = (await s.mensajero.get()).data();

  assert.equal(m.disponible, true);
  assert.equal(m.servicioActualId, null);
});

test("03 - Mensajero suspendido sigue no disponible", async () => {
  const s = await crearServicio("asignado", false);

  await cambiar(s.solicitud.id, "cancelado");

  const m = (await s.mensajero.get()).data();

  assert.equal(m.disponible, false);
  assert.equal(m.servicioActualId, null);
});

test("04 - No cancelar servicio entregado", async () => {
  const s = await crearServicio("entregado");

  await assert.rejects(
    cambiar(s.solicitud.id, "cancelado"),
    {code: "failed-precondition"}
  );

  await verificarEstado(s, "entregado");
});

test("05 - No entregar servicio pendiente", async () => {
  const s = await crearServicio("pendiente");

  await assert.rejects(
    cambiar(s.solicitud.id, "entregado"),
    {code: "failed-precondition"}
  );

  await verificarEstado(s, "pendiente");
});

test("06 - No cancelar servicio recogido", async () => {
  const s = await crearServicio("recogido");

  await assert.rejects(
    cambiar(s.solicitud.id, "cancelado"),
    {code: "failed-precondition"}
  );

  await verificarEstado(s, "recogido");
});

test("07 - No reactivar servicio cancelado", async () => {
  const s = await crearServicio("cancelado");

  await assert.rejects(
    cambiar(s.solicitud.id, "recogido"),
    {code: "failed-precondition"}
  );

  await verificarEstado(s, "cancelado");
});

test("08 - Cancelacion repetida es idempotente", async () => {
  const s = await crearServicio("asignado");

  const resultados = await Promise.all([
    cambiar(s.solicitud.id, "cancelado"),
    cambiar(s.solicitud.id, "cancelado")
  ]);

  assert.equal(
    resultados.filter(r => !r.yaActualizado).length,
    1
  );

  await verificarEstado(s, "cancelado");
});

test("09 - Administrador completa servicio", async () => {
  const s = await crearServicio("asignado");

  for (const estado of [
    "recogido",
    "en_camino",
    "entregado"
  ]) {
    await cambiar(s.solicitud.id, estado);
    await verificarEstado(s, estado);
  }

  const m = (await s.mensajero.get()).data();
  const datos = (await s.solicitud.get()).data();

  assert.equal(m.disponible, true);
  assert.equal(m.servicioActualId, null);
  assert.equal(datos.precioTotal, 12000);
  assert.equal(datos.comisionEmpresa, 1200);
  assert.equal(datos.gananciaMensajero, 10800);
  assert.ok(datos.fechaEntrega);
});

test("10 - Usuario normal no puede cancelar", async () => {
  const s = await crearServicio("pendiente");

  await assert.rejects(
    cambiar(s.solicitud.id, "cancelado", "usuario-normal"),
    {code: "permission-denied"}
  );

  await verificarEstado(s, "pendiente");
});

test("11 - Rechazar identificador invalido", async () => {
  await assert.rejects(
    cambiar("id-invalido", "cancelado"),
    {code: "invalid-argument"}
  );
});

test("12 - Rechazar asignacion inconsistente", async () => {
  const s = await crearServicio("asignado");

  await s.mensajero.update({
    servicioActualId: "otro-servicio"
  });

  await assert.rejects(
    cambiar(s.solicitud.id, "cancelado"),
    {code: "failed-precondition"}
  );

  await verificarEstado(s, "asignado");

  const m = (await s.mensajero.get()).data();

  assert.equal(m.servicioActualId, "otro-servicio");
  assert.equal(m.disponible, false);
});

after(async () => {
  try {
    await Promise.all(
      referencias.map(ref => ref.delete())
    );
  } finally {
    await deleteApp(getApp());
  }
});
