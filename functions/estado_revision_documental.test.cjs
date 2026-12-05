"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {Timestamp} = require("firebase-admin/firestore");

const {
  validarEstadoRevision,
} = require("./estado_revision_documental");

const {
  construirRutaPrivada,
} = require("./registros_documentales");

const {
  TIPOS_DOCUMENTOS,
} = require("./documentos_mensajeros");

const AHORA = new Date("2026-12-04T17:00:00Z");

const UID = "mensajero_revision_prueba";

const VERSION =
    "12345678-1234-4234-8234-123456789abc";

function solicitud(tipo = "foto_perfil", cambios = {}) {
  return {
    mensajeroId: UID,
    tipo,
    versionId: VERSION,
    decision: "aprobar",
    motivoRechazo: null,
    ...cambios,
  };
}

function registro(tipo = "foto_perfil", cambios = {}) {
  return {
    esquemaVersion: 1,
    mensajeroId: UID,
    tipo,
    versionId: VERSION,
    formato: "image/jpeg",
    tamano: 5891,
    sha256: "a".repeat(64),
    rutaPrivada: construirRutaPrivada(
        UID,
        tipo,
        VERSION,
        "image/jpeg",
    ),
    requiereVencimiento: TIPOS_DOCUMENTOS[tipo].vence,
    fechaVencimiento: TIPOS_DOCUMENTOS[tipo].vence ?
      "2027-12-04" : null,
    estado: "pendiente",
    estadoAlmacenamiento: "almacenado",
    generacionStorage: "123456789",
    fechaAlmacenamiento: Timestamp.fromDate(AHORA),
    revisadoPor: null,
    fechaRevision: null,
    motivoRechazo: null,
    ...cambios,
  };
}

function snapshot(datos, cambios = {}) {
  return {
    exists: true,
    id: VERSION,
    data: () => datos,
    ...cambios,
  };
}

function validar(datos, peticion = solicitud()) {
  return validarEstadoRevision(
      snapshot(datos),
      peticion,
      AHORA,
  );
}

for (const tipo of Object.keys(TIPOS_DOCUMENTOS)) {
  test("Aprobacion permitida: " + tipo, () => {
    const resultado = validar(
        registro(tipo),
        solicitud(tipo),
    );

    assert.equal(resultado.estadoAnterior, "pendiente");
    assert.equal(resultado.estadoNuevo, "aprobado");
    assert.equal(resultado.motivoRechazo, null);
    assert.equal(resultado.tipo, tipo);
    assert.equal(resultado.versionId, VERSION);
    assert.equal(resultado.mensajeroId, UID);
  });

  test("Rechazo permitido: " + tipo, () => {
    const resultado = validar(
        registro(tipo),
        solicitud(tipo, {
          decision: "rechazar",
          motivoRechazo: "Imagen ilegible",
        }),
    );

    assert.equal(resultado.estadoNuevo, "rechazado");
    assert.equal(
        resultado.motivoRechazo,
        "Imagen ilegible",
    );
  });
}

test("Documento inexistente", () => {
  assert.throws(
      () => validarEstadoRevision(
          {exists: false},
          solicitud(),
          AHORA,
      ),
      {code: "not-found"},
  );
});

test("Snapshot nulo", () => {
  assert.throws(
      () => validarEstadoRevision(
          null,
          solicitud(),
          AHORA,
      ),
      {code: "not-found"},
  );
});

test("Identificador del snapshot manipulado", () => {
  assert.throws(
      () => validarEstadoRevision(
          snapshot(registro(), {id: "otro"}),
          solicitud(),
          AHORA,
      ),
      {code: "data-loss"},
  );
});

const casos = [
  ["Propietario incorrecto",
    {mensajeroId: "otro"}, "data-loss"],

  ["Version incorrecta",
    {versionId: "otra"}, "data-loss"],

  ["Tipo incorrecto",
    {tipo: "soat"}, "data-loss"],

  ["Almacenamiento reservado",
    {estadoAlmacenamiento: "reservado"},
    "failed-precondition"],

  ["Almacenamiento fallido",
    {estadoAlmacenamiento: "fallido"},
    "failed-precondition"],

  ["Documento aprobado",
    {estado: "aprobado"}, "failed-precondition"],

  ["Documento rechazado",
    {
      estado: "rechazado",
      motivoRechazo: "Imagen ilegible",
      revisadoPor: "administrador",
      fechaRevision: Timestamp.fromDate(AHORA),
    }, "failed-precondition"],

  ["Documento rechazado sin motivo",
    {
      estado: "rechazado",
      revisadoPor: "administrador",
      fechaRevision: Timestamp.fromDate(AHORA),
      motivoRechazo: null,
    }, "data-loss"],

  ["Estado desconocido",
    {estado: "desconocido"}, "data-loss"],

  ["Revisor previo inconsistente",
    {revisadoPor: "administrador"}, "data-loss"],

  ["Fecha de revision inconsistente",
    {fechaRevision: Timestamp.fromDate(AHORA)},
    "data-loss"],

  ["Motivo previo inconsistente",
    {motivoRechazo: "Imagen borrosa"}, "data-loss"],

  ["Ruta privada manipulada",
    {rutaPrivada: "ruta-falsa.jpg"}, "data-loss"],

  ["Huella manipulada",
    {sha256: "falsa"}, "data-loss"],

  ["Generacion manipulada",
    {generacionStorage: "0"}, "data-loss"],

  ["Tamano negativo",
    {tamano: -1}, "data-loss"],

  ["Tamano superior al permitido",
    {tamano: 5242881}, "data-loss"],

  ["Formato desconocido",
    {formato: "application/zip"}, "data-loss"],

  ["Esquema incorrecto",
    {esquemaVersion: 2}, "data-loss"],

  ["Fecha de almacenamiento ausente",
    {fechaAlmacenamiento: null}, "data-loss"],

  ["Vencimiento inesperado en fotografia",
    {fechaVencimiento: "2027-12-04"}, "data-loss"],

  ["Requisito de vencimiento manipulado",
    {requiereVencimiento: true}, "data-loss"],
];

for (const [nombre, cambios, codigo] of casos) {
  test(nombre, () => {
    assert.throws(
        () => validar(registro("foto_perfil", cambios)),
        {code: codigo},
    );
  });
}

for (const tipo of [
  "licencia_conduccion",
  "soat",
  "tecnomecanica",
]) {
  test("Aprobacion vencida bloqueada: " + tipo, () => {
    assert.throws(
        () => validar(
            registro(tipo, {
              fechaVencimiento: "2026-12-03",
            }),
            solicitud(tipo),
        ),
        {code: "failed-precondition"},
    );
  });

  test("Rechazo vencido permitido: " + tipo, () => {
    const resultado = validar(
        registro(tipo, {
          fechaVencimiento: "2026-12-03",
        }),
        solicitud(tipo, {
          decision: "rechazar",
          motivoRechazo: "Documento vencido",
        }),
    );

    assert.equal(resultado.estadoNuevo, "rechazado");
  });

  test("Vencimiento del dia permitido: " + tipo, () => {
    const resultado = validar(
        registro(tipo, {
          fechaVencimiento: "2026-12-04",
        }),
        solicitud(tipo),
    );

    assert.equal(resultado.estadoNuevo, "aprobado");
  });

  test("Vencimiento obligatorio ausente: " + tipo, () => {
    assert.throws(
        () => validar(
            registro(tipo, {
              fechaVencimiento: null,
            }),
            solicitud(tipo),
        ),
        {code: "data-loss"},
    );
  });
}

test("Solicitud manipulada rechazada", () => {
  assert.throws(
      () => validar(
          registro(),
          solicitud("foto_perfil", {activo: true}),
      ),
      {code: "invalid-argument"},
  );
});

test("Registro original permanece intacto", () => {
  const original = Object.freeze(registro());

  const resultado = validar(original);

  assert.equal(original.estado, "pendiente");
  assert.equal(original.revisadoPor, null);
  assert.equal(original.fechaRevision, null);
  assert.equal(resultado.estadoNuevo, "aprobado");
});

test("Respuesta sin informacion privada", () => {
  const resultado = validar(registro());

  assert.deepEqual(
      Object.keys(resultado).sort(),
      [
        "mensajeroId",
        "tipo",
        "versionId",
        "estadoAnterior",
        "estadoNuevo",
        "motivoRechazo",
      ].sort(),
  );
});