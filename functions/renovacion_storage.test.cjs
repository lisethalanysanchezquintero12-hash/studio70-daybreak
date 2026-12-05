"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const sharp = require("sharp");

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const {
  getFirestore,
  Timestamp,
} = require("firebase-admin/firestore");

const {
  registrarDocumentoPrivado,
  recuperarDocumentoRegistrado,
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

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8281";
process.env.STORAGE_EMULATOR_HOST = "http://127.0.0.1:9198";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9198";

const PROYECTO = "demo-studio70-restauracion";
const UID = "prueba_renovacion_" + randomUUID();
const BASE = "renovacion-" + randomUUID().replace(/-/g, "");

test("Renovacion documental completa con Storage", async () => {
  const app = initializeApp({
    projectId: PROYECTO,
    storageBucket: PROYECTO + ".appspot.com",
  });

  const db = getFirestore(app, BASE);
  const bucket = obtenerBucketPrivado(app);

  verificarEntornoDocumental(app, db);

  const raiz = db.collection("documentacion_mensajeros").doc(UID);

  let pruebas = 0;

  function ok(mensaje) {
    pruebas++;
    console.log("OK - " + mensaje);
  }

  function ref(resultado) {
    return raiz.collection("documentos")
        .doc(resultado.tipo)
        .collection("versiones")
        .doc(resultado.versionId);
  }

  function ids(resultado) {
    return {
      mensajeroId: UID,
      tipo: resultado.tipo,
      versionId: resultado.versionId,
      formato: resultado.formato,
      rutaPrivada: construirRutaPrivada(
          UID,
          resultado.tipo,
          resultado.versionId,
          resultado.formato,
      ),
    };
  }

  async function contar(tipo) {
    const versiones = await raiz.collection("documentos")
        .doc(tipo).collection("versiones").get();

    const [archivos] = await bucket.getFiles({
      prefix: `documentos_privados/${UID}/${tipo}/`,
    });

    return {
      versiones: versiones.size,
      archivos: archivos.length,
    };
  }

  async function revisar(resultado, estado, extra = {}) {
    await ref(resultado).update({
      estado,
      revisadoPor: ADMIN_UID,
      fechaRevision: Timestamp.now(),
      motivoRechazo: estado === "rechazado" ?
        "Documento ficticio no legible." : null,
      ...extra,
    });
  }

  try {
    const foto = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: "#ffffff",
      },
    }).jpeg().toBuffer();

    const correccion = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: "#dddddd",
      },
    }).jpeg().toBuffer();

    const futuro = new Date(
        Date.now() + 365 * 86400000,
    ).toISOString().slice(0, 10);

    function subir(tipo, archivo = foto, fecha = null) {
      return registrarDocumentoPrivado(
          app, db, UID, tipo, archivo, fecha,
      );
    }

    const primera = await subir("foto_perfil");

    assert.equal(primera.estado, "pendiente");
    assert.equal(primera.estadoAlmacenamiento, "almacenado");
    ok("Primer envio permitido");

    const cantidadInicial = await contar("foto_perfil");

    await assert.rejects(
        () => subir("foto_perfil"),
        {code: "failed-precondition"},
    );

    assert.deepEqual(
        await contar("foto_perfil"),
        cantidadInicial,
    );

    ok("Documento pendiente bloqueado sin crear archivos");

    await revisar(primera, "rechazado");

    const anterior = (await ref(primera).get()).data();

    const segunda = await subir("foto_perfil", correccion);

    assert.notEqual(primera.versionId, segunda.versionId);
    assert.equal(segunda.estado, "pendiente");
    ok("Correccion de documento rechazado permitida");

    assert.deepEqual(
        (await ref(primera).get()).data(),
        anterior,
    );

    ok("Registro anterior conservado en Firestore");

    const recuperado = await recuperarDocumentoRegistrado(
        app, db, ids(primera),
    );

    assert.deepEqual(recuperado.contenido, foto);
    ok("Archivo anterior conservado en Storage");

    const nuevo = await recuperarDocumentoRegistrado(
        app, db, ids(segunda),
    );

    assert.deepEqual(nuevo.contenido, correccion);
    ok("Nueva version contiene el archivo corregido");

    assert.deepEqual(
        await contar("foto_perfil"),
        {versiones: 2, archivos: 2},
    );

    ok("Versiones independientes");

    await revisar(segunda, "aprobado");

    await assert.rejects(
        () => subir("foto_perfil"),
        {code: "failed-precondition"},
    );

    assert.deepEqual(
        await contar("foto_perfil"),
        {versiones: 2, archivos: 2},
    );

    ok("Fotografia aprobada protegida");

    const licencia = await subir(
        "licencia_conduccion", foto, futuro,
    );

    await revisar(licencia, "aprobado");

    await assert.rejects(
        () => subir("licencia_conduccion", correccion, futuro),
        {code: "failed-precondition"},
    );

    ok("Licencia aprobada vigente protegida");

    // Simular vencimiento exclusivamente en datos ficticios.
    await ref(licencia).update({
      fechaVencimiento: "2000-01-01",
    });

    const vencida = (await ref(licencia).get()).data();

    await assert.rejects(
        () => subir("licencia_conduccion", correccion, "2000-01-01"),
        {code: "invalid-argument"},
    );

    ok("Nuevo documento vencido rechazado");

    const renovada = await subir(
        "licencia_conduccion", correccion, futuro,
    );

    assert.equal(renovada.estado, "pendiente");
    assert.notEqual(renovada.versionId, licencia.versionId);

    ok("Renovacion de licencia vencida permitida");

    assert.deepEqual(
        (await ref(licencia).get()).data(),
        vencida,
    );

    const licenciaAnterior = await recuperarDocumentoRegistrado(
        app, db, ids(licencia),
    );

    assert.deepEqual(licenciaAnterior.contenido, foto);
    ok("Licencia anterior y su archivo conservados");

    const simultaneas = await Promise.allSettled([
      subir("cedula_frontal", foto),
      subir("cedula_frontal", correccion),
    ]);

    const exitos = simultaneas.filter(
        r => r.status === "fulfilled",
    );

    const fallos = simultaneas.filter(
        r => r.status === "rejected",
    );

    assert.equal(exitos.length, 1);
    assert.equal(fallos.length, 1);
    assert.equal(fallos[0].reason.code, "failed-precondition");

    assert.deepEqual(
        await contar("cedula_frontal"),
        {versiones: 1, archivos: 1},
    );

    ok("Dos cargas simultaneas producen una sola version");

    for (const resultado of [
      primera, segunda, licencia, renovada, exitos[0].value,
    ]) {
      const datos = (await ref(resultado).get()).data();

      const [metadata] = await bucket
          .file(datos.rutaPrivada).getMetadata();

      assert.equal(metadata.generation, datos.generacionStorage);
      assert.equal(metadata.cacheControl, "private, no-store");

      assert.equal(
          Object.hasOwn(
              metadata.metadata || {},
              "firebaseStorageDownloadTokens",
          ),
          false,
      );
    }

    ok("Todas las versiones conservan almacenamiento privado");

    console.log("\nTOTAL VALIDACIONES SUPERADAS: " + pruebas);

  } finally {
    try {
      const prefijo = `documentos_privados/${UID}/`;

      const [archivos] = await bucket.getFiles({
        prefix: prefijo,
      });

      for (const archivo of archivos) {
        await archivo.delete({ignoreNotFound: true});
      }

      await db.recursiveDelete(raiz);

      const [restantes] = await bucket.getFiles({
        prefix: prefijo,
      });

      assert.equal(restantes.length, 0);

      console.log("Archivos ficticios eliminados");
      console.log("Base aislada: " + BASE);
    } finally {
      await deleteApp(app);
    }
  }
});