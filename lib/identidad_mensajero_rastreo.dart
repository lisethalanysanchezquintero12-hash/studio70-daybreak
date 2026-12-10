import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';

import 'firebase_conexiones.dart';

class IdentidadMensajeroRastreo extends StatefulWidget {
  const IdentidadMensajeroRastreo({super.key, required this.servicioId});

  final String servicioId;

  @override
  State<IdentidadMensajeroRastreo> createState() =>
      _IdentidadMensajeroRastreoState();
}

class _IdentidadMensajeroRastreoState extends State<IdentidadMensajeroRastreo> {
  String? _uid;
  String? _nombre;
  String? _placa;
  String? _vehiculo;
  Uint8List? _foto;

  bool _cargando = true;
  bool _error = false;
  int _generacion = 0;

  StreamSubscription<dynamic>? _sesion;

  @override
  void initState() {
    super.initState();

    _uid = FirebaseConexiones.auth.currentUser?.uid;

    _sesion = FirebaseConexiones.auth.authStateChanges().listen((usuario) {
      if (usuario?.uid != _uid && mounted) {
        _generacion++;

        setState(() {
          _uid = null;
          _nombre = null;
          _placa = null;
          _vehiculo = null;
          _foto = null;
          _cargando = false;
          _error = false;
        });
      }
    });

    _consultar();
  }

  @override
  void didUpdateWidget(covariant IdentidadMensajeroRastreo oldWidget) {
    super.didUpdateWidget(oldWidget);

    if (oldWidget.servicioId != widget.servicioId) {
      _consultar();
    }
  }

  bool _vigente(int generacion, String? uid) {
    return mounted &&
        generacion == _generacion &&
        uid != null &&
        uid == _uid &&
        FirebaseConexiones.auth.currentUser?.uid == uid;
  }

  Future<void> _consultar() async {
    final uid = _uid;

    if (uid == null) {
      if (mounted) {
        setState(() {
          _cargando = false;
        });
      }
      return;
    }

    final generacion = ++_generacion;

    setState(() {
      _cargando = true;
      _error = false;
      _nombre = null;
      _placa = null;
      _vehiculo = null;
      _foto = null;
    });

    try {
      final resultado = await FirebaseConexiones.funciones
          .httpsCallable('consultarMensajeroDelEnvio')
          .call({'servicioId': widget.servicioId});

      if (!_vigente(generacion, uid)) {
        return;
      }

      final respuesta = resultado.data;

      if (respuesta is! Map ||
          respuesta['correcto'] != true ||
          respuesta['nombre'] is! String) {
        throw const FormatException('Respuesta no valida');
      }

      Uint8List? foto;

      final contenido = respuesta['fotoBase64'];

      if (contenido is String &&
          contenido.isNotEmpty &&
          contenido.length <= 262144) {
        try {
          foto = base64Decode(contenido);
        } catch (_) {
          foto = null;
        }
      }

      if (!_vigente(generacion, uid)) {
        return;
      }

      setState(() {
        _nombre = respuesta['nombre'] as String;

        _placa = respuesta['placa'] is String
            ? respuesta['placa'] as String
            : null;

        _vehiculo = respuesta['tipoVehiculo'] is String
            ? respuesta['tipoVehiculo'] as String
            : null;

        _foto = foto;
        _cargando = false;
      });
    } catch (_) {
      if (!_vigente(generacion, uid)) {
        return;
      }

      setState(() {
        _cargando = false;
        _error = true;
      });
    }
  }

  String get _tipoVehiculo {
    switch (_vehiculo) {
      case 'moto':
        return 'Motocicleta';
      case 'carro':
        return 'Autom\u00f3vil';
      case 'bicicleta':
        return 'Bicicleta';
      case 'a_pie':
        return 'A pie';
      default:
        return 'Mensajero Studio 70';
    }
  }

  @override
  void dispose() {
    _generacion++;
    _sesion?.cancel();
    _foto = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_uid == null || FirebaseConexiones.auth.currentUser?.uid != _uid) {
      return const SizedBox.shrink();
    }

    if (_cargando) {
      return const Padding(
        padding: EdgeInsets.all(16),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            SizedBox(
              width: 20,
              height: 20,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
            SizedBox(width: 12),
            Flexible(child: Text('Consultando mensajero...')),
          ],
        ),
      );
    }

    if (_error) {
      return Card(
        child: ListTile(
          leading: const Icon(Icons.person_outline),
          title: const Text('Identificaci\u00f3n no disponible'),
          trailing: IconButton(
            tooltip: 'Reintentar',
            onPressed: _consultar,
            icon: const Icon(Icons.refresh),
          ),
        ),
      );
    }

    if (_nombre == null) {
      return const SizedBox.shrink();
    }

    return Card(
      margin: const EdgeInsets.symmetric(vertical: 12),
      color: Colors.white,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'TU MENSAJERO',
              style: TextStyle(
                fontWeight: FontWeight.bold,
                fontSize: 13,
                color: Colors.black54,
              ),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                CircleAvatar(
                  radius: 36,
                  backgroundColor: Colors.amber,
                  child: ClipOval(
                    child: _foto == null
                        ? const Icon(
                            Icons.person,
                            size: 42,
                            color: Colors.black,
                          )
                        : Image.memory(
                            _foto!,
                            width: 72,
                            height: 72,
                            fit: BoxFit.cover,
                            errorBuilder: (_, error, stackTrace) => const Icon(
                              Icons.person,
                              size: 42,
                              color: Colors.black,
                            ),
                          ),
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        _nombre!,
                        style: const TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(_tipoVehiculo),
                      if (_placa != null) ...[
                        const SizedBox(height: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 6,
                          ),
                          decoration: BoxDecoration(
                            color: Colors.amber,
                            borderRadius: BorderRadius.circular(6),
                            border: Border.all(color: Colors.black),
                          ),
                          child: Text(
                            _placa!,
                            style: const TextStyle(
                              fontSize: 17,
                              fontWeight: FontWeight.bold,
                              letterSpacing: 2,
                              color: Colors.black,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
