import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_storage/firebase_storage.dart';

class FirebaseConexiones {
  FirebaseConexiones._();

  static FirebaseApp? _appOperativa;
  static FirebaseStorage? _storagePruebas;

  static FirebaseAuth? _authLocalConfigurada;

  static void configurar(FirebaseApp app) {
    _appOperativa = app;
    _storagePruebas = null;
    _authLocalConfigurada = null;
  }

  static Future<void> configurarAuthLocal() async {
    final aplicacion = app;

    if (!_usarEmuladores ||
        aplicacion.options.projectId != 'demo-studio70-restauracion') {
      throw StateError('Configuracion Auth local no autorizada.');
    }

    _authLocalConfigurada = null;

    final instancia = auth;

    await instancia.useAuthEmulator(
      '127.0.0.1',
      9199,
      automaticHostMapping: false,
    );

    if (!identical(aplicacion, app) || !identical(instancia, auth)) {
      throw StateError('Instancia Firebase modificada.');
    }

    _authLocalConfigurada = instancia;
  }

  static bool get authLocalConfigurada {
    if (!_usarEmuladores ||
        _appOperativa == null ||
        _appOperativa!.options.projectId != 'demo-studio70-restauracion') {
      return false;
    }

    return _authLocalConfigurada != null &&
        identical(_authLocalConfigurada, auth);
  }

  static FirebaseApp get app {
    final aplicacion = _appOperativa;

    if (aplicacion == null) {
      throw StateError('Firebase operativo no inicializado');
    }

    return aplicacion;
  }

  static const bool _usarEmuladores = bool.fromEnvironment(
    'USE_EMULATORS',
    defaultValue: false,
  );

  static const bool _documentacionProduccion = bool.fromEnvironment(
    'STUDIO70_DOCUMENTACION_PRODUCCION',
    defaultValue: false,
  );

  static bool get entornoDocumentalLocal {
    return _usarEmuladores &&
        _appOperativa?.options.projectId == 'demo-studio70-restauracion';
  }

  static bool get documentacionHabilitada {
    final proyecto = _appOperativa?.options.projectId;

    if (_usarEmuladores) {
      return proyecto == 'demo-studio70-restauracion';
    }

    return _documentacionProduccion && proyecto == 'studio-70-d91e3';
  }

  static void verificarEntornoDocumental() {
    if (!documentacionHabilitada) {
      throw StateError('Entorno documental no autorizado.');
    }
  }

  static FirebaseAuth get auth {
    return FirebaseAuth.instanceFor(app: app);
  }

  static FirebaseFirestore get firestore {
    return FirebaseFirestore.instanceFor(app: app);
  }

  static FirebaseFunctions get funciones {
    return FirebaseFunctions.instanceFor(app: app, region: 'us-central1');
  }

  static Future<void> configurarStoragePruebas() async {
    if (app.options.projectId != 'demo-studio70-restauracion') {
      throw StateError('Storage solo autorizado en pruebas');
    }

    final instancia = FirebaseStorage.instanceFor(
      app: app,
      bucket: 'demo-studio70-restauracion.appspot.com',
    );

    await instancia.useStorageEmulator(
      '127.0.0.1',
      9198,
      automaticHostMapping: false,
    );

    _storagePruebas = instancia;
  }

  static FirebaseStorage get storage {
    final instancia = _storagePruebas;

    if (instancia == null) {
      throw StateError('Storage de pruebas no inicializado');
    }

    return instancia;
  }
}
