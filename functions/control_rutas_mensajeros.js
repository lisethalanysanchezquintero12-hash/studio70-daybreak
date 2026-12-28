"use strict";

const COOLDOWN_MS = 15000;
const LIMITE_DIA = 100;

/**
 * Construye el control independiente de rutas.
 * @param {Object} db Firestore.
 * @param {Object} HttpsError Errores callable.
 * @return {Function} Controlador de consumo.
 */
function crearControlRutas(db, HttpsError) {
  return async function controlarConsumoRutas(uid) {
    if (typeof uid !== "string" || !uid) {
      throw new HttpsError("unauthenticated", "Sesion requerida.");
    }

    const ahora = Date.now();
    const dia = new Date(
        ahora - 5 * 60 * 60 * 1000,
    ).toISOString().slice(0, 10);

    const ref = db.collection(
        "control_rutas_mensajeros",
    ).doc(uid);

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const actual = snap.data() || {};

      const total = actual.dia === dia ?
        actual.totalDia || 0 : 0;

      const ultima = Number.isSafeInteger(actual.ultimaConsultaMs) ?
        actual.ultimaConsultaMs : 0;

      if (total >= LIMITE_DIA) {
        throw new HttpsError(
            "resource-exhausted",
            "Limite diario de rutas alcanzado.",
        );
      }

      if (ahora - ultima < COOLDOWN_MS) {
        throw new HttpsError(
            "resource-exhausted",
            "Espera antes de actualizar tu ruta.",
        );
      }

      tx.set(ref, {
        dia,
        totalDia: total + 1,
        ultimaConsultaMs: ahora,
      });
    });
  };
}

module.exports = {crearControlRutas, COOLDOWN_MS, LIMITE_DIA};
