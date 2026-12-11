import {
    initializeApp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
    initializeAppCheck,
    ReCaptchaEnterpriseProvider,
    getToken
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app-check.js";

import {
    getAuth
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
    getFunctions,
    httpsCallable
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js";

import {
    getFirestore
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import {
    firebaseConfig,
    appCheckSiteKey,
    functionsRegion
} from "./firebase-config.js";

if (firebaseConfig.projectId !== "studio-70-d91e3") {
    throw new Error("Proyecto Firebase incorrecto.");
}

if (
    firebaseConfig.appId !==
    "1:892111395423:web:ac78c7586c8c24868499ea"
) {
    throw new Error("Aplicacion Firebase incorrecta.");
}

if (functionsRegion !== "us-central1") {
    throw new Error("Region Firebase incorrecta.");
}

if (!window.isSecureContext) {
    throw new Error("Se requiere un contexto web seguro.");
}

export const app = initializeApp(firebaseConfig);

export const appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(
        appCheckSiteKey
    ),
    isTokenAutoRefreshEnabled: true
});

export const auth = getAuth(app);

export const functions = getFunctions(
    app,
    functionsRegion
);

export const db = getFirestore(app);

export async function verificarAppCheck() {
    const resultado = await getToken(
        appCheck,
        false
    );

    if (
        !resultado ||
        typeof resultado.token !== "string" ||
        resultado.token.length === 0
    ) {
        throw new Error("App Check no emitio un token.");
    }

    return true;
}

const funcionesPermitidas = new Set([
    "buscarDirecciones",
    "obtenerUbicacion",
    "cotizarServicio",
    "registrarCliente", "confirmarServicio", "consultarMensajeroDelEnvio"
]);

export async function llamarServicio(nombre, datos) {
    if (!funcionesPermitidas.has(nombre)) {
        throw new Error("Funcion no autorizada por el modulo.");
    }

    await verificarAppCheck();

    await auth.authStateReady();

    if (!auth.currentUser) {
        throw new Error("Se requiere una sesion autenticada.");
    }

    const funcion = httpsCallable(
        functions,
        nombre,
        { timeout: 60000 }
    );

    const resultado = await funcion(datos);

    return resultado.data;
}