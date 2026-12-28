"use strict";

// STUDIO70_MOTOR_RETIROS_GANANCIAS_V1

const RETIRO_MINIMO = 60000;
const MONEDA = "COP";

/**
 * Exige el cumplimiento de una condicion.
 * @param {*} condicion Condicion que debe cumplirse.
 * @param {string} mensaje Mensaje de validacion.
 * @return {void} No retorna.
 */
function exigir(condicion, mensaje) {
  if (!condicion) {
    throw new Error(mensaje);
  }
}

/**
 * Valida un importe entero no negativo.
 * @param {number} valor Valor que se valida.
 * @param {string} nombre Nombre del valor.
 * @return {number} Valor entero validado.
 */
function entero(valor, nombre) {
  exigir(
      Number.isSafeInteger(valor) && valor >= 0,
      nombre + " invalido.",
  );

  return valor;
}

/**
 * Valida un identificador operativo.
 * @param {string} valor Identificador recibido.
 * @param {string} nombre Nombre del identificador.
 * @return {string} Identificador validado.
 */
function identificador(valor, nombre) {
  exigir(
      typeof valor === "string" &&
      /^[A-Za-z0-9_-]{1,128}$/.test(valor),
      nombre + " invalido.",
  );

  return valor;
}

/**
 * Valida el identificador del retiro.
 * @param {string} valor Identificador del retiro.
 * @return {string} Identificador validado.
 */
function validarIdRetiro(valor) {
  exigir(
      typeof valor === "string" &&
      /^[A-Za-z0-9_-]{20,80}$/.test(valor),
      "Identificador de retiro invalido.",
  );

  return valor;
}

/**
 * Comprueba el monto minimo del retiro.
 * @param {number} monto Monto solicitado.
 * @return {number} Monto validado.
 */
function validarMontoRetiro(monto) {
  entero(monto, "Monto");

  exigir(
      monto >= RETIRO_MINIMO,
      "El retiro minimo es de 60000 COP.",
  );

  return monto;
}

/**
 * Valida el saldo y las reservas de ganancias.
 * @param {Object} registro Registro de ganancias.
 * @return {Object} Saldos validados.
 */
function validarGanancias(registro) {
  exigir(
      registro &&
      typeof registro === "object" &&
      !Array.isArray(registro),
      "Registro de ganancias invalido.",
  );

  const saldo = entero(registro.saldo, "Saldo");

  const reservadoRetiros = entero(
      registro.reservadoRetiros === undefined ?
        0 : registro.reservadoRetiros,
      "Saldo reservado",
  );

  exigir(
      registro.moneda === undefined ||
      registro.moneda === MONEDA,
      "Moneda invalida.",
  );

  exigir(
      Number.isSafeInteger(saldo + reservadoRetiros),
      "Total de ganancias fuera de rango.",
  );

  return {
    saldo,
    reservadoRetiros,
    moneda: MONEDA,
  };
}

/**
 * Construye el resumen de ganancias disponibles.
 * @param {Object} registro Registro de ganancias.
 * @return {Object} Resumen de ganancias.
 */
function resumirGanancias(registro) {
  const datos = validarGanancias(registro);

  return {
    ...datos,
    saldoDisponible: datos.saldo,
    saldoTotal: datos.saldo + datos.reservadoRetiros,
    retiroMinimo: RETIRO_MINIMO,
    puedeRetirar: datos.saldo >= RETIRO_MINIMO,
  };
}

/**
 * Normaliza una referencia bancaria.
 * @param {string} valor Referencia bancaria recibida.
 * @return {string} Referencia normalizada.
 */
function normalizarReferencia(valor) {
  exigir(
      typeof valor === "string" &&
      valor.length <= 160,
      "Referencia bancaria invalida.",
  );

  const referencia = valor.trim()
      .toUpperCase()
      .replace(/[\s-]+/g, "");

  exigir(
      /^[A-Z0-9]{6,80}$/.test(referencia),
      "Referencia bancaria invalida.",
  );

  return referencia;
}

/**
 * Valida la estructura y estado de un retiro.
 * @param {Object} retiro Registro del retiro.
 * @return {Object} Retiro validado.
 */
function validarRetiro(retiro) {
  exigir(
      retiro &&
      typeof retiro === "object" &&
      !Array.isArray(retiro),
      "Retiro invalido.",
  );

  exigir(retiro.version === 1, "Version invalida.");

  validarIdRetiro(retiro.retiroId);

  identificador(
      retiro.mensajeroId,
      "Mensajero",
  );

  validarMontoRetiro(retiro.monto);

  exigir(
      retiro.moneda === MONEDA,
      "Moneda de retiro invalida.",
  );

  exigir(
      ["pendiente", "pagado", "rechazado"]
          .includes(retiro.estado),
      "Estado de retiro invalido.",
  );

  if (retiro.estado === "pagado") {
    exigir(
        normalizarReferencia(retiro.referenciaBancaria) ===
        retiro.referenciaBancaria,
        "Referencia de pago inconsistente.",
    );
  }

  return retiro;
}

/**
 * Reserva ganancias para una solicitud de retiro.
 * @param {Object} datos Datos de solicitud.
 * @return {Object} Resultado de reserva y solicitud.
 */
function solicitarRetiro({
  ganancias,
  retiroId,
  mensajeroId,
  monto,
}) {
  const actual = validarGanancias(ganancias);

  validarIdRetiro(retiroId);
  identificador(mensajeroId, "Mensajero");
  validarMontoRetiro(monto);

  exigir(
      actual.saldo >= monto,
      "Ganancias disponibles insuficientes.",
  );

  const nuevo = validarGanancias({
    saldo: actual.saldo - monto,
    reservadoRetiros: actual.reservadoRetiros + monto,
    moneda: MONEDA,
  });

  return {
    ganancias: nuevo,
    retiro: {
      version: 1,
      retiroId,
      mensajeroId,
      monto,
      moneda: MONEDA,
      estado: "pendiente",
    },
    aplicado: true,
  };
}

/**
 * Comprueba la titularidad de un retiro.
 * @param {Object} retiro Registro del retiro.
 * @param {string} retiroId Identificador esperado.
 * @param {string} mensajeroId Titular esperado.
 * @return {void} No retorna.
 */
function verificarTitular(retiro, retiroId, mensajeroId) {
  validarRetiro(retiro);

  exigir(
      retiro.retiroId === retiroId &&
      retiro.mensajeroId === mensajeroId,
      "Retiro ajeno o inconsistente.",
  );
}

/**
 * Registra el pago de un retiro.
 * @param {Object} datos Datos de liquidacion.
 * @return {Object} Resultado del pago del retiro.
 */
function pagarRetiro({
  ganancias,
  retiro,
  retiroId,
  mensajeroId,
  referenciaBancaria,
}) {
  const actual = validarGanancias(ganancias);

  verificarTitular(retiro, retiroId, mensajeroId);

  const referencia = normalizarReferencia(
      referenciaBancaria,
  );

  if (retiro.estado === "pagado") {
    exigir(
        retiro.referenciaBancaria === referencia,
        "Retiro pagado con otra referencia.",
    );

    return {
      ganancias: actual,
      retiro: {...retiro},
      aplicado: false,
    };
  }

  exigir(
      retiro.estado === "pendiente",
      "Retiro no pendiente.",
  );

  exigir(
      actual.reservadoRetiros >= retiro.monto,
      "Reserva de retiro insuficiente.",
  );

  return {
    ganancias: validarGanancias({
      saldo: actual.saldo,
      reservadoRetiros:
        actual.reservadoRetiros - retiro.monto,
      moneda: MONEDA,
    }),
    retiro: {
      ...retiro,
      estado: "pagado",
      referenciaBancaria: referencia,
    },
    aplicado: true,
  };
}

/**
 * Rechaza un retiro y libera su reserva.
 * @param {Object} datos Datos de rechazo.
 * @return {Object} Resultado del rechazo del retiro.
 */
function rechazarRetiro({
  ganancias,
  retiro,
  retiroId,
  mensajeroId,
}) {
  const actual = validarGanancias(ganancias);

  verificarTitular(retiro, retiroId, mensajeroId);

  if (retiro.estado === "rechazado") {
    return {
      ganancias: actual,
      retiro: {...retiro},
      aplicado: false,
    };
  }

  exigir(
      retiro.estado === "pendiente",
      "Retiro no pendiente.",
  );

  exigir(
      actual.reservadoRetiros >= retiro.monto,
      "Reserva de retiro insuficiente.",
  );

  return {
    ganancias: validarGanancias({
      saldo: actual.saldo + retiro.monto,
      reservadoRetiros:
        actual.reservadoRetiros - retiro.monto,
      moneda: MONEDA,
    }),
    retiro: {
      ...retiro,
      estado: "rechazado",
    },
    aplicado: true,
  };
}

module.exports = {
  RETIRO_MINIMO,
  MONEDA,
  validarMontoRetiro,
  validarGanancias,
  resumirGanancias,
  validarRetiro,
  normalizarReferencia,
  solicitarRetiro,
  pagarRetiro,
  rechazarRetiro,
};
