const {
  envioRealHabilitado,
  proyectoFcmAutorizado,
  enviarNuevoServicio,
} = require("./envio_fcm");

const {
  reservarEnvio,
  finalizarEnvio,
} = require("./control_envios_fcm");

const {
  dispositivoAutorizado,
  revalidarDestinatario,
} = require("./destinatarios_fcm");

const {
  seleccionarDestinatarios,
} = require("./notificaciones");

const logger = require("firebase-functions/logger");

const ERRORES_DEFINITIVOS = new Set([
  "messaging/invalid-argument",
  "messaging/invalid-recipient",
  "messaging/invalid-registration-token",
  "messaging/registration-token-not-registered",
  "messaging/mismatched-credential",
  "messaging/invalid-package-name",
]);

/**
 * Procesa las notificaciones reales de un nuevo servicio.
 * @param {Object} db Base de datos operativa.
 * @param {string} servicioId Identificador del servicio.
 * @param {string} eventoId Identificador del evento.
 * @param {number} vigenciaSegundos Vigencia maxima del GPS.
 * @return {Promise<boolean>} Resultado del procesamiento.
 */
async function procesarNotificacionesReales(
    db,
    servicioId,
    eventoId,
    vigenciaSegundos = 90,
) {
  if (!envioRealHabilitado(db)) return false;

  if (typeof servicioId !== "string" ||
      !/^[A-Za-z0-9]{20}$/.test(servicioId)) {
    return false;
  }

  if (typeof eventoId !== "string" ||
      eventoId.length === 0) {
    return false;
  }

  const seleccionados = await seleccionarDestinatarios(
      db,
      vigenciaSegundos,
      proyectoFcmAutorizado(db) === "studio-70-d91e3" ?
        "fid_produccion" : "fid",
  );

  const destinatarios = seleccionados.filter(
      (d) => dispositivoAutorizado(d.token, db),
  );

  const reservado = await reservarEnvio(
      db,
      servicioId,
      eventoId,
      destinatarios,
  );

  if (!reservado) return false;

  const resultados = {
    exitosos: 0,
    fallidos: 0,
    omitidos: 0,
    inciertos: 0,
  };

  for (const destinatario of destinatarios) {
    let elegible;

    try {
      elegible = await revalidarDestinatario(
          db,
          servicioId,
          destinatario,
          vigenciaSegundos,
      );
    } catch (_) {
      resultados.fallidos++;

      logger.warn(
          "STUDIO 70: Error revalidando destinatario",
      );

      continue;
    }

    if (!elegible) {
      resultados.omitidos++;
      continue;
    }

    try {
      await enviarNuevoServicio(
          db,
          destinatario.token,
          servicioId,
      );

      resultados.exitosos++;
    } catch (error) {
      if (ERRORES_DEFINITIVOS.has(error?.code)) {
        resultados.fallidos++;
      } else {
        resultados.inciertos++;
      }

      logger.warn(
          "STUDIO 70: Envio FCM no confirmado",
      );
    }
  }

  const finalizado = await finalizarEnvio(
      db,
      servicioId,
      eventoId,
      resultados,
  );

  if (!finalizado) {
    logger.error(
        "STUDIO 70: Registro FCM pendiente de revision",
        {servicioId: servicioId},
    );

    return false;
  }

  logger.info(
      "STUDIO 70: Procesamiento FCM finalizado",
      {
        servicioId: servicioId,
        ...resultados,
      },
  );

  return true;
}

module.exports = {
  procesarNotificacionesReales,
};
