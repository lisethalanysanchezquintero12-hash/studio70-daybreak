import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'firebase_conexiones.dart';

enum EstadoReporteChat { pendiente, confirmado, descartado }

extension EstadoReporteChatTexto on EstadoReporteChat {
  String get etiqueta => switch (this) {
    EstadoReporteChat.pendiente => 'Pendiente',
    EstadoReporteChat.confirmado => 'Confirmado',
    EstadoReporteChat.descartado => 'Descartado',
  };

  String get filtro => switch (this) {
    EstadoReporteChat.pendiente => 'Pendientes',
    EstadoReporteChat.confirmado => 'Confirmadas',
    EstadoReporteChat.descartado => 'Descartadas',
  };
}

Map<String, dynamic> _mapa(Object? v) {
  if (v is! Map) throw const FormatException('Respuesta inválida.');
  return Map<String, dynamic>.from(v);
}

String _texto(Object? v, {required int max}) {
  if (v is! String || v.isEmpty || v.length > max) {
    throw const FormatException('Texto inválido.');
  }
  return v;
}

String _idReporte(Object? v) {
  final id = _texto(v, max: 64);
  if (!RegExp(r'^[a-f0-9]{64}$').hasMatch(id)) {
    throw const FormatException('Identificador inválido.');
  }
  return id;
}

int _milisegundos(Object? v) {
  if (v is! num ||
      !v.isFinite ||
      v < 0 ||
      v > 8640000000000000 ||
      v != v.truncateToDouble()) {
    throw const FormatException('Fecha inválida.');
  }
  return v.toInt();
}

class ReporteChatResumen {
  const ReporteChatResumen({
    required this.id,
    required this.servicioId,
    required this.estado,
    required this.motivo,
    required this.fechaMs,
  });

  factory ReporteChatResumen.fromJson(Object? json) {
    final m = _mapa(json);
    final servicio = _texto(m['servicioId'], max: 20);
    final motivo = _texto(m['motivo'], max: 40);
    if (!RegExp(r'^[a-zA-Z0-9]{20}$').hasMatch(servicio) ||
        !const {
          'acoso',
          'amenaza',
          'spam',
          'contenido_inapropiado',
          'otro',
        }.contains(motivo)) {
      throw const FormatException('Reporte inválido.');
    }
    return ReporteChatResumen(
      id: _idReporte(m['reporteId']),
      servicioId: servicio,
      estado: EstadoReporteChat.values.byName(_texto(m['estado'], max: 20)),
      motivo: motivo,
      fechaMs: _milisegundos(m['fechaMs']),
    );
  }

  final String id;
  final String servicioId;
  final EstadoReporteChat estado;
  final String motivo;
  final int fechaMs;
}

class ResolucionChat {
  const ResolucionChat({
    required this.adminId,
    required this.nota,
    required this.fechaMs,
  });

  final String adminId;
  final String nota;
  final int fechaMs;
}

class ReporteChatDetalle {
  const ReporteChatDetalle({
    required this.resumen,
    required this.mensajeId,
    required this.denuncianteId,
    required this.denunciadoId,
    required this.texto,
    required this.rolRemitente,
    required this.fechaMensajeMs,
    required this.resolucion,
  });

  factory ReporteChatDetalle.fromJson(Object? json) {
    final m = _mapa(json);
    final resumen = ReporteChatResumen.fromJson(m);
    final rol = _texto(m['rolRemitente'], max: 20);
    if (!const {'cliente', 'mensajero'}.contains(rol)) {
      throw const FormatException('Rol inválido.');
    }
    final raw = m['resolucion'];
    ResolucionChat? resolucion;
    if (raw != null) {
      final r = _mapa(raw);
      resolucion = ResolucionChat(
        adminId: _texto(r['adminId'], max: 128),
        nota: _texto(r['nota'], max: 500),
        fechaMs: _milisegundos(r['fechaMs']),
      );
    }
    if ((resumen.estado == EstadoReporteChat.pendiente) !=
        (resolucion == null)) {
      throw const FormatException('Resolución inconsistente.');
    }
    return ReporteChatDetalle(
      resumen: resumen,
      mensajeId: _idReporte(m['mensajeId']),
      denuncianteId: _texto(m['denuncianteId'], max: 128),
      denunciadoId: _texto(m['denunciadoId'], max: 128),
      texto: _texto(m['texto'], max: 1000),
      rolRemitente: rol,
      fechaMensajeMs: _milisegundos(m['fechaMensajeMs']),
      resolucion: resolucion,
    );
  }

  final ReporteChatResumen resumen;
  final String mensajeId;
  final String denuncianteId;
  final String denunciadoId;
  final String texto;
  final String rolRemitente;
  final int fechaMensajeMs;
  final ResolucionChat? resolucion;
}

class PaginaReportesChat {
  const PaginaReportesChat(this.reportes, this.cursor);

  factory PaginaReportesChat.fromJson(Object? json) {
    final m = _mapa(json);
    final items = m['reportes'];
    if (m['exitoso'] != true || items is! List || items.length > 30) {
      throw const FormatException('Página inválida.');
    }
    final filas = items.map(ReporteChatResumen.fromJson).toList();
    final cursor = m['siguienteCursor'] == null
        ? null
        : _idReporte(m['siguienteCursor']);
    if (cursor != null && (filas.isEmpty || filas.last.id != cursor)) {
      throw const FormatException('Cursor inválido.');
    }
    return PaginaReportesChat(List.unmodifiable(filas), cursor);
  }

  final List<ReporteChatResumen> reportes;
  final String? cursor;
}

abstract class ModeracionChatServicio {
  bool get sesionValida;
  Stream<bool> get cambiosSesion;
  Future<PaginaReportesChat> listar(EstadoReporteChat estado, String? cursor);
  Future<ReporteChatDetalle> consultar(String id);
  Future<void> resolver(String id, EstadoReporteChat decision, String nota);
}

class ModeracionChatFirebase implements ModeracionChatServicio {
  static const _adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

  static bool get disponible =>
      FirebaseConexiones.entornoDocumentalLocal &&
      FirebaseConexiones.authLocalConfigurada &&
      FirebaseConexiones.auth.currentUser?.uid == _adminUid;

  @override
  bool get sesionValida => disponible;

  @override
  Stream<bool> get cambiosSesion => disponible
      ? FirebaseConexiones.auth.authStateChanges().map(
          (usuario) => usuario?.uid == _adminUid && disponible,
        )
      : Stream<bool>.value(false);

  Future<Map<String, dynamic>> _llamar(
    String nombre,
    Map<String, dynamic> datos,
  ) async {
    if (!sesionValida) throw StateError('Sesión no autorizada.');
    final respuesta = await FirebaseConexiones.funciones
        .httpsCallable(nombre)
        .call<dynamic>(datos);
    if (!sesionValida) throw StateError('Sesión finalizada.');
    final m = _mapa(respuesta.data);
    if (m['exitoso'] != true) {
      throw const FormatException('Operación inválida.');
    }
    return m;
  }

  @override
  Future<PaginaReportesChat> listar(
    EstadoReporteChat estado,
    String? cursor,
  ) async {
    final m = await _llamar('listarReportesChatAdmin', {
      'estado': estado.name,
      'limite': 20,
      'cursor': cursor,
    });
    final p = PaginaReportesChat.fromJson(m);
    if (p.reportes.any((r) => r.estado != estado)) {
      throw const FormatException('Filtro inconsistente.');
    }
    return p;
  }

  @override
  Future<ReporteChatDetalle> consultar(String id) async {
    final m = await _llamar('consultarReporteChatAdmin', {'reporteId': id});
    final r = ReporteChatDetalle.fromJson(m['reporte']);
    if (r.resumen.id != id) throw const FormatException('Reporte distinto.');
    return r;
  }

  @override
  Future<void> resolver(
    String id,
    EstadoReporteChat decision,
    String nota,
  ) async {
    if (decision == EstadoReporteChat.pendiente) {
      throw ArgumentError('Decisión inválida.');
    }
    final m = await _llamar('resolverReporteChatAdmin', {
      'reporteId': id,
      'decision': decision.name,
      'nota': nota,
    });
    if (m['reporteId'] != id ||
        m['estado'] != decision.name ||
        m['duplicado'] is! bool) {
      throw const FormatException('Resolución no verificable.');
    }
  }
}

class AccesoModeracionChatAdmin extends StatelessWidget {
  const AccesoModeracionChatAdmin({super.key});

  @override
  Widget build(BuildContext context) {
    if (!ModeracionChatFirebase.disponible) return const SizedBox.shrink();
    return FloatingActionButton.extended(
      heroTag: 'studio70DenunciasChatAdmin',
      icon: const Icon(Icons.report_outlined),
      label: const Text('Denuncias'),
      onPressed: () {
        Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => const ModeracionChatAdminPage(),
          ),
        );
      },
    );
  }
}

class ModeracionChatAdminPage extends StatefulWidget {
  const ModeracionChatAdminPage({super.key, this.servicio});

  final ModeracionChatServicio? servicio;

  @override
  State<ModeracionChatAdminPage> createState() =>
      _ModeracionChatAdminPageState();
}

class _ModeracionChatAdminPageState extends State<ModeracionChatAdminPage> {
  late final ModeracionChatServicio _servicio;
  StreamSubscription<bool>? _suscripcion;
  final _nota = TextEditingController();
  EstadoReporteChat _estado = EstadoReporteChat.pendiente;
  EstadoReporteChat? _decision;
  List<ReporteChatResumen> _reportes = [];
  String? _cursor;
  ReporteChatDetalle? _detalle;
  String? _error;
  bool _activa = false;
  bool _ocupada = false;
  bool _resultadoIncierto = false;
  int _generacion = 0;

  @override
  void initState() {
    super.initState();
    _servicio = widget.servicio ?? ModeracionChatFirebase();
    _activa = _servicio.sesionValida;
    _suscripcion = _servicio.cambiosSesion.listen((valida) {
      if (!valida) _revocar();
    }, onError: (Object _) => _revocar());
    if (_activa) unawaited(_cargar());
  }

  void _revocar() {
    if (!mounted || !_activa) return;
    setState(() {
      _generacion++;
      _activa = false;
      _ocupada = false;
      _reportes = [];
      _cursor = null;
      _detalle = null;
      _decision = null;
      _error = null;
      _nota.clear();
    });
  }

  bool _vigente(int g) =>
      mounted && _activa && _generacion == g && _servicio.sesionValida;

  Future<void> _ejecutar(
    Future<void> Function(int) accion,
    String error,
  ) async {
    if (!mounted || !_activa || _ocupada) return;
    if (!_servicio.sesionValida) {
      _revocar();
      return;
    }
    final g = ++_generacion;
    setState(() {
      _ocupada = true;
      _error = null;
    });
    try {
      await accion(g);
    } catch (_) {
      if (_vigente(g)) setState(() => _error = error);
    } finally {
      if (_vigente(g)) {
        setState(() => _ocupada = false);
      } else if (mounted && !_servicio.sesionValida) {
        _revocar();
      }
    }
  }

  Future<void> _cargar({bool reiniciar = true}) async {
    if (_ocupada || !_activa) return;
    if (reiniciar) {
      setState(() {
        _reportes = [];
        _cursor = null;
        _detalle = null;
        _decision = null;
        _resultadoIncierto = false;
        _nota.clear();
      });
    }
    final cursor = _cursor;
    await _ejecutar((g) async {
      final p = await _servicio.listar(_estado, cursor);
      if (!_vigente(g)) return;
      final ids = _reportes.map((r) => r.id).toSet();
      setState(() {
        _reportes = [..._reportes, ...p.reportes.where((r) => ids.add(r.id))];
        _cursor = p.cursor == cursor ? null : p.cursor;
      });
    }, 'No pudimos cargar las denuncias. Intenta de nuevo.');
  }

  Future<void> _abrir(String id) async {
    await _ejecutar((g) async {
      final d = await _servicio.consultar(id);
      if (!_vigente(g)) return;
      if (d.resumen.id != id) {
        throw const FormatException('Reporte distinto.');
      }
      setState(() {
        _detalle = d;
        _decision = null;
        _resultadoIncierto = false;
        _nota.clear();
      });
    }, 'No pudimos consultar la evidencia. Intenta de nuevo.');
  }

  Future<void> _guardar() async {
    final d = _detalle;
    final decision = _decision;
    final nota = _nota.text.trim();
    if (d == null ||
        d.resumen.estado != EstadoReporteChat.pendiente ||
        decision == null ||
        nota.isEmpty ||
        nota.length > 500 ||
        _resultadoIncierto ||
        _ocupada) {
      return;
    }
    await _ejecutar(
      (g) async {
        if (!_vigente(g)) return;
        setState(() => _resultadoIncierto = true);
        await _servicio.resolver(d.resumen.id, decision, nota);
        if (!_vigente(g)) return;
        final actual = await _servicio.consultar(d.resumen.id);
        if (!_vigente(g)) return;
        if (actual.resumen.id != d.resumen.id ||
            actual.resumen.estado != decision ||
            actual.resolucion == null) {
          throw const FormatException('Resolución no verificada.');
        }
        setState(() {
          _detalle = actual;
          _decision = null;
          _resultadoIncierto = false;
          _nota.clear();
        });
      },
      'No pudimos verificar el resultado. Actualiza la denuncia antes de resolver.',
    );
  }

  void _actualizar() {
    final d = _detalle;
    if (d == null) {
      unawaited(_cargar());
    } else {
      unawaited(_abrir(d.resumen.id));
    }
  }

  String _motivo(String motivo) => switch (motivo) {
    'acoso' => 'Acoso',
    'amenaza' => 'Amenaza',
    'spam' => 'Spam',
    'contenido_inapropiado' => 'Contenido inapropiado',
    _ => 'Otro',
  };

  String _fecha(int ms) {
    final f = DateTime.fromMillisecondsSinceEpoch(ms).toLocal();
    String dos(int n) => n.toString().padLeft(2, '0');
    return '${dos(f.day)}/${dos(f.month)}/${f.year} ${dos(f.hour)}:${dos(f.minute)}';
  }

  @override
  void dispose() {
    _generacion++;
    unawaited(_suscripcion?.cancel());
    _nota.dispose();
    super.dispose();
  }

  Widget _lista() => ListView(
    padding: const EdgeInsets.all(16),
    children: [
      DropdownButton<EstadoReporteChat>(
        key: const Key('moderacion_filtro'),
        isExpanded: true,
        value: _estado,
        items: [
          for (final e in EstadoReporteChat.values)
            DropdownMenuItem(value: e, child: Text(e.filtro)),
        ],
        onChanged: _ocupada
            ? null
            : (e) {
                if (e == null || e == _estado) return;
                setState(() => _estado = e);
                unawaited(_cargar());
              },
      ),
      if (!_ocupada && _reportes.isEmpty && _error == null)
        const Padding(
          padding: EdgeInsets.all(24),
          child: Text('No hay denuncias en este estado.'),
        ),
      for (final r in _reportes)
        Card(
          child: ListTile(
            key: Key('moderacion_reporte_${r.id}'),
            title: Text(_motivo(r.motivo)),
            subtitle: Text('${r.estado.etiqueta} · ${_fecha(r.fechaMs)}'),
            trailing: const Icon(Icons.chevron_right),
            enabled: !_ocupada,
            onTap: () => unawaited(_abrir(r.id)),
          ),
        ),
      if (_cursor != null)
        OutlinedButton(
          key: const Key('moderacion_mas'),
          onPressed: _ocupada
              ? null
              : () => unawaited(_cargar(reiniciar: false)),
          child: const Text('Cargar más'),
        ),
    ],
  );

  Widget _vistaDetalle(ReporteChatDetalle d) {
    final r = d.resumen;
    final resolucion = d.resolucion;
    final editable =
        !_ocupada &&
        !_resultadoIncierto &&
        r.estado == EstadoReporteChat.pendiente;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: _ocupada ? null : () => unawaited(_cargar()),
            icon: const Icon(Icons.arrow_back),
            label: const Text('Volver a denuncias'),
          ),
        ),
        Text(
          _motivo(r.motivo),
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        const SizedBox(height: 8),
        Text('Estado: ${r.estado.etiqueta}'),
        Text('Denunciado el ${_fecha(r.fechaMs)}'),
        const SizedBox(height: 12),
        SelectableText('Servicio: ${r.servicioId}'),
        SelectableText('Denunciante: ${d.denuncianteId}'),
        SelectableText('Denunciado: ${d.denunciadoId}'),
        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Mensaje denunciado · ${d.rolRemitente}'),
                const SizedBox(height: 4),
                Text(_fecha(d.fechaMensajeMs)),
                const Divider(),
                SelectableText(d.texto),
              ],
            ),
          ),
        ),
        if (resolucion != null) ...[
          const SizedBox(height: 16),
          Text(
            'Resolución: ${r.estado.etiqueta}',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          SelectableText(resolucion.nota),
          Text(_fecha(resolucion.fechaMs)),
          SelectableText('Administrador: ${resolucion.adminId}'),
        ],
        if (r.estado == EstadoReporteChat.pendiente) ...[
          const SizedBox(height: 16),
          const Text('Registrar decisión'),
          TextField(
            key: const Key('moderacion_nota'),
            controller: _nota,
            enabled: editable,
            maxLength: 500,
            maxLines: 3,
            decoration: const InputDecoration(
              labelText: 'Motivo de la decisión',
            ),
            onChanged: (_) => setState(() {}),
          ),
          Wrap(
            spacing: 8,
            children: [
              ChoiceChip(
                key: const Key('moderacion_confirmar'),
                label: const Text('Confirmar denuncia'),
                selected: _decision == EstadoReporteChat.confirmado,
                onSelected: editable
                    ? (v) => setState(() {
                        _decision = v ? EstadoReporteChat.confirmado : null;
                      })
                    : null,
              ),
              ChoiceChip(
                key: const Key('moderacion_descartar'),
                label: const Text('Descartar denuncia'),
                selected: _decision == EstadoReporteChat.descartado,
                onSelected: editable
                    ? (v) => setState(() {
                        _decision = v ? EstadoReporteChat.descartado : null;
                      })
                    : null,
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (_decision != null)
            const Text(
              'La decisión es definitiva. No suspende cuentas ni cancela servicios.',
            ),
          FilledButton(
            key: const Key('moderacion_guardar'),
            onPressed:
                editable && _decision != null && _nota.text.trim().isNotEmpty
                ? () => unawaited(_guardar())
                : null,
            child: const Text('Guardar decisión'),
          ),
        ],
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final d = _detalle;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Denuncias del chat'),
        actions: [
          IconButton(
            key: const Key('moderacion_actualizar'),
            tooltip: 'Actualizar',
            onPressed: _activa && !_ocupada ? _actualizar : null,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: !_activa || !_servicio.sesionValida
          ? const Center(child: Text('Sesión administrativa no disponible.'))
          : Column(
              children: [
                if (_ocupada) const LinearProgressIndicator(),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      _error!,
                      style: TextStyle(
                        color: Theme.of(context).colorScheme.error,
                      ),
                    ),
                  ),
                Expanded(child: d == null ? _lista() : _vistaDetalle(d)),
              ],
            ),
    );
  }
}
