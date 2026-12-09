import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

import 'notificaciones_servicio.dart';

class NotificacionesFcm {
  NotificacionesFcm._();

  static final NotificacionesFcm instancia = NotificacionesFcm._();

  static const bool _usarEmuladores = bool.fromEnvironment(
    'USE_EMULATORS',
    defaultValue: false,
  );

  static const bool _usarFcmPruebas = bool.fromEnvironment(
    'USE_FCM_TEST',
    defaultValue: false,
  );

  bool _procesando = false;

  static const bool _usarFcmProduccion = bool.fromEnvironment(
    'STUDIO70_FCM_PRODUCCION',
    defaultValue: false,
  );

  bool get modoPruebas => _usarEmuladores && _usarFcmPruebas && kDebugMode;

  bool get modoProduccion =>
      !_usarEmuladores &&
      !_usarFcmPruebas &&
      _usarFcmProduccion &&
      kReleaseMode;

  bool get habilitado =>
      !kIsWeb &&
      defaultTargetPlatform == TargetPlatform.android &&
      (modoPruebas || modoProduccion);

  String get proyectoEsperado =>
      modoPruebas ? 'studio-70-fcm-pruebas' : 'studio-70-d91e3';

  Future<String?> obtenerIdentificadorPrueba() async {
    if (!habilitado || _procesando) return null;

    _procesando = true;

    StreamSubscription<String>? suscripcion;
    String etapa = 'inicio';

    try {
      etapa = 'verificar_proyecto';
      final app = Firebase.app();

      if (app.options.projectId != proyectoEsperado) {
        throw StateError('Proyecto FCM no autorizado.');
      }

      etapa = 'solicitar_permiso';
      final permiso = await NotificacionesServicio.instancia.solicitarPermiso();

      if (!permiso) {
        debugPrint('STUDIO 70: Permiso FCM no concedido');
        return null;
      }

      etapa = 'obtener_instancia';
      final mensajeria = FirebaseMessaging.instance;

      etapa = 'desactivar_auto_init';
      debugPrint('STUDIO 70: FCM DIAGNOSTICO - AutoInit');
      await mensajeria.setAutoInitEnabled(false);

      final registro = Completer<String?>();

      etapa = 'escuchar_registro';
      debugPrint('STUDIO 70: FCM DIAGNOSTICO - Escuchando registro');
      suscripcion = mensajeria.onRegistered.listen(
        (fid) {
          if (!registro.isCompleted && fid.isNotEmpty) {
            registro.complete(fid);
          }
        },
        onError: (Object error) {
          if (!registro.isCompleted) {
            registro.complete(null);
          }
        },
      );

      etapa = 'ejecutar_register';
      debugPrint('STUDIO 70: FCM DIAGNOSTICO - Ejecutando register');

      await mensajeria.register().timeout(const Duration(seconds: 30));

      debugPrint('STUDIO 70: FCM DIAGNOSTICO - Register completado');

      etapa = 'esperar_fid';

      final fid = await registro.future.timeout(const Duration(seconds: 30));

      if (fid == null || fid.isEmpty) {
        debugPrint('STUDIO 70: Identificador FCM no disponible');
        return null;
      }

      debugPrint('STUDIO 70: FID registrado correctamente');

      return fid;
    } on TimeoutException {
      debugPrint('STUDIO 70: FCM DIAGNOSTICO - Timeout en $etapa');
      return null;
    } on FirebaseException catch (e) {
      debugPrint('STUDIO 70: FCM DIAGNOSTICO - Etapa: $etapa');
      debugPrint('STUDIO 70: FCM DIAGNOSTICO - Plugin: ${e.plugin}');
      debugPrint('STUDIO 70: FCM DIAGNOSTICO - Codigo: ${e.code}');
      debugPrint('STUDIO 70: FCM DIAGNOSTICO - Mensaje: ${e.message}');
      return null;
    } catch (error) {
      debugPrint(
        'STUDIO 70: Error al registrar FCM. '
        'Etapa: $etapa. Tipo: ${error.runtimeType}',
      );
      return null;
    } finally {
      await suscripcion?.cancel();
      _procesando = false;
    }
  }

  StreamSubscription<String>? _escuchaIdentificador;

  final StreamController<String> _cambiosIdentificador =
      StreamController<String>.broadcast();

  Stream<String> get cambiosIdentificador => _cambiosIdentificador.stream;

  void iniciarEscuchaIdentificador() {
    if (!habilitado || _escuchaIdentificador != null) return;

    if (Firebase.app().options.projectId != proyectoEsperado) {
      throw StateError('Proyecto FCM no autorizado.');
    }

    _escuchaIdentificador = FirebaseMessaging.instance.onRegistered.listen(
      (fid) {
        if (fid.length != 22 ||
            !RegExp(r'^[cdef][A-Za-z0-9_-]{21}$').hasMatch(fid)) {
          return;
        }

        _cambiosIdentificador.add(fid);

        debugPrint('STUDIO 70: Evento de identificador FCM recibido');
      },
      onError: (Object error) {
        debugPrint('STUDIO 70: Error en escucha de identificador FCM');
      },
    );

    debugPrint('STUDIO 70: Escucha permanente FCM activada');
  }

  StreamSubscription<RemoteMessage>? _recepcion;

  Future<void> iniciarRecepcion() async {
    if (!habilitado || _recepcion != null) return;

    if (Firebase.app().options.projectId != proyectoEsperado) {
      throw StateError('Proyecto FCM no autorizado.');
    }

    if (!await NotificacionesServicio.instancia.inicializar()) {
      return;
    }

    iniciarEscuchaIdentificador();

    _recepcion ??= FirebaseMessaging.onMessage.listen(
      (mensaje) async {
        debugPrint('STUDIO 70: Mensaje FCM recibido');

        try {
          final notificacion = mensaje.notification;

          if (notificacion == null) {
            debugPrint('STUDIO 70: Mensaje sin notificacion visible');
            return;
          }

          await NotificacionesServicio.instancia.mostrarRemota(
            titulo: notificacion.title ?? 'Studio 70',
            mensaje: notificacion.body ?? 'Tienes una nueva notificacion.',
          );
        } catch (_) {
          debugPrint('STUDIO 70: Error al mostrar mensaje FCM');
        }
      },
      onError: (Object error) {
        debugPrint('STUDIO 70: Error en receptor FCM');
      },
    );

    debugPrint('STUDIO 70: Receptor FCM activado');
  }
}
