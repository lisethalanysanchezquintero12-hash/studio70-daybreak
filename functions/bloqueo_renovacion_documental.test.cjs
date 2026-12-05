"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");

const {
  leerControlRenovacion,
  exigirControlLibre,
  exigirPropietarioReserva,
  ocuparControl,
  liberarControl,
} = require("./bloqueo_renovacion_documental");

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8281";

const VERSION1 = "12345678-1234-4234-8234-123456789001";
const VERSION2 = "12345678-1234-4234-8234-123456789002";

const registro = Object.freeze({
  mensajeroId: "mensajero_prueba",
  tipo: "soat",
  versionId: VERSION1,
});

function referencia(path) {
  return {
    path,
    collection(nombre) {
      return referencia(`${path}/${nombre}`);
    },
    doc(nombre) {
      return referencia(`${path}/${nombre}`);
    },
  };
}

const db = {
  projectId: "demo-studio70-restauracion",
  collection(nombre) {
    return referencia(nombre);
  },
};

function datosControl(versionActiva = null) {
  return {
    esquema: 1,
    mensajeroId: registro.mensajeroId,
    tipo: registro.tipo,
    versionActiva,
  };
}

function transaccion(datos = null) {
  const escrituras = [];

  return {
    escrituras,
    async get(ref) {
      return {
        exists: datos !== null,
        data: () => datos,
      };
    },
    set(ref, datos) {
      escrituras.push({
        operacion: "set",
        ref,
        datos,
      });
    },
    update(ref, datos) {
      escrituras.push({
        operacion: "update",
        ref,
        datos,
      });
    },
  };
}

test("01 - Control inexistente se considera libre", async () => {
  const tx = transaccion();
  const control = await leerControlRenovacion(tx, db, registro);

  assert.equal(control.versionActiva, null);
  assert.equal(tx.escrituras.length, 0);
});

test("02 - Control existente libre", async () => {
  const tx = transaccion(datosControl());
  const control = await leerControlRenovacion(tx, db, registro);

  assert.equal(control.versionActiva, null);
  assert.doesNotThrow(() => exigirControlLibre(control));
});

test("03 - Control ocupado identificado", async () => {
  const tx = transaccion(datosControl(VERSION1));
  const control = await leerControlRenovacion(tx, db, registro);

  assert.equal(control.versionActiva, VERSION1);
});

test("04 - Nueva carga con control ocupado rechazada", () => {
  assert.throws(
      () => exigirControlLibre({versionActiva: VERSION1}),
      {code: "failed-precondition"},
  );
});

test("05 - Propietario correcto autorizado", () => {
  assert.doesNotThrow(
      () => exigirPropietarioReserva(
          {versionActiva: VERSION1},
          registro,
      ),
  );
});

test("06 - Otra version no puede liberar reserva", () => {
  assert.throws(
      () => exigirPropietarioReserva(
          {versionActiva: VERSION2},
          registro,
      ),
      {code: "failed-precondition"},
  );
});

test("07 - Control libre no tiene propietario", () => {
  assert.throws(
      () => exigirPropietarioReserva(
          {versionActiva: null},
          registro,
      ),
      {code: "failed-precondition"},
  );
});

test("08 - Version invalida rechazada", async () => {
  await assert.rejects(
      () => leerControlRenovacion(
          transaccion(),
          db,
          {...registro, versionId: "incorrecta"},
      ),
      {code: "invalid-argument"},
  );
});

test("09 - Esquema incorrecto rechazado", async () => {
  await assert.rejects(
      () => leerControlRenovacion(
          transaccion({...datosControl(), esquema: 2}),
          db,
          registro,
      ),
      {code: "data-loss"},
  );
});

test("10 - Propietario inconsistente rechazado", async () => {
  await assert.rejects(
      () => leerControlRenovacion(
          transaccion({
            ...datosControl(),
            mensajeroId: "otro_mensajero",
          }),
          db,
          registro,
      ),
      {code: "data-loss"},
  );
});

test("11 - Tipo inconsistente rechazado", async () => {
  await assert.rejects(
      () => leerControlRenovacion(
          transaccion({
            ...datosControl(),
            tipo: "foto_perfil",
          }),
          db,
          registro,
      ),
      {code: "data-loss"},
  );
});

test("12 - Version activa corrupta rechazada", async () => {
  await assert.rejects(
      () => leerControlRenovacion(
          transaccion(datosControl("incorrecta")),
          db,
          registro,
      ),
      {code: "data-loss"},
  );
});

test("13 - Ocupar control registra version propietaria", async () => {
  const tx = transaccion();
  const control = await leerControlRenovacion(tx, db, registro);

  ocuparControl(tx, control, registro);

  assert.equal(tx.escrituras.length, 1);

  const escritura = tx.escrituras[0];

  assert.equal(escritura.operacion, "set");
  assert.equal(escritura.datos.esquema, 1);
  assert.equal(escritura.datos.versionActiva, VERSION1);
  assert.equal(escritura.datos.mensajeroId, registro.mensajeroId);
  assert.equal(escritura.datos.tipo, registro.tipo);
  assert.ok(escritura.datos.fechaActualizacion);
});

test("14 - Ocupar control ocupado no genera escrituras", async () => {
  const tx = transaccion(datosControl(VERSION2));
  const control = await leerControlRenovacion(tx, db, registro);

  assert.throws(
      () => ocuparControl(tx, control, registro),
      {code: "failed-precondition"},
  );

  assert.equal(tx.escrituras.length, 0);
});

test("15 - Liberacion correcta conserva el control", async () => {
  const tx = transaccion(datosControl(VERSION1));
  const control = await leerControlRenovacion(tx, db, registro);

  liberarControl(tx, control, registro);

  assert.equal(tx.escrituras.length, 1);
  assert.equal(tx.escrituras[0].operacion, "update");
  assert.equal(tx.escrituras[0].datos.versionActiva, null);
  assert.ok(tx.escrituras[0].datos.fechaActualizacion);
});

test("16 - Solicitud antigua no libera una reserva nueva", async () => {
  const tx = transaccion(datosControl(VERSION2));
  const control = await leerControlRenovacion(tx, db, registro);

  assert.throws(
      () => liberarControl(tx, control, registro),
      {code: "failed-precondition"},
  );

  assert.equal(tx.escrituras.length, 0);
});