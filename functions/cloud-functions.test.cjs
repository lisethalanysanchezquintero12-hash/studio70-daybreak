// BLOQUEAR LLAMADAS EXTERNAS MEDIANTE FETCH
globalThis.fetch = async () => {
  throw new Error("Llamada externa bloqueada durante las pruebas.");
};

// EVITAR CONEXIONES A FIREBASE AUTH REAL
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:65534";

const { test } = require("node:test");
const assert = require("node:assert/strict");

// Utilizar exclusivamente el entorno local.
process.env.GCLOUD_PROJECT = "demo-studio70-security";
process.env.GOOGLE_CLOUD_PROJECT = "demo-studio70-security";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8181";
process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: "demo-studio70-security",
});

const funciones = require("./index.js");

const funcionesPublicas = [
  "cotizarServicio",
  "confirmarServicio",
  "aceptarServicio",
  "actualizarEstadoServicio",
];

const funcionesAdministrador = [
  "editarMensajero",
  "crearMensajero",
  "cambiarEstadoMensajero",
  "cambiarEstadoServicioAdmin",
];

// Verificar que las ocho funciones existen.
test("01 - Las ocho Cloud Functions existen", () => {
  const nombres = [
    ...funcionesPublicas,
    ...funcionesAdministrador,
  ];

  for (const nombre of nombres) {
    assert.equal(typeof funciones[nombre], "function");
    assert.equal(typeof funciones[nombre].run, "function");
  }
});

// Rechazar solicitudes sin autenticacion.
for (const nombre of funcionesPublicas) {
  test(`${nombre} rechaza usuarios sin autenticacion`, async () => {
    await assert.rejects(
      () => funciones[nombre].run({
        data: {},
      }),
      { code: "unauthenticated" }
    );
  });
}

// Proteger funciones administrativas.
for (const nombre of funcionesAdministrador) {
  test(`${nombre} rechaza usuarios sin autenticacion`, async () => {
    await assert.rejects(
      () => funciones[nombre].run({
        data: {},
      }),
      { code: "permission-denied" }
    );
  });

  test(`${nombre} rechaza usuarios no administradores`, async () => {
    await assert.rejects(
      () => funciones[nombre].run({
        auth: {
          uid: "usuario-prueba-no-admin",
          token: {},
        },
        data: {},
      }),
      { code: "permission-denied" }
    );
  });
}

// Rechazar datos invalidos.
for (const nombre of funcionesPublicas) {
  test(`${nombre} rechaza datos invalidos`, async () => {
    await assert.rejects(
      () => funciones[nombre].run({
        auth: {
          uid: "cliente-prueba",
          token: {},
        },
        data: {},
      }),
      { code: "invalid-argument" }
    );
  });
}


