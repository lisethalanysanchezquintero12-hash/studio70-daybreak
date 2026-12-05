"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  LIMITES_INTENTOS,
  obtenerPeriodos,
  consumirIntentoDocumental,
} = require("./intentos_documentales");

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

process.env.FIRESTORE_EMULATOR_HOST =
  "127.0.0.1:8281";

const UID = "mensajero_prueba_intentos";

const AHORA = Date.parse(
  "2026-12-04T16:30:15Z"
);

function crearDB() {
  const datos = new Map();

  function referencia(ruta) {
    return {
      path: ruta,

      collection(nombre) {
        return referencia(ruta + "/" + nombre);
      },

      doc(nombre) {
        return referencia(ruta + "/" + nombre);
      },
    };
  }

  let cola = Promise.resolve();

  const db = {
    projectId: "demo-studio70-restauracion",

    collection(nombre) {
      return referencia(nombre);
    },

    runTransaction(callback) {
      const operacion = cola.then(async () => {
        const pendientes = new Map();

        const tx = {
          async getAll(...refs) {
            return refs.map(ref => ({
              exists: datos.has(ref.path),

              data() {
                return datos.get(ref.path);
              },
            }));
          },

          set(ref, valor) {
            pendientes.set(ref.path, valor);
          },
        };

        const resultado = await callback(tx);

        for (const [ruta, valor] of pendientes) {
          datos.set(ruta, valor);
        }

        return resultado;
      });

      cola = operacion.catch(() => {});

      return operacion;
    },
  };

  return {db, datos};
}

function rutas(uid = UID, ahora = AHORA) {
  const {dia, minuto} = obtenerPeriodos(ahora);

  return [
    {
      ruta: "intentos_documentales_global/control/dias/" + dia,
      propietario: "global",
      periodo: dia,
    },
    {
      ruta: "intentos_documentales_global/control/minutos/" + minuto,
      propietario: "global",
      periodo: String(minuto),
    },
    {
      ruta: "intentos_documentales_usuarios/" + uid + "/dias/" + dia,
      propietario: uid,
      periodo: dia,
    },
    {
      ruta: "intentos_documentales_usuarios/" + uid + "/minutos/" + minuto,
      propietario: uid,
      periodo: String(minuto),
    },
  ];
}

function establecer(datos, indice, total) {
  const control = rutas()[indice];

  datos.set(control.ruta, {
    propietario: control.propietario,
    periodo: control.periodo,
    total,
  });
}

function totales(datos, uid = UID, ahora = AHORA) {
  return rutas(uid, ahora).map(
    control => datos.get(control.ruta)?.total || 0
  );
}

async function conReloj(callback) {
  const original = Date.now;

  let tiempo = AHORA;

  Date.now = () => tiempo;

  try {
    return await callback(valor => {
      tiempo = valor;
    });
  } finally {
    Date.now = original;
  }
}

async function rechazar(db, codigo, uid = UID) {
  await assert.rejects(
    () => consumirIntentoDocumental(db, uid),
    {code: codigo}
  );
}

test("01 - Limites configurados", () => {
  assert.deepEqual(LIMITES_INTENTOS, {
    USUARIO_MINUTO: 5,
    USUARIO_DIA: 40,
    GLOBAL_MINUTO: 30,
    GLOBAL_DIA: 1000,
  });
});

test("02 - Fecha colombiana correcta", () => {
  assert.equal(
    obtenerPeriodos(AHORA).dia,
    "2026-12-04"
  );
});

test("03 - Antes de medianoche Colombia", () => {
  const tiempo = Date.parse(
    "2026-12-05T04:59:59Z"
  );

  assert.equal(
    obtenerPeriodos(tiempo).dia,
    "2026-12-04"
  );
});

test("04 - Medianoche Colombia", () => {
  const tiempo = Date.parse(
    "2026-12-05T05:00:00Z"
  );

  assert.equal(
    obtenerPeriodos(tiempo).dia,
    "2026-12-05"
  );
});

test("05 - Cambio de minuto", () => {
  assert.equal(
    obtenerPeriodos(AHORA + 60000).minuto,
    obtenerPeriodos(AHORA).minuto + 1
  );
});

test("06 - Tiempo invalido rechazado", () => {
  for (const tiempo of [
    -1, NaN, Infinity, 1.5, "123", null,
  ]) {
    assert.throws(
      () => obtenerPeriodos(tiempo),
      {code: "internal"}
    );
  }
});

test("07 - Proyecto externo rechazado", async () => {
  const {db, datos} = crearDB();

  db.projectId = "proyecto-externo";

  await rechazar(db, "failed-precondition");

  assert.equal(datos.size, 0);
});

test("08 - UID invalido rechazado", async () => {
  const {db, datos} = crearDB();

  for (const uid of [
    "", null, "../otro", "a/b", 123,
  ]) {
    await rechazar(db, "invalid-argument", uid);
  }

  assert.equal(datos.size, 0);
});

test("09 - Administrador no puede consumir intentos", async () => {
  const {db, datos} = crearDB();

  await rechazar(
    db,
    "invalid-argument",
    ADMIN_UID
  );

  assert.equal(datos.size, 0);
});

test("10 - Primer intento autorizado", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    const resultado =
      await consumirIntentoDocumental(db, UID);

    assert.equal(resultado.autorizado, true);

    assert.equal(
      resultado.intentosDiariosRestantes,
      39
    );

    assert.equal(
      resultado.intentosMinutoRestantes,
      4
    );

    assert.deepEqual(
      totales(datos),
      [1, 1, 1, 1]
    );
  });
});

test("11 - Cinco intentos permitidos", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    for (let i = 0; i < 5; i++) {
      await consumirIntentoDocumental(db, UID);
    }

    assert.deepEqual(
      totales(datos),
      [5, 5, 5, 5]
    );
  });
});

test("12 - Sexto intento rechazado sin cambios", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    for (let i = 0; i < 5; i++) {
      await consumirIntentoDocumental(db, UID);
    }

    await rechazar(db, "resource-exhausted");

    assert.deepEqual(
      totales(datos),
      [5, 5, 5, 5]
    );
  });
});

test("13 - Nuevo minuto permite otro intento", async () => {
  await conReloj(async cambiar => {
    const {db, datos} = crearDB();

    for (let i = 0; i < 5; i++) {
      await consumirIntentoDocumental(db, UID);
    }

    cambiar(AHORA + 60000);

    await consumirIntentoDocumental(db, UID);

    assert.deepEqual(
      totales(datos, UID, AHORA + 60000),
      [6, 1, 6, 1]
    );
  });
});

test("14 - Limite diario individual", async () => {
  await conReloj(async cambiar => {
    const {db, datos} = crearDB();

    for (let minuto = 0; minuto < 8; minuto++) {
      cambiar(AHORA + minuto * 60000);

      for (let i = 0; i < 5; i++) {
        await consumirIntentoDocumental(db, UID);
      }
    }

    cambiar(AHORA + 8 * 60000);

    await rechazar(db, "resource-exhausted");

    assert.deepEqual(
      totales(datos, UID, AHORA + 8 * 60000),
      [40, 0, 40, 0]
    );
  });
});

test("15 - Limite global por minuto", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    for (let i = 0; i < 30; i++) {
      await consumirIntentoDocumental(
        db,
        "mensajero_" + i
      );
    }

    await rechazar(db, "resource-exhausted");

    assert.deepEqual(
      totales(datos),
      [30, 30, 0, 0]
    );
  });
});

test("16 - Limite global diario", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    establecer(datos, 0, 1000);

    await rechazar(db, "resource-exhausted");

    assert.deepEqual(
      totales(datos),
      [1000, 0, 0, 0]
    );
  });
});

test("17 - Ultimo intento global diario permitido", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    establecer(datos, 0, 999);

    await consumirIntentoDocumental(db, UID);

    assert.deepEqual(
      totales(datos),
      [1000, 1, 1, 1]
    );

    await rechazar(db, "resource-exhausted");
  });
});

test("18 - Contadores individuales independientes", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    for (let i = 0; i < 5; i++) {
      await consumirIntentoDocumental(db, UID);
    }

    await consumirIntentoDocumental(
      db,
      "otro_mensajero"
    );

    assert.deepEqual(
      totales(datos),
      [6, 6, 5, 5]
    );

    assert.deepEqual(
      totales(datos, "otro_mensajero"),
      [6, 6, 1, 1]
    );
  });
});

test("19 - Nuevo dia reinicia los contadores", async () => {
  await conReloj(async cambiar => {
    const {db, datos} = crearDB();

    establecer(datos, 0, 1000);
    establecer(datos, 2, 40);

    await rechazar(db, "resource-exhausted");

    const manana = Date.parse(
      "2026-12-05T05:00:00Z"
    );

    cambiar(manana);

    await consumirIntentoDocumental(db, UID);

    assert.deepEqual(
      totales(datos, UID, manana),
      [1, 1, 1, 1]
    );

    assert.equal(totales(datos)[0], 1000);
  });
});

test("20 - Contador negativo rechazado", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    establecer(datos, 3, -1);

    await rechazar(db, "data-loss");

    assert.equal(datos.size, 1);
  });
});

test("21 - Contador decimal rechazado", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    establecer(datos, 2, 1.5);

    await rechazar(db, "data-loss");

    assert.equal(datos.size, 1);
  });
});

test("22 - Contador superior al limite rechazado", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    establecer(datos, 3, 6);

    await rechazar(db, "data-loss");

    assert.equal(datos.size, 1);
  });
});

test("23 - Propietario manipulado rechazado", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    establecer(datos, 2, 1);

    datos.get(rutas()[2].ruta).propietario =
      "otro_mensajero";

    await rechazar(db, "data-loss");

    assert.equal(datos.size, 1);
  });
});

test("24 - Periodo manipulado rechazado", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    establecer(datos, 0, 1);

    datos.get(rutas()[0].ruta).periodo =
      "2020-01-01";

    await rechazar(db, "data-loss");

    assert.equal(datos.size, 1);
  });
});

test("25 - Solicitudes simultaneas simuladas", async () => {
  await conReloj(async () => {
    const {db, datos} = crearDB();

    const resultados = await Promise.allSettled(
      Array.from(
        {length: 10},
        () => consumirIntentoDocumental(db, UID)
      )
    );

    assert.equal(
      resultados.filter(
        r => r.status === "fulfilled"
      ).length,
      5
    );

    const rechazados = resultados.filter(
      r => r.status === "rejected"
    );

    assert.equal(rechazados.length, 5);

    for (const resultado of rechazados) {
      assert.equal(
        resultado.reason.code,
        "resource-exhausted"
      );
    }

    assert.deepEqual(
      totales(datos),
      [5, 5, 5, 5]
    );
  });
});

test("26 - Cambio de periodo durante transaccion", async () => {
  await conReloj(async cambiar => {
    const {db, datos} = crearDB();

    const original = db.runTransaction;

    db.runTransaction = callback => {
      return original(async tx => {
        cambiar(AHORA + 60000);

        return callback(tx);
      });
    };

    await rechazar(db, "aborted");

    assert.equal(datos.size, 0);
  });
});

test("27 - Recuperacion despues de rechazo", async () => {
  await conReloj(async cambiar => {
    const {db, datos} = crearDB();

    for (let i = 0; i < 5; i++) {
      await consumirIntentoDocumental(db, UID);
    }

    await rechazar(db, "resource-exhausted");

    cambiar(AHORA + 60000);

    const resultado =
      await consumirIntentoDocumental(db, UID);

    assert.equal(resultado.autorizado, true);

    assert.equal(
      resultado.intentosMinutoRestantes,
      4
    );

    assert.equal(
      resultado.intentosDiariosRestantes,
      34
    );

    assert.deepEqual(
      totales(datos, UID, AHORA + 60000),
      [6, 1, 6, 1]
    );
  });
});