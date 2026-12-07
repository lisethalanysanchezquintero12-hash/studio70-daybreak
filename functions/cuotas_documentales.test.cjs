const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const {
  getFirestore,
  Timestamp,
} = require("firebase-admin/firestore");

const {
  LIMITES_DOCUMENTALES,
  validarSolicitudCuota,
  contadorValido,
  consumirCuotaDocumental,
} = require("./cuotas_documentales");

const {
  fechaActualColombia,
} = require("./vencimientos_mensajeros");

const {
  verificarEntorno,
} = require("./reservas_documentales");

process.env.FIRESTORE_EMULATOR_HOST =
  "127.0.0.1:8281";

const PROYECTO = "demo-studio70-restauracion";
const BASE_AISLADA = "cuotas-" + randomUUID().replace(/-/g, "");
const MIB = 1024 * 1024;
const FECHA = fechaActualColombia();

const usuarios = [];

let app;
let db;

function nuevoUsuario() {
  const uid = "prueba_cuota_" + randomUUID();
  usuarios.push(uid);
  return uid;
}

function referencia(uid, fecha = FECHA) {
  return db.collection("cuotas_documentales")
    .doc(uid)
    .collection("dias")
    .doc(fecha);
}

async function consumir(uid, tipo = "soat", tamano = 100) {
  return consumirCuotaDocumental(
    db, uid, tipo, tamano
  );
}

async function datos(uid) {
  const snapshot = await referencia(uid).get();

  assert.equal(snapshot.exists, true);

  return snapshot.data();
}

before(async () => {
  app = initializeApp({
    projectId: PROYECTO,
  });

  db = getFirestore(app, BASE_AISLADA);

  verificarEntorno(db);
  assert.equal(db.projectId, PROYECTO);
  assert.equal(db.databaseId, BASE_AISLADA);
  assert.equal((await db.listCollections()).length, 0);
  console.log("Base aislada:", BASE_AISLADA);
});

after(async () => {
  if (!app) return;

  try {
    if (db) {
      verificarEntorno(db);
      assert.equal(db.projectId, PROYECTO);
      assert.equal(db.databaseId, BASE_AISLADA);

      for (const uid of usuarios) {
        const snapshot = await db
          .collection("cuotas_documentales")
          .doc(uid)
          .collection("dias")
          .get();

        for (const documento of snapshot.docs) {
          await documento.ref.delete();
        }

        const restante = await db
          .collection("cuotas_documentales")
          .doc(uid)
          .collection("dias")
          .get();

        assert.equal(restante.empty, true);
      }

      assert.equal((await db.listCollections()).length, 0);
      console.log("Base aislada vacia:", BASE_AISLADA);
      console.log("Cuotas ficticias eliminadas");
    }
  } finally {
    await deleteApp(app);
  }
});

test("01 - Limites documentales correctos", () => {
  assert.deepEqual(LIMITES_DOCUMENTALES, {
    SUBIDAS_DIARIAS: 20,
    SUBIDAS_POR_TIPO: 5,
    BYTES_DIARIOS: 50 * MIB,
    BYTES_POR_ARCHIVO: 5 * MIB,
  });
});

test("02 - Solicitud valida aceptada", () => {
  assert.doesNotThrow(
    () => validarSolicitudCuota(
      nuevoUsuario(), "soat", 100
    )
  );
});

test("03 - UID invalido rechazado", () => {
  assert.throws(
    () => validarSolicitudCuota(
      "../otro", "soat", 100
    ),
    {code: "invalid-argument"}
  );
});

test("04 - Tipo documental desconocido rechazado", () => {
  assert.throws(
    () => validarSolicitudCuota(
      nuevoUsuario(), "desconocido", 100
    ),
    {code: "invalid-argument"}
  );
});

test("05 - Archivo vacio rechazado", () => {
  assert.throws(
    () => validarSolicitudCuota(
      nuevoUsuario(), "soat", 0
    ),
    {code: "invalid-argument"}
  );
});

test("06 - Tamano negativo rechazado", () => {
  assert.throws(
    () => validarSolicitudCuota(
      nuevoUsuario(), "soat", -1
    ),
    {code: "invalid-argument"}
  );
});

test("07 - Tamano decimal rechazado", () => {
  assert.throws(
    () => validarSolicitudCuota(
      nuevoUsuario(), "soat", 1.5
    ),
    {code: "invalid-argument"}
  );
});

test("08 - Archivo superior a 5 MiB rechazado", () => {
  assert.throws(
    () => validarSolicitudCuota(
      nuevoUsuario(), "soat", 5 * MIB + 1
    ),
    {code: "invalid-argument"}
  );
});

test("09 - Archivo de exactamente 5 MiB aceptado", () => {
  assert.doesNotThrow(
    () => validarSolicitudCuota(
      nuevoUsuario(), "soat", 5 * MIB
    )
  );
});

test("10 - Validacion de contadores", () => {
  assert.equal(contadorValido(0), true);
  assert.equal(contadorValido(20), true);

  for (const valor of [
    -1, 1.5, NaN, Infinity, "5", null
  ]) {
    assert.equal(contadorValido(valor), false);
  }
});

test("11 - Primera subida crea contador correcto", async () => {
  const uid = nuevoUsuario();

  const resultado = await consumir(uid);

  assert.equal(resultado.fecha, FECHA);
  assert.equal(resultado.subidasRestantes, 19);
  assert.equal(resultado.subidasTipoRestantes, 4);
  assert.equal(resultado.bytesRestantes, 50 * MIB - 100);

  const registro = await datos(uid);

  assert.equal(registro.mensajeroId, uid);
  assert.equal(registro.subidas, 1);
  assert.equal(registro.bytes, 100);
  assert.equal(registro.porTipo.soat, 1);
  assert.ok(
    registro.ultimaActualizacion instanceof Timestamp
  );
});

test("12 - Segunda subida acumula correctamente", async () => {
  const uid = nuevoUsuario();

  await consumir(uid, "soat", 100);
  await consumir(uid, "soat", 200);

  const registro = await datos(uid);

  assert.equal(registro.subidas, 2);
  assert.equal(registro.bytes, 300);
  assert.equal(registro.porTipo.soat, 2);
});

test("13 - Tipos documentales independientes", async () => {
  const uid = nuevoUsuario();

  await consumir(uid, "soat");
  await consumir(uid, "foto_perfil");

  const registro = await datos(uid);

  assert.equal(registro.subidas, 2);
  assert.equal(registro.porTipo.soat, 1);
  assert.equal(registro.porTipo.foto_perfil, 1);
});

test("14 - Cinco subidas por tipo permitidas", async () => {
  const uid = nuevoUsuario();

  for (let i = 0; i < 5; i++) {
    await consumir(uid);
  }

  assert.equal((await datos(uid)).porTipo.soat, 5);
});

test("15 - Sexta subida del mismo tipo rechazada", async () => {
  const uid = nuevoUsuario();

  for (let i = 0; i < 5; i++) {
    await consumir(uid);
  }

  const antes = await datos(uid);

  await assert.rejects(
    () => consumir(uid),
    {code: "resource-exhausted"}
  );

  assert.deepEqual(await datos(uid), antes);
});

test("16 - Otro tipo disponible despues de alcanzar limite", async () => {
  const uid = nuevoUsuario();

  for (let i = 0; i < 5; i++) {
    await consumir(uid, "soat");
  }

  await consumir(uid, "foto_perfil");

  assert.equal((await datos(uid)).subidas, 6);
});

test("17 - Veinte subidas diarias permitidas", async () => {
  const uid = nuevoUsuario();

  for (const tipo of [
    "soat",
    "foto_perfil",
    "cedula_frontal",
    "cedula_trasera",
  ]) {
    for (let i = 0; i < 5; i++) {
      await consumir(uid, tipo);
    }
  }

  assert.equal((await datos(uid)).subidas, 20);
});

test("18 - Subida numero 21 rechazada", async () => {
  const uid = nuevoUsuario();

  for (const tipo of [
    "soat",
    "foto_perfil",
    "cedula_frontal",
    "cedula_trasera",
  ]) {
    for (let i = 0; i < 5; i++) {
      await consumir(uid, tipo);
    }
  }

  const antes = await datos(uid);

  await assert.rejects(
    () => consumir(uid, "licencia_conduccion"),
    {code: "resource-exhausted"}
  );

  assert.deepEqual(await datos(uid), antes);
});

test("19 - Exactamente 50 MiB diarios permitidos", async () => {
  const uid = nuevoUsuario();

  for (const tipo of ["soat", "foto_perfil"]) {
    for (let i = 0; i < 5; i++) {
      await consumir(uid, tipo, 5 * MIB);
    }
  }

  assert.equal((await datos(uid)).bytes, 50 * MIB);
});

test("20 - Exceso de volumen diario rechazado", async () => {
  const uid = nuevoUsuario();

  for (const tipo of ["soat", "foto_perfil"]) {
    for (let i = 0; i < 5; i++) {
      await consumir(uid, tipo, 5 * MIB);
    }
  }

  const antes = await datos(uid);

  await assert.rejects(
    () => consumir(uid, "cedula_frontal", 1),
    {code: "resource-exhausted"}
  );

  assert.deepEqual(await datos(uid), antes);
});

test("21 - Cuotas independientes entre mensajeros", async () => {
  const primero = nuevoUsuario();
  const segundo = nuevoUsuario();

  await consumir(primero, "soat", 100);
  await consumir(segundo, "soat", 200);

  assert.equal((await datos(primero)).bytes, 100);
  assert.equal((await datos(segundo)).bytes, 200);
});

test("22 - Solicitudes simultaneas no superan limite por tipo", async () => {
  const uid = nuevoUsuario();

  for (let i = 0; i < 4; i++) {
    await consumir(uid);
  }

  const resultados = await Promise.allSettled([
    consumir(uid),
    consumir(uid),
  ]);

  assert.equal(
    resultados.filter(
      r => r.status === "fulfilled"
    ).length, 1
  );

  const rechazados = resultados.filter(
    r => r.status === "rejected"
  );

  assert.equal(rechazados.length, 1);
  assert.equal(
    rechazados[0].reason.code,
    "resource-exhausted"
  );

  assert.equal((await datos(uid)).subidas, 5);
});

test("23 - Solicitudes simultaneas no superan volumen diario", async () => {
  const uid = nuevoUsuario();

  for (let i = 0; i < 5; i++) {
    await consumir(uid, "soat", 5 * MIB);
  }

  for (let i = 0; i < 4; i++) {
    await consumir(uid, "foto_perfil", 5 * MIB);
  }

  const resultados = await Promise.allSettled([
    consumir(uid, "cedula_frontal", 5 * MIB),
    consumir(uid, "cedula_trasera", 5 * MIB),
  ]);

  assert.equal(
    resultados.filter(
      r => r.status === "fulfilled"
    ).length, 1
  );

  const rechazados = resultados.filter(
    r => r.status === "rejected"
  );

  assert.equal(rechazados.length, 1);
  assert.equal(
    rechazados[0].reason.code,
    "resource-exhausted"
  );

  assert.equal((await datos(uid)).bytes, 50 * MIB);
});

test("24 - Contador negativo manipulado detectado", async () => {
  const uid = nuevoUsuario();

  await consumir(uid);

  await referencia(uid).update({
    subidas: -1,
  });

  await assert.rejects(
    () => consumir(uid),
    {code: "data-loss"}
  );
});

test("25 - Contador por tipo inconsistente detectado", async () => {
  const uid = nuevoUsuario();

  await consumir(uid);

  await referencia(uid).update({
    porTipo: {soat: 3},
  });

  await assert.rejects(
    () => consumir(uid),
    {code: "data-loss"}
  );
});

test("26 - Propietario manipulado detectado", async () => {
  const uid = nuevoUsuario();

  await consumir(uid);

  await referencia(uid).update({
    mensajeroId: nuevoUsuario(),
  });

  await assert.rejects(
    () => consumir(uid),
    {code: "data-loss"}
  );
});

test("27 - Fecha manipulada detectada", async () => {
  const uid = nuevoUsuario();

  await consumir(uid);

  await referencia(uid).update({
    fecha: "2000-01-01",
  });

  await assert.rejects(
    () => consumir(uid),
    {code: "data-loss"}
  );
});

test("28 - Cuota de otro dia no afecta cuota actual", async () => {
  const uid = nuevoUsuario();

  await referencia(uid, "2000-01-01").set({
    mensajeroId: uid,
    fecha: "2000-01-01",
    subidas: 20,
    bytes: 50 * MIB,
    porTipo: {
      soat: 5,
      foto_perfil: 5,
      cedula_frontal: 5,
      cedula_trasera: 5,
    },
  });

  const resultado = await consumir(uid);

  assert.equal(resultado.subidasRestantes, 19);
  assert.equal((await datos(uid)).subidas, 1);

  const anterior = await referencia(
    uid, "2000-01-01"
  ).get();

  assert.equal(anterior.data().subidas, 20);
});

test("29 - Cambio de fecha a medianoche de Colombia", () => {
  assert.equal(
    fechaActualColombia(
      new Date("2026-12-05T04:59:59Z")
    ),
    "2026-12-04"
  );

  assert.equal(
    fechaActualColombia(
      new Date("2026-12-05T05:00:00Z")
    ),
    "2026-12-05"
  );
});

test("30 - Solicitud invalida no crea contador", async () => {
  const uid = nuevoUsuario();

  await assert.rejects(
    () => consumir(uid, "soat", 0),
    {code: "invalid-argument"}
  );

  assert.equal(
    (await referencia(uid).get()).exists,
    false
  );
});

test("31 - Proyecto externo rechazado", async () => {
  await assert.rejects(
    () => consumirCuotaDocumental(
      {projectId: "proyecto-externo"},
      nuevoUsuario(),
      "soat",
      100
    ),
    {code: "failed-precondition"}
  );
});

test("32 - Operacion sin emulador rechazada", async () => {
  const anterior = process.env.FIRESTORE_EMULATOR_HOST;

  try {
    delete process.env.FIRESTORE_EMULATOR_HOST;

    await assert.rejects(
      () => consumir(nuevoUsuario()),
      {code: "failed-precondition"}
    );
  } finally {
    process.env.FIRESTORE_EMULATOR_HOST = anterior;
  }
});
