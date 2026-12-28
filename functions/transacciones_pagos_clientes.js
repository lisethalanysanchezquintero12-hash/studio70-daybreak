"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {FieldValue} = require("firebase-admin/firestore");
const {getApp} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {verificarAuthOperativo} = require("./entorno_studio70");

const {
  crearReserva,
  validarAceptacion,
  cancelarPago,
  finalizarPago,
  validarPago,
} = require("./pagos_servicios_clientes");

const {
  validarBilletera,
} = require("./billetera_clientes");

/**
 * Exige una condicion para continuar la operacion.
  * @param {*} condicion Condicion que debe cumplirse.
  * @param {string} mensaje Mensaje de validacion.
  * @return {void} No retorna.
 */
function exigir(condicion, mensaje) {
  if (!condicion) {
    throw new HttpsError("failed-precondition", mensaje);
  }
}

/**
 * Comprueba el entorno operativo autorizado.
  * @param {*} db Instancia de Firestore.
  * @return {void} No retorna.
 */
function verificarEntorno(db) {
  verificarAuthOperativo(getApp(), db);
}

/**
 * Convierte errores financieros en errores HTTPS.
  * @param {*} error Error que se convierte.
 */
function convertirError(error) {
  if (error instanceof HttpsError) {
    throw error;
  }
  throw new HttpsError(
      "failed-precondition",
      "Operacion financiera rechazada.",
  );
}

/**
 * Construye las operaciones transaccionales de pagos.
 * @param {*} db Instancia de Firestore.
  * @return {Object} Operaciones transaccionales.
 */
function crearTransaccionesPagosClientes(db) {
  const fecha = () => FieldValue.serverTimestamp();

  const billeteraRef = (uid) =>
    db.collection("billeteras_clientes").doc(uid);

  const pagoRef = (id) =>
    db.collection("pagos_servicios_clientes").doc(id);

  const bonoUsoRef = (uid) =>
    db.collection("uso_bonos_clientes").doc(uid);

  const comisionRef = (id) =>
    db.collection("movimientos_billetera").doc("comision_" + id);

  const movimientoRef = (tipo, id) =>
    db.collection("movimientos_billetera_clientes")
        .doc(tipo + "_" + id);

  /**
   * Reserva el saldo del cliente para un servicio.
    * @param {*} tx Transaccion de Firestore.
  * @param {Object} datos Datos de reserva.
 */
  async function reservar(tx, datos) {
    verificarEntorno(db);

    const {uid, servicioId, cotizacion, auth} = datos;

    exigir(
        auth && auth.uid === uid &&
        auth.token.email_verified === true &&
        auth.token.firebase &&
        auth.token.firebase.sign_in_provider === "password",
        "Se requiere una cuenta verificada.",
    );

    let identidadActual;

    try {
      identidadActual = await getAuth(getApp()).getUser(uid);
    } catch (_) {
      throw new HttpsError(
          "permission-denied",
          "Identidad financiera no disponible.",
      );
    }

    exigir(
        identidadActual.uid === uid &&
        identidadActual.disabled !== true &&
        identidadActual.emailVerified === true &&
        identidadActual.providerData.some(
            (proveedor) => proveedor.providerId === "password",
        ),
        "Identidad financiera no habilitada.",
    );

    const perfilRef = db.collection("clientes").doc(uid);
    const mensajeroRef = db.collection("mensajeros").doc(uid);
    const aspiranteRef = db.collection("aspirantes_mensajeros").doc(uid);

    const configRef = db.collection("configuracion_billetera_clientes")
        .doc("pagos_v1");

    const refs = [
      perfilRef,
      mensajeroRef,
      aspiranteRef,
      billeteraRef(uid),
      pagoRef(servicioId),
      bonoUsoRef(uid),
      movimientoRef("reserva", servicioId),
      configRef,
    ];

    const [
      perfil,
      mensajero,
      aspirante,
      wallet,
      pago,
      usoBono,
      movimiento,
      config,
    ] = await tx.getAll(...refs);

    exigir(
        config.exists && config.data().activo === true,
        "Pagos con billetera deshabilitados.",
    );

    exigir(
        perfil.exists && perfil.data().activo === true &&
        !mensajero.exists && !aspirante.exists,
        "Cuenta de cliente no habilitada.",
    );

    exigir(wallet.exists, "Billetera no inicializada.");
    exigir(!pago.exists && !movimiento.exists,
        "El servicio ya tiene una reserva.");

    const billetera = validarBilletera(wallet.data());

    let promocionPermitida = 0;

    if (!usoBono.exists) {
      const anteriores = await tx.get(
          db.collection("solicitudes")
              .where("usuarioId", "==", uid)
              .limit(101),
      );

      const tienePedidoValido = anteriores.docs.some(
          (doc) => doc.data().estado !== "cancelado",
      );

      if (!tienePedidoValido && anteriores.size <= 100) {
        promocionPermitida = 10000;
      }
    }

    let resultado;

    try {
      resultado = crearReserva({
        servicioId,
        clienteId: uid,
        billetera,
        precio: cotizacion.precioTotal,
        comision: cotizacion.comisionEmpresa,
        ganancia: cotizacion.gananciaMensajero,
        promocionPermitida,
      });
    } catch (error) {
      convertirError(error);
    }

    // Las lecturas terminaron. Se preparan las escrituras.
    tx.update(billeteraRef(uid), {
      ...resultado.billetera,
      ultimaActualizacion: fecha(),
    });

    tx.create(pagoRef(servicioId), {
      ...resultado.pago,
      fechaCreacion: fecha(),
    });

    tx.create(movimientoRef("reserva", servicioId), {
      clienteId: uid,
      servicioId,
      tipo: "reserva",
      monto: cotizacion.precioTotal,
      moneda: "COP",
      ...resultado.pago.reserva,
      fecha: fecha(),
    });

    if (resultado.pago.reserva.promocional > 0) {
      tx.create(bonoUsoRef(uid), {
        clienteId: uid,
        servicioId,
        estado: "reservado",
        fechaCreacion: fecha(),
      });
    }

    return resultado.pago;
  }

  /**
   * Comprueba la compatibilidad financiera de aceptacion.
    * @param {*} tx Transaccion de Firestore.
  * @param {Object} datos Datos de aceptacion.
  * @return {Promise<Object>} Validacion financiera.
 */
  async function aceptar(tx, datos) {
    verificarEntorno(db);

    const {servicioId, solicitud, mensajero, versionPagos} = datos;

    const [pago, comision] = await tx.getAll(
        pagoRef(servicioId),
        comisionRef(servicioId),
    );

    exigir(pago.exists, "Reserva financiera inexistente.");

    try {
      return validarAceptacion({
        pago: pago.data(),
        servicioId,
        clienteId: solicitud.usuarioId,
        compatible:
          mensajero.pagosBilleteraHabilitados === true &&
          versionPagos === 1,
        comisionCobrada: comision.exists,
      });
    } catch (error) {
      convertirError(error);
    }
  }

  /**
   * Procesa el cierre financiero del servicio.
   * @param {*} tx Transaccion activa de Firestore.
    * @param {Object} datos Datos del cierre financiero.
   */
  async function cerrar(tx, datos) {
    verificarEntorno(db);

    const {servicioId, solicitud, nuevoEstado} = datos;

    exigir(
        nuevoEstado === "cancelado" || nuevoEstado === "entregado",
        "Cierre financiero no permitido.",
    );

    const uid = solicitud.usuarioId;
    const tipo = nuevoEstado === "cancelado" ?
      "devolucion" : "liquidacion";

    const [pagoSnap, wallet, comision, movimiento, usoBono] =
      await tx.getAll(
          pagoRef(servicioId),
          billeteraRef(uid),
          comisionRef(servicioId),
          movimientoRef(tipo, servicioId),
          bonoUsoRef(uid),
      );

    exigir(pagoSnap.exists && wallet.exists,
        "Documentos financieros incompletos.");

    exigir(!comision.exists,
        "Comision previa incompatible con pago anticipado.");

    const pago = pagoSnap.data();

    try {
      validarPago(pago);
    } catch (error) {
      convertirError(error);
    }

    exigir(pago.servicioId === servicioId && pago.clienteId === uid,
        "Reserva ajena al servicio.");

    exigir(
        pago.reserva.precio === solicitud.precioTotal &&
        pago.comisionEmpresa === solicitud.comisionEmpresa &&
        pago.gananciaMensajero === solicitud.gananciaMensajero,
        "Importes financieros inconsistentes.",
    );

    exigir(!movimiento.exists && pago.estado === "reservado",
        "El pago ya fue procesado.");

    if (pago.reserva.promocional > 0) {
      exigir(
          usoBono.exists &&
          usoBono.data().servicioId === servicioId &&
          usoBono.data().estado === "reservado",
          "Reserva promocional inconsistente.",
      );
    }

    let resultado;
    let gananciasRef = null;
    let ingresoRef = null;

    try {
      if (nuevoEstado === "cancelado") {
        resultado = cancelarPago({
          pago,
          servicioId,
          clienteId: uid,
          billetera: wallet.data(),
        });
      } else {
        const mensajeroId = solicitud.mensajeroId;

        exigir(
            typeof mensajeroId === "string" &&
            /^[a-zA-Z0-9_-]{1,128}$/.test(mensajeroId),
            "Mensajero invalido.",
        );

        gananciasRef = db.collection("ganancias_mensajeros")
            .doc(mensajeroId);

        ingresoRef = db.collection("movimientos_ganancias_mensajeros")
            .doc("servicio_" + servicioId);

        const [ganancias, ingreso] = await tx.getAll(
            gananciasRef,
            ingresoRef,
        );

        exigir(!ingreso.exists, "Ganancia ya acreditada.");

        resultado = finalizarPago({
          pago,
          servicioId,
          clienteId: uid,
          mensajeroId,
          billetera: wallet.data(),
          saldoGanancias: ganancias.exists ?
            ganancias.data().saldo : 0,
          comisionCobrada: false,
        });
      }
    } catch (error) {
      convertirError(error);
    }

    exigir(resultado.aplicado === true,
        "El cierre financiero no fue aplicado.");

    // Todas las lecturas financieras terminaron.
    tx.update(billeteraRef(uid), {
      ...resultado.billetera,
      ultimaActualizacion: fecha(),
    });

    tx.update(pagoRef(servicioId), {
      ...resultado.pago,
      fechaCierre: fecha(),
    });

    tx.create(movimientoRef(tipo, servicioId), {
      clienteId: uid,
      servicioId,
      tipo,
      monto: pago.reserva.precio,
      moneda: "COP",
      fecha: fecha(),
    });

    if (pago.reserva.promocional > 0) {
      if (nuevoEstado === "cancelado") {
        tx.delete(bonoUsoRef(uid));
      } else {
        tx.update(bonoUsoRef(uid), {
          estado: "consumido",
          fechaConsumo: fecha(),
        });
      }
    }

    if (nuevoEstado === "entregado") {
      tx.set(gananciasRef, {
        mensajeroId: solicitud.mensajeroId,
        saldo: resultado.saldoGanancias,
        moneda: "COP",
        ultimaActualizacion: fecha(),
      }, {merge: true});

      tx.create(ingresoRef, {
        mensajeroId: solicitud.mensajeroId,
        servicioId,
        tipo: "ganancia_servicio",
        monto: pago.gananciaMensajero,
        comisionEmpresa: pago.comisionEmpresa,
        precioTotal: pago.reserva.precio,
        saldoPosterior: resultado.saldoGanancias,
        moneda: "COP",
        fecha: fecha(),
      });
    }

    return resultado;
  }

  return {reservar, aceptar, cerrar};
}

module.exports = {crearTransaccionesPagosClientes};
