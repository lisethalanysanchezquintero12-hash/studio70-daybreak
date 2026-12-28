import 'dart:async';
import 'dart:convert';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import 'firebase_conexiones.dart';

class EvidenciasServicioWidget extends StatelessWidget {
  const EvidenciasServicioWidget({
    super.key,
    required this.servicioId,
    required this.versionEvidencias,
  });

  final String servicioId;
  final dynamic versionEvidencias;

  @override
  Widget build(BuildContext context) {
    if (!FirebaseConexiones.entornoDocumentalLocal || versionEvidencias != 1) {
      return const SizedBox.shrink();
    }

    return StreamBuilder<User?>(
      stream: FirebaseConexiones.auth.authStateChanges(),
      builder: (context, snapshot) {
        final usuario = snapshot.data;

        if (snapshot.hasError ||
            usuario == null ||
            usuario.isAnonymous ||
            FirebaseConexiones.auth.currentUser?.uid != usuario.uid) {
          return const SizedBox.shrink();
        }

        return Column(
          key: ValueKey('${usuario.uid}:$servicioId'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Divider(height: 24),
            const Text(
              'Evidencias del servicio',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            _FotografiaPrivada(
              uid: usuario.uid,
              servicioId: servicioId,
              tipo: 'recogida',
              titulo: 'Fotografia de recogida',
            ),
            _FotografiaPrivada(
              uid: usuario.uid,
              servicioId: servicioId,
              tipo: 'entrega',
              titulo: 'Fotografia de entrega',
            ),
          ],
        );
      },
    );
  }
}

class _FotografiaPrivada extends StatefulWidget {
  const _FotografiaPrivada({
    required this.uid,
    required this.servicioId,
    required this.tipo,
    required this.titulo,
  });

  final String uid;
  final String servicioId;
  final String tipo;
  final String titulo;

  @override
  State<_FotografiaPrivada> createState() => _FotografiaPrivadaState();
}

class _FotografiaPrivadaState extends State<_FotografiaPrivada> {
  StreamSubscription<User?>? _sesion;
  MemoryImage? _imagen;

  bool _cargando = false;
  bool _invalidada = false;

  int _generacion = 0;

  String _mensaje = '';

  bool get _autorizada {
    final usuario = FirebaseConexiones.auth.currentUser;

    return mounted &&
        !_invalidada &&
        FirebaseConexiones.entornoDocumentalLocal &&
        usuario != null &&
        !usuario.isAnonymous &&
        usuario.uid == widget.uid;
  }

  @override
  void initState() {
    super.initState();

    _sesion = FirebaseConexiones.auth.authStateChanges().listen(
      (usuario) {
        if (usuario == null ||
            usuario.isAnonymous ||
            usuario.uid != widget.uid) {
          _invalidar();
        }
      },
      onError: (Object error) => _invalidar(),
      onDone: _invalidar,
    );
  }

  void _liberarImagen() {
    final anterior = _imagen;

    _imagen = null;

    if (anterior != null) {
      unawaited(anterior.evict());
    }
  }

  void _invalidar() {
    _generacion++;
    _invalidada = true;

    _liberarImagen();

    if (!mounted) return;

    setState(() {
      _cargando = false;
      _mensaje = '';
    });
  }

  bool _vigente(int generacion) {
    return _autorizada && generacion == _generacion;
  }

  Future<void> _consultar() async {
    if (!_autorizada || _cargando) return;

    final generacion = ++_generacion;

    setState(() {
      _liberarImagen();
      _cargando = true;
      _mensaje = '';
    });

    try {
      if (!RegExp(r'^[A-Za-z0-9]{20}$').hasMatch(widget.servicioId)) {
        throw StateError('Servicio invalido.');
      }

      final respuesta = await FirebaseConexiones.funciones
          .httpsCallable(
            'consultarEvidenciaServicio',
            options: HttpsCallableOptions(timeout: const Duration(seconds: 90)),
          )
          .call({'servicioId': widget.servicioId, 'tipo': widget.tipo});

      if (!_vigente(generacion)) return;

      final datos = respuesta.data;

      if (datos is! Map ||
          datos['exitoso'] != true ||
          datos['servicioId'] != widget.servicioId ||
          datos['tipo'] != widget.tipo ||
          datos['disponible'] is! bool) {
        throw StateError('Respuesta invalida.');
      }

      if (datos['disponible'] == false) {
        setState(() {
          _mensaje = 'Fotografia todavia no disponible.';
        });

        return;
      }

      final contenido = datos['contenidoBase64'];
      final tamano = datos['tamano'];

      if (datos['contentType'] != 'image/jpeg' ||
          contenido is! String ||
          contenido.isEmpty ||
          contenido.length > 1398104 ||
          tamano is! int ||
          tamano <= 0 ||
          tamano > 1048576) {
        throw StateError('Contenido fotografico invalido.');
      }

      final bytes = base64Decode(contenido);

      if (bytes.length != tamano ||
          bytes.length < 4 ||
          bytes[0] != 255 ||
          bytes[1] != 216 ||
          bytes[bytes.length - 2] != 255 ||
          bytes[bytes.length - 1] != 217) {
        throw StateError('Fotografia no reconocida.');
      }

      if (!_vigente(generacion)) return;

      setState(() {
        _imagen = MemoryImage(bytes);
        _mensaje = '';
      });
    } on FirebaseFunctionsException catch (error) {
      if (!_vigente(generacion)) return;

      setState(() {
        _mensaje =
            error.code == 'permission-denied' || error.code == 'unauthenticated'
            ? 'No tienes acceso a esta fotografia.'
            : 'No fue posible consultar la fotografia.';
      });
    } catch (_) {
      if (!_vigente(generacion)) return;

      setState(() {
        _mensaje = 'No fue posible mostrar la fotografia.';
      });
    } finally {
      if (_vigente(generacion)) {
        setState(() => _cargando = false);
      }
    }
  }

  void _ocultar() {
    _generacion++;

    setState(() {
      _liberarImagen();
      _mensaje = '';
      _cargando = false;
    });
  }

  @override
  void dispose() {
    _generacion++;
    _invalidada = true;

    unawaited(_sesion?.cancel());

    _liberarImagen();

    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!_autorizada) {
      return const SizedBox.shrink();
    }

    final imagen = _imagen;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          OutlinedButton.icon(
            onPressed: _cargando
                ? null
                : imagen == null
                ? _consultar
                : _ocultar,
            icon: Icon(
              imagen == null
                  ? Icons.photo_camera_outlined
                  : Icons.visibility_off_outlined,
            ),
            label: Text(imagen == null ? widget.titulo : 'Ocultar fotografia'),
          ),
          if (_cargando) const LinearProgressIndicator(),
          if (_mensaje.isNotEmpty)
            Padding(padding: const EdgeInsets.all(8), child: Text(_mensaje)),
          if (imagen != null)
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 320),
              child: Image(
                image: imagen,
                fit: BoxFit.contain,
                errorBuilder: (context, error, stackTrace) =>
                    const Text('No fue posible mostrar la fotografia.'),
              ),
            ),
        ],
      ),
    );
  }
}
