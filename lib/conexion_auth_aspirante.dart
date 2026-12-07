import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';

import 'continuidad_auth_aspirante.dart';
import 'firebase_conexiones.dart';
import 'servicio_auth_aspirante.dart';

class ConexionAuthAspirante {
  ConexionAuthAspirante._();

  static const bool _usarEmuladores = bool.fromEnvironment(
    'USE_EMULATORS',
    defaultValue: false,
  );

  static final BloqueoAuthAspirante _bloqueo = BloqueoAuthAspirante();

  static bool get operacionActiva => _bloqueo.activa;

  static FirebaseAuth _authLocal() {
    final app = FirebaseConexiones.app;

    if (!_usarEmuladores ||
        app.options.projectId != 'demo-studio70-restauracion') {
      throw StateError('Entorno Auth aspirantes no autorizado.');
    }

    EntornoAuthAspirante.verificar(
      usarEmuladores: _usarEmuladores,
      proyecto: app.options.projectId,
      conexionesLocalesConfirmadas: FirebaseConexiones.authLocalConfigurada,
    );

    final auth = FirebaseConexiones.auth;

    if (auth.app.name != app.name ||
        auth.app.options.projectId != 'demo-studio70-restauracion') {
      throw StateError('Instancia Auth incorrecta.');
    }

    return auth;
  }

  static IdentidadAuthAspirante? _identidad(User? usuario) {
    if (usuario == null) {
      return null;
    }

    return IdentidadAuthAspirante(
      uid: usuario.uid,
      anonimo: usuario.isAnonymous,
    );
  }

  static bool _tienePassword(User usuario) {
    return usuario.providerData.any(
      (proveedor) => proveedor.providerId == 'password',
    );
  }

  static void _verificarCuenta(User usuario) {
    if (usuario.isAnonymous ||
        !_tienePassword(usuario) ||
        usuario.uid == '0kNQGzNnWnSGykVKbHrvgGTA1KR2' ||
        usuario.email == null ||
        usuario.email!.trim().isEmpty) {
      throw StateError('Cuenta no autorizada para esta operacion.');
    }
  }

  static void _exigirContinuidad(
    FirebaseAuth auth,
    ContinuidadAuthAspirante control,
  ) {
    if (!identical(auth, _authLocal())) {
      control.invalidar();

      throw StateError('Instancia de autenticacion modificada.');
    }

    control.exigir(_identidad(auth.currentUser));
  }

  static Future<T> _conSesion<T>(
    FirebaseAuth auth,
    User inicial,
    Future<T> Function(ContinuidadAuthAspirante control) operacion,
  ) async {
    final control = ContinuidadAuthAspirante(_identidad(inicial)!);

    final primera = Completer<void>();

    StreamSubscription<User?>? suscripcion;

    try {
      suscripcion = auth.userChanges().listen(
        (usuario) {
          control.observar(_identidad(usuario));

          if (!primera.isCompleted) {
            primera.complete();
          }
        },
        onError: (Object error, StackTrace stack) {
          control.invalidar();

          if (!primera.isCompleted) {
            primera.complete();
          }
        },
        onDone: () {
          control.invalidar();

          if (!primera.isCompleted) {
            primera.complete();
          }
        },
      );

      await primera.future.timeout(const Duration(seconds: 5));

      _exigirContinuidad(auth, control);

      final resultado = await operacion(control);

      _exigirContinuidad(auth, control);

      return resultado;
    } finally {
      control.cerrar();

      await suscripcion?.cancel();
    }
  }

  static Future<void> vincularCuenta({
    required String correo,
    required String contrasena,
    required String confirmacion,
  }) {
    return _bloqueo.ejecutar(() async {
      final email = ServicioAuthAspirante.validarCorreo(correo);

      ServicioAuthAspirante.validarContrasena(contrasena, confirmacion);

      final auth = _authLocal();

      final inicial = auth.currentUser;

      if (inicial == null || !inicial.isAnonymous) {
        throw StateError('Se requiere una sesion anonima activa.');
      }

      await _conSesion<void>(auth, inicial, (control) async {
        _exigirContinuidad(auth, control);

        control.iniciarVinculacion(_identidad(auth.currentUser));

        try {
          final credencial = EmailAuthProvider.credential(
            email: email,
            password: contrasena,
          );

          final resultado = await inicial.linkWithCredential(credencial);

          final usuario = resultado.user;

          if (usuario == null ||
              usuario.uid != inicial.uid ||
              usuario.isAnonymous) {
            throw StateError('Vinculacion no confirmada.');
          }

          control.confirmarVinculacion(_identidad(auth.currentUser));

          _exigirContinuidad(auth, control);

          final actual = auth.currentUser!;

          _verificarCuenta(actual);

          if (actual.email?.toLowerCase() != email.toLowerCase()) {
            throw StateError('Correo de cuenta inesperado.');
          }
        } catch (_) {
          control.invalidar();

          rethrow;
        }
      });
    });
  }

  static Future<void> enviarVerificacion({
    required String uidEsperado,
    required String correoEsperado,
    required String contrasena,
  }) {
    return _bloqueo.ejecutar(() async {
      final correo = ServicioAuthAspirante.validarCorreo(correoEsperado);

      ServicioAuthAspirante.validarContrasena(contrasena, contrasena);

      final auth = _authLocal();

      final inicial = auth.currentUser;

      if (inicial == null || inicial.uid != uidEsperado) {
        throw StateError('Identidad de cuenta incorrecta.');
      }

      _verificarCuenta(inicial);

      if (inicial.email?.toLowerCase() != correo.toLowerCase()) {
        throw StateError('Correo de cuenta incorrecto.');
      }

      await _conSesion<void>(auth, inicial, (control) async {
        _exigirContinuidad(auth, control);

        final resultado = await inicial.reauthenticateWithCredential(
          EmailAuthProvider.credential(email: correo, password: contrasena),
        );

        if (resultado.user?.uid != uidEsperado) {
          control.invalidar();

          throw StateError('Reautenticacion incorrecta.');
        }

        _exigirContinuidad(auth, control);

        await auth.currentUser!.reload();

        _exigirContinuidad(auth, control);

        final actual = auth.currentUser!;

        _verificarCuenta(actual);

        if (actual.email?.toLowerCase() != correo.toLowerCase()) {
          control.invalidar();

          throw StateError('Correo modificado.');
        }

        if (!actual.emailVerified) {
          await actual.sendEmailVerification();

          _exigirContinuidad(auth, control);
        }
      });
    });
  }

  static Future<bool> correoVerificado({
    required String uidEsperado,
    required String correoEsperado,
  }) {
    return _bloqueo.ejecutar(() async {
      final correo = ServicioAuthAspirante.validarCorreo(correoEsperado);

      final auth = _authLocal();

      final inicial = auth.currentUser;

      if (inicial == null || inicial.uid != uidEsperado) {
        throw StateError('Identidad de cuenta incorrecta.');
      }

      _verificarCuenta(inicial);

      return _conSesion<bool>(auth, inicial, (control) async {
        await inicial.reload();

        _exigirContinuidad(auth, control);

        final actual = auth.currentUser!;

        _verificarCuenta(actual);

        if (actual.email?.toLowerCase() != correo.toLowerCase()) {
          control.invalidar();

          throw StateError('Correo modificado.');
        }

        if (!actual.emailVerified) {
          return false;
        }

        final token = await actual.getIdTokenResult(true);

        _exigirContinuidad(auth, control);

        final vigente = auth.currentUser!;

        _verificarCuenta(vigente);

        if (vigente.email?.toLowerCase() != correo.toLowerCase()) {
          control.invalidar();

          throw StateError('Correo modificado.');
        }

        return vigente.emailVerified && token.claims?['email_verified'] == true;
      });
    });
  }
}
