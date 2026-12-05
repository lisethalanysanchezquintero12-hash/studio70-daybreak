"use strict";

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
  prepararRegistroDocumento,
} = require("./registros_documentales");

const {
  verificarEntorno,
  referenciaVersion,
  reservarVersionDocumental,
  confirmarVersionDocumental,
  marcarReservaFallida,
} = require("./reservas_documentales");

const PROYECTO = "demo-studio70-restauracion";

process.env.FIRESTORE_EMULATOR_HOST =
  "127.0.0.1:8281";

const BASE = "renovacion-" +
  randomUUID().replace(/-/g, "");

const PDF = Buffer.from(
    "%PDF-1.7\nDocumento ficticio\n%%EOF",
);

const GENERACION = "1796398165272";
const FUTURO = "2099-12-31";
const VENCIDO = "2000-01-01";

const usuarios = new Set();

let app;
let db;

function nuevoRegistro(
    uid = "prueba_renovacion_" + randomUUID(),
    fecha = FUTURO,
) {
  usuarios.add(uid);

  return prepararRegistroDocumento(
      uid,
      "soat",
      PDF,
      fecha,
  );
}

function referencia(registro) {
  return referenciaVersion(db, registro);
}

function control(registro) {
  return referencia(registro).parent.parent;
}

async function almacenar(registro) {
  await reservarVersionDocumental(db, registro);

  await confirmarVersionDocumental(db, {
    ...registro,
    generacionStorage: GENERACION,
  });

  return registro;
}

async function anterior(
    estado = "pendiente",
    fecha = FUTURO,
) {
  const registro = await almacenar(nuevoRegistro());

  // Simulacion de un documento historico.
  // Exclusivamente en la base aislada de pruebas.
  await referencia(registro).update({
    estado,
    fechaVencimiento: fecha,
    motivoRechazo: estado === "rechazado" ?
      "Documento ficticio no legible." : null,
    revisadoPor: estado === "pendiente" ?
      null : "administrador_ficticio",
    fechaRevision: estado === "pendiente" ?
      null : Timestamp.now(),
  });

  return registro;
}

async function comprobarBloqueo(registro, codigo) {
  const refControl = control(registro);
  const antes = await refControl.get();

  await assert.rejects(
      () => reservarVersionDocumental(db, registro),
      {code: codigo},
  );

  assert.equal(
      (await referencia(registro).get()).exists,
      false,
  );

  const despues = await refControl.get();

  assert.equal(despues.exists, antes.exists);

  if (antes.exists) {
    assert.deepEqual(
        despues.data(),
        antes.data(),
    );

    assert.ok(
        antes.updateTime.isEqual(despues.updateTime),
    );
  }
}

before(() => {
  app = initializeApp({
    projectId: PROYECTO,
  });

  db = getFirestore(app, BASE);

  verificarEntorno(db);

  assert.ok(BASE.startsWith("renovacion-"));

  console.log("Base aislada:", BASE);
});

after(async () => {
  if (!app) return;

  try {
    if (db) {
      verificarEntorno(db);

      for (const uid of usuarios) {
        const ref = db
            .collection("documentacion_mensajeros")
            .doc(uid);

        await db.recursiveDelete(ref);
      }

      console.log("Registros ficticios eliminados");
    }
  } finally {
    await deleteApp(app);
  }
});

test("01 - Primer envio vigente permitido", async () => {
  const registro = await almacenar(nuevoRegistro());

  const datos = (await referencia(registro).get()).data();

  assert.equal(datos.estado, "pendiente");
  assert.equal(datos.estadoAlmacenamiento, "almacenado");

  assert.equal(
      (await control(registro).get()).data().versionActiva,
      null,
  );
});

test("02 - Primer envio vencido bloqueado", async () => {
  await comprobarBloqueo(
      nuevoRegistro(undefined, VENCIDO),
      "invalid-argument",
  );
});

test("03 - Documento pendiente bloquea otra version", async () => {
  const previo = await anterior("pendiente");

  await comprobarBloqueo(
      nuevoRegistro(previo.mensajeroId),
      "failed-precondition",
  );
});

test("04 - Pendiente vencido tambien bloqueado", async () => {
  const previo = await anterior("pendiente", VENCIDO);

  await comprobarBloqueo(
      nuevoRegistro(previo.mensajeroId),
      "failed-precondition",
  );
});

test("05 - Documento rechazado permite correccion", async () => {
  const previo = await anterior("rechazado");

  const nuevo = await almacenar(
      nuevoRegistro(previo.mensajeroId),
  );

  assert.notEqual(nuevo.versionId, previo.versionId);

  assert.equal(
      (await referencia(nuevo).get()).data().estado,
      "pendiente",
  );
});

test("06 - Aprobado vigente protegido", async () => {
  const previo = await anterior("aprobado");

  await comprobarBloqueo(
      nuevoRegistro(previo.mensajeroId),
      "failed-precondition",
  );
});

test("07 - Aprobado vencido permite renovacion", async () => {
  const previo = await anterior("aprobado", VENCIDO);

  const nuevo = await almacenar(
      nuevoRegistro(previo.mensajeroId),
  );

  const datos = (await referencia(nuevo).get()).data();

  assert.equal(datos.estado, "pendiente");
  assert.equal(datos.fechaVencimiento, FUTURO);
  assert.equal(datos.revisadoPor, null);
  assert.equal(datos.fechaRevision, null);
  assert.equal(datos.motivoRechazo, null);
});

test("08 - Correccion con fecha vencida bloqueada", async () => {
  const previo = await anterior("rechazado");

  await comprobarBloqueo(
      nuevoRegistro(previo.mensajeroId, VENCIDO),
      "invalid-argument",
  );
});

test("09 - Renovacion conserva historial anterior", async () => {
  const previo = await anterior("rechazado");

  const antes = await referencia(previo).get();

  await almacenar(
      nuevoRegistro(previo.mensajeroId),
  );

  const despues = await referencia(previo).get();

  assert.deepEqual(despues.data(), antes.data());

  assert.ok(
      antes.updateTime.isEqual(despues.updateTime),
  );

  assert.equal(despues.data().estado, "rechazado");

  const versiones = await referencia(previo).parent.get();

  assert.equal(versiones.size, 2);
});

test("10 - Dos correcciones simultaneas bloqueadas", async () => {
  const previo = await anterior("rechazado");

  const primero = nuevoRegistro(previo.mensajeroId);
  const segundo = nuevoRegistro(previo.mensajeroId);

  const resultados = await Promise.allSettled([
    reservarVersionDocumental(db, primero),
    reservarVersionDocumental(db, segundo),
  ]);

  assert.equal(
      resultados.filter(r => r.status === "fulfilled").length,
      1,
  );

  const errores = resultados.filter(
      r => r.status === "rejected",
  );

  assert.equal(errores.length, 1);
  assert.equal(errores[0].reason.code, "failed-precondition");

  const ganador = resultados[0].status === "fulfilled" ?
    primero : segundo;

  const perdedor = ganador === primero ?
    segundo : primero;

  assert.equal(
      (await referencia(perdedor).get()).exists,
      false,
  );

  await confirmarVersionDocumental(db, {
    ...ganador,
    generacionStorage: GENERACION,
  });

  await comprobarBloqueo(
      perdedor,
      "failed-precondition",
  );

  assert.equal(
      (await referencia(previo).get()).data().estado,
      "rechazado",
  );
});

test("11 - Correccion fallida permite nuevo intento", async () => {
  const previo = await anterior("rechazado");

  const fallido = nuevoRegistro(previo.mensajeroId);

  await reservarVersionDocumental(db, fallido);
  await marcarReservaFallida(db, fallido);

  const nuevo = await almacenar(
      nuevoRegistro(previo.mensajeroId),
  );

  assert.equal(
      (await referencia(fallido).get()).data().estadoAlmacenamiento,
      "fallido",
  );

  assert.equal(
      (await referencia(nuevo).get()).data().estado,
      "pendiente",
  );

  assert.equal(
      (await referencia(previo).get()).data().estado,
      "rechazado",
  );
});

test("12 - Historial corrupto bloquea renovacion", async () => {
  const previo = await anterior("rechazado");

  await referencia(previo).update({
    sha256: "huella-invalida",
  });

  await comprobarBloqueo(
      nuevoRegistro(previo.mensajeroId),
      "data-loss",
  );
});