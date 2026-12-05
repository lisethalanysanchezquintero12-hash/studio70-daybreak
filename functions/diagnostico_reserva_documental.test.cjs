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

const sharp = require("sharp");

const {
  prepararRegistroDocumento,
} = require("./registros_documentales");

const {
  obtenerBucketPrivado,
  guardarVersionPreparada,
} = require("./almacenamiento_documental");

const {
  referenciaVersion,
  reservarVersionDocumental,
  confirmarVersionDocumental,
  marcarReservaFallida,
} = require("./reservas_documentales");

const {
  referenciaControlRenovacion,
} = require("./control_renovacion_documental");

const {
  diagnosticarReservaDocumental,
} = require("./diagnostico_reserva_documental");

const PROYECTO = "demo-studio70-restauracion";
const BASE = "diagnostico-" +
  randomUUID().replaceAll("-", "");

let app;
let db;
let bucket;
let imagen;

const usuarios = new Set();
const rutas = new Set();

before(async () => {
  assert.equal(
      process.env.FIRESTORE_EMULATOR_HOST,
      "127.0.0.1:8281",
  );

  assert.equal(
      process.env.STORAGE_EMULATOR_HOST,
      "http://127.0.0.1:9198",
  );

  assert.equal(
      process.env.FIREBASE_STORAGE_EMULATOR_HOST,
      "127.0.0.1:9198",
  );

  app = initializeApp({
    projectId: PROYECTO,
    storageBucket: PROYECTO + ".appspot.com",
  }, BASE);

  db = getFirestore(app, BASE);
  bucket = obtenerBucketPrivado(app);

  imagen = await sharp({
    create: {
      width: 800,
      height: 600,
      channels: 3,
      background: "#ffffff",
    },
  }).jpeg().toBuffer();

  console.log("Base aislada:", BASE);
});

async function nuevaReserva(minutos = 20) {
  const uid = "prueba_diagnostico_" + randomUUID();

  usuarios.add(uid);

  const registro = prepararRegistroDocumento(
      uid,
      "foto_perfil",
      imagen,
      null,
  );

  rutas.add(registro.rutaPrivada);

  await reservarVersionDocumental(db, registro);

  const ref = referenciaVersion(db, registro);

  await ref.update({
    fechaReserva: Timestamp.fromMillis(
        Date.now() - minutos * 60000,
    ),
  });

  const control = referenciaControlRenovacion(
      db,
      uid,
      registro.tipo,
  );

  return {registro, ref, control};
}

function diagnosticar(registro) {
  return diagnosticarReservaDocumental(
      app,
      db,
      registro,
  );
}

test("01 - Reserva reciente protegida", async () => {
  const {registro} = await nuevaReserva(5);

  await assert.rejects(
      diagnosticar(registro),
      {code: "failed-precondition"},
  );
});

test("02 - Reserva antigua sin archivo", async () => {
  const {registro, control} = await nuevaReserva();

  const resultado = await diagnosticar(registro);

  assert.equal(resultado.resultado, "ausente");
  assert.equal(resultado.generacionStorage, null);
  assert.equal(resultado.permiteLiberacionAutomatica, false);

  const bloqueo = (await control.get()).data();

  assert.equal(
      bloqueo.versionActiva,
      registro.versionId,
  );
});

test("03 - Archivo existente e integro", async () => {
  const {registro} = await nuevaReserva();

  const almacenado = await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  const resultado = await diagnosticar(registro);

  assert.equal(resultado.resultado, "verificado");

  assert.equal(
      resultado.generacionStorage,
      almacenado.generacionStorage,
  );

  assert.equal(
      resultado.estadoAlmacenamiento,
      "reservado",
  );

  assert.equal(
      resultado.permiteLiberacionAutomatica,
      false,
  );
});

test("04 - Reserva inexistente rechazada", async () => {
  const registro = prepararRegistroDocumento(
      "prueba_inexistente_" + randomUUID(),
      "foto_perfil",
      imagen,
      null,
  );

  await assert.rejects(
      diagnosticar(registro),
      {code: "not-found"},
  );
});

test("05 - Reserva sin bloqueo rechazada", async () => {
  const {registro, control} = await nuevaReserva();

  await control.update({
    versionActiva: null,
  });

  await assert.rejects(
      diagnosticar(registro),
      {code: "failed-precondition"},
  );
});

test("06 - Bloqueo de otra version rechazado", async () => {
  const {registro, control} = await nuevaReserva();

  await control.update({
    versionActiva: randomUUID(),
  });

  await assert.rejects(
      diagnosticar(registro),
      {code: "failed-precondition"},
  );
});

test("07 - Control inconsistente rechazado", async () => {
  const {registro, control} = await nuevaReserva();

  await control.update({
    esquema: 999,
  });

  await assert.rejects(
      diagnosticar(registro),
      {code: "data-loss"},
  );
});

test("08 - Documento confirmado protegido", async () => {
  const {registro} = await nuevaReserva();

  const almacenado = await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  await confirmarVersionDocumental(
      db,
      almacenado,
  );

  await assert.rejects(
      diagnosticar(registro),
      {code: "failed-precondition"},
  );
});

test("09 - Reserva fallida protegida", async () => {
  const {registro} = await nuevaReserva();

  await marcarReservaFallida(db, registro);

  await assert.rejects(
      diagnosticar(registro),
      {code: "failed-precondition"},
  );
});

test("10 - Identidad alterada rechazada", async () => {
  const {registro, ref} = await nuevaReserva();

  await ref.update({
    mensajeroId: "otro_mensajero",
  });

  await assert.rejects(
      diagnosticar(registro),
      {code: "data-loss"},
  );
});

test("11 - Archivo con huella incorrecta", async () => {
  const {registro, ref} = await nuevaReserva();

  await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  await ref.update({
    sha256: "0".repeat(64),
  });

  await assert.rejects(
      diagnosticar(registro),
      {code: "data-loss"},
  );
});

test("12 - Diagnostico conserva registro y bloqueo", async () => {
  const {
    registro,
    ref,
    control,
  } = await nuevaReserva();

  await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  const antes = await ref.get();
  const bloqueoAntes = await control.get();

  await diagnosticar(registro);

  const despues = await ref.get();
  const bloqueoDespues = await control.get();

  assert.deepEqual(
      antes.data(),
      despues.data(),
  );

  assert.deepEqual(
      bloqueoAntes.data(),
      bloqueoDespues.data(),
  );

  assert.ok(
      antes.updateTime.isEqual(despues.updateTime),
  );

  assert.ok(
      bloqueoAntes.updateTime.isEqual(
          bloqueoDespues.updateTime,
      ),
  );
});

after(async () => {
  try {
    if (bucket) {
      for (const ruta of rutas) {
        assert.ok(
            ruta.startsWith(
                "documentos_privados/prueba_diagnostico_",
            ),
        );

        try {
          await bucket.file(ruta).delete();
        } catch (error) {
          if (error.code !== 404) {
            throw error;
          }
        }
      }
    }

    if (db) {
      for (const uid of usuarios) {
        assert.ok(
            uid.startsWith("prueba_diagnostico_"),
        );

        await db.recursiveDelete(
            db.collection("documentacion_mensajeros")
                .doc(uid),
        );
      }
    }

    console.log("Datos ficticios eliminados");
  } finally {
    if (Buffer.isBuffer(imagen)) {
      imagen.fill(0);
    }

    if (db) {
      await db.terminate();
    }

    if (app) {
      await deleteApp(app);
    }
  }
});