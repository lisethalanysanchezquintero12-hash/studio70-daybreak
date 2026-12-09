"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  MAX_SERVICIOS_ACTIVOS,
  obtenerServiciosActivos,
  tieneCapacidad,
  tieneServicioActivo,
  agregarServicioActivo,
  retirarServicioActivo,
  camposServiciosActivos,
} = require("./capacidad_mensajeros");

const id = (n) => String(n).padStart(20, "0");

const perfil = (cantidad) => ({
  serviciosActivosIds: Array.from(
      {length: cantidad},
      (_, i) => id(i + 1),
  ),
});

test("Limite maximo de diez servicios", () => {
  assert.equal(MAX_SERVICIOS_ACTIVOS, 10);
});

test("Perfil anterior sin servicios", () => {
  assert.deepEqual(
      obtenerServiciosActivos({servicioActualId: null}),
      [],
  );
});

test("Compatibilidad con servicio anterior", () => {
  assert.deepEqual(
      obtenerServiciosActivos({servicioActualId: id(1)}),
      [id(1)],
  );
});

test("Aceptar diez servicios consecutivos", () => {
  let mensajero = perfil(0);

  for (let i = 1; i <= 10; i++) {
    const activos = agregarServicioActivo(mensajero, id(i));
    mensajero = camposServiciosActivos(activos);
  }

  assert.equal(obtenerServiciosActivos(mensajero).length, 10);
});

test("Rechazar servicio numero once", () => {
  assert.throws(() => agregarServicioActivo(perfil(10), id(11)));
});

test("Capacidad disponible con nueve servicios", () => {
  assert.equal(tieneCapacidad(perfil(9)), true);
});

test("Sin capacidad con diez servicios", () => {
  assert.equal(tieneCapacidad(perfil(10)), false);
});

test("Reintento no duplica servicio", () => {
  assert.equal(
      agregarServicioActivo(perfil(10), id(1)).length,
      10,
  );
});

test("Finalizar uno conserva los otros nueve", () => {
  const activos = retirarServicioActivo(perfil(10), id(5));

  assert.equal(activos.length, 9);
  assert.equal(activos.includes(id(5)), false);
  assert.equal(activos.includes(id(6)), true);
});

test("Finalizar permite aceptar otro", () => {
  const activos = retirarServicioActivo(perfil(10), id(1));
  const mensajero = camposServiciosActivos(activos);

  assert.equal(tieneCapacidad(mensajero), true);
  assert.equal(
      agregarServicioActivo(mensajero, id(11)).length,
      10,
  );
});

test("No retirar servicio ajeno", () => {
  assert.throws(() => retirarServicioActivo(perfil(3), id(9)));
});

test("Detectar pertenencia del servicio", () => {
  assert.equal(tieneServicioActivo(perfil(3), id(2)), true);
  assert.equal(tieneServicioActivo(perfil(3), id(8)), false);
});

test("Rechazar identificadores invalidos", () => {
  assert.throws(() => agregarServicioActivo(perfil(0), "../x"));
});

test("Rechazar lista con duplicados", () => {
  assert.throws(() => obtenerServiciosActivos({
    serviciosActivosIds: [id(1), id(1)],
  }));
});

test("Rechazar lista superior al limite", () => {
  assert.equal(tieneCapacidad(perfil(11)), false);
});

test("Conservar referencia anterior compatible", () => {
  assert.deepEqual(
      camposServiciosActivos([id(2), id(3)]),
      {
        serviciosActivosIds: [id(2), id(3)],
        servicioActualId: id(2),
      },
  );
});

test("Ultima entrega libera todos los campos", () => {
  const activos = retirarServicioActivo(perfil(1), id(1));

  assert.deepEqual(camposServiciosActivos(activos), {
    serviciosActivosIds: [],
    servicioActualId: null,
  });
});

test("Rechazar referencia anterior inconsistente", () => {
  assert.throws(() => obtenerServiciosActivos({
    serviciosActivosIds: [id(1)],
    servicioActualId: id(2),
  }));
});
