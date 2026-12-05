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
  recuperarReservaDocumental,
} = require("./recuperacion_reserva_documental");

const PROYECTO = "demo-studio70-restauracion";
const BASE = "recuperacion-" +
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
  const uid = "prueba_recuperacion_" + randomUUID();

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

function recuperar(registro) {
  return recuperarReservaDocumental(
      app,
      db,
      registro,
  );
}



async function comprobarSinCambios(
    ref,
    control,
    operacion,
    codigo,
) {
  const antes = await ref.get();
  const bloqueoAntes = await control.get();

  await assert.rejects(operacion(), {
    code: codigo,
  });

  const despues = await ref.get();
  const bloqueoDespues = await control.get();

  assert.deepEqual(antes.data(), despues.data());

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
}

test("01 - Recuperacion de archivo integro", async () => {
  const {
    registro,
    ref,
    control,
  } = await nuevaReserva();

  const almacenado = await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  const resultado = await recuperar(registro);

  assert.equal(resultado.correcto, true);
  assert.equal(resultado.recuperado, true);
  assert.equal(resultado.versionId, registro.versionId);

  const datos = (await ref.get()).data();
  const bloqueo = (await control.get()).data();

  assert.equal(
      datos.estadoAlmacenamiento,
      "almacenado",
  );

  assert.equal(datos.estado, "pendiente");

  assert.equal(
      datos.generacionStorage,
      almacenado.generacionStorage,
  );

  assert.equal(datos.sha256, registro.sha256);
  assert.equal(datos.revisadoPor, null);
  assert.equal(datos.fechaRevision, null);
  assert.equal(datos.motivoRechazo, null);
  assert.equal(datos.fechaFallo, null);

  assert.ok(
      datos.fechaAlmacenamiento instanceof Timestamp,
  );

  assert.equal(bloqueo.versionActiva, null);
});

test("02 - Reserva reciente protegida", async () => {
  const {
    registro,
    ref,
    control,
  } = await nuevaReserva(5);

  await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  await comprobarSinCambios(
      ref,
      control,
      () => recuperar(registro),
      "failed-precondition",
  );
});

test("03 - Archivo ausente conserva bloqueo", async () => {
  const {
    registro,
    ref,
    control,
  } = await nuevaReserva();

  await comprobarSinCambios(
      ref,
      control,
      () => recuperar(registro),
      "failed-precondition",
  );

  assert.equal(
      (await control.get()).data().versionActiva,
      registro.versionId,
  );
});

test("04 - Archivo corrupto no recuperado", async () => {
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

  await ref.update({
    sha256: "0".repeat(64),
  });

  await comprobarSinCambios(
      ref,
      control,
      () => recuperar(registro),
      "data-loss",
  );
});

test("05 - Bloqueo de otra version protegido", async () => {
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

  await control.update({
    versionActiva: randomUUID(),
  });

  await comprobarSinCambios(
      ref,
      control,
      () => recuperar(registro),
      "failed-precondition",
  );
});

test("06 - Control inconsistente protegido", async () => {
  const {
    registro,
    ref,
    control,
  } = await nuevaReserva();

  await control.update({
    esquema: 999,
  });

  await comprobarSinCambios(
      ref,
      control,
      () => recuperar(registro),
      "data-loss",
  );
});

test("07 - Documento confirmado no se modifica", async () => {
  const {
    registro,
    ref,
    control,
  } = await nuevaReserva();

  const almacenado = await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  await confirmarVersionDocumental(db, almacenado);

  await comprobarSinCambios(
      ref,
      control,
      () => recuperar(registro),
      "failed-precondition",
  );
});

test("08 - Reserva fallida no se recupera", async () => {
  const {
    registro,
    ref,
    control,
  } = await nuevaReserva();

  await marcarReservaFallida(db, registro);

  await comprobarSinCambios(
      ref,
      control,
      () => recuperar(registro),
      "failed-precondition",
  );
});

test("09 - Identidad alterada rechazada", async () => {
  const {
    registro,
    ref,
    control,
  } = await nuevaReserva();

  await ref.update({
    mensajeroId: "otro_mensajero",
  });

  await comprobarSinCambios(
      ref,
      control,
      () => recuperar(registro),
      "data-loss",
  );
});

test("10 - Dos recuperaciones simultaneas", async () => {
  const {
    registro,
    ref,
    control,
  } = await nuevaReserva();

  const almacenado = await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  const resultados = await Promise.allSettled([
    recuperar(registro),
    recuperar(registro),
  ]);

  const exitos = resultados.filter(
      r => r.status === "fulfilled",
  );

  const errores = resultados.filter(
      r => r.status === "rejected",
  );

  assert.equal(exitos.length, 1);
  assert.equal(errores.length, 1);

  assert.ok(
      ["aborted", "failed-precondition"]
          .includes(errores[0].reason.code),
  );

  const datos = (await ref.get()).data();

  assert.equal(
      datos.estadoAlmacenamiento,
      "almacenado",
  );

  assert.equal(
      datos.generacionStorage,
      almacenado.generacionStorage,
  );

  assert.equal(
      (await control.get()).data().versionActiva,
      null,
  );
});

test("11 - Recuperacion conserva archivo original", async () => {
  const {registro} = await nuevaReserva();

  await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  const archivo = bucket.file(registro.rutaPrivada);

  const [antes] = await archivo.getMetadata();
  const [contenidoAntes] = await archivo.download();

  await recuperar(registro);

  const [despues] = await archivo.getMetadata();
  const [contenidoDespues] = await archivo.download();

  assert.equal(antes.generation, despues.generation);

  assert.equal(
      despues.cacheControl,
      "private, no-store",
  );

  assert.ok(
      !Object.hasOwn(
          despues.metadata || {},
          "firebaseStorageDownloadTokens",
      ),
  );

  assert.deepEqual(contenidoAntes, contenidoDespues);
  assert.deepEqual(contenidoDespues, imagen);
});

test("12 - Recuperacion no permite duplicar documento", async () => {
  const {registro} = await nuevaReserva();

  await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  await recuperar(registro);

  const siguiente = prepararRegistroDocumento(
      registro.mensajeroId,
      registro.tipo,
      imagen,
      null,
  );

  rutas.add(siguiente.rutaPrivada);

  await assert.rejects(
      reservarVersionDocumental(db, siguiente),
      {code: "failed-precondition"},
  );

  const ref = referenciaVersion(db, siguiente);

  assert.equal((await ref.get()).exists, false);
});

test("13 - Confirmacion normal y recuperacion concurrentes", async () => {
  const {
    registro,
    ref,
    control,
  } = await nuevaReserva();

  const almacenado = await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  const resultados = await Promise.allSettled([
    confirmarVersionDocumental(db, almacenado),
    recuperar(registro),
  ]);

  assert.equal(resultados[0].status, "fulfilled");

  if (resultados[1].status === "rejected") {
    assert.ok(
        ["aborted", "failed-precondition"]
            .includes(resultados[1].reason.code),
    );
  }

  const datos = (await ref.get()).data();

  assert.equal(
      datos.estadoAlmacenamiento,
      "almacenado",
  );

  assert.equal(
      datos.generacionStorage,
      almacenado.generacionStorage,
  );

  assert.equal(datos.estado, "pendiente");

  assert.equal(
      (await control.get()).data().versionActiva,
      null,
  );
});

after(async () => {
  try {
    if (bucket) {
      for (const ruta of rutas) {
        assert.ok(
            ruta.startsWith(
                "documentos_privados/prueba_recuperacion_",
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
            uid.startsWith("prueba_recuperacion_"),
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