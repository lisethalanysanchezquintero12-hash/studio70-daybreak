const {
  PDFObjectParser,
  PDFContext,
} = require("pdf-lib");

const {
  PDFDocument,
  PDFDict,
  PDFArray,
  PDFName,
  PDFRawStream,
  PDFRef,
} = require("pdf-lib");

const {HttpsError} = require(
    "firebase-functions/v2/https",
);

const {
  validarDocumento,
} = require("./documentos_mensajeros");

const LIMITES_PDF = Object.freeze({
  PAGINAS_MINIMAS: 1,
  PAGINAS_MAXIMAS: 20,
  OBJETOS_MAXIMOS: 10000,
  PROFUNDIDAD_MAXIMA: 50,
  NODOS_MAXIMOS: 100000,
});

const NOMBRES_PROHIBIDOS = new Set([
  "JavaScript",
  "JS",
  "OpenAction",
  "AA",
  "Launch",
  "EmbeddedFile",
  "EmbeddedFiles",
  "Filespec",
  "EF",
  "AF",
  "RichMedia",
  "RichMediaContent",
  "RichMediaSettings",
  "Movie",
  "Sound",
  "Rendition",
  "AcroForm",
  "XFA",
  "SubmitForm",
  "ImportData",
  "GoToR",
  "GoToE",
  "URI",
  "3D",
  "Encrypt",
  "Annots",
  "Action",
]);

/**
 * Rechaza una entrada documental invalida.
 * @param {string} mensaje Parametro mensaje.
 */
function rechazar(mensaje) {
  throw new HttpsError(
      "invalid-argument",
      mensaje,
  );
}

/**
 * Comprueba cabecera, cierre y referencia final.
 * @param {Buffer} contenido Parametro contenido.
 * @return {Object} Resultado de la operacion.
 */
function validarEstructuraBasica(contenido) {
  const inicio = contenido
      .subarray(0, 16)
      .toString("latin1");

  if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(inicio)) {
    rechazar("Cabecera PDF no valida.");
  }

  const final = contenido
      .subarray(Math.max(0, contenido.length - 4096))
      .toString("latin1");

  const coincidencia =
    // eslint-disable-next-line no-control-regex, max-len -- PDF.
    /startxref[\x09\x0a\x0c\x0d\x20]+(\d+)[\x09\x0a\x0c\x0d\x20]+%%EOF[\x09\x0a\x0c\x0d\x20]*$/
        .exec(final);

  if (!coincidencia) {
    rechazar("El PDF esta incompleto.");
  }

  const posicion = Number(coincidencia[1]);

  if (!Number.isSafeInteger(posicion) ||
      posicion < 9 ||
      posicion >= contenido.length) {
    rechazar("Referencia PDF no valida.");
  }

  const referencia = contenido
      .subarray(posicion, posicion + 64)
      .toString("latin1");

  // eslint-disable-next-line no-control-regex -- PDF.
  if (/^xref[\x09\x0a\x0c\x0d\x20]/.test(referencia)) {
    return {
      posicion,
      clase: "clasica",
    };
  }

  const objeto = /^(\d+)\s+(\d+)\s+obj\b/.exec(
      referencia,
  );

  if (!objeto) {
    rechazar("Tabla de referencias PDF no valida.");
  }

  const numero = Number(objeto[1]);
  const generacion = Number(objeto[2]);

  if (!Number.isSafeInteger(numero) ||
      numero < 1 ||
      !Number.isSafeInteger(generacion) ||
      generacion < 0 ||
      generacion > 65535) {
    rechazar("Identificador de referencia PDF no valido.");
  }

  return {
    posicion,
    clase: "stream",
    numero,
    generacion,
  };
}

/**
 * Inspecciona objetos PDF ya analizados.
 * @param {Object} pdf Documento.
 */
function inspeccionarObjetosPDF(pdf) {
  const objetos =
    pdf.context.enumerateIndirectObjects();

  if (objetos.length === 0 ||
      objetos.length > LIMITES_PDF.OBJETOS_MAXIMOS) {
    rechazar("Cantidad de objetos PDF no permitida.");
  }

  const visitados = new Set();

  let nodos = 0;

  /**
   * Comprueba que el nombre PDF este permitido.
   * @param {Object} nombre Parametro nombre.
   */
  function revisarNombre(nombre) {
    const valor = nombre.decodeText();

    if (NOMBRES_PROHIBIDOS.has(valor)) {
      rechazar(
          "El PDF contiene elementos no permitidos.",
      );
    }
  }

  /**
   * Inspecciona recursivamente los objetos PDF.
   * @param {Object} objeto Parametro objeto.
   * @param {number} [profundidad] Parametro profundidad.
   */
  function recorrer(objeto, profundidad = 0) {
    nodos++;

    if (nodos > LIMITES_PDF.NODOS_MAXIMOS ||
        profundidad > LIMITES_PDF.PROFUNDIDAD_MAXIMA) {
      rechazar("La estructura PDF es demasiado compleja.");
    }

    if (!objeto) {
      rechazar("Objeto PDF no valido.");
    }

    if (objeto instanceof PDFRef) {
      if (!pdf.context.lookup(objeto)) {
        rechazar("Referencia PDF inexistente.");
      }

      // Los objetos indirectos se revisan por separado.
      return;
    }

    if (visitados.has(objeto)) {
      return;
    }

    visitados.add(objeto);

    if (objeto instanceof PDFName) {
      revisarNombre(objeto);
      return;
    }

    if (objeto instanceof PDFRawStream) {
      recorrer(objeto.dict, profundidad + 1);
      return;
    }

    if (objeto instanceof PDFDict) {
      for (const [clave, valor] of objeto.entries()) {
        if (clave.decodeText() === "Annots") {
          const tipoObjeto = objeto.get(
              PDFName.of("Type"),
          );

          const anotaciones = valor instanceof PDFRef ?
            pdf.context.lookup(valor) : valor;

          if (!(tipoObjeto instanceof PDFName) ||
              tipoObjeto.decodeText() !== "Page" ||
              !(anotaciones instanceof PDFArray) ||
              anotaciones.size() !== 0) {
            rechazar(
                "No se permiten anotaciones PDF.",
            );
          }

          recorrer(valor, profundidad + 1);
          continue;
        }

        revisarNombre(clave);
        recorrer(valor, profundidad + 1);
      }

      return;
    }

    if (objeto instanceof PDFArray) {
      for (let i = 0; i < objeto.size(); i++) {
        recorrer(
            objeto.get(i),
            profundidad + 1,
        );
      }
    }
  }

  for (const [, objeto] of objetos) {
    recorrer(objeto);
  }

  recorrer(pdf.catalog);
}

/**
 * Comprueba el stream XRef original cuando corresponde.
 * @param {Buffer} archivo Parametro archivo.
 * @param {Object} referenciaFinal Parametro referenciaFinal.
 */
function verificarXRefOriginal(archivo, referenciaFinal) {
  if (referenciaFinal.clase !== "stream") {
    return;
  }

  const fragmento = archivo.subarray(
      referenciaFinal.posicion,
  );

  const cabecera = /^(\d+)\s+(\d+)\s+obj\b/.exec(
      fragmento.subarray(0, 64).toString("latin1"),
  );

  if (!cabecera ||
      Number(cabecera[1]) !== referenciaFinal.numero ||
      Number(cabecera[2]) !== referenciaFinal.generacion) {
    rechazar("Cabecera XRef no valida.");
  }

  const contexto = PDFContext.create();

  const analizador = PDFObjectParser.forBytes(
      fragmento.subarray(cabecera[0].length),
      contexto,
  );

  const objeto = analizador.parseObject();

  if (!(objeto instanceof PDFRawStream)) {
    rechazar("La referencia final no es un stream XRef.");
  }

  const tipoReferencia = objeto.dict.get(
      PDFName.of("Type"),
  );

  if (!(tipoReferencia instanceof PDFName) ||
      tipoReferencia.decodeText() !== "XRef") {
    rechazar("La referencia final no es de tipo XRef.");
  }
}

/**
 * Valida la estructura y los limites de un PDF.
 * @param {string} tipo Parametro tipo.
 * @param {Buffer} contenido Parametro contenido.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function validarPDFDocumental(
    tipo,
    contenido,
) {
  const validacion = validarDocumento(
      tipo,
      contenido,
  );

  if (validacion.formato !== "application/pdf") {
    rechazar("El archivo debe ser un PDF.");
  }

  const archivo = Buffer.from(contenido);

  const referenciaFinal = validarEstructuraBasica(archivo);

  let pdf;
  let paginas;

  try {
    verificarXRefOriginal(archivo, referenciaFinal);
    pdf = await PDFDocument.load(
        archivo,
        {
          ignoreEncryption: false,
          throwOnInvalidObject: true,
          updateMetadata: false,
        },
    );

    if (pdf.isEncrypted) {
      rechazar("No se permiten PDF cifrados.");
    }

    inspeccionarObjetosPDF(pdf);

    paginas = pdf.getPageCount();

    if (!Number.isSafeInteger(paginas) ||
        paginas < LIMITES_PDF.PAGINAS_MINIMAS ||
        paginas > LIMITES_PDF.PAGINAS_MAXIMAS) {
      rechazar("Cantidad de paginas no permitida.");
    }

    for (const pagina of pdf.getPages()) {
      const {width, height} = pagina.getSize();

      if (!Number.isFinite(width) ||
          !Number.isFinite(height) ||
          width <= 0 ||
          height <= 0 ||
          width > 14400 ||
          height > 14400) {
        rechazar("Dimensiones PDF no permitidas.");
      }
    }
  } catch (error) {
    if (error instanceof HttpsError) {
      throw error;
    }

    rechazar(
        "El PDF esta danado, cifrado o no es compatible.",
    );
  }

  return {
    tipo,
    formato: "application/pdf",
    contenido: archivo,
    tamano: archivo.length,
    tamanoOriginal: archivo.length,
    paginas,
  };
}

module.exports = {
  LIMITES_PDF,
  validarEstructuraBasica,
  validarPDFDocumental,
};
