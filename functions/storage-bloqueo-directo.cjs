const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const {
  initializeTestEnvironment,
} = require("@firebase/rules-unit-testing");

const {
  ref,
  uploadBytes,
  getMetadata,
  getDownloadURL,
  deleteObject,
} = require("firebase/storage");

const PROJECT = "demo-studio70-restauracion";
const BUCKET = "gs://demo-studio70-restauracion.appspot.com";
const ADMIN = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";
const UID = "privado_" + randomUUID();

const RUTA = `mensajeros/${UID}/foto_perfil/${randomUUID()}`;

async function ejecutar() {
  const entorno = await initializeTestEnvironment({
    projectId: PROJECT,
    storage: {
      host: "127.0.0.1",
      port: 9198,
      rules: fs.readFileSync(
        path.join(__dirname, "..", "storage.test.rules"),
        "utf8"
      ),
    },
  });

  const contenido = Buffer.from("Archivo ficticio");

  async function bloqueado(nombre, operacion) {
    await assert.rejects(operacion, {
      code: "storage/unauthorized",
    });

    console.log("PASS - " + nombre);
  }

  try {
    await entorno.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(
        ref(ctx.storage(BUCKET), RUTA),
        contenido
      );
    });

    const propietario = entorno.authenticatedContext(UID, {
      firebase: { sign_in_provider: "password" },
    }).storage(BUCKET);

    const administrador = entorno.authenticatedContext(ADMIN, {
      firebase: { sign_in_provider: "password" },
    }).storage(BUCKET);

    const visitante = entorno.unauthenticatedContext()
      .storage(BUCKET);

    await bloqueado(
      "Propietario no puede subir directamente",
      uploadBytes(ref(propietario, RUTA + "_nuevo"), contenido)
    );

    await bloqueado(
      "Propietario no puede consultar directamente",
      getMetadata(ref(propietario, RUTA))
    );

    await bloqueado(
      "Administrador no puede consultar directamente",
      getMetadata(ref(administrador, RUTA))
    );

    await bloqueado(
      "Propietario no puede generar enlace",
      getDownloadURL(ref(propietario, RUTA))
    );

    await bloqueado(
      "Administrador no puede generar enlace",
      getDownloadURL(ref(administrador, RUTA))
    );

    await bloqueado(
      "Usuario sin autenticar no puede consultar",
      getMetadata(ref(visitante, RUTA))
    );

    await bloqueado(
      "Propietario no puede eliminar archivo",
      deleteObject(ref(propietario, RUTA))
    );

    console.log("7 DE 7 PRUEBAS APROBADAS");

  } finally {
    try {
      await entorno.withSecurityRulesDisabled(async (ctx) => {
        for (const destino of [RUTA, RUTA + "_nuevo"]) {
          try {
            await deleteObject(ref(ctx.storage(BUCKET), destino));
          } catch (error) {
            if (error.code !== "storage/object-not-found") {
              throw error;
            }
          }
        }
      });

      console.log("Archivos temporales eliminados");
    } finally {
      await entorno.cleanup();
    }
  }
}

ejecutar().catch((error) => {
  console.error("ERROR:", error.message);
  process.exitCode = 1;
});
