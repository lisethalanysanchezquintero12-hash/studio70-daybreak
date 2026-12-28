"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  RETIRO_MINIMO,
  validarMontoRetiro,
  validarGanancias,
  resumirGanancias,
  validarRetiro,
  normalizarReferencia,
  solicitarRetiro,
  pagarRetiro,
  rechazarRetiro,
} = require("./retiros_ganancias");

const retiroId = "retiro_demo_123456789012345";
const mensajeroId = "mensajero_demo";

function solicitar(saldo = 80000, monto = 60000) {
  return solicitarRetiro({
    ganancias: {saldo, moneda: "COP"},
    retiroId,
    mensajeroId,
    monto,
  });
}

function pagar(datos, referencia = "BANCO123456") {
  return pagarRetiro({
    ganancias: datos.ganancias,
    retiro: datos.retiro,
    retiroId,
    mensajeroId,
    referenciaBancaria: referencia,
  });
}

function rechazar(datos) {
  return rechazarRetiro({
    ganancias: datos.ganancias,
    retiro: datos.retiro,
    retiroId,
    mensajeroId,
  });
}

test("01 Retiro minimo 60000", () => {
  assert.equal(RETIRO_MINIMO, 60000);
});

test("02 Compatibilidad ganancias anteriores", () => {
  assert.deepEqual(
      validarGanancias({saldo: 18000, moneda: "COP"}),
      {saldo: 18000, reservadoRetiros: 0, moneda: "COP"},
  );
});

test("03 Retiro inferior al minimo rechazado", () => {
  assert.throws(() => validarMontoRetiro(59999));
});

test("04 Monto negativo rechazado", () => {
  assert.throws(() => validarMontoRetiro(-60000));
});

test("05 Monto decimal rechazado", () => {
  assert.throws(() => validarMontoRetiro(60000.5));
});

test("06 Monto texto rechazado", () => {
  assert.throws(() => validarMontoRetiro("60000"));
});

test("07 Monto infinito rechazado", () => {
  assert.throws(() => validarMontoRetiro(Infinity));
});

test("08 Saldo insuficiente rechazado", () => {
  assert.throws(() => solicitar(59999));
});

test("09 Retiro exacto del saldo", () => {
  const r = solicitar(60000);
  assert.equal(r.ganancias.saldo, 0);
  assert.equal(r.ganancias.reservadoRetiros, 60000);
});

test("10 Reserva correcta de 60000", () => {
  const r = solicitar();
  assert.equal(r.ganancias.saldo, 20000);
  assert.equal(r.ganancias.reservadoRetiros, 60000);
  assert.equal(r.retiro.estado, "pendiente");
});

test("11 Conservacion del total al reservar", () => {
  const r = solicitar();
  assert.equal(resumirGanancias(r.ganancias).saldoTotal, 80000);
});

test("12 Pago no descuenta saldo por segunda vez", () => {
  const r = pagar(solicitar());
  assert.equal(r.ganancias.saldo, 20000);
  assert.equal(r.ganancias.reservadoRetiros, 0);
  assert.equal(r.retiro.estado, "pagado");
});

test("13 Reintento de pago idempotente", () => {
  const primero = pagar(solicitar());
  const segundo = pagar(primero);
  assert.equal(segundo.aplicado, false);
  assert.deepEqual(segundo.ganancias, primero.ganancias);
});

test("14 Cambio de referencia pagada rechazado", () => {
  const r = pagar(solicitar());
  assert.throws(() => pagar(r, "OTROBANCO123"));
});

test("15 Rechazo devuelve saldo reservado", () => {
  const r = rechazar(solicitar());
  assert.equal(r.ganancias.saldo, 80000);
  assert.equal(r.ganancias.reservadoRetiros, 0);
  assert.equal(r.retiro.estado, "rechazado");
});

test("16 Rechazo repetido no duplica saldo", () => {
  const primero = rechazar(solicitar());
  const segundo = rechazar(primero);
  assert.equal(segundo.aplicado, false);
  assert.equal(segundo.ganancias.saldo, 80000);
});

test("17 Retiro pagado no puede rechazarse", () => {
  assert.throws(() => rechazar(pagar(solicitar())));
});

test("18 Retiro rechazado no puede pagarse", () => {
  assert.throws(() => pagar(rechazar(solicitar())));
});

test("19 Reserva insuficiente rechazada", () => {
  const r = solicitar();
  r.ganancias.reservadoRetiros = 1;
  assert.throws(() => pagar(r));
  assert.throws(() => rechazar(r));
});

test("20 Titular ajeno rechazado", () => {
  const r = solicitar();
  assert.throws(() => pagarRetiro({
    ...r,
    retiroId,
    mensajeroId: "otro_mensajero",
    referenciaBancaria: "BANCO123456",
  }));
});

test("21 Identificador ajeno rechazado", () => {
  const r = solicitar();
  assert.throws(() => rechazarRetiro({
    ...r,
    retiroId: "otro_retiro_123456789012345",
    mensajeroId,
  }));
});

test("22 Moneda incorrecta rechazada", () => {
  assert.throws(() => validarGanancias({
    saldo: 80000,
    moneda: "USD",
  }));
});

test("23 Saldos negativos rechazados", () => {
  assert.throws(() => validarGanancias({saldo: -1}));
  assert.throws(() => validarGanancias({
    saldo: 80000,
    reservadoRetiros: -1,
  }));
});

test("24 Referencia normalizada", () => {
  assert.equal(
      normalizarReferencia(" banco-123 456 "),
      "BANCO123456",
  );
});

test("25 Referencia invalida rechazada", () => {
  assert.throws(() => normalizarReferencia("ABC"));
  assert.throws(() => normalizarReferencia("BANCO/123456"));
});

test("26 Estado desconocido rechazado", () => {
  const r = solicitar();
  assert.throws(() => validarRetiro({
    ...r.retiro,
    estado: "desconocido",
  }));
});

test("27 Segundo retiro sin fondos rechazado", () => {
  const primero = solicitar();
  assert.throws(() => solicitarRetiro({
    ganancias: primero.ganancias,
    retiroId: "segundo_retiro_123456789012",
    mensajeroId,
    monto: 60000,
  }));
});

test("28 Reservas acumuladas conservan total", () => {
  const primero = solicitar(150000);
  const segundo = solicitarRetiro({
    ganancias: primero.ganancias,
    retiroId: "segundo_retiro_123456789012",
    mensajeroId,
    monto: 60000,
  });

  assert.equal(segundo.ganancias.saldo, 30000);
  assert.equal(segundo.ganancias.reservadoRetiros, 120000);
  assert.equal(
      resumirGanancias(segundo.ganancias).saldoTotal,
      150000,
  );
});

test("29 Pago conserva otras reservas", () => {
  const primero = solicitar(150000);
  const segundo = solicitarRetiro({
    ganancias: primero.ganancias,
    retiroId: "segundo_retiro_123456789012",
    mensajeroId,
    monto: 60000,
  });

  const resultado = pagar({
    ganancias: segundo.ganancias,
    retiro: primero.retiro,
  });

  assert.equal(resultado.ganancias.saldo, 30000);
  assert.equal(resultado.ganancias.reservadoRetiros, 60000);
});

test("30 Desbordamiento numerico rechazado", () => {
  assert.throws(() => validarGanancias({
    saldo: Number.MAX_SAFE_INTEGER,
    reservadoRetiros: 1,
  }));
});

test("31 Nuevas ganancias durante retiro pendiente", () => {
  const r = solicitar();
  r.ganancias.saldo += 9000;
  const resultado = pagar(r);
  assert.equal(resultado.ganancias.saldo, 29000);
  assert.equal(resultado.ganancias.reservadoRetiros, 0);
});

test("32 Operaciones no modifican objetos originales", () => {
  const original = Object.freeze({
    saldo: 80000,
    moneda: "COP",
  });

  const r = solicitarRetiro({
    ganancias: original,
    retiroId,
    mensajeroId,
    monto: 60000,
  });

  Object.freeze(r.ganancias);
  Object.freeze(r.retiro);

  pagar(r);
  rechazar(r);

  assert.equal(original.saldo, 80000);
  assert.equal(r.ganancias.saldo, 20000);
  assert.equal(r.retiro.estado, "pendiente");
});

test("33 Resumen indica elegibilidad correcta", () => {
  assert.equal(
      resumirGanancias({saldo: 59999}).puedeRetirar,
      false,
  );

  assert.equal(
      resumirGanancias({saldo: 60000}).puedeRetirar,
      true,
  );
});

test("34 Retiro superior al minimo permitido", () => {
  const r = solicitar(100000, 75000);
  assert.equal(r.ganancias.saldo, 25000);
  assert.equal(r.ganancias.reservadoRetiros, 75000);
});

test("35 Rechazo conserva reservas de otros retiros", () => {
  const primero = solicitar(150000);
  const segundo = solicitarRetiro({
    ganancias: primero.ganancias,
    retiroId: "segundo_retiro_123456789012",
    mensajeroId,
    monto: 60000,
  });

  const resultado = rechazar({
    ganancias: segundo.ganancias,
    retiro: primero.retiro,
  });

  assert.equal(resultado.ganancias.saldo, 90000);
  assert.equal(resultado.ganancias.reservadoRetiros, 60000);
});
