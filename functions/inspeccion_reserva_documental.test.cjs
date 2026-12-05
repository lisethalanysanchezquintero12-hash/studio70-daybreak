"use strict";

const {
  test,
  before,
  after,
} = require("node:test");

const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const {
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
  inspeccionarArchivoReservado,
} = require("./inspeccion_reserva_documental");

const PROYECTO = "demo-studio70-restauracion";
const UID = "prueba_inspeccion_" + randomUUID();

let app;
let bucket;
let imagen;

const rutas = new Set();

before(async () => {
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
  }, UID);

  bucket = obtenerBucketPrivado(app);

  imagen = await sharp({
    create: {
      width: 800,
      height: 600,
      channels: 3,
      background: "#ffffff",
    },
  }).jpeg().toBuffer();
});

function nuevaReserva(minutos = 20) {
  const preliminar = prepararRegistroDocumento(
      UID,
      "foto_perfil",
      imagen,
      null,
  );

  rutas.add(preliminar.rutaPrivada);

  return {
    preliminar,
    reserva: {
      ...preliminar,
      estadoAlmacenamiento: "reservado",
      generacionStorage: null,
      fechaReserva: Timestamp.fromMillis(
          Date.now() - minutos * 60000,
      ),
      fechaAlmacenamiento: null,
      fechaFallo: null,
    },
  };
}

test("01 - Reserva reciente protegida", async () => {
  const {reserva} = nuevaReserva(5);

  await assert.rejects(
      inspeccionarArchivoReservado(app, reserva),
      {code: "failed-precondition"},
  );
});

test("02 - Archivo ausente identificado", async () => {
  const {reserva} = nuevaReserva();

  const resultado =
    await inspeccionarArchivoReservado(app, reserva);

  assert.deepEqual(resultado, {
    versionId: reserva.versionId,
    resultado: "ausente",
    generacionStorage: null,
  });
});

test("03 - Archivo integro verificado", async () => {
  const {preliminar, reserva} = nuevaReserva();

  const almacenado = await guardarVersionPreparada(
      app,
      preliminar,
      imagen,
  );

  const resultado =
    await inspeccionarArchivoReservado(app, reserva);

  assert.deepEqual(resultado, {
    versionId: reserva.versionId,
    resultado: "verificado",
    generacionStorage: almacenado.generacionStorage,
  });
});

test("04 - Ruta manipulada rechazada", async () => {
  const {reserva} = nuevaReserva();

  reserva.rutaPrivada += ".alterado";

  await assert.rejects(
      inspeccionarArchivoReservado(app, reserva),
      {code: "invalid-argument"},
  );
});

test("05 - Huella diferente rechazada", async () => {
  const {preliminar, reserva} = nuevaReserva();

  await guardarVersionPreparada(
      app, preliminar, imagen,
  );

  reserva.sha256 = "0".repeat(64);

  await assert.rejects(
      inspeccionarArchivoReservado(app, reserva),
      {code: "data-loss"},
  );
});

test("06 - Tamano inconsistente rechazado", async () => {
  const {preliminar, reserva} = nuevaReserva();

  await guardarVersionPreparada(
      app, preliminar, imagen,
  );

  reserva.tamano += 1;

  await assert.rejects(
      inspeccionarArchivoReservado(app, reserva),
      {code: "data-loss"},
  );
});

test("07 - Token publico rechazado", async () => {
  const {preliminar, reserva} = nuevaReserva();

  await guardarVersionPreparada(
      app, preliminar, imagen,
  );

  await bucket.file(
      preliminar.rutaPrivada,
  ).setMetadata({
    metadata: {
      firebaseStorageDownloadTokens: randomUUID(),
    },
  });

  await assert.rejects(
      inspeccionarArchivoReservado(app, reserva),
      {code: "data-loss"},
  );
});

test("08 - Cache publica rechazada", async () => {
  const {preliminar, reserva} = nuevaReserva();

  await guardarVersionPreparada(
      app, preliminar, imagen,
  );

  await bucket.file(
      preliminar.rutaPrivada,
  ).setMetadata({
    cacheControl: "public, max-age=3600",
  });

  await assert.rejects(
      inspeccionarArchivoReservado(app, reserva),
      {code: "data-loss"},
  );
});

test("09 - Generacion previa rechazada", async () => {
  const {reserva} = nuevaReserva();

  reserva.generacionStorage = "123456";

  await assert.rejects(
      inspeccionarArchivoReservado(app, reserva),
      {code: "data-loss"},
  );
});

test("10 - Documento almacenado protegido", async () => {
  const {reserva} = nuevaReserva();

  reserva.estadoAlmacenamiento = "almacenado";

  await assert.rejects(
      inspeccionarArchivoReservado(app, reserva),
      {code: "failed-precondition"},
  );
});

test("11 - Vencimiento inconsistente rechazado", async () => {
  const {reserva} = nuevaReserva();

  reserva.requiereVencimiento = true;

  await assert.rejects(
      inspeccionarArchivoReservado(app, reserva),
      {code: "data-loss"},
  );
});

test("12 - Inspeccion no modifica el archivo", async () => {
  const {preliminar, reserva} = nuevaReserva();

  await guardarVersionPreparada(
      app, preliminar, imagen,
  );

  const archivo = bucket.file(
      preliminar.rutaPrivada,
  );

  const [antes] = await archivo.getMetadata();

  const copia = {...reserva};

  await inspeccionarArchivoReservado(app, reserva);

  const [despues] = await archivo.getMetadata();

  assert.deepEqual(reserva, copia);
  assert.equal(despues.generation, antes.generation);
  assert.equal(despues.metageneration, antes.metageneration);
  assert.equal(despues.md5Hash, antes.md5Hash);
});

after(async () => {
  try {
    if (bucket) {
      for (const ruta of rutas) {
        assert.ok(
            ruta.startsWith(
                "documentos_privados/" + UID + "/",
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

      console.log("Archivos ficticios eliminados");
    }
  } finally {
    if (Buffer.isBuffer(imagen)) {
      imagen.fill(0);
    }

    if (app) {
      await deleteApp(app);
    }
  }
});