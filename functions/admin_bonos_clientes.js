"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {getApp} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {
  getFirestore,
  FieldValue,
  FieldPath,
} = require("firebase-admin/firestore");

const {BONO_BIENVENIDA} = require("./billetera_clientes");

const ADMIN = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";

/**
 * @param {*} codigo Codigo del error.
 * @param {string} mensaje Mensaje del error.
 * @return {void} No retorna.
 */
function error(codigo, mensaje) {
  throw new HttpsError(codigo, mensaje);
}

/**
 * @param {*} request Solicitud administrativa.
 * @return {Promise<Object>} Instancia autorizada de Firestore.
 */
async function autorizar(request) {
  if (
    process.env.GCLOUD_PROJECT !== "demo-studio70-mejoras" ||
    process.env.FUNCTIONS_EMULATOR !== "true" ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:15001"
  ) {
    error("failed-precondition", "Operacion exclusivamente local.");
  }

  if (!request.auth) {
    error("unauthenticated", "Inicia sesion.");
  }

  if (
    request.auth.uid !== ADMIN ||
    request.auth.token.firebase?.sign_in_provider !== "password"
  ) {
    error("permission-denied", "Acceso administrativo requerido.");
  }

  const usuario = await getAuth(getApp()).getUser(ADMIN);

  if (
    usuario.disabled ||
    usuario.email !== request.auth.token.email ||
    !usuario.providerData.some((p) => p.providerId === "password")
  ) {
    error("permission-denied", "Identidad no autorizada.");
  }

  return getFirestore(getApp());
}

/**
 * @param {*} request Solicitud recibida.
 * @param {Array<string>} campos Campos permitidos.
 * @return {Object} Datos validados.
 */
function datosExactos(request, campos) {
  const datos = request.data;

  if (
    !datos ||
    typeof datos !== "object" ||
    Array.isArray(datos) ||
    Object.keys(datos).length !== campos.length ||
    !campos.every((c) => Object.hasOwn(datos, c))
  ) {
    error("invalid-argument", "Parametros invalidos.");
  }

  return datos;
}

/**
 * @param {*} db Instancia de Firestore.
 * @return {*} Referencia de configuracion de bonos.
 */
function referencia(db) {
  return db.collection("configuracion_billetera_clientes")
      .doc("bienvenida_v1");
}

/**
 * @param {*} doc Documento de configuracion.
 * @return {Object} Resumen de la configuracion.
 */
function resumir(doc) {
  if (!doc.exists) {
    return {
      activo: false,
      monto: BONO_BIENVENIDA,
      presupuesto: 0,
      totalAsignado: 0,
      presupuestoDisponible: 0,
      bonosAsignados: 0,
      bonosDisponibles: 0,
    };
  }

  const d = doc.data();

  if (
    typeof d.activo !== "boolean" ||
    d.monto !== BONO_BIENVENIDA ||
    !Number.isSafeInteger(d.presupuesto) ||
    !Number.isSafeInteger(d.totalAsignado) ||
    d.presupuesto < 0 ||
    d.totalAsignado < 0 ||
    d.totalAsignado > d.presupuesto ||
    d.totalAsignado % BONO_BIENVENIDA !== 0
  ) {
    error("failed-precondition", "Configuracion inconsistente.");
  }

  const disponible = d.presupuesto - d.totalAsignado;

  return {
    activo: d.activo,
    monto: BONO_BIENVENIDA,
    presupuesto: d.presupuesto,
    totalAsignado: d.totalAsignado,
    presupuestoDisponible: disponible,
    bonosAsignados: d.totalAsignado / BONO_BIENVENIDA,
    bonosDisponibles: Math.floor(disponible / BONO_BIENVENIDA),
  };
}

/**
 * @param {*} request Solicitud de consulta.
 * @return {Promise<Object>} Configuracion consultada.
 */
async function consultar(request) {
  const db = await autorizar(request);

  datosExactos(request, []);

  return {
    exitoso: true,
    configuracion: resumir(await referencia(db).get()),
  };
}

/**
 * @param {*} request Solicitud de actualizacion.
 * @return {Promise<Object>} Resultado de actualizacion.
 */
async function actualizar(request) {
  const db = await autorizar(request);

  const d = datosExactos(request, [
    "activo",
    "presupuesto",
    "presupuestoAnterior",
    "activoAnterior",
  ]);

  if (
    typeof d.activo !== "boolean" ||
    typeof d.activoAnterior !== "boolean" ||
    !Number.isSafeInteger(d.presupuesto) ||
    !Number.isSafeInteger(d.presupuestoAnterior) ||
    d.presupuesto < 0 ||
    d.presupuesto > 1000000000 ||
    d.presupuestoAnterior < 0
  ) {
    error("invalid-argument", "Presupuesto invalido.");
  }

  return db.runTransaction(async (tx) => {
    const ref = referencia(db);
    const doc = await tx.get(ref);
    const actual = resumir(doc);

    if (
      actual.presupuesto !== d.presupuestoAnterior ||
      actual.activo !== d.activoAnterior
    ) {
      error("aborted", "Configuracion modificada. Actualiza la consulta.");
    }

    if (d.presupuesto < actual.totalAsignado) {
      error("failed-precondition", "Presupuesto inferior al asignado.");
    }

    if (
      actual.activo === d.activo &&
      actual.presupuesto === d.presupuesto &&
      doc.exists
    ) {
      return {
        exitoso: true,
        modificada: false,
        configuracion: actual,
      };
    }

    const auditoria = db.collection("auditoria_bonos_clientes").doc();

    const cambios = {
      activo: d.activo,
      monto: BONO_BIENVENIDA,
      presupuesto: d.presupuesto,
      totalAsignado: actual.totalAsignado,
      actualizadoPor: ADMIN,
      ultimaActualizacion: FieldValue.serverTimestamp(),
    };

    tx.set(ref, cambios, {merge: true});

    tx.create(auditoria, {
      adminId: ADMIN,
      campana: "bienvenida_v1",
      anterior: actual,
      nuevo: {
        activo: d.activo,
        presupuesto: d.presupuesto,
        totalAsignado: actual.totalAsignado,
      },
      fecha: FieldValue.serverTimestamp(),
    });

    const disponible = d.presupuesto - actual.totalAsignado;

    return {
      exitoso: true,
      modificada: true,
      configuracion: {
        activo: d.activo,
        monto: BONO_BIENVENIDA,
        presupuesto: d.presupuesto,
        totalAsignado: actual.totalAsignado,
        presupuestoDisponible: disponible,
        bonosAsignados: actual.bonosAsignados,
        bonosDisponibles: Math.floor(disponible / BONO_BIENVENIDA),
      },
    };
  });
}

/**
 * @param {*} request Solicitud de consulta.
 * @return {Promise<Object>} Bonos asignados consultados.
 */
async function consultarAsignados(request) {
  const db = await autorizar(request);
  const {cursor} = datosExactos(request, ["cursor"]);

  if (
    cursor !== null &&
    (
      typeof cursor !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(cursor)
    )
  ) {
    error("invalid-argument", "Cursor invalido.");
  }

  let consulta = db.collection("bonos_bienvenida_clientes")
      .where("campana", "==", "bienvenida_v1")
      .orderBy(FieldPath.documentId())
      .limit(51);

  if (cursor !== null) {
    consulta = consulta.startAfter(cursor);
  }

  const resultado = await consulta.get();
  const docs = resultado.docs.slice(0, 50);

  const bonos = docs.map((doc) => {
    const d = doc.data();

    if (
      d.clienteId !== doc.id ||
      d.monto !== BONO_BIENVENIDA
    ) {
      error("failed-precondition", "Registro promocional inconsistente.");
    }

    return {
      clienteId: doc.id,
      monto: d.monto,
      fecha: d.fechaCreacion?.toMillis?.() || null,
    };
  });

  return {
    exitoso: true,
    bonos,
    siguienteCursor: resultado.size > 50 ?
      docs[docs.length - 1].id : null,
  };
}

module.exports = {
  consultar,
  actualizar,
  consultarAsignados,
};
