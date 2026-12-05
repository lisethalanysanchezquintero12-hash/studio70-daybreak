const {test} = require("node:test");
const assert = require("node:assert/strict");

const {
  TAMANO_MAXIMO,
  TIPOS_DOCUMENTOS,
  tipoDocumentoValido,
  detectarFormato,
  validarDocumento,
} = require("./documentos_mensajeros");

const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const JPG = Buffer.from("ffd8ffe000", "hex");
const PDF = Buffer.from("%PDF-1.7");
const TEXTO = Buffer.from("Archivo no autorizado");

test("01 - Existen siete tipos de documentos", () => {
  assert.equal(Object.keys(TIPOS_DOCUMENTOS).length, 7);
});

test("02 - Todos los tipos registrados son validos", () => {
  for (const tipo of Object.keys(TIPOS_DOCUMENTOS)) {
    assert.equal(tipoDocumentoValido(tipo), true);
  }
});

test("03 - Tipo desconocido rechazado", () => {
  assert.equal(tipoDocumentoValido("documento_falso"), false);
});

test("04 - Tipo heredado rechazado", () => {
  assert.equal(tipoDocumentoValido("__proto__"), false);
  assert.equal(tipoDocumentoValido("constructor"), false);
});

test("05 - Identifica PNG", () => {
  assert.equal(detectarFormato(PNG), "image/png");
});

test("06 - Identifica JPG", () => {
  assert.equal(detectarFormato(JPG), "image/jpeg");
});

test("07 - Identifica PDF", () => {
  assert.equal(detectarFormato(PDF), "application/pdf");
});

test("08 - Rechaza formato desconocido", () => {
  assert.equal(detectarFormato(TEXTO), null);
});

test("09 - Fotografia PNG aceptada preliminarmente", () => {
  const resultado = validarDocumento("foto_perfil", PNG);
  assert.equal(resultado.formato, "image/png");
  assert.equal(resultado.requiereVencimiento, false);
});

test("10 - Fotografia JPG aceptada preliminarmente", () => {
  const resultado = validarDocumento("foto_perfil", JPG);
  assert.equal(resultado.formato, "image/jpeg");
});

test("11 - Fotografia PDF rechazada", () => {
  assert.throws(
    () => validarDocumento("foto_perfil", PDF),
    {code: "invalid-argument"}
  );
});

test("12 - Cedula PDF aceptada preliminarmente", () => {
  const resultado = validarDocumento("cedula_frontal", PDF);
  assert.equal(resultado.formato, "application/pdf");
  assert.equal(resultado.requiereVencimiento, false);
});

test("13 - SOAT requiere vencimiento", () => {
  const resultado = validarDocumento("soat", PDF);
  assert.equal(resultado.requiereVencimiento, true);
});

test("14 - Licencia requiere vencimiento", () => {
  const resultado = validarDocumento("licencia_conduccion", JPG);
  assert.equal(resultado.requiereVencimiento, true);
});

test("15 - Tecnomecanica requiere vencimiento", () => {
  const resultado = validarDocumento("tecnomecanica", PDF);
  assert.equal(resultado.requiereVencimiento, true);
});

test("16 - Archivo vacio rechazado", () => {
  assert.throws(
    () => validarDocumento("foto_perfil", Buffer.alloc(0)),
    {code: "invalid-argument"}
  );
});

test("17 - Contenido no binario rechazado", () => {
  assert.throws(
    () => validarDocumento("foto_perfil", "archivo"),
    {code: "invalid-argument"}
  );
});

test("18 - Archivo superior a 5 MiB rechazado", () => {
  const archivo = Buffer.alloc(TAMANO_MAXIMO + 1);
  PNG.copy(archivo);

  assert.throws(
    () => validarDocumento("foto_perfil", archivo),
    {code: "invalid-argument"}
  );
});

test("19 - Limite exacto de 5 MiB aceptado preliminarmente", () => {
  const archivo = Buffer.alloc(TAMANO_MAXIMO);
  PNG.copy(archivo);

  const resultado = validarDocumento("foto_perfil", archivo);
  assert.equal(resultado.tamano, TAMANO_MAXIMO);
});

test("20 - Tipo de documento no autorizado rechazado", () => {
  assert.throws(
    () => validarDocumento("desconocido", PNG),
    {code: "invalid-argument"}
  );
});

test("21 - Archivo de texto rechazado", () => {
  assert.throws(
    () => validarDocumento("soat", TEXTO),
    {code: "invalid-argument"}
  );
});

test("22 - Contenido nulo rechazado", () => {
  assert.throws(
    () => validarDocumento("foto_perfil", null),
    {code: "invalid-argument"}
  );
});
