const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const {
  obtenerBucketPrivado,
  generacionValida,
  verificarMetadata,
  verificarIntegridad,
  guardarDocumentoPrivado,
  guardarVersionPreparada,
  leerDocumentoPrivado,
} = require("./almacenamiento_documental");

const {
  prepararRegistroDocumento,
} = require("./registros_documentales");

const PROYECTO = "demo-studio70-restauracion";
const BUCKET = "demo-studio70-restauracion.appspot.com";

process.env.STORAGE_EMULATOR_HOST =
  "http://127.0.0.1:9198";

process.env.FIREBASE_STORAGE_EMULATOR_HOST =
  "127.0.0.1:9198";

const UID = "prueba_storage_" + randomUUID();

const FOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=",
  "base64"
);

const PDF = Buffer.from("%PDF-1.7\nDocumento ficticio\n%%EOF");

let app;
let bucket;
let registroFoto;
let registroSoat;
let segundaVersion;

before(async () => {
  app = initializeApp({
    projectId: PROYECTO,
    storageBucket: BUCKET,
  });

  bucket = obtenerBucketPrivado(app);
});

after(async () => {
  if (!app) return;

  try {
    if (bucket) {
      const [archivos] = await bucket.getFiles({
        prefix: `documentos_privados/${UID}/`,
      });

      for (const archivo of archivos) {
        await archivo.delete({
          ignoreNotFound: true,
        });
      }

      console.log("Archivos ficticios eliminados");
    }
  } finally {
    await deleteApp(app);
  }
});

test("01 - Bucket local autorizado", () => {
  assert.equal(bucket.name, BUCKET);
});

test("02 - Proyecto externo rechazado", () => {
  assert.throws(
    () => obtenerBucketPrivado({
      options: {projectId: "proyecto-no-autorizado"},
    }),
    {code: "failed-precondition"}
  );
});

test("03 - Aplicacion nula rechazada", () => {
  assert.throws(
    () => obtenerBucketPrivado(null),
    {code: "failed-precondition"}
  );
});

test("04 - Conexion sin emulador rechazada", () => {
  const anterior = process.env.STORAGE_EMULATOR_HOST;

  try {
    delete process.env.STORAGE_EMULATOR_HOST;

    assert.throws(
      () => obtenerBucketPrivado(app),
      {code: "failed-precondition"}
    );
  } finally {
    process.env.STORAGE_EMULATOR_HOST = anterior;
  }
});

test("05 - Generacion valida aceptada", () => {
  assert.equal(generacionValida("1764840000000000"), true);
});

test("06 - Generaciones invalidas rechazadas", () => {
  for (const valor of [
    null, undefined, "", "0", "-1", "abc", 123,
  ]) {
    assert.equal(generacionValida(valor), false);
  }
});

test("07 - Guardar fotografia privada", async () => {
  registroFoto = await guardarDocumentoPrivado(
    app, UID, "foto_perfil", FOTO, null
  );

  assert.equal(registroFoto.estado, "pendiente");
  assert.equal(registroFoto.formato, "image/png");
  assert.equal(registroFoto.tamano, FOTO.length);
  assert.equal(
    generacionValida(registroFoto.generacionStorage),
    true
  );
});

test("08 - Recuperar fotografia original", async () => {
  const contenido = await leerDocumentoPrivado(
    app, registroFoto
  );

  assert.deepEqual(contenido, FOTO);
});

test("09 - Fotografia sin token de descarga", async () => {
  const [metadata] = await bucket
    .file(registroFoto.rutaPrivada)
    .getMetadata();

  assert.equal(
    Object.hasOwn(
      metadata.metadata || {},
      "firebaseStorageDownloadTokens"
    ),
    false
  );
});

test("10 - Acceso publico bloqueado", async () => {
  const url =
    "http://127.0.0.1:9198/v0/b/" +
    BUCKET +
    "/o/" +
    encodeURIComponent(registroFoto.rutaPrivada) +
    "?alt=media";

  const respuesta = await fetch(url, {
    redirect: "error",
  });

  assert.ok([401, 403].includes(respuesta.status));
});

test("11 - Guardar SOAT privado", async () => {
  registroSoat = await guardarDocumentoPrivado(
    app, UID, "soat", PDF, "2027-12-04"
  );

  assert.equal(registroSoat.tipo, "soat");
  assert.equal(registroSoat.formato, "application/pdf");
  assert.equal(registroSoat.estado, "pendiente");
  assert.equal(
    registroSoat.fechaVencimiento,
    "2027-12-04"
  );
});

test("12 - Recuperar SOAT original", async () => {
  const contenido = await leerDocumentoPrivado(
    app, registroSoat
  );

  assert.deepEqual(contenido, PDF);
});

test("13 - Nueva version independiente", async () => {
  segundaVersion = await guardarDocumentoPrivado(
    app, UID, "soat", PDF, "2028-12-04"
  );

  assert.notEqual(
    segundaVersion.versionId,
    registroSoat.versionId
  );

  assert.notEqual(
    segundaVersion.rutaPrivada,
    registroSoat.rutaPrivada
  );

  assert.equal(segundaVersion.estado, "pendiente");
});

test("14 - Version anterior permanece disponible", async () => {
  const contenido = await leerDocumentoPrivado(
    app, registroSoat
  );

  assert.deepEqual(contenido, PDF);
});

test("15 - Ruta manipulada rechazada", async () => {
  await assert.rejects(
    () => leerDocumentoPrivado(app, {
      ...registroFoto,
      rutaPrivada: registroSoat.rutaPrivada,
    }),
    {code: "invalid-argument"}
  );
});

test("16 - Huella manipulada detectada", async () => {
  await assert.rejects(
    () => leerDocumentoPrivado(app, {
      ...registroFoto,
      sha256: "0".repeat(64),
    }),
    {code: "data-loss"}
  );
});

test("17 - Tamano manipulado detectado", async () => {
  await assert.rejects(
    () => leerDocumentoPrivado(app, {
      ...registroFoto,
      tamano: registroFoto.tamano + 1,
    }),
    {code: "data-loss"}
  );
});

test("18 - Generacion invalida rechazada", async () => {
  await assert.rejects(
    () => leerDocumentoPrivado(app, {
      ...registroFoto,
      generacionStorage: "incorrecta",
    }),
    {code: "invalid-argument"}
  );
});

test("19 - Generacion diferente rechazada", async () => {
  const otraGeneracion = (
    BigInt(registroFoto.generacionStorage) + 1n
  ).toString();

  await assert.rejects(
    () => leerDocumentoPrivado(app, {
      ...registroFoto,
      generacionStorage: otraGeneracion,
    }),
    (error) =>
      Number(error.code) === 404 ||
      Number(error.code) === 412 ||
      error.code === "data-loss"
  );
});

test("20 - Contenido alterado detectado", () => {
  const alterado = Buffer.from(FOTO);

  alterado[alterado.length - 1] ^= 1;

  assert.throws(
    () => verificarIntegridad(alterado, registroFoto),
    {code: "data-loss"}
  );
});

test("21 - Metadatos con token rechazados", async () => {
  const [metadata] = await bucket
    .file(registroFoto.rutaPrivada)
    .getMetadata();

  assert.throws(
    () => verificarMetadata({
      ...metadata,
      metadata: {
        firebaseStorageDownloadTokens: "token-ficticio",
      },
    }, registroFoto),
    {code: "data-loss"}
  );
});

test("22 - Escritura duplicada mediante servidor bloqueada", async () => {
  const preparado = prepararRegistroDocumento(
    UID, "foto_perfil", FOTO, null
  );

  const almacenado = await guardarVersionPreparada(
    app, preparado, FOTO
  );

  await assert.rejects(
    () => guardarVersionPreparada(app, preparado, FOTO),
    {code: "already-exists"}
  );

  assert.deepEqual(
    await leerDocumentoPrivado(app, almacenado),
    FOTO
  );
});

test("23 - Archivo original conserva su integridad", async () => {
  const contenido = await leerDocumentoPrivado(
    app, registroFoto
  );

  assert.deepEqual(contenido, FOTO);
});

test("24 - SOAT sin vencimiento rechazado", async () => {
  await assert.rejects(
    () => guardarDocumentoPrivado(
      app, UID, "soat", PDF, null
    ),
    {code: "invalid-argument"}
  );
});

test("25 - Archivo superior a 5 MiB rechazado", async () => {
  await assert.rejects(
    () => guardarDocumentoPrivado(
      app,
      UID,
      "foto_perfil",
      Buffer.alloc(5 * 1024 * 1024 + 1),
      null
    ),
    {code: "invalid-argument"}
  );
});

test("26 - Alteracion directa detectada y lectura bloqueada", async () => {
  const registro = await guardarDocumentoPrivado(
    app, UID, "foto_perfil", FOTO, null
  );

  const archivo = bucket.file(registro.rutaPrivada);

  const alterado = Buffer.from(FOTO);
  alterado[alterado.length - 1] ^= 1;

  await archivo.save(alterado, {
    resumable: false,
    metadata: {
      contentType: "image/png",
      cacheControl: "private, no-store",
    },
  });

  const [contenidoActual] = await archivo.download();

  assert.deepEqual(contenidoActual, alterado);

  await assert.rejects(
    () => leerDocumentoPrivado(app, registro),
    {code: "data-loss"}
  );

  assert.deepEqual(
    await leerDocumentoPrivado(app, registroFoto),
    FOTO
  );
});

test(
  "27 - Precondicion de creacion exclusiva en Storage real",
  {
    todo: "Validar HTTP 412 en infraestructura real aislada. " +
      "El emulador local no respeta ifGenerationMatch=0.",
  },
  () => {}
);
