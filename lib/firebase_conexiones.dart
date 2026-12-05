import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_storage/firebase_storage.dart';

class FirebaseConexiones {
  FirebaseConexiones._();

  static FirebaseApp? _appOperativa;
  static FirebaseStorage? _storagePruebas;

  static void configurar(FirebaseApp app) {
    _appOperativa = app;
    _storagePruebas = null;
  }

  static FirebaseApp get app {
    final aplicacion = _appOperativa;

    if (aplicacion == null) {
      throw StateError('Firebase operativo no inicializado');
    }

    return aplicacion;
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
