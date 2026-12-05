const {test} = require("node:test");
const assert = require("node:assert/strict");
const {Timestamp} = require("firebase-admin/firestore");
const {
  mensajeroElegible,
  dispositivoElegible,
} = require("./notificaciones");

const ahora = 1800000000000;
const vigencia = 90;
const uid = "mensajero_prueba";

const mensajero = {
  activo: true,
  rol: "mensajero",
  disponible: true,
  servicioActualId: null,
};

const ubicacion = {
  ultimaActualizacion: Timestamp.fromMillis(ahora - 15000),
};

const dispositivo = {
  activo: true,
  mensajeroId: uid,
  plataforma: "android",
  token: "STUDIO70_TOKEN_SIMULADO_123456789",
};

test("01 - Mensajero disponible y GPS reciente", () => {
  assert.equal(
      mensajeroElegible(mensajero, ubicacion, ahora, vigencia),
      true,
  );
});

test("02 - Mensajero desactivado", () => {
  assert.equal(mensajeroElegible(
      {...mensajero, activo: false},
      ubicacion, ahora, vigencia,
  ), false);
});

test("03 - Disponibilidad apagada", () => {
  assert.equal(mensajeroElegible(
      {...mensajero, disponible: false},
      ubicacion, ahora, vigencia,
  ), false);
});

test("04 - Rol no autorizado", () => {
  assert.equal(mensajeroElegible(
      {...mensajero, rol: "cliente"},
      ubicacion, ahora, vigencia,
  ), false);
});

test("05 - Mensajero ocupado", () => {
  assert.equal(mensajeroElegible(
      {...mensajero, servicioActualId: "servicio123"},
      ubicacion, ahora, vigencia,
  ), false);
});

test("06 - GPS vencido", () => {
  const gps = {
    ultimaActualizacion: Timestamp.fromMillis(ahora - 91000),
  };
  assert.equal(
      mensajeroElegible(mensajero, gps, ahora, vigencia),
      false,
  );
});

test("07 - GPS exactamente en 90 segundos", () => {
  const gps = {
    ultimaActualizacion: Timestamp.fromMillis(ahora - 90000),
  };
  assert.equal(
      mensajeroElegible(mensajero, gps, ahora, vigencia),
      true,
  );
});

test("08 - GPS con fecha futura", () => {
  const gps = {
    ultimaActualizacion: Timestamp.fromMillis(ahora + 1000),
  };
  assert.equal(
      mensajeroElegible(mensajero, gps, ahora, vigencia),
      false,
  );
});

test("09 - GPS inexistente", () => {
  assert.equal(
      mensajeroElegible(mensajero, null, ahora, vigencia),
      false,
  );
});

test("10 - Fecha GPS invalida", () => {
  assert.equal(mensajeroElegible(
      mensajero, {ultimaActualizacion: "fecha"},
      ahora, vigencia,
  ), false);
});

test("11 - Mensajero inexistente", () => {
  assert.equal(
      mensajeroElegible(null, ubicacion, ahora, vigencia),
      false,
  );
});

test("12 - Dispositivo valido", () => {
  assert.equal(dispositivoElegible(dispositivo, uid), true);
});

test("13 - Dispositivo desactivado", () => {
  assert.equal(dispositivoElegible(
      {...dispositivo, activo: false}, uid,
  ), false);
});

test("14 - Dispositivo de otra cuenta", () => {
  assert.equal(dispositivoElegible(
      {...dispositivo, mensajeroId: "otro_usuario"}, uid,
  ), false);
});

test("15 - Plataforma no compatible", () => {
  assert.equal(dispositivoElegible(
      {...dispositivo, plataforma: "web"}, uid,
  ), false);
});

test("16 - Token demasiado corto", () => {
  assert.equal(dispositivoElegible(
      {...dispositivo, token: "123"}, uid,
  ), false);
});

test("17 - Token con espacios", () => {
  assert.equal(dispositivoElegible(
      {...dispositivo, token: "TOKEN INVALIDO CON ESPACIOS"}, uid,
  ), false);
});

test("18 - Dispositivo inexistente", () => {
  assert.equal(dispositivoElegible(null, uid), false);
});

test("19 - Token demasiado largo", () => {
  assert.equal(dispositivoElegible(
      {...dispositivo, token: "A".repeat(4097)}, uid,
  ), false);
});

test("20 - Token con tipo de dato incorrecto", () => {
  assert.equal(dispositivoElegible(
      {...dispositivo, token: 123456789}, uid,
  ), false);
});
