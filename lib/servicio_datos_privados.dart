import 'package:cloud_functions/cloud_functions.dart';

import 'continuidad_sesion.dart';
import 'firebase_conexiones.dart';

class ServicioDatosPrivados {
  ServicioDatosPrivados._();

  static const String _adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

  static const Set<String> _campos = {
    'numeroCedula',
    'placa',
    'marca',
    'referencia',
    'modelo',
    'cilindraje',
  };

  static String _verificarSesion({bool soloAdmin = false}) {
    FirebaseConexiones.verificarEntornoDocumental();

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous) {
      throw StateError('Debes iniciar sesion.');
    }

    if (soloAdmin && usuario.uid != _adminUid) {
      throw StateError('Acceso administrativo requerido.');
    }

    return usuario.uid;
  }

  static void _verificarContinuidad(String uid) {
    if (_verificarSesion() != uid) {
      throw StateError('La sesion ha cambiado.');
    }
  }

  static void _validarMensajeroId(String id) {
    if (id.isEmpty ||
        id.length > 128 ||
        id.contains('/') ||
        id == '.' ||
        id == '..' ||
        id == _adminUid) {
      throw ArgumentError('Identificador no valido.');
    }
  }

  static bool _camposExactos(Map datos, Set<String> campos) {
    return datos.length == campos.length && campos.every(datos.containsKey);
  }

  static Future<Map<String, dynamic>?> consultar({String? mensajeroId}) async {
    final uid = _verificarSesion();

    final control = await ContinuidadSesion.iniciar();

    try {
      if (control.uid != uid) {
        throw StateError('La sesion ha cambiado.');
      }

      control.verificar();


      final esAdmin = uid == _adminUid;

      if (esAdmin && mensajeroId == null) {
        throw ArgumentError('Debes indicar el mensajero.');
      }

      if (!esAdmin && mensajeroId != null) {
        throw StateError('Consulta no autorizada.');
      }

      final objetivo = mensajeroId ?? uid;

      _validarMensajeroId(objetivo);

      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'consultarDatosPrivadosMensajero',
        options: HttpsCallableOptions(timeout: const Duration(seconds: 40)),
      );

      control.verificar();
      final respuesta = await funcion.call(
        esAdmin
            ? <String, dynamic>{'mensajeroId': objetivo}
            : <String, dynamic>{},
      );

      control.verificar();
      _verificarContinuidad(uid);

      final resultado = respuesta.data;

      if (resultado is! Map ||
          resultado['correcto'] != true ||
          resultado['mensajeroId'] != objetivo ||
          resultado['existe'] is! bool) {
        throw StateError('Respuesta no valida.');
      }

      if (resultado['existe'] == false) {
        if (!_camposExactos(resultado, {'correcto', 'existe', 'mensajeroId'})) {
          throw StateError('Respuesta no valida.');
        }

        control.verificar();
        return null;
      }

      if (!_camposExactos(resultado, {
        'correcto',
        'existe',
        'mensajeroId',
        'datos',
      })) {
        throw StateError('Respuesta no valida.');
      }

      final datos = resultado['datos'];

      if (datos is! Map || !_camposExactos(datos, _campos)) {
        throw StateError('Datos privados no validos.');
      }

      for (final campo in _campos) {
        final valor = datos[campo];

        if (campo == 'modelo' || campo == 'cilindraje') {
          if (valor is! num || !valor.isFinite || valor != valor.round()) {
            throw StateError('Formato numerico no valido.');
          }
        } else if (valor is! String || valor.isEmpty) {
          throw StateError('Formato de datos no valido.');
        }
      }

      control.verificar();
      _verificarContinuidad(uid);

      return Map<String, dynamic>.from(datos);
    } catch (_) {
      control.verificar();
      rethrow;
    } finally {
      await control.cerrar();
    }
  }

  static Future<void> guardar({
    required String mensajeroId,
    required Map<String, String> datos,
  }) async {
    final uid = _verificarSesion(soloAdmin: true);

    final control = await ContinuidadSesion.iniciar();

    try {
      if (control.uid != uid) {
        throw StateError('La sesion ha cambiado.');
      }

      control.verificar();


      _validarMensajeroId(mensajeroId);

      if (!_camposExactos(datos, _campos)) {
        throw ArgumentError('Campos de registro no validos.');
      }

      final normalizados = <String, String>{
        for (final campo in _campos) campo: datos[campo]!.trim(),
      };

      normalizados['placa'] = normalizados['placa']!.toUpperCase();

      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'guardarDatosPrivadosMensajero',
        options: HttpsCallableOptions(timeout: const Duration(seconds: 40)),
      );

      control.verificar();
      final respuesta = await funcion.call({
        'mensajeroId': mensajeroId,
        'datos': normalizados,
      });

      control.verificar();
      _verificarContinuidad(uid);

      final resultado = respuesta.data;

      if (resultado is! Map ||
          !_camposExactos(resultado, {'correcto', 'mensajeroId'}) ||
          resultado['correcto'] != true ||
          resultado['mensajeroId'] != mensajeroId) {
        throw StateError('No fue posible confirmar el guardado.');
      }

      control.verificar();
    } catch (_) {
      control.verificar();
      rethrow;
    } finally {
      await control.cerrar();
    }
  }
}
