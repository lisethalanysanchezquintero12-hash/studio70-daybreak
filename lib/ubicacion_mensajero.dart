import 'firebase_conexiones.dart';

import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:cloud_firestore/cloud_firestore.dart';

class UbicacionMensajero {
  final FirebaseFirestore _db = FirebaseConexiones.firestore;

  Timer? _temporizador;
  StreamSubscription<Position>? _suscripcionGPS;

  bool _activo = false;
  bool _enviando = false;
  bool _iniciando = false;

  int _generacion = 0;

  DateTime? _ultimoEnvio;
  Position? _ultimaPosicionGuardada;
  String? _uidUltimaPosicion;

  Position? get ultimaPosicionReciente {
    final usuario = FirebaseConexiones.auth.currentUser;

    if (!gpsReciente ||
        usuario == null ||
        usuario.isAnonymous ||
        usuario.uid != _uidUltimaPosicion) {
      return null;
    }

    final posicion = _ultimaPosicionGuardada;

    if (posicion == null) return null;

    final antiguedad = DateTime.now().difference(posicion.timestamp);

    if (antiguedad.isNegative || antiguedad > vigenciaGPS) {
      return null;
    }

    return posicion;
  }

  bool get activo => _activo;
  static const Duration vigenciaGPS = Duration(seconds: 90);

  bool get gpsReciente {
    final ultimoEnvio = _ultimoEnvio;

    if (!_activo || ultimoEnvio == null) {
      return false;
    }

    final antiguedad = DateTime.now().difference(ultimoEnvio);

    return !antiguedad.isNegative && antiguedad <= vigenciaGPS;
  }

  bool get _esAndroid =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  // VERIFICAR PERMISOS DEL GPS

  Future<bool> verificarPermisos() async {
    final servicioActivo = await Geolocator.isLocationServiceEnabled();

    if (!servicioActivo) return false;

    LocationPermission permiso = await Geolocator.checkPermission();

    if (permiso == LocationPermission.denied) {
      permiso = await Geolocator.requestPermission();
    }

    return permiso == LocationPermission.whileInUse ||
        permiso == LocationPermission.always;
  }

  // INICIAR SEGUIMIENTO GPS

  Future<bool> iniciar(String uid) async {
    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous || usuario.uid != uid) {
      return false;
    }

    if (_iniciando) return false;
    if (_activo) return true;

    _iniciando = true;

    final generacion = ++_generacion;

    try {
      final permiso = await verificarPermisos();

      if (!permiso || generacion != _generacion) {
        return false;
      }

      _activo = true;
      _ultimoEnvio = null;

      if (_esAndroid) {
        final iniciado = await _iniciarAndroid(uid, generacion);

        if (!iniciado && generacion == _generacion) {
          detener();
        }

        return iniciado && _activo && generacion == _generacion;
      }

      // CONSERVAR FUNCIONAMIENTO WEB

      final guardado = await _actualizarUbicacion(uid, generacion);

      if (generacion != _generacion) {
        return false;
      }

      if (!guardado || !_activo) {
        detener();
        return false;
      }

      _temporizador?.cancel();

      _temporizador = Timer.periodic(const Duration(seconds: 15), (_) async {
        await _actualizarUbicacion(uid, generacion);
      });

      return true;
    } catch (e) {
      debugPrint('ERROR INICIANDO GPS: $e');

      if (generacion == _generacion) {
        detener();
      }

      return false;
    } finally {
      _iniciando = false;
    }
  }

  // SERVICIO GPS CONTINUO PARA ANDROID

  Future<bool> _iniciarAndroid(String uid, int generacion) async {
    final primerGuardado = Completer<bool>();

    final configuracion = AndroidSettings(
      accuracy: LocationAccuracy.high,
      distanceFilter: 0,
      intervalDuration: const Duration(seconds: 15),
      foregroundNotificationConfig: const ForegroundNotificationConfig(
        notificationTitle: 'Studio 70 - GPS activo',
        notificationText: 'Compartiendo tu ubicación mientras estás conectado.',
        notificationChannelName: 'Rastreo Studio 70',
        enableWakeLock: true,
        setOngoing: true,
      ),
    );

    await _suscripcionGPS?.cancel();

    if (!_activo || generacion != _generacion) {
      return false;
    }

    _suscripcionGPS =
        Geolocator.getPositionStream(locationSettings: configuracion).listen(
          (Position posicion) async {
            if (!_activo || generacion != _generacion) {
              return;
            }

            final guardado = await _guardarPosicion(uid, generacion, posicion);

            if (guardado && !primerGuardado.isCompleted) {
              primerGuardado.complete(true);
            }
          },
          onError: (Object error) {
            debugPrint('ERROR FLUJO GPS ANDROID: $error');

            if (!primerGuardado.isCompleted) {
              primerGuardado.complete(false);
            }

            if (generacion == _generacion) {
              detener();
            }
          },
          onDone: () {
            if (!primerGuardado.isCompleted) {
              primerGuardado.complete(false);
            }

            if (generacion == _generacion) {
              detener();
            }
          },
          cancelOnError: true,
        );

    return primerGuardado.future.timeout(
      const Duration(seconds: 35),
      onTimeout: () => false,
    );
  }

  // OBTENER UBICACION PARA WEB Y OTRAS PLATAFORMAS

  Future<bool> _actualizarUbicacion(String uid, int generacion) async {
    if (!_activo || _enviando || generacion != _generacion) {
      return false;
    }

    try {
      final posicion = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 12),
        ),
      );

      return await _guardarPosicion(uid, generacion, posicion);
    } catch (e) {
      debugPrint('ERROR OBTENIENDO UBICACION: $e');
      return false;
    }
  }

  // GUARDAR COORDENADAS EN FIREBASE

  Future<bool> _guardarPosicion(
    String uid,
    int generacion,
    Position posicion,
  ) async {
    if (!_activo || _enviando || generacion != _generacion) {
      return false;
    }

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous || usuario.uid != uid) {
      detener();
      return false;
    }

    final ahora = DateTime.now();

    // EVITAR ESCRITURAS EXCESIVAS EN FIRESTORE

    if (_esAndroid &&
        _ultimoEnvio != null &&
        ahora.difference(_ultimoEnvio!) < const Duration(seconds: 14)) {
      return false;
    }

    _enviando = true;

    try {
      await _db.collection('ubicaciones_mensajeros').doc(uid).set({
        'latitud': posicion.latitude,
        'longitud': posicion.longitude,
        'precision': posicion.accuracy,
        'velocidad': posicion.speed >= 0 ? posicion.speed : 0.0,
        'direccion': posicion.heading >= 0 && posicion.heading <= 360
            ? posicion.heading
            : 0.0,
        'ultimaActualizacion': FieldValue.serverTimestamp(),
      });

      if (!_activo || generacion != _generacion) {
        return false;
      }

      _ultimoEnvio = DateTime.now();
      _ultimaPosicionGuardada = posicion;
      _uidUltimaPosicion = uid;

      debugPrint('STUDIO 70: GPS actualizado correctamente');

      return true;
    } on FirebaseException catch (e) {
      debugPrint('ERROR FIREBASE GPS: ${e.code}');

      if (e.code == 'permission-denied' && generacion == _generacion) {
        detener();
      }

      return false;
    } catch (e) {
      debugPrint('ERROR GUARDANDO GPS: $e');
      return false;
    } finally {
      _enviando = false;
    }
  }

  // DETENER SEGUIMIENTO GPS

  void detener() {
    _generacion++;
    _activo = false;
    _ultimoEnvio = null;
    _ultimaPosicionGuardada = null;
    _uidUltimaPosicion = null;

    _temporizador?.cancel();
    _temporizador = null;

    final suscripcion = _suscripcionGPS;
    _suscripcionGPS = null;

    if (suscripcion != null) {
      unawaited(suscripcion.cancel());
    }

    debugPrint('STUDIO 70: GPS detenido');
  }

  // LIBERAR RECURSOS

  void dispose() {
    detener();
  }
}
