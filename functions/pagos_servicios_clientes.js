"use strict";

const {
  validarBilletera,
  reservarPago,
  validarReserva,
  devolverReserva,
  liquidarReserva,
} = require("./billetera_clientes");

const {
  acreditar,
  validarSaldo,
  validarComision,
} = require("./billetera_mensajeros");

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
 * Valida el identificador de servicio.
  * @param {string} id Identificador del servicio.
  * @return {void} No retorna.
 */
function validarServicioId(id) {
  exigir(
      typeof id === "string" &&
    /^[A-Za-z0-9]{20}$/.test(id),
      "Servicio invalido",
  );
}

/**
 * Valida la identidad del usuario.
  * @param {string} uid Identificador del usuario.
 */
function validarUid(uid) {
  exigir(
      typeof uid === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(uid),
      "Identidad invalida",
  );
}

/**
 * Determina el metodo de pago autorizado.
  * @param {Object} datos Datos de pago.
  * @return {string} Metodo de pago.
 */
function metodoPago(datos) {
  const metodo = datos.metodoPago === undefined ?
    "efectivo" : datos.metodoPago;

  exigir(
      metodo === "efectivo" ||
    metodo === "billetera",
      "Metodo de pago invalido",
  );

  return metodo;
}

/**
 * Comprueba los importes del servicio.
  * @param {number} precio Precio del servicio.
  * @param {number} comision Comision empresarial.
  * @param {number} ganancia Ganancia del mensajero.
 */
function validarPrecio(precio, comision, ganancia) {
  exigir(
      Number.isSafeInteger(precio) &&
    precio > 0,
      "Precio invalido",
  );

  validarComision(precio, comision);

  exigir(
      Number.isSafeInteger(ganancia) &&
    ganancia === precio - comision,
      "Ganancia invalida",
  );
}

/**
 * Valida el contrato financiero del pago.
  * @param {Object} pago Registro financiero.
 * @return {Object} Pago validado.
 */
function validarPago(pago) {
  exigir(
      pago && typeof pago === "object",
      "Pago inexistente",
  );

  validarServicioId(pago.servicioId);
  validarUid(pago.clienteId);

  exigir(
      pago.metodoPago === "billetera" &&
    pago.moneda === "COP" &&
    pago.version === 1,
      "Contrato de pago invalido",
  );

  exigir(
      ["reservado", "devuelto", "liquidado"]
          .includes(pago.estado),
      "Estado financiero invalido",
  );

  validarReserva(pago.reserva);

  validarPrecio(
      pago.reserva.precio,
      pago.comisionEmpresa,
      pago.gananciaMensajero,
  );

  return pago;
}

/**
 * Construye una reserva financiera.
 * @return {Object} Reserva y billetera resultantes.
 */
function crearReserva({
  servicioId,
  clienteId,
  billetera,
  precio,
  comision,
  ganancia,
  promocionPermitida = 0,
}) {
  validarServicioId(servicioId);
  validarUid(clienteId);
  validarPrecio(precio, comision, ganancia);
  validarBilletera(billetera);

  exigir(
      Number.isSafeInteger(promocionPermitida) &&
    promocionPermitida >= 0 &&
    promocionPermitida <= 10000,
      "Promocion invalida",
  );

  const resultado = reservarPago(
      billetera,
      precio,
      promocionPermitida,
  );

  const pago = {
    version: 1,
    servicioId,
    clienteId,
    metodoPago: "billetera",
    moneda: "COP",
    estado: "reservado",
    reserva: resultado.reserva,
    comisionEmpresa: comision,
    gananciaMensajero: ganancia,
  };

  validarPago(pago);

  return {
    billetera: resultado.billetera,
    pago,
  };
}

/**
 * Comprueba la relacion entre pago y servicio.
  * @param {Object} pago Registro del pago.
  * @param {string} servicioId Identificador del servicio.
  * @param {string} clienteId Identificador del cliente.
 */
function validarVinculo(pago, servicioId, clienteId) {
  validarPago(pago);

  exigir(
      pago.servicioId === servicioId &&
    pago.clienteId === clienteId,
      "Pago no pertenece al servicio",
  );
}

/**
 * Valida las condiciones financieras de aceptacion.
 * @return {Object} Resultado de validacion.
 */
function validarAceptacion({
  pago,
  servicioId,
  clienteId,
  compatible,
  comisionCobrada,
}) {
  validarVinculo(pago, servicioId, clienteId);

  exigir(
      pago.estado === "reservado",
      "Pago no reservado",
  );

  exigir(
      compatible === true,
      "Mensajero sin compatibilidad financiera",
  );

  exigir(
      comisionCobrada === false,
      "Comision duplicada",
  );

  return {
    cobrarComision: false,
    cobrarAlCliente: false,
  };
}

/**
 * Procesa la devolucion de una reserva.
 * @return {Object} Resultado de devolucion.
 */
function cancelarPago({
  pago,
  servicioId,
  clienteId,
  billetera,
}) {
  validarVinculo(pago, servicioId, clienteId);
  validarBilletera(billetera);

  if (pago.estado === "devuelto") {
    return {
      aplicado: false,
      billetera,
      pago,
    };
  }

  exigir(
      pago.estado === "reservado",
      "Pago no reembolsable",
  );

  return {
    aplicado: true,
    billetera: devolverReserva(
        billetera,
        pago.reserva,
    ),
    pago: {
      ...pago,
      estado: "devuelto",
    },
  };
}

/**
 * Procesa la liquidacion del pago.
 * @return {Object} Resultado de liquidacion.
 */
function finalizarPago({
  pago,
  servicioId,
  clienteId,
  mensajeroId,
  billetera,
  saldoGanancias,
  comisionCobrada,
}) {
  validarVinculo(pago, servicioId, clienteId);
  validarUid(mensajeroId);
  validarBilletera(billetera);
  validarSaldo(saldoGanancias);

  exigir(
      comisionCobrada === false,
      "Comision duplicada",
  );

  if (pago.estado === "liquidado") {
    exigir(
        pago.mensajeroId === mensajeroId,
        "Liquidacion de otro mensajero",
    );

    return {
      aplicado: false,
      billetera,
      saldoGanancias,
      pago,
    };
  }

  exigir(
      pago.estado === "reservado",
      "Pago no liquidable",
  );

  const resultado = liquidarReserva(
      billetera,
      pago.reserva,
      pago.comisionEmpresa,
  );

  exigir(
      resultado.liquidacion.gananciaMensajero ===
      pago.gananciaMensajero,
      "Liquidacion inconsistente",
  );

  return {
    aplicado: true,
    billetera: resultado.billetera,
    saldoGanancias: acreditar(
        saldoGanancias,
        pago.gananciaMensajero,
    ),
    liquidacion: resultado.liquidacion,
    pago: {
      ...pago,
      estado: "liquidado",
      mensajeroId,
    },
  };
}

module.exports = {
  metodoPago,
  validarPrecio,
  validarPago,
  crearReserva,
  validarAceptacion,
  cancelarPago,
  finalizarPago,
};
