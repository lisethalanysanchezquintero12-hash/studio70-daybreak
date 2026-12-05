"use strict";

const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8281";

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const {
  getFirestore,
} = require("firebase-admin/firestore");

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const {
  obtenerPeriodos,
} = require("./intentos_documentales");

const {
  LIMITES_REVISION,
  consumirRevisionDocumental,
} = require("./limites_revision_documental");

async function main() {
  const proyecto = "demo-studio70-restauracion";
  const id = randomUUID().replace(/-/g, "");
  const baseId = "revision-limites-" + id;

  const app = initializeApp({
    projectId: proyecto,
  }, baseId);

  let db;
  let raiz;
  let aprobadas = 0;

  function ok(mensaje) {
    aprobadas++;
    console.log("OK " + aprobadas + " - " + mensaje);
  }

  try {
    db = getFirestore(app, baseId);

    assert.equal(db.projectId, proyecto);
    assert.equal(db.databaseId, baseId);

    console.log("Base independiente:", baseId);

    ok("Base de pruebas independiente verificada");

    raiz = db
        .collection("limites_revision_documental")
        .doc(ADMIN_UID);

    const periodo = obtenerPeriodos();

    const diaRef = raiz
        .collection("dias")
        .doc(periodo.dia);

    const minutoRef = raiz
        .collection("minutos")
        .doc(String(periodo.minuto));

    function verificarPeriodo() {
      assert.deepEqual(
          obtenerPeriodos(),
          periodo,
          "Cambio de periodo durante la prueba. Repetir.",
      );
    }

    async function sembrar(dia, minuto) {
      verificarPeriodo();

      const lote = db.batch();

      lote.set(diaRef, {
        propietario: ADMIN_UID,
        operacion: "revision",
        periodo: periodo.dia,
        total: dia,
      });

      lote.set(minutoRef, {
        propietario: ADMIN_UID,
        operacion: "revision",
        periodo: String(periodo.minuto),
        total: minuto,
      });

      await lote.commit();
    }

    async function comprobar(dia, minuto) {
      verificarPeriodo();

      const [d, m] = await db.getAll(
          diaRef,
          minutoRef,
      );

      assert.equal(d.data().total, dia);
      assert.equal(m.data().total, minuto);
    }

    async function consumir() {
      verificarPeriodo();

      const resultado =
          await consumirRevisionDocumental(
              db,
              ADMIN_UID,
          );

      verificarPeriodo();

      return resultado;
    }

    async function denegar(codigo) {
      verificarPeriodo();

      await assert.rejects(
          consumir,
          error => error.code === codigo,
      );

      verificarPeriodo();
    }

    assert.equal(LIMITES_REVISION.minuto, 10);
    assert.equal(LIMITES_REVISION.dia, 300);

    ok("Limites configurados correctamente");

    await assert.rejects(
        () => consumirRevisionDocumental(
            db,
            "mensajero_ficticio",
        ),
        error => error.code === "permission-denied",
    );

    ok("Mensajero no autorizado rechazado");

    await assert.rejects(
        () => consumirRevisionDocumental(db, null),
        error => error.code === "permission-denied",
    );

    ok("Identidad ausente rechazada");

    assert.equal((await diaRef.get()).exists, false);
    assert.equal((await minutoRef.get()).exists, false);

    ok("Accesos no autorizados no consumen cuota");

    const primera = await consumir();

    assert.equal(primera.autorizado, true);

    ok("Primera revision autorizada");

    assert.equal(primera.revisionesDiariasRestantes, 299);
    assert.equal(primera.revisionesMinutoRestantes, 9);

    ok("Cuotas restantes correctas");

    await comprobar(1, 1);

    ok("Contadores persistentes correctos");

    await sembrar(9, 9);

    const ultimaMinuto = await consumir();

    assert.equal(
        ultimaMinuto.revisionesMinutoRestantes,
        0,
    );

    ok("Decima revision del minuto autorizada");

    await denegar("resource-exhausted");

    ok("Revision numero once del minuto bloqueada");

    await comprobar(10, 10);

    ok("Bloqueo por minuto conserva ambos contadores");

    await sembrar(299, 0);

    const ultimaDia = await consumir();

    assert.equal(
        ultimaDia.revisionesDiariasRestantes,
        0,
    );

    ok("Revision numero 300 del dia autorizada");

    await denegar("resource-exhausted");

    ok("Revision numero 301 del dia bloqueada");

    await comprobar(300, 1);

    ok("Bloqueo diario conserva ambos contadores");

    await sembrar(299, 9);

    verificarPeriodo();

    const simultaneas = await Promise.allSettled([
      consumir(),
      consumir(),
    ]);

    verificarPeriodo();

    const exitos = simultaneas.filter(
        r => r.status === "fulfilled",
    );

    const fallos = simultaneas.filter(
        r => r.status === "rejected",
    );

    assert.equal(exitos.length, 1);
    assert.equal(fallos.length, 1);

    assert.equal(
        fallos[0].reason.code,
        "resource-exhausted",
    );

    ok("Solo una solicitud simultanea autorizada");

    await comprobar(300, 10);

    ok("Solicitudes simultaneas no superan los limites");

    await sembrar(0, 0);

    await diaRef.update({total: -1});

    await denegar("data-loss");

    ok("Contador negativo detectado");

    await comprobar(-1, 0);

    ok("Contador negativo no genera nuevas escrituras");

    await sembrar(0, 0);

    await minutoRef.update({total: 1.5});

    await denegar("data-loss");

    ok("Contador decimal detectado");

    await sembrar(0, 0);

    await diaRef.update({total: 301});

    await denegar("data-loss");

    ok("Contador superior al limite detectado");

    await sembrar(0, 0);

    await diaRef.update({
      propietario: "usuario_incorrecto",
    });

    await denegar("data-loss");

    ok("Propietario incorrecto detectado");

    await sembrar(0, 0);

    await minutoRef.update({
      operacion: "consulta",
    });

    await denegar("data-loss");

    ok("Operacion incorrecta detectada");

    await sembrar(0, 0);

    await minutoRef.update({
      periodo: "periodo_incorrecto",
    });

    await denegar("data-loss");

    ok("Periodo incorrecto detectado");

    await sembrar(0, 0);

    await consumir();

    await comprobar(1, 1);

    ok("Funcionamiento normal tras restaurar datos ficticios");

    assert.equal(aprobadas, 24);

    console.log(
        "\nRESULTADO: " +
        aprobadas +
        "/24 COMPROBACIONES CORRECTAS",
    );

  } finally {
    try {
      if (db && raiz) {
        await db.recursiveDelete(raiz);

        const dias = await raiz
            .collection("dias")
            .get();

        const minutos = await raiz
            .collection("minutos")
            .get();

        assert.equal(dias.empty, true);
        assert.equal(minutos.empty, true);

        console.log(
            "Limpieza de contadores ficticios: correcta",
        );
      }
    } finally {
      try {
        if (db) await db.terminate();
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