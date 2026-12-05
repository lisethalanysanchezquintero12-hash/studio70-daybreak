"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {randomUUID} = require("node:crypto");

const {
  initializeTestEnvironment,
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

const ID = "prueba_" +
  randomUUID().replace(/-/g, "");

const UID = ID + "_mensajero";
const OTRO = ID + "_otro";
const CLIENTE = ID + "_cliente";

const BASE =
  "limites_lectura_documental_global/" + ID;

const rutas = [
  BASE,
  BASE + "/dias/2026-01-01",
  BASE + "/minutos/29453760",
];

const nuevas = rutas.map(
    ruta => ruta + "_nuevo",
);

const datos = {
  propietario: "global",
  operacion: "consulta",
  periodo: "2026-01-01",
  total: 3,
};

let entorno;

async function denegado(operacion) {
  await assert.rejects(
      operacion,
      error => error.code === "permission-denied",
  );
}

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

        for (const ruta of [...rutas, ...nuevas]) {
          const resultado = await getDoc(doc(db, ruta));

          assert.equal(
              resultado.exists(),
              false,
              "La ruta ficticia ya existe.",
          );
        }

        for (const ruta of rutas) {
          await setDoc(doc(db, ruta), datos);
        }
      },
  );

  console.log("Proyecto:", PROYECTO);
  console.log("Identificador de prueba:", ID);
});

function obtenerDB(actor) {
  if (actor === "sin_autenticacion") {
    return entorno
        .unauthenticatedContext()
        .firestore();
  }

  const identidades = {
    anonimo: ID + "_anonimo",
    mensajero: UID,
    otro_mensajero: OTRO,
    cliente: CLIENTE,
    administrador: ADMIN_UID,
  };

  return entorno.authenticatedContext(
      identidades[actor],
      {
        firebase: {
          sign_in_provider:
            actor === "anonimo" ?
              "anonymous" : "password",
        },
      },
  ).firestore();
}

const actores = [
  "sin_autenticacion",
  "anonimo",
  "mensajero",
  "otro_mensajero",
  "cliente",
  "administrador",
];

for (const actor of actores) {
  test(actor + " no puede leer contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      await denegado(
          getDoc(doc(db, ruta)),
      );
    }
  });

  test(actor + " no puede listar contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      const padre =
        ruta.split("/").slice(0, -1).join("/");

      await denegado(
          getDocs(collection(db, padre)),
      );
    }
  });

  test(actor + " no puede crear contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of nuevas) {
      await denegado(
          setDoc(doc(db, ruta), datos),
      );
    }
  });

  test(actor + " no puede actualizar contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      await denegado(
          updateDoc(doc(db, ruta), {total: 0}),
      );
    }
  });

  test(actor + " no puede sobrescribir contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      await denegado(
          setDoc(doc(db, ruta), {
            ...datos,
            total: 0,
          }),
      );
    }
  });

  test(actor + " no puede eliminar contadores", async () => {
    const db = obtenerDB(actor);

    for (const ruta of rutas) {
      await denegado(
          deleteDoc(doc(db, ruta)),
      );
    }
  });
}

test("37 - Contadores originales intactos", async () => {
  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        for (const ruta of rutas) {
          const resultado = await assertSucceeds(
              getDoc(doc(db, ruta)),
          );

          assert.equal(resultado.exists(), true);
          assert.deepEqual(resultado.data(), datos);
        }
      },
  );
});

test("38 - No se crearon contadores adicionales", async () => {
  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        for (const ruta of nuevas) {
          const resultado = await getDoc(doc(db, ruta));

          assert.equal(resultado.exists(), false);
        }
      },
  );
});

test("39 - Contexto privilegiado puede actualizar", async () => {
  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        for (const ruta of rutas) {
          await assertSucceeds(
              updateDoc(doc(db, ruta), {total: 4}),
          );

          const resultado = await getDoc(doc(db, ruta));

          assert.equal(resultado.data().total, 4);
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

          const limpiar = [
            ...rutas,
            ...nuevas,
          ].reverse();

          for (const ruta of limpiar) {
            await deleteDoc(doc(db, ruta));
          }

          for (const ruta of limpiar) {
            const resultado = await getDoc(doc(db, ruta));

            assert.equal(resultado.exists(), false);
          }
        },
    );

    console.log(
        "Limpieza de documentos ficticios: correcta",
    );
  } finally {
    await entorno.cleanup();
  }
});