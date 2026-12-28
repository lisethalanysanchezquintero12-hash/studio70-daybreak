"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  FieldValue,
} = require("firebase-admin/firestore");

const {
  BONO_BIENVENIDA,
  crearBilleteraVacia,
  validarBilletera,
  resumirBilletera,
  acreditarPromocion,
} = require("./billetera_clientes");

const ADMIN_UID = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";

const CAMPANA = "bienvenida_v1";

/**
 * Valida la identidad y la solicitud del cliente.
 * @param {Object} request Solicitud callable.
 * @return {string} Identificador autenticado.
 */
function validarSolicitud(request) {
  if (!request.auth) {
    throw new HttpsError(
        "unauthenticated",
        "Debes iniciar sesion.",
    );
  }

  const uid = request.auth.uid;
  const token = request.auth.token;

  if (typeof uid !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(uid) ||
      uid === ADMIN_UID ||
      token.email_verified !== true ||
      token.firebase?.sign_in_provider !== "password") {
    throw new HttpsError(
        "permission-denied",
        "Cuenta de cliente no autorizada.",
    );
  }

  const datos = request.data;

  if (datos !== undefined &&
      datos !== null &&
      (typeof datos !== "object" ||
       Array.isArray(datos) ||
       Object.keys(datos).length !== 0)) {
    throw new HttpsError(
        "invalid-argument",
        "La solicitud no admite parametros.",
    );
  }

  return uid;
}

/**
 * Verifica el estado actual de Firebase Authentication.
 * @param {Object} auth Servicio Auth.
 * @param {Object} request Solicitud.
 * @param {string} uid Identificador.
 */
async function verificarIdentidad(auth, request, uid) {
  let usuario;

  try {
    usuario = await auth.getUser(uid);
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      throw new HttpsError(
          "permission-denied",
          "Cuenta no disponible.",
      );
    }

    throw error;
  }

  if (usuario.disabled ||
      usuario.emailVerified !== true ||
      !usuario.email ||
      usuario.email !== request.auth.token.email ||
      !usuario.providerData.some(
          (p) => p.providerId === "password",
      )) {
    throw new HttpsError(
        "permission-denied",
        "Identidad no autorizada.",
    );
  }
}

/**
 * Construye referencias privadas del cliente.
 * @param {Object} db Firestore.
 * @param {string} uid Identificador.
 * @return {Object} Referencias.
 */
function referencias(db, uid) {
  return {
    cliente: db.collection("clientes").doc(uid),
    mensajero: db.collection("mensajeros").doc(uid),
    aspirante: db.collection("aspirantes_mensajeros").doc(uid),
    billetera: db.collection("billeteras_clientes").doc(uid),
    bono: db.collection("bonos_bienvenida_clientes").doc(uid),
    movimiento: db.collection("movimientos_billetera_clientes")
        .doc("bienvenida_" + uid),
    configuracion: db.collection("configuracion_billetera_clientes")
        .doc(CAMPANA),
  };
}

/**
 * Comprueba que existe un perfil de cliente exclusivo.
 * @param {Object} cliente Documento cliente.
 * @param {Object} mensajero Documento mensajero.
 * @param {Object} aspirante Documento aspirante.
 * @param {string} uid Identificador.
 */
function verificarPerfil(cliente, mensajero, aspirante, uid) {
  if (!cliente.exists ||
      cliente.get("uid") !== uid ||
      cliente.get("activo") !== true ||
      mensajero.exists ||
      aspirante.exists) {
    throw new HttpsError(
        "permission-denied",
        "Perfil de cliente no autorizado.",
    );
  }
}

/**
 * Valida una billetera persistida.
 * @param {Object} documento Documento Firestore.
 * @param {string} uid Propietario.
 * @return {Object} Saldos.
 */
function leerBilletera(documento, uid) {
  if (!documento.exists) {
    return crearBilleteraVacia();
  }

  const datos = documento.data();

  if (datos.clienteId !== uid ||
      datos.moneda !== "COP" ||
      datos.version !== 1) {
    throw new HttpsError(
        "failed-precondition",
        "Billetera inconsistente.",
    );
  }

  try {
    return validarBilletera(datos);
  } catch {
    throw new HttpsError(
        "failed-precondition",
        "Saldos inconsistentes.",
    );
  }
}

/**
 * Comprueba el entorno de activacion promocional.
 * El bono permanece desactivado fuera del emulador.
 * @return {boolean} Entorno local autorizado.
 */
function bonoLocalPermitido() {
  return process.env.GCLOUD_PROJECT ===
      "demo-studio70-mejoras" &&
      process.env.FUNCTIONS_EMULATOR === "true" &&
      process.env.FIRESTORE_EMULATOR_HOST ===
      "127.0.0.1:15001";
}

/**
 * Inicializa una billetera privada.
 * @param {Object} db Firestore.
 * @param {Object} auth Firebase Auth.
 * @return {Function} Operacion callable.
 */
function crearInicializacionBilleteraCliente(db, auth) {
  return async (request) => {
    const uid = validarSolicitud(request);

    await verificarIdentidad(auth, request, uid);

    const refs = referencias(db, uid);

    return db.runTransaction(async (tx) => {
      const [
        cliente,
        mensajero,
        aspirante,
        billetera,
        bono,
        movimiento,
        configuracion,
      ] = await tx.getAll(
          refs.cliente,
          refs.mensajero,
          refs.aspirante,
          refs.billetera,
          refs.bono,
          refs.movimiento,
          refs.configuracion,
      );

      verificarPerfil(
          cliente, mensajero, aspirante, uid,
      );

      let saldos = leerBilletera(billetera, uid);

      if (bono.exists !== movimiento.exists ||
          (bono.exists && !billetera.exists)) {
        throw new HttpsError(
            "failed-precondition",
            "Historial promocional inconsistente.",
        );
      }

      if (bono.exists &&
          (bono.get("clienteId") !== uid ||
           bono.get("campana") !== CAMPANA ||
           bono.get("monto") !== BONO_BIENVENIDA ||
           movimiento.get("clienteId") !== uid ||
           movimiento.get("monto") !== BONO_BIENVENIDA ||
           movimiento.get("tipo") !== "bono_bienvenida")) {
        throw new HttpsError(
            "failed-precondition",
            "Registro promocional inconsistente.",
        );
      }

      let bonoOtorgado = false;

      const config = configuracion.exists ?
          configuracion.data() : null;

      const promocionActiva =
          bonoLocalPermitido() &&
          config?.activo === true &&
          config?.monto === BONO_BIENVENIDA;

      if (promocionActiva && !bono.exists) {
        const presupuesto = config.presupuesto;
        const asignado = config.totalAsignado;

        if (!Number.isSafeInteger(presupuesto) ||
            !Number.isSafeInteger(asignado) ||
            presupuesto < 0 ||
            asignado < 0 ||
            asignado > presupuesto) {
          throw new HttpsError(
              "failed-precondition",
              "Configuracion promocional inconsistente.",
          );
        }

        if (presupuesto - asignado >= BONO_BIENVENIDA) {
          saldos = acreditarPromocion(
              saldos, BONO_BIENVENIDA,
          );

          tx.create(refs.bono, {
            clienteId: uid,
            campana: CAMPANA,
            monto: BONO_BIENVENIDA,
            fechaCreacion: FieldValue.serverTimestamp(),
          });

          tx.create(refs.movimiento, {
            clienteId: uid,
            tipo: "bono_bienvenida",
            campana: CAMPANA,
            monto: BONO_BIENVENIDA,
            moneda: "COP",
            saldoPromocionalPosterior:
                saldos.saldoPromocional,
            saldoRecargasPosterior:
                saldos.saldoRecargas,
            fecha: FieldValue.serverTimestamp(),
          });

          tx.update(refs.configuracion, {
            totalAsignado: asignado + BONO_BIENVENIDA,
            ultimaActualizacion:
                FieldValue.serverTimestamp(),
          });

          bonoOtorgado = true;
        }
      }

      if (!billetera.exists) {
        tx.create(refs.billetera, {
          clienteId: uid,
          version: 1,
          moneda: "COP",
          ...saldos,
          fechaCreacion: FieldValue.serverTimestamp(),
          ultimaActualizacion:
              FieldValue.serverTimestamp(),
        });
      } else if (bonoOtorgado) {
        tx.update(refs.billetera, {
          ...saldos,
          ultimaActualizacion:
              FieldValue.serverTimestamp(),
        });
      }

      return {
        exitoso: true,
        creada: !billetera.exists,
        bonoOtorgado,
        bonoRecibido: bono.exists || bonoOtorgado,
        billetera: resumirBilletera(saldos),
      };
    });
  };
}

/**
 * Consulta una billetera sin modificar datos.
 * @param {Object} db Firestore.
 * @param {Object} auth Firebase Auth.
 * @return {Function} Operacion callable.
 */
function crearConsultaBilleteraCliente(db, auth) {
  return async (request) => {
    const uid = validarSolicitud(request);

    await verificarIdentidad(auth, request, uid);

    const refs = referencias(db, uid);

    return db.runTransaction(async (tx) => {
      const [
        cliente,
        mensajero,
        aspirante,
        billetera,
        bono,
        movimiento,
      ] = await tx.getAll(
          refs.cliente,
          refs.mensajero,
          refs.aspirante,
          refs.billetera,
          refs.bono,
          refs.movimiento,
      );

      verificarPerfil(
          cliente, mensajero, aspirante, uid,
      );

      if (bono.exists !== movimiento.exists ||
          (bono.exists && !billetera.exists)) {
        throw new HttpsError(
            "failed-precondition",
            "Historial promocional inconsistente.",
        );
      }

      const saldos = leerBilletera(billetera, uid);

      return {
        exitoso: true,
        existe: billetera.exists,
        bonoRecibido: bono.exists,
        billetera: resumirBilletera(saldos),
      };
    }, {readOnly: true});
  };
}


// STUDIO70_HISTORIAL_CLIENTES_V1

/**
 * Consulta los movimientos privados de un cliente.
 * @param {Object} db Firestore.
 * @param {Object} auth Firebase Auth.
 * @return {Function} Operacion callable.
 */
function crearConsultaMovimientosCliente(db, auth) {
  const {FieldPath} = require("firebase-admin/firestore");

  return async (request) => {
    if (
      process.env.GCLOUD_PROJECT !== "demo-studio70-mejoras" ||
      process.env.FUNCTIONS_EMULATOR !== "true" ||
      process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:15001"
    ) {
      throw new HttpsError(
          "failed-precondition",
          "Operacion exclusivamente local.",
      );
    }

    const datos = request.data;

    if (
      !datos ||
      typeof datos !== "object" ||
      Array.isArray(datos) ||
      Object.keys(datos).length !== 1 ||
      !Object.hasOwn(datos, "cursor")
    ) {
      throw new HttpsError(
          "invalid-argument",
          "Parametros invalidos.",
      );
    }

    const cursor = datos.cursor;

    if (
      cursor !== null &&
      (
        typeof cursor !== "string" ||
        !/^[A-Za-z0-9_-]{1,200}$/.test(cursor)
      )
    ) {
      throw new HttpsError(
          "invalid-argument",
          "Cursor invalido.",
      );
    }

    const uid = validarSolicitud({
      auth: request.auth,
      data: {},
    });

    await verificarIdentidad(auth, request, uid);

    const refs = referencias(db, uid);

    return db.runTransaction(async (tx) => {
      const [cliente, mensajero, aspirante] =
          await tx.getAll(
              refs.cliente,
              refs.mensajero,
              refs.aspirante,
          );

      verificarPerfil(
          cliente,
          mensajero,
          aspirante,
          uid,
      );

      let consulta = db.collection(
          "movimientos_billetera_clientes",
      )
          .where("clienteId", "==", uid)
          .orderBy(FieldPath.documentId())
          .limit(51);

      if (cursor !== null) {
        consulta = consulta.startAfter(cursor);
      }

      const resultado = await tx.get(consulta);

      const docs = resultado.docs.slice(0, 50);

      const tipos = new Set([
        "bono_bienvenida",
        "recarga",
        "reserva",
        "devolucion",
        "liquidacion",
      ]);

      const movimientos = docs.map((doc) => {
        const d = doc.data();

        if (
          d.clienteId !== uid ||
          !tipos.has(d.tipo) ||
          d.moneda !== "COP" ||
          !Number.isSafeInteger(d.monto) ||
          d.monto <= 0
        ) {
          throw new HttpsError(
              "failed-precondition",
              "Movimiento financiero inconsistente.",
          );
        }

        return {
          id: doc.id,
          tipo: d.tipo,
          monto: d.monto,
          moneda: "COP",
          fecha: d.fecha?.toMillis?.() || null,
          servicioId:
              typeof d.servicioId === "string" ?
                d.servicioId : null,
          recargaId:
              typeof d.recargaId === "string" ?
                d.recargaId : null,
        };
      });

      return {
        exitoso: true,
        movimientos,
        siguienteCursor:
            resultado.size > 50 ?
              docs[docs.length - 1].id : null,
      };
    }, {readOnly: true});
  };
}

// FIN STUDIO70_HISTORIAL_CLIENTES_V1

module.exports = {
  crearConsultaMovimientosCliente,
  crearInicializacionBilleteraCliente,
  crearConsultaBilleteraCliente,
};
