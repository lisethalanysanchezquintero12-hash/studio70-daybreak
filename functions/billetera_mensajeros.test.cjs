const {test} = require("node:test");
const assert = require("node:assert/strict");
const {
  validarSaldo, acreditar, debitar, validarRecarga, validarComision,
} = require("./billetera_mensajeros");

test("recargas permitidas", () => {
  for (const monto of [10000, 20000, 30000]) {
    assert.equal(validarRecarga(monto), monto);
  }
});

test("recargas invalidas", () => {
  for (const monto of [0, -10000, 15000, "10000", NaN, Infinity]) {
    assert.throws(() => validarRecarga(monto), RangeError);
  }
});

test("acreditacion y debito", () => {
  assert.equal(acreditar(0, 20000), 20000);
  assert.equal(debitar(20000, 1500), 18500);
  assert.equal(debitar(1500, 1500), 0);
});

test("saldo insuficiente", () => {
  assert.throws(() => debitar(1000, 1500), RangeError);
});

test("importes y saldos invalidos", () => {
  for (const valor of [-1, 0.5, NaN, Infinity, "1000"]) {
    assert.throws(() => validarSaldo(valor), RangeError);
    assert.throws(() => acreditar(1000, valor), RangeError);
    assert.throws(() => debitar(1000, valor), RangeError);
  }
  assert.throws(() => acreditar(1000, 0), RangeError);
  assert.throws(() => acreditar(Number.MAX_SAFE_INTEGER, 1), RangeError);
});

test("comision del diez por ciento", () => {
  assert.equal(validarComision(15000, 1500), 1500);
  assert.equal(validarComision(15005, 1501), 1501);
  assert.throws(() => validarComision(15000, 1000), RangeError);
});
