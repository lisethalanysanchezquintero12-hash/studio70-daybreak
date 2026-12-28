"use strict";

const {createHash} = require("node:crypto");

const ACTIVOS = new Set(["asignado", "recogido", "en_camino"]);
const FINALES = new Set(["entregado", "cancelado"]);
const RAZONES = new Set([
  "acoso", "amenaza", "spam", "contenido_inapropiado", "otro",
]);
const VERSION_NORMAS = 1;
const MAX_TEXTO = 1000;
const MAX_MINUTO = 15;
const MAX_DIA = 300;
const MAX_CHAT = 500;
const MAX_REPORTES_DIA = 10;
const COLECCIONES = Object.freeze({
  chats: "chat_servicios_v1",
  normas: "chat_normas_v1",
  bloqueos: "chat_bloqueos_v1",
  limites: "chat_limites_v1",
  reportes: "chat_reportes_v1",
});

/** Motor de chat. No inicia Firebase ni exporta endpoints publicos.
 * @param {Object} db Firestore.
 * @param {Object} opciones Dependencias y proteccion de entorno.
 * @return {Object} Operaciones privadas del chat.
 */
function crearOperacionesChat(db, opciones) {
  const {
    HttpsError,
    serverTimestamp,
    verificarEntorno,
    now = Date.now,
  } = opciones;
  if (!db || typeof db.runTransaction !== "function" ||
      typeof HttpsError !== "function" ||
      typeof serverTimestamp !== "function" ||
      typeof verificarEntorno !== "function") {
    throw new TypeError("Dependencias del chat incompletas.");
  }

  const fail = (code, message) => {
    throw new HttpsError(code, message);
  };

  const uidValido = (uid) => typeof uid === "string" &&
    uid.length > 0 && uid.length <= 128 &&
    !uid.includes("/") && uid !== "." && uid !== "..";

  const digest = (...parts) => createHash("sha256")
      .update(JSON.stringify(parts), "utf8").digest("hex");

  const ref = (coleccion, id) => db.collection(coleccion).doc(id);

  const datos = (request, campos) => {
    verificarEntorno(db);
    if (!uidValido(request?.auth?.uid)) {
      fail("unauthenticated", "Debes iniciar sesion.");
    }
    const body = request.data;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).length !== campos.length ||
        !campos.every((k) => Object.hasOwn(body, k))) {
      fail("invalid-argument", "Datos del chat no validos.");
    }
    if (typeof body.servicioId !== "string" ||
        !/^[a-zA-Z0-9]{20}$/.test(body.servicioId)) {
      fail("invalid-argument", "Servicio no valido.");
    }
    return body;
  };

  const clienteActivo = (perfil, uid) =>
    perfil?.uid === uid && perfil.activo === true;

  const mensajeroActivo = (perfil) =>
    perfil?.activo === true && perfil.rol === "mensajero";

  const clienteAutenticado = (auth) =>
    auth.token?.email_verified === true &&
    auth.token?.firebase?.sign_in_provider === "password";

  const participantes = async (tx, request, servicioId) => {
    const uid = request.auth.uid;
    const solicitudSnap = await tx.get(ref("solicitudes", servicioId));
    const solicitud = solicitudSnap.data();
    // Respuesta identica para servicio inexistente o ajeno.
    if (!solicitud || !uidValido(solicitud.usuarioId) ||
        !uidValido(solicitud.mensajeroId) ||
        solicitud.usuarioId === solicitud.mensajeroId ||
        (!ACTIVOS.has(solicitud.estado) && !FINALES.has(solicitud.estado)) ||
        (uid !== solicitud.usuarioId && uid !== solicitud.mensajeroId)) {
      fail("permission-denied", "Chat no autorizado.");
    }
    const cliente = uid === solicitud.usuarioId;
    const c = await tx.get(ref("clientes", solicitud.usuarioId));
    const m = await tx.get(ref("mensajeros", solicitud.mensajeroId));
    const cActivo = clienteActivo(c.data(), solicitud.usuarioId);
    const mActivo = mensajeroActivo(m.data());
    if (cliente ? (!cActivo || !clienteAutenticado(request.auth)) : !mActivo) {
      fail("permission-denied", "Cuenta no habilitada para el chat.");
    }
    return {
      uid,
      otro: cliente ? solicitud.mensajeroId : solicitud.usuarioId,
      rol: cliente ? "cliente" : "mensajero",
      estado: solicitud.estado,
      ambosActivos: cActivo && mActivo,
      abierto: ACTIVOS.has(solicitud.estado),
    };
  };

  const normaRef = (uid) => ref(COLECCIONES.normas, digest(uid));
  const bloqueoRef = (uid, otro) =>
    ref(COLECCIONES.bloqueos, digest(uid, otro));

  const leerContexto = async (tx, p) => {
    const norma = await tx.get(normaRef(p.uid));
    const propio = await tx.get(bloqueoRef(p.uid, p.otro));
    const ajeno = await tx.get(bloqueoRef(p.otro, p.uid));
    return {
      aceptaNormas: norma.data()?.version === VERSION_NORMAS,
      bloqueadoPorMi: propio.exists,
      bloqueado: propio.exists || ajeno.exists,
    };
  };

  const chatRef = (servicioId) => ref(COLECCIONES.chats, servicioId);
  const mensajeRef = (servicioId, mensajeId) =>
    chatRef(servicioId).collection("mensajes").doc(mensajeId);

  const diaColombia = (ms) =>
    new Date(ms - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const entero = (valor, maximo) =>
    Number.isSafeInteger(valor) && valor >= 0 && valor <= maximo;

  const calcularLimites = (anterior, ms) => {
    const minuto = Math.floor(ms / 60000);
    const dia = diaColombia(ms);
    if (anterior && (
      !Number.isSafeInteger(anterior.minuto) ||
      anterior.minuto > minuto ||
      typeof anterior.dia !== "string" || anterior.dia > dia ||
      !entero(anterior.totalMinuto, MAX_MINUTO) ||
      !entero(anterior.totalDia, MAX_DIA)
    )) {
      fail("failed-precondition", "Limite de chat no disponible.");
    }
    const totalMinuto = anterior?.minuto === minuto ?
      anterior.totalMinuto : 0;
    const totalDia = anterior?.dia === dia ? anterior.totalDia : 0;
    if (totalMinuto >= MAX_MINUTO || totalDia >= MAX_DIA) {
      fail("resource-exhausted", "Limite de mensajes alcanzado.");
    }
    return {minuto, dia, totalMinuto: totalMinuto + 1, totalDia: totalDia + 1};
  };

  const consultarEstado = async (request) => {
    const {servicioId} = datos(request, ["servicioId"]);
    return db.runTransaction(async (tx) => {
      const p = await participantes(tx, request, servicioId);
      const c = await leerContexto(tx, p);
      return {
        exitoso: true,
        servicioId,
        estadoServicio: p.estado,
        rol: p.rol,
        versionNormas: VERSION_NORMAS,
        aceptaNormas: c.aceptaNormas,
        bloqueado: c.bloqueado,
        bloqueadoPorMi: c.bloqueadoPorMi,
        puedeEnviar: p.abierto && p.ambosActivos &&
            c.aceptaNormas && !c.bloqueado,
      };
    });
  };

  const aceptarNormas = async (request) => {
    const {servicioId, version} = datos(request, ["servicioId", "version"]);
    if (version !== VERSION_NORMAS) {
      fail("invalid-argument", "Version de normas no valida.");
    }
    return db.runTransaction(async (tx) => {
      const p = await participantes(tx, request, servicioId);
      const n = normaRef(p.uid);
      const existente = await tx.get(n);
      if (existente.data()?.version !== VERSION_NORMAS) {
        tx.set(n, {version, usuarioId: p.uid, fecha: serverTimestamp()});
      }
      return {exitoso: true, version};
    });
  };

  const enviar = async (request) => {
    const {servicioId, idCliente, texto: entrada} = datos(
        request, ["servicioId", "idCliente", "texto"],
    );
    if (typeof idCliente !== "string" ||
        !/^[a-zA-Z0-9_-]{16,80}$/.test(idCliente) ||
        typeof entrada !== "string" || entrada.length > MAX_TEXTO * 2) {
      fail("invalid-argument", "Mensaje no valido.");
    }
    const texto = entrada.normalize("NFC").trim();
    // Rechazar controles y conservar saltos de linea y tabulaciones.
    const controles = Array.from(texto).some((caracter) => {
      const codigo = caracter.codePointAt(0);
      return (codigo < 32 && ![9, 10, 13].includes(codigo)) ||
        codigo === 127;
    });
    if (!texto || texto.length > MAX_TEXTO ||
        !texto.isWellFormed() || controles) {
      fail("invalid-argument", "Texto del mensaje no valido.");
    }
    const instante = now();
    return db.runTransaction(async (tx) => {
      const p = await participantes(tx, request, servicioId);
      const mensajeId = digest(p.uid, idCliente);
      const referencia = mensajeRef(servicioId, mensajeId);
      const existente = await tx.get(referencia);
      if (existente.exists) {
        const previo = existente.data();
        if (previo.remitenteId !== p.uid || previo.texto !== texto) {
          fail("already-exists", "Identificador de mensaje ya utilizado.");
        }
        // Un reintento no crea un mensaje ni consume cuota nuevamente.
        return {exitoso: true, mensajeId, duplicado: true,
          secuencia: previo.secuencia};
      }
      const c = await leerContexto(tx, p);
      if (!p.abierto || !p.ambosActivos || c.bloqueado || !c.aceptaNormas) {
        fail("failed-precondition", "Envio de mensajes no disponible.");
      }
      const limiteRef = ref(COLECCIONES.limites, digest("envios", p.uid));
      const limite = await tx.get(limiteRef);
      const chat = chatRef(servicioId);
      const chatSnap = await tx.get(chat);
      const actual = chatSnap.exists ? chatSnap.data().numeroMensajes : 0;
      if (!entero(actual, MAX_CHAT)) {
        fail("failed-precondition", "Conversacion no disponible.");
      }
      if (actual >= MAX_CHAT) {
        fail("resource-exhausted", "Limite de mensajes del servicio.");
      }
      const cuotas = calcularLimites(limite.data(), instante);
      const secuencia = actual + 1;
      // Todas las lecturas ocurren antes de las escrituras.
      tx.create(referencia, {
        remitenteId: p.uid,
        rolRemitente: p.rol,
        texto,
        secuencia,
        fecha: serverTimestamp(),
      });
      tx.set(chat, {
        servicioId,
        numeroMensajes: secuencia,
        ultimaActividad: serverTimestamp(),
      }, {merge: true});
      // Aviso privado del receptor, atomico con el mensaje.
      const rolAviso = p.rol === "cliente" ? "mensajero" : "cliente";
      const aviso = ref("chat_avisos_v1", p.otro)
          .collection(rolAviso).doc(servicioId);
      tx.set(aviso, {servicioId, secuencia, fecha: serverTimestamp()});
      tx.set(limiteRef, cuotas);
      return {exitoso: true, mensajeId, duplicado: false, secuencia};
    });
  };

  const bloquear = async (request) => {
    const {servicioId, bloquear: activar} = datos(
        request, ["servicioId", "bloquear"],
    );
    if (typeof activar !== "boolean") {
      fail("invalid-argument", "Accion de bloqueo no valida.");
    }
    return db.runTransaction(async (tx) => {
      const p = await participantes(tx, request, servicioId);
      const propio = bloqueoRef(p.uid, p.otro);
      const actual = await tx.get(propio);
      if (activar && !actual.exists) {
        tx.create(propio, {
          usuarioId: p.uid, usuarioBloqueadoId: p.otro,
          servicioOrigenId: servicioId, fecha: serverTimestamp(),
        });
      } else if (!activar && actual.exists) {
        tx.delete(propio);
      }
      // No se modifica la solicitud, el rastreo ni la billetera.
      return {exitoso: true, bloqueadoPorMi: activar};
    });
  };

  const reportar = async (request) => {
    const {servicioId, mensajeId, motivo} = datos(
        request, ["servicioId", "mensajeId", "motivo"],
    );
    if (typeof mensajeId !== "string" || !/^[a-f0-9]{64}$/.test(mensajeId) ||
        !RAZONES.has(motivo)) {
      fail("invalid-argument", "Reporte no valido.");
    }
    const dia = diaColombia(now());
    return db.runTransaction(async (tx) => {
      const p = await participantes(tx, request, servicioId);
      const mensaje = await tx.get(mensajeRef(servicioId, mensajeId));
      if (!mensaje.exists || mensaje.data().remitenteId !== p.otro) {
        fail("permission-denied", "Mensaje no autorizado para reporte.");
      }
      const reporteId = digest(servicioId, mensajeId, p.uid);
      const reporte = ref(COLECCIONES.reportes, reporteId);
      const previo = await tx.get(reporte);
      if (previo.exists) {
        return {exitoso: true, reporteId, duplicado: true};
      }
      const limiteRef = ref(COLECCIONES.limites, digest("reportes", p.uid));
      const limite = await tx.get(limiteRef);
      const anterior = limite.data();
      if (anterior && (typeof anterior.dia !== "string" ||
          anterior.dia > dia || !entero(anterior.total, MAX_REPORTES_DIA))) {
        fail("failed-precondition", "Limite de reportes no disponible.");
      }
      const total = anterior?.dia === dia ? anterior.total : 0;
      if (total >= MAX_REPORTES_DIA) {
        fail("resource-exhausted", "Limite de reportes alcanzado.");
      }
      tx.create(reporte, {
        servicioId, mensajeId, denuncianteId: p.uid,
        denunciadoId: p.otro, motivo, estado: "pendiente",
        fecha: serverTimestamp(),
      });
      tx.set(limiteRef, {dia, total: total + 1});
      return {exitoso: true, reporteId, duplicado: false};
    });
  };

  return Object.freeze({
    consultarEstado, aceptarNormas, enviar, bloquear, reportar,
  });
}

module.exports = {crearOperacionesChat};
