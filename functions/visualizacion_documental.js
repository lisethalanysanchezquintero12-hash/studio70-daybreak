"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  ADMIN_UID,
  ACCIONES_DOCUMENTALES,
  validarIdentidadDocumental,
  autorizarAccionDocumental,
} = require("./autorizacion_documental");

const {
  verificarEntornoDocumental,
  recuperarDocumentoRegistrado,
} = require("./coordinador_documental");

const {
  TIPOS_DOCUMENTOS,
  TAMANO_MAXIMO,
} = require("./documentos_mensajeros");

const {
  uidValido,
  versionValida,
} = require("./registros_documentales");

const {
  resumirVersion,
} = require("./consulta_documental");

/**
 * Valida la solicitud de visualizacion.
 * @param {Object} datos Parametro datos.
 * @return {Object} Resultado de la operacion.
 */
function validarSolicitudVisualizacion(datos) {
  const campos = [
    "mensajeroId",
    "tipo",
    "versionId",
  ];

  if (!datos ||
      typeof datos !== "object" ||
      Array.isArray(datos) ||
      Object.keys(datos).length !== campos.length ||
      !campos.every(
          (campo) => Object.hasOwn(datos, campo),
      )) {
    throw new HttpsError(
        "invalid-argument",
        "Solicitud de visualizacion no valida.",
    );
  }

  if (!uidValido(datos.mensajeroId) ||
      datos.mensajeroId === ADMIN_UID ||
      typeof datos.tipo !== "string" ||
      !Object.hasOwn(TIPOS_DOCUMENTOS, datos.tipo) ||
      !versionValida(datos.versionId)) {
    throw new HttpsError(
        "invalid-argument",
        "Identificadores documentales no validos.",
    );
  }

  return {
    mensajeroId: datos.mensajeroId,
    tipo: datos.tipo,
    versionId: datos.versionId,
  };
}


const {
  consumirLecturaDocumental,
} = require("./limites_lectura_documental");

/**
 * Procesa una visualizacion documental autorizada.
 * @param {Object} app Parametro app.
 * @param {Object} db Parametro db.
 * @param {Object} solicitud Parametro solicitud.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function procesarVisualizacionDocumental(
    app,
    db,
    solicitud,
) {
  verificarEntornoDocumental(app, db);

  const autenticacion = solicitud?.auth;

  const uid = validarIdentidadDocumental(
      autenticacion,
  );

  if (uid !== ADMIN_UID) {
    throw new HttpsError(
        "permission-denied",
        "Visualizacion reservada al administrador.",
    );
  }

  const ids = validarSolicitudVisualizacion(
      solicitud.data,
  );

  await autorizarAccionDocumental(
      db,
      autenticacion,
      ids.mensajeroId,
      ACCIONES_DOCUMENTALES.REVISAR,
  );

  await consumirLecturaDocumental(
      db,
      uid,
      "visualizacion",
  );

  const referencia = db
      .collection("documentacion_mensajeros")
      .doc(ids.mensajeroId)
      .collection("documentos")
      .doc(ids.tipo)
      .collection("versiones")
      .doc(ids.versionId);

  const snapshot = await referencia.get();

  if (!snapshot.exists) {
    throw new HttpsError(
        "not-found",
        "La version documental no existe.",
    );
  }

  const registro = snapshot.data();

  if (registro.estadoAlmacenamiento !== "almacenado") {
    throw new HttpsError(
        "failed-precondition",
        "El documento no tiene almacenamiento confirmado.",
    );
  }

  const resumen = resumirVersion(
      snapshot,
      ids.mensajeroId,
      ids.tipo,
      new Date(),
  );

  if (!["image/jpeg", "image/png"]
      .includes(resumen.formato)) {
    throw new HttpsError(
        "failed-precondition",
        "Visualizacion disponible solo para imagenes.",
    );
  }

  const recuperado = await recuperarDocumentoRegistrado(
      app,
      db,
      {
        mensajeroId: ids.mensajeroId,
        tipo: ids.tipo,
        versionId: ids.versionId,
        formato: registro.formato,
        rutaPrivada: registro.rutaPrivada,
      },
  );

  if (!Buffer.isBuffer(recuperado.contenido) ||
      recuperado.contenido.length < 1 ||
      recuperado.contenido.length > TAMANO_MAXIMO ||
      recuperado.contenido.length !== resumen.tamano ||
      recuperado.versionId !== ids.versionId ||
      recuperado.tipo !== ids.tipo ||
      recuperado.formato !== resumen.formato) {
    throw new HttpsError(
        "data-loss",
        "Contenido documental no valido.",
    );
  }

  await autorizarAccionDocumental(
      db,
      autenticacion,
      ids.mensajeroId,
      ACCIONES_DOCUMENTALES.REVISAR,
  );

  const actual = await referencia.get();

  if (!actual.exists ||
      !actual.updateTime.isEqual(snapshot.updateTime)) {
    throw new HttpsError(
        "aborted",
        "El registro documental ha cambiado.",
    );
  }

  return {
    correcto: true,
    mensajeroId: ids.mensajeroId,
    tipo: ids.tipo,
    versionId: ids.versionId,
    formato: resumen.formato,
    tamano: resumen.tamano,
    estado: resumen.estado,
    fechaVencimiento: resumen.fechaVencimiento,
    contenidoBase64:
        recuperado.contenido.toString("base64"),
  };
}

module.exports = {
  validarSolicitudVisualizacion,
  procesarVisualizacionDocumental,
};
