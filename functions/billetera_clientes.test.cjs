"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const m = require("./billetera_clientes");

const vacia = () => m.crearBilleteraVacia();

const conBono = () => m.acreditarPromocion(
    vacia(), m.BONO_BIENVENIDA,
);

const mixta = () => m.acreditarRecarga(
    conBono(), 20000,
);

test("01 Billetera inicial en cero", () => {
  assert.deepEqual(vacia(), {
    saldoRecargas: 0,
    saldoPromocional: 0,
    reservadoRecargas: 0,
    reservadoPromocional: 0,
  });
});

test("02 Bono configurado en 10000 COP", () => {
  assert.equal(m.BONO_BIENVENIDA, 10000);
  assert.equal(conBono().saldoPromocional, 10000);
  assert.equal(conBono().saldoRecargas, 0);
});

test("03 Recarga separada del bono", () => {
  const b = mixta();
  assert.equal(b.saldoRecargas, 20000);
  assert.equal(b.saldoPromocional, 10000);
});

test("04 Resumen financiero correcto", () => {
  const r = m.resumirBilletera(mixta());
  assert.equal(r.saldoDisponible, 30000);
  assert.equal(r.saldoReservado, 0);
  assert.equal(r.moneda, "COP");
});

test("05 Pago completo con bono autorizado", () => {
  const r = m.reservarPago(conBono(), 8000, 10000);
  assert.equal(r.reserva.promocional, 8000);
  assert.equal(r.reserva.recargas, 0);
  assert.equal(r.billetera.saldoPromocional, 2000);
  assert.equal(r.billetera.reservadoPromocional, 8000);
});

test("06 Pago mixto", () => {
  const r = m.reservarPago(mixta(), 15000, 10000);
  assert.equal(r.reserva.promocional, 10000);
  assert.equal(r.reserva.recargas, 5000);
  assert.equal(r.billetera.saldoRecargas, 15000);
  assert.equal(r.billetera.saldoPromocional, 0);
});

test("07 Pago sin autorizacion promocional", () => {
  const r = m.reservarPago(mixta(), 6000);
  assert.equal(r.reserva.promocional, 0);
  assert.equal(r.reserva.recargas, 6000);
  assert.equal(r.billetera.saldoPromocional, 10000);
});

test("08 Limite promocional respetado", () => {
  const r = m.reservarPago(mixta(), 8000, 3000);
  assert.equal(r.reserva.promocional, 3000);
  assert.equal(r.reserva.recargas, 5000);
});

test("09 Saldo insuficiente rechazado", () => {
  assert.throws(() => {
    m.reservarPago(conBono(), 15000, 10000);
  }, RangeError);
});

test("10 Billetera negativa rechazada", () => {
  assert.throws(() => {
    m.validarBilletera({
      ...vacia(),
      saldoRecargas: -1,
    });
  }, RangeError);
});

test("11 Importes invalidos rechazados", () => {
  for (const n of [-1, 0, 1.5, NaN, Infinity, "10000"]) {
    assert.throws(() => m.acreditarRecarga(vacia(), n));
    assert.throws(() => m.acreditarPromocion(vacia(), n));
    assert.throws(() => m.reservarPago(mixta(), n, 10000));
  }
});

test("12 Desbordamiento protegido", () => {
  const b = {
    ...vacia(),
    saldoRecargas: Number.MAX_SAFE_INTEGER,
  };

  assert.throws(() => m.acreditarRecarga(b, 1));
  assert.throws(() => m.acreditarPromocion(b, 1));
});

test("13 Reserva inconsistente rechazada", () => {
  assert.throws(() => m.validarReserva({
    precio: 10000,
    promocional: 8000,
    recargas: 1000,
  }));
});

test("14 Devolucion completa al origen", () => {
  const original = mixta();
  const r = m.reservarPago(original, 15000, 10000);
  const b = m.devolverReserva(r.billetera, r.reserva);

  assert.deepEqual(b, original);
});

test("15 Devolucion sin reserva rechazada", () => {
  assert.throws(() => m.devolverReserva(vacia(), {
    precio: 6000,
    promocional: 6000,
    recargas: 0,
  }));
});

test("16 Liquidacion promocional correcta", () => {
  const r = m.reservarPago(conBono(), 10000, 10000);

  const l = m.liquidarReserva(
      r.billetera, r.reserva, 1000,
  );

  assert.equal(l.liquidacion.gananciaMensajero, 9000);
  assert.equal(l.liquidacion.comisionEmpresa, 1000);
  assert.equal(l.liquidacion.pagadoPromocion, 10000);
  assert.deepEqual(l.billetera, vacia());
});

test("17 Liquidacion mixta correcta", () => {
  const r = m.reservarPago(mixta(), 15000, 10000);

  const l = m.liquidarReserva(
      r.billetera, r.reserva, 1500,
  );

  assert.equal(l.liquidacion.gananciaMensajero, 13500);
  assert.equal(l.liquidacion.pagadoRecargas, 5000);
  assert.equal(l.liquidacion.pagadoPromocion, 10000);
  assert.equal(l.billetera.saldoRecargas, 15000);
  assert.equal(l.billetera.reservadoRecargas, 0);
  assert.equal(l.billetera.reservadoPromocional, 0);
});

test("18 Comision manipulada rechazada", () => {
  const r = m.reservarPago(conBono(), 10000, 10000);

  assert.throws(() => m.liquidarReserva(
      r.billetera, r.reserva, 2000,
  ));
});

test("19 Redondeo y conservacion del importe", () => {
  const r = m.reservarPago(mixta(), 6789, 10000);

  const l = m.liquidarReserva(
      r.billetera, r.reserva, 679,
  );

  assert.equal(l.liquidacion.gananciaMensajero, 6110);
  assert.equal(
      l.liquidacion.gananciaMensajero +
      l.liquidacion.comisionEmpresa,
      6789,
  );
});

test("20 Operaciones no mutan la billetera original", () => {
  const b = Object.freeze(mixta());
  const antes = JSON.stringify(b);

  m.reservarPago(b, 8000, 10000);
  m.acreditarRecarga(b, 10000);
  m.acreditarPromocion(b, 1000);

  assert.equal(JSON.stringify(b), antes);
});

test("21 Reservas multiples conservan fondos", () => {
  const a = m.reservarPago(mixta(), 8000, 10000);

  const b = m.reservarPago(
      a.billetera, 12000, 2000,
  );

  const l = m.liquidarReserva(
      b.billetera, a.reserva, 800,
  );

  const final = m.devolverReserva(
      l.billetera, b.reserva,
  );

  assert.equal(final.saldoRecargas, 20000);
  assert.equal(final.saldoPromocional, 2000);
  assert.equal(final.reservadoRecargas, 0);
  assert.equal(final.reservadoPromocional, 0);
});

test("22 Liquidacion sin fondos reservados rechazada", () => {
  assert.throws(() => m.liquidarReserva(
      vacia(),
      {
        precio: 10000,
        promocional: 10000,
        recargas: 0,
      },
      1000,
  ));
});

test("23 Limite promocional invalido rechazado", () => {
  for (const n of [-1, 1.5, NaN, Infinity, "10000"]) {
    assert.throws(() => m.reservarPago(mixta(), 6000, n));
  }
});

test("24 Billeteras incompletas rechazadas", () => {
  for (const b of [null, {}, [], "saldo"]) {
    assert.throws(() => m.validarBilletera(b));
  }
});

test("25 Conservacion durante reserva y devolucion", () => {
  const inicial = m.resumirBilletera(mixta());

  const r = m.reservarPago(mixta(), 17000, 10000);
  const durante = m.resumirBilletera(r.billetera);

  assert.equal(
      durante.saldoDisponible + durante.saldoReservado,
      inicial.saldoDisponible,
  );

  const final = m.resumirBilletera(
      m.devolverReserva(r.billetera, r.reserva),
  );

  assert.deepEqual(final, inicial);
});