"use strict";

const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  initializeTestEnvironment,
  assertFails,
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

const proyecto = "demo-studio70-billetera";

if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8489") {
  throw new Error("Solo se permite Firestore aislado.");
}

const reglas = fs.readFileSync(
    path.join(__dirname, "../firestore.rules"),
    "utf8",
);

const coincidencia = reglas.match(
    /request\.auth\.uid\s*==\s*'([^']+)'/,
);

assert.ok(coincidencia, "Administrador no localizado.");

const adminUid = coincidencia[1];
const propietario = "mensajero-financiero-a";
const otro = "mensajero-financiero-b";
const cliente = "cliente-financiero";

const documentos = [
  {
    coleccion: "billeteras_mensajeros",
    id: propietario,
    datos: {
      mensajeroId: propietario,
      saldo: 10000,
    },
    cambio: {saldo: 999999},
  },
  {
    coleccion: "recargas_mensajeros",
    id: "recarga-prueba-financiera",
    datos: {
      mensajeroId: propietario,
      monto: 10000,
      estado: "pendiente",
    },
    cambio: {estado: "aprobada"},
  },
  {
    coleccion: "movimientos_billetera",
    id: "movimiento-prueba-financiera",
    datos: {
      mensajeroId: propietario,
      tipo: "recarga",
      monto: 10000,
      saldoPosterior: 10000,
    },
    cambio: {monto: 999999},
  },
  {
    coleccion: "referencias_pagos_billetera",
    id: "PAGOPRUEBA123",
    datos: {
      mensajeroId: propietario,
      monto: 10000,
    },
    cambio: {monto: 999999},
  },
];

let entorno;

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: proyecto,
    firestore: {
      host: "127.0.0.1",
      port: 8489,
      rules: reglas,
    },
  });

  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    for (const uid of [propietario, otro]) {
      await setDoc(doc(db, "mensajeros", uid), {
        rol: "mensajero",
        activo: true,
        disponible: true,
        servicioActualId: null,
      });
    }

    for (const item of documentos) {
      await setDoc(
          doc(db, item.coleccion, item.id),
          item.datos,
      );
    }
  });
});

after(async () => {
  if (entorno) {
    await entorno.cleanup();
  }
});

const roles = [
  ["Sin autenticacion", null],
  ["Cliente", cliente],
  ["Mensajero propietario", propietario],
  ["Otro mensajero", otro],
  ["Administrador", adminUid],
];

function obtenerFirestore(uid) {
  return uid ?
    entorno.authenticatedContext(uid).firestore() :
    entorno.unauthenticatedContext().firestore();
}

for (const [rol, uid] of roles) {
  for (const item of documentos) {
    test(`${rol}: acceso directo bloqueado en ${item.coleccion}`,
        async () => {
          const db = obtenerFirestore(uid);

          const existente = doc(
              db, item.coleccion, item.id,
          );

          const nuevo = doc(
              db, item.coleccion, item.id + "-nuevo",
          );

          await assertFails(getDoc(existente));

          await assertFails(
              getDocs(collection(db, item.coleccion)),
          );

          await assertFails(
              setDoc(nuevo, item.datos),
          );

          await assertFails(
              updateDoc(existente, item.cambio),
          );

          await assertFails(
              deleteDoc(existente),
          );
        });
  }
}

test("Los registros financieros permanecen intactos", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    for (const item of documentos) {
      const existente = await getDoc(
          doc(db, item.coleccion, item.id),
      );

      assert.equal(existente.exists(), true);
      assert.deepEqual(existente.data(), item.datos);

      const nuevo = await getDoc(
          doc(db, item.coleccion, item.id + "-nuevo"),
      );

      assert.equal(nuevo.exists(), false);
    }
  });
});