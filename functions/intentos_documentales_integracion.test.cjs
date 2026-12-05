"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

process.env.FIRESTORE_EMULATOR_HOST =
  "127.0.0.1:8281";

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const {
  getFirestore,
} = require("firebase-admin/firestore");

const {
  obtenerPeriodos,
  consumirIntentoDocumental,
} = require("./intentos_documentales");

const PROYECTO = "demo-studio70-restauracion";

const PREFIJO =
  "prueba_intentos_" +
  randomUUID().replace(/-/g, "");

const app = initializeApp(
  {projectId: PROYECTO},
  PREFIJO
);

const firestore = getFirestore(app);

const UID = "mensajero_ficticio_1";
const OTRO = "mensajero_ficticio_2";

const GLOBAL =
  PREFIJO + "_global";

const USUARIOS =
  PREFIJO + "_usuarios";

const db = {
  projectId: firestore.projectId,

  collection(nombre) {
    if (nombre === "intentos_documentales_global") {
      return firestore.collection(GLOBAL);
    }

    if (nombre === "intentos_documentales_usuarios") {
      return firestore.collection(USUARIOS);
    }

    throw new Error("Coleccion no autorizada.");
  },

  runTransaction(callback) {
    return firestore.runTransaction(callback);
  },
};

let periodo;

function referencias(uid = UID) {
  const global = firestore
    .collection(GLOBAL)
    .doc("control");

  const usuario = firestore
    .collection(USUARIOS)
    .doc(uid);

  return [
    global.collection("dias").doc(periodo.dia),

    global.collection("minutos")
      .doc(String(periodo.minuto)),

    usuario.collection("dias").doc(periodo.dia),

    usuario.collection("minutos")
      .doc(String(periodo.minuto)),
  ];
}

async function totales(uid = UID) {
  const snapshots = await firestore.getAll(
    ...referencias(uid)
  );

  return snapshots.map(
    snap => snap.exists ? snap.data().total : 0
  );
}

async function establecer(indice, total, uid = UID) {
  const refs = referencias(uid);

  await refs[indice].set({
    propietario: indice < 2 ? "global" : uid,

    periodo: indice % 2 === 0 ?
      periodo.dia : String(periodo.minuto),

    total,
  });
}

async function limpiar() {
  await firestore.recursiveDelete(
    firestore.collection(GLOBAL)
  );

  await firestore.recursiveDelete(
    firestore.collection(USUARIOS)
  );
}

async function rechazar(codigo, uid = UID) {
  await assert.rejects(
    () => consumirIntentoDocumental(db, uid),
    {code: codigo}
  );
}

test.before(async () => {
  assert.equal(
    firestore.projectId,
    PROYECTO
  );

  assert.equal(
    process.env.FIRESTORE_EMULATOR_HOST,
    "127.0.0.1:8281"
  );

  console.log("Proyecto:", firestore.projectId);
  console.log("Colecciones aisladas:", PREFIJO);
});

test.beforeEach(async () => {
  await limpiar();

  const restante =
    60000 - (Date.now() % 60000);

  // Evitar comenzar cerca del cambio de minuto.
  if (restante < 15000) {
    await new Promise(resolve =>
      setTimeout(resolve, restante + 500)
    );
  }

  periodo = obtenerPeriodos();
});

test.after(async () => {
  try {
    await limpiar();

    const globales = await firestore
      .collection(GLOBAL).listDocuments();

    const usuarios = await firestore
      .collection(USUARIOS).listDocuments();

    assert.equal(globales.length, 0);
    assert.equal(usuarios.length, 0);

    console.log("Limpieza de datos ficticios: correcta");
  } finally {
    await deleteApp(app);
  }
});

test("01 - Primer intento con transaccion real", async () => {
  const resultado =
    await consumirIntentoDocumental(db, UID);

  assert.equal(resultado.autorizado, true);

  assert.equal(
    resultado.intentosDiariosRestantes,
    39
  );

  assert.equal(
    resultado.intentosMinutoRestantes,
    4
  );

  assert.deepEqual(
    await totales(),
    [1, 1, 1, 1]
  );
});

test("02 - Contadores persistidos en Firestore", async () => {
  await consumirIntentoDocumental(db, UID);

  const snapshots = await firestore.getAll(
    ...referencias()
  );

  for (const snap of snapshots) {
    assert.equal(snap.exists, true);

    assert.equal(snap.data().total, 1);

    assert.equal(
      typeof snap.data().ultimaActualizacion.toMillis,
      "function"
    );
  }
});

test("03 - Cinco intentos permitidos", async () => {
  for (let i = 0; i < 5; i++) {
    await consumirIntentoDocumental(db, UID);
  }

  assert.deepEqual(
    await totales(),
    [5, 5, 5, 5]
  );
});

test("04 - Sexto intento rechazado sin cambios", async () => {
  for (let i = 0; i < 5; i++) {
    await consumirIntentoDocumental(db, UID);
  }

  await rechazar("resource-exhausted");

  assert.deepEqual(
    await totales(),
    [5, 5, 5, 5]
  );
});

test("05 - Limite diario individual", async () => {
  await establecer(2, 40);

  await rechazar("resource-exhausted");

  assert.deepEqual(
    await totales(),
    [0, 0, 40, 0]
  );
});

test("06 - Limite global por minuto", async () => {
  await establecer(1, 30);

  await rechazar("resource-exhausted");

  assert.deepEqual(
    await totales(),
    [0, 30, 0, 0]
  );
});

test("07 - Limite global diario", async () => {
  await establecer(0, 1000);

  await rechazar("resource-exhausted");

  assert.deepEqual(
    await totales(),
    [1000, 0, 0, 0]
  );
});

test("08 - Ultimo intento global permitido", async () => {
  await establecer(0, 999);

  await consumirIntentoDocumental(db, UID);

  await rechazar("resource-exhausted");

  assert.deepEqual(
    await totales(),
    [1000, 1, 1, 1]
  );
});

test("09 - Independencia entre mensajeros", async () => {
  await establecer(3, 5);

  await rechazar("resource-exhausted");

  await consumirIntentoDocumental(db, OTRO);

  assert.deepEqual(
    await totales(OTRO),
    [1, 1, 1, 1]
  );

  assert.deepEqual(
    await totales(UID),
    [1, 1, 0, 5]
  );
});

test("10 - Contador corrupto rechazado", async () => {
  await establecer(2, -1);

  await rechazar("data-loss");

  assert.deepEqual(
    await totales(),
    [0, 0, -1, 0]
  );
});

test("11 - Propietario incorrecto rechazado", async () => {
  await establecer(2, 1);

  await referencias()[2].update({
    propietario: OTRO,
  });

  await rechazar("data-loss");

  assert.deepEqual(
    await totales(),
    [0, 0, 1, 0]
  );
});

test("12 - Concurrencia real individual", async () => {
  await establecer(3, 4);

  const resultados = await Promise.allSettled([
    consumirIntentoDocumental(db, UID),
    consumirIntentoDocumental(db, UID),
  ]);

  const exitos = resultados.filter(
    r => r.status === "fulfilled"
  );

  const fallos = resultados.filter(
    r => r.status === "rejected"
  );

  assert.equal(exitos.length, 1);
  assert.equal(fallos.length, 1);

  assert.equal(
    fallos[0].reason.code,
    "resource-exhausted"
  );

  assert.deepEqual(
    await totales(),
    [1, 1, 1, 5]
  );
});

test("13 - Concurrencia real global", async () => {
  await establecer(1, 29);

  const resultados = await Promise.allSettled([
    consumirIntentoDocumental(db, UID),
    consumirIntentoDocumental(db, OTRO),
  ]);

  const exitos = resultados.filter(
    r => r.status === "fulfilled"
  );

  const fallos = resultados.filter(
    r => r.status === "rejected"
  );

  assert.equal(exitos.length, 1);
  assert.equal(fallos.length, 1);

  assert.equal(
    fallos[0].reason.code,
    "resource-exhausted"
  );

  const primero = await totales(UID);
  const segundo = await totales(OTRO);

  assert.equal(primero[0], 1);
  assert.equal(primero[1], 30);

  assert.equal(
    primero[2] + segundo[2],
    1
  );

  assert.equal(
    primero[3] + segundo[3],
    1
  );
});

test("14 - Recuperacion despues de rechazo", async () => {
  await establecer(3, 5);

  await rechazar("resource-exhausted");

  await consumirIntentoDocumental(db, OTRO);

  assert.deepEqual(
    await totales(OTRO),
    [1, 1, 1, 1]
  );
});