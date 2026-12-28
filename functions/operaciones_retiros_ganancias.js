"use strict";

// STUDIO70_OPERACIONES_RETIROS_LOCAL_V1

const {HttpsError} = require("firebase-functions/v2/https");
const {getApp} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {
  getFirestore,
  FieldValue,
  FieldPath,
} = require("firebase-admin/firestore");

const motor = require("./retiros_ganancias");

const ADMIN_UID = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";
const PROYECTO = "demo-studio70-mejoras";
const COLECCION = "retiros_ganancias_mensajeros";

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {string} codigo Codigo del error HTTPS.
 * @param {string} mensaje Mensaje del error.
 * @return {void} Lanza un error HTTPS.
 */
function error(codigo, mensaje) {
  throw new HttpsError(codigo, mensaje);
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @return {void} Verifica el entorno DEMO autorizado.
 */
function entorno() {
  if (
    getApp().options.projectId !== PROYECTO ||
    process.env.GCLOUD_PROJECT !== PROYECTO ||
    process.env.FUNCTIONS_EMULATOR !== "true" ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:15001" ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:15000"
  ) {
    error("failed-precondition", "Retiros no habilitados.");
  }
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {*} request Solicitud recibida.
 * @param {Array<string>} permitidos Campos autorizados.
 * @return {Object} Datos validados.
 */
function datos(request, permitidos) {
  const d = request.data;
  if (!d || typeof d !== "object" || Array.isArray(d)) {
    error("invalid-argument", "Solicitud invalida.");
  }

  if (Object.keys(d).some((k) => !permitidos.includes(k))) {
    error("invalid-argument", "Campos no permitidos.");
  }

  return d;
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {string} id Identificador recibido.
 * @return {string} Identificador validado.
 */
function idValido(id) {
  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9_-]{20,80}$/.test(id)
  ) {
    error("invalid-argument", "Identificador invalido.");
  }
  return id;
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {Function} fn Operacion del motor financiero.
 * @return {*} Resultado de la operacion.
 */
function ejecutarMotor(fn) {
  try {
    return fn();
  } catch (_) {
    error("failed-precondition", "Operacion financiera invalida.");
  }
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {*} request Solicitud autenticada.
 * @param {boolean} [admin=false] Requiere identidad administrativa.
 * @return {Promise<string>} UID autorizado.
 */
async function identidad(request, admin = false) {
  entorno();

  const uid = request.auth?.uid;

  if (!uid) {
    error("unauthenticated", "Inicie sesion.");
  }

  if (
    request.auth.token?.firebase?.sign_in_provider !== "password"
  ) {
    error("permission-denied", "Acceso no autorizado.");
  }

  if (admin && uid !== ADMIN_UID) {
    error("permission-denied", "Acceso administrativo requerido.");
  }

  if (!admin && uid === ADMIN_UID) {
    error("permission-denied", "Cuenta no autorizada.");
  }

  const usuario = await getAuth().getUser(uid);

  if (
    usuario.disabled ||
    !usuario.providerData.some((p) => p.providerId === "password")
  ) {
    error("permission-denied", "Cuenta no autorizada.");
  }

  return uid;
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {*} snapshot Documento del perfil.
 * @param {string} uid UID esperado.
 * @return {void} Verifica el perfil del mensajero.
 */
function perfilValido(snapshot, uid) {
  const p = snapshot.data();

  if (
    !snapshot.exists ||
    p.uid !== uid ||
    p.rol !== "mensajero" ||
    p.activo !== true
  ) {
    error("permission-denied", "Mensajero no autorizado.");
  }
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {*} snapshot Documento de ganancias.
 * @param {string} uid UID del titular.
 * @return {Object} Saldo y reservas validados.
 */
function gananciasValidas(snapshot, uid) {
  if (!snapshot.exists) {
    return {saldo: 0, reservadoRetiros: 0, moneda: "COP"};
  }

  const g = snapshot.data();

  if (g.mensajeroId !== undefined && g.mensajeroId !== uid) {
    error("failed-precondition", "Titular inconsistente.");
  }

  return ejecutarMotor(() => motor.validarGanancias(g));
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {Object} destino Destino bancario recibido.
 * @return {Object} Destino bancario validado.
 */
function validarDestino(destino) {
  if (
    !destino ||
    typeof destino !== "object" ||
    Array.isArray(destino)
  ) {
    error("invalid-argument", "Destino bancario requerido.");
  }

  const permitidos = [
    "entidad", "numero", "titular", "tipoCuenta",
  ];

  if (
    Object.keys(destino).length !== permitidos.length ||
    Object.keys(destino).some((k) => !permitidos.includes(k))
  ) {
    error("invalid-argument", "Destino bancario invalido.");
  }

  const {entidad, numero, titular, tipoCuenta} = destino;

  if (!["nequi", "daviplata", "bancolombia"].includes(entidad)) {
    error("invalid-argument", "Entidad no admitida.");
  }

  if (
    typeof titular !== "string" ||
    titular.trim().length < 3 ||
    titular.trim().length > 100 ||
    // Protege el titular de caracteres de control.
    // eslint-disable-next-line no-control-regex
    /[\x00-\x1f\x7f]/.test(titular)
  ) {
    error("invalid-argument", "Titular invalido.");
  }

  if (typeof numero !== "string") {
    error("invalid-argument", "Numero de cuenta invalido.");
  }

  if (entidad === "bancolombia") {
    if (
      !/^[0-9]{6,17}$/.test(numero) ||
      !["ahorros", "corriente"].includes(tipoCuenta)
    ) {
      error("invalid-argument", "Cuenta bancaria invalida.");
    }
  } else {
    if (!/^3[0-9]{9}$/.test(numero) || tipoCuenta !== "movil") {
      error("invalid-argument", "Cuenta movil invalida.");
    }
  }

  return {
    entidad,
    numero,
    titular: titular.trim(),
    tipoCuenta,
  };
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {Object} a Primer destino bancario.
 * @param {Object} b Segundo destino bancario.
 * @return {boolean} Indica si ambos destinos coinciden.
 */
function mismoDestino(a, b) {
  return !!a && !!b &&
    a.entidad === b.entidad &&
    a.numero === b.numero &&
    a.titular === b.titular &&
    a.tipoCuenta === b.tipoCuenta;
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {Object} r Registro del retiro.
 * @param {boolean} [incluirDestino=false] Incluye datos privados autorizados.
 * @return {Object} Resumen del retiro.
 */
function resumenRetiro(r, incluirDestino = false) {
  ejecutarMotor(() => motor.validarRetiro(r));

  return {
    retiroId: r.retiroId,
    mensajeroId: r.mensajeroId,
    monto: r.monto,
    moneda: r.moneda,
    estado: r.estado,
    referenciaBancaria: r.referenciaBancaria || null,
    procesamientoIniciado:
      r.estado === "pendiente" && !!r.procesamiento,
    ...(incluirDestino && r.estado === "pendiente" &&
        r.procesamiento &&
        r.procesamiento.administradorId === ADMIN_UID ? {
          operacionId: idValido(r.procesamiento.operacionId),
        } : {}),
    destino: r.destino ? {
      entidad: r.destino.entidad,
      ultimosCuatro: r.destino.numero.slice(-4),
      tipoCuenta: r.destino.tipoCuenta,
      ...(incluirDestino ? {
        numero: r.destino.numero,
        titular: r.destino.titular,
      } : {}),
    } : null,
    fechaCreacion: r.fechaCreacion?.toMillis?.() || null,
    fechaResolucion: r.fechaResolucion?.toMillis?.() || null,
  };
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {*} request Solicitud autenticada de retiro.
 * @return {Promise<Object>} Resultado de la solicitud.
 */
async function solicitarRetiroGanancias(request) {
  const uid = await identidad(request);
  const d = datos(request, ["retiroId", "monto", "destino"]);
  const id = idValido(d.retiroId);
  const destino = validarDestino(d.destino);

  try {
    motor.validarMontoRetiro(d.monto);
  } catch (_) {
    error("invalid-argument", "Retiro minimo: 60000 COP.");
  }

  const db = getFirestore();
  const perfil = db.collection("mensajeros").doc(uid);
  const ganancias = db.collection("ganancias_mensajeros").doc(uid);
  const retiro = db.collection(COLECCION).doc(id);

  const movimiento = db.collection("movimientos_retiros_ganancias")
      .doc("reserva_" + id);

  return db.runTransaction(async (tx) => {
    const [p, g, r] = await Promise.all([
      tx.get(perfil),
      tx.get(ganancias),
      tx.get(retiro),
    ]);

    perfilValido(p, uid);

    const actual = gananciasValidas(g, uid);

    if (r.exists) {
      const anterior = r.data();

      if (
        anterior.mensajeroId !== uid ||
        anterior.retiroId !== id ||
        anterior.monto !== d.monto ||
        !mismoDestino(anterior.destino, destino)
      ) {
        error("already-exists", "Identificador no disponible.");
      }

      return {
        exitoso: true,
        creado: false,
        retiro: resumenRetiro(anterior),
        ganancias: motor.resumirGanancias(actual),
      };
    }

    const resultado = ejecutarMotor(() => motor.solicitarRetiro({
      ganancias: actual,
      retiroId: id,
      mensajeroId: uid,
      monto: d.monto,
    }));

    tx.set(ganancias, {
      ...resultado.ganancias,
      mensajeroId: uid,
      ultimaActualizacion: FieldValue.serverTimestamp(),
    }, {merge: true});

    tx.create(retiro, {
      ...resultado.retiro,
      destino,
      fechaCreacion: FieldValue.serverTimestamp(),
    });

    tx.create(movimiento, {
      retiroId: id,
      mensajeroId: uid,
      tipo: "reserva",
      monto: d.monto,
      moneda: "COP",
      fecha: FieldValue.serverTimestamp(),
    });

    return {
      exitoso: true,
      creado: true,
      retiro: resumenRetiro({...resultado.retiro, destino}),
      ganancias: motor.resumirGanancias(resultado.ganancias),
    };
  });
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {*} request Solicitud administrativa.
 * @return {Promise<Object>} Resultado del inicio de transferencia.
 */
async function iniciarTransferenciaRetiroAdmin(request) {
  const adminId = await identidad(request, true);
  const d = datos(request, ["retiroId", "operacionId"]);
  const id = idValido(d.retiroId);
  const operacionId = idValido(d.operacionId);

  const db = getFirestore();
  const retiro = db.collection(COLECCION).doc(id);

  return db.runTransaction(async (tx) => {
    const s = await tx.get(retiro);

    if (!s.exists) {
      error("not-found", "Retiro inexistente.");
    }

    const r = s.data();

    ejecutarMotor(() => motor.validarRetiro(r));

    if (r.retiroId !== id || r.estado !== "pendiente") {
      error("failed-precondition", "Retiro no disponible.");
    }

    validarDestino(r.destino);

    if (r.procesamiento) {
      if (
        r.procesamiento.administradorId !== adminId ||
        r.procesamiento.operacionId !== operacionId
      ) {
        error("already-exists", "Transferencia ya iniciada.");
      }

      return {
        exitoso: true,
        aplicado: false,
        requiereConciliacion: true,
        retiro: resumenRetiro(r, true),
      };
    }

    const ganancias = await tx.get(
        db.collection("ganancias_mensajeros")
            .doc(r.mensajeroId),
    );

    const actual = gananciasValidas(
        ganancias,
        r.mensajeroId,
    );

    if (actual.reservadoRetiros < r.monto) {
      error("failed-precondition", "Reserva insuficiente.");
    }

    const procesamiento = {
      administradorId: adminId,
      operacionId,
      fechaInicio: FieldValue.serverTimestamp(),
    };

    tx.update(retiro, {procesamiento});

    return {
      exitoso: true,
      aplicado: true,
      requiereConciliacion: false,
      retiro: resumenRetiro({
        ...r,
        procesamiento,
      }, true),
    };
  });
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {*} request Solicitud administrativa.
 * @param {boolean} pagar Determina si se paga o rechaza.
 * @return {Promise<Object>} Resultado de la resolucion.
 */
async function resolver(request, pagar) {
  const adminId = await identidad(request, true);

  const d = datos(request, pagar ?
    ["retiroId", "referenciaBancaria", "operacionId"] :
    ["retiroId"]);

  const id = idValido(d.retiroId);

  let referencia = null;

  if (pagar) {
    try {
      referencia = motor.normalizarReferencia(d.referenciaBancaria);
    } catch (_) {
      error("invalid-argument", "Referencia bancaria invalida.");
    }
  }

  const db = getFirestore();
  const retiro = db.collection(COLECCION).doc(id);

  return db.runTransaction(async (tx) => {
    const r = await tx.get(retiro);

    if (!r.exists) {
      error("not-found", "Retiro inexistente.");
    }

    const anterior = r.data();
    ejecutarMotor(() => motor.validarRetiro(anterior));

    if (anterior.retiroId !== id) {
      error("failed-precondition", "Retiro inconsistente.");
    }

    if (pagar) {
      const operacionId = idValido(d.operacionId);

      if (
        !anterior.procesamiento ||
        anterior.procesamiento.administradorId !== adminId ||
        anterior.procesamiento.operacionId !== operacionId
      ) {
        error(
            "failed-precondition",
            "Debe iniciar la transferencia primero.",
        );
      }
    } else if (anterior.procesamiento) {
      error(
          "failed-precondition",
          "Transferencia iniciada. Requiere conciliacion.",
      );
    }

    const uid = anterior.mensajeroId;

    const ganancias = db.collection("ganancias_mensajeros").doc(uid);
    const g = await tx.get(ganancias);

    const actual = gananciasValidas(g, uid);

    const referenciaDoc = pagar ?
      db.collection("referencias_pagos_billetera").doc(referencia) :
      null;

    const ref = referenciaDoc ? await tx.get(referenciaDoc) : null;

    const argumentos = {
      ganancias: actual,
      retiro: anterior,
      retiroId: id,
      mensajeroId: uid,
    };

    const resultado = ejecutarMotor(() => pagar ?
      motor.pagarRetiro({
        ...argumentos,
        referenciaBancaria: referencia,
      }) :
      motor.rechazarRetiro(argumentos));

    if (!resultado.aplicado) {
      if (pagar && (
        !ref.exists ||
        ref.data().retiroId !== id ||
        ref.data().tipo !== "retiro_ganancias"
      )) {
        error("failed-precondition", "Referencia inconsistente.");
      }

      return {
        exitoso: true,
        aplicado: false,
        retiro: resumenRetiro(anterior),
      };
    }

    if (pagar && ref.exists) {
      error("already-exists", "Referencia bancaria utilizada.");
    }

    tx.set(ganancias, {
      ...resultado.ganancias,
      ultimaActualizacion: FieldValue.serverTimestamp(),
    }, {merge: true});

    tx.update(retiro, {
      ...resultado.retiro,
      administradorId: adminId,
      fechaResolucion: FieldValue.serverTimestamp(),
    });

    if (pagar) {
      tx.create(referenciaDoc, {
        tipo: "retiro_ganancias",
        retiroId: id,
        mensajeroId: uid,
        monto: anterior.monto,
        administradorId: adminId,
        fecha: FieldValue.serverTimestamp(),
      });
    }

    const tipo = pagar ? "pago" : "devolucion";

    tx.create(
        db.collection("movimientos_retiros_ganancias")
            .doc(tipo + "_" + id),
        {
          retiroId: id,
          mensajeroId: uid,
          administradorId: adminId,
          tipo,
          monto: anterior.monto,
          moneda: "COP",
          fecha: FieldValue.serverTimestamp(),
        },
    );

    return {
      exitoso: true,
      aplicado: true,
      retiro: resumenRetiro(resultado.retiro),
    };
  });
}

/**
 * Operacion del flujo de retiros y ganancias.
 * @param {*} request Solicitud de consulta.
 * @param {boolean} admin Indica consulta administrativa.
 * @return {Promise<Object>} Pagina de retiros autorizados.
 */
async function consultar(request, admin) {
  const uid = await identidad(request, admin);
  const d = datos(request, ["cursor"]);
  const db = getFirestore();

  if (!admin) {
    perfilValido(
        await db.collection("mensajeros").doc(uid).get(),
        uid,
    );
  }

  let q = db.collection(COLECCION);

  if (!admin) {
    q = q.where("mensajeroId", "==", uid);
  }

  q = q.orderBy(FieldPath.documentId());

  if (d.cursor !== null && d.cursor !== undefined) {
    q = q.startAfter(idValido(d.cursor));
  }

  const pagina = await q.limit(51).get();
  const documentos = pagina.docs.slice(0, 50);

  return {
    exitoso: true,
    retiros: documentos.map(
        (doc) => resumenRetiro(doc.data(), admin),
    ),
    siguienteCursor: pagina.size > 50 ?
      documentos[documentos.length - 1].id : null,
  };
}

module.exports = {
  iniciarTransferenciaRetiroAdmin,
  solicitarRetiroGanancias,
  pagarRetiroGananciasAdmin: (request) => resolver(request, true),
  rechazarRetiroGananciasAdmin: (request) => resolver(request, false),
  consultarRetirosGanancias: (request) => consultar(request, false),
  consultarRetirosGananciasAdmin: (request) => consultar(request, true),
};
