const {
  fidValido,
  tokenSimuladoValido,
} = require("./identificadores_fcm");

const {Timestamp} = require("firebase-admin/firestore");
const {tieneCapacidad} = require("./capacidad_mensajeros");

/**
 * Determina si un mensajero puede recibir nuevos servicios.
 * @param {Object} mensajero Datos del mensajero.
 * @param {Object} ubicacion Datos de ubicacion.
 * @param {number} ahora Tiempo actual en milisegundos.
 * @param {number} vigenciaSegundos Vigencia maxima del GPS.
 * @return {boolean} Resultado de la validacion.
 */
function mensajeroElegible(
    mensajero,
    ubicacion,
    ahora,
    vigenciaSegundos,
) {
  if (!mensajero || !ubicacion) return false;

  if (mensajero.activo !== true ||
      mensajero.rol !== "mensajero" ||
      mensajero.disponible !== true ||
      !tieneCapacidad(mensajero)) {
    return false;
  }

  const ultimaActualizacion = ubicacion.ultimaActualizacion;

  if (!(ultimaActualizacion instanceof Timestamp)) {
    return false;
  }

  const antiguedad = ahora - ultimaActualizacion.toMillis();

  return antiguedad >= 0 &&
    antiguedad <= vigenciaSegundos * 1000;
}

/**
 * Valida un dispositivo registrado.
 * @param {Object} dispositivo Datos del dispositivo.
 * @param {string} uid Identificador del mensajero.
 * @param {string} modo Tipo de identificador.
 * @return {boolean} Resultado de la validacion.
 */
function dispositivoElegible(dispositivo, uid, modo = "simulado") {
  if (!dispositivo ||
      dispositivo.activo !== true ||
      dispositivo.mensajeroId !== uid ||
      dispositivo.plataforma !== "android") {
    return false;
  }

  if (modo === "simulado") {
    return tokenSimuladoValido(dispositivo.token) &&
      (dispositivo.tipoIdentificador === "simulado" ||
        dispositivo.tipoIdentificador === undefined) &&
      dispositivo.proyectoFcm == null;
  }

  if (modo === "fid_produccion") {
    return fidValido(dispositivo.token) &&
      dispositivo.tipoIdentificador === "fid" &&
      dispositivo.proyectoFcm === "studio-70-d91e3";
  }

  if (modo === "fid") {
    return fidValido(dispositivo.token) &&
      dispositivo.tipoIdentificador === "fid" &&
      dispositivo.proyectoFcm === "studio-70-fcm-pruebas";
  }

  return false;
}

/**
 * Selecciona dispositivos elegibles desde Firestore.
 * @param {Object} db Instancia de Firestore.
 * @param {number} vigenciaSegundos Vigencia maxima del GPS.
 * @param {string} modo Tipo de identificador.
 * @return {Promise<Array>} Dispositivos seleccionados.
 */
async function seleccionarDestinatarios(
    db,
    vigenciaSegundos,
    modo = "simulado",
) {
  const destinatarios = [];
  const tokensSeleccionados = new Set();

  const mensajeros = await db.collection("mensajeros")
      .where("activo", "==", true)
      .where("disponible", "==", true)
      .where("rol", "==", "mensajero")
      .get();

  for (const documento of mensajeros.docs) {
    const uid = documento.id;
    const mensajero = documento.data();

    const ubicacion = await db.collection("ubicaciones_mensajeros")
        .doc(uid)
        .get();

    if (!ubicacion.exists ||
        !mensajeroElegible(
            mensajero,
            ubicacion.data(),
            Date.now(),
            vigenciaSegundos,
        )) {
      continue;
    }

    const dispositivos = await db.collection("dispositivos_mensajeros")
        .where("mensajeroId", "==", uid)
        .where("activo", "==", true)
        .get();

    for (const registro of dispositivos.docs) {
      const dispositivo = registro.data();

      if (!dispositivoElegible(dispositivo, uid, modo)) {
        continue;
      }

      if (tokensSeleccionados.has(dispositivo.token)) {
        continue;
      }

      tokensSeleccionados.add(dispositivo.token);

      destinatarios.push({
        mensajeroId: uid,
        dispositivoId: registro.id,
        token: dispositivo.token,
      });
    }
  }

  return destinatarios;
}

module.exports = {
  seleccionarDestinatarios,
  mensajeroElegible,
  dispositivoElegible,
};
