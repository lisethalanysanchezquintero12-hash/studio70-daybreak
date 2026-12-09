"use strict";

const {HttpsError} = require("firebase-functions/v2/https");

const {
  FieldValue,
  FieldPath,
} = require("firebase-admin/firestore");

const {
  ADMIN_UID,
  ACCIONES_DOCUMENTALES,
  validarIdentidadDocumental,
  autorizarAccionDocumental,
} = require("./autorizacion_documental");

const {
  verificarEntornoDocumental,
  recuperarDocumentoRegistrado,
} = require("./coordinador_documental");

const {
  validarSolicitudRevision,
} = require("./revision_documental");

const {
  validarEstadoRevision,
} = require("./estado_revision_documental");

const {
  consumirRevisionDocumental,
} = require("./limites_revision_documental");

/**
 * Procesa una revision documental autorizada.
 * @param {Object} app Parametro app.
 * @param {Object} db Parametro db.
 * @param {Object} solicitud Parametro solicitud.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function procesarRevisionDocumental(
    app,
    db,
    solicitud,
) {
  verificarEntornoDocumental(app, db);

  const autenticacion = solicitud?.auth;

  const uid = validarIdentidadDocumental(
      autenticacion,
  );

  if (uid !== ADMIN_UID) {
    throw new HttpsError(
        "permission-denied",
        "Revision reservada al administrador.",
    );
  }

  const datos = validarSolicitudRevision(
      solicitud.data,
  );

  await autorizarAccionDocumental(
      db,
      autenticacion,
      datos.mensajeroId,
      ACCIONES_DOCUMENTALES.REVISAR,
  );

  // Limitar los intentos administrativos autorizados.
  // Consumir la cuota antes de leer el archivo privado.
  await consumirRevisionDocumental(
      db,
      uid,
  );

  const perfilRef = db
      .collection("mensajeros")
      .doc(datos.mensajeroId);

  const versiones = db
      .collection("documentacion_mensajeros")
      .doc(datos.mensajeroId)
      .collection("documentos")
      .doc(datos.tipo)
      .collection("versiones");

  const referencia = versiones.doc(
      datos.versionId,
  );

  const historialRef = referencia
      .collection("historial_revision")
      .doc("decision");

  const consultaUltima = versiones
      .where(
          "estadoAlmacenamiento",
          "==",
          "almacenado",
      )
      .orderBy(
          "fechaAlmacenamiento",
          "desc",
      )
      .orderBy(
          FieldPath.documentId(),
          "desc",
      )
      .limit(1);

  const inicial = await referencia.get();

  validarEstadoRevision(
      inicial,
      datos,
      new Date(),
  );

  const registro = inicial.data();

  const ultimaInicial = await consultaUltima.get();

  if (ultimaInicial.empty ||
      ultimaInicial.docs[0].id !== datos.versionId) {
    throw new HttpsError(
        "failed-precondition",
        "Existe una version documental mas reciente.",
    );
  }

  // Verificar el archivo privado antes de la transaccion.
  // No realizar operaciones de Storage dentro de ella.

  const recuperado = await recuperarDocumentoRegistrado(
      app,
      db,
      {
        mensajeroId: datos.mensajeroId,
        tipo: datos.tipo,
        versionId: datos.versionId,
        formato: registro.formato,
        rutaPrivada: registro.rutaPrivada,
      },
  );

  try {
    if (!Buffer.isBuffer(recuperado.contenido) ||
        recuperado.contenido.length !== registro.tamano ||
        recuperado.versionId !== datos.versionId ||
        recuperado.tipo !== datos.tipo ||
        recuperado.formato !== registro.formato) {
      throw new HttpsError(
          "data-loss",
          "No fue posible verificar el archivo documental.",
      );
    }
  } finally {
    if (Buffer.isBuffer(recuperado.contenido)) {
      recuperado.contenido.fill(0);
    }
  }

  return db.runTransaction(async (tx) => {
    const perfilSnapshot = await tx.get(perfilRef);

    const actual = await tx.get(referencia);

    const ultima = await tx.get(consultaUltima);

    const historial = await tx.get(historialRef);

    if (perfilSnapshot.exists) {
      const perfil = perfilSnapshot.data();

      if (perfil.rol !== "mensajero" ||
          typeof perfil.activo !== "boolean") {
        throw new HttpsError(
            "permission-denied",
            "El perfil documental no esta autorizado.",
        );
      }
    } else {
      const aspiranteUid = datos.mensajeroId;

      const [aspirante, cliente] = await Promise.all([
        tx.get(db.collection("aspirantes_mensajeros")
            .doc(aspiranteUid)),
        tx.get(db.collection("clientes").doc(aspiranteUid)),
      ]);

      const denegar = () => {
        throw new HttpsError(
            "permission-denied",
            "El aspirante documental no esta autorizado.",
        );
      };

      if (!aspirante.exists || cliente.exists) {
        denegar();
      }

      const perfil = aspirante.data();
      const id = perfil.inscripcionId;

      if (perfil.uid !== aspiranteUid ||
          perfil.estadoCuenta !== "pendiente" ||
          perfil.activo !== false ||
          perfil.disponible !== false ||
          typeof perfil.correo !== "string" ||
          perfil.correo.length === 0 ||
          typeof id !== "string" ||
          !/^[a-f0-9]{64}$/.test(id) ||
          aspiranteUid !== "asp_" + id ||
          perfil.autorizadoPor !== ADMIN_UID) {
        denegar();
      }

      const inscripcion = await tx.get(
          db.collection("inscripciones_mensajeros").doc(id),
      );

      const registro = inscripcion.data();

      if (!inscripcion.exists ||
          registro.estado !== "aprobada" ||
          registro.aspiranteUid !== aspiranteUid ||
          registro.correo !== perfil.correo) {
        denegar();
      }
    }

    const resultado = validarEstadoRevision(
        actual,
        datos,
        new Date(),
    );

    if (!actual.updateTime.isEqual(
        inicial.updateTime,
    )) {
      throw new HttpsError(
          "aborted",
          "El documento cambio durante la revision.",
      );
    }

    if (ultima.empty ||
        ultima.docs[0].id !== datos.versionId) {
      throw new HttpsError(
          "failed-precondition",
          "Existe una version documental mas reciente.",
      );
    }

    if (historial.exists) {
      throw new HttpsError(
          "data-loss",
          "Existe un historial de revision previo.",
      );
    }

    tx.update(referencia, {
      estado: resultado.estadoNuevo,
      revisadoPor: uid,
      fechaRevision: FieldValue.serverTimestamp(),
      motivoRechazo: resultado.motivoRechazo,
    });

    tx.create(historialRef, {
      esquemaVersion: 1,
      mensajeroId: datos.mensajeroId,
      tipo: datos.tipo,
      versionId: datos.versionId,
      estadoAnterior: resultado.estadoAnterior,
      estadoNuevo: resultado.estadoNuevo,
      decision: datos.decision,
      motivoRechazo: resultado.motivoRechazo,
      revisadoPor: uid,
      fechaRevision: FieldValue.serverTimestamp(),
      generacionStorage: registro.generacionStorage,
      sha256: registro.sha256,
    });

    return {
      correcto: true,
      mensajeroId: datos.mensajeroId,
      tipo: datos.tipo,
      versionId: datos.versionId,
      estado: resultado.estadoNuevo,
      motivoRechazo: resultado.motivoRechazo,
    };
  });
}

module.exports = {
  procesarRevisionDocumental,
};
