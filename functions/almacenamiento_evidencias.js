"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {FieldValue} = require("firebase-admin/firestore");
const motor = require("./evidencias_servicios");
const combos = require("./combos_servicios_v2");
const {verificarEntornoDocumentalOperativo, CONFIGURACION} =
  require("./entorno_studio70");

/**
 * Verifica entorno documental y bucket autorizado.
 * @param {*} db Instancia Firestore.
 * @param {*} bucket Bucket documental.
 * @param {*} app Aplicacion Firebase.
 * @return {Object} Configuracion autorizada.
 */
function verificarEntorno(db, bucket, app) {
  if (app) {
    const autorizado = verificarEntornoDocumentalOperativo(app, db);
    if (!bucket || bucket.name !== autorizado.bucket) {
      throw new HttpsError(
          "failed-precondition",
          "Bucket documental incorrecto.",
      );
    }
    return autorizado;
  }
  // Compatibilidad de mocks antiguos:
  // la ruta sin app se limita estrictamente a DEMO.
  if (!db || (db.projectId && db.projectId !== CONFIGURACION.proyectoLocal) ||
      process.env.GCLOUD_PROJECT !== CONFIGURACION.proyectoLocal ||
      process.env.FUNCTIONS_EMULATOR !== "true" ||
      process.env.FIRESTORE_EMULATOR_HOST !== CONFIGURACION.firestoreLocal ||
      !bucket || bucket.name !== CONFIGURACION.bucketLocal ||
      ![CONFIGURACION.storageLocal, CONFIGURACION.storageLocalHttp].includes(
          process.env.STORAGE_EMULATOR_HOST ||
          process.env.FIREBASE_STORAGE_EMULATOR_HOST)) {
    throw new HttpsError(
        "failed-precondition",
        "Evidencias habilitadas solo en DEMO sin contexto Admin.",
    );
  }
  return {entorno: "local", bucket: CONFIGURACION.bucketLocal};
}

/**
 * Valida los datos de una evidencia.
 * @param {Object} datos Datos recibidos.
 */
function validarEntrada(datos) {
  if (
    !datos ||
    typeof datos !== "object" ||
    Array.isArray(datos) ||
    Object.keys(datos).sort().join(",") !==
      "contenidoBase64,servicioId,tipo"
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Solicitud de evidencia incorrecta.",
    );
  }

  try {
    motor.validarServicioId(datos.servicioId);
    motor.validarTipo(datos.tipo);
    motor.decodificar(datos.contenidoBase64);
  } catch {
    throw new HttpsError(
        "invalid-argument",
        "Datos fotograficos invalidos.",
    );
  }
}

/**
 * Comprueba la asignacion y autorizacion del mensajero.
 * @param {*} perfil Perfil del mensajero.
 * @param {*} solicitud Servicio consultado.
 * @param {string} uid Identificador autenticado.
 */
function verificarMensajero(perfil, solicitud, uid) {
  if (
    !perfil.exists ||
    perfil.data().activo !== true ||
    perfil.data().rol !== "mensajero" ||
    !solicitud.exists ||
    solicitud.data().mensajeroId !== uid
  ) {
    throw new HttpsError(
        "permission-denied",
        "No tienes permiso sobre este servicio.",
    );
  }
}

/**
 * Obtiene las evidencias que deben existir previamente.
 * @param {*} solicitud Servicio consultado.
 * @param {string} tipo Tipo de evidencia.
 * @return {Array} Tipos anteriores requeridos.
 */
function tiposAnteriores(solicitud, tipo) {
  if (solicitud.modalidad === "combo") {
    if (tipo === "recogida") return [];
    const match = /^entrega_([1-9]|10)$/.exec(tipo);
    if (!match) {
      throw new HttpsError("failed-precondition",
          "Tipo de evidencia no compatible con combo.");
    }
    const orden = Number(match[1]);
    return ["recogida", ...Array.from({length: orden - 1},
        (_, i) => "entrega_" + (i + 1))];
  }
  return tipo === "entrega" ? ["recogida"] : [];
}

/**
 * Verifica que la evidencia corresponda a la etapa actual.
 * @param {string} tipo Tipo de evidencia.
 * @param {*} solicitud Servicio consultado.
 * @param {*} db Instancia Firestore.
 */
function verificarEstado(tipo, solicitud, db) {
  const datos = solicitud.data();
  if (datos.modalidad === "combo") {
    try {
      combos.exigirDemo(datos, db);
      combos.validarProgreso(datos);
      combos.validarTipoEvidencia(datos, tipo, db);
      if (tipo === "recogida" &&
          (datos.estado !== "asignado" || datos.entregasCompletadas !== 0 ||
           datos.entregaActual !== 1)) {
        throw new Error("RECOGIDA_COMBO_FUERA_DE_ETAPA");
      }
      return;
    } catch {
      throw new HttpsError("failed-precondition",
          "La evidencia no corresponde a la etapa actual del combo.");
    }
  }
  try {
    motor.validarTransicion(tipo, datos.estado);
  } catch {
    throw new HttpsError("failed-precondition",
        "El estado del servicio no permite esta evidencia.");
  }
}

/**
 * Comprueba las evidencias previas de un servicio.
 * @param {Array} snaps Documentos previos.
 * @param {Array} tipos Tipos requeridos.
 * @param {string} servicioId Identificador del servicio.
 * @param {string} uid Mensajero autorizado.
 * @return {Array} Registros verificados.
 */
function verificarEvidenciasAnteriores(snaps, tipos, servicioId, uid) {
  const registros = [];
  for (let i = 0; i < tipos.length; i++) {
    const snap = snaps[i];
    const tipo = tipos[i];
    if (!snap || !snap.exists || snap.data().estado !== "almacenada") {
      throw new HttpsError("failed-precondition",
          tipo === "recogida" ? "Falta la evidencia de recogida." :
            "Falta una evidencia de una entrega anterior.");
    }
    const registro = snap.data();
    verificarRegistro(registro, servicioId, tipo, uid);
    registros.push(registro);
  }
  return registros;
}

/**
 * Valida integridad y pertenencia de un registro fotografico.
 * @param {Object} registro Registro documental.
 * @param {string} servicioId Servicio asociado.
 * @param {string} tipo Tipo de evidencia.
 * @param {string} uid Mensajero autorizado.
 */
function verificarRegistro(registro, servicioId, tipo, uid) {
  if (
    !registro ||
    registro.version !== 1 ||
    registro.servicioId !== servicioId ||
    registro.tipo !== tipo ||
    registro.mensajeroId !== uid ||
    !["procesando", "almacenada"].includes(
        registro.estado,
    ) ||
    !/^[a-f0-9]{64}$/.test(registro.sha256Original) ||
    !/^[a-f0-9]{64}$/.test(registro.sha256)
  ) {
    throw new HttpsError(
        "data-loss",
        "Registro de evidencia inconsistente.",
    );
  }

  const ruta = motor.rutaPrivada(
      servicioId,
      tipo,
      registro.sha256,
  );

  if (registro.rutaPrivada !== ruta) {
    throw new HttpsError(
        "data-loss",
        "Ruta de evidencia inconsistente.",
    );
  }
}

/**
 * Construye el resumen publico de una evidencia.
 * @param {Object} registro Registro almacenado.
 * @return {Object} Resumen sin contenido fotografico.
 */
function resumen(registro) {
  return {
    exitoso: true,
    servicioId: registro.servicioId,
    tipo: registro.tipo,
    estado: registro.estado,
    sha256: registro.sha256,
    ancho: registro.ancho,
    alto: registro.alto,
    tamano: registro.tamano,
  };
}

/**
 * Guarda una fotografia sin sobrescribir objetos existentes.
 * @param {*} bucket Bucket privado.
 * @param {Object} registro Registro documental.
 * @param {Object} imagen Imagen normalizada.
 */
async function guardarObjeto(bucket, registro, imagen) {
  const archivo = bucket.file(registro.rutaPrivada);

  try {
    await archivo.save(imagen.bytes, {
      resumable: false,
      preconditionOpts: {
        ifGenerationMatch: 0,
      },
      metadata: {
        contentType: "image/jpeg",
        cacheControl: "private, no-store",
      },
    });
  } catch (error) {
    if (Number(error.code) !== 412) {
      throw error;
    }
  }

  const [metadata] = await archivo.getMetadata();

  if (
    !metadata.generation ||
    metadata.contentType !== "image/jpeg" ||
    Number(metadata.size) !== registro.tamano
  ) {
    throw new HttpsError(
        "data-loss",
        "El objeto almacenado no coincide.",
    );
  }

  const version = bucket.file(
      registro.rutaPrivada,
      {generation: String(metadata.generation)},
  );

  const [bytes] = await version.download();

  if (
    bytes.length !== registro.tamano ||
    motor.huella(bytes) !== registro.sha256
  ) {
    throw new HttpsError(
        "data-loss",
        "Integridad fotografica incorrecta.",
    );
  }

  return String(metadata.generation);
}

/**
 * Almacena una evidencia fotografica autorizada.
 * @param {Object} opciones Contexto de almacenamiento.
 */
async function almacenarEvidencia({
  db,
  bucket,
  uid,
  datos,
  app,
}) {
  verificarEntorno(db, bucket, app);

  if (
    typeof uid !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(uid)
  ) {
    throw new HttpsError(
        "unauthenticated",
        "Debes iniciar sesion.",
    );
  }

  validarEntrada(datos);

  const {servicioId, tipo} = datos;

  const servicioRef = db
      .collection("solicitudes")
      .doc(servicioId);

  const perfilRef = db
      .collection("mensajeros")
      .doc(uid);

  const coleccion = db
      .collection("evidencias_servicios")
      .doc(servicioId)
      .collection("fotografias");

  const evidenciaRef = coleccion.doc(tipo);

  const [perfil, servicio] = await Promise.all([
    perfilRef.get(),
    servicioRef.get(),
  ]);

  verificarMensajero(perfil, servicio, uid);

  let imagen;

  try {
    imagen = await motor.prepararImagen(
        datos.contenidoBase64,
    );
  } catch {
    throw new HttpsError(
        "invalid-argument",
        "La fotografia no es valida.",
    );
  }

  const registro = await db.runTransaction(async (tx) => {
    const [p, s, actual] = await Promise.all([
      tx.get(perfilRef), tx.get(servicioRef), tx.get(evidenciaRef),
    ]);
    verificarMensajero(p, s, uid);
    if (actual.exists) {
      const anterior = actual.data();
      verificarRegistro(anterior, servicioId, tipo, uid);
      if (anterior.sha256Original !== imagen.sha256Original ||
          anterior.sha256 !== imagen.sha256) {
        throw new HttpsError("already-exists",
            "Ya existe una fotografia para esta etapa.");
      }
      if (anterior.estado === "procesando") verificarEstado(tipo, s, db);
      return anterior;
    }
    verificarEstado(tipo, s, db);
    const previosTipos = tiposAnteriores(s.data(), tipo);
    const previosRefs = previosTipos.map((t) => coleccion.doc(t));
    const previosSnaps = await Promise.all(
        previosRefs.map((ref) => tx.get(ref)),
    );
    const previos = verificarEvidenciasAnteriores(
        previosSnaps, previosTipos, servicioId, uid);
    try {
      for (const anterior of previos) {
        motor.validarNoReutilizada(imagen, anterior);
      }
    } catch {
      throw new HttpsError("invalid-argument",
          "Debes tomar una fotografia diferente a todas las anteriores.");
    }

    const nuevo = {
      version: 1,
      servicioId,
      tipo,
      mensajeroId: uid,
      estado: "procesando",
      sha256: imagen.sha256,
      sha256Original: imagen.sha256Original,
      ancho: imagen.ancho,
      alto: imagen.alto,
      tamano: imagen.tamano,
      contentType: "image/jpeg",
      rutaPrivada: motor.rutaPrivada(
          servicioId, tipo, imagen.sha256,
      ),
    };

    tx.create(evidenciaRef, {
      ...nuevo,
      fechaCreacion: FieldValue.serverTimestamp(),
    });

    return nuevo;
  });

  if (registro.estado === "almacenada") {
    return resumen(registro);
  }

  const generacion = await guardarObjeto(
      bucket, registro, imagen,
  );

  return db.runTransaction(async (tx) => {
    const [p, s, actual] = await Promise.all([
      tx.get(perfilRef),
      tx.get(servicioRef),
      tx.get(evidenciaRef),
    ]);

    verificarMensajero(p, s, uid);

    if (!actual.exists) {
      throw new HttpsError(
          "data-loss",
          "Registro fotografico no localizado.",
      );
    }

    const guardado = actual.data();

    verificarRegistro(
        guardado, servicioId, tipo, uid,
    );

    if (
      guardado.sha256 !== registro.sha256 ||
      guardado.sha256Original !== registro.sha256Original
    ) {
      throw new HttpsError(
          "aborted",
          "La evidencia cambio durante el almacenamiento.",
      );
    }

    if (guardado.estado === "almacenada") {
      if (guardado.generacion !== generacion) {
        throw new HttpsError(
            "data-loss",
            "Generacion fotografica inconsistente.",
        );
      }
      return resumen(guardado);
    }
    verificarEstado(tipo, s, db);
    const previosTipos = tiposAnteriores(s.data(), tipo);
    const previosRefs = previosTipos.map((t) => coleccion.doc(t));
    const previosSnaps = await Promise.all(
        previosRefs.map((ref) => tx.get(ref)),
    );
    const previos = verificarEvidenciasAnteriores(
        previosSnaps, previosTipos, servicioId, uid);
    try {
      for (const anterior of previos) {
        motor.validarNoReutilizada(guardado, anterior);
      }
    } catch {
      throw new HttpsError("failed-precondition",
          "La fotografia reutiliza una evidencia anterior.");
    }

    tx.update(evidenciaRef, {
      estado: "almacenada",
      generacion,
      fechaAlmacenamiento: FieldValue.serverTimestamp(),
    });

    return resumen({
      ...guardado,
      estado: "almacenada",
    });
  });
}

module.exports = {
  almacenarEvidencia,
};
