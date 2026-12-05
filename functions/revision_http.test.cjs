"use strict";

const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8281";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9199";
process.env.STORAGE_EMULATOR_HOST = "http://127.0.0.1:9198";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9198";

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const {getAuth} = require("firebase-admin/auth");

const {
  getFirestore,
  Timestamp,
} = require("firebase-admin/firestore");

const sharp = require("sharp");

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const {
  registrarDocumentoPrivado,
} = require("./coordinador_documental");

const {
  obtenerBucketPrivado,
} = require("./almacenamiento_documental");

const proyecto = "demo-studio70-restauracion";

const urlFuncion =
  "http://127.0.0.1:5201/" +
  proyecto +
  "/us-central1/revisarDocumentoMensajero";

const urlAuth =
  "http://127.0.0.1:9199/" +
  "identitytoolkit.googleapis.com/v1/" +
  "accounts:signInWithPassword?key=demo-key";

let correctas = 0;

function ok(mensaje) {
  correctas++;
  console.log("OK " + correctas + " - " + mensaje);
}

async function autenticar(email, password) {
  const respuesta = await fetch(urlAuth, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      password,
      returnSecureToken: true,
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!respuesta.ok) {
    throw new Error(
        "No fue posible autenticar la cuenta de pruebas.",
    );
  }

  const datos = await respuesta.json();

  assert.equal(typeof datos.idToken, "string");

  return datos;
}

async function revisar(datos, token = null) {
  const headers = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers.Authorization = "Bearer " + token;
  }

  const respuesta = await fetch(urlFuncion, {
    method: "POST",
    headers,
    body: JSON.stringify({data: datos}),
    signal: AbortSignal.timeout(60000),
  });

  return {
    http: respuesta.status,
    cuerpo: await respuesta.json(),
  };
}

async function denegar(
    datos,
    token,
    http,
    estado,
    mensaje,
) {
  const resultado = await revisar(datos, token);

  assert.equal(resultado.http, http);
  assert.equal(resultado.cuerpo.error.status, estado);

  ok(mensaje);

  return resultado;
}

async function main() {
  const passwordAdmin =
    process.env.STUDIO70_ADMIN_TEST_PASSWORD;

  if (!passwordAdmin) {
    throw new Error("Falta la clave administrativa de pruebas.");
  }

  const admin = await autenticar(
      "admin@studio70.test",
      passwordAdmin,
  );

  assert.equal(admin.localId, ADMIN_UID);

  ok("Administrador autenticado mediante Firebase Auth");

  const id = randomUUID().replace(/-/g, "");
  const uid = "prueba_http_revision_" + id;

  const email = uid + "@studio70.test";
  const password = randomUUID() + "Aa1!";

  const app = initializeApp({
    projectId: proyecto,
    storageBucket: proyecto + ".appspot.com",
  }, uid);

  const db = getFirestore(app);
  const auth = getAuth(app);
  const bucket = obtenerBucketPrivado(app);

  assert.equal(db.projectId, proyecto);
  assert.equal(db.databaseId, "(default)");

  const perfil = db.collection("mensajeros").doc(uid);

  const raiz = db
      .collection("documentacion_mensajeros")
      .doc(uid);

  let cuentaCreada = false;
  let perfilCreado = false;

  function referencia(documento) {
    return raiz
        .collection("documentos")
        .doc(documento.tipo)
        .collection("versiones")
        .doc(documento.versionId);
  }

  function solicitud(
      documento,
      decision = "aprobar",
      motivoRechazo = null,
  ) {
    return {
      mensajeroId: uid,
      tipo: documento.tipo,
      versionId: documento.versionId,
      decision,
      motivoRechazo,
    };
  }

  function comprobarRespuesta(resultado, documento, estado, motivo) {
    assert.equal(resultado.http, 200);

    assert.deepEqual(resultado.cuerpo.result, {
      correcto: true,
      mensajeroId: uid,
      tipo: documento.tipo,
      versionId: documento.versionId,
      estado,
      motivoRechazo: motivo,
    });
  }

  try {
    console.log("Proyecto:", proyecto);
    console.log("Mensajero ficticio:", uid);

    await auth.createUser({
      uid,
      email,
      password,
    });

    cuentaCreada = true;

    await perfil.create({
      nombre: "Mensajero ficticio HTTP",
      rol: "mensajero",
      activo: false,
      disponible: false,
      servicioActualId: null,
    });

    perfilCreado = true;

    const mensajero = await autenticar(email, password);

    assert.equal(mensajero.localId, uid);

    ok("Mensajero ficticio autenticado");

    const imagen = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: "#ffffff",
      },
    }).jpeg().toBuffer();

    const foto = await registrarDocumentoPrivado(
        app, db, uid, "foto_perfil", imagen, null,
    );

    const cedula = await registrarDocumentoPrivado(
        app, db, uid, "cedula_frontal", imagen, null,
    );

    const faltante = await registrarDocumentoPrivado(
        app, db, uid, "cedula_trasera", imagen, null,
    );

    ok("Tres documentos ficticios almacenados");

    const fotoRef = referencia(foto);
    const cedulaRef = referencia(cedula);
    const faltanteRef = referencia(faltante);

    const fotoInicial = await fotoRef.get();

    await denegar(
        solicitud(foto),
        null,
        401,
        "UNAUTHENTICATED",
        "Solicitud sin autenticacion rechazada",
    );

    await denegar(
        solicitud(foto),
        mensajero.idToken,
        403,
        "PERMISSION_DENIED",
        "Mensajero autenticado no puede aprobar",
    );

    await denegar(
        solicitud(foto, "rechazar", "Imagen incorrecta"),
        mensajero.idToken,
        403,
        "PERMISSION_DENIED",
        "Mensajero autenticado no puede rechazar",
    );

    await denegar(
        {
          ...solicitud(foto),
          revisadoPor: ADMIN_UID,
        },
        admin.idToken,
        400,
        "INVALID_ARGUMENT",
        "Campos adicionales rechazados",
    );

    await denegar(
        solicitud(foto, "aprobar", "Motivo indebido"),
        admin.idToken,
        400,
        "INVALID_ARGUMENT",
        "Aprobacion con motivo indebido rechazada",
    );

    await denegar(
        solicitud(cedula, "rechazar", ""),
        admin.idToken,
        400,
        "INVALID_ARGUMENT",
        "Rechazo sin motivo impedido",
    );

    const fotoSinCambios = await fotoRef.get();

    assert.deepEqual(
        fotoSinCambios.data(),
        fotoInicial.data(),
    );

    assert.ok(
        fotoSinCambios.updateTime.isEqual(
            fotoInicial.updateTime,
        ),
    );

    assert.equal(
        (await fotoRef.collection("historial_revision").get()).empty,
        true,
    );

    ok("Solicitudes prohibidas no modificaron el documento");

    const aprobacion = await revisar(
        solicitud(foto),
        admin.idToken,
    );

    comprobarRespuesta(
        aprobacion, foto, "aprobado", null,
    );

    ok("Aprobacion HTTP correcta y respuesta limitada");

    const aprobada = (await fotoRef.get()).data();

    assert.equal(aprobada.estado, "aprobado");
    assert.equal(aprobada.revisadoPor, ADMIN_UID);
    assert.equal(aprobada.motivoRechazo, null);
    assert.ok(aprobada.fechaRevision instanceof Timestamp);
    assert.equal(aprobada.sha256, fotoInicial.data().sha256);

    ok("Aprobacion persistente en Firestore");

    const historialFoto = (
      await fotoRef
          .collection("historial_revision")
          .doc("decision")
          .get()
    ).data();

    assert.equal(historialFoto.estadoAnterior, "pendiente");
    assert.equal(historialFoto.estadoNuevo, "aprobado");
    assert.equal(historialFoto.revisadoPor, ADMIN_UID);
    assert.equal(historialFoto.sha256, aprobada.sha256);

    assert.ok(
        historialFoto.fechaRevision.isEqual(
            aprobada.fechaRevision,
        ),
    );

    ok("Auditoria de aprobacion correcta");

    const rechazo = await revisar(
        solicitud(
            cedula,
            "rechazar",
            "  Imagen poco legible  ",
        ),
        admin.idToken,
    );

    comprobarRespuesta(
        rechazo,
        cedula,
        "rechazado",
        "Imagen poco legible",
    );

    ok("Rechazo HTTP correcto y motivo normalizado");

    const rechazada = (await cedulaRef.get()).data();

    assert.equal(rechazada.estado, "rechazado");
    assert.equal(rechazada.revisadoPor, ADMIN_UID);
    assert.equal(
        rechazada.motivoRechazo,
        "Imagen poco legible",
    );

    ok("Motivo de rechazo persistente");

    const historialCedula = (
      await cedulaRef
          .collection("historial_revision")
          .doc("decision")
          .get()
    ).data();

    assert.equal(historialCedula.estadoNuevo, "rechazado");
    assert.equal(
        historialCedula.motivoRechazo,
        "Imagen poco legible",
    );

    ok("Auditoria de rechazo correcta");

    await denegar(
        solicitud(foto),
        admin.idToken,
        400,
        "FAILED_PRECONDITION",
        "Segunda aprobacion impedida",
    );

    await denegar(
        solicitud(cedula),
        admin.idToken,
        400,
        "FAILED_PRECONDITION",
        "Documento rechazado no puede aprobarse nuevamente",
    );

    const faltanteInicial = await faltanteRef.get();

    const rutaPrivada = faltanteInicial.data().rutaPrivada;

    assert.ok(
        rutaPrivada.startsWith(
            "documentos_privados/" + uid + "/",
        ),
    );

    await bucket.file(rutaPrivada).delete();

    const errorStorage = await denegar(
        solicitud(faltante),
        admin.idToken,
        500,
        "INTERNAL",
        "Error interno de Storage protegido",
    );

    assert.deepEqual(errorStorage.cuerpo, {
      error: {
        message:
          "No fue posible completar la revision documental.",
        status: "INTERNAL",
      },
    });

    ok("Respuesta de error sin rutas privadas ni detalles internos");

    const faltanteFinal = await faltanteRef.get();

    assert.deepEqual(
        faltanteFinal.data(),
        faltanteInicial.data(),
    );

    assert.ok(
        faltanteFinal.updateTime.isEqual(
            faltanteInicial.updateTime,
        ),
    );

    assert.equal(
        (await faltanteRef
            .collection("historial_revision")
            .get()).empty,
        true,
    );

    ok("Archivo inexistente no genera decision ni auditoria");

    const perfilFinal = (await perfil.get()).data();

    assert.equal(perfilFinal.activo, false);
    assert.equal(perfilFinal.disponible, false);
    assert.equal(perfilFinal.servicioActualId, null);

    ok("La revision HTTP no activa al mensajero");

    assert.equal(correctas, 22);

    console.log(
        "\nRESULTADO: " + correctas +
        "/22 COMPROBACIONES CORRECTAS",
    );

  } finally {
    const errores = [];

    async function limpiar(nombre, accion) {
      try {
        await accion();
      } catch (_) {
        errores.push(nombre);
      }
    }

    await limpiar("Firestore documental", async () => {
      await db.recursiveDelete(raiz);

      assert.equal((await raiz.get()).exists, false);

      assert.equal(
          (await raiz.listCollections()).length,
          0,
      );
    });

    await limpiar("Perfil ficticio", async () => {
      if (perfilCreado) {
        await perfil.delete();
        assert.equal((await perfil.get()).exists, false);
      }
    });

    await limpiar("Storage ficticio", async () => {
      const prefijo = "documentos_privados/" + uid + "/";

      const [archivos] = await bucket.getFiles({
        prefix: prefijo,
      });

      for (const archivo of archivos) {
        assert.ok(archivo.name.startsWith(prefijo));

        await archivo.delete({
          ignoreNotFound: true,
        });
      }

      const [restantes] = await bucket.getFiles({
        prefix: prefijo,
      });

      assert.equal(restantes.length, 0);
    });

    await limpiar("Cuenta ficticia", async () => {
      if (cuentaCreada) {
        await auth.deleteUser(uid);

        await assert.rejects(
            () => auth.getUser(uid),
            error => error.code === "auth/user-not-found",
        );
      }
    });

    await limpiar("Conexion Firestore", async () => {
      await db.terminate();
    });

    await limpiar("Aplicacion Firebase", async () => {
      await deleteApp(app);
    });

    if (errores.length) {
      throw new Error(
          "Limpieza pendiente: " + errores.join(", "),
      );
    }

    console.log("Limpieza de datos ficticios: correcta");
    console.log("Cuotas administrativas conservadas");
  }
}

main().catch(error => {
  console.error("Prueba interrumpida:", error.message);
  process.exitCode = 1;
});