"use strict";

const {
  parentPort,
  workerData,
} = require("node:worker_threads");

const {
  validarPDFDocumental,
} = require("./pdf_documentales");

/**
 * Valida el PDF y comunica el resultado al hilo principal.
 * @return {Promise<void>} Resultado de la operacion.
 */
async function procesar() {
  try {
    const resultado = await validarPDFDocumental(
        workerData.tipo,
        Buffer.from(workerData.contenido),
    );

    parentPort.postMessage({
      correcto: true,
      paginas: resultado.paginas,
      formato: resultado.formato,
      tamano: resultado.tamano,
    });
  } catch (error) {
    parentPort.postMessage({
      correcto: false,
      codigo: error.code === "invalid-argument" ?
        "invalid-argument" : "internal",
    });
  }
}

procesar().catch(() => {
  process.exitCode = 1;
});
