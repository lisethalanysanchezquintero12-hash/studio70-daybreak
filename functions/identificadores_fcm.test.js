const {test} = require("node:test");
const assert = require("node:assert/strict");

const {
  fidValido,
  tokenSimuladoValido,
} = require("./identificadores_fcm");

test("01 - FID con formato valido", () => {
  assert.equal(fidValido("c" + "A".repeat(21)), true);
});

test("02 - Prefijos FID permitidos", () => {
  for (const prefijo of ["c", "d", "e", "f"]) {
    assert.equal(fidValido(prefijo + "A".repeat(21)), true);
  }
});

test("03 - FID demasiado corto", () => {
  assert.equal(fidValido("c123"), false);
});

test("04 - FID demasiado largo", () => {
  assert.equal(fidValido("c" + "A".repeat(22)), false);
});

test("05 - FID con prefijo incorrecto", () => {
  assert.equal(fidValido("z" + "A".repeat(21)), false);
});

test("06 - FID con espacios", () => {
  assert.equal(fidValido("c " + "A".repeat(20)), false);
});

test("07 - FID con caracteres invalidos", () => {
  assert.equal(fidValido("c@" + "A".repeat(20)), false);
});

test("08 - FID con tipo incorrecto", () => {
  assert.equal(fidValido(null), false);
  assert.equal(fidValido(123456789), false);
  assert.equal(fidValido(undefined), false);
});

test("09 - Token Android simulado valido", () => {
  assert.equal(tokenSimuladoValido(
      "STUDIO70_ANDROID_PRUEBA_" + "a".repeat(64),
  ), true);
});

test("10 - Token simulado de pruebas valido", () => {
  assert.equal(tokenSimuladoValido(
      "STUDIO70_TOKEN_SIMULADO_123456789",
  ), true);
});

test("11 - Token simulado con espacios", () => {
  assert.equal(tokenSimuladoValido(
      "STUDIO70_ANDROID_PRUEBA_ABC DEF",
  ), false);
});

test("12 - Token simulado sin identificador", () => {
  assert.equal(tokenSimuladoValido(
      "STUDIO70_ANDROID_PRUEBA_",
  ), false);
});

test("13 - FID rechazado como token simulado", () => {
  assert.equal(tokenSimuladoValido(
      "c" + "A".repeat(21),
  ), false);
});

test("14 - Token simulado rechazado como FID", () => {
  assert.equal(fidValido(
      "STUDIO70_TOKEN_SIMULADO_123456789",
  ), false);
});

test("15 - Token simulado demasiado largo", () => {
  assert.equal(tokenSimuladoValido(
      "STUDIO70_ANDROID_PRUEBA_" + "A".repeat(4097),
  ), false);
});

test("16 - Token simulado con tipo incorrecto", () => {
  assert.equal(tokenSimuladoValido(null), false);
  assert.equal(tokenSimuladoValido(123456789), false);
});

test("17 - FID con salto de linea final", () => {
  assert.equal(fidValido("c" + "A".repeat(21) + "\n"), false);
});

test("18 - FID con CRLF final", () => {
  assert.equal(fidValido("c" + "A".repeat(21) + "\r\n"), false);
});

test("19 - Token simulado con salto de linea final", () => {
  assert.equal(tokenSimuladoValido(
      "STUDIO70_TOKEN_SIMULADO_123456789\n",
  ), false);
});

test("20 - Token simulado con CRLF final", () => {
  assert.equal(tokenSimuladoValido(
      "STUDIO70_TOKEN_SIMULADO_123456789\r\n",
  ), false);
});
