import 'dart:async';

import 'package:cloud_firestore_platform_interface/cloud_firestore_platform_interface.dart';
import 'package:cloud_firestore_platform_interface/src/pigeon/messages.pigeon.dart'
    show InternalSnapshotMetadata;
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_core_platform_interface/test.dart';
import 'package:firebase_core_platform_interface/firebase_core_platform_interface.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:cloud_firestore/cloud_firestore.dart' show Timestamp;
import 'package:flutter/services.dart' show PlatformViewCreatedCallback;
import 'package:google_maps_flutter_platform_interface/google_maps_flutter_platform_interface.dart'
    as mapas;
import 'package:studio70_prueba/firebase_conexiones.dart';
import 'package:studio70_prueba/mapa_rastreo_cliente.dart';

import 'seguridad_sesion_documental_test.dart'
    show
        SimuladorFirebaseStudio70,
        SimuladorAuthStudio70,
        UsuarioValidoStudio70;

class FirestoreGpsSimulado extends FirebaseFirestorePlatform {
  final consultas = <String>[];

  final canales = <String, StreamController<DocumentSnapshotPlatform>>{};

  StreamController<DocumentSnapshotPlatform> canal(String ruta) {
    return canales.putIfAbsent(
      ruta,
      () => StreamController<DocumentSnapshotPlatform>.broadcast(),
    );
  }

  @override
  FirebaseFirestorePlatform delegateFor({
    required FirebaseApp app,
    required String databaseId,
  }) {
    return this;
  }

  @override
  CollectionReferencePlatform collection(String collectionPath) {
    return ColeccionGpsSimulada(this, collectionPath);
  }

  @override
  DocumentReferencePlatform doc(String documentPath) {
    return DocumentoGpsSimulado(this, documentPath);
  }

  void emitir(
    String ruta,
    Map<String, dynamic> datos, {
    bool cache = false,
    bool pendientes = false,
  }) {
    canal(ruta).add(
      DocumentSnapshotPlatform(
        this,
        ruta,
        datos,
        InternalSnapshotMetadata(
          hasPendingWrites: pendientes,
          isFromCache: cache,
        ),
      ),
    );
  }

  Future<void> cerrar() async {
    for (final controlador in canales.values) {
      await controlador.close();
    }
  }
}

class ColeccionGpsSimulada extends CollectionReferencePlatform {
  ColeccionGpsSimulada(this.simulador, String ruta) : super(simulador, ruta);

  final FirestoreGpsSimulado simulador;

  @override
  DocumentReferencePlatform doc([String? path]) {
    if (path == null) {
      throw StateError('Documento sin identificador');
    }

    return DocumentoGpsSimulado(simulador, '${this.path}/$path');
  }
}

class DocumentoGpsSimulado extends DocumentReferencePlatform {
  DocumentoGpsSimulado(this.simulador, String ruta) : super(simulador, ruta);

  final FirestoreGpsSimulado simulador;

  @override
  Stream<DocumentSnapshotPlatform> snapshots({
    bool includeMetadataChanges = false,
    required ListenSource listenSource,
  }) {
    simulador.consultas.add(path);

    return simulador.canal(path).stream;
  }
}

class MapaVisualGpsSimulado extends mapas.GoogleMapsFlutterPlatform {
  @override
  Widget buildViewWithConfiguration(
    int creationId,
    PlatformViewCreatedCallback onPlatformViewCreated, {
    required mapas.MapWidgetConfiguration widgetConfiguration,
    mapas.MapConfiguration mapConfiguration = const mapas.MapConfiguration(),
    mapas.MapObjects mapObjects = const mapas.MapObjects(),
  }) {
    return const SizedBox.expand(key: ValueKey('mapa-gps-visual-simulado'));
  }

  @override
  void dispose({required int mapId}) {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setupFirebaseCoreMocks();

  TestFirebaseCoreHostApi.setUp(SimuladorFirebaseStudio70());

  const solicitud = 'solicitudes/servicio-gps-prueba';
  const ubicacion = 'ubicaciones_mensajeros/mensajero-gps-prueba';

  var secuencia = 0;

  final escenarios = [
    'Sin sesion',
    'Cierre de sesion',
    'Cambio de cuenta',
    'Regreso a cuenta original',
    'Solicitud de otro cliente',
    'Servicio entregado',
    'Servicio cancelado',
    'Solicitud desde cache',
    'Solicitud con escritura pendiente',
    'Consulta estable durante temporizador',
    'Visual GPS autorizado',
    'Visual GPS cierre de sesion',
    'Visual GPS cambio de cuenta',
    'Visual GPS cache',
    'Visual GPS escritura pendiente',
  ];

  for (final escenario in escenarios) {
    testWidgets(escenario, (tester) async {
      expect(const bool.fromEnvironment('USE_EMULATORS'), isTrue);

      final auth = SimuladorAuthStudio70();
      final firestore = FirestoreGpsSimulado();

      final pruebaVisual = escenario.startsWith('Visual GPS');
      final mapaAnterior = mapas.GoogleMapsFlutterPlatform.instance;

      final usuario = UsuarioValidoStudio70('cliente-gps-a');

      if (escenario != 'Sin sesion') {
        auth.usuario = usuario;
      }

      final app = await tester.runAsync(
        () => Firebase.initializeApp(
          name: 'gps_prueba_${secuencia++}',
          options: const FirebaseOptions(
            apiKey: 'clave-simulada',
            appId: 'app-gps-simulada',
            messagingSenderId: '123456',
            projectId: 'demo-studio70-restauracion',
          ),
        ),
      );

      await tester.runAsync(() async {
        final existeDefault = Firebase.apps.any(
          (aplicacion) => aplicacion.name == '[DEFAULT]',
        );

        if (!existeDefault) {
          await Firebase.initializeApp(
            options: const FirebaseOptions(
              apiKey: 'clave-default-simulada',
              appId: 'app-default-gps-simulada',
              messagingSenderId: '123456',
              projectId: 'demo-studio70-restauracion',
            ),
          );
        }

        expect(Firebase.app().options.projectId, 'demo-studio70-restauracion');
      });

      final authAnterior = FirebaseAuthPlatform.instance;
      final firestoreAnterior = FirebaseFirestorePlatform.instance;

      FirebaseAuthPlatform.instance = auth;
      FirebaseFirestorePlatform.instance = firestore;

      Future<void> actualizar() async {
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 100));
      }

      try {
        if (pruebaVisual) {
          mapas.GoogleMapsFlutterPlatform.instance = MapaVisualGpsSimulado();
        }

        FirebaseConexiones.configurar(app!);

        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: MapaRastreoCliente(codigo: 'servicio-gps-prueba'),
            ),
          ),
        );

        await actualizar();

        if (escenario == 'Sin sesion') {
          expect(firestore.consultas, isEmpty);
        } else {
          expect(firestore.consultas, contains(solicitud));

          if (escenario == 'Cierre de sesion') {
            auth.cambiarUsuario(null);
            await actualizar();
          }

          if (escenario == 'Cambio de cuenta' ||
              escenario == 'Regreso a cuenta original') {
            auth.cambiarUsuario(UsuarioValidoStudio70('cliente-gps-b'));

            await actualizar();

            if (escenario == 'Regreso a cuenta original') {
              auth.cambiarUsuario(usuario);
              await actualizar();
            }
          }

          final datos = <String, dynamic>{
            'usuarioId': escenario == 'Solicitud de otro cliente'
                ? 'otro-cliente'
                : 'cliente-gps-a',
            'mensajeroId': 'mensajero-gps-prueba',
            'estado': escenario == 'Servicio entregado'
                ? 'entregado'
                : escenario == 'Servicio cancelado'
                ? 'cancelado'
                : 'en_camino',
          };

          firestore.emitir(
            solicitud,
            datos,
            cache: escenario == 'Solicitud desde cache',
            pendientes: escenario == 'Solicitud con escritura pendiente',
          );

          await actualizar();

          if (pruebaVisual) {
            expect(firestore.consultas, contains(ubicacion));

            final datosGps = <String, dynamic>{
              'latitud': 6.25,
              'longitud': -75.56,
              'ultimaActualizacion': Timestamp.now(),
            };

            final vistaMapa = find.byKey(
              const ValueKey('mapa-gps-visual-simulado'),
            );

            expect(find.byType(GoogleMap), findsNothing);

            if (escenario == 'Visual GPS cache' ||
                escenario == 'Visual GPS escritura pendiente') {
              firestore.emitir(
                ubicacion,
                datosGps,
                cache: escenario == 'Visual GPS cache',
                pendientes: escenario == 'Visual GPS escritura pendiente',
              );

              await actualizar();

              expect(find.byType(GoogleMap), findsNothing);
              expect(vistaMapa, findsNothing);
            }

            firestore.emitir(ubicacion, datosGps);

            await actualizar();

            expect(find.byType(GoogleMap), findsOneWidget);
            expect(vistaMapa, findsOneWidget);

            final mapa = tester.widget<GoogleMap>(find.byType(GoogleMap));

            expect(mapa.initialCameraPosition.target.latitude, 6.25);

            expect(mapa.initialCameraPosition.target.longitude, -75.56);

            if (escenario == 'Visual GPS cierre de sesion') {
              auth.cambiarUsuario(null);
              await actualizar();

              expect(find.byType(GoogleMap), findsNothing);
              expect(vistaMapa, findsNothing);

              firestore.emitir(ubicacion, datosGps);
              await actualizar();

              expect(vistaMapa, findsNothing);
            }

            if (escenario == 'Visual GPS cambio de cuenta') {
              auth.cambiarUsuario(UsuarioValidoStudio70('cliente-gps-b'));

              await actualizar();

              expect(find.byType(GoogleMap), findsNothing);
              expect(vistaMapa, findsNothing);

              auth.cambiarUsuario(usuario);
              await actualizar();

              firestore.emitir(ubicacion, datosGps);
              await actualizar();

              expect(vistaMapa, findsNothing);
            }

            if (escenario == 'Visual GPS cache' ||
                escenario == 'Visual GPS escritura pendiente') {
              firestore.emitir(
                ubicacion,
                datosGps,
                cache: escenario == 'Visual GPS cache',
                pendientes: escenario == 'Visual GPS escritura pendiente',
              );

              await actualizar();

              expect(find.byType(GoogleMap), findsNothing);
              expect(vistaMapa, findsNothing);
            }
          } else if (escenario == 'Consulta estable durante temporizador') {
            expect(
              firestore.consultas.where((r) => r == solicitud),
              hasLength(1),
            );

            expect(
              firestore.consultas.where((r) => r == ubicacion),
              hasLength(1),
            );

            await tester.pump(const Duration(seconds: 5));
            await tester.pump(const Duration(seconds: 5));

            expect(
              firestore.consultas.where((r) => r == solicitud),
              hasLength(1),
            );

            expect(
              firestore.consultas.where((r) => r == ubicacion),
              hasLength(1),
            );
          } else {
            expect(firestore.consultas, isNot(contains(ubicacion)));
          }
        }

        if (!pruebaVisual) {
          expect(find.byType(GoogleMap), findsNothing);
        }
        expect(tester.takeException(), isNull);
      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();

        mapas.GoogleMapsFlutterPlatform.instance = mapaAnterior;
        FirebaseAuthPlatform.instance = authAnterior;
        FirebaseFirestorePlatform.instance = firestoreAnterior;

        await tester.runAsync(() async {
          await auth.cambios.close();
          await firestore.cerrar();
        });
      }
    });
  }
}
