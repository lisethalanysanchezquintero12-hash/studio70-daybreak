const {test, before} = require("node:test");
const assert = require("node:assert/strict");

const {
  PDFDocument,
  PDFName,
  PDFRef,
} = require("pdf-lib");

const {
  LIMITES_PDF,
  validarPDFDocumental,
} = require("./pdf_documentales");

let pdfValido;
let pdfClasico;

async function crearPDF(
  paginas = 1,
  modificar = null,
  opciones = {}
) {
  const pdf = await PDFDocument.create();

  for (let i = 0; i < paginas; i++) {
    const pagina = pdf.addPage([595, 842]);

    pagina.drawText(
      "STUDIO 70 - DOCUMENTO FICTICIO"
    );
  }

  if (modificar) {
    await modificar(pdf);
  }

  return Buffer.from(await pdf.save({
    addDefaultPage: false,
    ...opciones,
  }));
}

async function rechazar(
  contenido,
  tipo = "soat"
) {
  await assert.rejects(
    () => validarPDFDocumental(
      tipo,
      contenido
    ),
    {code: "invalid-argument"}
  );
}

before(async () => {
  pdfValido = await crearPDF();

  pdfClasico = await crearPDF(
    1,
    null,
    {useObjectStreams: false}
  );
});

test("01 - Limites PDF correctos", () => {
  assert.equal(
    LIMITES_PDF.PAGINAS_MINIMAS, 1
  );

  assert.equal(
    LIMITES_PDF.PAGINAS_MAXIMAS, 20
  );

  assert.equal(
    LIMITES_PDF.OBJETOS_MAXIMOS, 10000
  );

  assert.equal(
    LIMITES_PDF.PROFUNDIDAD_MAXIMA, 50
  );

  assert.equal(
    LIMITES_PDF.NODOS_MAXIMOS, 100000
  );
});

test("02 - PDF valido aceptado", async () => {
  const resultado = await validarPDFDocumental(
    "soat", pdfValido
  );

  assert.equal(resultado.paginas, 1);
  assert.equal(resultado.formato, "application/pdf");
});

test("03 - PDF con tabla xref clasica aceptado", async () => {
  const resultado = await validarPDFDocumental(
    "soat", pdfClasico
  );

  assert.equal(resultado.paginas, 1);
});

test("04 - PDF de cinco paginas aceptado", async () => {
  const archivo = await crearPDF(5);

  const resultado = await validarPDFDocumental(
    "licencia_conduccion", archivo
  );

  assert.equal(resultado.paginas, 5);
});

test("05 - PDF de veinte paginas aceptado", async () => {
  const archivo = await crearPDF(20);

  const resultado = await validarPDFDocumental(
    "tecnomecanica", archivo
  );

  assert.equal(resultado.paginas, 20);
});

test("06 - PDF de veintiuna paginas rechazado", async () => {
  await rechazar(await crearPDF(21));
});

test("07 - PDF sin paginas rechazado", async () => {
  await rechazar(await crearPDF(0));
});

test("08 - Bytes originales conservados", async () => {
  const resultado = await validarPDFDocumental(
    "soat", pdfValido
  );

  assert.ok(
    resultado.contenido.equals(pdfValido)
  );

  assert.notEqual(
    resultado.contenido, pdfValido
  );
});

test("09 - Tamano documental correcto", async () => {
  const resultado = await validarPDFDocumental(
    "soat", pdfValido
  );

  assert.equal(
    resultado.tamano, pdfValido.length
  );

  assert.equal(
    resultado.tamanoOriginal, pdfValido.length
  );
});

test("10 - PDF como foto de perfil rechazado", async () => {
  await rechazar(pdfValido, "foto_perfil");
});

test("11 - Tipo documental desconocido rechazado", async () => {
  await rechazar(pdfValido, "desconocido");
});

test("12 - Archivo vacio rechazado", async () => {
  await rechazar(Buffer.alloc(0));
});

test("13 - Archivo de texto rechazado", async () => {
  await rechazar(
    Buffer.from("Documento falso")
  );
});

test("14 - Cabecera falsa rechazada", async () => {
  await rechazar(
    Buffer.from("%PDF-1.7 archivo falso")
  );
});

test("15 - Cabecera y cierre falsos rechazados", async () => {
  await rechazar(
    Buffer.from("%PDF-1.7\nFalso\n%%EOF")
  );
});

test("16 - PDF truncado rechazado", async () => {
  await rechazar(
    pdfValido.subarray(
      0,
      Math.floor(pdfValido.length / 2)
    )
  );
});

test("17 - PDF sin marcador EOF rechazado", async () => {
  const texto = pdfValido.toString("latin1");

  const archivo = Buffer.from(
    texto.replace(/%%EOF\s*$/, ""),
    "latin1"
  );

  await rechazar(archivo);
});

test("18 - Referencia final fuera del archivo rechazada", async () => {
  const texto = pdfValido.toString("latin1");

  const archivo = Buffer.from(
    texto.replace(
      /startxref\s+\d+\s+%%EOF\s*$/,
      "startxref\n999999999\n%%EOF"
    ),
    "latin1"
  );

  await rechazar(archivo);
});

test("19 - Referencia final incorrecta rechazada", async () => {
  const texto = pdfValido.toString("latin1");

  const archivo = Buffer.from(
    texto.replace(
      /startxref\s+\d+\s+%%EOF\s*$/,
      "startxref\n10\n%%EOF"
    ),
    "latin1"
  );

  await rechazar(archivo);
});

test("20 - Datos agregados despues del EOF rechazados", async () => {
  const archivo = Buffer.concat([
    pdfValido,
    Buffer.from("\nDATOS NO AUTORIZADOS"),
  ]);

  await rechazar(archivo);
});

test("21 - Archivo superior a cinco MiB rechazado", async () => {
  const archivo = Buffer.alloc(
    5 * 1024 * 1024 + 1
  );

  archivo.write("%PDF-1.7\n");

  await rechazar(archivo);
});

test("22 - JavaScript incorporado rechazado", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      pdf.addJavaScript(
        "Prueba",
        "var prueba = 1;"
      );
    }
  );

  await rechazar(archivo);
});

test("23 - Accion automatica rechazada", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      pdf.catalog.set(
        PDFName.of("OpenAction"),
        pdf.context.obj({
          S: PDFName.of("GoTo"),
          D: [0, PDFName.of("Fit")],
        })
      );
    }
  );

  await rechazar(archivo);
});

test("24 - Archivo adjunto rechazado", async () => {
  const archivo = await crearPDF(
    1,
    async pdf => {
      await pdf.attach(
        Buffer.from("Adjunto ficticio"),
        "prueba.txt",
        {mimeType: "text/plain"}
      );
    }
  );

  await rechazar(archivo);
});

test("25 - Formulario interactivo rechazado", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      const campo = pdf.getForm()
        .createTextField("prueba");

      campo.setText("Studio70");

      campo.addToPage(
        pdf.getPage(0),
        {
          x: 50,
          y: 50,
          width: 200,
          height: 30,
        }
      );
    }
  );

  await rechazar(archivo);
});

test("26 - Anotaciones con contenido rechazadas", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      const anotacion = pdf.context.obj({
        Type: PDFName.of("Annot"),
        Subtype: PDFName.of("Text"),
        Rect: [10, 10, 100, 100],
      });

      const referencia = pdf.context.register(
        anotacion
      );

      pdf.getPage(0).node.set(
        PDFName.of("Annots"),
        pdf.context.obj([referencia])
      );
    }
  );

  await rechazar(archivo);
});

test("27 - Accion URI rechazada", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      pdf.catalog.set(
        PDFName.of("Prueba"),
        pdf.context.obj({
          S: PDFName.of("URI"),
        })
      );
    }
  );

  await rechazar(archivo);
});

test("28 - Referencia inexistente rechazada", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      pdf.catalog.set(
        PDFName.of("Prueba"),
        PDFRef.of(999999, 0)
      );
    }
  );

  await rechazar(archivo);
});

test("29 - Estructura demasiado profunda rechazada", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      let objeto = pdf.context.obj({
        Valor: 1,
      });

      for (let i = 0; i < 60; i++) {
        objeto = pdf.context.obj({
          Siguiente: objeto,
        });
      }

      pdf.catalog.set(
        PDFName.of("Prueba"),
        objeto
      );
    }
  );

  await rechazar(archivo);
});

test("30 - Dimensiones excesivas rechazadas", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      pdf.getPage(0).setSize(
        15000,
        842
      );
    }
  );

  await rechazar(archivo);
});

test("31 - Anotaciones vacias permitidas", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      pdf.getPage(0).node.set(
        PDFName.of("Annots"),
        pdf.context.obj([])
      );
    }
  );

  const resultado = await validarPDFDocumental(
    "soat", archivo
  );

  assert.equal(resultado.paginas, 1);
});

test("32 - Anotaciones vacias indirectas permitidas", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      const referencia = pdf.context.register(
        pdf.context.obj([])
      );

      pdf.getPage(0).node.set(
        PDFName.of("Annots"),
        referencia
      );
    }
  );

  const resultado = await validarPDFDocumental(
    "soat", archivo
  );

  assert.equal(resultado.paginas, 1);
});

test("33 - Anotaciones con formato incorrecto rechazadas", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      pdf.getPage(0).node.set(
        PDFName.of("Annots"),
        PDFName.of("Incorrecto")
      );
    }
  );

  await rechazar(archivo);
});

test("34 - Anotaciones con referencia inexistente rechazadas", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      pdf.getPage(0).node.set(
        PDFName.of("Annots"),
        PDFRef.of(999999, 0)
      );
    }
  );

  await rechazar(archivo);
});

test("35 - Anotaciones fuera de una pagina rechazadas", async () => {
  const archivo = await crearPDF(
    1,
    pdf => {
      pdf.catalog.set(
        PDFName.of("Annots"),
        pdf.context.obj([])
      );
    }
  );

  await rechazar(archivo);
});

test("36 - Referencia final a objeto ordinario rechazada", async () => {
  const texto = pdfClasico.toString("latin1");

  const objeto = /\d+ \d+ obj\b/.exec(texto);

  assert.ok(objeto);

  const archivo = Buffer.from(
    texto.replace(
      /startxref\s+\d+\s+%%EOF\s*$/,
      "startxref\n" + objeto.index + "\n%%EOF"
    ),
    "latin1"
  );

  await rechazar(archivo);
});

test("37 - Referencia final a stream ordinario rechazada", async () => {
  const pdf = await PDFDocument.create();

  pdf.addPage([595, 842]);

  const stream = pdf.context.flateStream(
    "STUDIO 70"
  );

  const ref = pdf.context.register(stream);

  const contenido = Buffer.from(await pdf.save({
    useObjectStreams: false,
  }));

  const texto = contenido.toString("latin1");

  const posicion = texto.indexOf(
    ref.objectNumber + " " +
    ref.generationNumber + " obj"
  );

  assert.ok(posicion > 0);

  const archivo = Buffer.from(
    texto.replace(
      /startxref\s+\d+\s+%%EOF\s*$/,
      "startxref\n" + posicion + "\n%%EOF"
    ),
    "latin1"
  );

  await rechazar(archivo);
});

test("38 - Referencia XRef valida aceptada", async () => {
  const archivo = await crearPDF(
    2,
    null,
    {useObjectStreams: true}
  );

  const resultado = await validarPDFDocumental(
    "soat", archivo
  );

  assert.equal(resultado.paginas, 2);
});

test("39 - Referencia clasica valida aceptada", async () => {
  const archivo = await crearPDF(
    2,
    null,
    {useObjectStreams: false}
  );

  const resultado = await validarPDFDocumental(
    "soat", archivo
  );

  assert.equal(resultado.paginas, 2);
});
