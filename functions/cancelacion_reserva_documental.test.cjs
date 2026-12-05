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
  cancelarReservaAusente,
} = require("./cancelacion_reserva_documental");

const PROYECTO = "demo-studio70-restauracion";
const BASE = "cancelacion-" +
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
  const uid = "prueba_cancelacion_" + randomUUID();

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

function cancelar(registro) {
  return cancelarReservaAusente(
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

test("01 - Reserva reciente protegida", async () => {
  const {registro, ref, control} = await nuevaReserva(5);

  await comprobarSinCambios(
      ref,
      control,
      () => cancelar(registro),
      "failed-precondition",
  );
});

test("02 - Reserva inexistente rechazada", async () => {
  const uid = "prueba_cancelacion_" + randomUUID();

  usuarios.add(uid);

  const registro = prepararRegistroDocumento(
      uid,
      "foto_perfil",
      imagen,
      null,
  );

  rutas.add(registro.rutaPrivada);

  await assert.rejects(
      cancelar(registro),
      {code: "not-found"},
  );

  assert.equal(
      (await referenciaVersion(db, registro).get()).exists,
      false,
  );
});

test("03 - Identidad incorrecta rechazada", async () => {
  const {registro, ref, control} = await nuevaReserva();

  await comprobarSinCambios(
      ref,
      control,
      () => cancelar({
        ...registro,
        formato: "application/pdf",
      }),
      "invalid-argument",
  );
});

test("04 - Archivo integro protegido", async () => {
  const {registro, ref, control} = await nuevaReserva();

  await guardarVersionPreparada(app, registro, imagen);

  const archivo = bucket.file(registro.rutaPrivada);
  const [antes] = await archivo.getMetadata();

  await comprobarSinCambios(
      ref,
      control,
      () => cancelar(registro),
      "failed-precondition",
  );

  const [despues] = await archivo.getMetadata();
  const [contenido] = await archivo.download();

  assert.equal(antes.generation, despues.generation);
  assert.deepEqual(contenido, imagen);
});

test("05 - Archivo alterado conserva bloqueo", async () => {
  const {registro, ref, control} = await nuevaReserva();

  await guardarVersionPreparada(app, registro, imagen);

  await ref.update({
    sha256: "0".repeat(64),
  });

  const antes = await ref.get();
  const bloqueoAntes = await control.get();

  await assert.rejects(
      cancelar(registro),
      (error) => [
        "data-loss",
        "failed-precondition",
      ].includes(error.code),
  );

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
});

test("06 - Reserva antigua ausente protegida", async () => {
  const {registro, ref, control} = await nuevaReserva();

  await comprobarSinCambios(
      ref,
      control,
      () => cancelar(registro),
      "failed-precondition",
  );

  const datos = (await ref.get()).data();

  assert.equal(datos.estadoAlmacenamiento, "reservado");
  assert.equal(datos.estado, "pendiente");
  assert.equal(datos.generacionStorage, null);
  assert.equal(datos.fechaAlmacenamiento, null);
  assert.equal(datos.fechaFallo, null);
  assert.equal(datos.sha256, registro.sha256);
  assert.equal(datos.rutaPrivada, registro.rutaPrivada);

  assert.equal(
      (await control.get()).data().versionActiva,
      registro.versionId,
  );

  const [existe] = await bucket
      .file(registro.rutaPrivada).exists();

  assert.equal(existe, false);
});

test("07 - Bloqueo de otra version protegido", async () => {
  const {registro, ref, control} = await nuevaReserva();

  await control.update({
    versionActiva: randomUUID(),
  });

  await comprobarSinCambios(
      ref,
      control,
      () => cancelar(registro),
      "failed-precondition",
  );
});

test("08 - Control inconsistente protegido", async () => {
  const {registro, ref, control} = await nuevaReserva();

  await control.update({esquema: 999});

  await comprobarSinCambios(
      ref,
      control,
      () => cancelar(registro),
      "data-loss",
  );
});

test("09 - Documento confirmado protegido", async () => {
  const {registro, ref, control} = await nuevaReserva();

  const almacenado = await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  await confirmarVersionDocumental(db, almacenado);

  await comprobarSinCambios(
      ref,
      control,
      () => cancelar(registro),
      "failed-precondition",
  );
});

test("10 - Cancelaciones repetidas rechazadas", async () => {
  const {registro, ref, control} = await nuevaReserva();

  for (let intento = 0; intento < 2; intento++) {
    await comprobarSinCambios(
        ref,
        control,
        () => cancelar(registro),
        "failed-precondition",
    );
  }

  assert.equal(
      (await control.get()).data().versionActiva,
      registro.versionId,
  );
});

test("11 - Nueva version bloqueada", async () => {
  const {registro, ref, control} = await nuevaReserva();

  await comprobarSinCambios(
      ref,
      control,
      () => cancelar(registro),
      "failed-precondition",
  );

  const siguiente = prepararRegistroDocumento(
      registro.mensajeroId,
      registro.tipo,
      imagen,
      null,
  );

  rutas.add(siguiente.rutaPrivada);

  assert.notEqual(siguiente.versionId, registro.versionId);
  assert.notEqual(siguiente.rutaPrivada, registro.rutaPrivada);

  await comprobarSinCambios(
      ref,
      control,
      () => reservarVersionDocumental(db, siguiente),
      "failed-precondition",
  );

  assert.equal(
      (await referenciaVersion(db, siguiente).get()).exists,
      false,
  );

  assert.equal(
      (await control.get()).data().versionActiva,
      registro.versionId,
  );

  const [existe] = await bucket
      .file(siguiente.rutaPrivada).exists();

  assert.equal(existe, false);
});

test("12 - Cancelaciones simultaneas rechazadas", async () => {
  const {registro, ref, control} = await nuevaReserva();

  const antes = await ref.get();
  const bloqueoAntes = await control.get();

  const resultados = await Promise.allSettled([
    cancelar(registro),
    cancelar(registro),
  ]);

  for (const resultado of resultados) {
    assert.equal(resultado.status, "rejected");
    assert.equal(resultado.reason.code, "failed-precondition");
    assert.equal(
        resultado.reason.message,
        "Cancelacion deshabilitada por seguridad.",
    );
  }

  const despues = await ref.get();
  const bloqueoDespues = await control.get();

  assert.deepEqual(antes.data(), despues.data());
  assert.deepEqual(bloqueoAntes.data(), bloqueoDespues.data());

  assert.ok(antes.updateTime.isEqual(despues.updateTime));

  assert.ok(
      bloqueoAntes.updateTime.isEqual(
          bloqueoDespues.updateTime,
      ),
  );

  assert.equal(
      despues.data().estadoAlmacenamiento,
      "reservado",
  );

  assert.equal(
      bloqueoDespues.data().versionActiva,
      registro.versionId,
  );
});

test("13 - Escritura tardia recuperable", async () => {
  const {registro, ref, control} = await nuevaReserva();

  await comprobarSinCambios(
      ref,
      control,
      () => cancelar(registro),
      "failed-precondition",
  );

  const tardio = await guardarVersionPreparada(
      app,
      registro,
      imagen,
  );

  assert.equal(
      (await ref.get()).data().estadoAlmacenamiento,
      "reservado",
  );

  assert.equal(
      (await control.get()).data().versionActiva,
      registro.versionId,
  );

  const {
    recuperarReservaDocumental,
  } = require("./recuperacion_reserva_documental");

  const resultado = await recuperarReservaDocumental(
      app,
      db,
      registro,
  );

  assert.equal(resultado.correcto, true);
  assert.equal(resultado.recuperado, true);
  assert.equal(resultado.versionId, registro.versionId);

  const datos = (await ref.get()).data();

  assert.equal(datos.estadoAlmacenamiento, "almacenado");
  assert.equal(datos.estado, "pendiente");
  assert.equal(datos.generacionStorage, tardio.generacionStorage);
  assert.equal(datos.sha256, registro.sha256);
  assert.equal(datos.rutaPrivada, registro.rutaPrivada);
  assert.equal(datos.fechaFallo, null);

  assert.equal(
      (await control.get()).data().versionActiva,
      null,
  );

  const archivo = bucket.file(registro.rutaPrivada);

  const [metadata] = await archivo.getMetadata();
  const [contenido] = await archivo.download();

  assert.equal(metadata.generation, tardio.generacionStorage);
  assert.deepEqual(contenido, imagen);

  contenido.fill(0);

  console.log("[OK] Escritura tardia recuperada correctamente");
});

test("14 - Identidad interna alterada rechazada", async () => {
  const {registro, ref, control} = await nuevaReserva();

  await ref.update({
    mensajeroId: "otro_mensajero",
  });

  await comprobarSinCambios(
      ref,
      control,
      () => cancelar(registro),
      "data-loss",
  );
});

after(async () => {
  try {
    if (bucket) {
      for (const ruta of rutas) {
        assert.ok(
            ruta.startsWith(
                "documentos_privados/prueba_cancelacion_",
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
            uid.startsWith("prueba_cancelacion_"),
        );

        await db.recursiveDelete(
            db.collection("documentacion_mensajeros")
                .doc(uid),
        );
      }
    }

    for (const ruta of rutas) {
      const [existe] = await bucket.file(ruta).exists();
      assert.equal(existe, false);
    }

    for (const uid of usuarios) {
      const raiz = db.collection(
          "documentacion_mensajeros",
      ).doc(uid);

      assert.equal((await raiz.get()).exists, false);

      const documentos = await raiz
          .collection("documentos").get();

      assert.equal(documentos.empty, true);

      const control = raiz.collection("documentos")
          .doc("foto_perfil");

      assert.equal(
          (await control.collection("versiones").get()).empty,
          true,
      );

      const [archivos] = await bucket.getFiles({
        prefix: "documentos_privados/" + uid + "/",
      });

      assert.equal(archivos.length, 0);
    }

    console.log("[OK] Limpieza residual verificada");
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