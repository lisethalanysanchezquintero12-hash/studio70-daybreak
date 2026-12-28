const {fidValido, tokenSimuladoValido} = require("./identificadores_fcm");
const {setGlobalOptions} = require("firebase-functions/v2");
const {onCall, HttpsError} = require("firebase-functions/v2/https");

const {
  verificarFuncionesLocales,
  verificarFuncionesOperativas,
  verificarAuthOperativo,
  verificarEntornoDocumentalOperativo,
} = require("./entorno_studio70");

/**
 * Comprueba el entorno local sin lanzar errores.
 * @param {Object} firestore Instancia Firestore.
 * @return {boolean} Entorno autorizado.
 */
function entornoLocalAutorizado(firestore) {
  try {
    verificarFuncionesLocales(firestore);
    return true;
  } catch (error) {
    if (error instanceof HttpsError &&
        error.code === "failed-precondition") {
      return false;
    }

    throw error;
  }
}

/**
 * Comprueba el entorno operativo sin lanzar errores de entorno.
 * @param {Object} firestore Instancia Firestore.
 * @return {boolean} Entorno autorizado.
 */
function entornoOperativoAutorizado(firestore) {
  try {
    verificarFuncionesOperativas(firestore);
    return true;
  } catch (error) {
    if (error instanceof HttpsError &&
        error.code === "failed-precondition") {
      return false;
    }

    throw error;
  }
}
const {defineSecret} = require("firebase-functions/params");
const {initializeApp, getApp} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {
  getFirestore,
  FieldValue,
  Timestamp,
  FieldPath} = require("firebase-admin/firestore");
const logger = require("firebase-functions/logger");
const {onDocumentCreated} = require("firebase-functions/v2/firestore");
const {seleccionarDestinatarios} = require("./notificaciones");

initializeApp();

const db = getFirestore();

const pagosClientesStudio70 =
  require("./transacciones_pagos_clientes")
      .crearTransaccionesPagosClientes(db);

const motorPagosClientesStudio70 =
  require("./pagos_servicios_clientes");

setGlobalOptions({
  maxInstances: 3,
  region: "us-central1",
});

const {
  obtenerCabecerasPlaces,
  obtenerCabecerasRoutes,
} = require("./google_oauth");

/**
 * Obtiene credenciales Routes segun entorno autorizado.
 * @return {Promise<Object>} Cabeceras autenticadas.
 */
async function obtenerCabecerasRoutesOperativas() {
  if (esEmuladorAppCheckStudio70()) {
    return obtenerCabecerasRoutes();
  }

  const proyecto = process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT;

  if (proyecto !== "studio-70-d91e3") {
    throw new HttpsError(
        "failed-precondition",
        "Entorno Google Routes no autorizado.",
    );
  }

  const clave = googleRoutesApiKey.value();

  if (typeof clave !== "string" || !clave.trim()) {
    throw new HttpsError(
        "failed-precondition",
        "Google Routes no configurado.",
    );
  }

  return {"X-Goog-Api-Key": clave.trim()};
}

const {
  zonaVerificada,
  crearCotizarCombo,
} = require("./cotizacion_servicios_v2");
const combosServiciosV2 = require("./combos_servicios_v2");

const cedulaHmacKey = defineSecret("CEDULA_HMAC_KEY");
const googleRoutesApiKey = defineSecret("STUDIO70_GOOGLE_ROUTES_API_KEY");

// TARIFAS STUDIO 70
// Sin tarifa minima para domicilios individuales.
const PRECIO_KILOMETRO = 1500;
const COMISION_EMPRESA = 0.10;
// VIGENCIA DE LA CONEXION GPS DEL MENSAJERO
const GPS_VIGENCIA_SEGUNDOS = 90;
// VIGENCIA DE LA COTIZACION
const VIGENCIA_COTIZACION_MINUTOS = 15;

// LIMITES DE CONSUMO
const LIMITE_MINUTO_USUARIO = 5;
const LIMITE_DIA_USUARIO = 20;
const LIMITE_DIA_GLOBAL = 100;

/**
 * Valida las coordenadas geograficas.
 * @param {Object} punto Ubicacion.
 * @return {boolean} Resultado de la validacion.
 */
function coordenadasValidas(punto) {
  return punto &&
    Number.isFinite(punto.latitud) &&
    Number.isFinite(punto.longitud) &&
    Math.abs(punto.latitud) <= 90 &&
    Math.abs(punto.longitud) <= 180;
}

/**
 * Comprueba la zona preliminar de cobertura.
 * @param {Object} punto Ubicacion.
 * @return {boolean} Resultado de la validacion.
 */
function dentroDeCobertura(punto) {
  return punto.latitud >= 6.00 &&
    punto.latitud <= 6.50 &&
    punto.longitud >= -75.75 &&
    punto.longitud <= -75.35;
}

/**
 * Consulta una ubicacion oficial en Google Places.
 * @param {string} placeId Identificador del lugar.
 * @param {?string} sessionToken Token de sesion de busqueda.
 * @param {boolean} [incluirZonaTarifa=false] Incluye la zona tarifaria.
 * @return {Promise<Object>} Ubicacion verificada.
 */
async function verificarUbicacion(
    placeId,
    sessionToken = null,
    incluirZonaTarifa = false,
) {
  if (typeof placeId !== "string" ||
    placeId.trim().length === 0 ||
    placeId.length > 300) {
    throw new HttpsError(
        "invalid-argument",
        "La direccion seleccionada no es valida.",
    );
  }

  const url = "https://places.googleapis.com/v1/places/" +
    encodeURIComponent(placeId.trim()) +
    "?languageCode=es&regionCode=CO" +
    (sessionToken ?
      "&sessionToken=" + encodeURIComponent(sessionToken) :
      "");

  const respuesta = await fetch(url, {
    method: "GET",
    headers: {
      ...(await obtenerCabecerasPlaces()),
      "X-Goog-FieldMask":
        "id,formattedAddress,location,addressComponents",
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!respuesta.ok) {
    logger.error("Error verificando Google Places", {
      status: respuesta.status,
    });

    throw new HttpsError(
        "unavailable",
        "No fue posible verificar la direccion.",
    );
  }

  const lugar = await respuesta.json();

  const ubicacion = {
    placeId: lugar.id,
    direccion: lugar.formattedAddress || "",
    latitud: lugar.location?.latitude,
    longitud: lugar.location?.longitude,
  };

  if (!coordenadasValidas(ubicacion) ||
    !ubicacion.direccion) {
    throw new HttpsError(
        "invalid-argument",
        "No se encontro una ubicacion valida.",
    );
  }

  if (!dentroDeCobertura(ubicacion)) {
    throw new HttpsError(
        "failed-precondition",
        "La direccion esta fuera de nuestra cobertura.",
    );
  }

  const componentes = lugar.addressComponents || [];

  const obtenerComponente = (tipo) => {
    const componente = componentes.find(
        (item) => Array.isArray(item?.types) && item.types.includes(tipo),
    );

    return componente?.longText || "";
  };

  ubicacion.municipio =
    obtenerComponente("locality") ||
    obtenerComponente("administrative_area_level_2");

  ubicacion.barrio =
    obtenerComponente("neighborhood") ||
    obtenerComponente("sublocality_level_1") ||
    obtenerComponente("sublocality") ||
    "Barrio no identificado";

  ubicacion.departamento =
    obtenerComponente("administrative_area_level_1");

  if (incluirZonaTarifa === true) {
    try {
      ubicacion.zonaTarifa = zonaVerificada(
          componentes,
          ubicacion.direccion,
      );
    } catch (error) {
      logger.warn("Direccion sin zona tarifaria verificable", {
        placeId: ubicacion.placeId,
      });

      throw new HttpsError(
          "failed-precondition",
          "No fue posible verificar la zona tarifaria de la direccion.",
      );
    }
  }

  return ubicacion;
}

/**
 * Reserva una consulta antes de llamar a Google.
 * @param {string} uid Identificador del usuario.
 * @return {Promise<void>} Resultado de la transaccion.
 */
async function controlarConsumo(uid) {
  const ahora = Date.now();

  // Hora de Colombia UTC-5.
  const fechaColombia = new Date(
      ahora - 5 * 60 * 60 * 1000,
  );

  const dia = fechaColombia.toISOString().slice(0, 10);

  const minuto = Math.floor(ahora / 60000);

  const globalRef = db.collection(
      "control_cotizaciones",
  ).doc("global");

  const usuarioRef = db.collection(
      "control_cotizaciones_usuarios",
  ).doc(uid);

  await db.runTransaction(async (transaction) => {
    const globalSnap = await transaction.get(globalRef);
    const usuarioSnap = await transaction.get(usuarioRef);

    const global = globalSnap.data() || {};
    const usuario = usuarioSnap.data() || {};

    const totalGlobal = global.dia === dia ?
      global.total || 0 : 0;

    const totalUsuario = usuario.dia === dia ?
      usuario.totalDia || 0 : 0;

    const totalMinuto = usuario.minuto === minuto ?
      usuario.totalMinuto || 0 : 0;

    if (totalGlobal >= LIMITE_DIA_GLOBAL) {
      throw new HttpsError(
          "resource-exhausted",
          "Limite diario de cotizaciones alcanzado.",
      );
    }

    if (totalUsuario >= LIMITE_DIA_USUARIO) {
      throw new HttpsError(
          "resource-exhausted",
          "Alcanzaste tu limite diario de cotizaciones.",
      );
    }

    if (totalMinuto >= LIMITE_MINUTO_USUARIO) {
      throw new HttpsError(
          "resource-exhausted",
          "Espera un momento antes de cotizar nuevamente.",
      );
    }

    transaction.set(globalRef, {
      dia: dia,
      total: totalGlobal + 1,
    });

    transaction.set(usuarioRef, {
      dia: dia,
      minuto: minuto,
      totalDia: totalUsuario + 1,
      totalMinuto: totalMinuto + 1,
    });
  });
}

const controlarConsumoRutas = require("./control_rutas_mensajeros")
    .crearControlRutas(db, HttpsError);

// FUNCION PRINCIPAL DE COTIZACIONES
/**
 * Identifica exclusivamente el entorno local autorizado.
 * @return {boolean} Indica si se permite la excepcion local.
 */
function esEmuladorAppCheckStudio70() {
  const proyecto = "demo-studio70-mejoras";
  const proyectos = [
    process.env.GCLOUD_PROJECT,
    process.env.GOOGLE_CLOUD_PROJECT,
  ].filter((valor) => valor !== undefined);

  return proyectos.length > 0 &&
    proyectos.every((valor) => valor === proyecto) &&
    process.env.FUNCTIONS_EMULATOR === "true" &&
    process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:15001" &&
    process.env.STUDIO70_PRODUCCION_HABILITADA !== "true";
}

/**
 * Protege una callable sin sustituir sus permisos existentes.
 * @param {Object|Function} opciones Configuracion o controlador.
 * @param {Function} controlador Controlador de la solicitud.
 * @return {Function} Funcion callable protegida.
 */
function onCallProtegidaStudio70(opciones, controlador) {
  const configuracion = typeof opciones === "function" ?
    {} : opciones;
  const ejecutar = typeof opciones === "function" ?
    opciones : controlador;

  const local = esEmuladorAppCheckStudio70();

  return onCall({
    ...configuracion,
    enforceAppCheck: !local,
  }, async (request, response) => {
    const {verificarFuncionesOperativas: verificar} =
      require("./entorno_studio70");

    const entorno = verificar(getFirestore());

    if (entorno === "local") {
      if (!local || !esEmuladorAppCheckStudio70()) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }
    } else if (entorno === "produccion") {
      if (local) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      if (!request.app ||
          typeof request.app.appId !== "string" ||
          !request.app.appId.trim()) {
        throw new HttpsError(
            "unauthenticated",
            "App Check requerido.",
        );
      }
    } else {
      throw new HttpsError(
          "failed-precondition",
          "Entorno operativo no autorizado.",
      );
    }

    return ejecutar(request, response);
  });
}

// REGISTRO SEGURO DE CLIENTES
// REGISTRO SEGURO DE ASPIRANTES MENSAJEROS
const operacionesInscripcion =
  require("./inscripciones_mensajeros")
      .crearOperacionesInscripcion(db);

exports.solicitarInscripcionMensajero = onCallProtegidaStudio70(
    operacionesInscripcion.solicitar,
);

exports.consultarInscripcionesMensajeros = onCallProtegidaStudio70(
    operacionesInscripcion.consultar,
);

exports.rechazarInscripcionMensajero = onCallProtegidaStudio70(
    operacionesInscripcion.rechazar,
);

exports.aprobarInscripcionMensajero = onCallProtegidaStudio70(
    async (request) => {
      const app = getApp();
      verificarAuthOperativo(app, db);

      const aprobar = require("./aprobacion_inscripciones")
          .crearAprobacionInscripcion(db, getAuth(app));

      return aprobar(request);
    },
);

exports.registrarAspiranteMensajero = onCallProtegidaStudio70(
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const uid = request.auth.uid;
      const token = request.auth.token;

      if (
        uid === "0kNQGzNnWnSGykVKbHrvgGTA1KR2" ||
        token.firebase?.sign_in_provider !== "password" ||
        token.email_verified !== true
      ) {
        throw new HttpsError(
            "permission-denied",
            "Necesitas una cuenta de correo verificada.",
        );
      }

      const datos = request.data;

      if (
        !datos ||
        typeof datos !== "object" ||
        Array.isArray(datos)
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Datos de registro incorrectos.",
        );
      }

      const campos = [
        "nombre",
        "telefono",
        "municipio",
        "tipoVehiculo",
        "placa",
      ];

      if (
        Object.keys(datos).length !== campos.length ||
        campos.some((campo) =>
          !Object.prototype.hasOwnProperty.call(datos, campo) ||
          typeof datos[campo] !== "string")
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Campos de registro incorrectos.",
        );
      }

      const nombre = datos.nombre.trim();
      const telefono = datos.telefono.trim();
      const municipio = datos.municipio.trim();
      const tipoVehiculo = datos.tipoVehiculo.trim().toLowerCase();
      const placa = datos.placa.trim().toUpperCase();

      const textoValido = (valor, minimo, maximo) =>
        valor.length >= minimo &&
        valor.length <= maximo &&
        // Rechaza caracteres de control en datos de registro.
        // eslint-disable-next-line no-control-regex
        !/[\u0000-\u001f\u007f]/.test(valor);

      if (
        !textoValido(nombre, 3, 100) ||
        !/^3[0-9]{9}$/.test(telefono) ||
        !textoValido(municipio, 2, 80) ||
        !["moto", "bicicleta", "carro", "a_pie"].includes(tipoVehiculo)
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Revisa los datos del registro.",
        );
      }

      const motorizado = ["moto", "carro"].includes(tipoVehiculo);

      if (
        (motorizado && !/^[A-Z]{3}[0-9]{2}[A-Z0-9]$/.test(placa)) ||
        (!motorizado && placa !== "")
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Revisa la placa del vehiculo.",
        );
      }


      const usuario = await getAuth().getUser(uid);

      if (
        usuario.disabled ||
        !usuario.emailVerified ||
        !usuario.email ||
        usuario.email !== token.email ||
        !usuario.providerData.some((p) => p.providerId === "password")
      ) {
        throw new HttpsError(
            "permission-denied",
            "La cuenta no cumple los requisitos.",
        );
      }

      const aspiranteRef = db.collection(
          "aspirantes_mensajeros",
      ).doc(uid);

      const clienteRef = db.collection("clientes").doc(uid);
      const mensajeroRef = db.collection("mensajeros").doc(uid);

      return db.runTransaction(async (transaccion) => {
        const [aspirante, cliente, mensajero] = await Promise.all([
          transaccion.get(aspiranteRef),
          transaccion.get(clienteRef),
          transaccion.get(mensajeroRef),
        ]);

        if (cliente.exists || mensajero.exists) {
          throw new HttpsError(
              "failed-precondition",
              "Esta cuenta ya tiene un perfil registrado.",
          );
        }

        if (aspirante.exists) {
          if (
            aspirante.data().uid !== uid ||
            aspirante.data().estadoCuenta !== "pendiente"
          ) {
            throw new HttpsError(
                "failed-precondition",
                "La solicitud ya fue procesada.",
            );
          }

          return {
            exitoso: true,
            creado: false,
            estadoCuenta: "pendiente",
          };
        }

        throw new HttpsError(
            "permission-denied",
            "Debes solicitar una inscripcion y esperar la autorizacion " +
            "del administrador.",
        );
      });
    },
);

// STUDIO70_CONSENTIMIENTO_APP_CHECK_V1

/**
 * Identifica la aplicacion mediante App Check.
 * @param {Object} request Solicitud callable.
 * @return {Object} Politica aplicable.
 */
function politicaConsentimientoStudio70(request) {
  const appId = request.app && request.app.appId;

  const webId =
    "1:892111395423:web:ac78c7586c8c24868499ea";

  const androidId =
    "1:892111395423:android:be04eff76816304e8499ea";

  const iosId =
    "1:892111395423:ios:76e9f31929b58ca78499ea";

  if (appId === webId) {
    return {origen: "web", obligatorio: true};
  }

  if (appId === androidId) {
    return {origen: "android", obligatorio: false};
  }

  if (appId === iosId) {
    return {origen: "ios", obligatorio: true};
  }

  // El envoltorio operativo verifica tambien el entorno.
  // No se permite esta excepcion en produccion.
  if (!appId && esEmuladorAppCheckStudio70()) {
    return {origen: "emulador", obligatorio: false};
  }

  throw new HttpsError(
      "permission-denied",
      "Aplicacion no autorizada.",
  );
}

// STUDIO70_EVIDENCIA_LEGAL_V1

/**
 * Valida la aceptacion legal declarada por el usuario.
 * @param {*} valor Consentimiento recibido.
 * @param {Object} request Solicitud de Firebase.
 * @return {?Object} Consentimiento validado.
 */
function validarConsentimientoLegalStudio70(valor, request) {
  const politica = politicaConsentimientoStudio70(request);
  // Compatibilidad temporal con clientes anteriores.
  if (valor === undefined) {
    if (politica.obligatorio) {
      throw new HttpsError(
          "invalid-argument",
          "Debes aceptar los documentos legales.",
      );
    }

    return null;
  }

  const campos = [
    "terminosAceptados",
    "privacidadAceptada",
    "versionTerminos",
    "versionPrivacidad",
  ];

  if (
    !valor ||
    typeof valor !== "object" ||
    Array.isArray(valor) ||
    Object.keys(valor).length !== campos.length ||
    Object.keys(valor).some((clave) => !campos.includes(clave)) ||
    valor.terminosAceptados !== true ||
    valor.privacidadAceptada !== true ||
    valor.versionTerminos !== "1.0" ||
    valor.versionPrivacidad !== "1.0"
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Consentimiento legal invalido.",
    );
  }

  return {
    terminosAceptados: true,
    privacidadAceptada: true,
    versionTerminos: "1.0",
    versionPrivacidad: "1.0",
  };
}

exports.registrarCliente = onCallProtegidaStudio70(
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const uid = request.auth.uid;
      const token = request.auth.token;

      if (uid === "0kNQGzNnWnSGykVKbHrvgGTA1KR2") {
        throw new HttpsError(
            "permission-denied",
            "Cuenta administrativa no autorizada.",
        );
      }

      if (
        token.firebase?.sign_in_provider !== "password" ||
        token.email_verified !== true
      ) {
        throw new HttpsError(
            "failed-precondition",
            "Debes verificar tu correo electronico.",
        );
      }

      const datos = request.data;

      if (
        !datos ||
        typeof datos !== "object" ||
        Array.isArray(datos) ||
        Object.keys(datos).some(
            (clave) =>
              !["nombre", "telefono", "consentimientoLegal"].includes(clave),
        )
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Datos de registro invalidos.",
        );
      }

      const consentimientoLegal =
          validarConsentimientoLegalStudio70(
              datos.consentimientoLegal, request);

      const nombre = typeof datos.nombre === "string" ?
        datos.nombre.trim() : "";

      const telefono = typeof datos.telefono === "string" ?
        datos.telefono.trim() : "";

      const tieneCaracteresControl = Array.from(nombre).some(
          (caracter) => {
            const codigo = caracter.charCodeAt(0);
            return codigo < 32 || codigo === 127;
          },
      );

      if (
        nombre.length < 3 ||
        nombre.length > 100 ||
        tieneCaracteresControl ||
        !/^3[0-9]{9}$/.test(telefono)
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Nombre o telefono invalido.",
        );
      }

      const usuario = await getAuth().getUser(uid);

      if (
        usuario.disabled ||
        !usuario.emailVerified ||
        !usuario.email ||
        usuario.email !== token.email
      ) {
        throw new HttpsError(
            "permission-denied",
            "Cuenta no autorizada.",
        );
      }

      const clienteRef = db.collection("clientes").doc(uid);
      const mensajeroRef = db.collection("mensajeros").doc(uid);

      return db.runTransaction(async (transaction) => {
        const mensajero = await transaction.get(mensajeroRef);
        const cliente = await transaction.get(clienteRef);
        const aspirante = await transaction.get(
            db.collection("aspirantes_mensajeros").doc(uid),
        );

        if (aspirante.exists) {
          throw new HttpsError(
              "failed-precondition",
              "Esta cuenta tiene una solicitud de mensajero.",
          );
        }

        if (mensajero.exists) {
          throw new HttpsError(
              "permission-denied",
              "Cuenta de mensajero no autorizada.",
          );
        }

        if (cliente.exists) {
          if (
            cliente.data().uid !== uid ||
            cliente.data().activo !== true
          ) {
            throw new HttpsError(
                "permission-denied",
                "Perfil de cliente no autorizado.",
            );
          }

          return {
            exitoso: true,
            creado: false,
          };
        }

        if (consentimientoLegal) {
          const evidenciaRef = db.collection(
              "consentimientos_legales",
          ).doc("registro_" + uid + "_v1");

          transaction.create(evidenciaRef, {
            ...consentimientoLegal,
            origen: politicaConsentimientoStudio70(request).origen,
            usuarioId: uid,
            tipo: "registro_cliente",
            fechaAceptacion: FieldValue.serverTimestamp(),
          });
        }

        transaction.create(clienteRef, {
          uid: uid,
          nombre: nombre,
          telefono: telefono,
          correo: usuario.email,
          activo: true,
          fechaCreacion: FieldValue.serverTimestamp(),
          ultimaActualizacion: FieldValue.serverTimestamp(),
        });

        return {
          exitoso: true,
          creado: true,
        };
      });
    },
);

exports.cotizarServicio = onCallProtegidaStudio70(
    {

      secrets: [googleRoutesApiKey],
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    async (request) => {
    // VALIDAR AUTENTICACION
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const datos = request.data || {};

      const origenId = datos.origen?.placeId;
      const destinoId = datos.destino?.placeId;

      // VALIDAR IDENTIFICADORES DE GOOGLE PLACES
      if (typeof origenId !== "string" ||
      typeof destinoId !== "string" ||
      !origenId.trim() ||
      !destinoId.trim() ||
      origenId.length > 300 ||
      destinoId.length > 300) {
        throw new HttpsError(
            "invalid-argument",
            "Selecciona las direcciones desde Google Maps.",
        );
      }

      try {
      // CONTROLAR CONSUMO ANTES DE CONSULTAR GOOGLE
        await controlarConsumo(request.auth.uid);

        // VERIFICAR UBICACIONES DESDE EL SERVIDOR
        const [origen, destino] = await Promise.all([
          verificarUbicacion(origenId),
          verificarUbicacion(destinoId),
        ]);

        const url = "https://routes.googleapis.com/" +
        "directions/v2:computeRoutes";

        const respuesta = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(await obtenerCabecerasRoutesOperativas()),
            "X-Goog-FieldMask":
            "routes.distanceMeters,routes.duration," +
            "routes.polyline.encodedPolyline",
          },
          body: JSON.stringify({
            origin: {
              location: {
                latLng: {
                  latitude: origen.latitud,
                  longitude: origen.longitud,
                },
              },
            },
            destination: {
              location: {
                latLng: {
                  latitude: destino.latitud,
                  longitude: destino.longitud,
                },
              },
            },
            travelMode: "TWO_WHEELER",
            computeAlternativeRoutes: false,
            polylineQuality: "OVERVIEW",
            polylineEncoding: "ENCODED_POLYLINE",
            languageCode: "es",
            units: "METRIC",
          }),
          signal: AbortSignal.timeout(10000),
        });

        if (!respuesta.ok) {
          logger.error("Error de Google Routes", {
            status: respuesta.status,
          });

          throw new HttpsError(
              "internal",
              "No fue posible calcular la ruta.",
          );
        }

        const resultado = await respuesta.json();

        if (!resultado.routes ||
        resultado.routes.length === 0) {
          throw new HttpsError(
              "not-found",
              "No se encontro una ruta disponible.",
          );
        }

        const ruta = resultado.routes[0];

        const metros = ruta.distanceMeters;

        if (!Number.isInteger(metros) || metros < 0) {
          throw new HttpsError(
              "internal",
              "Distancia de ruta no valida.",
          );
        }

        const kilometros = metros / 1000;

        // OBTENER GEOMETRIA DE LA RUTA
        const polyline = ruta.polyline ?
        ruta.polyline.encodedPolyline || "" : "";

        // CALCULAR PRECIO
        const precioTotal = Math.round(
            kilometros * PRECIO_KILOMETRO,
        );

        if (!Number.isSafeInteger(precioTotal) || precioTotal <= 0) {
          throw new HttpsError(
              "failed-precondition",
              "La ruta es demasiado corta para generar una tarifa valida.",
          );
        }

        // CALCULAR COMISION STUDIO 70
        const comisionEmpresa = Math.round(
            precioTotal * COMISION_EMPRESA,
        );

        // CALCULAR GANANCIA DEL MENSAJERO
        const gananciaMensajero =
        precioTotal - comisionEmpresa;
        // CREAR COTIZACION SEGURA
        const cotizacionRef = db.collection(
            "cotizaciones",
        ).doc();

        const vencimiento = Timestamp.fromMillis(
            Date.now() +
        VIGENCIA_COTIZACION_MINUTOS * 60 * 1000,
        );

        await cotizacionRef.set({
          usuarioId: request.auth.uid,

          origen: {
            placeId: origen.placeId,
            direccion: origen.direccion,
            latitud: origen.latitud,
            longitud: origen.longitud,
            municipio: origen.municipio,
            barrio: origen.barrio,
            departamento: origen.departamento,
          },

          destino: {
            placeId: destino.placeId,
            direccion: destino.direccion,
            latitud: destino.latitud,
            longitud: destino.longitud,
            municipio: destino.municipio,
            barrio: destino.barrio,
            departamento: destino.departamento,
          },

          distanciaMetros: metros,
          distanciaKm: kilometros,
          duracion: ruta.duration || null,

          precioTotal: precioTotal,
          comisionEmpresa: comisionEmpresa,
          gananciaMensajero: gananciaMensajero,

          moneda: "COP",
          estado: "vigente",
          utilizada: false,

          fechaCreacion: FieldValue.serverTimestamp(),
          fechaVencimiento: vencimiento,
        });

        return {
          exitoso: true,
          cotizacionId: cotizacionRef.id,
          fechaVencimiento: vencimiento.toMillis(),
          distanciaMetros: metros,
          distanciaKm: kilometros,
          duracion: ruta.duration || null,
          precioTotal: precioTotal,
          comisionEmpresa: comisionEmpresa,
          gananciaMensajero: gananciaMensajero,
          moneda: "COP",
          polyline: polyline,
        };
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error("Error al calcular cotizacion", {
          tipo: error.name,
        });

        throw new HttpsError(
            "internal",
            "No se pudo calcular el servicio.",
        );
      }
    },
);
// COTIZACION SEGURA DE COMBOS - SOLO DEMO AUTORIZADA

const cotizarComboServicioInterno = crearCotizarCombo({
  db,
  HttpsError,

  verificarEntorno: () => verificarFuncionesOperativas(db),

  verificarUbicacion,

  controlarConsumo,

  cabeceras: obtenerCabecerasRoutesOperativas,

  fetchFn: fetch,

  serverTimestamp: () => FieldValue.serverTimestamp(),

  timestamp: (ms) => Timestamp.fromMillis(ms),
});

exports.cotizarComboServicio = onCallProtegidaStudio70(
    {
      secrets: [googleRoutesApiKey],
      timeoutSeconds: 60,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 5,
    },
    cotizarComboServicioInterno,
);


const rutaMensajeroStudio70 = require("./ruta_mensajero_v1")
    .crearRuta({
      db,
      verificarEntorno: () => verificarFuncionesOperativas(db),
      controlarConsumo: controlarConsumoRutas,
      cabeceras: obtenerCabecerasRoutesOperativas,
      fetchFn: fetch,
    });

exports.consultarRutaMensajero = onCallProtegidaStudio70(
    {
      secrets: [googleRoutesApiKey],
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 5,
    },
    rutaMensajeroStudio70,
);
// CONFIRMACION DE COMBOS V2 - UNA SOLA SOLICITUD
exports.confirmarComboServicio = onCallProtegidaStudio70(
    {
      timeoutSeconds: 60,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 5,
    },
    async (request) => {
      const uid = request.auth?.uid;
      if (
        !uid ||
        request.auth.token?.firebase?.sign_in_provider !== "password" ||
          request.auth.token?.email_verified !== true) {
        throw new HttpsError("unauthenticated",
            "Inicia sesion con tu cuenta verificada.");
      }
      combosServiciosV2.exigirDemo(
          {versionCombo: request.data?.versionCombo},
          db,
      );
      const datos = request.data || {};
      if (datos.modalidad !== "combo" || datos.versionCombo !== 1 ||
          datos.versionContactos !== 1 ||
          typeof datos.cotizacionId !== "string" ||
          !/^[A-Za-z0-9]{20}$/.test(datos.cotizacionId)) {
        throw new HttpsError("invalid-argument", "Datos del combo invalidos.");
      }
      let metodoPago;
      try {
        metodoPago = motorPagosClientesStudio70.metodoPago(datos);
      } catch (_) {
        throw new HttpsError("invalid-argument", "Metodo de pago invalido.");
      }
      const consentimientoLegal = validarConsentimientoLegalStudio70(
          datos.consentimientoLegal, request);
      const validarTexto = (v, max) => typeof v === "string" &&
        v.trim().length > 0 && v.trim().length <= max;
      if (!validarTexto(datos.nombreRemitente, 100) ||
          !validarTexto(datos.telefonoRemitente, 30) ||
          !/^\+?[0-9]{7,15}$/.test(
              datos.telefonoRemitente.replace(/[\s()-]/g, ""),
          )) {
        throw new HttpsError(
            "invalid-argument",
            "Datos del remitente invalidos.",
        );
      }
      const informacion = {
        nombre: datos.nombre,
        telefono: datos.telefono,
        descripcion: datos.descripcion,
      };
      const contactos = {
        nombreReceptorAutorizado: datos.nombreReceptorAutorizado,
      };
      const cotizacionRef = db.collection("cotizaciones_combos_v2")
          .doc(datos.cotizacionId);
      const solicitudRef = db.collection("solicitudes").doc();
      const rastreoRef = db.collection("rastreo").doc(solicitudRef.id);
      const disponibleRef = db
          .collection("servicios_disponibles")
          .doc(solicitudRef.id);
      try {
        return await db.runTransaction(async (transaction) => {
          const [quoteSnap, perfilSnap] = await Promise.all([
            transaction.get(cotizacionRef),
            transaction.get(db.collection("clientes").doc(uid)),
          ]);
          if (!quoteSnap.exists) {
            throw new HttpsError(
                "not-found",
                "Cotizacion combo no encontrada.",
            );
          }
          if (!perfilSnap.exists || perfilSnap.data().activo !== true ||
              perfilSnap.data().uid !== uid) {
            throw new HttpsError(
                "permission-denied",
                "Cuenta de cliente no habilitada.",
            );
          }
          const cotizacion = quoteSnap.data();
          if (cotizacion.usuarioId !== uid) {
            throw new HttpsError(
                "permission-denied",
                "Cotizacion ajena.",
            );
          }
          if (cotizacion.utilizada === true) {
            if (cotizacion.solicitudId &&
                (cotizacion.metodoPago || "efectivo") === metodoPago) {
              return {exitoso: true, solicitudId: cotizacion.solicitudId,
                codigoRastreo: cotizacion.solicitudId, pedidoExistente: true,
                precioTotal: cotizacion.precioTotal};
            }
            throw new HttpsError(
                "already-exists",
                "Cotizacion combo ya utilizada.",
            );
          }
          if (cotizacion.estado !== "vigente" || !cotizacion.fechaVencimiento ||
              cotizacion.fechaVencimiento.toMillis() <= Date.now()) {
            throw new HttpsError(
                "failed-precondition",
                "Cotizacion combo vencida.",
            );
          }
          let preparados;
          try {
            combosServiciosV2.verificarTarifa(cotizacion);
            preparados = combosServiciosV2.preparar(
                cotizacion, datos, informacion, contactos);
          } catch (error) {
            if (error instanceof HttpsError) throw error;
            throw new HttpsError(
                "invalid-argument",
                "Contactos o tarifa del combo invalidos.",
            );
          }
          if (metodoPago === "billetera") {
            await pagosClientesStudio70.reservar(transaction, {
              uid, servicioId: solicitudRef.id, cotizacion, auth: request.auth,
            });
          }
          if (consentimientoLegal) {
            const evidenciaRef = db.collection("consentimientos_legales")
                .doc("pedido_" + solicitudRef.id + "_v1");
            transaction.create(evidenciaRef, {
              ...consentimientoLegal,
              origen: politicaConsentimientoStudio70(request).origen,
              usuarioId: uid, solicitudId: solicitudRef.id,
              tipo: "confirmacion_pedido",
              fechaAceptacion: FieldValue.serverTimestamp(),
            });
          }
          const primera = preparados.entregas[0];
          const solicitud = {
            ...preparados,
            versionEvidencias: 1,
            usuarioId: uid,
            cotizacionId: datos.cotizacionId,
            nombreRemitente: datos.nombreRemitente.trim(),
            telefonoRemitente: datos.telefonoRemitente.trim(),
            nombre: primera.nombre,
            telefono: primera.telefono,
            descripcion: primera.descripcion,
            nombreReceptorAutorizado: primera.nombreReceptorAutorizado,
            origen: cotizacion.origen,
            destino: primera.destino,
            direccionRecogida: cotizacion.origen.direccion,
            direccionEntrega: primera.destino.direccion,
            municipioRecogida: cotizacion.origen.municipio,
            barrioRecogida: cotizacion.origen.barrio,
            departamentoRecogida: cotizacion.origen.departamento,
            municipioEntrega: primera.destino.municipio,
            barrioEntrega: primera.destino.barrio,
            departamentoEntrega: primera.destino.departamento,
            distanciaMetros: cotizacion.distanciaMetros,
            distanciaKm: cotizacion.distanciaKm,
            duracion: cotizacion.duracion,
            precioTotal: cotizacion.precioTotal,
            comisionEmpresa: cotizacion.comisionEmpresa,
            gananciaMensajero: cotizacion.gananciaMensajero,
            moneda: "COP",
            ...(metodoPago === "billetera" ? {
              metodoPago: "billetera",
              cobrarAlCliente: false,
            } : {}),
            estado: "pendiente",
            mensajeroId: null,
            fechaCreacion: FieldValue.serverTimestamp(),
            ultimaActualizacion: FieldValue.serverTimestamp(),
          };
          transaction.create(solicitudRef, solicitud);
          const primeraDestino = primera.destino;
          transaction.create(disponibleRef, {
            modalidad: "combo", versionCombo: 1,
            solicitudId: solicitudRef.id,
            cantidadEntregas: preparados.cantidadEntregas,
            direccionRecogida: cotizacion.origen.direccion,
            direccionEntrega: primeraDestino.direccion,
            municipioRecogida: cotizacion.origen.municipio,
            barrioRecogida: cotizacion.origen.barrio,
            municipioEntrega: primeraDestino.municipio,
            barrioEntrega: primeraDestino.barrio,
            origenAproximado: {
              latitud: Number(cotizacion.origen.latitud.toFixed(2)),
              longitud: Number(cotizacion.origen.longitud.toFixed(2)),
            },
            destinoAproximado: {
              latitud: Number(primeraDestino.latitud.toFixed(2)),
              longitud: Number(primeraDestino.longitud.toFixed(2)),
            },
            entregasResumen: preparados.entregas.map((e) => ({
              orden: e.orden, zona: e.zona, precio: e.precio,
              direccion: e.destino.direccion,
            })),
            distanciaMetros: cotizacion.distanciaMetros,
            distanciaKm: cotizacion.distanciaKm,
            duracion: cotizacion.duracion,
            precioTotal: cotizacion.precioTotal,
            gananciaMensajero: cotizacion.gananciaMensajero,
            moneda: "COP", estado: "disponible",
            fechaCreacion: FieldValue.serverTimestamp(),
          });
          transaction.create(rastreoRef, {
            modalidad: "combo", versionCombo: 1,
            estado: "pendiente", entregaActual: 1,
            cantidadEntregas: preparados.cantidadEntregas,
            direccionRecogida: cotizacion.origen.direccion,
            direccionEntrega: primeraDestino.direccion,
            origen: cotizacion.origen, destino: primeraDestino,
            fechaCreacion: FieldValue.serverTimestamp(),
            ultimaActualizacion: FieldValue.serverTimestamp(),
          });
          transaction.update(cotizacionRef, {
            utilizada: true, estado: "utilizada",
            metodoPago, solicitudId: solicitudRef.id,
            fechaUtilizacion: FieldValue.serverTimestamp(),
          });
          return {exitoso: true, solicitudId: solicitudRef.id,
            codigoRastreo: solicitudRef.id, pedidoExistente: false,
            precioTotal: cotizacion.precioTotal};
        });
      } catch (error) {
        if (error instanceof HttpsError) throw error;
        logger.error("Error al confirmar combo", {tipo: error.name});
        throw new HttpsError("internal", "No fue posible confirmar el combo.");
      }
    },
);

// CONFIRMACION SEGURA DE SERVICIOS
exports.confirmarServicio = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const datos = request.data || {};
      const uid = request.auth.uid;

      let metodoPago;
      try {
        metodoPago = motorPagosClientesStudio70.metodoPago(datos);
      } catch (_) {
        throw new HttpsError(
            "invalid-argument",
            "Metodo de pago invalido.",
        );
      }

      const consentimientoLegal =
          validarConsentimientoLegalStudio70(
              datos.consentimientoLegal, request);

      const cotizacionId = datos.cotizacionId;

      if (typeof cotizacionId !== "string" ||
      !/^[a-zA-Z0-9]{20}$/.test(cotizacionId)) {
        throw new HttpsError(
            "invalid-argument",
            "La cotizacion no es valida.",
        );
      }

      const campos = {
        nombre: 100,
        telefono: 30,
        descripcion: 500,
      };

      const informacion = {};

      for (const [campo, limite] of Object.entries(campos)) {
        const valor = datos[campo];

        if (typeof valor !== "string" ||
        valor.trim().length === 0 ||
        valor.trim().length > limite) {
          throw new HttpsError(
              "invalid-argument",
              "Revisa el campo: " + campo,
          );
        }

        informacion[campo] = valor.trim();
      }

      const cotizacionRef = db.collection(
          "cotizaciones",
      ).doc(cotizacionId);

      const solicitudRef = db.collection(
          "solicitudes",
      ).doc();

      const rastreoRef = db.collection(
          "rastreo",
      ).doc(solicitudRef.id);

      try {
        const resultado = await db.runTransaction(
            async (transaction) => {
              const documento = await transaction.get(
                  cotizacionRef,
              );

              if (!documento.exists) {
                throw new HttpsError(
                    "not-found",
                    "La cotizacion no existe.",
                );
              }

              const cotizacion = documento.data();

              // VALIDAR PROPIETARIO
              if (cotizacion.usuarioId !== uid) {
                throw new HttpsError(
                    "permission-denied",
                    "Esta cotizacion no te pertenece.",
                );
              }

              // EVITAR PEDIDOS DUPLICADOS
              if (cotizacion.utilizada === true) {
                if (cotizacion.solicitudId) {
                  if ((cotizacion.metodoPago || "efectivo") !== metodoPago) {
                    throw new HttpsError(
                        "failed-precondition",
                        "La cotizacion ya tiene otro metodo de pago.",
                    );
                  }
                  return {
                    exitoso: true,
                    solicitudId: cotizacion.solicitudId,
                    codigoRastreo: cotizacion.solicitudId,
                    pedidoExistente: true,
                    precioTotal: cotizacion.precioTotal,
                  };
                }

                throw new HttpsError(
                    "already-exists",
                    "Esta cotizacion ya fue utilizada.",
                );
              }

              // VALIDAR VIGENCIA
              if (cotizacion.estado !== "vigente" ||
            !cotizacion.fechaVencimiento ||
            cotizacion.fechaVencimiento.toMillis() <=
            Date.now()) {
                throw new HttpsError(
                    "failed-precondition",
                    "La cotizacion vencio. Cotiza nuevamente.",
                );
              }

              // VALIDAR PRECIO ORIGINAL
              if (!Number.isSafeInteger(cotizacion.precioTotal) ||
            cotizacion.precioTotal <= 0) {
                throw new HttpsError(
                    "failed-precondition",
                    "El precio de la cotizacion no es valido.",
                );
              }

              if (metodoPago === "billetera") {
                await pagosClientesStudio70.reservar(transaction, {
                  uid,
                  servicioId: solicitudRef.id,
                  cotizacion,
                  auth: request.auth,
                });
              }

              // CREAR SOLICITUD PRIVADA
              if (consentimientoLegal) {
                const evidenciaRef = db.collection(
                    "consentimientos_legales",
                ).doc("pedido_" + solicitudRef.id + "_v1");

                transaction.create(evidenciaRef, {
                  ...consentimientoLegal,
                  origen: politicaConsentimientoStudio70(request).origen,
                  usuarioId: uid,
                  solicitudId: solicitudRef.id,
                  tipo: "confirmacion_pedido",
                  fechaAceptacion: FieldValue.serverTimestamp(),
                });
              }

              transaction.create(solicitudRef, {
                ...(process.env.GCLOUD_PROJECT ===
                  "demo-studio70-mejoras" &&
                  process.env.FUNCTIONS_EMULATOR === "true" &&
                  process.env.FIRESTORE_EMULATOR_HOST &&
                  process.env.FIREBASE_AUTH_EMULATOR_HOST ? {
                    versionEvidencias: 1,
                  } : {}),
                ...(metodoPago === "billetera" ? {
                  metodoPago: "billetera",
                  cobrarAlCliente: false,
                } : {}),
                usuarioId: uid,
                cotizacionId: cotizacionId,

                nombre: informacion.nombre,
                telefono: informacion.telefono,
                descripcion: informacion.descripcion,
                municipioRecogida: cotizacion.origen.municipio,
                barrioRecogida: cotizacion.origen.barrio,
                departamentoRecogida: cotizacion.origen.departamento,

                municipioEntrega: cotizacion.destino.municipio,
                barrioEntrega: cotizacion.destino.barrio,
                departamentoEntrega: cotizacion.destino.departamento,

                direccionRecogida: cotizacion.origen.direccion,
                direccionEntrega: cotizacion.destino.direccion,


                origen: cotizacion.origen,
                destino: cotizacion.destino,

                distanciaMetros:
              cotizacion.distanciaMetros,

                distanciaKm:
              cotizacion.distanciaKm,

                duracion: cotizacion.duracion,

                precioTotal: cotizacion.precioTotal,

                comisionEmpresa:
              cotizacion.comisionEmpresa,

                gananciaMensajero:
              cotizacion.gananciaMensajero,

                moneda: "COP",
                estado: "pendiente",
                mensajeroId: null,

                fechaCreacion:
              FieldValue.serverTimestamp(),

                ultimaActualizacion:
              FieldValue.serverTimestamp(),
              });
              // PUBLICAR SERVICIO DISPONIBLE PARA MENSAJEROS

              const servicioDisponibleRef = db.collection(
                  "servicios_disponibles",
              ).doc(solicitudRef.id);

              transaction.create(servicioDisponibleRef, {
                ...(metodoPago === "billetera" ? {
                  metodoPago: "billetera",
                  cobrarAlCliente: false,
                } : {}),
                solicitudId: solicitudRef.id,
                direccionRecogida: cotizacion.origen.direccion,
                direccionEntrega: cotizacion.destino.direccion,
                municipioRecogida: cotizacion.origen.municipio,
                barrioRecogida: cotizacion.origen.barrio,
                departamentoRecogida: cotizacion.origen.departamento,

                municipioEntrega: cotizacion.destino.municipio,
                barrioEntrega: cotizacion.destino.barrio,
                departamentoEntrega: cotizacion.destino.departamento,
                origenAproximado: {
                  latitud: Number(
                      cotizacion.origen.latitud.toFixed(2),
                  ),
                  longitud: Number(
                      cotizacion.origen.longitud.toFixed(2),
                  ),
                },

                destinoAproximado: {
                  latitud: Number(
                      cotizacion.destino.latitud.toFixed(2),
                  ),
                  longitud: Number(
                      cotizacion.destino.longitud.toFixed(2),
                  ),
                },

                distanciaKm: cotizacion.distanciaKm,
                distanciaMetros: cotizacion.distanciaMetros,
                duracion: cotizacion.duracion,

                precioTotal: cotizacion.precioTotal,
                gananciaMensajero: cotizacion.gananciaMensajero,

                moneda: "COP",
                estado: "disponible",

                fechaCreacion: FieldValue.serverTimestamp(),
              });
              // CREAR RASTREO
              transaction.create(rastreoRef, {
                estado: "pendiente",

                fechaCreacion:
              FieldValue.serverTimestamp(),

                ultimaActualizacion:
              FieldValue.serverTimestamp(),
              });

              // MARCAR COTIZACION COMO UTILIZADA
              transaction.update(cotizacionRef, {
                ...(metodoPago === "billetera" ? {
                  metodoPago: "billetera",
                } : {}),
                utilizada: true,
                estado: "utilizada",
                solicitudId: solicitudRef.id,

                fechaUtilizacion:
              FieldValue.serverTimestamp(),
              });

              return {
                exitoso: true,
                solicitudId: solicitudRef.id,
                codigoRastreo: solicitudRef.id,
                pedidoExistente: false,
                precioTotal: cotizacion.precioTotal,
              };
            },
        );

        return resultado;
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error("Error al confirmar servicio", {
          tipo: error.name,
        });

        throw new HttpsError(
            "internal",
            "No fue posible confirmar el servicio.",
        );
      }
    },
);
// ACEPTAR SERVICIO - SISTEMA STUDIO 70

exports.aceptarServicio = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    async (request) => {
    // VALIDAR AUTENTICACION

      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const uid = request.auth.uid;
      const datos = request.data || {};
      const servicioId = datos.servicioId;

      // VALIDAR IDENTIFICADOR DEL SERVICIO

      if (typeof servicioId !== "string" ||
      !/^[a-zA-Z0-9]{20}$/.test(servicioId)) {
        throw new HttpsError(
            "invalid-argument",
            "El servicio no es valido.",
        );
      }

      const mensajeroRef = db.collection(
          "mensajeros",
      ).doc(uid);

      const servicioRef = db.collection(
          "servicios_disponibles",
      ).doc(servicioId);

      const solicitudRef = db.collection(
          "solicitudes",
      ).doc(servicioId);

      const rastreoRef = db.collection(
          "rastreo",
      ).doc(servicioId);

      try {
        const resultado = await db.runTransaction(
            async (transaction) => {
              // LEER DOCUMENTOS

              const mensajeroSnap =
            await transaction.get(mensajeroRef);

              const servicioSnap =
            await transaction.get(servicioRef);

              const solicitudSnap =
            await transaction.get(solicitudRef);

              const rastreoSnap =
            await transaction.get(rastreoRef);

              // VALIDAR MENSAJERO

              if (!mensajeroSnap.exists) {
                throw new HttpsError(
                    "permission-denied",
                    "No estas registrado como mensajero.",
                );
              }

              const mensajero = mensajeroSnap.data();

              if (mensajero.activo !== true ||
            mensajero.rol !== "mensajero") {
                throw new HttpsError(
                    "permission-denied",
                    "Tu cuenta no esta habilitada.",
                );
              }

              // VALIDAR SOLICITUD

              if (!solicitudSnap.exists ||
            !rastreoSnap.exists) {
                throw new HttpsError(
                    "not-found",
                    "El servicio no existe.",
                );
              }

              const solicitud = solicitudSnap.data();

              // EVITAR DUPLICADOS POR REINTENTOS

              if (solicitud.mensajeroId === uid &&
            solicitud.estado === "asignado") {
                return {
                  exitoso: true,
                  servicioId: servicioId,
                  estado: "asignado",
                  pedidoExistente: true,
                };
              }

              // VALIDAR COMPATIBILIDAD DEL CLIENTE
              if (datos.versionMultiservicio !== 1) {
                throw new HttpsError(
                    "failed-precondition",
                    "Actualiza STUDIO 70 para aceptar nuevos servicios.",
                );
              }

              // VALIDAR DISPONIBILIDAD DEL MENSAJERO

              const {
                tieneCapacidad,
                agregarServicioActivo,
                camposServiciosActivos,
              } = require("./capacidad_mensajeros");

              if (mensajero.disponible !== true ||
                  !tieneCapacidad(mensajero)) {
                throw new HttpsError(
                    "failed-precondition",
                    "No estas disponible para otro servicio.",
                );
              }
              // VALIDAR CONEXION GPS DEL MENSAJERO

              const ubicacionRef = db.collection(
                  "ubicaciones_mensajeros",
              ).doc(uid);

              const ubicacionSnap =
    await transaction.get(ubicacionRef);

              const ultimaUbicacion = ubicacionSnap.exists ?
    ubicacionSnap.data().ultimaActualizacion :
    null;

              if (!(ultimaUbicacion instanceof Timestamp)) {
                throw new HttpsError(
                    "failed-precondition",
                    "Activa tu GPS antes de aceptar un servicio.",
                );
              }

              const antiguedadGPS =
    Date.now() - ultimaUbicacion.toMillis();

              if (antiguedadGPS < 0 ||
    antiguedadGPS > GPS_VIGENCIA_SEGUNDOS * 1000) {
                throw new HttpsError(
                    "failed-precondition",
                    "Tu GPS no esta actualizado. Verifica tu conexion.",
                );
              }
              // VALIDAR DISPONIBILIDAD DEL PEDIDO

              if (!servicioSnap.exists ||
            servicioSnap.data().estado !==
            "disponible") {
                throw new HttpsError(
                    "failed-precondition",
                    "Otro mensajero pudo aceptar el servicio.",
                );
              }

              if (solicitud.estado !== "pendiente" ||
            solicitud.mensajeroId != null) {
                throw new HttpsError(
                    "failed-precondition",
                    "El servicio ya no esta disponible.",
                );
              }

              if (solicitud.metodoPago === "billetera") {
                await pagosClientesStudio70.aceptar(transaction, {
                  servicioId,
                  solicitud,
                  mensajero,
                  versionPagos: datos.versionPagos,
                });
              } else {
              // COBRAR COMISION EN LA MISMA TRANSACCION
                const {debitar, validarComision} =
                require("./billetera_mensajeros");
                const walletRef = db.collection(
                    "billeteras_mensajeros",
                ).doc(uid);
                const movimientoRef = db.collection(
                    "movimientos_billetera",
                ).doc("comision_" + servicioId);
                const walletSnap = await transaction.get(walletRef);
                const movimientoSnap = await transaction.get(movimientoRef);
                if (movimientoSnap.exists) {
                  throw new HttpsError(
                      "failed-precondition",
                      "El servicio ya tiene un cobro registrado.",
                  );
                }
                let comision;
                let saldoPosterior;
                try {
                  comision = validarComision(
                      solicitud.precioTotal, solicitud.comisionEmpresa,
                  );
                  saldoPosterior = debitar(
                    walletSnap.exists ? walletSnap.data().saldo : 0,
                    comision,
                  );
                } catch (_) {
                  throw new HttpsError(
                      "failed-precondition",
                      "Saldo insuficiente o importes invalidos.",
                  );
                }
                transaction.set(walletRef, {
                  saldo: saldoPosterior,
                  ultimaActualizacion: FieldValue.serverTimestamp(),
                }, {merge: true});
                transaction.create(movimientoRef, {
                  mensajeroId: uid,
                  servicioId,
                  tipo: "comision",
                  monto: comision,
                  saldoPosterior,
                  fecha: FieldValue.serverTimestamp(),
                });
              }

              // ASIGNAR PEDIDO AL MENSAJERO

              transaction.update(solicitudRef, {
                mensajeroId: uid,
                estado: "asignado",

                fechaAsignacion:
              FieldValue.serverTimestamp(),

                ultimaActualizacion:
              FieldValue.serverTimestamp(),
              });

              // ACTUALIZAR RASTREO DEL CLIENTE

              transaction.update(rastreoRef, {
                estado: "asignado",

                ultimaActualizacion:
              FieldValue.serverTimestamp(),
              });

              // MARCAR MENSAJERO COMO OCUPADO

              const activos = agregarServicioActivo(
                  mensajero, servicioId,
              );

              transaction.update(mensajeroRef, {
                disponible: true,
                ...camposServiciosActivos(activos),
                ...require("./autorizacion_gps_multiservicio").
                    camposAutorizacionGps(
                        mensajero, activos,
                        servicioId, solicitud.usuarioId,
                    ),

                ultimaActualizacion:
              FieldValue.serverTimestamp(),
              });

              // RETIRAR SERVICIO DE LA LISTA

              transaction.delete(servicioRef);

              return {
                exitoso: true,
                servicioId: servicioId,
                estado: "asignado",
                pedidoExistente: false,
              };
            },
        );

        return resultado;
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error("Error al aceptar servicio", {
          tipo: error.name,
        });

        throw new HttpsError(
            "internal",
            "No fue posible aceptar el servicio.",
        );
      }
    },
);
// ACTUALIZAR ESTADO DEL SERVICIO

exports.actualizarEstadoServicio = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const uid = request.auth.uid;
      const datos = request.data || {};
      const servicioId = datos.servicioId;
      const nuevoEstado = datos.nuevoEstado;

      if (typeof servicioId !== "string" ||
      !/^[a-zA-Z0-9]{20}$/.test(servicioId)) {
        throw new HttpsError(
            "invalid-argument",
            "El servicio no es valido.",
        );
      }

      const estadosPermitidos = [
        "recogido",
        "en_camino",
        "entregado",
      ];

      if (!estadosPermitidos.includes(nuevoEstado)) {
        throw new HttpsError(
            "invalid-argument",
            "El estado no es valido.",
        );
      }

      const mensajeroRef = db.collection(
          "mensajeros",
      ).doc(uid);

      const solicitudRef = db.collection(
          "solicitudes",
      ).doc(servicioId);

      const rastreoRef = db.collection(
          "rastreo",
      ).doc(servicioId);

      try {
        return await db.runTransaction(
            async (transaction) => {
              const mensajeroSnap =
            await transaction.get(mensajeroRef);

              const solicitudSnap =
            await transaction.get(solicitudRef);

              const rastreoSnap =
            await transaction.get(rastreoRef);

              if (!mensajeroSnap.exists) {
                throw new HttpsError(
                    "permission-denied",
                    "No estas registrado como mensajero.",
                );
              }

              const mensajero = mensajeroSnap.data();

              if (mensajero.activo !== true ||
            mensajero.rol !== "mensajero") {
                throw new HttpsError(
                    "permission-denied",
                    "Tu cuenta no esta habilitada.",
                );
              }

              if (!solicitudSnap.exists ||
            !rastreoSnap.exists) {
                throw new HttpsError(
                    "not-found",
                    "El servicio no existe.",
                );
              }

              const solicitud = solicitudSnap.data();

              if (solicitud.mensajeroId !== uid) {
                throw new HttpsError(
                    "permission-denied",
                    "Este servicio no te pertenece.",
                );
              }

              // EVITAR DUPLICADOS POR REINTENTOS

              if (solicitud.estado === nuevoEstado) {
                return {
                  exitoso: true,
                  servicioId: servicioId,
                  estado: nuevoEstado,
                  yaActualizado: true,
                };
              }

              const {
                tieneServicioActivo,
                retirarServicioActivo,
                camposServiciosActivos,
              } = require("./capacidad_mensajeros");

              if (!tieneServicioActivo(mensajero, servicioId)) {
                throw new HttpsError(
                    "failed-precondition",
                    "Este no es tu servicio actual.",
                );
              }

              // VALIDAR ORDEN DE LOS ESTADOS

              const transiciones = {
                asignado: "recogido",
                recogido: "en_camino",
                en_camino: "entregado",
              };

              if (transiciones[solicitud.estado] !==
            nuevoEstado) {
                throw new HttpsError(
                    "failed-precondition",
                    "No puedes saltar etapas del servicio.",
                );
              }

              // STUDIO70_ESTADOS_EVIDENCIAS_V1
              await require("./proteccion_estados_evidencias").
                  exigirEvidencias({
                    db,
                    transaction,
                    servicioId,
                    solicitud,
                    nuevoEstado,
                  });

              if (solicitud.metodoPago === "billetera" &&
                  nuevoEstado === "entregado") {
                await pagosClientesStudio70.cerrar(transaction, {
                  servicioId,
                  solicitud,
                  nuevoEstado,
                });
              }

              const actualizacion = {
                estado: nuevoEstado,
                ultimaActualizacion:
              FieldValue.serverTimestamp(),
              };

              if (nuevoEstado === "recogido") {
                actualizacion.fechaRecogida =
              FieldValue.serverTimestamp();
              }

              if (nuevoEstado === "en_camino") {
                actualizacion.fechaEnCamino =
              FieldValue.serverTimestamp();
              }

              if (nuevoEstado === "entregado") {
                actualizacion.fechaEntrega =
              FieldValue.serverTimestamp();
              }

              // ACTUALIZAR SOLICITUD

              transaction.update(
                  solicitudRef,
                  actualizacion,
              );

              // ACTUALIZAR RASTREO DEL CLIENTE

              transaction.update(rastreoRef, {
                estado: nuevoEstado,
                ultimaActualizacion:
              FieldValue.serverTimestamp(),
              });

              // LIBERAR MENSAJERO AL FINALIZAR

              if (nuevoEstado === "entregado") {
                const activos = retirarServicioActivo(
                    mensajero, servicioId,
                );

                transaction.update(mensajeroRef, {
                  disponible: mensajero.activo === true &&
                    (mensajero.disponible === true ||
                    mensajero.serviciosActivosIds === undefined),
                  ...camposServiciosActivos(activos),
                  ...require("./autorizacion_gps_multiservicio").
                      camposAutorizacionGps(
                          mensajero, activos,
                          servicioId, solicitud.usuarioId,
                      ),
                  ultimaActualizacion:
                FieldValue.serverTimestamp(),
                });
              }

              return {
                exitoso: true,
                servicioId: servicioId,
                estado: nuevoEstado,
                yaActualizado: false,
              };
            },
        );
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error(
            "Error al actualizar estado del servicio",
            {
              tipo: error.name,
            },
        );

        throw new HttpsError(
            "internal",
            "No fue posible actualizar el servicio.",
        );
      }
    },
);
// AVANCE TRANSACCIONAL DE ENTREGAS COMBO V2
exports.completarEntregaCombo = onCallProtegidaStudio70(
    {timeoutSeconds: 60, memory: "512MiB", maxInstances: 3, concurrency: 5},
    async (request) => {
      const uid = request.auth?.uid;
      const datos = request.data || {};
      if (
        !uid ||
        request.auth.token?.firebase?.sign_in_provider !== "password" ||
          request.auth.token?.email_verified !== true) {
        throw new HttpsError(
            "unauthenticated",
            "Sesion de mensajero verificada requerida.",
        );
      }
      combosServiciosV2.exigirDemo({versionCombo: 1}, db);
      if (Object.keys(datos).sort().join(",") !==
          "nombreReceptorReal,ordenEntrega,servicioId" ||
          typeof datos.servicioId !== "string" ||
          !/^[A-Za-z0-9]{20}$/.test(datos.servicioId) ||
          !Number.isInteger(datos.ordenEntrega) ||
          datos.ordenEntrega < 1 || datos.ordenEntrega > 10 ||
          typeof datos.nombreReceptorReal !== "string" ||
          !datos.nombreReceptorReal.trim() ||
          datos.nombreReceptorReal.trim().length > 100) {
        throw new HttpsError(
            "invalid-argument",
            "Datos de entrega incorrectos.",
        );
      }
      const servicioId = datos.servicioId;
      const servicioRef = db.collection("solicitudes").doc(servicioId);
      const mensajeroRef = db.collection("mensajeros").doc(uid);
      const rastreoRef = db.collection("rastreo").doc(servicioId);
      try {
        return await db.runTransaction(async (transaction) => {
          const [mensajeroSnap, solicitudSnap, rastreoSnap] =
            await Promise.all([
              transaction.get(mensajeroRef), transaction.get(servicioRef),
              transaction.get(rastreoRef),
            ]);
          if (
            !mensajeroSnap.exists ||
            !solicitudSnap.exists ||
            !rastreoSnap.exists
          ) {
            throw new HttpsError(
                "not-found",
                "Servicio o mensajero no disponible.",
            );
          }
          const mensajero = mensajeroSnap.data();
          const solicitud = solicitudSnap.data();
          if (mensajero.activo !== true || mensajero.rol !== "mensajero" ||
              solicitud.mensajeroId !== uid) {
            throw new HttpsError(
                "permission-denied",
                "Servicio no pertenece al mensajero.",
            );
          }
          const {tieneServicioActivo} = require("./capacidad_mensajeros");
          if (!tieneServicioActivo(mensajero, servicioId)) {
            throw new HttpsError(
                "failed-precondition",
                "Servicio no activo para este mensajero.",
            );
          }
          combosServiciosV2.exigirDemo(solicitud, db);
          combosServiciosV2.validarProgreso(solicitud);
          const avance = combosServiciosV2.avanzar(solicitud, datos,
              FieldValue.serverTimestamp());
          if (avance.repetida) {
            return {exitoso: true, repetida: true, orden: avance.orden,
              estado: solicitud.estado, entregaActual: solicitud.entregaActual};
          }
          if (solicitud.estado !== "en_camino" ||
              datos.ordenEntrega !== solicitud.entregaActual) {
            throw new HttpsError(
                "failed-precondition",
                "La parada actual ha cambiado.",
            );
          }
          const tipo = "entrega_" + datos.ordenEntrega;
          const evidenciaRef = db
              .collection("evidencias_servicios")
              .doc(servicioId)
              .collection("fotografias").doc(tipo);
          const evidenciaSnap = await transaction.get(evidenciaRef);
          if (!evidenciaSnap.exists) {
            throw new HttpsError(
                "failed-precondition",
                "Falta la fotografia de esta entrega.",
            );
          }
          const evidencia = evidenciaSnap.data();
          const motorEvidencias = require("./evidencias_servicios");
          if (evidencia.version !== 1 || evidencia.estado !== "almacenada" ||
              evidencia.servicioId !== servicioId || evidencia.tipo !== tipo ||
              evidencia.mensajeroId !== uid ||
              evidencia.contentType !== "image/jpeg" ||
              !/^[a-f0-9]{64}$/.test(evidencia.sha256 || "") ||
              !/^[a-f0-9]{64}$/.test(evidencia.sha256Original || "") ||
              typeof evidencia.generacion !== "string" ||
              !/^[0-9]+$/.test(evidencia.generacion) ||
              !Number.isSafeInteger(evidencia.tamano) ||
              evidencia.tamano <= 0 ||
              evidencia.tamano > motorEvidencias.MAX_RESULTADO ||
              !Number.isSafeInteger(evidencia.ancho) ||
              !Number.isSafeInteger(evidencia.alto) ||
              evidencia.ancho <= 0 || evidencia.alto <= 0 ||
              evidencia.ancho > motorEvidencias.MAX_LADO ||
              evidencia.alto > motorEvidencias.MAX_LADO ||
              evidencia.rutaPrivada !==
                motorEvidencias.rutaPrivada(
                    servicioId, tipo, evidencia.sha256,
                ) ||
              typeof evidencia.fechaAlmacenamiento?.toMillis !== "function") {
            throw new HttpsError(
                "data-loss",
                "Fotografia de entrega inconsistente.",
            );
          }
          const proteccion = require("./proteccion_estados_evidencias");
          const solicitudSiguiente = {...solicitud, ...avance.campos,
            estado: avance.final ? "entregado" : "en_camino"};
          if (avance.final) {
            await proteccion.exigirEvidenciasCombo({
              db, transaction, servicioId, solicitud: solicitudSiguiente,
            });
            if (solicitud.metodoPago === "billetera") {
              await pagosClientesStudio70.cerrar(transaction, {
                servicioId,
                solicitud: solicitudSiguiente,
                nuevoEstado: "entregado",
              });
            }
          } else {
            await proteccion.exigirEvidencias({
              db, transaction, servicioId, solicitud, nuevoEstado: "en_camino",
            });
          }
          const actualizacion = {
            ...avance.campos,
            estado: solicitudSiguiente.estado,
            ultimaActualizacion: FieldValue.serverTimestamp(),
            ultimaEntregaCompletada: datos.ordenEntrega,
          };
          if (avance.final) {
            actualizacion.fechaEntrega =
              FieldValue.serverTimestamp();
          }
          transaction.update(servicioRef, actualizacion);
          transaction.update(rastreoRef, {
            estado: solicitudSiguiente.estado,
            destino: solicitudSiguiente.destino,
            direccionEntrega: solicitudSiguiente.direccionEntrega,
            municipioEntrega: solicitudSiguiente.municipioEntrega,
            barrioEntrega: solicitudSiguiente.barrioEntrega,
            entregaActual: solicitudSiguiente.entregaActual,
            entregasCompletadas: solicitudSiguiente.entregasCompletadas,
            ultimaActualizacion: FieldValue.serverTimestamp(),
          });
          if (avance.final) {
            const {retirarServicioActivo, camposServiciosActivos} =
              require("./capacidad_mensajeros");
            const activos = retirarServicioActivo(mensajero, servicioId);
            transaction.update(mensajeroRef, {
              disponible: mensajero.activo === true &&
                (mensajero.disponible === true ||
                  mensajero.serviciosActivosIds === undefined),
              ...camposServiciosActivos(activos),
              ...require("./autorizacion_gps_multiservicio")
                  .camposAutorizacionGps(
                      mensajero, activos, servicioId, solicitud.usuarioId),
              ultimaActualizacion: FieldValue.serverTimestamp(),
            });
          }
          return {exitoso: true, repetida: false, orden: avance.orden,
            final: avance.final, estado: solicitudSiguiente.estado,
            entregaActual: solicitudSiguiente.entregaActual,
            entregasCompletadas: solicitudSiguiente.entregasCompletadas};
        });
      } catch (error) {
        if (error instanceof HttpsError) throw error;
        logger.error("Error al completar entrega combo", {tipo: error.name});
        throw new HttpsError(
            "internal",
            "No fue posible completar la entrega.",
        );
      }
    },
);

/* EDITAR DATOS DEL MENSAJERO */

exports.editarMensajero = onCallProtegidaStudio70(
    async (request) => {
      if (
        !request.auth ||
      request.auth.uid !== "0kNQGzNnWnSGykVKbHrvgGTA1KR2"
      ) {
        throw new HttpsError(
            "permission-denied",
            "Solo el administrador puede editar mensajeros.",
        );
      }

      const datos = request.data || {};

      const mensajeroId = datos.mensajeroId;
      const nombre = String(datos.nombre || "").trim();
      const correo = String(datos.correo || "").trim().toLowerCase();
      const telefono = String(datos.telefono || "").trim();
      const password = datos.password ?? "";

      if (
        typeof mensajeroId !== "string" ||
      mensajeroId.length === 0 ||
      mensajeroId.length > 128 ||
      mensajeroId.includes("/") ||
      mensajeroId === "." ||
      mensajeroId === ".." ||
      mensajeroId === request.auth.uid ||
      nombre.length < 3 ||
      nombre.length > 100 ||
      correo.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) ||
      !/^\d{10}$/.test(telefono) ||
      typeof password !== "string" ||
      (password !== "" &&
        (password.length < 8 || password.length > 128))
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Verifica los datos del mensajero.",
        );
      }

      const app = getApp();
      verificarAuthOperativo(app, db);
      const auth = getAuth(app);

      const referencia = db.collection(
          "mensajeros",
      ).doc(mensajeroId);

      let usuarioAnterior;
      let authActualizado = false;
      let perfilActualizado = false;

      try {
        const documento = await referencia.get();

        if (!documento.exists) {
          throw new HttpsError(
              "not-found",
              "El mensajero no existe.",
          );
        }

        const mensajero = documento.data();

        if (mensajero.rol !== "mensajero") {
          throw new HttpsError(
              "failed-precondition",
              "La cuenta no corresponde a un mensajero.",
          );
        }

        usuarioAnterior = await auth.getUser(mensajeroId);

        const cambiosAuth = {
          displayName: nombre,
          email: correo,
        };

        if (usuarioAnterior.email !== correo) {
          cambiosAuth.emailVerified = false;
        }

        await auth.updateUser(
            mensajeroId,
            cambiosAuth,
        );

        authActualizado = true;

        await referencia.update({
          nombre: nombre,
          correo: correo,
          telefono: telefono,
          ultimaActualizacion:
          FieldValue.serverTimestamp(),
          fechaEdicion:
          FieldValue.serverTimestamp(),
          editadoPor: request.auth.uid,
        });

        perfilActualizado = true;

        if (password !== "") {
          await auth.updateUser(mensajeroId, {
            password: password,
          });
        }

        return {
          exitoso: true,
          mensajeroId: mensajeroId,
          mensaje: "Mensajero actualizado correctamente.",
        };
      } catch (error) {
        if (
          authActualizado &&
        !perfilActualizado &&
        usuarioAnterior
        ) {
          try {
            await auth.updateUser(mensajeroId, {
              email: usuarioAnterior.email,
              displayName: usuarioAnterior.displayName || null,
              emailVerified: usuarioAnterior.emailVerified,
            });
          } catch (rollbackError) {
            logger.error(
                "Error al revertir edicion del mensajero",
                {
                  uid: mensajeroId,
                  codigo: rollbackError.code,
                },
            );
          }
        }

        if (perfilActualizado) {
          throw new HttpsError(
              "internal",
              "Datos actualizados, pero verifica la contraseña.",
          );
        }

        if (error instanceof HttpsError) {
          throw error;
        }

        if (error.code === "auth/email-already-exists") {
          throw new HttpsError(
              "already-exists",
              "Este correo ya pertenece a otra cuenta.",
          );
        }

        logger.error("Error al editar mensajero", {
          codigo: error.code,
        });

        throw new HttpsError(
            "internal",
            "No fue posible actualizar el mensajero.",
        );
      }
    },
);
// CREAR NUEVO MENSAJERO

exports.crearMensajero = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    async (request) => {
    // VALIDAR ADMINISTRADOR

      if (
        !request.auth ||
      request.auth.uid !== "0kNQGzNnWnSGykVKbHrvgGTA1KR2"
      ) {
        throw new HttpsError(
            "permission-denied",
            "Solo el administrador puede registrar mensajeros.",
        );
      }

      const datos = request.data || {};

      const nombre = String(datos.nombre || "").trim();
      const correo = String(datos.correo || "").trim().toLowerCase();
      const telefono = String(datos.telefono || "").trim();
      const password = datos.password;

      // VALIDAR DATOS

      if (
        nombre.length < 3 ||
      nombre.length > 100 ||
      correo.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) ||
      !/^\d{10}$/.test(telefono) ||
      typeof password !== "string" ||
      password.length < 8 ||
      password.length > 128
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Verifica los datos del mensajero.",
        );
      }

      const app = getApp();
      verificarAuthOperativo(app, db);
      const auth = getAuth(app);

      let usuarioCreado = null;
      let perfilCreado = false;

      try {
      // CREAR CUENTA EN FIREBASE AUTHENTICATION

        usuarioCreado = await auth.createUser({
          email: correo,
          password: password,
          displayName: nombre,
          emailVerified: false,
          disabled: false,
        });

        // CREAR PERFIL EN FIRESTORE

        await db.collection("mensajeros")
            .doc(usuarioCreado.uid)
            .create({
              nombre: nombre,
              correo: correo,
              telefono: telefono,
              rol: "mensajero",
              activo: true,
              disponible: false,
              servicioActualId: null,

              fechaCreacion:
            FieldValue.serverTimestamp(),

              ultimaActualizacion:
            FieldValue.serverTimestamp(),

              creadoPor: request.auth.uid,
            });

        perfilCreado = true;

        return {
          exitoso: true,
          mensajeroId: usuarioCreado.uid,
          mensaje: "Mensajero registrado correctamente.",
        };
      } catch (error) {
      // REVISAR Y REVERTIR CUENTA SI FALLA FIRESTORE

        if (usuarioCreado && !perfilCreado) {
          try {
            const perfil = await db.collection("mensajeros")
                .doc(usuarioCreado.uid).get();

            if (!perfil.exists) {
              await auth.deleteUser(usuarioCreado.uid);
            }
          } catch (rollbackError) {
            logger.error(
                "Error al revertir registro del mensajero",
                {
                  uid: usuarioCreado.uid,
                  codigo: rollbackError.code,
                },
            );
          }
        }

        if (error instanceof HttpsError) {
          throw error;
        }

        if (error.code === "auth/email-already-exists") {
          throw new HttpsError(
              "already-exists",
              "Este correo ya pertenece a otra cuenta.",
          );
        }

        logger.error("Error al registrar mensajero", {
          codigo: error.code,
        });

        throw new HttpsError(
            "internal",
            "No fue posible confirmar el registro del mensajero.",
        );
      }
    },
);

// SUSPENDER O REACTIVAR MENSAJERO

exports.cambiarEstadoMensajero = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    async (request) => {
    // VALIDAR ADMINISTRADOR

      if (
        !request.auth ||
      request.auth.uid !== "0kNQGzNnWnSGykVKbHrvgGTA1KR2"
      ) {
        throw new HttpsError(
            "permission-denied",
            "Solo el administrador puede cambiar cuentas.",
        );
      }

      const datos = request.data || {};
      const mensajeroId = datos.mensajeroId;
      const activo = datos.activo;

      // VALIDAR DATOS

      if (
        typeof mensajeroId !== "string" ||
      mensajeroId.length === 0 ||
      mensajeroId.length > 128 ||
      mensajeroId.includes("/") ||
      mensajeroId === "." ||
      mensajeroId === ".." ||
      mensajeroId === request.auth.uid ||
      typeof activo !== "boolean"
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Los datos enviados no son validos.",
        );
      }

      const referencia = db.collection(
          "mensajeros",
      ).doc(mensajeroId);

      try {
        return await db.runTransaction(
            async (transaction) => {
              const documento =
            await transaction.get(referencia);

              if (!documento.exists) {
                throw new HttpsError(
                    "not-found",
                    "El mensajero no existe.",
                );
              }

              const mensajero = documento.data();

              if (mensajero.rol !== "mensajero") {
                throw new HttpsError(
                    "failed-precondition",
                    "La cuenta no corresponde a un mensajero.",
                );
              }

              // PROTEGER SERVICIOS ACTIVOS

              const {obtenerServiciosActivos} =
                require("./capacidad_mensajeros");

              if (obtenerServiciosActivos(mensajero).length > 0) {
                throw new HttpsError(
                    "failed-precondition",
                    "El mensajero tiene un servicio activo.",
                );
              }

              // EVITAR CAMBIOS DUPLICADOS

              if (mensajero.activo === activo) {
                return {
                  exitoso: true,
                  mensajeroId: mensajeroId,
                  activo: activo,
                  yaActualizado: true,
                };
              }

              // ACTUALIZAR ESTADO DE LA CUENTA

              transaction.update(referencia, {
                activo: activo,
                disponible: false,

                ultimaActualizacion:
              FieldValue.serverTimestamp(),

                fechaCambioEstado:
              FieldValue.serverTimestamp(),

                estadoModificadoPor:
              request.auth.uid,
              });

              return {
                exitoso: true,
                mensajeroId: mensajeroId,
                activo: activo,
                yaActualizado: false,
                mensaje: activo ?
              "Mensajero reactivado correctamente." :
              "Mensajero suspendido correctamente.",
              };
            },
        );
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error(
            "Error al cambiar estado del mensajero",
            {
              codigo: error.code,
            },
        );

        throw new HttpsError(
            "internal",
            "No fue posible actualizar la cuenta.",
        );
      }
    },
);
// CAMBIO SEGURO DE ESTADO POR ADMINISTRADOR

exports.cambiarEstadoServicioAdmin = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    async (request) => {
      if (
        !request.auth ||
      request.auth.uid !== "0kNQGzNnWnSGykVKbHrvgGTA1KR2"
      ) {
        throw new HttpsError(
            "permission-denied",
            "Solo el administrador puede cambiar estados.",
        );
      }

      const datos = request.data || {};
      const servicioId = datos.servicioId;
      const nuevoEstado = datos.nuevoEstado;

      if (
        typeof servicioId !== "string" ||
      !/^[a-zA-Z0-9]{20}$/.test(servicioId) ||
      ![
        "recogido",
        "en_camino",
        "entregado",
        "cancelado",
      ].includes(nuevoEstado)
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Los datos enviados no son validos.",
        );
      }

      const solicitudRef = db.collection(
          "solicitudes",
      ).doc(servicioId);

      const rastreoRef = db.collection(
          "rastreo",
      ).doc(servicioId);

      const disponibleRef = db.collection(
          "servicios_disponibles",
      ).doc(servicioId);

      try {
        return await db.runTransaction(
            async (transaction) => {
              const solicitudSnap =
            await transaction.get(solicitudRef);

              const rastreoSnap =
            await transaction.get(rastreoRef);

              if (
                !solicitudSnap.exists ||
            !rastreoSnap.exists
              ) {
                throw new HttpsError(
                    "not-found",
                    "El servicio no existe.",
                );
              }

              const solicitud = solicitudSnap.data();
              const estadoActual = solicitud.estado;

              if (estadoActual === nuevoEstado) {
                return {
                  exitoso: true,
                  servicioId: servicioId,
                  estado: nuevoEstado,
                  yaActualizado: true,
                };
              }

              const transiciones = {
                pendiente: ["cancelado"],
                asignado: ["recogido", "cancelado"],
                recogido: ["en_camino"],
                en_camino: ["entregado"],
                entregado: [],
                cancelado: [],
              };

              const permitidos =
            transiciones[estadoActual] || [];

              if (!permitidos.includes(nuevoEstado)) {
                throw new HttpsError(
                    "failed-precondition",
                    "No puedes realizar este cambio de estado.",
                );
              }

              let mensajeroRef = null;
              let mensajero = null;

              if (estadoActual === "pendiente") {
                if (solicitud.mensajeroId != null) {
                  throw new HttpsError(
                      "failed-precondition",
                      "El servicio tiene una asignacion inconsistente.",
                  );
                }
              } else {
                if (
                  typeof solicitud.mensajeroId !== "string" ||
              !solicitud.mensajeroId ||
              solicitud.mensajeroId.includes("/")
                ) {
                  throw new HttpsError(
                      "failed-precondition",
                      "El servicio no tiene un mensajero valido.",
                  );
                }

                mensajeroRef = db.collection(
                    "mensajeros",
                ).doc(solicitud.mensajeroId);

                const mensajeroSnap =
              await transaction.get(mensajeroRef);

                if (!mensajeroSnap.exists) {
                  throw new HttpsError(
                      "not-found",
                      "El mensajero no existe.",
                  );
                }

                mensajero = mensajeroSnap.data();

                const {tieneServicioActivo} =
                  require("./capacidad_mensajeros");

                if (
                  mensajero.rol !== "mensajero" ||
                  !tieneServicioActivo(mensajero, servicioId)
                ) {
                  throw new HttpsError(
                      "failed-precondition",
                      "El mensajero no tiene este servicio activo.",
                  );
                }
              }

              // STUDIO70_ESTADOS_EVIDENCIAS_V1
              await require("./proteccion_estados_evidencias").
                  exigirEvidencias({
                    db,
                    transaction,
                    servicioId,
                    solicitud,
                    nuevoEstado,
                  });

              if (solicitud.metodoPago === "billetera") {
                if (nuevoEstado === "cancelado" ||
                    nuevoEstado === "entregado") {
                  await pagosClientesStudio70.cerrar(transaction, {
                    servicioId,
                    solicitud,
                    nuevoEstado,
                  });
                }
              } else {
              // DEVOLVER SOLO COMISIONES REALMENTE COBRADAS
                if (estadoActual === "asignado" &&
                  nuevoEstado === "cancelado") {
                  const movimientos = db.collection("movimientos_billetera");
                  const cobroRef = movimientos.doc("comision_" + servicioId);
                  const devolucionRef = movimientos.doc(
                      "devolucion_" + servicioId,
                  );
                  const cobro = await transaction.get(cobroRef);
                  if (cobro.exists) {
                    const d = cobro.data();
                    const walletRef = db.collection(
                        "billeteras_mensajeros",
                    ).doc(solicitud.mensajeroId);
                    const wallet = await transaction.get(walletRef);
                    const devolucion = await transaction.get(devolucionRef);
                    if (!wallet.exists || devolucion.exists ||
                      d.mensajeroId !== solicitud.mensajeroId ||
                      d.servicioId !== servicioId || d.tipo !== "comision" ||
                      d.monto !== solicitud.comisionEmpresa) {
                      throw new HttpsError(
                          "failed-precondition",
                          "Movimiento financiero inconsistente.",
                      );
                    }
                    const {acreditar, validarComision} =
                    require("./billetera_mensajeros");
                    let saldo;
                    try {
                      validarComision(solicitud.precioTotal, d.monto);
                      saldo = acreditar(wallet.data().saldo, d.monto);
                    } catch (_) {
                      throw new HttpsError(
                          "failed-precondition",
                          "Saldo o comision inconsistente.",
                      );
                    }
                    transaction.update(walletRef, {
                      saldo,
                      ultimaActualizacion: FieldValue.serverTimestamp(),
                    });
                    transaction.create(devolucionRef, {
                      mensajeroId: solicitud.mensajeroId,
                      servicioId,
                      tipo: "devolucion",
                      monto: d.monto,
                      saldoPosterior: saldo,
                      fecha: FieldValue.serverTimestamp(),
                    });
                  }
                }
              }

              const actualizacion = {
                estado: nuevoEstado,
                ultimaActualizacion:
              FieldValue.serverTimestamp(),
                estadoModificadoPor: request.auth.uid,
              };

              if (nuevoEstado === "recogido") {
                actualizacion.fechaRecogida =
              FieldValue.serverTimestamp();
              }

              if (nuevoEstado === "en_camino") {
                actualizacion.fechaEnCamino =
              FieldValue.serverTimestamp();
              }

              if (nuevoEstado === "entregado") {
                actualizacion.fechaEntrega =
              FieldValue.serverTimestamp();
              }

              if (nuevoEstado === "cancelado") {
                actualizacion.fechaCancelacion =
              FieldValue.serverTimestamp();

                actualizacion.canceladoPor =
              request.auth.uid;
              }

              transaction.update(
                  solicitudRef,
                  actualizacion,
              );

              transaction.update(rastreoRef, {
                estado: nuevoEstado,
                ultimaActualizacion:
              FieldValue.serverTimestamp(),
              });

              if (
                nuevoEstado === "entregado" ||
            nuevoEstado === "cancelado"
              ) {
                transaction.delete(disponibleRef);

                if (mensajeroRef !== null) {
                  const {
                    retirarServicioActivo,
                    camposServiciosActivos,
                  } = require("./capacidad_mensajeros");

                  const activos = retirarServicioActivo(
                      mensajero, servicioId,
                  );

                  transaction.update(mensajeroRef, {
                    disponible: mensajero.activo === true &&
                      (mensajero.disponible === true ||
                      mensajero.serviciosActivosIds === undefined),
                    ...camposServiciosActivos(activos),
                    ...require("./autorizacion_gps_multiservicio").
                        camposAutorizacionGps(
                            mensajero, activos,
                            servicioId, solicitud.usuarioId,
                        ),
                    ultimaActualizacion:
                  FieldValue.serverTimestamp(),
                  });
                }
              }

              return {
                exitoso: true,
                servicioId: servicioId,
                estado: nuevoEstado,
                yaActualizado: false,
              };
            },
        );
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error(
            "Error al cambiar estado administrativo",
            {
              tipo: error.name,
            },
        );

        throw new HttpsError(
            "internal",
            "No fue posible actualizar el servicio.",
        );
      }
    },
);

// =====================================================
// GOOGLE PLACES ANDROID - CONTROL DE CONSUMO
// =====================================================

const LIMITE_PLACES_MINUTO = 30;
const LIMITE_PLACES_DIA_USUARIO = 150;
const LIMITE_PLACES_DIA_GLOBAL = 1000;

/**
 * Controla el consumo de Google Places.
 * @param {string} uid Identificador del usuario.
 * @return {Promise<void>} Resultado de la transaccion.
 */
async function controlarConsumoPlaces(uid) {
  const ahora = Date.now();

  const dia = new Date(
      ahora - 5 * 60 * 60 * 1000,
  ).toISOString().slice(0, 10);

  const minuto = Math.floor(ahora / 60000);

  const globalRef = db.collection(
      "control_places",
  ).doc("global");

  const usuarioRef = db.collection(
      "control_places_usuarios",
  ).doc(uid);

  await db.runTransaction(async (transaction) => {
    const globalSnap = await transaction.get(globalRef);
    const usuarioSnap = await transaction.get(usuarioRef);

    const global = globalSnap.data() || {};
    const usuario = usuarioSnap.data() || {};

    const totalGlobal = global.dia === dia ?
      global.total || 0 : 0;

    const totalUsuario = usuario.dia === dia ?
      usuario.totalDia || 0 : 0;

    const totalMinuto = usuario.minuto === minuto ?
      usuario.totalMinuto || 0 : 0;

    if (totalGlobal >= LIMITE_PLACES_DIA_GLOBAL) {
      throw new HttpsError(
          "resource-exhausted",
          "Limite diario de busquedas alcanzado.",
      );
    }

    if (totalUsuario >= LIMITE_PLACES_DIA_USUARIO) {
      throw new HttpsError(
          "resource-exhausted",
          "Alcanzaste tu limite diario de busquedas.",
      );
    }

    if (totalMinuto >= LIMITE_PLACES_MINUTO) {
      throw new HttpsError(
          "resource-exhausted",
          "Espera un momento antes de buscar nuevamente.",
      );
    }

    transaction.set(globalRef, {
      dia: dia,
      total: totalGlobal + 1,
    });

    transaction.set(usuarioRef, {
      dia: dia,
      minuto: minuto,
      totalDia: totalUsuario + 1,
      totalMinuto: totalMinuto + 1,
    });
  });
}
// =====================================================
// GOOGLE PLACES ANDROID - BUSCAR DIRECCIONES
// =====================================================

exports.buscarDirecciones = onCallProtegidaStudio70(
    {

      timeoutSeconds: 20,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const texto = request.data?.texto;
      const sessionToken = request.data?.sessionToken;

      if (
        typeof texto !== "string" ||
      texto.trim().length < 3 ||
      texto.length > 200
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Escribe una direccion valida.",
        );
      }

      if (
        typeof sessionToken !== "string" ||
      !/^[a-f0-9]{32}$/.test(sessionToken)
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Sesion de busqueda no valida.",
        );
      }

      await controlarConsumoPlaces(request.auth.uid);

      try {
        const respuesta = await fetch(
            "https://places.googleapis.com/v1/places:autocomplete",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(await obtenerCabecerasPlaces()),
                "X-Goog-FieldMask":
              "suggestions.placePrediction.placeId," +
              "suggestions.placePrediction.text.text",
              },
              body: JSON.stringify({
                input: texto.trim(),
                languageCode: "es",
                regionCode: "CO",
                includedRegionCodes: ["co"],
                sessionToken: sessionToken,
                locationBias: {
                  rectangle: {
                    low: {
                      latitude: 6.00,
                      longitude: -75.75,
                    },
                    high: {
                      latitude: 6.50,
                      longitude: -75.35,
                    },
                  },
                },
              }),
              signal: AbortSignal.timeout(10000),
            },
        );

        if (!respuesta.ok) {
          const detalleError = await respuesta.json().catch(() => ({}));

          logger.error("Error buscando direcciones", {
            status: respuesta.status,
            codigoGoogle: detalleError.error?.status || "",
            mensajeGoogle: detalleError.error?.message || "",
          });

          throw new HttpsError(
              "unavailable",
              "No fue posible buscar direcciones.",
          );
        }
        const datos = await respuesta.json();

        const sugerencias = (datos.suggestions || [])
            .map((item) => item.placePrediction)
            .filter((item) => item?.placeId && item?.text?.text)
            .map((item) => ({
              placeId: item.placeId,
              descripcion: item.text.text,
            }));

        return {
          sugerencias: sugerencias,
        };
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error("Error en buscarDirecciones", {
          tipo: error.name,
        });

        throw new HttpsError(
            "unavailable",
            "No fue posible consultar las direcciones.",
        );
      }
    },
);
// =====================================================
// GOOGLE PLACES ANDROID - OBTENER UBICACION
// =====================================================

exports.obtenerUbicacion = onCallProtegidaStudio70(
    {

      timeoutSeconds: 20,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const placeId = request.data?.placeId;
      const sessionToken = request.data?.sessionToken;

      if (
        typeof placeId !== "string" ||
      placeId.trim().length === 0 ||
      placeId.length > 300
      ) {
        throw new HttpsError(
            "invalid-argument",
            "La direccion seleccionada no es valida.",
        );
      }

      if (
        typeof sessionToken !== "string" ||
      !/^[a-f0-9]{32}$/.test(sessionToken)
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Sesion de busqueda no valida.",
        );
      }

      await controlarConsumoPlaces(request.auth.uid);

      try {
        const ubicacion = await verificarUbicacion(
            placeId,
            sessionToken,
        );

        return ubicacion;
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error("Error en obtenerUbicacion", {
          tipo: error.name,
          detalle: error.message,
          causa: error.cause?.code || "",
        });

        throw new HttpsError(
            "unavailable",
            "No fue posible obtener la ubicacion.",
        );
      }
    },
);

// ==================================================
// REGISTRO SEGURO DE DISPOSITIVOS PARA NOTIFICACIONES
// ==================================================

exports.registrarDispositivoMensajero = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const uid = request.auth.uid;
      const token = request.data?.token;

      const local = entornoLocalAutorizado(db);

      if (!local &&
          (!entornoOperativoAutorizado(db) ||
           db.projectId !== "studio-70-d91e3" ||
           !envioRealHabilitado(db))) {
        throw new HttpsError(
            "failed-precondition",
            "Registro FCM no autorizado en este entorno.",
        );
      }

      if (!fidValido(token) &&
          !(local && tokenSimuladoValido(token))) {
        throw new HttpsError(
            "invalid-argument",
            "El token del dispositivo no es valido.",
        );
      }

      const {createHash} = require("node:crypto");

      const dispositivoId = createHash("sha256")
          .update(token)
          .digest("hex");

      const mensajeroRef = db.collection("mensajeros").doc(uid);

      const dispositivoRef = db.collection(
          "dispositivos_mensajeros",
      ).doc(dispositivoId);

      await db.runTransaction(async (transaction) => {
        const mensajeroSnap = await transaction.get(mensajeroRef);

        if (!mensajeroSnap.exists ||
            mensajeroSnap.data().activo !== true ||
            mensajeroSnap.data().rol !== "mensajero") {
          throw new HttpsError(
              "permission-denied",
              "Tu cuenta no esta habilitada como mensajero.",
          );
        }

        const dispositivoSnap = await transaction.get(dispositivoRef);

        if (dispositivoSnap.exists &&
            dispositivoSnap.data().mensajeroId !== uid) {
          throw new HttpsError(
              "permission-denied",
              "El dispositivo pertenece a otra cuenta.",
          );
        }

        transaction.set(dispositivoRef, {
          mensajeroId: uid,
          token: token,
          tipoIdentificador: fidValido(token) ? "fid" : "simulado",
          proyectoFcm: fidValido(token) ?
            (local ? "studio-70-fcm-pruebas" : "studio-70-d91e3") :
            null,
          plataforma: "android",
          activo: true,
          ultimaActualizacion: FieldValue.serverTimestamp(),
        });
      });

      return {exitoso: true};
    },
);

exports.eliminarDispositivoMensajero = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
    },
    async (request) => {
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const uid = request.auth.uid;
      const token = request.data?.token;

      const local = entornoLocalAutorizado(db);

      if (!local &&
          (!entornoOperativoAutorizado(db) ||
           db.projectId !== "studio-70-d91e3")) {
        throw new HttpsError(
            "failed-precondition",
            "Registro FCM no autorizado en este entorno.",
        );
      }

      if (!fidValido(token) &&
          !(local && tokenSimuladoValido(token))) {
        throw new HttpsError(
            "invalid-argument",
            "El token del dispositivo no es valido.",
        );
      }

      const {createHash} = require("node:crypto");

      const dispositivoId = createHash("sha256")
          .update(token)
          .digest("hex");

      const dispositivoRef = db.collection(
          "dispositivos_mensajeros",
      ).doc(dispositivoId);

      await db.runTransaction(async (transaction) => {
        const dispositivoSnap = await transaction.get(dispositivoRef);

        if (!dispositivoSnap.exists) return;

        if (dispositivoSnap.data().mensajeroId !== uid) {
          throw new HttpsError(
              "permission-denied",
              "El dispositivo no pertenece a tu cuenta.",
          );
        }

        transaction.delete(dispositivoRef);
      });

      return {exitoso: true};
    },
);

// ==================================================
// DETECTOR DE NUEVOS SERVICIOS - SIMULACION LOCAL
// ==================================================

exports.notificarNuevoServicio = onDocumentCreated(
    {
      document: "servicios_disponibles/{servicioId}",
      region: "us-central1",
      timeoutSeconds: 60,
      memory: "256MiB",
      maxInstances: 3,
    },
    async (event) => {
      if (!entornoLocalAutorizado(db)) {
        return;
      }

      if (!event.data) return;

      const servicioId = event.params.servicioId;

      if (event.data.data().estado !== "disponible") return;

      const servicioRef = db.collection(
          "servicios_disponibles",
      ).doc(servicioId);

      const solicitudRef = db.collection(
          "solicitudes",
      ).doc(servicioId);

      const registroRef = db.collection(
          "notificaciones_simuladas",
      ).doc(servicioId);

      const registroAnterior = await registroRef.get();

      if (registroAnterior.exists) return;

      const destinatarios = await seleccionarDestinatarios(
          db,
          GPS_VIGENCIA_SEGUNDOS,
      );

      const mensajeros = [...new Set(
          destinatarios.map((d) => d.mensajeroId),
      )];

      const resultado = await db.runTransaction(async (transaction) => {
        const registro = await transaction.get(registroRef);
        const servicio = await transaction.get(servicioRef);
        const solicitud = await transaction.get(solicitudRef);

        if (registro.exists ||
            !servicio.exists ||
            !solicitud.exists ||
            servicio.data().estado !== "disponible" ||
            solicitud.data().estado !== "pendiente" ||
            solicitud.data().mensajeroId != null) {
          return false;
        }

        transaction.create(registroRef, {
          servicioId: servicioId,
          eventoId: event.id,
          modo: "simulado",
          estado: "simulado",
          cantidadMensajeros: mensajeros.length,
          cantidadDispositivos: destinatarios.length,
          mensajeros: mensajeros,
          fechaCreacion: FieldValue.serverTimestamp(),
        });

        return true;
      });

      if (resultado) {
        logger.info("STUDIO 70: Notificacion simulada registrada", {
          servicioId: servicioId,
          mensajeros: mensajeros.length,
          dispositivos: destinatarios.length,
        });
      }
    },
);

// NOTIFICACIONES REALES FCM - ENTORNOS SEPARADOS

const {
  procesarNotificacionesReales,
} = require("./coordinador_fcm");

const {
  envioRealHabilitado,
} = require("./envio_fcm");

exports.notificarNuevoServicioReal = onDocumentCreated(
    {
      document: "servicios_disponibles/{servicioId}",
      region: "southamerica-east1",
      timeoutSeconds: 60,
      memory: "256MiB",
      maxInstances: 3,
      retry: false,
    },
    async (event) => {
      if (!envioRealHabilitado(db)) return;

      if (!event.data) return;

      if (event.data.data().estado !== "disponible") {
        return;
      }

      const servicioId = event.params.servicioId;

      try {
        await procesarNotificacionesReales(
            db,
            servicioId,
            event.id,
            GPS_VIGENCIA_SEGUNDOS,
        );
      } catch (_) {
        logger.error(
            "STUDIO 70: Procesamiento FCM interrumpido",
            {servicioId: servicioId},
        );
      }
    },
);


/**
 * Recibe documentos privados del mensajero autenticado.
 * Disponible exclusivamente en el entorno de pruebas.
 */
exports.subirDocumentoMensajero = onCallProtegidaStudio70(
    {
      region: "us-central1",
      memory: "512MiB",
      timeoutSeconds: 60,
      maxInstances: 1,
      concurrency: 1,
    },
    async (request) => {
      if (!entornoOperativoAutorizado(db)) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      const {getApp} = require("firebase-admin/app");

      const {
        procesarSubidaDocumental,
      } = require("./subida_documental");

      try {
        return await procesarSubidaDocumental(
            getApp(),
            db,
            request,
        );
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error(
            "Error interno en subida documental.",
        );

        throw new HttpsError(
            "internal",
            "No fue posible procesar el documento.",
        );
      }
    },
);


exports.consultarDocumentosMensajero = onCallProtegidaStudio70(
    {
      region: "us-central1",
      memory: "256MiB",
      timeoutSeconds: 30,
      maxInstances: 1,
      concurrency: 1,
    },
    async (request) => {
      if (!entornoOperativoAutorizado(db)) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      const {
        procesarConsultaDocumental,
      } = require("./consulta_documental");

      try {
        return await procesarConsultaDocumental(
            db,
            request,
        );
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error(
            "Error interno en consulta documental.",
        );

        throw new HttpsError(
            "internal",
            "No fue posible consultar los documentos.",
        );
      }
    },
);


// Visualizacion privada de documentos del mensajero.
// Disponible exclusivamente en el entorno de pruebas.
exports.obtenerDocumentoMensajero = onCallProtegidaStudio70(
    {
      region: "us-central1",
      memory: "256MiB",
      timeoutSeconds: 45,
      maxInstances: 1,
      concurrency: 1,
    },
    async (request) => {
      if (!entornoOperativoAutorizado(db)) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      try {
        const {getApp} = require("firebase-admin/app");

        const {
          procesarVisualizacionDocumental,
        } = require("./visualizacion_documental");

        return await procesarVisualizacionDocumental(
            getApp(),
            db,
            request,
        );
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        console.error(
            "Error interno de visualizacion documental.",
        );

        throw new HttpsError(
            "internal",
            "No fue posible recuperar el documento.",
        );
      }
    },
);


/**
 * Aprueba o rechaza una version documental.
 * Disponible exclusivamente en el entorno de pruebas.
 */
exports.revisarDocumentoMensajero = onCallProtegidaStudio70(
    {
      region: "us-central1",
      memory: "256MiB",
      timeoutSeconds: 45,
      maxInstances: 1,
      concurrency: 1,
    },
    async (request) => {
      if (!entornoOperativoAutorizado(db)) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      try {
        const {getApp} = require("firebase-admin/app");

        const {
          procesarRevisionDocumental,
        } = require("./revision_transaccional");

        return await procesarRevisionDocumental(
            getApp(),
            db,
            request,
        );
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        logger.error(
            "Error interno en revision documental.",
        );

        throw new HttpsError(
            "internal",
            "No fue posible completar la revision documental.",
        );
      }
    },
);


// ==================================================
// FOTO PRIVADA DEL MENSAJERO - FASE 118
// ==================================================

exports.obtenerFotoPerfilMensajero = onCallProtegidaStudio70(
    {
      region: "us-central1",
      memory: "256MiB",
      timeoutSeconds: 45,
      maxInstances: 1,
      concurrency: 1,
    },
    async (request) => {
      if (!entornoOperativoAutorizado(db)) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      try {
        const {getApp} = require("firebase-admin/app");

        const {
          procesarFotoPerfilMensajero,
        } = require("./foto_perfil_mensajero");

        return await procesarFotoPerfilMensajero(
            getApp(),
            db,
            request,
        );
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        console.error(
            "Error interno de fotografia de perfil.",
        );

        throw new HttpsError(
            "internal",
            "No fue posible recuperar la fotografia.",
        );
      }
    },
);


// FASE 118 - DATOS PERSONALES Y VEHICULARES PRIVADOS

exports.guardarDatosPrivadosMensajero = onCallProtegidaStudio70(
    {
      secrets: [cedulaHmacKey],
      region: "us-central1",
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 1,
      concurrency: 1,
    },
    async (request) => {
      if (!entornoOperativoAutorizado(db)) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      if (
        request.auth.uid !== "0kNQGzNnWnSGykVKbHrvgGTA1KR2" ||
        request.auth.token?.firebase?.sign_in_provider === "anonymous"
      ) {
        throw new HttpsError(
            "permission-denied",
            "Solo el administrador puede modificar estos datos.",
        );
      }

      const datos = request.data;

      if (
        !datos ||
        typeof datos !== "object" ||
        Array.isArray(datos) ||
        Object.keys(datos).length !== 2 ||
        !Object.prototype.hasOwnProperty.call(datos, "mensajeroId") ||
        !Object.prototype.hasOwnProperty.call(datos, "datos")
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Solicitud no valida.",
        );
      }

      try {
        const {
          guardarDatosPrivados,
        } = require("./datos_privados_mensajero");

        return await guardarDatosPrivados(
            db,
            request.auth,
            datos.mensajeroId,
            datos.datos,
        );
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        console.error("Error interno al guardar datos privados.");

        throw new HttpsError(
            "internal",
            "No fue posible guardar los datos.",
        );
      }
    },
);

exports.consultarDatosPrivadosMensajero = onCallProtegidaStudio70(
    {
      secrets: [cedulaHmacKey],
      region: "us-central1",
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 1,
      concurrency: 1,
    },
    async (request) => {
      if (!entornoOperativoAutorizado(db)) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      if (
        !request.auth.token?.firebase?.sign_in_provider ||
        request.auth.token.firebase.sign_in_provider === "anonymous"
      ) {
        throw new HttpsError(
            "permission-denied",
            "Cuenta no autorizada.",
        );
      }

      const datos = request.data;

      if (
        !datos ||
        typeof datos !== "object" ||
        Array.isArray(datos)
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Solicitud no valida.",
        );
      }

      const esAdmin =
        request.auth.uid === "0kNQGzNnWnSGykVKbHrvgGTA1KR2";

      let mensajeroId;

      if (esAdmin) {
        if (
          Object.keys(datos).length !== 1 ||
          !Object.prototype.hasOwnProperty.call(datos, "mensajeroId")
        ) {
          throw new HttpsError(
              "invalid-argument",
              "Debes indicar el mensajero.",
          );
        }

        mensajeroId = datos.mensajeroId;
      } else {
        if (Object.keys(datos).length !== 0) {
          throw new HttpsError(
              "invalid-argument",
              "La solicitud no admite parametros.",
          );
        }

        mensajeroId = request.auth.uid;
      }

      try {
        const {
          consultarDatosPrivados,
        } = require("./datos_privados_mensajero");

        return await consultarDatosPrivados(
            db,
            request.auth,
            mensajeroId,
        );
      } catch (error) {
        if (error instanceof HttpsError) {
          throw error;
        }

        console.error("Error interno al consultar datos privados.");

        throw new HttpsError(
            "internal",
            "No fue posible consultar los datos.",
        );
      }
    },
);


// RECARGAS MANUALES DE BILLETERA
const {crearOperacionesRecarga} = require("./recargas_mensajeros");
const operacionesRecarga = crearOperacionesRecarga(
    db,
    (request) => request.auth?.uid === "0kNQGzNnWnSGykVKbHrvgGTA1KR2",
);

exports.solicitarRecargaMensajero = onCallProtegidaStudio70(
    operacionesRecarga.solicitar,
);

exports.aprobarRecargaMensajero = onCallProtegidaStudio70(
    operacionesRecarga.aprobar,
);


// CONSULTAS PROTEGIDAS DE BILLETERA
const {crearConsultasBilletera} =
  require("./consultas_billetera");

const consultasBilletera = crearConsultasBilletera(
    db,
    (request) => request.auth?.uid === "0kNQGzNnWnSGykVKbHrvgGTA1KR2",
);

exports.consultarBilleteraMensajero = onCallProtegidaStudio70(
    consultasBilletera.consultarBilletera,
);

exports.consultarRecargasMensajero = onCallProtegidaStudio70(
    consultasBilletera.consultarRecargas,
);

exports.consultarRecargasAdmin = onCallProtegidaStudio70(
    consultasBilletera.consultarPendientes,
);

exports.consultarAccesoAspirante = onCallProtegidaStudio70(
    async (request) => {
      if (!entornoOperativoAutorizado(db)) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const uid = request.auth.uid;
      const token = request.auth.token;

      if (
        uid === "0kNQGzNnWnSGykVKbHrvgGTA1KR2" ||
        token.firebase?.sign_in_provider !== "password"
      ) {
        throw new HttpsError(
            "permission-denied",
            "Cuenta no autorizada.",
        );
      }

      const aspiranteRef = db.collection(
          "aspirantes_mensajeros",
      ).doc(uid);

      const clienteRef = db.collection("clientes").doc(uid);
      const mensajeroRef = db.collection("mensajeros").doc(uid);

      return db.runTransaction(async (tx) => {
        const [aspirante, cliente, mensajero] = await Promise.all([
          tx.get(aspiranteRef),
          tx.get(clienteRef),
          tx.get(mensajeroRef),
        ]);

        if (!aspirante.exists || cliente.exists || mensajero.exists) {
          return {autorizado: false};
        }

        const datos = aspirante.data();

        if (
          datos.uid !== uid ||
          datos.estadoCuenta !== "pendiente" ||
          datos.activo !== false ||
          datos.disponible !== false ||
          typeof datos.correo !== "string" ||
          typeof token.email !== "string" ||
          datos.correo.toLowerCase() !== token.email.toLowerCase()
        ) {
          return {autorizado: false};
        }

        if (datos.inscripcionId !== undefined) {
          if (
            typeof datos.inscripcionId !== "string" ||
            !/^[a-f0-9]{64}$/.test(datos.inscripcionId) ||
            uid !== "asp_" + datos.inscripcionId ||
            datos.autorizadoPor !==
              "0kNQGzNnWnSGykVKbHrvgGTA1KR2"
          ) {
            return {autorizado: false};
          }

          const inscripcion = await tx.get(
              db.collection("inscripciones_mensajeros")
                  .doc(datos.inscripcionId),
          );

          const registro = inscripcion.data();

          if (
            !inscripcion.exists ||
            registro.estado !== "aprobada" ||
            registro.aspiranteUid !== uid
          ) {
            return {autorizado: false};
          }
        } else if (uid.startsWith("asp_")) {
          return {autorizado: false};
        }

        return {
          autorizado: true,
          correoVerificado: token.email_verified === true,
          estadoCuenta: "pendiente",
        };
      });
    },
);

// SEGUNDA APROBACION OPERATIVA DE ASPIRANTES
exports.aprobarAspiranteMensajero = onCallProtegidaStudio70(
    async (request) => {
      if (!entornoOperativoAutorizado(db)) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      const app = getApp();
      verificarAuthOperativo(app, db);

      const {crearAprobacionOperativa} =
        require("./aprobacion_operativa");

      return crearAprobacionOperativa(
          db,
          getAuth(app),
      )(request);
    },
);


// IDENTIDAD LIMITADA DEL MENSAJERO PARA EL CLIENTE
exports.consultarMensajeroDelEnvio = onCallProtegidaStudio70(
    {
      region: "us-central1",
      memory: "256MiB",
      timeoutSeconds: 45,
      maxInstances: 3,
      concurrency: 4,
    },
    async (request) => {
      if (!entornoOperativoAutorizado(db)) {
        throw new HttpsError(
            "failed-precondition",
            "Entorno operativo no autorizado.",
        );
      }

      const {getApp} = require("firebase-admin/app");
      const {
        consultarIdentidadRastreo,
      } = require("./identidad_rastreo");

      return await consultarIdentidadRastreo(
          getApp(), db, request,
      );
    },
);


// STUDIO70_ADMIN_CLIENTES_V1

exports.consultarClientesAdmin = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    async (request) => {
      if (
        !request.auth ||
        request.auth.uid !== "0kNQGzNnWnSGykVKbHrvgGTA1KR2" ||
        request.auth.token.firebase?.sign_in_provider !== "password"
      ) {
        throw new HttpsError(
            "permission-denied",
            "Acceso administrativo requerido.",
        );
      }

      const datos = request.data;

      if (
        !datos ||
        typeof datos !== "object" ||
        Array.isArray(datos) ||
        Object.keys(datos).some((k) => k !== "cursor")
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Consulta invalida.",
        );
      }

      const cursor = datos.cursor;

      if (
        cursor !== undefined &&
        cursor !== null &&
        (
          typeof cursor !== "string" ||
          !/^[A-Za-z0-9_-]{1,128}$/.test(cursor)
        )
      ) {
        throw new HttpsError(
            "invalid-argument",
            "Cursor invalido.",
        );
      }

      const {FieldPath} = require("firebase-admin/firestore");

      let consulta = db.collection("clientes")
          .orderBy(FieldPath.documentId())
          .limit(51);

      if (cursor) {
        consulta = consulta.startAfter(cursor);
      }

      const resultado = await consulta.get();
      const documentos = resultado.docs.slice(0, 50);

      const textoSeguro = (valor, limite) =>
        typeof valor === "string" ? valor.slice(0, limite) : "";

      const clientes = documentos.map((doc) => {
        const d = doc.data();

        return {
          uid: doc.id,
          nombre: textoSeguro(d.nombre, 100),
          telefono: textoSeguro(d.telefono, 30),
          correo: textoSeguro(d.correo, 254),
          activo: d.activo === true,
          fechaCreacion: typeof d.fechaCreacion?.toMillis ===
            "function" ? d.fechaCreacion.toMillis() : null,
        };
      });

      return {
        clientes,
        siguienteCursor: resultado.size > 50 ?
          documentos[documentos.length - 1].id : null,
      };
    },
);


// STUDIO70_BILLETERA_PRIVADA_CLIENTES_V1

const operacionesBilleteraClientes =
    require("./operaciones_billetera_clientes");

exports.inicializarBilleteraCliente = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    operacionesBilleteraClientes
        .crearInicializacionBilleteraCliente(db, getAuth(getApp())),
);

exports.consultarBilleteraCliente = onCallProtegidaStudio70(
    {
      timeoutSeconds: 30,
      memory: "256MiB",
      maxInstances: 3,
      concurrency: 10,
    },
    operacionesBilleteraClientes
        .crearConsultaBilleteraCliente(db, getAuth(getApp())),
);

// FIN STUDIO70_BILLETERA_PRIVADA_CLIENTES_V1


// STUDIO70_RECARGAS_CLIENTES_V1

const recargasClientesV1 =
    require("./recargas_clientes")
        .crearOperacionesRecargasClientes(
            db, getAuth(getApp()),
        );

const opcionesRecargasClientesV1 = {
  timeoutSeconds: 30,
  memory: "256MiB",
  maxInstances: 3,
  concurrency: 10,
};

exports.solicitarRecargaCliente =
    onCallProtegidaStudio70(
        opcionesRecargasClientesV1,
        recargasClientesV1.solicitar,
    );

exports.aprobarRecargaCliente =
    onCallProtegidaStudio70(
        opcionesRecargasClientesV1,
        recargasClientesV1.aprobar,
    );

exports.consultarRecargasCliente =
    onCallProtegidaStudio70(
        opcionesRecargasClientesV1,
        recargasClientesV1.consultar,
    );

exports.consultarRecargasClientesAdmin =
    onCallProtegidaStudio70(
        opcionesRecargasClientesV1,
        recargasClientesV1.consultarAdmin,
    );

// FIN STUDIO70_RECARGAS_CLIENTES_V1


// STUDIO70_ADMIN_BONOS_CLIENTES_V1
const adminBonosClientesV1 = require("./admin_bonos_clientes");

exports.consultarBonosClientesAdmin =
    onCallProtegidaStudio70(adminBonosClientesV1.consultar);

exports.actualizarBonosClientesAdmin =
    onCallProtegidaStudio70(adminBonosClientesV1.actualizar);

exports.consultarBonosAsignadosAdmin =
    onCallProtegidaStudio70(adminBonosClientesV1.consultarAsignados);


// STUDIO70_EXPORT_HISTORIAL_CLIENTES_V1

exports.consultarMovimientosCliente =
    onCallProtegidaStudio70(
        require("./operaciones_billetera_clientes")
            .crearConsultaMovimientosCliente(
                require("firebase-admin/firestore").getFirestore(
                    require("firebase-admin/app").getApp(),
                ),
                require("firebase-admin/auth").getAuth(
                    require("firebase-admin/app").getApp(),
                ),
            ),
    );

// STUDIO70_CONSULTA_GANANCIAS_MENSAJERO_V1
exports.consultarGananciasMensajero = onCallProtegidaStudio70(
    require("./consultas_ganancias_mensajeros")
        .consultarGananciasMensajero,
);

// STUDIO70_CALLABLES_RETIROS_LOCAL_V1
const operacionesRetirosGananciasV1 =
    require("./operaciones_retiros_ganancias");

exports.solicitarRetiroGanancias = onCallProtegidaStudio70(
    operacionesRetirosGananciasV1.solicitarRetiroGanancias,
);

exports.pagarRetiroGananciasAdmin = onCallProtegidaStudio70(
    operacionesRetirosGananciasV1.pagarRetiroGananciasAdmin,
);

exports.rechazarRetiroGananciasAdmin = onCallProtegidaStudio70(
    operacionesRetirosGananciasV1.rechazarRetiroGananciasAdmin,
);

exports.consultarRetirosGanancias = onCallProtegidaStudio70(
    operacionesRetirosGananciasV1.consultarRetirosGanancias,
);

exports.consultarRetirosGananciasAdmin = onCallProtegidaStudio70(
    operacionesRetirosGananciasV1.consultarRetirosGananciasAdmin,
);

// STUDIO70_BLOQUEO_TRANSFERENCIAS_LOCAL_V1
exports.iniciarTransferenciaRetiroAdmin = onCallProtegidaStudio70(
    operacionesRetirosGananciasV1.iniciarTransferenciaRetiroAdmin,
);


// STUDIO70_EVIDENCIAS_CALLABLE_V1
// Integracion exclusiva del entorno DEMO.

exports.subirEvidenciaServicio = onCallProtegidaStudio70(
    {
      timeoutSeconds: 60,
      memory: "512MiB",
      maxInstances: 2,
      concurrency: 2,
    },
    async (request) => {
      const {
        HttpsError: ErrorEvidencia,
      } = require("firebase-functions/v2/https");

      if (!request.auth || !request.auth.uid) {
        throw new ErrorEvidencia(
            "unauthenticated",
            "Debes iniciar sesion.",
        );
      }

      const token = request.auth.token;

      if (
        !token ||
        token.firebase?.sign_in_provider !== "password"
      ) {
        throw new ErrorEvidencia(
            "permission-denied",
            "Sesion de mensajero requerida.",
        );
      }

      const {
        getApp,
      } = require("firebase-admin/app");

      const {
        getAuth,
      } = require("firebase-admin/auth");

      const {
        getFirestore,
      } = require("firebase-admin/firestore");

      const {
        getStorage,
      } = require("firebase-admin/storage");

      const {
        almacenarEvidencia,
      } = require("./almacenamiento_evidencias");

      const appEvidencias = getApp();


      const uid = request.auth.uid;

      let usuario;

      try {
        usuario = await getAuth(appEvidencias)
            .getUser(uid);
      } catch {
        throw new ErrorEvidencia(
            "permission-denied",
            "Cuenta no disponible.",
        );
      }

      if (usuario.disabled) {
        throw new ErrorEvidencia(
            "permission-denied",
            "Cuenta suspendida.",
        );
      }

      const autenticacion = Number(token.auth_time);
      const revocacion = Date.parse(
          usuario.tokensValidAfterTime,
      );

      if (
        !Number.isFinite(autenticacion) ||
        !Number.isFinite(revocacion) ||
        autenticacion * 1000 < revocacion
      ) {
        throw new ErrorEvidencia(
            "unauthenticated",
            "Debes renovar tu sesion.",
        );
      }

      const dbEvidencias = getFirestore(appEvidencias);

      const autorizacionDocumental = verificarEntornoDocumentalOperativo(
          appEvidencias, dbEvidencias);
      const bucketEvidencias = getStorage(appEvidencias)
          .bucket(autorizacionDocumental.bucket);

      return almacenarEvidencia({
        app: appEvidencias,
        db: dbEvidencias,
        bucket: bucketEvidencias,
        uid,
        datos: request.data,
      });
    },
);


// STUDIO70_CONSULTA_EVIDENCIAS_V1

exports.consultarEvidenciaServicio = onCallProtegidaStudio70(
    {
      timeoutSeconds: 45,
      memory: "256MiB",
      maxInstances: 2,
      concurrency: 4,
    },
    async (request) => {
      const {getApp} = require("firebase-admin/app");
      const {getAuth} = require("firebase-admin/auth");
      const {getFirestore} = require("firebase-admin/firestore");
      const {getStorage} = require("firebase-admin/storage");
      const {
        consultarEvidencia,
      } = require("./consulta_evidencias_servicios");

      const app = getApp();

      const dbEvidencias = getFirestore(app);
      const autorizacionDocumental = verificarEntornoDocumentalOperativo(
          app, dbEvidencias);
      return consultarEvidencia({
        app,
        db: dbEvidencias,
        auth: getAuth(app),
        bucket: getStorage(app).bucket(autorizacionDocumental.bucket),
        request,
      });
    },
);


// STUDIO 70 - CHAT, MODERACION Y CALIFICACIONES V1
// Integracion comercial protegida.

const operacionesChatStudio70 =
  require("./chat_servicios_v1").crearOperacionesChat(db, {
    HttpsError,
    serverTimestamp: () => FieldValue.serverTimestamp(),
    verificarEntorno: verificarFuncionesOperativas,
  });

const moderacionChatStudio70 =
  require("./chat_moderacion_v1").crearModeracionChat(db, {
    HttpsError,
    verificarEntorno: verificarFuncionesOperativas,
    adminUid: "0kNQGzNnWnSGykVKbHrvgGTA1KR2",
    serverTimestamp: () => FieldValue.serverTimestamp(),
    documentId: FieldPath.documentId(),
  });

const calificacionesStudio70 =
  require("./calificaciones_v1").crearCalificaciones(db, {
    HttpsError,
    verificarEntorno: verificarFuncionesOperativas,
    serverTimestamp: () => FieldValue.serverTimestamp(),
  });

// CHAT DE SERVICIOS

exports.consultarEstadoChatServicio = onCallProtegidaStudio70(
    (request) => operacionesChatStudio70.consultarEstado(request),
);

exports.aceptarNormasChatServicio = onCallProtegidaStudio70(
    (request) => operacionesChatStudio70.aceptarNormas(request),
);

exports.enviarMensajeChatServicio = onCallProtegidaStudio70(
    (request) => operacionesChatStudio70.enviar(request),
);

exports.bloquearParticipanteChatServicio = onCallProtegidaStudio70(
    (request) => operacionesChatStudio70.bloquear(request),
);

exports.reportarMensajeChatServicio = onCallProtegidaStudio70(
    (request) => operacionesChatStudio70.reportar(request),
);

// MODERACION ADMINISTRATIVA

exports.listarReportesChatAdmin = onCallProtegidaStudio70(
    (request) => moderacionChatStudio70.listar(request),
);

exports.consultarReporteChatAdmin = onCallProtegidaStudio70(
    (request) => moderacionChatStudio70.consultar(request),
);

exports.resolverReporteChatAdmin = onCallProtegidaStudio70(
    (request) => moderacionChatStudio70.resolver(request),
);

// CALIFICACIONES DE SERVICIOS

exports.calificarServicio = onCallProtegidaStudio70(
    (request) => calificacionesStudio70.guardar(request),
);

exports.consultarCalificacionServicio = onCallProtegidaStudio70(
    (request) => calificacionesStudio70.consultar(request),
);
