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

const ID = "prueba_" +
  randomUUID().replace(/-/g, "");

const UID = ID + "_mensajero";
const OTRO = ID + "_otro";
const CLIENTE = ID + "_cliente";

const global = "intentos_documentales_global/" + ID;

const usuario =
  "intentos_documentales_usuarios/" + UID;

const rutas = [
  global,
  global + "/dias/2026-01-01",
  global + "/minutos/29453760",
  usuario,
  usuario + "/dias/2026-01-01",
  usuario + "/minutos/29453760",
];

const datos = {
  propietario: UID,
  periodo: "2026-01-01",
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
          "../firestore.test.rules"
        ),
        "utf8"
      ),
    },
  });

  await entorno.withSecurityRulesDisabled(
    async contexto => {
      const db = contexto.firestore();

      for (const ruta of rutas) {
        await setDoc(doc(db, ruta), datos);
      }
    }
  );

  console.log("Proyecto:", PROYECTO);
  console.log("Identificador de prueba:", ID);
});

function obtenerDB(tipo) {
  if (tipo === "sin_autenticacion") {
    return entorno
      .unauthenticatedContext()
      .firestore();
  }

  const identidades = {
    propietario: UID,
    otro_mensajero: OTRO,
    cliente: CLIENTE,
    administrador: ADMIN_UID,
  };

  return entorno
    .authenticatedContext(
      identidades[tipo],
      {
        firebase: {
          sign_in_provider: "password",
        },
      }
    )
    .firestore();
}

const actores = [
  "propietario",
  "otro_mensajero",
  "cliente",
  "administrador",
  "sin_autenticacion",
];

for (const actor of actores) {
  for (const ruta of rutas) {
    test(
      actor + " no puede leer " + ruta,
      async () => {
        const db = obtenerDB(actor);

        await assertFails(
          getDoc(doc(db, ruta))
        );
      }
    );

    test(
      actor + " no puede modificar " + ruta,
      async () => {
        const db = obtenerDB(actor);

        await assertFails(
          updateDoc(doc(db, ruta), {
            total: 0,
          })
        );

        await assertFails(
          setDoc(doc(db, ruta), {
            ...datos,
            total: 0,
          })
        );

        await assertFails(
          deleteDoc(doc(db, ruta))
        );

        const partes = ruta.split("/");
        partes[partes.length - 1] += "_nuevo";

        await assertFails(
          setDoc(
            doc(db, partes.join("/")),
            datos
          )
        );

        const coleccion =
          ruta.split("/").slice(0, -1).join("/");

        await assertFails(
          getDocs(collection(db, coleccion))
        );
      }
    );
  }
}

test("Servidor puede consultar contadores", async () => {
  await entorno.withSecurityRulesDisabled(
    async contexto => {
      const db = contexto.firestore();

      for (const ruta of rutas) {
        const resultado = await assertSucceeds(
          getDoc(doc(db, ruta))
        );

        assert.equal(resultado.exists(), true);
        assert.equal(resultado.data().total, 3);
      }
    }
  );
});

test("Servidor puede actualizar contadores", async () => {
  await entorno.withSecurityRulesDisabled(
    async contexto => {
      const db = contexto.firestore();

      for (const ruta of rutas) {
        await assertSucceeds(
          updateDoc(doc(db, ruta), {
            total: 4,
          })
        );

        const resultado = await getDoc(
          doc(db, ruta)
        );

        assert.equal(resultado.data().total, 4);
      }
    }
  );
});

test.after(async () => {
  if (!entorno) return;

  try {
    await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        for (const ruta of [...rutas].reverse()) {
          await deleteDoc(doc(db, ruta));
        }

        for (const ruta of rutas) {
          const resultado = await getDoc(
            doc(db, ruta)
          );

          assert.equal(resultado.exists(), false);
        }
      }
    );

    console.log(
      "Limpieza de documentos ficticios: correcta"
    );
  } finally {
    await entorno.cleanup();
  }
});