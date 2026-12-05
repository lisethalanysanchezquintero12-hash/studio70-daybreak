const {test} = require("node:test");
const assert = require("node:assert/strict");
const {dispositivoElegible} = require("./notificaciones");

const uid = "mensajero_prueba";

const simulado = {
  activo: true,
  mensajeroId: uid,
  plataforma: "android",
  token: "STUDIO70_TOKEN_SIMULADO_123456789",
  tipoIdentificador: "simulado",
  proyectoFcm: null,
};

const real = {
  activo: true,
  mensajeroId: uid,
  plataforma: "android",
  token: "c" + "A".repeat(21),
  tipoIdentificador: "fid",
  proyectoFcm: "studio-70-fcm-pruebas",
};

test("01 - Simulado aceptado en modo simulado", () => {
  assert.equal(dispositivoElegible(simulado, uid, "simulado"), true);
});

test("02 - Simulado rechazado en modo FID", () => {
  assert.equal(dispositivoElegible(simulado, uid, "fid"), false);
});

test("03 - FID aceptado en modo FID", () => {
  assert.equal(dispositivoElegible(real, uid, "fid"), true);
});

test("04 - FID rechazado en modo simulado", () => {
  assert.equal(dispositivoElegible(real, uid, "simulado"), false);
});

test("05 - Modo predeterminado excluye FID", () => {
  assert.equal(dispositivoElegible(real, uid), false);
});

test("06 - FID de otro proyecto rechazado", () => {
  const dispositivo = {...real, proyectoFcm: "otro-proyecto"};
  assert.equal(dispositivoElegible(dispositivo, uid, "fid"), false);
});

test("07 - FID sin clasificacion rechazado", () => {
  const dispositivo = {...real, tipoIdentificador: undefined};
  assert.equal(dispositivoElegible(dispositivo, uid, "fid"), false);
});

test("08 - Simulado antiguo compatible", () => {
  const dispositivo = {...simulado};
  delete dispositivo.tipoIdentificador;
  delete dispositivo.proyectoFcm;
  assert.equal(dispositivoElegible(dispositivo, uid), true);
});

test("09 - FID desactivado rechazado", () => {
  const dispositivo = {...real, activo: false};
  assert.equal(dispositivoElegible(dispositivo, uid, "fid"), false);
});

test("10 - FID de otra cuenta rechazado", () => {
  assert.equal(dispositivoElegible(real, "otro_usuario", "fid"), false);
});

test("11 - FID con formato incorrecto rechazado", () => {
  const dispositivo = {...real, token: "identificador_invalido"};
  assert.equal(dispositivoElegible(dispositivo, uid, "fid"), false);
});

test("12 - Modo desconocido rechazado", () => {
  assert.equal(dispositivoElegible(real, uid, "desconocido"), false);
});
