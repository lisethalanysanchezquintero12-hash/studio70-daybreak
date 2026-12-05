"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  validarSolicitudRevision,
  DECISIONES_DOCUMENTALES,
  LONGITUD_MINIMA_MOTIVO,
  LONGITUD_MAXIMA_MOTIVO,
} = require("./revision_documental");

const {
  ADMIN_UID,
} = require("./autorizacion_documental");

const {
  TIPOS_DOCUMENTOS,
} = require("./documentos_mensajeros");

const solicitud = {
  mensajeroId: "mensajero_prueba_123",
  tipo: "foto_perfil",
  versionId: "12345678-1234-4234-8234-123456789abc",
  decision: "aprobar",
  motivoRechazo: null,
};

function rechazar(datos) {
  return validarSolicitudRevision({
    ...solicitud,
    decision: "rechazar",
    motivoRechazo: "Documento ilegible",
    ...datos,
  });
}

function debeFallar(fn) {
  assert.throws(fn, {
    code: "invalid-argument",
  });
}

test("Constantes de revision correctas", () => {
  assert.equal(DECISIONES_DOCUMENTALES.APROBAR, "aprobar");
  assert.equal(DECISIONES_DOCUMENTALES.RECHAZAR, "rechazar");
  assert.equal(LONGITUD_MINIMA_MOTIVO, 5);
  assert.equal(LONGITUD_MAXIMA_MOTIVO, 300);
  assert.equal(Object.isFrozen(DECISIONES_DOCUMENTALES), true);
});

test("Aprobacion valida", () => {
  assert.deepEqual(
      validarSolicitudRevision(solicitud),
      solicitud,
  );
});

test("Rechazo valido", () => {
  const resultado = rechazar({});

  assert.equal(resultado.decision, "rechazar");
  assert.equal(
      resultado.motivoRechazo,
      "Documento ilegible",
  );
});

test("Motivo normalizado correctamente", () => {
  const resultado = rechazar({
    motivoRechazo: "   Imagen borrosa   ",
  });

  assert.equal(
      resultado.motivoRechazo,
      "Imagen borrosa",
  );
});

test("Motivo de longitud minima permitido", () => {
  assert.equal(
      rechazar({motivoRechazo: "abcde"})
          .motivoRechazo.length,
      5,
  );
});

test("Motivo de longitud maxima permitido", () => {
  assert.equal(
      rechazar({motivoRechazo: "a".repeat(300)})
          .motivoRechazo.length,
      300,
  );
});

for (const tipo of Object.keys(TIPOS_DOCUMENTOS)) {
  test("Tipo documental permitido: " + tipo, () => {
    const resultado = validarSolicitudRevision({
      ...solicitud,
      tipo,
    });

    assert.equal(resultado.tipo, tipo);
  });
}

const solicitudesInvalidas = [
  ["Solicitud nula", null],
  ["Solicitud indefinida", undefined],
  ["Solicitud como arreglo", []],
  ["Solicitud como texto", "aprobar"],
  ["Solicitud vacia", {}],
  ["Solicitud como numero", 123],
];

for (const [nombre, datos] of solicitudesInvalidas) {
  test(nombre, () => {
    debeFallar(() => validarSolicitudRevision(datos));
  });
}

for (const campo of Object.keys(solicitud)) {
  test("Campo obligatorio ausente: " + campo, () => {
    const datos = {...solicitud};

    delete datos[campo];

    debeFallar(() => validarSolicitudRevision(datos));
  });
}

const camposInvalidos = [
  ["UID vacio", {mensajeroId: ""}],
  ["UID nulo", {mensajeroId: null}],
  ["UID numerico", {mensajeroId: 123}],
  ["UID demasiado largo", {mensajeroId: "a".repeat(129)}],
  ["UID con ruta", {mensajeroId: "../mensajero"}],
  ["UID administrador", {mensajeroId: ADMIN_UID}],
  ["Tipo desconocido", {tipo: "pasaporte"}],
  ["Tipo nulo", {tipo: null}],
  ["Tipo manipulado", {tipo: "__proto__"}],
  ["Tipo como ruta", {tipo: "../foto_perfil"}],
  ["Version vacia", {versionId: ""}],
  ["Version nula", {versionId: null}],
  ["Version incorrecta", {versionId: "version123"}],
  ["Version como ruta", {versionId: "../version"}],
  ["Decision desconocida", {decision: "eliminar"}],
  ["Decision nula", {decision: null}],
  ["Decision numerica", {decision: 1}],
  ["Decision mayuscula", {decision: "APROBAR"}],
  ["Aprobacion con motivo", {motivoRechazo: "Motivo"}],
  ["Aprobacion con motivo vacio", {motivoRechazo: ""}],
  ["Aprobacion con motivo numerico", {motivoRechazo: 123}],
  ["Estado manipulado", {estado: "aprobado"}],
  ["Revisor manipulado", {revisadoPor: ADMIN_UID}],
  ["Fecha manipulada", {fechaRevision: "2026-12-04"}],
  ["Ruta privada adicional", {rutaPrivada: "archivo.jpg"}],
  ["Huella adicional", {sha256: "falsa"}],
  ["Generacion adicional", {generacionStorage: "123"}],
  ["Activacion manipulada", {activo: true}],
];

for (const [nombre, cambios] of camposInvalidos) {
  test(nombre, () => {
    debeFallar(() => validarSolicitudRevision({
      ...solicitud,
      ...cambios,
    }));
  });
}

const motivosInvalidos = [
  ["Motivo nulo", null],
  ["Motivo indefinido", undefined],
  ["Motivo numerico", 123],
  ["Motivo booleano", true],
  ["Motivo como arreglo", ["Documento ilegible"]],
  ["Motivo como objeto", {texto: "Documento ilegible"}],
  ["Motivo vacio", ""],
  ["Motivo con espacios", "       "],
  ["Motivo demasiado corto", "abcd"],
  ["Motivo superior al maximo", "a".repeat(301)],
  ["Motivo corto tras normalizar", "   abc   "],
  ["Motivo con salto de linea", "Documento\nilegible"],
  ["Motivo con tabulacion", "Documento\tilegible"],
  ["Motivo con retorno", "Documento\rilegible"],
  ["Motivo con caracter nulo", "Documento\u0000ilegible"],
  ["Motivo con caracter de control", "Documento\u007filegible"],
];

for (const [nombre, motivo] of motivosInvalidos) {
  test(nombre, () => {
    debeFallar(() => rechazar({
      motivoRechazo: motivo,
    }));
  });
}

test("La solicitud original no se modifica", () => {
  const original = Object.freeze({
    ...solicitud,
    decision: "rechazar",
    motivoRechazo: "   Imagen borrosa   ",
  });

  const resultado = validarSolicitudRevision(original);

  assert.equal(
      original.motivoRechazo,
      "   Imagen borrosa   ",
  );

  assert.equal(
      resultado.motivoRechazo,
      "Imagen borrosa",
  );
});

test("Resultado contiene solo campos autorizados", () => {
  const resultado = validarSolicitudRevision(solicitud);

  assert.deepEqual(
      Object.keys(resultado).sort(),
      Object.keys(solicitud).sort(),
  );
});