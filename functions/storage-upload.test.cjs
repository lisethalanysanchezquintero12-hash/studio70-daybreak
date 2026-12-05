const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const {
  initializeTestEnvironment,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");

const {
  doc,
  setDoc,
  deleteDoc,
} = require("firebase/firestore");

const {
  ref,
  uploadBytes,
  deleteObject,
} = require("firebase/storage");

const PROJECT = "demo-studio70-restauracion";
const BUCKET = "gs://demo-studio70-restauracion.appspot.com";

const ID = randomUUID();
const UID = "mensajero_storage_" + ID;
const OTRO = "otro_storage_" + ID;
const CLIENTE = "cliente_storage_" + ID;

const FOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=",
  "base64"
);

const PDF = Buffer.from("%PDF-1.4\nDocumento ficticio\n%%EOF");

let entorno;
const archivos = new Set();
const perfiles = new Set();

function storageUsuario(uid, proveedor = "password") {
  return entorno.authenticatedContext(uid, {
    firebase: {
      sign_in_provider: proveedor,
    },
  }).storage(BUCKET);
}

function ruta(uid, tipo) {
  return `mensajeros/${uid}/${tipo}/${randomUUID()}`;
}

function subir(storage, destino, contenido, formato) {
  archivos.add(destino);

  return uploadBytes(
    ref(storage, destino),
    contenido,
    { contentType: formato }
  );
}

async function denegado(promesa) {
  await assert.rejects(promesa, {
    code: "storage/unauthorized",
  });
}

before(async () => {
  entorno = await initializeTestEnvironment({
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

  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    for (const uid of [UID, OTRO]) {
      perfiles.add(uid);

      await setDoc(doc(db, "mensajeros", uid), {
        nombre: "Prueba temporal Storage",
        rol: "mensajero",
        activo: true,
        disponible: false,
        servicioActualId: null,
      });
    }
  });
});

test("01 - Mensajero puede subir fotografia", async () => {
  await assertSucceeds(
    subir(
      storageUsuario(UID),
      ruta(UID, "foto_perfil"),
      FOTO,
      "image/png"
    )
  );
});

test("02 - Usuario sin perfil no puede subir", async () => {
  await denegado(
    subir(
      storageUsuario(CLIENTE),
      ruta(CLIENTE, "foto_perfil"),
      FOTO,
      "image/png"
    )
  );
});

test("03 - Usuario anonimo no puede subir", async () => {
  await denegado(
    subir(
      storageUsuario(UID, "anonymous"),
      ruta(UID, "foto_perfil"),
      FOTO,
      "image/png"
    )
  );
});

test("04 - Mensajero no puede subir a otra cuenta", async () => {
  await denegado(
    subir(
      storageUsuario(UID),
      ruta(OTRO, "foto_perfil"),
      FOTO,
      "image/png"
    )
  );
});

test("05 - Mensajero puede subir documento PDF", async () => {
  await assertSucceeds(
    subir(
      storageUsuario(UID),
      ruta(UID, "soat"),
      PDF,
      "application/pdf"
    )
  );
});

test("06 - Foto de perfil no admite PDF", async () => {
  await denegado(
    subir(
      storageUsuario(UID),
      ruta(UID, "foto_perfil"),
      PDF,
      "application/pdf"
    )
  );
});

test("07 - Archivo superior a 5 MiB bloqueado", async () => {
  await denegado(
    subir(
      storageUsuario(UID),
      ruta(UID, "soat"),
      Buffer.alloc(5 * 1024 * 1024 + 1),
      "application/pdf"
    )
  );
});

test("08 - Archivo vacio bloqueado", async () => {
  await denegado(
    subir(
      storageUsuario(UID),
      ruta(UID, "foto_perfil"),
      Buffer.alloc(0),
      "image/png"
    )
  );
});

test("09 - Formato no autorizado bloqueado", async () => {
  await denegado(
    subir(
      storageUsuario(UID),
      ruta(UID, "soat"),
      Buffer.from("archivo de prueba"),
      "text/plain"
    )
  );
});

test("10 - Sobrescribir documento bloqueado", async () => {
  const storage = storageUsuario(UID);
  const destino = ruta(UID, "foto_perfil");

  await assertSucceeds(
    subir(storage, destino, FOTO, "image/png")
  );

  await denegado(
    subir(storage, destino, FOTO, "image/png")
  );
});

after(async () => {
  if (!entorno) return;

  const errores = [];

  try {
    await entorno.withSecurityRulesDisabled(async (contexto) => {
      const storage = contexto.storage(BUCKET);
      const db = contexto.firestore();

      for (const destino of archivos) {
        try {
          await deleteObject(ref(storage, destino));
        } catch (error) {
          if (error.code !== "storage/object-not-found") {
            errores.push(error);
          }
        }
      }

      for (const uid of perfiles) {
        try {
          await deleteDoc(doc(db, "mensajeros", uid));
        } catch (error) {
          errores.push(error);
        }
      }
    });
  } finally {
    await entorno.cleanup();
  }

  if (errores.length) {
    throw new AggregateError(errores, "Error de limpieza");
  }

  console.log("Datos temporales eliminados correctamente");
});
