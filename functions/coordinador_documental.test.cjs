const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const sharp = require("sharp");
const {PDFDocument} = require("pdf-lib");
const {ADMIN_UID} = require("./autorizacion_documental");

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

const BASE = "coordinador-" + randomUUID().replace(/-/g, "");
const UID = "prueba_coordinador_" + randomUUID();
const USUARIOS = new Set([UID]);

function nuevoUsuario() {
  const uid = "prueba_coordinador_" + randomUUID();
  USUARIOS.add(uid);
  return uid;
}

let FOTO;
let PDF;
let anteriorRechazado;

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

before(async () => {
  FOTO = await sharp({
    create: {
      width: 800,
      height: 600,
      channels: 3,
      background: "#ffffff",
    },
  }).png().toBuffer();

  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842])
    .drawText("STUDIO 70 - DOCUMENTO FICTICIO");

  PDF = Buffer.from(await pdf.save());
  app = initializeApp({
    projectId: PROYECTO,
    storageBucket: BUCKET,
  });

  db = getFirestore(app, BASE);

  verificarEntornoDocumental(app, db);

  bucket = obtenerBucketPrivado(app);
});

after(async () => {
  if (!app) return;

  try {
    if (db && bucket) {
      verificarEntornoDocumental(app, db);

      assert.equal(db.databaseId, BASE);
      assert.ok(BASE.startsWith("coordinador-"));

      for (const uid of USUARIOS) {
        assert.ok(/^prueba_coordinador_[0-9a-f-]{36}$/.test(uid));

        const prefijo = `documentos_privados/${uid}/`;
        const [archivos] = await bucket.getFiles({
          prefix: prefijo,
        });

        for (const archivo of archivos) {
          assert.ok(archivo.name.startsWith(prefijo));
          await archivo.delete({ignoreNotFound: true});
        }

        const ref = db.collection("documentacion_mensajeros")
          .doc(uid);

        await db.recursiveDelete(ref);

        assert.equal((await ref.get()).exists, false);
        assert.equal((await ref.listCollections()).length, 0);

        const [restantes] = await bucket.getFiles({
          prefix: prefijo,
        });

        assert.equal(restantes.length, 0);
      }

      assert.equal((await db.listCollections()).length, 0);

      console.log("Base aislada: " + BASE);
      console.log("Usuarios ficticios: " + USUARIOS.size);
      console.log("Datos y archivos ficticios eliminados");
    }
  } finally {
    if (FOTO) FOTO.fill(0);
    if (PDF) PDF.fill(0);

    try {
      if (db) await db.terminate();
    } finally {
      await deleteApp(app);
    }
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
    app, db, UID, "soat", PDF, "2030-12-31"
  );

  assert.equal(soat.estadoAlmacenamiento, "almacenado");
  assert.equal(soat.estado, "pendiente");
  assert.equal(soat.fechaVencimiento, "2030-12-31");
  assert.equal(soat.requiereVencimiento, true);
});

test("11 - Recuperar SOAT registrado", async () => {
  const resultado = await recuperarDocumentoRegistrado(
    app, db, identificadores(soat)
  );

  assert.deepEqual(resultado.contenido, PDF);
});

test("12 - Registrar segunda version tras rechazo", async () => {
  const ref = referenciaVersion(db, identificadores(soat));

  await ref.update({
    estado: "rechazado",
    revisadoPor: ADMIN_UID,
    fechaRevision: Timestamp.now(),
    motivoRechazo: "Documento ficticio no legible.",
  });

  anteriorRechazado = (await ref.get()).data();

  segundaVersion = await registrarDocumentoPrivado(
    app, db, UID, "soat", PDF, "2031-12-31"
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

  assert.equal(datos.fechaVencimiento, "2030-12-31");
  assert.deepEqual(datos, anteriorRechazado);
});

test("14 - Documento inexistente rechazado", async () => {
  const registro = prepararRegistroDocumento(
    UID, "soat", PDF, "2030-12-31"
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
    nuevoUsuario(), "soat", PDF, "2030-12-31"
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
    nuevoUsuario(), "soat", PDF, "2030-12-31"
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
    nuevoUsuario(), "foto_perfil", FOTO, null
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

test("21 - Cargas simultaneas bloquean duplicados", async () => {
  const uid = nuevoUsuario();

  const resultados = await Promise.allSettled([
    registrarDocumentoPrivado(
      app, db, uid, "soat", PDF, "2030-12-31"
    ),
    registrarDocumentoPrivado(
      app, db, uid, "soat", PDF, "2030-12-31"
    ),
  ]);

  const exitos = resultados.filter(
    r => r.status === "fulfilled"
  );

  const errores = resultados.filter(
    r => r.status === "rejected"
  );

  assert.equal(exitos.length, 1);
  assert.equal(errores.length, 1);
  assert.equal(errores[0].reason.code, "failed-precondition");

  const resultado = exitos[0].value;
  const datos = await consultar(resultado);

  assert.equal(datos.estadoAlmacenamiento, "almacenado");

  const recuperado = await recuperarDocumentoRegistrado(
    app, db, identificadores(resultado)
  );

  assert.deepEqual(recuperado.contenido, PDF);

  const versiones = await referenciaVersion(
    db, identificadores(resultado)
  ).parent.get();

  assert.equal(versiones.size, 1);

  const [archivos] = await bucket.getFiles({
    prefix: `documentos_privados/${uid}/`,
  });

  assert.equal(archivos.length, 1);
});

test("22 - Huella manipulada en Firestore detectada", async () => {
  const resultado = await registrarDocumentoPrivado(
    app, db, nuevoUsuario(), "soat", PDF, "2030-12-31"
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
    app, db, nuevoUsuario(), "soat", PDF, "2030-12-31"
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
