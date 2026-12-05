"use strict";

const path = require("node:path");

const {
  Worker,
} = require("node:worker_threads");

const {
  HttpsError,
} = require("firebase-functions/v2/https");

const {
  validarDocumento,
} = require("./documentos_mensajeros");

const LIMITES_PROCESAMIENTO_PDF = Object.freeze({
  TIEMPO_MAXIMO_MS: 10000,
  MEMORIA_ANTIGUA_MB: 64,
  MEMORIA_JOVEN_MB: 16,
  PILA_MB: 4,
  PROCESAMIENTOS_SIMULTANEOS: 1,
});

let procesamientosActivos = 0;

/**
 * Valida un PDF mediante un trabajador con limites.
 * @param {string} tipo Parametro tipo.
 * @param {Buffer} contenido Parametro contenido.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function procesarPDFDocumental(tipo, contenido) {
  const validacion = validarDocumento(
      tipo,
      contenido,
  );

  if (validacion.formato !== "application/pdf") {
    throw new HttpsError(
        "invalid-argument",
        "El archivo debe ser un PDF.",
    );
  }

  if (procesamientosActivos >=
      LIMITES_PROCESAMIENTO_PDF.PROCESAMIENTOS_SIMULTANEOS) {
    throw new HttpsError(
        "resource-exhausted",
        "Procesamiento ocupado. Intenta nuevamente.",
    );
  }

  procesamientosActivos++;

  try {
    const archivo = Buffer.from(contenido);

    const resultado = await new Promise(
        (resolve, reject) => {
          const worker = new Worker(
              path.join(
                  __dirname,
                  "pdf_documentales.worker.js",
              ),
              {
                workerData: {
                  tipo,
                  contenido: archivo,
                },
                resourceLimits: {
                  maxOldGenerationSizeMb:
                    LIMITES_PROCESAMIENTO_PDF.MEMORIA_ANTIGUA_MB,
                  maxYoungGenerationSizeMb:
                    LIMITES_PROCESAMIENTO_PDF.MEMORIA_JOVEN_MB,
                  stackSizeMb:
                    LIMITES_PROCESAMIENTO_PDF.PILA_MB,
                },
              },
          );

          let terminado = false;

          /**
           * Finaliza el trabajador y resuelve o rechaza la promesa.
           * @param {?Error} error Parametro error.
           * @param {Object} respuesta Parametro respuesta.
           */
          function finalizar(error, respuesta) {
            if (terminado) return;

            terminado = true;

            clearTimeout(temporizador);

            worker.terminate().then(() => {
              if (error) {
                reject(error);
              } else {
                resolve(respuesta);
              }
            }, () => {
              reject(new HttpsError(
                  "internal",
                  "Error al finalizar el procesamiento.",
              ));
            });
          }

          const temporizador = setTimeout(() => {
            finalizar(new HttpsError(
                "deadline-exceeded",
                "El PDF supera el tiempo de procesamiento.",
            ));
          }, LIMITES_PROCESAMIENTO_PDF.TIEMPO_MAXIMO_MS);

          worker.once("message", (respuesta) => {
            finalizar(null, respuesta);
          });

          worker.once("error", () => {
            finalizar(new HttpsError(
                "internal",
                "No fue posible procesar el PDF.",
            ));
          });

          worker.once("exit", () => {
            if (!terminado) {
              finalizar(new HttpsError(
                  "internal",
                  "Procesamiento finalizado sin respuesta.",
              ));
            }
          });
        },
    );

    if (!resultado || resultado.correcto !== true) {
      if (resultado &&
          resultado.codigo === "invalid-argument") {
        throw new HttpsError(
            "invalid-argument",
            "El PDF no cumple los requisitos documentales.",
        );
      }

      throw new HttpsError(
          "internal",
          "No fue posible validar el PDF.",
      );
    }

    if (resultado.formato !== "application/pdf" ||
        resultado.tamano !== archivo.length ||
        !Number.isSafeInteger(resultado.paginas) ||
        resultado.paginas < 1 ||
        resultado.paginas > 20) {
      throw new HttpsError(
          "internal",
          "Respuesta documental no valida.",
      );
    }

    return {
      tipo,
      formato: "application/pdf",
      contenido: archivo,
      tamano: archivo.length,
      tamanoOriginal: archivo.length,
      paginas: resultado.paginas,
    };
  } finally {
    procesamientosActivos--;
  }
}

module.exports = {
  LIMITES_PROCESAMIENTO_PDF,
  procesarPDFDocumental,
};
