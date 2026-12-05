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
  registrarDocumentoAutorizado,
} = require("./coordinador_documental");

const {
  consumirIntentoDocumental,
} = require("./intentos_documentales");

const {
  validarSolicitudSubida,
} = require("./solicitudes_documentales");

/**
 * Procesa una subida documental autorizada.
 * @param {Object} app Parametro app.
 * @param {Object} db Parametro db.
 * @param {Object} solicitud Parametro solicitud.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function procesarSubidaDocumental(
    app,
    db,
    solicitud,
) {
  verificarEntornoDocumental(app, db);

  const autenticacion = solicitud?.auth;

  const uid = validarIdentidadDocumental(
      autenticacion,
  );

  if (uid === ADMIN_UID) {
    throw new HttpsError(
        "permission-denied",
        "El mensajero debe subir sus documentos.",
    );
  }

  await autorizarAccionDocumental(
      db,
      autenticacion,
      uid,
      ACCIONES_DOCUMENTALES.SUBIR,
  );

  await consumirIntentoDocumental(db, uid);

  const documento = validarSolicitudSubida(
      solicitud.data,
  );

  if (documento.formato === "application/pdf") {
    throw new HttpsError(
        "invalid-argument",
        "Por ahora selecciona una imagen JPG o PNG.",
    );
  }

  const resultado = await registrarDocumentoAutorizado(
      app,
      db,
      autenticacion,
      uid,
      documento.tipo,
      documento.contenido,
      documento.fechaVencimiento,
  );

  return {
    correcto: true,
    mensajeroId: uid,
    tipo: resultado.tipo,
    versionId: resultado.versionId,
    formato: resultado.formato,
    tamano: resultado.tamano,
    fechaVencimiento: resultado.fechaVencimiento,
    requiereVencimiento: resultado.requiereVencimiento,
    estado: resultado.estado,
    estadoAlmacenamiento: resultado.estadoAlmacenamiento,
    mensaje: "Documento recibido y pendiente de revision.",
  };
}

module.exports = {
  procesarSubidaDocumental,
};
