"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const {crearModeracionChat} = require("./chat_moderacion_v1");
const ADMIN = "admin_prueba";
const SID = "A".repeat(20);
const MID = "b".repeat(64);
const digest = (...p) => createHash("sha256")
    .update(JSON.stringify(p)).digest("hex");
const stamp = {toMillis: () => 123456};
class ErrorHttp extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
function fixture() {
  const docs = new Map();
  const id = digest(SID, MID, "cliente_prueba");
  const report = "chat_reportes_v1/" + id;
  const message = "chat_servicios_v1/" + SID + "/mensajes/" + MID;
  docs.set(report, {
    servicioId: SID, mensajeId: MID, denuncianteId: "cliente_prueba",
    denunciadoId: "mensajero_prueba", motivo: "acoso",
    estado: "pendiente", fecha: stamp,
  });
  docs.set(message, {
    remitenteId: "mensajero_prueba", rolRemitente: "mensajero",
    texto: "Mensaje ficticio", fecha: stamp, secuencia: 1,
  });
  let reads = 0;
  const writes = [];
  let authorized = true;
  const snap = (p) => {
    reads++;
    return {id: p.split("/").pop(), exists: docs.has(p),
      data: () => docs.get(p)};
  };
  const ref = (p) => ({p, collection: (n) => coll(p + "/" + n)});
  const coll = (p) => ({
    doc: (n) => ref(p + "/" + n),
    where: (field, operator, value) => {
      assert.equal(field, "estado");
      assert.equal(operator, "==");
      let cursor = "";
      let limit = 0;
      const query = {
        orderBy: (f) => {assert.equal(f, "__name__"); return query;},
        startAfter: (c) => {cursor = c; return query;},
        limit: (n) => {limit = n; return query;},
        get: async () => ({docs: [...docs.keys()].sort()
            .filter((k) => k.startsWith(p + "/") &&
              docs.get(k).estado === value &&
              k.split("/").pop() > cursor)
            .slice(0, limit).map(snap)}),
      };
      return query;
    },
  });
  const db = {
    collection: coll,
    runTransaction: async (fn) => fn({
      get: async (r) => snap(r.p),
      update: (r, d) => {
        writes.push(r.p);
        docs.set(r.p, {...docs.get(r.p), ...d});
      },
    }),
  };
  const ops = crearModeracionChat(db, {
    HttpsError: ErrorHttp, adminUid: ADMIN, documentId: "__name__",
    verificarEntorno: () => {
      if (!authorized) throw new ErrorHttp("failed-precondition");
    },
    serverTimestamp: () => stamp,
  });
  const req = (data, uid = ADMIN, provider = "password") => ({
    auth: {uid, token: {firebase: {sign_in_provider: provider}}}, data,
  });
  const list = (cursor = null, limite = 10, estado = "pendiente") =>
    ops.listar(req({estado, limite, cursor}));
  const detail = () => ops.consultar(req({reporteId: id}));
  const resolve = (decision = "confirmado", nota = "Revision") =>
    ops.resolver(req({reporteId: id, decision, nota}));
  return {ops, req, docs, id, report, message, writes, list, detail, resolve,
    reads: () => reads, disable: () => {authorized = false;}};
}
const reject = (promise, code) => assert.rejects(promise, {code});

test("01 entorno no autorizado, antes de leer", async () => {
  const f = fixture();
  f.disable();
  await reject(f.detail(), "failed-precondition");
  assert.equal(f.reads(), 0);
});
test("02 autenticacion obligatoria y UID admin exacto", async () => {
  const f = fixture();
  const data = {reporteId: f.id};
  await reject(f.ops.consultar({data}), "unauthenticated");
  for (const uid of ["cliente_prueba", "mensajero_prueba", "otro"]) {
    await reject(f.ops.consultar(f.req(data, uid)), "permission-denied");
  }
  await reject(f.ops.consultar(f.req(data, ADMIN, "anonymous")),
      "permission-denied");
  assert.equal(f.reads(), 0);
});
test("03 contratos exactos y paginacion acotada", async () => {
  const f = fixture();
  await reject(f.list(null, 31), "invalid-argument");
  await reject(f.list("x"), "invalid-argument");
  await reject(f.list(null, 1, "otro"), "invalid-argument");
  await reject(f.ops.consultar(f.req({reporteId: f.id, rol: "admin"})),
      "invalid-argument");
  assert.equal(f.reads(), 0);
});
test("04 lista sin textos ni identidades; cursor sin duplicados", async () => {
  const f = fixture();
  const r = f.docs.get(f.report);
  const id2 = digest(SID, MID, "otro_cliente");
  f.docs.set("chat_reportes_v1/" + id2, {...r, denuncianteId: "otro_cliente"});
  const a = await f.list(null, 1);
  assert.ok(a.siguienteCursor);
  assert.equal(a.reportes.length, 1);
  const b = await f.list(a.siguienteCursor, 1);
  assert.equal(b.siguienteCursor, null);
  assert.notEqual(a.reportes[0].reporteId, b.reportes[0].reporteId);
  assert.deepEqual(Object.keys(a.reportes[0]).sort(),
      ["estado", "fechaMs", "motivo", "reporteId", "servicioId"].sort());
});
test("05 detalle devuelve solo el mensaje reportado", async () => {
  const f = fixture();
  f.docs.get(f.message).fecha = {toMillis: () => 123456.789};
  const r = (await f.detail()).reporte;
  assert.equal(r.fechaMensajeMs, 123456);
  assert.equal(r.texto, "Mensaje ficticio");
  assert.equal(r.denunciadoId, "mensajero_prueba");
  assert.equal(r.resolucion, null);
  assert.equal(f.reads(), 2);
});
test("06 reporte inexistente o inconsistente se rechaza", async () => {
  const f = fixture();
  await reject(f.ops.consultar(f.req({reporteId: "a".repeat(64)})), "not-found");
  f.docs.get(f.report).denuncianteId = "falsificado";
  await reject(f.detail(), "failed-precondition");
});
test("07 evidencia ausente o remitente distinto", async () => {
  const f = fixture();
  f.docs.get(f.message).remitenteId = "intruso";
  await reject(f.detail(), "failed-precondition");
  await reject(f.resolve(), "failed-precondition");
  f.docs.delete(f.message);
  await reject(f.detail(), "failed-precondition");
  assert.equal(f.writes.length, 0);
});
test("08 confirmar audita y solo cambia el reporte", async () => {
  const f = fixture();
  const msg = {...f.docs.get(f.message)};
  const r = await f.resolve();
  assert.equal(r.duplicado, false);
  assert.deepEqual(f.writes, [f.report]);
  assert.deepEqual(f.docs.get(f.message), msg);
  const d = (await f.detail()).reporte;
  assert.equal(d.estado, "confirmado");
  assert.deepEqual(d.resolucion, {adminId: ADMIN, nota: "Revision", fechaMs: 123456});
  assert.equal((await f.list()).reportes.length, 0);
  assert.equal((await f.list(null, 10, "confirmado")).reportes.length, 1);
});
test("09 descartar es posible, reintento no cambia auditoria", async () => {
  const f = fixture();
  await f.resolve("descartado");
  assert.equal((await f.resolve("descartado")).duplicado, true);
  assert.equal(f.writes.length, 1);
  await reject(f.resolve(), "failed-precondition");
  await reject(f.resolve("descartado", "Otra nota"), "failed-precondition");
});
test("10 rechaza nota vacia, larga o controles", async () => {
  const f = fixture();
  for (const nota of [" ", "a".repeat(501), "a\u0001b", "\ud800"]) {
    await reject(f.resolve("confirmado", nota), "invalid-argument");
  }
  await reject(f.resolve("suspender"), "invalid-argument");
  assert.equal(f.writes.length, 0);
});
test("11 no administrador no puede listar ni resolver", async () => {
  const f = fixture();
  await reject(f.ops.listar(f.req({estado: "pendiente", limite: 1,
    cursor: null}, "cliente_prueba")), "permission-denied");
  await reject(f.ops.resolver(f.req({reporteId: f.id, decision: "confirmado",
    nota: "X"}, "mensajero_prueba")), "permission-denied");
  assert.equal(f.writes.length, 0);
  assert.equal(f.reads(), 0);
});
