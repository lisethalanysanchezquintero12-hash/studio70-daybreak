const {HttpsError} = require("firebase-functions/v2/https");
const {FieldValue} = require("firebase-admin/firestore");

const {
  uidValido,
} = require("./registros_documentales");

const {
  TAMANO_MAXIMO,
  tipoDocumentoValido,
} = require("./documentos_mensajeros");

const {
  fechaActualColombia,
} = require("./vencimientos_mensajeros");

const {
  verificarEntorno,
} = require("./reservas_documentales");

const LIMITES_DOCUMENTALES = Object.freeze({
  SUBIDAS_DIARIAS: 20,
  SUBIDAS_POR_TIPO: 5,
  BYTES_DIARIOS: 50 * 1024 * 1024,
  BYTES_POR_ARCHIVO: TAMANO_MAXIMO,
});

/**
 * Comprueba los datos de una solicitud de cuota.
 * @param {string} uid Mensajero.
 * @param {string} tipo Tipo documental.
 * @param {number} tamano Tamano del archivo.
 */
function validarSolicitudCuota(uid, tipo, tamano) {
  if (!uidValido(uid) ||
      !tipoDocumentoValido(tipo) ||
      !Number.isInteger(tamano) ||
      tamano < 1 ||
      tamano > LIMITES_DOCUMENTALES.BYTES_POR_ARCHIVO) {
    throw new HttpsError(
        "invalid-argument",
        "Solicitud de cuota documental no valida.",
    );
  }
}

/**
 * Valida un contador almacenado.
 * @param {number} valor Contador.
 * @return {boolean} Resultado.
 */
function contadorValido(valor) {
  return Number.isSafeInteger(valor) && valor >= 0;
}

/**
 * Consume una cuota documental mediante transaccion.
 * @param {Object} db Firestore.
 * @param {string} uid Mensajero.
 * @param {string} tipo Tipo documental.
 * @param {number} tamano Tamano en bytes.
 * @return {Promise<Object>} Cuota restante.
 */
async function consumirCuotaDocumental(
    db,
    uid,
    tipo,
    tamano,
) {
  verificarEntorno(db);

  validarSolicitudCuota(uid, tipo, tamano);

  const fecha = fechaActualColombia();

  const ref = db
      .collection("cuotas_documentales")
      .doc(uid)
      .collection("dias")
      .doc(fecha);

  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);

    let subidas = 0;
    let bytes = 0;
    let porTipo = {};

    if (snapshot.exists) {
      const datos = snapshot.data();

      if (datos.fecha !== fecha ||
          datos.mensajeroId !== uid ||
          !contadorValido(datos.subidas) ||
          !contadorValido(datos.bytes) ||
          !datos.porTipo ||
          typeof datos.porTipo !== "object" ||
          Array.isArray(datos.porTipo)) {
        throw new HttpsError(
            "data-loss",
            "Contadores documentales no validos.",
        );
      }

      subidas = datos.subidas;
      bytes = datos.bytes;
      porTipo = {...datos.porTipo};

      let totalPorTipo = 0;

      for (const [clave, valor] of Object.entries(porTipo)) {
        if (!tipoDocumentoValido(clave) ||
            !contadorValido(valor) ||
            valor > LIMITES_DOCUMENTALES.SUBIDAS_POR_TIPO) {
          throw new HttpsError(
              "data-loss",
              "Contador por tipo documental no valido.",
          );
        }

        totalPorTipo += valor;
      }

      if (totalPorTipo !== subidas ||
          subidas > LIMITES_DOCUMENTALES.SUBIDAS_DIARIAS ||
          bytes > LIMITES_DOCUMENTALES.BYTES_DIARIOS ||
          bytes < subidas ||
          bytes > subidas * TAMANO_MAXIMO) {
        throw new HttpsError(
            "data-loss",
            "Contadores documentales inconsistentes.",
        );
      }
    }

    const subidasTipo = porTipo[tipo] || 0;

    if (subidas >= LIMITES_DOCUMENTALES.SUBIDAS_DIARIAS) {
      throw new HttpsError(
          "resource-exhausted",
          "Alcanzaste el limite diario de subidas.",
      );
    }

    if (subidasTipo >= LIMITES_DOCUMENTALES.SUBIDAS_POR_TIPO) {
      throw new HttpsError(
          "resource-exhausted",
          "Alcanzaste el limite diario para este documento.",
      );
    }

    if (bytes + tamano > LIMITES_DOCUMENTALES.BYTES_DIARIOS) {
      throw new HttpsError(
          "resource-exhausted",
          "Alcanzaste el limite diario de almacenamiento.",
      );
    }

    const nuevasSubidas = subidas + 1;
    const nuevosBytes = bytes + tamano;
    const nuevasSubidasTipo = subidasTipo + 1;

    porTipo[tipo] = nuevasSubidasTipo;

    tx.set(ref, {
      mensajeroId: uid,
      fecha: fecha,
      subidas: nuevasSubidas,
      bytes: nuevosBytes,
      porTipo: porTipo,
      ultimaActualizacion: FieldValue.serverTimestamp(),
    });

    return {
      fecha: fecha,
      subidasRestantes:
        LIMITES_DOCUMENTALES.SUBIDAS_DIARIAS -
        nuevasSubidas,
      subidasTipoRestantes:
        LIMITES_DOCUMENTALES.SUBIDAS_POR_TIPO -
        nuevasSubidasTipo,
      bytesRestantes:
        LIMITES_DOCUMENTALES.BYTES_DIARIOS -
        nuevosBytes,
    };
  });
}

module.exports = {
  LIMITES_DOCUMENTALES,
  validarSolicitudCuota,
  contadorValido,
  consumirCuotaDocumental,
};
