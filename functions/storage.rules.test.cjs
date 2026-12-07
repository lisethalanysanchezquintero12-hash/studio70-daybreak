const { test, before, after } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");

const {
  ref,
  uploadBytes,
  getMetadata,
  deleteObject,
} = require("firebase/storage");

const PROJECT = "demo-studio70-security";
const BUCKET = "gs://demo-studio70-security.appspot.com";
const ADMIN = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";

const UID = "mensajero_prueba_storage";
const OTRO = "otro_mensajero_prueba_storage";

const VERSION = "documento_prueba_" + Date.now();
const RUTA = `mensajeros/${UID}/foto_perfil/${VERSION}`;

const FOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=",
  "base64"
);

let entorno;

before(async () => {
  entorno = await initializeTestEnvironment({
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

  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const storage = contexto.storage(BUCKET);

    await uploadBytes(ref(storage, RUTA), FOTO, {
      contentType: "image/png",
    });
  });
});

function storageUsuario(uid) {
  return entorno.authenticatedContext(uid, {
    firebase: {
      sign_in_provider: "password",
    },
  }).storage(BUCKET);
}

test("00 - Contexto privilegiado puede consultar el archivo", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const storage = contexto.storage(BUCKET);
    const metadata = await assertSucceeds(
      getMetadata(ref(storage, RUTA))
    );

    require("node:assert/strict").equal(metadata.fullPath, RUTA);
    require("node:assert/strict").equal(metadata.size, FOTO.length);
    require("node:assert/strict").equal(metadata.contentType, "image/png");
  });
});

test("01 - Propietario no puede consultar directamente su archivo", async () => {
  await assertFails(
    getMetadata(ref(storageUsuario(UID), RUTA))
  );
});

test("02 - Administrador no puede consultar directamente el archivo", async () => {
  await assertFails(
    getMetadata(ref(storageUsuario(ADMIN), RUTA))
  );
});

test("03 - Otro usuario no puede consultar el archivo", async () => {
  await assertFails(
    getMetadata(ref(storageUsuario(OTRO), RUTA))
  );
});

test("04 - Usuario sin autenticar no puede consultar", async () => {
  const storage = entorno.unauthenticatedContext().storage(BUCKET);

  await assertFails(
    getMetadata(ref(storage, RUTA))
  );
});

test("05 - Propietario no puede eliminar su archivo", async () => {
  await assertFails(
    deleteObject(ref(storageUsuario(UID), RUTA))
  );
});

after(async () => {
  if (!entorno) return;

  try {
    await entorno.withSecurityRulesDisabled(async (contexto) => {
      await deleteObject(ref(contexto.storage(BUCKET), RUTA));
    });
  } finally {
    await entorno.cleanup();
  }
});
