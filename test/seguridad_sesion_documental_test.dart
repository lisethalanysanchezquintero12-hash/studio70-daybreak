import 'dart:typed_data';
import 'package:file_picker_platform_interface/file_picker_platform_interface.dart';
import 'package:cloud_functions_platform_interface/cloud_functions_platform_interface.dart';
import 'package:plugin_platform_interface/plugin_platform_interface.dart';
import 'package:flutter/material.dart';
import 'package:studio70_prueba/documentacion_mensajero.dart';

import 'dart:async';
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';

import 'package:flutter_test/flutter_test.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_core_platform_interface/test.dart';
import 'package:firebase_core_platform_interface/firebase_core_platform_interface.dart';
import 'package:studio70_prueba/firebase_conexiones.dart';

class SimuladorFirebaseStudio70 implements TestFirebaseCoreHostApi {
  @override
  Future<CoreInitializeResponse> initializeApp(
    String appName,
    CoreFirebaseOptions initializeAppRequest,
  ) async {
    return CoreInitializeResponse(
      name: appName,
      options: initializeAppRequest,
      pluginConstants: {},
    );
  }

  @override
  Future<List<CoreInitializeResponse>> initializeCore() async {
    return [];
  }

  @override
  Future<CoreFirebaseOptions> optionsFromResource() async {
    throw StateError('Inicializacion implicita no autorizada');
  }
}

class SimuladorAuthStudio70 extends FirebaseAuthPlatform {
  SimuladorAuthStudio70() : super();

  final cambios = StreamController<UserPlatform?>.broadcast();

  UserPlatform? usuario;

  @override
  FirebaseAuthPlatform delegateFor({required FirebaseApp app}) {
    return this;
  }

  @override
  FirebaseAuthPlatform setInitialValues({
    InternalUserDetails? currentUser,
    String? languageCode,
  }) {
    return this;
  }

  @override
  UserPlatform? get currentUser => usuario;

  @override
  Stream<UserPlatform?> authStateChanges() {
    return Stream<UserPlatform?>.multi((control) {
      final suscripcion = cambios.stream.listen(
        control.add,
        onError: control.addError,
        onDone: control.close,
      );

      control.onCancel = suscripcion.cancel;
      control.add(usuario);
    });
  }

  void cambiarUsuario(UserPlatform? nuevo) {
    usuario = nuevo;
    cambios.add(nuevo);
  }
}

class UsuarioAnonimoStudio70 extends Fake with MockPlatformInterfaceMixin implements UserPlatform {
  @override
  String get uid => 'usuario-anonimo-simulado';

  @override
  bool get isAnonymous => true;
}

class SimuladorFunctionsStudio70 extends FirebaseFunctionsPlatform {
  SimuladorFunctionsStudio70() : super(null, 'us-central1');

  final llamadas = <String>[];
  final respuestas = <Completer<dynamic>>[];

  @override
  FirebaseFunctionsPlatform delegateFor({
    FirebaseApp? app,
    required String region,
  }) {
    return this;
  }

  @override
  HttpsCallablePlatform httpsCallable(
    String? origin,
    String name,
    HttpsCallableOptions options,
  ) {
    return SimuladorCallableStudio70(this, name, options);
  }
}

class SimuladorCallableStudio70 extends HttpsCallablePlatform {
  SimuladorCallableStudio70(
    this.simulador,
    this.nombre,
    HttpsCallableOptions options,
  ) : super(simulador, null, nombre, options, null);

  final SimuladorFunctionsStudio70 simulador;
  final String nombre;

  @override
  Future<dynamic> call([dynamic parameters]) {
    simulador.llamadas.add(nombre);

    final respuesta = Completer<dynamic>();
    simulador.respuestas.add(respuesta);

    return respuesta.future;
  }
}

class UsuarioValidoStudio70 extends Fake
    with MockPlatformInterfaceMixin
    implements UserPlatform {
  UsuarioValidoStudio70(this.identificador);

  final String identificador;

  @override
  String get uid => identificador;

  @override
  bool get isAnonymous => false;
}

class SimuladorSelectorStudio70 extends FilePickerPlatform {
  final pendiente = Completer<PlatformFile?>();
  int selecciones = 0;

  @override
  Future<PlatformFile?> pickFile({
    String? dialogTitle,
    String? initialDirectory,
    FileType type = FileType.any,
    List<String>? allowedExtensions,
    Function(FilePickerStatus)? onFileLoading,
    int compressionQuality = 0,
    AndroidOptions androidOptions = const AndroidOptions(),
    DarwinOptions darwinOptions = const DarwinOptions(),
    WindowsOptions windowsOptions = const WindowsOptions(),
    LinuxOptions linuxOptions = const LinuxOptions(),
    WebOptions webOptions = const WebOptions(),
  }) {
    selecciones++;
    return pendiente.future;
  }
}

final class ArchivoSimuladoStudio70 extends PlatformFile {
  int lecturas = 0;

  @override
  String get name => 'foto_prueba.png';

  @override
  Uri get uri => Uri.parse('file:///foto_prueba.png');

  @override
  Future<int?> length() async {
    lecturas++;
    throw StateError('No debe leer el archivo invalidado');
  }

  @override
  dynamic noSuchMethod(Invocation invocation) {
    lecturas++;
    throw StateError('Acceso inesperado al archivo');
  }
}

final class ArchivoLecturaStudio70 extends PlatformFile {
  final tamanoPendiente = Completer<int?>();
  int consultasTamano = 0;
  int lecturas = 0;

  @override
  String get name => 'foto_prueba.png';

  @override
  Uri get uri => Uri.parse('file:///foto_prueba.png');

  @override
  Future<int?> length() {
    consultasTamano++;
    return tamanoPendiente.future;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) {
    lecturas++;
    throw StateError('Lectura inesperada del archivo invalidado');
  }
}

final class ArchivoBytesStudio70 extends PlatformFile {
  final tamanoPendiente = Completer<int?>();
  final bloques = StreamController<Uint8List>();

  int consultasTamano = 0;
  int lecturas = 0;
  int cancelaciones = 0;

  ArchivoBytesStudio70() {
    bloques.onCancel = () {
      cancelaciones++;
    };
  }

  @override
  String get name => 'foto_prueba.png';

  @override
  Uri get uri => Uri.parse('file:///foto_prueba.png');

  @override
  Future<int?> length() {
    consultasTamano++;
    return tamanoPendiente.future;
  }

  @override
  Stream<Uint8List> readAsByteStream() {
    lecturas++;
    return bloques.stream;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) {
    throw StateError('Acceso inesperado al archivo simulado');
  }
}
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  TestFirebaseCoreHostApi.setUp(SimuladorFirebaseStudio70());

  test('Documentacion habilitada en proyecto local autorizado', () async {
    final app = await Firebase.initializeApp(
      name: 'prueba_documental_local',
      options: const FirebaseOptions(
        apiKey: 'clave-simulada',
        appId: 'app-simulada-local',
        messagingSenderId: '123456',
        projectId: 'demo-studio70-restauracion',
      ),
    );

    FirebaseConexiones.configurar(app);

    expect(const bool.fromEnvironment('USE_EMULATORS'), isTrue);
    expect(app.options.projectId, 'demo-studio70-restauracion');
    expect(FirebaseConexiones.entornoDocumentalLocal, isTrue);
    expect(FirebaseConexiones.documentacionHabilitada, isTrue);
    expect(
      FirebaseConexiones.verificarEntornoDocumental,
      returnsNormally,
    );
  });

  test('Documentacion bloqueada en proyecto no autorizado', () async {
    final app = await Firebase.initializeApp(
      name: 'prueba_documental_bloqueada',
      options: const FirebaseOptions(
        apiKey: 'clave-simulada',
        appId: 'app-simulada-bloqueada',
        messagingSenderId: '123456',
        projectId: 'proyecto-no-autorizado',
      ),
    );

    FirebaseConexiones.configurar(app);

    expect(app.options.projectId, 'proyecto-no-autorizado');
    expect(FirebaseConexiones.entornoDocumentalLocal, isFalse);
    expect(FirebaseConexiones.documentacionHabilitada, isFalse);
    expect(
      FirebaseConexiones.verificarEntornoDocumental,
      throwsStateError,
    );
  });

  test('Simulador Auth permite sesion ausente', () async {
    final simulador = SimuladorAuthStudio70();

    final anterior = FirebaseAuthPlatform.instance;

    try {
      FirebaseAuthPlatform.instance = simulador;

      expect(FirebaseAuthPlatform.instance, same(simulador));
      expect(simulador.currentUser, isNull);
      expect(await simulador.authStateChanges().first, isNull);
    } finally {
      FirebaseAuthPlatform.instance = anterior;
      await simulador.cambios.close();
    }
  });

  testWidgets(
    'Pantalla documental bloquea sesion ausente',
    (tester) async {
      final simulador = SimuladorAuthStudio70();
      final anterior = FirebaseAuthPlatform.instance;

      FirebaseAuthPlatform.instance = simulador;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_pantalla_sin_sesion',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-pantalla',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        });

        expect(app, isNotNull);

        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isTrue,
        );

        expect(FirebaseConexiones.auth.currentUser, isNull);

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(tester.takeException(), isNull);
      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        FirebaseAuthPlatform.instance = anterior;

        await tester.runAsync(() async {
          await simulador.cambios.close();
        });
      }
    },
  );

  testWidgets(
    'Pantalla documental bloquea sesion anonima',
    (tester) async {
      final simulador = SimuladorAuthStudio70();
      simulador.usuario = UsuarioAnonimoStudio70();

      final anterior = FirebaseAuthPlatform.instance;
      FirebaseAuthPlatform.instance = simulador;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_pantalla_anonima',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-anonima',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        });

        expect(app, isNotNull);
        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isTrue,
        );

        final usuario = FirebaseConexiones.auth.currentUser;

        expect(usuario, isNotNull);
        expect(usuario!.isAnonymous, isTrue);
        expect(usuario.uid, 'usuario-anonimo-simulado');

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(tester.takeException(), isNull);
      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        FirebaseAuthPlatform.instance = anterior;

        await tester.runAsync(() async {
          await simulador.cambios.close();
        });
      }
    },
  );

  test('Simulador Functions controla respuestas pendientes', () async {
    final simulador = SimuladorFunctionsStudio70();

    final anterior = FirebaseFunctionsPlatform.instance;

    try {
      FirebaseFunctionsPlatform.instance = simulador;

      expect(
        FirebaseFunctionsPlatform.instance,
        same(simulador),
      );

      final callable = simulador.httpsCallable(
        null,
        'consultarDocumentosMensajero',
        HttpsCallableOptions(),
      );

      final pendiente = callable.call(<String, dynamic>{});

      expect(
        simulador.llamadas,
        ['consultarDocumentosMensajero'],
      );

      expect(simulador.respuestas.length, 1);
      expect(simulador.respuestas.single.isCompleted, isFalse);

      simulador.respuestas.single.complete(
        <String, dynamic>{
          'documentos': <dynamic>[],
        },
      );

      expect(
        await pendiente,
        <String, dynamic>{
          'documentos': <dynamic>[],
        },
      );
    } finally {
      FirebaseFunctionsPlatform.instance = anterior;
    }
  });

  testWidgets(
    'Pantalla documental permite sesion valida',
    (tester) async {
      final auth = SimuladorAuthStudio70();
      final functions = SimuladorFunctionsStudio70();

      auth.usuario = UsuarioValidoStudio70('mensajero-simulado-a');

      final authAnterior = FirebaseAuthPlatform.instance;
      final functionsAnterior = FirebaseFunctionsPlatform.instance;

      FirebaseAuthPlatform.instance = auth;
      FirebaseFunctionsPlatform.instance = functions;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_pantalla_valida',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-valida',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        });

        expect(app, isNotNull);
        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isTrue,
        );

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        expect(
          FirebaseConexiones.auth.currentUser!.isAnonymous,
          isFalse,
        );

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(functions.respuestas.length, 1);
        expect(functions.respuestas.single.isCompleted, isFalse);

        functions.respuestas.single.complete(
          <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          },
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsNothing,
        );

        await _esperarContadorDocumental(tester, '0 de 7 documentos enviados');

        expect(
          find.text('0 de 7 documentos enviados'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsWidgets,
        );

        expect(functions.llamadas.length, 1);
        expect(tester.takeException(), isNull);

      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        for (final respuesta in functions.respuestas) {
          if (!respuesta.isCompleted) {
            respuesta.complete(
              <String, dynamic>{
                'documentos': <dynamic>[],
              },
            );
          }
        }

        await tester.pump();

        FirebaseAuthPlatform.instance = authAnterior;
        FirebaseFunctionsPlatform.instance = functionsAnterior;

        await tester.runAsync(() async {
          await auth.cambios.close();
        });
      }
    },
  );

  testWidgets(
    'Pantalla documental bloquea cambio de usuario durante consulta',
    (tester) async {
      final auth = SimuladorAuthStudio70();
      final functions = SimuladorFunctionsStudio70();

      auth.usuario = UsuarioValidoStudio70('mensajero-simulado-a');

      final authAnterior = FirebaseAuthPlatform.instance;
      final functionsAnterior = FirebaseFunctionsPlatform.instance;

      FirebaseAuthPlatform.instance = auth;
      FirebaseFunctionsPlatform.instance = functions;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_cambio_usuario_consulta',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-cambio-usuario',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        });

        expect(app, isNotNull);
        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isTrue,
        );

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 100));

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(functions.respuestas.length, 1);
        expect(functions.respuestas.single.isCompleted, isFalse);

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsNothing,
        );

        // Cambio de identidad con la consulta pendiente.
        auth.cambiarUsuario(
          UsuarioValidoStudio70('mensajero-simulado-b'),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-b',
        );

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(functions.respuestas.single.isCompleted, isFalse);

        // Llega la respuesta correspondiente al usuario anterior.
        functions.respuestas.single.complete(
          <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          }
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        // La respuesta anterior no debe reactivar la pantalla.
        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(tester.takeException(), isNull);

      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        for (final respuesta in functions.respuestas) {
          if (!respuesta.isCompleted) {
            respuesta.complete(
              <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          }
            );
          }
        }

        await tester.pump();

        FirebaseAuthPlatform.instance = authAnterior;
        FirebaseFunctionsPlatform.instance = functionsAnterior;

        await tester.runAsync(() async {
          await auth.cambios.close();
        });
      }
    },
  );


  testWidgets(
    'Pantalla documental bloquea cierre de sesion durante consulta',
    (tester) async {
      final auth = SimuladorAuthStudio70();
      final functions = SimuladorFunctionsStudio70();

      auth.usuario = UsuarioValidoStudio70('mensajero-simulado-a');

      final authAnterior = FirebaseAuthPlatform.instance;
      final functionsAnterior = FirebaseFunctionsPlatform.instance;

      FirebaseAuthPlatform.instance = auth;
      FirebaseFunctionsPlatform.instance = functions;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_cierre_sesion_consulta',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-cierre-sesion',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        });

        expect(app, isNotNull);
        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isTrue,
        );

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 100));

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(functions.respuestas.length, 1);
        expect(functions.respuestas.single.isCompleted, isFalse);

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsNothing,
        );

        // Cierre de sesion con la consulta pendiente.
        auth.cambiarUsuario(null);

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        expect(FirebaseConexiones.auth.currentUser, isNull);

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(functions.respuestas.single.isCompleted, isFalse);

        // Llega la respuesta correspondiente al usuario anterior.
        functions.respuestas.single.complete(
          <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          }
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        // La respuesta anterior no debe reactivar la pantalla.
        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(tester.takeException(), isNull);

      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        for (final respuesta in functions.respuestas) {
          if (!respuesta.isCompleted) {
            respuesta.complete(
              <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          }
            );
          }
        }

        await tester.pump();

        FirebaseAuthPlatform.instance = authAnterior;
        FirebaseFunctionsPlatform.instance = functionsAnterior;

        await tester.runAsync(() async {
          await auth.cambios.close();
        });
      }
    },
  );


  testWidgets(
    'Pantalla documental permanece bloqueada al regresar usuario original',
    (tester) async {
      final auth = SimuladorAuthStudio70();
      final functions = SimuladorFunctionsStudio70();

      auth.usuario = UsuarioValidoStudio70('mensajero-simulado-a');

      final authAnterior = FirebaseAuthPlatform.instance;
      final functionsAnterior = FirebaseFunctionsPlatform.instance;

      FirebaseAuthPlatform.instance = auth;
      FirebaseFunctionsPlatform.instance = functions;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_regreso_usuario_original',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-regreso-original',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        });

        expect(app, isNotNull);
        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isTrue,
        );

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 100));

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(functions.respuestas.length, 1);
        expect(functions.respuestas.single.isCompleted, isFalse);

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsNothing,
        );

        // Cambio de identidad con la consulta pendiente.
        auth.cambiarUsuario(
          UsuarioValidoStudio70('mensajero-simulado-b'),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-b',
        );

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(functions.respuestas.single.isCompleted, isFalse);

                // Regresa el usuario original antes de recibir su respuesta.
        auth.cambiarUsuario(
          UsuarioValidoStudio70('mensajero-simulado-a'),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        // La pantalla invalidada debe continuar bloqueada.
        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(functions.respuestas.single.isCompleted, isFalse);

        // Llega la respuesta correspondiente al usuario anterior.
        functions.respuestas.single.complete(
          <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          }
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        // La respuesta anterior no debe reactivar la pantalla.
        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(tester.takeException(), isNull);

      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        for (final respuesta in functions.respuestas) {
          if (!respuesta.isCompleted) {
            respuesta.complete(
              <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          }
            );
          }
        }

        await tester.pump();

        FirebaseAuthPlatform.instance = authAnterior;
        FirebaseFunctionsPlatform.instance = functionsAnterior;

        await tester.runAsync(() async {
          await auth.cambios.close();
        });
      }
    },
  );


  testWidgets(
    'Documento existente control positivo',
    (tester) async {
      final auth = SimuladorAuthStudio70();
      final functions = SimuladorFunctionsStudio70();

      auth.usuario = UsuarioValidoStudio70('mensajero-simulado-a');

      final authAnterior = FirebaseAuthPlatform.instance;
      final functionsAnterior = FirebaseFunctionsPlatform.instance;

      FirebaseAuthPlatform.instance = auth;
      FirebaseFunctionsPlatform.instance = functions;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_documento_existente_control',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-documento-control',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        });

        expect(app, isNotNull);
        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isTrue,
        );

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        expect(
          FirebaseConexiones.auth.currentUser!.isAnonymous,
          isFalse,
        );

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(functions.respuestas.length, 1);
        expect(functions.respuestas.single.isCompleted, isFalse);

        functions.respuestas.single.complete(
          <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 1,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': tipo.key == 'foto_perfil',
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': tipo.key == 'foto_perfil' ? 'aprobado' : 'sin_documento',
                  'versionId': tipo.key == 'foto_perfil' ? '12345678-1234-4234-8234-123456789abc' : null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': tipo.key == 'foto_perfil' ? 'almacenado' : null,
                  'formato': tipo.key == 'foto_perfil' ? 'image/jpeg' : null,
                  'tamano': tipo.key == 'foto_perfil' ? 1024 : null,
                  'estadoVencimiento': tipo.key == 'foto_perfil' ? 'sin_vencimiento' : 'sin_documento',
                  'diasRestantes': null,
                  'vigente': tipo.key == 'foto_perfil',
                  'fechaAlmacenamiento': tipo.key == 'foto_perfil' ? '2026-01-01T12:00:00Z' : null,
                },
            ],
          },
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsNothing,
        );

        await _esperarContadorDocumental(tester, '1 de 7 documentos enviados');

        expect(
          find.text('1 de 7 documentos enviados'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsWidgets,
        );

        expect(find.text('Aprobado'), findsOneWidget);
        expect(functions.llamadas.length, 1);
        expect(tester.takeException(), isNull);

      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        for (final respuesta in functions.respuestas) {
          if (!respuesta.isCompleted) {
            respuesta.complete(
              <String, dynamic>{
                'documentos': <dynamic>[],
              },
            );
          }
        }

        await tester.pump();

        FirebaseAuthPlatform.instance = authAnterior;
        FirebaseFunctionsPlatform.instance = functionsAnterior;

        await tester.runAsync(() async {
          await auth.cambios.close();
        });
      }
    },
  );

  testWidgets(
    'Documento existente respuesta tardia bloqueada',
    (tester) async {
      final auth = SimuladorAuthStudio70();
      final functions = SimuladorFunctionsStudio70();

      auth.usuario = UsuarioValidoStudio70('mensajero-simulado-a');

      final authAnterior = FirebaseAuthPlatform.instance;
      final functionsAnterior = FirebaseFunctionsPlatform.instance;

      FirebaseAuthPlatform.instance = auth;
      FirebaseFunctionsPlatform.instance = functions;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_documento_existente_tardio',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-documento-tardio',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        });

        expect(app, isNotNull);
        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isTrue,
        );

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 100));

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(functions.respuestas.length, 1);
        expect(functions.respuestas.single.isCompleted, isFalse);

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsNothing,
        );

        // Cambio de identidad con la consulta pendiente.
        auth.cambiarUsuario(
          UsuarioValidoStudio70('mensajero-simulado-b'),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-b',
        );

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(functions.respuestas.single.isCompleted, isFalse);

        // Llega la respuesta correspondiente al usuario anterior.
        functions.respuestas.single.complete(
          <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 1,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': tipo.key == 'foto_perfil',
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': tipo.key == 'foto_perfil' ? 'aprobado' : 'sin_documento',
                  'versionId': tipo.key == 'foto_perfil' ? '12345678-1234-4234-8234-123456789abc' : null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': tipo.key == 'foto_perfil' ? 'almacenado' : null,
                  'formato': tipo.key == 'foto_perfil' ? 'image/jpeg' : null,
                  'tamano': tipo.key == 'foto_perfil' ? 1024 : null,
                  'estadoVencimiento': tipo.key == 'foto_perfil' ? 'sin_vencimiento' : 'sin_documento',
                  'diasRestantes': null,
                  'vigente': tipo.key == 'foto_perfil',
                  'fechaAlmacenamiento': tipo.key == 'foto_perfil' ? '2026-01-01T12:00:00Z' : null,
                },
            ],
          }
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        // La respuesta anterior no debe reactivar la pantalla.
        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

                expect(
          find.text('1 de 7 documentos enviados'),
          findsNothing,
        );

        expect(
          find.text('Aprobado'),
          findsNothing,
        );

        expect(tester.takeException(), isNull);

      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        for (final respuesta in functions.respuestas) {
          if (!respuesta.isCompleted) {
            respuesta.complete(
              <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 1,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': tipo.key == 'foto_perfil',
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': tipo.key == 'foto_perfil' ? 'aprobado' : 'sin_documento',
                  'versionId': tipo.key == 'foto_perfil' ? '12345678-1234-4234-8234-123456789abc' : null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': tipo.key == 'foto_perfil' ? 'almacenado' : null,
                  'formato': tipo.key == 'foto_perfil' ? 'image/jpeg' : null,
                  'tamano': tipo.key == 'foto_perfil' ? 1024 : null,
                  'estadoVencimiento': tipo.key == 'foto_perfil' ? 'sin_vencimiento' : 'sin_documento',
                  'diasRestantes': null,
                  'vigente': tipo.key == 'foto_perfil',
                  'fechaAlmacenamiento': tipo.key == 'foto_perfil' ? '2026-01-01T12:00:00Z' : null,
                },
            ],
          }
            );
          }
        }

        await tester.pump();

        FirebaseAuthPlatform.instance = authAnterior;
        FirebaseFunctionsPlatform.instance = functionsAnterior;

        await tester.runAsync(() async {
          await auth.cambios.close();
        });
      }
    },
  );


  testWidgets(
    'Proteccion adicional error autenticacion',
    (tester) async {
      final auth = SimuladorAuthStudio70();
      final functions = SimuladorFunctionsStudio70();

      auth.usuario = UsuarioValidoStudio70('mensajero-simulado-a');

      final authAnterior = FirebaseAuthPlatform.instance;
      final functionsAnterior = FirebaseFunctionsPlatform.instance;

      FirebaseAuthPlatform.instance = auth;
      FirebaseFunctionsPlatform.instance = functions;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_error_autenticacion',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-error-autenticacion',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        });

        expect(app, isNotNull);
        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isTrue,
        );

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 100));

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(functions.respuestas.length, 1);
        expect(functions.respuestas.single.isCompleted, isFalse);

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsNothing,
        );

        // Error del flujo de autenticacion con consulta pendiente.
        auth.cambios.addError(StateError('Error de autenticacion simulado'));

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        expect(FirebaseConexiones.auth.currentUser!.uid, 'mensajero-simulado-a');

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(functions.respuestas.single.isCompleted, isFalse);

        // Llega la respuesta correspondiente al usuario anterior.
        functions.respuestas.single.complete(
          <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 1,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': tipo.key == 'foto_perfil',
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': tipo.key == 'foto_perfil' ? 'aprobado' : 'sin_documento',
                  'versionId': tipo.key == 'foto_perfil' ? '12345678-1234-4234-8234-123456789abc' : null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': tipo.key == 'foto_perfil' ? 'almacenado' : null,
                  'formato': tipo.key == 'foto_perfil' ? 'image/jpeg' : null,
                  'tamano': tipo.key == 'foto_perfil' ? 1024 : null,
                  'estadoVencimiento': tipo.key == 'foto_perfil' ? 'sin_vencimiento' : 'sin_documento',
                  'diasRestantes': null,
                  'vigente': tipo.key == 'foto_perfil',
                  'fechaAlmacenamiento': tipo.key == 'foto_perfil' ? '2026-01-01T12:00:00Z' : null,
                },
            ],
          }
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        // La respuesta anterior no debe reactivar la pantalla.
        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

                expect(
          find.text('1 de 7 documentos enviados'),
          findsNothing,
        );

        expect(
          find.text('Aprobado'),
          findsNothing,
        );

        expect(tester.takeException(), isNull);

      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        for (final respuesta in functions.respuestas) {
          if (!respuesta.isCompleted) {
            respuesta.complete(
              <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 1,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': tipo.key == 'foto_perfil',
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': tipo.key == 'foto_perfil' ? 'aprobado' : 'sin_documento',
                  'versionId': tipo.key == 'foto_perfil' ? '12345678-1234-4234-8234-123456789abc' : null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': tipo.key == 'foto_perfil' ? 'almacenado' : null,
                  'formato': tipo.key == 'foto_perfil' ? 'image/jpeg' : null,
                  'tamano': tipo.key == 'foto_perfil' ? 1024 : null,
                  'estadoVencimiento': tipo.key == 'foto_perfil' ? 'sin_vencimiento' : 'sin_documento',
                  'diasRestantes': null,
                  'vigente': tipo.key == 'foto_perfil',
                  'fechaAlmacenamiento': tipo.key == 'foto_perfil' ? '2026-01-01T12:00:00Z' : null,
                },
            ],
          }
            );
          }
        }

        await tester.pump();

        FirebaseAuthPlatform.instance = authAnterior;
        FirebaseFunctionsPlatform.instance = functionsAnterior;

        await tester.runAsync(() async {
          await auth.cambios.close();
        });
      }
    },
  );

  testWidgets(
    'Proteccion adicional cierre pantalla',
    (tester) async {
      final auth = SimuladorAuthStudio70();
      final functions = SimuladorFunctionsStudio70();

      auth.usuario = UsuarioValidoStudio70('mensajero-simulado-a');

      final authAnterior = FirebaseAuthPlatform.instance;
      final functionsAnterior = FirebaseFunctionsPlatform.instance;

      FirebaseAuthPlatform.instance = auth;
      FirebaseFunctionsPlatform.instance = functions;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_cierre_pantalla',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-cierre-pantalla',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        });

        expect(app, isNotNull);
        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isTrue,
        );

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 100));

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

        expect(functions.respuestas.length, 1);
        expect(functions.respuestas.single.isCompleted, isFalse);

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsNothing,
        );

                // Cerrar la pantalla con una consulta pendiente.
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        expect(
          find.byType(DocumentacionMensajero),
          findsNothing,
        );

        expect(functions.respuestas.single.isCompleted, isFalse);

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        // Llega la respuesta correspondiente al usuario anterior.
        functions.respuestas.single.complete(
          <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 1,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': tipo.key == 'foto_perfil',
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': tipo.key == 'foto_perfil' ? 'aprobado' : 'sin_documento',
                  'versionId': tipo.key == 'foto_perfil' ? '12345678-1234-4234-8234-123456789abc' : null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': tipo.key == 'foto_perfil' ? 'almacenado' : null,
                  'formato': tipo.key == 'foto_perfil' ? 'image/jpeg' : null,
                  'tamano': tipo.key == 'foto_perfil' ? 1024 : null,
                  'estadoVencimiento': tipo.key == 'foto_perfil' ? 'sin_vencimiento' : 'sin_documento',
                  'diasRestantes': null,
                  'vigente': tipo.key == 'foto_perfil',
                  'fechaAlmacenamiento': tipo.key == 'foto_perfil' ? '2026-01-01T12:00:00Z' : null,
                },
            ],
          }
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        // La respuesta anterior no debe reactivar la pantalla.
        expect(find.byType(DocumentacionMensajero), findsNothing);

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(
          functions.llamadas,
          ['consultarDocumentosMensajero'],
        );

                expect(
          find.text('1 de 7 documentos enviados'),
          findsNothing,
        );

        expect(
          find.text('Aprobado'),
          findsNothing,
        );

        expect(tester.takeException(), isNull);

      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        for (final respuesta in functions.respuestas) {
          if (!respuesta.isCompleted) {
            respuesta.complete(
              <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-simulado-a',
            'totalTipos': 7,
            'totalEnviados': 1,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': tipo.key == 'foto_perfil',
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': tipo.key == 'foto_perfil' ? 'aprobado' : 'sin_documento',
                  'versionId': tipo.key == 'foto_perfil' ? '12345678-1234-4234-8234-123456789abc' : null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': tipo.key == 'foto_perfil' ? 'almacenado' : null,
                  'formato': tipo.key == 'foto_perfil' ? 'image/jpeg' : null,
                  'tamano': tipo.key == 'foto_perfil' ? 1024 : null,
                  'estadoVencimiento': tipo.key == 'foto_perfil' ? 'sin_vencimiento' : 'sin_documento',
                  'diasRestantes': null,
                  'vigente': tipo.key == 'foto_perfil',
                  'fechaAlmacenamiento': tipo.key == 'foto_perfil' ? '2026-01-01T12:00:00Z' : null,
                },
            ],
          }
            );
          }
        }

        await tester.pump();

        FirebaseAuthPlatform.instance = authAnterior;
        FirebaseFunctionsPlatform.instance = functionsAnterior;

        await tester.runAsync(() async {
          await auth.cambios.close();
        });
      }
    },
  );


  testWidgets(
    'Proteccion adicional entorno no autorizado',
    (tester) async {
      final auth = SimuladorAuthStudio70();
      final functions = SimuladorFunctionsStudio70();

      auth.usuario = UsuarioValidoStudio70('mensajero-simulado-a');

      final authAnterior = FirebaseAuthPlatform.instance;
      final functionsAnterior = FirebaseFunctionsPlatform.instance;

      FirebaseAuthPlatform.instance = auth;
      FirebaseFunctionsPlatform.instance = functions;

      try {
        final app = await tester.runAsync(() async {
          return Firebase.initializeApp(
            name: 'prueba_pantalla_entorno_no_autorizado',
            options: const FirebaseOptions(
              apiKey: 'clave-simulada',
              appId: 'app-simulada-entorno-no-autorizado',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-no-autorizado',
            ),
          );
        });

        expect(app, isNotNull);

        FirebaseConexiones.configurar(app!);

        expect(
          FirebaseConexiones.documentacionHabilitada,
          isFalse,
        );

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          'mensajero-simulado-a',
        );

        expect(
          FirebaseConexiones.auth.currentUser!.isAnonymous,
          isFalse,
        );

        await tester.pumpWidget(
          MaterialApp(
            home: DocumentacionMensajero(),
          ),
        );

        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        expect(
          find.text('Debes iniciar sesi\u00f3n.'),
          findsOneWidget,
        );

        expect(
          find.text('Seleccionar documento'),
          findsNothing,
        );

        expect(
          find.text('0 de 7 documentos enviados'),
          findsNothing,
        );

        expect(functions.llamadas, isEmpty);
        expect(functions.respuestas, isEmpty);
        expect(tester.takeException(), isNull);

      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        for (final respuesta in functions.respuestas) {
          if (!respuesta.isCompleted) {
            respuesta.complete(<String, dynamic>{});
          }
        }

        await tester.pump();

        FirebaseAuthPlatform.instance = authAnterior;
        FirebaseFunctionsPlatform.instance = functionsAnterior;

        await tester.runAsync(() async {
          await auth.cambios.close();
        });
      }
    },
  );


  testWidgets('Cambio de sesion durante seleccion documental bloquea carga',
      (tester) async {
    final authAnterior = FirebaseAuthPlatform.instance;
    final functionsAnterior = FirebaseFunctionsPlatform.instance;
    final selectorAnterior = FilePickerPlatform.instance;

    final auth = SimuladorAuthStudio70();
    final functions = SimuladorFunctionsStudio70();
    final selector = SimuladorSelectorStudio70();
    final archivo = ArchivoSimuladoStudio70();

    auth.usuario = UsuarioValidoStudio70('mensajero-carga-a');

    FirebaseAuthPlatform.instance = auth;
    FirebaseFunctionsPlatform.instance = functions;
    FilePickerPlatform.instance = selector;

    try {
      final app = await tester.runAsync(() => Firebase.initializeApp(
        name: 'prueba_cambio_sesion_carga',
        options: const FirebaseOptions(
          apiKey: 'demo-api-key',
          appId: '1:123:web:studio70',
          messagingSenderId: '123',
          projectId: 'demo-studio70-restauracion',
        ),
      ));

      FirebaseConexiones.configurar(app!);

      expect(FirebaseConexiones.documentacionHabilitada, isTrue);

      await tester.pumpWidget(
        MaterialApp(home: DocumentacionMensajero()),
      );

      await tester.pump();

      expect(functions.llamadas, ['consultarDocumentosMensajero']);
      expect(functions.respuestas, hasLength(1));

      functions.respuestas.single.complete(
        <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-carga-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          },
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await _esperarContadorDocumental(tester, '0 de 7 documentos enviados');

      expect(find.text('0 de 7 documentos enviados'), findsOneWidget);

      final boton = find.text('Seleccionar documento').first;

      await tester.ensureVisible(boton);
      await tester.tap(boton);
      await tester.pump();

      expect(selector.selecciones, 1);
      expect(selector.pendiente.isCompleted, isFalse);

      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-carga-b'),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Debes iniciar sesión.'), findsOneWidget);

      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-carga-a'),
      );

      await tester.pump();

      selector.pendiente.complete(archivo);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(archivo.lecturas, 0);
      expect(find.text('Debes iniciar sesión.'), findsOneWidget);
      expect(find.text('Confirmar documento'), findsNothing);
      expect(find.text('Seleccionar documento'), findsNothing);
      expect(functions.llamadas, ['consultarDocumentosMensajero']);
      expect(tester.takeException(), isNull);
    } finally {
      await tester.pumpWidget(const SizedBox.shrink());

      if (!selector.pendiente.isCompleted) {
        selector.pendiente.complete(null);
      }

      for (final respuesta in functions.respuestas) {
        if (!respuesta.isCompleted) {
          respuesta.complete({'documentos': <dynamic>[]});
        }
      }

      await tester.pump();

      FirebaseAuthPlatform.instance = authAnterior;
      FirebaseFunctionsPlatform.instance = functionsAnterior;
      FilePickerPlatform.instance = selectorAnterior;

      await tester.runAsync(() => auth.cambios.close());
    }
  });


  testWidgets('Cambio de sesion durante consulta de tamano bloquea lectura documental',
      (tester) async {
    final authAnterior = FirebaseAuthPlatform.instance;
    final functionsAnterior = FirebaseFunctionsPlatform.instance;
    final selectorAnterior = FilePickerPlatform.instance;

    final auth = SimuladorAuthStudio70();
    final functions = SimuladorFunctionsStudio70();
    final selector = SimuladorSelectorStudio70();
    final archivo = ArchivoLecturaStudio70();

    auth.usuario = UsuarioValidoStudio70('mensajero-lectura-a');

    FirebaseAuthPlatform.instance = auth;
    FirebaseFunctionsPlatform.instance = functions;
    FilePickerPlatform.instance = selector;

    try {
      final app = await tester.runAsync(() => Firebase.initializeApp(
        name: 'prueba_cambio_sesion_tamano',
        options: const FirebaseOptions(
          apiKey: 'demo-api-key',
          appId: '1:123:web:studio70',
          messagingSenderId: '123',
          projectId: 'demo-studio70-restauracion',
        ),
      ));

      FirebaseConexiones.configurar(app!);

      expect(FirebaseConexiones.documentacionHabilitada, isTrue);

      await tester.pumpWidget(
        MaterialApp(home: DocumentacionMensajero()),
      );

      await tester.pump();

      expect(functions.llamadas, ['consultarDocumentosMensajero']);
      expect(functions.respuestas, hasLength(1));

      functions.respuestas.single.complete(
        <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-lectura-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          },
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await _esperarContadorDocumental(tester, '0 de 7 documentos enviados');

      expect(find.text('0 de 7 documentos enviados'), findsOneWidget);

      final boton = find.text('Seleccionar documento').first;

      await tester.ensureVisible(boton);
      await tester.tap(boton);
      await tester.pump();

      expect(selector.selecciones, 1);
      
      expect(selector.pendiente.isCompleted, isFalse);

      // El archivo se selecciona con una sesion valida.
      selector.pendiente.complete(archivo);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      // La consulta de tamano debe estar pendiente.
      expect(archivo.consultasTamano, 1);
      expect(archivo.tamanoPendiente.isCompleted, isFalse);
      expect(archivo.lecturas, 0);

      expect(find.text('Debes iniciar sesi\u00f3n.'), findsNothing);
      expect(find.text('Confirmar documento'), findsNothing);
      expect(functions.llamadas, ['consultarDocumentosMensajero']);


      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-lectura-b'),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Debes iniciar sesión.'), findsOneWidget);

      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-lectura-a'),
      );

      await tester.pump();

      archivo.tamanoPendiente.complete(1024);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(archivo.consultasTamano, 1);
      expect(archivo.lecturas, 0);
      expect(find.text('Debes iniciar sesión.'), findsOneWidget);
      expect(find.text('Confirmar documento'), findsNothing);
      expect(find.text('Seleccionar documento'), findsNothing);
      expect(functions.llamadas, ['consultarDocumentosMensajero']);
      expect(tester.takeException(), isNull);
    } finally {
      await tester.pumpWidget(const SizedBox.shrink());

      
      if (!archivo.tamanoPendiente.isCompleted) {
        archivo.tamanoPendiente.complete(1024);
      }

      if (!selector.pendiente.isCompleted) {
        selector.pendiente.complete(null);
      }

      for (final respuesta in functions.respuestas) {
        if (!respuesta.isCompleted) {
          respuesta.complete({'documentos': <dynamic>[]});
        }
      }

      await tester.pump();

      FirebaseAuthPlatform.instance = authAnterior;
      FirebaseFunctionsPlatform.instance = functionsAnterior;
      FilePickerPlatform.instance = selectorAnterior;

      await tester.runAsync(() => auth.cambios.close());
    }
  });


  testWidgets('Cambio de sesion durante lectura de bytes bloquea carga documental',
      (tester) async {
    final authAnterior = FirebaseAuthPlatform.instance;
    final functionsAnterior = FirebaseFunctionsPlatform.instance;
    final selectorAnterior = FilePickerPlatform.instance;

    final auth = SimuladorAuthStudio70();
    final functions = SimuladorFunctionsStudio70();
    final selector = SimuladorSelectorStudio70();
    final archivo = ArchivoBytesStudio70();

    auth.usuario = UsuarioValidoStudio70('mensajero-bytes-a');

    FirebaseAuthPlatform.instance = auth;
    FirebaseFunctionsPlatform.instance = functions;
    FilePickerPlatform.instance = selector;

    try {
      final app = await tester.runAsync(() => Firebase.initializeApp(
        name: 'prueba_cambio_sesion_bytes',
        options: const FirebaseOptions(
          apiKey: 'demo-api-key',
          appId: '1:123:web:studio70',
          messagingSenderId: '123',
          projectId: 'demo-studio70-restauracion',
        ),
      ));

      FirebaseConexiones.configurar(app!);

      expect(FirebaseConexiones.documentacionHabilitada, isTrue);

      await tester.pumpWidget(
        MaterialApp(home: DocumentacionMensajero()),
      );

      await tester.pump();

      expect(functions.llamadas, ['consultarDocumentosMensajero']);
      expect(functions.respuestas, hasLength(1));

      functions.respuestas.single.complete(
        <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-bytes-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          },
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await _esperarContadorDocumental(tester, '0 de 7 documentos enviados');

      expect(find.text('0 de 7 documentos enviados'), findsOneWidget);

      final boton = find.text('Seleccionar documento').first;

      await tester.ensureVisible(boton);
      await tester.tap(boton);
      await tester.pump();

      expect(selector.selecciones, 1);
      
      expect(selector.pendiente.isCompleted, isFalse);

      // El archivo se selecciona con una sesion valida.
      selector.pendiente.complete(archivo);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      // La consulta de tamano debe estar pendiente.
      expect(archivo.consultasTamano, 1);
      expect(archivo.tamanoPendiente.isCompleted, isFalse);
      expect(archivo.lecturas, 0);

      // Iniciar lectura con una sesion valida.
      archivo.tamanoPendiente.complete(16);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(archivo.lecturas, 1);
      expect(archivo.bloques.hasListener, isTrue);
      expect(archivo.cancelaciones, 0);

      // Primer bloque ficticio con firma PNG.
      archivo.bloques.add(
        Uint8List.fromList([137, 80, 78, 71, 13, 10, 26, 10]),
      );

      await tester.pump();

      expect(archivo.bloques.hasListener, isTrue);
      expect(archivo.cancelaciones, 0);
      expect(find.text('Confirmar documento'), findsNothing);

      expect(find.text('Debes iniciar sesi\u00f3n.'), findsNothing);
      expect(find.text('Confirmar documento'), findsNothing);
      expect(functions.llamadas, ['consultarDocumentosMensajero']);


      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-bytes-b'),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Debes iniciar sesión.'), findsOneWidget);

      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-bytes-a'),
      );

      await tester.pump();

      // Entregar bytes despues de invalidar la sesion.
      expect(archivo.bloques.hasListener, isTrue);

      archivo.bloques.add(
        Uint8List.fromList([0, 0, 0, 0, 0, 0, 0, 0]),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      // La lectura debe cancelarse sin esperar el fin del flujo.
      expect(archivo.consultasTamano, 1);
      expect(archivo.lecturas, 1);
      expect(archivo.cancelaciones, 1);
      expect(archivo.bloques.hasListener, isFalse);
      expect(find.text('Debes iniciar sesión.'), findsOneWidget);
      expect(find.text('Confirmar documento'), findsNothing);
      expect(find.text('Seleccionar documento'), findsNothing);
      expect(functions.llamadas, ['consultarDocumentosMensajero']);
      expect(tester.takeException(), isNull);
    } finally {
      await tester.pumpWidget(const SizedBox.shrink());

      
      if (!archivo.tamanoPendiente.isCompleted) {
        archivo.tamanoPendiente.complete(16);
      }

      if (!archivo.bloques.isClosed) {
        unawaited(archivo.bloques.close());
      }

      if (!selector.pendiente.isCompleted) {
        selector.pendiente.complete(null);
      }

      for (final respuesta in functions.respuestas) {
        if (!respuesta.isCompleted) {
          respuesta.complete({'documentos': <dynamic>[]});
        }
      }

      await tester.pump();

      FirebaseAuthPlatform.instance = authAnterior;
      FirebaseFunctionsPlatform.instance = functionsAnterior;
      FilePickerPlatform.instance = selectorAnterior;

      await tester.runAsync(() => auth.cambios.close());
    }
  });


  testWidgets('Cambio de sesion durante confirmacion bloquea envio documental',
      (tester) async {
    final authAnterior = FirebaseAuthPlatform.instance;
    final functionsAnterior = FirebaseFunctionsPlatform.instance;
    final selectorAnterior = FilePickerPlatform.instance;

    final auth = SimuladorAuthStudio70();
    final functions = SimuladorFunctionsStudio70();
    final selector = SimuladorSelectorStudio70();
    final archivo = ArchivoBytesStudio70();

    auth.usuario = UsuarioValidoStudio70('mensajero-confirmacion-a');

    FirebaseAuthPlatform.instance = auth;
    FirebaseFunctionsPlatform.instance = functions;
    FilePickerPlatform.instance = selector;

    try {
      final app = await tester.runAsync(() => Firebase.initializeApp(
        name: 'prueba_cambio_sesion_confirmacion',
        options: const FirebaseOptions(
          apiKey: 'demo-api-key',
          appId: '1:123:web:studio70',
          messagingSenderId: '123',
          projectId: 'demo-studio70-restauracion',
        ),
      ));

      FirebaseConexiones.configurar(app!);

      expect(FirebaseConexiones.documentacionHabilitada, isTrue);

      await tester.pumpWidget(
        MaterialApp(home: DocumentacionMensajero()),
      );

      await tester.pump();

      expect(functions.llamadas, ['consultarDocumentosMensajero']);
      expect(functions.respuestas, hasLength(1));

      functions.respuestas.single.complete(
        <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-confirmacion-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          },
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await _esperarContadorDocumental(tester, '0 de 7 documentos enviados');

      expect(find.text('0 de 7 documentos enviados'), findsOneWidget);

      final boton = find.text('Seleccionar documento').first;

      await tester.ensureVisible(boton);
      await tester.tap(boton);
      await tester.pump();

      expect(selector.selecciones, 1);
      
      expect(selector.pendiente.isCompleted, isFalse);

      // El archivo se selecciona con una sesion valida.
      selector.pendiente.complete(archivo);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      // La consulta de tamano debe estar pendiente.
      expect(archivo.consultasTamano, 1);
      expect(archivo.tamanoPendiente.isCompleted, isFalse);
      expect(archivo.lecturas, 0);

      // Iniciar lectura con una sesion valida.
      // Imagen PNG ficticia de un pixel.
      final contenido = Uint8List.fromList([
        137, 80, 78, 71, 13, 10, 26, 10,
        0, 0, 0, 13, 73, 72, 68, 82,
        0, 0, 0, 1, 0, 0, 0, 1,
        8, 6, 0, 0, 0, 31, 21, 196, 137,
        0, 0, 0, 13, 73, 68, 65, 84,
        8, 215, 99, 248, 207, 192, 240,
        31, 0, 5, 0, 1, 255, 137, 153,
        61, 29, 0, 0, 0, 0, 73, 69,
        78, 68, 174, 66, 96, 130,
      ]);

      archivo.tamanoPendiente.complete(contenido.length);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(archivo.lecturas, 1);
      expect(archivo.bloques.hasListener, isTrue);

      archivo.bloques.add(contenido);
      unawaited(archivo.bloques.close());

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      // Confirmar que el dialogo aparece con sesion valida.
      expect(find.text('Confirmar documento'), findsOneWidget);
      expect(find.text('Enviar'), findsOneWidget);
      expect(functions.llamadas, ['consultarDocumentosMensajero']);

      // Cambiar de identidad mientras el dialogo esta abierto.
      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-confirmacion-b'),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(
        FirebaseConexiones.auth.currentUser!.uid,
        'mensajero-confirmacion-b',
      );

      expect(functions.llamadas, ['consultarDocumentosMensajero']);

      // Regresar al usuario original no debe reactivar la pantalla.
      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-confirmacion-a'),
      );

      await tester.pump();

      expect(
        FirebaseConexiones.auth.currentUser!.uid,
        'mensajero-confirmacion-a',
      );

      // Si el dialogo sigue abierto, intentar confirmar.
      final enviar = find.text('Enviar');

      if (enviar.evaluate().isNotEmpty) {
        await tester.tap(enviar);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));
      }

      expect(find.text('Confirmar documento'), findsNothing);
      expect(find.text('Debes iniciar sesi\u00f3n.'), findsOneWidget);
      expect(find.text('Seleccionar documento'), findsNothing);
      expect(functions.llamadas, ['consultarDocumentosMensajero']);
      expect(functions.respuestas, hasLength(1));
      expect(tester.takeException(), isNull);

    } finally {
      await tester.pumpWidget(const SizedBox.shrink());

      
      if (!archivo.tamanoPendiente.isCompleted) {
        archivo.tamanoPendiente.complete(16);
      }

      if (!archivo.bloques.isClosed) {
        unawaited(archivo.bloques.close());
      }

      if (!selector.pendiente.isCompleted) {
        selector.pendiente.complete(null);
      }

      for (final respuesta in functions.respuestas) {
        if (!respuesta.isCompleted) {
          respuesta.complete({'documentos': <dynamic>[]});
        }
      }

      await tester.pump();

      FirebaseAuthPlatform.instance = authAnterior;
      FirebaseFunctionsPlatform.instance = functionsAnterior;
      FilePickerPlatform.instance = selectorAnterior;

      await tester.runAsync(() => auth.cambios.close());
    }
  });

  testWidgets('Cambio de sesion durante envio descarta respuesta documental',
      (tester) async {
    final authAnterior = FirebaseAuthPlatform.instance;
    final functionsAnterior = FirebaseFunctionsPlatform.instance;
    final selectorAnterior = FilePickerPlatform.instance;

    final auth = SimuladorAuthStudio70();
    final functions = SimuladorFunctionsStudio70();
    final selector = SimuladorSelectorStudio70();
    final archivo = ArchivoBytesStudio70();

    auth.usuario = UsuarioValidoStudio70('mensajero-envio-a');

    FirebaseAuthPlatform.instance = auth;
    FirebaseFunctionsPlatform.instance = functions;
    FilePickerPlatform.instance = selector;

    try {
      final app = await tester.runAsync(() => Firebase.initializeApp(
        name: 'prueba_cambio_sesion_envio',
        options: const FirebaseOptions(
          apiKey: 'demo-api-key',
          appId: '1:123:web:studio70',
          messagingSenderId: '123',
          projectId: 'demo-studio70-restauracion',
        ),
      ));

      FirebaseConexiones.configurar(app!);

      expect(FirebaseConexiones.documentacionHabilitada, isTrue);

      await tester.pumpWidget(
        MaterialApp(home: DocumentacionMensajero()),
      );

      await tester.pump();

      expect(functions.llamadas, ['consultarDocumentosMensajero']);
      expect(functions.respuestas, hasLength(1));

      functions.respuestas.single.complete(
        <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-envio-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          },
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await _esperarContadorDocumental(tester, '0 de 7 documentos enviados');

      expect(find.text('0 de 7 documentos enviados'), findsOneWidget);

      final boton = find.text('Seleccionar documento').first;

      await tester.ensureVisible(boton);
      await tester.tap(boton);
      await tester.pump();

      expect(selector.selecciones, 1);
      
      expect(selector.pendiente.isCompleted, isFalse);

      // El archivo se selecciona con una sesion valida.
      selector.pendiente.complete(archivo);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      // La consulta de tamano debe estar pendiente.
      expect(archivo.consultasTamano, 1);
      expect(archivo.tamanoPendiente.isCompleted, isFalse);
      expect(archivo.lecturas, 0);

      // Iniciar lectura con una sesion valida.
      // Imagen PNG ficticia de un pixel.
      final contenido = Uint8List.fromList([
        137, 80, 78, 71, 13, 10, 26, 10,
        0, 0, 0, 13, 73, 72, 68, 82,
        0, 0, 0, 1, 0, 0, 0, 1,
        8, 6, 0, 0, 0, 31, 21, 196, 137,
        0, 0, 0, 13, 73, 68, 65, 84,
        8, 215, 99, 248, 207, 192, 240,
        31, 0, 5, 0, 1, 255, 137, 153,
        61, 29, 0, 0, 0, 0, 73, 69,
        78, 68, 174, 66, 96, 130,
      ]);

      archivo.tamanoPendiente.complete(contenido.length);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(archivo.lecturas, 1);
      expect(archivo.bloques.hasListener, isTrue);

      archivo.bloques.add(contenido);
      unawaited(archivo.bloques.close());

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      // Confirmar que el dialogo aparece con sesion valida.
      expect(find.text('Confirmar documento'), findsOneWidget);
      expect(find.text('Enviar'), findsOneWidget);
      expect(functions.llamadas, ['consultarDocumentosMensajero']);

      // Confirmar el envio con una sesion valida.
      await tester.tap(find.text('Enviar'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Confirmar documento'), findsNothing);

      expect(functions.llamadas, [
        'consultarDocumentosMensajero',
        'subirDocumentoMensajero',
      ]);

      expect(functions.respuestas, hasLength(2));
      expect(functions.respuestas[1].isCompleted, isFalse);
      expect(find.text('Procesando...'), findsOneWidget);

      // Cambiar de identidad con la solicitud pendiente.
      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-envio-b'),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(
        FirebaseConexiones.auth.currentUser!.uid,
        'mensajero-envio-b',
      );

      expect(find.text('Debes iniciar sesi\u00f3n.'), findsOneWidget);
      expect(find.text('Seleccionar documento'), findsNothing);
      expect(find.text('Procesando...'), findsNothing);
      expect(functions.respuestas[1].isCompleted, isFalse);



      // Respuesta exitosa ficticia con el contrato real.
      functions.respuestas[1].complete(<String, dynamic>{
        'correcto': true,
        'mensajeroId': 'mensajero-envio-a',
        'tipo': 'foto_perfil',
        'versionId': '12345678-1234-4234-8234-123456789abc',
        'formato': 'image/jpeg',
        'tamano': 128,
        'estado': 'pendiente',
        'estadoAlmacenamiento': 'almacenado',
        'requiereVencimiento': false,
        'fechaVencimiento': null,
      });

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));

      expect(functions.respuestas[1].isCompleted, isTrue);
      expect(find.text('Debes iniciar sesi\u00f3n.'), findsOneWidget);
      expect(find.text('Seleccionar documento'), findsNothing);
      expect(find.text('1 de 7 documentos enviados'), findsNothing);
      expect(find.text('Pendiente de revision'), findsNothing);
      expect(find.text('Procesando...'), findsNothing);
      expect(find.byType(SnackBar), findsNothing);

      expect(functions.llamadas, [
        'consultarDocumentosMensajero',
        'subirDocumentoMensajero',
      ]);

      expect(functions.respuestas, hasLength(2));

      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-envio-a'),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(
        FirebaseConexiones.auth.currentUser!.uid,
        'mensajero-envio-a',
      );

      expect(find.text('Debes iniciar sesi\u00f3n.'), findsOneWidget);


      expect(find.text('Debes iniciar sesi\u00f3n.'), findsOneWidget);
      expect(find.text('Seleccionar documento'), findsNothing);
      expect(find.byType(SnackBar), findsNothing);

      final actualizar = tester.widget<IconButton>(
        find.byWidgetPredicate((widget) => widget is IconButton && widget.tooltip == 'Actualizar documentos'),
      );

      expect(actualizar.onPressed, isNull);

      expect(functions.llamadas, [
        'consultarDocumentosMensajero',
        'subirDocumentoMensajero',
      ]);

      expect(tester.takeException(), isNull);

    } finally {
      await tester.pumpWidget(const SizedBox.shrink());

      
      if (!archivo.tamanoPendiente.isCompleted) {
        archivo.tamanoPendiente.complete(16);
      }

      if (!archivo.bloques.isClosed) {
        unawaited(archivo.bloques.close());
      }

      if (!selector.pendiente.isCompleted) {
        selector.pendiente.complete(null);
      }

      for (final respuesta in functions.respuestas) {
        if (!respuesta.isCompleted) {
          respuesta.complete({'documentos': <dynamic>[]});
        }
      }

      await tester.pump();

      FirebaseAuthPlatform.instance = authAnterior;
      FirebaseFunctionsPlatform.instance = functionsAnterior;
      FilePickerPlatform.instance = selectorAnterior;

      await tester.runAsync(() => auth.cambios.close());
    }
  });

  testWidgets('Respuesta tardia documental no reactiva sesion original',
      (tester) async {
    final authAnterior = FirebaseAuthPlatform.instance;
    final functionsAnterior = FirebaseFunctionsPlatform.instance;
    final selectorAnterior = FilePickerPlatform.instance;

    final auth = SimuladorAuthStudio70();
    final functions = SimuladorFunctionsStudio70();
    final selector = SimuladorSelectorStudio70();
    final archivo = ArchivoBytesStudio70();

    auth.usuario = UsuarioValidoStudio70('mensajero-tardio-a');

    FirebaseAuthPlatform.instance = auth;
    FirebaseFunctionsPlatform.instance = functions;
    FilePickerPlatform.instance = selector;

    try {
      final app = await tester.runAsync(() => Firebase.initializeApp(
        name: 'prueba_respuesta_tardia_envio',
        options: const FirebaseOptions(
          apiKey: 'demo-api-key',
          appId: '1:123:web:studio70',
          messagingSenderId: '123',
          projectId: 'demo-studio70-restauracion',
        ),
      ));

      FirebaseConexiones.configurar(app!);

      expect(FirebaseConexiones.documentacionHabilitada, isTrue);

      await tester.pumpWidget(
        MaterialApp(home: DocumentacionMensajero()),
      );

      await tester.pump();

      expect(functions.llamadas, ['consultarDocumentosMensajero']);
      expect(functions.respuestas, hasLength(1));

      functions.respuestas.single.complete(
        <String, dynamic>{
            'correcto': true,
            'mensajeroId': 'mensajero-tardio-a',
            'totalTipos': 7,
            'totalEnviados': 0,
            'documentos': [
              for (final tipo in const <String, bool>{
                'foto_perfil': false,
                'cedula_frontal': false,
                'cedula_trasera': false,
                'licencia_conduccion': true,
                'tarjeta_propiedad': false,
                'soat': true,
                'tecnomecanica': true,
              }.entries)
                <String, dynamic>{
                  'tipo': tipo.key,
                  'existe': false,
                  'requiereVencimiento': tipo.value,
                  'motivoRechazo': null,
                  'estado': 'sin_documento',
                  'versionId': null,
                  'fechaVencimiento': null,
                  'estadoAlmacenamiento': null,
                  'formato': null,
                  'tamano': null,
                  'estadoVencimiento': 'sin_documento',
                  'diasRestantes': null,
                  'vigente': false,
                  'fechaAlmacenamiento': null,
                },
            ],
          },
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await _esperarContadorDocumental(tester, '0 de 7 documentos enviados');

      expect(find.text('0 de 7 documentos enviados'), findsOneWidget);

      final boton = find.text('Seleccionar documento').first;

      await tester.ensureVisible(boton);
      await tester.tap(boton);
      await tester.pump();

      expect(selector.selecciones, 1);
      
      expect(selector.pendiente.isCompleted, isFalse);

      // El archivo se selecciona con una sesion valida.
      selector.pendiente.complete(archivo);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      // La consulta de tamano debe estar pendiente.
      expect(archivo.consultasTamano, 1);
      expect(archivo.tamanoPendiente.isCompleted, isFalse);
      expect(archivo.lecturas, 0);

      // Iniciar lectura con una sesion valida.
      // Imagen PNG ficticia de un pixel.
      final contenido = Uint8List.fromList([
        137, 80, 78, 71, 13, 10, 26, 10,
        0, 0, 0, 13, 73, 72, 68, 82,
        0, 0, 0, 1, 0, 0, 0, 1,
        8, 6, 0, 0, 0, 31, 21, 196, 137,
        0, 0, 0, 13, 73, 68, 65, 84,
        8, 215, 99, 248, 207, 192, 240,
        31, 0, 5, 0, 1, 255, 137, 153,
        61, 29, 0, 0, 0, 0, 73, 69,
        78, 68, 174, 66, 96, 130,
      ]);

      archivo.tamanoPendiente.complete(contenido.length);

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(archivo.lecturas, 1);
      expect(archivo.bloques.hasListener, isTrue);

      archivo.bloques.add(contenido);
      unawaited(archivo.bloques.close());

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      // Confirmar que el dialogo aparece con sesion valida.
      expect(find.text('Confirmar documento'), findsOneWidget);
      expect(find.text('Enviar'), findsOneWidget);
      expect(functions.llamadas, ['consultarDocumentosMensajero']);

      // Confirmar el envio con una sesion valida.
      await tester.tap(find.text('Enviar'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Confirmar documento'), findsNothing);

      expect(functions.llamadas, [
        'consultarDocumentosMensajero',
        'subirDocumentoMensajero',
      ]);

      expect(functions.respuestas, hasLength(2));
      expect(functions.respuestas[1].isCompleted, isFalse);
      expect(find.text('Procesando...'), findsOneWidget);

      // Cambiar de identidad con la solicitud pendiente.
      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-tardio-b'),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(
        FirebaseConexiones.auth.currentUser!.uid,
        'mensajero-tardio-b',
      );

      expect(find.text('Debes iniciar sesi\u00f3n.'), findsOneWidget);
      expect(find.text('Seleccionar documento'), findsNothing);
      expect(find.text('Procesando...'), findsNothing);
      expect(functions.respuestas[1].isCompleted, isFalse);

      auth.cambiarUsuario(
        UsuarioValidoStudio70('mensajero-tardio-a'),
      );

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(
        FirebaseConexiones.auth.currentUser!.uid,
        'mensajero-tardio-a',
      );

      expect(find.text('Debes iniciar sesi\u00f3n.'), findsOneWidget);


      // Respuesta exitosa ficticia con el contrato real.
      functions.respuestas[1].complete(<String, dynamic>{
        'correcto': true,
        'mensajeroId': 'mensajero-tardio-a',
        'tipo': 'foto_perfil',
        'versionId': '12345678-1234-4234-8234-123456789abc',
        'formato': 'image/jpeg',
        'tamano': 128,
        'estado': 'pendiente',
        'estadoAlmacenamiento': 'almacenado',
        'requiereVencimiento': false,
        'fechaVencimiento': null,
      });

      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));

      expect(functions.respuestas[1].isCompleted, isTrue);
      expect(find.text('Debes iniciar sesi\u00f3n.'), findsOneWidget);
      expect(find.text('Seleccionar documento'), findsNothing);
      expect(find.text('1 de 7 documentos enviados'), findsNothing);
      expect(find.text('Pendiente de revision'), findsNothing);
      expect(find.text('Procesando...'), findsNothing);
      expect(find.byType(SnackBar), findsNothing);

      expect(functions.llamadas, [
        'consultarDocumentosMensajero',
        'subirDocumentoMensajero',
      ]);

      expect(functions.respuestas, hasLength(2));



      expect(find.text('Debes iniciar sesi\u00f3n.'), findsOneWidget);
      expect(find.text('Seleccionar documento'), findsNothing);
      expect(find.byType(SnackBar), findsNothing);

      final actualizar = tester.widget<IconButton>(
        find.byWidgetPredicate((widget) => widget is IconButton && widget.tooltip == 'Actualizar documentos'),
      );

      expect(actualizar.onPressed, isNull);

      expect(functions.llamadas, [
        'consultarDocumentosMensajero',
        'subirDocumentoMensajero',
      ]);

      expect(tester.takeException(), isNull);

    } finally {
      await tester.pumpWidget(const SizedBox.shrink());

      
      if (!archivo.tamanoPendiente.isCompleted) {
        archivo.tamanoPendiente.complete(16);
      }

      if (!archivo.bloques.isClosed) {
        unawaited(archivo.bloques.close());
      }

      if (!selector.pendiente.isCompleted) {
        selector.pendiente.complete(null);
      }

      for (final respuesta in functions.respuestas) {
        if (!respuesta.isCompleted) {
          respuesta.complete({'documentos': <dynamic>[]});
        }
      }

      await tester.pump();

      FirebaseAuthPlatform.instance = authAnterior;
      FirebaseFunctionsPlatform.instance = functionsAnterior;
      FilePickerPlatform.instance = selectorAnterior;

      await tester.runAsync(() => auth.cambios.close());
    }
  });
}

Future<void> _esperarContadorDocumental(
  WidgetTester tester,
  String texto,
) async {
  // Permite completar operaciones asincronas reales
  // sin alterar las expectativas de seguridad.
  await tester.runAsync(() async {
    await Future<void>.delayed(
      const Duration(milliseconds: 20),
    );
  });
  await tester.pump();

  for (
    var intento = 0;
    intento < 20 && find.text(texto).evaluate().isEmpty;
    intento++
  ) {
    await tester.runAsync(() async {
      await Future<void>.delayed(
        const Duration(milliseconds: 20),
      );
    });
    await tester.pump();
  }
}
