import 'firebase_conexiones.dart';
import 'notificaciones_fcm.dart';

import 'dart:math';

import 'package:flutter/foundation.dart';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:shared_preferences/shared_preferences.dart';

class DispositivoMensajero {
  DispositivoMensajero._();

  static final DispositivoMensajero instancia = DispositivoMensajero._();

  static const bool _usarEmuladores = bool.fromEnvironment(
    'USE_EMULATORS',
    defaultValue: false,
  );

  static const String _claveToken = 'studio70_token_prueba_v1';

  String? _token;
  String? _propietario;
  bool _vinculacionConfirmada = false;

  bool _procesando = false;

  final SharedPreferencesAsync _preferencias = SharedPreferencesAsync();

  bool get compatible =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  final FirebaseFunctions _funciones = FirebaseConexiones.funciones;

  String _generarTokenPrueba() {
    final random = Random.secure();

    final identificador = List.generate(
      32,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();

    return 'STUDIO70_ANDROID_PRUEBA_$identificador';
  }

  static const String _claveFid = 'studio70_fid_prueba_v1';

  static const String _claveFidProduccion = 'studio70_fid_produccion_v1';

  bool get _produccion => NotificacionesFcm.instancia.modoProduccion;

  String _claveUsuario(String uid) {
    if (_produccion) {
      return '${_claveFidProduccion}_$uid';
    }

    final clave = NotificacionesFcm.instancia.habilitado
        ? _claveFid
        : _claveToken;

    return '${clave}_$uid';
  }

  String? _fidPendiente;
  String? _uidPendiente;

  bool get procesando => _procesando;

  void guardarIdentificadorPendiente(String fid) {
    if (!NotificacionesFcm.instancia.habilitado) return;

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous) return;

    if (fid.length != 22 ||
        !RegExp(r'^[cdef][A-Za-z0-9_-]{21}$').hasMatch(fid)) {
      return;
    }

    _fidPendiente = fid;
    _uidPendiente = usuario.uid;

    debugPrint('STUDIO 70: Evento FCM pendiente guardado');
  }

  void recuperarIdentificadorPendiente(String fid) {
    if (_fidPendiente != null) return;

    guardarIdentificadorPendiente(fid);
  }

  void limpiarIdentificadorPendiente() {
    _fidPendiente = null;
    _uidPendiente = null;
  }

  String? tomarIdentificadorPendiente() {
    if (_procesando) return null;

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null ||
        usuario.isAnonymous ||
        usuario.uid != _uidPendiente) {
      limpiarIdentificadorPendiente();
      return null;
    }

    final fid = _fidPendiente;

    limpiarIdentificadorPendiente();

    return fid;
  }

  bool identificadorVinculado(String fid) {
    final usuario = FirebaseConexiones.auth.currentUser;

    return usuario != null &&
        !usuario.isAnonymous &&
        _vinculacionConfirmada &&
        _propietario == usuario.uid &&
        _token == fid;
  }

  Future<bool> registrar({String? fidRecibido}) async {
    if (!compatible || (!_usarEmuladores && !_produccion)) return false;

    if (_procesando) return false;

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous) return false;

    _procesando = true;
    _vinculacionConfirmada = false;

    _token = null;
    _propietario = null;

    try {
      final clave = _claveUsuario(usuario.uid);

      final tokenAnterior = await _preferencias.getString(clave);
      String? token;

      if (NotificacionesFcm.instancia.habilitado) {
        token =
            fidRecibido ??
            await NotificacionesFcm.instancia.obtenerIdentificadorPrueba();

        if (token == null ||
            token.length != 22 ||
            !RegExp(r'^[cdef][A-Za-z0-9_-]{21}$').hasMatch(token)) {
          debugPrint('STUDIO 70: FID automatico no disponible');
          return false;
        }

        debugPrint('STUDIO 70: FID obtenido automaticamente');
      } else {
        if (fidRecibido != null) return false;

        token = tokenAnterior;

        if (token == null || token.isEmpty) {
          token = _generarTokenPrueba();
        }
      }

      if (FirebaseConexiones.auth.currentUser?.uid != usuario.uid) {
        return false;
      }

      if (tokenAnterior != null &&
          tokenAnterior.isNotEmpty &&
          tokenAnterior != token) {
        final eliminacion = await _funciones
            .httpsCallable('eliminarDispositivoMensajero')
            .call({'token': tokenAnterior});

        if (eliminacion.data['exitoso'] != true) return false;

        debugPrint('STUDIO 70: Identificador anterior desvinculado');
      }

      if (FirebaseConexiones.auth.currentUser?.uid != usuario.uid) {
        return false;
      }

      await _preferencias.setString(clave, token);

      if (FirebaseConexiones.auth.currentUser?.uid != usuario.uid) {
        return false;
      }

      final resultado = await _funciones
          .httpsCallable('registrarDispositivoMensajero')
          .call({'token': token});

      if (resultado.data['exitoso'] != true) return false;

      if (FirebaseConexiones.auth.currentUser?.uid != usuario.uid) {
        debugPrint('STUDIO 70: La sesion cambio durante el registro');
        return false;
      }

      if (NotificacionesFcm.instancia.modoPruebas) {
        final claveSimulada = '${_claveToken}_${usuario.uid}';
        final tokenSimulado = await _preferencias.getString(claveSimulada);

        if (tokenSimulado != null && tokenSimulado.isNotEmpty) {
          if (FirebaseConexiones.auth.currentUser?.uid != usuario.uid) {
            return false;
          }

          final limpieza = await _funciones
              .httpsCallable('eliminarDispositivoMensajero')
              .call({'token': tokenSimulado});

          if (limpieza.data['exitoso'] != true) return false;

          await _preferencias.remove(claveSimulada);

          debugPrint('STUDIO 70: Identificador simulado anterior eliminado');
        }
      }

      if (FirebaseConexiones.auth.currentUser?.uid != usuario.uid) {
        return false;
      }

      _token = token;
      _propietario = usuario.uid;
      _vinculacionConfirmada = true;

      if (NotificacionesFcm.instancia.habilitado) {
        debugPrint('STUDIO 70: Dispositivo FCM vinculado correctamente');
      } else {
        debugPrint('STUDIO 70: Dispositivo simulado vinculado correctamente');
      }

      return true;
    } on FirebaseFunctionsException catch (error) {
      debugPrint('STUDIO 70: Registro FCM rechazado. Codigo: ${error.code}');
      return false;
    } catch (error) {
      debugPrint(
        'STUDIO 70: Error al registrar dispositivo. '
        'Tipo: ${error.runtimeType}',
      );

      return false;
    } finally {
      _procesando = false;
    }
  }

  Future<bool> desvincular() async {
    if (!compatible || (!_usarEmuladores && !_produccion)) return true;

    if (_procesando) return false;

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous) return false;

    _procesando = true;
    _vinculacionConfirmada = false;

    try {
      final claves = _produccion
          ? ['${_claveFidProduccion}_${usuario.uid}']
          : ['${_claveFid}_${usuario.uid}', '${_claveToken}_${usuario.uid}'];

      final identificadores = <String>{};

      if (_propietario == usuario.uid && _token != null) {
        identificadores.add(_token!);
      }

      for (final clave in claves) {
        final identificador = await _preferencias.getString(clave);

        if (identificador != null && identificador.isNotEmpty) {
          identificadores.add(identificador);
        }
      }

      for (final identificador in identificadores) {
        if (FirebaseConexiones.auth.currentUser?.uid != usuario.uid) {
          return false;
        }

        final resultado = await _funciones
            .httpsCallable('eliminarDispositivoMensajero')
            .call({'token': identificador});

        if (resultado.data['exitoso'] != true) return false;
      }

      if (FirebaseConexiones.auth.currentUser?.uid != usuario.uid) {
        return false;
      }

      for (final clave in claves) {
        await _preferencias.remove(clave);
      }

      _token = null;
      _propietario = null;

      debugPrint('STUDIO 70: Dispositivo desvinculado');

      return true;
    } catch (_) {
      debugPrint('STUDIO 70: Error al desvincular dispositivo');

      return false;
    } finally {
      _procesando = false;
    }
  }
}
