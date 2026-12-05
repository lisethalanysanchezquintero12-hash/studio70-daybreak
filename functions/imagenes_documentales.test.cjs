const {test, before} = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");

const {
  LIMITES_IMAGEN,
  normalizarImagenDocumental,
} = require("./imagenes_documentales");

let png;
let jpeg;
let imagenGrande;
let imagenMetadatos;
let imagenOrientacion;
let imagenTransparente;

async function crearImagen(
  ancho,
  alto,
  formato = "png"
) {
  return sharp({
    create: {
      width: ancho,
      height: alto,
      channels: 3,
      background: "#ffc107",
    },
  }).toFormat(formato).toBuffer();
}

before(async () => {
  png = await crearImagen(1200, 800);
  jpeg = await crearImagen(800, 600, "jpeg");

  imagenGrande = await crearImagen(3200, 2400);

  imagenMetadatos = await sharp(jpeg)
    .withMetadata()
    .withExif({
      IFD0: {
        Artist: "Studio70Prueba",
        Copyright: "Documento ficticio",
      },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "6/1 15/1 0/1",
        GPSLongitudeRef: "W",
        GPSLongitude: "75/1 35/1 0/1",
      },
    })
    .jpeg()
    .toBuffer();

  imagenOrientacion = await sharp(jpeg)
    .withMetadata({orientation: 6})
    .jpeg()
    .toBuffer();

  imagenTransparente = await sharp({
    create: {
      width: 100,
      height: 100,
      channels: 4,
      background: {
        r: 0,
        g: 0,
        b: 0,
        alpha: 0,
      },
    },
  }).png().toBuffer();
});

test("01 - Limites de seguridad correctos", () => {
  assert.equal(
    LIMITES_IMAGEN.PIXELES_MAXIMOS, 20000000
  );

  assert.equal(
    LIMITES_IMAGEN.DIMENSION_PERFIL, 1024
  );

  assert.equal(
    LIMITES_IMAGEN.DIMENSION_DOCUMENTO, 2560
  );

  assert.equal(
    LIMITES_IMAGEN.DIMENSION_ENTRADA_MAXIMA, 10000
  );
});

test("02 - Fotografia PNG aceptada", async () => {
  const resultado = await normalizarImagenDocumental(
    "foto_perfil", png
  );

  assert.equal(resultado.formato, "image/jpeg");
  assert.ok(Buffer.isBuffer(resultado.contenido));
});

test("03 - Fotografia JPEG aceptada", async () => {
  const resultado = await normalizarImagenDocumental(
    "foto_perfil", jpeg
  );

  assert.equal(resultado.formato, "image/jpeg");
});

test("04 - Fotografia limitada a 1024 pixeles", async () => {
  const resultado = await normalizarImagenDocumental(
    "foto_perfil", png
  );

  assert.equal(resultado.ancho, 1024);
  assert.equal(resultado.alto, 683);
});

test("05 - Documento limitado a 2560 pixeles", async () => {
  const resultado = await normalizarImagenDocumental(
    "cedula_frontal", imagenGrande
  );

  assert.equal(resultado.ancho, 2560);
  assert.equal(resultado.alto, 1920);
});

test("06 - Imagen pequena no se amplifica", async () => {
  const resultado = await normalizarImagenDocumental(
    "foto_perfil", jpeg
  );

  assert.equal(resultado.ancho, 800);
  assert.equal(resultado.alto, 600);
});

test("07 - Conservacion de proporcion vertical", async () => {
  const imagen = await crearImagen(800, 1600);

  const resultado = await normalizarImagenDocumental(
    "foto_perfil", imagen
  );

  assert.equal(resultado.ancho, 512);
  assert.equal(resultado.alto, 1024);
});

test("08 - Eliminacion de metadatos EXIF", async () => {
  const original = await sharp(
    imagenMetadatos
  ).metadata();

  assert.ok(original.exif);

  const resultado = await normalizarImagenDocumental(
    "foto_perfil", imagenMetadatos
  );

  const metadata = await sharp(
    resultado.contenido
  ).metadata();

  assert.equal(metadata.exif, undefined);
});

test("09 - Eliminacion de metadatos GPS", async () => {
  const original = await sharp(
    imagenMetadatos
  ).metadata();

  assert.ok(original.exif);

  // Etiqueta GPSInfoIFDPointer en EXIF.
  const gpsLE = Buffer.from([0x25, 0x88]);
  const gpsBE = Buffer.from([0x88, 0x25]);

  assert.ok(
    original.exif.includes(gpsLE) ||
    original.exif.includes(gpsBE)
  );

  const resultado = await normalizarImagenDocumental(
    "cedula_frontal", imagenMetadatos
  );

  const metadata = await sharp(
    resultado.contenido
  ).metadata();

  assert.equal(metadata.exif, undefined);
});

test("10 - Correccion de orientacion EXIF", async () => {
  const original = await sharp(
    imagenOrientacion
  ).metadata();

  assert.equal(original.orientation, 6);

  const resultado = await normalizarImagenDocumental(
    "foto_perfil", imagenOrientacion
  );

  assert.equal(resultado.ancho, 600);
  assert.equal(resultado.alto, 800);

  const metadata = await sharp(
    resultado.contenido
  ).metadata();

  assert.equal(metadata.orientation, undefined);
});

test("11 - Transparencia convertida a fondo blanco", async () => {
  const resultado = await normalizarImagenDocumental(
    "foto_perfil", imagenTransparente
  );

  const metadata = await sharp(
    resultado.contenido
  ).metadata();

  assert.equal(metadata.hasAlpha, false);

  const pixel = await sharp(resultado.contenido)
    .extract({
      left: 50,
      top: 50,
      width: 1,
      height: 1,
    })
    .raw()
    .toBuffer();

  assert.ok(
    [...pixel].every(valor => valor >= 250)
  );
});

test("12 - Tamano devuelto coincide con archivo", async () => {
  const resultado = await normalizarImagenDocumental(
    "foto_perfil", png
  );

  assert.equal(
    resultado.tamano,
    resultado.contenido.length
  );

  assert.equal(
    resultado.tamanoOriginal,
    png.length
  );
});

test("13 - Imagen resultante es JPEG decodificable", async () => {
  const resultado = await normalizarImagenDocumental(
    "foto_perfil", png
  );

  const metadata = await sharp(
    resultado.contenido
  ).metadata();

  assert.equal(metadata.format, "jpeg");

  const pixeles = await sharp(
    resultado.contenido
  ).raw().toBuffer();

  assert.ok(pixeles.length > 0);
});

test("14 - Archivo vacio rechazado", async () => {
  await assert.rejects(
    () => normalizarImagenDocumental(
      "foto_perfil", Buffer.alloc(0)
    ),
    {code: "invalid-argument"}
  );
});

test("15 - Texto rechazado", async () => {
  await assert.rejects(
    () => normalizarImagenDocumental(
      "foto_perfil", Buffer.from("archivo falso")
    ),
    {code: "invalid-argument"}
  );
});

test("16 - PNG con firma falsa rechazado", async () => {
  const falso = Buffer.from([
    0x89, 0x50, 0x4e, 0x47,
    0x0d, 0x0a, 0x1a, 0x0a,
  ]);

  await assert.rejects(
    () => normalizarImagenDocumental(
      "foto_perfil", falso
    ),
    {code: "invalid-argument"}
  );
});

test("17 - JPEG con firma falsa rechazado", async () => {
  await assert.rejects(
    () => normalizarImagenDocumental(
      "foto_perfil",
      Buffer.from([0xff, 0xd8, 0xff, 0x00])
    ),
    {code: "invalid-argument"}
  );
});

test("18 - PNG truncado rechazado", async () => {
  const truncado = png.subarray(
    0, Math.floor(png.length / 2)
  );

  await assert.rejects(
    () => normalizarImagenDocumental(
      "foto_perfil", truncado
    ),
    {code: "invalid-argument"}
  );
});

test("19 - JPEG truncado rechazado", async () => {
  const truncado = jpeg.subarray(
    0, Math.floor(jpeg.length / 2)
  );

  await assert.rejects(
    () => normalizarImagenDocumental(
      "foto_perfil", truncado
    ),
    {code: "invalid-argument"}
  );
});

test("20 - PDF rechazado por procesador de imagenes", async () => {
  await assert.rejects(
    () => normalizarImagenDocumental(
      "soat",
      Buffer.from("%PDF-1.7\n%%EOF")
    ),
    {code: "invalid-argument"}
  );
});

test("21 - Tipo documental desconocido rechazado", async () => {
  await assert.rejects(
    () => normalizarImagenDocumental(
      "tipo_desconocido", png
    ),
    {code: "invalid-argument"}
  );
});

test("22 - Archivo superior a 5 MiB rechazado", async () => {
  await assert.rejects(
    () => normalizarImagenDocumental(
      "foto_perfil",
      Buffer.alloc(5 * 1024 * 1024 + 1)
    ),
    {code: "invalid-argument"}
  );
});

test("23 - Imagen superior a 20 megapixeles rechazada", async () => {
  const imagen = await crearImagen(
    5000, 4100
  );

  await assert.rejects(
    () => normalizarImagenDocumental(
      "foto_perfil", imagen
    ),
    {code: "invalid-argument"}
  );
});

test("24 - Dimension superior a 10000 rechazada", async () => {
  const imagen = await crearImagen(
    10001, 10
  );

  await assert.rejects(
    () => normalizarImagenDocumental(
      "cedula_frontal", imagen
    ),
    {code: "invalid-argument"}
  );
});
