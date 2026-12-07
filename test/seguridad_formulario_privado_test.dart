import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_core_platform_interface/test.dart';
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:cloud_functions_platform_interface/cloud_functions_platform_interface.dart';

import 'package:studio70_prueba/firebase_conexiones.dart';
import 'package:studio70_prueba/formulario_datos_privados.dart';
import 'package:studio70_prueba/gestion_mensajeros.dart';

import 'seguridad_sesion_documental_test.dart'
    show
        SimuladorFirebaseStudio70,
        SimuladorAuthStudio70,
        SimuladorFunctionsStudio70,
        UsuarioValidoStudio70,
        UsuarioAnonimoStudio70;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  TestFirebaseCoreHostApi.setUp(
    SimuladorFirebaseStudio70(),
  );

  const adminUid = GestionMensajeros.adminUid;
  const objetivo = 'mensajero-formulario-simulado';
  const nombre = 'Mensajero exclusivo de prueba';

  const datos = <String, dynamic>{
    'numeroCedula': '1234567890',
    'placa': 'ABC12D',
    'marca': 'MarcaSimulada',
    'referencia': 'ReferenciaSimulada',
    'modelo': 2024,
    'cilindraje': 125,
  };

  late SimuladorAuthStudio70 auth;
  late SimuladorFunctionsStudio70 functions;

  late FirebaseAuthPlatform authAnterior;
  late FirebaseFunctionsPlatform functionsAnterior;

  late GlobalKey<NavigatorState> navegador;

  bool? resultado;
  bool dialogoTerminado = false;

  int secuencia = 0;

  Future<void> preparar(
    WidgetTester tester,
    UserPlatform? usuario,
  ) async {
    expect(
      const bool.fromEnvironment('USE_EMULATORS'),
      isTrue,
    );

    authAnterior = FirebaseAuthPlatform.instance;
    functionsAnterior = FirebaseFunctionsPlatform.instance;

    auth = SimuladorAuthStudio70();
    functions = SimuladorFunctionsStudio70();

    auth.usuario = usuario;

    FirebaseAuthPlatform.instance = auth;
    FirebaseFunctionsPlatform.instance = functions;

    navegador = GlobalKey<NavigatorState>();

    resultado = null;
    dialogoTerminado = false;

    final app = await tester.runAsync(() async {
      return Firebase.initializeApp(
        name: 'formulario_seguro_${secuencia++}',
        options: const FirebaseOptions(
          apiKey: 'clave-simulada',
          appId: 'app-formulario-simulado',
          messagingSenderId: '123456',
          projectId: 'demo-studio70-restauracion',
        ),
      );
    });

    expect(app, isNotNull);

    FirebaseConexiones.configurar(app!);

    expect(
      FirebaseConexiones.entornoDocumentalLocal,
      isTrue,
    );

    expect(
      FirebaseConexiones.documentacionHabilitada,
      isTrue,
    );

    await tester.pumpWidget(
      MaterialApp(
        navigatorKey: navegador,
        home: Scaffold(
          body: Builder(
            builder: (context) {
              return Center(
                child: ElevatedButton(
                  onPressed: () async {
                    resultado = await showDialog<bool>(
                      context: context,
                      barrierDismissible: false,
                      builder: (_) {
                        return const FormularioDatosPrivados(
                          mensajeroId: objetivo,
                          nombre: nombre,
                        );
                      },
                    );

                    dialogoTerminado = true;
                  },
                  child: const Text('Abrir formulario'),
                ),
              );
            },
          ),
        ),
      ),
    );

    await tester.tap(find.text('Abrir formulario'));
    await tester.pump();
    await tester.pump(
      const Duration(milliseconds: 300),
    );
  }

  Future<void> procesar(
    WidgetTester tester,
  ) async {
    await tester.runAsync(() async {
      await Future<void>.delayed(
        const Duration(milliseconds: 20),
      );
    });

    await tester.pump();

    await tester.pump(
      const Duration(milliseconds: 20),
    );
  }

  Future<void> esperar(
    WidgetTester tester,
    bool Function() condicion,
  ) async {
    for (
      var intento = 0;
      intento < 50 && !condicion();
      intento++
    ) {
      await procesar(tester);
    }

    expect(
      condicion(),
      isTrue,
      reason: 'La condicion esperada no se cumplio',
    );
  }

  Future<void> esperarLlamadas(
    WidgetTester tester,
    List<String> nombres,
  ) async {
    await esperar(
      tester,
      () => functions.respuestas.length >= nombres.length,
    );

    expect(functions.llamadas, nombres);
    expect(functions.respuestas, hasLength(nombres.length));
    expect(functions.respuestas.last.isCompleted, isFalse);
  }

  Map<String, dynamic> respuestaLectura({
    String id = objetivo,
  }) {
    return <String, dynamic>{
      'correcto': true,
      'mensajeroId': id,
      'existe': true,
      'datos': Map<String, dynamic>.from(datos),
    };
  }

  Future<void> cargarDatos(
    WidgetTester tester,
  ) async {
    await esperarLlamadas(
      tester,
      ['consultarDatosPrivadosMensajero'],
    );

    functions.respuestas.single.complete(
      respuestaLectura(),
    );

    await esperar(
      tester,
      () => find.byType(TextFormField).evaluate().length == 6,
    );

    expect(find.byType(TextFormField), findsNWidgets(6));

    final valores = tester
        .widgetList<TextFormField>(
          find.byType(TextFormField),
        )
        .map((campo) => campo.controller!.text)
        .toList();

    expect(
      valores,
      [
        '1234567890',
        'ABC12D',
        'MarcaSimulada',
        'ReferenciaSimulada',
        '2024',
        '125',
      ],
    );

    final guardar = tester.widget<ElevatedButton>(
      find.widgetWithText(
        ElevatedButton,
        'Guardar datos',
      ),
    );

    expect(guardar.onPressed, isNotNull);
  }

  void verificarSinDatos() {
    expect(
      find.byType(TextFormField, skipOffstage: false),
      findsNothing,
    );

    expect(
      find.text(nombre, skipOffstage: false),
      findsNothing,
    );

    expect(
      find.text('1234567890', skipOffstage: false),
      findsNothing,
    );

    expect(
      find.text('ABC12D', skipOffstage: false),
      findsNothing,
    );

    expect(
      find.text('MarcaSimulada', skipOffstage: false),
      findsNothing,
    );

    expect(
      find.text('ReferenciaSimulada', skipOffstage: false),
      findsNothing,
    );

    expect(
      find.text('Guardar datos', skipOffstage: false),
      findsNothing,
    );
  }

  Future<void> verificarCierre(
    WidgetTester tester,
  ) async {
    await esperar(
      tester,
      () => find.byType(
        FormularioDatosPrivados,
        skipOffstage: false,
      ).evaluate().isEmpty,
    );

    await tester.pump(
      const Duration(milliseconds: 350),
    );

    verificarSinDatos();

    expect(dialogoTerminado, isTrue);
    expect(resultado, isNot(true));
    expect(tester.takeException(), isNull);
  }

  Future<void> limpiar(
    WidgetTester tester,
  ) async {
    try {
      await tester.pumpWidget(
        const SizedBox.shrink(),
      );

      await tester.pump();

      for (final respuesta in functions.respuestas) {
        if (!respuesta.isCompleted) {
          respuesta.complete(<String, dynamic>{});
        }
      }

      await procesar(tester);
      await procesar(tester);
    } finally {
      FirebaseAuthPlatform.instance = authAnterior;
      FirebaseFunctionsPlatform.instance = functionsAnterior;

      await tester.runAsync(() async {
        await auth.cambios.close();
      });
    }
  }

  testWidgets(
    'Administrador autorizado visualiza seis campos',
    (tester) async {
      try {
        await preparar(
          tester,
          UsuarioValidoStudio70(adminUid),
        );

        await cargarDatos(tester);

        expect(find.text(nombre), findsOneWidget);
        expect(tester.takeException(), isNull);
      } finally {
        await limpiar(tester);
      }
    },
  );

  testWidgets(
    'Formulario bloquea usuario sin sesion',
    (tester) async {
      try {
        await preparar(tester, null);

        await verificarCierre(tester);

        expect(functions.llamadas, isEmpty);
        expect(functions.respuestas, isEmpty);
      } finally {
        await limpiar(tester);
      }
    },
  );

  testWidgets(
    'Formulario bloquea usuario no administrador',
    (tester) async {
      try {
        await preparar(
          tester,
          UsuarioValidoStudio70('otro-usuario'),
        );

        await verificarCierre(tester);

        expect(functions.llamadas, isEmpty);
      } finally {
        await limpiar(tester);
      }
    },
  );

  testWidgets(
    'Formulario bloquea usuario anonimo',
    (tester) async {
      try {
        await preparar(
          tester,
          UsuarioAnonimoStudio70(),
        );

        await verificarCierre(tester);

        expect(functions.llamadas, isEmpty);
      } finally {
        await limpiar(tester);
      }
    },
  );

  testWidgets(
    'Formulario elimina datos al cerrar sesion',
    (tester) async {
      try {
        await preparar(
          tester,
          UsuarioValidoStudio70(adminUid),
        );

        await cargarDatos(tester);

        auth.cambiarUsuario(null);

        await verificarCierre(tester);

        expect(
          functions.llamadas,
          ['consultarDatosPrivadosMensajero'],
        );
      } finally {
        await limpiar(tester);
      }
    },
  );

  testWidgets(
    'Consulta pendiente no restaura datos privados',
    (tester) async {
      try {
        await preparar(
          tester,
          UsuarioValidoStudio70(adminUid),
        );

        await esperarLlamadas(
          tester,
          ['consultarDatosPrivadosMensajero'],
        );

        auth.cambiarUsuario(null);

        await verificarCierre(tester);

        functions.respuestas.single.complete(
          respuestaLectura(),
        );

        await procesar(tester);
        await procesar(tester);

        verificarSinDatos();

        expect(tester.takeException(), isNull);
      } finally {
        await limpiar(tester);
      }
    },
  );

  testWidgets(
    'Formulario invalidado no revive con mismo UID',
    (tester) async {
      try {
        await preparar(
          tester,
          UsuarioValidoStudio70(adminUid),
        );

        await esperarLlamadas(
          tester,
          ['consultarDatosPrivadosMensajero'],
        );

        auth.cambiarUsuario(null);
        auth.cambiarUsuario(
          UsuarioValidoStudio70(adminUid),
        );

        await verificarCierre(tester);

        expect(
          FirebaseConexiones.auth.currentUser!.uid,
          adminUid,
        );

        functions.respuestas.single.complete(
          respuestaLectura(),
        );

        await procesar(tester);
        await procesar(tester);

        verificarSinDatos();

        expect(functions.llamadas, hasLength(1));
        expect(tester.takeException(), isNull);
      } finally {
        await limpiar(tester);
      }
    },
  );

  testWidgets(
    'Cierre invalidado conserva otra ruta',
    (tester) async {
      try {
        await preparar(
          tester,
          UsuarioValidoStudio70(adminUid),
        );

        await cargarDatos(tester);

        unawaited(
          navegador.currentState!.push<void>(
            MaterialPageRoute<void>(
              builder: (_) => const Scaffold(
                body: Center(
                  child: Text('Ruta independiente'),
                ),
              ),
            ),
          ),
        );

        await tester.pump();

        await tester.pump(
          const Duration(milliseconds: 350),
        );

        expect(
          find.text('Ruta independiente'),
          findsOneWidget,
        );

        auth.cambiarUsuario(null);

        await verificarCierre(tester);

        expect(
          find.text('Ruta independiente'),
          findsOneWidget,
        );

        navegador.currentState!.pop();

        await tester.pump();

        await tester.pump(
          const Duration(milliseconds: 350),
        );

        expect(
          find.text('Abrir formulario'),
          findsOneWidget,
        );

        verificarSinDatos();
        expect(tester.takeException(), isNull);
      } finally {
        await limpiar(tester);
      }
    },
  );

  testWidgets(
    'Guardado pendiente no confirma exito sin sesion',
    (tester) async {
      try {
        await preparar(
          tester,
          UsuarioValidoStudio70(adminUid),
        );

        await cargarDatos(tester);

        await tester.tap(find.text('Guardar datos'));
        await tester.pump();

        await esperarLlamadas(
          tester,
          [
            'consultarDatosPrivadosMensajero',
            'guardarDatosPrivadosMensajero',
          ],
        );

        auth.cambiarUsuario(null);

        await verificarCierre(tester);

        functions.respuestas.last.complete(
          <String, dynamic>{
            'correcto': true,
            'mensajeroId': objetivo,
          },
        );

        await procesar(tester);
        await procesar(tester);

        verificarSinDatos();

        expect(resultado, isNot(true));
        expect(functions.llamadas, hasLength(2));
        expect(tester.takeException(), isNull);
      } finally {
        await limpiar(tester);
      }
    },
  );

  testWidgets(
    'Respuesta de otro mensajero no habilita formulario',
    (tester) async {
      try {
        await preparar(
          tester,
          UsuarioValidoStudio70(adminUid),
        );

        await esperarLlamadas(
          tester,
          ['consultarDatosPrivadosMensajero'],
        );

        functions.respuestas.single.complete(
          respuestaLectura(id: 'otro-mensajero'),
        );

        await esperar(
          tester,
          () => find.text(
            'Consultar nuevamente',
          ).evaluate().isNotEmpty,
        );

        expect(
          find.byType(TextFormField),
          findsNothing,
        );

        expect(
          find.text('1234567890'),
          findsNothing,
        );

        final guardar = tester.widget<ElevatedButton>(
          find.widgetWithText(
            ElevatedButton,
            'Guardar datos',
          ),
        );

        expect(guardar.onPressed, isNull);
        expect(functions.llamadas, hasLength(1));
        expect(tester.takeException(), isNull);
      } finally {
        await limpiar(tester);
      }
    },
  );
}
