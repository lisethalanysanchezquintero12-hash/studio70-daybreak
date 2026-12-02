const {test, after} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

process.env.GCLOUD_PROJECT = "demo-studio70-security";
process.env.GOOGLE_CLOUD_PROJECT = "demo-studio70-security";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8181";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:65534";

process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: "demo-studio70-security"
});

process.env.GOOGLE_ROUTES_API_KEY = "clave-ficticia";
process.env.GOOGLE_PLACES_API_KEY = "clave-ficticia";

let distanciaMetros = 0;

globalThis.fetch = async (url) => {
  const direccion = new URL(url);

  if (direccion.hostname === "places.googleapis.com") {
    const id = direccion.pathname.split("/").pop();

    return {
      ok: true,
      json: async () => ({
        id,
        formattedAddress: "Direccion de prueba " + id,
        location: {
          latitude: 6.25,
          longitude: -75.57
        },
        addressComponents: [
          {
            types: ["locality"],
            longText: "Medellin"
          },
          {
            types: ["neighborhood"],
            longText: "Castilla"
          },
          {
            types: ["administrative_area_level_1"],
            longText: "Antioquia"
          }
        ]
      })
    };
  }

  if (direccion.hostname === "routes.googleapis.com") {
    return {
      ok: true,
      json: async () => ({
        routes: [
          {
            distanceMeters: distanciaMetros,
            duration: "600s",
            polyline: {
              encodedPolyline: ""
            }
          }
        ]
      })
    };
  }

  throw new Error("Conexion externa bloqueada.");
};

const funciones = require("./index.js");
const {getFirestore} = require("firebase-admin/firestore");
const {getApp, deleteApp} = require("firebase-admin/app");

const db = getFirestore();
const referencias = [];

const casos = [
  [1000, 6000, 600, 5400],
  [4990, 6000, 600, 5400],
  [5000, 6000, 600, 5400],
  [5001, 6001, 600, 5401],
  [5010, 6012, 601, 5411],
  [8510, 10212, 1021, 9191],
  [10000, 12000, 1200, 10800],
  [15000, 18000, 1800, 16200],
  [20000, 24000, 2400, 21600],
  [50000, 60000, 6000, 54000]
];

for (const [metros, precio, comision, ganancia] of casos) {
  test(`Tarifa correcta para ${metros} metros`, async () => {
    distanciaMetros = metros;

    const uid = "tarifa-" + randomUUID();

    referencias.push(
      db.collection("control_cotizaciones_usuarios").doc(uid)
    );

    const resultado = await funciones.cotizarServicio.run({
      auth: {uid, token: {}},
      data: {
        origen: {placeId: "origen-prueba"},
        destino: {placeId: "destino-prueba"},
        precioTotal: 1,
        comisionEmpresa: 0,
        gananciaMensajero: 999999
      }
    });

    const ref = db.collection("cotizaciones")
      .doc(resultado.cotizacionId);

    referencias.push(ref);

    assert.equal(resultado.exitoso, true);
    assert.equal(resultado.distanciaMetros, metros);
    assert.equal(resultado.distanciaKm, metros / 1000);
    assert.equal(resultado.precioTotal, precio);
    assert.equal(resultado.comisionEmpresa, comision);
    assert.equal(resultado.gananciaMensajero, ganancia);

    const documento = await ref.get();
    const datos = documento.data();

    assert.equal(datos.precioTotal, precio);
    assert.equal(datos.comisionEmpresa, comision);
    assert.equal(datos.gananciaMensajero, ganancia);
    assert.equal(datos.usuarioId, uid);
    assert.equal(comision + ganancia, precio);
  });
}

after(async () => {
  try {
    await Promise.all(
      referencias.map((ref) => ref.delete())
    );
  } finally {
    await deleteApp(getApp());
  }
});

