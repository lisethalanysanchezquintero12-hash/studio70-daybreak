"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {FieldValue} = require("firebase-admin/firestore");
const {validarInscripcion} = require("./inscripciones_mensajeros");

const ADMIN_UID = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";

/**
 * Construye la operacion administrativa de aprobacion.
 * @param {Object} db Firestore autorizado.
 * @param {Object} auth Authentication autorizado.
 * @return {Function} Operacion de aprobacion.
 */
function crearAprobacionInscripcion(db, auth) {
  return async (request) => {
    if (!request.auth || request.auth.uid !== ADMIN_UID) {
      throw new HttpsError(
          "permission-denied",
          "Acceso exclusivo del administrador.",
      );
    }

    const password = request.data?.password;

    if (typeof password !== "string" ||
        password.length < 12 ||
        password.length > 128 ||
        password.trim() !== password ||
        !/[A-Z]/.test(password) ||
        !/[a-z]/.test(password) ||
        !/[0-9]/.test(password) ||
        !/[^A-Za-z0-9\s]/.test(password)) {
      throw new HttpsError(
          "invalid-argument",
          "Usa una clave de 12 caracteres o mas, con mayuscula, " +
          "minuscula, numero y simbolo.",
      );
    }

    const id = request.data?.inscripcionId;

    if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id)) {
      throw new HttpsError(
          "invalid-argument",
          "Inscripcion incorrecta.",
      );
    }

    const ref = db.collection("inscripciones_mensajeros").doc(id);

    // UID reservado exclusivamente para esta inscripcion.
    const uid = "asp_" + id;

    const aspiranteRef = db.collection("aspirantes_mensajeros")
        .doc(uid);
    const clienteRef = db.collection("clientes").doc(uid);
    const mensajeroRef = db.collection("mensajeros").doc(uid);

    const reserva = await db.runTransaction(async (tx) => {
      const [solicitud, aspirante, cliente, mensajero] =
        await Promise.all([
          tx.get(ref),
          tx.get(aspiranteRef),
          tx.get(clienteRef),
          tx.get(mensajeroRef),
        ]);

      if (!solicitud.exists) {
        throw new HttpsError(
            "not-found",
            "Inscripcion no encontrada.",
        );
      }

      const datos = solicitud.data();

      if (datos.estado === "aprobada" &&
          datos.aspiranteUid === uid) {
        return {terminada: true};
      }

      if (datos.estado === "habilitando_cuenta" &&
          datos.aspiranteUid === uid &&
          aspirante.exists &&
          aspirante.data().inscripcionId === id &&
          !cliente.exists && !mensajero.exists) {
        return {terminada: false, recuperar: true};
      }

      if (!["pendiente", "creando_cuenta"].includes(datos.estado)) {
        throw new HttpsError(
            "failed-precondition",
            "La inscripcion no puede aprobarse.",
        );
      }

      if (aspirante.exists || cliente.exists || mensajero.exists) {
        throw new HttpsError(
            "failed-precondition",
            "Existe un perfil incompatible.",
        );
      }

      const datosValidados = validarInscripcion({
        nombre: datos.nombre,
        telefono: datos.telefono,
        correo: datos.correo,
        municipio: datos.municipio,
        tipoVehiculo: datos.tipoVehiculo,
        placa: datos.placa,
      });

      if (datos.estado === "creando_cuenta" &&
          datos.aspiranteUid !== uid) {
        throw new HttpsError(
            "failed-precondition",
            "Reserva de cuenta incompatible.",
        );
      }

      tx.update(ref, {
        estado: "creando_cuenta",
        aspiranteUid: uid,
        revisadoPor: request.auth.uid,
        ultimaActualizacion: FieldValue.serverTimestamp(),
      });

      return {terminada: false, datos: datosValidados};
    });

    if (reserva.terminada) {
      return {
        exitoso: true,
        aspiranteUid: uid,
        estado: "aprobada",
      };
    }

    if (reserva.recuperar) {
      await auth.updateUser(uid, {disabled: false});

      await db.runTransaction(async (tx) => {
        const actual = (await tx.get(ref)).data();

        if (actual?.aspiranteUid !== uid ||
            !["habilitando_cuenta", "aprobada"].includes(actual.estado)) {
          throw new HttpsError(
              "failed-precondition",
              "Estado de recuperacion incorrecto.",
          );
        }

        if (actual.estado === "habilitando_cuenta") {
          tx.update(ref, {
            estado: "aprobada",
            fechaAprobacion: FieldValue.serverTimestamp(),
            ultimaActualizacion: FieldValue.serverTimestamp(),
          });
        }
      });

      return {
        exitoso: true,
        aspiranteUid: uid,
        estado: "aprobada",
      };
    }

    const datos = reserva.datos;

    let usuario;

    try {
      usuario = await auth.getUser(uid);
    } catch (error) {
      if (error.code !== "auth/user-not-found") {
        throw error;
      }

      try {
        usuario = await auth.createUser({
          uid,
          email: datos.correo,
          password: password,
          displayName: datos.nombre,
          emailVerified: false,
          disabled: true,
        });
      } catch (errorCreacion) {
        if (errorCreacion.code !== "auth/uid-already-exists" &&
            errorCreacion.code !== "auth/email-already-exists") {
          throw errorCreacion;
        }

        try {
          usuario = await auth.getUser(uid);
        } catch (errorConsulta) {
          if (errorConsulta.code !== "auth/user-not-found") {
            throw errorConsulta;
          }

          if (errorCreacion.code !== "auth/email-already-exists") {
            throw errorCreacion;
          }

          const propietario = await auth.getUserByEmail(datos.correo);

          if (propietario.uid !== uid) {
            await db.runTransaction(async (tx) => {
              const [solicitud, aspirante, cliente, mensajero] =
                await Promise.all([
                  tx.get(ref),
                  tx.get(aspiranteRef),
                  tx.get(clienteRef),
                  tx.get(mensajeroRef),
                ]);

              const actual = solicitud.data();

              if (actual?.estado === "creando_cuenta" &&
                  actual.aspiranteUid === uid &&
                  actual.correo === datos.correo &&
                  !aspirante.exists &&
                  !cliente.exists &&
                  !mensajero.exists) {
                tx.update(ref, {
                  estado: "pendiente",
                  aspiranteUid: FieldValue.delete(),
                  ultimaActualizacion: FieldValue.serverTimestamp(),
                });
              }
            });
          }

          throw new HttpsError(
              "already-exists",
              "El correo pertenece a otra cuenta. Revisa la solicitud.",
          );
        }
      }
    }

    if (usuario.uid !== uid ||
        usuario.email?.toLowerCase() !== datos.correo ||
        !usuario.providerData.some((p) => p.providerId === "password")) {
      throw new HttpsError(
          "failed-precondition",
          "La identidad de la cuenta no coincide.",
      );
    }

    await db.runTransaction(async (tx) => {
      const [solicitud, aspirante, cliente, mensajero] =
        await Promise.all([
          tx.get(ref),
          tx.get(aspiranteRef),
          tx.get(clienteRef),
          tx.get(mensajeroRef),
        ]);

      const actual = solicitud.data();

      if (["aprobada", "habilitando_cuenta"].includes(actual?.estado) &&
          actual.aspiranteUid === uid) {
        return;
      }

      if (actual?.estado !== "creando_cuenta" ||
          actual.aspiranteUid !== uid ||
          actual.correo !== datos.correo ||
          aspirante.exists || cliente.exists || mensajero.exists) {
        throw new HttpsError(
            "failed-precondition",
            "No fue posible confirmar la autorizacion.",
        );
      }

      const fecha = FieldValue.serverTimestamp();

      tx.create(aspiranteRef, {
        uid,
        ...datos,
        estadoCuenta: "pendiente",
        activo: false,
        disponible: false,
        inscripcionId: id,
        autorizadoPor: request.auth.uid,
        fechaAutorizacion: fecha,
        fechaCreacion: fecha,
        ultimaActualizacion: fecha,
      });

      tx.update(ref, {
        estado: "habilitando_cuenta",
        fechaRevision: fecha,
        ultimaActualizacion: fecha,
      });
    });

    await auth.updateUser(uid, {disabled: false});

    await db.runTransaction(async (tx) => {
      const solicitud = await tx.get(ref);
      const actual = solicitud.data();

      if (actual?.aspiranteUid !== uid) {
        throw new HttpsError(
            "failed-precondition",
            "Identidad de inscripcion incorrecta.",
        );
      }

      if (actual.estado === "aprobada") {
        return;
      }

      if (actual.estado !== "habilitando_cuenta") {
        throw new HttpsError(
            "failed-precondition",
            "Estado de habilitacion incorrecto.",
        );
      }

      tx.update(ref, {
        estado: "aprobada",
        fechaAprobacion: FieldValue.serverTimestamp(),
        ultimaActualizacion: FieldValue.serverTimestamp(),
      });
    });

    return {
      exitoso: true,
      aspiranteUid: uid,
      estado: "aprobada",
    };
  };
}

module.exports = {crearAprobacionInscripcion};
