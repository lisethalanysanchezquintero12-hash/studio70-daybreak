const {randomUUID} = require("node:crypto");
const {initializeApp, deleteApp} = require("firebase-admin/app");
const {getStorage} = require("firebase-admin/storage");

const PROYECTO = "demo-studio70-restauracion";
const BUCKET = "demo-studio70-restauracion.appspot.com";

process.env.STORAGE_EMULATOR_HOST =
  "http://127.0.0.1:9198";

process.env.FIREBASE_STORAGE_EMULATOR_HOST =
  "127.0.0.1:9198";

const PREFIJO = "diagnostico_precondiciones/" + randomUUID();

const ORIGINAL = Buffer.from("contenido-original");
const ALTERADO = Buffer.from("contenido-alterado");

async function probarSDK(bucket, nombre, resumable) {
  const archivo = bucket.file(`${PREFIJO}/${nombre}.txt`);

  const opciones = {
    resumable,
    metadata: {
      contentType: "text/plain",
      cacheControl: "private, no-store",
    },
    preconditionOpts: {
      ifGenerationMatch: 0,
    },
  };

  await archivo.save(ORIGINAL, opciones);

  const [antes] = await archivo.getMetadata();

  let resultado;

  try {
    await archivo.save(ALTERADO, opciones);
    resultado = "SOBRESCRITURA PERMITIDA";
  } catch (error) {
    resultado = "RECHAZADA - Codigo: " + error.code;
  }

  const [despues] = await archivo.getMetadata();
  const [contenido] = await archivo.download();

  console.log("\nMODALIDAD:", nombre);
  console.log("Resultado:", resultado);
  console.log("Generacion anterior:", antes.generation);
  console.log("Generacion posterior:", despues.generation);
  console.log("Original conservado:", contenido.equals(ORIGINAL));
}

async function probarHTTP(bucket) {
  const ruta = `${PREFIJO}/http_directo.txt`;

  const url = new URL(
    `http://127.0.0.1:9198/upload/storage/v1/b/${BUCKET}/o`
  );

  url.searchParams.set("uploadType", "media");
  url.searchParams.set("name", ruta);
  url.searchParams.set("ifGenerationMatch", "0");

  async function subir(contenido) {
    const respuesta = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer owner",
        "Content-Type": "text/plain",
      },
      body: contenido,
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });

    await respuesta.arrayBuffer();

    return respuesta.status;
  }

  const primero = await subir(ORIGINAL);

  console.log("\nMODALIDAD: HTTP directo");
  console.log("Primera subida HTTP:", primero);

  if (primero < 200 || primero >= 300) {
    console.log("No se pudo comprobar la segunda subida");
    return;
  }

  const segundo = await subir(ALTERADO);

  console.log("Segunda subida HTTP:", segundo);

  const [contenido] = await bucket.file(ruta).download();

  console.log("Original conservado:", contenido.equals(ORIGINAL));
}

async function ejecutar() {
  const app = initializeApp({
    projectId: PROYECTO,
    storageBucket: BUCKET,
  });

  const bucket = getStorage(app).bucket(BUCKET);

  try {
    console.log("Proyecto:", PROYECTO);
    console.log("Prefijo temporal:", PREFIJO);

    for (const [nombre, resumable] of [
      ["subida_simple", false],
      ["subida_reanudable", true],
    ]) {
      try {
        await probarSDK(bucket, nombre, resumable);
      } catch (error) {
        console.log("Error en", nombre, error.code, error.message);
      }
    }

    await probarHTTP(bucket);

  } finally {
    try {
      const [archivos] = await bucket.getFiles({
        prefix: PREFIJO + "/",
      });

      for (const archivo of archivos) {
        await archivo.delete({
          ignoreNotFound: true,
        });
      }

      console.log("\nArchivos temporales eliminados");

    } finally {
      await deleteApp(app);
    }
  }
}

ejecutar().catch((error) => {
  console.error("ERROR:", error.message);
  process.exitCode = 1;
});
