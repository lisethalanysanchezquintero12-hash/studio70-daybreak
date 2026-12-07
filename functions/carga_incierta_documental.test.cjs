"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

const almacenamiento = require("./almacenamiento_documental");
const reservas = require("./reservas_documentales");
const registros = require("./registros_documentales");

test("Proteccion ante cargas documentales inciertas", async (t) => {
  const escenarios = [
    "fallo_antes_guardar",
    "fallo_despues_guardar",
    "fallo_lectura",
    "fallo_confirmacion",
    "reserva_ocupada",
    "carga_exitosa",
  ];

  for (const escenario of escenarios) {
    await t.test(escenario, async () => {
      const llamadas = [];
      const estado = {
        reserva: false,
        archivo: false,
        confirmado: false,
      };

      const uid = "prueba_" + randomUUID();
      const versionId = randomUUID();

      const contenido = Buffer.from([255, 216, 255, 217]);
      const copia = Buffer.from(contenido);

      const registro = {
        mensajeroId: uid,
        tipo: "foto_perfil",
        versionId,
        formato: "image/jpeg",
        tamano: contenido.length,
        fechaVencimiento: null,
        requiereVencimiento: false,
        estado: "pendiente",
      };

      const originales = [];

      function sustituir(objeto, nombre, funcion) {
        originales.push([objeto, nombre, objeto[nombre]]);
        objeto[nombre] = funcion;
      }

      const modulo = require.resolve("./coordinador_documental");

      try {
        sustituir(
            reservas,
            "verificarEntorno",
            () => {},
        );

        sustituir(
            almacenamiento,
            "obtenerBucketPrivado",
            () => ({}),
        );

        sustituir(
            registros,
            "prepararRegistroDocumento",
            () => ({...registro}),
        );

        sustituir(
            reservas,
            "reservarVersionDocumental",
            async () => {
              llamadas.push("reservar");

              if (escenario === "reserva_ocupada") {
                estado.reserva = true;

                const error = new Error("Reserva ocupada");
                error.code = "failed-precondition";
                throw error;
              }

              estado.reserva = true;
            },
        );

        sustituir(
            almacenamiento,
            "guardarVersionPreparada",
            async () => {
              llamadas.push("guardar");

              if (escenario === "fallo_antes_guardar") {
                throw new Error("Fallo simulado");
              }

              estado.archivo = true;

              if (escenario === "fallo_despues_guardar") {
                throw new Error("Respuesta perdida");
              }

              return {
                ...registro,
                generacionStorage: "123456",
              };
            },
        );

        sustituir(
            almacenamiento,
            "leerDocumentoPrivado",
            async () => {
              llamadas.push("leer");

              if (escenario === "fallo_lectura") {
                throw new Error("Lectura interrumpida");
              }

              return Buffer.from(contenido);
            },
        );

        sustituir(
            reservas,
            "confirmarVersionDocumental",
            async () => {
              llamadas.push("confirmar");

              if (escenario === "fallo_confirmacion") {
                throw new Error("Confirmacion interrumpida");
              }

              estado.confirmado = true;
              estado.reserva = false;
            },
        );

        sustituir(
            reservas,
            "marcarReservaFallida",
            async () => {
              llamadas.push("marcar_fallida");
              estado.reserva = false;
            },
        );

        delete require.cache[modulo];

        const {
          registrarDocumentoPrivado,
        } = require("./coordinador_documental");

        const operacion = () => registrarDocumentoPrivado(
            {
              options: {
                projectId: "demo-studio70-restauracion",
                storageBucket: "demo-studio70-restauracion.appspot.com",
              },
            },
            {projectId: "demo-studio70-restauracion"},
            uid,
            "foto_perfil",
            contenido,
            null,
        );

        if (escenario === "carga_exitosa") {
          const resultado = await operacion();

          assert.equal(
              resultado.estadoAlmacenamiento,
              "almacenado",
          );

          assert.equal(estado.confirmado, true);
          assert.equal(estado.reserva, false);
          assert.equal(estado.archivo, true);

          assert.deepEqual(llamadas, [
            "reservar",
            "guardar",
            "leer",
            "confirmar",
          ]);
        } else {
          const codigo =
            escenario === "reserva_ocupada" ?
              "failed-precondition" :
              "unavailable";

          await assert.rejects(operacion(), {
            code: codigo,
          });

          assert.equal(estado.reserva, true);
          assert.equal(estado.confirmado, false);

          assert.equal(
              estado.archivo,
              ![
                "fallo_antes_guardar",
                "reserva_ocupada",
              ].includes(escenario),
          );

          if (escenario === "reserva_ocupada") {
            assert.deepEqual(llamadas, ["reservar"]);
          }

          if (escenario !== "fallo_confirmacion") {
            assert.ok(!llamadas.includes("confirmar"));
          }
        }

        assert.ok(!llamadas.includes("marcar_fallida"));
        assert.deepEqual(contenido, copia);

      } finally {
        for (const [objeto, nombre, original]
          of originales.reverse()) {
          objeto[nombre] = original;
        }

        delete require.cache[modulo];
      }
    });
  }
});