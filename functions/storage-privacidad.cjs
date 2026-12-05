const { randomUUID } = require("node:crypto");

const {
  initializeTestEnvironment,
} = require("@firebase/rules-unit-testing");

const {
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject,
} = require("firebase/storage");

const {
  doc,
  setDoc,
  deleteDoc,
} = require("firebase/firestore");

const PROJECT = "demo-studio70-restauracion";
const BUCKET = "gs://demo-studio70-restauracion.appspot.com";

const UID = "privacidad_storage_" + randomUUID();
const RUTA = `mensajeros/${UID}/foto_perfil/${randomUUID()}`;

const FOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=",
  "base64"
);

async function ejecutar() {
  const entorno = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: {
      host: "127.0.0.1",
      port: 8281,
    },
    storage: {
      host: "127.0.0.1",
      port: 9198,
    },
  });

  try {
    await entorno.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "mensajeros", UID), {
        nombre: "Prueba privacidad",
        rol: "mensajero",
        activo: true,
        disponible: false,
        servicioActualId: null,
      });
    });

    const storage = entorno.authenticatedContext(UID, {
      firebase: {
        sign_in_provider: "password",
      },
    }).storage(BUCKET);

    const archivo = ref(storage, RUTA);

    await uploadBytes(archivo, FOTO, {
      contentType: "image/png",
    });

    console.log("01 - Archivo ficticio subido correctamente");

    const enlace = await getDownloadURL(archivo);
    const url = new URL(enlace);

    if (url.hostname !== "127.0.0.1" || url.port !== "9198") {
      throw new Error("Enlace fuera del emulador local");
    }

    console.log("02 - Token presente:", url.searchParams.has("token"));

    const respuesta = await fetch(url, {
      redirect: "error",
    });

    console.log("03 - Descarga sin autenticacion:", respuesta.status);

    if (respuesta.ok) {
      console.log("ALERTA: El enlace permite acceso sin iniciar sesion");
    } else {
      console.log("La descarga sin autenticacion fue rechazada");
    }

    url.searchParams.delete("token");

    const sinToken = await fetch(url, {
      redirect: "error",
    });

    console.log("04 - Descarga sin token:", sinToken.status);

  } finally {
    try {
      await entorno.withSecurityRulesDisabled(async (ctx) => {
        try {
          await deleteObject(ref(ctx.storage(BUCKET), RUTA));
        } catch (error) {
          if (error.code !== "storage/object-not-found") {
            throw error;
          }
        } finally {
          await deleteDoc(doc(ctx.firestore(), "mensajeros", UID));
        }
      });

      console.log("05 - Datos temporales eliminados");
    } finally {
      await entorno.cleanup();
    }
  }
}

ejecutar().catch((error) => {
  console.error("ERROR:", error.code || error.name);
  process.exitCode = 1;
});
