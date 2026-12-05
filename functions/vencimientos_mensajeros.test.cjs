const {test} = require("node:test");
const assert = require("node:assert/strict");

const {
  DIAS_ALERTA,
  fechaActualColombia,
  fechaValida,
  validarVencimiento,
  estadoVencimiento,
} = require("./vencimientos_mensajeros");

const AHORA = new Date("2026-12-04T15:00:00.000Z");

test("01 - Alerta configurada en 30 dias", () => {
  assert.equal(DIAS_ALERTA, 30);
});

test("02 - Fecha actual en Colombia", () => {
  assert.equal(fechaActualColombia(AHORA), "2026-12-04");
});

test("03 - Antes de medianoche en Colombia", () => {
  const fecha = new Date("2026-12-05T04:59:59.000Z");
  assert.equal(fechaActualColombia(fecha), "2026-12-04");
});

test("04 - Cambio de dia en Colombia", () => {
  const fecha = new Date("2026-12-05T05:00:00.000Z");
  assert.equal(fechaActualColombia(fecha), "2026-12-05");
});

test("05 - Fecha correcta aceptada", () => {
  assert.equal(fechaValida("2026-12-04"), true);
});

test("06 - Fecha inexistente rechazada", () => {
  assert.equal(fechaValida("2026-02-30"), false);
});

test("07 - Mes inexistente rechazado", () => {
  assert.equal(fechaValida("2026-13-01"), false);
});

test("08 - Dia inexistente rechazado", () => {
  assert.equal(fechaValida("2026-04-31"), false);
});

test("09 - Anio bisiesto aceptado", () => {
  assert.equal(fechaValida("2028-02-29"), true);
});

test("10 - Anio no bisiesto rechazado", () => {
  assert.equal(fechaValida("2026-02-29"), false);
});

test("11 - Formato incorrecto rechazado", () => {
  assert.equal(fechaValida("04/12/2026"), false);
  assert.equal(fechaValida("2026-2-4"), false);
});

test("12 - Fecha nula rechazada", () => {
  assert.equal(fechaValida(null), false);
});

test("13 - Fotografia sin vencimiento", () => {
  assert.equal(validarVencimiento("foto_perfil", null), null);
});

test("14 - Cedula sin vencimiento", () => {
  assert.equal(validarVencimiento("cedula_frontal", null), null);
  assert.equal(validarVencimiento("cedula_trasera", null), null);
});

test("15 - Tarjeta de propiedad sin vencimiento", () => {
  assert.equal(
    validarVencimiento("tarjeta_propiedad", null),
    null
  );
});

test("16 - Fotografia con vencimiento rechazada", () => {
  assert.throws(
    () => validarVencimiento("foto_perfil", "2027-01-20"),
    {code: "invalid-argument"}
  );
});

test("17 - SOAT sin fecha rechazado", () => {
  assert.throws(
    () => validarVencimiento("soat", null),
    {code: "invalid-argument"}
  );
});

test("18 - Licencia sin fecha rechazada", () => {
  assert.throws(
    () => validarVencimiento("licencia_conduccion", null),
    {code: "invalid-argument"}
  );
});

test("19 - Tecnomecanica sin fecha rechazada", () => {
  assert.throws(
    () => validarVencimiento("tecnomecanica", null),
    {code: "invalid-argument"}
  );
});

test("20 - Tipo de documento desconocido rechazado", () => {
  assert.throws(
    () => validarVencimiento("desconocido", null),
    {code: "invalid-argument"}
  );
});

test("21 - Documento vigente con 47 dias restantes", () => {
  assert.deepEqual(
    estadoVencimiento("soat", "2027-01-20", AHORA),
    {
      estado: "vigente",
      diasRestantes: 47,
      vigente: true,
    }
  );
});

test("22 - Documento proximo a vencer", () => {
  assert.deepEqual(
    estadoVencimiento("soat", "2026-12-15", AHORA),
    {
      estado: "proximo_a_vencer",
      diasRestantes: 11,
      vigente: true,
    }
  );
});

test("23 - Limite exacto de 30 dias", () => {
  assert.deepEqual(
    estadoVencimiento("soat", "2027-01-03", AHORA),
    {
      estado: "proximo_a_vencer",
      diasRestantes: 30,
      vigente: true,
    }
  );
});

test("24 - Documento con 31 dias restantes", () => {
  assert.deepEqual(
    estadoVencimiento("soat", "2027-01-04", AHORA),
    {
      estado: "vigente",
      diasRestantes: 31,
      vigente: true,
    }
  );
});

test("25 - Documento que vence hoy", () => {
  assert.deepEqual(
    estadoVencimiento("soat", "2026-12-04", AHORA),
    {
      estado: "proximo_a_vencer",
      diasRestantes: 0,
      vigente: true,
    }
  );
});

test("26 - Documento vencido ayer", () => {
  assert.deepEqual(
    estadoVencimiento("soat", "2026-12-03", AHORA),
    {
      estado: "vencido",
      diasRestantes: -1,
      vigente: false,
    }
  );
});

test("27 - Estado de documento sin vencimiento", () => {
  assert.deepEqual(
    estadoVencimiento("foto_perfil", null, AHORA),
    {
      estado: "sin_vencimiento",
      diasRestantes: null,
      vigente: true,
    }
  );
});

test("28 - Documento vence al cambiar el dia colombiano", () => {
  const antes = new Date("2026-12-05T04:59:59.000Z");
  const despues = new Date("2026-12-05T05:00:00.000Z");

  assert.equal(
    estadoVencimiento("soat", "2026-12-04", antes).vigente,
    true
  );

  assert.equal(
    estadoVencimiento("soat", "2026-12-04", despues).vigente,
    false
  );
});
