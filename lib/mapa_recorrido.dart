import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import 'google_places_service.dart';

class MapaRecorrido extends StatefulWidget {
  final UbicacionSeleccionada origen;
  final UbicacionSeleccionada destino;
  final String polyline;

  const MapaRecorrido({
    super.key,
    required this.origen,
    required this.destino,
    required this.polyline,
  });

  @override
  State<MapaRecorrido> createState() =>
      _MapaRecorridoState();
}

class _MapaRecorridoState extends State<MapaRecorrido> {
  GoogleMapController? _mapController;

  List<LatLng> _puntosRuta = [];

  BitmapDescriptor? _iconoRecogida;
  BitmapDescriptor? _iconoEntrega;

  LatLng get _origen => LatLng(
        widget.origen.latitud,
        widget.origen.longitud,
      );

  LatLng get _destino => LatLng(
        widget.destino.latitud,
        widget.destino.longitud,
      );

  @override
  void initState() {
    super.initState();

    _actualizarRuta();
    _prepararMarcadores();
  }

  @override
  void didUpdateWidget(
    covariant MapaRecorrido oldWidget,
  ) {
    super.didUpdateWidget(oldWidget);

    if (oldWidget.polyline != widget.polyline ||
        oldWidget.origen != widget.origen ||
        oldWidget.destino != widget.destino) {
      _actualizarRuta();

      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          _ajustarCamara();
        }
      });
    }
  }

  @override
  void dispose() {
    _mapController?.dispose();
    super.dispose();
  }

  Future<BitmapDescriptor> _generarMarcador(
    Color color,
    String letra,
  ) async {
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);

    const double ancho = 100;
    const double alto = 120;

    final pintura = Paint()
      ..color = color
      ..isAntiAlias = true;

    final borde = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4
      ..isAntiAlias = true;

    final figura = Path()
      ..moveTo(50, 115)
      ..cubicTo(35, 94, 5, 65, 5, 45)
      ..cubicTo(5, 20, 25, 3, 50, 3)
      ..cubicTo(75, 3, 95, 20, 95, 45)
      ..cubicTo(95, 65, 65, 94, 50, 115)
      ..close();

    canvas.drawPath(figura, pintura);
    canvas.drawPath(figura, borde);

    canvas.drawCircle(
      const Offset(50, 45),
      27,
      Paint()
        ..color = Colors.white
        ..isAntiAlias = true,
    );

    final texto = TextPainter(
      text: TextSpan(
        text: letra,
        style: TextStyle(
          color: color,
          fontSize: 36,
          fontWeight: FontWeight.bold,
        ),
      ),
      textDirection: TextDirection.ltr,
    );

    texto.layout();

    texto.paint(
      canvas,
      Offset(
        50 - texto.width / 2,
        45 - texto.height / 2,
      ),
    );

    texto.dispose();

    final picture = recorder.endRecording();

    final imagen = await picture.toImage(
      ancho.toInt(),
      alto.toInt(),
    );

    picture.dispose();

    final datos = await imagen.toByteData(
      format: ui.ImageByteFormat.png,
    );

    imagen.dispose();

    if (datos == null) {
      throw Exception(
        'No fue posible generar el marcador.',
      );
    }

    return BitmapDescriptor.bytes(
      datos.buffer.asUint8List(
        datos.offsetInBytes,
        datos.lengthInBytes,
      ),
      width: 42,
      height: 50,
    );
  }

  Future<void> _prepararMarcadores() async {
    try {
      final recogida = await _generarMarcador(
        const Color(0xFF16A34A),
        'A',
      );

      final entrega = await _generarMarcador(
        const Color(0xFFDC2626),
        'B',
      );

      if (!mounted) return;

      setState(() {
        _iconoRecogida = recogida;
        _iconoEntrega = entrega;
      });
    } catch (e) {
      debugPrint(
        'Error generando marcadores: $e',
      );
    }
  }

  void _actualizarRuta() {
    try {
      _puntosRuta = _decodificarPolyline(
        widget.polyline,
      );
    } catch (e) {
      debugPrint('Error decodificando ruta: $e');
      _puntosRuta = [];
    }
  }

  List<LatLng> _decodificarPolyline(String encoded) {
    final puntos = <LatLng>[];

    int index = 0;
    int lat = 0;
    int lng = 0;

    int leerValor() {
      int resultado = 0;
      int shift = 0;
      int byte;

      do {
        if (index >= encoded.length || shift > 30) {
          throw const FormatException(
            'Polyline no valida',
          );
        }

        byte = encoded.codeUnitAt(index++) - 63;

        if (byte < 0 || byte > 63) {
          throw const FormatException(
            'Caracter no valido',
          );
        }

        resultado +=
            (byte & 0x1f) * (1 << shift);

        shift += 5;
      } while (byte >= 0x20);

      return resultado.isOdd
          ? -(resultado ~/ 2) - 1
          : resultado ~/ 2;
    }

    while (index < encoded.length) {
      lat += leerValor();
      lng += leerValor();

      final latitud = lat / 100000.0;
      final longitud = lng / 100000.0;

      if (latitud.abs() > 90 ||
          longitud.abs() > 180) {
        throw const FormatException(
          'Coordenadas no validas',
        );
      }

      puntos.add(
        LatLng(latitud, longitud),
      );
    }

    return puntos;
  }

  Future<void> _ajustarCamara() async {
    final controller = _mapController;

    if (controller == null || !mounted) return;

    final puntos = [
      _origen,
      _destino,
      ..._puntosRuta,
    ];

    double sur = puntos.first.latitude;
    double norte = puntos.first.latitude;
    double oeste = puntos.first.longitude;
    double este = puntos.first.longitude;

    for (final punto in puntos) {
      sur = math.min(sur, punto.latitude);
      norte = math.max(norte, punto.latitude);
      oeste = math.min(oeste, punto.longitude);
      este = math.max(este, punto.longitude);
    }

    if ((norte - sur).abs() < 0.0001) {
      norte += 0.0001;
      sur -= 0.0001;
    }

    if ((este - oeste).abs() < 0.0001) {
      este += 0.0001;
      oeste -= 0.0001;
    }

    final limites = LatLngBounds(
      southwest: LatLng(sur, oeste),
      northeast: LatLng(norte, este),
    );

    try {
      await controller.animateCamera(
        CameraUpdate.newLatLngBounds(
          limites,
          45,
        ),
      );
    } catch (e) {
      debugPrint('Error ajustando mapa: $e');
    }
  }

  Set<Marker> _crearMarcadores() {
    return {
      Marker(
        markerId: const MarkerId('recogida'),
        position: _origen,
        icon: _iconoRecogida ??
            BitmapDescriptor.defaultMarker,
        anchor: const Offset(0.5, 0.96),
        infoWindow: InfoWindow(
          title: 'A - Punto de recogida',
          snippet: widget.origen.direccion,
        ),
      ),
      Marker(
        markerId: const MarkerId('entrega'),
        position: _destino,
        icon: _iconoEntrega ??
            BitmapDescriptor.defaultMarker,
        anchor: const Offset(0.5, 0.96),
        infoWindow: InfoWindow(
          title: 'B - Punto de entrega',
          snippet: widget.destino.direccion,
        ),
      ),
    };
  }

  Set<Polyline> _crearPolylines() {
    if (_puntosRuta.isEmpty) {
      return {};
    }

    return {
      Polyline(
        polylineId: const PolylineId('ruta_servicio'),
        points: _puntosRuta,
        color: Colors.blue,
        width: 5,
        geodesic: false,
      ),
    };
  }

  Widget _leyendaMarcador(
    String letra,
    String titulo,
    Color color,
  ) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 24,
          height: 24,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: color,
            shape: BoxShape.circle,
          ),
          child: Text(
            letra,
            style: const TextStyle(
              color: Colors.white,
              fontWeight: FontWeight.bold,
            ),
          ),
        ),
        const SizedBox(width: 6),
        Text(titulo),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 24),
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border.all(
          color: Colors.grey.shade300,
        ),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Padding(
            padding: EdgeInsets.all(15),
            child: Row(
              children: [
                Icon(
                  Icons.map_outlined,
                  color: Colors.black,
                ),
                SizedBox(width: 10),
                Text(
                  'Recorrido de tu envío',
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ],
            ),
          ),

          SizedBox(
            height: 300,
            child: GoogleMap(
              initialCameraPosition: CameraPosition(
                target: _origen,
                zoom: 13,
              ),
              markers: _crearMarcadores(),
              polylines: _crearPolylines(),
              mapType: MapType.normal,
              zoomControlsEnabled: true,
              myLocationEnabled: false,
              myLocationButtonEnabled: false,
              compassEnabled: true,
              mapToolbarEnabled: false,
              onMapCreated: (controller) {
                _mapController = controller;

                WidgetsBinding.instance
                    .addPostFrameCallback((_) {
                  if (mounted) {
                    _ajustarCamara();
                  }
                });
              },
            ),
          ),

          Padding(
            padding: const EdgeInsets.all(15),
            child: Wrap(
              alignment: WrapAlignment.spaceEvenly,
              spacing: 12,
              runSpacing: 10,
              children: [
                _leyendaMarcador(
                  'A',
                  'Recogida',
                  const Color(0xFF16A34A),
                ),

                const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      Icons.route,
                      color: Colors.blue,
                    ),
                    SizedBox(width: 4),
                    Text('Ruta'),
                  ],
                ),

                _leyendaMarcador(
                  'B',
                  'Entrega',
                  const Color(0xFFDC2626),
                ),
              ],
            ),
          ),

          if (_puntosRuta.isEmpty)
            const Padding(
              padding: EdgeInsets.all(12),
              child: Text(
                'El recorrido no está disponible.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: Colors.orange,
                ),
              ),
            ),
        ],
      ),
    );
  }
}