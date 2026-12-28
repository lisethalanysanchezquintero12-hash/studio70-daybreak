"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");

const motor = require("./evidencias_servicios");

const servicioId = "A1234567890123456789";
const hash = "a".repeat(64);

async function imagen(
    width = 640,
    height = 480,
    color = "#123456",
) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: color,
    },
  }).jpeg().toBuffer();
}

test("Tipo recogida", () => {
  assert.equal(
      motor.validarTipo("recogida"),
      "recogida",
  );
});

test("Tipo entrega", () => {
  assert.equal(
      motor.validarTipo("entrega"),
      "entrega",
  );
});

test("Entregas numeradas del 1 al 10", () => {
  for (let i = 1; i <= 10; i++) {
    assert.equal(motor.validarTipo("entrega_" + i), "entrega_" + i);
  }
});

test("Entregas numeradas invalidas rechazadas", () => {
  for (const tipo of ["entrega_0", "entrega_11", "entrega_-1",
    "entrega_01", "entrega_abc"]) {
    assert.throws(() => motor.validarTipo(tipo), /TIPO_INVALIDO/);
  }
});

test("Entrega numerada exige contexto de combo", () => {
  assert.throws(
      () => motor.validarTransicion("entrega_1", "en_camino"),
      /ESTADO_INCOMPATIBLE/,
  );
});

test("Tipo desconocido rechazado", () => {
  assert.throws(
      () => motor.validarTipo("otro"),
      /TIPO_INVALIDO/,
  );
});

test("Tipo nulo rechazado", () => {
  assert.throws(
      () => motor.validarTipo(null),
      /TIPO_INVALIDO/,
  );
});

test("Servicio valido", () => {
  assert.equal(
      motor.validarServicioId(servicioId),
      servicioId,
  );
});

test("Servicio corto rechazado", () => {
  assert.throws(
      () => motor.validarServicioId("abc"),
      /SERVICIO_INVALIDO/,
  );
});

test("Traversal rechazado", () => {
  assert.throws(
      () => motor.validarServicioId("../archivo"),
      /SERVICIO_INVALIDO/,
  );
});

test("Base64 valido", () => {
  assert.equal(
      motor.decodificar("YWJj").toString(),
      "abc",
  );
});

test("Base64 vacio rechazado", () => {
  assert.throws(
      () => motor.decodificar(""),
      /CONTENIDO_INVALIDO/,
  );
});

test("Base64 nulo rechazado", () => {
  assert.throws(
      () => motor.decodificar(null),
      /CONTENIDO_INVALIDO/,
  );
});

test("Base64 caracteres invalidos", () => {
  assert.throws(
      () => motor.decodificar("!!!!"),
      /BASE64_INVALIDO/,
  );
});

test("Base64 no canonico", () => {
  assert.throws(
      () => motor.decodificar("YR=="),
      /BASE64_INVALIDO/,
  );
});

test("Base64 sin padding", () => {
  assert.throws(
      () => motor.decodificar("YQ"),
      /BASE64_INVALIDO/,
  );
});

test("Data URL rechazada", () => {
  assert.throws(
      () => motor.decodificar(
          "data:image/jpeg;base64,YWJj",
      ),
      /BASE64_INVALIDO/,
  );
});

test("Limite de entrada", () => {
  const bytes = Buffer.alloc(motor.MAX_BYTES + 1);
  assert.throws(
      () => motor.decodificar(
          bytes.toString("base64"),
      ),
      /IMAGEN_DEMASIADO_GRANDE/,
  );
});

test("SHA256 conocido", () => {
  assert.equal(
      motor.huella(Buffer.from("abc")),
      "ba7816bf8f01cfea414140de5dae2223" +
      "b00361a396177a9cb410ff61f20015ad",
  );
});

test("Huella exige bytes", () => {
  assert.throws(
      () => motor.huella("abc"),
      /BYTES_INVALIDOS/,
  );
});

test("Imagen corrupta rechazada", async () => {
  await assert.rejects(
      motor.prepararImagen("YWJj"),
      /IMAGEN_INVALIDA/,
  );
});

test("JPEG normalizado", async () => {
  const bytes = await imagen();

  const r = await motor.prepararImagen(
      bytes.toString("base64"),
  );

  assert.equal(r.contentType, "image/jpeg");
  assert.equal(r.ancho, 640);
  assert.equal(r.alto, 480);
  assert.equal(r.sha256, motor.huella(r.bytes));
  assert.equal(r.sha256Original, motor.huella(bytes));
  assert.ok(r.tamano <= motor.MAX_RESULTADO);
});

test("Imagen pequena rechazada", async () => {
  const bytes = await imagen(100, 100);

  await assert.rejects(
      motor.prepararImagen(bytes.toString("base64")),
      /DIMENSIONES_INVALIDAS/,
  );
});

test("Compresion y limite de dimensiones", async () => {
  const bytes = await imagen(2400, 1800);

  const r = await motor.prepararImagen(
      bytes.toString("base64"),
  );

  assert.equal(r.ancho, 1280);
  assert.equal(r.alto, 960);
  assert.ok(r.tamano <= motor.MAX_RESULTADO);
});

test("PNG convertido a JPEG", async () => {
  const bytes = await sharp({
    create: {
      width: 640,
      height: 480,
      channels: 4,
      background: "#ffffff80",
    },
  }).png().toBuffer();

  const r = await motor.prepararImagen(
      bytes.toString("base64"),
  );

  const metadata = await sharp(r.bytes).metadata();

  assert.equal(metadata.format, "jpeg");
  assert.equal(metadata.hasAlpha, false);
});

test("WebP convertido a JPEG", async () => {
  const original = await imagen();
  const bytes = await sharp(original).webp().toBuffer();

  const r = await motor.prepararImagen(
      bytes.toString("base64"),
  );

  assert.equal(r.contentType, "image/jpeg");
});

test("SVG rechazado", async () => {
  const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" ' +
      'width="640" height="480"></svg>',
  );

  await assert.rejects(
      motor.prepararImagen(svg.toString("base64")),
      /FORMATO_NO_PERMITIDO/,
  );
});

test("Metadatos privados eliminados", async () => {
  const original = await imagen();

  const bytes = await sharp(original)
      .withMetadata({orientation: 1})
      .jpeg()
      .toBuffer();

  const entrada = await sharp(bytes).metadata();
  assert.ok(entrada.exif);

  const r = await motor.prepararImagen(
      bytes.toString("base64"),
  );

  const salida = await sharp(r.bytes).metadata();

  assert.equal(salida.exif, undefined);
  assert.equal(salida.xmp, undefined);
  assert.equal(salida.iptc, undefined);
});

test("Recogida desde asignado", () => {
  assert.equal(
      motor.validarTransicion("recogida", "asignado"),
      "recogido",
  );
});

test("Entrega desde en camino", () => {
  assert.equal(
      motor.validarTransicion("entrega", "en_camino"),
      "entregado",
  );
});

test("Recogida anticipada rechazada", () => {
  assert.throws(
      () => motor.validarTransicion(
          "recogida", "pendiente",
      ),
      /ESTADO_INCOMPATIBLE/,
  );
});

test("Entrega anticipada rechazada", () => {
  assert.throws(
      () => motor.validarTransicion(
          "entrega", "asignado",
      ),
      /ESTADO_INCOMPATIBLE/,
  );
});

test("Servicio cancelado rechazado", () => {
  assert.throws(
      () => motor.validarTransicion(
          "recogida", "cancelado",
      ),
      /ESTADO_INCOMPATIBLE/,
  );
});

test("Servicio entregado rechazado", () => {
  assert.throws(
      () => motor.validarTransicion(
          "entrega", "entregado",
      ),
      /ESTADO_INCOMPATIBLE/,
  );
});

test("Ruta privada recogida", () => {
  assert.equal(
      motor.rutaPrivada(servicioId, "recogida", hash),
      `evidencias_servicios/${servicioId}/recogida/${hash}.jpg`,
  );
});

test("Ruta privada entrega", () => {
  assert.equal(
      motor.rutaPrivada(servicioId, "entrega", hash),
      `evidencias_servicios/${servicioId}/entrega/${hash}.jpg`,
  );
});

test("Huella de ruta invalida", () => {
  assert.throws(
      () => motor.rutaPrivada(
          servicioId, "entrega", "../archivo",
      ),
      /HUELLA_INVALIDA/,
  );
});

test("Fotografia original reutilizada", () => {
  assert.throws(
      () => motor.validarNoReutilizada(
          {sha256: "a", sha256Original: "c"},
          {sha256: "b", sha256Original: "c"},
      ),
      /FOTOGRAFIA_REUTILIZADA/,
  );
});

test("Fotografia normalizada reutilizada", () => {
  assert.throws(
      () => motor.validarNoReutilizada(
          {sha256: "a", sha256Original: "c"},
          {sha256: "a", sha256Original: "d"},
      ),
      /FOTOGRAFIA_REUTILIZADA/,
  );
});

test("Fotografias diferentes aceptadas", async () => {
  const a = await imagen(640, 480, "#ff0000");
  const b = await imagen(640, 480, "#0000ff");

  const primera = await motor.prepararImagen(
      a.toString("base64"),
  );

  const segunda = await motor.prepararImagen(
      b.toString("base64"),
  );

  assert.doesNotThrow(
      () => motor.validarNoReutilizada(
          segunda, primera,
      ),
  );
});

test("Primera fotografia aceptada", () => {
  assert.doesNotThrow(
      () => motor.validarNoReutilizada(
          {sha256: hash}, null,
      ),
  );
});
