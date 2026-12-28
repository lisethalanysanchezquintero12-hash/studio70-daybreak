"use strict";
const {createHash} = require("node:crypto");

/**
 * Calificaciones privadas de servicios entregados.
 * @param {Object} db Firestore.
 * @param {Object} deps Dependencias.
 * @return {Object} Operaciones.
 */
function crearCalificaciones(db, deps) {
  const {HttpsError, verificarEntorno, serverTimestamp} = deps;
  const fail = (code, msg) => {
    throw new HttpsError(code, msg);
  };
  const validUid = (uid) => typeof uid === "string" &&
    uid.length > 0 && uid.length <= 128 &&
    !uid.includes("/") && uid !== "." && uid !== "..";
  const hash = (...parts) => createHash("sha256")
      .update(JSON.stringify(parts)).digest("hex");
  const ref = (c, id) => db.collection(c).doc(id);
  const rating = (n) => Number.isInteger(n) && n >= 1 && n <= 5;
  const aggregate = (snap) => {
    if (!snap.exists) return {cantidad: 0, suma: 0};
    const {cantidad, suma} = snap.data();
    if (!Number.isSafeInteger(cantidad) || cantidad < 1 ||
        !Number.isSafeInteger(suma) || suma < cantidad ||
        suma > cantidad * 5 || cantidad >= Number.MAX_SAFE_INTEGER / 5) {
      fail("failed-precondition", "Resumen inconsistente.");
    }
    return {cantidad, suma};
  };
  const execute = async (request, guardar) => {
    verificarEntorno(db);
    const uid = request.auth?.uid;
    if (!validUid(uid) ||
        request.auth.token?.firebase?.sign_in_provider !== "password") {
      fail("unauthenticated", "Inicia sesion con tu cuenta.");
    }
    const d = request.data;
    const keys = guardar ? ["servicioId", "estrellas"] : ["servicioId"];
    if (!d || typeof d !== "object" || Array.isArray(d) ||
        Object.keys(d).length !== keys.length ||
        !keys.every((k) => Object.hasOwn(d, k)) ||
        typeof d.servicioId !== "string" ||
        !/^[A-Za-z0-9]{20}$/.test(d.servicioId) ||
        (guardar && !rating(d.estrellas))) {
      fail("invalid-argument", "Calificacion no valida.");
    }
    return db.runTransaction(async (tx) => {
      const s = (await tx.get(ref("solicitudes", d.servicioId))).data();
      if (!s || !validUid(s.usuarioId) || !validUid(s.mensajeroId) ||
          s.usuarioId === s.mensajeroId ||
          (uid !== s.usuarioId && uid !== s.mensajeroId)) {
        fail("permission-denied", "Servicio no autorizado.");
      }
      const cliente = uid === s.usuarioId;
      const rol = cliente ? "cliente" : "mensajero";
      const otroRol = cliente ? "mensajero" : "cliente";
      const otro = cliente ? s.mensajeroId : s.usuarioId;
      const perfil = (await tx.get(ref(cliente ? "clientes" :
        "mensajeros", uid))).data();
      if (!perfil || perfil.activo !== true ||
          (cliente ? perfil.uid !== uid ||
            request.auth.token?.email_verified !== true :
            perfil.rol !== "mensajero")) {
        fail("permission-denied", "Cuenta no habilitada.");
      }
      if (s.estado !== "entregado") {
        fail("failed-precondition", "Servicio aun no entregado.");
      }
      const votoRef = ref("calificaciones_v1", hash(d.servicioId, rol));
      const propioRef = ref("calificaciones_resumen_v1", hash(uid, rol));
      const otroRef = ref("calificaciones_resumen_v1", hash(otro, otroRol));
      const voto = await tx.get(votoRef);
      const propio = aggregate(await tx.get(propioRef));
      let estrellas = voto.exists ? voto.data().estrellas : null;
      if (voto.exists && (!rating(estrellas) ||
          voto.data().autorUid !== uid ||
          voto.data().destinatarioUid !== otro ||
          voto.data().servicioId !== d.servicioId ||
          voto.data().rolAutor !== rol)) {
        fail("failed-precondition", "Registro inconsistente.");
      }
      if (guardar && voto.exists && estrellas !== d.estrellas) {
        fail("already-exists", "La calificacion ya fue registrada.");
      }
      if (guardar && !voto.exists) {
        const a = aggregate(await tx.get(otroRef));
        estrellas = d.estrellas;
        tx.create(votoRef, {
          servicioId: d.servicioId, rolAutor: rol,
          autorUid: uid, destinatarioUid: otro, estrellas,
          fecha: serverTimestamp(),
        });
        tx.set(otroRef, {cantidad: a.cantidad + 1,
          suma: a.suma + estrellas, fecha: serverTimestamp()});
      }
      // No revelar votos individuales ajenos. Solo mostrar el promedio
      // recibido despues de que el usuario haya registrado su voto.
      return {exitoso: true, servicioId: d.servicioId, rol, estrellas,
        recibidas: estrellas === null ? null : propio.cantidad,
        promedio: estrellas === null || propio.cantidad === 0 ? null :
          Math.round(propio.suma * 100 / propio.cantidad) / 100};
    });
  };
  return {
    consultar: (request) => execute(request, false),
    guardar: (request) => execute(request, true),
  };
}

module.exports = {crearCalificaciones};
