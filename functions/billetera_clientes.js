"use strict";

const {
  validarSaldo,
  acreditar,
  debitar,
  validarComision,
} = require("./billetera_mensajeros");

const BONO_BIENVENIDA = 10000;
const MONEDA = "COP";

/**
 * Valida un importe positivo en pesos colombianos.
 * @param {number} importe Importe.
 * @return {number} Importe validado.
 */
function validarImporte(importe) {
  validarSaldo(importe);

  if (importe === 0) {
    throw new RangeError("Importe debe ser positivo");
  }

  return importe;
}

/**
 * Suma importes sin desbordamientos.
 * @param {number} a Primer importe.
 * @param {number} b Segundo importe.
 * @return {number} Total seguro.
 */
function sumar(a, b) {
  return validarSaldo(validarSaldo(a) + validarSaldo(b));
}

/**
 * Valida los componentes de una billetera.
 * @param {Object} billetera Billetera.
 * @return {Object} Saldos validados.
 */
function validarBilletera(billetera) {
  if (!billetera ||
      typeof billetera !== "object" ||
      Array.isArray(billetera)) {
    throw new TypeError("Billetera invalida");
  }

  const saldoRecargas = validarSaldo(billetera.saldoRecargas);
  const saldoPromocional = validarSaldo(
      billetera.saldoPromocional,
  );

  const reservadoRecargas = validarSaldo(
      billetera.reservadoRecargas,
  );

  const reservadoPromocional = validarSaldo(
      billetera.reservadoPromocional,
  );

  const disponible = sumar(
      saldoRecargas, saldoPromocional,
  );

  const reservado = sumar(
      reservadoRecargas, reservadoPromocional,
  );

  sumar(disponible, reservado);

  return {
    saldoRecargas,
    saldoPromocional,
    reservadoRecargas,
    reservadoPromocional,
  };
}

/**
 * Construye una billetera inicial sin dinero.
 * @return {Object} Billetera inicial.
 */
function crearBilleteraVacia() {
  return {
    saldoRecargas: 0,
    saldoPromocional: 0,
    reservadoRecargas: 0,
    reservadoPromocional: 0,
  };
}

/**
 * Calcula el resumen de una billetera.
 * @param {Object} billetera Billetera.
 * @return {Object} Resumen financiero.
 */
function resumirBilletera(billetera) {
  const b = validarBilletera(billetera);

  return {
    ...b,
    saldoDisponible: sumar(
        b.saldoRecargas, b.saldoPromocional,
    ),
    saldoReservado: sumar(
        b.reservadoRecargas, b.reservadoPromocional,
    ),
    moneda: MONEDA,
  };
}

/**
 * Calcula una acreditacion de dinero recargado.
 * @param {Object} billetera Billetera.
 * @param {number} importe Importe aprobado.
 * @return {Object} Nueva billetera.
 */
function acreditarRecarga(billetera, importe) {
  const b = validarBilletera(billetera);

  b.saldoRecargas = acreditar(
      b.saldoRecargas, validarImporte(importe),
  );

  return validarBilletera(b);
}

/**
 * Calcula una acreditacion promocional.
 * No concede bonos ni valida elegibilidad.
 * @param {Object} billetera Billetera.
 * @param {number} importe Importe promocional.
 * @return {Object} Nueva billetera.
 */
function acreditarPromocion(billetera, importe) {
  const b = validarBilletera(billetera);

  b.saldoPromocional = acreditar(
      b.saldoPromocional, validarImporte(importe),
  );

  return validarBilletera(b);
}

/**
 * Calcula una reserva usando promocion autorizada.
 * @param {Object} billetera Billetera.
 * @param {number} precio Precio del servicio.
 * @param {number} promocionPermitida Limite autorizado.
 * @return {Object} Billetera y reserva.
 */
function reservarPago(
    billetera, precio, promocionPermitida = 0,
) {
  const b = validarBilletera(billetera);

  validarImporte(precio);
  validarSaldo(promocionPermitida);

  const promocional = Math.min(
      precio,
      b.saldoPromocional,
      promocionPermitida,
  );

  const recargas = precio - promocional;

  if (recargas > b.saldoRecargas) {
    throw new RangeError("Saldo insuficiente");
  }

  b.saldoPromocional -= promocional;
  b.saldoRecargas -= recargas;

  b.reservadoPromocional = sumar(
      b.reservadoPromocional, promocional,
  );

  b.reservadoRecargas = sumar(
      b.reservadoRecargas, recargas,
  );

  return {
    billetera: validarBilletera(b),
    reserva: {
      precio,
      promocional,
      recargas,
    },
  };
}

/**
 * Valida la composicion de una reserva.
 * @param {Object} reserva Reserva financiera.
 * @return {Object} Reserva validada.
 */
function validarReserva(reserva) {
  if (!reserva ||
      typeof reserva !== "object" ||
      Array.isArray(reserva)) {
    throw new TypeError("Reserva invalida");
  }

  const precio = validarImporte(reserva.precio);
  const promocional = validarSaldo(reserva.promocional);
  const recargas = validarSaldo(reserva.recargas);

  if (sumar(promocional, recargas) !== precio) {
    throw new RangeError("Reserva inconsistente");
  }

  return {precio, promocional, recargas};
}

/**
 * Retira una reserva del saldo reservado.
 * @param {Object} billetera Billetera.
 * @param {Object} reserva Reserva.
 * @return {Object} Billetera actualizada.
 */
function retirarReserva(billetera, reserva) {
  const b = validarBilletera(billetera);
  const r = validarReserva(reserva);

  if (r.recargas > b.reservadoRecargas ||
      r.promocional > b.reservadoPromocional) {
    throw new RangeError("Reserva insuficiente");
  }

  if (r.recargas > 0) {
    b.reservadoRecargas = debitar(
        b.reservadoRecargas, r.recargas,
    );
  }

  if (r.promocional > 0) {
    b.reservadoPromocional = debitar(
        b.reservadoPromocional, r.promocional,
    );
  }

  return validarBilletera(b);
}

/**
 * Calcula una devolucion al origen de los fondos.
 * @param {Object} billetera Billetera.
 * @param {Object} reserva Reserva cancelada.
 * @return {Object} Billetera actualizada.
 */
function devolverReserva(billetera, reserva) {
  const r = validarReserva(reserva);
  const b = retirarReserva(billetera, r);

  b.saldoRecargas = sumar(
      b.saldoRecargas, r.recargas,
  );

  b.saldoPromocional = sumar(
      b.saldoPromocional, r.promocional,
  );

  return validarBilletera(b);
}

/**
 * Calcula la liquidacion de un servicio entregado.
 * @param {Object} billetera Billetera.
 * @param {Object} reserva Reserva.
 * @param {number} comision Comision original.
 * @return {Object} Resultado financiero.
 */
function liquidarReserva(
    billetera, reserva, comision,
) {
  const r = validarReserva(reserva);

  validarComision(r.precio, comision);

  const b = retirarReserva(billetera, r);
  const gananciaMensajero = r.precio - comision;

  return {
    billetera: b,
    liquidacion: {
      precioTotal: r.precio,
      pagadoRecargas: r.recargas,
      pagadoPromocion: r.promocional,
      comisionEmpresa: comision,
      gananciaMensajero,
      moneda: MONEDA,
    },
  };
}

module.exports = {
  BONO_BIENVENIDA,
  MONEDA,
  validarBilletera,
  crearBilleteraVacia,
  resumirBilletera,
  acreditarRecarga,
  acreditarPromocion,
  reservarPago,
  validarReserva,
  devolverReserva,
  liquidarReserva,
};
