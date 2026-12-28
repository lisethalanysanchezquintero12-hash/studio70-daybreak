"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  FieldValue,
  FieldPath,
} = require("firebase-admin/firestore");

const {
  crearBilleteraVacia,
  validarBilletera,
  acreditarRecarga,
  resumirBilletera,
} = require("./billetera_clientes");

const ADMIN_UID = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";

const MONTOS = Object.freeze([
  10000,
  20000,
  30000,
]);

/**
 * @param {*} codigo Codigo de error.
 * @param {*} mensaje Mensaje del error.
 * @return {void} No retorna.
 */
function error(codigo, mensaje) {
  throw new HttpsError(codigo, mensaje);
}

/**
 * @return {void} Verifica el entorno DEMO.
 */
function validarEntorno() {
  if (
    process.env.GCLOUD_PROJECT !==
      "demo-studio70-mejoras" ||
    process.env.FUNCTIONS_EMULATOR !== "true" ||
    process.env.FIRESTORE_EMULATOR_HOST !==
      "127.0.0.1:15001"
  ) {
    error(
        "failed-precondition",
        "Recargas de clientes no habilitadas.",
    );
  }
}

/**
 * @param {*} auth Servicio de autenticacion.
 * @param {*} request Solicitud autenticada.
 * @param {boolean} admin Indica acceso administrativo.
 * @return {Promise<string>} UID autorizado.
 */
async function identidad(auth, request, admin = false) {
  validarEntorno();

  if (!request.auth) {
    error("unauthenticated", "Debes iniciar sesion.");
  }

  const uid = request.auth.uid;
  const token = request.auth.token;

  if (
    typeof uid !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(uid) ||
    token.firebase?.sign_in_provider !== "password" ||
    (admin && uid !== ADMIN_UID) ||
    (!admin && uid === ADMIN_UID) ||
    (!admin && token.email_verified !== true)
  ) {
    error("permission-denied", "Cuenta no autorizada.");
  }

  let usuario;

  try {
    usuario = await auth.getUser(uid);
  } catch (e) {
    if (e.code === "auth/user-not-found") {
      error("permission-denied", "Cuenta no disponible.");
    }
    throw e;
  }

  if (
    usuario.disabled ||
    !usuario.email ||
    usuario.email !== token.email ||
    (!admin && usuario.emailVerified !== true) ||
    !usuario.providerData.some(
        (p) => p.providerId === "password",
    )
  ) {
    error("permission-denied", "Identidad no autorizada.");
  }

  return uid;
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
    !campos.every(
        (c) => Object.prototype.hasOwnProperty.call(datos, c),
    )
  ) {
    error("invalid-argument", "Parametros incorrectos.");
  }

  return datos;
}

/**
 * @param {string} id Identificador que se valida.
 * @return {string} Identificador validado.
 */
function validarId(id) {
  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9_-]{20,80}$/.test(id)
  ) {
    error("invalid-argument", "Recarga no valida.");
  }

  return id;
}

/**
 * @param {number} monto Valor de la recarga.
 * @return {number} Monto validado.
 */
function validarMonto(monto) {
  if (
    !Number.isSafeInteger(monto) ||
    !MONTOS.includes(monto)
  ) {
    error("invalid-argument", "Monto no autorizado.");
  }

  return monto;
}

/**
 * @param {string} valor Referencia recibida.
 * @return {string} Referencia normalizada.
 */
function normalizarReferencia(valor) {
  if (typeof valor !== "string" || valor.length > 160) {
    error("invalid-argument", "Referencia incorrecta.");
  }

  const referencia = valor
      .trim()
      .toUpperCase()
      .replace(/[\s-]/g, "");

  if (!/^[A-Z0-9]{6,80}$/.test(referencia)) {
    error("invalid-argument", "Referencia incorrecta.");
  }

  return referencia;
}

/**
 * @param {*} db Instancia de Firestore.
 * @param {string} uid Identificador del cliente.
 * @return {Array<Object>} Referencias documentales.
 */
function referenciasCliente(db, uid) {
  return [
    db.collection("clientes").doc(uid),
    db.collection("mensajeros").doc(uid),
    db.collection("aspirantes_mensajeros").doc(uid),
  ];
}

/**
 * @param {Array<Object>} documentos Perfiles consultados.
 * @param {string} uid Identificador del usuario.
 * @return {void} Verifica el perfil autorizado.
 */
function validarPerfil(documentos, uid) {
  const [cliente, mensajero, aspirante] = documentos;

  if (
    !cliente.exists ||
    cliente.get("uid") !== uid ||
    cliente.get("activo") !== true ||
    mensajero.exists ||
    aspirante.exists
  ) {
    error("permission-denied", "Cliente no autorizado.");
  }
}

/**
 * @param {*} doc Documento de billetera.
 * @param {string} uid Identificador del usuario.
 * @return {Object} Estado de la billetera.
 */
function leerBilletera(doc, uid) {
  if (!doc.exists) {
    return crearBilleteraVacia();
  }

  const datos = doc.data();

  if (
    datos.clienteId !== uid ||
    datos.moneda !== "COP" ||
    datos.version !== 1
  ) {
    error("failed-precondition", "Billetera inconsistente.");
  }

  try {
    return validarBilletera(datos);
  } catch {
    error("failed-precondition", "Saldos inconsistentes.");
  }
}

/**
 * @param {*} valor Fecha que se serializa.
 * @return {?number} Fecha en milisegundos o null.
 */
function serializarFecha(valor) {
  return valor && typeof valor.toMillis === "function" ?
    valor.toMillis() : null;
}

/**
 * @param {*} doc Documento de recarga.
 * @return {Object} Recarga serializada.
 */
function serializarRecarga(doc) {
  const d = doc.data();

  return {
    recargaId: doc.id,
    clienteId: d.clienteId,
    monto: d.monto,
    moneda: d.moneda,
    estado: d.estado,
    fechaCreacion: serializarFecha(d.fechaCreacion),
    fechaAprobacion: serializarFecha(d.fechaAprobacion),
  };
}

/**
 * @param {*} db Instancia de Firestore.
 * @param {*} auth Servicio de autenticacion.
 * @return {Object} Operaciones de recargas.
 */
function crearOperacionesRecargasClientes(db, auth) {
  const recargas = db.collection("recargas_clientes");

  const billeteras = db.collection("billeteras_clientes");

  const movimientos = db.collection(
      "movimientos_billetera_clientes",
  );

  const referencias = db.collection(
      "referencias_pagos_billetera",
  );

  /**
   * @param {*} request Solicitud de recarga.
   * @return {Promise<Object>} Resultado de la solicitud.
   */
  async function solicitar(request) {
    const uid = await identidad(auth, request);

    const datos = datosExactos(
        request,
        ["recargaId", "monto"],
    );

    const id = validarId(datos.recargaId);
    const monto = validarMonto(datos.monto);

    const ref = recargas.doc(id);

    return db.runTransaction(async (tx) => {
      const docs = await tx.getAll(
          ...referenciasCliente(db, uid),
          ref,
      );

      validarPerfil(docs.slice(0, 3), uid);

      const existente = docs[3];

      if (existente.exists) {
        if (
          existente.get("clienteId") !== uid ||
          existente.get("monto") !== monto
        ) {
          error("already-exists", "Recarga no disponible.");
        }

        return {
          exitoso: true,
          creada: false,
          recargaId: id,
          estado: existente.get("estado"),
          monto,
        };
      }

      tx.create(ref, {
        clienteId: uid,
        monto,
        moneda: "COP",
        estado: "pendiente",
        fechaCreacion: FieldValue.serverTimestamp(),
      });

      return {
        exitoso: true,
        creada: true,
        recargaId: id,
        estado: "pendiente",
        monto,
      };
    });
  }

  /**
   * @param {*} request Solicitud administrativa.
   * @return {Promise<Object>} Resultado de la aprobacion.
   */
  async function aprobar(request) {
    const adminId = await identidad(auth, request, true);

    const datos = datosExactos(
        request,
        ["recargaId", "referenciaBancaria"],
    );

    const id = validarId(datos.recargaId);

    const referencia = normalizarReferencia(
        datos.referenciaBancaria,
    );

    const recargaRef = recargas.doc(id);

    const referenciaRef = referencias.doc(referencia);

    const movimientoRef = movimientos.doc("recarga_" + id);

    return db.runTransaction(async (tx) => {
      const recarga = await tx.get(recargaRef);

      if (!recarga.exists) {
        error("not-found", "Recarga no localizada.");
      }

      const d = recarga.data();

      const uid = d.clienteId;

      if (
        typeof uid !== "string" ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(uid) ||
        uid === ADMIN_UID ||
        d.moneda !== "COP"
      ) {
        error(
            "failed-precondition",
            "Recarga inconsistente.",
        );
      }

      const monto = validarMonto(d.monto);

      const billeteraRef = billeteras.doc(uid);

      const docs = await tx.getAll(
          ...referenciasCliente(db, uid),
          billeteraRef,
          movimientoRef,
          referenciaRef,
      );

      const billetera = docs[3];
      const movimiento = docs[4];
      const registroReferencia = docs[5];

      const saldos = leerBilletera(billetera, uid);

      if (d.estado === "aprobada") {
        if (
          d.referenciaBancaria !== referencia ||
          !billetera.exists ||
          !movimiento.exists ||
          !registroReferencia.exists ||
          movimiento.get("clienteId") !== uid ||
          movimiento.get("monto") !== monto ||
          movimiento.get("tipo") !== "recarga" ||
          registroReferencia.get("tipo") !==
            "recarga_cliente" ||
          registroReferencia.get("recargaId") !== id ||
          registroReferencia.get("clienteId") !== uid
        ) {
          error(
              "failed-precondition",
              "Aprobacion anterior inconsistente.",
          );
        }

        return {
          exitoso: true,
          acreditada: false,
          recargaId: id,
          estado: "aprobada",
          monto,
          billetera: resumirBilletera(saldos),
        };
      }

      validarPerfil(docs.slice(0, 3), uid);

      if (d.estado !== "pendiente") {
        error(
            "failed-precondition",
            "Recarga no pendiente.",
        );
      }

      if (registroReferencia.exists) {
        error(
            "already-exists",
            "Referencia bancaria utilizada.",
        );
      }

      if (movimiento.exists) {
        error(
            "failed-precondition",
            "Movimiento financiero existente.",
        );
      }

      const nuevos = acreditarRecarga(saldos, monto);

      if (billetera.exists) {
        tx.update(billeteraRef, {
          ...nuevos,
          ultimaActualizacion:
            FieldValue.serverTimestamp(),
        });
      } else {
        tx.create(billeteraRef, {
          clienteId: uid,
          moneda: "COP",
          version: 1,
          ...nuevos,
          fechaCreacion: FieldValue.serverTimestamp(),
          ultimaActualizacion:
            FieldValue.serverTimestamp(),
        });
      }

      tx.create(movimientoRef, {
        clienteId: uid,
        tipo: "recarga",
        recargaId: id,
        monto,
        moneda: "COP",
        saldoRecargasPosterior: nuevos.saldoRecargas,
        saldoPromocionalPosterior: nuevos.saldoPromocional,
        fecha: FieldValue.serverTimestamp(),
      });

      tx.create(referenciaRef, {
        tipo: "recarga_cliente",
        recargaId: id,
        clienteId: uid,
        monto,
        moneda: "COP",
        fechaCreacion: FieldValue.serverTimestamp(),
      });

      tx.update(recargaRef, {
        estado: "aprobada",
        referenciaBancaria: referencia,
        aprobadoPor: adminId,
        fechaAprobacion: FieldValue.serverTimestamp(),
      });

      return {
        exitoso: true,
        acreditada: true,
        recargaId: id,
        estado: "aprobada",
        monto,
        billetera: resumirBilletera(nuevos),
      };
    });
  }

  /**
   * @param {*} request Solicitud de paginacion.
   * @return {?string} Cursor validado o null.
   */
  function cursorConsulta(request) {
    const datos = datosExactos(request, ["cursor"]);

    return datos.cursor === null ?
      null : validarId(datos.cursor);
  }

  /**
   * @param {*} snapshot Resultado de consulta Firestore.
   * @return {Object} Pagina serializada.
   */
  function respuestaPagina(snapshot) {
    const docs = snapshot.docs.slice(0, 50);

    return {
      exitoso: true,
      recargas: docs.map(serializarRecarga),
      siguienteCursor: snapshot.size > 50 ?
        docs[docs.length - 1].id : null,
    };
  }

  /**
   * @param {*} request Solicitud de consulta del cliente.
   * @return {Promise<Object>} Resultado paginado.
   */
  async function consultar(request) {
    const uid = await identidad(auth, request);
    const cursor = cursorConsulta(request);

    return db.runTransaction(async (tx) => {
      const perfil = await tx.getAll(
          ...referenciasCliente(db, uid),
      );

      validarPerfil(perfil, uid);

      let consulta = recargas
          .where("clienteId", "==", uid)
          .orderBy(FieldPath.documentId())
          .limit(51);

      if (cursor !== null) {
        consulta = consulta.startAfter(cursor);
      }

      const snapshot = await tx.get(consulta);

      return respuestaPagina(snapshot);
    }, {readOnly: true});
  }

  /**
   * @param {*} request Solicitud administrativa.
   * @return {Promise<Object>} Resultado paginado.
   */
  async function consultarAdmin(request) {
    await identidad(auth, request, true);

    const cursor = cursorConsulta(request);

    let consulta = recargas
        .where("estado", "==", "pendiente")
        .orderBy(FieldPath.documentId())
        .limit(51);

    if (cursor !== null) {
      consulta = consulta.startAfter(cursor);
    }

    const snapshot = await consulta.get();

    return respuestaPagina(snapshot);
  }

  return {
    solicitar,
    aprobar,
    consultar,
    consultarAdmin,
  };
}

module.exports = {
  crearOperacionesRecargasClientes,
};
