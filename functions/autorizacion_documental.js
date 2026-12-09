const {HttpsError} = require("firebase-functions/v2/https");

const {
  uidValido,
} = require("./registros_documentales");

const {
  verificarEntorno,
} = require("./reservas_documentales");

const ADMIN_UID = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";

const ACCIONES_DOCUMENTALES = Object.freeze({
  SUBIR: "subir",
  CONSULTAR: "consultar",
  REVISAR: "revisar",
});

/**
 * Comprueba la identidad autenticada por Firebase.
 * @param {Object} autenticacion Contexto autenticado.
 * @return {string} UID autenticado.
 */
function validarIdentidadDocumental(autenticacion) {
  if (!autenticacion ||
      !uidValido(autenticacion.uid)) {
    throw new HttpsError(
        "unauthenticated",
        "Debes iniciar sesion.",
    );
  }

  const proveedor =
    autenticacion.token?.firebase?.sign_in_provider;

  if (typeof proveedor !== "string" ||
      proveedor.length === 0 ||
      proveedor === "anonymous") {
    throw new HttpsError(
        "permission-denied",
        "La cuenta no tiene acceso documental.",
    );
  }

  return autenticacion.uid;
}

/**
 * Valida un aspirante autorizado administrativamente.
 * @param {Object} db Firestore autorizado.
 * @param {string} uid Identificador del aspirante.
 * @return {Promise<Object>} Perfil documental pendiente.
 */
async function obtenerAspiranteDocumental(db, uid) {
  return await db.runTransaction(async (tx) => {
    const [aspirante, cliente, mensajero] = await Promise.all([
      tx.get(db.collection("aspirantes_mensajeros").doc(uid)),
      tx.get(db.collection("clientes").doc(uid)),
      tx.get(db.collection("mensajeros").doc(uid)),
    ]);

    const denegar = () => {
      throw new HttpsError(
          "permission-denied",
          "No existe un aspirante documental autorizado.",
      );
    };

    if (!aspirante.exists || cliente.exists || mensajero.exists) {
      denegar();
    }

    const perfil = aspirante.data();
    const id = perfil.inscripcionId;

    if (perfil.uid !== uid ||
        perfil.estadoCuenta !== "pendiente" ||
        perfil.activo !== false ||
        perfil.disponible !== false ||
        typeof perfil.correo !== "string" ||
        perfil.correo.length === 0 ||
        typeof id !== "string" ||
        !/^[a-f0-9]{64}$/.test(id) ||
        uid !== "asp_" + id ||
        perfil.autorizadoPor !== ADMIN_UID) {
      denegar();
    }

    const inscripcion = await tx.get(
        db.collection("inscripciones_mensajeros").doc(id),
    );

    const registro = inscripcion.data();

    if (!inscripcion.exists ||
        registro.estado !== "aprobada" ||
        registro.aspiranteUid !== uid ||
        registro.correo !== perfil.correo) {
      denegar();
    }

    return {
      ...perfil,
      esAspiranteDocumental: true,
    };
  });
}

/**
 * Comprueba que existe un perfil de mensajero.
 * @param {Object} db Firestore.
 * @param {string} uid Identificador del mensajero.
 * @return {Promise<Object>} Perfil validado.
 */
async function obtenerPerfilDocumental(db, uid) {
  verificarEntorno(db);

  if (!uidValido(uid) || uid === ADMIN_UID) {
    throw new HttpsError(
        "invalid-argument",
        "Identificador de mensajero no valido.",
    );
  }

  const snapshot = await db
      .collection("mensajeros")
      .doc(uid)
      .get();

  if (!snapshot.exists) {
    return await obtenerAspiranteDocumental(db, uid);
  }

  const perfil = snapshot.data();

  if (perfil.rol !== "mensajero" ||
      typeof perfil.activo !== "boolean") {
    throw new HttpsError(
        "permission-denied",
        "El perfil no tiene acceso documental.",
    );
  }

  return perfil;
}

/**
 * Autoriza una operacion documental del servidor.
 * @param {Object} db Firestore.
 * @param {Object} autenticacion Contexto de Firebase.
 * @param {string} mensajeroId Mensajero propietario.
 * @param {string} accion Operacion solicitada.
 * @return {Promise<Object>} Autorizacion.
 */
async function autorizarAccionDocumental(
    db,
    autenticacion,
    mensajeroId,
    accion,
) {
  verificarEntorno(db);

  const uid = validarIdentidadDocumental(
      autenticacion,
  );

  if (!Object.values(ACCIONES_DOCUMENTALES)
      .includes(accion)) {
    throw new HttpsError(
        "invalid-argument",
        "Accion documental no valida.",
    );
  }

  if (!uidValido(mensajeroId) ||
      mensajeroId === ADMIN_UID) {
    throw new HttpsError(
        "invalid-argument",
        "Identificador de mensajero no valido.",
    );
  }

  const esAdministrador = uid === ADMIN_UID;

  if (esAdministrador) {
    if (accion === ACCIONES_DOCUMENTALES.SUBIR) {
      throw new HttpsError(
          "permission-denied",
          "El mensajero debe subir sus documentos.",
      );
    }
  } else {
    if (uid !== mensajeroId ||
        accion === ACCIONES_DOCUMENTALES.REVISAR) {
      throw new HttpsError(
          "permission-denied",
          "No tienes permiso para esta operacion.",
      );
    }
  }

  const perfil = await obtenerPerfilDocumental(
      db,
      mensajeroId,
  );

  if (perfil.esAspiranteDocumental === true &&
      !esAdministrador) {
    const token = autenticacion.token;

    if (token?.firebase?.sign_in_provider !== "password" ||
        token.email_verified !== true ||
        typeof token.email !== "string" ||
        token.email.toLowerCase() !==
          perfil.correo.toLowerCase()) {
      throw new HttpsError(
          "permission-denied",
          "Debes verificar la identidad de tu cuenta.",
      );
    }
  }

  // El acceso documental no concede permiso operativo.
  // Una cuenta inactiva puede renovar sus documentos.

  return {
    autorizado: true,
    actorId: uid,
    mensajeroId: mensajeroId,
    rol: esAdministrador ?
      "administrador" : "mensajero",
    accion: accion,
    mensajeroActivo: perfil.activo,
  };
}

module.exports = {
  ADMIN_UID,
  ACCIONES_DOCUMENTALES,
  validarIdentidadDocumental,
  obtenerPerfilDocumental,
  autorizarAccionDocumental,
};
