"use strict";

const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {initializeApp, deleteApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");

const {
  crearOperacionesRecarga,
} = require("./recargas_mensajeros");

const {
  crearConsultasBilletera,
} = require("./consultas_billetera");

const proyecto = "demo-studio70-billetera";

if (!/^(127\.0\.0\.1|localhost):8489$/.test(
    process.env.FIRESTORE_EMULATOR_HOST || "",
)) {
  throw new Error("Emulador aislado obligatorio.");
}

const app = initializeApp({
  projectId: proyecto,
}, "pruebas-billetera");

const db = getFirestore(app);

const uid = "mensajero_prueba_financiera";
const otro = "otro_mensajero_prueba";
const inactivo = "mensajero_inactivo_prueba";
const admin = "admin_prueba_financiera";

const esAdmin = (request) => request.auth?.uid === admin;

const operaciones = crearOperacionesRecarga(db, esAdmin);
const consultas = crearConsultasBilletera(db, esAdmin);

const id1 = "recarga_prueba_00000001";
const id2 = "recarga_prueba_00000002";
const id3 = "recarga_prueba_00000003";

function solicitud(recargaId, monto, usuario = uid) {
  return {
    auth: {uid: usuario},
    data: {recargaId, monto},
  };
}

function aprobacion(recargaId, referenciaBancaria) {
  return {
    auth: {uid: admin},
    data: {recargaId, referenciaBancaria},
  };
}

async function saldo(usuario = uid) {
  const documento = await db
      .collection("billeteras_mensajeros")
      .doc(usuario)
      .get();

  return documento.exists ? documento.data().saldo : 0;
}

before(async () => {
  await Promise.all([
    db.collection("mensajeros").doc(uid).set({
      activo: true,
      rol: "mensajero",
    }),
    db.collection("mensajeros").doc(otro).set({
      activo: true,
      rol: "mensajero",
    }),
    db.collection("mensajeros").doc(inactivo).set({
      activo: false,
      rol: "mensajero",
    }),
  ]);
});

after(async () => {
  await db.terminate();
  await deleteApp(app);
});

test("01 - Rechazar solicitud sin autenticacion", async () => {
  await assert.rejects(
      operaciones.solicitar({
        data: {recargaId: id1, monto: 10000},
      }),
      {code: "unauthenticated"},
  );
});

test("02 - Rechazar monto no autorizado", async () => {
  await assert.rejects(
      operaciones.solicitar(solicitud(id1, 15000)),
      {code: "invalid-argument"},
  );
});

test("03 - Rechazar mensajero inactivo", async () => {
  await assert.rejects(
      operaciones.solicitar(solicitud(id1, 10000, inactivo)),
      {code: "permission-denied"},
  );
});

test("04 - Crear solicitud sin acreditar saldo", async () => {
  const resultado = await operaciones.solicitar(
      solicitud(id1, 10000),
  );

  assert.equal(resultado.estado, "pendiente");
  assert.equal(await saldo(), 0);

  const documento = await db
      .collection("recargas_mensajeros")
      .doc(id1)
      .get();

  assert.equal(documento.data().monto, 10000);
  assert.equal(documento.data().mensajeroId, uid);
});

test("05 - Reintentos no duplican solicitudes", async () => {
  const resultados = await Promise.all([
    operaciones.solicitar(solicitud(id1, 10000)),
    operaciones.solicitar(solicitud(id1, 10000)),
    operaciones.solicitar(solicitud(id1, 10000)),
  ]);

  assert.ok(resultados.every(
      (r) => r.recargaId === id1 && r.estado === "pendiente",
  ));

  const documentos = await db
      .collection("recargas_mensajeros")
      .where("mensajeroId", "==", uid)
      .get();

  assert.equal(documentos.size, 1);
});

test("06 - Otro mensajero no puede reutilizar la solicitud", async () => {
  await assert.rejects(
      operaciones.solicitar(solicitud(id1, 10000, otro)),
      {code: "already-exists"},
  );
});

test("07 - Mensajero no puede aprobar recargas", async () => {
  await assert.rejects(
      operaciones.aprobar({
        auth: {uid},
        data: {
          recargaId: id1,
          referenciaBancaria: "PRUEBA0001",
        },
      }),
      {code: "permission-denied"},
  );

  assert.equal(await saldo(), 0);
});

test("08 - Aprobacion acredita saldo y movimiento", async () => {
  const resultado = await operaciones.aprobar(
      aprobacion(id1, "PRUEBA0001"),
  );

  assert.equal(resultado.estado, "aprobada");
  assert.equal(await saldo(), 10000);

  const movimiento = await db
      .collection("movimientos_billetera")
      .doc("recarga_" + id1)
      .get();

  assert.equal(movimiento.data().monto, 10000);
  assert.equal(movimiento.data().saldoPosterior, 10000);
  assert.equal(movimiento.data().tipo, "recarga");

  const referencia = await db
      .collection("referencias_pagos_billetera")
      .doc("PRUEBA0001")
      .get();

  assert.equal(referencia.data().recargaId, id1);
});

test("09 - Aprobaciones repetidas no duplican saldo", async () => {
  await Promise.all([
    operaciones.aprobar(aprobacion(id1, "PRUEBA0001")),
    operaciones.aprobar(aprobacion(id1, "prueba-0001")),
    operaciones.aprobar(aprobacion(id1, "PRUEBA 0001")),
  ]);

  assert.equal(await saldo(), 10000);
});

test("10 - Bloquear referencia bancaria reutilizada", async () => {
  await operaciones.solicitar(solicitud(id2, 20000));

  await assert.rejects(
      operaciones.aprobar(aprobacion(id2, "prueba-0001")),
      {code: "already-exists"},
  );

  assert.equal(await saldo(), 10000);

  const documento = await db
      .collection("recargas_mensajeros")
      .doc(id2)
      .get();

  assert.equal(documento.data().estado, "pendiente");
});

test("11 - Aprobaciones concurrentes conservan el saldo", async () => {
  await operaciones.solicitar(solicitud(id3, 30000));

  await Promise.all([
    operaciones.aprobar(aprobacion(id2, "PRUEBA0002")),
    operaciones.aprobar(aprobacion(id3, "PRUEBA0003")),
  ]);

  assert.equal(await saldo(), 60000);

  const movimientos = await db
      .collection("movimientos_billetera")
      .where("mensajeroId", "==", uid)
      .get();

  assert.equal(movimientos.size, 3);

  const total = movimientos.docs.reduce(
      (suma, doc) => suma + doc.data().monto,
      0,
  );

  assert.equal(total, 60000);
});

test("12 - Consultas aisladas por usuario y administrador", async () => {
  const billetera = await consultas.consultarBilletera({
    auth: {uid},
  });

  assert.equal(billetera.saldo, 60000);
  assert.equal(billetera.movimientos.length, 3);

  const ajena = await consultas.consultarBilletera({
    auth: {uid: otro},
  });

  assert.equal(ajena.saldo, 0);
  assert.equal(ajena.movimientos.length, 0);

  const recargas = await consultas.consultarRecargas({
    auth: {uid},
  });

  assert.equal(recargas.recargas.length, 3);

  const recargasOtro = await consultas.consultarRecargas({
    auth: {uid: otro},
  });

  assert.equal(recargasOtro.recargas.length, 0);

  await assert.rejects(
      consultas.consultarPendientes({auth: {uid}}),
      {code: "permission-denied"},
  );

  const pendientes = await consultas.consultarPendientes({
    auth: {uid: admin},
  });

  assert.equal(pendientes.recargas.length, 0);
});