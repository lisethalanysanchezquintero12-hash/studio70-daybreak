import 'dart:convert';
import 'dart:typed_data';

import 'package:cloud_functions/cloud_functions.dart';

import 'continuidad_sesion.dart';
import 'firebase_conexiones.dart';

class ServicioDocumental {
  ServicioDocumental._();

  static String mensajeErrorLectura(
    Object error, {
    bool visualizacion = false,
  }) {
    if (error is FirebaseFunctionsException) {
      return switch (error.code) {
        'resource-exhausted' =>
          'Has alcanzado el limite de operaciones documentales. '
              'Intenta mas tarde.',
        'unauthenticated' => 'Debes iniciar sesion nuevamente.',
        'permission-denied' =>
          'No tienes autorizacion para realizar esta operacion.',
        'not-found' =>
          'El documento solicitado ya no esta disponible. '
              'Actualiza la informacion.',
        'unavailable' || 'deadline-exceeded' =>
          'Servicio temporalmente no disponible. '
              'Intenta mas tarde.',
        'aborted' =>
          'La operacion fue interrumpida. '
              'Intenta nuevamente.',
        'data-loss' || 'failed-precondition' =>
          'No fue posible verificar la informacion documental.',
        'invalid-argument' => 'La solicitud documental no es valida.',
        _ =>
          visualizacion
              ? 'No fue posible visualizar el documento.'
              : 'No fue posible consultar los documentos.',
      };
    }

    return visualizacion
        ? 'No fue posible visualizar el documento.'
        : 'No fue posible consultar los documentos.';
  }

  static const int tamanoMaximo = 5 * 1024 * 1024;

  static const Map<String, bool> tiposDocumentos = {
    'foto_perfil': false,
    'cedula_frontal': false,
    'cedula_trasera': false,
    'licencia_conduccion': true,
    'tarjeta_propiedad': false,
    'soat': true,
    'tecnomecanica': true,
  };

  static bool requiereVencimiento(String tipo) {
    if (!tiposDocumentos.containsKey(tipo)) {
      throw ArgumentError('Tipo de documento no autorizado.');
    }

    return tiposDocumentos[tipo]!;
  }

  static bool fechaValida(String fecha) {
    if (!RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(fecha)) {
      return false;
    }

    final valor = DateTime.tryParse(fecha);

    if (valor == null || valor.year < 1900 || valor.year > 9999) {
      return false;
    }

    final normalizada =
        '${valor.year.toString().padLeft(4, '0')}-'
        '${valor.month.toString().padLeft(2, '0')}-'
        '${valor.day.toString().padLeft(2, '0')}';

    return normalizada == fecha;
  }

  static bool imagenCompatible(Uint8List bytes) {
    final jpeg =
        bytes.length >= 3 &&
        bytes[0] == 0xFF &&
        bytes[1] == 0xD8 &&
        bytes[2] == 0xFF;

    const firmaPng = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    var png = bytes.length >= firmaPng.length;

    if (png) {
      for (var i = 0; i < firmaPng.length; i++) {
        if (bytes[i] != firmaPng[i]) {
          png = false;
          break;
        }
      }
    }

    return jpeg || png;
  }

  static Future<Map<String, dynamic>> subirDocumento({
    required String tipo,
    required Uint8List contenido,
    String? fechaVencimiento,
  }) async {
    FirebaseConexiones.verificarEntornoDocumental();

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous) {
      throw StateError('Debes iniciar sesion.');
    }

    final uid = usuario.uid;
    final necesitaFecha = requiereVencimiento(tipo);

    if (contenido.isEmpty || contenido.length > tamanoMaximo) {
      throw ArgumentError('El archivo debe pesar entre 1 byte y 5 MB.');
    }

    if (!imagenCompatible(contenido)) {
      throw ArgumentError('Selecciona una imagen JPG o PNG.');
    }

    if (necesitaFecha) {
      if (fechaVencimiento == null || !fechaValida(fechaVencimiento)) {
        throw ArgumentError(
          'Debes seleccionar una fecha de vencimiento valida.',
        );
      }
    } else if (fechaVencimiento != null) {
      throw ArgumentError('Este documento no requiere vencimiento.');
    }

    final continuidad = await ContinuidadSesion.iniciar();
    try {
      if (continuidad.uid != usuario.uid) {
        throw StateError('La sesion ha cambiado.');
      }
      continuidad.verificar();

      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'subirDocumentoMensajero',
        options: HttpsCallableOptions(timeout: const Duration(seconds: 90)),
      );

      final respuesta = await funcion.call({
        'tipo': tipo,
        'contenidoBase64': base64Encode(contenido),
        'fechaVencimiento': fechaVencimiento,
      });

      continuidad.verificar();

      if (FirebaseConexiones.auth.currentUser?.uid != uid) {
        throw StateError('La sesion ha cambiado.');
      }

      final datos = respuesta.data;

      if (datos is! Map) {
        throw StateError('Respuesta documental no valida.');
      }

      final version = datos['versionId'];
      final tamano = datos['tamano'];

      if (datos['correcto'] != true ||
          datos['mensajeroId'] != uid ||
          datos['tipo'] != tipo ||
          datos['formato'] != 'image/jpeg' ||
          datos['estado'] != 'pendiente' ||
          datos['estadoAlmacenamiento'] != 'almacenado' ||
          datos['requiereVencimiento'] != necesitaFecha ||
          datos['fechaVencimiento'] != fechaVencimiento ||
          version is! String ||
          !RegExp(
            r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
          ).hasMatch(version) ||
          tamano is! int ||
          tamano <= 0 ||
          tamano > tamanoMaximo) {
        throw StateError('No fue posible confirmar el registro documental.');
      }

      continuidad.verificar();
      return {
        'correcto': true,
        'tipo': tipo,
        'versionId': version,
        'formato': 'image/jpeg',
        'tamano': tamano,
        'fechaVencimiento': fechaVencimiento,
        'requiereVencimiento': necesitaFecha,
        'estado': 'pendiente',
        'estadoAlmacenamiento': 'almacenado',
      };
    } finally {
      await continuidad.cerrar();
    }
  }

  static Future<Map<String, Map<String, dynamic>>> consultarDocumentos({
    String? mensajeroId,
  }) async {
    FirebaseConexiones.verificarEntornoDocumental();

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous) {
      throw StateError('Debes iniciar sesion.');
    }

    final uid = usuario.uid;

    const adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

    final esAdmin = uid == adminUid;

    if (esAdmin) {
      if (mensajeroId == null ||
          mensajeroId == adminUid ||
          !RegExp(r'^[a-zA-Z0-9_-]{1,128}$').hasMatch(mensajeroId)) {
        throw ArgumentError('Mensajero no valido.');
      }
    } else if (mensajeroId != null && mensajeroId != uid) {
      throw StateError('Consulta documental no autorizada.');
    }

    final propietario = mensajeroId ?? uid;

    final continuidad = await ContinuidadSesion.iniciar();
    try {
      if (continuidad.uid != usuario.uid) {
        throw StateError('La sesion ha cambiado.');
      }
      continuidad.verificar();

      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'consultarDocumentosMensajero',
        options: HttpsCallableOptions(timeout: const Duration(seconds: 40)),
      );

      final respuesta = await funcion.call(<String, dynamic>{
        if (esAdmin) 'mensajeroId': propietario,
      });

      continuidad.verificar();

      final usuarioActual = FirebaseConexiones.auth.currentUser;

      if (usuarioActual == null ||
          usuarioActual.isAnonymous ||
          usuarioActual.uid != uid) {
        throw StateError('La sesion ha cambiado.');
      }

      final datos = respuesta.data;

      if (datos is! Map ||
          datos['correcto'] != true ||
          datos['mensajeroId'] != propietario ||
          datos['totalTipos'] != tiposDocumentos.length ||
          datos['documentos'] is! List) {
        throw StateError('Respuesta documental no valida.');
      }

      final lista = datos['documentos'] as List;

      if (lista.length != tiposDocumentos.length) {
        throw StateError('Respuesta documental incompleta.');
      }

      final resultado = <String, Map<String, dynamic>>{};
      final tiposRecibidos = <String>{};

      final patronVersion = RegExp(
        r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
      );

      for (final documento in lista) {
        if (documento is! Map) {
          throw StateError('Documento no valido.');
        }

        final tipo = documento['tipo'];
        final existe = documento['existe'];

        if (tipo is! String ||
            !tiposDocumentos.containsKey(tipo) ||
            !tiposRecibidos.add(tipo) ||
            existe is! bool ||
            documento['requiereVencimiento'] != requiereVencimiento(tipo)) {
          throw StateError('Tipo documental no valido.');
        }

        if (!existe) {
          if (!documento.containsKey('motivoRechazo') ||
              documento['motivoRechazo'] != null ||
              documento['estado'] != 'sin_documento' ||
              documento['versionId'] != null ||
              documento['fechaVencimiento'] != null ||
              documento['estadoAlmacenamiento'] != null ||
              documento['formato'] != null ||
              documento['tamano'] != null ||
              documento['estadoVencimiento'] != 'sin_documento' ||
              documento['diasRestantes'] != null ||
              documento['vigente'] != false ||
              documento['fechaAlmacenamiento'] != null) {
            throw StateError('Estado documental inconsistente.');
          }

          continue;
        }

        final version = documento['versionId'];
        final estado = documento['estado'];
        final motivoRechazo = documento['motivoRechazo'];

        if (!documento.containsKey('motivoRechazo')) {
          throw StateError('Motivo documental no recibido.');
        }

        if (estado == 'rechazado') {
          if (motivoRechazo is! String ||
              motivoRechazo.length < 5 ||
              motivoRechazo.length > 300 ||
              motivoRechazo != motivoRechazo.trim() ||
              RegExp(r'[\x00-\x1F\x7F-\x9F]').hasMatch(motivoRechazo)) {
            throw StateError('Motivo de rechazo no valido.');
          }
        } else if (motivoRechazo != null) {
          throw StateError('Motivo documental inconsistente.');
        }

        final formato = documento['formato'];
        final tamano = documento['tamano'];
        final vencimiento = documento['fechaVencimiento'];
        final dias = documento['diasRestantes'];
        final vigencia = documento['estadoVencimiento'];
        final vigente = documento['vigente'];
        final almacenado = documento['fechaAlmacenamiento'];

        if (version is! String ||
            !patronVersion.hasMatch(version) ||
            !const ['pendiente', 'aprobado', 'rechazado'].contains(estado) ||
            documento['estadoAlmacenamiento'] != 'almacenado' ||
            !const [
              'image/jpeg',
              'image/png',
              'application/pdf',
            ].contains(formato) ||
            (tipo == 'foto_perfil' && formato == 'application/pdf') ||
            tamano is! int ||
            tamano <= 0 ||
            tamano > tamanoMaximo ||
            vigencia is! String ||
            vigente is! bool ||
            almacenado is! String ||
            DateTime.tryParse(almacenado) == null) {
          throw StateError('Registro documental no valido.');
        }

        if (requiereVencimiento(tipo)) {
          if (vencimiento is! String ||
              !fechaValida(vencimiento) ||
              dias is! int) {
            throw StateError('Vencimiento documental no valido.');
          }
        } else {
          if (vencimiento != null ||
              dias != null ||
              vigencia != 'sin_vencimiento') {
            throw StateError('Vencimiento documental inesperado.');
          }
        }

        resultado[tipo] = {
          'tipo': tipo,
          'existe': true,
          'versionId': version,
          'estado': estado,
          'motivoRechazo': motivoRechazo,
          'estadoAlmacenamiento': 'almacenado',
          'formato': formato,
          'tamano': tamano,
          'requiereVencimiento': requiereVencimiento(tipo),
          'fechaVencimiento': vencimiento,
          'estadoVencimiento': vigencia,
          'diasRestantes': dias,
          'vigente': vigente,
          'fechaAlmacenamiento': almacenado,
        };
      }

      if (tiposRecibidos.length != tiposDocumentos.length ||
          datos['totalEnviados'] != resultado.length) {
        throw StateError('Resumen documental inconsistente.');
      }

      continuidad.verificar();
      return resultado;
    } finally {
      await continuidad.cerrar();
    }
  }

  static Future<Map<String, dynamic>> revisarDocumento({
    required String mensajeroId,
    required String tipo,
    required String versionId,
    required String decision,
    String? motivoRechazo,
  }) async {
    const adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

    FirebaseConexiones.verificarEntornoDocumental();

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous || usuario.uid != adminUid) {
      throw StateError('Acceso administrativo requerido.');
    }

    if (mensajeroId == adminUid ||
        !RegExp(r'^[a-zA-Z0-9_-]{1,128}$').hasMatch(mensajeroId) ||
        !tiposDocumentos.containsKey(tipo) ||
        !RegExp(
          r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
        ).hasMatch(versionId)) {
      throw ArgumentError('Identificadores documentales no validos.');
    }

    if (!const ['aprobar', 'rechazar'].contains(decision)) {
      throw ArgumentError('Decision documental no valida.');
    }

    String? motivoNormalizado;

    if (decision == 'aprobar') {
      if (motivoRechazo != null) {
        throw ArgumentError(
          'Una aprobacion no debe incluir motivo de rechazo.',
        );
      }
    } else {
      if (motivoRechazo == null ||
          motivoRechazo.length > 300 ||
          RegExp(r'[\x00-\x1F\x7F-\x9F]').hasMatch(motivoRechazo)) {
        throw ArgumentError('Motivo de rechazo no valido.');
      }

      motivoNormalizado = motivoRechazo.trim();

      if (motivoNormalizado.length < 5 || motivoNormalizado.length > 300) {
        throw ArgumentError(
          'El motivo debe contener entre 5 y 300 caracteres.',
        );
      }
    }

    final continuidad = await ContinuidadSesion.iniciar();
    try {
      if (continuidad.uid != usuario.uid) {
        throw StateError('La sesion ha cambiado.');
      }
      continuidad.verificar();

      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'revisarDocumentoMensajero',
        options: HttpsCallableOptions(timeout: const Duration(seconds: 55)),
      );

      final respuesta = await funcion.call(<String, dynamic>{
        'mensajeroId': mensajeroId,
        'tipo': tipo,
        'versionId': versionId,
        'decision': decision,
        'motivoRechazo': motivoNormalizado,
      });

      continuidad.verificar();

      final usuarioActual = FirebaseConexiones.auth.currentUser;

      if (usuarioActual == null ||
          usuarioActual.isAnonymous ||
          usuarioActual.uid != adminUid) {
        throw StateError('La sesion administrativa ha cambiado.');
      }

      final datos = respuesta.data;

      const camposPermitidos = {
        'correcto',
        'mensajeroId',
        'tipo',
        'versionId',
        'estado',
        'motivoRechazo',
      };

      final estadoEsperado = decision == 'aprobar' ? 'aprobado' : 'rechazado';

      if (datos is! Map ||
          datos.length != camposPermitidos.length ||
          !camposPermitidos.every(datos.containsKey) ||
          datos['correcto'] != true ||
          datos['mensajeroId'] != mensajeroId ||
          datos['tipo'] != tipo ||
          datos['versionId'] != versionId ||
          datos['estado'] != estadoEsperado ||
          datos['motivoRechazo'] != motivoNormalizado) {
        throw StateError('No fue posible confirmar la revision documental.');
      }

      continuidad.verificar();
      return <String, dynamic>{
        'correcto': true,
        'mensajeroId': mensajeroId,
        'tipo': tipo,
        'versionId': versionId,
        'estado': estadoEsperado,
        'motivoRechazo': motivoNormalizado,
      };
    } finally {
      await continuidad.cerrar();
    }
  }

  static String mensajeErrorRevision(Object error) {
    if (error is FirebaseFunctionsException) {
      return switch (error.code) {
        'resource-exhausted' =>
          'Has alcanzado el limite de revisiones. Intenta mas tarde.',
        'unauthenticated' => 'Debes iniciar sesion nuevamente.',
        'permission-denied' =>
          'No tienes autorizacion para revisar documentos.',
        'invalid-argument' => 'La solicitud de revision no es valida.',
        'not-found' =>
          'El documento ya no esta disponible. Actualiza la informacion.',
        'failed-precondition' =>
          'El documento no admite esta revision. Actualiza la informacion.',
        'data-loss' => 'No fue posible verificar la integridad del documento.',
        _ =>
          'No fue posible confirmar la revision. '
              'Actualiza los documentos antes de repetir la operacion.',
      };
    }

    return 'No fue posible confirmar la revision. '
        'Actualiza los documentos antes de repetir la operacion.';
  }

  static Future<Uint8List> obtenerDocumentoPrivado({
    required String mensajeroId,
    required String tipo,
    required String versionId,
  }) async {
    const adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

    FirebaseConexiones.verificarEntornoDocumental();

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous || usuario.uid != adminUid) {
      throw StateError('Acceso administrativo requerido.');
    }

    if (mensajeroId == adminUid ||
        !RegExp(r'^[a-zA-Z0-9_-]{1,128}$').hasMatch(mensajeroId) ||
        !tiposDocumentos.containsKey(tipo) ||
        !RegExp(
          r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
        ).hasMatch(versionId)) {
      throw ArgumentError('Identificadores documentales no validos.');
    }

    final continuidad = await ContinuidadSesion.iniciar();
    try {
      if (continuidad.uid != usuario.uid) {
        throw StateError('La sesion ha cambiado.');
      }
      continuidad.verificar();

      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'obtenerDocumentoMensajero',
        options: HttpsCallableOptions(timeout: const Duration(seconds: 55)),
      );

      final respuesta = await funcion.call({
        'mensajeroId': mensajeroId,
        'tipo': tipo,
        'versionId': versionId,
      });

      continuidad.verificar();

      final usuarioActual = FirebaseConexiones.auth.currentUser;

      if (usuarioActual == null ||
          usuarioActual.isAnonymous ||
          usuarioActual.uid != adminUid) {
        throw StateError('La sesion administrativa ha cambiado.');
      }

      final datos = respuesta.data;

      if (datos is! Map) {
        throw StateError('Respuesta documental no valida.');
      }

      const camposPermitidos = {
        'correcto',
        'mensajeroId',
        'tipo',
        'versionId',
        'formato',
        'tamano',
        'estado',
        'fechaVencimiento',
        'contenidoBase64',
      };

      if (datos.length != camposPermitidos.length ||
          !camposPermitidos.every(datos.containsKey)) {
        throw StateError('Respuesta documental inesperada.');
      }

      final formato = datos['formato'];
      final tamano = datos['tamano'];
      final contenido = datos['contenidoBase64'];
      final estado = datos['estado'];
      final vencimiento = datos['fechaVencimiento'];

      if (datos['correcto'] != true ||
          datos['mensajeroId'] != mensajeroId ||
          datos['tipo'] != tipo ||
          datos['versionId'] != versionId ||
          !const ['image/jpeg', 'image/png'].contains(formato) ||
          !const ['pendiente', 'aprobado', 'rechazado'].contains(estado) ||
          tamano is! int ||
          tamano <= 0 ||
          tamano > tamanoMaximo ||
          contenido is! String ||
          contenido.isEmpty ||
          contenido.length != ((tamano + 2) ~/ 3) * 4) {
        throw StateError('Contenido documental no valido.');
      }

      if (requiereVencimiento(tipo)) {
        if (vencimiento is! String || !fechaValida(vencimiento)) {
          throw StateError('Vencimiento documental no valido.');
        }
      } else if (vencimiento != null) {
        throw StateError('Vencimiento documental inesperado.');
      }

      final bytes = base64Decode(contenido);

      try {
        if (bytes.length != tamano ||
            base64Encode(bytes) != contenido ||
            !imagenCompatible(bytes)) {
          throw StateError('Imagen documental inconsistente.');
        }

        final esJpeg =
            bytes.length >= 3 &&
            bytes[0] == 0xFF &&
            bytes[1] == 0xD8 &&
            bytes[2] == 0xFF;

        if ((formato == 'image/jpeg' && !esJpeg) ||
            (formato == 'image/png' && esJpeg)) {
          throw StateError('Formato documental inconsistente.');
        }

        continuidad.verificar();
        return bytes;
      } catch (_) {
        bytes.fillRange(0, bytes.length, 0);
        rethrow;
      }
    } finally {
      await continuidad.cerrar();
    }
  }

  static Future<Uint8List?> obtenerFotoPerfilMensajero() async {
    const adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

    FirebaseConexiones.verificarEntornoDocumental();

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous || usuario.uid == adminUid) {
      throw StateError('Acceso reservado al mensajero.');
    }

    final uid = usuario.uid;

    final continuidad = await ContinuidadSesion.iniciar();
    try {
      if (continuidad.uid != usuario.uid) {
        throw StateError('La sesion ha cambiado.');
      }
      continuidad.verificar();

      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'obtenerFotoPerfilMensajero',
        options: HttpsCallableOptions(timeout: const Duration(seconds: 55)),
      );

      final respuesta = await funcion.call(<String, dynamic>{});

      continuidad.verificar();

      final usuarioActual = FirebaseConexiones.auth.currentUser;

      if (usuarioActual == null ||
          usuarioActual.isAnonymous ||
          usuarioActual.uid != uid) {
        throw StateError('La sesion ha cambiado.');
      }

      final datos = respuesta.data;

      if (datos is! Map ||
          datos['correcto'] != true ||
          datos['tipo'] != 'foto_perfil' ||
          datos['existe'] is! bool) {
        throw StateError('Respuesta fotografica no valida.');
      }

      if (datos['existe'] == false) {
        const camposSinFoto = {'correcto', 'existe', 'tipo'};

        if (datos.length != camposSinFoto.length ||
            !camposSinFoto.every(datos.containsKey)) {
          throw StateError('Respuesta fotografica inesperada.');
        }

        continuidad.verificar();
        return null;
      }

      const camposPermitidos = {
        'correcto',
        'existe',
        'tipo',
        'mensajeroId',
        'versionId',
        'formato',
        'tamano',
        'estado',
        'contenidoBase64',
      };

      if (datos.length != camposPermitidos.length ||
          !camposPermitidos.every(datos.containsKey)) {
        throw StateError('Respuesta fotografica incompleta.');
      }

      final version = datos['versionId'];
      final formato = datos['formato'];
      final tamano = datos['tamano'];
      final estado = datos['estado'];
      final contenido = datos['contenidoBase64'];

      final patronVersion = RegExp(
        r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
      );

      if (datos['mensajeroId'] != uid ||
          version is! String ||
          !patronVersion.hasMatch(version) ||
          !const ['image/jpeg', 'image/png'].contains(formato) ||
          !const ['pendiente', 'aprobado', 'rechazado'].contains(estado) ||
          tamano is! int ||
          tamano <= 0 ||
          tamano > tamanoMaximo ||
          contenido is! String ||
          contenido.isEmpty ||
          contenido.length != ((tamano + 2) ~/ 3) * 4) {
        throw StateError('Registro fotografico no valido.');
      }

      final bytes = base64Decode(contenido);

      try {
        if (bytes.length != tamano ||
            base64Encode(bytes) != contenido ||
            !imagenCompatible(bytes)) {
          throw StateError('Contenido fotografico inconsistente.');
        }

        final esJpeg =
            bytes.length >= 3 &&
            bytes[0] == 0xFF &&
            bytes[1] == 0xD8 &&
            bytes[2] == 0xFF;

        if ((formato == 'image/jpeg' && !esJpeg) ||
            (formato == 'image/png' && esJpeg)) {
          throw StateError('Formato fotografico inconsistente.');
        }

        final sesionFinal = FirebaseConexiones.auth.currentUser;

        if (sesionFinal == null ||
            sesionFinal.isAnonymous ||
            sesionFinal.uid != uid) {
          throw StateError('La sesion ha cambiado.');
        }

        continuidad.verificar();
        return bytes;
      } catch (_) {
        bytes.fillRange(0, bytes.length, 0);
        rethrow;
      }
    } finally {
      await continuidad.cerrar();
    }
  }
}
