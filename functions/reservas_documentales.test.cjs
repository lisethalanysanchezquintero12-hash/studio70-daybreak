const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const {
  getFirestore,
  Timestamp,
} = require("firebase-admin/firestore");

const {
  prepararRegistroDocumento,
} = require("./registros_documentales");

const {
  ESTADOS_ALMACENAMIENTO,
  verificarEntorno,
  validarReserva,
  referenciaVersion,
  reservarVersionDocumental,
  confirmarVersionDocumental,
  marcarReservaFallida,
} = require("./reservas_documentales");

const PROYECTO = "demo-studio70-restauracion";

process.env.FIRESTORE_EMULATOR_HOST =
  "127.0.0.1:8281";

const UID = "prueba_reservas_" + randomUUID();
const PDF = Buffer.from("%PDF-1.7\nDocumento ficticio\n%%EOF");
const GENERACION = "1796398165272";

let app;
let db;

const registros = [];

function nuevoRegistro(uid = UID + "_" + randomUUID()) {
  const registro = prepararRegistroDocumento(
    uid,
    "soat",
    PDF,
    "2027-12-04"
  );

  registros.push(registro);

  return registro;
}

async function consultar(registro) {
  const snapshot = await referenciaVersion(
    db, registro
  ).get();

  return snapshot.data();
}

before(() => {
  app = initializeApp({
    projectId: PROYECTO,
  });

  db = getFirestore(app, "reservas-" + randomUUID().replace(/-/g, ""));

  verificarEntorno(db);
});

after(async () => {
  if (!app) return;

  try {
    if (db) {
      verificarEntorno(db);

      const controles = new Map();

      for (const registro of registros) {
        assert.ok(
          registro.mensajeroId.startsWith(UID + "_")
        );

        const ref = referenciaVersion(db, registro);

        await ref.delete();

        assert.equal((await ref.get()).exists, false);

        const control = ref.parent.parent;

        controles.set(control.path, control);
      }

      for (const control of controles.values()) {
        assert.equal(
          (await control.collection("versiones").get()).empty,
          true
        );

        await control.delete();

        assert.equal(
          (await control.get()).exists,
          false
        );
      }

      console.log(
        "Reservas y controles ficticios eliminados"
      );
    }
  } finally {
    await deleteApp(app);
  }
});

test("01 - Estados de almacenamiento correctos", () => {
  assert.deepEqual(ESTADOS_ALMACENAMIENTO, {
    RESERVADO: "reservado",
    ALMACENADO: "almacenado",
    FALLIDO: "fallido",
  });
});

test("02 - Entorno local autorizado", () => {
  assert.doesNotThrow(() => verificarEntorno(db));
});

test("03 - Proyecto externo rechazado", () => {
  assert.throws(
    () => verificarEntorno({
      projectId: "proyecto-externo",
    }),
    {code: "failed-precondition"}
  );
});

test("04 - Conexion sin emulador rechazada", () => {
  const anterior = process.env.FIRESTORE_EMULATOR_HOST;

  try {
    delete process.env.FIRESTORE_EMULATOR_HOST;

    assert.throws(
      () => verificarEntorno(db),
      {code: "failed-precondition"}
    );
  } finally {
    process.env.FIRESTORE_EMULATOR_HOST = anterior;
  }
});

test("05 - Registro preliminar valido", () => {
  assert.doesNotThrow(
    () => validarReserva(nuevoRegistro())
  );
});

test("06 - Registro previamente aprobado rechazado", () => {
  assert.throws(
    () => validarReserva({
      ...nuevoRegistro(),
      estado: "aprobado",
    }),
    {code: "invalid-argument"}
  );
});

test("07 - Registro con generacion previa rechazado", () => {
  assert.throws(
    () => validarReserva({
      ...nuevoRegistro(),
      generacionStorage: GENERACION,
    }),
    {code: "invalid-argument"}
  );
});

test("08 - Huella invalida rechazada", () => {
  assert.throws(
    () => validarReserva({
      ...nuevoRegistro(),
      sha256: "huella-falsa",
    }),
    {code: "invalid-argument"}
  );
});

test("09 - Ruta manipulada rechazada", () => {
  assert.throws(
    () => validarReserva({
      ...nuevoRegistro(),
      rutaPrivada: "documentos_privados/otro/soat.pdf",
    }),
    {code: "invalid-argument"}
  );
});

test("10 - Referencia documental correcta", () => {
  const registro = nuevoRegistro();

  assert.equal(
    referenciaVersion(db, registro).path,
    `documentacion_mensajeros/${registro.mensajeroId}/documentos/soat/versiones/${registro.versionId}`
  );
});

test("11 - Crear reserva documental", async () => {
  const registro = nuevoRegistro();

  const resultado = await reservarVersionDocumental(
    db, registro
  );

  assert.equal(
    resultado.estadoAlmacenamiento,
    "reservado"
  );

  const datos = await consultar(registro);

  assert.equal(datos.estadoAlmacenamiento, "reservado");
  assert.equal(datos.estado, "pendiente");
  assert.equal(datos.generacionStorage, null);
  assert.equal(datos.sha256, registro.sha256);
  assert.equal(datos.rutaPrivada, registro.rutaPrivada);
  assert.equal(datos.revisadoPor, null);
  assert.equal(datos.fechaAlmacenamiento, null);
  assert.equal(datos.fechaFallo, null);
  assert.ok(datos.fechaReserva instanceof Timestamp);
});

test("12 - Reserva duplicada rechazada", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);

  await assert.rejects(
    () => reservarVersionDocumental(db, registro),
    {code: "already-exists"}
  );
});

test("13 - Dos reservas simultaneas de la misma version", async () => {
  const registro = nuevoRegistro();

  const resultados = await Promise.allSettled([
    reservarVersionDocumental(db, registro),
    reservarVersionDocumental(db, registro),
  ]);

  const aprobadas = resultados.filter(
    (resultado) => resultado.status === "fulfilled"
  );

  const rechazadas = resultados.filter(
    (resultado) => resultado.status === "rejected"
  );

  assert.equal(aprobadas.length, 1);
  assert.equal(rechazadas.length, 1);

  assert.equal(
    rechazadas[0].reason.code,
    "already-exists"
  );

  const datos = await consultar(registro);

  assert.equal(datos.estadoAlmacenamiento, "reservado");
});

test("14 - Versiones simultaneas del mismo documento bloqueadas", async () => {
  const primero = nuevoRegistro();
  const segundo = nuevoRegistro(primero.mensajeroId);

  assert.notEqual(primero.versionId, segundo.versionId);

  const resultados = await Promise.allSettled([
    reservarVersionDocumental(db, primero),
    reservarVersionDocumental(db, segundo),
  ]);

  assert.equal(
    resultados.filter(r => r.status === "fulfilled").length,
    1
  );

  const rechazadas = resultados.filter(
    r => r.status === "rejected"
  );

  assert.equal(rechazadas.length, 1);
  assert.equal(
    rechazadas[0].reason.code,
    "failed-precondition"
  );

  const ganadora = resultados[0].status === "fulfilled" ?
    primero : segundo;

  const perdedora = ganadora === primero ?
    segundo : primero;

  assert.equal(
    (await consultar(ganadora)).estadoAlmacenamiento,
    "reservado"
  );

  assert.equal(await consultar(perdedora), undefined);

  const controlRef = referenciaVersion(db, ganadora)
    .parent.parent;

  assert.equal(
    (await controlRef.get()).data().versionActiva,
    ganadora.versionId
  );

  await marcarReservaFallida(db, ganadora);

  assert.equal(
    (await controlRef.get()).data().versionActiva,
    null
  );

  await reservarVersionDocumental(db, perdedora);

  assert.equal(
    (await consultar(perdedora)).estadoAlmacenamiento,
    "reservado"
  );

  await marcarReservaFallida(db, perdedora);

  assert.equal(
    (await controlRef.get()).data().versionActiva,
    null
  );
});

test("15 - Confirmacion sin reserva rechazada", async () => {
  const registro = nuevoRegistro();

  await assert.rejects(
    () => confirmarVersionDocumental(db, {
      ...registro,
      generacionStorage: GENERACION,
    }),
    {code: "not-found"}
  );
});

test("16 - Confirmacion de reserva correcta", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);

  await confirmarVersionDocumental(db, {
    ...registro,
    generacionStorage: GENERACION,
  });

  const datos = await consultar(registro);

  assert.equal(datos.estadoAlmacenamiento, "almacenado");
  assert.equal(datos.generacionStorage, GENERACION);
  assert.equal(datos.estado, "pendiente");
  assert.equal(datos.revisadoPor, null);
  assert.ok(datos.fechaAlmacenamiento instanceof Timestamp);
});

test("17 - Confirmacion repetida es idempotente", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);

  const almacenado = {
    ...registro,
    generacionStorage: GENERACION,
  };

  await confirmarVersionDocumental(db, almacenado);

  const antes = await consultar(registro);

  await confirmarVersionDocumental(db, almacenado);

  const despues = await consultar(registro);

  assert.ok(
    antes.fechaAlmacenamiento.isEqual(
      despues.fechaAlmacenamiento
    )
  );
});

test("18 - Confirmacion con otra generacion rechazada", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);

  await confirmarVersionDocumental(db, {
    ...registro,
    generacionStorage: GENERACION,
  });

  await assert.rejects(
    () => confirmarVersionDocumental(db, {
      ...registro,
      generacionStorage: "1796398165273",
    }),
    {code: "failed-precondition"}
  );
});

test("19 - Confirmacion con huella alterada rechazada", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);

  await assert.rejects(
    () => confirmarVersionDocumental(db, {
      ...registro,
      sha256: "0".repeat(64),
      generacionStorage: GENERACION,
    }),
    {code: "data-loss"}
  );

  assert.equal(
    (await consultar(registro)).estadoAlmacenamiento,
    "reservado"
  );
});

test("20 - Vencimiento modificado durante confirmacion rechazado", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);

  await assert.rejects(
    () => confirmarVersionDocumental(db, {
      ...registro,
      fechaVencimiento: "2029-12-04",
      generacionStorage: GENERACION,
    }),
    {code: "data-loss"}
  );
});

test("21 - Generacion invalida rechazada", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);

  await assert.rejects(
    () => confirmarVersionDocumental(db, {
      ...registro,
      generacionStorage: "incorrecta",
    }),
    {code: "invalid-argument"}
  );
});

test("22 - Marcar reserva como fallida", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);
  await marcarReservaFallida(db, registro);

  const datos = await consultar(registro);

  assert.equal(datos.estadoAlmacenamiento, "fallido");
  assert.equal(datos.generacionStorage, null);
  assert.equal(datos.fechaAlmacenamiento, null);
  assert.ok(datos.fechaFallo instanceof Timestamp);
});

test("23 - Reserva fallida no puede reutilizarse", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);
  await marcarReservaFallida(db, registro);

  await assert.rejects(
    () => reservarVersionDocumental(db, registro),
    {code: "already-exists"}
  );
});

test("24 - Reserva fallida no puede confirmarse", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);
  await marcarReservaFallida(db, registro);

  await assert.rejects(
    () => confirmarVersionDocumental(db, {
      ...registro,
      generacionStorage: GENERACION,
    }),
    {code: "failed-precondition"}
  );
});

test("25 - Documento almacenado no puede marcarse fallido", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);

  await confirmarVersionDocumental(db, {
    ...registro,
    generacionStorage: GENERACION,
  });

  await assert.rejects(
    () => marcarReservaFallida(db, registro),
    {code: "failed-precondition"}
  );
});

test("26 - Fallo repetido es idempotente", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);
  await marcarReservaFallida(db, registro);

  const antes = await consultar(registro);

  await marcarReservaFallida(db, registro);

  const despues = await consultar(registro);

  assert.ok(
    antes.fechaFallo.isEqual(despues.fechaFallo)
  );
});

test("27 - Confirmacion y fallo simultaneos", async () => {
  const registro = nuevoRegistro();

  await reservarVersionDocumental(db, registro);

  const resultados = await Promise.allSettled([
    confirmarVersionDocumental(db, {
      ...registro,
      generacionStorage: GENERACION,
    }),
    marcarReservaFallida(db, registro),
  ]);

  assert.equal(
    resultados.filter(r => r.status === "fulfilled").length,
    1
  );

  const rechazadas = resultados.filter(
    r => r.status === "rejected"
  );

  assert.equal(rechazadas.length, 1);

  assert.equal(
    rechazadas[0].reason.code,
    "failed-precondition"
  );

  const datos = await consultar(registro);

  assert.ok(
    ["almacenado", "fallido"].includes(
      datos.estadoAlmacenamiento
    )
  );

  if (datos.estadoAlmacenamiento === "almacenado") {
    assert.equal(datos.generacionStorage, GENERACION);
    assert.ok(datos.fechaAlmacenamiento instanceof Timestamp);
    assert.equal(datos.fechaFallo, null);
  } else {
    assert.equal(datos.generacionStorage, null);
    assert.equal(datos.fechaAlmacenamiento, null);
    assert.ok(datos.fechaFallo instanceof Timestamp);
  }
});
