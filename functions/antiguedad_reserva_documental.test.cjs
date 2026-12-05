"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {Timestamp} = require("firebase-admin/firestore");

const {
  ANTIGUEDAD_MINIMA_MS,
  evaluarAntiguedadReserva,
} = require("./antiguedad_reserva_documental");

const AHORA = new Date("2026-12-04T20:00:00.000Z");

function reserva(antiguedadMs) {
  return {
    estadoAlmacenamiento: "reservado",
    fechaReserva: Timestamp.fromMillis(
        AHORA.getTime() - antiguedadMs,
    ),
  };
}

test("01 - Tiempo minimo de 15 minutos", () => {
  assert.equal(ANTIGUEDAD_MINIMA_MS, 900000);
});

test("02 - Reserva recien creada", () => {
  const resultado = evaluarAntiguedadReserva(
      reserva(0), AHORA,
  );

  assert.equal(resultado.antiguedadMs, 0);
  assert.equal(resultado.antiguedadSuficiente, false);
});

test("03 - Reserva de cinco minutos protegida", () => {
  const resultado = evaluarAntiguedadReserva(
      reserva(300000), AHORA,
  );

  assert.equal(resultado.antiguedadSuficiente, false);
});

test("04 - Un milisegundo antes del limite", () => {
  const resultado = evaluarAntiguedadReserva(
      reserva(899999), AHORA,
  );

  assert.equal(resultado.antiguedadSuficiente, false);
});

test("05 - Exactamente quince minutos", () => {
  const resultado = evaluarAntiguedadReserva(
      reserva(900000), AHORA,
  );

  assert.equal(resultado.antiguedadSuficiente, true);
});

test("06 - Un milisegundo despues del limite", () => {
  const resultado = evaluarAntiguedadReserva(
      reserva(900001), AHORA,
  );

  assert.equal(resultado.antiguedadSuficiente, true);
});

test("07 - Reserva antigua de 24 horas", () => {
  const resultado = evaluarAntiguedadReserva(
      reserva(86400000), AHORA,
  );

  assert.equal(resultado.antiguedadSuficiente, true);
});

test("08 - Fecha futura rechazada", () => {
  assert.throws(
      () => evaluarAntiguedadReserva(reserva(-1), AHORA),
      {code: "data-loss"},
  );
});

test("09 - Documento almacenado protegido", () => {
  const registro = {
    ...reserva(900000),
    estadoAlmacenamiento: "almacenado",
  };

  assert.throws(
      () => evaluarAntiguedadReserva(registro, AHORA),
      {code: "failed-precondition"},
  );
});

test("10 - Documento fallido protegido", () => {
  const registro = {
    ...reserva(900000),
    estadoAlmacenamiento: "fallido",
  };

  assert.throws(
      () => evaluarAntiguedadReserva(registro, AHORA),
      {code: "failed-precondition"},
  );
});

test("11 - Reserva inexistente rechazada", () => {
  assert.throws(
      () => evaluarAntiguedadReserva(null, AHORA),
      {code: "failed-precondition"},
  );
});

test("12 - Fecha de reserva invalida rechazada", () => {
  for (const fechaReserva of [
    null,
    undefined,
    "2026-12-04",
    123456,
    new Date(),
  ]) {
    assert.throws(
        () => evaluarAntiguedadReserva({
          estadoAlmacenamiento: "reservado",
          fechaReserva,
        }, AHORA),
        {code: "data-loss"},
    );
  }
});

test("13 - Fecha de evaluacion invalida rechazada", () => {
  for (const ahora of [
    null,
    "2026-12-04",
    new Date(NaN),
  ]) {
    assert.throws(
        () => evaluarAntiguedadReserva(reserva(0), ahora),
        {code: "invalid-argument"},
    );
  }
});

test("14 - Registro original permanece intacto", () => {
  const registro = Object.freeze(reserva(900000));
  const anterior = {...registro};

  const resultado = evaluarAntiguedadReserva(
      registro, AHORA,
  );

  assert.deepEqual(registro, anterior);

  assert.deepEqual(resultado, {
    antiguedadMs: 900000,
    antiguedadMinimaMs: 900000,
    antiguedadSuficiente: true,
  });
});