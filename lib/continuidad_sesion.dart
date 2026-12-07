import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';

import 'firebase_conexiones.dart';

class ContinuidadSesion {
  ContinuidadSesion._(this._auth, this.uid);

  final FirebaseAuth _auth;
  final String uid;

  StreamSubscription<User?>? _suscripcion;

  final Completer<void> _inicio = Completer<void>();

  bool _invalida = false;
  bool _cerrada = false;

  static Future<ContinuidadSesion> iniciar() async {
    FirebaseConexiones.verificarEntornoDocumental();

    final auth = FirebaseConexiones.auth;
    final usuario = auth.currentUser;

    if (usuario == null || usuario.isAnonymous) {
      throw StateError('Debes iniciar sesion.');
    }

    final control = ContinuidadSesion._(auth, usuario.uid);

    try {
      control._suscripcion = auth.authStateChanges().listen(
        control._observar,
        onError: (Object _) {
          control._invalidar();
        },
        onDone: control._invalidar,
      );

      await control._inicio.future.timeout(
        const Duration(seconds: 5),
      );

      control.verificar();

      return control;
    } catch (_) {
      await control.cerrar();
      rethrow;
    }
  }

  void _observar(User? usuario) {
    if (_cerrada) return;

    if (usuario == null ||
        usuario.isAnonymous ||
        usuario.uid != uid) {
      _invalidar();
    }

    if (!_inicio.isCompleted) {
      _inicio.complete();
    }
  }

  void _invalidar() {
    _invalida = true;

    if (!_inicio.isCompleted) {
      _inicio.complete();
    }
  }

  void verificar() {
    FirebaseConexiones.verificarEntornoDocumental();

    final actual = _auth.currentUser;

    if (_cerrada ||
        _invalida ||
        !_inicio.isCompleted ||
        !identical(FirebaseConexiones.auth, _auth) ||
        actual == null ||
        actual.isAnonymous ||
        actual.uid != uid) {
      _invalidar();
      throw StateError('La sesion ha cambiado.');
    }
  }

  Future<void> cerrar() async {
    if (_cerrada) return;

    _cerrada = true;
    _invalidar();

    final suscripcion = _suscripcion;
    _suscripcion = null;

    await suscripcion?.cancel();
  }
}
