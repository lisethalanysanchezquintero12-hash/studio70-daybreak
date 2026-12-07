"use strict";

const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8281";
process.env.STORAGE_EMULATOR_HOST = "http://127.0.0.1:9198";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9198";

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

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

const {
  procesarRevisionDocumental,
} = require("./revision_transaccional");

let correctas = 0;

function ok(mensaje) {
  correctas++;
  console.log("OK " + correctas + " - " + mensaje);
}

async function main() {
  const proyecto = "demo-studio70-restauracion";

  const id = randomUUID().replace(/-/g, "");

  const uid = "prueba_revision_" + id;

  const baseId = "revision-" + id;

  const app = initializeApp({
    projectId: proyecto,
    storageBucket: proyecto + ".appspot.com",
  }, "revision-" + id);

  const db = getFirestore(app, baseId);

  const bucket = obtenerBucketPrivado(app);

  const perfil = db.collection("mensajeros").doc(uid);

  const raiz = db
      .collection("documentacion_mensajeros")
      .doc(uid);

  const admin = {
    uid: ADMIN_UID,
    token: {
      firebase: {
        sign_in_provider: "password",
      },
    },
  };

  const mensajero = {
    uid,
    token: {
      firebase: {
        sign_in_provider: "password",
      },
    },
  };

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
      auth = admin,
  ) {
    return {
      auth,
      data: {
        mensajeroId: uid,
        tipo: documento.tipo,
        versionId: documento.versionId,
        decision,
        motivoRechazo,
      },
    };
  }

  async function revisar(peticion) {
    return procesarRevisionDocumental(
        app,
        db,
        peticion,
    );
  }

  async function denegar(peticion, codigo, mensaje) {
    await assert.rejects(
        () => revisar(peticion),
        error => error.code === codigo,
    );

    ok(mensaje);
  }

  try {
    assert.equal(db.projectId, proyecto);
    assert.equal(db.databaseId, baseId);
    assert.notEqual(db.databaseId, "(default)");

    console.log("Base independiente:", baseId);
    console.log("Mensajero ficticio:", uid);

    await perfil.create({
      nombre: "Mensajero ficticio de revision",
      rol: "mensajero",
      activo: false,
      disponible: false,
      servicioActualId: null,
    });

    ok("Perfil ficticio independiente creado");

    const imagen = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: "#ffffff",
      },
    }).jpeg().toBuffer();

    const foto = await registrarDocumentoPrivado(
        app,
        db,
        uid,
        "foto_perfil",
        imagen,
        null,
    );

    const cedula = await registrarDocumentoPrivado(
        app,
        db,
        uid,
        "cedula_frontal",
        imagen,
        null,
    );

    ok("Documentos ficticios almacenados");

    const fotoRef = referencia(foto);
    const cedulaRef = referencia(cedula);

    const fotoOriginal = (await fotoRef.get()).data();

    assert.equal(fotoOriginal.estado, "pendiente");

    ok("Documento inicialmente pendiente");

    await denegar(
        solicitud(foto, "aprobar", null, null),
        "unauthenticated",
        "Usuario sin autenticacion rechazado",
    );

    await denegar(
        solicitud(foto, "aprobar", null, mensajero),
        "permission-denied",
        "Mensajero no puede aprobar documentos",
    );

    await denegar(
        solicitud(foto, "aprobar", "Motivo indebido"),
        "invalid-argument",
        "Aprobacion con motivo indebido rechazada",
    );

    await denegar(
        solicitud(cedula, "rechazar", ""),
        "invalid-argument",
        "Rechazo sin motivo impedido",
    );

    assert.equal(
        (await fotoRef.get()).data().estado,
        "pendiente",
    );

    assert.equal(
        (await fotoRef.collection("historial_revision")
            .doc("decision").get()).exists,
        false,
    );

    ok("Solicitudes invalidas no modificaron el documento");

    const aprobacion = await revisar(
        solicitud(foto),
    );

    assert.equal(aprobacion.correcto, true);
    assert.equal(aprobacion.estado, "aprobado");
    assert.equal(aprobacion.versionId, foto.versionId);

    ok("Aprobacion administrativa correcta");

    const aprobada = (await fotoRef.get()).data();

    assert.equal(aprobada.estado, "aprobado");
    assert.equal(aprobada.revisadoPor, ADMIN_UID);
    assert.equal(aprobada.motivoRechazo, null);
    assert.ok(aprobada.fechaRevision instanceof Timestamp);

    ok("Datos de aprobacion persistentes");

    assert.equal(aprobada.sha256, fotoOriginal.sha256);
    assert.equal(
        aprobada.generacionStorage,
        fotoOriginal.generacionStorage,
    );
    assert.equal(
        aprobada.rutaPrivada,
        fotoOriginal.rutaPrivada,
    );

    ok("Identidad e integridad documental conservadas");

    const auditoriaFoto = (
      await fotoRef
          .collection("historial_revision")
          .doc("decision")
          .get()
    ).data();

    assert.equal(auditoriaFoto.estadoAnterior, "pendiente");
    assert.equal(auditoriaFoto.estadoNuevo, "aprobado");
    assert.equal(auditoriaFoto.revisadoPor, ADMIN_UID);
    assert.equal(auditoriaFoto.sha256, aprobada.sha256);

    assert.ok(
        auditoriaFoto.fechaRevision.isEqual(
            aprobada.fechaRevision,
        ),
    );

    ok("Auditoria de aprobacion registrada");

    await denegar(
        solicitud(foto),
        "failed-precondition",
        "Segunda aprobacion impedida",
    );

    await denegar(
        solicitud(foto, "rechazar", "Documento incorrecto"),
        "failed-precondition",
        "Aprobacion previa no puede convertirse en rechazo",
    );

    const rechazo = await revisar(
        solicitud(
            cedula,
            "rechazar",
            "  Imagen poco legible  ",
        ),
    );

    assert.equal(rechazo.correcto, true);
    assert.equal(rechazo.estado, "rechazado");
    assert.equal(
        rechazo.motivoRechazo,
        "Imagen poco legible",
    );

    ok("Rechazo administrativo correcto");

    const rechazada = (await cedulaRef.get()).data();

    assert.equal(rechazada.estado, "rechazado");
    assert.equal(rechazada.revisadoPor, ADMIN_UID);
    assert.equal(
        rechazada.motivoRechazo,
        "Imagen poco legible",
    );

    ok("Motivo de rechazo guardado correctamente");

    const auditoriaCedula = (
      await cedulaRef
          .collection("historial_revision")
          .doc("decision")
          .get()
    ).data();

    assert.equal(auditoriaCedula.estadoNuevo, "rechazado");
    assert.equal(
        auditoriaCedula.motivoRechazo,
        "Imagen poco legible",
    );

    ok("Auditoria de rechazo registrada");

    await denegar(
        solicitud(cedula),
        "failed-precondition",
        "Documento rechazado no puede aprobarse nuevamente",
    );

    const anterior = await registrarDocumentoPrivado(
        app,
        db,
        uid,
        "cedula_trasera",
        imagen,
        null,
    );

    const rechazoAnterior = await revisar(
        solicitud(
            anterior,
            "rechazar",
            "Documento requiere correccion",
        ),
    );

    assert.equal(rechazoAnterior.correcto, true);
    assert.equal(rechazoAnterior.estado, "rechazado");


    const reciente = await registrarDocumentoPrivado(
        app,
        db,
        uid,
        "cedula_trasera",
        imagen,
        null,
    );

    await referencia(anterior).update({
      fechaAlmacenamiento: Timestamp.fromMillis(
          Date.now() - 60000,
      ),
    });

    await denegar(
        solicitud(anterior),
        "failed-precondition",
        "Revision de version anterior impedida",
    );

    const simultaneas = await Promise.allSettled([
      revisar(solicitud(reciente)),
      revisar(solicitud(
          reciente,
          "rechazar",
          "Documento no legible",
      )),
    ]);

    assert.equal(
        simultaneas.filter(
            resultado => resultado.status === "fulfilled",
        ).length,
        1,
    );

    assert.equal(
        simultaneas.filter(
            resultado => resultado.status === "rejected",
        ).length,
        1,
    );

    ok("Solo una revision simultanea fue aceptada");

    const versionFinal = (
      await referencia(reciente).get()
    ).data();

    const historialFinal = await referencia(reciente)
        .collection("historial_revision")
        .get();

    assert.equal(historialFinal.size, 1);

    assert.equal(
        historialFinal.docs[0].data().estadoNuevo,
        versionFinal.estado,
    );

    ok("Una sola decision de auditoria consistente");

    // PRUEBAS ADICIONALES DE INTEGRIDAD

    // Reiniciar exclusivamente las cuotas de esta base
    // ficticia e independiente para el segundo bloque.

    assert.equal(db.projectId, proyecto);
    assert.equal(db.databaseId, baseId);
    assert.notEqual(db.databaseId, "(default)");
    assert.match(baseId, /^revision-[a-f0-9]{32}$/);

    const cuotaRaiz = db
        .collection("limites_revision_documental")
        .doc(ADMIN_UID);

    const cuotasPrevias = await cuotaRaiz
        .collection("dias")
        .get();

    const totalPrevio = cuotasPrevias.docs.reduce(
        (total, documento) =>
          total + documento.data().total,
        0,
    );

    assert.equal(totalPrevio, 9);

    await db.recursiveDelete(cuotaRaiz);

    assert.equal(
        (await cuotaRaiz.collection("dias").get()).empty,
        true,
    );

    assert.equal(
        (await cuotaRaiz.collection("minutos").get()).empty,
        true,
    );

    console.log(
        "Cuotas ficticias reiniciadas para el segundo bloque",
    );

    async function comprobarSinCambios(ref, anterior) {
      const actual = await ref.get();

      assert.deepEqual(actual.data(), anterior.data());

      assert.ok(
          actual.updateTime.isEqual(anterior.updateTime),
      );

      const historial = await ref
          .collection("historial_revision")
          .get();

      assert.equal(historial.empty, true);
    }

    const vencido = await registrarDocumentoPrivado(
        app,
        db,
        uid,
        "licencia_conduccion",
        imagen,
        "2099-12-31",
    );

    const vencidoRef = referencia(vencido);

    // Simular vencimiento posterior en datos ficticios.
    assert.equal(db.projectId, "demo-studio70-integracion");
    assert.match(db.databaseId, /^revision-[a-f0-9]{32}$/);

    await vencidoRef.update({
      fechaVencimiento: "2000-01-01",
    });

    const vencidoAntes = await vencidoRef.get();

    assert.equal(
        vencidoAntes.data().fechaVencimiento,
        "2000-01-01",
    );

    assert.equal(
        vencidoAntes.data().estado,
        "pendiente",
    );

    await denegar(
        solicitud(vencido),
        "failed-precondition",
        "Aprobacion de documento vencido impedida",
    );

    await comprobarSinCambios(
        vencidoRef,
        vencidoAntes,
    );

    ok("Documento vencido permanece intacto");

    const rechazoVencido = await revisar(
        solicitud(
            vencido,
            "rechazar",
            "Documento vencido",
        ),
    );

    assert.equal(rechazoVencido.estado, "rechazado");

    assert.equal(
        (await vencidoRef.get()).data().motivoRechazo,
        "Documento vencido",
    );

    ok("Documento vencido puede rechazarse");

    const ausente = await registrarDocumentoPrivado(
        app,
        db,
        uid,
        "tarjeta_propiedad",
        imagen,
        null,
    );

    const ausenteRef = referencia(ausente);
    const ausenteAntes = await ausenteRef.get();

    await bucket.file(
        ausenteAntes.data().rutaPrivada,
    ).delete();

    await assert.rejects(
        () => revisar(solicitud(ausente)),
        error => Number(error.code) === 404 ||
          error.code === "not-found",
    );

    ok("Archivo privado inexistente no puede aprobarse");

    await comprobarSinCambios(
        ausenteRef,
        ausenteAntes,
    );

    ok("Archivo inexistente no genera auditoria");

    const alterado = await registrarDocumentoPrivado(
        app,
        db,
        uid,
        "soat",
        imagen,
        "2099-12-31",
    );

    const alteradoRef = referencia(alterado);

    await alteradoRef.update({
      sha256: "0".repeat(64),
    });

    const alteradoAntes = await alteradoRef.get();

    await denegar(
        solicitud(alterado),
        "data-loss",
        "Huella SHA-256 incorrecta detectada",
    );

    await comprobarSinCambios(
        alteradoRef,
        alteradoAntes,
    );

    ok("Fallo de integridad no modifica la revision");

    const inconsistente = await registrarDocumentoPrivado(
        app,
        db,
        uid,
        "tecnomecanica",
        imagen,
        "2099-12-31",
    );

    const inconsistenteRef = referencia(inconsistente);

    const historialInconsistente = inconsistenteRef
        .collection("historial_revision")
        .doc("decision");

    await historialInconsistente.create({
      prueba: true,
      estadoNuevo: "aprobado",
    });

    const registroAntes = await inconsistenteRef.get();
    const historialAntes = await historialInconsistente.get();

    await denegar(
        solicitud(inconsistente),
        "data-loss",
        "Historial inconsistente impide la revision",
    );

    const registroDespues = await inconsistenteRef.get();
    const historialDespues = await historialInconsistente.get();

    assert.deepEqual(
        registroDespues.data(),
        registroAntes.data(),
    );

    assert.deepEqual(
        historialDespues.data(),
        historialAntes.data(),
    );

    assert.ok(
        registroDespues.updateTime.isEqual(
            registroAntes.updateTime,
        ),
    );

    assert.ok(
        historialDespues.updateTime.isEqual(
            historialAntes.updateTime,
        ),
    );

    assert.equal(
        (await inconsistenteRef
            .collection("historial_revision")
            .get()).size,
        1,
    );

    ok("Historial inconsistente permanece sin cambios");

    const perfilFinal = (await perfil.get()).data();

    assert.equal(perfilFinal.activo, false);
    assert.equal(perfilFinal.disponible, false);
    assert.equal(perfilFinal.servicioActualId, null);

    ok("La revision no activa al mensajero");

    const cuotasFinales = await cuotaRaiz
        .collection("dias")
        .get();

    const totalFinal = cuotasFinales.docs.reduce(
        (total, documento) =>
          total + documento.data().total,
        0,
    );

    assert.equal(totalFinal, 5);

    console.log(
        "Consumo del segundo bloque: 5 revisiones",
    );

    assert.equal(correctas, 31);

    console.log(
        "\nRESULTADO: " + correctas +
        "/31 COMPROBACIONES CORRECTAS",
    );

  } finally {
    try {
      assert.equal(db.projectId, proyecto);
      assert.equal(db.databaseId, baseId);
      assert.notEqual(db.databaseId, "(default)");
      assert.match(baseId, /^revision-[a-f0-9]{32}$/);

      const cuotaLimpieza = db
          .collection("limites_revision_documental")
          .doc(ADMIN_UID);

      await db.recursiveDelete(cuotaLimpieza);

      assert.equal(
          (await cuotaLimpieza.collection("dias").get()).empty,
          true,
      );

      assert.equal(
          (await cuotaLimpieza.collection("minutos").get()).empty,
          true,
      );

      console.log("Limpieza de cuotas ficticias: correcta");

      await db.recursiveDelete(raiz);
      await perfil.delete();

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
      assert.equal((await perfil.get()).exists, false);

      console.log("Limpieza de datos ficticios: correcta");

    } finally {
      try {
        await db.terminate();
      } finally {
        await deleteApp(app);
      }
    }
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});