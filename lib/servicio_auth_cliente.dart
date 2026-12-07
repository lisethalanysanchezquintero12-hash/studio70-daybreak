import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';

import 'firebase_conexiones.dart';

class ServicioAuthCliente {
  ServicioAuthCliente._();

  static const String _adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

  static bool _operacionActiva = false;

  static FirebaseAuth? _authVigilada;
  static StreamSubscription<User?>? _suscripcionSesion;
  static String? _uidVigilado;
  static bool _sesionInvalidada = false;

  static Future<void> _vigilarSesion(String uid) async {
    if (_suscripcionSesion != null) {
      _comprobarSesion(uid);
      return;
    }

    final auth = _auth;

    if (auth.currentUser?.uid != uid) {
      throw StateError('La sesion ha cambiado.');
    }

    _authVigilada = auth;
    _uidVigilado = uid;
    _sesionInvalidada = false;

    final inicial = Completer<void>();

    _suscripcionSesion = auth.authStateChanges().listen(
      (usuario) {
        if (usuario == null || usuario.isAnonymous || usuario.uid != uid) {
          _sesionInvalidada = true;
        }

        if (!inicial.isCompleted) {
          inicial.complete();
        }
      },
      onError: (Object error, StackTrace stack) {
        _sesionInvalidada = true;

        if (!inicial.isCompleted) {
          inicial.complete();
        }
      },
      onDone: () {
        _sesionInvalidada = true;

        if (!inicial.isCompleted) {
          inicial.complete();
        }
      },
    );

    try {
      await inicial.future.timeout(const Duration(seconds: 5));

      _comprobarSesion(uid);
    } catch (_) {
      _sesionInvalidada = true;
      rethrow;
    }
  }

  static Future<void> _detenerVigilancia() async {
    final suscripcion = _suscripcionSesion;

    try {
      await suscripcion?.cancel();
    } finally {
      _suscripcionSesion = null;
      _authVigilada = null;
      _uidVigilado = null;
      _sesionInvalidada = false;
    }
  }

  static FirebaseAuth get _auth => FirebaseConexiones.auth;

  static Future<T> _ejecutar<T>(Future<T> Function() operacion) async {
    if (_operacionActiva) {
      throw StateError('Hay una operacion en curso.');
    }

    _operacionActiva = true;

    try {
      return await operacion();
    } finally {
      try {
        await _detenerVigilancia();
      } finally {
        _operacionActiva = false;
      }
    }
  }

  static User _usuarioActual() {
    final usuario = _auth.currentUser;

    if (usuario == null ||
        usuario.isAnonymous ||
        usuario.uid == _adminUid ||
        !usuario.providerData.any(
          (proveedor) => proveedor.providerId == 'password',
        )) {
      throw StateError('Cuenta de cliente no autorizada.');
    }

    return usuario;
  }

  static User _comprobarSesion(String uid) {
    if (_suscripcionSesion != null &&
        (_sesionInvalidada ||
            _uidVigilado != uid ||
            !identical(_authVigilada, _auth))) {
      throw StateError('La continuidad de sesion fue invalidada.');
    }
    final usuario = _usuarioActual();

    if (usuario.uid != uid) {
      throw StateError('La sesion ha cambiado.');
    }

    return usuario;
  }

  static String validarNombre(String valor) {
    final nombre = valor.trim();

    if (nombre.length < 3 ||
        nombre.length > 100 ||
        nombre.codeUnits.any((codigo) => codigo < 32 || codigo == 127)) {
      throw ArgumentError('Ingresa un nombre valido.');
    }

    return nombre;
  }

  static String validarTelefono(String valor) {
    final telefono = valor.trim();

    if (!RegExp(r'^3[0-9]{9}$').hasMatch(telefono)) {
      throw ArgumentError('Ingresa un celular colombiano de diez digitos.');
    }

    return telefono;
  }

  static String validarCorreo(String valor) {
    final correo = valor.trim();

    if (correo.length > 254 ||
        !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(correo)) {
      throw ArgumentError('Ingresa un correo valido.');
    }

    return correo;
  }

  static Future<void> crearCuenta({
    required String correo,
    required String contrasena,
  }) {
    return _ejecutar(() async {
      final email = validarCorreo(correo);

      if (contrasena.length < 8 || contrasena.length > 128) {
        throw ArgumentError(
          'La contrasena debe tener entre 8 y 128 caracteres.',
        );
      }

      final auth = _auth;
      final anterior = auth.currentUser;

      if (anterior != null && !anterior.isAnonymous) {
        throw StateError('Cierra la sesion actual antes de registrarte.');
      }

      final UserCredential resultado;

      if (anterior != null && anterior.isAnonymous) {
        final credencial = EmailAuthProvider.credential(
          email: email,
          password: contrasena,
        );

        resultado = await anterior.linkWithCredential(credencial);

        if (resultado.user?.uid != anterior.uid) {
          throw StateError('No fue posible conservar la cuenta original.');
        }
      } else {
        resultado = await auth.createUserWithEmailAndPassword(
          email: email,
          password: contrasena,
        );
      }

      final usuario = resultado.user;

      if (usuario == null) {
        throw StateError('No fue posible crear la cuenta.');
      }

      await _vigilarSesion(usuario.uid);

      final actual = _comprobarSesion(usuario.uid);

      if (!actual.emailVerified) {
        await actual.sendEmailVerification();
        _comprobarSesion(usuario.uid);
      }
    });
  }

  static Future<void> reenviarVerificacion() {
    return _ejecutar(() async {
      final usuario = _usuarioActual();
      final uid = usuario.uid;

      await _vigilarSesion(uid);

      await usuario.reload();

      final actual = _comprobarSesion(uid);

      if (!actual.emailVerified) {
        await actual.sendEmailVerification();
        _comprobarSesion(uid);
      }
    });
  }

  static Future<bool> correoVerificado() {
    return _ejecutar(() async {
      final usuario = _usuarioActual();
      final uid = usuario.uid;

      await _vigilarSesion(uid);

      await usuario.reload();

      final actual = _comprobarSesion(uid);

      if (!actual.emailVerified) {
        return false;
      }

      await actual.getIdToken(true);

      return _comprobarSesion(uid).emailVerified;
    });
  }

  static Future<void> completarRegistro({
    required String contrasena,
    required String nombre,
    required String telefono,
  }) {
    return _ejecutar(() async {
      final nombreValidado = validarNombre(nombre);
      final telefonoValidado = validarTelefono(telefono);

      final usuario = _usuarioActual();
      final uid = usuario.uid;

      await _vigilarSesion(uid);

      await usuario.reload();

      final actual = _comprobarSesion(uid);

      if (!actual.emailVerified) {
        throw StateError('Debes verificar tu correo electronico.');
      }

      final correo = actual.email;

      if (correo == null || contrasena.isEmpty || contrasena.length > 128) {
        throw StateError('Credenciales requeridas.');
      }

      await actual.reauthenticateWithCredential(
        EmailAuthProvider.credential(email: correo, password: contrasena),
      );

      final reautenticado = _comprobarSesion(uid);

      await reautenticado.getIdToken(true);
      _comprobarSesion(uid);

      final resultado = await FirebaseConexiones.funciones
          .httpsCallable('registrarCliente')
          .call({'nombre': nombreValidado, 'telefono': telefonoValidado});

      _comprobarSesion(uid);

      final datos = resultado.data;

      if (datos is! Map || datos['exitoso'] != true) {
        throw StateError('No fue posible completar el registro.');
      }

      await _consultarPerfil(uid);
    });
  }

  static Future<Map<String, dynamic>> _consultarPerfil(String uid) async {
    final usuario = _comprobarSesion(uid);

    if (!usuario.emailVerified) {
      throw StateError('Debes verificar tu correo electronico.');
    }

    final documento = await FirebaseConexiones.firestore
        .collection('clientes')
        .doc(uid)
        .get(const GetOptions(source: Source.server));

    _comprobarSesion(uid);

    final datos = documento.data();

    if (!documento.exists ||
        documento.metadata.isFromCache ||
        documento.metadata.hasPendingWrites ||
        datos == null ||
        datos['uid'] != uid ||
        datos['activo'] != true) {
      throw StateError('Perfil de cliente no disponible.');
    }

    return Map<String, dynamic>.unmodifiable(datos);
  }

  static Future<Map<String, dynamic>> consultarPerfil() {
    return _ejecutar(() async {
      final usuario = _usuarioActual();
      await _vigilarSesion(usuario.uid);
      return _consultarPerfil(usuario.uid);
    });
  }

  static Future<void> iniciarSesion({
    required String correo,
    required String contrasena,
    bool confirmarCambioCuentaAnonima = false,
  }) {
    return _ejecutar(() async {
      final email = validarCorreo(correo);
      final auth = _auth;
      final anterior = auth.currentUser;

      if (anterior != null && !anterior.isAnonymous) {
        throw StateError('Cierra la sesion actual antes de continuar.');
      }

      if (anterior != null &&
          anterior.isAnonymous &&
          !confirmarCambioCuentaAnonima) {
        throw StateError('Debes confirmar el cambio de cuenta anonima.');
      }

      String? uidAutenticado;

      try {
        final resultado = await auth.signInWithEmailAndPassword(
          email: email,
          password: contrasena,
        );

        uidAutenticado = resultado.user?.uid;

        if (uidAutenticado == null) {
          throw StateError('No fue posible iniciar sesion.');
        }

        await _vigilarSesion(uidAutenticado);

        final usuario = _comprobarSesion(uidAutenticado);

        await usuario.reload();

        final actual = _comprobarSesion(uidAutenticado);

        if (!actual.emailVerified) {
          throw StateError('Debes verificar tu correo electronico.');
        }

        await actual.getIdToken(true);
        _comprobarSesion(uidAutenticado);

        await _consultarPerfil(uidAutenticado);
      } catch (_) {
        if (uidAutenticado != null && auth.currentUser?.uid == uidAutenticado) {
          await auth.signOut();
        }

        rethrow;
      }
    });
  }

  static Future<bool> retomarRegistro({
    required String correo,
    required String contrasena,
    required String nombre,
    required String telefono,
    bool confirmarCambioCuentaAnonima = false,
  }) {
    return _ejecutar(() async {
      final email = validarCorreo(correo);
      final nombreValidado = validarNombre(nombre);
      final telefonoValidado = validarTelefono(telefono);

      final auth = _auth;
      final anterior = auth.currentUser;

      if (anterior != null && !anterior.isAnonymous) {
        throw StateError('Cierra la sesion actual antes de continuar.');
      }

      if (anterior != null &&
          anterior.isAnonymous &&
          !confirmarCambioCuentaAnonima) {
        throw StateError('Debes confirmar el cambio de cuenta anonima.');
      }

      String? uidAutenticado;
      bool conservarSesion = false;

      try {
        final resultado = await auth.signInWithEmailAndPassword(
          email: email,
          password: contrasena,
        );

        uidAutenticado = resultado.user?.uid;

        if (uidAutenticado == null) {
          throw StateError('No fue posible recuperar la cuenta.');
        }

        await _vigilarSesion(uidAutenticado);

        final usuario = _comprobarSesion(uidAutenticado);

        await usuario.reload();

        final actual = _comprobarSesion(uidAutenticado);

        if (!actual.emailVerified) {
          await actual.sendEmailVerification();
          _comprobarSesion(uidAutenticado);
          return false;
        }

        await actual.getIdToken(true);
        _comprobarSesion(uidAutenticado);

        final respuesta = await FirebaseConexiones.funciones
            .httpsCallable('registrarCliente')
            .call({'nombre': nombreValidado, 'telefono': telefonoValidado});

        _comprobarSesion(uidAutenticado);

        final datos = respuesta.data;

        if (datos is! Map || datos['exitoso'] != true) {
          throw StateError('No fue posible completar el registro.');
        }

        await _consultarPerfil(uidAutenticado);
        _comprobarSesion(uidAutenticado);

        conservarSesion = true;

        return true;
      } finally {
        if (!conservarSesion &&
            uidAutenticado != null &&
            auth.currentUser?.uid == uidAutenticado) {
          await auth.signOut();
        }
      }
    });
  }

  static Future<void> recuperarContrasena(String correo) {
    return _ejecutar(() async {
      final email = validarCorreo(correo);

      await _auth.sendPasswordResetEmail(email: email);
    });
  }

  static Future<void> cerrarSesion() {
    return _ejecutar(() async {
      final usuario = _usuarioActual();
      _comprobarSesion(usuario.uid);

      await _auth.signOut();
    });
  }
}
