"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {FieldValue} = require("firebase-admin/firestore");
const {validarRecarga, acreditar} = require("./billetera_mensajeros");

/**
 * Comprueba el formato del identificador de recarga.
 * @param {string} id Identificador recibido.
 */
function idValido(id) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{20,80}$/.test(id)) {
    throw new HttpsError("invalid-argument", "Identificador invalido.");
  }
}

/**
 * Crea las operaciones transaccionales de recarga.
 * @param {Object} db Instancia de Firestore.
 * @param {Function} esAdministrador Validador administrativo.
 * @return {Object} Operaciones de recarga.
 */
function crearOperacionesRecarga(db, esAdministrador) {
  /**
   * Registra una solicitud de recarga idempotente.
   * @param {Object} request Solicitud autenticada.
   * @return {Promise<Object>} Estado de la recarga.
   */
  async function solicitar(request) {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Inicia sesion.");
    const {recargaId, monto} = request.data || {};
    idValido(recargaId);
    try {
      validarRecarga(monto);
    } catch (_) {
      throw new HttpsError("invalid-argument", "Monto invalido.");
    }
    const ref = db.collection("recargas_mensajeros").doc(recargaId);
    const perfil = db.collection("mensajeros").doc(uid);
    return db.runTransaction(async (tx) => {
      const p = await tx.get(perfil);
      const r = await tx.get(ref);
      if (!p.exists || p.data().activo !== true ||
          p.data().rol !== "mensajero") {
        throw new HttpsError("permission-denied", "Cuenta no habilitada.");
      }
      if (r.exists) {
        const d = r.data();
        if (d.mensajeroId !== uid || d.monto !== monto) {
          throw new HttpsError("already-exists", "Identificador ocupado.");
        }
        return {recargaId, estado: d.estado};
      }
      tx.create(ref, {
        mensajeroId: uid, monto, estado: "pendiente",
        fechaCreacion: FieldValue.serverTimestamp(),
      });
      return {recargaId, estado: "pendiente"};
    });
  }

  /**
   * Aprueba y acredita una recarga en una transaccion.
   * @param {Object} request Solicitud administrativa.
   * @return {Promise<Object>} Estado de aprobacion.
   */
  async function aprobar(request) {
    if (!request.auth || !esAdministrador(request)) {
      throw new HttpsError(
          "permission-denied", "Acceso administrativo requerido.",
      );
    }
    const {recargaId, referenciaBancaria} = request.data || {};
    idValido(recargaId);

    if (typeof referenciaBancaria !== "string" ||
        referenciaBancaria.length > 120) {
      throw new HttpsError(
          "invalid-argument", "Referencia bancaria requerida.",
      );
    }

    const referencia = referenciaBancaria.trim()
        .toUpperCase().replace(/[\s-]+/g, "");

    if (!/^[A-Z0-9]{6,80}$/.test(referencia)) {
      throw new HttpsError(
          "invalid-argument", "Referencia bancaria invalida.",
      );
    }

    const pagoRef = db.collection(
        "referencias_pagos_billetera",
    ).doc(referencia);
    const ref = db.collection("recargas_mensajeros").doc(recargaId);
    const mov = db.collection("movimientos_billetera")
        .doc("recarga_" + recargaId);
    return db.runTransaction(async (tx) => {
      const r = await tx.get(ref);
      if (!r.exists) throw new HttpsError("not-found", "Recarga inexistente.");
      const d = r.data();
      if (d.estado === "aprobada") {
        if (d.referenciaBancaria !== referencia) {
          throw new HttpsError(
              "failed-precondition", "La recarga ya fue aprobada.",
          );
        }
        return {recargaId, estado: "aprobada"};
      }
      if (d.estado !== "pendiente") {
        throw new HttpsError("failed-precondition", "Recarga no pendiente.");
      }
      const uid = d.mensajeroId;
      if (typeof uid !== "string" || !uid || uid.includes("/")) {
        throw new HttpsError("failed-precondition", "Mensajero invalido.");
      }
      const wallet = db.collection("billeteras_mensajeros").doc(uid);
      const w = await tx.get(wallet);
      const m = await tx.get(mov);
      const pago = await tx.get(pagoRef);

      if (pago.exists) {
        throw new HttpsError(
            "already-exists", "Este pago ya fue registrado.",
        );
      }
      if (m.exists) {
        throw new HttpsError(
            "failed-precondition", "Movimiento existente.",
        );
      }
      let saldo;
      try {
        saldo = acreditar(
            w.exists ? w.data().saldo : 0,
            validarRecarga(d.monto),
        );
      } catch (_) {
        throw new HttpsError("failed-precondition", "Importes inconsistentes.");
      }
      tx.set(wallet, {
        saldo,
        ultimaActualizacion: FieldValue.serverTimestamp(),
      }, {merge: true});
      tx.create(mov, {
        mensajeroId: uid, tipo: "recarga", monto: d.monto,
        recargaId, saldoPosterior: saldo, fecha: FieldValue.serverTimestamp(),
      });
      tx.create(pagoRef, {
        recargaId,
        mensajeroId: uid,
        monto: d.monto,
        aprobadoPor: request.auth.uid,
        fecha: FieldValue.serverTimestamp(),
      });

      tx.update(ref, {
        referenciaBancaria: referencia,
        estado: "aprobada", aprobadoPor: request.auth.uid,
        fechaAprobacion: FieldValue.serverTimestamp(),
      });
      return {recargaId, estado: "aprobada"};
    });
  }
  return {solicitar, aprobar};
}

module.exports = {crearOperacionesRecarga};
