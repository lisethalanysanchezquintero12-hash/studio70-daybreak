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

        document.getElementById("order-details").hidden = true;
        document.getElementById("continue-order").disabled = true;
        document.getElementById("order-consent").checked = false;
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
                ubicacion.placeId !== item.placeId ||
                !Number.isFinite(ubicacion.latitud) ||
                !Number.isFinite(ubicacion.longitud)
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

    function bloquearEdicion(bloquear) {
        campos.origin.input.disabled = bloquear;
        campos.destination.input.disabled = bloquear;
        nombre.disabled = bloquear;
        telefono.disabled = bloquear;
        descripcion.disabled = bloquear;
        consentimiento.disabled = bloquear;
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

        detalles.hidden = false;
        estadoPedido.textContent = "";
        nombre.focus();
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
                throw new Error("Sesion original no disponible");
            }

            const respuesta = await servicios.llamarServicio(
                "confirmarServicio",
                intentoPendiente.datos
            );

            if (
                respuesta?.exitoso !== true ||
                !/^[A-Za-z0-9]{20}$/.test(
                    respuesta.codigoRastreo || ""
                ) ||
                respuesta.precioTotal !== intentoPendiente.precio
            ) {
                throw new Error("Confirmacion incompleta");
            }

            confirmado = true;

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