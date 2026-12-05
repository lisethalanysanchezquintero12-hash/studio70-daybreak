"use strict";

const assert = require("node:assert/strict");
const {test} = require("node:test");

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8281";

const {
  LIMITES_LECTURA,
  LIMITES_LECTURA_GLOBAL,
  consumirLecturaDocumental,
} = require("./limites_lectura_documental");

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const {
  obtenerPeriodos,
} = require("./intentos_documentales");

const usuario = "mensajero_prueba_global_1";
const otroUsuario = "mensajero_prueba_global_2";

function crearEntorno() {
  const datos = new Map();

  const {dia, minuto} = obtenerPeriodos();

  let escrituras = 0;
  let transacciones = 0;

  function referencia(path = "") {
    return {
      path,
      collection(nombre) {
        return referencia(
            path ? `${path}/${nombre}` : nombre,
        );
      },
      doc(nombre) {
        return referencia(`${path}/${nombre}`);
      },
    };
  }

  const db = {
    projectId: "demo-studio70-restauracion",

    collection(nombre) {
      return referencia(nombre);
    },

    async runTransaction(callback) {
      transacciones++;

      const pendientes = [];

      const tx = {
        async getAll(...refs) {
          return refs.map((ref) => ({
            exists: datos.has(ref.path),
            data: () => datos.get(ref.path),
          }));
        },

        set(ref, valor) {
          pendientes.push([ref.path, valor]);
        },
      };

      const resultado = await callback(tx);

      for (const [path, valor] of pendientes) {
        datos.set(path, valor);
        escrituras++;
      }

      return resultado;
    },
  };

  function ruta(uid, operacion, periodo, global = false) {
    const base = global ?
      `limites_lectura_documental_global/${operacion}` :
      `limites_lectura_documental/${uid}/operaciones/${operacion}`;

    return periodo === "dia" ?
      `${base}/dias/${dia}` :
      `${base}/minutos/${minuto}`;
  }

  function sembrar(uid, operacion, periodo, total, global = false) {
    datos.set(ruta(uid, operacion, periodo, global), {
      propietario: global ? "global" : uid,
      operacion,
      periodo: periodo === "dia" ? dia : String(minuto),
      total,
    });
  }

  function total(uid, operacion, periodo, global = false) {
    return datos.get(
        ruta(uid, operacion, periodo, global),
    )?.total ?? 0;
  }

  return {
    db,
    datos,
    ruta,
    sembrar,
    total,
    get escrituras() {
      return escrituras;
    },
    get transacciones() {
      return transacciones;
    },
  };
}

async function rechazarSinCambios(
    entorno,
    uid,
    operacion,
    codigo = "resource-exhausted",
) {
  const anterior = new Map(entorno.datos);
  const escrituras = entorno.escrituras;

  await assert.rejects(
      consumirLecturaDocumental(
          entorno.db,
          uid,
          operacion,
      ),
      (error) => error.code === codigo,
  );

  assert.deepEqual(entorno.datos, anterior);
  assert.equal(entorno.escrituras, escrituras);
}

test("01 - Configuracion global de consultas", () => {
  assert.equal(LIMITES_LECTURA_GLOBAL.consulta.minuto, 120);
  assert.equal(LIMITES_LECTURA_GLOBAL.consulta.dia, 10000);
});

test("02 - Configuracion global de visualizacion", () => {
  assert.equal(LIMITES_LECTURA_GLOBAL.visualizacion.minuto, 20);
  assert.equal(LIMITES_LECTURA_GLOBAL.visualizacion.dia, 500);
});

test("03 - Limites individuales conservados", () => {
  assert.deepEqual(LIMITES_LECTURA.consulta, {
    minuto: 30,
    dia: 1000,
  });

  assert.deepEqual(LIMITES_LECTURA.visualizacion, {
    minuto: 20,
    dia: 500,
  });
});

test("04 - Primera consulta incrementa cuatro contadores", async () => {
  const e = crearEntorno();

  const resultado = await consumirLecturaDocumental(
      e.db, usuario, "consulta",
  );

  assert.equal(resultado.autorizado, true);
  assert.equal(e.escrituras, 4);
  assert.equal(e.total(usuario, "consulta", "dia"), 1);
  assert.equal(e.total(usuario, "consulta", "minuto"), 1);
  assert.equal(e.total(usuario, "consulta", "dia", true), 1);
  assert.equal(e.total(usuario, "consulta", "minuto", true), 1);
});

test("05 - Dos usuarios comparten contador global", async () => {
  const e = crearEntorno();

  await consumirLecturaDocumental(e.db, usuario, "consulta");
  await consumirLecturaDocumental(e.db, otroUsuario, "consulta");

  assert.equal(e.total(usuario, "consulta", "dia"), 1);
  assert.equal(e.total(otroUsuario, "consulta", "dia"), 1);
  assert.equal(e.total(usuario, "consulta", "dia", true), 2);
  assert.equal(e.total(usuario, "consulta", "minuto", true), 2);
  assert.equal(e.escrituras, 8);
});

test("06 - Consulta global 120 del minuto permitida", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "minuto", 119, true);
  e.sembrar(usuario, "consulta", "dia", 119, true);

  await consumirLecturaDocumental(e.db, usuario, "consulta");

  assert.equal(e.total(usuario, "consulta", "minuto", true), 120);
  assert.equal(e.escrituras, 4);
});

test("07 - Consulta global 121 del minuto bloqueada", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "minuto", 120, true);
  e.sembrar(usuario, "consulta", "dia", 120, true);

  await rechazarSinCambios(e, usuario, "consulta");
});

test("08 - Consulta global 10000 del dia permitida", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "dia", 9999, true);

  await consumirLecturaDocumental(e.db, usuario, "consulta");

  assert.equal(e.total(usuario, "consulta", "dia", true), 10000);
  assert.equal(e.escrituras, 4);
});

test("09 - Consulta global 10001 del dia bloqueada", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "dia", 10000, true);

  await rechazarSinCambios(e, usuario, "consulta");
});

test("10 - Limite individual por minuto conservado", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "minuto", 30);
  e.sembrar(usuario, "consulta", "dia", 30);

  await rechazarSinCambios(e, usuario, "consulta");
});

test("11 - Limite individual diario conservado", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "dia", 1000);

  await rechazarSinCambios(e, usuario, "consulta");
});

test("12 - Otro usuario bloqueado por limite global", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "minuto", 120, true);
  e.sembrar(usuario, "consulta", "dia", 120, true);

  await rechazarSinCambios(e, otroUsuario, "consulta");
});

test("13 - Primera visualizacion administrativa", async () => {
  const e = crearEntorno();

  await consumirLecturaDocumental(
      e.db, ADMIN_UID, "visualizacion",
  );

  assert.equal(e.escrituras, 4);
  assert.equal(e.total(ADMIN_UID, "visualizacion", "dia"), 1);
  assert.equal(e.total(ADMIN_UID, "visualizacion", "dia", true), 1);
});

test("14 - Visualizacion global 20 permitida", async () => {
  const e = crearEntorno();

  e.sembrar(ADMIN_UID, "visualizacion", "minuto", 19, true);
  e.sembrar(ADMIN_UID, "visualizacion", "dia", 19, true);

  await consumirLecturaDocumental(
      e.db, ADMIN_UID, "visualizacion",
  );

  assert.equal(
      e.total(ADMIN_UID, "visualizacion", "minuto", true),
      20,
  );
});

test("15 - Visualizacion global 21 bloqueada", async () => {
  const e = crearEntorno();

  e.sembrar(ADMIN_UID, "visualizacion", "minuto", 20, true);
  e.sembrar(ADMIN_UID, "visualizacion", "dia", 20, true);

  await rechazarSinCambios(e, ADMIN_UID, "visualizacion");
});

test("16 - Visualizacion global 500 permitida", async () => {
  const e = crearEntorno();

  e.sembrar(ADMIN_UID, "visualizacion", "dia", 499, true);

  await consumirLecturaDocumental(
      e.db, ADMIN_UID, "visualizacion",
  );

  assert.equal(
      e.total(ADMIN_UID, "visualizacion", "dia", true),
      500,
  );
});

test("17 - Visualizacion global 501 bloqueada", async () => {
  const e = crearEntorno();

  e.sembrar(ADMIN_UID, "visualizacion", "dia", 500, true);

  await rechazarSinCambios(e, ADMIN_UID, "visualizacion");
});

test("18 - Consultas y visualizaciones independientes", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "dia", 10000, true);

  await consumirLecturaDocumental(
      e.db, ADMIN_UID, "visualizacion",
  );

  assert.equal(e.total(usuario, "consulta", "dia", true), 10000);
  assert.equal(e.total(ADMIN_UID, "visualizacion", "dia", true), 1);
});

test("19 - Mensajero no puede visualizar documentos", async () => {
  const e = crearEntorno();

  await rechazarSinCambios(
      e, usuario, "visualizacion", "permission-denied",
  );

  assert.equal(e.transacciones, 0);
});

test("20 - Contador global negativo rechazado", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "dia", -1, true);

  await rechazarSinCambios(e, usuario, "consulta", "data-loss");
});

test("21 - Contador global superior al maximo rechazado", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "dia", 10001, true);

  await rechazarSinCambios(e, usuario, "consulta", "data-loss");
});

test("22 - Propietario global incorrecto rechazado", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "dia", 1, true);

  const path = e.ruta(usuario, "consulta", "dia", true);

  e.datos.set(path, {
    ...e.datos.get(path),
    propietario: usuario,
  });

  await rechazarSinCambios(e, usuario, "consulta", "data-loss");
});

test("23 - Operacion global incorrecta rechazada", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "dia", 1, true);

  const path = e.ruta(usuario, "consulta", "dia", true);

  e.datos.set(path, {
    ...e.datos.get(path),
    operacion: "visualizacion",
  });

  await rechazarSinCambios(e, usuario, "consulta", "data-loss");
});

test("24 - Periodo global incorrecto rechazado", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "dia", 1, true);

  const path = e.ruta(usuario, "consulta", "dia", true);

  e.datos.set(path, {
    ...e.datos.get(path),
    periodo: "periodo_incorrecto",
  });

  await rechazarSinCambios(e, usuario, "consulta", "data-loss");
});

test("25 - Contador global decimal rechazado", async () => {
  const e = crearEntorno();

  e.sembrar(usuario, "consulta", "dia", 1.5, true);

  await rechazarSinCambios(e, usuario, "consulta", "data-loss");
});

test("26 - Respuesta conserva limites individuales", async () => {
  const e = crearEntorno();

  const resultado = await consumirLecturaDocumental(
      e.db, usuario, "consulta",
  );

  assert.equal(resultado.lecturasDiariasRestantes, 999);
  assert.equal(resultado.lecturasMinutoRestantes, 29);
});

test("27 - Operacion desconocida rechazada", async () => {
  const e = crearEntorno();

  await rechazarSinCambios(
      e, usuario, "operacion_invalida", "invalid-argument",
  );

  assert.equal(e.transacciones, 0);
});

test("28 - Identificador invalido rechazado", async () => {
  const e = crearEntorno();

  await rechazarSinCambios(
      e, "usuario/invalido", "consulta", "invalid-argument",
  );

  assert.equal(e.transacciones, 0);
});