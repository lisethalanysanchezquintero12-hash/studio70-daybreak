"use strict";

const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");

const {
  doc,
  getDocFromServer,
  setDoc,
  updateDoc,
  serverTimestamp,
} = require("firebase/firestore");

const {
  camposServiciosActivos,
} = require("./capacidad_mensajeros");

const {
  camposAutorizacionGps,
} = require("./autorizacion_gps_multiservicio");

const proyecto = "demo-studio70-gps";

assert.equal(
    process.env.FIRESTORE_EMULATOR_HOST,
    "127.0.0.1:8489",
);

assert.equal(process.env.GCLOUD_PROJECT, proyecto);

const reglas = fs.readFileSync(
    path.join(__dirname, "../firestore.rules"),
    "utf8",
);

const admin = reglas.match(
    /request\.auth\.uid\s*==\s*'([^']+)'/,
)[1];

const mensajero = "mensajero-gps-prueba";
const otroMensajero = "otro-mensajero-gps";
const clienteA = "cliente-gps-a";
const clienteB = "cliente-gps-b";
const intruso = "cliente-gps-intruso";

const id = (n) => String(n).padStart(20, "0");

let entorno;

function dbUsuario(uid) {
  return uid ?
    entorno.authenticatedContext(uid).firestore() :
    entorno.unauthenticatedContext().firestore();
}

function perfilRef(db) {
  return doc(db, "mensajeros", mensajero);
}

function gpsRef(db) {
  return doc(db, "ubicaciones_mensajeros", mensajero);
}

function pedidoRef(db) {
  return doc(db, "servicios_disponibles", id(99));
}

function ubicacion() {
  return {
    latitud: 6.25,
    longitud: -75.57,
    precision: 10,
    velocidad: 0,
    direccion: 0,
    ultimaActualizacion: serverTimestamp(),
  };
}

function construirPerfil(servicios, disponible = true) {
  let perfil = {
    activo: true,
    rol: "mensajero",
    disponible,
    servicioActualId: null,
  };

  for (const [servicioId, usuarioId] of servicios) {
    const activos = [
      ...(perfil.serviciosActivosIds || []),
      servicioId,
    ];

    perfil = {
      ...perfil,
      ...camposServiciosActivos(activos),
      ...camposAutorizacionGps(
          perfil, activos, servicioId, usuarioId,
      ),
    };
  }

  if (servicios.length === 0) {
    perfil = {
      ...perfil,
      ...camposServiciosActivos([]),
      clientesPorServicioActivo: {},
      clientesGpsAutorizados: [],
    };
  }

  return perfil;
}

async function guardarPerfil(perfil) {
  await entorno.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(perfilRef(ctx.firestore()), perfil);
  });
}

async function leerGps(uid) {
  return getDocFromServer(gpsRef(dbUsuario(uid)));
}

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: proyecto,
    firestore: {
      host: "127.0.0.1",
      port: 8489,
      rules: reglas,
    },
  });

  await entorno.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();

    await setDoc(gpsRef(db), ubicacion());

    await setDoc(pedidoRef(db), {
      estado: "disponible",
    });

    await setDoc(doc(db, "mensajeros", otroMensajero), {
      activo: true,
      rol: "mensajero",
      disponible: true,
      servicioActualId: null,
    });

    await setDoc(doc(db, "solicitudes", id(1)), {
      usuarioId: clienteA,
      mensajeroId: mensajero,
      estado: "asignado",
    });
  });

  await guardarPerfil(construirPerfil([
    [id(1), clienteA],
    [id(2), clienteB],
  ]));
});

after(async () => {
  if (entorno) {
    await entorno.cleanup();
  }
});

test("01 - Primer cliente autorizado", async () => {
  await assertSucceeds(leerGps(clienteA));
});

test("02 - Segundo cliente autorizado", async () => {
  await assertSucceeds(leerGps(clienteB));
});

test("03 - Cliente ajeno bloqueado", async () => {
  await assertFails(leerGps(intruso));
});

test("04 - Usuario anonimo sin autenticar bloqueado", async () => {
  await assertFails(leerGps(null));
});

test("05 - Otro mensajero no puede consultar GPS", async () => {
  await assertFails(leerGps(otroMensajero));
});

test("06 - Administrador conserva acceso GPS", async () => {
  await assertSucceeds(leerGps(admin));
});

test("07 - Mensajero no puede alterar autorizaciones", async () => {
  const ref = perfilRef(dbUsuario(mensajero));

  await assertFails(updateDoc(ref, {
    clientesGpsAutorizados: [intruso],
  }));

  await assertFails(updateDoc(ref, {
    clientesPorServicioActivo: {
      [id(1)]: intruso,
    },
  }));
});

test("08 - Mensajero no puede alterar capacidad", async () => {
  const ref = perfilRef(dbUsuario(mensajero));

  await assertFails(updateDoc(ref, {
    serviciosActivosIds: [],
  }));

  await assertFails(updateDoc(ref, {
    servicioActualId: null,
  }));
});

test("09 - Pausar pedidos conserva GPS activo", async () => {
  const db = dbUsuario(mensajero);

  await assertSucceeds(updateDoc(perfilRef(db), {
    disponible: false,
  }));

  await assertSucceeds(setDoc(gpsRef(db), ubicacion()));

  await assertSucceeds(leerGps(clienteA));
  await assertSucceeds(leerGps(clienteB));

  await assertFails(getDocFromServer(pedidoRef(db)));
});

test("10 - Reactivar disponibilidad con capacidad", async () => {
  const db = dbUsuario(mensajero);

  await assertSucceeds(updateDoc(perfilRef(db), {
    disponible: true,
  }));

  await assertSucceeds(getDocFromServer(pedidoRef(db)));
});

test("11 - Capacidad completa bloquea nuevos pedidos", async () => {
  const servicios = Array.from(
      {length: 10},
      (_, i) => [id(i + 1), clienteA],
  );

  await guardarPerfil(construirPerfil(servicios));

  const db = dbUsuario(mensajero);

  await assertFails(getDocFromServer(pedidoRef(db)));
  await assertSucceeds(leerGps(clienteA));

  await assertSucceeds(updateDoc(perfilRef(db), {
    disponible: false,
  }));

  await assertFails(updateDoc(perfilRef(db), {
    disponible: true,
  }));
});

test("12 - Finalizar un pedido revoca solo su cliente", async () => {
  const anterior = construirPerfil([
    [id(1), clienteA],
    [id(2), clienteB],
  ]);

  const activos = [id(2)];

  await guardarPerfil({
    ...anterior,
    ...camposServiciosActivos(activos),
    ...camposAutorizacionGps(
        anterior, activos, id(1), clienteA,
    ),
  });

  await assertFails(leerGps(clienteA));
  await assertSucceeds(leerGps(clienteB));
});

test("13 - Cliente con otro pedido conserva acceso", async () => {
  const anterior = construirPerfil([
    [id(1), clienteA],
    [id(2), clienteA],
  ]);

  const activos = [id(2)];

  await guardarPerfil({
    ...anterior,
    ...camposServiciosActivos(activos),
    ...camposAutorizacionGps(
        anterior, activos, id(1), clienteA,
    ),
  });

  await assertSucceeds(leerGps(clienteA));
});

test("14 - Ultima entrega revoca acceso GPS", async () => {
  const anterior = construirPerfil([
    [id(1), clienteA],
  ], false);

  await guardarPerfil({
    ...anterior,
    ...camposServiciosActivos([]),
    ...camposAutorizacionGps(
        anterior, [], id(1), clienteA,
    ),
  });

  await assertFails(leerGps(clienteA));

  const db = dbUsuario(mensajero);

  await assertFails(setDoc(gpsRef(db), ubicacion()));
});

test("15 - Disponible sin pedidos no expone GPS a clientes", async () => {
  await guardarPerfil(construirPerfil([]));

  const db = dbUsuario(mensajero);

  await assertSucceeds(setDoc(gpsRef(db), ubicacion()));

  await assertFails(leerGps(clienteA));
  await assertFails(leerGps(clienteB));
});

test("16 - Perfil inconsistente bloquea acceso GPS", async () => {
  const perfil = construirPerfil([
    [id(1), clienteA],
  ]);

  perfil.clientesGpsAutorizados.push(intruso);

  await guardarPerfil(perfil);

  await assertFails(leerGps(intruso));
  await assertFails(leerGps(clienteA));
});

test("17 - Mensajero suspendido pierde permisos GPS", async () => {
  const perfil = construirPerfil([
    [id(1), clienteA],
  ]);

  perfil.activo = false;

  await guardarPerfil(perfil);

  await assertFails(leerGps(clienteA));

  const db = dbUsuario(mensajero);

  await assertFails(setDoc(gpsRef(db), ubicacion()));
});

test("18 - Compatibilidad GPS con servicio anterior", async () => {
  await guardarPerfil({
    activo: true,
    rol: "mensajero",
    disponible: false,
    servicioActualId: id(1),
  });

  await assertSucceeds(leerGps(clienteA));
  await assertFails(leerGps(clienteB));
});

test("19 - Cliente no puede modificar GPS", async () => {
  const db = dbUsuario(clienteA);

  await assertFails(setDoc(gpsRef(db), ubicacion()));
});

test("20 - Otro mensajero no puede modificar GPS", async () => {
  const db = dbUsuario(otroMensajero);

  await assertFails(setDoc(gpsRef(db), ubicacion()));
});