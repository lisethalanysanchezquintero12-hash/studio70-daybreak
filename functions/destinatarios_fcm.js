const {createHash} = require("node:crypto");

const {
  mensajeroElegible,
  dispositivoElegible,
} = require("./notificaciones");

const {fidValido} = require("./identificadores_fcm");
const {envioRealHabilitado} = require("./envio_fcm");

/**
 * Comprueba si un dispositivo esta autorizado para pruebas.
 * @param {string} fid Identificador del dispositivo.
 * @return {boolean} Resultado de la validacion.
 */
function dispositivoAutorizado(fid) {
  if (!fidValido(fid)) return false;

  const autorizado = process.env.STUDIO70_FCM_FID_HASH;

  if (!autorizado ||
      !/^[a-f0-9]{64}$/.test(autorizado)) {
    return false;
  }

  const hash = createHash("sha256")
      .update(fid)
      .digest("hex");

  return hash === autorizado;
}

/**
 * Revalida un destinatario antes de enviar una notificacion.
 * @param {Object} db Base de datos operativa.
 * @param {string} servicioId Identificador del servicio.
 * @param {Object} destinatario Dispositivo seleccionado.
 * @param {number} vigenciaSegundos Vigencia maxima del GPS.
 * @return {Promise<boolean>} Resultado de la validacion.
 */
async function revalidarDestinatario(
    db,
    servicioId,
    destinatario,
    vigenciaSegundos = 90,
) {
  if (!envioRealHabilitado(db)) return false;

  if (typeof servicioId !== "string" ||
      !/^[A-Za-z0-9]{20}$/.test(servicioId)) {
    return false;
  }

  if (!destinatario ||
      !dispositivoAutorizado(destinatario.token)) {
    return false;
  }

  const uid = destinatario.mensajeroId;
  const dispositivoId = destinatario.dispositivoId;

  if (typeof uid !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
    return false;
  }

  const hash = createHash("sha256")
      .update(destinatario.token)
      .digest("hex");

  if (dispositivoId !== hash) return false;

  const referencias = [
    db.collection("mensajeros").doc(uid),
    db.collection("ubicaciones_mensajeros").doc(uid),
    db.collection("dispositivos_mensajeros").doc(dispositivoId),
    db.collection("servicios_disponibles").doc(servicioId),
    db.collection("solicitudes").doc(servicioId),
  ];

  const [
    mensajero,
    ubicacion,
    dispositivo,
    servicio,
    solicitud,
  ] = await db.getAll(...referencias);

  if (!mensajero.exists ||
      !ubicacion.exists ||
      !dispositivo.exists ||
      !servicio.exists ||
      !solicitud.exists) {
    return false;
  }

  if (servicio.data().estado !== "disponible" ||
      solicitud.data().estado !== "pendiente" ||
      solicitud.data().mensajeroId != null) {
    return false;
  }

  if (!mensajeroElegible(
      mensajero.data(),
      ubicacion.data(),
      Date.now(),
      vigenciaSegundos,
  )) {
    return false;
  }

  const datosDispositivo = dispositivo.data();

  return dispositivoElegible(
      datosDispositivo,
      uid,
      "fid",
  ) &&
    datosDispositivo.token === destinatario.token &&
    dispositivoAutorizado(datosDispositivo.token);
}

module.exports = {
  dispositivoAutorizado,
  revalidarDestinatario,
};
