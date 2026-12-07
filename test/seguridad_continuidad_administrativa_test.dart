import 'dart:async';

import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_core_platform_interface/test.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:studio70_prueba/continuidad_sesion.dart';
import 'package:studio70_prueba/firebase_conexiones.dart';

import 'seguridad_sesion_documental_test.dart'
    show
        SimuladorFirebaseStudio70,
        SimuladorAuthStudio70,
        UsuarioValidoStudio70;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  TestFirebaseCoreHostApi.setUp(SimuladorFirebaseStudio70());

  late SimuladorAuthStudio70 auth;
  late FirebaseAuthPlatform authAnterior;

  ContinuidadSesion? control;
  int secuencia = 0;

  setUp(() async {
    expect(const bool.fromEnvironment('USE_EMULATORS'), isTrue);

    authAnterior = FirebaseAuthPlatform.instance;
    auth = SimuladorAuthStudio70();
    auth.usuario = UsuarioValidoStudio70('administrador-simulado-a');

    FirebaseAuthPlatform.instance = auth;

    final app = await Firebase.initializeApp(
      name: 'continuidad_administrativa_${secuencia++}',
      options: const FirebaseOptions(
        apiKey: 'clave-simulada',
        appId: 'app-simulada-continuidad',
        messagingSenderId: '123456',
        projectId: 'demo-studio70-restauracion',
      ),
    );

    FirebaseConexiones.configurar(app);

    expect(FirebaseConexiones.entornoDocumentalLocal, isTrue);
    expect(FirebaseConexiones.documentacionHabilitada, isTrue);
  });

  tearDown(() async {
    try {
      await control?.cerrar();
    } finally {
      control = null;
      FirebaseAuthPlatform.instance = authAnterior;
      await auth.cambios.close();
    }
  });

  Future<void> procesarEventos() async {
    await Future<void>.delayed(Duration.zero);
    await Future<void>.delayed(Duration.zero);
  }

  test('Continuidad acepta sesion valida', () async {
    control = await ContinuidadSesion.iniciar();

    expect(control!.uid, 'administrador-simulado-a');
    expect(control!.verificar, returnsNormally);
  });

  test('Continuidad rechaza sesion inexistente', () async {
    auth.cambiarUsuario(null);

    expect(FirebaseConexiones.auth.currentUser, isNull);

    await expectLater(
      ContinuidadSesion.iniciar(),
      throwsStateError,
    );
  });

  test('Continuidad invalida cierre de sesion', () async {
    control = await ContinuidadSesion.iniciar();

    expect(control!.verificar, returnsNormally);

    auth.cambiarUsuario(null);
    await procesarEventos();

    expect(control!.verificar, throwsStateError);
  });

  test('Continuidad invalida cambio de usuario', () async {
    control = await ContinuidadSesion.iniciar();

    expect(control!.verificar, returnsNormally);

    auth.cambiarUsuario(
      UsuarioValidoStudio70('administrador-simulado-b'),
    );

    await procesarEventos();

    expect(control!.verificar, throwsStateError);
  });

  test('Continuidad no se reactiva al regresar UID original', () async {
    control = await ContinuidadSesion.iniciar();

    expect(control!.verificar, returnsNormally);

    auth.cambiarUsuario(null);
    await procesarEventos();

    auth.cambiarUsuario(
      UsuarioValidoStudio70('administrador-simulado-a'),
    );

    await procesarEventos();

    expect(
      FirebaseConexiones.auth.currentUser!.uid,
      'administrador-simulado-a',
    );

    expect(control!.verificar, throwsStateError);
  });

  test('Continuidad invalida error de autenticacion', () async {
    control = await ContinuidadSesion.iniciar();

    expect(control!.verificar, returnsNormally);

    auth.cambios.addError(
      StateError('Error simulado de autenticacion'),
    );

    await procesarEventos();

    expect(
      FirebaseConexiones.auth.currentUser!.uid,
      'administrador-simulado-a',
    );

    expect(control!.verificar, throwsStateError);
  });

  test('Continuidad cerrada impide nuevas operaciones', () async {
    control = await ContinuidadSesion.iniciar();

    expect(control!.verificar, returnsNormally);

    await control!.cerrar();

    expect(control!.verificar, throwsStateError);

    await control!.cerrar();

    expect(control!.verificar, throwsStateError);
  });
}
