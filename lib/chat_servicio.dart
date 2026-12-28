import 'dart:async';
import 'dart:math';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:material_ui/material_ui.dart';

import 'firebase_conexiones.dart';

const _estadosActivos = {'asignado', 'recogido', 'en_camino'};
const _estadosFinales = {'entregado', 'cancelado'};
const _rolesChat = {'cliente', 'mensajero'};
const motivosDenunciaChat = <String, String>{
  'acoso': 'Acoso',
  'amenaza': 'Amenaza',
  'spam': 'Spam',
  'contenido_inapropiado': 'Contenido inapropiado',
  'otro': 'Otro',
};

bool _idServicioValido(String v) => RegExp(r'^[a-zA-Z0-9]{20}$').hasMatch(v);
bool _idMensajeValido(String v) => RegExp(r'^[a-f0-9]{64}$').hasMatch(v);

Map<String, dynamic> _mapaChat(Object? v) {
  if (v is! Map) {
    throw const FormatException('Respuesta inválida.');
  }
  return Map<String, dynamic>.from(v);
}

String _cadenaChat(Object? v, int max) {
  if (v is! String || v.isEmpty || v.length > max) {
    throw const FormatException('Texto inválido.');
  }
  return v;
}

bool _booleanoChat(Object? v) {
  if (v is! bool) {
    throw const FormatException('Estado inválido.');
  }
  return v;
}

int _secuenciaChat(Object? v) {
  if (v is! num ||
      !v.isFinite ||
      v != v.truncateToDouble() ||
      v < 1 ||
      v > 500) {
    throw const FormatException('Secuencia inválida.');
  }
  return v.toInt();
}

class EstadoChatServicio {
  const EstadoChatServicio({
    required this.servicioId,
    required this.estadoServicio,
    required this.rol,
    required this.versionNormas,
    required this.aceptaNormas,
    required this.bloqueado,
    required this.bloqueadoPorMi,
    required this.puedeEnviar,
  });

  factory EstadoChatServicio.fromJson(Object? json) {
    final m = _mapaChat(json);
    final sid = _cadenaChat(m['servicioId'], 20);
    final estado = _cadenaChat(m['estadoServicio'], 20);
    final rol = _cadenaChat(m['rol'], 20);
    final acepta = _booleanoChat(m['aceptaNormas']);
    final bloqueado = _booleanoChat(m['bloqueado']);
    final propio = _booleanoChat(m['bloqueadoPorMi']);
    final envia = _booleanoChat(m['puedeEnviar']);
    if (m['exitoso'] != true ||
        !_idServicioValido(sid) ||
        !_rolesChat.contains(rol) ||
        m['versionNormas'] != 1 ||
        !(_estadosActivos.contains(estado) ||
            _estadosFinales.contains(estado)) ||
        (propio && !bloqueado) ||
        (envia &&
            (!acepta || bloqueado || !_estadosActivos.contains(estado)))) {
      throw const FormatException('Estado del chat inconsistente.');
    }
    return EstadoChatServicio(
      servicioId: sid,
      estadoServicio: estado,
      rol: rol,
      versionNormas: 1,
      aceptaNormas: acepta,
      bloqueado: bloqueado,
      bloqueadoPorMi: propio,
      puedeEnviar: envia,
    );
  }

  final String servicioId;
  final String estadoServicio;
  final String rol;
  final int versionNormas;
  final bool aceptaNormas;
  final bool bloqueado;
  final bool bloqueadoPorMi;
  final bool puedeEnviar;
  bool get finalizado => _estadosFinales.contains(estadoServicio);
}

class MensajeChatServicio {
  const MensajeChatServicio({
    required this.id,
    required this.remitenteId,
    required this.rolRemitente,
    required this.texto,
    required this.secuencia,
    required this.fecha,
  });

  factory MensajeChatServicio.fromDocument(String id, Object? json) {
    final m = _mapaChat(json);
    final rol = _cadenaChat(m['rolRemitente'], 20);
    final uid = _cadenaChat(m['remitenteId'], 128);
    final timestamp = m['fecha'];
    if (!_idMensajeValido(id) ||
        !_rolesChat.contains(rol) ||
        uid.contains('/') ||
        timestamp is! Timestamp) {
      throw const FormatException('Mensaje inválido.');
    }
    return MensajeChatServicio(
      id: id,
      remitenteId: uid,
      rolRemitente: rol,
      texto: _cadenaChat(m['texto'], 1000),
      secuencia: _secuenciaChat(m['secuencia']),
      fecha: timestamp.toDate(),
    );
  }

  final String id;
  final String remitenteId;
  final String rolRemitente;
  final String texto;
  final int secuencia;
  final DateTime fecha;
}

class VentanaChatServicio {
  const VentanaChatServicio(this.confirmada, this.mensajes);
  final bool confirmada;
  final List<MensajeChatServicio> mensajes;
}

abstract class ChatServicioApi {
  String get uid;
  bool get sesionValida;
  Stream<bool> get cambiosSesion;
  Future<EstadoChatServicio> consultarEstado();
  Stream<VentanaChatServicio> observarMensajes();
  Future<List<MensajeChatServicio>> anteriores(int secuencia);
  Future<void> aceptarNormas(int version);
  Future<void> enviar(String idCliente, String texto);
  Future<void> bloquear(bool valor);
  Future<void> reportar(String mensajeId, String motivo);
}

class ChatServicioFirebase implements ChatServicioApi {
  ChatServicioFirebase({required this.servicioId, required this.rol})
    : _uid = ChatServicioFirebase.disponible
          ? FirebaseConexiones.auth.currentUser?.uid
          : null;

  final String servicioId;
  final String rol;
  final String? _uid;

  static bool get disponible =>
      FirebaseConexiones.entornoDocumentalLocal &&
      FirebaseConexiones.authLocalConfigurada &&
      FirebaseConexiones.auth.currentUser != null &&
      FirebaseConexiones.auth.currentUser?.isAnonymous == false;

  @override
  String get uid => _uid ?? '';

  @override
  bool get sesionValida =>
      disponible &&
      _uid != null &&
      FirebaseConexiones.auth.currentUser?.uid == _uid &&
      _idServicioValido(servicioId) &&
      _rolesChat.contains(rol);

  @override
  Stream<bool> get cambiosSesion => sesionValida
      ? FirebaseConexiones.auth.authStateChanges().map(
          (u) => u?.uid == _uid && sesionValida,
        )
      : Stream<bool>.value(false);

  void _verificar() {
    if (!sesionValida) {
      throw StateError('Sesión no autorizada.');
    }
  }

  Future<Map<String, dynamic>> _llamar(
    String nombre,
    Map<String, dynamic> extra,
  ) async {
    _verificar();
    final respuesta = await FirebaseConexiones.funciones
        .httpsCallable(nombre)
        .call<dynamic>({'servicioId': servicioId, ...extra});
    _verificar();
    final m = _mapaChat(respuesta.data);
    if (m['exitoso'] != true) {
      throw const FormatException('Operación inválida.');
    }
    return m;
  }

  @override
  Future<EstadoChatServicio> consultarEstado() async {
    final m = await _llamar('consultarEstadoChatServicio', {});
    final e = EstadoChatServicio.fromJson(m);
    if (e.servicioId != servicioId || e.rol != rol) {
      throw const FormatException('Participante inconsistente.');
    }
    return e;
  }

  Query<Map<String, dynamic>> _consulta() {
    _verificar();
    return FirebaseConexiones.firestore
        .collection('chat_servicios_v1')
        .doc(servicioId)
        .collection('mensajes')
        .orderBy('secuencia', descending: true);
  }

  List<MensajeChatServicio> _leer(QuerySnapshot<Map<String, dynamic>> snap) {
    _verificar();
    final mensajes = snap.docs
        .map((d) => MensajeChatServicio.fromDocument(d.id, d.data()))
        .toList();
    if (mensajes.length > 50 ||
        mensajes.map((m) => m.secuencia).toSet().length != mensajes.length) {
      throw const FormatException('Página de mensajes inválida.');
    }
    return List.unmodifiable(mensajes);
  }

  @override
  Stream<VentanaChatServicio> observarMensajes() =>
      _consulta().limit(50).snapshots(includeMetadataChanges: true).map((snap) {
        _verificar();
        if (snap.metadata.isFromCache || snap.metadata.hasPendingWrites) {
          return const VentanaChatServicio(false, []);
        }
        return VentanaChatServicio(true, _leer(snap));
      });

  @override
  Future<List<MensajeChatServicio>> anteriores(int secuencia) async {
    final snap = await _consulta()
        .startAfter([secuencia])
        .limit(50)
        .get(const GetOptions(source: Source.server));
    if (snap.metadata.isFromCache || snap.metadata.hasPendingWrites) {
      throw StateError('Página no confirmada por el servidor.');
    }
    final mensajes = _leer(snap);
    if (mensajes.any((m) => m.secuencia >= secuencia)) {
      throw const FormatException('Página anterior inconsistente.');
    }
    return mensajes;
  }

  @override
  Future<void> aceptarNormas(int version) async {
    final m = await _llamar('aceptarNormasChatServicio', {'version': version});
    if (m['version'] != version) {
      throw const FormatException('Normas no verificadas.');
    }
  }

  @override
  Future<void> enviar(String idCliente, String texto) async {
    final m = await _llamar('enviarMensajeChatServicio', {
      'idCliente': idCliente,
      'texto': texto,
    });
    if (!_idMensajeValido(_cadenaChat(m['mensajeId'], 64)) ||
        m['duplicado'] is! bool) {
      throw const FormatException('Envío no verificable.');
    }
    _secuenciaChat(m['secuencia']);
  }

  @override
  Future<void> bloquear(bool valor) async {
    final m = await _llamar('bloquearParticipanteChatServicio', {
      'bloquear': valor,
    });
    if (m['bloqueadoPorMi'] != valor) {
      throw const FormatException('Bloqueo no verificable.');
    }
  }

  @override
  Future<void> reportar(String mensajeId, String motivo) async {
    final m = await _llamar('reportarMensajeChatServicio', {
      'mensajeId': mensajeId,
      'motivo': motivo,
    });
    if (!_idMensajeValido(_cadenaChat(m['reporteId'], 64)) ||
        m['duplicado'] is! bool) {
      throw const FormatException('Denuncia no verificable.');
    }
  }
}

class AccesoChatServicio extends StatelessWidget {
  const AccesoChatServicio({
    super.key,
    required this.servicioId,
    required this.rol,
    required this.estadoServicio,
  });

  final String servicioId;
  final String rol;
  final String estadoServicio;

  @override
  Widget build(BuildContext context) {
    if (!ChatServicioFirebase.disponible ||
        !_idServicioValido(servicioId) ||
        !_rolesChat.contains(rol) ||
        !(_estadosActivos.contains(estadoServicio) ||
            _estadosFinales.contains(estadoServicio))) {
      return const SizedBox.shrink();
    }
    return OutlinedButton.icon(
      icon: const Icon(Icons.chat_bubble_outline),
      label: const Text('Chat del servicio'),
      onPressed: () {
        Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => ChatServicioPage(servicioId: servicioId, rol: rol),
          ),
        );
      },
    );
  }
}

class ChatServicioPage extends StatefulWidget {
  const ChatServicioPage({
    super.key,
    required this.servicioId,
    required this.rol,
    this.api,
  });

  final String servicioId;
  final String rol;
  final ChatServicioApi? api;

  @override
  State<ChatServicioPage> createState() => _ChatServicioPageState();
}

class _EnvioPendiente {
  const _EnvioPendiente(this.id, this.texto);
  final String id;
  final String texto;
}

class _ChatServicioPageState extends State<ChatServicioPage>
    with WidgetsBindingObserver {
  late final ChatServicioApi _api;
  final _borrador = TextEditingController();
  StreamSubscription<bool>? _sesion;
  StreamSubscription<VentanaChatServicio>? _stream;
  Timer? _timer;
  EstadoChatServicio? _estado;
  _EnvioPendiente? _pendiente;
  final Map<String, MensajeChatServicio> _mensajes = {};
  bool _activa = false;
  bool _enLinea = false;
  bool _consultando = false;
  bool _accion = false;
  bool _pagina = false;
  bool _hayMas = false;
  bool _pausada = false;
  int _generacion = 0;
  int _streamGen = 0;
  int _paginaGen = 0;
  String? _error;
  String? _aviso;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _api =
        widget.api ??
        ChatServicioFirebase(servicioId: widget.servicioId, rol: widget.rol);
    _activa = _api.sesionValida;
    _sesion = _api.cambiosSesion.listen((valida) {
      if (!valida) _revocar();
    }, onError: (Object _) => _revocar());
    if (_activa) {
      unawaited(_refrescar());
      _timer = Timer.periodic(const Duration(seconds: 20), (_) {
        if (!_pausada) unawaited(_refrescar(silencioso: true));
      });
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _pausada = state != AppLifecycleState.resumed;
    if (!_pausada && _activa) {
      unawaited(_refrescar());
    }
  }

  bool _vigente(int g) =>
      mounted && _activa && _generacion == g && _api.sesionValida;

  void _cancelarStream() {
    _streamGen++;
    _paginaGen++;
    final anterior = _stream;
    _stream = null;
    unawaited(anterior?.cancel());
  }

  void _revocar() {
    if (!mounted || !_activa) return;
    _timer?.cancel();
    _cancelarStream();
    setState(() {
      _generacion++;
      _activa = false;
      _estado = null;
      _mensajes.clear();
      _borrador.clear();
      _pendiente = null;
      _enLinea = false;
      _hayMas = false;
      _consultando = false;
      _accion = false;
      _pagina = false;
      _error = null;
      _aviso = null;
    });
  }

  void _cerrarLectura(String error) {
    _cancelarStream();
    setState(() {
      _estado = null;
      _mensajes.clear();
      _enLinea = false;
      _hayMas = false;
      _pagina = false;
      _error = error;
      _aviso = null;
    });
  }

  Future<void> _refrescar({
    bool duranteAccion = false,
    bool silencioso = false,
    bool conservarError = false,
  }) async {
    if (!_activa || _consultando || (_accion && !duranteAccion)) return;
    if (!_api.sesionValida) {
      _revocar();
      return;
    }
    final g = _generacion;
    setState(() {
      _consultando = true;
      if (!silencioso && !conservarError) _error = null;
    });
    try {
      final e = await _api.consultarEstado();
      if (!_vigente(g)) return;
      if (e.servicioId != widget.servicioId || e.rol != widget.rol) {
        throw const FormatException('Servicio distinto.');
      }
      setState(() => _estado = e);
      _suscribir();
    } catch (_) {
      if (_vigente(g)) {
        _cerrarLectura(
          'No pudimos verificar el chat. Actualiza para reintentar.',
        );
      }
    } finally {
      if (_vigente(g)) {
        setState(() => _consultando = false);
      } else if (mounted && !_api.sesionValida) {
        _revocar();
      }
    }
  }

  void _suscribir() {
    if (_stream != null || !_activa || _estado == null) return;
    final gen = ++_streamGen;
    try {
      _stream = _api.observarMensajes().listen(
        (v) {
          if (!mounted || !_activa || gen != _streamGen) return;
          if (!_api.sesionValida) {
            _revocar();
            return;
          }
          setState(() {
            if (!v.confirmada) {
              _mensajes.clear();
              _enLinea = false;
              _hayMas = false;
              _pagina = false;
              _paginaGen++;
              return;
            }
            _enLinea = true;
            if (v.mensajes.isEmpty) {
              _mensajes.clear();
            } else {
              final nuevoMenor = v.mensajes.map((m) => m.secuencia).reduce(min);
              final previoMayor = _mensajes.isEmpty
                  ? 0
                  : _mensajes.values.map((m) => m.secuencia).reduce(max);
              if (previoMayor > 0 && nuevoMenor > previoMayor + 1) {
                _mensajes.clear();
              }
              for (final m in v.mensajes) {
                _mensajes[m.id] = m;
              }
            }
            _hayMas =
                _mensajes.isNotEmpty &&
                _mensajes.values.map((m) => m.secuencia).reduce(min) > 1;
          });
        },
        onError: (Object _) {
          if (mounted && _activa && gen == _streamGen) {
            _cerrarLectura(
              'Conexión del chat interrumpida. Actualiza para reintentar.',
            );
          }
        },
        onDone: () {
          if (mounted && _activa && gen == _streamGen) {
            _cerrarLectura(
              'Conexión del chat cerrada. Actualiza para reintentar.',
            );
          }
        },
      );
    } catch (_) {
      if (mounted && _activa) {
        _cerrarLectura('No pudimos abrir la conversación.');
      }
    }
  }

  Future<void> _cargarAnteriores() async {
    if (!_activa || !_enLinea || !_hayMas || _pagina || _mensajes.isEmpty) {
      return;
    }
    final g = _generacion;
    final sg = _streamGen;
    final pg = ++_paginaGen;
    final base = _mensajes.values.map((m) => m.secuencia).reduce(min);
    setState(() => _pagina = true);
    try {
      final datos = await _api.anteriores(base);
      if (!_vigente(g) ||
          sg != _streamGen ||
          pg != _paginaGen ||
          !_enLinea ||
          !_pagina) {
        return;
      }
      if (datos.any((m) => m.secuencia >= base)) {
        throw const FormatException('Página inválida.');
      }
      setState(() {
        for (final m in datos) {
          _mensajes[m.id] = m;
        }
        _hayMas =
            datos.isNotEmpty &&
            _mensajes.values.map((m) => m.secuencia).reduce(min) > 1;
      });
    } catch (_) {
      if (_vigente(g) && sg == _streamGen && pg == _paginaGen) {
        setState(() => _error = 'No pudimos cargar los mensajes anteriores.');
      }
    } finally {
      if (_vigente(g) && sg == _streamGen && pg == _paginaGen) {
        setState(() => _pagina = false);
      }
    }
  }

  bool get _puedeOperar =>
      _activa && _estado != null && !_accion && !_consultando;
  bool get _puedeEnviar => _puedeOperar && _enLinea && _estado!.puedeEnviar;
  bool get _permiteBorrador =>
      _activa && !_accion && _enLinea && _estado?.puedeEnviar == true;

  Future<void> _operar(Future<void> Function() f, String fallo) async {
    if (!_puedeOperar) return;
    if (!_api.sesionValida) {
      _revocar();
      return;
    }
    final g = _generacion;
    setState(() {
      _accion = true;
      _error = null;
      _aviso = null;
    });
    try {
      await f();
    } catch (_) {
      if (_vigente(g)) setState(() => _error = fallo);
    } finally {
      if (_vigente(g)) {
        await _refrescar(duranteAccion: true, conservarError: true);
      }
      if (_vigente(g)) {
        setState(() => _accion = false);
      } else if (mounted && !_api.sesionValida) {
        _revocar();
      }
    }
  }

  String _idCliente() {
    final random = Random.secure();
    return List.generate(
      16,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
  }

  Future<void> _enviar() async {
    if (!_puedeEnviar) return;
    final texto = _borrador.text.trim();
    if (_pendiente == null && (texto.isEmpty || texto.length > 1000)) {
      return;
    }
    final g = _generacion;
    try {
      _pendiente ??= _EnvioPendiente(_idCliente(), texto);
    } catch (_) {
      setState(() => _error = 'No pudimos preparar un identificador seguro.');
      return;
    }
    final p = _pendiente!;
    await _operar(() async {
      await _api.enviar(p.id, p.texto);
      if (!_vigente(g)) return;
      setState(() {
        _pendiente = null;
        _borrador.clear();
      });
    }, 'No pudimos confirmar el envío. Reintenta el mismo mensaje.');
  }

  void _descartarPendiente() {
    if (_accion || _pendiente == null) return;
    setState(() {
      _pendiente = null;
      _borrador.clear();
      _error = null;
      _aviso =
          'El intento anterior pudo haber llegado. Revisa la conversación.';
    });
  }

  Future<void> _reportar(MensajeChatServicio m, String motivo) async {
    if (!_puedeOperar ||
        !_enLinea ||
        m.remitenteId == _api.uid ||
        !motivosDenunciaChat.containsKey(motivo) ||
        !_mensajes.containsKey(m.id)) {
      return;
    }
    final g = _generacion;
    await _operar(() async {
      await _api.reportar(m.id, motivo);
      if (_vigente(g)) setState(() => _aviso = 'Denuncia registrada.');
    }, 'No pudimos confirmar la denuncia. Puedes volver a intentarlo.');
  }

  Future<void> _bloquear(bool valor) =>
      _operar(() => _api.bloquear(valor), 'No pudimos actualizar el bloqueo.');

  String _hora(DateTime f) {
    final local = f.toLocal();
    String dos(int n) => n.toString().padLeft(2, '0');
    return '${dos(local.day)}/${dos(local.month)} ${dos(local.hour)}:${dos(local.minute)}';
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _generacion++;
    _timer?.cancel();
    _cancelarStream();
    unawaited(_sesion?.cancel());
    _borrador.dispose();
    super.dispose();
  }

  Widget _burbuja(MensajeChatServicio m) {
    final propio = m.remitenteId == _api.uid;
    final color = Theme.of(context).colorScheme;
    return Align(
      alignment: propio ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 4, horizontal: 12),
        padding: const EdgeInsets.all(12),
        constraints: const BoxConstraints(maxWidth: 340),
        decoration: BoxDecoration(
          color: propio
              ? color.primaryContainer
              : color.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              propio
                  ? 'Tú'
                  : (m.rolRemitente == 'cliente' ? 'Cliente' : 'Mensajero'),
            ),
            const SizedBox(height: 4),
            SelectableText(m.texto),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  _hora(m.fecha),
                  style: Theme.of(context).textTheme.labelSmall,
                ),
                if (!propio)
                  PopupMenuButton<String>(
                    key: Key('chat_reportar_${m.id}'),
                    tooltip: 'Denunciar mensaje',
                    enabled: _puedeOperar && _enLinea,
                    icon: const Icon(Icons.flag_outlined, size: 19),
                    onSelected: (motivo) => unawaited(_reportar(m, motivo)),
                    itemBuilder: (_) => [
                      for (final e in motivosDenunciaChat.entries)
                        PopupMenuItem(value: e.key, child: Text(e.value)),
                    ],
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _lista() {
    if (!_enLinea) {
      return const Center(
        child: Text('Esperando conversación confirmada por el servidor.'),
      );
    }
    final items = _mensajes.values.toList()
      ..sort((a, b) => b.secuencia.compareTo(a.secuencia));
    if (items.isEmpty) {
      return const Center(child: Text('Todavía no hay mensajes.'));
    }
    return ListView.builder(
      reverse: true,
      itemCount: items.length + (_hayMas ? 1 : 0),
      itemBuilder: (_, index) {
        if (index == items.length) {
          return Center(
            child: TextButton(
              key: const Key('chat_anteriores'),
              onPressed: _pagina ? null : () => unawaited(_cargarAnteriores()),
              child: const Text('Cargar anteriores'),
            ),
          );
        }
        return _burbuja(items[index]);
      },
    );
  }

  Widget _normas(EstadoChatServicio e) => Card(
    margin: const EdgeInsets.all(8),
    child: Padding(
      padding: const EdgeInsets.all(12),
      child: Column(
        children: [
          const Text('Normas del chat'),
          const Text(
            'Coordina únicamente el servicio. Respeta al otro usuario. '
            'No envíes amenazas, acoso, spam ni contenido inapropiado. '
            'Evita compartir datos privados innecesarios. '
            'Puedes denunciar mensajes; el administrador puede revisar el mensaje denunciado.',
          ),
          FilledButton(
            key: const Key('chat_aceptar_normas'),
            onPressed: _puedeOperar && !e.finalizado
                ? () => unawaited(
                    _operar(
                      () => _api.aceptarNormas(e.versionNormas),
                      'No pudimos registrar la aceptación.',
                    ),
                  )
                : null,
            child: const Text('Aceptar normas'),
          ),
        ],
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final e = _estado;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Chat del servicio'),
        actions: [
          IconButton(
            key: const Key('chat_actualizar'),
            tooltip: 'Actualizar chat',
            onPressed: _activa && !_accion && !_consultando
                ? () => unawaited(_refrescar())
                : null,
            icon: const Icon(Icons.refresh),
          ),
          if (e != null)
            PopupMenuButton<bool>(
              key: const Key('chat_menu_bloqueo'),
              tooltip: 'Opciones de seguridad',
              enabled: _puedeOperar,
              onSelected: (v) => unawaited(_bloquear(v)),
              itemBuilder: (_) => [
                if (e.bloqueadoPorMi)
                  const PopupMenuItem(
                    value: false,
                    child: Text('Desbloquear participante'),
                  )
                else
                  const PopupMenuItem(
                    value: true,
                    child: Text('Bloquear participante'),
                  ),
              ],
            ),
        ],
      ),
      body: !_activa || !_api.sesionValida
          ? const Center(child: Text('Sesión de chat no disponible.'))
          : SafeArea(
              child: Column(
                children: [
                  if (_consultando || _accion || _pagina)
                    const LinearProgressIndicator(),
                  if (_error != null)
                    Padding(
                      padding: const EdgeInsets.all(8),
                      child: Text(_error!),
                    ),
                  if (_aviso != null)
                    Padding(
                      padding: const EdgeInsets.all(8),
                      child: Text(_aviso!),
                    ),
                  if (e == null)
                    const Text('Chat no verificado.')
                  else if (e.finalizado)
                    const Text(
                      'Servicio finalizado. Conversación de solo lectura.',
                    )
                  else if (e.bloqueado)
                    const Text(
                      'Chat bloqueado. El servicio continúa normalmente.',
                    )
                  else if (!e.aceptaNormas)
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 220),
                      child: SingleChildScrollView(child: _normas(e)),
                    )
                  else if (!e.puedeEnviar)
                    const Text('Envío de mensajes no disponible.'),
                  Expanded(child: _lista()),
                  if (_pendiente != null)
                    TextButton(
                      onPressed: !_accion ? _descartarPendiente : null,
                      child: const Text(
                        'Descartar reintento (el mensaje pudo llegar)',
                      ),
                    ),
                  Padding(
                    padding: const EdgeInsets.all(8),
                    child: Row(
                      children: [
                        Expanded(
                          child: TextField(
                            key: const Key('chat_borrador'),
                            controller: _borrador,
                            enabled: _permiteBorrador && _pendiente == null,
                            minLines: 1,
                            maxLines: 3,
                            maxLength: 1000,
                            decoration: const InputDecoration(
                              hintText: 'Escribe un mensaje',
                            ),
                            onChanged: (v) => setState(() {
                              _error = v.trim().length > 1000
                                  ? 'El mensaje es demasiado largo. Reduce el texto.'
                                  : null;
                            }),
                          ),
                        ),
                        IconButton(
                          key: const Key('chat_enviar'),
                          tooltip: _pendiente == null
                              ? 'Enviar'
                              : 'Reintentar envío',
                          onPressed:
                              _puedeEnviar &&
                                  (_pendiente != null ||
                                      (_borrador.text.trim().isNotEmpty &&
                                          _borrador.text.trim().length <= 1000))
                              ? () => unawaited(_enviar())
                              : null,
                          icon: Icon(
                            _pendiente == null ? Icons.send : Icons.refresh,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}
