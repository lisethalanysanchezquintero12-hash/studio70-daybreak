"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  LIMITE_BASE64,
  decodificarArchivoBase64,
  validarSolicitudSubida,
} = require("./solicitudes_documentales");

const {
  TAMANO_MAXIMO,
} = require("./documentos_mensajeros");

const PNG = Buffer.from([
  137, 80, 78, 71, 13, 10, 26, 10,
  1, 2, 3, 4,
]);

const JPEG = Buffer.from([
  255, 216, 255, 1, 2, 3, 4,
]);

const PDF = Buffer.from(
  "%PDF-1.7\nDocumento ficticio\n%%EOF"
);

const FECHA = "2030-12-31";

function solicitud(
  tipo = "foto_perfil",
  archivo = PNG,
  fecha = null
) {
  return {
    tipo,
    contenidoBase64: archivo.toString("base64"),
    fechaVencimiento: fecha,
  };
}

function rechazar(datos) {
  assert.throws(
    () => validarSolicitudSubida(datos),
    {code: "invalid-argument"}
  );
}

function rechazarBase64(valor) {
  assert.throws(
    () => decodificarArchivoBase64(valor),
    {code: "invalid-argument"}
  );
}

test("01 - Limites correctos", () => {
  assert.equal(TAMANO_MAXIMO, 5242880);
  assert.equal(LIMITE_BASE64, 6990508);
});

test("02 - Base64 valido de un byte", () => {
  assert.deepEqual(
    decodificarArchivoBase64("YQ=="),
    Buffer.from("a")
  );
});

test("03 - Base64 valido de dos bytes", () => {
  assert.deepEqual(
    decodificarArchivoBase64("YWI="),
    Buffer.from("ab")
  );
});

test("04 - Base64 valido sin relleno", () => {
  assert.deepEqual(
    decodificarArchivoBase64("YWJj"),
    Buffer.from("abc")
  );
});

test("05 - Base64 vacio rechazado", () => {
  rechazarBase64("");
});

test("06 - Base64 nulo rechazado", () => {
  rechazarBase64(null);
});

test("07 - Base64 numerico rechazado", () => {
  rechazarBase64(1234);
});

test("08 - Base64 como arreglo rechazado", () => {
  rechazarBase64(["YWJj"]);
});

test("09 - Base64 con espacios rechazado", () => {
  rechazarBase64("YW J");
});

test("10 - Base64 con salto de linea rechazado", () => {
  rechazarBase64("YWJ\n");
});

test("11 - Base64 URL-safe rechazado", () => {
  rechazarBase64("-_8=");
});

test("12 - Base64 con caracteres invalidos", () => {
  rechazarBase64("YWJ!");
});

test("13 - Base64 con relleno excesivo", () => {
  rechazarBase64("Y===");
});

test("14 - Base64 con relleno intermedio", () => {
  rechazarBase64("Y=Jj");
});

test("15 - Base64 sin relleno obligatorio", () => {
  rechazarBase64("YQ");
});

test("16 - Base64 no canonico de un byte", () => {
  rechazarBase64("YR==");
});

test("17 - Base64 no canonico de dos bytes", () => {
  rechazarBase64("YWJ=");
});

test("18 - Data URI rechazado", () => {
  rechazarBase64(
    "data:image/png;base64,YWJj"
  );
});

test("19 - Archivo de exactamente 5 MiB", () => {
  const archivo = Buffer.alloc(
    TAMANO_MAXIMO,
    65
  );

  const resultado = decodificarArchivoBase64(
    archivo.toString("base64")
  );

  assert.equal(
    resultado.length,
    TAMANO_MAXIMO
  );

  assert.ok(resultado.equals(archivo));
});

test("20 - Archivo de 5 MiB mas un byte rechazado", () => {
  const archivo = Buffer.alloc(
    TAMANO_MAXIMO + 1
  );

  rechazarBase64(
    archivo.toString("base64")
  );
});

test("21 - Longitud Base64 excesiva rechazada", () => {
  rechazarBase64(
    "A".repeat(LIMITE_BASE64 + 4)
  );
});

test("22 - Solicitud PNG valida preliminarmente", () => {
  const resultado = validarSolicitudSubida(
    solicitud()
  );

  assert.equal(resultado.tipo, "foto_perfil");
  assert.equal(resultado.formato, "image/png");
  assert.equal(resultado.fechaVencimiento, null);
  assert.equal(resultado.tamano, PNG.length);
  assert.ok(resultado.contenido.equals(PNG));
});

test("23 - Solicitud JPEG valida preliminarmente", () => {
  const resultado = validarSolicitudSubida(
    solicitud("cedula_frontal", JPEG)
  );

  assert.equal(resultado.formato, "image/jpeg");
  assert.ok(resultado.contenido.equals(JPEG));
});

test("24 - Solicitud PDF con vencimiento", () => {
  const resultado = validarSolicitudSubida(
    solicitud("soat", PDF, FECHA)
  );

  assert.equal(
    resultado.formato,
    "application/pdf"
  );

  assert.equal(
    resultado.fechaVencimiento,
    FECHA
  );
});

test("25 - Solicitud nula rechazada", () => {
  rechazar(null);
});

test("26 - Solicitud como arreglo rechazada", () => {
  rechazar([solicitud()]);
});

test("27 - Solicitud como texto rechazada", () => {
  rechazar("solicitud");
});

test("28 - Solicitud sin tipo rechazada", () => {
  const datos = solicitud();
  delete datos.tipo;
  rechazar(datos);
});

test("29 - Solicitud sin contenido rechazada", () => {
  const datos = solicitud();
  delete datos.contenidoBase64;
  rechazar(datos);
});

test("30 - Tipo documental desconocido", () => {
  rechazar(
    solicitud("documento_desconocido")
  );
});

test("31 - Tipo documental manipulado", () => {
  rechazar(
    solicitud("../foto_perfil")
  );
});

test("32 - Identidad del mensajero manipulada", () => {
  rechazar({
    ...solicitud(),
    mensajeroId: "otro_mensajero",
  });
});

test("33 - Ruta privada manipulada", () => {
  rechazar({
    ...solicitud(),
    rutaPrivada: "documentos/otro",
  });
});

test("34 - Estado de aprobacion manipulado", () => {
  rechazar({
    ...solicitud(),
    estado: "aprobado",
  });
});

test("35 - Formato y tamano manipulados", () => {
  rechazar({
    ...solicitud(),
    formato: "image/jpeg",
  });

  rechazar({
    ...solicitud(),
    tamano: 1,
  });
});

test("36 - Campo __proto__ rechazado", () => {
  const datos = JSON.parse(
    JSON.stringify(solicitud()).replace(
      /}$/,
      ',"__proto__":{"admin":true}}'
    )
  );

  rechazar(datos);
});

test("37 - Vencimiento obligatorio y fecha invalida", () => {
  rechazar(
    solicitud("soat", PDF, null)
  );

  rechazar(
    solicitud("soat", PDF, "2030-02-30")
  );
});

test("38 - Fotografia no admite vencimiento ni PDF", () => {
  rechazar(
    solicitud("foto_perfil", PNG, FECHA)
  );

  rechazar(
    solicitud("foto_perfil", PDF)
  );
});

test("39 - Archivo de formato desconocido", () => {
  rechazar(
    solicitud(
      "foto_perfil",
      Buffer.from("archivo falso")
    )
  );
});

test("40 - Recuperacion despues de solicitudes invalidas", () => {
  rechazarBase64("!!!!");

  rechazar({
    ...solicitud(),
    aprobado: true,
  });

  const datos = solicitud();

  delete datos.fechaVencimiento;

  const resultado = validarSolicitudSubida(
    datos
  );

  assert.equal(resultado.tipo, "foto_perfil");
  assert.equal(resultado.fechaVencimiento, null);
  assert.ok(resultado.contenido.equals(PNG));
});