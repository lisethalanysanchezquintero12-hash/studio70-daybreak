import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:material_ui/material_ui.dart';

import 'chat_servicio.dart';
import 'firebase_conexiones.dart';

class AvisosChatPanel extends StatelessWidget {
  const AvisosChatPanel({super.key, required this.rol});
  final String rol;

  @override
  Widget build(BuildContext context) {
    if (!ChatServicioFirebase.disponible ||
        !{'cliente', 'mensajero'}.contains(rol)) {
      return const SizedBox.shrink();
    }
    final uid = FirebaseConexiones.auth.currentUser!.uid;
    return _AvisosSesion(key: ValueKey('$uid:$rol'), uid: uid, rol: rol);
  }
}

class _Aviso {
  const _Aviso(this.servicioId, this.secuencia);
  final String servicioId;
  final int secuencia;
}

class _AvisosSesion extends StatefulWidget {
  const _AvisosSesion({super.key, required this.uid, required this.rol});
  final String uid;
  final String rol;

  @override
  State<_AvisosSesion> createState() => _AvisosSesionState();
}

class _AvisosSesionState extends State<_AvisosSesion> {
  StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? _stream;
  StreamSubscription<User?>? _auth;
  List<_Aviso> _avisos = [];
  final _vistos = <String, int>{};
  final _anterior = <String, int>{};
  bool _inicializado = false;
  bool _confirmado = false;

  bool get _sesion =>
      ChatServicioFirebase.disponible &&
      FirebaseConexiones.auth.currentUser?.uid == widget.uid;

  @override
  void initState() {
    super.initState();
    _auth = FirebaseConexiones.auth.authStateChanges().listen((_) {
      if (!_sesion && mounted) {
        unawaited(_stream?.cancel());
        setState(() {
          _avisos = [];
          _vistos.clear();
          _anterior.clear();
          _confirmado = false;
        });
      }
    });
    if (!_sesion) return;
    _stream = FirebaseConexiones.firestore
        .collection('chat_avisos_v1')
        .doc(widget.uid)
        .collection(widget.rol)
        .orderBy('fecha', descending: true)
        .limit(50)
        .snapshots(includeMetadataChanges: true)
        .listen(_recibir, onError: (Object _) => _sinConfirmar());
  }

  void _sinConfirmar() {
    if (!mounted) return;
    setState(() {
      _avisos = [];
      _confirmado = false;
    });
  }

  void _recibir(QuerySnapshot<Map<String, dynamic>> snapshot) {
    if (!mounted || !_sesion) return;
    if (snapshot.metadata.isFromCache || snapshot.metadata.hasPendingWrites) {
      _sinConfirmar();
      return;
    }
    final datos = <_Aviso>[];
    for (final doc in snapshot.docs) {
      final m = doc.data();
      final n = m['secuencia'];
      if (m['servicioId'] != doc.id ||
          !RegExp(r'^[a-zA-Z0-9]{20}$').hasMatch(doc.id) ||
          n is! int ||
          n < 1 ||
          n > 500 ||
          m['fecha'] is! Timestamp) {
        _sinConfirmar();
        return;
      }
      datos.add(_Aviso(doc.id, n));
    }
    final nuevos =
        _inicializado &&
        datos.any((a) => a.secuencia > (_anterior[a.servicioId] ?? 0));
    setState(() {
      _avisos = datos;
      _confirmado = true;
      _inicializado = true;
      for (final a in datos) {
        _anterior[a.servicioId] = a.secuencia;
      }
    });
    if (nuevos && ModalRoute.of(context)?.isCurrent == true) {
      ScaffoldMessenger.maybeOf(context)?.showSnackBar(
        const SnackBar(content: Text('Tienes un nuevo aviso del chat.')),
      );
    }
  }

  bool _pendiente(_Aviso a) => a.secuencia > (_vistos[a.servicioId] ?? 0);

  Future<void> _abrir() async {
    if (!_sesion || !_confirmado) return;
    final actuales = List<_Aviso>.of(_avisos);
    final seleccionado = await showDialog<_Aviso>(
      context: context,
      builder: (dialogContext) => StreamBuilder<User?>(
        stream: FirebaseConexiones.auth.authStateChanges(),
        builder: (context, snapshot) {
          if (!_sesion) {
            return const AlertDialog(content: Text('Sesión finalizada.'));
          }
          return AlertDialog(
            title: const Text('Avisos del chat'),
            content: SizedBox(
              width: 340,
              child: actuales.isEmpty
                  ? const Text('No hay avisos de chat.')
                  : ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 320),
                      child: ListView(
                        shrinkWrap: true,
                        children: [
                          for (final a in actuales)
                            ListTile(
                              leading: const Icon(Icons.chat_bubble_outline),
                              title: Text(
                                _pendiente(a)
                                    ? 'Nuevo aviso de chat'
                                    : 'Aviso consultado',
                              ),
                              subtitle: Text('Servicio: ${a.servicioId}'),
                              onTap: () => Navigator.of(dialogContext).pop(a),
                            ),
                        ],
                      ),
                    ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(dialogContext).pop(),
                child: const Text('Cerrar'),
              ),
            ],
          );
        },
      ),
    );
    if (!mounted || !_sesion || !_confirmado || seleccionado == null) return;
    if (!_avisos.any((a) => a.servicioId == seleccionado.servicioId)) return;
    setState(() => _vistos[seleccionado.servicioId] = seleccionado.secuencia);
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ChatServicioPage(
          servicioId: seleccionado.servicioId,
          rol: widget.rol,
        ),
      ),
    );
  }

  @override
  void dispose() {
    unawaited(_stream?.cancel());
    unawaited(_auth?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!_sesion) return const SizedBox.shrink();
    final cuenta = _confirmado ? _avisos.where(_pendiente).length : 0;
    return IconButton(
      tooltip: cuenta == 0 ? 'Avisos del chat' : '$cuenta avisos del chat',
      onPressed: _confirmado ? () => unawaited(_abrir()) : null,
      icon: Stack(
        clipBehavior: Clip.none,
        children: [
          const Icon(Icons.notifications_outlined),
          if (cuenta > 0)
            Positioned(
              top: -5,
              right: -8,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                decoration: BoxDecoration(
                  color: Theme.of(context).colorScheme.error,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  '$cuenta',
                  style: TextStyle(
                    fontSize: 10,
                    color: Theme.of(context).colorScheme.onError,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
