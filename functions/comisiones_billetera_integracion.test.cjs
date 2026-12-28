// BLOQUEAR LLAMADAS EXTERNAS MEDIANTE FETCH
globalThis.fetch = async () => {
  throw new Error("Llamada externa bloqueada durante las pruebas.");
};

// EVITAR CONEXIONES A FIREBASE AUTH REAL
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:65534";
process.env.STORAGE_EMULATOR_HOST = "http://127.0.0.1:15003";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:15003";

if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:15001") {
  throw new Error("Solo se permite el emulador aislado del puerto 8281.");
}


const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");

// PROTECCION: NO EJECUTAR CONTRA FIREBASE REAL
if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error(
      "Debes configurar FIRESTORE_EMULATOR_HOST antes de ejecutar.",
  );
}

if (!/^(localhost|127\.0\.0\.1):\d+$/.test(
    process.env.FIRESTORE_EMULATOR_HOST,
)) {
  throw new Error("Solo se permite un emulador local.");
}

process.env.GCLOUD_PROJECT = "demo-studio70-mejoras";
process.env.GOOGLE_CLOUD_PROJECT = "demo-studio70-mejoras";
process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: "demo-studio70-mejoras",
});

const funciones = require("./index.js");
const {
  getFirestore,
  Timestamp,
} = require("firebase-admin/firestore");
const {getApp, deleteApp} = require("firebase-admin/app");
const {randomUUID} = require("node:crypto");
const {getStorage} = require("firebase-admin/storage");
const sharp = require("sharp");
const {almacenarEvidencia} = require("./almacenamiento_evidencias");

const db = getFirestore();
const prefijo = randomUUID();

const cliente = "cliente-" + prefijo;
const mensajero1 = "mensajero1-" + prefijo;
const mensajero2 = "mensajero2-" + prefijo;

const referencias = [];

function referencia(coleccion, id) {
  const ref = id ?
    db.collection(coleccion).doc(id) :
    db.collection(coleccion).doc();

  referencias.push(ref);
  return ref;
}

const appEvidencias = getApp();
const bucketEvidencias = getStorage(appEvidencias)
    .bucket("demo-studio70-mejoras.appspot.com");

const objetosEvidencias = [];
let secuenciaImagen = 0;

/**
 * Almacena una fotografia JPEG en Storage DEMO.
 * @param {string} servicioId Identificador del servicio.
 * @param {string} uid Identificador del mensajero.
 * @param {string} tipo Tipo de evidencia.
 */
async function prepararEvidenciaFinanciera(servicioId, uid, tipo) {
  assert.equal(
      process.env.STORAGE_EMULATOR_HOST,
      "http://127.0.0.1:15003",
  );

  assert.equal(
      process.env.FIREBASE_STORAGE_EMULATOR_HOST,
      "127.0.0.1:15003",
  );

  const tono = (secuenciaImagen * 37 + 61) % 255;
  secuenciaImagen++;

  const bytes = await sharp({
    create: {
      width: 640,
      height: 480,
      channels: 3,
      background: {
        r: tono,
        g: (tono + 71) % 255,
        b: (tono + 149) % 255,
      },
    },
  }).jpeg({quality: 90}).toBuffer();

  const resultado = await almacenarEvidencia({
    app: appEvidencias,
    db,
    bucket: bucketEvidencias,
    uid,
    datos: {
      servicioId,
      tipo,
      contenidoBase64: bytes.toString("base64"),
    },
  });

  const evidenciaRef = db.collection("evidencias_servicios")
      .doc(servicioId)
      .collection("fotografias")
      .doc(tipo);

  const snapshot = await evidenciaRef.get();

  assert.equal(snapshot.exists, true);
  assert.equal(snapshot.data().estado, "almacenada");
  assert.equal(snapshot.data().mensajeroId, uid);
  assert.equal(snapshot.data().tipo, tipo);
  assert.equal(snapshot.data().servicioId, servicioId);
  assert.match(snapshot.data().sha256, /^[a-f0-9]{64}$/);
  assert.ok(snapshot.data().generacion);
  assert.ok(snapshot.data().rutaPrivada);
  assert.ok(resultado);

  referencias.push(evidenciaRef);
  objetosEvidencias.push(snapshot.data().rutaPrivada);

  console.log("EVIDENCIA_DEMO_OK", servicioId, tipo);

  return resultado;
}

/**
 * Elimina los objetos creados por este test.
 */
async function limpiarObjetosEvidencias() {
  for (const ruta of objetosEvidencias) {
    await bucketEvidencias.file(ruta).delete({
      ignoreNotFound: true,
    });
  }
}
function ejecutar(funcion, uid, data) {
  if (funcion === funciones.aceptarServicio) {
    data = {versionMultiservicio: 1, ...data};
  }

  return funcion.run({
    auth: {uid},
    data,
  });
}

async function crearMensajero(uid) {
  await referencia("billeteras_mensajeros", uid).set({
    saldo: 10000,
    mensajeroId: uid,
  });
  await referencia("mensajeros", uid).set({
    nombre: "Mensajero de prueba",
    rol: "mensajero",
    activo: true,
    disponible: true,
    servicioActualId: null,
  });

  await referencia("ubicaciones_mensajeros", uid).set({
    latitud: 6.25,
    longitud: -75.57,
    ultimaActualizacion: Timestamp.now(),
  });
}

async function crearCotizacion() {
  const ref = referencia("cotizaciones");

  await ref.set({
    usuarioId: cliente,
    origen: {
      placeId: "origen-prueba",
      direccion: "Direccion de prueba 1",
      latitud: 6.25,
      longitud: -75.57,
      municipio: "Medellin",
      barrio: "Castilla",
      departamento: "Antioquia",
    },
    destino: {
      placeId: "destino-prueba",
      direccion: "Direccion de prueba 2",
      latitud: 6.33,
      longitud: -75.55,
      municipio: "Bello",
      barrio: "Centro",
      departamento: "Antioquia",
    },
    distanciaMetros: 10000,
    distanciaKm: 10,
    duracion: "1800s",
    precioTotal: 12000,
    comisionEmpresa: 1200,
    gananciaMensajero: 10800,
    moneda: "COP",
    estado: "vigente",
    utilizada: false,
    fechaCreacion: Timestamp.now(),
    fechaVencimiento: Timestamp.fromMillis(
        Date.now() + 900000,
    ),
  });

  return ref;
}

function datosPedido(cotizacionId) {
  return {
    cotizacionId,
    nombre: "Cliente de prueba",
    telefono: "3000000000",
    descripcion: "Paquete de prueba",
  };
}

function registrarServicio(id) {
  referencia("solicitudes", id);
  referencia("rastreo", id);
  referencia("movimientos_billetera", "comision_" + id);
  referencia("movimientos_billetera", "devolucion_" + id);
  referencia("servicios_disponibles", id);
}

let servicioId;
let ganador;
let perdedor;

before(async () => {
  assert.equal(getApp().options.projectId, "demo-studio70-mejoras");

  await Promise.all([
    crearMensajero(mensajero1),
    crearMensajero(mensajero2),
  ]);
});

after(async () => {
  try {
    await limpiarObjetosEvidencias();
    await Promise.all(
        referencias.map((ref) => ref.delete()),
    );
  } finally {
    await deleteApp(getApp());
  }
});

// PRUEBA 1
test("01 - Confirmaciones simultaneas no duplican pedidos", async () => {
  const cotizacion = await crearCotizacion();

  const resultados = await Promise.all([
    ejecutar(
        funciones.confirmarServicio,
        cliente,
        datosPedido(cotizacion.id),
    ),
    ejecutar(
        funciones.confirmarServicio,
        cliente,
        datosPedido(cotizacion.id),
    ),
  ]);

  for (const resultado of resultados) {
    registrarServicio(resultado.solicitudId);
  }

  servicioId = resultados[0].solicitudId;

  assert.equal(
      resultados[0].solicitudId,
      resultados[1].solicitudId,
  );

  assert.equal(
      resultados.filter((r) => !r.pedidoExistente).length,
      1,
  );

  const pedidos = await db.collection("solicitudes")
      .where("cotizacionId", "==", cotizacion.id)
      .get();

  assert.equal(pedidos.size, 1);
});

// PRUEBA 2
test("02 - Dos mensajeros no pueden aceptar el mismo pedido", async () => {
  assert.ok(servicioId);

  const resultados = await Promise.allSettled([
    ejecutar(
        funciones.aceptarServicio,
        mensajero1,
        {servicioId},
    ),
    ejecutar(
        funciones.aceptarServicio,
        mensajero2,
        {servicioId},
    ),
  ]);

  const exitosos = resultados.filter(
      (r) => r.status === "fulfilled",
  );

  const rechazados = resultados.filter(
      (r) => r.status === "rejected",
  );

  assert.equal(exitosos.length, 1);
  assert.equal(rechazados.length, 1);
  assert.equal(
      rechazados[0].reason.code,
      "failed-precondition",
  );

  ganador = resultados[0].status === "fulfilled" ?
    mensajero1 : mensajero2;

  perdedor = ganador === mensajero1 ?
    mensajero2 : mensajero1;

  const pedido = await db.collection("solicitudes")
      .doc(servicioId).get();

  assert.equal(pedido.data().mensajeroId, ganador);
  assert.equal(pedido.data().estado, "asignado");

  assert.equal(await consultarSaldo(ganador), 8800);
  assert.equal(await consultarSaldo(perdedor), 10000);

  const movimiento = await db
      .collection("movimientos_billetera")
      .doc("comision_" + servicioId).get();

  assert.equal(movimiento.data().monto, 1200);
  assert.equal(movimiento.data().mensajeroId, ganador);
  assert.equal(movimiento.data().saldoPosterior, 8800);

  const disponible = await db.collection("servicios_disponibles")
      .doc(servicioId).get();

  assert.equal(disponible.exists, false);
});

// PRUEBA 3
test("03 - Reintentar aceptacion no duplica asignacion", async () => {
  assert.ok(ganador);

  const resultado = await ejecutar(
      funciones.aceptarServicio,
      ganador,
      {servicioId},
  );

  assert.equal(resultado.exitoso, true);
  assert.equal(resultado.pedidoExistente, true);
  assert.equal(await consultarSaldo(ganador), 8800);
});

// PRUEBA 4
test("04 - Otro mensajero no puede modificar el pedido", async () => {
  assert.ok(perdedor);

  await assert.rejects(
      ejecutar(
          funciones.actualizarEstadoServicio,
          perdedor,
          {
            servicioId,
            nuevoEstado: "recogido",
          },
      ),
      {code: "permission-denied"},
  );
});

// PRUEBA 5
test("05 - No se puede entregar sin recoger el paquete", async () => {
  assert.ok(ganador);

  await assert.rejects(
      ejecutar(
          funciones.actualizarEstadoServicio,
          ganador,
          {
            servicioId,
            nuevoEstado: "entregado",
          },
      ),
      {code: "failed-precondition"},
  );
});

// PRUEBA 6
test("06 - APK anterior no puede aceptar nuevos pedidos", async () => {
  assert.ok(ganador);

  const cotizacion = await crearCotizacion();

  const pedido = await ejecutar(
      funciones.confirmarServicio,
      cliente,
      datosPedido(cotizacion.id),
  );

  registrarServicio(pedido.solicitudId);

  await assert.rejects(
      ejecutar(
          funciones.aceptarServicio,
          ganador,
          {servicioId: pedido.solicitudId, versionMultiservicio: 0},
      ),
      {code: "failed-precondition"},
  );
});

// PRUEBA 7
test("07 - Recogida y traslado respetan el orden", async () => {
  assert.ok(ganador);


  await prepararEvidenciaFinanciera(
      servicioId, ganador, "recogida");
for (const estado of ["recogido", "en_camino"]) {
    const resultado = await ejecutar(
        funciones.actualizarEstadoServicio,
        ganador,
        {
          servicioId,
          nuevoEstado: estado,
        },
    );

    assert.equal(resultado.estado, estado);
  }
});

// PRUEBA 8
test("08 - Entregas simultaneas no duplican la finalizacion", async () => {
  assert.ok(ganador);


  await prepararEvidenciaFinanciera(
      servicioId, ganador, "entrega");
const datos = {
    servicioId,
    nuevoEstado: "entregado",
  };

  const resultados = await Promise.all([
    ejecutar(
        funciones.actualizarEstadoServicio,
        ganador,
        datos,
    ),
    ejecutar(
        funciones.actualizarEstadoServicio,
        ganador,
        datos,
    ),
  ]);

  assert.equal(
      resultados.filter((r) => !r.yaActualizado).length,
      1,
  );

  const pedido = await db.collection("solicitudes")
      .doc(servicioId).get();

  const mensajero = await db.collection("mensajeros")
      .doc(ganador).get();

  const rastreo = await db.collection("rastreo")
      .doc(servicioId).get();

  assert.equal(pedido.data().estado, "entregado");
  assert.equal(rastreo.data().estado, "entregado");
  assert.equal(mensajero.data().disponible, true);
  assert.equal(mensajero.data().servicioActualId, null);
  assert.equal(pedido.data().precioTotal, 12000);
  assert.equal(pedido.data().comisionEmpresa, 1200);
  assert.equal(pedido.data().gananciaMensajero, 10800);
  assert.equal(await consultarSaldo(ganador), 8800);

  const devolucion = await db
      .collection("movimientos_billetera")
      .doc("devolucion_" + servicioId).get();

  assert.equal(devolucion.exists, false);
});





async function consultarSaldo(uid) {
  const wallet = await db
      .collection("billeteras_mensajeros")
      .doc(uid).get();

  return wallet.exists ? wallet.data().saldo : 0;
}

async function nuevoServicioFinanciero() {
  const cotizacion = await crearCotizacion();

  const pedido = await ejecutar(
      funciones.confirmarServicio,
      cliente,
      datosPedido(cotizacion.id),
  );

  registrarServicio(pedido.solicitudId);

  return pedido.solicitudId;
}

async function actualizarGPS(uid) {
  await db.collection("ubicaciones_mensajeros")
      .doc(uid).update({
        ultimaActualizacion: Timestamp.now(),
      });
}

test("09 - Saldo insuficiente impide aceptar", async () => {
  const uid = perdedor;

  await db.collection("billeteras_mensajeros")
      .doc(uid).update({saldo: 1199});

  await actualizarGPS(uid);

  const id = await nuevoServicioFinanciero();

  await assert.rejects(
      ejecutar(funciones.aceptarServicio, uid, {
        servicioId: id,
      }),
      {code: "failed-precondition"},
  );

  assert.equal(await consultarSaldo(uid), 1199);

  const pedido = await db.collection("solicitudes")
      .doc(id).get();

  assert.equal(pedido.data().estado, "pendiente");

  const movimiento = await db
      .collection("movimientos_billetera")
      .doc("comision_" + id).get();

  assert.equal(movimiento.exists, false);

  await db.collection("billeteras_mensajeros")
      .doc(uid).update({saldo: 10000});
});

test("10 - Saldo exacto permite aceptar y quedar en cero", async () => {
  const uid = perdedor;

  await db.collection("billeteras_mensajeros")
      .doc(uid).update({saldo: 1200});

  await actualizarGPS(uid);

  const id = await nuevoServicioFinanciero();

  await ejecutar(funciones.aceptarServicio, uid, {
    servicioId: id,
  });

  assert.equal(await consultarSaldo(uid), 0);

  const reglas = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "../firestore.rules"),
      "utf8",
  );

  const coincidencia = reglas.match(
      /request\.auth\.uid\s*==\s*'([^']+)'/,
  );

  assert.ok(coincidencia);

  const admin = coincidencia[1];

  const cancelar = () => ejecutar(
      funciones.cambiarEstadoServicioAdmin,
      admin,
      {
        servicioId: id,
        nuevoEstado: "cancelado",
      },
  );

  await Promise.all([
    cancelar(),
    cancelar(),
    cancelar(),
  ]);

  assert.equal(await consultarSaldo(uid), 1200);

  const movimiento = await db
      .collection("movimientos_billetera")
      .doc("devolucion_" + id).get();

  assert.equal(movimiento.exists, true);
  assert.equal(movimiento.data().monto, 1200);
  assert.equal(movimiento.data().tipo, "devolucion");
  assert.equal(movimiento.data().saldoPosterior, 1200);

  const mensajero = await db.collection("mensajeros")
      .doc(uid).get();

  assert.equal(mensajero.data().servicioActualId, null);
  assert.equal(mensajero.data().disponible, true);

  await cancelar();

  assert.equal(await consultarSaldo(uid), 1200);
});

test("11 - Dos servicios simultaneos generan dos cobros", async () => {
  const uid = ganador;

  await actualizarGPS(uid);

  const ids = [
    await nuevoServicioFinanciero(),
    await nuevoServicioFinanciero(),
  ];

  const saldoInicial = await consultarSaldo(uid);

  const resultados = await Promise.allSettled(
      ids.map((id) => ejecutar(
          funciones.aceptarServicio,
          uid,
          {servicioId: id},
      )),
  );

  assert.equal(
      resultados.filter((r) => r.status === "fulfilled").length,
      2,
  );

  assert.equal(
      resultados.filter((r) => r.status === "rejected").length,
      0,
  );

  assert.equal(
      await consultarSaldo(uid),
      saldoInicial - 2400,
  );

  const movimientos = await Promise.all(
      ids.map((id) => db.collection("movimientos_billetera")
          .doc("comision_" + id).get()),
  );

  assert.equal(
      movimientos.filter((m) => m.exists).length,
      2,
  );
});

test("12 - Capacidad real, comisiones y liberacion", async () => {
  const uid = "multiservicio-" + prefijo;

  await crearMensajero(uid);

  await db.collection("billeteras_mensajeros")
      .doc(uid).update({saldo: 30000});

  const ids = [];

  for (let i = 0; i < 11; i++) {
    ids.push(await nuevoServicioFinanciero());
  }

  for (const id of ids.slice(0, 10)) {
    await actualizarGPS(uid);

    const resultado = await ejecutar(
        funciones.aceptarServicio,
        uid,
        {servicioId: id},
    );

    assert.equal(resultado.exitoso, true);
  }

  const perfil = db.collection("mensajeros").doc(uid);

  let datos = (await perfil.get()).data();

  assert.equal(datos.serviciosActivosIds.length, 10);
  assert.equal(new Set(datos.serviciosActivosIds).size, 10);
  assert.equal(await consultarSaldo(uid), 18000);

  assert.deepEqual(
      new Set(datos.serviciosActivosIds),
      new Set(ids.slice(0, 10)),
  );

  assert.equal(
      Object.keys(datos.clientesPorServicioActivo).length,
      10,
  );

  assert.deepEqual(datos.clientesGpsAutorizados, [cliente]);

  await actualizarGPS(uid);

  await assert.rejects(
      ejecutar(funciones.aceptarServicio, uid, {
        servicioId: ids[10],
      }),
      {code: "failed-precondition"},
  );

  assert.equal(await consultarSaldo(uid), 18000);

  const movimiento11 = await db
      .collection("movimientos_billetera")
      .doc("comision_" + ids[10]).get();

  assert.equal(movimiento11.exists, false);

  const pendiente = await db.collection("solicitudes")
      .doc(ids[10]).get();

  assert.equal(pendiente.data().estado, "pendiente");

  // Reintento cuando ya tiene diez servicios.
  await ejecutar(funciones.aceptarServicio, uid, {
    servicioId: ids[0],
  });

  assert.equal(await consultarSaldo(uid), 18000);

  // Finalizar exclusivamente el primer servicio.
  for (const estado of ["recogido", "en_camino", "entregado"]) {
        if (estado === "recogido") {
      await prepararEvidenciaFinanciera(
          ids[0], uid, "recogida");
    }
    if (estado === "entregado") {
      await prepararEvidenciaFinanciera(
          ids[0], uid, "entrega");
    }
await ejecutar(
        funciones.actualizarEstadoServicio,
        uid,
        {
          servicioId: ids[0],
          nuevoEstado: estado,
        },
    );
  }

  datos = (await perfil.get()).data();

  assert.equal(datos.serviciosActivosIds.length, 9);
  assert.equal(datos.serviciosActivosIds.includes(ids[0]), false);
  assert.equal(datos.servicioActualId, ids[1]);
  assert.equal(datos.disponible, true);
  assert.equal(await consultarSaldo(uid), 18000);

  assert.equal(
      Object.hasOwn(datos.clientesPorServicioActivo, ids[0]),
      false,
  );

  // El mismo cliente conserva otros pedidos activos.
  assert.deepEqual(datos.clientesGpsAutorizados, [cliente]);

  await actualizarGPS(uid);

  await ejecutar(funciones.aceptarServicio, uid, {
    servicioId: ids[10],
  });

  datos = (await perfil.get()).data();

  assert.equal(datos.serviciosActivosIds.length, 10);
  assert.equal(await consultarSaldo(uid), 16800);

  // No disponible voluntariamente, conservando sus servicios.
  await perfil.update({disponible: false});

  for (const id of ids.slice(1)) {
        for (const estado of ["recogido", "en_camino", "entregado"]) {
      if (estado === "recogido") {
        await prepararEvidenciaFinanciera(
            id, uid, "recogida");
      }
      if (estado === "entregado") {
        await prepararEvidenciaFinanciera(
            id, uid, "entrega");
      }
await ejecutar(
          funciones.actualizarEstadoServicio,
          uid,
          {
            servicioId: id,
            nuevoEstado: estado,
          },
      );
    }
  }

  datos = (await perfil.get()).data();

  assert.deepEqual(datos.serviciosActivosIds, []);
  assert.equal(datos.servicioActualId, null);
  assert.equal(datos.disponible, false);
  assert.deepEqual(datos.clientesGpsAutorizados, []);
  assert.deepEqual(datos.clientesPorServicioActivo, {});
  assert.equal(await consultarSaldo(uid), 16800);

  for (const id of ids) {
    const movimiento = await db
        .collection("movimientos_billetera")
        .doc("comision_" + id).get();

    assert.equal(movimiento.exists, true);
    assert.equal(movimiento.data().monto, 1200);
    assert.equal(movimiento.data().mensajeroId, uid);
  }
});
