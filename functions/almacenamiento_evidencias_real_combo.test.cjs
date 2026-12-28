"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const sharp = require("sharp");
const motor = require("./evidencias_servicios");

process.env.GCLOUD_PROJECT = "demo-studio70-mejoras";
process.env.FUNCTIONS_EMULATOR = "true";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:15001";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:15000";
process.env.STUDIO70_PRODUCCION_HABILITADA = "false";
process.env.STORAGE_EMULATOR_HOST = "127.0.0.1:15003";

const originalLoad = Module._load;

Module._load = function(request, parent, isMain) {
  if (request === "firebase-admin/firestore") {
    return {
      FieldValue: {
        serverTimestamp: () => ({
          toMillis: () => Date.now(),
        }),
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

let almacenamiento;

try {
  almacenamiento = require("./almacenamiento_evidencias");
} finally {
  Module._load = originalLoad;
}

const UID = "mensajero_1";
const SERVICE = "A1234567890123456789";

function snapshot(value) {
  return {
    exists: value !== undefined,
    data: () => value,
  };
}

function crearEntorno(servicio) {
  const docs = new Map();
  const objetos = new Map();

  docs.set("mensajeros/" + UID, {
    activo: true,
    rol: "mensajero",
  });

  docs.set("solicitudes/" + SERVICE, servicio);

  function referencia(path) {
    return {
      path,

      collection(nombre) {
        return {
          doc(id) {
            return referencia(path + "/" + nombre + "/" + id);
          },
        };
      },

      async get() {
        return snapshot(docs.get(path));
      },
    };
  }

  const db = {
    projectId: "demo-studio70-mejoras",
    collection(nombre) {
      return {
        doc(id) {
          return referencia(nombre + "/" + id);
        },
      };
    },

    async runTransaction(callback) {
      const escrituras = [];

      const tx = {
        async get(ref) {
          return snapshot(docs.get(ref.path));
        },

        create(ref, value) {
          escrituras.push({
            tipo: "create",
            path: ref.path,
            value,
          });
        },

        update(ref, value) {
          escrituras.push({
            tipo: "update",
            path: ref.path,
            value,
          });
        },
      };

      const resultado = await callback(tx);

      for (const w of escrituras) {
        if (w.tipo === "create") {
          assert.equal(docs.has(w.path), false);
          docs.set(w.path, w.value);
        } else {
          assert.ok(docs.has(w.path));
          docs.set(w.path, {
            ...docs.get(w.path),
            ...w.value,
          });
        }
      }

      return resultado;
    },
  };

  const bucket = {
    name: "demo-studio70-mejoras.appspot.com",

    file(path) {
      return {
        async save(bytes, options) {
          if (options.preconditionOpts.ifGenerationMatch !== 0) {
            throw new Error("Precondicion incorrecta");
          }

          if (objetos.has(path)) {
            const error = new Error("Objeto existente");
            error.code = 412;
            throw error;
          }

          objetos.set(path, {
            bytes: Buffer.from(bytes),
            generation: "123456789",
            contentType: options.metadata.contentType,
          });
        },

        async getMetadata() {
          const item = objetos.get(path);
          if (!item) throw new Error("Objeto inexistente");

          return [{
            generation: item.generation,
            size: String(item.bytes.length),
            contentType: item.contentType,
          }];
        },

        async download() {
          const item = objetos.get(path);
          if (!item) throw new Error("Objeto inexistente");

          return [Buffer.from(item.bytes)];
        },
      };
    },
  };

  return {db, bucket, docs, objetos};
}

async function imagen(color) {
  return sharp({
    create: {
      width: 640,
      height: 480,
      channels: 3,
      background: color,
    },
  }).jpeg().toBuffer();
}

const servicioIndividual = {
  estado: "asignado",
  mensajeroId: UID,
};

const servicioCombo = {
  modalidad: "combo",
  versionCombo: 1,
  versionEvidencias: 1,
  estado: "en_camino",
  mensajeroId: UID,
  cantidadEntregas: 2,
  entregaActual: 1,
  entregasCompletadas: 0,
  entregas: [
    {orden: 1, estado: "pendiente"},
    {orden: 2, estado: "pendiente"},
  ],
};

test("01 - Modulo original carga correctamente", () => {
  assert.equal(
    typeof almacenamiento.almacenarEvidencia,
    "function",
  );
});

test("02 - Almacenamiento individual de recogida", async () => {
  const f = crearEntorno({...servicioIndividual});
  const bytes = await imagen("#123456");

  const resultado = await almacenamiento.almacenarEvidencia({
    db: f.db,
    bucket: f.bucket,
    uid: UID,
    datos: {
      servicioId: SERVICE,
      tipo: "recogida",
      contenidoBase64: bytes.toString("base64"),
    },
  });

  assert.equal(resultado.exitoso, true);
  assert.equal(resultado.tipo, "recogida");
  assert.equal(resultado.estado, "almacenada");
  assert.equal(f.objetos.size, 1);

  console.log("ALMACENAMIENTO_INDIVIDUAL_REAL_OK");
});

function registroAnterior(tipo, contenido) {
  const hash = motor.huella(Buffer.from(contenido));
  return {
    version: 1, servicioId: SERVICE, tipo, mensajeroId: UID,
    estado: "almacenada", sha256: hash, sha256Original: hash,
    contentType: "image/jpeg", generacion: "123456789",
    tamano: 1200, ancho: 640, alto: 480,
    fechaAlmacenamiento: {toMillis: () => Date.now() - 1000},
    rutaPrivada: motor.rutaPrivada(SERVICE, tipo, hash),
  };
}

function sembrarRecogida(f) {
  f.docs.set("evidencias_servicios/" + SERVICE + "/fotografias/recogida",
    registroAnterior("recogida", "foto_recogida_previa"));
}

test("03 - Almacena entrega_1 de combo con recogida previa", async () => {
  const f = crearEntorno({...servicioCombo});
  sembrarRecogida(f);
  const bytes = await imagen("#654321");
  const resultado = await almacenamiento.almacenarEvidencia({
    db: f.db, bucket: f.bucket, uid: UID,
    datos: {servicioId: SERVICE, tipo: "entrega_1",
      contenidoBase64: bytes.toString("base64")},
  });
  assert.equal(resultado.estado, "almacenada");
  assert.equal(resultado.tipo, "entrega_1");
  assert.equal(f.objetos.size, 1);
  console.log("COMBO_ENTREGA_1_ALMACENADA_OK");
});

test("04 - Rechaza entrega_2 antes de avanzar parada", async () => {
  const f = crearEntorno({...servicioCombo});
  sembrarRecogida(f);
  const bytes = await imagen("#112233");
  await assert.rejects(() => almacenamiento.almacenarEvidencia({
    db: f.db, bucket: f.bucket, uid: UID,
    datos: {servicioId: SERVICE, tipo: "entrega_2",
      contenidoBase64: bytes.toString("base64")},
  }), (error) => error.code === "failed-precondition");
  assert.equal(f.objetos.size, 0);
});

test("05 - Rechaza reutilizar fotografia de recogida", async () => {
  const f = crearEntorno({...servicioCombo});
  const bytes = await imagen("#abcdef");
  const preparada = await motor.prepararImagen(bytes.toString("base64"));
  const hash = preparada.sha256;
  f.docs.set("evidencias_servicios/" + SERVICE + "/fotografias/recogida", {
    version: 1, servicioId: SERVICE, tipo: "recogida", mensajeroId: UID,
    estado: "almacenada", sha256: hash,
    sha256Original: preparada.sha256Original,
    contentType: "image/jpeg", generacion: "123456789",
    tamano: preparada.tamano, ancho: preparada.ancho, alto: preparada.alto,
    fechaAlmacenamiento: {toMillis: () => Date.now() - 1000},
    rutaPrivada: motor.rutaPrivada(SERVICE, "recogida", hash),
  });
  await assert.rejects(() => almacenamiento.almacenarEvidencia({
    db: f.db, bucket: f.bucket, uid: UID,
    datos: {servicioId: SERVICE, tipo: "entrega_1",
      contenidoBase64: bytes.toString("base64")},
  }), (error) => error.code === "invalid-argument");
  assert.equal(f.objetos.size, 0);
});
