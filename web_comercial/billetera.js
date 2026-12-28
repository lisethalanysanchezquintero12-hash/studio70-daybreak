import {
  auth,
  functions,
  verificarAppCheck,
} from "./firebase-servicios.js";

import {
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  httpsCallable,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js";

const el = (id) => document.getElementById(id);

const moneda = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});

let version = 0;
let uid = null;
let autorizado = false;
let ocupado = false;
let cursor = null;

const pendientes = new Map();

function vigente(v) {
  return version === v &&
    uid !== null &&
    auth.currentUser?.uid === uid;
}

function mensaje(texto, error = false) {
  el("mensaje").textContent = texto;
  el("mensaje").classList.toggle("error", error);
}

function limpiar() {
  limpiarMovimientos();
  version++;
  uid = null;
  autorizado = false;
  ocupado = false;
  cursor = null;
  pendientes.clear();

  el("contenido").hidden = true;
  el("acceso").hidden = true;
  el("recargas").replaceChildren();
  el("masRecargas").hidden = true;

  for (const id of [
    "saldoDisponible",
    "saldoPromocional",
    "saldoRecargas",
    "saldoReservado",
  ]) {
    el(id).textContent = moneda.format(0);
  }

  el("estadoBono").textContent =
    "Beneficio sujeto a elegibilidad y disponibilidad.";
}

function botones() {
  for (const boton of document.querySelectorAll("button")) {
    boton.disabled = ocupado || !autorizado;
  }
}

async function llamar(nombre, datos, v) {
  if (!vigente(v)) {
    throw new Error("Sesion modificada.");
  }

  await verificarAppCheck();

  if (!vigente(v)) {
    throw new Error("Sesion modificada.");
  }

  const respuesta = await httpsCallable(
    functions,
    nombre,
    {timeout: 60000}
  )(datos);

  if (!vigente(v)) {
    throw new Error("Sesion modificada.");
  }

  return respuesta.data;
}

function importe(valor) {
  if (!Number.isSafeInteger(valor) || valor < 0) {
    throw new Error("Saldo financiero invalido.");
  }

  return moneda.format(valor);
}

function mostrarSaldo(resultado) {
  const b = resultado.billetera;

  if (!b) {
    throw new Error("Billetera no disponible.");
  }

  el("saldoDisponible").textContent =
    importe(b.saldoDisponible);

  el("saldoPromocional").textContent =
    importe(b.saldoPromocional);

  el("saldoRecargas").textContent =
    importe(b.saldoRecargas);

  el("saldoReservado").textContent =
    importe(b.saldoReservado);

  el("estadoBono").textContent =
    resultado.bonoRecibido === true ?
      "Bono asignado. Su uso depende de la elegibilidad del pedido." :
      "Consulta la disponibilidad del bono al activar tu billetera.";

  el("activarBilletera").textContent =
    resultado.bonoRecibido === true ?
      "Consultar beneficio" :
      "Activar mi billetera";
}

async function consultar(v) {
  const resultado = await llamar(
    "consultarBilleteraCliente",
    {},
    v
  );

  mostrarSaldo(resultado);
}

function mostrarRecarga(r) {
  const item = document.createElement("div");
  item.className = "recarga";

  const monto = document.createElement("strong");
  monto.textContent = importe(r.monto);

  const estado = document.createElement("span");

  const estados = {
    pendiente: "Pendiente de verificacion",
    aprobada: "Recarga aprobada",
    rechazado: "Recarga rechazada",
    rechazada: "Recarga rechazada",
  };

  estado.textContent =
    estados[r.estado] || "Estado no disponible";

  item.append(monto, estado);
  el("recargas").append(item);
}

async function historial(v, reiniciar = true) {
  const resultado = await llamar(
    "consultarRecargasCliente",
    {cursor: reiniciar ? null : cursor},
    v
  );

  if (!Array.isArray(resultado.recargas)) {
    throw new Error("Historial no disponible.");
  }

  if (reiniciar) {
    el("recargas").replaceChildren();
  }

  for (const recarga of resultado.recargas) {
    mostrarRecarga(recarga);
  }

  if (reiniciar && resultado.recargas.length === 0) {
    el("recargas").textContent =
      "Todavia no tienes solicitudes de recarga.";
  }

  cursor = resultado.siguienteCursor || null;
  el("masRecargas").hidden = !cursor;
}


// STUDIO70_MOVIMIENTOS_WEB_V1

let cursorMovimientos = null;
const movimientosCargados = new Set();

const panelMovimientos = document.createElement("section");
panelMovimientos.className = "s70-movimientos";
panelMovimientos.hidden = true;

const tituloMovimientos = document.createElement("h2");
tituloMovimientos.textContent = "Movimientos de mi billetera";

const notaMovimientos = document.createElement("p");
notaMovimientos.textContent =
  "Consulta tus bonos, recargas y pagos de servicios.";

const listaMovimientos = document.createElement("div");
listaMovimientos.setAttribute("aria-live", "polite");

const masMovimientos = document.createElement("button");
masMovimientos.type = "button";
masMovimientos.textContent = "Ver mas movimientos";
masMovimientos.hidden = true;

panelMovimientos.append(
  tituloMovimientos,
  notaMovimientos,
  listaMovimientos,
  masMovimientos
);

el("contenido").append(panelMovimientos);

const nombresMovimientos = {
  bono_bienvenida: "Bono de bienvenida",
  recarga: "Recarga aprobada",
  reserva: "Saldo reservado para servicio",
  devolucion: "Saldo devuelto",
  liquidacion: "Pago de servicio completado",
};

function limpiarMovimientos() {
  cursorMovimientos = null;
  movimientosCargados.clear();
  listaMovimientos.replaceChildren();
  masMovimientos.hidden = true;
  panelMovimientos.hidden = true;
}

function crearFilaMovimiento(m) {
  const fila = document.createElement("article");
  fila.className = "s70-movimiento";

  const datos = document.createElement("div");

  const nombre = document.createElement("strong");
  nombre.textContent = nombresMovimientos[m.tipo];

  const fecha = document.createElement("small");

  fecha.textContent = Number.isFinite(m.fecha) ?
    new Intl.DateTimeFormat("es-CO", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/Bogota"
    }).format(new Date(m.fecha)) :
    "Fecha no disponible";

  datos.append(nombre, fecha);

  if (m.servicioId) {
    const referencia = document.createElement("small");
    referencia.textContent = "Servicio: " + m.servicioId;
    datos.append(referencia);
  }

  const monto = document.createElement("strong");
  monto.className = "s70-monto-movimiento";

  const credito = [
    "bono_bienvenida",
    "recarga",
    "devolucion"
  ].includes(m.tipo);

  monto.textContent =
    (credito ? "+ " : m.tipo === "reserva" ? "- " : "") +
    importe(m.monto);

  if (credito) {
    monto.classList.add("s70-credito");
  }

  if (m.tipo === "liquidacion") {
    const nota = document.createElement("small");
    nota.textContent = "Liquidacion del saldo reservado";
    datos.append(nota);
  }

  fila.append(datos, monto);
  return fila;
}

async function cargarMovimientos(v, reiniciar = true) {
  const respuesta = await llamar(
    "consultarMovimientosCliente",
    {cursor: reiniciar ? null : cursorMovimientos},
    v
  );

  if (!vigente(v)) {
    return;
  }

  if (
    respuesta.exitoso !== true ||
    !Array.isArray(respuesta.movimientos)
  ) {
    throw new Error("Movimientos no disponibles.");
  }

  const fragmento = document.createDocumentFragment();
  const ids = new Set(
    reiniciar ? [] : movimientosCargados
  );

  for (const m of respuesta.movimientos) {
    if (
      typeof m.id !== "string" ||
      !Object.hasOwn(nombresMovimientos, m.tipo) ||
      m.moneda !== "COP" ||
      !Number.isSafeInteger(m.monto) ||
      m.monto <= 0 ||
      ids.has(m.id)
    ) {
      throw new Error("Movimiento inconsistente.");
    }

    ids.add(m.id);
    fragmento.append(crearFilaMovimiento(m));
  }

  const siguiente = respuesta.siguienteCursor;

  if (
    siguiente !== null &&
    (
      typeof siguiente !== "string" ||
      !/^[A-Za-z0-9_-]{1,200}$/.test(siguiente) ||
      (!reiniciar && siguiente === cursorMovimientos)
    )
  ) {
    throw new Error("Paginacion inconsistente.");
  }

  if (reiniciar) {
    listaMovimientos.replaceChildren();
  }

  listaMovimientos.append(fragmento);

  movimientosCargados.clear();

  for (const id of ids) {
    movimientosCargados.add(id);
  }

  if (movimientosCargados.size === 0) {
    listaMovimientos.textContent =
      "Todavia no tienes movimientos financieros.";
  }

  cursorMovimientos = siguiente;
  masMovimientos.hidden = !cursorMovimientos;
  panelMovimientos.hidden = false;
}

async function actualizarMovimientosSeguro(v) {
  try {
    await cargarMovimientos(v);
  } catch (error) {
    if (vigente(v)) {
      limpiarMovimientos();
      listaMovimientos.textContent =
        "No fue posible consultar los movimientos. Pulsa Actualizar.";
      panelMovimientos.hidden = false;
    }
  }
}

masMovimientos.addEventListener("click", () => {
  operacion(async (v) => {
    if (cursorMovimientos) {
      await cargarMovimientos(v, false);
    }
  });
});

// FIN STUDIO70_MOVIMIENTOS_WEB_V1

function errorVisible(error) {
  const codigo = error?.code || "";

  if (codigo.includes("permission-denied")) {
    return "Tu cuenta no tiene acceso a esta operacion.";
  }

  if (codigo.includes("unauthenticated")) {
    return "Inicia sesion nuevamente.";
  }

  if (codigo.includes("failed-precondition")) {
    return "La operacion no esta disponible actualmente.";
  }

  return "No fue posible completar la operacion. Intenta nuevamente.";
}

async function operacion(fn) {
  if (ocupado || !autorizado) {
    return;
  }

  const v = version;
  ocupado = true;
  botones();

  try {
    await fn(v);
  } catch (error) {
    if (vigente(v)) {
      mensaje(errorVisible(error), true);
    }
  } finally {
    if (vigente(v)) {
      ocupado = false;
      botones();
    }
  }
}

el("activarBilletera").addEventListener("click", () => {
  operacion(async (v) => {
    const resultado = await llamar(
      "inicializarBilleteraCliente",
      {},
      v
    );

    mostrarSaldo(resultado);
    await actualizarMovimientosSeguro(v);

    if (!vigente(v)) {
      return;
    }

    mensaje(
      resultado.bonoOtorgado === true ?
        "Bono de bienvenida asignado correctamente." :
        "Billetera consultada correctamente."
    );
  });
});

for (const boton of document.querySelectorAll("[data-monto]")) {
  boton.addEventListener("click", () => {
    operacion(async (v) => {
      const monto = Number(boton.dataset.monto);

      if (![10000, 20000, 30000].includes(monto)) {
        throw new Error("Monto invalido.");
      }

      if (!confirm(
        "Solicitar una recarga de " + moneda.format(monto) + "?"
      )) {
        return;
      }

      let recargaId = pendientes.get(monto);

      if (!recargaId) {
        recargaId = crypto.randomUUID();
        pendientes.set(monto, recargaId);
      }

      await llamar(
        "solicitarRecargaCliente",
        {recargaId, monto},
        v
      );

      pendientes.delete(monto);

      await historial(v);

      mensaje(
        "Solicitud registrada. Pendiente de aprobacion administrativa."
      );
    });
  });
}

el("actualizar").addEventListener("click", () => {
  operacion(async (v) => {
    await consultar(v);
    await historial(v);
    await actualizarMovimientosSeguro(v);

    if (!vigente(v)) {
      return;
    }

    mensaje("Billetera actualizada.");
  });
});

el("masRecargas").addEventListener("click", () => {
  operacion(async (v) => {
    await historial(v, false);
  });
});

onAuthStateChanged(auth, async (usuario) => {
  limpiar();

  const v = version;

  if (!usuario || usuario.isAnonymous) {
    el("acceso").hidden = false;
    mensaje("Ingresa con tu cuenta de cliente.");
    return;
  }

  uid = usuario.uid;

  try {
    await usuario.reload();

    if (!vigente(v)) {
      return;
    }

    if (!usuario.emailVerified) {
      el("acceso").hidden = false;
      mensaje("Verifica tu correo para continuar.");
      return;
    }

    await usuario.getIdToken(true);

    if (!vigente(v)) {
      return;
    }

    await consultar(v);
    await historial(v);
    await actualizarMovimientosSeguro(v);

    if (!vigente(v)) {
      return;
    }

    autorizado = true;
    ocupado = false;

    el("contenido").hidden = false;
    botones();

    mensaje("Billetera conectada correctamente.");
  } catch (error) {
    if (vigente(v)) {
      el("contenido").hidden = true;
      el("acceso").hidden = false;
      mensaje(errorVisible(error), true);
    }
  }
});

window.addEventListener("pagehide", limpiar);