import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:material_ui/material_ui.dart';

import 'chat_servicio.dart';
import 'firebase_conexiones.dart';

class AccesoCalificacionServicio extends StatelessWidget {
  const AccesoCalificacionServicio({
    super.key,
    required this.servicioId,
    required this.rol,
  });
  final String servicioId;
  final String rol;

  @override
  Widget build(BuildContext context) {
    if (!ChatServicioFirebase.disponible) return const SizedBox.shrink();
    return OutlinedButton.icon(
      icon: const Icon(Icons.star_outline),
      label: Text(
        rol == 'cliente' ? 'Calificar mensajero' : 'Calificar cliente',
      ),
      onPressed: () {
        final uid = FirebaseConexiones.auth.currentUser?.uid;
        if (uid == null) return;
        Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) =>
                _CalificacionPage(servicioId: servicioId, rol: rol, uid: uid),
          ),
        );
      },
    );
  }
}

class _CalificacionPage extends StatefulWidget {
  const _CalificacionPage({
    required this.servicioId,
    required this.rol,
    required this.uid,
  });
  final String servicioId;
  final String rol;
  final String uid;

  @override
  State<_CalificacionPage> createState() => _CalificacionPageState();
}

class _CalificacionPageState extends State<_CalificacionPage> {
  StreamSubscription<User?>? _auth;
  bool _revocada = false;
  bool _ocupado = false;
  bool _cargado = false;
  String? _error;
  int _seleccion = 0;
  int? _enviado;
  int? _recibidas;
  num? _promedio;

  bool get _sesion =>
      !_revocada &&
      ChatServicioFirebase.disponible &&
      FirebaseConexiones.auth.currentUser?.uid == widget.uid;

  @override
  void initState() {
    super.initState();
    _auth = FirebaseConexiones.auth.authStateChanges().listen((user) {
      if (mounted && (user?.uid != widget.uid || !_sesion)) {
        setState(() {
          _revocada = true;
          _enviado = null;
          _promedio = null;
          _recibidas = null;
          _seleccion = 0;
        });
      }
    });
    unawaited(_operar(false));
  }

  Future<void> _operar(bool guardar) async {
    if (!_sesion ||
        _ocupado ||
        (guardar && (!_cargado || _enviado != null || _seleccion == 0))) {
      return;
    }
    setState(() {
      _ocupado = true;
      _error = null;
    });
    try {
      final r = await FirebaseConexiones.funciones
          .httpsCallable(
            guardar ? 'calificarServicio' : 'consultarCalificacionServicio',
          )
          .call<dynamic>({
            'servicioId': widget.servicioId,
            if (guardar) 'estrellas': _seleccion,
          });
      if (!mounted || !_sesion) return;
      final raw = r.data;
      if (raw is! Map ||
          raw['exitoso'] != true ||
          raw['servicioId'] != widget.servicioId ||
          raw['rol'] != widget.rol) {
        throw const FormatException('Respuesta invalida');
      }
      final estrellas = raw['estrellas'];
      final promedio = raw['promedio'];
      final recibidas = raw['recibidas'];
      if ((estrellas != null &&
              (estrellas is! int || estrellas < 1 || estrellas > 5)) ||
          (promedio != null &&
              (promedio is! num || promedio < 1 || promedio > 5)) ||
          (recibidas != null && (recibidas is! int || recibidas < 0))) {
        throw const FormatException('Calificacion invalida');
      }
      setState(() {
        _enviado = estrellas as int?;
        _seleccion = _enviado ?? _seleccion;
        _recibidas = recibidas as int?;
        _promedio = promedio as num?;
        _cargado = true;
      });
    } catch (_) {
      if (mounted && _sesion) {
        setState(() {
          _error =
              'No se pudo confirmar. Consulta de nuevo antes de reintentar.';
          _cargado = false;
        });
      }
    } finally {
      if (mounted && _sesion) setState(() => _ocupado = false);
    }
  }

  @override
  void dispose() {
    unawaited(_auth?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Calificación del servicio')),
      body: !_sesion
          ? const Center(child: Text('Sesión no disponible.'))
          : ListView(
              padding: const EdgeInsets.all(24),
              children: [
                Text(
                  widget.rol == 'cliente'
                      ? '¿Cómo fue tu mensajero?'
                      : '¿Cómo fue tu cliente?',
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                const SizedBox(height: 20),
                if (_ocupado) const LinearProgressIndicator(),
                if (_error != null) ...[
                  Text(_error!),
                  TextButton(
                    onPressed: _ocupado ? null : () => _operar(false),
                    child: const Text('Consultar de nuevo'),
                  ),
                ],
                if (_cargado) ...[
                  Wrap(
                    alignment: WrapAlignment.center,
                    children: List.generate(
                      5,
                      (i) => IconButton(
                        tooltip: '${i + 1} estrellas',
                        onPressed: _ocupado || _enviado != null
                            ? null
                            : () => setState(() => _seleccion = i + 1),
                        icon: Icon(
                          i < _seleccion ? Icons.star : Icons.star_border,
                          color: i < _seleccion ? Colors.amber : null,
                          size: 34,
                        ),
                      ),
                    ),
                  ),
                  if (_enviado == null) ...[
                    const Text('Tu calificación es definitiva.'),
                    FilledButton(
                      onPressed: _ocupado || _seleccion == 0
                          ? null
                          : () => _operar(true),
                      child: const Text('Guardar calificación'),
                    ),
                  ] else ...[
                    Text('Calificación registrada: $_enviado de 5.'),
                    if (_promedio != null)
                      Text(
                        'Tu promedio recibido: ${_promedio!.toStringAsFixed(2)} / 5 ($_recibidas)',
                      ),
                    const Text('Gracias por calificar el servicio.'),
                  ],
                ],
              ],
            ),
    );
  }
}
