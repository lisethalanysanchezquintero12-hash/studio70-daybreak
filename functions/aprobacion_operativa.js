"use strict";

const {HttpsError} = require("firebase-functions/v2/https");
const {
  FieldValue,
  FieldPath,
} = require("firebase-admin/firestore");

const {ADMIN_UID} = require("./autorizacion_documental");
const {TIPOS_DOCUMENTOS} = require("./documentos_mensajeros");
const {uidValido} = require("./registros_documentales");
const {verificarEntorno} = require("./reservas_documentales");
const {
  resumirVersion,
} = require("./validacion_version_documental");

/**
 * Construye la operacion de aprobacion definitiva.
 * @param {Object} db Firestore autorizado.
 * @param {Object} auth Firebase Authentication.
 * @return {Function} Operacion administrativa.
 */
function crearAprobacionOperativa(db, auth) {
  return async (request) => {
    verificarEntorno(db);

    if (request.auth?.uid !== ADMIN_UID) {
      throw new HttpsError(
          "permission-denied",
          "Solo el administrador puede habilitar mensajeros.",
      );
    }

    const datos = request.data;

    if (!datos ||
        typeof datos !== "object" ||
        Array.isArray(datos) ||
        Object.keys(datos).some(
            (campo) => campo !== "mensajeroId",
        ) ||
        !uidValido(datos.mensajeroId) ||
        datos.mensajeroId === ADMIN_UID) {
      throw new HttpsError(
          "invalid-argument",
          "Selecciona un aspirante valido.",
      );
    }

    const uid = datos.mensajeroId;

    const usuario = await auth.getUser(uid);

    if (usuario.disabled ||
        !usuario.emailVerified ||
        typeof usuario.email !== "string" ||
        !usuario.providerData.some(
            (proveedor) => proveedor.providerId === "password",
        )) {
      throw new HttpsError(
          "failed-precondition",
          "La cuenta debe estar habilitada y verificada.",
      );
    }

    const aspiranteRef = db.collection(
        "aspirantes_mensajeros",
    ).doc(uid);

    const mensajeroRef = db.collection("mensajeros").doc(uid);
    const clienteRef = db.collection("clientes").doc(uid);

    return db.runTransaction(async (tx) => {
      const [aspirante, mensajero, cliente] = await Promise.all([
        tx.get(aspiranteRef),
        tx.get(mensajeroRef),
        tx.get(clienteRef),
      ]);

      const perfil = aspirante.data();
      const operativo = mensajero.data();

      if (!aspirante.exists || cliente.exists ||
          perfil.uid !== uid) {
        throw new HttpsError(
            "failed-precondition",
            "No existe un aspirante compatible.",
        );
      }

      const id = perfil.inscripcionId;

      if (typeof id !== "string" ||
          !/^[a-f0-9]{64}$/.test(id) ||
          uid !== "asp_" + id ||
          perfil.autorizadoPor !== ADMIN_UID ||
          perfil.correo !== usuario.email.toLowerCase()) {
        throw new HttpsError(
            "failed-precondition",
            "La identidad del aspirante no coincide.",
        );
      }

      const inscripcionRef = db.collection(
          "inscripciones_mensajeros",
      ).doc(id);

      const inscripcion = await tx.get(inscripcionRef);
      const registro = inscripcion.data();

      if (!inscripcion.exists ||
          registro.estado !== "aprobada" ||
          registro.aspiranteUid !== uid ||
          registro.correo !== perfil.correo) {
        throw new HttpsError(
            "failed-precondition",
            "La primera aprobacion no es valida.",
        );
      }

      if (mensajero.exists) {
        if (perfil.estadoCuenta === "aprobado" &&
            operativo.inscripcionId === id &&
            operativo.rol === "mensajero" &&
            operativo.correo === perfil.correo) {
          return {
            exitoso: true,
            creado: false,
            mensajeroId: uid,
          };
        }

        throw new HttpsError(
            "already-exists",
            "Existe un perfil operativo incompatible.",
        );
      }

      if (perfil.estadoCuenta !== "pendiente" ||
          perfil.activo !== false ||
          perfil.disponible !== false) {
        throw new HttpsError(
            "failed-precondition",
            "El aspirante no esta pendiente de aprobacion.",
        );
      }

      const campos = [
        "nombre",
        "telefono",
        "correo",
        "municipio",
        "tipoVehiculo",
        "placa",
      ];

      if (campos.some(
          (campo) => typeof perfil[campo] !== "string",
      )) {
        throw new HttpsError(
            "data-loss",
            "El perfil contiene datos incompatibles.",
        );
      }

      const ahora = new Date();
      const versiones = {};
      const pendientes = [];

      for (const tipo of Object.keys(TIPOS_DOCUMENTOS)) {
        const consulta = db
            .collection("documentacion_mensajeros")
            .doc(uid)
            .collection("documentos")
            .doc(tipo)
            .collection("versiones")
            .where("estadoAlmacenamiento", "==", "almacenado")
            .orderBy("fechaAlmacenamiento", "desc")
            .orderBy(FieldPath.documentId(), "desc")
            .limit(1);

        const resultado = await tx.get(consulta);

        if (resultado.empty) {
          pendientes.push(tipo);
          continue;
        }

        const resumen = resumirVersion(
            resultado.docs[0],
            uid,
            tipo,
            ahora,
        );

        if (resumen.estado !== "aprobado" ||
            resumen.vigente !== true ||
            resultado.docs[0].data().revisadoPor !== ADMIN_UID) {
          pendientes.push(tipo);
          continue;
        }

        versiones[tipo] = resumen.versionId;
      }

      if (pendientes.length > 0) {
        throw new HttpsError(
            "failed-precondition",
            "Documentos pendientes o no vigentes: " +
            pendientes.join(", "),
        );
      }

      const fecha = FieldValue.serverTimestamp();

      tx.create(mensajeroRef, {
        uid,
        nombre: perfil.nombre,
        correo: perfil.correo,
        telefono: perfil.telefono,
        municipio: perfil.municipio,
        tipoVehiculo: perfil.tipoVehiculo,
        placa: perfil.placa,
        rol: "mensajero",
        activo: true,
        disponible: false,
        servicioActualId: null,
        serviciosActivosIds: [],
        inscripcionId: id,
        creadoPor: ADMIN_UID,
        fechaCreacion: fecha,
        ultimaActualizacion: fecha,
      });

      tx.update(aspiranteRef, {
        estadoCuenta: "aprobado",
        aprobadoOperativamentePor: ADMIN_UID,
        fechaAprobacionOperativa: fecha,
        versionesAprobadas: versiones,
        ultimaActualizacion: fecha,
      });

      tx.update(inscripcionRef, {
        aprobacionOperativa: true,
        fechaAprobacionOperativa: fecha,
        ultimaActualizacion: fecha,
      });

      return {
        exitoso: true,
        creado: true,
        mensajeroId: uid,
      };
    });
  };
}

module.exports = {
  crearAprobacionOperativa,
};
