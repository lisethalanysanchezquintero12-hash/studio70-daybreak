import 'dart:async';
import 'package:geolocator/geolocator.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';

class UbicacionMensajero {
  final FirebaseFirestore _db = FirebaseFirestore.instance;

  Timer? _temporizador;

  bool _activo = false;
  bool _enviando = false;

  int _generacion = 0;

  bool get activo => _activo;

  // VERIFICAR PERMISOS DEL GPS

  Future<bool> verificarPermisos() async {
    final servicioActivo =
        await Geolocator.isLocationServiceEnabled();

    if (!servicioActivo) return false;

    LocationPermission permiso =
        await Geolocator.checkPermission();

    if (permiso == LocationPermission.denied) {
      permiso = await Geolocator.requestPermission();
    }

    return permiso == LocationPermission.whileInUse ||
        permiso == LocationPermission.always;
  }

  // INICIAR SEGUIMIENTO GPS

  Future<bool> iniciar(String uid) async {
    if (_activo) return true;

    final generacion = ++_generacion;

    final usuario = FirebaseAuth.instance.currentUser;

    if (usuario == null ||
        usuario.isAnonymous ||
        usuario.uid != uid) {
      return false;
    }

    try {
      final permiso = await verificarPermisos();

      if (!permiso || generacion != _generacion) {
        return false;
      }

      _activo = true;

      final guardado =
          await _actualizarUbicacion(uid, generacion);

      if (generacion != _generacion) {
        return false;
      }

      if (!guardado || !_activo) {
        detener();
        return false;
      }

      _temporizador?.cancel();

      _temporizador = Timer.periodic(
        const Duration(seconds: 15),
        (_) async {
          await _actualizarUbicacion(uid, generacion);
        },
      );

      return true;
    } catch (_) {
      if (generacion == _generacion) {
        detener();
      }

      return false;
    }
  }

  // OBTENER Y GUARDAR COORDENADAS

  Future<bool> _actualizarUbicacion(
    String uid,
    int generacion,
  ) async {
    if (!_activo ||
        _enviando ||
        generacion != _generacion) {
      return false;
    }

    _enviando = true;

    try {
      final usuario = FirebaseAuth.instance.currentUser;

      if (usuario == null || usuario.uid != uid) {
        detener();
        return false;
      }

      final posicion = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 12),
        ),
      );

      if (!_activo ||
          generacion != _generacion ||
          FirebaseAuth.instance.currentUser?.uid != uid) {
        return false;
      }

      await _db
          .collection('ubicaciones_mensajeros')
          .doc(uid)
          .set({
        'latitud': posicion.latitude,
        'longitud': posicion.longitude,
        'precision': posicion.accuracy,
        'velocidad': posicion.speed >= 0
            ? posicion.speed
            : 0.0,
        'direccion': posicion.heading >= 0 &&
                posicion.heading <= 360
            ? posicion.heading
            : 0.0,
        'ultimaActualizacion':
            FieldValue.serverTimestamp(),
      });

      return _activo && generacion == _generacion;

    } on FirebaseException catch (e) {
      if (e.code == 'permission-denied' &&
          generacion == _generacion) {
        detener();
      }

      return false;

    } catch (_) {
      return false;

    } finally {
      _enviando = false;
    }
  }

  // DETENER SEGUIMIENTO GPS

  void detener() {
    _generacion++;
    _activo = false;

    _temporizador?.cancel();
    _temporizador = null;
  }

  // LIBERAR RECURSOS

  void dispose() {
    detener();
  }
}