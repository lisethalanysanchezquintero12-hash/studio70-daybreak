"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const sharp = require("sharp");

const {
  normalizarImagenDocumental,
} = require("./imagenes_documentales");

const firma = Buffer.from([
  137, 80, 78, 71, 13, 10, 26, 10,
]);

function crc32(datos) {
  let crc = 0xffffffff;

  for (const byte of datos) {
    crc ^= byte;

    for (let i = 0; i < 8; i++) {
      crc = (crc >>> 1) ^
        ((crc & 1) ? 0xedb88320 : 0);
    }
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function bloque(tipo, datos) {
  const nombre = Buffer.from(tipo, "ascii");

  const longitud = Buffer.alloc(4);
  longitud.writeUInt32BE(datos.length);

  const checksum = Buffer.alloc(4);

  checksum.writeUInt32BE(
    crc32(Buffer.concat([nombre, datos]))
  );

  return Buffer.concat([
    longitud,
    nombre,
    datos,
    checksum,
  ]);
}

function controlFotograma(secuencia) {
  const datos = Buffer.alloc(26);

  datos.writeUInt32BE(secuencia, 0);
  datos.writeUInt32BE(2, 4);
  datos.writeUInt32BE(2, 8);
  datos.writeUInt16BE(1, 20);
  datos.writeUInt16BE(2, 22);

  return datos;
}

function crearPixeles(r, g, b) {
  const fila = Buffer.from([
    0,
    r, g, b, 255,
    r, g, b, 255,
  ]);

  return zlib.deflateSync(
    Buffer.concat([fila, fila])
  );
}

const cabecera = Buffer.alloc(13);

cabecera.writeUInt32BE(2, 0);
cabecera.writeUInt32BE(2, 4);
cabecera[8] = 8;
cabecera[9] = 6;

const ihdr = bloque("IHDR", cabecera);

const idat = bloque(
  "IDAT",
  crearPixeles(255, 0, 0)
);

const iend = bloque(
  "IEND",
  Buffer.alloc(0)
);

const control = Buffer.alloc(8);
control.writeUInt32BE(2, 0);

const actl = bloque("acTL", control);

const fctl = bloque(
  "fcTL",
  controlFotograma(0)
);

const secuencia = Buffer.alloc(4);
secuencia.writeUInt32BE(2);

const fdat = bloque(
  "fdAT",
  Buffer.concat([
    secuencia,
    crearPixeles(0, 0, 255),
  ])
);

function construir(...bloques) {
  return Buffer.concat([
    firma,
    ...bloques,
  ]);
}

const pngEstatico = construir(
  ihdr,
  idat,
  iend
);

const apng = construir(
  ihdr,
  actl,
  fctl,
  idat,
  bloque("fcTL", controlFotograma(1)),
  fdat,
  iend
);

async function rechazar(archivo, tipo = "soat") {
  await assert.rejects(
    () => normalizarImagenDocumental(tipo, archivo),
    {code: "invalid-argument"}
  );
}

async function rechazarAnimacion(archivo, tipo) {
  await assert.rejects(
    () => normalizarImagenDocumental(tipo, archivo),
    error => {
      assert.equal(error.code, "invalid-argument");

      assert.match(
        error.message,
        /PNG animadas/i
      );

      return true;
    }
  );
}

test("01 - PNG estatico aceptado", async () => {
  const resultado = await normalizarImagenDocumental(
    "foto_perfil",
    pngEstatico
  );

  assert.equal(resultado.formato, "image/jpeg");
  assert.equal(resultado.ancho, 2);
  assert.equal(resultado.alto, 2);
});

test("02 - APNG rechazado como foto de perfil", async () => {
  await rechazarAnimacion(apng, "foto_perfil");
});

test("03 - APNG rechazado como cedula", async () => {
  await rechazarAnimacion(apng, "cedula_frontal");
});

test("04 - APNG rechazado como SOAT", async () => {
  await rechazarAnimacion(apng, "soat");
});

test("05 - APNG rechazado como licencia", async () => {
  await rechazarAnimacion(apng, "licencia_conduccion");
});

test("06 - Bloque acTL aislado rechazado", async () => {
  await rechazarAnimacion(
    construir(ihdr, actl, idat, iend),
    "soat"
  );
});

test("07 - Bloque fcTL aislado rechazado", async () => {
  await rechazarAnimacion(
    construir(ihdr, fctl, idat, iend),
    "soat"
  );
});

test("08 - Bloque fdAT aislado rechazado", async () => {
  await rechazarAnimacion(
    construir(ihdr, idat, fdat, iend),
    "soat"
  );
});

test("09 - PNG sin bloque IHDR rechazado", async () => {
  await rechazar(construir(idat, iend));
});

test("10 - PNG con IHDR duplicado rechazado", async () => {
  await rechazar(
    construir(ihdr, ihdr, idat, iend)
  );
});

test("11 - PNG sin datos IDAT rechazado", async () => {
  await rechazar(construir(ihdr, iend));
});

test("12 - PNG sin bloque IEND rechazado", async () => {
  await rechazar(construir(ihdr, idat));
});

test("13 - PNG con longitud incorrecta rechazado", async () => {
  const archivo = Buffer.from(pngEstatico);

  archivo.writeUInt32BE(0xffffffff, 8);

  await rechazar(archivo);
});

test("14 - PNG con datos posteriores a IEND rechazado", async () => {
  await rechazar(
    Buffer.concat([
      pngEstatico,
      Buffer.from("DATOS_ADICIONALES"),
    ])
  );
});

test("15 - PNG con IEND no vacio rechazado", async () => {
  await rechazar(
    construir(
      ihdr,
      idat,
      bloque("IEND", Buffer.from([1]))
    )
  );
});

test("16 - Texto con nombres APNG no genera falso positivo", async () => {
  const texto = bloque(
    "tEXt",
    Buffer.from(
      "Comment\0acTL fcTL fdAT",
      "latin1"
    )
  );

  const archivo = construir(
    ihdr,
    texto,
    idat,
    iend
  );

  const resultado = await normalizarImagenDocumental(
    "soat",
    archivo
  );

  assert.equal(resultado.formato, "image/jpeg");
});

test("17 - JPEG normal sigue funcionando", async () => {
  const jpeg = await sharp({
    create: {
      width: 100,
      height: 100,
      channels: 3,
      background: "#ffffff",
    },
  }).jpeg().toBuffer();

  const resultado = await normalizarImagenDocumental(
    "foto_perfil",
    jpeg
  );

  assert.equal(resultado.formato, "image/jpeg");
  assert.equal(resultado.ancho, 100);
  assert.equal(resultado.alto, 100);
});

test("18 - Recuperacion despues de rechazar APNG", async () => {
  await rechazarAnimacion(apng, "soat");

  const resultado = await normalizarImagenDocumental(
    "soat",
    pngEstatico
  );

  assert.equal(resultado.formato, "image/jpeg");

  const metadata = await sharp(
    resultado.contenido
  ).metadata();

  assert.equal(metadata.format, "jpeg");
});