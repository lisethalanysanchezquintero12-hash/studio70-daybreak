"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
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

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const PROYECTO = "demo-studio70-restauracion";

const ID = "prueba_revision_" +
    randomUUID().replace(/-/g, "");

const raiz = "limites_revision_documental/" + ID;

const rutas = [
  raiz,
  raiz + "/dias/2026-01-01",
  raiz + "/minutos/29453760",
];

const datos = {
  propietario: ID,
  operacion: "revision",
  periodo: "prueba",
  total: 3,
};

let entorno;

test.before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: {
      host: "127.0.0.1",
      port: 8281,
      rules: fs.readFileSync(
          path.resolve(
              __dirname,
              "../firestore.test.rules",
          ),
          "utf8",
      ),
    },
  });

  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        for (const ruta of rutas) {
          await setDoc(doc(db, ruta), datos);
        }
      },
  );

  console.log("Proyecto:", PROYECTO);
  console.log("Identificador ficticio:", ID);
});

function obtenerDB(actor) {
  if (actor === "Sin autenticacion") {
    return entorno
        .unauthenticatedContext()
        .firestore();
  }

  const identidades = {
    Propietario: ID,
    Mensajero: ID + "_mensajero",
    Cliente: ID + "_cliente",
    Administrador: ADMIN_UID,
    Anonimo: ID + "_anonimo",
  };

  return entorno.authenticatedContext(
      identidades[actor],
      {
        firebase: {
          sign_in_provider:
              actor === "Anonimo" ?
                "anonymous" :
                "password",
        },
      },
  ).firestore();
}

const actores = [
  "Propietario",
  "Mensajero",
  "Cliente",
  "Administrador",
  "Anonimo",
  "Sin autenticacion",
];

for (const actor of actores) {
  test(actor + " - No puede leer contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      await assertFails(
          getDoc(doc(db, ruta)),
      );
    }
  });

  test(actor + " - No puede listar contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      const padre = ruta
          .split("/")
          .slice(0, -1)
          .join("/");

      await assertFails(
          getDocs(collection(db, padre)),
      );
    }
  });

  test(actor + " - No puede crear contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      await assertFails(
          setDoc(
              doc(db, ruta + "_nuevo"),
              datos,
          ),
      );
    }
  });

  test(actor + " - No puede modificar contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      await assertFails(
          updateDoc(doc(db, ruta), {
            total: 0,
          }),
      );
    }
  });

  test(actor + " - No puede sobrescribir contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      await assertFails(
          setDoc(doc(db, ruta), {
            ...datos,
            total: 0,
          }),
      );
    }
  });

  test(actor + " - No puede eliminar contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      await assertFails(
          deleteDoc(doc(db, ruta)),
      );
    }
  });
}

test("Servidor autorizado puede leer contadores", async () => {
  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        for (const ruta of rutas) {
          const resultado = await assertSucceeds(
              getDoc(doc(db, ruta)),
          );

          assert.equal(resultado.exists(), true);
        }
      },
  );
});

test("Contadores originales permanecen intactos", async () => {
  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        for (const ruta of rutas) {
          const resultado = await getDoc(
              doc(db, ruta),
          );

          assert.deepEqual(resultado.data(), datos);
        }
      },
  );
});

test("No se crearon contadores fraudulentos", async () => {
  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        for (const ruta of rutas) {
          const resultado = await getDoc(
              doc(db, ruta + "_nuevo"),
          );

          assert.equal(resultado.exists(), false);
        }
      },
  );
});

test.after(async () => {
  if (!entorno) return;

  try {
    await entorno.withSecurityRulesDisabled(
        async contexto => {
          const db = contexto.firestore();

          for (const ruta of [...rutas].reverse()) {
            await deleteDoc(doc(db, ruta + "_nuevo"));
            await deleteDoc(doc(db, ruta));
          }

          for (const ruta of rutas) {
            assert.equal(
                (await getDoc(doc(db, ruta))).exists(),
                false,
            );

            assert.equal(
                (await getDoc(
                    doc(db, ruta + "_nuevo"),
                )).exists(),
                false,
            );
          }
        },
    );

    console.log("Limpieza de datos ficticios: correcta");
  } finally {
    await entorno.cleanup();
  }
});