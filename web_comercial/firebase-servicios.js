import { initializeApp } from
    "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
    getAuth,
    connectAuthEmulator
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    getFunctions,
    connectFunctionsEmulator,
    httpsCallable
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js";

import {
    getFirestore,
    connectFirestoreEmulator
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import {
    initializeAppCheck,
    ReCaptchaV3Provider,
    getToken
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app-check.js";

import {
    firebaseConfig,
    appCheckSiteKey,
    functionsRegion
} from "./firebase-config.js";

const DEMO_ORIGIN = "http://127.0.0.1:15004";

const PRODUCCION_ORIGINS = new Set([
    "https://studio70envios.lat",
    "https://www.studio70envios.lat"
]);

const origen = window.location.origin;

const esDemo = origen === DEMO_ORIGIN;
const esProduccion = PRODUCCION_ORIGINS.has(origen);

if (!esDemo && !esProduccion) {
    throw new Error("Origen STUDIO 70 no autorizado.");
}

const configuracionDemo = Object.freeze({
    apiKey: "demo-api-key",
    authDomain: "demo-studio70-mejoras.firebaseapp.com",
    projectId: "demo-studio70-mejoras",
    storageBucket: "demo-studio70-mejoras.appspot.com",
    appId: "1:123456789:web:studio70demo"
});

const configuracion = esDemo
    ? configuracionDemo
    : firebaseConfig;

const proyectoEsperado = esDemo
    ? "demo-studio70-mejoras"
    : "studio-70-d91e3";

if (configuracion.projectId !== proyectoEsperado) {
    throw new Error("Proyecto Firebase no autorizado.");
}

export const app = initializeApp(configuracion);

export const auth = getAuth(app);

export const functions = getFunctions(
    app,
    functionsRegion
);

export const db = getFirestore(app);

export const appCheck = esProduccion
    ? initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(appCheckSiteKey),
        isTokenAutoRefreshEnabled: true
    })
    : null;

if (esDemo) {
    connectAuthEmulator(
        auth,
        "http://127.0.0.1:15000",
        { disableWarnings: false }
    );

    connectFunctionsEmulator(
        functions,
        "127.0.0.1",
        15002
    );

    connectFirestoreEmulator(
        db,
        "127.0.0.1",
        15001
    );
}

export async function verificarAppCheck() {
    if (
        esDemo &&
        app.options.projectId === "demo-studio70-mejoras" &&
        window.location.origin === DEMO_ORIGIN
    ) {
        return true;
    }

    if (
        !esProduccion ||
        app.options.projectId !== "studio-70-d91e3"
    ) {
        throw new Error("Entorno Firebase no autorizado.");
    }

    const token = await getToken(appCheck, false);

    if (!token || !token.token) {
        throw new Error("App Check no disponible.");
    }

    return true;
}

const funcionesPermitidas = new Set([
    "buscarDirecciones",
    "obtenerUbicacion",
    "cotizarServicio",
    "registrarCliente",
    "confirmarServicio",
    "consultarMensajeroDelEnvio",
    "consultarBilleteraCliente"
]);

export async function llamarServicio(nombre, datos) {
    if (!funcionesPermitidas.has(nombre)) {
        throw new Error("Funcion no autorizada.");
    }

    await verificarAppCheck();
    await auth.authStateReady();

    if (!auth.currentUser) {
        throw new Error("Sesion requerida.");
    }

    const funcion = httpsCallable(
        functions,
        nombre,
        { timeout: 60000 }
    );

    const resultado = await funcion(datos);

    return resultado.data;
}

console.info(
    esDemo
        ? "STUDIO70: FIREBASE DEMO"
        : "STUDIO70: FIREBASE PRODUCCION"
);