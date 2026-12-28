import 'dart:convert';
import 'dart:io';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/foundation.dart';
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';

import 'firebase_conexiones.dart';

class CapturaEvidenciaServicio {
  static const int maxBytes = 5 * 1024 * 1024;

  final ImagePicker _camara = ImagePicker();

  void _verificarEntorno() {
    if (!FirebaseConexiones.entornoDocumentalLocal) {
      throw StateError('Captura habilitada exclusivamente en DEMO.');
    }

    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) {
      throw StateError('Captura disponible en Android.');
    }
  }

  static bool _operacionActiva = false;

  String _uidActual() {
    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous) {
      throw StateError('Sesion de mensajero no disponible.');
    }

    return usuario.uid;
  }

  void _verificarIdentidad(String uid) {
    _verificarEntorno();

    if (_uidActual() != uid) {
      throw StateError('La sesion del mensajero cambio.');
    }
  }

  void _validarReferencia(String servicioId, String tipo) {
    if (!RegExp(r'^[A-Za-z0-9]{20}$').hasMatch(servicioId)) {
      throw ArgumentError('Identificador de servicio invalido.');
    }

    if (tipo != 'recogida' && tipo != 'entrega' &&
        !RegExp(r'^entrega_(?:[1-9]|10)$').hasMatch(tipo)) {
      throw ArgumentError('Tipo de evidencia invalido.');
    }
  }

  Future<Directory> _directorioPrivado() async {
    _verificarEntorno();

    final base = await getApplicationSupportDirectory();

    final directorio = Directory('${base.path}/studio70_evidencias_demo_v1');

    await directorio.create(recursive: true);

    return directorio;
  }

  String _clavePrivada(String uid, String servicioId, String tipo) {
    return base64Url
        .encode(utf8.encode('$uid:$servicioId:$tipo'))
        .replaceAll('=', '');
  }

  Future<File> _archivoPendiente(
    String uid,
    String servicioId,
    String tipo,
  ) async {
    _validarReferencia(servicioId, tipo);

    final directorio = await _directorioPrivado();

    final clave = _clavePrivada(uid, servicioId, tipo);

    return File('${directorio.path}/$clave.bin');
  }

  Future<void> _guardarPendiente(File archivo, Uint8List bytes) async {
    if (bytes.isEmpty || bytes.length > maxBytes) {
      throw StateError('Fotografia pendiente invalida.');
    }

    final temporal = File('${archivo.path}.tmp');

    await temporal.writeAsBytes(bytes, flush: true);

    await temporal.rename(archivo.path);
  }

  Future<Uint8List?> _leerPendiente(File archivo) async {
    if (!await archivo.exists()) return null;

    final longitud = await archivo.length();

    if (longitud <= 0 || longitud > maxBytes) {
      throw StateError('Fotografia pendiente danada.');
    }

    return archivo.readAsBytes();
  }

  Future<void> _eliminarPendiente(File archivo) async {
    if (await archivo.exists()) {
      await archivo.delete();
    }

    final temporal = File('${archivo.path}.tmp');

    if (await temporal.exists()) {
      await temporal.delete();
    }
  }

  Future<File> _archivoCapturaActiva() async {
    final directorio = await _directorioPrivado();

    return File('${directorio.path}/captura_activa.json');
  }

  Future<void> _registrarCaptura(
    String uid,
    String servicioId,
    String tipo,
  ) async {
    _verificarIdentidad(uid);
    _validarReferencia(servicioId, tipo);

    final archivo = await _archivoCapturaActiva();

    if (await archivo.exists()) {
      throw StateError('Existe una captura pendiente de recuperar.');
    }

    final temporal = File('${archivo.path}.tmp');

    await temporal.writeAsString(
      jsonEncode({
        'version': 1,
        'uid': uid,
        'servicioId': servicioId,
        'tipo': tipo,
      }),
      flush: true,
    );

    _verificarIdentidad(uid);

    await temporal.rename(archivo.path);
  }

  Future<void> _limpiarRegistroCaptura() async {
    final archivo = await _archivoCapturaActiva();

    if (await archivo.exists()) {
      await archivo.delete();
    }

    final temporal = File('${archivo.path}.tmp');

    if (await temporal.exists()) {
      await temporal.delete();
    }
  }

  Future<void> _recuperarCaptura(String uid) async {
    _verificarIdentidad(uid);

    final archivo = await _archivoCapturaActiva();

    if (!await archivo.exists()) {
      // Nunca asociar un resultado sin registro a un nuevo servicio.
      await _camara.retrieveLostData();
      _verificarIdentidad(uid);

      final temporalRegistro = File('${archivo.path}.tmp');

      if (await temporalRegistro.exists()) {
        _verificarIdentidad(uid);
        await temporalRegistro.delete();
      }

      _verificarIdentidad(uid);
      return;
    }

    final longitud = await archivo.length();

    if (longitud <= 0 || longitud > 4096) {
      throw StateError('Registro de captura invalido.');
    }

    final registro = jsonDecode(await archivo.readAsString());

    if (registro is! Map ||
        registro['version'] != 1 ||
        registro['uid'] is! String ||
        registro['servicioId'] is! String ||
        registro['tipo'] is! String) {
      throw StateError('Registro de captura no reconocido.');
    }

    final propietario = registro['uid'] as String;
    final servicioId = registro['servicioId'] as String;
    final tipo = registro['tipo'] as String;

    if (propietario.isEmpty || propietario.length > 128) {
      throw StateError('Propietario de captura invalido.');
    }

    _validarReferencia(servicioId, tipo);
    _verificarIdentidad(uid);

    // Conservar siempre la identidad original de la captura.
    final destino = await _archivoPendiente(propietario, servicioId, tipo);

    _verificarIdentidad(uid);

    final temporal = File('${destino.path}.tmp');

    if (await destino.exists()) {
      await _leerPendiente(destino);

      // Consumir cualquier resultado residual antes de otra captura.
      await _camara.retrieveLostData();

      _verificarIdentidad(uid);
      await _limpiarRegistroCaptura();
      return;
    }

    if (await temporal.exists()) {
      // El registro activo precede a la carga al servidor.
      // Un temporal incompleto nunca se convierte en evidencia.
      _verificarIdentidad(uid);
      await temporal.delete();
      _verificarIdentidad(uid);
    }

    final resultado = await _camara.retrieveLostData();

    _verificarIdentidad(uid);

    if (resultado.exception != null) {
      await _limpiarRegistroCaptura();

      throw StateError(
        'Android no pudo recuperar la fotografia. Intenta nuevamente.',
      );
    }

    if (resultado.isEmpty) {
      await _limpiarRegistroCaptura();
      return;
    }

    final archivos = resultado.files;

    if (archivos == null || archivos.length != 1) {
      await _limpiarRegistroCaptura();

      throw StateError('Captura recuperada no valida.');
    }

    final foto = archivos.single;
    final longitudFoto = await foto.length();

    if (longitudFoto <= 0 || longitudFoto > maxBytes) {
      await _limpiarRegistroCaptura();

      throw StateError('Fotografia recuperada invalida.');
    }

    final bytes = await foto.readAsBytes();

    _verificarIdentidad(uid);

    // Solo almacenamiento privado bajo el propietario original.
    // No se realiza ninguna llamada de carga al servidor.
    await _guardarPendiente(destino, bytes);

    _verificarIdentidad(uid);

    await _limpiarRegistroCaptura();
  }

  Future<void> recuperarAlIniciar() async {
    if (!FirebaseConexiones.entornoDocumentalLocal ||
        kIsWeb ||
        defaultTargetPlatform != TargetPlatform.android) {
      return;
    }

    if (_operacionActiva) return;

    _operacionActiva = true;

    try {
      await _recuperarCaptura(_uidActual());
    } finally {
      _operacionActiva = false;
    }
  }

  Future<bool> existe({
    required String servicioId,
    required String tipo,
  }) async {
    _verificarEntorno();

    final respuesta = await FirebaseConexiones.funciones
        .httpsCallable(
          'consultarEvidenciaServicio',
          options: HttpsCallableOptions(timeout: const Duration(seconds: 90)),
        )
        .call({'servicioId': servicioId, 'tipo': tipo});

    final datos = respuesta.data;

    if (datos is! Map ||
        datos['exitoso'] != true ||
        datos['servicioId'] != servicioId ||
        datos['tipo'] != tipo ||
        datos['disponible'] is! bool) {
      throw StateError('Respuesta fotografica no valida.');
    }

    return datos['disponible'] == true;
  }

  Future<bool> asegurarEvidencia({
    required String servicioId,
    required String tipo,
  }) async {
    _verificarEntorno();
    _validarReferencia(servicioId, tipo);

    if (_operacionActiva) {
      throw StateError('Hay una captura fotografica en curso.');
    }

    _operacionActiva = true;

    try {
      final uid = _uidActual();

      await _recuperarCaptura(uid);

      _verificarIdentidad(uid);

      final archivo = await _archivoPendiente(uid, servicioId, tipo);

      _verificarIdentidad(uid);

      final almacenada = await existe(servicioId: servicioId, tipo: tipo);

      _verificarIdentidad(uid);

      if (almacenada) {
        await _eliminarPendiente(archivo);
        _verificarIdentidad(uid);
        return true;
      }

      var bytes = await _leerPendiente(archivo);

      _verificarIdentidad(uid);

      if (bytes == null) {
        await _registrarCaptura(uid, servicioId, tipo);

        _verificarIdentidad(uid);

        bytes = await capturar();

        _verificarIdentidad(uid);

        if (bytes == null) {
          await _limpiarRegistroCaptura();
          return false;
        }

        await _guardarPendiente(archivo, bytes);

        _verificarIdentidad(uid);

        await _limpiarRegistroCaptura();
      }

      _verificarIdentidad(uid);

      await almacenar(servicioId: servicioId, tipo: tipo, bytes: bytes);

      _verificarIdentidad(uid);

      await _eliminarPendiente(archivo);

      _verificarIdentidad(uid);

      return true;
    } finally {
      _operacionActiva = false;
    }
  }

  Future<Uint8List?> capturar() async {
    _verificarEntorno();

    final foto = await _camara.pickImage(
      source: ImageSource.camera,
      preferredCameraDevice: CameraDevice.rear,
      maxWidth: 1600,
      maxHeight: 1600,
      imageQuality: 85,
    );

    if (foto == null) return null;

    final bytes = await foto.readAsBytes();

    if (bytes.isEmpty || bytes.length > maxBytes) {
      throw StateError('La fotografia tiene un tamano no permitido.');
    }

    return bytes;
  }

  Future<void> almacenar({
    required String servicioId,
    required String tipo,
    required Uint8List bytes,
  }) async {
    _verificarEntorno();

    if (!RegExp(r'^[A-Za-z0-9]{20}$').hasMatch(servicioId)) {
      throw ArgumentError('Identificador de servicio invalido.');
    }

    if (tipo != 'recogida' && tipo != 'entrega' &&
        !RegExp(r'^entrega_(?:[1-9]|10)$').hasMatch(tipo)) {
      throw ArgumentError('Tipo de evidencia invalido.');
    }

    if (bytes.isEmpty || bytes.length > maxBytes) {
      throw ArgumentError('Fotografia invalida.');
    }

    final funcion = FirebaseConexiones.funciones.httpsCallable(
      'subirEvidenciaServicio',
      options: HttpsCallableOptions(timeout: const Duration(seconds: 90)),
    );

    final respuesta = await funcion.call({
      'servicioId': servicioId,
      'tipo': tipo,
      'contenidoBase64': base64Encode(bytes),
    });

    final datos = respuesta.data;

    if (datos is! Map ||
        datos['exitoso'] != true ||
        datos['estado'] != 'almacenada' ||
        datos['servicioId'] != servicioId ||
        datos['tipo'] != tipo) {
      throw StateError('No se confirmo el almacenamiento de la evidencia.');
    }
  }
}
