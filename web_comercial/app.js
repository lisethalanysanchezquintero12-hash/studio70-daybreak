"use strict";

const menu = document.getElementById("menu-toggle");
const navigation = document.getElementById("navigation-links");

menu.addEventListener("click", () => {
    const abierto = navigation.classList.toggle("open");

    menu.setAttribute(
        "aria-expanded",
        String(abierto)
    );
});

navigation.querySelectorAll("a").forEach((enlace) => {
    enlace.addEventListener("click", () => {
        navigation.classList.remove("open");
        menu.setAttribute("aria-expanded", "false");
    });
});

const dialogo = document.getElementById("preview-dialog");

document.querySelectorAll("[data-preview]").forEach((boton) => {
    boton.addEventListener("click", () => {
        document.getElementById("dialog-title").textContent =
            boton.dataset.preview;

        dialogo.showModal();
    });
});

document.getElementById("close-dialog")
    .addEventListener("click", () => {
        dialogo.close();
    });



// STUDIO70_RASTREO_REAL
// STUDIO70_IDENTIDAD_RASTREO_WEB

(() => {
    const formulario = document.getElementById("tracking-form");
    const entrada = document.getElementById("tracking-code");
    const feedback = document.getElementById("tracking-feedback");
    const boton = formulario.querySelector('button[type="submit"]');

    let cancelarEscucha = null;
    let cancelarAuth = null;
    let versionConsulta = 0;
    let versionIdentidad = 0;
    let estadoActual = null;
    let claveIdentidad = null;

    const estados = Object.freeze({
        pendiente: "Solicitud recibida",
        asignado: "Mensajero asignado",
        recogido: "Paquete recogido",
        en_camino: "Tu env\u00edo est\u00e1 en camino",
        entregado: "Env\u00edo entregado correctamente",
        cancelado: "Env\u00edo cancelado"
    });

    const activos = new Set([
        "asignado",
        "recogido",
        "en_camino"
    ]);

    const vehiculos = Object.freeze({
        moto: "Motocicleta",
        carro: "Autom\u00f3vil",
        bicicleta: "Bicicleta",
        a_pie: "A pie"
    });

    const tarjeta = document.createElement("section");

    tarjeta.id = "tracking-messenger";
    tarjeta.hidden = true;

    tarjeta.style.cssText = [
        "margin-top:16px",
        "padding:16px",
        "border:1px solid #dce3e9",
        "border-radius:12px",
        "background:#f8fafc",
        "color:#17212b"
    ].join(";");

    tarjeta.setAttribute("aria-live", "polite");

    feedback.insertAdjacentElement("afterend", tarjeta);

    // STUDIO70_PROGRESO_VISUAL

    const progreso = document.createElement("section");

    progreso.id = "tracking-progress";
    progreso.hidden = true;

    tarjeta.insertAdjacentElement("afterend", progreso);

    const etapas = Object.freeze([
        { estado: "pendiente", texto: "Solicitud recibida" },
        { estado: "asignado", texto: "Mensajero asignado" },
        { estado: "recogido", texto: "Paquete recogido" },
        { estado: "en_camino", texto: "En camino" },
        { estado: "entregado", texto: "Entregado" }
    ]);

    function limpiarProgreso() {
        progreso.replaceChildren();
        progreso.hidden = true;

        feedback.classList.remove(
            "s70-estado-activo",
            "s70-estado-entregado",
            "s70-estado-cancelado"
        );
    }

    function mostrarProgreso(estado) {
        limpiarProgreso();

        if (estado === "cancelado") {
            feedback.classList.add("s70-estado-cancelado");
            return;
        }

        const indice = etapas.findIndex(
            etapa => etapa.estado === estado
        );

        if (indice < 0) return;

        feedback.classList.add(
            estado === "entregado"
                ? "s70-estado-entregado"
                : "s70-estado-activo"
        );

        const titulo = document.createElement("h3");

        titulo.textContent = "Progreso de tu env\u00edo";

        const lista = document.createElement("ol");

        lista.className = "s70-etapas";

        etapas.forEach((etapa, posicion) => {

            const fila = document.createElement("li");

            const completada =
                posicion < indice ||
                estado === "entregado";

            const actual =
                posicion === indice &&
                estado !== "entregado";

            fila.className = completada
                ? "s70-etapa completada"
                : actual
                    ? "s70-etapa actual"
                    : "s70-etapa pendiente";

            if (actual) {
                fila.setAttribute("aria-current", "step");
            }

            const indicador = document.createElement("span");

            indicador.className = "s70-indicador";
            indicador.setAttribute("aria-hidden", "true");

            indicador.textContent = completada
                ? "\u2713"
                : String(posicion + 1);

            const contenido = document.createElement("div");
            const nombre = document.createElement("strong");
            const detalle = document.createElement("small");

            nombre.textContent = etapa.texto;

            detalle.textContent = completada
                ? "Completado"
                : actual
                    ? "Estado actual"
                    : "Pendiente";

            contenido.append(nombre, detalle);
            fila.append(indicador, contenido);
            lista.appendChild(fila);
        });

        progreso.replaceChildren(titulo, lista);
        progreso.hidden = false;
    }


    function ocultarIdentidad() {
        versionIdentidad++;
        claveIdentidad = null;
        tarjeta.replaceChildren();
        tarjeta.hidden = true;
    }

    function detenerEscucha() {
        if (cancelarEscucha) {
            cancelarEscucha();
            cancelarEscucha = null;
        }

        if (cancelarAuth) {
            cancelarAuth();
            cancelarAuth = null;
        }

        estadoActual = null;
        ocultarIdentidad();
    }

    function mostrarMensaje(mensaje) {
        feedback.textContent = mensaje;

        if (!mensaje.startsWith("Estado actual: ")) {
            limpiarProgreso();
        }
    }

    function crearTexto(etiqueta, valor) {
        const elemento = document.createElement("p");

        elemento.style.margin = "5px 0";
        elemento.className = "s70-dato-mensajero";

        if (etiqueta === "Placa: ") {
            elemento.classList.add("s70-placa");
        }
        elemento.textContent = etiqueta + valor;

        return elemento;
    }

    function mostrarIdentidad(datos) {
        const titulo = document.createElement("h3");

        titulo.textContent = "Tu mensajero";
        titulo.style.margin = "0 0 12px";

        const contenido = document.createElement("div");

        contenido.style.cssText = [
            "display:flex",
            "align-items:center",
            "gap:14px",
            "flex-wrap:wrap"
        ].join(";");

        const foto = datos.fotoBase64;

        if (
            typeof foto === "string" &&
            foto.length > 0 &&
            foto.length <= 131072 &&
            /^[A-Za-z0-9+/]+={0,2}$/.test(foto)
        ) {
            const imagen = document.createElement("img");

            imagen.alt = "Fotograf\u00eda del mensajero";
            imagen.width = 80;
            imagen.height = 80;

            imagen.style.cssText = [
                "border-radius:50%",
                "object-fit:cover",
                "flex-shrink:0"
            ].join(";");

            imagen.addEventListener("error", () => {
                imagen.remove();
            }, { once: true });

            imagen.src = "data:image/jpeg;base64," + foto;

            contenido.appendChild(imagen);
        }

        const informacion = document.createElement("div");

        const nombre = document.createElement("strong");

        nombre.textContent = datos.nombre.trim().slice(0, 100);

        informacion.appendChild(nombre);

        if (
            typeof datos.tipoVehiculo === "string" &&
            Object.prototype.hasOwnProperty.call(
                vehiculos,
                datos.tipoVehiculo
            )
        ) {
            informacion.appendChild(
                crearTexto(
                    "Veh\u00edculo: ",
                    vehiculos[datos.tipoVehiculo]
                )
            );
        }

        if (
            typeof datos.placa === "string" &&
            /^[A-Z]{3}[0-9]{2}[A-Z0-9]$/.test(datos.placa)
        ) {
            informacion.appendChild(
                crearTexto("Placa: ", datos.placa)
            );
        }

        contenido.appendChild(informacion);

        tarjeta.replaceChildren(titulo, contenido);
        tarjeta.hidden = false;
    }

    async function consultarIdentidad(
        servicios,
        codigo,
        estado,
        version
    ) {
        if (!activos.has(estado)) {
            ocultarIdentidad();
            return;
        }

        const uid = servicios.auth.currentUser?.uid;

        if (!uid) {
            ocultarIdentidad();
            return;
        }

        const clave = codigo + ":" + estado + ":" + uid;

        if (claveIdentidad === clave) return;

        ocultarIdentidad();

        claveIdentidad = clave;

        const identidadActual = versionIdentidad;

        try {
            const respuesta = await servicios.llamarServicio(
                "consultarMensajeroDelEnvio",
                { servicioId: codigo }
            );

            if (
                version !== versionConsulta ||
                identidadActual !== versionIdentidad ||
                estadoActual !== estado ||
                servicios.auth.currentUser?.uid !== uid ||
                entrada.value.trim() !== codigo ||
                !activos.has(estadoActual)
            ) return;

            if (
                respuesta?.correcto !== true ||
                typeof respuesta.nombre !== "string" ||
                !respuesta.nombre.trim()
            ) {
                return;
            }

            mostrarIdentidad(respuesta);

        } catch {
            if (
                version === versionConsulta &&
                identidadActual === versionIdentidad
            ) {
                tarjeta.replaceChildren();
                tarjeta.hidden = true;
            }
        }
    }

    entrada.addEventListener("input", () => {
        versionConsulta++;
        detenerEscucha();
        boton.disabled = false;
        mostrarMensaje("");
    });

    formulario.addEventListener("submit", async (evento) => {
        evento.preventDefault();

        const version = ++versionConsulta;

        detenerEscucha();

        const codigo = entrada.value.trim();

        if (!/^[A-Za-z0-9]{20}$/.test(codigo)) {
            boton.disabled = false;

            mostrarMensaje(
                "Ingresa un c\u00f3digo de seguimiento v\u00e1lido."
            );

            return;
        }

        boton.disabled = true;

        mostrarMensaje("Consultando estado de tu env\u00edo...");

        try {
            const servicios = await import(
                "./firebase-servicios.js"
            );

            await servicios.verificarAppCheck();
            await servicios.auth.authStateReady();

            if (version !== versionConsulta) return;

            const {
                signInAnonymously,
                onAuthStateChanged
            } = await import(
                "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js"
            );

            if (version !== versionConsulta) return;

            if (!servicios.auth.currentUser) {
                await signInAnonymously(servicios.auth);
            }

            if (version !== versionConsulta) return;

            const uidConsulta = servicios.auth.currentUser?.uid;

            if (!uidConsulta) {
                throw new Error("Sesion no disponible");
            }

            const {
                doc,
                onSnapshot
            } = await import(
                "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js"
            );

            if (version !== versionConsulta) return;

            cancelarAuth = onAuthStateChanged(
                servicios.auth,
                usuario => {
                    if (version !== versionConsulta) return;

                    if (usuario?.uid !== uidConsulta) {
                        versionConsulta++;
                        detenerEscucha();
                        boton.disabled = false;

                        mostrarMensaje(
                            "La sesi\u00f3n cambi\u00f3. Consulta nuevamente."
                        );
                    }
                }
            );

            const referencia = doc(
                servicios.db,
                "rastreo",
                codigo
            );

            cancelarEscucha = onSnapshot(
                referencia,
                { includeMetadataChanges: true },

                documento => {
                    if (version !== versionConsulta) return;

                    if (
                        documento.metadata.fromCache ||
                        documento.metadata.hasPendingWrites
                    ) {
                        estadoActual = null;
                        ocultarIdentidad();

                        mostrarMensaje(
                            "Esperando confirmaci\u00f3n del servidor..."
                        );

                        return;
                    }

                    boton.disabled = false;

                    if (!documento.exists()) {
                        mostrarMensaje(
                            "No encontramos un env\u00edo con ese c\u00f3digo."
                        );

                        detenerEscucha();
                        return;
                    }

                    const estado = documento.data().estado;

                    if (
                        typeof estado !== "string" ||
                        !Object.prototype.hasOwnProperty.call(
                            estados,
                            estado
                        )
                    ) {
                        estadoActual = null;
                        ocultarIdentidad();

                        mostrarMensaje(
                            "Estado del env\u00edo no disponible."
                        );

                        return;
                    }

                    estadoActual = estado;
                    mostrarProgreso(estado);

                    mostrarMensaje(
                        "Estado actual: " + estados[estado]
                    );

                    if (
                        estado === "entregado" ||
                        estado === "cancelado"
                    ) {
                        detenerEscucha();
                        return;
                    }

                    if (activos.has(estado)) {
                        void consultarIdentidad(
                            servicios,
                            codigo,
                            estado,
                            version
                        );
                    } else {
                        ocultarIdentidad();
                    }
                },

                () => {
                    if (version !== versionConsulta) return;

                    detenerEscucha();
                    boton.disabled = false;

                    mostrarMensaje(
                        "No fue posible consultar el env\u00edo. Intenta nuevamente."
                    );
                }
            );

            boton.disabled = false;

        } catch {
            if (version !== versionConsulta) return;

            detenerEscucha();
            boton.disabled = false;

            mostrarMensaje(
                "No fue posible conectar con el servicio de rastreo."
            );
        }
    });

    window.addEventListener("pagehide", () => {
        versionConsulta++;
        detenerEscucha();
        boton.disabled = false;
    });
})();


// STUDIO70_COTIZADOR_REAL

(() => {
    const formulario = document.getElementById("quote-form");
    const calcular = document.getElementById("calculate-price");
    const feedback = document.getElementById("quote-feedback");
    const resultado = document.getElementById("quote-result");

    let conexion = null;
    let sesionPendiente = null;
    let cotizacion = null;
    let cotizando = false;
    let confirmando = false;
    let confirmado = false;
    let intentoPendiente = null;

    // STUDIO70_PROTECCION_CUENTAS
    document.addEventListener(
        "studio70:comprobar-cambio-cuenta",
        evento => {
            if (
                cotizando ||
                confirmando ||
                intentoPendiente !== null ||
                sesionPendiente
            ) {
                evento.preventDefault();
            }
        }
    );
    let propietarioCotizacion = null;
    let version = 0;
    let temporizadorVigencia = null;

    const campos = {};

    function generarToken() {
        return Array.from(
            crypto.getRandomValues(new Uint8Array(16)),
            numero => numero.toString(16).padStart(2, "0")
        ).join("");
    }

    function mensajeError(error) {
        const codigo = String(error?.code || "error");

        const mensajes = {
            "functions/resource-exhausted":
                "Limite de consultas alcanzado. Intenta mas tarde.",
            "functions/invalid-argument":
                "Verifica las direcciones seleccionadas.",
            "functions/failed-precondition":
                "No fue posible validar esta ruta.",
            "functions/unauthenticated":
                "No fue posible verificar tu sesion.",
            "functions/permission-denied":
                "No fue posible autorizar la consulta.",
            "functions/unavailable":
                "Servicio temporalmente no disponible."
        };

        return (mensajes[codigo] ||
            "No fue posible completar la consulta.") +
            " (" + codigo + ")";
    }

    async function obtenerConexion() {
        if (!conexion) {
            conexion = import("./firebase-servicios.js")
                .catch(error => {
                    conexion = null;
                    throw error;
                });
        }

        return conexion;
    }

    async function obtenerSesion() {
        if (!sesionPendiente) {
            sesionPendiente = (async () => {
                const servicios = await obtenerConexion();

                await servicios.verificarAppCheck();
                await servicios.auth.authStateReady();

                if (!servicios.auth.currentUser) {
                    const { signInAnonymously } = await import(
                        "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js"
                    );

                    await signInAnonymously(servicios.auth);
                }

                return servicios;
            })();
        }

        try {
            return await sesionPendiente;
        } finally {
            sesionPendiente = null;
        }
    }

    function actualizarBoton() {
        calcular.disabled =
            cotizando || confirmando || confirmado || intentoPendiente !== null ||
            !campos.origin?.ubicacion ||
            !campos.destination?.ubicacion;
    }

    function invalidarCotizacion() {
        if (confirmando || intentoPendiente) return;

        propietarioCotizacion = null;
        reiniciarMetodoPago();

        document.getElementById("order-details").hidden = true;
        document.getElementById("continue-order").disabled = true;
        document.getElementById("order-consent").checked = false;
        document.getElementById("order-acepta-terminos").checked = false;
        document.getElementById("order-acepta-privacidad").checked = false;
        version++;
        cotizacion = null;
        resultado.hidden = true;
        clearTimeout(temporizadorVigencia);
        actualizarBoton();
    }

    function cerrarSugerencias(campo) {
        campo.lista.replaceChildren();
        campo.lista.hidden = true;
    }

    function prepararCampo(id) {
        const campo = {
            input: document.getElementById(id),
            lista: document.getElementById(id + "-results"),
            estado: document.getElementById(id + "-status"),
            ubicacion: null,
            token: null,
            secuencia: 0,
            timer: null
        };

        campos[id] = campo;

        campo.input.addEventListener("input", () => {
            clearTimeout(campo.timer);

            campo.secuencia++;
            campo.ubicacion = null;

            invalidarCotizacion();
            cerrarSugerencias(campo);

            feedback.textContent = "";
            campo.estado.textContent = "";

            const texto = campo.input.value.trim();

            if (texto.length < 3) {
                campo.token = null;
                return;
            }

            const secuencia = campo.secuencia;

            campo.timer = setTimeout(() => {
                buscar(campo, texto, secuencia);
            }, 650);
        });

        campo.input.addEventListener("keydown", evento => {
            if (evento.key === "Escape") {
                clearTimeout(campo.timer);
                campo.secuencia++;
                cerrarSugerencias(campo);
                campo.estado.textContent = "";
            }
        });
    }

    async function buscar(campo, texto, secuencia) {
        if (secuencia !== campo.secuencia) return;

        campo.estado.textContent = "Buscando direcciones...";

        try {
            const servicios = await obtenerSesion();

            if (secuencia !== campo.secuencia) return;

            campo.token ||= generarToken();

            const token = campo.token;

            const respuesta = await servicios.llamarServicio(
                "buscarDirecciones",
                {
                    texto,
                    sessionToken: token
                }
            );

            if (secuencia !== campo.secuencia) return;

            cerrarSugerencias(campo);

            if (!Array.isArray(respuesta?.sugerencias)) {
                throw new Error("Respuesta de direcciones invalida");
            }

            for (const item of respuesta.sugerencias.slice(0, 8)) {
                if (
                    typeof item.placeId !== "string" ||
                    typeof item.descripcion !== "string"
                ) continue;

                const boton = document.createElement("button");

                boton.type = "button";
                boton.className = "address-option";
                boton.textContent = item.descripcion;

                boton.addEventListener("click", () => {
                    seleccionar(campo, item, token);
                });

                campo.lista.appendChild(boton);
            }

            campo.lista.hidden =
                campo.lista.childElementCount === 0;

            campo.estado.textContent = campo.lista.hidden ?
                "No encontramos direcciones." :
                "Selecciona una de las direcciones.";

        } catch (error) {
            if (secuencia !== campo.secuencia) return;

            cerrarSugerencias(campo);
            campo.estado.textContent = mensajeError(error);
        }
    }

    async function seleccionar(campo, item, token) {
        clearTimeout(campo.timer);

        const secuencia = ++campo.secuencia;

        campo.ubicacion = null;
        campo.token = null;

        invalidarCotizacion();
        cerrarSugerencias(campo);

        campo.input.value = item.descripcion;
        campo.estado.textContent = "Validando direccion...";

        try {
            const servicios = await obtenerSesion();

            const ubicacion = await servicios.llamarServicio(
                "obtenerUbicacion",
                {
                    placeId: item.placeId,
                    sessionToken: token
                }
            );

            if (secuencia !== campo.secuencia) return;

            if (
                typeof ubicacion?.direccion !== "string" ||
                !ubicacion.direccion.trim() ||
                typeof ubicacion.placeId !== "string" ||
                !ubicacion.placeId.trim() ||
                !Number.isFinite(ubicacion.latitud) ||
                !Number.isFinite(ubicacion.longitud) ||
                Math.abs(ubicacion.latitud) > 90 ||
                Math.abs(ubicacion.longitud) > 180
            ) {
                throw new Error("Ubicacion invalida");
            }

            campo.ubicacion = ubicacion;
            campo.input.value = ubicacion.direccion;

            campo.estado.textContent =
                "Direccion seleccionada correctamente.";

            actualizarBoton();

        } catch (error) {
            if (secuencia !== campo.secuencia) return;

            campo.ubicacion = null;
            campo.estado.textContent = mensajeError(error);
            actualizarBoton();
        }
    }

    prepararCampo("origin");
    prepararCampo("destination");

    formulario.addEventListener("submit", async evento => {
        evento.preventDefault();

        if (cotizando || confirmando || confirmado || intentoPendiente) return;

        const origen = campos.origin.ubicacion;
        const destino = campos.destination.ubicacion;

        if (!origen || !destino) {
            feedback.textContent =
                "Selecciona ambas direcciones.";
            return;
        }

        if (origen.placeId === destino.placeId) {
            feedback.textContent =
                "Selecciona direcciones diferentes.";
            return;
        }

        invalidarCotizacion();

        const versionActual = version;

        cotizando = true;
        // STUDIO70_META_INICIO_COTIZACION
        window.studio70MetaSeguro?.("IniciarCotizacion");

        actualizarBoton();

        calcular.textContent = "Calculando...";
        feedback.textContent = "Consultando la ruta real...";

        try {
            const servicios = await obtenerSesion();

            const respuesta = await servicios.llamarServicio(
                "cotizarServicio",
                {
                    origen: {
                        placeId: origen.placeId
                    },
                    destino: {
                        placeId: destino.placeId
                    }
                }
            );

            if (versionActual !== version) return;

            if (
                respuesta?.exitoso !== true ||
                !/^[A-Za-z0-9]{20}$/.test(
                    respuesta.cotizacionId || ""
                ) ||
                !Number.isInteger(respuesta.precioTotal) ||
                respuesta.precioTotal < 6000 ||
                !Number.isFinite(respuesta.distanciaKm) ||
                respuesta.distanciaKm <= 0 ||
                !Number.isFinite(respuesta.fechaVencimiento) ||
                respuesta.fechaVencimiento <= Date.now() ||
                respuesta.moneda !== "COP"
            ) {
                throw new Error("Cotizacion invalida");
            }

            cotizacion = respuesta;
            // STUDIO70_META_COTIZACION_COMPLETADA
            window.studio70MetaSeguro?.(
                "CotizacionCompletada",
                respuesta.precioTotal
            );

            propietarioCotizacion = servicios.auth.currentUser?.uid;

            document.getElementById("continue-order").disabled = false;

            const moneda = new Intl.NumberFormat("es-CO", {
                style: "currency",
                currency: "COP",
                maximumFractionDigits: 0
            });

            document.getElementById("quote-price")
                .textContent =
                    moneda.format(respuesta.precioTotal) + " COP";

            document.getElementById("quote-distance")
                .textContent =
                    respuesta.distanciaKm.toLocaleString(
                        "es-CO",
                        { maximumFractionDigits: 2 }
                    ) + " km";

            const duracion = String(respuesta.duracion || "");
            const segundos = /^\d+(?:\.\d+)?s$/.test(duracion) ?
                Number(duracion.slice(0, -1)) : NaN;

            document.getElementById("quote-duration")
                .textContent = Number.isFinite(segundos) ?
                    Math.ceil(segundos / 60) + " min" :
                    "No disponible";

            document.getElementById("quote-expiration")
                .textContent = "Cotizacion valida hasta las " +
                    new Date(respuesta.fechaVencimiento)
                        .toLocaleTimeString("es-CO", {
                            hour: "2-digit",
                            minute: "2-digit"
                        });

            resultado.hidden = false;

            feedback.textContent =
                "Cotizacion calculada correctamente.";

            temporizadorVigencia = setTimeout(() => {
                if (versionActual !== version) return;

                invalidarCotizacion();

                feedback.textContent =
                    "La cotizacion vencio. Calcula nuevamente.";
            }, respuesta.fechaVencimiento - Date.now());

        } catch (error) {
            if (versionActual !== version) return;

            cotizacion = null;
            resultado.hidden = true;
            feedback.textContent = mensajeError(error);

        } finally {
            cotizando = false;
            calcular.textContent = "Calcular precio";
            actualizarBoton();
        }
    });


    // STUDIO70_CONFIRMACION_REAL

    const continuar = document.getElementById("continue-order");
    const detalles = document.getElementById("order-details");
    const confirmar = document.getElementById("confirm-order");
    const exito = document.getElementById("order-success");
    const estadoPedido = document.getElementById("order-feedback");

    const nombre = document.getElementById("order-name");
    const telefono = document.getElementById("order-phone");
    const descripcion = document.getElementById("order-description");
    const consentimiento = document.getElementById("order-consent");

    // STUDIO70_CONSENTIMIENTOS_LEGALES
    const terminosPedido =
        document.getElementById("order-acepta-terminos");

    const privacidadPedido =
        document.getElementById("order-acepta-privacidad");


    // STUDIO70_SELECTOR_PAGO_WEB_V1

    let secuenciaPago = 0;
    let contextoPago = null;
    let pagoBloqueado = false;

    const panelPago = document.createElement("fieldset");

    panelPago.id = "s70-metodo-pago";
    panelPago.style.cssText =
        "margin:16px 0;padding:16px;border:1px solid #555;" +
        "border-radius:12px;background:#1c1c1c;color:#fff;";

    const tituloPago = document.createElement("legend");

    tituloPago.textContent = "Metodo de pago";
    tituloPago.style.cssText =
        "font-weight:bold;color:#ffd400;padding:0 8px;";

    function crearOpcionPago(valor, titulo) {
        const etiqueta = document.createElement("label");

        etiqueta.style.cssText =
            "display:flex;align-items:center;gap:10px;" +
            "padding:12px;margin:8px 0;border:1px solid #555;" +
            "border-radius:8px;cursor:pointer;";

        const entrada = document.createElement("input");

        entrada.type = "radio";
        entrada.name = "s70-metodo-pago";
        entrada.value = valor;
        entrada.style.cssText =
            "width:18px;height:18px;accent-color:#ffd400;";

        const texto = document.createElement("span");
        texto.textContent = titulo;

        etiqueta.append(entrada, texto);
        panelPago.append(etiqueta);

        return entrada;
    }

    panelPago.append(tituloPago);

    const pagoEfectivo = crearOpcionPago(
        "efectivo",
        "Efectivo - paga al mensajero"
    );

    const pagoBilletera = crearOpcionPago(
        "billetera",
        "Mi billetera Studio 70"
    );

    pagoEfectivo.checked = true;
    pagoBilletera.disabled = true;

    const informacionPago = document.createElement("p");

    informacionPago.style.cssText =
        "font-size:13px;line-height:1.5;color:#ddd;margin:10px 0;";

    informacionPago.setAttribute("aria-live", "polite");

    informacionPago.textContent =
        "El efectivo esta disponible para tu envio.";

    const enlaceBilletera = document.createElement("a");

    enlaceBilletera.href = "./billetera.html";
    enlaceBilletera.target = "_blank";
    enlaceBilletera.rel = "noopener noreferrer";
    enlaceBilletera.textContent = "Consultar mi billetera";
    enlaceBilletera.style.cssText =
        "color:#ffd400;font-size:13px;";
    enlaceBilletera.hidden = true;

    panelPago.append(informacionPago, enlaceBilletera);

    confirmar.before(panelPago);

    function monedaPago(valor) {
        return new Intl.NumberFormat("es-CO", {
            style: "currency",
            currency: "COP",
            maximumFractionDigits: 0
        }).format(valor);
    }

    function contextoPagoVigente(contexto) {
        return (
            contexto &&
            contextoPago === contexto &&
            contexto.secuencia === secuenciaPago &&
            cotizacion &&
            cotizacion.cotizacionId === contexto.cotizacionId &&
            propietarioCotizacion === contexto.uid &&
            contexto.servicios.auth.currentUser?.uid === contexto.uid &&
            cotizacion.fechaVencimiento > Date.now()
        );
    }

    function bloquearMetodoPago(bloquear) {
        pagoBloqueado = bloquear;

        pagoEfectivo.disabled = bloquear;

        pagoBilletera.disabled =
            bloquear ||
            !contextoPagoVigente(contextoPago) ||
            contextoPago?.habilitado !== true;
    }

    function reiniciarMetodoPago() {
        secuenciaPago++;
        contextoPago = null;

        pagoEfectivo.checked = true;
        pagoBilletera.checked = false;
        pagoBilletera.disabled = true;
        enlaceBilletera.hidden = true;

        informacionPago.textContent =
            "El efectivo esta disponible para tu envio.";
    }

    async function consultarMetodoPago() {
        if (intentoPendiente || confirmando || confirmado) {
            return;
        }

        reiniciarMetodoPago();

        if (
            !cotizacion ||
            location.origin !== "http://127.0.0.1:15004"
        ) {
            return;
        }

        const secuencia = secuenciaPago;
        const cotizacionId = cotizacion.cotizacionId;
        const uidPago = propietarioCotizacion;
        const precio = cotizacion.precioTotal;

        informacionPago.textContent =
            "Consultando disponibilidad de tu billetera...";

        try {
            const servicios = await obtenerConexion();

            await servicios.auth.authStateReady();

            const usuario = servicios.auth.currentUser;

            if (
                secuencia !== secuenciaPago ||
                !cotizacion ||
                cotizacion.cotizacionId !== cotizacionId ||
                propietarioCotizacion !== uidPago ||
                intentoPendiente ||
                confirmando ||
                confirmado
            ) {
                return;
            }

            if (
                !usuario ||
                usuario.uid !== uidPago ||
                usuario.isAnonymous
            ) {
                informacionPago.textContent =
                    "Inicia sesion con tu cuenta de cliente " +
                    "para utilizar la billetera.";
                return;
            }

            await usuario.reload();
            await usuario.getIdToken(true);

            if (
                secuencia !== secuenciaPago ||
                servicios.auth.currentUser?.uid !== uidPago ||
                intentoPendiente ||
                confirmando ||
                confirmado
            ) {
                return;
            }

            if (!usuario.emailVerified) {
                informacionPago.textContent =
                    "Verifica tu correo para pagar con billetera.";
                return;
            }

            const respuesta = await servicios.llamarServicio(
                "consultarBilleteraCliente",
                {}
            );

            if (
                secuencia !== secuenciaPago ||
                !cotizacion ||
                cotizacion.cotizacionId !== cotizacionId ||
                propietarioCotizacion !== uidPago ||
                servicios.auth.currentUser?.uid !== uidPago ||
                intentoPendiente ||
                confirmando ||
                confirmado
            ) {
                return;
            }

            const b = respuesta.billetera;

            if (
                respuesta.exitoso !== true ||
                !b ||
                !Number.isSafeInteger(b.saldoDisponible) ||
                !Number.isSafeInteger(b.saldoPromocional) ||
                !Number.isSafeInteger(b.saldoRecargas) ||
                b.saldoDisponible < 0 ||
                b.saldoPromocional < 0 ||
                b.saldoRecargas < 0 ||
                b.saldoDisponible !==
                    b.saldoPromocional + b.saldoRecargas
            ) {
                throw new Error("Saldo no disponible.");
            }

            contextoPago = {
                secuencia,
                cotizacionId,
                uid: uidPago,
                servicios,
                habilitado:
                    respuesta.existe === true &&
                    b.saldoDisponible >= precio
            };

            enlaceBilletera.hidden = false;

            informacionPago.textContent =
                "Saldo disponible: " +
                monedaPago(b.saldoDisponible) +
                ". Recargado: " +
                monedaPago(b.saldoRecargas) +
                ". Promocional: " +
                monedaPago(b.saldoPromocional) +
                ". El servidor verificara el bono aplicable " +
                "y la disponibilidad del pago al confirmar.";

            if (!contextoPago.habilitado) {
                informacionPago.textContent +=
                    " Activa o recarga tu billetera para continuar.";
            }

            bloquearMetodoPago(pagoBloqueado);

        } catch (error) {
            if (
                secuencia === secuenciaPago &&
                !intentoPendiente &&
                !confirmando &&
                !confirmado
            ) {
                contextoPago = null;
                pagoBilletera.disabled = true;
                pagoEfectivo.checked = true;

                informacionPago.textContent =
                    "Billetera no disponible. " +
                    "Puedes continuar pagando en efectivo.";
            }
        }
    }

    // FIN STUDIO70_SELECTOR_PAGO_WEB_V1

    function bloquearEdicion(bloquear) {
        bloquearMetodoPago(bloquear);
        campos.origin.input.disabled = bloquear;
        campos.destination.input.disabled = bloquear;
        nombre.disabled = bloquear;
        telefono.disabled = bloquear;
        descripcion.disabled = bloquear;
        consentimiento.disabled = bloquear;
        terminosPedido.disabled = bloquear;
        privacidadPedido.disabled = bloquear;
        continuar.disabled = bloquear;
        actualizarBoton();
    }

    continuar.addEventListener("click", () => {
        if (
            confirmando ||
            confirmado ||
            !cotizacion ||
            cotizacion.fechaVencimiento <= Date.now()
        ) {
            feedback.textContent =
                "Debes obtener una cotizacion vigente.";
            return;
        }

        // STUDIO70_META_CHECKOUT
        if (detalles.hidden) {
            window.studio70MetaSeguro?.(
                "InitiateCheckout",
                cotizacion.precioTotal
            );
        }
        detalles.hidden = false;
        estadoPedido.textContent = "";
        nombre.focus();

        if (!intentoPendiente) {
            void consultarMetodoPago();
        }
    });

    confirmar.addEventListener("click", async () => {
        if (confirmando || confirmado) return;

        if (!intentoPendiente) {
            if (
                !cotizacion ||
                cotizacion.fechaVencimiento <= Date.now()
            ) {
                estadoPedido.textContent =
                    "La cotizacion vencio. Calcula nuevamente.";
                return;
            }

            const datos = {
                cotizacionId: cotizacion.cotizacionId,
                nombre: nombre.value.trim(),
                telefono: telefono.value.trim(),
                descripcion: descripcion.value.trim()
            };

            if (
                !datos.nombre ||
                datos.nombre.length > 100 ||
                !/^[+0-9 ()-]{7,30}$/.test(datos.telefono) ||
                datos.telefono.replace(/\D/g, "").length < 7 ||
                !datos.descripcion ||
                datos.descripcion.length > 500
            ) {
                estadoPedido.textContent =
                    "Completa correctamente los datos de contacto y del paquete.";
                return;
            }

            if (!consentimiento.checked) {
                estadoPedido.textContent =
                    "Confirma los datos y el valor del envio.";
                return;
            }

            if (!terminosPedido.checked || !privacidadPedido.checked) {
                estadoPedido.textContent =
                    "Debes aceptar los t\u00e9rminos y autorizar el tratamiento de datos.";
                return;
            }

            // STUDIO70_ENVIO_CONSENTIMIENTO_V1
            datos.consentimientoLegal = Object.freeze({
                terminosAceptados: true,
                privacidadAceptada: true,
                versionTerminos: "1.0",
                versionPrivacidad: "1.0"
            });

            if (pagoBilletera.checked) {
                if (
                    !contextoPagoVigente(contextoPago) ||
                    contextoPago.habilitado !== true
                ) {
                    estadoPedido.textContent =
                        "Consulta nuevamente la disponibilidad de tu billetera.";
                    return;
                }

                datos.metodoPago = "billetera";
            } else {
                datos.metodoPago = "efectivo";
            }

            intentoPendiente = {
                datos: Object.freeze(datos),
                uid: propietarioCotizacion,
                precio: cotizacion.precioTotal
            };
        }

        confirmando = true;
        confirmar.disabled = true;

        clearTimeout(temporizadorVigencia);

        for (const campo of Object.values(campos)) {
            clearTimeout(campo.timer);
            campo.secuencia++;
            cerrarSugerencias(campo);
        }

        bloquearEdicion(true);

        confirmar.textContent = "Confirmando pedido...";
        estadoPedido.textContent =
            "Registrando tu solicitud. No cierres esta pagina.";

        try {
            const servicios = await obtenerConexion();

            await servicios.auth.authStateReady();

            if (
                !servicios.auth.currentUser ||
                servicios.auth.currentUser.uid !== intentoPendiente.uid
            ) {
                throw Object.assign(new Error("Sesion original no disponible"), {code: "studio70/sesion-original"});
            }

            /* STUDIO70_DIAGNOSTICO_CONFIRMACION_V1 */
            let respuesta;

            try {
                await servicios.verificarAppCheck();
            } catch (error) {
                throw Object.assign(
                    new Error("App Check no disponible"),
                    {code: "studio70/app-check"}
                );
            }

            if (
                !servicios.auth.currentUser ||
                servicios.auth.currentUser.uid !== intentoPendiente.uid
            ) {
                throw Object.assign(
                    new Error("Sesion original no disponible"),
                    {code: "studio70/sesion-original"}
                );
            }

            try {
                respuesta = await servicios.llamarServicio(
                    "confirmarServicio",
                    intentoPendiente.datos
                );
            } catch (error) {
                if (typeof error?.code === "string") {
                    throw error;
                }

                throw Object.assign(
                    new Error("Comunicacion no verificada"),
                    {code: "studio70/comunicacion"}
                );
            }

            if (
                respuesta?.exitoso !== true ||
                !/^[A-Za-z0-9]{20}$/.test(
                    respuesta.codigoRastreo || ""
                ) ||
                respuesta.precioTotal !== intentoPendiente.precio
            ) {
                throw Object.assign(new Error("Confirmacion incompleta"), {code: "studio70/respuesta-confirmacion"});
            }

            confirmado = true;
            // STUDIO70_META_PEDIDO_CONFIRMADO
            if (respuesta.pedidoExistente === false) {
                window.studio70MetaSeguro?.(
                    "Lead",
                    respuesta.precioTotal
                );
            }


            const moneda = new Intl.NumberFormat("es-CO", {
                style: "currency",
                currency: "COP",
                maximumFractionDigits: 0
            });

            document.getElementById("order-final-price")
                .textContent =
                    moneda.format(respuesta.precioTotal) + " COP";

            document.getElementById("order-tracking-code")
                .textContent = respuesta.codigoRastreo;

            intentoPendiente = null;
            cotizacion = null;

            resultado.hidden = true;
            detalles.hidden = true;
            exito.hidden = false;

            feedback.textContent = "Pedido registrado correctamente.";

            exito.scrollIntoView({
                behavior: "smooth",
                block: "center"
            });

        } catch (error) {
            const codigo = String(error?.code || "error");

            const rechazosDefinitivos = new Set([
                "functions/invalid-argument",
                "functions/failed-precondition",
                "functions/not-found",
                "functions/permission-denied",
                "functions/unauthenticated"
            ]);

            if (rechazosDefinitivos.has(codigo)) {
                intentoPendiente = null;
                confirmando = false;
                bloquearEdicion(false);
                invalidarCotizacion();

                feedback.textContent =
                    "No se pudo confirmar. Revisa los datos y cotiza nuevamente. (" +
                    codigo + ")";
            } else {
                estadoPedido.textContent =
                    "No pudimos verificar el resultado. " +
                    "Reintenta esta misma solicitud sin crear otro pedido. (" +
                    codigo + ")";

                confirmar.textContent =
                    "Verificar o reintentar pedido";
            }
        } finally {
            confirmando = false;
            confirmar.disabled = confirmado;

            if (!intentoPendiente) {
                confirmar.textContent = "Confirmar pedido";
            }

            actualizarBoton();
        }
    });

    document.getElementById("copy-tracking-code")
        .addEventListener("click", async () => {
            const codigo = document
                .getElementById("order-tracking-code")
                .textContent;

            const mensaje = document
                .getElementById("order-copy-feedback");

            try {
                await navigator.clipboard.writeText(codigo);
                mensaje.textContent = "Codigo copiado.";
            } catch {
                mensaje.textContent =
                    "Selecciona y copia manualmente el codigo.";
            }
        });

    document.getElementById("new-order")
        .addEventListener("click", () => {
            if (!confirmado || confirmando) return;

            confirmado = false;
            intentoPendiente = null;

            exito.hidden = true;
            detalles.hidden = true;

            formulario.reset();

            for (const campo of Object.values(campos)) {
                campo.secuencia++;
                campo.ubicacion = null;
                campo.token = null;
                campo.estado.textContent = "";
                cerrarSugerencias(campo);
            }

            bloquearEdicion(false);
            invalidarCotizacion();

            estadoPedido.textContent = "";
            feedback.textContent = "";

            document.getElementById("order-tracking-code")
                .textContent = "";

            document.getElementById("order-copy-feedback")
                .textContent = "";

            campos.origin.input.focus();
        });

    actualizarBoton();
})();

// STUDIO70_AUTH_CLIENTES_WEB
(() => {
    "use strict";

    const $ = id => document.getElementById(id);

    const dialogo = $("s70-cuenta-dialogo");
    const formulario = $("s70-cuenta-formulario");
    const correo = $("s70-correo");
    const clave = $("s70-clave");
    const nombre = $("s70-nombre");
    const telefono = $("s70-telefono");
    const datos = $("s70-cuenta-datos");
    const enviar = $("s70-cuenta-enviar");
    const verificar = $("s70-verificar");
    const reenviar = $("s70-reenviar");
    const recuperar = $("s70-recuperar");
    const salir = $("s70-salir");
    const cerrar = $("s70-cuenta-cerrar");

    let modo = "login";
    let ocupado = false;
    let contexto;
    let ultimoEnvio = 0;

    // STUDIO70_SESION_PERSISTENTE_WEB

    let observadorCuenta = null;
    let revisionCuenta = 0;

    const botonLogin = $("s70-login");
    const botonRegistro = $("s70-registro");

    const etiquetaClave =
        formulario.querySelector('label[for="s70-clave"]');

    const controlMostrar = $("s70-mostrar-clave");

    const etiquetaMostrar =
        controlMostrar.closest("label");

    const saludoCuenta = document.createElement("p");

    saludoCuenta.hidden = true;
    saludoCuenta.style.fontWeight = "bold";

    $("s70-cuenta-titulo").after(saludoCuenta);

    function mostrarCredenciales(visible) {
        clave.value = "";
        clave.type = "password";

        controlMostrar.checked = false;

        clave.hidden = !visible;
        clave.required = visible;
        clave.disabled = !visible;

        if (etiquetaClave) {
            etiquetaClave.hidden = !visible;
        }

        if (etiquetaMostrar) {
            etiquetaMostrar.hidden = !visible;
            etiquetaMostrar.style.display =
                visible ? "flex" : "none";
        }
    }

    function actualizarBotonesCuenta(activa) {
        botonLogin.textContent = activa
            ? "Mi cuenta"
            : "Iniciar sesi\u00f3n";

        botonRegistro.hidden = activa;

        botonRegistro.style.display =
            activa ? "none" : "";
    }

    function limpiarVistaCuenta() {
        accesosCliente.hidden = true;
        detenerHistorial();

        saludoCuenta.textContent = "";
        saludoCuenta.hidden = true;

        formulario.reset();

        correo.value = "";
        correo.readOnly = false;

        mostrarCredenciales(true);
        mostrarRegistro(false);
        mostrarVerificacion(false);

        enviar.hidden = false;
        enviar.textContent = "Iniciar sesi\u00f3n";

        recuperar.hidden = false;
        salir.hidden = true;

        modo = "login";

        $("s70-cuenta-titulo").textContent =
            "Iniciar sesi\u00f3n";
    }

    async function perfilSesionActual(c) {
        const auth = c.servicios.auth;
        const usuario = auth.currentUser;

        if (!usuario ||
            usuario.isAnonymous ||
            !usuario.emailVerified) {

            return null;
        }

        const uid = usuario.uid;

        const token = await usuario.getIdTokenResult(true);

        comprobar(auth, uid);

        if (
            token.claims.email_verified !== true ||
            token.signInProvider !== "password"
        ) {
            return null;
        }

        const rol = await identificarCuentaOperativa(c, uid);

        comprobar(auth, uid);

        if (rol) return null;

        const perfil = await consultarPerfil(c, uid);

        comprobar(auth, uid);

        return perfil
            ? { uid, perfil }
            : null;
    }

    /* STUDIO70_PANEL_COMERCIAL_V1 */

    const accesosCliente = document.createElement("nav");
    accesosCliente.id = "s70-panel-accesos";
    accesosCliente.hidden = true;
    accesosCliente.setAttribute("aria-label", "Panel del cliente");

    function crearAccesoCliente(titulo, descripcion, accion) {
        const boton = document.createElement("button");
        boton.type = "button";
        boton.className = "s70-panel-acceso";

        const encabezado = document.createElement("strong");
        encabezado.textContent = titulo;

        const detalle = document.createElement("span");
        detalle.textContent = descripcion;

        boton.append(encabezado, detalle);
        boton.addEventListener("click", accion);
        return boton;
    }

    function navegarPanelCliente(destino) {
        const elemento = document.getElementById(destino);
        if (!elemento) return;

        if (dialogo.open) {
            dialogo.close();
        }

        elemento.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    accesosCliente.append(
        crearAccesoCliente(
            "Solicitar mensajero",
            "Cotiza y solicita un nuevo servicio",
            () => navegarPanelCliente("quote-form")
        ),
        crearAccesoCliente(
            "Mis env\u00edos",
            "Consulta tus servicios e historial",
            () => {
                const historial = document.getElementById("s70-historial");
                if (historial && !historial.hidden) {
                    historial.scrollIntoView({
                        behavior: "smooth",
                        block: "start"
                    });
                }
            }
        ),
        crearAccesoCliente(
            "Rastrear env\u00edo",
            "Consulta el estado de tu pedido",
            () => navegarPanelCliente("tracking-form")
        )
    );

    /* STUDIO70_BILLETERA_PANEL_DIRECTO_V1 */

    const accesoBilleteraCliente = crearAccesoCliente(
        "Mi billetera",
        "Consulta tu saldo, bono y recargas",
        () => {
            window.location.assign("./billetera.html");
        }
    );

    accesoBilleteraCliente.id = "s70-acceso-billetera";

    accesosCliente.append(accesoBilleteraCliente);

    saludoCuenta.after(accesosCliente);

    async function presentarCuenta(c, uid, perfil) {
        const usuario = comprobar(c.servicios.auth, uid);

        formulario.reset();

        mostrarRegistro(false);
        mostrarVerificacion(false);
        mostrarCredenciales(false);

        correo.value = usuario.email || "";
        correo.readOnly = true;

        enviar.hidden = true;
        recuperar.hidden = true;
        salir.hidden = false;

        $("s70-cuenta-titulo").textContent = "Mi cuenta";

        const nombreCliente =
            typeof perfil.nombre === "string"
                ? perfil.nombre.trim()
                : "";

        saludoCuenta.textContent = nombreCliente
            ? "Hola, " + nombreCliente
            : "Bienvenido a STUDIO 70";

        saludoCuenta.hidden = false;
        accesosCliente.hidden = false;

        actualizarBotonesCuenta(true);

        mensaje("Sesi\u00f3n de cliente confirmada.");

        await iniciarHistorial(c, uid);
    }

    async function abrirCuentaPersistente(tipo) {
        if (ocupado) return;

        abrir(tipo);

        if (!dialogo.open) return;

        await ejecutar(async () => {
            const c = await conectar();

            const usuarioActual = c.servicios.auth.currentUser;

            if (usuarioActual && !usuarioActual.isAnonymous) {
                salir.hidden = false;

                const rol = await identificarCuentaOperativa(
                    c, usuarioActual.uid
                );

                comprobar(
                    c.servicios.auth, usuarioActual.uid
                );

                if (rol) {
                    mostrarCuentaOperativa(rol, usuarioActual);
                    return;
                }
            }

            let sesion;

            try {
                sesion = await perfilSesionActual(c);
            } catch (error) {
                if (error.code !== "permission-denied") {
                    throw error;
                }
            }

            if (sesion) {
                await presentarCuenta(
                    c,
                    sesion.uid,
                    sesion.perfil
                );

                return;
            }

            actualizarBotonesCuenta(false);

            const usuario = c.servicios.auth.currentUser;

            if (usuario && !usuario.isAnonymous) {

                salir.hidden = false;

                if (!usuario.emailVerified) {

                    correo.value = usuario.email || "";
                    correo.readOnly = true;

                    mostrarVerificacion(true);
                    mostrarCredenciales(false);

                    enviar.hidden = true;

                    mensaje(
                        "Verifica tu correo para continuar."
                    );

                    return;
                }
            }

            mensaje("");
        });
    }

    async function observarCuentaPersistente() {
        try {
            const c = await conectar();

            if (observadorCuenta) observadorCuenta();

            observadorCuenta = c.sdk.onAuthStateChanged(
                c.servicios.auth,

                async usuario => {
                    const revision = ++revisionCuenta;

                    actualizarBotonesCuenta(false);

                    if (
                        uidHistorial &&
                        usuario?.uid !== uidHistorial
                    ) {
                        limpiarVistaCuenta();

                        mensaje(
                            "La sesi\u00f3n ha cambiado."
                        );
                    }

                    if (!usuario || usuario.isAnonymous) {
                        return;
                    }

                    try {
                        const sesion =
                            await perfilSesionActual(c);

                        if (
                            revision !== revisionCuenta ||
                            c.servicios.auth.currentUser?.uid
                                !== usuario.uid
                        ) {
                            return;
                        }

                        actualizarBotonesCuenta(
                            Boolean(sesion)
                        );

                    } catch (_) {

                        if (revision === revisionCuenta) {
                            actualizarBotonesCuenta(false);
                        }
                    }
                }
            );

        } catch (_) {
            actualizarBotonesCuenta(false);
        }
    }

    // STUDIO70_HISTORIAL_PRIVADO_WEB

    let generacionHistorial = 0;
    let cancelarPerfil = null;
    let cancelarServicios = null;
    let cancelarSesion = null;
    let uidHistorial = null;
    let perfilAutorizado = false;

    const panel = document.createElement("section");

    panel.hidden = true;
    panel.id = "s70-historial";
    panel.style.marginTop = "20px";
    panel.style.textAlign = "left";

    const tituloHistorial = document.createElement("h3");
    tituloHistorial.textContent = "Mis env\u00edos";

    const estadoHistorial = document.createElement("p");
    estadoHistorial.setAttribute("role", "status");

    const listaHistorial = document.createElement("div");

    panel.append(
        tituloHistorial,
        estadoHistorial,
        listaHistorial
    );

    formulario.append(panel);

    function limpiarServicios() {
        listaHistorial.replaceChildren();
    }

    function detenerHistorial() {
        generacionHistorial++;

        if (cancelarPerfil) cancelarPerfil();
        if (cancelarServicios) cancelarServicios();
        if (cancelarSesion) cancelarSesion();

        cancelarPerfil = null;
        cancelarServicios = null;
        cancelarSesion = null;

        uidHistorial = null;
        perfilAutorizado = false;

        limpiarServicios();

        estadoHistorial.textContent = "";
        panel.hidden = true;
    }

    function sesionHistorialValida(c, uid, generacion) {
        const usuario = c.servicios.auth.currentUser;

        return (
            dialogo.open &&
            generacion === generacionHistorial &&
            uidHistorial === uid &&
            usuario?.uid === uid &&
            usuario.isAnonymous === false &&
            usuario.emailVerified === true
        );
    }

    function invalidarHistorial() {
        mostrarCredenciales(true);

        saludoCuenta.textContent = "";
        saludoCuenta.hidden = true;

        actualizarBotonesCuenta(false);
        detenerHistorial();

        mensaje(
            "La sesi\u00f3n de cliente debe verificarse nuevamente."
        );

        enviar.hidden = false;
        enviar.textContent = "Iniciar sesi\u00f3n";
        correo.readOnly = false;
        modo = "login";
    }

    function dibujarServicios(documentos) {
        limpiarServicios();

        const moneda = new Intl.NumberFormat("es-CO", {
            style: "currency",
            currency: "COP",
            maximumFractionDigits: 0
        });

        const estados = {
            pendiente: "Pendiente",
            asignado: "Asignado",
            recogido: "Recogido",
            en_camino: "En camino",
            entregado: "Entregado",
            cancelado: "Cancelado"
        };

        const ordenados = [...documentos].sort((a, b) => {
            const fechaA = a.data().fechaCreacion?.toMillis?.() || 0;
            const fechaB = b.data().fechaCreacion?.toMillis?.() || 0;

            return fechaB - fechaA;
        });

        if (!ordenados.length) {
            estadoHistorial.textContent =
                "Todav\u00eda no tienes solicitudes.";
            return;
        }

        estadoHistorial.textContent =
            ordenados.length + " solicitud(es)";

        for (const documento of ordenados) {
            const datos = documento.data();

            const tarjeta = document.createElement("article");

            tarjeta.style.cssText =
                "border:1px solid #ddd;border-radius:12px;" +
                "padding:14px;margin:12px 0;background:#fafafa";

            const estado = String(datos.estado || "")
                .trim().toLowerCase().replaceAll(" ", "_");

            const encabezado = document.createElement("strong");

            encabezado.textContent =
                estados[estado] || "Estado no disponible";

            tarjeta.append(encabezado);

            const fecha = datos.fechaCreacion?.toDate?.();

            if (fecha instanceof Date &&
                Number.isFinite(fecha.getTime())) {

                const linea = document.createElement("p");

                linea.textContent =
                    fecha.toLocaleString("es-CO", {
                        timeZone: "America/Bogota"
                    });

                tarjeta.append(linea);
            }

            if (
                typeof datos.precioTotal === "number" &&
                Number.isFinite(datos.precioTotal)
            ) {
                const precio = document.createElement("p");

                precio.textContent =
                    moneda.format(datos.precioTotal) + " COP";

                tarjeta.append(precio);
            }

            const codigo = document.createElement("p");

            codigo.textContent =
                "C\u00f3digo: " + documento.id;

            codigo.style.overflowWrap = "anywhere";

            tarjeta.append(codigo);

            if (/^[A-Za-z0-9]{20}$/.test(documento.id)) {

                const copiar = document.createElement("button");

                copiar.type = "button";
                copiar.className = "button border-black";
                copiar.textContent = "Copiar c\u00f3digo";

                copiar.addEventListener("click", async () => {
                    if (
                        !perfilAutorizado ||
                        !contexto ||
                        !sesionHistorialValida(
                            contexto,
                            datos.usuarioId,
                            generacionHistorial
                        )
                    ) {
                        invalidarHistorial();
                        return;
                    }

                    try {
                        await navigator.clipboard.writeText(
                            documento.id
                        );

                        if (copiar.isConnected) {
                            copiar.textContent = "Copiado";
                        }
                    } catch (_) {
                        if (copiar.isConnected) {
                            copiar.textContent =
                                "Selecciona el c\u00f3digo";
                        }
                    }
                });

                tarjeta.append(copiar);
            }

            listaHistorial.append(tarjeta);
        }
    }

    async function iniciarHistorial(c, uid) {
        detenerHistorial();

        const { servicios, sdk, firestore } = c;

        const generacion = generacionHistorial;

        uidHistorial = uid;
        panel.hidden = false;

        estadoHistorial.textContent =
            "Verificando historial...";

        const vigente = () =>
            sesionHistorialValida(c, uid, generacion);

        try {
            const usuario = comprobar(servicios.auth, uid);

            const token = await usuario.getIdTokenResult(true);

            if (!vigente()) return;

            if (
                token.claims.email_verified !== true ||
                token.signInProvider !== "password"
            ) {
                invalidarHistorial();
                return;
            }

            cancelarSesion = sdk.onIdTokenChanged(
                servicios.auth,
                async usuarioActual => {
                    if (generacion !== generacionHistorial) return;

                    if (!usuarioActual || !vigente()) {
                        invalidarHistorial();
                        return;
                    }

                    try {
                        const actual =
                            await usuarioActual.getIdTokenResult();

                        if (generacion !== generacionHistorial) return;

                        if (
                            !vigente() ||
                            actual.claims.email_verified !== true ||
                            actual.signInProvider !== "password"
                        ) {
                            invalidarHistorial();
                        }
                    } catch (_) {
                        if (generacion === generacionHistorial) {
                            invalidarHistorial();
                        }
                    }
                }
            );

            cancelarPerfil = firestore.onSnapshot(
                firestore.doc(servicios.db, "clientes", uid),
                { includeMetadataChanges: true },

                documento => {
                    if (!vigente()) return;

                    perfilAutorizado = false;

                    if (
                        documento.metadata.fromCache ||
                        documento.metadata.hasPendingWrites
                    ) {
                        if (cancelarServicios) cancelarServicios();

                        cancelarServicios = null;
                        limpiarServicios();

                        estadoHistorial.textContent =
                            "Esperando confirmaci\u00f3n del servidor.";

                        return;
                    }

                    const perfil = documento.data();

                    if (
                        !documento.exists() ||
                        perfil?.uid !== uid ||
                        perfil.activo !== true
                    ) {
                        invalidarHistorial();
                        return;
                    }

                    perfilAutorizado = true;

                    if (cancelarServicios) return;

                    const consulta = firestore.query(
                        firestore.collection(
                            servicios.db,
                            "solicitudes"
                        ),
                        firestore.where(
                            "usuarioId", "==", uid
                        )
                    );

                    cancelarServicios = firestore.onSnapshot(
                        consulta,
                        { includeMetadataChanges: true },

                        resultado => {
                            if (!vigente() ||
                                !perfilAutorizado) return;

                            if (
                                resultado.metadata.fromCache ||
                                resultado.metadata.hasPendingWrites ||
                                resultado.docs.some(
                                    doc => doc.metadata.hasPendingWrites
                                )
                            ) {
                                limpiarServicios();

                                estadoHistorial.textContent =
                                    "Esperando conexi\u00f3n con el servidor.";

                                return;
                            }

                            if (resultado.docs.some(
                                doc => doc.data().usuarioId !== uid
                            )) {
                                invalidarHistorial();
                                return;
                            }

                            dibujarServicios(resultado.docs);
                        },

                        () => {
                            if (vigente()) invalidarHistorial();
                        }
                    );
                },

                () => {
                    if (vigente()) invalidarHistorial();
                }
            );

        } catch (_) {
            if (generacion === generacionHistorial) {
                invalidarHistorial();
            }
        }
    }

    dialogo.addEventListener("close", detenerHistorial);

    window.addEventListener("pagehide", detenerHistorial);

    window.addEventListener("offline", () => {
        if (uidHistorial) invalidarHistorial();
    });

    const mensaje = texto => {
        $("s70-cuenta-mensaje").textContent = texto;
    };

    async function conectar() {
        if (!contexto) {
            const servicios = await import("./firebase-servicios.js");

            const sdk = await import(
                "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js"
            );

            const firestore = await import(
                "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js"
            );

            contexto = { servicios, sdk, firestore };
        }

        await contexto.servicios.verificarAppCheck();
        await contexto.servicios.auth.authStateReady();

        return contexto;
    }

    function comprobar(auth, uid) {
        const usuario = auth.currentUser;

        if (!usuario || usuario.uid !== uid) {
            throw new Error("sesion-cambiada");
        }

        return usuario;
    }

    function validarConsentimientosRegistro() {
        const terminos = $("s70-acepta-terminos");
        const privacidad = $("s70-acepta-privacidad");

        if (!terminos.checked || !privacidad.checked) {
            mensaje(
                "Debes aceptar los t\u00e9rminos y autorizar el tratamiento de datos."
            );
            return false;
        }

        return true;
    }

    function mostrarRegistro(activo) {
        const bloqueLegal = $("s70-consentimientos-legales");
        const terminos = $("s70-acepta-terminos");
        const privacidad = $("s70-acepta-privacidad");

        bloqueLegal.hidden = !activo;

        terminos.disabled = !activo;
        privacidad.disabled = !activo;

        if (!activo) {
            terminos.checked = false;
            privacidad.checked = false;
        }
        datos.hidden = !activo;
        nombre.required = activo;
        telefono.required = activo;
    }

    function mostrarVerificacion(activo) {
        verificar.hidden = !activo;
        reenviar.hidden = !activo;
    }

    function cambioPermitido() {
        return document.dispatchEvent(
            new Event(
                "studio70:comprobar-cambio-cuenta",
                { cancelable: true }
            )
        );
    }

    function exigirCambioPermitido() {
        if (!cambioPermitido()) {
            throw new Error("pedido-en-proceso");
        }
    }

    function abrir(tipo) {
        if (!ocupado) {
            mostrarCredenciales(true);

            saludoCuenta.textContent = "";
            saludoCuenta.hidden = true;
        }
        if (!ocupado) detenerHistorial();
        if (!cambioPermitido()) {
            window.alert(
                "Termina la operaci\u00f3n de tu pedido antes de cambiar de cuenta."
            );
            return;
        }
        if (ocupado) return;

        modo = tipo;
        formulario.reset();
        mensaje("");

        mostrarRegistro(tipo === "registro");
        mostrarVerificacion(false);

        correo.readOnly = false;
        correo.required = true;
        clave.required = true;
        enviar.hidden = false;
        recuperar.hidden = tipo === "registro";

        clave.type = "password";
        $("s70-mostrar-clave").checked = false;
        salir.hidden = true;

        clave.autocomplete = tipo === "registro"
            ? "new-password" : "current-password";

        $("s70-cuenta-titulo").textContent =
            tipo === "registro"
                ? "Crear cuenta"
                : "Iniciar sesi\u00f3n";

        enviar.textContent = tipo === "registro"
            ? "Crear cuenta" : "Iniciar sesi\u00f3n";

        if (!dialogo.open) dialogo.showModal();
    }

    function validarDatos() {
        const n = nombre.value.trim();
        const t = telefono.value.trim();

        if (
            n.length < 3 ||
            n.length > 100 ||
            /[\x00-\x1F\x7F]/.test(n) ||
            !/^3[0-9]{9}$/.test(t)
        ) {
            throw new Error("datos-invalidos");
        }

        return { nombre: n, telefono: t };
    }

    /* STUDIO70_SEPARACION_ROLES_WEB */

    async function identificarCuentaOperativa(c, uid) {
        const { servicios, firestore } = c;

        comprobar(servicios.auth, uid);

        if (uid === "0kNQGzNnWnSGykVKbHrvgGTA1KR2") {
            return "administrador";
        }

        const documento = await firestore.getDocFromServer(
            firestore.doc(servicios.db, "mensajeros", uid)
        );

        comprobar(servicios.auth, uid);

        if (
            documento.metadata.fromCache ||
            documento.metadata.hasPendingWrites
        ) {
            throw new Error("rol-no-verificado");
        }

        return documento.exists()
            ? "mensajero"
            : null;
    }

    function mostrarCuentaOperativa(rol, usuario) {
        limpiarVistaCuenta();

        mostrarRegistro(false);
        mostrarVerificacion(false);
        mostrarCredenciales(false);

        correo.value = usuario.email || "";
        correo.readOnly = true;

        enviar.hidden = true;
        recuperar.hidden = true;
        salir.hidden = false;

        modo = "operativo";

        $("s70-cuenta-titulo").textContent =
            "Cuenta operativa";

        mensaje(
            rol === "administrador"
                ? "Esta cuenta pertenece a administraci\u00f3n. Utiliza el acceso administrativo."
                : "Esta cuenta pertenece a un mensajero. Ingresa desde la aplicaci\u00f3n STUDIO 70."
        );
    }

    async function consultarPerfil(c, uid) {
        const { servicios, firestore } = c;

        const referencia = firestore.doc(
            servicios.db, "clientes", uid
        );

        const documento =
            await firestore.getDocFromServer(referencia);

        comprobar(servicios.auth, uid);

        if (
            documento.metadata.fromCache ||
            documento.metadata.hasPendingWrites
        ) {
            throw new Error("perfil-no-disponible");
        }

        if (!documento.exists()) return null;

        const perfil = documento.data();

        if (perfil.uid !== uid || perfil.activo !== true) {
            throw new Error("perfil-no-disponible");
        }

        return perfil;
    }

    // STUDIO70_REGISTRO_AUTORIZADO
    async function finalizar(c, uid) {
        const { servicios, sdk } = c;
        const auth = servicios.auth;

        exigirCambioPermitido();

        let usuario = comprobar(auth, uid);

        await sdk.reload(usuario);
        usuario = comprobar(auth, uid);

        const rol = await identificarCuentaOperativa(c, uid);

        usuario = comprobar(auth, uid);

        if (rol) {
            mostrarCuentaOperativa(rol, usuario);
            return;
        }

        if (usuario.isAnonymous || !usuario.email) {
            throw new Error("perfil-no-disponible");
        }

        if (!usuario.emailVerified) {
            correo.value = usuario.email;
            correo.readOnly = true;

            mostrarVerificacion(true);
            salir.hidden = false;
            enviar.hidden = true;

            mensaje(
                "Verifica tu correo y pulsa Ya verifiqu\u00e9 mi correo."
            );

            return;
        }

        const token = await usuario.getIdTokenResult(true);

        comprobar(auth, uid);

        if (
            token.claims.email_verified !== true ||
            token.signInProvider !== "password"
        ) {
            throw new Error("perfil-no-disponible");
        }

        let perfil = null;

        try {
            perfil = await consultarPerfil(c, uid);
        } catch (error) {
            if (error.code !== "permission-denied") {
                throw error;
            }
        }

        comprobar(auth, uid);

        if (!perfil) {
            mostrarRegistro(true);

            correo.value = usuario.email;
            correo.readOnly = true;

            modo = "completar";

            // STUDIO70_FINALIZACION_REGISTRO_CORREGIDA
            // Habilitar el campo sin borrar la contrasena
            // introducida para completar el registro.

            clave.hidden = false;
            clave.disabled = false;
            clave.required = true;
            clave.type = "password";

            controlMostrar.checked = false;

            if (etiquetaClave) {
                etiquetaClave.hidden = false;
            }

            if (etiquetaMostrar) {
                etiquetaMostrar.hidden = false;
                etiquetaMostrar.style.display = "flex";
            }
            enviar.hidden = false;
            enviar.textContent = "Completar registro";

            mostrarVerificacion(false);

            recuperar.hidden = true;
            salir.hidden = false;

            if (
                !nombre.value.trim() ||
                !telefono.value.trim() ||
                !clave.value
            ) {
                mensaje(
                    "Si eres cliente nuevo, completa tus datos " +
                    "y confirma tu contrase\u00f1a."
                );
                return;
            }

            const registro = validarDatos();

            exigirCambioPermitido();

            await sdk.reauthenticateWithCredential(
                comprobar(auth, uid),
                sdk.EmailAuthProvider.credential(
                    usuario.email,
                    clave.value
                )
            );

            usuario = comprobar(auth, uid);

            const renovado =
                await usuario.getIdTokenResult(true);

            comprobar(auth, uid);

            if (
                renovado.claims.email_verified !== true ||
                renovado.signInProvider !== "password"
            ) {
                throw new Error("perfil-no-disponible");
            }

            if (!validarConsentimientosRegistro()) {
                mostrarRegistro(true);
                mostrarVerificacion(false);
                enviar.hidden = false;
                modo = "completar";
                return;
            }

            const respuesta = await servicios.llamarServicio(
                "registrarCliente",
                {
                    ...registro,
                    consentimientoLegal: {
                        terminosAceptados: true,
                        privacidadAceptada: true,
                        versionTerminos: "1.0",
                        versionPrivacidad: "1.0"
                    }
                }
            );

            comprobar(auth, uid);

            if (respuesta?.exitoso !== true) {
                throw new Error("registro-incompleto");
            }
            // STUDIO70_META_REGISTRO_CONFIRMADO
            if (respuesta.creado === true) {
                window.studio70MetaSeguro?.(
                    "CompleteRegistration"
                );
            }


            perfil = await consultarPerfil(c, uid);
        }

        comprobar(auth, uid);

        if (!perfil ||
            perfil.uid !== uid ||
            perfil.activo !== true) {
            throw new Error("perfil-no-disponible");
        }

        await presentarCuenta(c, uid, perfil);
    }

    function errorSeguro(error) {
        const codigo = error?.code || error?.message;

        const mensajes = {
            "pedido-en-proceso":
                "Termina la operaci\u00f3n de tu pedido antes de cambiar de cuenta.",
            "auth/invalid-credential":
                "Correo o contrase\u00f1a incorrectos.",
            "auth/email-already-in-use":
                "El correo ya est\u00e1 registrado. Usa Iniciar sesi\u00f3n.",
            "auth/credential-already-in-use":
                "El correo pertenece a otra cuenta.",
            "auth/weak-password":
                "Elige una contrase\u00f1a m\u00e1s segura.",
            "auth/too-many-requests":
                "Demasiados intentos. Intenta m\u00e1s tarde.",
            "datos-invalidos":
                "Revisa el nombre y el celular colombiano.",
            "rol-no-verificado":
                "No fue posible verificar el tipo de cuenta. Intenta nuevamente.",
            "permission-denied":
                "No fue posible autorizar esta cuenta.",
            "unavailable":
                "No hay conexi\u00f3n con el servidor. Intenta nuevamente.",
            "perfil-no-disponible":
                "No fue posible validar el perfil de cliente."
        };

        return mensajes[codigo] ||
            "No fue posible completar la operaci\u00f3n. Intenta nuevamente.";
    }

    async function ejecutar(operacion) {
        if (ocupado) return;

        ocupado = true;

        const botones = [...formulario.querySelectorAll("button")];

        botones.forEach(boton => boton.disabled = true);

        mensaje("Procesando...");

        try {
            await operacion();
        } catch (error) {
            mensaje(errorSeguro(error));
        } finally {
            clave.value = "";
            ocupado = false;
            botones.forEach(boton => boton.disabled = false);
        }
    }

    $("s70-mostrar-clave").addEventListener(
        "change",
        evento => {
            clave.type = evento.target.checked
                ? "text"
                : "password";
        }
    );

    $("s70-login").addEventListener(
        "click",
        () => abrirCuentaPersistente("login")
    );
    $("s70-registro").addEventListener(
        "click",
        () => abrirCuentaPersistente("registro")
    );


    /* STUDIO70_RETORNO_PANEL_CLIENTE_V1 */

    async function restaurarPanelDesdeBilletera() {
        const url = new URL(window.location.href);

        if (url.searchParams.get("panel") !== "cliente") {
            return;
        }

        url.searchParams.delete("panel");

        window.history.replaceState(
            window.history.state,
            "",
            url.pathname + url.search + url.hash
        );

        try {
            const c = await conectar();
            const auth = c.servicios.auth;

            if (typeof auth.authStateReady === "function") {
                await auth.authStateReady();
            } else {
                await new Promise((resolve, reject) => {
                    const cancelar = c.sdk.onAuthStateChanged(
                        auth,
                        () => {
                            cancelar();
                            resolve();
                        },
                        error => {
                            cancelar();
                            reject(error);
                        }
                    );
                });
            }

            await abrirCuentaPersistente("login");

        } catch (error) {
            console.warn(
                "No fue posible restaurar el panel automaticamente.",
                error.code || "error"
            );

            if (!dialogo.open) {
                await abrirCuentaPersistente("login");
            }
        }
    }

    if (document.readyState === "complete") {
        restaurarPanelDesdeBilletera();
    } else {
        window.addEventListener(
            "load",
            restaurarPanelDesdeBilletera,
            {once: true}
        );
    }

    /* FIN STUDIO70_RETORNO_PANEL_CLIENTE_V1 */

    cerrar.addEventListener("click", () => {
        if (!ocupado) {
            formulario.reset();
            dialogo.close();
        }
    });

    dialogo.addEventListener("cancel", evento => {
        if (ocupado) evento.preventDefault();
    });

    dialogo.addEventListener("close", () => {
        clave.value = "";
    });

    formulario.addEventListener("submit", evento => {
        evento.preventDefault();

        ejecutar(async () => {
            const c = await conectar();
            const { servicios, sdk } = c;
            const auth = servicios.auth;

            exigirCambioPermitido();

            const email = correo.value.trim();
            const password = clave.value;

            if (modo === "operativo") {
                mensaje(
                    "Utiliza el acceso correspondiente a tu cuenta."
                );
                return;
            }

            if (modo === "completar") {
                if (!auth.currentUser ||
                    auth.currentUser.isAnonymous) {
                    throw new Error("sesion-cambiada");
                }

                validarDatos();
                await finalizar(c, auth.currentUser.uid);
                return;
            }

            if (auth.currentUser &&
                !auth.currentUser.isAnonymous) {

                if (auth.currentUser.email !== email) {
                    salir.hidden = false;
                    mensaje("Cierra la sesi\u00f3n actual primero.");
                    return;
                }

                await sdk.reauthenticateWithCredential(
                    auth.currentUser,
                    sdk.EmailAuthProvider.credential(email, password)
                );

                await finalizar(c, auth.currentUser.uid);
                return;
            }

            if (modo === "registro") {
                if (!validarConsentimientosRegistro()) return;

                validarDatos();

                if (password.length < 8) {
                    mensaje("Usa al menos 8 caracteres.");
                    return;
                }

                let resultado;

                if (auth.currentUser?.isAnonymous) {
                    const uidAnterior = auth.currentUser.uid;

                    exigirCambioPermitido();

                    resultado = await sdk.linkWithCredential(
                        auth.currentUser,
                        sdk.EmailAuthProvider.credential(
                            email, password
                        )
                    );

                    if (resultado.user.uid !== uidAnterior) {
                        throw new Error("sesion-cambiada");
                    }
                } else {
                    resultado =
                        await sdk.createUserWithEmailAndPassword(
                            auth, email, password
                        );
                }

                const uid = resultado.user.uid;

                comprobar(auth, uid);

                correo.readOnly = true;
                salir.hidden = false;
                mostrarVerificacion(true);
                enviar.hidden = true;

                await sdk.sendEmailVerification(
                    comprobar(auth, uid)
                );

                ultimoEnvio = Date.now();

                mensaje(
                    "Revisa tu correo para verificar la cuenta."
                );

                return;
            }

            if (auth.currentUser?.isAnonymous) {
                const confirmado = window.confirm(
                    "Al ingresar a una cuenta existente, " +
                    "los pedidos de esta sesi\u00f3n an\u00f3nima " +
                    "no se transfieren autom\u00e1ticamente. " +
                    "Guarda sus c\u00f3digos de rastreo. " +
                    "\u00bfDeseas continuar?"
                );

                if (!confirmado) {
                    mensaje("Cambio de cuenta cancelado.");
                    return;
                }
            }

            const resultado =
                await sdk.signInWithEmailAndPassword(
                    auth, email, password
                );

            salir.hidden = false;

            await finalizar(c, resultado.user.uid);
        });
    });

    verificar.addEventListener("click", () => {
        ejecutar(async () => {
            const c = await conectar();
            const usuario = c.servicios.auth.currentUser;

            if (!usuario || usuario.isAnonymous) {
                throw new Error("sesion-cambiada");
            }

            await finalizar(c, usuario.uid);
        });
    });

    reenviar.addEventListener("click", () => {
        ejecutar(async () => {
            if (Date.now() - ultimoEnvio < 60000) {
                mensaje("Espera un minuto antes de reenviar.");
                return;
            }

            const c = await conectar();
            const usuario = c.servicios.auth.currentUser;

            if (!usuario || usuario.isAnonymous) {
                throw new Error("sesion-cambiada");
            }

            await c.sdk.sendEmailVerification(usuario);
            ultimoEnvio = Date.now();

            mensaje("Correo de verificaci\u00f3n enviado.");
        });
    });

    recuperar.addEventListener("click", () => {
        ejecutar(async () => {
            if (!correo.value.trim() || !correo.checkValidity()) {
                mensaje("Ingresa un correo v\u00e1lido.");
                return;
            }

            const c = await conectar();

            try {
                await c.sdk.sendPasswordResetEmail(
                    c.servicios.auth, correo.value.trim()
                );
            } catch (error) {
                if (error.code !== "auth/user-not-found") throw error;
            }

            mensaje(
                "Si existe una cuenta, recibir\u00e1s instrucciones por correo."
            );
        });
    });

    salir.addEventListener("click", () => {
        ejecutar(async () => {
            const c = await conectar();

            if (c.servicios.auth.currentUser?.isAnonymous) {
                throw new Error("sesion-cambiada");
            }

            exigirCambioPermitido();

            detenerHistorial();

            await c.sdk.signOut(c.servicios.auth);

            actualizarBotonesCuenta(false);
            limpiarVistaCuenta();

            formulario.reset();
            dialogo.close();

            window.location.reload();
        });
    });

    observarCuentaPersistente();
})();

// STUDIO70_META_PIXEL_V1

(() => { /* STUDIO70_META_BLOQUEADO_LOCAL */ return;

    "use strict";

    const PIXEL_ID = "1698342731931297";
    const CLAVE = "studio70_publicidad_v1";

    const banner = document.getElementById(
        "s70-cookies-banner"
    );

    const aceptar = document.getElementById(
        "s70-cookies-aceptar"
    );

    const rechazar = document.getElementById(
        "s70-cookies-rechazar"
    );

    const configurar = document.getElementById(
        "s70-cookies-configurar"
    );

    if (!banner || !aceptar || !rechazar || !configurar) {
        return;
    }

    let decision = null;
    let inicializado = false;
    let paginaRegistrada = false;

    const eventos = Object.freeze({
        PageView: "track",
        IniciarCotizacion: "trackCustom",
        CotizacionCompletada: "trackCustom",
        InitiateCheckout: "track",
        Lead: "track",
        ConsultarRastreo: "trackCustom",
        DescargarApp: "trackCustom",
        CompleteRegistration: "track"
    });

    function leerPreferencia() {

        try {

            const valor = localStorage.getItem(CLAVE);

            return valor === "aceptado" ||
                   valor === "rechazado"
                ? valor
                : null;

        } catch {

            return null;

        }
    }

    function guardarPreferencia(valor) {

        decision = valor;

        try {
            localStorage.setItem(CLAVE, valor);
        } catch {
            // La decision se conserva durante esta pagina.
        }
    }

    // STUDIO70_URL_PUBLICITARIA_V1
    function paginaSegura() {

        if (
            location.protocol !== "https:" ||
            ![
                "studio70envios.lat",
                "studio-70-d91e3.web.app"
            ].includes(location.hostname) ||
            !["/", "/index.html"].includes(location.pathname) ||
            // STUDIO70_NAVEGACION_META_V1
            ![
                "",
                "#inicio",
                "#cotizar",
                "#clientes",
                "#mensajeros",
                "#rastrear",
                "#descarga-android"
            ].includes(location.hash)
        ) {
            return false;
        }

        const parametros = new URLSearchParams(
            location.search
        );

        const permitidos = new Set([
            "fbclid",
            "utm_source",
            "utm_medium",
            "utm_campaign",
            "utm_content",
            "utm_term",
            "utm_id"
        ]);

        const vistos = new Set();

        for (const [nombre, valor] of parametros) {

            if (
                !permitidos.has(nombre) ||
                vistos.has(nombre)
            ) {
                return false;
            }

            vistos.add(nombre);

            if (nombre === "fbclid") {

                if (!/^[A-Za-z0-9_-]{1,500}$/.test(valor)) {
                    return false;
                }

            } else {

                if (!/^[A-Za-z0-9_-]{1,100}$/.test(valor)) {
                    return false;
                }
            }
        }

        return true;
    }

    function eliminarCookiesPublicitarias() {

        for (const nombre of ["_fbp", "_fbc"]) {

            document.cookie =
                nombre +
                "=; Max-Age=0; Path=/; SameSite=Lax; Secure";

            document.cookie =
                nombre +
                "=; Max-Age=0; Path=/; Domain=" +
                location.hostname +
                "; SameSite=Lax; Secure";
        }
    }

    function activarPixel() {

        if (decision !== "aceptado" || !paginaSegura()) {
            return;
        }

        if (inicializado) {

            if (typeof window.fbq === "function") {
                window.fbq("consent", "grant");
            }

            return;
        }

        if (window.fbq || window._fbq) {
            return;
        }

        const fbq = function() {

            if (fbq.callMethod) {

                fbq.callMethod.apply(fbq, arguments);

            } else {

                fbq.queue.push(arguments);

            }
        };

        window.fbq = fbq;
        window._fbq = fbq;

        fbq.push = fbq;
        fbq.loaded = true;
        fbq.version = "2.0";
        fbq.queue = [];

        fbq("consent", "grant");

        fbq("set", "autoConfig", false, PIXEL_ID);

        fbq("init", PIXEL_ID);

        inicializado = true;

        const script = document.createElement("script");

        script.async = true;

        script.src =
            "https://connect.facebook.net/en_US/fbevents.js";

        script.referrerPolicy = "no-referrer";

        script.onerror = () => {
            console.warn("STUDIO 70: Pixel no disponible.");
        };

        document.head.appendChild(script);

        if (!paginaRegistrada) {

            paginaRegistrada = true;

            fbq("track", "PageView");
        }
    }

    function registrarEvento(nombre, valor) {

        try {

            if (
                decision !== "aceptado" ||
                !paginaSegura() ||
                !inicializado ||
                !Object.hasOwn(eventos, nombre) ||
                nombre === "PageView" ||
                typeof window.fbq !== "function"
            ) {
                return false;
            }

            const parametros = {};

            if (
                ["Lead", "InitiateCheckout",
                 "CotizacionCompletada"].includes(nombre) &&
                Number.isSafeInteger(valor) &&
                valor > 0
            ) {

                parametros.value = valor;
                parametros.currency = "COP";
            }

            window.fbq(
                eventos[nombre],
                nombre,
                parametros
            );

            return true;

        } catch {

            return false;

        }
    }

    window.studio70EventoMeta = registrarEvento;

    aceptar.addEventListener("click", () => {

        guardarPreferencia("aceptado");

        banner.hidden = true;

        activarPixel();
    });

    rechazar.addEventListener("click", () => {

        guardarPreferencia("rechazado");

        banner.hidden = true;

        if (
            inicializado &&
            typeof window.fbq === "function"
        ) {

            window.fbq("consent", "revoke");

            eliminarCookiesPublicitarias();

            location.reload();

        } else {

            eliminarCookiesPublicitarias();

        }
    });

    configurar.addEventListener("click", () => {

        banner.hidden = false;

    });

    window.addEventListener("storage", evento => {

        if (evento.key !== CLAVE) {
            return;
        }

        const anterior = decision;

        decision = leerPreferencia();

        if (decision !== "aceptado" && inicializado) {

            window.fbq("consent", "revoke");

            eliminarCookiesPublicitarias();

            location.reload();

            return;
        }

        if (decision === "aceptado" &&
            anterior !== "aceptado") {

            activarPixel();
        }

        banner.hidden = decision !== null;
    });

    decision = leerPreferencia();

    configurar.hidden = false;

    banner.hidden = decision !== null;

    if (decision === "aceptado") {

        activarPixel();

    }

})();

// FIN STUDIO70_META_PIXEL_V1

// STUDIO70_EVENTOS_META_V1

(() => {

    "use strict";

    window.studio70MetaSeguro = function(nombre, valor) {

        try {

            if (
                typeof window.studio70EventoMeta !== "function"
            ) {
                return false;
            }

            return window.studio70EventoMeta(nombre, valor);

        } catch {

            return false;

        }
    };

    const rastreo = document.getElementById(
        "tracking-form"
    );

    if (rastreo) {

        rastreo.addEventListener("submit", () => {

            window.studio70MetaSeguro(
                "ConsultarRastreo"
            );

        });
    }

    const descargas = document.querySelectorAll(
        'a[href="descargas/studio70-1.0.5.apk"]'
    );

    for (const enlace of descargas) {

        enlace.addEventListener("click", () => {

            window.studio70MetaSeguro(
                "DescargarApp"
            );

        });
    }

})();

// FIN STUDIO70_EVENTOS_META_V1