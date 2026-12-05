"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  PDFDocument,
} = require("pdf-lib");

const {
  LIMITES_PROCESAMIENTO_PDF,
  procesarPDFDocumental,
} = require("./procesamiento_pdf");

let pdfValido;
let pdfClasico;

async function crearPDF(paginas = 1, opciones = {}) {
  const pdf = await PDFDocument.create();

  for (let i = 0; i < paginas; i++) {
    pdf.addPage([595, 842])
      .drawText("STUDIO 70 - DOCUMENTO FICTICIO");
  }

  return Buffer.from(
    await pdf.save({
      addDefaultPage: false,
      ...opciones,
    })
  );
}

test.before(async () => {
  pdfValido = await crearPDF();

  pdfClasico = await crearPDF(1, {
    useObjectStreams: false,
  });
});

test("01 - Limites de procesamiento correctos", () => {
  assert.equal(
    LIMITES_PROCESAMIENTO_PDF.TIEMPO_MAXIMO_MS,
    10000
  );

  assert.equal(
    LIMITES_PROCESAMIENTO_PDF.MEMORIA_ANTIGUA_MB,
    64
  );

  assert.equal(
    LIMITES_PROCESAMIENTO_PDF.MEMORIA_JOVEN_MB,
    16
  );

  assert.equal(
    LIMITES_PROCESAMIENTO_PDF.PILA_MB,
    4
  );

  assert.equal(
    LIMITES_PROCESAMIENTO_PDF.PROCESAMIENTOS_SIMULTANEOS,
    1
  );

  assert.ok(
    Object.isFrozen(LIMITES_PROCESAMIENTO_PDF)
  );
});

test("02 - PDF valido procesado", async () => {
  const resultado = await procesarPDFDocumental(
    "soat", pdfValido
  );

  assert.equal(resultado.paginas, 1);
  assert.equal(resultado.tipo, "soat");
  assert.equal(resultado.formato, "application/pdf");
});

test("03 - PDF clasico procesado", async () => {
  const resultado = await procesarPDFDocumental(
    "licencia_conduccion", pdfClasico
  );

  assert.equal(resultado.paginas, 1);
});

test("04 - PDF de cinco paginas procesado", async () => {
  const archivo = await crearPDF(5);

  const resultado = await procesarPDFDocumental(
    "soat", archivo
  );

  assert.equal(resultado.paginas, 5);
});

test("05 - PDF de veinte paginas procesado", async () => {
  const archivo = await crearPDF(20);

  const resultado = await procesarPDFDocumental(
    "soat", archivo
  );

  assert.equal(resultado.paginas, 20);
});

test("06 - PDF de veintiuna paginas rechazado", async () => {
  const archivo = await crearPDF(21);

  await assert.rejects(
    () => procesarPDFDocumental("soat", archivo),
    {code: "invalid-argument"}
  );
});

test("07 - Contenido original conservado", async () => {
  const resultado = await procesarPDFDocumental(
    "soat", pdfValido
  );

  assert.ok(Buffer.isBuffer(resultado.contenido));
  assert.ok(resultado.contenido.equals(pdfValido));
  assert.notStrictEqual(resultado.contenido, pdfValido);
});

test("08 - Tamano original conservado", async () => {
  const resultado = await procesarPDFDocumental(
    "soat", pdfValido
  );

  assert.equal(resultado.tamano, pdfValido.length);
  assert.equal(resultado.tamanoOriginal, pdfValido.length);
});

test("09 - PDF como foto de perfil rechazado", async () => {
  await assert.rejects(
    () => procesarPDFDocumental("foto_perfil", pdfValido),
    {code: "invalid-argument"}
  );
});

test("10 - Tipo documental desconocido rechazado", async () => {
  await assert.rejects(
    () => procesarPDFDocumental("desconocido", pdfValido),
    {code: "invalid-argument"}
  );
});

test("11 - Archivo vacio rechazado", async () => {
  await assert.rejects(
    () => procesarPDFDocumental("soat", Buffer.alloc(0)),
    {code: "invalid-argument"}
  );
});

test("12 - Archivo de texto rechazado", async () => {
  await assert.rejects(
    () => procesarPDFDocumental(
      "soat", Buffer.from("Documento falso")
    ),
    {code: "invalid-argument"}
  );
});

test("13 - Archivo superior a cinco MiB rechazado", async () => {
  const archivo = Buffer.alloc(5 * 1024 * 1024 + 1);

  archivo.write("%PDF-1.7\n");

  await assert.rejects(
    () => procesarPDFDocumental("soat", archivo),
    {code: "invalid-argument"}
  );
});

test("14 - PDF truncado rechazado", async () => {
  const archivo = pdfValido.subarray(
    0, Math.floor(pdfValido.length / 2)
  );

  await assert.rejects(
    () => procesarPDFDocumental("soat", archivo),
    {code: "invalid-argument"}
  );
});

test("15 - PDF cifrado rechazado", async () => {
  const archivo = fs.readFileSync(
    path.join(
      __dirname,
      "studio70_prueba_pdf_cifrado.pdf"
    )
  );

  const inspeccion = await PDFDocument.load(
    archivo,
    {
      ignoreEncryption: true,
      updateMetadata: false,
    }
  );

  assert.equal(inspeccion.isEncrypted, true);

  await assert.rejects(
    () => procesarPDFDocumental("soat", archivo),
    {code: "invalid-argument"}
  );
});

test("16 - PDF con archivo adjunto rechazado", async () => {
  const pdf = await PDFDocument.create();

  pdf.addPage([595, 842]);

  await pdf.attach(
    Buffer.from("Archivo ficticio"),
    "prueba.txt",
    {mimeType: "text/plain"}
  );

  const archivo = Buffer.from(await pdf.save());

  await assert.rejects(
    () => procesarPDFDocumental("soat", archivo),
    {code: "invalid-argument"}
  );
});

test("17 - JavaScript incorporado rechazado", async () => {
  const pdf = await PDFDocument.create();

  pdf.addPage([595, 842]);

  pdf.addJavaScript("prueba", "var prueba = 1;");

  const archivo = Buffer.from(await pdf.save());

  await assert.rejects(
    () => procesarPDFDocumental("soat", archivo),
    {code: "invalid-argument"}
  );
});

test("18 - Solo un procesamiento simultaneo permitido", async () => {
  const resultados = await Promise.allSettled([
    procesarPDFDocumental("soat", pdfValido),
    procesarPDFDocumental("soat", pdfValido),
    procesarPDFDocumental("soat", pdfValido),
  ]);

  const aprobados = resultados.filter(
    resultado => resultado.status === "fulfilled"
  );

  const rechazados = resultados.filter(
    resultado => resultado.status === "rejected"
  );

  assert.equal(aprobados.length, 1);
  assert.equal(rechazados.length, 2);

  for (const resultado of rechazados) {
    assert.equal(
      resultado.reason.code,
      "resource-exhausted"
    );
  }
});

test("19 - Recuperacion despues de documento invalido", async () => {
  await assert.rejects(
    () => procesarPDFDocumental(
      "soat", Buffer.from("%PDF-1.7\nFALSO")
    ),
    {code: "invalid-argument"}
  );

  const resultado = await procesarPDFDocumental(
    "soat", pdfValido
  );

  assert.equal(resultado.paginas, 1);
});

test("20 - Recuperacion despues de solicitudes simultaneas", async () => {
  await Promise.allSettled([
    procesarPDFDocumental("soat", pdfValido),
    procesarPDFDocumental("soat", pdfValido),
  ]);

  const resultado = await procesarPDFDocumental(
    "licencia_conduccion", pdfValido
  );

  assert.equal(resultado.paginas, 1);
  assert.equal(resultado.tipo, "licencia_conduccion");
});