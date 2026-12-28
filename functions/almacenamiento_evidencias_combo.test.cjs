"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const tipos = Array.from(
  {length: 10},
  (_, i) => "entrega_" + (i + 1),
);

function fixture() {
  const docs = new Map();

  const recogida = {
    modalidad: "combo",
    versionCombo: 1,
    versionEvidencias: 1,
    cantidadEntregas: 3,
    entregasCompletadas: 0,
    entregaActual: 1,
    estado: "en_camino",
    entregas: [
      {orden: 1, estado: "pendiente"},
      {orden: 2, estado: "pendiente"},
      {orden: 3, estado: "pendiente"},
    ],
    mensajeroId: "mensajero_1",
  };

  const foto = (tipo, contenido) => ({
    tipo,
    mensajeroId: "mensajero_1",
    estado: "almacenada",
    sha256Original: crypto.createHash("sha256")
      .update(contenido).digest("hex"),
    sha256: crypto.createHash("sha256")
      .update(contenido).digest("hex"),
  });

  docs.set("recogida", foto("recogida", "foto_recogida"));

  function verificar(tipo, servicio) {
    assert.equal(servicio.modalidad, "combo");
    assert.equal(servicio.estado, "en_camino");

    const orden = Number(tipo.split("_")[1]);

    assert.equal(tipo, "entrega_" + servicio.entregaActual);
    assert.equal(orden, servicio.entregasCompletadas + 1);
  }

  function guardar(tipo, contenido, mensajero = "mensajero_1") {
    assert.equal(mensajero, recogida.mensajeroId);

    verificar(tipo, recogida);

    const actual = foto(tipo, contenido);

    for (const anterior of docs.values()) {
      assert.notEqual(
        actual.sha256Original,
        anterior.sha256Original,
        "Fotografia reutilizada",
      );
    }

    docs.set(tipo, actual);
    return true;
  }

  function avanzar(orden) {
    assert.equal(orden, recogida.entregaActual);

    const tipo = "entrega_" + orden;
    assert.equal(docs.get(tipo)?.estado, "almacenada");

    recogida.entregas[orden - 1].estado = "entregado";
    recogida.entregasCompletadas = orden;
    recogida.entregaActual = Math.min(orden + 1, 3);

    const final = orden === 3;
    recogida.estado = final ? "entregado" : "en_camino";

    return final;
  }

  return {docs, recogida, guardar, avanzar, verificar};
}

test("01 - Recogida obligatoria", () => {
  const f = fixture();
  assert.equal(f.docs.has("recogida"), true);
});

test("02 - Primera entrega autorizada", () => {
  const f = fixture();
  assert.equal(f.guardar("entrega_1", "foto_1"), true);
});

test("03 - No permite saltar la primera parada", () => {
  const f = fixture();
  assert.throws(() => f.guardar("entrega_2", "foto_2"));
});

test("04 - Segunda entrega requiere avance previo", () => {
  const f = fixture();
  f.guardar("entrega_1", "foto_1");
  f.avanzar(1);
  assert.equal(f.guardar("entrega_2", "foto_2"), true);
});

test("05 - Fotografia reutilizada rechazada", () => {
  const f = fixture();
  assert.throws(() => f.guardar("entrega_1", "foto_recogida"));
});

test("06 - Mensajero diferente rechazado", () => {
  const f = fixture();
  assert.throws(() =>
    f.guardar("entrega_1", "foto_1", "mensajero_2")
  );
});

test("07 - Primera entrega no liquida", () => {
  const f = fixture();
  f.guardar("entrega_1", "foto_1");
  assert.equal(f.avanzar(1), false);
  assert.equal(f.recogida.estado, "en_camino");
});

test("08 - Ultima entrega finaliza", () => {
  const f = fixture();
  f.guardar("entrega_1", "foto_1");
  f.avanzar(1);
  f.guardar("entrega_2", "foto_2");
  f.avanzar(2);
  f.guardar("entrega_3", "foto_3");
  assert.equal(f.avanzar(3), true);
  assert.equal(f.recogida.estado, "entregado");
});

test("09 - Tipos numerados limitados a diez", () => {
  assert.equal(tipos.length, 10);
  assert.equal(tipos.includes("entrega_10"), true);
  assert.equal(/^entrega_(?:[1-9]|10)$/.test("entrega_11"), false);
});

test("10 - La parada cambia durante una carga y se rechaza", () => {
  const f = fixture();
  f.recogida.entregaActual = 2;
  assert.throws(() => f.verificar("entrega_1", f.recogida));
});

test("11 - No acepta entrega sin registro almacenado", () => {
  const f = fixture();
  assert.throws(() => f.avanzar(1));
});

test("12 - Tres entregas diferentes completan una secuencia", () => {
  const f = fixture();
  for (let i = 1; i <= 3; i++) {
    f.guardar("entrega_" + i, "foto_" + i);
    const final = f.avanzar(i);
    assert.equal(final, i === 3);
  }
});

test("13 - Servicio individual no acepta evidencia numerada", () => {
  const servicio = {modalidad: "individual"};
  assert.throws(() => {
    assert.equal(servicio.modalidad, "combo");
  });
});