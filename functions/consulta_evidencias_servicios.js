"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const motor = require("./evidencias_servicios");
const combos = require("./combos_servicios_v2");
const ADMIN_UID = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";
const {verificarEntornoDocumentalOperativo} = require("./entorno_studio70");

/**
 * Verifica el entorno y el bucket documental.
 * @param {*} app Aplicacion Firebase.
 * @param {*} db Instancia Firestore.
 * @param {*} bucket Bucket autorizado.
 * @return {Object} Entorno autorizado.
 */
function verificarEntorno(app, db, bucket) {
  const autorizado = verificarEntornoDocumentalOperativo(app, db);
  if (!bucket || bucket.name !== autorizado.bucket) {
    throw new HttpsError("failed-precondition", "Bucket incorrecto.");
  }
  return autorizado;
}

/**
 * Valida los datos de consulta de evidencia.
 * @param {Object} datos Datos recibidos.
 */
function validarEntrada(datos) {
  if (
    !datos ||
    typeof datos !== "object" ||
    Array.isArray(datos) ||
    Object.keys(datos).sort().join(",") !==
      "servicioId,tipo"
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Solicitud incorrecta.",
    );
  }

  try {
    motor.validarServicioId(datos.servicioId);
    motor.validarTipo(datos.tipo);
  } catch {
    throw new HttpsError(
        "invalid-argument",
        "Servicio o tipo de fotografia incorrecto.",
    );
  }
}

/**
 * Verifica la identidad y vigencia de autenticacion.
 * @param {*} auth Servicio Firebase Auth.
 * @param {*} request Solicitud autenticada.
 */
async function verificarIdentidad(auth, request) {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError(
        "unauthenticated",
        "Debes iniciar sesion.",
    );
  }

  const uid = request.auth.uid;
  const token = request.auth.token;

  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(uid) ||
    !token ||
    !["password", "google.com", "anonymous"].includes(
        token.firebase?.sign_in_provider,
    )
  ) {
    throw new HttpsError(
        "permission-denied",
        "Sesion no autorizada.",
    );
  }

  let usuario;

  try {
    usuario = await auth.getUser(uid);
  } catch {
    throw new HttpsError(
        "permission-denied",
        "Cuenta no disponible.",
    );
  }

  if (usuario.disabled) {
    throw new HttpsError(
        "permission-denied",
        "Cuenta suspendida.",
    );
  }

  const autenticacion = Number(token.auth_time);
  const revocacion = Date.parse(
      usuario.tokensValidAfterTime,
  );

  if (
    !Number.isFinite(autenticacion) ||
    !Number.isFinite(revocacion) ||
    autenticacion * 1000 < revocacion
  ) {
    throw new HttpsError(
        "unauthenticated",
        "Debes renovar tu sesion.",
    );
  }

  return {
    uid,
    proveedor: token.firebase.sign_in_provider,
  };
}

/**
 * Obtiene evidencia tras verificar permisos del servicio.
 * @param {Object} opciones Parametros de consulta.
 */
async function obtenerRegistro({
  db,
  identidad,
  servicioId,
  tipo,
}) {
  const {uid, proveedor} = identidad;

  const servicioRef = db
      .collection("solicitudes")
      .doc(servicioId);

  const perfilRef = db
      .collection("mensajeros")
      .doc(uid);

  const evidenciaRef = db
      .collection("evidencias_servicios")
      .doc(servicioId)
      .collection("fotografias")
      .doc(tipo);

  return db.runTransaction(async (tx) => {
    const servicio = await tx.get(servicioRef);

    if (!servicio.exists) {
      throw new HttpsError(
          "permission-denied",
          "Servicio no disponible.",
      );
    }

    const solicitud = servicio.data();
    try {
      if (solicitud.modalidad === "combo") {
        combos.exigirDemo(solicitud, db);
        combos.validarProgreso(solicitud);
        const permitida = tipo === "recogida" ||
          (combos.esNumerada(tipo) &&
           Number(tipo.slice("entrega_".length)) <= solicitud.cantidadEntregas);
        if (!permitida) throw new Error("TIPO_COMBO_INVALIDO");
      } else {
        combos.validarTipoEvidencia(solicitud, tipo, db);
      }
    } catch {
      throw new HttpsError("invalid-argument",
          "Tipo de evidencia no compatible con este servicio.");
    }

    const administrador =
      uid === ADMIN_UID &&
      proveedor === "password";

    const propietario =
      uid !== ADMIN_UID &&
      solicitud.usuarioId === uid;

    let mensajero = false;

    if (
      !administrador &&
      !propietario &&
      proveedor === "password" &&
      solicitud.mensajeroId === uid
    ) {
      const perfil = await tx.get(perfilRef);

      mensajero =
        perfil.exists &&
        perfil.data().activo === true &&
        perfil.data().rol === "mensajero";
    }

    if (!administrador && !propietario && !mensajero) {
      throw new HttpsError(
          "permission-denied",
          "Servicio no disponible.",
      );
    }

    const evidencia = await tx.get(evidenciaRef);

    if (!evidencia.exists) {
      return null;
    }

    const r = evidencia.data();

    if (r.estado === "procesando") {
      return null;
    }

    if (
      r.version !== 1 ||
      r.servicioId !== servicioId ||
      r.tipo !== tipo ||
      r.mensajeroId !== solicitud.mensajeroId ||
      r.estado !== "almacenada" ||
      r.contentType !== "image/jpeg" ||
      typeof r.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(r.sha256) ||
      typeof r.generacion !== "string" ||
      !/^[0-9]+$/.test(r.generacion) ||
      !Number.isSafeInteger(r.tamano) ||
      r.tamano <= 0 ||
      r.tamano > motor.MAX_RESULTADO ||
      typeof r.fechaAlmacenamiento?.toMillis !==
        "function"
    ) {
      throw new HttpsError(
          "data-loss",
          "Evidencia fotografica inconsistente.",
      );
    }

    if (
      r.rutaPrivada !== motor.rutaPrivada(
          servicioId,
          tipo,
          r.sha256,
      )
    ) {
      throw new HttpsError(
          "data-loss",
          "Ruta fotografica inconsistente.",
      );
    }

    return r;
  });
}

/**
 * Consulta una fotografia autorizada del servicio.
 * @param {Object} opciones Contexto de consulta.
 */
async function consultarEvidencia({
  app,
  db,
  auth,
  bucket,
  request,
}) {
  verificarEntorno(app, db, bucket);

  const identidad = await verificarIdentidad(
      auth,
      request,
  );

  validarEntrada(request.data);

  const {servicioId, tipo} = request.data;

  const parametros = {
    db,
    identidad,
    servicioId,
    tipo,
  };

  const registro = await obtenerRegistro(parametros);

  if (!registro) {
    return {
      exitoso: true,
      servicioId,
      tipo,
      disponible: false,
    };
  }

  const archivo = bucket.file(
      registro.rutaPrivada,
      {generation: registro.generacion},
  );

  let bytes;

  try {
    const [metadata] = await archivo.getMetadata();

    if (
      Number(metadata.size) !== registro.tamano ||
      metadata.contentType !== "image/jpeg" ||
      String(metadata.generation) !==
        registro.generacion ||
      metadata.metadata?.firebaseStorageDownloadTokens
    ) {
      throw new Error("METADATA_INVALIDA");
    }

    [bytes] = await archivo.download();
  } catch {
    throw new HttpsError(
        "data-loss",
        "Fotografia no disponible o inconsistente.",
    );
  }

  if (
    bytes.length !== registro.tamano ||
    bytes.length > motor.MAX_RESULTADO ||
    motor.huella(bytes) !== registro.sha256
  ) {
    throw new HttpsError(
        "data-loss",
        "Integridad fotografica incorrecta.",
    );
  }

  // Segunda comprobacion de identidad y autorizacion
  // antes de entregar los bytes al solicitante.
  const identidadActual = await verificarIdentidad(
      auth,
      request,
  );

  const actual = await obtenerRegistro({
    ...parametros,
    identidad: identidadActual,
  });

  if (
    !actual ||
    actual.sha256 !== registro.sha256 ||
    actual.generacion !== registro.generacion ||
    actual.rutaPrivada !== registro.rutaPrivada
  ) {
    throw new HttpsError(
        "aborted",
        "La evidencia cambio durante la consulta.",
    );
  }

  return {
    exitoso: true,
    servicioId,
    tipo,
    disponible: true,
    contentType: "image/jpeg",
    contenidoBase64: bytes.toString("base64"),
    sha256: registro.sha256,
    tamano: registro.tamano,
    fecha: registro.fechaAlmacenamiento.toMillis(),
  };
}

module.exports = {
  consultarEvidencia,
};
