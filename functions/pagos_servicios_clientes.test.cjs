"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  crearBilleteraVacia,
  acreditarRecarga,
  acreditarPromocion,
} = require("./billetera_clientes");

const {
  metodoPago,
  crearReserva,
  validarAceptacion,
  cancelarPago,
  finalizarPago,
} = require("./pagos_servicios_clientes");

const servicioId = "ABCDEFGHIJKLMNOPQRST";
const clienteId = "cliente_demo";
const mensajeroId = "mensajero_demo";

function saldo(recargas = 20000, promocion = 10000) {
  let b = crearBilleteraVacia();

  if (recargas > 0) {
    b = acreditarRecarga(b, recargas);
  }

  if (promocion > 0) {
    b = acreditarPromocion(b, promocion);
  }

  return b;
}

function reserva(opciones = {}) {
  return crearReserva({
    servicioId,
    clienteId,
    billetera: saldo(),
    precio: 15000,
    comision: 1500,
    ganancia: 13500,
    promocionPermitida: 10000,
    ...opciones,
  });
}

function cancelar(r, opciones = {}) {
  return cancelarPago({
    servicioId,
    clienteId,
    pago: r.pago,
    billetera: r.billetera,
    ...opciones,
  });
}

function finalizar(r, opciones = {}) {
  return finalizarPago({
    servicioId,
    clienteId,
    mensajeroId,
    pago: r.pago,
    billetera: r.billetera,
    saldoGanancias: 0,
    comisionCobrada: false,
    ...opciones,
  });
}

function aceptar(r, opciones = {}) {
  return validarAceptacion({
    servicioId,
    clienteId,
    pago: r.pago,
    compatible: true,
    comisionCobrada: false,
    ...opciones,
  });
}

test("01 cliente antiguo conserva efectivo", () => {
  assert.equal(metodoPago({}), "efectivo");
});

test("02 metodo desconocido rechazado", () => {
  assert.throws(() => metodoPago({
    metodoPago: "gratis",
  }));
});

test("03 metodo billetera reconocido", () => {
  assert.equal(metodoPago({
    metodoPago: "billetera",
  }), "billetera");
});

test("04 reserva mixta correcta", () => {
  const r = reserva();

  assert.equal(r.pago.reserva.promocional, 10000);
  assert.equal(r.pago.reserva.recargas, 5000);
  assert.equal(r.billetera.saldoRecargas, 15000);
  assert.equal(r.billetera.saldoPromocional, 0);
  assert.equal(r.billetera.reservadoRecargas, 5000);
  assert.equal(r.billetera.reservadoPromocional, 10000);
});

test("05 sin permiso no utiliza promocion", () => {
  const r = reserva({promocionPermitida: 0});

  assert.equal(r.pago.reserva.promocional, 0);
  assert.equal(r.billetera.saldoPromocional, 10000);
  assert.equal(r.pago.reserva.recargas, 15000);
});

test("06 saldo insuficiente rechazado", () => {
  assert.throws(() => reserva({
    billetera: saldo(1000, 1000),
  }));
});

test("07 comision manipulada rechazada", () => {
  assert.throws(() => reserva({
    comision: 1,
  }));
});

test("08 ganancia manipulada rechazada", () => {
  assert.throws(() => reserva({
    ganancia: 15000,
  }));
});

test("09 promocion superior al bono rechazada", () => {
  assert.throws(() => reserva({
    promocionPermitida: 20000,
  }));
});

test("10 precio positivo sin minimo permitido", () => {
  assert.doesNotThrow(() => reserva({
    precio: 1000,
    comision: 100,
    ganancia: 900,
  }));
});

test("11 mensajero antiguo no acepta prepago", () => {
  assert.throws(() => aceptar(reserva(), {
    compatible: false,
  }));
});

test("12 prepago no cobra efectivo ni comision", () => {
  assert.deepEqual(aceptar(reserva()), {
    cobrarComision: false,
    cobrarAlCliente: false,
  });
});

test("13 comision preexistente bloqueada", () => {
  assert.throws(() => aceptar(reserva(), {
    comisionCobrada: true,
  }));
});

test("14 pago ajeno rechazado", () => {
  assert.throws(() => aceptar(reserva(), {
    clienteId: "otro_cliente",
  }));
});

test("15 cancelacion devuelve ambos saldos", () => {
  const r = cancelar(reserva());

  assert.equal(r.aplicado, true);
  assert.equal(r.pago.estado, "devuelto");
  assert.deepEqual(r.billetera, saldo());
});

test("16 cancelacion repetida no duplica dinero", () => {
  const r = cancelar(reserva());
  const repetido = cancelar(r);

  assert.equal(repetido.aplicado, false);
  assert.deepEqual(repetido.billetera, saldo());
});

test("17 liquidacion acredita ganancia neta", () => {
  const r = finalizar(reserva());

  assert.equal(r.aplicado, true);
  assert.equal(r.saldoGanancias, 13500);
  assert.equal(r.pago.estado, "liquidado");
  assert.equal(r.billetera.reservadoRecargas, 0);
  assert.equal(r.billetera.reservadoPromocional, 0);
  assert.equal(r.billetera.saldoRecargas, 15000);
});

test("18 liquidacion repetida no duplica ganancia", () => {
  const r = finalizar(reserva());

  const repetido = finalizar(r, {
    saldoGanancias: r.saldoGanancias,
  });

  assert.equal(repetido.aplicado, false);
  assert.equal(repetido.saldoGanancias, 13500);
});

test("19 no liquida pago devuelto", () => {
  assert.throws(() => finalizar(
    cancelar(reserva()),
  ));
});

test("20 no devuelve pago liquidado", () => {
  assert.throws(() => cancelar(
    finalizar(reserva()),
  ));
});

test("21 no cambia beneficiario de liquidacion", () => {
  const r = finalizar(reserva());

  assert.throws(() => finalizar(r, {
    mensajeroId: "otro_mensajero",
    saldoGanancias: r.saldoGanancias,
  }));
});

test("22 bono completo paga ganancia correcta", () => {
  const r = reserva({
    billetera: saldo(0, 10000),
    precio: 10000,
    comision: 1000,
    ganancia: 9000,
  });

  const f = finalizar(r);

  assert.equal(f.saldoGanancias, 9000);
  assert.equal(f.billetera.saldoPromocional, 0);
  assert.equal(f.billetera.reservadoPromocional, 0);
});

test("23 ganancias separadas se acumulan", () => {
  const r = finalizar(reserva(), {
    saldoGanancias: 20000,
  });

  assert.equal(r.saldoGanancias, 33500);
});

test("24 liquidacion con comision previa rechazada", () => {
  assert.throws(() => finalizar(reserva(), {
    comisionCobrada: true,
  }));
});

test("25 reserva no modifica objeto original", () => {
  const b = saldo();
  const original = JSON.stringify(b);

  reserva({billetera: b});

  assert.equal(JSON.stringify(b), original);
});