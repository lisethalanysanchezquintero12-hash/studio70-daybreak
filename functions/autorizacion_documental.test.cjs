const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const {
  initializeApp,
  deleteApp,
} = require("firebase-admin/app");

const {
  getFirestore,
} = require("firebase-admin/firestore");

const {
  ADMIN_UID,
  ACCIONES_DOCUMENTALES,
  validarIdentidadDocumental,
  obtenerPerfilDocumental,
  autorizarAccionDocumental,
} = require("./autorizacion_documental");

const {
  verificarEntorno,
} = require("./reservas_documentales");

process.env.FIRESTORE_EMULATOR_HOST =
  "127.0.0.1:8281";

const PROYECTO = "demo-studio70-restauracion";
const BASE_AISLADA = "autorizacion-" + randomUUID().replace(/-/g, "");

const ACTIVO = "prueba_activo_" + randomUUID();
const INACTIVO = "prueba_inactivo_" + randomUUID();
const CLIENTE = "prueba_cliente_" + randomUUID();
const INEXISTENTE = "prueba_inexistente_" + randomUUID();
const INVALIDO = "prueba_invalido_" + randomUUID();

const perfiles = [
  ACTIVO,
  INACTIVO,
  CLIENTE,
  INVALIDO,
];

let app;
let db;

function identidad(uid, proveedor = "password") {
  return {
    uid,
    token: {
      firebase: {
        sign_in_provider: proveedor,
      },
    },
  };
}

function autorizar(uid, propietario, accion) {
  return autorizarAccionDocumental(
    db,
    identidad(uid),
    propietario,
    accion
  );
}

before(async () => {
  app = initializeApp({
    projectId: PROYECTO,
  });

  db = getFirestore(app, BASE_AISLADA);

  verificarEntorno(db);
  assert.equal(db.projectId, PROYECTO);
  assert.equal(db.databaseId, BASE_AISLADA);
  assert.equal((await db.listCollections()).length, 0);
  console.log("Base aislada:", BASE_AISLADA);

  const lote = db.batch();

  lote.create(
    db.collection("mensajeros").doc(ACTIVO),
    {
      rol: "mensajero",
      activo: true,
      disponible: false,
      servicioActualId: null,
    }
  );

  lote.create(
    db.collection("mensajeros").doc(INACTIVO),
    {
      rol: "mensajero",
      activo: false,
      disponible: false,
      servicioActualId: null,
    }
  );

  lote.create(
    db.collection("mensajeros").doc(CLIENTE),
    {
      rol: "cliente",
      activo: true,
    }
  );

  lote.create(
    db.collection("mensajeros").doc(INVALIDO),
    {
      rol: "mensajero",
      activo: "true",
    }
  );

  await lote.commit();
});

after(async () => {
  if (!app) return;

  try {
    if (db) {
      verificarEntorno(db);
      assert.equal(db.projectId, PROYECTO);
      assert.equal(db.databaseId, BASE_AISLADA);

      for (const uid of perfiles) {
        await db.collection("mensajeros")
          .doc(uid).delete();
      }

      for (const uid of perfiles) {
        const snapshot = await db
          .collection("mensajeros")
          .doc(uid).get();

        assert.equal(snapshot.exists, false);
      }

      assert.equal((await db.listCollections()).length, 0);
      console.log("Base aislada vacia:", BASE_AISLADA);
      console.log("Perfiles ficticios eliminados");
    }
  } finally {
    await deleteApp(app);
  }
});

test("01 - Acciones documentales correctas", () => {
  assert.deepEqual(ACCIONES_DOCUMENTALES, {
    SUBIR: "subir",
    CONSULTAR: "consultar",
    REVISAR: "revisar",
  });
});

test("02 - Identidad autenticada valida", () => {
  assert.equal(
    validarIdentidadDocumental(identidad(ACTIVO)),
    ACTIVO
  );
});

test("03 - Usuario sin autenticacion rechazado", () => {
  assert.throws(
    () => validarIdentidadDocumental(null),
    {code: "unauthenticated"}
  );
});

test("04 - UID invalido rechazado", () => {
  assert.throws(
    () => validarIdentidadDocumental(
      identidad("../otro")
    ),
    {code: "unauthenticated"}
  );
});

test("05 - Usuario anonimo rechazado", () => {
  assert.throws(
    () => validarIdentidadDocumental(
      identidad(ACTIVO, "anonymous")
    ),
    {code: "permission-denied"}
  );
});

test("06 - Identidad sin proveedor rechazada", () => {
  assert.throws(
    () => validarIdentidadDocumental({
      uid: ACTIVO,
      token: {},
    }),
    {code: "permission-denied"}
  );
});

test("07 - Mensajero activo puede subir documentos propios", async () => {
  const resultado = await autorizar(
    ACTIVO, ACTIVO, "subir"
  );

  assert.equal(resultado.autorizado, true);
  assert.equal(resultado.rol, "mensajero");
  assert.equal(resultado.actorId, ACTIVO);
  assert.equal(resultado.mensajeroId, ACTIVO);
  assert.equal(resultado.mensajeroActivo, true);
});

test("08 - Mensajero activo puede consultar documentos propios", async () => {
  const resultado = await autorizar(
    ACTIVO, ACTIVO, "consultar"
  );

  assert.equal(resultado.autorizado, true);
});

test("09 - Mensajero no puede aprobar sus documentos", async () => {
  await assert.rejects(
    () => autorizar(ACTIVO, ACTIVO, "revisar"),
    {code: "permission-denied"}
  );
});

test("10 - Mensajero no puede consultar documentos ajenos", async () => {
  await assert.rejects(
    () => autorizar(ACTIVO, INACTIVO, "consultar"),
    {code: "permission-denied"}
  );
});

test("11 - Mensajero no puede subir documentos ajenos", async () => {
  await assert.rejects(
    () => autorizar(ACTIVO, INACTIVO, "subir"),
    {code: "permission-denied"}
  );
});

test("12 - Mensajero no puede revisar documentos ajenos", async () => {
  await assert.rejects(
    () => autorizar(ACTIVO, INACTIVO, "revisar"),
    {code: "permission-denied"}
  );
});

test("13 - Mensajero inactivo puede renovar documentos", async () => {
  const resultado = await autorizar(
    INACTIVO, INACTIVO, "subir"
  );

  assert.equal(resultado.autorizado, true);
  assert.equal(resultado.mensajeroActivo, false);
});

test("14 - Mensajero inactivo puede consultar documentos propios", async () => {
  const resultado = await autorizar(
    INACTIVO, INACTIVO, "consultar"
  );

  assert.equal(resultado.autorizado, true);
  assert.equal(resultado.mensajeroActivo, false);
});

test("15 - Renovacion documental no reactiva al mensajero", async () => {
  const ref = db.collection("mensajeros")
    .doc(INACTIVO);

  const antes = (await ref.get()).data();

  await autorizar(INACTIVO, INACTIVO, "subir");

  const despues = (await ref.get()).data();

  assert.deepEqual(despues, antes);
  assert.equal(despues.activo, false);
  assert.equal(despues.disponible, false);
  assert.equal(despues.servicioActualId, null);
});

test("16 - Mensajero inactivo no puede revisar documentos", async () => {
  await assert.rejects(
    () => autorizar(INACTIVO, INACTIVO, "revisar"),
    {code: "permission-denied"}
  );
});

test("17 - Administrador puede consultar mensajero activo", async () => {
  const resultado = await autorizar(
    ADMIN_UID, ACTIVO, "consultar"
  );

  assert.equal(resultado.autorizado, true);
  assert.equal(resultado.rol, "administrador");
  assert.equal(resultado.actorId, ADMIN_UID);
});

test("18 - Administrador puede consultar mensajero inactivo", async () => {
  const resultado = await autorizar(
    ADMIN_UID, INACTIVO, "consultar"
  );

  assert.equal(resultado.autorizado, true);
  assert.equal(resultado.mensajeroActivo, false);
});

test("19 - Administrador puede revisar documentos", async () => {
  const resultado = await autorizar(
    ADMIN_UID, ACTIVO, "revisar"
  );

  assert.equal(resultado.autorizado, true);
  assert.equal(resultado.accion, "revisar");
});

test("20 - Administrador puede revisar mensajero inactivo", async () => {
  const resultado = await autorizar(
    ADMIN_UID, INACTIVO, "revisar"
  );

  assert.equal(resultado.autorizado, true);
});

test("21 - Administrador no puede subir por otro mensajero", async () => {
  await assert.rejects(
    () => autorizar(ADMIN_UID, ACTIVO, "subir"),
    {code: "permission-denied"}
  );
});

test("22 - Cliente no puede consultar documentos", async () => {
  await assert.rejects(
    () => autorizar(CLIENTE, ACTIVO, "consultar"),
    {code: "permission-denied"}
  );
});

test("23 - Cliente no puede crear documentos propios", async () => {
  await assert.rejects(
    () => autorizar(CLIENTE, CLIENTE, "subir"),
    {code: "permission-denied"}
  );
});

test("24 - Usuario sin perfil rechazado", async () => {
  await assert.rejects(
    () => autorizar(
      INEXISTENTE, INEXISTENTE, "subir"
    ),
    {code: "permission-denied"}
  );
});

test("25 - Perfil con estado invalido rechazado", async () => {
  await assert.rejects(
    () => autorizar(INVALIDO, INVALIDO, "subir"),
    {code: "permission-denied"}
  );
});

test("26 - Accion desconocida rechazada", async () => {
  await assert.rejects(
    () => autorizar(ACTIVO, ACTIVO, "eliminar"),
    {code: "invalid-argument"}
  );
});

test("27 - Identificador de propietario invalido rechazado", async () => {
  await assert.rejects(
    () => autorizar(ADMIN_UID, "../otro", "consultar"),
    {code: "invalid-argument"}
  );
});

test("28 - Administrador no puede ser propietario documental", async () => {
  await assert.rejects(
    () => autorizar(
      ADMIN_UID, ADMIN_UID, "consultar"
    ),
    {code: "invalid-argument"}
  );
});

test("29 - Administrador no puede consultar perfil inexistente", async () => {
  await assert.rejects(
    () => autorizar(
      ADMIN_UID, INEXISTENTE, "consultar"
    ),
    {code: "permission-denied"}
  );
});

test("30 - Rol administrativo enviado en token no concede permisos", async () => {
  const autenticacion = identidad(ACTIVO);

  autenticacion.token.admin = true;
  autenticacion.token.rol = "administrador";

  await assert.rejects(
    () => autorizarAccionDocumental(
      db,
      autenticacion,
      INACTIVO,
      "revisar"
    ),
    {code: "permission-denied"}
  );
});

test("31 - Proyecto externo rechazado", async () => {
  await assert.rejects(
    () => autorizarAccionDocumental(
      {projectId: "proyecto-externo"},
      identidad(ADMIN_UID),
      ACTIVO,
      "consultar"
    ),
    {code: "failed-precondition"}
  );
});

test("32 - Operacion sin emulador rechazada", async () => {
  const anterior = process.env.FIRESTORE_EMULATOR_HOST;

  try {
    delete process.env.FIRESTORE_EMULATOR_HOST;

    await assert.rejects(
      () => autorizar(ACTIVO, ACTIVO, "subir"),
      {code: "failed-precondition"}
    );
  } finally {
    process.env.FIRESTORE_EMULATOR_HOST = anterior;
  }
});

test("33 - Perfil eliminado pierde acceso documental", async () => {
  await db.collection("mensajeros")
    .doc(ACTIVO).delete();

  await assert.rejects(
    () => autorizar(ACTIVO, ACTIVO, "consultar"),
    {code: "permission-denied"}
  );
});

test("34 - Consulta directa de perfil inexistente rechazada", async () => {
  await assert.rejects(
    () => obtenerPerfilDocumental(db, INEXISTENTE),
    {code: "permission-denied"}
  );
});
