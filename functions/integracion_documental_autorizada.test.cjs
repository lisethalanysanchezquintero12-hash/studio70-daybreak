const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID, createHash} = require("node:crypto");
const sharp = require("sharp");
const {PDFDocument} = require("pdf-lib");

const {
  normalizarImagenDocumental,
} = require("./imagenes_documentales");

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const {
  getFirestore,
  Timestamp,
} = require("firebase-admin/firestore");

const {
  registrarDocumentoAutorizado,
  recuperarDocumentoAutorizado,
  verificarEntornoDocumental,
} = require("./coordinador_documental");

const {
  obtenerBucketPrivado,
} = require("./almacenamiento_documental");

const {
  construirRutaPrivada,
} = require("./registros_documentales");

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const {
  fechaActualColombia,
} = require("./vencimientos_mensajeros");

process.env.FIRESTORE_EMULATOR_HOST =
  "127.0.0.1:8281";

process.env.STORAGE_EMULATOR_HOST =
  "http://127.0.0.1:9198";

process.env.FIREBASE_STORAGE_EMULATOR_HOST =
  "127.0.0.1:9198";

const PROYECTO = "demo-studio70-restauracion";

const ACTIVO = "prueba_integracion_" + randomUUID();
const INACTIVO = "prueba_inactivo_" + randomUUID();
const OTRO = "prueba_otro_" + randomUUID();
const CLIENTE = "prueba_cliente_" + randomUUID();

const USUARIOS = [
  ACTIVO,
  INACTIVO,
  OTRO,
  CLIENTE,
];

let PNG;
let PDF;
let JPEG_ESPERADO;
let BYTES_FOTO;

const VENCIMIENTO = "2030-12-31";

let app;
let db;
let bucket;
let foto;
let soat;

function identidad(uid, proveedor = "password") {
  return {
    uid,
    token: {
      firebase: {
        sign_in_provider: proveedor,
      },
    },
  };
}

function subir(
  uid,
  propietario = uid,
  tipo = "foto_perfil",
  contenido = PNG,
  vencimiento = null
) {
  return registrarDocumentoAutorizado(
    app,
    db,
    identidad(uid),
    propietario,
    tipo,
    contenido,
    vencimiento
  );
}

function identificadores(registro) {
  return {
    mensajeroId: registro.mensajeroId,
    tipo: registro.tipo,
    versionId: registro.versionId,
    formato: registro.formato,
    rutaPrivada: construirRutaPrivada(
      registro.mensajeroId,
      registro.tipo,
      registro.versionId,
      registro.formato
    ),
  };
}

function recuperar(uid, registro) {
  return recuperarDocumentoAutorizado(
    app,
    db,
    identidad(uid),
    identificadores(registro)
  );
}

function cuotaRef(uid) {
  return db.collection("cuotas_documentales")
    .doc(uid)
    .collection("dias")
    .doc(fechaActualColombia());
}

async function cuota(uid) {
  const snapshot = await cuotaRef(uid).get();

  return snapshot.exists ?
    snapshot.data() : null;
}

function versionRef(registro) {
  return db.collection("documentacion_mensajeros")
    .doc(registro.mensajeroId)
    .collection("documentos")
    .doc(registro.tipo)
    .collection("versiones")
    .doc(registro.versionId);
}

async function cantidadArchivos(uid) {
  const [archivos] = await bucket.getFiles({
    prefix: `documentos_privados/${uid}/`,
  });

  return archivos.length;
}

before(async () => {
  PNG = await sharp({
    create: {
      width: 800,
      height: 600,
      channels: 3,
      background: "#ffffff",
    },
  }).png().toBuffer();

  const imagen = await normalizarImagenDocumental(
    "foto_perfil",
    PNG
  );

  JPEG_ESPERADO = imagen.contenido;

  BYTES_FOTO = Math.max(
    PNG.length,
    JPEG_ESPERADO.length
  );

  const pdf = await PDFDocument.create();

  pdf.addPage([595, 842])
    .drawText("STUDIO 70 - DOCUMENTO FICTICIO");

  PDF = Buffer.from(await pdf.save());

  app = initializeApp({
    projectId: PROYECTO,
    storageBucket: `${PROYECTO}.appspot.com`,
  });

  db = getFirestore(app, "autorizada-" + randomUUID().replace(/-/g, ""));

  verificarEntornoDocumental(app, db);

  bucket = obtenerBucketPrivado(app);

  const lote = db.batch();

  for (const uid of USUARIOS) {
    lote.create(
      db.collection("mensajeros").doc(uid),
      {
        rol: uid === CLIENTE ?
          "cliente" : "mensajero",
        activo: uid !== INACTIVO,
        disponible: false,
        servicioActualId: null,
      }
    );
  }

  await lote.commit();
});

after(async () => {
  if (!app) return;

  try {
    if (db && bucket) {
      verificarEntornoDocumental(app, db);

      for (const uid of USUARIOS) {
        const prefijo =
          `documentos_privados/${uid}/`;

        const [archivos] = await bucket.getFiles({
          prefix: prefijo,
        });

        for (const archivo of archivos) {
          await archivo.delete({
            ignoreNotFound: true,
          });
        }

        await db.recursiveDelete(
          db.collection("documentacion_mensajeros")
            .doc(uid)
        );

        await db.recursiveDelete(
          db.collection("cuotas_documentales")
            .doc(uid)
        );

        await db.collection("mensajeros")
          .doc(uid).delete();

        assert.equal(
          await cantidadArchivos(uid), 0
        );

        assert.equal(
          (await db.collection("mensajeros")
            .doc(uid).get()).exists,
          false
        );

        const dias = await db
          .collection("cuotas_documentales")
          .doc(uid)
          .collection("dias")
          .get();

        assert.equal(dias.empty, true);
      }

      console.log(
        "Datos y archivos ficticios eliminados"
      );
    }
  } finally {
    await deleteApp(app);
  }
});

test("01 - Usuario no autenticado rechazado", async () => {
  await assert.rejects(
    () => registrarDocumentoAutorizado(
      app, db, null, ACTIVO,
      "foto_perfil", PNG, null
    ),
    {code: "unauthenticated"}
  );

  assert.equal(await cuota(ACTIVO), null);
  assert.equal(await cantidadArchivos(ACTIVO), 0);
});

test("02 - Usuario anonimo rechazado", async () => {
  await assert.rejects(
    () => registrarDocumentoAutorizado(
      app, db, identidad(ACTIVO, "anonymous"),
      ACTIVO, "foto_perfil", PNG, null
    ),
    {code: "permission-denied"}
  );

  assert.equal(await cuota(ACTIVO), null);
});

test("03 - Mensajero no puede subir documentos ajenos", async () => {
  await assert.rejects(
    () => subir(OTRO, ACTIVO),
    {code: "permission-denied"}
  );

  assert.equal(await cuota(ACTIVO), null);
  assert.equal(await cuota(OTRO), null);
});

test("04 - Administrador no puede subir por mensajero", async () => {
  await assert.rejects(
    () => subir(ADMIN_UID, ACTIVO),
    {code: "permission-denied"}
  );

  assert.equal(await cuota(ACTIVO), null);
});

test("05 - Cliente no puede subir documentos", async () => {
  await assert.rejects(
    () => subir(CLIENTE),
    {code: "permission-denied"}
  );

  assert.equal(await cuota(CLIENTE), null);
});

test("06 - Archivo invalido no consume cuota", async () => {
  await assert.rejects(
    () => subir(
      ACTIVO, ACTIVO, "foto_perfil",
      Buffer.from("archivo invalido")
    ),
    {code: "invalid-argument"}
  );

  assert.equal(await cuota(ACTIVO), null);
  assert.equal(await cantidadArchivos(ACTIVO), 0);
});

test("07 - SOAT sin vencimiento no consume cuota", async () => {
  await assert.rejects(
    () => subir(
      ACTIVO, ACTIVO, "soat", PDF, null
    ),
    {code: "invalid-argument"}
  );

  assert.equal(await cuota(ACTIVO), null);
});

test("08 - Fotografia PDF rechazada sin consumir cuota", async () => {
  await assert.rejects(
    () => subir(
      ACTIVO, ACTIVO, "foto_perfil", PDF
    ),
    {code: "invalid-argument"}
  );

  assert.equal(await cuota(ACTIVO), null);
});

test("09 - Archivo superior a 5 MiB rechazado", async () => {
  await assert.rejects(
    () => subir(
      ACTIVO, ACTIVO, "foto_perfil",
      Buffer.alloc(5 * 1024 * 1024 + 1)
    ),
    {code: "invalid-argument"}
  );

  assert.equal(await cuota(ACTIVO), null);
});

test("10 - Fotografia autorizada almacenada", async () => {
  foto = await subir(ACTIVO);

  assert.equal(foto.estado, "pendiente");
  assert.equal(
    foto.estadoAlmacenamiento, "almacenado"
  );

  assert.equal(foto.cuota.subidasRestantes, 19);
  assert.equal(foto.cuota.subidasTipoRestantes, 4);

  assert.equal(
    Object.hasOwn(foto, "rutaPrivada"), false
  );

  assert.equal(
    Object.hasOwn(foto, "generacionStorage"), false
  );

  assert.equal(
    Object.hasOwn(foto, "sha256"), false
  );
});

test("11 - Cuota de fotografia registrada correctamente", async () => {
  const datos = await cuota(ACTIVO);

  assert.equal(datos.subidas, 1);
  assert.equal(datos.bytes, BYTES_FOTO);
  assert.equal(datos.porTipo.foto_perfil, 1);
});

test("12 - Registro confirmado en Firestore", async () => {
  const snapshot = await versionRef(foto).get();

  assert.equal(snapshot.exists, true);

  const datos = snapshot.data();

  assert.equal(datos.estado, "pendiente");
  assert.equal(
    datos.estadoAlmacenamiento, "almacenado"
  );

  assert.equal(datos.revisadoPor, null);
  assert.equal(datos.fechaRevision, null);
  assert.ok(datos.generacionStorage);
});

test("13 - Propietario recupera fotografia normalizada", async () => {
  const resultado = await recuperar(ACTIVO, foto);

  assert.ok(resultado.contenido.equals(JPEG_ESPERADO));
  assert.equal(resultado.formato, "image/jpeg");
});

test("14 - Administrador recupera fotografia", async () => {
  const resultado = await recuperar(ADMIN_UID, foto);

  assert.ok(resultado.contenido.equals(JPEG_ESPERADO));
});

test("15 - Otro mensajero no recupera fotografia", async () => {
  await assert.rejects(
    () => recuperar(OTRO, foto),
    {code: "permission-denied"}
  );
});

test("16 - Cliente no recupera fotografia", async () => {
  await assert.rejects(
    () => recuperar(CLIENTE, foto),
    {code: "permission-denied"}
  );
});

test("17 - Usuario sin sesion no recupera fotografia", async () => {
  await assert.rejects(
    () => recuperarDocumentoAutorizado(
      app, db, null, identificadores(foto)
    ),
    {code: "unauthenticated"}
  );
});

test("18 - Ruta documental manipulada rechazada", async () => {
  const ids = identificadores(foto);

  ids.rutaPrivada = "ruta_manipulada.png";

  await assert.rejects(
    () => recuperarDocumentoAutorizado(
      app, db, identidad(ACTIVO), ids
    ),
    {code: "invalid-argument"}
  );
});

test("19 - SOAT autorizado con vencimiento", async () => {
  soat = await subir(
    ACTIVO, ACTIVO, "soat",
    PDF, VENCIMIENTO
  );

  assert.equal(
    soat.fechaVencimiento, VENCIMIENTO
  );

  assert.equal(soat.requiereVencimiento, true);
  assert.equal(soat.cuota.subidasRestantes, 18);

  const datos = await cuota(ACTIVO);

  assert.equal(datos.subidas, 2);
  assert.equal(datos.bytes, BYTES_FOTO + PDF.length);
});

test("20 - Recuperar documentos no consume cuota", async () => {
  const antes = await cuota(ACTIVO);

  await recuperar(ACTIVO, foto);
  await recuperar(ADMIN_UID, soat);

  assert.deepEqual(
    await cuota(ACTIVO), antes
  );
});

test("21 - Mensajero inactivo puede renovar documentos", async () => {
  const resultado = await subir(INACTIVO);

  assert.equal(
    resultado.estadoAlmacenamiento, "almacenado"
  );

  const perfil = await db
    .collection("mensajeros")
    .doc(INACTIVO).get();

  assert.equal(perfil.data().activo, false);
  assert.equal(perfil.data().disponible, false);
});

async function simularRechazo(registro) {
  await versionRef(registro).update({
    estado: "rechazado",
    revisadoPor: ADMIN_UID,
    fechaRevision: Timestamp.now(),
    motivoRechazo: "Documento ficticio no legible.",
  });
}

test("22 - Cinco versiones mediante correcciones autorizadas", async () => {
  let anterior = foto;

  for (let i = 0; i < 4; i++) {
    await simularRechazo(anterior);

    const datosAntes =
      (await versionRef(anterior).get()).data();

    const siguiente = await subir(ACTIVO);

    assert.notEqual(
      siguiente.versionId,
      anterior.versionId
    );

    assert.equal(siguiente.estado, "pendiente");

    assert.deepEqual(
      (await versionRef(anterior).get()).data(),
      datosAntes
    );

    anterior = siguiente;
  }

  const datos = await cuota(ACTIVO);

  assert.equal(datos.porTipo.foto_perfil, 5);
  assert.equal(datos.subidas, 6);

  assert.equal(
    await cantidadArchivos(ACTIVO), 6
  );
});

test("23 - Sexta fotografia rechazada por cuota", async () => {
  const antes = await cuota(ACTIVO);
  const cantidad = await cantidadArchivos(ACTIVO);

  await assert.rejects(
    () => subir(ACTIVO),
    {code: "resource-exhausted"}
  );

  assert.deepEqual(await cuota(ACTIVO), antes);

  assert.equal(
    await cantidadArchivos(ACTIVO), cantidad
  );
});

test("24 - Otro tipo documental sigue disponible", async () => {
  const resultado = await subir(
    ACTIVO, ACTIVO, "cedula_frontal", PNG
  );

  assert.equal(
    resultado.estadoAlmacenamiento, "almacenado"
  );

  assert.equal(
    (await cuota(ACTIVO)).subidas, 7
  );
});

test("25 - Solicitudes simultaneas respetan cuota", async () => {
  let anterior = await subir(OTRO);

  for (let i = 0; i < 3; i++) {
    await simularRechazo(anterior);

    const siguiente = await subir(OTRO);

    assert.notEqual(
      siguiente.versionId,
      anterior.versionId
    );

    anterior = siguiente;
  }

  assert.equal((await cuota(OTRO)).subidas, 4);
  assert.equal(await cantidadArchivos(OTRO), 4);

  await simularRechazo(anterior);

  const resultados = await Promise.allSettled([
    subir(OTRO),
    subir(OTRO),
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

  assert.equal(
    (await cuota(OTRO)).subidas, 5
  );

  assert.equal(
    await cantidadArchivos(OTRO), 5
  );
});

test("26 - Fotografia inicial permanece disponible", async () => {
  const resultado = await recuperar(ACTIVO, foto);

  assert.ok(resultado.contenido.equals(JPEG_ESPERADO));
});

test("27 - Archivo privado sin token de descarga", async () => {
  const ids = identificadores(foto);

  const [metadata] = await bucket
    .file(ids.rutaPrivada)
    .getMetadata();

  assert.equal(
    Object.hasOwn(
      metadata.metadata || {},
      "firebaseStorageDownloadTokens"
    ),
    false
  );

  assert.equal(
    metadata.cacheControl, "private, no-store"
  );
});

test("28 - Proyecto externo rechazado", async () => {
  await assert.rejects(
    () => registrarDocumentoAutorizado(
      app,
      {projectId: "proyecto-externo"},
      identidad(ACTIVO),
      ACTIVO,
      "foto_perfil",
      PNG,
      null
    ),
    {code: "failed-precondition"}
  );
});


test("29 - Fotografia almacenada como JPEG real", async () => {
  assert.equal(foto.formato, "image/jpeg");

  const resultado = await recuperar(ACTIVO, foto);

  const metadata = await sharp(
    resultado.contenido
  ).metadata();

  assert.equal(metadata.format, "jpeg");
  assert.equal(metadata.width, 800);
  assert.equal(metadata.height, 600);
  assert.equal(metadata.exif, undefined);

  assert.ok(
    !resultado.contenido.equals(PNG)
  );
});

test("30 - Huella SHA256 del archivo procesado", async () => {
  const resultado = await recuperar(ACTIVO, foto);

  const huella = createHash("sha256")
    .update(resultado.contenido)
    .digest("hex");

  const snapshot = await versionRef(foto).get();

  const datos = snapshot.data();

  assert.equal(datos.sha256, huella);

  assert.equal(
    datos.tamano,
    resultado.contenido.length
  );

  assert.equal(
    datos.formato,
    "image/jpeg"
  );
});

test("31 - SOAT PDF conserva sus bytes originales", async () => {
  const resultado = await recuperar(ACTIVO, soat);

  assert.equal(
    resultado.formato,
    "application/pdf"
  );

  assert.ok(resultado.contenido.equals(PDF));

  const pdf = await PDFDocument.load(
    resultado.contenido
  );

  assert.equal(pdf.getPageCount(), 1);
});

async function rechazarSinEfectos(tipo, contenido, vencimiento) {
  const cuotaAnterior = await cuota(ACTIVO);

  const archivosAnteriores =
    await cantidadArchivos(ACTIVO);

  const versionesRef = db
    .collection("documentacion_mensajeros")
    .doc(ACTIVO)
    .collection("documentos")
    .doc(tipo)
    .collection("versiones");

  const versionesAntes = (await versionesRef.get())
    .docs.map(doc => doc.id).sort();

  await assert.rejects(
    () => subir(
      ACTIVO,
      ACTIVO,
      tipo,
      contenido,
      vencimiento
    ),
    {code: "invalid-argument"}
  );

  assert.deepEqual(
    await cuota(ACTIVO),
    cuotaAnterior
  );

  assert.equal(
    await cantidadArchivos(ACTIVO),
    archivosAnteriores
  );

  const versionesDespues = (await versionesRef.get())
    .docs.map(doc => doc.id).sort();

  assert.deepEqual(
    versionesDespues,
    versionesAntes
  );
}

test("32 - PNG truncado no crea registros ni consume cuota", async () => {
  await rechazarSinEfectos(
    "cedula_trasera",
    PNG.subarray(0, Math.floor(PNG.length / 2)),
    null
  );
});

test("33 - JPEG falso no crea registros ni consume cuota", async () => {
  const falso = Buffer.from([
    255, 216, 255, 0, 1, 2, 3, 4,
  ]);

  await rechazarSinEfectos(
    "cedula_trasera",
    falso,
    null
  );
});

test("34 - PDF falso no crea registros ni consume cuota", async () => {
  const falso = Buffer.from(
    "%PDF-1.7\nDocumento ficticio\n%%EOF"
  );

  await rechazarSinEfectos(
    "soat",
    falso,
    VENCIMIENTO
  );
});

test("35 - PDF con JavaScript rechazado sin efectos", async () => {
  const pdf = await PDFDocument.create();

  pdf.addPage([595, 842]);

  pdf.addJavaScript(
    "prueba",
    "var prueba = 1;"
  );

  const archivo = Buffer.from(await pdf.save());

  await rechazarSinEfectos(
    "licencia_conduccion",
    archivo,
    VENCIMIENTO
  );
});

test("36 - Recuperacion despues de archivos rechazados", async () => {
  const antes = await cuota(ACTIVO);

  const archivosAntes =
    await cantidadArchivos(ACTIVO);

  const resultado = await subir(
    ACTIVO,
    ACTIVO,
    "cedula_trasera",
    PNG
  );

  assert.equal(
    resultado.estadoAlmacenamiento,
    "almacenado"
  );

  assert.equal(
    resultado.formato,
    "image/jpeg"
  );

  const recuperado = await recuperar(
    ACTIVO,
    resultado
  );

  const despues = await cuota(ACTIVO);

  assert.equal(
    despues.subidas,
    antes.subidas + 1
  );

  assert.equal(
    despues.bytes,
    antes.bytes + Math.max(
      PNG.length,
      recuperado.contenido.length
    )
  );

  assert.equal(
    await cantidadArchivos(ACTIVO),
    archivosAntes + 1
  );
});