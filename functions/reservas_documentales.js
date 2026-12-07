const {HttpsError} = require("firebase-functions/v2/https");
const {FieldValue, FieldPath} = require("firebase-admin/firestore");

const {
  construirRutaPrivada,
} = require("./registros_documentales");

const {
  TAMANO_MAXIMO,
} = require("./documentos_mensajeros");

const {
  generacionValida,
} = require("./almacenamiento_documental");

const {
  leerControlRenovacion,
  exigirControlLibre,
  exigirPropietarioReserva,
  ocuparControl,
  liberarControl,
} = require("./bloqueo_renovacion_documental");

const {
  resumirVersion,
} = require("./validacion_version_documental");

const {
  validarRenovacionDocumental,
} = require("./politica_renovacion_documental");

const {
  verificarFirestoreOperativo,
} = require("./entorno_studio70");

const ESTADOS_ALMACENAMIENTO = Object.freeze({
  RESERVADO: "reservado",
  ALMACENADO: "almacenado",
  FALLIDO: "fallido",
});

/**
 * Restringe las operaciones al entorno autorizado.
 * @param {Object} db Firestore.
 */
function verificarEntorno(db) {
  verificarFirestoreOperativo(db);
}

/**
 * Valida los datos de una reserva documental.
 * @param {Object} registro Registro preliminar.
 */
function validarReserva(registro) {
  if (!registro ||
      registro.esquemaVersion !== 1 ||
      registro.estado !== "pendiente" ||
      registro.revisadoPor !== null ||
      registro.fechaRevision !== null ||
      registro.motivoRechazo !== null ||
      registro.generacionStorage !== undefined ||
      !Number.isInteger(registro.tamano) ||
      registro.tamano < 1 ||
      registro.tamano > TAMANO_MAXIMO ||
      typeof registro.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(registro.sha256)) {
    throw new HttpsError(
        "invalid-argument",
        "Registro preliminar no valido.",
    );
  }

  const ruta = construirRutaPrivada(
      registro.mensajeroId,
      registro.tipo,
      registro.versionId,
      registro.formato,
  );

  if (ruta !== registro.rutaPrivada) {
    throw new HttpsError(
        "invalid-argument",
        "Ruta documental no valida.",
    );
  }
}

/**
 * Obtiene la referencia de una version documental.
 * @param {Object} db Firestore.
 * @param {Object} registro Registro documental.
 * @return {Object} Referencia.
 */
function referenciaVersion(db, registro) {
  verificarEntorno(db);

  const ruta = construirRutaPrivada(
      registro.mensajeroId,
      registro.tipo,
      registro.versionId,
      registro.formato,
  );

  if (ruta !== registro.rutaPrivada) {
    throw new HttpsError(
        "invalid-argument",
        "Ruta documental no valida.",
    );
  }

  return db
      .collection("documentacion_mensajeros")
      .doc(registro.mensajeroId)
      .collection("documentos")
      .doc(registro.tipo)
      .collection("versiones")
      .doc(registro.versionId);
}

/**
 * Reserva una version antes de guardar el archivo.
 * @param {Object} db Firestore.
 * @param {Object} registro Registro preliminar.
 * @return {Promise<Object>} Resultado.
 */
async function reservarVersionDocumental(db, registro) {
  verificarEntorno(db);
  validarReserva(registro);

  const ref = referenciaVersion(db, registro);

  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);

    if (snapshot.exists) {
      throw new HttpsError(
          "already-exists",
          "La version documental ya fue reservada.",
      );
    }

    const control = await leerControlRenovacion(
        tx,
        db,
        registro,
    );

    exigirControlLibre(control);

    const consulta = await tx.get(
        ref.parent
            .where("estadoAlmacenamiento", "==", "almacenado")
            .orderBy("fechaAlmacenamiento", "desc")
            .orderBy(FieldPath.documentId(), "desc")
            .limit(1),
    );

    const ahora = new Date();

    const anterior = consulta.empty ?
      null :
      resumirVersion(
          consulta.docs[0],
          registro.mensajeroId,
          registro.tipo,
          ahora,
      );

    validarRenovacionDocumental(
        registro.tipo,
        anterior,
        registro.fechaVencimiento,
        ahora,
    );

    ocuparControl(tx, control, registro);

    tx.create(ref, {
      esquemaVersion: registro.esquemaVersion,
      mensajeroId: registro.mensajeroId,
      tipo: registro.tipo,
      versionId: registro.versionId,
      formato: registro.formato,
      tamano: registro.tamano,
      sha256: registro.sha256,
      rutaPrivada: registro.rutaPrivada,
      fechaVencimiento: registro.fechaVencimiento,
      requiereVencimiento: registro.requiereVencimiento,
      estado: "pendiente",
      revisadoPor: null,
      fechaRevision: null,
      motivoRechazo: null,
      estadoAlmacenamiento: ESTADOS_ALMACENAMIENTO.RESERVADO,
      generacionStorage: null,
      fechaReserva: FieldValue.serverTimestamp(),
      fechaAlmacenamiento: null,
      fechaFallo: null,
    });
  });

  return {
    versionId: registro.versionId,
    estadoAlmacenamiento: ESTADOS_ALMACENAMIENTO.RESERVADO,
  };
}

/**
 * Comprueba que el registro corresponde a la reserva.
 * @param {Object} datos Datos almacenados.
 * @param {Object} registro Registro del servidor.
 */
function verificarCoincidencia(datos, registro) {
  const campos = [
    "esquemaVersion",
    "mensajeroId",
    "tipo",
    "versionId",
    "formato",
    "tamano",
    "sha256",
    "rutaPrivada",
    "fechaVencimiento",
    "requiereVencimiento",
  ];

  for (const campo of campos) {
    if (datos[campo] !== registro[campo]) {
      throw new HttpsError(
          "data-loss",
          "El registro no coincide con la reserva.",
      );
    }
  }
}

/**
 * Confirma una version almacenada y verificada.
 * @param {Object} db Firestore.
 * @param {Object} registro Registro almacenado.
 * @return {Promise<Object>} Resultado.
 */
async function confirmarVersionDocumental(db, registro) {
  verificarEntorno(db);

  if (!registro ||
      !generacionValida(registro.generacionStorage)) {
    throw new HttpsError(
        "invalid-argument",
        "Generacion de almacenamiento no valida.",
    );
  }

  const ref = referenciaVersion(db, registro);

  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);

    if (!snapshot.exists) {
      throw new HttpsError(
          "not-found",
          "La reserva documental no existe.",
      );
    }

    const datos = snapshot.data();

    verificarCoincidencia(datos, registro);

    if (datos.estadoAlmacenamiento ===
        ESTADOS_ALMACENAMIENTO.ALMACENADO &&
        datos.generacionStorage ===
        registro.generacionStorage) {
      return;
    }

    if (datos.estadoAlmacenamiento !==
        ESTADOS_ALMACENAMIENTO.RESERVADO ||
        datos.estado !== "pendiente") {
      throw new HttpsError(
          "failed-precondition",
          "La reserva no puede ser confirmada.",
      );
    }

    const control = await leerControlRenovacion(
        tx,
        db,
        registro,
    );

    exigirPropietarioReserva(control, registro);
    liberarControl(tx, control, registro);

    tx.update(ref, {
      estadoAlmacenamiento: ESTADOS_ALMACENAMIENTO.ALMACENADO,
      generacionStorage: registro.generacionStorage,
      fechaAlmacenamiento: FieldValue.serverTimestamp(),
    });
  });

  return {
    versionId: registro.versionId,
    estadoAlmacenamiento: ESTADOS_ALMACENAMIENTO.ALMACENADO,
  };
}

/**
 * Marca una reserva como fallida sin reutilizar su ruta.
 * @param {Object} db Firestore.
 * @param {Object} registro Registro preliminar.
 * @return {Promise<Object>} Resultado.
 */
async function marcarReservaFallida(db, registro) {
  verificarEntorno(db);

  const ref = referenciaVersion(db, registro);

  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);

    if (!snapshot.exists) {
      throw new HttpsError(
          "not-found",
          "La reserva documental no existe.",
      );
    }

    const datos = snapshot.data();

    verificarCoincidencia(datos, registro);

    if (datos.estadoAlmacenamiento ===
        ESTADOS_ALMACENAMIENTO.FALLIDO) {
      return;
    }

    if (datos.estadoAlmacenamiento !==
        ESTADOS_ALMACENAMIENTO.RESERVADO) {
      throw new HttpsError(
          "failed-precondition",
          "La reserva no puede marcarse como fallida.",
      );
    }

    const control = await leerControlRenovacion(
        tx,
        db,
        registro,
    );

    exigirPropietarioReserva(control, registro);
    liberarControl(tx, control, registro);

    tx.update(ref, {
      estadoAlmacenamiento: ESTADOS_ALMACENAMIENTO.FALLIDO,
      fechaFallo: FieldValue.serverTimestamp(),
    });
  });

  return {
    versionId: registro.versionId,
    estadoAlmacenamiento: ESTADOS_ALMACENAMIENTO.FALLIDO,
  };
}

module.exports = {
  ESTADOS_ALMACENAMIENTO,
  verificarEntorno,
  validarReserva,
  referenciaVersion,
  reservarVersionDocumental,
  confirmarVersionDocumental,
  marcarReservaFallida,
};
