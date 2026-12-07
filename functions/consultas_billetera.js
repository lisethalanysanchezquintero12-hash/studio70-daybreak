"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {validarSaldo} = require("./billetera_mensajeros");

function fechaMillis(fecha) {
  return fecha && typeof fecha.toMillis === "function" ?
    fecha.toMillis() : null;
}

function crearConsultasBilletera(db, esAdministrador) {
  async function validarMensajero(request) {
    const uid = request.auth?.uid;

    if (!uid) {
      throw new HttpsError(
          "unauthenticated", "Inicia sesion.",
      );
    }

    const perfil = await db.collection("mensajeros")
        .doc(uid).get();

    if (!perfil.exists ||
        perfil.data().activo !== true ||
        perfil.data().rol !== "mensajero") {
      throw new HttpsError(
          "permission-denied", "Cuenta no habilitada.",
      );
    }

    return uid;
  }

  async function consultarBilletera(request) {
    const uid = await validarMensajero(request);

    const walletRef = db.collection(
        "billeteras_mensajeros",
    ).doc(uid);

    const movimientosRef = db.collection(
        "movimientos_billetera",
    ).where("mensajeroId", "==", uid)
        .orderBy("fecha", "desc").limit(50);

    return db.runTransaction(async (tx) => {
      const wallet = await tx.get(walletRef);
      const movimientos = await tx.get(movimientosRef);

      let saldo;

      try {
        saldo = validarSaldo(
            wallet.exists ? wallet.data().saldo : 0,
        );
      } catch (_) {
        throw new HttpsError(
            "failed-precondition", "Saldo inconsistente.",
        );
      }

      return {
        saldo,
        moneda: "COP",
        movimientos: movimientos.docs.map((doc) => {
          const d = doc.data();

          return {
            id: doc.id,
            tipo: d.tipo,
            monto: d.monto,
            saldoPosterior: d.saldoPosterior,
            servicioId: d.servicioId || null,
            recargaId: d.recargaId || null,
            fecha: fechaMillis(d.fecha),
          };
        }),
      };
    }, {readOnly: true});
  }

  function resumirRecarga(doc, admin) {
    const d = doc.data();

    const resultado = {
      recargaId: doc.id,
      monto: d.monto,
      estado: d.estado,
      fechaCreacion: fechaMillis(d.fechaCreacion),
      fechaAprobacion: fechaMillis(d.fechaAprobacion),
    };

    if (admin) {
      resultado.mensajeroId = d.mensajeroId;
    }

    return resultado;
  }

  async function consultarRecargas(request) {
    const uid = await validarMensajero(request);

    const resultado = await db.collection(
        "recargas_mensajeros",
    ).where("mensajeroId", "==", uid)
        .orderBy("fechaCreacion", "desc")
        .limit(50).get();

    return {
      recargas: resultado.docs.map(
          (doc) => resumirRecarga(doc, false),
      ),
    };
  }

  async function consultarPendientes(request) {
    if (!request.auth || !esAdministrador(request)) {
      throw new HttpsError(
          "permission-denied", "Acceso administrativo requerido.",
      );
    }

    const resultado = await db.collection(
        "recargas_mensajeros",
    ).where("estado", "==", "pendiente")
        .orderBy("fechaCreacion", "asc")
        .limit(50).get();

    return {
      recargas: resultado.docs.map(
          (doc) => resumirRecarga(doc, true),
      ),
    };
  }

  return {
    consultarBilletera,
    consultarRecargas,
    consultarPendientes,
  };
}

module.exports = {crearConsultasBilletera};