import {auth, db, functions, verificarAppCheck} from "./firebase-servicios.js";

import {
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    collection,
    query,
    orderBy,
    limit,
    onSnapshot
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import {
    httpsCallable
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js";

// STUDIO70_ADMIN_WEB_V1

const ADMIN_UID = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";
const el = id => document.getElementById(id);

let pedidos = [];
let mensajeros = [];
let cancelar = [];
let version = 0;
let autorizado = false;
const operaciones = new Set();

function mensaje(texto, error = false) {
    el("mensaje").textContent = texto;
    el("mensaje").classList.toggle("error", error);
}

function estadoNormalizado(estado) {
    return String(estado || "").replaceAll(" ", "_");
}

function texto(valor) {
    return valor === null || valor === undefined ? "-" : String(valor);
}

function agregar(padre, etiqueta, contenido, clase) {
    const nodo = document.createElement(etiqueta);
    nodo.textContent = texto(contenido);
    if (clase) nodo.className = clase;
    padre.append(nodo);
    return nodo;
}

function limpiar() {
    cerrarEvidenciasWeb();
    cerrarDocumentosWeb();
    cerrarGestionMensajeroWeb();
    operacionesMensajerosWeb.clear();
    limpiarFinanzas();
    version++;
    autorizado = false;
    cancelar.forEach(fn => fn());
    cancelar = [];
    pedidos = [];
    mensajeros = [];
    operaciones.clear();

    el("lista-pedidos").replaceChildren();
    el("lista-mensajeros").replaceChildren();
    el("identidad").textContent = "";

    for (const id of ["total","pendientes","proceso","entregados"]) {
        el(id).textContent = "0";
    }

    el("panel").hidden = true;
    el("salir").hidden = true;
    el("acceso").hidden = false;
}

function vigente(v) {
    return autorizado &&
        version === v &&
        auth.currentUser?.uid === ADMIN_UID;
}

const transiciones = Object.freeze({
    pendiente: ["cancelado"],
    asignado: ["recogido","cancelado"],
    recogido: ["en_camino"],
    en_camino: ["entregado"],
    entregado: [],
    cancelado: []
});


// STUDIO70_ADMIN_EVIDENCIAS_WEB_V1

let sesionEvidenciasWeb = null;

function evidenciasLocalWeb() {
    return location.origin === "http://127.0.0.1:15004";
}

function evidenciasVigentesWeb(s) {
    return sesionEvidenciasWeb === s &&
        evidenciasLocalWeb() &&
        vigente(s.version) &&
        auth.currentUser?.uid === s.uid &&
        s.dialogo.isConnected;
}

function cerrarEvidenciasWeb() {
    const s = sesionEvidenciasWeb;

    sesionEvidenciasWeb = null;

    if (!s) return;

    for (const url of s.urls) {
        URL.revokeObjectURL(url);
    }

    s.urls.clear();

    s.dialogo.replaceChildren();

    if (s.dialogo.open) {
        s.dialogo.close();
    }

    s.dialogo.remove();
}

async function cargarEvidenciaWeb(s, tipo, destino, boton) {
    if (!evidenciasVigentesWeb(s)) return;
    if (s.ocupadas.has(tipo)) return;

    s.ocupadas.add(tipo);
    boton.disabled = true;

    destino.replaceChildren();
    agregar(destino, "p", "Consultando fotografia...");

    try {
        await verificarAppCheck();

        if (!evidenciasVigentesWeb(s)) return;

        const ejecutar = httpsCallable(
            functions,
            "consultarEvidenciaServicio",
            {timeout: 90000}
        );

        const respuesta = await ejecutar({
            servicioId: s.id,
            tipo
        });

        if (!evidenciasVigentesWeb(s)) return;

        const d = respuesta.data;

        if (!d ||
            d.exitoso !== true ||
            d.servicioId !== s.id ||
            d.tipo !== tipo ||
            typeof d.disponible !== "boolean") {
            throw new Error("Respuesta de evidencia invalida.");
        }

        destino.replaceChildren();

        if (!d.disponible) {
            agregar(destino, "p", "Fotografia no disponible.");
            return;
        }

        const maxBytes = 1024 * 1024;
        const maxBase64 = Math.ceil(maxBytes / 3) * 4;

        if (d.contentType !== "image/jpeg" ||
            typeof d.contenidoBase64 !== "string" ||
            d.contenidoBase64.length === 0 ||
            d.contenidoBase64.length > maxBase64 ||
            !Number.isSafeInteger(d.tamano) ||
            d.tamano <= 0 ||
            d.tamano > maxBytes ||
            typeof d.sha256 !== "string" ||
            !/^[a-f0-9]{64}$/i.test(d.sha256)) {
            throw new Error("Formato de fotografia invalido.");
        }

        const binario = atob(d.contenidoBase64);

        if (binario.length !== d.tamano ||
            binario.length < 3 ||
            binario.charCodeAt(0) !== 255 ||
            binario.charCodeAt(1) !== 216 ||
            binario.charCodeAt(2) !== 255) {
            throw new Error("Contenido fotografico invalido.");
        }

        const bytes = Uint8Array.from(
            binario,
            caracter => caracter.charCodeAt(0)
        );

        const digest = await crypto.subtle.digest(
            "SHA-256",
            bytes
        );

        const hash = Array.from(new Uint8Array(digest))
            .map(b => b.toString(16).padStart(2, "0"))
            .join("");

        if (!evidenciasVigentesWeb(s)) return;

        if (hash !== d.sha256.toLowerCase()) {
            throw new Error("Integridad fotografica invalida.");
        }

        const blob = new Blob(
            [bytes],
            {type: "image/jpeg"}
        );

        const url = URL.createObjectURL(blob);

        s.urls.add(url);

        const imagen = document.createElement("img");

        imagen.alt = tipo === "recogida"
            ? "Fotografia de recogida"
            : "Fotografia de entrega";

        imagen.style.maxWidth = "100%";
        imagen.style.maxHeight = "55vh";
        imagen.style.objectFit = "contain";
        imagen.style.display = "block";

        imagen.src = url;

        destino.append(imagen);

        agregar(destino, "p", "Evidencia verificada.");

    } catch (error) {
        if (evidenciasVigentesWeb(s)) {
            destino.replaceChildren();

            agregar(
                destino,
                "p",
                "No fue posible consultar la fotografia."
            );
        }
    } finally {
        if (evidenciasVigentesWeb(s)) {
            s.ocupadas.delete(tipo);
            boton.disabled = false;
        }
    }
}

function abrirEvidenciasWeb(id) {
    const v = version;

    if (!evidenciasLocalWeb() ||
        !vigente(v) ||
        !/^[A-Za-z0-9]{20}$/.test(id)) {
        return;
    }

    const pedido = pedidos.find(p => p.id === id);

    if (!pedido || pedido.datos.versionEvidencias !== 1) {
        return;
    }

    cerrarEvidenciasWeb();

    const dialogo = document.createElement("dialog");

    dialogo.style.width = "min(720px, 90vw)";
    dialogo.style.maxHeight = "85vh";
    dialogo.style.overflow = "auto";
    dialogo.style.padding = "20px";
    dialogo.style.borderRadius = "12px";

    const s = {
        id,
        uid: auth.currentUser.uid,
        version: v,
        dialogo,
        urls: new Set(),
        ocupadas: new Set()
    };

    sesionEvidenciasWeb = s;

    agregar(dialogo, "h2", "Evidencias del servicio");
    agregar(dialogo, "p", `Codigo: ${id}`);

    const cerrar = agregar(dialogo, "button", "Cerrar");

    cerrar.type = "button";

    cerrar.addEventListener(
        "click",
        cerrarEvidenciasWeb
    );

    dialogo.addEventListener("cancel", evento => {
        evento.preventDefault();
        cerrarEvidenciasWeb();
    });

    dialogo.addEventListener("close", () => {
        if (sesionEvidenciasWeb === s) {
            cerrarEvidenciasWeb();
        }
    });

    for (const tipo of ["recogida", "entrega"]) {
        const seccion = agregar(dialogo, "section", "");

        seccion.style.marginTop = "18px";

        agregar(
            seccion,
            "h3",
            tipo === "recogida"
                ? "Fotografia de recogida"
                : "Fotografia de entrega"
        );

        const boton = agregar(
            seccion,
            "button",
            "Consultar fotografia"
        );

        boton.type = "button";

        const destino = agregar(seccion, "div", "");

        destino.style.marginTop = "12px";

        boton.addEventListener("click", () => {
            for (const imagen of destino.querySelectorAll("img")) {
                const url = imagen.src;

                if (s.urls.delete(url)) {
                    URL.revokeObjectURL(url);
                }
            }

            cargarEvidenciaWeb(s, tipo, destino, boton);
        });
    }

    document.body.append(dialogo);

    try {
        dialogo.showModal();
    } catch (error) {
        cerrarEvidenciasWeb();
    }
}

window.addEventListener("pagehide", cerrarEvidenciasWeb);

// FIN STUDIO70_ADMIN_EVIDENCIAS_WEB_V1

function renderPedidos() {
    renderFinanzas();
    if (!autorizado) return;

    const lista = el("lista-pedidos");
    lista.replaceChildren();

    const buscar = el("buscar").value.trim().toLowerCase();
    const filtro = el("filtro").value;

    el("total").textContent = pedidos.length;
    el("pendientes").textContent = pedidos.filter(p =>
        estadoNormalizado(p.datos.estado) === "pendiente").length;

    el("proceso").textContent = pedidos.filter(p =>
        ["asignado","recogido","en_camino"].includes(
            estadoNormalizado(p.datos.estado))).length;

    el("entregados").textContent = pedidos.filter(p =>
        estadoNormalizado(p.datos.estado) === "entregado").length;

    const visibles = pedidos.filter(p => {
        const estado = estadoNormalizado(p.datos.estado);
        const contenido = [
            p.id, p.datos.nombre, p.datos.telefono
        ].map(texto).join(" ").toLowerCase();

        return (!filtro || estado === filtro) &&
            (!buscar || contenido.includes(buscar));
    });

    if (!visibles.length) {
        agregar(lista, "p", "No hay solicitudes para mostrar.");
        return;
    }

    for (const pedido of visibles) {
        const d = pedido.datos;
        const estado = estadoNormalizado(d.estado);

        const ficha = agregar(lista, "article", "", "ficha");

        agregar(ficha, "h3", d.nombre || "Cliente");
        agregar(ficha, "p", `Codigo: ${pedido.id}`);
        agregar(ficha, "p", `Telefono: ${texto(d.telefono)}`);
        agregar(ficha, "p", `Recogida: ${texto(d.direccionRecogida)}`);
        agregar(ficha, "p", `Entrega: ${texto(d.direccionEntrega)}`);
        agregar(ficha, "p", `Paquete: ${texto(d.descripcion)}`);

        if (Number.isSafeInteger(d.precioTotal)) {
            agregar(ficha, "p",
                `Valor: $${d.precioTotal.toLocaleString("es-CO")} COP`);
        }

        const indicador = agregar(
            ficha, "span",
            estado.replaceAll("_"," ").toUpperCase(),
            "estado"
        );

        if (["pendiente","entregado","cancelado"].includes(estado)) {
            indicador.classList.add(estado);
        }

        const acciones = agregar(ficha, "div", "", "acciones");

        if (evidenciasLocalWeb() && d.versionEvidencias === 1) {
            const evidencia = agregar(
                acciones,
                "button",
                "Ver evidencias"
            );

            evidencia.type = "button";

            evidencia.addEventListener("click", () =>
                abrirEvidenciasWeb(pedido.id));
        }

        for (const nuevoEstado of transiciones[estado] || []) {
            const boton = agregar(
                acciones, "button",
                nuevoEstado.replaceAll("_"," ")
            );

            boton.disabled = operaciones.has(pedido.id);

            boton.addEventListener("click", () =>
                cambiarEstado(pedido.id, nuevoEstado));
        }
    }
}

async function cambiarEstado(id, nuevoEstado) {
    const v = version;

    if (!vigente(v) || operaciones.has(id)) return;

    const actual = pedidos.find(p => p.id === id);

    if (!actual ||
        !(transiciones[estadoNormalizado(actual.datos.estado)] || [])
            .includes(nuevoEstado)) return;

    if (!window.confirm(
        `Confirmar cambio a ${nuevoEstado.replaceAll("_"," ")}?`
    )) return;

    operaciones.add(id);
    renderPedidos();

    try {
        await verificarAppCheck();

        if (!vigente(v)) return;

        const ejecutar = httpsCallable(
            functions,
            "cambiarEstadoServicioAdmin",
            {timeout: 60000}
        );

        await ejecutar({
            servicioId: id,
            nuevoEstado
        });

        if (vigente(v)) mensaje("Estado actualizado.");
    } catch (error) {
        if (vigente(v)) {
            mensaje("No se pudo confirmar el cambio: " +
                texto(error.code || "error"), true);
        }
    } finally {
        if (vigente(v)) {
            operaciones.delete(id);
            renderPedidos();
        }
    }
}

function renderMensajeros() {
    if (
        sesionDocumentalWeb?.origen === "mensajeros" &&
        !contextoDocumentalValidoWeb(
            sesionDocumentalWeb.uid,
            sesionDocumentalWeb.v,
            sesionDocumentalWeb.consulta,
            "mensajeros"
        )
    ) {
        cerrarDocumentosWeb();
    }
    if (!autorizado) return;

    const lista = el("lista-mensajeros");
    lista.replaceChildren();

    if (!mensajeros.length) {
        agregar(lista, "p", "No hay mensajeros registrados.");
    }

    for (const perfil of mensajeros) {
        const d = perfil.datos;
        const ficha = agregar(lista, "article", "", "ficha");

        agregar(ficha, "h3", d.nombre || "Mensajero");
        agregar(ficha, "p", `Identificador: ${perfil.id}`);
        agregar(ficha, "p", `Telefono: ${texto(d.telefono)}`);
        agregar(ficha, "p", `Placa: ${texto(d.placa)}`);
        agregar(ficha, "p", `Correo: ${texto(d.correo)}`);

        incorporarControlesMensajeroWeb(
            ficha,
            perfil,
            version
        );
        agregar(ficha, "p", d.activo === true ?
            "Cuenta activa" : "Cuenta inactiva");

        agregar(ficha, "span", d.disponible === true ?
            "Disponible" : "No disponible", "estado");
    }
}

function iniciarConsultas(v) {
    const fallo = () => {
        if (!vigente(v)) return;

        limpiar();
        mensaje("No fue posible verificar el acceso administrativo.", true);
        signOut(auth).catch(() => {});
    };

    cancelar.push(onSnapshot(
        query(collection(db,"solicitudes"),
            orderBy("fechaCreacion","desc"),limit(100)),
        {includeMetadataChanges:true},
        snapshot => {
            if (!vigente(v)) return;

            if (snapshot.metadata.fromCache ||
                snapshot.metadata.hasPendingWrites) {
                pedidos = [];
                renderPedidos();
                return;
            }

            pedidos = snapshot.docs.map(doc => ({
                id:doc.id,
                datos:doc.data()
            }));

            renderPedidos();
        },
        fallo
    ));

    cancelar.push(onSnapshot(
        query(collection(db,"mensajeros"),limit(100)),
        {includeMetadataChanges:true},
        snapshot => {
            if (!vigente(v)) return;

            if (snapshot.metadata.fromCache ||
                snapshot.metadata.hasPendingWrites) {
                mensajeros = [];
                renderMensajeros();
                return;
            }

            mensajeros = snapshot.docs.map(doc => ({
                id:doc.id,
                datos:doc.data()
            }));

            renderMensajeros();
        },
        fallo
    ));
}


// STUDIO70_ADMIN_FINANZAS_V1

let versionRecargas = 0;
let recargasOcupadas = false;

const dineroAdmin = valor =>
    "$" + valor.toLocaleString("es-CO") + " COP";

function mostrarSeccionAdmin(nombre) {
    if (nombre !== "retiros") limpiarRetirosWeb();
    if (
        sesionDocumentalWeb &&
        (sesionDocumentalWeb.origen || "inscripciones") !== nombre
    ) {
        cerrarDocumentosWeb();
    }
    if (nombre !== "mensajeros") {
        cerrarGestionMensajeroWeb();
    }
    if (!autorizado) return;

    for (const id of [
        "pedidos",
        "mensajeros",
        "recargas", "finanzas", "clientes", "inscripciones", "recargas-clientes", "bonos-clientes", "retiros"]) {
        el(id).hidden = id !== nombre;
    }
}

function limpiarFinanzas() {
    limpiarRetirosWeb();
    limpiarBonosClientesWeb();
    limpiarRecargasClientesWeb();
    limpiarClientes();
    versionRecargas++;
    recargasOcupadas = false;

    el("lista-recargas").replaceChildren();
    el("estado-recargas").textContent = "";
    el("actualizar-recargas").disabled = false;

    el("recargas").hidden = true;
    el("finanzas").hidden = true;
    el("mensajeros").hidden = true;
    el("pedidos").hidden = false;

    el("fin-entregados").textContent = "0";

    for (const id of [
        "fin-ventas",
        "fin-comisiones",
        "fin-ganancias"
    ]) {
        el(id).textContent = "$0";
    }

    el("fin-observacion").textContent = "";
}

function calcularFinanzas(lista) {
    const resultado = {
        entregados: 0,
        ventas: 0,
        comisiones: 0,
        ganancias: 0,
        incompletos: 0
    };

    const valido = n =>
        Number.isSafeInteger(n) && n >= 0;

    for (const pedido of lista) {
        const d = pedido.datos;

        if (estadoNormalizado(d.estado) !== "entregado") {
            continue;
        }

        resultado.entregados++;

        if (valido(d.precioTotal)) {
            resultado.ventas += d.precioTotal;
        }

        if (
            valido(d.precioTotal) &&
            valido(d.comisionEmpresa) &&
            valido(d.gananciaMensajero) &&
            d.comisionEmpresa + d.gananciaMensajero ===
                d.precioTotal
        ) {
            resultado.comisiones += d.comisionEmpresa;
            resultado.ganancias += d.gananciaMensajero;
        } else {
            resultado.incompletos++;
        }
    }

    return resultado;
}

function renderFinanzas() {
    if (!autorizado) return;

    const r = calcularFinanzas(pedidos);

    el("fin-entregados").textContent = r.entregados;
    el("fin-ventas").textContent = dineroAdmin(r.ventas);
    el("fin-comisiones").textContent = dineroAdmin(r.comisiones);
    el("fin-ganancias").textContent = dineroAdmin(r.ganancias);

    el("fin-observacion").textContent =
        r.incompletos > 0
            ? `${r.incompletos} pedidos entregados sin datos financieros completos.`
            : "Resumen de valores registrados en pedidos entregados.";
}

async function llamadaAdmin(nombre, datos, v) {
    if (!vigente(v)) {
        throw new Error("Sesion administrativa no vigente.");
    }

    await verificarAppCheck();

    if (!vigente(v)) {
        throw new Error("Sesion administrativa modificada.");
    }

    const ejecutar = httpsCallable(
        functions,
        nombre,
        {timeout: 60000}
    );

    const respuesta = await ejecutar(datos);

    if (!vigente(v)) {
        throw new Error("Respuesta de sesion anterior descartada.");
    }

    return respuesta.data;
}

function renderRecargas(lista, v, consulta) {
    if (!vigente(v) || consulta !== versionRecargas) {
        return;
    }

    const contenedor = el("lista-recargas");
    contenedor.replaceChildren();

    if (lista.length === 0) {
        agregar(contenedor, "p", "No hay recargas pendientes.");
        return;
    }

    for (const r of lista) {
        if (
            r.estado !== "pendiente" ||
            typeof r.recargaId !== "string" ||
            !/^[a-zA-Z0-9_-]{20,80}$/.test(r.recargaId) ||
            typeof r.mensajeroId !== "string" ||
            ![10000,20000,30000].includes(r.monto)
        ) {
            agregar(
                contenedor,
                "p",
                "Solicitud inconsistente. Requiere revision."
            );

            continue;
        }

        const ficha = agregar(
            contenedor,
            "article",
            "",
            "ficha"
        );

        agregar(ficha, "h3", dineroAdmin(r.monto));
        agregar(ficha, "p", `Mensajero: ${r.mensajeroId}`);
        agregar(ficha, "p", `Solicitud: ${r.recargaId}`);

        if (Number.isFinite(r.fechaCreacion)) {
            agregar(
                ficha,
                "p",
                new Date(r.fechaCreacion).toLocaleString("es-CO")
            );
        }

        const formulario = document.createElement("form");

        const referencia = document.createElement("input");
        referencia.placeholder = "Referencia bancaria";
        referencia.setAttribute("aria-label", "Referencia bancaria");
        referencia.required = true;
        referencia.maxLength = 100;
        referencia.autocomplete = "off";

        const etiqueta = document.createElement("label");

        const verificado = document.createElement("input");
        verificado.type = "checkbox";
        verificado.required = true;

        etiqueta.append(
            verificado,
            document.createTextNode(
                " Confirmo que verifique el ingreso del dinero."
            )
        );

        const aprobar = document.createElement("button");
        aprobar.type = "submit";
        aprobar.textContent = "Verificar y aprobar";
        aprobar.disabled = true;

        verificado.addEventListener("change", () => {
            aprobar.disabled = !verificado.checked;
        });

        formulario.append(referencia, etiqueta, aprobar);
        ficha.append(formulario);

        formulario.addEventListener("submit", async evento => {
            evento.preventDefault();

            if (
                !vigente(v) ||
                consulta !== versionRecargas ||
                recargasOcupadas ||
                !verificado.checked
            ) return;

            const ref = referencia.value
                .trim()
                .toUpperCase()
                .replace(/[\s-]+/g, "");

            if (!/^[A-Z0-9]{6,80}$/.test(ref)) {
                el("estado-recargas").textContent =
                    "Referencia bancaria invalida.";
                return;
            }

            if (!window.confirm(
                `Aprobar ${dineroAdmin(r.monto)} para ${r.mensajeroId}?`
            )) return;

            recargasOcupadas = true;

            for (const control of
                contenedor.querySelectorAll("button,input")) {
                control.disabled = true;
            }

            el("actualizar-recargas").disabled = true;

            let resultado;

            try {
                await llamadaAdmin(
                    "aprobarRecargaMensajero",
                    {
                        recargaId: r.recargaId,
                        referenciaBancaria: ref
                    },
                    v
                );

                resultado = "Recarga aprobada por el servidor.";
            } catch {
                resultado =
                    "Resultado no confirmado. Verifica el estado antes de reintentar.";
            } finally {
                if (vigente(v)) {
                    recargasOcupadas = false;
                    contenedor.replaceChildren();

                    el("actualizar-recargas").disabled = false;

                    await cargarRecargas(resultado);
                }
            }
        });
    }
}

async function cargarRecargas(aviso = "") {
    const v = version;

    if (!vigente(v) || recargasOcupadas) return;

    const consulta = ++versionRecargas;

    recargasOcupadas = true;
    el("actualizar-recargas").disabled = true;
    el("lista-recargas").replaceChildren();
    el("estado-recargas").textContent = "Consultando...";

    try {
        const datos = await llamadaAdmin(
            "consultarRecargasAdmin",
            {},
            v
        );

        if (!vigente(v) || consulta !== versionRecargas) {
            return;
        }

        if (!Array.isArray(datos.recargas)) {
            throw new Error("Respuesta invalida.");
        }

        renderRecargas(datos.recargas, v, consulta);

        el("estado-recargas").textContent =
            `${aviso} Pendientes: ${datos.recargas.length}`.trim();
    } catch {
        if (vigente(v) && consulta === versionRecargas) {
            el("estado-recargas").textContent =
                `${aviso} No fue posible actualizar las recargas.`.trim();
        }
    } finally {
        if (vigente(v) && consulta === versionRecargas) {
            recargasOcupadas = false;
            el("actualizar-recargas").disabled = false;
        }
    }
}

el("ver-recargas").addEventListener("click", () => {
    if (!autorizado) return;

    mostrarSeccionAdmin("recargas");
    cargarRecargas();
});

el("actualizar-recargas").addEventListener(
    "click",
    () => cargarRecargas()
);

el("ver-finanzas").addEventListener("click", () => {
    if (!autorizado) return;

    mostrarSeccionAdmin("finanzas");
    renderFinanzas();
});


// STUDIO70_ADMIN_CLIENTES_V1

let versionClientes = 0;
let clientesOcupado = false;
let cursoresClientes = [null];
let paginaClientes = 0;
let siguienteCliente = null;

function limpiarClientes() {
    limpiarInscripciones();
    versionClientes++;
    clientesOcupado = false;
    cursoresClientes = [null];
    paginaClientes = 0;
    siguienteCliente = null;

    el("lista-clientes").replaceChildren();
    el("estado-clientes").textContent = "";
    el("clientes-pagina").textContent = "Pagina 1";
    el("clientes-anterior").disabled = true;
    el("clientes-siguiente").disabled = true;
    el("actualizar-clientes").disabled = false;
    el("clientes").hidden = true;
}

async function cargarClientes(indice = 0) {
    const v = version;

    if (!vigente(v) || clientesOcupado) return;

    if (
        !Number.isInteger(indice) ||
        indice < 0 ||
        indice >= cursoresClientes.length
    ) return;

    const consulta = ++versionClientes;

    clientesOcupado = true;

    el("lista-clientes").replaceChildren();
    el("estado-clientes").textContent = "Consultando...";
    el("clientes-anterior").disabled = true;
    el("clientes-siguiente").disabled = true;
    el("actualizar-clientes").disabled = true;

    try {
        const datos = await llamadaAdmin(
            "consultarClientesAdmin",
            {cursor: cursoresClientes[indice]},
            v
        );

        if (
            !vigente(v) ||
            consulta !== versionClientes
        ) return;

        if (
            !datos ||
            !Array.isArray(datos.clientes) ||
            datos.clientes.length > 50 ||
            (
                datos.siguienteCursor !== null &&
                (
                    typeof datos.siguienteCursor !== "string" ||
                    !/^[A-Za-z0-9_-]{1,128}$/.test(
                        datos.siguienteCursor
                    )
                )
            )
        ) {
            throw new Error("Respuesta invalida.");
        }

        for (const cliente of datos.clientes) {
            if (
                !cliente ||
                typeof cliente.uid !== "string" ||
                typeof cliente.nombre !== "string" ||
                typeof cliente.correo !== "string" ||
                typeof cliente.telefono !== "string" ||
                typeof cliente.activo !== "boolean"
            ) {
                throw new Error("Perfil invalido.");
            }
        }

        paginaClientes = indice;
        siguienteCliente = datos.siguienteCursor;

        const contenedor = el("lista-clientes");

        for (const cliente of datos.clientes) {
            const ficha = agregar(
                contenedor,
                "article",
                "",
                "ficha"
            );

            agregar(
                ficha,
                "h3",
                cliente.nombre || "Sin nombre"
            );

            agregar(
                ficha,
                "p",
                `Correo: ${cliente.correo || "-"}`
            );

            agregar(
                ficha,
                "p",
                `Telefono: ${cliente.telefono || "-"}`
            );

            agregar(
                ficha,
                "p",
                `Identificador: ${cliente.uid}`
            );

            agregar(
                ficha,
                "span",
                cliente.activo ? "Activo" : "Inactivo",
                "estado"
            );

            if (Number.isFinite(cliente.fechaCreacion)) {
                agregar(
                    ficha,
                    "p",
                    "Registro: " +
                    new Date(cliente.fechaCreacion)
                        .toLocaleString("es-CO")
                );
            }
        }

        el("clientes-pagina").textContent =
            `Pagina ${paginaClientes + 1}`;

        el("estado-clientes").textContent =
            datos.clientes.length === 0
                ? "No hay clientes en esta pagina."
                : `${datos.clientes.length} clientes encontrados.`;

        el("clientes-anterior").disabled =
            paginaClientes === 0;

        el("clientes-siguiente").disabled =
            siguienteCliente === null;

    } catch {
        if (
            vigente(v) &&
            consulta === versionClientes
        ) {
            siguienteCliente = null;

            el("lista-clientes").replaceChildren();

            el("estado-clientes").textContent =
                "No fue posible consultar los clientes. Actualiza.";

            el("clientes-anterior").disabled =
                paginaClientes === 0;
        }
    } finally {
        if (
            vigente(v) &&
            consulta === versionClientes
        ) {
            clientesOcupado = false;
            el("actualizar-clientes").disabled = false;
        }
    }
}

el("ver-clientes").addEventListener("click", () => {
    if (!autorizado) return;

    mostrarSeccionAdmin("clientes");
    cargarClientes(paginaClientes);
});

el("actualizar-clientes").addEventListener("click", () => {
    if (!autorizado || clientesOcupado) return;

    cursoresClientes = [null];
    paginaClientes = 0;
    siguienteCliente = null;

    cargarClientes(0);
});

el("clientes-anterior").addEventListener("click", () => {
    if (
        !autorizado ||
        clientesOcupado ||
        paginaClientes === 0
    ) return;

    cargarClientes(paginaClientes - 1);
});

el("clientes-siguiente").addEventListener("click", () => {
    if (
        !autorizado ||
        clientesOcupado ||
        siguienteCliente === null
    ) return;

    const indice = paginaClientes + 1;

    cursoresClientes = cursoresClientes.slice(0, indice);
    cursoresClientes.push(siguienteCliente);

    cargarClientes(indice);
});


// STUDIO70_ADMIN_INSCRIPCIONES_V1

let versionInscripciones = 0;
let inscripcionesOcupado = false;

function limpiarInscripciones() {
    cerrarDocumentosWeb();
    cerrarAutorizacionWeb();
    versionInscripciones++;
    inscripcionesOcupado = false;

    el("lista-inscripciones").replaceChildren();
    el("estado-inscripciones").textContent = "";
    el("actualizar-inscripciones").disabled = false;
    el("inscripciones").hidden = true;
}

function bloqueoInscripciones(activo) {
    inscripcionesOcupado = activo;

    el("actualizar-inscripciones").disabled = activo;

    for (const boton of el("lista-inscripciones")
        .querySelectorAll("button")) {
        boton.disabled = activo;
    }
}

async function cargarInscripciones() {
    const v = version;

    if (!vigente(v) || inscripcionesOcupado) return;

    const consulta = ++versionInscripciones;

    bloqueoInscripciones(true);

    el("lista-inscripciones").replaceChildren();

    el("estado-inscripciones").textContent =
        "Consultando inscripciones...";

    try {
        const datos = await llamadaAdmin(
            "consultarInscripcionesMensajeros",
            {},
            v
        );

        if (
            !vigente(v) ||
            consulta !== versionInscripciones
        ) return;

        if (
            !datos ||
            datos.exitoso !== true ||
            !Array.isArray(datos.inscripciones)
        ) {
            throw new Error("Respuesta incorrecta.");
        }

        for (const registro of datos.inscripciones) {
            if (
                !registro ||
                typeof registro.id !== "string" ||
                !/^[a-f0-9]{64}$/.test(registro.id)
            ) {
                throw new Error("Inscripcion invalida.");
            }
        }

        const lista = el("lista-inscripciones");

        for (const registro of datos.inscripciones) {
            const ficha = agregar(
                lista,
                "article",
                "",
                "ficha"
            );

            agregar(
                ficha,
                "h3",
                registro.nombre || "Sin nombre"
            );

            for (const [etiqueta, campo] of [
                ["Correo", "correo"],
                ["Telefono", "telefono"],
                ["Estado", "estado"]
            ]) {
                const valor = registro[campo];

                agregar(
                    ficha,
                    "p",
                    etiqueta + ": " +
                    (typeof valor === "string" ? valor : "-")
                );
            }

            if ([
                "pendiente",
                "creando_cuenta",
                "habilitando_cuenta"
            ].includes(registro.estado)) {
                const aprobar = agregar(
                    ficha,
                    "button",
                    registro.estado === "pendiente"
                        ? "Autorizar cuenta"
                        : "Recuperar autorizacion"
                );

                aprobar.type = "button";

                aprobar.addEventListener("click", () => {
                    abrirAutorizacionWeb(
                        registro.id,
                        registro.nombre,
                        registro.correo,
                        v,
                        consulta
                    );
                });
            }

            if (registro.estado === "aprobada") {
                const uidAspirante = obtenerUidAspiranteWeb(registro);

                if (uidAspirante) {
                    const documentos = agregar(
                        ficha,
                        "button",
                        "Revisar documentos"
                    );

                    documentos.type = "button";

                    documentos.addEventListener("click", () => {
                        abrirDocumentosWeb(
                            uidAspirante,
                            registro.nombre,
                            v,
                            consulta
                        );
                    });

                    agregar(
                        ficha,
                        "p",
                        registro.aprobacionOperativa === true
                            ? "Mensajero habilitado"
                            : "Pendiente de habilitacion operativa"
                    );

                    if (registro.aprobacionOperativa !== true) {
                        const habilitar = agregar(
                            ficha,
                            "button",
                            "Habilitar mensajero"
                        );

                        habilitar.type = "button";

                        habilitar.addEventListener("click", () => {
                            habilitarAspiranteWeb(
                                registro,
                                v,
                                consulta
                            );
                        });
                    }
                }
                agregar(
                    ficha,
                    "p",
                    "Cuenta autorizada. La habilitacion operativa requiere revision documental."
                );
            }

            if (registro.estado === "pendiente") {
                const rechazar = agregar(
                    ficha,
                    "button",
                    "Rechazar inscripcion"
                );

                rechazar.type = "button";

                rechazar.addEventListener("click", () => {
                    rechazarInscripcionWeb(
                        registro.id,
                        v,
                        consulta
                    );
                });
            }
        }

        el("estado-inscripciones").textContent =
            datos.inscripciones.length === 0
                ? "No hay inscripciones."
                : datos.inscripciones.length +
                    " inscripciones encontradas.";

    } catch {
        if (
            vigente(v) &&
            consulta === versionInscripciones
        ) {
            el("lista-inscripciones").replaceChildren();

            el("estado-inscripciones").textContent =
                "No fue posible consultar las inscripciones.";
        }
    } finally {
        if (
            vigente(v) &&
            consulta === versionInscripciones
        ) {
            bloqueoInscripciones(false);
        }
    }
}

async function rechazarInscripcionWeb(id, v, consulta) {
    if (
        !vigente(v) ||
        consulta !== versionInscripciones ||
        inscripcionesOcupado ||
        el("inscripciones").hidden ||
        !/^[a-f0-9]{64}$/.test(id)
    ) return;

    if (!window.confirm(
        "Rechazar esta inscripcion? " +
        "La solicitud quedara rechazada."
    )) return;

    bloqueoInscripciones(true);

    let mensajeFinal = "";

    try {
        const datos = await llamadaAdmin(
            "rechazarInscripcionMensajero",
            {inscripcionId: id},
            v
        );

        if (!vigente(v)) return;

        if (!datos || datos.exitoso !== true) {
            throw new Error("Respuesta no confirmada.");
        }

        mensajeFinal = "Inscripcion rechazada correctamente.";

    } catch {
        mensajeFinal =
            "No fue posible confirmar el rechazo. " +
            "Consulta el estado antes de repetir.";
    } finally {
        if (
            vigente(v) &&
            consulta === versionInscripciones
        ) {
            bloqueoInscripciones(false);

            await cargarInscripciones();

            if (vigente(v)) {
                el("estado-inscripciones").textContent =
                    mensajeFinal;
            }
        }
    }
}

el("ver-inscripciones").addEventListener("click", () => {
    if (!autorizado) return;

    mostrarSeccionAdmin("inscripciones");

    cargarInscripciones();
});

el("actualizar-inscripciones").addEventListener(
    "click",
    cargarInscripciones
);


// STUDIO70_ADMIN_AUTORIZACION_V1

let dialogoAutorizacionWeb = null;

function cerrarAutorizacionWeb() {
    const dialogo = dialogoAutorizacionWeb;

    dialogoAutorizacionWeb = null;

    if (!dialogo) return;

    for (const campo of dialogo.querySelectorAll("input")) {
        campo.value = "";
    }

    if (dialogo.open) {
        dialogo.close();
    }

    dialogo.remove();
}

function claveInicialValida(clave) {
    return typeof clave === "string" &&
        clave.length >= 12 &&
        clave.length <= 128 &&
        clave.trim() === clave &&
        /[A-Z]/.test(clave) &&
        /[a-z]/.test(clave) &&
        /[0-9]/.test(clave) &&
        /[^A-Za-z0-9\s]/.test(clave);
}

function abrirAutorizacionWeb(
    id,
    nombre,
    correo,
    v,
    consulta
) {
    if (
        !vigente(v) ||
        consulta !== versionInscripciones ||
        inscripcionesOcupado ||
        el("inscripciones").hidden ||
        !/^[a-f0-9]{64}$/.test(id)
    ) return;

    cerrarAutorizacionWeb();

    const dialogo = document.createElement("dialog");

    dialogo.style.width = "min(480px, 90vw)";
    dialogo.style.borderRadius = "16px";
    dialogo.style.padding = "24px";

    dialogoAutorizacionWeb = dialogo;

    agregar(dialogo, "h2", "Autorizar cuenta");

    agregar(
        dialogo,
        "p",
        typeof nombre === "string" ? nombre : ""
    );

    agregar(
        dialogo,
        "p",
        typeof correo === "string" ? correo : ""
    );

    agregar(
        dialogo,
        "p",
        "Asigna una clave inicial unica. Una cuenta existente conserva su clave original."
    );

    const formulario = document.createElement("form");

    formulario.autocomplete = "off";

    dialogo.appendChild(formulario);

    function campoClave(etiqueta) {
        const label = document.createElement("label");

        label.textContent = etiqueta;
        label.style.display = "block";
        label.style.marginTop = "12px";

        const campo = document.createElement("input");

        campo.type = "password";
        campo.required = true;
        campo.minLength = 12;
        campo.maxLength = 128;
        campo.autocomplete = "new-password";
        campo.style.width = "100%";

        label.appendChild(campo);
        formulario.appendChild(label);

        return campo;
    }

    const clave = campoClave("Clave inicial");
    const confirmarClave = campoClave("Confirmar clave");

    agregar(
        formulario,
        "p",
        "Minimo 12 caracteres, mayuscula, minuscula, numero y simbolo."
    );

    const estado = agregar(formulario, "p", "");

    estado.setAttribute("role", "status");

    const cancelar = agregar(
        formulario,
        "button",
        "Cancelar"
    );

    cancelar.type = "button";

    const autorizar = agregar(
        formulario,
        "button",
        "Autorizar cuenta"
    );

    autorizar.type = "submit";

    cancelar.addEventListener(
        "click",
        cerrarAutorizacionWeb
    );

    dialogo.addEventListener("cancel", evento => {
        evento.preventDefault();
        cerrarAutorizacionWeb();
    });

    formulario.addEventListener("submit", async evento => {
        evento.preventDefault();

        if (
            !vigente(v) ||
            consulta !== versionInscripciones ||
            inscripcionesOcupado ||
            dialogoAutorizacionWeb !== dialogo ||
            el("inscripciones").hidden
        ) {
            cerrarAutorizacionWeb();
            return;
        }

        if (!claveInicialValida(clave.value)) {
            estado.textContent =
                "La clave no cumple los requisitos.";
            return;
        }

        if (clave.value !== confirmarClave.value) {
            estado.textContent =
                "Las claves no coinciden.";
            return;
        }

        if (!window.confirm(
            "Autorizar esta cuenta? " +
            "La revision documental sera posterior."
        )) return;

        let password = clave.value;

        cerrarAutorizacionWeb();

        bloqueoInscripciones(true);

        let mensajeFinal = "";

        try {
            const datos = await llamadaAdmin(
                "aprobarInscripcionMensajero",
                {
                    inscripcionId: id,
                    password
                },
                v
            );

            if (!vigente(v)) return;

            if (!datos || datos.exitoso !== true) {
                throw new Error("Autorizacion no confirmada.");
            }

            mensajeFinal =
                "Cuenta autorizada. Debe verificar su correo " +
                "y completar la documentacion. Si ya existia, " +
                "conserva su clave original.";

        } catch {
            mensajeFinal =
                "No fue posible confirmar la autorizacion. " +
                "Consulta el estado antes de repetir.";

        } finally {
            password = null;

            if (
                vigente(v) &&
                consulta === versionInscripciones
            ) {
                bloqueoInscripciones(false);

                await cargarInscripciones();

                if (vigente(v)) {
                    el("estado-inscripciones").textContent =
                        mensajeFinal;
                }
            }
        }
    });

    document.body.appendChild(dialogo);

    try {
        dialogo.showModal();
    } catch {
        cerrarAutorizacionWeb();

        el("estado-inscripciones").textContent =
            "No fue posible abrir la autorizacion.";
    }
}


// STUDIO70_ADMIN_HABILITACION_V1

function obtenerUidAspiranteWeb(registro) {
    if (
        !registro ||
        registro.estado !== "aprobada" ||
        typeof registro.id !== "string" ||
        !/^[a-f0-9]{64}$/.test(registro.id) ||
        registro.aspiranteUid !== "asp_" + registro.id
    ) {
        return null;
    }

    return registro.aspiranteUid;
}

async function habilitarAspiranteWeb(registro, v, consulta) {
    const uid = obtenerUidAspiranteWeb(registro);

    if (
        !uid ||
        !vigente(v) ||
        consulta !== versionInscripciones ||
        inscripcionesOcupado ||
        el("inscripciones").hidden ||
        registro.aprobacionOperativa === true
    ) return;

    if (!window.confirm(
        "Confirma la habilitacion definitiva del mensajero. " +
        "Los siete documentos deben estar aprobados y vigentes."
    )) return;

    bloqueoInscripciones(true);

    let mensajeFinal = "";

    try {
        const resultado = await llamadaAdmin(
            "aprobarAspiranteMensajero",
            {mensajeroId: uid},
            v
        );

        if (
            !vigente(v) ||
            consulta !== versionInscripciones
        ) return;

        if (
            !resultado ||
            resultado.exitoso !== true ||
            resultado.mensajeroId !== uid
        ) {
            throw new Error("Habilitacion no confirmada.");
        }

        mensajeFinal =
            "Mensajero habilitado correctamente.";

    } catch (error) {
        if (!vigente(v)) return;

        const codigo = error?.code || "";

        if (codigo === "functions/failed-precondition") {
            mensajeFinal =
                "No se puede habilitar. Revisa los documentos " +
                "aprobados y su vigencia.";
        } else if (codigo === "functions/permission-denied") {
            mensajeFinal =
                "Operacion administrativa no autorizada.";
        } else {
            mensajeFinal =
                "No fue posible confirmar la habilitacion. " +
                "Actualiza la lista antes de repetir.";
        }

    } finally {
        if (
            vigente(v) &&
            consulta === versionInscripciones
        ) {
            bloqueoInscripciones(false);

            await cargarInscripciones();

            if (vigente(v)) {
                el("estado-inscripciones").textContent =
                    mensajeFinal;
            }
        }
    }
}


// STUDIO70_ADMIN_DOCUMENTOS_V1

const tiposDocumentalesWeb = Object.freeze({
    foto_perfil: "Foto de perfil",
    cedula_frontal: "Cedula frontal",
    cedula_trasera: "Cedula trasera",
    licencia_conduccion: "Licencia de conduccion",
    tarjeta_propiedad: "Tarjeta de propiedad",
    soat: "SOAT",
    tecnomecanica: "Revision tecnomecanica"
});

const documentosConVencimientoWeb = new Set([
    "licencia_conduccion",
    "soat",
    "tecnomecanica"
]);

const patronVersionDocumentalWeb =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const maximoDocumentoWeb = 5 * 1024 * 1024;

let sesionDocumentalWeb = null;

function liberarImagenDocumentalWeb(s) {
    if (!s) return;

    if (s.imagen) {
        s.imagen.removeAttribute("src");
        s.imagen.remove();
        s.imagen = null;
    }

    if (s.url) {
        URL.revokeObjectURL(s.url);
        s.url = null;
    }

    s.visualizado = null;
}

function cerrarDocumentosWeb() {
    const s = sesionDocumentalWeb;

    sesionDocumentalWeb = null;

    if (!s) return;

    s.generacion++;

    liberarImagenDocumentalWeb(s);

    for (const campo of s.dialogo.querySelectorAll(
        "input, textarea"
    )) {
        campo.value = "";
    }

    s.lista.replaceChildren();

    if (s.dialogo.open) {
        s.dialogo.close();
    }

    s.dialogo.remove();
}


// STUDIO70_ADMIN_DOCUMENTOS_OPERATIVOS_V1

function contextoDocumentalValidoWeb(
    uid,
    v,
    consulta,
    origen
) {
    if (!vigente(v)) return false;

    if (origen === "inscripciones") {
        return consulta === versionInscripciones &&
            !inscripcionesOcupado &&
            !el("inscripciones").hidden &&
            typeof uid === "string" &&
            /^asp_[a-f0-9]{64}$/.test(uid);
    }

    if (origen === "mensajeros") {
        return consulta === null &&
            !el("mensajeros").hidden &&
            typeof uid === "string" &&
            /^[A-Za-z0-9_-]{1,128}$/.test(uid) &&
            uid !== ADMIN_UID &&
            perfilOperativoWeb(uid) !== null;
    }

    return false;
}

function documentalVigenteWeb(s) {
    return sesionDocumentalWeb === s &&
        s.dialogo.open &&
        contextoDocumentalValidoWeb(
            s.uid,
            s.v,
            s.consulta,
            s.origen || "inscripciones"
        );
}


function bloquearDocumentosWeb(s, activo) {
    s.ocupado = activo;

    for (const boton of s.dialogo.querySelectorAll("button")) {
        if (boton !== s.cerrar) {
            boton.disabled = activo ||
                boton.dataset.bloqueado === "true";
        }
    }
}

function fechaDocumentalValidaWeb(fecha) {
    if (
        typeof fecha !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(fecha) ||
        Number(fecha.slice(0, 4)) < 1900
    ) return false;

    const valor = new Date(fecha + "T00:00:00Z");

    return Number.isFinite(valor.getTime()) &&
        valor.toISOString().slice(0, 10) === fecha;
}

function validarListaDocumentalWeb(datos, uid) {
    if (
        !datos ||
        datos.correcto !== true ||
        datos.mensajeroId !== uid ||
        datos.totalTipos !== 7 ||
        !Array.isArray(datos.documentos) ||
        datos.documentos.length !== 7
    ) {
        throw new Error("Respuesta documental incorrecta.");
    }

    const vistos = new Set();
    let enviados = 0;

    for (const d of datos.documentos) {
        if (
            !d ||
            !Object.hasOwn(tiposDocumentalesWeb, d.tipo) ||
            vistos.has(d.tipo) ||
            typeof d.existe !== "boolean" ||
            d.requiereVencimiento !==
                documentosConVencimientoWeb.has(d.tipo)
        ) {
            throw new Error("Tipo documental incorrecto.");
        }

        vistos.add(d.tipo);

        if (!d.existe) {
            if (
                d.estado !== "sin_documento" ||
                d.versionId !== null ||
                d.motivoRechazo !== null ||
                d.fechaVencimiento !== null ||
                d.estadoAlmacenamiento !== null ||
                d.formato !== null ||
                d.tamano !== null ||
                d.estadoVencimiento !== "sin_documento" ||
                d.diasRestantes !== null ||
                d.fechaAlmacenamiento !== null ||
                d.vigente !== false
            ) {
                throw new Error("Documento inconsistente.");
            }

            continue;
        }

        enviados++;

        if (
            !patronVersionDocumentalWeb.test(d.versionId) ||
            !["pendiente", "aprobado", "rechazado"].includes(d.estado) ||
            d.estadoAlmacenamiento !== "almacenado" ||
            !["image/jpeg", "image/png", "application/pdf"].includes(d.formato) ||
            (d.tipo === "foto_perfil" && d.formato === "application/pdf") ||
            !Number.isSafeInteger(d.tamano) ||
            d.tamano < 1 ||
            d.tamano > maximoDocumentoWeb ||
            typeof d.vigente !== "boolean" ||
            typeof d.estadoVencimiento !== "string" ||
            typeof d.fechaAlmacenamiento !== "string" ||
            !Number.isFinite(Date.parse(d.fechaAlmacenamiento))
        ) {
            throw new Error("Registro documental incorrecto.");
        }

        if (d.estado === "rechazado") {
            if (
                typeof d.motivoRechazo !== "string" ||
                d.motivoRechazo.length < 5 ||
                d.motivoRechazo.length > 300 ||
                d.motivoRechazo.trim() !== d.motivoRechazo ||
                /[\x00-\x1f\x7f-\x9f]/.test(d.motivoRechazo)
            ) {
                throw new Error("Motivo incorrecto.");
            }
        } else if (d.motivoRechazo !== null) {
            throw new Error("Motivo inesperado.");
        }

        if (d.requiereVencimiento) {
            if (
                !fechaDocumentalValidaWeb(d.fechaVencimiento) ||
                !Number.isInteger(d.diasRestantes)
            ) {
                throw new Error("Vencimiento incorrecto.");
            }
        } else if (
            d.fechaVencimiento !== null ||
            d.diasRestantes !== null ||
            d.estadoVencimiento !== "sin_vencimiento"
        ) {
            throw new Error("Vencimiento inesperado.");
        }
    }

    if (datos.totalEnviados !== enviados) {
        throw new Error("Resumen documental inconsistente.");
    }

    return datos.documentos;
}

async function abrirDocumentosWeb(
    uid,
    nombre,
    v,
    consulta,
    origen = "inscripciones"
) {
    if (
        !contextoDocumentalValidoWeb(
            uid,
            v,
            consulta,
            origen
        )
    ) return;

    cerrarDocumentosWeb();

    const dialogo = document.createElement("dialog");

    Object.assign(dialogo.style, {
        width: "min(920px, 94vw)",
        maxHeight: "90vh",
        overflow: "auto",
        padding: "20px",
        borderRadius: "16px"
    });

    agregar(dialogo, "h2", "Documentacion del mensajero");
    agregar(dialogo, "p", typeof nombre === "string" ? nombre : "");

    const cerrar = agregar(dialogo, "button", "Cerrar");
    cerrar.type = "button";

    const actualizar = agregar(dialogo, "button", "Actualizar");
    actualizar.type = "button";

    const estado = agregar(dialogo, "p", "");
    estado.setAttribute("role", "status");

    const visor = agregar(dialogo, "div", "");
    const lista = agregar(dialogo, "div", "");

    const s = {
        uid, v, consulta, dialogo, cerrar,
        actualizar, estado, visor, lista,
        ocupado: false,
        generacion: 0,
        imagen: null,
        url: null,
        visualizado: null,
        documentos: []
    };
    s.origen = origen;
    sesionDocumentalWeb = s;

    cerrar.addEventListener("click", cerrarDocumentosWeb);

    dialogo.addEventListener("cancel", evento => {
        evento.preventDefault();
        cerrarDocumentosWeb();
    });

    actualizar.addEventListener("click", () => {
        consultarDocumentosWeb(s);
    });

    document.body.appendChild(dialogo);

    try {
        dialogo.showModal();
        await consultarDocumentosWeb(s);
    } catch {
        cerrarDocumentosWeb();
    }
}

async function consultarDocumentosWeb(s) {
    if (!documentalVigenteWeb(s) || s.ocupado) return;

    const g = ++s.generacion;

    liberarImagenDocumentalWeb(s);

    s.visor.replaceChildren();
    s.lista.replaceChildren();
    s.documentos = [];

    bloquearDocumentosWeb(s, true);

    s.estado.textContent = "Consultando documentos...";

    try {
        const datos = await llamadaAdmin(
            "consultarDocumentosMensajero",
            {mensajeroId: s.uid},
            s.v
        );

        if (
            !documentalVigenteWeb(s) ||
            g !== s.generacion
        ) return;

        s.documentos = validarListaDocumentalWeb(
            datos,
            s.uid
        );

        renderDocumentosWeb(s);

        const aprobados = s.documentos.filter(d =>
            d.existe &&
            d.estado === "aprobado" &&
            d.vigente === true
        ).length;

        s.estado.textContent =
            aprobados + " de 7 documentos aprobados y vigentes.";

    } catch {
        if (documentalVigenteWeb(s) && g === s.generacion) {
            s.lista.replaceChildren();
            s.documentos = [];

            s.estado.textContent =
                "No fue posible verificar los documentos.";
        }
    } finally {
        if (documentalVigenteWeb(s) && g === s.generacion) {
            bloquearDocumentosWeb(s, false);
        }
    }
}

function renderDocumentosWeb(s) {
    s.lista.replaceChildren();

    for (const d of s.documentos) {
        const ficha = agregar(s.lista, "article", "", "ficha");

        agregar(ficha, "h3", tiposDocumentalesWeb[d.tipo]);
        agregar(ficha, "p", "Estado: " + d.estado);

        if (!d.existe) continue;

        agregar(
            ficha,
            "p",
            "Vigente: " + (d.vigente ? "Si" : "No")
        );

        if (d.fechaVencimiento) {
            agregar(
                ficha,
                "p",
                "Vencimiento: " + d.fechaVencimiento
            );
        }

        if (d.motivoRechazo) {
            agregar(
                ficha,
                "p",
                "Motivo: " + d.motivoRechazo
            );
        }

        if (!["image/jpeg", "image/png"].includes(d.formato)) {
            agregar(
                ficha,
                "p",
                "Formato no compatible con el visor web."
            );

            continue;
        }

        const ver = agregar(ficha, "button", "Visualizar");
        ver.type = "button";

        ver.addEventListener("click", () => {
            visualizarDocumentoWeb(s, d);
        });
    }
}

function documentoActualWeb(s, d) {
    return s.documentos.find(actual =>
        actual.tipo === d.tipo &&
        actual.versionId === d.versionId
    ) === d;
}

function bytesDocumentoWeb(datos, s, d) {
    const campos = [
        "correcto", "mensajeroId", "tipo", "versionId",
        "formato", "tamano", "estado", "fechaVencimiento",
        "contenidoBase64"
    ];

    if (
        !datos ||
        Object.keys(datos).length !== campos.length ||
        !campos.every(c => Object.hasOwn(datos, c)) ||
        datos.correcto !== true ||
        datos.mensajeroId !== s.uid ||
        datos.tipo !== d.tipo ||
        datos.versionId !== d.versionId ||
        datos.formato !== d.formato ||
        datos.tamano !== d.tamano ||
        datos.estado !== d.estado ||
        datos.fechaVencimiento !== d.fechaVencimiento ||
        !["image/jpeg", "image/png"].includes(datos.formato) ||
        !Number.isSafeInteger(datos.tamano) ||
        datos.tamano < 1 ||
        datos.tamano > maximoDocumentoWeb ||
        typeof datos.contenidoBase64 !== "string" ||
        datos.contenidoBase64.length !==
            Math.ceil(datos.tamano / 3) * 4
    ) {
        throw new Error("Contenido documental incorrecto.");
    }

    const binario = atob(datos.contenidoBase64);

    if (
        binario.length !== datos.tamano ||
        btoa(binario) !== datos.contenidoBase64
    ) {
        throw new Error("Codificacion incorrecta.");
    }

    const bytes = Uint8Array.from(
        binario,
        c => c.charCodeAt(0)
    );

    const jpeg = bytes.length >= 3 &&
        bytes[0] === 255 &&
        bytes[1] === 216 &&
        bytes[2] === 255;

    const firmaPng = [137,80,78,71,13,10,26,10];

    const png = bytes.length >= 8 &&
        firmaPng.every((b, i) => bytes[i] === b);

    if (
        (datos.formato === "image/jpeg" && !jpeg) ||
        (datos.formato === "image/png" && !png)
    ) {
        bytes.fill(0);
        throw new Error("Firma documental incorrecta.");
    }

    return bytes;
}

async function visualizarDocumentoWeb(s, d) {
    if (
        !documentalVigenteWeb(s) ||
        s.ocupado ||
        !documentoActualWeb(s, d)
    ) return;

    const g = ++s.generacion;

    liberarImagenDocumentalWeb(s);
    s.visor.replaceChildren();

    bloquearDocumentosWeb(s, true);

    s.estado.textContent = "Verificando imagen privada...";

    let bytes = null;

    try {
        const datos = await llamadaAdmin(
            "obtenerDocumentoMensajero",
            {
                mensajeroId: s.uid,
                tipo: d.tipo,
                versionId: d.versionId
            },
            s.v
        );

        if (
            !documentalVigenteWeb(s) ||
            g !== s.generacion
        ) return;

        bytes = bytesDocumentoWeb(datos, s, d);

        s.url = URL.createObjectURL(
            new Blob([bytes], {type: d.formato})
        );

        bytes.fill(0);
        bytes = null;

        const imagen = document.createElement("img");

        imagen.alt = tiposDocumentalesWeb[d.tipo];
        imagen.style.maxWidth = "100%";
        imagen.style.maxHeight = "65vh";
        imagen.style.objectFit = "contain";

        s.imagen = imagen;

        imagen.src = s.url;

        await imagen.decode();

        if (
            !documentalVigenteWeb(s) ||
            g !== s.generacion
        ) return;

        agregar(s.visor, "h3", tiposDocumentalesWeb[d.tipo]);

        s.visor.appendChild(imagen);

        s.visualizado = d;

        if (
            d.estado === "pendiente" &&
            d.estadoAlmacenamiento === "almacenado"
        ) {
            if (d.vigente === true) {
                const aprobar = agregar(
                    s.visor,
                    "button",
                    "Aprobar documento"
                );

                aprobar.type = "button";

                aprobar.addEventListener("click", () => {
                    revisarDocumentoWeb(s, d, "aprobar");
                });
            }

            const motivo = document.createElement("textarea");

            motivo.placeholder = "Motivo de rechazo: 5 a 300 caracteres";
            motivo.maxLength = 300;
            motivo.rows = 3;
            motivo.style.width = "100%";

            s.visor.appendChild(motivo);

            const rechazar = agregar(
                s.visor,
                "button",
                "Rechazar documento"
            );

            rechazar.type = "button";

            rechazar.addEventListener("click", () => {
                revisarDocumentoWeb(
                    s,
                    d,
                    "rechazar",
                    motivo.value
                );
            });
        }

        s.estado.textContent = "Documento privado verificado.";

        s.visor.scrollIntoView({block: "start"});

    } catch {
        if (documentalVigenteWeb(s) && g === s.generacion) {
            liberarImagenDocumentalWeb(s);
            s.visor.replaceChildren();

            s.estado.textContent =
                "No fue posible visualizar el documento.";
        }
    } finally {
        if (bytes) bytes.fill(0);

        if (documentalVigenteWeb(s) && g === s.generacion) {
            bloquearDocumentosWeb(s, false);
        }
    }
}

async function revisarDocumentoWeb(
    s,
    d,
    decision,
    motivo = null
) {
    if (
        !documentalVigenteWeb(s) ||
        s.ocupado ||
        !documentoActualWeb(s, d) ||
        s.visualizado !== d ||
        d.estado !== "pendiente" ||
        d.estadoAlmacenamiento !== "almacenado" ||
        !["aprobar", "rechazar"].includes(decision)
    ) return;

    if (decision === "aprobar") {
        if (d.vigente !== true) return;

        motivo = null;
    } else {
        if (
            typeof motivo !== "string" ||
            motivo.length > 300 ||
            /[\x00-\x1f\x7f-\x9f]/.test(motivo) ||
            motivo.trim().length < 5
        ) {
            s.estado.textContent =
                "Introduce un motivo valido de 5 a 300 caracteres.";

            return;
        }

        motivo = motivo.trim();
    }

    if (!window.confirm(
        decision.toUpperCase() + ": " +
        tiposDocumentalesWeb[d.tipo] + "?"
    )) return;

    const g = ++s.generacion;

    bloquearDocumentosWeb(s, true);

    liberarImagenDocumentalWeb(s);
    s.visor.replaceChildren();

    let mensajeFinal = "";

    try {
        const datos = await llamadaAdmin(
            "revisarDocumentoMensajero",
            {
                mensajeroId: s.uid,
                tipo: d.tipo,
                versionId: d.versionId,
                decision,
                motivoRechazo: motivo
            },
            s.v
        );

        if (
            !documentalVigenteWeb(s) ||
            g !== s.generacion
        ) return;

        const esperado = decision === "aprobar"
            ? "aprobado"
            : "rechazado";

        if (
            !datos ||
            Object.keys(datos).length !== 6 ||
            datos.correcto !== true ||
            datos.mensajeroId !== s.uid ||
            datos.tipo !== d.tipo ||
            datos.versionId !== d.versionId ||
            datos.estado !== esperado ||
            datos.motivoRechazo !== motivo
        ) {
            throw new Error("Revision no confirmada.");
        }

        mensajeFinal = "Documento " + esperado + " correctamente.";

    } catch {
        mensajeFinal =
            "No fue posible confirmar la revision. " +
            "Verifica el estado actualizado antes de repetir.";

    } finally {
        motivo = null;

        if (documentalVigenteWeb(s) && g === s.generacion) {
            bloquearDocumentosWeb(s, false);

            await consultarDocumentosWeb(s);

            if (documentalVigenteWeb(s)) {
                s.estado.textContent =
                    mensajeFinal + " " + s.estado.textContent;
            }
        }
    }
}


// STUDIO70_ADMIN_GESTION_MENSAJEROS_V1

const operacionesMensajerosWeb = new Map();

let dialogoGestionMensajeroWeb = null;

function perfilOperativoWeb(id) {
    if (
        typeof id !== "string" ||
        id.length < 1 ||
        id.length > 128 ||
        id.includes("/") ||
        id === "." ||
        id === ".." ||
        id === ADMIN_UID
    ) return null;

    const perfil = mensajeros.find(
        registro => registro.id === id
    );

    if (
        !perfil ||
        perfil.datos?.rol !== "mensajero" ||
        typeof perfil.datos.activo !== "boolean"
    ) return null;

    return perfil;
}

function gestionMensajeroVigenteWeb(v) {
    return vigente(v) &&
        !el("mensajeros").hidden;
}

function tieneServiciosActivosWeb(datos) {
    if (
        datos.serviciosActivosIds != null &&
        !Array.isArray(datos.serviciosActivosIds)
    ) return true;

    return Boolean(datos.servicioActualId) ||
        (
            Array.isArray(datos.serviciosActivosIds) &&
            datos.serviciosActivosIds.length > 0
        );
}

function incorporarControlesMensajeroWeb(ficha, perfil, v) {
    const actual = perfilOperativoWeb(perfil.id);

    if (!actual) return;

    const datos = actual.datos;
    const ocupado = operacionesMensajerosWeb.has(perfil.id);

    const controles = agregar(ficha, "div", "");

    Object.assign(controles.style, {
        display: "flex",
        flexWrap: "wrap",
        gap: "8px",
        marginTop: "12px"
    });

    const editar = agregar(
        controles,
        "button",
        "Editar datos"
    );

    editar.type = "button";
    editar.disabled = ocupado;

    editar.addEventListener("click", () => {
        abrirGestionMensajeroWeb(perfil.id, v);
    });

    const documentos = agregar(
        controles,
        "button",
        "Revisar documentos"
    );

    documentos.type = "button";
    documentos.disabled = ocupado;

    documentos.addEventListener("click", () => {
        if (!gestionMensajeroVigenteWeb(v)) return;

        if (
            operacionesMensajerosWeb.has(perfil.id)
        ) return;

        const registro = perfilOperativoWeb(perfil.id);

        if (!registro) return;

        abrirDocumentosWeb(
            registro.id,
            registro.datos.nombre,
            v,
            null,
            "mensajeros"
        );
    });

    const cambiar = agregar(
        controles,
        "button",
        datos.activo ? "Suspender" : "Reactivar"
    );

    cambiar.type = "button";

    cambiar.disabled = ocupado ||
        tieneServiciosActivosWeb(datos);

    cambiar.addEventListener("click", () => {
        cambiarCuentaMensajeroWeb(
            perfil.id,
            !datos.activo,
            v
        );
    });

    if (tieneServiciosActivosWeb(datos)) {
        agregar(
            ficha,
            "small",
            "Cambio de estado bloqueado: servicio activo."
        );
    }
}

function cerrarGestionMensajeroWeb() {
    const s = dialogoGestionMensajeroWeb;

    dialogoGestionMensajeroWeb = null;

    if (!s) return;

    for (const campo of s.dialogo.querySelectorAll("input")) {
        campo.value = "";
    }

    if (s.dialogo.open) {
        s.dialogo.close();
    }

    s.dialogo.remove();
}

function campoGestionMensajeroWeb(
    contenedor,
    etiqueta,
    tipo,
    valor,
    maximo
) {
    const label = agregar(contenedor, "label", etiqueta);
    const campo = document.createElement("input");

    campo.type = tipo;
    campo.maxLength = maximo;
    campo.value = typeof valor === "string" ? valor : "";

    Object.assign(campo.style, {
        width: "100%",
        boxSizing: "border-box",
        marginTop: "5px",
        marginBottom: "12px"
    });

    label.appendChild(campo);

    return campo;
}

function abrirGestionMensajeroWeb(id, v) {
    if (
        !gestionMensajeroVigenteWeb(v) ||
        operacionesMensajerosWeb.has(id)
    ) return;

    const perfil = perfilOperativoWeb(id);

    if (!perfil) return;

    cerrarGestionMensajeroWeb();

    const dialogo = document.createElement("dialog");

    Object.assign(dialogo.style, {
        width: "min(480px, 90vw)",
        maxHeight: "90vh",
        overflow: "auto",
        padding: "20px",
        borderRadius: "16px"
    });

    agregar(dialogo, "h2", "Editar mensajero");

    const datos = perfil.datos;

    const nombre = campoGestionMensajeroWeb(
        dialogo, "Nombre completo", "text",
        datos.nombre, 100
    );

    const correo = campoGestionMensajeroWeb(
        dialogo, "Correo electronico", "email",
        datos.correo, 254
    );

    const telefono = campoGestionMensajeroWeb(
        dialogo, "Telefono", "tel",
        datos.telefono, 10
    );

    const password = campoGestionMensajeroWeb(
        dialogo, "Nueva contrasena (opcional)",
        "password", "", 128
    );

    const repetir = campoGestionMensajeroWeb(
        dialogo, "Confirmar nueva contrasena",
        "password", "", 128
    );

    password.autocomplete = "new-password";
    repetir.autocomplete = "new-password";
    telefono.inputMode = "numeric";

    agregar(
        dialogo,
        "p",
        "Si no deseas cambiar la contrasena, deja ambos campos vacios."
    );

    agregar(
        dialogo,
        "small",
        "Cambiar el correo requiere una nueva verificacion."
    );

    const estado = agregar(dialogo, "p", "");
    estado.setAttribute("role", "status");

    const guardar = agregar(dialogo, "button", "Guardar cambios");
    const cerrar = agregar(dialogo, "button", "Cerrar");

    guardar.type = "button";
    cerrar.type = "button";

    const s = {
        dialogo,
        id,
        v,
        nombre,
        correo,
        telefono,
        password,
        repetir,
        estado,
        guardar,
        ocupado: false
    };

    dialogoGestionMensajeroWeb = s;

    guardar.addEventListener("click", () => {
        guardarGestionMensajeroWeb(s);
    });

    cerrar.addEventListener("click", cerrarGestionMensajeroWeb);

    dialogo.addEventListener("cancel", evento => {
        evento.preventDefault();
        cerrarGestionMensajeroWeb();
    });

    document.body.appendChild(dialogo);
    dialogo.showModal();
}

function dialogoGestionVigenteWeb(s) {
    return dialogoGestionMensajeroWeb === s &&
        s.dialogo.open &&
        gestionMensajeroVigenteWeb(s.v);
}

async function guardarGestionMensajeroWeb(s) {
    if (
        !dialogoGestionVigenteWeb(s) ||
        s.ocupado ||
        operacionesMensajerosWeb.has(s.id)
    ) return;

    const actual = perfilOperativoWeb(s.id);

    if (!actual) {
        s.estado.textContent = "Perfil no disponible.";
        return;
    }

    const nombre = s.nombre.value.trim();
    const correo = s.correo.value.trim().toLowerCase();
    const telefono = s.telefono.value.trim();
    const password = s.password.value;

    if (
        nombre.length < 3 ||
        nombre.length > 100 ||
        correo.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) ||
        !/^\d{10}$/.test(telefono)
    ) {
        s.estado.textContent = "Verifica nombre, correo y telefono.";
        return;
    }

    if (
        password !== s.repetir.value ||
        (
            password !== "" &&
            (
                password.length < 12 ||
                password.length > 128 ||
                password.trim() !== password ||
                !/[A-Z]/.test(password) ||
                !/[a-z]/.test(password) ||
                !/[0-9]/.test(password) ||
                !/[^A-Za-z0-9\s]/.test(password)
            )
        )
    ) {
        s.estado.textContent =
            "Las claves deben coincidir y tener al menos 12 caracteres, mayuscula, minuscula, numero y simbolo.";

        return;
    }

    if (!window.confirm("Confirmar los cambios del mensajero?")) {
        return;
    }

    const operacion = Symbol("editar");

    operacionesMensajerosWeb.set(s.id, operacion);

    s.ocupado = true;
    s.guardar.disabled = true;

    s.password.value = "";
    s.repetir.value = "";

    s.estado.textContent = "Guardando cambios...";

    renderMensajeros();

    try {
        const respuesta = await llamadaAdmin(
            "editarMensajero",
            {
                mensajeroId: s.id,
                nombre,
                correo,
                telefono,
                password
            },
            s.v
        );

        if (!dialogoGestionVigenteWeb(s)) return;

        if (
            respuesta?.exitoso !== true ||
            respuesta.mensajeroId !== s.id
        ) {
            throw new Error("Respuesta no confirmada.");
        }

        cerrarGestionMensajeroWeb();

        mensaje("Mensajero actualizado correctamente.", false);

    } catch (error) {
        if (dialogoGestionVigenteWeb(s)) {
            s.estado.textContent =
                error?.code === "functions/already-exists" ?
                "El correo ya pertenece a otra cuenta." :
                "No se pudo confirmar la operacion completa. Verifica los datos actuales antes de reintentar.";
        }
    } finally {
        if (
            operacionesMensajerosWeb.get(s.id) === operacion
        ) {
            operacionesMensajerosWeb.delete(s.id);
        }

        if (dialogoGestionVigenteWeb(s)) {
            s.ocupado = false;
            s.guardar.disabled = false;
        }

        if (gestionMensajeroVigenteWeb(s.v)) {
            renderMensajeros();
        }
    }
}

async function cambiarCuentaMensajeroWeb(id, activo, v) {
    if (
        !gestionMensajeroVigenteWeb(v) ||
        operacionesMensajerosWeb.has(id) ||
        typeof activo !== "boolean"
    ) return;

    const perfil = perfilOperativoWeb(id);

    if (!perfil) return;

    if (perfil.datos.activo === activo) return;

    if (tieneServiciosActivosWeb(perfil.datos)) {
        mensaje("El mensajero tiene servicios activos.", true);
        return;
    }

    const accion = activo ? "reactivar" : "suspender";

    if (!window.confirm(
        `Confirmar que deseas ${accion} esta cuenta?`
    )) return;

    const operacion = Symbol("estado");

    operacionesMensajerosWeb.set(id, operacion);

    renderMensajeros();

    try {
        const respuesta = await llamadaAdmin(
            "cambiarEstadoMensajero",
            {
                mensajeroId: id,
                activo
            },
            v
        );

        if (!gestionMensajeroVigenteWeb(v)) return;

        if (
            respuesta?.exitoso !== true ||
            respuesta.mensajeroId !== id ||
            respuesta.activo !== activo
        ) {
            throw new Error("Respuesta no confirmada.");
        }

        mensaje(
            activo ?
                "Mensajero reactivado correctamente." :
                "Mensajero suspendido correctamente.",
            false
        );

    } catch (error) {
        if (gestionMensajeroVigenteWeb(v)) {
            mensaje(
                error?.code === "functions/failed-precondition" ?
                    "El servidor bloqueo el cambio de estado." :
                    "No fue posible confirmar el cambio. Verifica el estado actual.",
                true
            );
        }
    } finally {
        if (
            operacionesMensajerosWeb.get(id) === operacion
        ) {
            operacionesMensajerosWeb.delete(id);
        }

        if (gestionMensajeroVigenteWeb(v)) {
            renderMensajeros();
        }
    }
}

// FIN STUDIO70_ADMIN_GESTION_MENSAJEROS_V1


// STUDIO70_ADMIN_RECARGAS_CLIENTES_V1

let rcVersion = 0;
let rcOcupado = false;
let rcPagina = 0;
let rcCursores = [null];
let rcSiguiente = null;

function limpiarRecargasClientesWeb() {
    rcVersion++;
    rcOcupado = false;
    rcPagina = 0;
    rcCursores = [null];
    rcSiguiente = null;

    el("rc-lista").replaceChildren();
    el("rc-estado").textContent = "";
    el("rc-pagina").textContent = "Pagina 1";
    el("rc-anterior").disabled = true;
    el("rc-siguiente").disabled = true;
    el("rc-actualizar").disabled = false;
    el("recargas-clientes").hidden = true;
}

function rcVigente(v, consulta) {
    return vigente(v) && consulta === rcVersion;
}

function rcControles() {
    el("rc-actualizar").disabled = rcOcupado;
    el("rc-anterior").disabled =
        rcOcupado || rcPagina === 0;

    el("rc-siguiente").disabled =
        rcOcupado || rcSiguiente === null;
}

function renderRecargasClientesWeb(lista, v, consulta) {
    const contenedor = el("rc-lista");
    contenedor.replaceChildren();

    if (lista.length === 0) {
        agregar(contenedor, "p", "No hay recargas pendientes.");
        return;
    }

    for (const recarga of lista) {
        const id = recarga.recargaId || recarga.id;

        if (
            typeof id !== "string" ||
            !/^[A-Za-z0-9_-]{20,80}$/.test(id) ||
            typeof recarga.clienteId !== "string" ||
            ![10000, 20000, 30000].includes(recarga.monto) ||
            recarga.estado !== "pendiente"
        ) {
            throw new Error("Recarga invalida.");
        }

        const ficha = agregar(
            contenedor, "article", "", "ficha"
        );

        agregar(ficha, "h3", dineroAdmin(recarga.monto));
        agregar(ficha, "p", "Cliente: " + recarga.clienteId);
        agregar(ficha, "p", "Solicitud: " + id);

        const etiqueta = agregar(
            ficha, "label", "Referencia bancaria"
        );

        const referencia = document.createElement("input");
        referencia.type = "text";
        referencia.maxLength = 100;
        referencia.autocomplete = "off";
        referencia.placeholder = "Referencia del pago";
        etiqueta.appendChild(referencia);

        const aprobar = agregar(
            ficha, "button", "Aprobar recarga"
        );

        aprobar.type = "button";

        aprobar.addEventListener("click", async () => {
            if (!rcVigente(v, consulta) || rcOcupado) return;

            const ref = referencia.value
                .trim()
                .toUpperCase()
                .replace(/[\s-]+/g, "");

            if (!/^[A-Z0-9]{6,80}$/.test(ref)) {
                el("rc-estado").textContent =
                    "Ingresa una referencia bancaria valida.";
                return;
            }

            if (!window.confirm(
                "Confirma que recibiste " +
                dineroAdmin(recarga.monto) +
                " con referencia " + ref + "."
            )) return;

            rcOcupado = true;
            aprobar.disabled = true;
            referencia.disabled = true;
            rcControles();

            el("rc-estado").textContent =
                "Procesando aprobacion...";

            let actualizar = false;

            try {
                const respuesta = await llamadaAdmin(
                    "aprobarRecargaCliente",
                    {
                        recargaId: id,
                        referenciaBancaria: ref
                    },
                    v
                );

                if (!rcVigente(v, consulta)) return;

                if (
                    respuesta.exitoso !== true ||
                    respuesta.estado !== "aprobada" ||
                    respuesta.recargaId !== id ||
                    respuesta.monto !== recarga.monto
                ) {
                    throw new Error("Respuesta no confirmada.");
                }

                actualizar = true;

            } catch {
                if (rcVigente(v, consulta)) {
                    el("rc-estado").textContent =
                        "No se pudo confirmar la aprobacion. " +
                        "Verifica el estado antes de reintentar.";
                }
            } finally {
                if (rcVigente(v, consulta)) {
                    rcOcupado = false;
                    aprobar.disabled = false;
                    referencia.disabled = false;
                    rcControles();
                }
            }

            if (actualizar && rcVigente(v, consulta)) {
                await cargarRecargasClientesWeb(
                    0,
                    "Recarga aprobada correctamente."
                );
            }
        });
    }
}

async function cargarRecargasClientesWeb(indice = 0, aviso = "") {
    const v = version;

    if (!vigente(v) || rcOcupado) return;

    if (
        !Number.isInteger(indice) ||
        indice < 0 ||
        indice >= rcCursores.length
    ) return;

    const consulta = ++rcVersion;
    rcOcupado = true;
    rcSiguiente = null;

    rcControles();

    el("rc-lista").replaceChildren();
    el("rc-estado").textContent = "Consultando...";

    try {
        const datos = await llamadaAdmin(
            "consultarRecargasClientesAdmin",
            {cursor: rcCursores[indice]},
            v
        );

        if (!rcVigente(v, consulta)) return;

        if (
            datos.exitoso !== true ||
            !Array.isArray(datos.recargas) ||
            datos.recargas.length > 50 ||
            (
                datos.siguienteCursor !== null &&
                (
                    typeof datos.siguienteCursor !== "string" ||
                    !/^[A-Za-z0-9_-]{20,80}$/.test(
                        datos.siguienteCursor
                    )
                )
            )
        ) {
            throw new Error("Respuesta invalida.");
        }

        renderRecargasClientesWeb(
            datos.recargas, v, consulta
        );

        rcPagina = indice;
        rcSiguiente = datos.siguienteCursor;

        rcCursores = rcCursores.slice(0, indice + 1);

        if (rcSiguiente !== null) {
            rcCursores.push(rcSiguiente);
        }

        el("rc-pagina").textContent =
            "Pagina " + (rcPagina + 1);

        el("rc-estado").textContent =
            (aviso + " Pendientes en esta pagina: " +
            datos.recargas.length).trim();

    } catch {
        if (rcVigente(v, consulta)) {
            el("rc-lista").replaceChildren();
            el("rc-estado").textContent =
                "No fue posible consultar las recargas.";
        }
    } finally {
        if (rcVigente(v, consulta)) {
            rcOcupado = false;
            rcControles();
        }
    }
}

el("ver-recargas-clientes").addEventListener("click", () => {
    if (!autorizado) return;

    mostrarSeccionAdmin("recargas-clientes");
    cargarRecargasClientesWeb(0);
});

el("rc-actualizar").addEventListener("click", () => {
    cargarRecargasClientesWeb(0);
});

el("rc-anterior").addEventListener("click", () => {
    cargarRecargasClientesWeb(rcPagina - 1);
});

el("rc-siguiente").addEventListener("click", () => {
    if (rcSiguiente !== null) {
        cargarRecargasClientesWeb(rcPagina + 1);
    }
});

// FIN STUDIO70_ADMIN_RECARGAS_CLIENTES_V1


// STUDIO70_ADMIN_BONOS_WEB_V1

let bcVersion = 0;
let bcOcupado = false;
let bcConfig = null;
let bcCursor = null;

function limpiarBonosClientesWeb() {
    bcVersion++;
    bcOcupado = false;
    bcConfig = null;
    bcCursor = null;

    for (const id of ["bc-total", "bc-asignado", "bc-disponible"]) {
        el(id).textContent = "$0";
    }

    el("bc-cantidad").textContent = "0";
    el("bc-presupuesto").value = "";
    el("bc-activo").checked = false;
    el("bc-lista").replaceChildren();
    el("bc-estado").textContent = "";
    el("bonos-clientes").hidden = true;

    bcControles();
}

function bcControles() {
    el("bc-actualizar").disabled = bcOcupado;
    el("bc-presupuesto").disabled = bcOcupado || !bcConfig;
    el("bc-activo").disabled = bcOcupado || !bcConfig;
    el("bc-guardar").disabled = bcOcupado || !bcConfig;
    el("bc-mas").disabled = bcOcupado || bcCursor === null;
}

function bcVigente(v, consulta) {
    return vigente(v) && consulta === bcVersion;
}

function mostrarBonosConfig(c) {
    if (
        !c ||
        c.monto !== 10000 ||
        typeof c.activo !== "boolean" ||
        !Number.isSafeInteger(c.presupuesto) ||
        !Number.isSafeInteger(c.totalAsignado) ||
        c.totalAsignado < 0 ||
        c.presupuesto < c.totalAsignado ||
        c.presupuestoDisponible !== c.presupuesto - c.totalAsignado ||
        c.bonosAsignados !== c.totalAsignado / 10000
    ) {
        throw new Error("Configuracion invalida.");
    }

    bcConfig = c;

    el("bc-total").textContent = dineroAdmin(c.presupuesto);
    el("bc-asignado").textContent = dineroAdmin(c.totalAsignado);
    el("bc-disponible").textContent = dineroAdmin(c.presupuestoDisponible);
    el("bc-cantidad").textContent = String(c.bonosAsignados);

    el("bc-presupuesto").value = String(c.presupuesto);
    el("bc-activo").checked = c.activo;
}

async function bcConsultarLista(v, consulta, cursor) {
    const datos = await llamadaAdmin(
        "consultarBonosAsignadosAdmin",
        {cursor},
        v
    );

    if (!bcVigente(v, consulta)) return;

    if (
        datos.exitoso !== true ||
        !Array.isArray(datos.bonos) ||
        datos.bonos.length > 50 ||
        (
            datos.siguienteCursor !== null &&
            (
                typeof datos.siguienteCursor !== "string" ||
                !/^[A-Za-z0-9_-]{1,128}$/.test(datos.siguienteCursor)
            )
        )
    ) {
        throw new Error("Respuesta invalida.");
    }

    for (const bono of datos.bonos) {
        if (
            bono.monto !== 10000 ||
            typeof bono.clienteId !== "string"
        ) {
            throw new Error("Bono invalido.");
        }
    }

    if (cursor === null) {
        el("bc-lista").replaceChildren();
    }

    if (datos.bonos.length === 0 && cursor === null) {
        agregar(el("bc-lista"), "p", "No hay bonos asignados.");
    }

    for (const bono of datos.bonos) {
        const ficha = agregar(el("bc-lista"), "article", "", "ficha");

        agregar(ficha, "h3", dineroAdmin(bono.monto));
        agregar(ficha, "p", "Cliente: " + bono.clienteId);

        if (Number.isFinite(bono.fecha)) {
            agregar(
                ficha,
                "p",
                new Date(bono.fecha).toLocaleString("es-CO")
            );
        }
    }

    bcCursor = datos.siguienteCursor;
}

async function cargarBonosClientesWeb(mas = false, aviso = "") {
    const v = version;

    if (!vigente(v) || bcOcupado) return;
    if (mas && bcCursor === null) return;

    const consulta = ++bcVersion;
    bcOcupado = true;

    if (!mas) {
        bcConfig = null;
        bcCursor = null;
        el("bc-lista").replaceChildren();
    }

    bcControles();

    el("bc-estado").textContent = "Consultando...";

    try {
        if (!mas) {
            const datos = await llamadaAdmin(
                "consultarBonosClientesAdmin", {}, v
            );

            if (!bcVigente(v, consulta)) return;

            if (datos.exitoso !== true) {
                throw new Error("Consulta invalida.");
            }

            mostrarBonosConfig(datos.configuracion);
        }

        await bcConsultarLista(v, consulta, mas ? bcCursor : null);

        if (bcVigente(v, consulta)) {
            el("bc-estado").textContent =
                aviso || "Informacion actualizada.";
        }

    } catch {
        if (bcVigente(v, consulta)) {
            bcConfig = null;
            bcCursor = null;
            el("bc-estado").textContent =
                "No fue posible completar la consulta. Actualiza.";
        }
    } finally {
        if (bcVigente(v, consulta)) {
            bcOcupado = false;
            bcControles();
        }
    }
}

async function guardarBonosClientesWeb() {
    const v = version;

    if (!vigente(v) || bcOcupado || !bcConfig) return;

    const consulta = bcVersion;
    const presupuesto = el("bc-presupuesto").valueAsNumber;
    const activo = el("bc-activo").checked;

    if (
        !Number.isSafeInteger(presupuesto) ||
        presupuesto < bcConfig.totalAsignado ||
        presupuesto > 1000000000
    ) {
        el("bc-estado").textContent =
            "Presupuesto invalido o inferior al asignado.";
        return;
    }

    if (!window.confirm(
        "Guardar presupuesto de " +
        dineroAdmin(presupuesto) +
        ". Promocion: " + (activo ? "activa" : "inactiva") +
        ". Los bonos anteriores se conservan."
    )) return;

    bcOcupado = true;
    bcControles();

    let aviso = "";

    try {
        const datos = await llamadaAdmin(
            "actualizarBonosClientesAdmin",
            {
                activo,
                presupuesto,
                activoAnterior: bcConfig.activo,
                presupuestoAnterior: bcConfig.presupuesto
            },
            v
        );

        if (!bcVigente(v, consulta)) return;

        if (datos.exitoso !== true) {
            throw new Error("Actualizacion no confirmada.");
        }

        mostrarBonosConfig(datos.configuracion);
        aviso = "Configuracion guardada correctamente.";

    } catch {
        if (bcVigente(v, consulta)) {
            aviso = "Actualizacion no confirmada. Verifica la configuracion.";
        }
    } finally {
        if (bcVigente(v, consulta)) {
            bcOcupado = false;
            bcControles();
        }
    }

    if (bcVigente(v, consulta)) {
        await cargarBonosClientesWeb(false, aviso);
    }
}

el("ver-bonos-clientes").addEventListener("click", () => {
    if (!autorizado) return;

    mostrarSeccionAdmin("bonos-clientes");
    cargarBonosClientesWeb();
});

el("bc-actualizar").addEventListener("click", () => {
    cargarBonosClientesWeb();
});

el("bc-mas").addEventListener("click", () => {
    cargarBonosClientesWeb(true);
});

el("bc-guardar").addEventListener(
    "click",
    guardarBonosClientesWeb
);

// FIN STUDIO70_ADMIN_BONOS_WEB_V1


// STUDIO70_ADMIN_RETIROS_WEB_V1

let rgVersion = 0;
let rgOcupado = false;
let rgPagina = 0;
let rgCursores = [null];
let rgSiguiente = null;
let rgDatos = [];

function rgLocal() {
    return location.origin === "http://127.0.0.1:15004";
}

function rgVigente(v, consulta) {
    return rgLocal() &&
        vigente(v) &&
        consulta === rgVersion &&
        !el("retiros").hidden;
}

function limpiarRetirosWeb() {
    rgVersion++;
    rgOcupado = false;
    rgPagina = 0;
    rgCursores = [null];
    rgSiguiente = null;
    rgDatos = [];

    el("rg-lista").replaceChildren();
    el("rg-estado").textContent = "";
    el("rg-filtro").value = "";
    el("rg-pagina").textContent = "Pagina 1";
    el("retiros").hidden = true;

    rgControles();
}

function rgControles() {
    el("rg-actualizar").disabled = rgOcupado;
    el("rg-filtro").disabled = rgOcupado;

    el("rg-anterior").disabled =
        rgOcupado || rgPagina === 0;

    el("rg-siguiente").disabled =
        rgOcupado || rgSiguiente === null;

    for (const boton of el("rg-lista").querySelectorAll("button")) {
        boton.disabled = rgOcupado;
    }
}

function rgNodo(padre, etiqueta, texto, clase = "") {
    const nodo = document.createElement(etiqueta);

    nodo.textContent = texto;

    if (clase) nodo.className = clase;

    padre.append(nodo);

    return nodo;
}

function rgFecha(valor) {
    return Number.isSafeInteger(valor) && valor > 0 ?
        new Date(valor).toLocaleString("es-CO") :
        "No registrada";
}

function rgIdValido(valor) {
    return typeof valor === "string" &&
        /^[A-Za-z0-9_-]{20,80}$/.test(valor);
}

function rgOperacionId() {
    const bytes = crypto.getRandomValues(new Uint8Array(24));

    return Array.from(bytes, b =>
        b.toString(16).padStart(2, "0")).join("");
}

function rgEstado(r) {
    return r.estado === "pendiente" &&
        r.procesamientoIniciado ?
        "procesando" : r.estado;
}

function rgBoton(padre, texto, accion) {
    const boton = rgNodo(padre, "button", texto);

    boton.type = "button";
    boton.addEventListener("click", accion);

    return boton;
}

function renderRetirosWeb() {
    const lista = el("rg-lista");

    lista.replaceChildren();

    if (!rgLocal() || !vigente(version) ||
        el("retiros").hidden) return;

    const filtro = el("rg-filtro").value;

    const visibles = rgDatos.filter(r =>
        !filtro || rgEstado(r) === filtro);

    if (visibles.length === 0) {
        rgNodo(lista, "p", "No hay retiros en esta pagina.");
        return;
    }

    const v = version;
    const consulta = rgVersion;

    for (const r of visibles) {
        const ficha = rgNodo(lista, "article", "", "ficha");

        rgNodo(ficha, "h3", dineroAdmin(r.monto));

        const estado = rgEstado(r);

        rgNodo(ficha, "p", estado.toUpperCase(),
            "estado rg-" + estado);

        rgNodo(ficha, "p", "Retiro: " + r.retiroId);
        rgNodo(ficha, "p", "Mensajero: " + r.mensajeroId);

        rgNodo(ficha, "p",
            "Solicitud: " + rgFecha(r.fechaCreacion));

        if (r.fechaResolucion) {
            rgNodo(ficha, "p",
                "Resolucion: " + rgFecha(r.fechaResolucion));
        }

        if (r.destino) {
            rgNodo(ficha, "p",
                "Entidad: " + r.destino.entidad);

            rgNodo(ficha, "p",
                "Tipo: " + r.destino.tipoCuenta);

            rgNodo(ficha, "p",
                "Cuenta terminada en: " +
                r.destino.ultimosCuatro);

            if (estado === "pendiente" ||
                estado === "procesando") {

                rgBoton(ficha, "Ver destino bancario", () => {
                    if (!rgVigente(v, consulta) ||
                        rgOcupado) return;

                    window.alert(
                        "DATOS PRIVADOS - DEMO\n" +
                        "Entidad: " + r.destino.entidad + "\n" +
                        "Titular: " + r.destino.titular + "\n" +
                        "Cuenta: " + r.destino.numero
                    );
                });
            }
        }

        if (r.referenciaBancaria) {
            rgNodo(ficha, "p",
                "Referencia: " + r.referenciaBancaria);
        }

        const acciones = rgNodo(ficha, "div", "", "acciones");

        if (estado === "pendiente") {
            rgBoton(acciones, "Iniciar transferencia DEMO",
                () => rgIniciar(r, v, consulta));

            rgBoton(acciones, "Rechazar y devolver saldo",
                () => rgRechazar(r, v, consulta));
        }

        if (estado === "procesando") {
            rgNodo(ficha, "p",
                "Transferencia bloqueada. Conciliar antes de " +
                "registrar el pago. No volver a transferir.",
                "aviso-financiero");

            if (rgIdValido(r.operacionId)) {
                rgBoton(acciones, "Conciliar pago DEMO",
                    () => rgPagar(r, v, consulta));
            } else {
                rgNodo(ficha, "p",
                    "Operacion no recuperable. Revision requerida.");
            }
        }
    }

    rgControles();
}

async function cargarRetirosWeb(indice = 0, aviso = "") {
    const v = version;

    if (!rgLocal() || !vigente(v) ||
        rgOcupado || el("retiros").hidden) return;

    if (!Number.isInteger(indice) ||
        indice < 0 || indice >= rgCursores.length) return;

    const consulta = ++rgVersion;

    rgOcupado = true;
    rgDatos = [];
    rgSiguiente = null;

    el("rg-lista").replaceChildren();
    el("rg-estado").textContent = "Consultando retiros...";

    rgControles();

    try {
        const respuesta = await llamadaAdmin(
            "consultarRetirosGananciasAdmin",
            {cursor: rgCursores[indice]},
            v
        );

        if (!rgVigente(v, consulta)) return;

        if (respuesta?.exitoso !== true ||
            !Array.isArray(respuesta.retiros) ||
            respuesta.retiros.length > 50 ||
            (respuesta.siguienteCursor !== null &&
             !rgIdValido(respuesta.siguienteCursor))) {
            throw new Error("Respuesta invalida.");
        }

        for (const r of respuesta.retiros) {
            if (!rgIdValido(r.retiroId) ||
                !Number.isSafeInteger(r.monto) ||
                r.monto < 60000 ||
                r.moneda !== "COP" ||
                !["pendiente", "pagado", "rechazado"]
                    .includes(r.estado)) {
                throw new Error("Retiro inconsistente.");
            }
        }

        rgDatos = respuesta.retiros;
        rgPagina = indice;
        rgSiguiente = respuesta.siguienteCursor;

        rgCursores = rgCursores.slice(0, indice + 1);

        if (rgSiguiente !== null) {
            rgCursores.push(rgSiguiente);
        }

        el("rg-pagina").textContent =
            "Pagina " + (rgPagina + 1);

        el("rg-estado").textContent =
            aviso || "Consulta actualizada.";

        renderRetirosWeb();

    } catch (_) {
        if (rgVigente(v, consulta)) {
            rgDatos = [];
            el("rg-lista").replaceChildren();

            el("rg-estado").textContent =
                "No fue posible consultar. Actualiza el listado.";
        }
    } finally {
        if (rgVigente(v, consulta)) {
            rgOcupado = false;
            rgControles();
        }
    }
}

async function rgEjecutar(nombre, datos, v, consulta) {
    if (!rgVigente(v, consulta) || rgOcupado) return;

    rgOcupado = true;
    rgControles();

    let aviso = "";

    try {
        const respuesta = await llamadaAdmin(nombre, datos, v);

        if (!rgVigente(v, consulta)) return;

        if (respuesta?.exitoso !== true) {
            throw new Error("Operacion no confirmada.");
        }

        if (nombre === "iniciarTransferenciaRetiroAdmin") {
            aviso = respuesta.aplicado === true &&
                respuesta.requiereConciliacion === false ?
                "Bloqueo DEMO confirmado. No transferir dinero real." :
                "Transferencia existente. Conciliar; no repetir.";
        } else {
            aviso = "Operacion registrada correctamente.";
        }

    } catch (_) {
        aviso = "Resultado no confirmado. Verifica el estado. " +
            "No repitas una transferencia.";
    } finally {
        if (rgVigente(v, consulta)) {
            rgOcupado = false;

            await cargarRetirosWeb(rgPagina, aviso);
        }
    }
}

function rgIniciar(r, v, consulta) {
    if (!rgVigente(v, consulta) ||
        rgOcupado || rgEstado(r) !== "pendiente") return;

    if (!r.destino ||
        typeof r.destino.numero !== "string" ||
        typeof r.destino.titular !== "string") return;

    if (!window.confirm(
        "Iniciar bloqueo de transferencia DEMO?\n" +
        dineroAdmin(r.monto) + "\n" +
        "Titular: " + r.destino.titular + "\n" +
        "Cuenta: " + r.destino.numero + "\n" +
        "No realizar transferencias reales."
    )) return;

    rgEjecutar("iniciarTransferenciaRetiroAdmin", {
        retiroId: r.retiroId,
        operacionId: rgOperacionId()
    }, v, consulta);
}

function rgRechazar(r, v, consulta) {
    if (!rgVigente(v, consulta) ||
        rgOcupado || rgEstado(r) !== "pendiente") return;

    if (!window.confirm(
        "Rechazar este retiro y devolver " +
        dineroAdmin(r.monto) + " a las ganancias?\n" +
        "Confirma que no se ha realizado ninguna transferencia."
    )) return;

    rgEjecutar("rechazarRetiroGananciasAdmin", {
        retiroId: r.retiroId
    }, v, consulta);
}

function rgPagar(r, v, consulta) {
    if (!rgVigente(v, consulta) ||
        rgOcupado ||
        rgEstado(r) !== "procesando" ||
        !rgIdValido(r.operacionId)) return;

    const entrada = window.prompt(
        "CONCILIACION DEMO\n" +
        "Introduce una referencia bancaria ficticia.\n" +
        "No realices una transferencia real."
    );

    if (entrada === null) return;

    const referencia = entrada.trim()
        .toUpperCase()
        .replace(/[\s-]+/g, "");

    if (entrada.length > 160 ||
        !/^[A-Z0-9]{6,80}$/.test(referencia)) {
        el("rg-estado").textContent = "Referencia invalida.";
        return;
    }

    if (!window.confirm(
        "Registrar pago DEMO por " +
        dineroAdmin(r.monto) + "?\n" +
        "Referencia: " + referencia + "\n" +
        "Esta accion liquida la reserva."
    )) return;

    rgEjecutar("pagarRetiroGananciasAdmin", {
        retiroId: r.retiroId,
        operacionId: r.operacionId,
        referenciaBancaria: referencia
    }, v, consulta);
}

el("ver-retiros").hidden = !rgLocal();

el("ver-retiros").addEventListener("click", () => {
    if (!rgLocal() || !vigente(version)) return;

    limpiarRetirosWeb();
    mostrarSeccionAdmin("retiros");
    cargarRetirosWeb();
});

el("rg-actualizar").addEventListener("click", () => {
    cargarRetirosWeb(0);
});

el("rg-anterior").addEventListener("click", () => {
    cargarRetirosWeb(rgPagina - 1);
});

el("rg-siguiente").addEventListener("click", () => {
    if (rgSiguiente !== null) {
        cargarRetirosWeb(rgPagina + 1);
    }
});

el("rg-filtro").addEventListener("change", renderRetirosWeb);

window.addEventListener("pagehide", limpiarRetirosWeb);

// FIN STUDIO70_ADMIN_RETIROS_WEB_V1

onAuthStateChanged(auth, async usuario => {
    limpiar();
    const v = version;

    if (!usuario) return;

    if (usuario.uid !== ADMIN_UID) {
        mensaje("Esta cuenta no tiene acceso administrativo.",true);
        el("salir").hidden = false;
        return;
    }

    try {
        await verificarAppCheck();
        const token = await usuario.getIdTokenResult(true);

        if (version !== v ||
            auth.currentUser?.uid !== ADMIN_UID) return;

        if (token.signInProvider !== "password") {
            mensaje("Se requiere acceso administrativo por correo.",true);
            el("salir").hidden = false;
            return;
        }

        autorizado = true;

        el("acceso").hidden = true;
        el("panel").hidden = false;
        el("salir").hidden = false;
        el("identidad").textContent = usuario.email || "Administrador";

        mensaje("");
        iniciarConsultas(v);
    } catch {
        if (version === v) {
            limpiar();
            mensaje("No fue posible verificar la sesion.",true);
            el("salir").hidden = false;
        }
    }
});

el("login").addEventListener("submit",async evento => {
    evento.preventDefault();

    el("entrar").disabled = true;

    try {
        await verificarAppCheck();

        await signInWithEmailAndPassword(
            auth,
            el("correo").value.trim(),
            el("clave").value
        );

        el("clave").value = "";
    } catch {
        mensaje("No fue posible iniciar sesion.",true);
    } finally {
        el("entrar").disabled = false;
    }
});

el("salir").addEventListener("click",async () => {
    limpiar();

    try {
        await signOut(auth);
        mensaje("Sesion cerrada.");
    } catch {
        mensaje("No fue posible completar la salida.",true);
        el("salir").hidden = false;
    }
});

el("buscar").addEventListener("input",renderPedidos);
el("filtro").addEventListener("change",renderPedidos);

el("ver-pedidos").addEventListener("click",() => {
    mostrarSeccionAdmin("pedidos");
    el("mensajeros").hidden = true;
});

el("ver-mensajeros").addEventListener("click",() => {
    el("pedidos").hidden = true;
    mostrarSeccionAdmin("mensajeros");
});
