const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const { getStorage } = require("firebase-admin/storage");

const PROJECT = "demo-studio70-restauracion";
const BUCKET = "demo-studio70-restauracion.appspot.com";

process.env.STORAGE_EMULATOR_HOST = "http://127.0.0.1:9198";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9198";

const RUTA = "pruebas_privadas/" + randomUUID() + ".png";

const FOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=",
  "base64"
);

async function ejecutar() {
  const app = initializeApp({
    projectId: PROJECT,
    storageBucket: BUCKET,
  });

  const archivo = getStorage(app).bucket(BUCKET).file(RUTA);

  try {
    await archivo.save(FOTO, {
      resumable: false,
      metadata: {
        contentType: "image/png",
        cacheControl: "private, no-store",
      },
      preconditionOpts: {
        ifGenerationMatch: 0,
      },
    });

    console.log("01 - Archivo guardado desde el servidor");

    const [metadata] = await archivo.getMetadata();

    const tieneToken = Boolean(
      metadata.metadata?.firebaseStorageDownloadTokens
    );

    console.log("02 - Token de descarga presente:", tieneToken);

    const [contenido] = await archivo.download();

    assert.deepEqual(contenido, FOTO);

    console.log("03 - Lectura desde el servidor correcta");

    const url =
      "http://127.0.0.1:9198/v0/b/" +
      BUCKET +
      "/o/" +
      encodeURIComponent(RUTA) +
      "?alt=media";

    const respuesta = await fetch(url, {
      redirect: "error",
    });

    console.log("04 - Acceso sin autenticacion:", respuesta.status);

    assert.equal(tieneToken, false);
    assert.ok([401, 403].includes(respuesta.status));

    console.log("05 - PRUEBA DE PRIVACIDAD APROBADA");

  } finally {
    try {
      await archivo.delete({ ignoreNotFound: true });
      console.log("06 - Archivo temporal eliminado");
    } finally {
      await deleteApp(app);
    }
  }
}

ejecutar().catch((error) => {
  console.error("ERROR:", error.message);
  process.exitCode = 1;
});
