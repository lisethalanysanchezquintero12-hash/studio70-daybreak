import {
    initializeApp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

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

// STUDIO70_ENTORNO_WEB_DEMO_NO_PUBLICAR

if (window.location.origin !== "http://127.0.0.1:15004") {
    throw new Error("Entorno web local no autorizado.");
}

const configuracion = Object.freeze({
    apiKey: "demo-api-key",
    authDomain: "demo-studio70-mejoras.firebaseapp.com",
    projectId: "demo-studio70-mejoras",
    storageBucket: "demo-studio70-mejoras.appspot.com",
    appId: "1:123456789:web:studio70demo"
});

export const app = initializeApp(configuracion);

export const appCheck = null;

export const auth = getAuth(app);

connectAuthEmulator(
    auth,
    "http://127.0.0.1:15000",
    {disableWarnings: false}
);

export const functions = getFunctions(
    app,
    "us-central1"
);

connectFunctionsEmulator(
    functions,
    "127.0.0.1",
    15002
);

export const db = getFirestore(app);

connectFirestoreEmulator(
    db,
    "127.0.0.1",
    15001
);

export async function verificarAppCheck() {
    if (
        app.options.projectId !== "demo-studio70-mejoras" ||
        window.location.origin !== "http://127.0.0.1:15004"
    ) {
        throw new Error("Entorno demo no autorizado.");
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
        {timeout: 60000}
    );

    const resultado = await funcion(datos);

    return resultado.data;
}

console.info("STUDIO70: FIREBASE DEMO EXCLUSIVO");