const {test} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const {
  ESTADOS_DOCUMENTO,
  uidValido,
  versionValida,
  calcularHuella,
  construirRutaPrivada,
  prepararRegistroDocumento,
} = require("./registros_documentales");

const UID = "mensajero_prueba_123";
const VERSION = randomUUID();
const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const JPG = Buffer.from("ffd8ffe000", "hex");
const PDF = Buffer.from("%PDF-1.7");
const VENCIMIENTO = "2027-12-04";

test("01 - Estados documentales correctos", () => {
  assert.deepEqual(ESTADOS_DOCUMENTO, {
    PENDIENTE: "pendiente",
    APROBADO: "aprobado",
    RECHAZADO: "rechazado",
  });
});

test("02 - UID valido aceptado", () => {
  assert.equal(uidValido(UID), true);
});

test("03 - UID vacio rechazado", () => {
  assert.equal(uidValido(""), false);
});

test("04 - UID con ruta manipulada rechazado", () => {
  assert.equal(uidValido("../administrador"), false);
  assert.equal(uidValido("usuario/otro"), false);
  assert.equal(uidValido("usuario\\otro"), false);
});

test("05 - UID demasiado largo rechazado", () => {
  assert.equal(uidValido("a".repeat(129)), false);
});

test("06 - UID nulo rechazado", () => {
  assert.equal(uidValido(null), false);
});

test("07 - UUID de version valido", () => {
  assert.equal(versionValida(VERSION), true);
});

test("08 - Version manipulada rechazada", () => {
  assert.equal(versionValida("../documento"), false);
  assert.equal(versionValida("version_falsa"), false);
  assert.equal(versionValida(null), false);
});

test("09 - Huella SHA-256 conocida", () => {
  assert.equal(
    calcularHuella(Buffer.from("abc")),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
  );
});

test("10 - Mismo contenido genera misma huella", () => {
  assert.equal(calcularHuella(PNG), calcularHuella(PNG));
});

test("11 - Contenidos diferentes generan huellas diferentes", () => {
  assert.notEqual(calcularHuella(PNG), calcularHuella(JPG));
});

test("12 - Archivo vacio no genera huella", () => {
  assert.throws(
    () => calcularHuella(Buffer.alloc(0)),
    {code: "invalid-argument"}
  );
});

test("13 - Contenido no binario rechazado", () => {
  assert.throws(
    () => calcularHuella("archivo"),
    {code: "invalid-argument"}
  );
});

test("14 - Ruta privada PNG correcta", () => {
  assert.equal(
    construirRutaPrivada(UID, "foto_perfil", VERSION, "image/png"),
    `documentos_privados/${UID}/foto_perfil/${VERSION}.png`
  );
});

test("15 - Ruta privada JPG correcta", () => {
  assert.equal(
    construirRutaPrivada(UID, "foto_perfil", VERSION, "image/jpeg"),
    `documentos_privados/${UID}/foto_perfil/${VERSION}.jpg`
  );
});

test("16 - Ruta privada PDF correcta", () => {
  assert.equal(
    construirRutaPrivada(UID, "soat", VERSION, "application/pdf"),
    `documentos_privados/${UID}/soat/${VERSION}.pdf`
  );
});

test("17 - Ruta con UID manipulado rechazada", () => {
  assert.throws(
    () => construirRutaPrivada("../otro", "soat", VERSION, "application/pdf"),
    {code: "invalid-argument"}
  );
});

test("18 - Ruta con tipo desconocido rechazada", () => {
  assert.throws(
    () => construirRutaPrivada(UID, "desconocido", VERSION, "image/png"),
    {code: "invalid-argument"}
  );
});

test("19 - Ruta con version manipulada rechazada", () => {
  assert.throws(
    () => construirRutaPrivada(UID, "soat", "../otro", "application/pdf"),
    {code: "invalid-argument"}
  );
});

test("20 - Formato no autorizado rechazado", () => {
  assert.throws(
    () => construirRutaPrivada(UID, "soat", VERSION, "text/html"),
    {code: "invalid-argument"}
  );
});

test("21 - Formato heredado rechazado", () => {
  assert.throws(
    () => construirRutaPrivada(UID, "soat", VERSION, "__proto__"),
    {code: "invalid-argument"}
  );
});

test("22 - Registro preliminar de fotografia correcto", () => {
  const registro = prepararRegistroDocumento(
    UID, "foto_perfil", PNG, null
  );

  assert.equal(registro.esquemaVersion, 1);
  assert.equal(registro.mensajeroId, UID);
  assert.equal(registro.tipo, "foto_perfil");
  assert.equal(registro.formato, "image/png");
  assert.equal(registro.tamano, PNG.length);
  assert.equal(registro.sha256, calcularHuella(PNG));
  assert.equal(registro.fechaVencimiento, null);
  assert.equal(registro.requiereVencimiento, false);
  assert.equal(versionValida(registro.versionId), true);
});

test("23 - Registro preliminar de SOAT correcto", () => {
  const registro = prepararRegistroDocumento(
    UID, "soat", PDF, VENCIMIENTO
  );

  assert.equal(registro.tipo, "soat");
  assert.equal(registro.formato, "application/pdf");
  assert.equal(registro.fechaVencimiento, VENCIMIENTO);
  assert.equal(registro.requiereVencimiento, true);
});

test("24 - Todo registro nuevo comienza pendiente", () => {
  const registro = prepararRegistroDocumento(
    UID, "soat", PDF, VENCIMIENTO
  );

  assert.equal(registro.estado, "pendiente");
  assert.equal(registro.revisadoPor, null);
  assert.equal(registro.fechaRevision, null);
  assert.equal(registro.motivoRechazo, null);
});

test("25 - Cada version tiene identificador independiente", () => {
  const primero = prepararRegistroDocumento(
    UID, "soat", PDF, VENCIMIENTO
  );

  const segundo = prepararRegistroDocumento(
    UID, "soat", PDF, VENCIMIENTO
  );

  assert.notEqual(primero.versionId, segundo.versionId);
  assert.notEqual(primero.rutaPrivada, segundo.rutaPrivada);
  assert.equal(primero.sha256, segundo.sha256);
});

test("26 - Nueva version no hereda aprobacion", () => {
  const anterior = prepararRegistroDocumento(
    UID, "soat", PDF, VENCIMIENTO
  );

  anterior.estado = "aprobado";
  anterior.revisadoPor = "administrador_prueba";

  const nuevo = prepararRegistroDocumento(
    UID, "soat", PDF, VENCIMIENTO
  );

  assert.equal(nuevo.estado, "pendiente");
  assert.equal(nuevo.revisadoPor, null);
  assert.notEqual(anterior.versionId, nuevo.versionId);
});

test("27 - SOAT sin vencimiento rechazado", () => {
  assert.throws(
    () => prepararRegistroDocumento(UID, "soat", PDF, null),
    {code: "invalid-argument"}
  );
});

test("28 - Fotografia PDF rechazada", () => {
  assert.throws(
    () => prepararRegistroDocumento(UID, "foto_perfil", PDF, null),
    {code: "invalid-argument"}
  );
});

test("29 - Fecha inexistente rechazada", () => {
  assert.throws(
    () => prepararRegistroDocumento(UID, "soat", PDF, "2027-02-30"),
    {code: "invalid-argument"}
  );
});

test("30 - Registro no contiene enlaces ni tokens publicos", () => {
  const registro = prepararRegistroDocumento(
    UID, "soat", PDF, VENCIMIENTO
  );

  assert.equal(Object.hasOwn(registro, "downloadURL"), false);
  assert.equal(Object.hasOwn(registro, "token"), false);
  assert.equal(Object.hasOwn(registro, "firebaseStorageDownloadTokens"), false);
  assert.equal(registro.rutaPrivada.startsWith("documentos_privados/"), true);
});
