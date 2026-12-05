"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {Timestamp} = require("firebase-admin/firestore");

const {
  TIPOS_DOCUMENTOS,
  TAMANO_MAXIMO,
} = require("./documentos_mensajeros");

const {
  ESTADOS_DOCUMENTO,
  versionValida,
  construirRutaPrivada,
} = require("./registros_documentales");

const {
  generacionValida,
} = require("./almacenamiento_documental");

const {
  validarVencimiento,
  estadoVencimiento,
} = require("./vencimientos_mensajeros");

/**
 * Construye un error de inconsistencia documental.
 * @return {HttpsError} Resultado de la operacion.
 */
function errorRegistro() {
  return new HttpsError(
      "data-loss",
      "No fue posible validar el registro documental.",
  );
}

/**
 * Valida y resume una version almacenada.
 * @param {Object} snapshot Parametro snapshot.
 * @param {string} uid Parametro uid.
 * @param {string} tipo Parametro tipo.
 * @param {Date} ahora Parametro ahora.
 * @return {Object} Resultado de la operacion.
 */
function resumirVersion(snapshot, uid, tipo, ahora) {
  const datos = snapshot.data();

  if (!datos ||
      datos.esquemaVersion !== 1 ||
      datos.mensajeroId !== uid ||
      datos.tipo !== tipo ||
      datos.versionId !== snapshot.id ||
      !versionValida(datos.versionId) ||
      datos.estadoAlmacenamiento !== "almacenado" ||
      !Object.values(ESTADOS_DOCUMENTO)
          .includes(datos.estado) ||
      datos.requiereVencimiento !==
          TIPOS_DOCUMENTOS[tipo].vence ||
      !Number.isInteger(datos.tamano) ||
      datos.tamano < 1 ||
      datos.tamano > TAMANO_MAXIMO ||
      !generacionValida(datos.generacionStorage) ||
      typeof datos.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(datos.sha256) ||
      !(datos.fechaAlmacenamiento instanceof Timestamp)) {
    throw errorRegistro();
  }

  if (!["image/jpeg", "image/png", "application/pdf"]
      .includes(datos.formato) ||
      (tipo === "foto_perfil" &&
       datos.formato === "application/pdf")) {
    throw errorRegistro();
  }

  let vencimiento;

  try {
    const ruta = construirRutaPrivada(
        uid,
        tipo,
        datos.versionId,
        datos.formato,
    );

    if (ruta !== datos.rutaPrivada) {
      throw errorRegistro();
    }

    vencimiento = validarVencimiento(
        tipo,
        datos.fechaVencimiento,
    );

    if (vencimiento !== datos.fechaVencimiento) {
      throw errorRegistro();
    }
  } catch (_) {
    throw errorRegistro();
  }

  const motivoRechazo = datos.motivoRechazo;

  if (datos.estado === "rechazado") {
    if (
      typeof motivoRechazo !== "string" ||
      motivoRechazo.length < 5 ||
      motivoRechazo.length > 300 ||
      motivoRechazo !== motivoRechazo.trim() ||
      // eslint-disable-next-line no-control-regex -- Bloqueo C0.
      /[\x00-\x1F\x7F-\x9F]/.test(motivoRechazo)
    ) {
      throw errorRegistro();
    }
  } else if (motivoRechazo !== null) {
    throw errorRegistro();
  }

  const vigencia = estadoVencimiento(
      tipo,
      vencimiento,
      ahora,
  );

  return {
    tipo,
    existe: true,
    versionId: datos.versionId,
    estado: datos.estado,
    motivoRechazo,
    estadoAlmacenamiento: "almacenado",
    formato: datos.formato,
    tamano: datos.tamano,
    requiereVencimiento: datos.requiereVencimiento,
    fechaVencimiento: vencimiento,
    estadoVencimiento: vigencia.estado,
    diasRestantes: vigencia.diasRestantes,
    vigente: vigencia.vigente,
    fechaAlmacenamiento:
        datos.fechaAlmacenamiento.toDate().toISOString(),
  };
}

module.exports = {
  resumirVersion,
};
