"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const {crearOperacionesChat} = require("./chat_servicios_v1");

const A = "A".repeat(20);
const B = "B".repeat(20);
const C = "cliente_prueba";
const M = "mensajero_prueba";
const X = "tercero_prueba";

class ErrorPrueba extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// Firestore simulado: comprueba rutas y lecturas antes de escrituras.
// No pretende demostrar la concurrencia real del emulador.
function base() {
  const docs = new Map([
    ["solicitudes/" + A, {usuarioId: C, mensajeroId: M, estado: "asignado"}],
    ["solicitudes/" + B, {usuarioId: C, mensajeroId: M, estado: "recogido"}],
    ["clientes/" + C, {uid: C, activo: true}],
    ["mensajeros/" + M, {rol: "mensajero", activo: true}],
  ]);
  const copiar = (v) => structuredClone(v);
  const col = (ruta) => ({
    doc: (id) => ({
      path: ruta + "/" + id,
      collection: (nombre) => col(ruta + "/" + id + "/" + nombre),
    }),
  });
  const db = {
    collection: col,
    async runTransaction(action) {
      const writes = [];
      const tx = {
        async get(r) {
          assert.equal(writes.length, 0, "Lectura despues de escritura");
          return {exists: docs.has(r.path), data: () => copiar(docs.get(r.path))};
        },
        create(r, v) {
          writes.push(["crear", r.path, copiar(v)]);
        },
        set(r, v, o) {
          writes.push(["set", r.path, copiar(v), o]);
        },
        delete(r) {
          writes.push(["borrar", r.path]);
        },
      };
      const result = await action(tx);
      const next = new Map(docs);
      for (const [op, path, v, o] of writes) {
        if (op === "crear") {
          assert.equal(next.has(path), false, "Documento ya existente");
          next.set(path, v);
        } else if (op === "borrar") {
          next.delete(path);
        } else {
          next.set(path, o?.merge ? {...next.get(path), ...v} : v);
        }
      }
      docs.clear();
      for (const [key, value] of next) docs.set(key, value);
      return result;
    },
  };
  let ms = Date.UTC(2026, 11, 23, 12);
  let permitido = true;
  const ops = crearOperacionesChat(db, {
    HttpsError: ErrorPrueba, serverTimestamp: () => "SERVER_TIMESTAMP",
    now: () => ms,
    verificarEntorno() {
      if (!permitido) throw new ErrorPrueba("failed-precondition", "Entorno");
    },
  });
  const req = (uid, data) => ({
    auth: {uid, token: {email_verified: true, firebase: {sign_in_provider: "password"}}},
    data,
  });
  const normas = (uid, sid = A) =>
    ops.aceptarNormas(req(uid, {servicioId: sid, version: 1}));
  const send = (uid, text = "Hola", id = "mensaje_unico_0001", sid = A) =>
    ops.enviar(req(uid, {servicioId: sid, idCliente: id, texto: text}));
  const status = (uid, sid = A) => ops.consultarEstado(req(uid, {servicioId: sid}));
  const block = (uid, value, sid = A) => ops.bloquear(req(uid, {
    servicioId: sid, bloquear: value,
  }));
  const report = (uid, mid, sid = A, motivo = "acoso") =>
    ops.reportar(req(uid, {servicioId: sid, mensajeId: mid, motivo}));
  const state = (estado) => docs.set("solicitudes/" + A, {
    ...docs.get("solicitudes/" + A), estado,
  });
  const paths = (prefix) => [...docs.keys()].filter((k) => k.startsWith(prefix));
  return {db, docs, ops, req, normas, send, status, block, report, state,
    paths, avanzar: (delta) => { ms += delta; },
    denegarEntorno: () => { permitido = false; }};
}

const rechaza = async (p, code) => assert.rejects(p, {code});

test("entorno no autorizado falla antes de operar", async () => {
  const f = base();
  f.denegarEntorno();
  await rechaza(f.status(C), "failed-precondition");
  assert.equal(f.docs.size, 4);
});

test("participantes y estados reales", async () => {
  const f = base();
  assert.equal((await f.status(C)).rol, "cliente");
  assert.equal((await f.status(M)).rol, "mensajero");
  assert.equal((await f.status(C)).puedeEnviar, false);
  await rechaza(f.status(X), "permission-denied");
  await rechaza(f.status(C, "Z".repeat(20)), "permission-denied");
  await f.normas(C);
  for (const estado of ["asignado", "recogido", "en_camino"]) {
    f.state(estado);
    assert.equal((await f.status(C)).puedeEnviar, true);
  }
  f.state("pendiente");
  await rechaza(f.status(C), "permission-denied");
});

test("autenticacion, contrato de cliente y datos exactos", async () => {
  const f = base();
  await rechaza(f.ops.consultarEstado({data: {servicioId: A}}), "unauthenticated");
  const r = f.req(C, {servicioId: A});
  r.auth.token.email_verified = false;
  await rechaza(f.ops.consultarEstado(r), "permission-denied");
  r.auth.token.email_verified = true;
  r.auth.token.firebase.sign_in_provider = "anonymous";
  await rechaza(f.ops.consultarEstado(r), "permission-denied");
  await rechaza(f.ops.consultarEstado(f.req(C, {
    servicioId: A, rol: "admin",
  })), "invalid-argument");
  await rechaza(f.status(C, "../invalido"), "invalid-argument");
});

test("consentimiento obligatorio y versionado", async () => {
  const f = base();
  await rechaza(f.send(C), "failed-precondition");
  await rechaza(f.ops.aceptarNormas(f.req(C, {servicioId: A, version: 2})),
      "invalid-argument");
  await f.normas(C);
  await f.normas(C);
  assert.equal(f.paths("chat_normas_v1/").length, 1);
  assert.equal((await f.status(C)).puedeEnviar, true);
  assert.equal((await f.status(M)).puedeEnviar, false);
});

test("mensajes bidireccionales secuenciales y sin campos falsificados", async () => {
  const f = base();
  await f.normas(C);
  await f.normas(M);
  const uno = await f.send(C, " Hola ");
  const dos = await f.send(M, "Listo");
  assert.equal(uno.secuencia, 1);
  assert.equal(dos.secuencia, 2);
  assert.notEqual(uno.mensajeId, dos.mensajeId);
  assert.deepEqual(f.docs.get("chat_servicios_v1/" + A + "/mensajes/" + uno.mensajeId),
      {remitenteId: C, rolRemitente: "cliente", texto: "Hola",
        secuencia: 1, fecha: "SERVER_TIMESTAMP"});
  await rechaza(f.ops.enviar(f.req(C, {
    servicioId: A, idCliente: "mensaje_unico_0002", texto: "Falso", remitenteId: M,
  })), "invalid-argument");
});

test("reintento no duplica mensaje ni cuota y colision rechazada", async () => {
  const f = base();
  await f.normas(C);
  const a = await f.send(C);
  const before = structuredClone(f.docs);
  const b = await f.send(C);
  assert.equal(b.duplicado, true);
  assert.equal(a.mensajeId, b.mensajeId);
  assert.deepEqual(f.docs, before);
  await rechaza(f.send(C, "Otro texto"), "already-exists");
  assert.deepEqual(f.docs, before);
});

test("validacion de mensaje, limite de 1000 y controles", async () => {
  const f = base();
  await f.normas(C);
  for (const input of ["", "  ", "x".repeat(1001), "a\u0000b", "\ud800", 7, {}]) {
    await rechaza(f.send(C, input), "invalid-argument");
  }
  await rechaza(f.send(C, "Hola", "../id"), "invalid-argument");
  assert.equal((await f.send(C, "x".repeat(1000))).exitoso, true);
});

test("cierre por entrega y cancelacion impide nuevos mensajes", async () => {
  const f = base();
  await f.normas(C);
  const a = await f.send(C);
  for (const estado of ["entregado", "cancelado"]) {
    f.state(estado);
    assert.equal((await f.status(C)).puedeEnviar, false);
    await rechaza(f.send(C, "Nuevo", "mensaje_unico_0009"), "failed-precondition");
    const replay = await f.send(C);
    assert.equal(replay.duplicado, true);
    assert.equal(replay.mensajeId, a.mensajeId);
  }
});

test("cuentas suspendidas, perfil inconsistente o contraparte inactiva", async () => {
  const f = base();
  await f.normas(C);
  await f.normas(M);
  f.docs.set("mensajeros/" + M, {rol: "mensajero", activo: false});
  await rechaza(f.send(M), "permission-denied");
  await rechaza(f.send(C), "failed-precondition");
  f.docs.set("mensajeros/" + M, {rol: "mensajero", activo: true});
  f.docs.set("clientes/" + C, {uid: X, activo: true});
  await rechaza(f.send(C), "permission-denied");
  await rechaza(f.send(M), "failed-precondition");
});

test("bloqueo entre usuarios persiste entre servicios y no cancela pedidos", async () => {
  const f = base();
  await f.normas(C);
  await f.normas(M);
  const solicitud = structuredClone(f.docs.get("solicitudes/" + A));
  await f.block(C, true);
  await f.block(C, true);
  assert.equal(f.paths("chat_bloqueos_v1/").length, 1);
  assert.equal((await f.status(M, B)).bloqueado, true);
  await rechaza(f.send(C), "failed-precondition");
  await rechaza(f.send(M, "Hola", "mensaje_unico_0001", B), "failed-precondition");
  await f.block(M, false);
  assert.equal((await f.status(C)).bloqueado, true);
  await f.block(C, false, B);
  assert.equal((await f.status(M)).puedeEnviar, true);
  assert.deepEqual(f.docs.get("solicitudes/" + A), solicitud);
  await rechaza(f.block(X, true), "permission-denied");
});

test("bloqueo bilateral requiere desbloqueo de ambos", async () => {
  const f = base();
  await f.normas(C);
  await f.normas(M);
  await f.block(C, true);
  await f.block(M, true);
  await f.block(C, false);
  assert.equal((await f.status(C)).bloqueado, true);
  await f.block(M, false);
  assert.equal((await f.status(C)).puedeEnviar, true);
});

test("reporte de mensaje ajeno, cierre e idempotencia", async () => {
  const f = base();
  await f.normas(M);
  const a = await f.send(M, "Mensaje de prueba");
  f.state("entregado");
  await rechaza(f.report(M, a.mensajeId), "permission-denied");
  await rechaza(f.report(X, a.mensajeId), "permission-denied");
  await rechaza(f.report(C, "f".repeat(64)), "permission-denied");
  const r = await f.report(C, a.mensajeId);
  const s = await f.report(C, a.mensajeId);
  assert.equal(r.reporteId, s.reporteId);
  assert.equal(s.duplicado, true);
  assert.equal(f.paths("chat_reportes_v1/").length, 1);
});

test("cuota global por remitente entre servicios y reinicio de minuto", async () => {
  const f = base();
  await f.normas(C);
  for (let i = 0; i < 15; i++) {
    await f.send(C, "Hola", "id_mensaje_" + String(i).padStart(6, "0"), i % 2 ? A : B);
  }
  await rechaza(f.send(C, "Otro", "mensaje_unico_0099"), "resource-exhausted");
  f.avanzar(60000);
  assert.equal((await f.send(C, "Otro", "mensaje_unico_0099")).exitoso, true);
});

test("limite diario y cambio de dia colombiano", async () => {
  const f = base();
  await f.normas(C);
  for (let i = 0; i < 300; i++) {
    if (i && i % 15 === 0) f.avanzar(60000);
    await f.send(C, "Hola", "id_mensaje_" + String(i).padStart(6, "0"));
  }
  f.avanzar(60000);
  await rechaza(f.send(C, "Otro", "mensaje_unico_0099"), "resource-exhausted");
  f.avanzar(24 * 60 * 60000);
  assert.equal((await f.send(C, "Otro", "mensaje_unico_0099")).exitoso, true);
});

test("limite de 500 mensajes por servicio", async () => {
  const f = base();
  await f.normas(C);
  f.docs.set("chat_servicios_v1/" + A, {numeroMensajes: 500});
  await rechaza(f.send(C), "resource-exhausted");
  assert.equal(f.paths("chat_servicios_v1/" + A + "/mensajes/").length, 0);
});

test("limite diario de denuncias y repeticion sin consumo adicional", async () => {
  const f = base();
  await f.normas(M);
  const ids = [];
  for (let i = 0; i < 11; i++) {
    const r = await f.send(M, "Mensaje", "id_reporte_" + String(i).padStart(6, "0"));
    ids.push(r.mensajeId);
  }
  for (const id of ids.slice(0, 10)) await f.report(C, id);
  assert.equal((await f.report(C, ids[0])).duplicado, true);
  await rechaza(f.report(C, ids[10]), "resource-exhausted");
});

test("solo colecciones de chat se modifican", async () => {
  const f = base();
  const antes = structuredClone(f.docs);
  await f.normas(C);
  await f.normas(M);
  const r = await f.send(C);
  await f.report(M, r.mensajeId);
  await f.block(M, true);
  for (const [key, value] of antes) assert.deepEqual(f.docs.get(key), value);
  for (const key of f.docs.keys()) {
    if (!antes.has(key)) assert.match(key, /^chat_/);
  }
});
