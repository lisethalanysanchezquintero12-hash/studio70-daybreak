"use strict";

const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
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

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const PROYECTO = "demo-studio70-restauracion";

const ID = randomUUID().replace(/-/g, "");

const UID = "prueba_auditoria_" + ID;
const OTRO = "prueba_otro_" + ID;
const CLIENTE = "prueba_cliente_" + ID;
const ANONIMO = "prueba_anonimo_" + ID;

const VERSION =
    "documentacion_mensajeros/" + UID +
    "/documentos/soat/versiones/" + randomUUID();

const HISTORIAL = VERSION + "/historial_revision";

const DECISION = HISTORIAL + "/decision";

const NUEVO = HISTORIAL + "/decision_falsa";

const datos = {
  prueba: true,
  mensajeroId: UID,
  estadoAnterior: "pendiente",
  estadoNuevo: "aprobado",
  decision: "aprobar",
  motivoRechazo: null,
  revisadoPor: ADMIN_UID,
};

let entorno;

before(async () => {
  entorno = await initializeTestEnvironment({
    projectId: PROYECTO,

    firestore: {
      host: "127.0.0.1",
      port: 8281,

      rules: fs.readFileSync(
          path.join(
              __dirname,
              "..",
              "firestore.test.rules",
          ),
          "utf8",
      ),
    },
  });

  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        await setDoc(doc(db, "mensajeros", UID), {
          prueba: true,
          rol: "mensajero",
          activo: true,
          disponible: false,
        });

        await setDoc(doc(db, "mensajeros", OTRO), {
          prueba: true,
          rol: "mensajero",
          activo: true,
          disponible: false,
        });

        await setDoc(doc(db, VERSION), {
          prueba: true,
          estado: "aprobado",
        });

        await setDoc(doc(db, DECISION), datos);
      },
  );

  console.log("Proyecto:", PROYECTO);
  console.log("Identificador ficticio:", ID);
});

const actores = [
  ["Propietario", UID, "password"],
  ["Otro mensajero", OTRO, "password"],
  ["Cliente", CLIENTE, "password"],
  ["Administrador", ADMIN_UID, "password"],
  ["Anonimo", ANONIMO, "anonymous"],
  ["Sin autenticacion", null, null],
];

function obtenerDb(uid, proveedor) {
  if (uid === null) {
    return entorno
        .unauthenticatedContext()
        .firestore();
  }

  return entorno.authenticatedContext(uid, {
    firebase: {
      sign_in_provider: proveedor,
    },
  }).firestore();
}

for (const [nombre, uid, proveedor] of actores) {
  test(nombre + " - No puede leer historial", async () => {
    const db = obtenerDb(uid, proveedor);

    await assertFails(
        getDoc(doc(db, DECISION)),
    );
  });

  test(nombre + " - No puede listar historial", async () => {
    const db = obtenerDb(uid, proveedor);

    await assertFails(
        getDocs(collection(db, HISTORIAL)),
    );
  });

  test(nombre + " - No puede crear historial", async () => {
    const db = obtenerDb(uid, proveedor);

    await assertFails(
        setDoc(doc(db, NUEVO), datos),
    );
  });

  test(nombre + " - No puede modificar historial", async () => {
    const db = obtenerDb(uid, proveedor);

    await assertFails(
        updateDoc(doc(db, DECISION), {
          estadoNuevo: "rechazado",
          motivoRechazo: "Modificacion indebida",
        }),
    );
  });

  test(nombre + " - No puede sobrescribir historial", async () => {
    const db = obtenerDb(uid, proveedor);

    await assertFails(
        setDoc(doc(db, DECISION), {
          ...datos,
          revisadoPor: UID,
        }),
    );
  });

  test(nombre + " - No puede eliminar historial", async () => {
    const db = obtenerDb(uid, proveedor);

    await assertFails(
        deleteDoc(doc(db, DECISION)),
    );
  });
}

test("Servidor autorizado puede consultar historial", async () => {
  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        const resultado = await assertSucceeds(
            getDoc(doc(db, DECISION)),
        );

        assert.equal(resultado.exists(), true);
        assert.deepEqual(resultado.data(), datos);
      },
  );
});

test("Historial original permanece intacto", async () => {
  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        const resultado = await getDoc(
            doc(db, DECISION),
        );

        assert.deepEqual(resultado.data(), datos);

        const version = await getDoc(
            doc(db, VERSION),
        );

        assert.equal(
            version.data().estado,
            "aprobado",
        );
      },
  );
});

test("No se crearon decisiones fraudulentas", async () => {
  await entorno.withSecurityRulesDisabled(
      async contexto => {
        const db = contexto.firestore();

        const resultado = await getDocs(
            collection(db, HISTORIAL),
        );

        assert.equal(resultado.size, 1);
        assert.equal(resultado.docs[0].id, "decision");

        assert.equal(
            (await getDoc(doc(db, NUEVO))).exists(),
            false,
        );
      },
  );
});

after(async () => {
  if (!entorno) return;

  try {
    await entorno.withSecurityRulesDisabled(
        async contexto => {
          const db = contexto.firestore();

          const rutas = [
            NUEVO,
            DECISION,
            VERSION,
            "mensajeros/" + UID,
            "mensajeros/" + OTRO,
          ];

          for (const ruta of rutas) {
            await deleteDoc(doc(db, ruta));
          }

          for (const ruta of rutas) {
            const resultado = await getDoc(
                doc(db, ruta),
            );

            assert.equal(resultado.exists(), false);
          }

          console.log(
              "Limpieza de datos ficticios: correcta",
          );
        },
    );
  } finally {
    await entorno.cleanup();
  }
});