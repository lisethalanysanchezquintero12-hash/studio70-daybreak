"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  verificarFuncionesOperativas,
} = require("./entorno_studio70");
const {FieldValue} = require("firebase-admin/firestore");

const {
  validarDatosMensajero,
} = require("./validacion_datos_mensajero");

const {
  consumirLecturaDocumental,
} = require("./limites_lectura_documental");

const {
  generarIndiceCedula,
} = require("./indice_cedula_privado");

const ADMIN_UID = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";

/**
 * Verifica que las operaciones se ejecuten en un entorno autorizado.
 * @param {Object} db Instancia de Firestore.
 */
function verificarEntorno(db) {
  verificarFuncionesOperativas(db);
}

/**
 * Valida la identidad del usuario autenticado.
 * @param {Object} auth Contexto de autenticacion.
 * @return {string} Identificador del usuario autorizado.
 */
function validarIdentidad(auth) {
  if (!auth || !auth.uid) {
    throw new HttpsError(
        "unauthenticated",
        "Debes iniciar sesion.",
    );
  }

  if (
    !auth.token?.firebase?.sign_in_provider ||
    auth.token.firebase.sign_in_provider === "anonymous"
  ) {
    throw new HttpsError(
        "permission-denied",
        "Cuenta no autorizada.",
    );
  }

  return auth.uid;
}

/**
 * Valida el formato del identificador del mensajero.
 * @param {string} uid Identificador del mensajero.
 */
function validarMensajeroId(uid) {
  if (
    typeof uid !== "string" ||
    uid.length < 1 ||
    uid.length > 128 ||
    uid.includes("/") ||
    uid === "." ||
    uid === ".." ||
    uid === ADMIN_UID
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Identificador de mensajero no valido.",
    );
  }
}

/**
 * Guarda los datos privados mediante una operacion autorizada.
 * @param {Object} db Instancia de Firestore.
 * @param {Object} auth Contexto de autenticacion.
 * @param {string} mensajeroId Identificador del mensajero.
 * @param {Object} datos Informacion privada del mensajero.
 * @return {Promise<Object>} Resultado del almacenamiento.
 */
async function guardarDatosPrivados(
    db, auth, mensajeroId, datos,
) {
  verificarEntorno(db);

  const uid = validarIdentidad(auth);

  if (uid !== ADMIN_UID) {
    throw new HttpsError(
        "permission-denied",
        "Solo el administrador puede modificar estos datos.",
    );
  }

  validarMensajeroId(mensajeroId);

  // Limitar intentos administrativos de modificacion.
  await consumirLecturaDocumental(
      db,
      uid,
      "modificacion_datos_privados",
  );

  const datosValidados = validarDatosMensajero(datos);

  const perfilRef = db.collection("mensajeros")
      .doc(mensajeroId);

  const privadoRef = db.collection("datos_privados_mensajeros")
      .doc(mensajeroId);

  return db.runTransaction(async (transaction) => {
    const perfil = await transaction.get(perfilRef);
    const anterior = await transaction.get(privadoRef);

    if (
      !perfil.exists ||
      perfil.data().rol !== "mensajero"
    ) {
      throw new HttpsError(
          "not-found",
          "El mensajero no existe.",
      );
    }

    if (
      perfil.data().servicioActualId != null ||
      perfil.data().disponible === true
    ) {
      throw new HttpsError(
          "failed-precondition",
          "El mensajero debe estar fuera de servicio.",
      );
    }

    // CONTROL TRANSACCIONAL DE CEDULAS UNICAS

    const indices = db.collection(
        "indices_privados_mensajeros",
    );

    const nuevoIndiceRef = indices.doc(
        generarIndiceCedula(datosValidados.numeroCedula),
    );

    const nuevoIndice = await transaction.get(
        nuevoIndiceRef,
    );

    let indiceAnteriorRef = null;
    let cedulaAnterior = null;

    if (anterior.exists) {
      const previo = anterior.data();

      if (
        previo.esquemaVersion !== 1 ||
        previo.mensajeroId !== mensajeroId ||
        typeof previo.numeroCedula !== "string" ||
        !/^[1-9]\d{4,9}$/.test(previo.numeroCedula)
      ) {
        throw new HttpsError(
            "data-loss",
            "Registro privado anterior inconsistente.",
        );
      }

      cedulaAnterior = previo.numeroCedula;

      indiceAnteriorRef = indices.doc(
          generarIndiceCedula(cedulaAnterior),
      );

      const indiceAnterior =
        cedulaAnterior === datosValidados.numeroCedula ?
          nuevoIndice :
          await transaction.get(indiceAnteriorRef);

      if (
        !indiceAnterior.exists ||
        indiceAnterior.data().mensajeroId !== mensajeroId ||
        indiceAnterior.data().esquemaVersion !== 1
      ) {
        throw new HttpsError(
            "data-loss",
            "Indice anterior inconsistente.",
        );
      }
    }

    if (nuevoIndice.exists) {
      const indice = nuevoIndice.data();

      if (
        indice.esquemaVersion !== 1 ||
        typeof indice.mensajeroId !== "string" ||
        indice.mensajeroId.length === 0
      ) {
        throw new HttpsError(
            "data-loss",
            "Indice privado inconsistente.",
        );
      }

      if (indice.mensajeroId !== mensajeroId) {
        throw new HttpsError(
            "already-exists",
            "La cedula ya esta registrada.",
        );
      }

      if (
        !anterior.exists ||
        cedulaAnterior !== datosValidados.numeroCedula
      ) {
        throw new HttpsError(
            "data-loss",
            "Indice privado sin registro correspondiente.",
        );
      }
    }

    if (!nuevoIndice.exists) {
      transaction.create(nuevoIndiceRef, {
        esquemaVersion: 1,
        mensajeroId,
        fechaCreacion: FieldValue.serverTimestamp(),
      });
    }

    if (
      indiceAnteriorRef !== null &&
      cedulaAnterior !== datosValidados.numeroCedula
    ) {
      transaction.delete(indiceAnteriorRef);
    }

    const registro = {
      esquemaVersion: 1,
      mensajeroId,
      ...datosValidados,
      ultimaActualizacion: FieldValue.serverTimestamp(),
      actualizadoPor: uid,
    };

    if (anterior.exists) {
      transaction.update(privadoRef, registro);
    } else {
      transaction.create(privadoRef, {
        ...registro,
        fechaCreacion: FieldValue.serverTimestamp(),
        creadoPor: uid,
      });
    }

    return {
      correcto: true,
      mensajeroId,
    };
  });
}

/**
 * Consulta los datos privados de un mensajero autorizado.
 * @param {Object} db Instancia de Firestore.
 * @param {Object} auth Contexto de autenticacion.
 * @param {string} mensajeroId Identificador del mensajero.
 * @return {Promise<Object>} Resultado de la consulta.
 */
async function consultarDatosPrivados(
    db, auth, mensajeroId,
) {
  verificarEntorno(db);

  const uid = validarIdentidad(auth);

  validarMensajeroId(mensajeroId);

  if (uid !== ADMIN_UID && uid !== mensajeroId) {
    throw new HttpsError(
        "permission-denied",
        "No tienes permiso para consultar estos datos.",
    );
  }

  // AUTORIZACION PREVIA A LA CUOTA

  const perfilAutorizacion = await db
      .collection("mensajeros")
      .doc(mensajeroId)
      .get();

  if (
    !perfilAutorizacion.exists ||
    perfilAutorizacion.data().rol !== "mensajero"
  ) {
    throw new HttpsError(
        "not-found",
        "El mensajero no existe.",
    );
  }

  if (
    uid !== ADMIN_UID &&
    perfilAutorizacion.data().activo !== true
  ) {
    throw new HttpsError(
        "permission-denied",
        "La cuenta no esta activa.",
    );
  }

  // Limitar consultas de datos personales y vehiculares.
  await consumirLecturaDocumental(
      db,
      uid,
      "consulta_datos_privados",
  );

  const perfilRef = db.collection("mensajeros")
      .doc(mensajeroId);

  const privadoRef = db.collection("datos_privados_mensajeros")
      .doc(mensajeroId);

  return db.runTransaction(async (transaction) => {
    const perfil = await transaction.get(perfilRef);
    const documento = await transaction.get(privadoRef);

    if (
      !perfil.exists ||
      perfil.data().rol !== "mensajero"
    ) {
      throw new HttpsError(
          "not-found",
          "El mensajero no existe.",
      );
    }

    if (uid !== ADMIN_UID && perfil.data().activo !== true) {
      throw new HttpsError(
          "permission-denied",
          "La cuenta no esta activa.",
      );
    }

    if (!documento.exists) {
      return {
        correcto: true,
        existe: false,
        mensajeroId,
      };
    }

    const datos = documento.data();

    if (
      datos.esquemaVersion !== 1 ||
      datos.mensajeroId !== mensajeroId ||
      !Number.isInteger(datos.modelo) ||
      !Number.isInteger(datos.cilindraje)
    ) {
      throw new HttpsError(
          "data-loss",
          "Registro privado inconsistente.",
      );
    }

    let validados;

    try {
      validados = validarDatosMensajero({
        numeroCedula: datos.numeroCedula,
        placa: datos.placa,
        marca: datos.marca,
        referencia: datos.referencia,
        modelo: String(datos.modelo),
        cilindraje: String(datos.cilindraje),
      });
    } catch (_) {
      throw new HttpsError(
          "data-loss",
          "Registro privado no valido.",
      );
    }

    // VERIFICACION DE INTEGRIDAD DEL INDICE

    if (datos.numeroCedula !== validados.numeroCedula) {
      throw new HttpsError(
          "data-loss",
          "Identificacion almacenada inconsistente.",
      );
    }

    const indiceRef = db
        .collection("indices_privados_mensajeros")
        .doc(generarIndiceCedula(validados.numeroCedula));

    const indice = await transaction.get(indiceRef);

    if (
      !indice.exists ||
      indice.data().esquemaVersion !== 1 ||
      indice.data().mensajeroId !== mensajeroId
    ) {
      throw new HttpsError(
          "data-loss",
          "Indice privado inconsistente.",
      );
    }

    return {
      correcto: true,
      existe: true,
      mensajeroId,
      datos: validados,
    };
  });
}

module.exports = {
  guardarDatosPrivados,
  consultarDatosPrivados,
};
