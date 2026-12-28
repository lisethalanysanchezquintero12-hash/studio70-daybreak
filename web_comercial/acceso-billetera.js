"use strict";

const ID = "studio70-acceso-billetera";

function normalizar(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function visible(elemento) {
  if (!elemento || !elemento.isConnected) {
    return false;
  }

  return elemento.getClientRects().length > 0 &&
    getComputedStyle(elemento).visibility !== "hidden" &&
    !elemento.closest("[hidden],[inert]");
}

function localizarTarjeta(texto) {
  const candidatos = document.querySelectorAll(
    "button, a, [role='button']"
  );

  return Array.from(candidatos).find((elemento) => {
    if (!visible(elemento)) {
      return false;
    }

    const contenido = normalizar(elemento.textContent);

    return contenido === texto ||
      contenido.startsWith(texto + " ");
  });
}

function localizarPanel() {
  const rastreo = localizarTarjeta("rastrear envio");

  if (!rastreo) {
    return null;
  }

  let contenedor = rastreo.parentElement;

  for (let nivel = 0; contenedor && nivel < 5; nivel++) {
    const contenido = normalizar(contenedor.textContent);

    if (
      contenido.includes("solicitar mensajero") &&
      contenido.includes("mis envios") &&
      contenido.includes("rastrear envio")
    ) {
      const ancestro = contenedor.closest(
        "[role='dialog'], dialog"
      );

      const contexto = ancestro ||
        contenedor.parentElement?.parentElement;

      const textoContexto = normalizar(
        contexto?.textContent
      );

      if (
        textoContexto.includes("mi cuenta") &&
        textoContexto.includes("cerrar sesion")
      ) {
        return contenedor;
      }
    }

    contenedor = contenedor.parentElement;
  }

  return null;
}

function crearAcceso() {
  const enlace = document.createElement("a");

  enlace.id = ID;
  enlace.href = "./billetera.html";
  enlace.className = "s70-tarjeta-billetera";

  const titulo = document.createElement("strong");
  titulo.textContent = "Mi billetera";

  const descripcion = document.createElement("span");
  descripcion.textContent =
    "Consulta tu saldo, bono y recargas";

  enlace.append(titulo, descripcion);

  return enlace;
}

function actualizar() {
  const panel = localizarPanel();
  const existente = document.getElementById(ID);

  if (!panel) {
    if (existente) {
      existente.remove();
    }

    return;
  }

  if (existente && existente.parentElement === panel) {
    return;
  }

  if (existente) {
    existente.remove();
  }

  panel.append(crearAcceso());
}

let programado = false;

function programar() {
  if (programado) {
    return;
  }

  programado = true;

  requestAnimationFrame(() => {
    programado = false;
    actualizar();
  });
}

const observador = new MutationObserver(programar);

observador.observe(document.body, {
  childList: true,
  subtree: true,
  attributes: true,
  characterData: true,
  attributeFilter: [
    "hidden",
    "class",
    "style",
    "open",
    "aria-hidden",
  ],
});

programar();