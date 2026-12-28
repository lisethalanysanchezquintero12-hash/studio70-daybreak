import 'dart:async';
import 'dart:math' as math;

import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:material_ui/material_ui.dart';

import 'firebase_conexiones.dart';

List<LatLng> decodificarRutaActiva(String encoded) {
  if (encoded.isEmpty || encoded.length > 200000) {
    throw const FormatException('Ruta invalida');
  }
  final puntos = <LatLng>[];
  var pos = 0, lat = 0, lng = 0;
  int leer() {
    var value = 0, shift = 0;
    int b;
    do {
      if (pos >= encoded.length || shift > 30) {
        throw const FormatException('Ruta incompleta');
      }
      b = encoded.codeUnitAt(pos++) - 63;
      if (b < 0 || b > 63) {
        throw const FormatException('Ruta invalida');
      }
      value |= (b & 31) << shift;
      shift += 5;
    } while (b >= 32);
    return value.isOdd ? -(value >> 1) - 1 : value >> 1;
  }

  while (pos < encoded.length) {
    lat += leer();
    lng += leer();
    if (lat.abs() > 9000000 || lng.abs() > 18000000) {
      throw const FormatException('Coordenadas invalidas');
    }
    puntos.add(LatLng(lat / 100000, lng / 100000));
  }
  if (puntos.length < 2) {
    throw const FormatException('Ruta incompleta');
  }
  return puntos;
}

class RutaActivaMensajero extends StatefulWidget {
  final String servicioId;
  final String estado;
  final int orden;
  final ValueListenable<Position?> posicion;
  const RutaActivaMensajero({
    super.key,
    required this.servicioId,
    required this.estado,
    required this.orden,
    required this.posicion,
  });

  @override
  State<RutaActivaMensajero> createState() => _RutaActivaMensajeroState();
}

class _RutaActivaMensajeroState extends State<RutaActivaMensajero> {
  List<LatLng> _puntos = [];
  LatLng? _inicio, _destino;
  GoogleMapController? _mapa;
  StreamSubscription<dynamic>? _auth;
  String? _uid;
  String _error = '';
  String _detalle = '';
  bool _cargando = false;
  bool _valida = true;
  int _version = 0;

  @override
  void initState() {
    super.initState();
    _uid = FirebaseConexiones.auth.currentUser?.uid;
    _valida = _uid != null;
    _auth = FirebaseConexiones.auth.authStateChanges().listen((u) {
      if (mounted && u?.uid != _uid) {
        setState(() {
          _valida = false;
          _version++;
          _puntos = [];
          _inicio = null;
          _destino = null;
        });
      }
    });
    _cargar();
  }

  @override
  void didUpdateWidget(covariant RutaActivaMensajero oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.servicioId != widget.servicioId ||
        oldWidget.estado != widget.estado ||
        oldWidget.orden != widget.orden) {
      _cargar();
    }
  }

  LatLng _punto(dynamic d) {
    if (d is! Map || d['latitud'] is! num || d['longitud'] is! num) {
      throw const FormatException('Punto invalido');
    }
    final a = (d['latitud'] as num).toDouble(),
        b = (d['longitud'] as num).toDouble();
    if (!a.isFinite || !b.isFinite || a.abs() > 90 || b.abs() > 180) {
      throw const FormatException('Punto invalido');
    }
    return LatLng(a, b);
  }

  Future<void> _cargar() async {
    if (!_valida) {
      return;
    }
    final v = ++_version;
    setState(() {
      _cargando = true;
      _error = '';
      _puntos = [];
      _inicio = null;
      _destino = null;
    });
    try {
      final r = await FirebaseConexiones.funciones
          .httpsCallable('consultarRutaMensajero')
          .call({'servicioId': widget.servicioId});
      if (!mounted ||
          !_valida ||
          v != _version ||
          FirebaseConexiones.auth.currentUser?.uid != _uid) {
        return;
      }
      final d = r.data;
      if (d is! Map ||
          d['exitoso'] != true ||
          d['servicioId'] != widget.servicioId ||
          d['estado'] != widget.estado ||
          d['orden'] != widget.orden ||
          d['polyline'] is! String ||
          d['distanciaMetros'] is! num) {
        throw const FormatException('Etapa cambio');
      }
      final puntos = decodificarRutaActiva(d['polyline'] as String);
      final a = _punto(d['origen']), b = _punto(d['destino']);
      final km = (d['distanciaMetros'] as num) / 1000;
      final segundos = double.tryParse(
        d['duracion'].toString().replaceAll('s', ''),
      );
      setState(() {
        _puntos = puntos;
        _inicio = a;
        _destino = b;
        _detalle =
            '${km.toStringAsFixed(1)} km${segundos == null ? "" : " · ${(segundos / 60).ceil()} min"}';
      });
    } on FirebaseFunctionsException catch (e) {
      if (mounted && _valida && v == _version) {
        setState(() {
          _error = e.message ?? 'Ruta no disponible.';
        });
      }
    } catch (_) {
      if (mounted && _valida && v == _version) {
        setState(() {
          _error = 'Ruta no disponible. Actualiza el recorrido.';
        });
      }
    } finally {
      if (mounted && v == _version) {
        setState(() {
          _cargando = false;
        });
      }
    }
  }

  Future<void> _centrar(GoogleMapController c) async {
    if (!mounted || _inicio == null || _destino == null) {
      return;
    }
    final puntos = [_inicio!, _destino!, ..._puntos];
    var sur = puntos.first.latitude,
        norte = sur,
        oeste = puntos.first.longitude,
        este = oeste;
    for (final p in puntos) {
      sur = math.min(sur, p.latitude);
      norte = math.max(norte, p.latitude);
      oeste = math.min(oeste, p.longitude);
      este = math.max(este, p.longitude);
    }
    try {
      await c.animateCamera(
        CameraUpdate.newLatLngBounds(
          LatLngBounds(
            southwest: LatLng(sur - 0.0001, oeste - 0.0001),
            northeast: LatLng(norte + 0.0001, este + 0.0001),
          ),
          35,
        ),
      );
    } catch (_) {}
  }

  @override
  void dispose() {
    _valida = false;
    _version++;
    _auth?.cancel();
    _mapa?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!_valida) {
      return const SizedBox.shrink();
    }
    final a = _inicio, b = _destino;
    final titulo = widget.estado == 'asignado'
        ? 'Ruta hacia la recogida'
        : 'Ruta hacia la entrega ${widget.orden}';
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              titulo,
              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
            ),
            if (_cargando) const LinearProgressIndicator(),
            if (a != null && b != null) ...[
              Text(_detalle),
              SizedBox(
                height: 280,
                child: ValueListenableBuilder<Position?>(
                  valueListenable: widget.posicion,
                  builder: (context, posicion, _) => GoogleMap(
                    key: ValueKey('ruta:$_version'),
                    initialCameraPosition: CameraPosition(target: a, zoom: 14),
                    markers: {
                      Marker(
                        markerId: const MarkerId('gps'),
                        position: posicion == null
                            ? a
                            : LatLng(posicion.latitude, posicion.longitude),
                        infoWindow: const InfoWindow(title: 'Ubicacion actual'),
                      ),
                      Marker(
                        markerId: const MarkerId('destino'),
                        position: b,
                        infoWindow: const InfoWindow(title: 'Destino'),
                      ),
                    },
                    polylines: {
                      Polyline(
                        polylineId: const PolylineId('ruta_vial'),
                        points: _puntos,
                        color: Colors.blue,
                        width: 6,
                      ),
                    },
                    myLocationEnabled: false,
                    myLocationButtonEnabled: false,
                    mapToolbarEnabled: false,
                    onMapCreated: (c) {
                      _mapa = c;
                      _centrar(c);
                    },
                  ),
                ),
              ),
            ],
            if (_error.isNotEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Text(_error),
              ),
            OutlinedButton.icon(
              onPressed: _cargando ? null : _cargar,
              icon: const Icon(Icons.refresh),
              label: const Text('Actualizar ruta'),
            ),
          ],
        ),
      ),
    );
  }
}
