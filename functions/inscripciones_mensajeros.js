"use strict";

const {createHash} = require("node:crypto");
const {HttpsError} = require("firebase-functions/v2/https");
const {FieldValue} = require("firebase-admin/firestore");

const ADMIN_UID = "0kNQGzNnWnSGykVKbHrvgGTA1KR2";
const COLECCION = "inscripciones_mensajeros";

/**
 * Valida y normaliza los datos de una inscripcion.
 * @param {Object} datos Datos recibidos.
 * @return {Object} Datos normalizados.
 */
function validarInscripcion(datos) {
  const campos = [
    "nombre", "telefono", "correo",
    "municipio", "tipoVehiculo", "placa",
  ];

  if (!datos || typeof datos !== "object" ||
      Array.isArray(datos) ||
      Object.keys(datos).length !== campos.length ||
      campos.some((campo) => typeof datos[campo] !== "string")) {
    throw new HttpsError(
        "invalid-argument",
        "Datos de inscripcion incorrectos.",
    );
  }

  const nombre = datos.nombre.trim();
  const telefono = datos.telefono.trim();
  const correo = datos.correo.trim().toLowerCase();
  const municipio = datos.municipio.trim();
  const tipoVehiculo = datos.tipoVehiculo.trim().toLowerCase();
  const placa = datos.placa.trim().toUpperCase();

  const textoValido = (valor, minimo, maximo) =>
    valor.length >= minimo &&
    valor.length <= maximo &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(valor);

  if (!textoValido(nombre, 3, 100) ||
      !/^3[0-9]{9}$/.test(telefono) ||
      !textoValido(correo, 5, 254) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) ||
      !textoValido(municipio, 2, 80) ||
      !["moto", "bicicleta", "carro", "a_pie"].includes(tipoVehiculo)) {
    throw new HttpsError(
        "invalid-argument",
        "Revisa los datos de inscripcion.",
    );
  }

  const motorizado = ["moto", "carro"].includes(tipoVehiculo);

  if ((motorizado && !/^[A-Z]{3}[0-9]{2}[A-Z0-9]$/.test(placa)) ||
      (!motorizado && placa !== "")) {
    throw new HttpsError(
        "invalid-argument",
        "Revisa la placa del vehiculo.",
    );
  }

  return {
    nombre,
    telefono,
    correo,
    municipio,
    tipoVehiculo,
    placa,
  };
}

/**
 * Construye las operaciones protegidas de inscripcion.
 * @param {Object} db Instancia Firestore autorizada.
 * @return {Object} Operaciones disponibles.
 */
function crearOperacionesInscripcion(db) {
  const coleccion = db.collection(COLECCION);

  const exigirAdmin = (request) => {
    if (!request.auth || request.auth.uid !== ADMIN_UID) {
      throw new HttpsError(
          "permission-denied",
          "Acceso exclusivo del administrador.",
      );
    }
  };

  const solicitar = async (request) => {
    if (!request.auth ||
        request.auth.uid === ADMIN_UID ||
        request.auth.token?.firebase?.sign_in_provider !== "anonymous") {
      throw new HttpsError(
          "permission-denied",
          "Abre el formulario de inscripcion desde el inicio.",
      );
    }

    if (!request.data ||
        typeof request.data !== "object" ||
        Array.isArray(request.data) ||
        request.data.consentimiento !== true) {
      throw new HttpsError(
          "invalid-argument",
          "Debes autorizar el tratamiento de tus datos.",
      );
    }

    const {consentimiento, ...datosRecibidos} = request.data;
    const datos = validarInscripcion(datosRecibidos);
    const uid = request.auth.uid;

    const id = createHash("sha256")
        .update(datos.correo)
        .digest("hex");

    const referencia = coleccion.doc(id);
    const limite = db.collection("limites_inscripcion_mensajeros")
        .doc(uid);

    return db.runTransaction(async (tx) => {
      const [actual, control] = await Promise.all([
        tx.get(referencia),
        tx.get(limite),
      ]);

      const ahora = Date.now();
      const anterior = control.exists ? control.data() : {};
      const vigente = Number.isSafeInteger(anterior.inicio) &&
        ahora - anterior.inicio < 86400000;

      const cantidad = vigente ? anterior.cantidad : 0;

      if (!Number.isSafeInteger(cantidad) ||
          cantidad < 0 || cantidad >= 3) {
        throw new HttpsError(
            "resource-exhausted",
            "Limite de inscripciones alcanzado. Intenta mas tarde.",
        );
      }

      tx.set(limite, {
        inicio: vigente ? anterior.inicio : ahora,
        cantidad: cantidad + 1,
      });

      if (!actual.exists) {
        tx.create(referencia, {
          ...datos,
          estado: "pendiente",
          solicitanteUid: uid,
          consentimiento: consentimiento,
          versionConsentimiento: 1,
          fechaConsentimiento: FieldValue.serverTimestamp(),
          fechaCreacion: FieldValue.serverTimestamp(),
          ultimaActualizacion: FieldValue.serverTimestamp(),
        });
      }

      return {
        exitoso: true,
        mensaje: "Solicitud recibida para revision administrativa.",
      };
    });
  };

  const consultar = async (request) => {
    exigirAdmin(request);

    const [pendientes, recientes] = await Promise.all([
      coleccion.where("estado", "in", [
        "pendiente",
        "creando_cuenta",
        "habilitando_cuenta",
      ]).limit(100).get(),
      coleccion.orderBy("fechaCreacion", "desc").limit(100).get(),
    ]);

    const documentos = new Map();

    for (const doc of pendientes.docs) {
      documentos.set(doc.id, doc);
    }

    for (const doc of recientes.docs) {
      if (!documentos.has(doc.id)) {
        documentos.set(doc.id, doc);
      }
    }

    return {
      exitoso: true,
      inscripciones: Array.from(documentos.values()).map((doc) => {
        const datos = doc.data();

        return {
          id: doc.id,
          nombre: datos.nombre,
          telefono: datos.telefono,
          correo: datos.correo,
          municipio: datos.municipio,
          tipoVehiculo: datos.tipoVehiculo,
          placa: datos.placa,
          estado: datos.estado,
          aspiranteUid: datos.aspiranteUid || null,
          aprobacionOperativa: datos.aprobacionOperativa === true,
          fechaCreacion: datos.fechaCreacion?.toMillis() || null,
        };
      }),
    };
  };

  const rechazar = async (request) => {
    exigirAdmin(request);

    const id = request.data?.inscripcionId;

    if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id)) {
      throw new HttpsError(
          "invalid-argument",
          "Inscripcion incorrecta.",
      );
    }

    const referencia = coleccion.doc(id);

    return db.runTransaction(async (tx) => {
      const actual = await tx.get(referencia);

      if (!actual.exists) {
        throw new HttpsError("not-found", "Inscripcion no encontrada.");
      }

      if (actual.data().estado === "rechazada") {
        return {exitoso: true};
      }

      if (actual.data().estado !== "pendiente") {
        throw new HttpsError(
            "failed-precondition",
            "La inscripcion ya fue procesada.",
        );
      }

      tx.update(referencia, {
        estado: "rechazada",
        revisadoPor: request.auth.uid,
        fechaRevision: FieldValue.serverTimestamp(),
        ultimaActualizacion: FieldValue.serverTimestamp(),
      });

      return {exitoso: true};
    });
  };

  return {solicitar, consultar, rechazar};
}

module.exports = {
  validarInscripcion,
  crearOperacionesInscripcion,
};
