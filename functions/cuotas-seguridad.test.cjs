const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");

const {
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
} = require("firebase/firestore");

const PROYECTO = "demo-studio70-restauracion";

const ADMIN = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";

const UID = "prueba_seguridad_cuota_" + randomUUID();
const OTRO = "prueba_otro_" + randomUUID();
const CLIENTE = "prueba_cliente_" + randomUUID();

const FECHA = "2026-12-04";
const FECHA_NUEVA = "2026-12-05";

const RUTA = `cuotas_documentales/${UID}`;
const RUTA_DIA = `${RUTA}/dias/${FECHA}`;
const RUTA_NUEVA = `${RUTA}/dias/${FECHA_NUEVA}`;

const DATOS = {
  mensajeroId: UID,
  fecha: FECHA,
  subidas: 5,
  bytes: 500,
  porTipo: {
    soat: 5,
  },
};

let entorno;

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,
    firestore: {
      host: "127.0.0.1",
      port: 8281,
    },
  });

  await entorno.withSecurityRulesDisabled(
    async (contexto) => {
      const db = contexto.firestore();

      await setDoc(doc(db, RUTA), {
        mensajeroId: UID,
      });

      await setDoc(doc(db, RUTA_DIA), DATOS);

      await setDoc(
        doc(db, "mensajeros", UID),
        {
          rol: "mensajero",
          activo: true,
          disponible: false,
          servicioActualId: null,
        }
      );

      await setDoc(
        doc(db, "mensajeros", OTRO),
        {
          rol: "mensajero",
          activo: true,
          disponible: false,
          servicioActualId: null,
        }
      );

      await setDoc(
        doc(db, "clientes", CLIENTE),
        {
          rol: "cliente",
        }
      );
    }
  );
});

after(async () => {
  if (!entorno) return;

  try {
    await entorno.withSecurityRulesDisabled(
      async (contexto) => {
        const db = contexto.firestore();

        const rutas = [
          RUTA_DIA,
          RUTA_NUEVA,
          RUTA,
          `mensajeros/${UID}`,
          `mensajeros/${OTRO}`,
          `clientes/${CLIENTE}`,
        ];

        for (const ruta of rutas) {
          await deleteDoc(doc(db, ruta));
        }

        for (const ruta of rutas) {
          const snapshot = await getDoc(
            doc(db, ruta)
          );

          assert.equal(snapshot.exists(), false);
        }

        console.log(
          "Registros ficticios de seguridad eliminados"
        );
      }
    );
  } finally {
    await entorno.cleanup();
  }
});

const usuarios = [
  {
    nombre: "Mensajero propietario",
    obtener: () =>
      entorno.authenticatedContext(UID).firestore(),
  },
  {
    nombre: "Otro mensajero",
    obtener: () =>
      entorno.authenticatedContext(OTRO).firestore(),
  },
  {
    nombre: "Cliente",
    obtener: () =>
      entorno.authenticatedContext(CLIENTE).firestore(),
  },
  {
    nombre: "Administrador",
    obtener: () =>
      entorno.authenticatedContext(ADMIN).firestore(),
  },
  {
    nombre: "Usuario no autenticado",
    obtener: () =>
      entorno.unauthenticatedContext().firestore(),
  },
];

for (const usuario of usuarios) {
  test(`${usuario.nombre} - Lectura raiz bloqueada`, async () => {
    const db = usuario.obtener();

    await assertFails(
      getDoc(doc(db, RUTA))
    );
  });

  test(`${usuario.nombre} - Lectura diaria bloqueada`, async () => {
    const db = usuario.obtener();

    await assertFails(
      getDoc(doc(db, RUTA_DIA))
    );
  });

  test(`${usuario.nombre} - Listado raiz bloqueado`, async () => {
    const db = usuario.obtener();

    await assertFails(
      getDocs(collection(db, "cuotas_documentales"))
    );
  });

  test(`${usuario.nombre} - Listado diario bloqueado`, async () => {
    const db = usuario.obtener();

    await assertFails(
      getDocs(collection(db, `${RUTA}/dias`))
    );
  });

  test(`${usuario.nombre} - Creacion bloqueada`, async () => {
    const db = usuario.obtener();

    await assertFails(
      setDoc(doc(db, RUTA_NUEVA), {
        ...DATOS,
        fecha: FECHA_NUEVA,
        subidas: 0,
        bytes: 0,
        porTipo: {},
      })
    );
  });

  test(`${usuario.nombre} - Reinicio de contador bloqueado`, async () => {
    const db = usuario.obtener();

    await assertFails(
      updateDoc(doc(db, RUTA_DIA), {
        subidas: 0,
        bytes: 0,
        porTipo: {},
      })
    );
  });

  test(`${usuario.nombre} - Sobrescritura bloqueada`, async () => {
    const db = usuario.obtener();

    await assertFails(
      setDoc(doc(db, RUTA_DIA), {
        subidas: 0,
        bytes: 0,
      })
    );
  });

  test(`${usuario.nombre} - Eliminacion bloqueada`, async () => {
    const db = usuario.obtener();

    await assertFails(
      deleteDoc(doc(db, RUTA_DIA))
    );
  });
}

test("Servidor autorizado puede consultar cuotas", async () => {
  await entorno.withSecurityRulesDisabled(
    async (contexto) => {
      const db = contexto.firestore();

      const snapshot = await assertSucceeds(
        getDoc(doc(db, RUTA_DIA))
      );

      assert.equal(snapshot.exists(), true);
      assert.deepEqual(snapshot.data(), DATOS);
    }
  );
});

test("Servidor autorizado puede actualizar cuotas", async () => {
  await entorno.withSecurityRulesDisabled(
    async (contexto) => {
      const db = contexto.firestore();

      await assertSucceeds(
        updateDoc(doc(db, RUTA_DIA), {
          subidas: 6,
          bytes: 600,
          "porTipo.foto_perfil": 1,
        })
      );

      const snapshot = await getDoc(
        doc(db, RUTA_DIA)
      );

      assert.equal(snapshot.data().subidas, 6);
      assert.equal(snapshot.data().bytes, 600);
      assert.equal(
        snapshot.data().porTipo.foto_perfil,
        1
      );
    }
  );
});
