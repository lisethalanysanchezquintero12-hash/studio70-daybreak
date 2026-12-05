const {test} = require("node:test");
const assert = require("node:assert/strict");

const {
  validarRenovacionDocumental: validar,
} = require("./politica_renovacion_documental");

const AHORA = new Date("2026-12-04T18:00:00.000Z");
const FUTURO = "2027-12-04";
const VENCIDO = "2026-12-03";
const HOY = "2026-12-04";

function anterior(
    estado,
    fecha = FUTURO,
    tipo = "soat",
) {
  return {
    tipo,
    estado,
    estadoAlmacenamiento: "almacenado",
    fechaVencimiento: fecha,
  };
}

test("01 - Primer envio permitido", () => {
  assert.deepEqual(
      validar("soat", null, FUTURO, AHORA),
      {permitido: true, operacion: "primer_envio"},
  );
});

test("02 - Primer envio vencido rechazado", () => {
  assert.throws(
      () => validar("soat", null, VENCIDO, AHORA),
      {code: "invalid-argument"},
  );
});

test("03 - Fecha inexistente rechazada", () => {
  assert.throws(
      () => validar("soat", null, "2027-02-30", AHORA),
      {code: "invalid-argument"},
  );
});

test("04 - Tipo desconocido rechazado", () => {
  assert.throws(
      () => validar("desconocido", null, FUTURO, AHORA),
      {code: "invalid-argument"},
  );
});

test("05 - Documento rechazado puede corregirse", () => {
  assert.deepEqual(
      validar("soat", anterior("rechazado"), FUTURO, AHORA),
      {permitido: true, operacion: "correccion"},
  );
});

test("06 - Rechazado y vencido puede corregirse", () => {
  assert.equal(
      validar(
          "soat", anterior("rechazado", VENCIDO),
          FUTURO, AHORA,
      ).operacion,
      "correccion",
  );
});

test("07 - Correccion vencida rechazada", () => {
  assert.throws(
      () => validar(
          "soat", anterior("rechazado"),
          VENCIDO, AHORA,
      ),
      {code: "invalid-argument"},
  );
});

test("08 - Documento pendiente bloqueado", () => {
  assert.throws(
      () => validar(
          "soat", anterior("pendiente"),
          FUTURO, AHORA,
      ),
      {code: "failed-precondition"},
  );
});

test("09 - Pendiente vencido sigue bloqueado", () => {
  assert.throws(
      () => validar(
          "soat", anterior("pendiente", VENCIDO),
          FUTURO, AHORA,
      ),
      {code: "failed-precondition"},
  );
});

test("10 - Aprobado vigente protegido", () => {
  assert.throws(
      () => validar(
          "soat", anterior("aprobado"),
          FUTURO, AHORA,
      ),
      {code: "failed-precondition"},
  );
});

test("11 - Aprobado vencido permite renovacion", () => {
  assert.deepEqual(
      validar(
          "soat", anterior("aprobado", VENCIDO),
          FUTURO, AHORA,
      ),
      {permitido: true, operacion: "renovacion"},
  );
});

test("12 - Renovacion con fecha vencida rechazada", () => {
  assert.throws(
      () => validar(
          "soat", anterior("aprobado", VENCIDO),
          VENCIDO, AHORA,
      ),
      {code: "invalid-argument"},
  );
});

test("13 - Documento que vence hoy sigue vigente", () => {
  assert.throws(
      () => validar(
          "soat", anterior("aprobado", HOY),
          FUTURO, AHORA,
      ),
      {code: "failed-precondition"},
  );
});

test("14 - Nuevo documento que vence hoy permitido", () => {
  assert.equal(
      validar("soat", null, HOY, AHORA).permitido,
      true,
  );
});

test("15 - Fotografia inicial permitida", () => {
  assert.equal(
      validar("foto_perfil", null, null, AHORA).operacion,
      "primer_envio",
  );
});

test("16 - Fotografia con vencimiento rechazada", () => {
  assert.throws(
      () => validar("foto_perfil", null, FUTURO, AHORA),
      {code: "invalid-argument"},
  );
});

test("17 - Fotografia rechazada puede corregirse", () => {
  assert.equal(
      validar(
          "foto_perfil",
          anterior("rechazado", null, "foto_perfil"),
          null, AHORA,
      ).operacion,
      "correccion",
  );
});

test("18 - Fotografia aprobada protegida", () => {
  assert.throws(
      () => validar(
          "foto_perfil",
          anterior("aprobado", null, "foto_perfil"),
          null, AHORA,
      ),
      {code: "failed-precondition"},
  );
});

test("19 - Tipo anterior inconsistente rechazado", () => {
  assert.throws(
      () => validar(
          "soat",
          anterior("rechazado", FUTURO, "licencia_conduccion"),
          FUTURO, AHORA,
      ),
      {code: "data-loss"},
  );
});

test("20 - Reserva sin almacenar rechazada", () => {
  assert.throws(
      () => validar(
          "soat",
          {
            ...anterior("pendiente"),
            estadoAlmacenamiento: "reservado",
          },
          FUTURO, AHORA,
      ),
      {code: "data-loss"},
  );
});

test("21 - Registro fallido no es version almacenada", () => {
  assert.throws(
      () => validar(
          "soat",
          {
            ...anterior("pendiente"),
            estadoAlmacenamiento: "fallido",
          },
          FUTURO, AHORA,
      ),
      {code: "data-loss"},
  );
});

test("22 - Estado de revision desconocido rechazado", () => {
  assert.throws(
      () => validar(
          "soat", anterior("desconocido"),
          FUTURO, AHORA,
      ),
      {code: "data-loss"},
  );
});

test("23 - Documento anterior no se modifica", () => {
  const registro = Object.freeze(
      anterior("rechazado"),
  );

  const copia = {...registro};

  validar("soat", registro, FUTURO, AHORA);

  assert.deepEqual(registro, copia);
});

test("24 - Cambio de dia segun horario colombiano", () => {
  const registro = anterior("aprobado", HOY);

  const antes = new Date("2026-12-05T04:59:59Z");
  const despues = new Date("2026-12-05T05:00:00Z");

  assert.throws(
      () => validar("soat", registro, FUTURO, antes),
      {code: "failed-precondition"},
  );

  assert.equal(
      validar("soat", registro, FUTURO, despues).operacion,
      "renovacion",
  );
});