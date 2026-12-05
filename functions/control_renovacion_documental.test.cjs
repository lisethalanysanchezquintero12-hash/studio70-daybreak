"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");

const {
  referenciaControlRenovacion: referencia,
} = require("./control_renovacion_documental");

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8281";

function construirReferencia(path) {
  return {
    path,
    collection(nombre) {
      return construirReferencia(`${path}/${nombre}`);
    },
    doc(nombre) {
      return construirReferencia(`${path}/${nombre}`);
    },
  };
}

const db = {
  projectId: "demo-studio70-restauracion",
  collection(nombre) {
    return construirReferencia(nombre);
  },
};

test("01 - Referencia SOAT correcta", () => {
  assert.equal(
      referencia(db, "mensajero1", "soat").path,
      "documentacion_mensajeros/mensajero1/documentos/soat",
  );
});

test("02 - Referencia licencia correcta", () => {
  assert.equal(
      referencia(db, "mensajero1", "licencia_conduccion").path,
      "documentacion_mensajeros/mensajero1/documentos/licencia_conduccion",
  );
});

test("03 - Mismo documento utiliza mismo control", () => {
  assert.equal(
      referencia(db, "mensajero1", "soat").path,
      referencia(db, "mensajero1", "soat").path,
  );
});

test("04 - Mensajeros independientes", () => {
  assert.notEqual(
      referencia(db, "mensajero1", "soat").path,
      referencia(db, "mensajero2", "soat").path,
  );
});

test("05 - Tipos documentales independientes", () => {
  assert.notEqual(
      referencia(db, "mensajero1", "soat").path,
      referencia(db, "mensajero1", "foto_perfil").path,
  );
});

test("06 - Proyecto de produccion bloqueado", () => {
  assert.throws(
      () => referencia(
          {...db, projectId: "studio-70-d91e3"},
          "mensajero1",
          "soat",
      ),
      {code: "failed-precondition"},
  );
});

test("07 - Conexion sin emulador bloqueada", () => {
  const anterior = process.env.FIRESTORE_EMULATOR_HOST;

  try {
    delete process.env.FIRESTORE_EMULATOR_HOST;

    assert.throws(
        () => referencia(db, "mensajero1", "soat"),
        {code: "failed-precondition"},
    );
  } finally {
    process.env.FIRESTORE_EMULATOR_HOST = anterior;
  }
});

test("08 - Puerto no autorizado bloqueado", () => {
  const anterior = process.env.FIRESTORE_EMULATOR_HOST;

  try {
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:9999";

    assert.throws(
        () => referencia(db, "mensajero1", "soat"),
        {code: "failed-precondition"},
    );
  } finally {
    process.env.FIRESTORE_EMULATOR_HOST = anterior;
  }
});

test("09 - Identificador vacio rechazado", () => {
  assert.throws(
      () => referencia(db, "", "soat"),
      {code: "invalid-argument"},
  );
});

test("10 - Identificador manipulado rechazado", () => {
  assert.throws(
      () => referencia(db, "../otro/mensajero", "soat"),
      {code: "invalid-argument"},
  );
});

test("11 - Identificador demasiado largo rechazado", () => {
  assert.throws(
      () => referencia(db, "a".repeat(129), "soat"),
      {code: "invalid-argument"},
  );
});

test("12 - Tipo documental desconocido rechazado", () => {
  assert.throws(
      () => referencia(db, "mensajero1", "desconocido"),
      {code: "invalid-argument"},
  );
});