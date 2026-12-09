const {FieldValue} = require("firebase-admin/firestore");
const {
  envioRealHabilitado,
  proyectoFcmAutorizado,
} = require("./envio_fcm");

/**
 * Reserva un servicio para evitar envios duplicados.
 * @param {Object} db Base de datos operativa.
 * @param {string} servicioId Identificador del servicio.
 * @param {string} eventoId Identificador del evento.
 * @param {Array} destinatarios Dispositivos seleccionados.
 * @return {Promise<boolean>} Resultado de la reserva.
 */
async function reservarEnvio(
    db,
    servicioId,
    eventoId,
    destinatarios,
) {
  if (!envioRealHabilitado(db)) return false;

  if (typeof servicioId !== "string" ||
      !/^[A-Za-z0-9]{20}$/.test(servicioId)) {
    return false;
  }

  const registroRef = db.collection(
      "notificaciones_reales",
  ).doc(servicioId);

  const servicioRef = db.collection(
      "servicios_disponibles",
  ).doc(servicioId);

  const solicitudRef = db.collection(
      "solicitudes",
  ).doc(servicioId);

  return db.runTransaction(async (transaction) => {
    const registro = await transaction.get(registroRef);
    const servicio = await transaction.get(servicioRef);
    const solicitud = await transaction.get(solicitudRef);

    if (registro.exists ||
        !servicio.exists ||
        !solicitud.exists ||
        servicio.data().estado !== "disponible" ||
        solicitud.data().estado !== "pendiente" ||
        solicitud.data().mensajeroId != null) {
      return false;
    }

    const mensajeros = [...new Set(
        destinatarios.map((d) => d.mensajeroId),
    )];

    transaction.create(registroRef, {
      servicioId: servicioId,
      eventoId: eventoId,
      modo: proyectoFcmAutorizado(db) === "studio-70-d91e3" ?
        "fcm_produccion" : "fcm_pruebas",
      proyectoFcm: proyectoFcmAutorizado(db),
      estado: "procesando",
      cantidadMensajeros: mensajeros.length,
      cantidadDispositivos: destinatarios.length,
      exitosos: 0,
      fallidos: 0,
      omitidos: 0,
      fechaCreacion: FieldValue.serverTimestamp(),
    });

    return true;
  });
}

/**
 * Finaliza el registro de un envio reservado.
 * @param {Object} db Base de datos operativa.
 * @param {string} servicioId Identificador del servicio.
 * @param {string} eventoId Identificador del evento.
 * @param {Object} resultados Resultados del envio.
 * @return {Promise<boolean>} Resultado de la finalizacion.
 */
async function finalizarEnvio(
    db,
    servicioId,
    eventoId,
    resultados,
) {
  if (!envioRealHabilitado(db)) return false;

  if (typeof servicioId !== "string" ||
      !/^[A-Za-z0-9]{20}$/.test(servicioId)) {
    return false;
  }

  if (!resultados) return false;

  const {
    exitosos,
    fallidos,
    omitidos,
    inciertos,
  } = resultados;

  const cantidades = [
    exitosos,
    fallidos,
    omitidos,
    inciertos,
  ];

  if (!cantidades.every(
      (n) => Number.isSafeInteger(n) && n >= 0,
  )) {
    return false;
  }

  const total = cantidades.reduce(
      (suma, cantidad) => suma + cantidad, 0,
  );

  const registroRef = db.collection(
      "notificaciones_reales",
  ).doc(servicioId);

  return db.runTransaction(async (transaction) => {
    const registro = await transaction.get(registroRef);

    if (!registro.exists) return false;

    const datos = registro.data();

    if (datos.estado !== "procesando" ||
        datos.eventoId !== eventoId ||
        datos.cantidadDispositivos !== total) {
      return false;
    }

    let estado = "finalizado";

    if (inciertos > 0) {
      estado = "requiere_revision";
    } else if (fallidos > 0) {
      estado = "finalizado_con_errores";
    } else if (exitosos === 0) {
      estado = "sin_envios";
    }

    transaction.update(registroRef, {
      estado: estado,
      exitosos: exitosos,
      fallidos: fallidos,
      omitidos: omitidos,
      inciertos: inciertos,
      fechaFinalizacion: FieldValue.serverTimestamp(),
    });

    return true;
  });
}

module.exports = {
  reservarEnvio,
  finalizarEnvio,
};
