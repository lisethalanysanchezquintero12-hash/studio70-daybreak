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
  construirRutaPrivada,
  calcularHuella,
} = require("./registros_documentales");

const {
  obtenerBucketPrivado,
  guardarVersionPreparada,
} = require("./almacenamiento_documental");

const {
  referenciaVersion,
  reservarVersionDocumental,
  marcarReservaFallida,
} = require("./reservas_documentales");

const {
  verificarEntornoDocumental,
  registrarDocumentoPrivado,
  recuperarDocumentoRegistrado,
} = require("./coordinador_documental");

const PROYECTO = "demo-studio70-restauracion";
const BUCKET = "demo-studio70-restauracion.appspot.com";

process.env.FIRESTORE_EMULATOR_HOST =
  "127.0.0.1:8281";

process.env.STORAGE_EMULATOR_HOST =
  "http://127.0.0.1:9198";

process.env.FIREBASE_STORAGE_EMULATOR_HOST =
  "127.0.0.1:9198";

const UID = "prueba_integracion_" + randomUUID();

const FOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=",
  "base64"
);

const PDF = Buffer.from(
  "%PDF-1.7\nDocumento ficticio\n%%EOF"
);

const TIPOS = [
  "foto_perfil",
  "soat",
];

let app;
let db;
let bucket;
let foto;
let soat;
let segundaVersion;

function identificadores(resultado) {
  return {
    mensajeroId: resultado.mensajeroId,
    tipo: resultado.tipo,
    versionId: resultado.versionId,
    formato: resultado.formato,
    rutaPrivada: construirRutaPrivada(
      resultado.mensajeroId,
      resultado.tipo,
      resultado.versionId,
      resultado.formato
    ),
  };
}

async function consultar(resultado) {
  const snapshot = await referenciaVersion(
    db,
    identificadores(resultado)
  ).get();

  assert.equal(snapshot.exists, true);

  return snapshot.data();
}

async function contarRegistros() {
  let total = 0;

  for (const tipo of TIPOS) {
    const snapshot = await db
      .collection("documentacion_mensajeros")
      .doc(UID)
      .collection("documentos")
      .doc(tipo)
      .collection("versiones")
      .get();

    total += snapshot.size;
  }

  return total;
}

async function contarArchivos() {
  const [archivos] = await bucket.getFiles({
    prefix: `documentos_privados/${UID}/`,
  });

  return archivos.length;
}

before(() => {
  app = initializeApp({
    projectId: PROYECTO,
    storageBucket: BUCKET,
  });

  db = getFirestore(app);

  verificarEntornoDocumental(app, db);

  bucket = obtenerBucketPrivado(app);
});

after(async () => {
  if (!app) return;

  try {
    if (db && bucket) {
      verificarEntornoDocumental(app, db);

      const [archivos] = await bucket.getFiles({
        prefix: `documentos_privados/${UID}/`,
      });

      for (const archivo of archivos) {
        await archivo.delete({
          ignoreNotFound: true,
        });
      }

      for (const tipo of TIPOS) {
        const snapshot = await db
          .collection("documentacion_mensajeros")
          .doc(UID)
          .collection("documentos")
          .doc(tipo)
          .collection("versiones")
          .get();

        for (const documento of snapshot.docs) {
          await documento.ref.delete();
        }
      }

      assert.equal(await contarArchivos(), 0);
      assert.equal(await contarRegistros(), 0);

      console.log("Archivos y registros ficticios eliminados");
    }
  } finally {
    await deleteApp(app);
  }
});

test("01 - Entorno documental autorizado", () => {
  assert.doesNotThrow(
    () => verificarEntornoDocumental(app, db)
  );
});

test("02 - Proyecto externo rechazado", () => {
  assert.throws(
    () => verificarEntornoDocumental({
      options: {
        projectId: "proyecto-externo",
      },
    }, db),
    {code: "failed-precondition"}
  );
});

test("03 - Registrar fotografia completa", async () => {
  foto = await registrarDocumentoPrivado(
    app, db, UID, "foto_perfil", FOTO, null
  );

  assert.equal(foto.estado, "pendiente");
  assert.equal(foto.estadoAlmacenamiento, "almacenado");
  assert.equal(foto.formato, "image/png");
  assert.equal(foto.tamano, FOTO.length);
});

test("04 - Registro confirmado en Firestore", async () => {
  const datos = await consultar(foto);

  assert.equal(datos.estadoAlmacenamiento, "almacenado");
  assert.equal(datos.estado, "pendiente");
  assert.equal(datos.sha256, calcularHuella(FOTO));
  assert.equal(datos.revisadoPor, null);
  assert.ok(datos.fechaReserva instanceof Timestamp);
  assert.ok(datos.fechaAlmacenamiento instanceof Timestamp);
  assert.equal(datos.fechaFallo, null);
});

test("05 - Archivo coincide con registro de Firestore", async () => {
  const datos = await consultar(foto);

  const [metadata] = await bucket
    .file(datos.rutaPrivada)
    .getMetadata();

  assert.equal(
    metadata.generation,
    datos.generacionStorage
  );

  assert.equal(Number(metadata.size), datos.tamano);
  assert.equal(metadata.contentType, datos.formato);
});

test("06 - Respuesta sin informacion privada", () => {
  for (const campo of [
    "rutaPrivada",
    "sha256",
    "generacionStorage",
    "firebaseStorageDownloadTokens",
    "url",
    "contenido",
  ]) {
    assert.equal(Object.hasOwn(foto, campo), false);
  }
});

test("07 - Recuperar fotografia registrada", async () => {
  const resultado = await recuperarDocumentoRegistrado(
    app, db, identificadores(foto)
  );

  assert.deepEqual(resultado.contenido, FOTO);
  assert.equal(resultado.versionId, foto.versionId);
  assert.equal(resultado.formato, "image/png");
});

test("08 - Archivo sin token de descarga", async () => {
  const datos = await consultar(foto);

  const [metadata] = await bucket
    .file(datos.rutaPrivada)
    .getMetadata();

  assert.equal(
    Object.hasOwn(
      metadata.metadata || {},
      "firebaseStorageDownloadTokens"
    ),
    false
  );
});

test("09 - Acceso publico bloqueado", async () => {
  const datos = await consultar(foto);

  const url =
    "http://127.0.0.1:9198/v0/b/" +
    BUCKET +
    "/o/" +
    encodeURIComponent(datos.rutaPrivada) +
    "?alt=media";

  const respuesta = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });

  assert.ok([401, 403].includes(respuesta.status));
});

test("10 - Registrar SOAT completo", async () => {
  soat = await registrarDocumentoPrivado(
    app, db, UID, "soat", PDF, "2027-12-04"
  );

  assert.equal(soat.estadoAlmacenamiento, "almacenado");
  assert.equal(soat.estado, "pendiente");
  assert.equal(soat.fechaVencimiento, "2027-12-04");
  assert.equal(soat.requiereVencimiento, true);
});

test("11 - Recuperar SOAT registrado", async () => {
  const resultado = await recuperarDocumentoRegistrado(
    app, db, identificadores(soat)
  );

  assert.deepEqual(resultado.contenido, PDF);
});

test("12 - Registrar segunda version independiente", async () => {
  segundaVersion = await registrarDocumentoPrivado(
    app, db, UID, "soat", PDF, "2028-12-04"
  );

  assert.notEqual(
    segundaVersion.versionId,
    soat.versionId
  );

  assert.equal(segundaVersion.estado, "pendiente");
});

test("13 - Version anterior permanece intacta", async () => {
  const resultado = await recuperarDocumentoRegistrado(
    app, db, identificadores(soat)
  );

  assert.deepEqual(resultado.contenido, PDF);

  const datos = await consultar(soat);

  assert.equal(datos.fechaVencimiento, "2027-12-04");
});

test("14 - Documento inexistente rechazado", async () => {
  const registro = prepararRegistroDocumento(
    UID, "soat", PDF, "2027-12-04"
  );

  await assert.rejects(
    () => recuperarDocumentoRegistrado(
      app, db, identificadores(registro)
    ),
    {code: "not-found"}
  );
});

test("15 - Reserva sin almacenamiento no recuperable", async () => {
  const registro = prepararRegistroDocumento(
    UID, "soat", PDF, "2027-12-04"
  );

  await reservarVersionDocumental(db, registro);

  await assert.rejects(
    () => recuperarDocumentoRegistrado(
      app, db, identificadores(registro)
    ),
    {code: "failed-precondition"}
  );
});

test("16 - Reserva fallida no recuperable", async () => {
  const registro = prepararRegistroDocumento(
    UID, "soat", PDF, "2027-12-04"
  );

  await reservarVersionDocumental(db, registro);
  await marcarReservaFallida(db, registro);

  await assert.rejects(
    () => recuperarDocumentoRegistrado(
      app, db, identificadores(registro)
    ),
    {code: "failed-precondition"}
  );
});

test("17 - Ruta manipulada rechazada", async () => {
  await assert.rejects(
    () => recuperarDocumentoRegistrado(app, db, {
      ...identificadores(foto),
      rutaPrivada: identificadores(soat).rutaPrivada,
    }),
    {code: "invalid-argument"}
  );
});

test("18 - Archivo invalido no crea registros ni objetos", async () => {
  const registrosAntes = await contarRegistros();
  const archivosAntes = await contarArchivos();

  await assert.rejects(
    () => registrarDocumentoPrivado(
      app, db, UID, "foto_perfil",
      Buffer.from("archivo-invalido"), null
    ),
    {code: "invalid-argument"}
  );

  assert.equal(await contarRegistros(), registrosAntes);
  assert.equal(await contarArchivos(), archivosAntes);
});

test("19 - SOAT sin vencimiento no crea registros ni objetos", async () => {
  const registrosAntes = await contarRegistros();
  const archivosAntes = await contarArchivos();

  await assert.rejects(
    () => registrarDocumentoPrivado(
      app, db, UID, "soat", PDF, null
    ),
    {code: "invalid-argument"}
  );

  assert.equal(await contarRegistros(), registrosAntes);
  assert.equal(await contarArchivos(), archivosAntes);
});

test("20 - Ruta existente rechazada por nuestro modulo", async () => {
  const registro = prepararRegistroDocumento(
    UID, "foto_perfil", FOTO, null
  );

  await reservarVersionDocumental(db, registro);

  const almacenado = await guardarVersionPreparada(
    app, registro, FOTO
  );

  await assert.rejects(
    () => guardarVersionPreparada(
      app, registro, FOTO
    ),
    {code: "already-exists"}
  );

  const [metadata] = await bucket
    .file(registro.rutaPrivada)
    .getMetadata();

  assert.equal(
    metadata.generation,
    almacenado.generacionStorage
  );

  const [contenido] = await bucket
    .file(registro.rutaPrivada)
    .download();

  assert.deepEqual(contenido, FOTO);
});

test("21 - Dos registros simultaneos crean versiones independientes", async () => {
  const resultados = await Promise.all([
    registrarDocumentoPrivado(
      app, db, UID, "soat", PDF, "2027-12-04"
    ),
    registrarDocumentoPrivado(
      app, db, UID, "soat", PDF, "2027-12-04"
    ),
  ]);

  assert.notEqual(
    resultados[0].versionId,
    resultados[1].versionId
  );

  for (const resultado of resultados) {
    const datos = await consultar(resultado);

    assert.equal(datos.estadoAlmacenamiento, "almacenado");

    const recuperado = await recuperarDocumentoRegistrado(
      app, db, identificadores(resultado)
    );

    assert.deepEqual(recuperado.contenido, PDF);
  }
});

test("22 - Huella manipulada en Firestore detectada", async () => {
  const resultado = await registrarDocumentoPrivado(
    app, db, UID, "soat", PDF, "2027-12-04"
  );

  const ids = identificadores(resultado);
  const ref = referenciaVersion(db, ids);

  await ref.update({
    sha256: "0".repeat(64),
  });

  await assert.rejects(
    () => recuperarDocumentoRegistrado(app, db, ids),
    {code: "data-loss"}
  );
});

test("23 - Registro manipulado no permite recuperar otro documento", async () => {
  const resultado = await registrarDocumentoPrivado(
    app, db, UID, "soat", PDF, "2027-12-04"
  );

  const ids = identificadores(resultado);

  await referenciaVersion(db, ids).update({
    rutaPrivada: identificadores(soat).rutaPrivada,
  });

  await assert.rejects(
    () => recuperarDocumentoRegistrado(app, db, ids),
    {code: "data-loss"}
  );
});
