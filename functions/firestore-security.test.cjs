const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");

const {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
  Timestamp,
} = require("firebase/firestore");

const fs = require("node:fs");
const path = require("node:path");
const { test, before, after, beforeEach } = require("node:test");

let entorno;

const ADMIN = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";
const CLIENTE = "cliente_prueba";
const OTRO_CLIENTE = "otro_cliente";
const MENSAJERO = "mensajero_prueba";
const OTRO_MENSAJERO = "otro_mensajero";
const SERVICIO = "servicio_prueba";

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

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: "demo-studio70-security",
    firestore: {
      host: "127.0.0.1",
      port: 8181,
      rules: fs.readFileSync(
        path.join(__dirname, "../firestore.test.rules"),
        "utf8"
      ),
    },
  });
});

beforeEach(async () => {
  await entorno.clearFirestore();

  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    await setDoc(doc(db, "mensajeros", MENSAJERO), {
      activo: true,
      disponible: false,
      rol: "mensajero",
      servicioActualId: SERVICIO,
    });

    await setDoc(doc(db, "mensajeros", OTRO_MENSAJERO), {
      activo: true,
      disponible: true,
      rol: "mensajero",
      servicioActualId: null,
    });

    await setDoc(doc(db, "solicitudes", SERVICIO), {
      usuarioId: CLIENTE,
      mensajeroId: MENSAJERO,
      estado: "asignado",
    });

    await setDoc(
      doc(db, "ubicaciones_mensajeros", MENSAJERO),
      {
        latitud: 6.25,
        longitud: -75.57,
        precision: 10,
        velocidad: 0,
        direccion: 0,
        ultimaActualizacion: Timestamp.now(),
      }
    );
  });
});

after(async () => {
  if (entorno) {
    await entorno.cleanup();
  }
});

test("01 - Cliente autorizado puede consultar GPS", async () => {
  const db = entorno.authenticatedContext(CLIENTE).firestore();

  await assertSucceeds(
    getDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO))
  );
});

test("02 - Otro cliente no puede consultar GPS", async () => {
  const db = entorno.authenticatedContext(OTRO_CLIENTE).firestore();

  await assertFails(
    getDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO))
  );
});

test("03 - Usuario sin autenticar no puede consultar GPS", async () => {
  const db = entorno.unauthenticatedContext().firestore();

  await assertFails(
    getDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO))
  );
});

test("04 - Administrador puede consultar GPS", async () => {
  const db = entorno.authenticatedContext(ADMIN).firestore();

  await assertSucceeds(
    getDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO))
  );
});

test("05 - Mensajero puede actualizar su GPS", async () => {
  const db = entorno.authenticatedContext(MENSAJERO).firestore();

  await assertSucceeds(
    setDoc(
      doc(db, "ubicaciones_mensajeros", MENSAJERO),
      ubicacion()
    )
  );
});

test("06 - Mensajero no puede modificar GPS ajeno", async () => {
  const db = entorno.authenticatedContext(OTRO_MENSAJERO).firestore();

  await assertFails(
    setDoc(
      doc(db, "ubicaciones_mensajeros", MENSAJERO),
      ubicacion()
    )
  );
});

test("07 - Cliente no puede modificar GPS", async () => {
  const db = entorno.authenticatedContext(CLIENTE).firestore();

  await assertFails(
    setDoc(
      doc(db, "ubicaciones_mensajeros", MENSAJERO),
      ubicacion()
    )
  );
});

test("08 - Cliente pierde acceso GPS al entregar", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    await updateDoc(doc(db, "solicitudes", SERVICIO), {
      estado: "entregado",
    });
  });

  const db = entorno.authenticatedContext(CLIENTE).firestore();

  await assertFails(
    getDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO))
  );
});

test("09 - Cliente puede consultar GPS durante recogida", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    await updateDoc(doc(db, "solicitudes", SERVICIO), {
      estado: "recogido",
    });
  });

  const db = entorno.authenticatedContext(CLIENTE).firestore();

  await assertSucceeds(
    getDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO))
  );
});

test("10 - Cliente puede consultar GPS en camino", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    await updateDoc(doc(db, "solicitudes", SERVICIO), {
      estado: "en_camino",
    });
  });

  const db = entorno.authenticatedContext(CLIENTE).firestore();

  await assertSucceeds(
    getDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO))
  );
});

test("11 - Mensajero inactivo no puede actualizar GPS", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    await updateDoc(doc(db, "mensajeros", MENSAJERO), {
      activo: false,
    });
  });

  const db = entorno.authenticatedContext(MENSAJERO).firestore();

  await assertFails(
    setDoc(
      doc(db, "ubicaciones_mensajeros", MENSAJERO),
      ubicacion()
    )
  );
});

test("12 - Coordenadas invalidas son rechazadas", async () => {
  const db = entorno.authenticatedContext(MENSAJERO).firestore();

  await assertFails(
    setDoc(
      doc(db, "ubicaciones_mensajeros", MENSAJERO),
      {
        ...ubicacion(),
        latitud: 999,
      }
    )
  );
});

test("13 - Administrador no puede crear mensajeros directamente", async () => {
  const db = entorno.authenticatedContext(ADMIN).firestore();

  await assertFails(
    setDoc(doc(db, "mensajeros", "nuevo_mensajero"), {
      activo: true,
      disponible: true,
      rol: "mensajero"
    })
  );
});

test("14 - Administrador no puede modificar perfiles directamente", async () => {
  const db = entorno.authenticatedContext(ADMIN).firestore();

  await assertFails(
    updateDoc(doc(db, "mensajeros", MENSAJERO), {
      activo: false
    })
  );
});

test("15 - Administrador no puede modificar precios directamente", async () => {
  const db = entorno.authenticatedContext(ADMIN).firestore();

  await assertFails(
    updateDoc(doc(db, "solicitudes", SERVICIO), {
      precio: 100
    })
  );
});

test("16 - Administrador no puede modificar estados directamente", async () => {
  const db = entorno.authenticatedContext(ADMIN).firestore();

  await assertFails(
    updateDoc(doc(db, "solicitudes", SERVICIO), {
      estado: "entregado"
    })
  );
});

test("17 - Mensajero no puede modificar sus ganancias", async () => {
  const db = entorno.authenticatedContext(MENSAJERO).firestore();

  await assertFails(
    updateDoc(doc(db, "solicitudes", SERVICIO), {
      gananciaMensajero: 999999
    })
  );
});

test("18 - Mensajero no puede modificar comisiones", async () => {
  const db = entorno.authenticatedContext(MENSAJERO).firestore();

  await assertFails(
    updateDoc(doc(db, "solicitudes", SERVICIO), {
      comisionEmpresa: 0
    })
  );
});

test("19 - Cliente no puede consultar solicitudes ajenas", async () => {
  const db = entorno.authenticatedContext(OTRO_CLIENTE).firestore();

  await assertFails(
    getDoc(doc(db, "solicitudes", SERVICIO))
  );
});

test("20 - Cliente puede consultar su propia solicitud", async () => {
  const db = entorno.authenticatedContext(CLIENTE).firestore();

  await assertSucceeds(
    getDoc(doc(db, "solicitudes", SERVICIO))
  );
});

test("21 - Mensajero puede cambiar su disponibilidad", async () => {
  const db = entorno.authenticatedContext(OTRO_MENSAJERO).firestore();

  await assertSucceeds(
    updateDoc(doc(db, "mensajeros", OTRO_MENSAJERO), {
      disponible: false
    })
  );
});

test("22 - Mensajero ocupado no puede ponerse disponible", async () => {
  const db = entorno.authenticatedContext(MENSAJERO).firestore();

  await assertFails(
    updateDoc(doc(db, "mensajeros", MENSAJERO), {
      disponible: true
    })
  );
});

test("23 - Mensajero no puede modificar su rol", async () => {
  const db = entorno.authenticatedContext(MENSAJERO).firestore();

  await assertFails(
    updateDoc(doc(db, "mensajeros", MENSAJERO), {
      rol: "administrador"
    })
  );
});

test("24 - Administrador no puede modificar rastreo directamente", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    await setDoc(doc(db, "rastreo", "codigo_prueba"), {
      estado: "asignado",
      fechaCreacion: Timestamp.now(),
      ultimaActualizacion: Timestamp.now()
    });
  });

  const db = entorno.authenticatedContext(ADMIN).firestore();

  await assertFails(
    updateDoc(doc(db, "rastreo", "codigo_prueba"), {
      estado: "entregado",
      ultimaActualizacion: serverTimestamp()
    })
  );
});
test("25 - Cliente pierde acceso GPS al cancelar servicio", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    await updateDoc(
      doc(contexto.firestore(), "solicitudes", SERVICIO),
      { estado: "cancelado" }
    );
  });

  const db = entorno.authenticatedContext(CLIENTE).firestore();

  await assertFails(
    getDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO))
  );
});

test("26 - Mensajero desconectado no puede actualizar GPS", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    await updateDoc(
      doc(contexto.firestore(), "mensajeros", MENSAJERO),
      {
        disponible: false,
        servicioActualId: null,
      }
    );
  });

  const db = entorno.authenticatedContext(MENSAJERO).firestore();

  await assertFails(
    setDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO), ubicacion())
  );
});

test("27 - GPS rechaza fecha manipulada", async () => {
  const db = entorno.authenticatedContext(MENSAJERO).firestore();

  await assertFails(
    setDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO), {
      ...ubicacion(),
      ultimaActualizacion: Timestamp.fromMillis(
        Date.now() + 3600000
      ),
    })
  );
});

test("28 - GPS rechaza campos adicionales", async () => {
  const db = entorno.authenticatedContext(MENSAJERO).firestore();

  await assertFails(
    setDoc(doc(db, "ubicaciones_mensajeros", MENSAJERO), {
      ...ubicacion(),
      campoNoAutorizado: true,
    })
  );
});

test("29 - Cliente no puede listar ubicaciones GPS", async () => {
  const { collection, getDocs } = require("firebase/firestore");

  const db = entorno.authenticatedContext(CLIENTE).firestore();

  await assertFails(
    getDocs(collection(db, "ubicaciones_mensajeros"))
  );
});

test("30 - Cliente anterior pierde acceso GPS en nuevo servicio", async () => {
  await entorno.withSecurityRulesDisabled(async (contexto) => {
    const db = contexto.firestore();

    await updateDoc(doc(db, "solicitudes", SERVICIO), {
      estado: "entregado",
    });

    await setDoc(doc(db, "solicitudes", "nuevo_servicio"), {
      usuarioId: OTRO_CLIENTE,
      mensajeroId: MENSAJERO,
      estado: "asignado",
    });

    await updateDoc(doc(db, "mensajeros", MENSAJERO), {
      servicioActualId: "nuevo_servicio",
      disponible: false,
    });
  });

  const dbAnterior =
    entorno.authenticatedContext(CLIENTE).firestore();

  const dbNuevo =
    entorno.authenticatedContext(OTRO_CLIENTE).firestore();

  await assertFails(
    getDoc(doc(dbAnterior, "ubicaciones_mensajeros", MENSAJERO))
  );

  await assertSucceeds(
    getDoc(doc(dbNuevo, "ubicaciones_mensajeros", MENSAJERO))
  );
});
