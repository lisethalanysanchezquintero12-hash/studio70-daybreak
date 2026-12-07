import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:cloud_functions_platform_interface/cloud_functions_platform_interface.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_core_platform_interface/test.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:studio70_prueba/firebase_conexiones.dart';
import 'package:studio70_prueba/gestion_mensajeros.dart';
import 'package:studio70_prueba/servicio_datos_privados.dart';

import 'seguridad_sesion_documental_test.dart'
    show
        SimuladorFirebaseStudio70,
        SimuladorAuthStudio70,
        SimuladorFunctionsStudio70,
        UsuarioValidoStudio70;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  TestFirebaseCoreHostApi.setUp(SimuladorFirebaseStudio70());

  const adminUid = GestionMensajeros.adminUid;
  const objetivo = 'mensajero-privado-simulado';

  const datosLectura = <String, dynamic>{
    'numeroCedula': '1234567890',
    'placa': 'ABC12D',
    'marca': 'MarcaSimulada',
    'referencia': 'ReferenciaSimulada',
    'modelo': 2024,
    'cilindraje': 125,
  };

  const datosEscritura = <String, String>{
    'numeroCedula': '1234567890',
    'placa': 'abc12d',
    'marca': 'MarcaSimulada',
    'referencia': 'ReferenciaSimulada',
    'modelo': '2024',
    'cilindraje': '125',
  };

  late SimuladorAuthStudio70 auth;
  late SimuladorFunctionsStudio70 functions;
  late FirebaseAuthPlatform authAnterior;
  late FirebaseFunctionsPlatform functionsAnterior;

  int secuencia = 0;

  setUp(() async {
    expect(const bool.fromEnvironment('USE_EMULATORS'), isTrue);

    authAnterior = FirebaseAuthPlatform.instance;
    functionsAnterior = FirebaseFunctionsPlatform.instance;

    auth = SimuladorAuthStudio70();
    functions = SimuladorFunctionsStudio70();

    auth.usuario = UsuarioValidoStudio70(adminUid);

    FirebaseAuthPlatform.instance = auth;
    FirebaseFunctionsPlatform.instance = functions;

    final app = await Firebase.initializeApp(
      name: 'seguridad_privada_${secuencia++}',
      options: const FirebaseOptions(
        apiKey: 'clave-simulada',
        appId: 'app-simulada-privada',
        messagingSenderId: '123456',
        projectId: 'demo-studio70-restauracion',
      ),
    );

    FirebaseConexiones.configurar(app);

    expect(FirebaseConexiones.entornoDocumentalLocal, isTrue);
    expect(FirebaseConexiones.documentacionHabilitada, isTrue);
    expect(FirebaseConexiones.auth.currentUser!.uid, adminUid);
  });

  tearDown(() async {
    try {
      for (final respuesta in functions.respuestas) {
        if (!respuesta.isCompleted) {
          respuesta.complete(<String, dynamic>{});
        }
      }

      await Future<void>.delayed(Duration.zero);
      await Future<void>.delayed(Duration.zero);
    } finally {
      FirebaseAuthPlatform.instance = authAnterior;
      FirebaseFunctionsPlatform.instance = functionsAnterior;
      await auth.cambios.close();
    }
  });

  Future<void> procesarEventos() async {
    await Future<void>.delayed(Duration.zero);
    await Future<void>.delayed(Duration.zero);
  }

  Future<void> esperarLlamada(String nombre) async {
    for (
      var intento = 0;
      intento < 100 && functions.respuestas.isEmpty;
      intento++
    ) {
      await Future<void>.delayed(
        const Duration(milliseconds: 10),
      );
    }

    expect(functions.llamadas, [nombre]);
    expect(functions.respuestas, hasLength(1));
    expect(functions.respuestas.single.isCompleted, isFalse);
  }

  Map<String, dynamic> respuestaLectura({
    String id = objetivo,
  }) {
    return <String, dynamic>{
      'correcto': true,
      'mensajeroId': id,
      'existe': true,
      'datos': Map<String, dynamic>.from(datosLectura),
    };
  }

  Map<String, dynamic> respuestaGuardado() {
    return <String, dynamic>{
      'correcto': true,
      'mensajeroId': objetivo,
    };
  }

  Future<Map<String, dynamic>?> consultar() {
    return ServicioDatosPrivados.consultar(
      mensajeroId: objetivo,
    );
  }

  Future<void> guardar() {
    return ServicioDatosPrivados.guardar(
      mensajeroId: objetivo,
      datos: datosEscritura,
    );
  }

  test('Administrador consulta datos privados validos', () async {
    final operacion = consultar();
    final comprobacion = expectLater(
      operacion,
      completion(equals(datosLectura)),
    );

    await esperarLlamada('consultarDatosPrivadosMensajero');

    functions.respuestas.single.complete(respuestaLectura());

    await comprobacion;
  });

  test('Administrador confirma guardado valido', () async {
    final operacion = guardar();
    final comprobacion = expectLater(operacion, completes);

    await esperarLlamada('guardarDatosPrivadosMensajero');

    functions.respuestas.single.complete(respuestaGuardado());

    await comprobacion;
  });

  test('Consulta sin sesion bloqueada antes de callable', () async {
    auth.cambiarUsuario(null);

    await expectLater(consultar(), throwsStateError);

    expect(functions.llamadas, isEmpty);
    expect(functions.respuestas, isEmpty);
  });

  test('Guardado sin sesion bloqueado antes de callable', () async {
    auth.cambiarUsuario(null);

    await expectLater(guardar(), throwsStateError);

    expect(functions.llamadas, isEmpty);
    expect(functions.respuestas, isEmpty);
  });

  test('Mensajero no consulta datos de otro usuario', () async {
    auth.cambiarUsuario(
      UsuarioValidoStudio70('mensajero-no-administrador'),
    );

    await expectLater(consultar(), throwsStateError);

    expect(functions.llamadas, isEmpty);
    expect(functions.respuestas, isEmpty);
  });

  test('Mensajero no puede guardar datos administrativos', () async {
    auth.cambiarUsuario(
      UsuarioValidoStudio70('mensajero-no-administrador'),
    );

    await expectLater(guardar(), throwsStateError);

    expect(functions.llamadas, isEmpty);
    expect(functions.respuestas, isEmpty);
  });

  test('Consulta pendiente rechazada al cerrar sesion', () async {
    final operacion = consultar();
    final comprobacion = expectLater(operacion, throwsStateError);

    await esperarLlamada('consultarDatosPrivadosMensajero');

    auth.cambiarUsuario(null);
    await procesarEventos();

    functions.respuestas.single.complete(respuestaLectura());

    await comprobacion;
  });

  test('Consulta pendiente rechazada al cambiar usuario', () async {
    final operacion = consultar();
    final comprobacion = expectLater(operacion, throwsStateError);

    await esperarLlamada('consultarDatosPrivadosMensajero');

    auth.cambiarUsuario(
      UsuarioValidoStudio70('otro-usuario'),
    );

    await procesarEventos();

    functions.respuestas.single.complete(respuestaLectura());

    await comprobacion;
  });

  test('Consulta invalidada no revive al regresar administrador', () async {
    final operacion = consultar();
    final comprobacion = expectLater(operacion, throwsStateError);

    await esperarLlamada('consultarDatosPrivadosMensajero');

    auth.cambiarUsuario(null);
    await procesarEventos();

    auth.cambiarUsuario(UsuarioValidoStudio70(adminUid));
    await procesarEventos();

    expect(FirebaseConexiones.auth.currentUser!.uid, adminUid);

    functions.respuestas.single.complete(respuestaLectura());

    await comprobacion;
  });

  test('Guardado pendiente rechaza cambio de usuario', () async {
    final operacion = guardar();
    final comprobacion = expectLater(operacion, throwsStateError);

    await esperarLlamada('guardarDatosPrivadosMensajero');

    auth.cambiarUsuario(
      UsuarioValidoStudio70('otro-usuario'),
    );

    await procesarEventos();

    functions.respuestas.single.complete(respuestaGuardado());

    await comprobacion;
  });

  test('Guardado invalidado no revive al regresar administrador', () async {
    final operacion = guardar();
    final comprobacion = expectLater(operacion, throwsStateError);

    await esperarLlamada('guardarDatosPrivadosMensajero');

    auth.cambiarUsuario(null);
    await procesarEventos();

    auth.cambiarUsuario(UsuarioValidoStudio70(adminUid));
    await procesarEventos();

    expect(FirebaseConexiones.auth.currentUser!.uid, adminUid);

    functions.respuestas.single.complete(respuestaGuardado());

    await comprobacion;
  });

  test('Consulta rechaza respuesta de otro mensajero', () async {
    final operacion = consultar();
    final comprobacion = expectLater(operacion, throwsStateError);

    await esperarLlamada('consultarDatosPrivadosMensajero');

    functions.respuestas.single.complete(
      respuestaLectura(id: 'mensajero-distinto'),
    );

    await comprobacion;
  });
}
