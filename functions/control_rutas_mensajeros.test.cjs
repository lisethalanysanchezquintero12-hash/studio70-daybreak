"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  crearControlRutas,
  COOLDOWN_MS,
  LIMITE_DIA,
} = require("./control_rutas_mensajeros");

class HttpsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

test("01 limites independientes", () => {
  assert.equal(COOLDOWN_MS, 15000);
  assert.equal(LIMITE_DIA, 100);
});

test("02 primera consulta y cooldown", async () => {
  const store = {};
  const db = {
    collection: () => ({
      doc: (id) => ({id}),
    }),
    runTransaction: async (fn) => fn({
      get: async (ref) => ({
        data: () => store[ref.id] || {},
      }),
      set: (ref, data) => {
        store[ref.id] = data;
      },
    }),
  };

  const controlar = crearControlRutas(db, HttpsError);
  const original = Date.now;
  const ahora = original();

  try {
    await controlar("mensajero1");
    assert.equal(store.mensajero1.totalDia, 1);

    Date.now = () => ahora + 1000;

    await assert.rejects(
      () => controlar("mensajero1"),
      {code: "resource-exhausted"},
    );

    Date.now = () => ahora + 16000;

    await controlar("mensajero1");
    assert.equal(store.mensajero1.totalDia, 2);
  } finally {
    Date.now = original;
  }
});

test("03 limite diario", async () => {
  const dia = new Date(
      Date.now() - 5 * 60 * 60 * 1000,
  ).toISOString().slice(0, 10);

  const db = {
    collection: () => ({
      doc: () => ({}),
    }),
    runTransaction: async (fn) => fn({
      get: async () => ({
        data: () => ({
          dia,
          totalDia: 100,
          ultimaConsultaMs: 0,
        }),
      }),
      set: () => {},
    }),
  };

  const controlar = crearControlRutas(db, HttpsError);

  await assert.rejects(
      () => controlar("mensajero1"),
      {code: "resource-exhausted"},
  );
});