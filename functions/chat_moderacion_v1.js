"use strict";

const {createHash} = require("node:crypto");
const ID = /^[a-f0-9]{64}$/;
const SID = /^[a-zA-Z0-9]{20}$/;
const ESTADOS = new Set(["pendiente", "confirmado", "descartado"]);
const MOTIVOS = new Set([
  "acoso", "amenaza", "spam", "contenido_inapropiado", "otro",
]);
const uidValido = (v) => typeof v === "string" && v.length > 0 &&
  v.length <= 128 && !v.includes("/") && v !== "." && v !== "..";
const fechaMs = (v) => {
  const n = typeof v?.toMillis === "function" ? v.toMillis() : NaN;
  return Number.isFinite(n) && n >= 0 &&
    Number.isSafeInteger(Math.floor(n)) ? Math.floor(n) : null;
};

/**
 * Moderacion privada: solo reportes y su mensaje asociado.
 * @param {Object} db Firestore.
 * @param {Object} opciones Dependencias protegidas.
 * @return {Object} Operaciones de moderacion.
 */
function crearModeracionChat(db, opciones) {
  const {HttpsError, verificarEntorno, adminUid,
    serverTimestamp, documentId} = opciones;
  if (!db || typeof db.runTransaction !== "function" ||
      !uidValido(adminUid) || !documentId ||
      [HttpsError, verificarEntorno, serverTimestamp]
          .some((f) => typeof f !== "function")) {
    throw new TypeError("Dependencias de moderacion incompletas.");
  }
  const fail = (code, message) => {
    throw new HttpsError(code, message);
  };
  const datos = (request, campos) => {
    verificarEntorno(db);
    if (!request?.auth) fail("unauthenticated", "Inicia sesion.");
    if (request.auth.uid !== adminUid ||
        request.auth.token?.firebase?.sign_in_provider !== "password") {
      fail("permission-denied", "Acceso administrativo requerido.");
    }
    const d = request.data;
    if (!d || typeof d !== "object" || Array.isArray(d) ||
        Object.keys(d).length !== campos.length ||
        !campos.every((k) => Object.hasOwn(d, k))) {
      fail("invalid-argument", "Solicitud de moderacion no valida.");
    }
    return d;
  };
  const idValido = (id) => typeof id === "string" && ID.test(id);
  const reportes = () => db.collection("chat_reportes_v1");
  const validarReporte = (snap) => {
    if (!snap.exists) fail("not-found", "Reporte no encontrado.");
    const r = snap.data();
    if (!idValido(snap.id) || typeof r.servicioId !== "string" ||
        !SID.test(r.servicioId) || !idValido(r.mensajeId) ||
        !uidValido(r.denuncianteId) || !uidValido(r.denunciadoId) ||
        r.denuncianteId === r.denunciadoId ||
        !MOTIVOS.has(r.motivo) || !ESTADOS.has(r.estado) ||
        fechaMs(r.fecha) === null ||
        createHash("sha256").update(JSON.stringify([
          r.servicioId, r.mensajeId, r.denuncianteId,
        ])).digest("hex") !== snap.id) {
      fail("failed-precondition", "Reporte inconsistente.");
    }
    if (r.estado !== "pendiente" &&
        (!uidValido(r.resueltoPor) || typeof r.notaResolucion !== "string" ||
        !r.notaResolucion.trim() || r.notaResolucion.length > 500 ||
        fechaMs(r.fechaResolucion) === null)) {
      fail("failed-precondition", "Resolucion inconsistente.");
    }
    return r;
  };
  const resumen = (snap, r) => ({
    reporteId: snap.id, servicioId: r.servicioId,
    estado: r.estado, motivo: r.motivo, fechaMs: fechaMs(r.fecha),
  });

  const listar = async (request) => {
    const {estado, limite, cursor} = datos(
        request, ["estado", "limite", "cursor"],
    );
    if (!ESTADOS.has(estado) || !Number.isSafeInteger(limite) ||
        limite < 1 || limite > 30 ||
        (cursor !== null && !idValido(cursor))) {
      fail("invalid-argument", "Paginacion no valida.");
    }
    let q = reportes().where("estado", "==", estado).orderBy(documentId);
    if (cursor !== null) q = q.startAfter(cursor);
    const snap = await q.limit(limite + 1).get();
    const docs = snap.docs.slice(0, limite);
    return {
      exitoso: true,
      reportes: docs.map((d) => resumen(d, validarReporte(d))),
      siguienteCursor: snap.docs.length > limite ?
        docs[docs.length - 1].id : null,
    };
  };

  const leerMensaje = async (tx, r) => {
    const s = await tx.get(db.collection("chat_servicios_v1")
        .doc(r.servicioId).collection("mensajes").doc(r.mensajeId));
    const m = s.data();
    if (!s.exists || !m || m.remitenteId !== r.denunciadoId ||
        typeof m.texto !== "string" || m.texto.length > 1000 ||
        !["cliente", "mensajero"].includes(m.rolRemitente) ||
        !Number.isSafeInteger(m.secuencia) ||
        m.secuencia < 1 || m.secuencia > 500 ||
        fechaMs(m.fecha) === null) {
      fail("failed-precondition", "Evidencia no disponible.");
    }
    return m;
  };
  const consultar = async (request) => {
    const {reporteId} = datos(request, ["reporteId"]);
    if (!idValido(reporteId)) fail("invalid-argument", "ID no valido.");
    return db.runTransaction(async (tx) => {
      const s = await tx.get(reportes().doc(reporteId));
      const r = validarReporte(s);
      const m = await leerMensaje(tx, r);
      return {
        exitoso: true,
        reporte: {
          ...resumen(s, r),
          mensajeId: r.mensajeId,
          denuncianteId: r.denuncianteId,
          denunciadoId: r.denunciadoId,
          texto: m.texto, rolRemitente: m.rolRemitente,
          fechaMensajeMs: fechaMs(m.fecha),
          resolucion: r.estado === "pendiente" ? null : {
            adminId: r.resueltoPor, nota: r.notaResolucion,
            fechaMs: fechaMs(r.fechaResolucion),
          },
        },
      };
    });
  };

  const resolver = async (request) => {
    const {reporteId, decision, nota: entrada} = datos(
        request, ["reporteId", "decision", "nota"],
    );
    if (!idValido(reporteId) ||
        !["confirmado", "descartado"].includes(decision) ||
        typeof entrada !== "string" || entrada.length > 1000) {
      fail("invalid-argument", "Resolucion no valida.");
    }
    const nota = entrada.normalize("NFC").trim();
    if (!nota || nota.length > 500 || !nota.isWellFormed() ||
        Array.from(nota).some((c) => {
          const n = c.codePointAt(0);
          return (n < 32 && ![9, 10, 13].includes(n)) || n === 127;
        })) {
      fail("invalid-argument", "Nota de resolucion no valida.");
    }
    return db.runTransaction(async (tx) => {
      const ref = reportes().doc(reporteId);
      const r = validarReporte(await tx.get(ref));
      if (r.estado !== "pendiente") {
        if (r.estado === decision && r.notaResolucion === nota &&
            r.resueltoPor === request.auth.uid) {
          return {exitoso: true, reporteId, estado: decision, duplicado: true};
        }
        fail("failed-precondition", "El reporte ya tiene una resolucion.");
      }
      await leerMensaje(tx, r);
      tx.update(ref, {
        estado: decision, resueltoPor: request.auth.uid,
        notaResolucion: nota, fechaResolucion: serverTimestamp(),
      });
      return {exitoso: true, reporteId, estado: decision, duplicado: false};
    });
  };
  return Object.freeze({listar, consultar, resolver});
}

module.exports = {crearModeracionChat};
