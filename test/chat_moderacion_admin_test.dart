import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:studio70_prueba/chat_moderacion_admin.dart';

final _id1 = List.filled(64, 'a').join();
final _id2 = List.filled(64, 'b').join();
final _id3 = List.filled(64, 'c').join();
final _sid = List.filled(20, 'A').join();

ReporteChatResumen _resumen(String id, EstadoReporteChat estado) =>
    ReporteChatResumen(
      id: id,
      servicioId: _sid,
      estado: estado,
      motivo: 'acoso',
      fechaMs: 1760000000000,
    );

ReporteChatDetalle _detalle(
  String id,
  EstadoReporteChat estado, {
  String? nota,
}) => ReporteChatDetalle(
  resumen: _resumen(id, estado),
  mensajeId: _id3,
  denuncianteId: 'cliente_prueba',
  denunciadoId: 'mensajero_prueba',
  texto: 'Evidencia ficticia privada',
  rolRemitente: 'mensajero',
  fechaMensajeMs: 1760000000000,
  resolucion: nota == null
      ? null
      : ResolucionChat(
          adminId: 'admin_prueba',
          nota: nota,
          fechaMs: 1760000000001,
        ),
);

class _Fake implements ModeracionChatServicio {
  final stream = StreamController<bool>.broadcast();
  bool activa = true;
  bool fallarLista = false;
  Completer<ReporteChatDetalle>? esperaDetalle;
  EstadoReporteChat? decision;
  String? nota;
  int resoluciones = 0;
  final llamadas = <String?>[];

  @override
  bool get sesionValida => activa;

  @override
  Stream<bool> get cambiosSesion => stream.stream;

  @override
  Future<PaginaReportesChat> listar(
    EstadoReporteChat estado,
    String? cursor,
  ) async {
    llamadas.add(cursor);
    if (fallarLista) throw StateError('Error ficticio');
    if (estado != EstadoReporteChat.pendiente) {
      return PaginaReportesChat([_resumen(_id3, estado)], null);
    }
    if (cursor == null) {
      return PaginaReportesChat([_resumen(_id1, estado)], _id1);
    }
    return PaginaReportesChat([_resumen(_id2, estado)], null);
  }

  @override
  Future<ReporteChatDetalle> consultar(String id) async {
    if (esperaDetalle != null) return esperaDetalle!.future;
    return _detalle(id, decision ?? EstadoReporteChat.pendiente, nota: nota);
  }

  @override
  Future<void> resolver(
    String id,
    EstadoReporteChat decision,
    String nota,
  ) async {
    if (!activa) throw StateError('Sesión finalizada');
    resoluciones++;
    this.decision = decision;
    this.nota = nota;
  }

  void cerrarSesion() {
    activa = false;
    stream.add(false);
  }
}

Future<void> _montar(WidgetTester tester, _Fake fake) async {
  await tester.binding.setSurfaceSize(const Size(900, 1200));
  await tester.pumpWidget(
    MaterialApp(home: ModeracionChatAdminPage(servicio: fake)),
  );
  await tester.pumpAndSettle();
}

Future<void> _desmontar(WidgetTester tester, _Fake fake) async {
  await tester.pumpWidget(const SizedBox.shrink());
  await fake.stream.close();
  await tester.binding.setSurfaceSize(null);
}

void main() {
  test('01 parser rechaza pagina incoherente y conserva datos validos', () {
    final json = {
      'reporteId': _id1,
      'servicioId': _sid,
      'estado': 'pendiente',
      'motivo': 'acoso',
      'fechaMs': 1760000000000,
    };
    final pagina = PaginaReportesChat.fromJson({
      'exitoso': true,
      'reportes': [json],
      'siguienteCursor': _id1,
    });
    expect(pagina.reportes.single.id, _id1);
    expect(pagina.cursor, _id1);
    expect(
      () => PaginaReportesChat.fromJson({
        'exitoso': true,
        'reportes': [json],
        'siguienteCursor': _id2,
      }),
      throwsFormatException,
    );
    expect(
      () => ReporteChatResumen.fromJson({...json, 'reporteId': 'falso'}),
      throwsFormatException,
    );
  });

  testWidgets('02 lista, paginacion, filtro y ausencia de duplicados', (
    tester,
  ) async {
    final fake = _Fake();
    await _montar(tester, fake);
    expect(find.byKey(Key('moderacion_reporte_$_id1')), findsOneWidget);
    expect(find.text('Evidencia ficticia privada'), findsNothing);
    await tester.tap(find.byKey(const Key('moderacion_mas')));
    await tester.pumpAndSettle();
    expect(find.byKey(Key('moderacion_reporte_$_id1')), findsOneWidget);
    expect(find.byKey(Key('moderacion_reporte_$_id2')), findsOneWidget);
    expect(fake.llamadas, [null, _id1]);
    await tester.tap(find.byKey(const Key('moderacion_filtro')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirmadas').last);
    await tester.pumpAndSettle();
    expect(find.byKey(Key('moderacion_reporte_$_id1')), findsNothing);
    expect(find.byKey(Key('moderacion_reporte_$_id3')), findsOneWidget);
    await _desmontar(tester, fake);
  });

  testWidgets('03 evidencia, nota obligatoria y resolucion', (tester) async {
    final fake = _Fake();
    await _montar(tester, fake);
    await tester.tap(find.byKey(Key('moderacion_reporte_$_id1')));
    await tester.pumpAndSettle();
    expect(find.text('Evidencia ficticia privada'), findsOneWidget);
    final guardar = find.byKey(const Key('moderacion_guardar'));
    await tester.ensureVisible(guardar);
    expect(tester.widget<FilledButton>(guardar).onPressed, isNull);
    final nota = find.byKey(const Key('moderacion_nota'));
    await tester.ensureVisible(nota);
    await tester.enterText(nota, 'Revisión del administrador');
    await tester.pumpAndSettle();
    final confirmar = find.byKey(const Key('moderacion_confirmar'));
    await tester.ensureVisible(confirmar);
    await tester.tap(confirmar);
    await tester.pumpAndSettle();
    await tester.ensureVisible(guardar);
    await tester.tap(guardar);
    await tester.pumpAndSettle();
    expect(fake.resoluciones, 1);
    expect(fake.decision, EstadoReporteChat.confirmado);
    expect(find.text('Resolución: Confirmado'), findsOneWidget);
    expect(find.text('Revisión del administrador'), findsOneWidget);
    expect(find.byKey(const Key('moderacion_guardar')), findsNothing);
    await _desmontar(tester, fake);
  });

  testWidgets('04 cierre de sesion descarta respuesta privada tardia', (
    tester,
  ) async {
    final fake = _Fake();
    fake.esperaDetalle = Completer<ReporteChatDetalle>();
    await _montar(tester, fake);
    await tester.tap(find.byKey(Key('moderacion_reporte_$_id1')));
    await tester.pump();
    fake.cerrarSesion();
    await tester.pump();
    fake.esperaDetalle!.complete(_detalle(_id1, EstadoReporteChat.pendiente));
    await tester.pumpAndSettle();
    expect(find.text('Sesión administrativa no disponible.'), findsOneWidget);
    expect(find.text('Evidencia ficticia privada'), findsNothing);
    expect(find.byKey(Key('moderacion_reporte_$_id1')), findsNothing);
    await _desmontar(tester, fake);
  });

  testWidgets('05 error de carga y recuperacion explicita', (tester) async {
    final fake = _Fake()..fallarLista = true;
    await _montar(tester, fake);
    expect(
      find.text('No pudimos cargar las denuncias. Intenta de nuevo.'),
      findsOneWidget,
    );
    fake.fallarLista = false;
    await tester.tap(find.byKey(const Key('moderacion_actualizar')));
    await tester.pumpAndSettle();
    expect(find.byKey(Key('moderacion_reporte_$_id1')), findsOneWidget);
    await _desmontar(tester, fake);
  });
}
