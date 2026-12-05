"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {FieldPath} = require("firebase-admin/firestore");

const {
  ADMIN_UID,
  ACCIONES_DOCUMENTALES,
  validarIdentidadDocumental,
  autorizarAccionDocumental,
} = require("./autorizacion_documental");

const {
  verificarEntorno,
} = require("./reservas_documentales");

const {
  TIPOS_DOCUMENTOS,
} = require("./documentos_mensajeros");

const {
  uidValido,
} = require("./registros_documentales");

const {
  resumirVersion,
} = require("./validacion_version_documental");

const {
  fechaActualColombia,
} = require("./vencimientos_mensajeros");

/**
 * Valida la solicitud y determina el mensajero.
 * @param {Object} datos Parametro datos.
 * @param {string} uid Parametro uid.
 * @return {string} Resultado de la operacion.
 */
function validarSolicitudConsulta(datos, uid) {
  if (!datos ||
      typeof datos !== "object" ||
      Array.isArray(datos) ||
      Object.keys(datos).some(
          (campo) => campo !== "mensajeroId",
      )) {
    throw new HttpsError(
        "invalid-argument",
        "Solicitud de consulta no valida.",
    );
  }

  if (uid === ADMIN_UID) {
    if (!uidValido(datos.mensajeroId) ||
        datos.mensajeroId === ADMIN_UID) {
      throw new HttpsError(
          "invalid-argument",
          "Selecciona un mensajero valido.",
      );
    }

    return datos.mensajeroId;
  }

  if (Object.hasOwn(datos, "mensajeroId") &&
      datos.mensajeroId !== uid) {
    throw new HttpsError(
        "permission-denied",
        "No puedes consultar documentos de otra cuenta.",
    );
  }

  return uid;
}

/**
 * Construye el resumen de un documento ausente.
 * @param {string} tipo Parametro tipo.
 * @return {Object} Resultado de la operacion.
 */
function documentoAusente(tipo) {
  return {
    tipo,
    existe: false,
    versionId: null,
    estado: "sin_documento",
    motivoRechazo: null,
    estadoAlmacenamiento: null,
    formato: null,
    tamano: null,
    requiereVencimiento: TIPOS_DOCUMENTOS[tipo].vence,
    fechaVencimiento: null,
    estadoVencimiento: "sin_documento",
    diasRestantes: null,
    vigente: false,
    fechaAlmacenamiento: null,
  };
}

/**
 * Consulta las ultimas versiones almacenadas.
 * @param {Object} db Parametro db.
 * @param {string} uid Parametro uid.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function consultarResumenDocumental(db, uid) {
  verificarEntorno(db);

  if (!uidValido(uid) || uid === ADMIN_UID) {
    throw new HttpsError(
        "invalid-argument",
        "Mensajero no valido.",
    );
  }

  const ahora = new Date();

  const documentos = await Promise.all(
      Object.keys(TIPOS_DOCUMENTOS).map(async (tipo) => {
        const consulta = await db
            .collection("documentacion_mensajeros")
            .doc(uid)
            .collection("documentos")
            .doc(tipo)
            .collection("versiones")
            .where("estadoAlmacenamiento", "==", "almacenado")
            .orderBy("fechaAlmacenamiento", "desc")
            .orderBy(FieldPath.documentId(), "desc")
            .limit(1)
            .get();

        if (consulta.empty) {
          return documentoAusente(tipo);
        }

        return resumirVersion(
            consulta.docs[0],
            uid,
            tipo,
            ahora,
        );
      }),
  );

  return {
    correcto: true,
    mensajeroId: uid,
    fechaConsulta: fechaActualColombia(ahora),
    totalTipos: documentos.length,
    totalEnviados: documentos.filter(
        (documento) => documento.existe,
    ).length,
    documentos,
  };
}


const {
  consumirLecturaDocumental,
} = require("./limites_lectura_documental");

/**
 * Procesa una consulta autorizada con cuota.
 * @param {Object} db Parametro db.
 * @param {Object} solicitud Parametro solicitud.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function procesarConsultaDocumental(db, solicitud) {
  verificarEntorno(db);

  const autenticacion = solicitud?.auth;

  const uid = validarIdentidadDocumental(
      autenticacion,
  );

  const mensajeroId = validarSolicitudConsulta(
      solicitud.data,
      uid,
  );

  await autorizarAccionDocumental(
      db,
      autenticacion,
      mensajeroId,
      ACCIONES_DOCUMENTALES.CONSULTAR,
  );

  await consumirLecturaDocumental(
      db,
      uid,
      "consulta",
  );

  return await consultarResumenDocumental(
      db,
      mensajeroId,
  );
}

module.exports = {
  validarSolicitudConsulta,
  resumirVersion,
  documentoAusente,
  consultarResumenDocumental,
  procesarConsultaDocumental,
};
