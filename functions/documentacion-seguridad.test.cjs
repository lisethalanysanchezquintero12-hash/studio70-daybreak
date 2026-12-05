const {test, before, after} = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const {randomUUID} = require("node:crypto");

const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");

const {
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
} = require("firebase/firestore");

const PROYECTO = "demo-studio70-restauracion";
const ADMIN = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";

const UID = "prueba_documental_" + randomUUID();
const OTRO = "prueba_otro_" + randomUUID();

const RUTA = `documentacion_mensajeros/${UID}`;
const DOCUMENTO = `${RUTA}/documentos/soat`;
const VERSION = `${DOCUMENTO}/versiones/prueba1`;

let entorno;

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: {
      host: "127.0.0.1",
      port: 8281,
      rules: fs.readFileSync(
          path.join(__dirname, "..", "firestore.test.rules"),
          "utf8",
      ),
    },
  });

  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    await setDoc(doc(db, RUTA), {
      prueba: true,
    });

    await setDoc(doc(db, DOCUMENTO), {
      tipo: "soat",
      estado: "pendiente",
      prueba: true,
    });

    await setDoc(doc(db, VERSION), {
      estado: "pendiente",
      prueba: true,
    });
  });
});

after(async () => {
  if (!entorno) return;

  try {
    await entorno.withSecurityRulesDisabled(async (contexto) => {
      const db = contexto.firestore();

      await deleteDoc(doc(db, VERSION));
      await deleteDoc(doc(db, DOCUMENTO));
      await deleteDoc(doc(db, RUTA));
    });
  } finally {
    await entorno.cleanup();
  }
});

const usuarios = [
  ["Propietario", UID],
  ["Otro mensajero", OTRO],
  ["Administrador", ADMIN],
  ["Sin autenticar", null],
];

function obtenerDb(uid) {
  if (uid === null) {
    return entorno.unauthenticatedContext().firestore();
  }

  return entorno.authenticatedContext(uid).firestore();
}

for (const [nombre, uid] of usuarios) {
  test(`${nombre} - No puede leer expediente`, async () => {
    const db = obtenerDb(uid);

    await assertFails(getDoc(doc(db, RUTA)));
  });

  test(`${nombre} - No puede leer documento`, async () => {
    const db = obtenerDb(uid);

    await assertFails(getDoc(doc(db, DOCUMENTO)));
  });

  test(`${nombre} - No puede listar documentos`, async () => {
    const db = obtenerDb(uid);

    await assertFails(
        getDocs(collection(db, `${RUTA}/documentos`)),
    );
  });

  test(`${nombre} - No puede crear documento`, async () => {
    const db = obtenerDb(uid);

    await assertFails(
        setDoc(doc(db, `${RUTA}/documentos/licencia_conduccion`), {
          estado: "aprobado",
        }),
    );
  });

  test(`${nombre} - No puede aprobar documento`, async () => {
    const db = obtenerDb(uid);

    await assertFails(
        updateDoc(doc(db, DOCUMENTO), {
          estado: "aprobado",
        }),
    );
  });

  test(`${nombre} - No puede eliminar documento`, async () => {
    const db = obtenerDb(uid);

    await assertFails(deleteDoc(doc(db, DOCUMENTO)));
  });

  test(`${nombre} - No puede leer versiones`, async () => {
    const db = obtenerDb(uid);

    await assertFails(getDoc(doc(db, VERSION)));
  });

  test(`${nombre} - No puede modificar versiones`, async () => {
    const db = obtenerDb(uid);

    await assertFails(
        updateDoc(doc(db, VERSION), {
          estado: "aprobado",
        }),
    );
  });
}

test("Servidor autorizado - Puede consultar documento", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    await assertSucceeds(getDoc(doc(db, DOCUMENTO)));
  });
});

test("Servidor autorizado - Puede actualizar documento", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    await assertSucceeds(
        updateDoc(doc(db, DOCUMENTO), {
          estado: "aprobado",
        }),
    );
  });
});
