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

    const {obtenerPeriodos} = require("./intentos_documentales");

    const cuotaRaiz = db
        .collection("limites_revision_documental")
        .doc(ADMIN_UID);

    const periodo = obtenerPeriodos();

    const cuotaDia = cuotaRaiz
        .collection("dias")
        .doc(periodo.dia);

    const cuotaMinuto = cuotaRaiz
        .collection("minutos")
        .doc(String(periodo.minuto));

    function verificarPeriodo() {
      assert.deepEqual(
          obtenerPeriodos(),
          periodo,
          "Cambio de periodo durante las pruebas. Repetir.",
      );
    }

    async function sembrarCuotas(dia, minuto) {
      verificarPeriodo();

      const lote = db.batch();

      lote.set(cuotaDia, {
        propietario: ADMIN_UID,
        operacion: "revision",
        periodo: periodo.dia,
        total: dia,
      });

      lote.set(cuotaMinuto, {
        propietario: ADMIN_UID,
        operacion: "revision",
        periodo: String(periodo.minuto),
        total: minuto,
      });

      await lote.commit();
    }

    async function comprobarCuotas(dia, minuto) {
      verificarPeriodo();

      const [d, m] = await db.getAll(
          cuotaDia,
          cuotaMinuto,
      );

      assert.equal(d.data().total, dia);
      assert.equal(m.data().total, minuto);
    }

    assert.equal(
        (await cuotaRaiz.collection("dias").get()).empty,
        true,
    );

    assert.equal(
        (await cuotaRaiz.collection("minutos").get()).empty,
        true,
    );

    ok("Solicitudes invalidas no consumieron cuotas");

    const fotoAntesCuotas = await fotoRef.get();

    await sembrarCuotas(10, 10);

    await assert.rejects(
        () => revisar(solicitud(foto)),
        error => error.code === "resource-exhausted",
    );

    await comprobarCuotas(10, 10);

    ok("Limite por minuto bloquea la aprobacion");

    await sembrarCuotas(300, 0);

    await assert.rejects(
        () => revisar(solicitud(
            foto,
            "rechazar",
            "Documento incorrecto",
        )),
        error => error.code === "resource-exhausted",
    );

    await comprobarCuotas(300, 0);

    ok("Limite diario bloquea el rechazo");

    const fotoDespuesCuotas = await fotoRef.get();

    assert.deepEqual(
        fotoDespuesCuotas.data(),
        fotoAntesCuotas.data(),
    );

    assert.ok(
        fotoDespuesCuotas.updateTime.isEqual(
            fotoAntesCuotas.updateTime,
        ),
    );

    assert.equal(
        (await fotoRef
            .collection("historial_revision")
            .get()).empty,
        true,
    );

    ok("Bloqueos por cuota no modifican documento ni auditoria");

    await sembrarCuotas(0, 0);

    const aprobacion = await revisar(
        solicitud(foto),
    );

    assert.equal(aprobacion.correcto, true);
    assert.equal(aprobacion.estado, "aprobado");
    assert.equal(aprobacion.versionId, foto.versionId);

    ok("Aprobacion administrativa correcta");

    await comprobarCuotas(1, 1);

    ok("Aprobacion consume una unidad de ambas cuotas");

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

    await comprobarCuotas(4, 4);

    ok("Aprobaciones y rechazos comparten contador");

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

    await comprobarCuotas(9, 9);

    ok("Intentos autorizados fallidos y simultaneos consumen cuota");

    const pendiente = await registrarDocumentoPrivado(
        app,
        db,
        uid,
        "tarjeta_propiedad",
        imagen,
        null,
    );

    const pendienteRef = referencia(pendiente);

    const pendienteAntes = await pendienteRef.get();

    await sembrarCuotas(299, 9);

    const competencia = await Promise.allSettled([
      revisar(solicitud(pendiente)),
      revisar(solicitud(
          pendiente,
          "rechazar",
          "Documento no legible",
      )),
    ]);

    verificarPeriodo();

    const exitos = competencia.filter(
        r => r.status === "fulfilled",
    );

    const fallos = competencia.filter(
        r => r.status === "rejected",
    );

    assert.equal(exitos.length, 1);
    assert.equal(fallos.length, 1);

    assert.equal(
        fallos[0].reason.code,
        "resource-exhausted",
    );

    await comprobarCuotas(300, 10);

    ok("Solo una solicitud simultanea consume la ultima cuota");

    const pendienteDespues = await pendienteRef.get();

    const auditoriaPendiente = await pendienteRef
        .collection("historial_revision")
        .get();

    assert.equal(auditoriaPendiente.size, 1);

    assert.equal(
        pendienteDespues.data().estado,
        exitos[0].value.estado,
    );

    assert.equal(
        auditoriaPendiente.docs[0].data().estadoNuevo,
        pendienteDespues.data().estado,
    );

    assert.equal(
        pendienteDespues.data().sha256,
        pendienteAntes.data().sha256,
    );

    ok("Ultima cuota genera una sola decision consistente");

    const perfilFinal = (await perfil.get()).data();

    assert.equal(perfilFinal.activo, false);
    assert.equal(perfilFinal.disponible, false);
    assert.equal(perfilFinal.servicioActualId, null);

    ok("La revision no activa al mensajero");

    assert.equal(correctas, 31);

    console.log(
        "\nRESULTADO: " + correctas +
        "/31 COMPROBACIONES CORRECTAS",
    );

  } finally {
    try {
      await db.recursiveDelete(
          db.collection("limites_revision_documental")
              .doc(ADMIN_UID),
      );

      const cuotaLimpieza = db
          .collection("limites_revision_documental")
          .doc(ADMIN_UID);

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