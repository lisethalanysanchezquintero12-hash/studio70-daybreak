import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:studio70_prueba/chat_servicio.dart';

final _sid = List.filled(20, 'A').join();
const _uid = 'cliente_demo';
const _otro = 'mensajero_demo';
String _id(int n) => n.toRadixString(16).padLeft(64, '0');

EstadoChatServicio _estado({
  bool acepta = true,
  bool bloqueado = false,
  bool propio = false,
  String estado = 'asignado',
}) => EstadoChatServicio(
  servicioId: _sid,
  estadoServicio: estado,
  rol: 'cliente',
  versionNormas: 1,
  aceptaNormas: acepta,
  bloqueado: bloqueado,
  bloqueadoPorMi: propio,
  puedeEnviar:
      acepta && !bloqueado && estado != 'entregado' && estado != 'cancelado',
);

MensajeChatServicio _mensaje(int n, String texto, {bool propio = false}) =>
    MensajeChatServicio(
      id: _id(n),
      remitenteId: propio ? _uid : _otro,
      rolRemitente: propio ? 'cliente' : 'mensajero',
      texto: texto,
      secuencia: n,
      fecha: DateTime.utc(2026, 12, 27, 19, 40),
    );

class _Fake implements ChatServicioApi {
  final sesiones = StreamController<bool>.broadcast();
  final ventanas = StreamController<VentanaChatServicio>.broadcast();
  bool activa = true;
  EstadoChatServicio estado = _estado();
  bool fallarEnvio = false;
  final envios = <(String, String)>[];
  final reportes = <(String, String)>[];
  final bloqueos = <bool>[];
  final aceptaciones = <int>[];
  final paginas = <int>[];
  List<MensajeChatServicio> historia = [];

  @override
  String get uid => _uid;
  @override
  bool get sesionValida => activa;
  @override
  Stream<bool> get cambiosSesion => sesiones.stream;
  @override
  Future<EstadoChatServicio> consultarEstado() async => estado;
  @override
  Stream<VentanaChatServicio> observarMensajes() => ventanas.stream;
  @override
  Future<List<MensajeChatServicio>> anteriores(int secuencia) async {
    paginas.add(secuencia);
    return historia;
  }

  @override
  Future<void> aceptarNormas(int version) async {
    aceptaciones.add(version);
    estado = _estado();
  }

  @override
  Future<void> enviar(String idCliente, String texto) async {
    envios.add((idCliente, texto));
    if (fallarEnvio) throw StateError('Respuesta ficticia perdida');
  }

  @override
  Future<void> bloquear(bool valor) async {
    bloqueos.add(valor);
    estado = _estado(bloqueado: valor, propio: valor);
  }

  @override
  Future<void> reportar(String mensajeId, String motivo) async {
    reportes.add((mensajeId, motivo));
  }

  void emitir(List<MensajeChatServicio> mensajes, {bool confirmada = true}) {
    ventanas.add(VentanaChatServicio(confirmada, mensajes));
  }

  void cerrar() {
    activa = false;
    sesiones.add(false);
  }
}

Future<void> _montar(WidgetTester tester, _Fake fake) async {
  await tester.binding.setSurfaceSize(const Size(800, 1000));
  await tester.pumpWidget(
    MaterialApp(
      home: ChatServicioPage(servicioId: _sid, rol: 'cliente', api: fake),
    ),
  );
  await tester.pumpAndSettle();
  fake.emitir([]);
  await tester.pumpAndSettle();
}

Future<void> _cerrar(WidgetTester tester, _Fake fake) async {
  await tester.pumpWidget(const SizedBox.shrink());
  await fake.sesiones.close();
  await fake.ventanas.close();
  await tester.binding.setSurfaceSize(null);
}

Finder get _campo => find.byKey(const Key('chat_borrador'));
Finder get _enviar => find.byKey(const Key('chat_enviar'));

void main() {
  test('01 estado validado y contradicciones rechazadas', () {
    final m = <String, dynamic>{
      'exitoso': true,
      'servicioId': _sid,
      'estadoServicio': 'asignado',
      'rol': 'cliente',
      'versionNormas': 1,
      'aceptaNormas': true,
      'bloqueado': false,
      'bloqueadoPorMi': false,
      'puedeEnviar': true,
    };
    expect(EstadoChatServicio.fromJson(m).puedeEnviar, isTrue);
    expect(
      () => EstadoChatServicio.fromJson({...m, 'bloqueado': true}),
      throwsFormatException,
    );
    expect(
      () => EstadoChatServicio.fromJson({...m, 'estadoServicio': 'entregado'}),
      throwsFormatException,
    );
    expect(
      () => EstadoChatServicio.fromJson({...m, 'versionNormas': 2}),
      throwsFormatException,
    );
  });

  testWidgets('02 consentimiento explicito habilita el chat', (tester) async {
    final fake = _Fake()..estado = _estado(acepta: false);
    await _montar(tester, fake);
    expect(tester.widget<TextField>(_campo).enabled, isFalse);
    final aceptar = find.byKey(const Key('chat_aceptar_normas'));
    await tester.ensureVisible(aceptar);
    await tester.tap(aceptar);
    await tester.pumpAndSettle();
    expect(fake.aceptaciones, [1]);
    expect(tester.widget<TextField>(_campo).enabled, isTrue);
    await _cerrar(tester, fake);
  });

  testWidgets('03 envio y recepcion solo mediante ventana confirmada', (
    tester,
  ) async {
    final fake = _Fake();
    await _montar(tester, fake);
    await tester.enterText(_campo, 'Paquete listo');
    await tester.pumpAndSettle();
    expect(tester.widget<IconButton>(_enviar).onPressed, isNotNull);
    await tester.tap(_enviar);
    await tester.pumpAndSettle();
    expect(fake.envios.length, 1);
    expect(fake.envios.single.$2, 'Paquete listo');
    expect(find.text('Paquete listo'), findsNothing);
    fake.emitir([
      _mensaje(1, 'Paquete listo', propio: true),
      _mensaje(2, 'Voy en camino'),
    ]);
    await tester.pumpAndSettle();
    expect(find.text('Paquete listo'), findsOneWidget);
    expect(find.text('Voy en camino'), findsOneWidget);
    await _cerrar(tester, fake);
  });

  testWidgets('04 reintento conserva identificador y texto', (tester) async {
    final fake = _Fake()..fallarEnvio = true;
    await _montar(tester, fake);
    await tester.enterText(_campo, 'Mensaje a reintentar');
    await tester.pumpAndSettle();
    expect(tester.widget<IconButton>(_enviar).onPressed, isNotNull);
    await tester.tap(_enviar);
    await tester.pumpAndSettle();
    expect(fake.envios.length, 1);
    expect(tester.widget<TextField>(_campo).enabled, isFalse);
    expect(
      find.text('No pudimos confirmar el envío. Reintenta el mismo mensaje.'),
      findsOneWidget,
    );
    fake.fallarEnvio = false;
    await tester.pumpAndSettle();
    expect(tester.widget<IconButton>(_enviar).onPressed, isNotNull);
    await tester.tap(_enviar);
    await tester.pumpAndSettle();
    expect(fake.envios.length, 2);
    expect(fake.envios[0], fake.envios[1]);
    expect(tester.widget<TextField>(_campo).enabled, isTrue);
    await _cerrar(tester, fake);
  });

  testWidgets('05 bloqueo reversible y cierre en solo lectura', (tester) async {
    final fake = _Fake();
    await _montar(tester, fake);
    final menu = find.byKey(const Key('chat_menu_bloqueo'));
    await tester.tap(menu);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Bloquear participante'));
    await tester.pumpAndSettle();
    expect(fake.bloqueos, [true]);
    expect(tester.widget<TextField>(_campo).enabled, isFalse);
    await tester.tap(menu);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Desbloquear participante'));
    await tester.pumpAndSettle();
    expect(fake.bloqueos, [true, false]);
    expect(tester.widget<TextField>(_campo).enabled, isTrue);
    fake.estado = _estado(estado: 'entregado');
    await tester.tap(find.byKey(const Key('chat_actualizar')));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(_campo).enabled, isFalse);
    expect(
      find.text('Servicio finalizado. Conversación de solo lectura.'),
      findsOneWidget,
    );
    await _cerrar(tester, fake);
  });

  testWidgets('06 denunciar solo mensajes de la contraparte', (tester) async {
    final fake = _Fake();
    await _montar(tester, fake);
    fake.emitir([_mensaje(1, 'Propio', propio: true), _mensaje(2, 'Ajeno')]);
    await tester.pumpAndSettle();
    expect(find.byKey(Key('chat_reportar_${_id(1)}')), findsNothing);
    await tester.tap(find.byKey(Key('chat_reportar_${_id(2)}')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Acoso'));
    await tester.pumpAndSettle();
    expect(fake.reportes, [(_id(2), 'acoso')]);
    expect(find.text('Denuncia registrada.'), findsOneWidget);
    await _cerrar(tester, fake);
  });

  testWidgets('07 cache no visible y cierre de sesion descarta datos', (
    tester,
  ) async {
    final fake = _Fake();
    await _montar(tester, fake);
    fake.emitir([_mensaje(1, 'Privado')], confirmada: false);
    await tester.pumpAndSettle();
    expect(find.text('Privado'), findsNothing);
    expect(tester.widget<TextField>(_campo).enabled, isFalse);
    fake.emitir([_mensaje(1, 'Privado')]);
    await tester.pumpAndSettle();
    expect(find.text('Privado'), findsOneWidget);
    fake.cerrar();
    await tester.pump();
    fake.emitir([_mensaje(2, 'Respuesta tardía')]);
    await tester.pumpAndSettle();
    expect(find.text('Sesión de chat no disponible.'), findsOneWidget);
    expect(find.text('Privado'), findsNothing);
    expect(find.text('Respuesta tardía'), findsNothing);
    await _cerrar(tester, fake);
  });

  testWidgets('08 carga de mensajes anteriores sin duplicacion', (
    tester,
  ) async {
    final fake = _Fake()
      ..historia = [_mensaje(2, 'Anterior 2'), _mensaje(1, 'Anterior 1')];
    await _montar(tester, fake);
    fake.emitir([_mensaje(3, 'Reciente')]);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('chat_anteriores')));
    await tester.pumpAndSettle();
    expect(fake.paginas, [3]);
    fake.emitir([_mensaje(3, 'Reciente'), _mensaje(4, 'Nuevo')]);
    await tester.pumpAndSettle();
    expect(find.text('Anterior 1'), findsOneWidget);
    expect(find.text('Reciente'), findsOneWidget);
    expect(find.text('Nuevo'), findsOneWidget);
    await _cerrar(tester, fake);
  });
}
