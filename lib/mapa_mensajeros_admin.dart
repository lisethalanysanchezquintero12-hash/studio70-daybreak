import 'package:flutter/foundation.dart';

import 'capacidad_admin_mensajeros.dart';
import 'firebase_conexiones.dart';

import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

class MapaMensajerosAdmin extends StatefulWidget {
  const MapaMensajerosAdmin({super.key});

  @override
  State<MapaMensajerosAdmin> createState() => _MapaMensajerosAdminState();
}

class _MapaMensajerosAdminState extends State<MapaMensajerosAdmin> {
  final FirebaseFirestore _db = FirebaseConexiones.firestore;

  GoogleMapController? _controladorMapa;
  BitmapDescriptor? _marcadorDisponible;
  BitmapDescriptor? _marcadorOcupado;
  Timer? _temporizador;

  final Color _amarillo = const Color(0xFFFFC107);

  static const CameraPosition _posicionInicial = CameraPosition(
    target: LatLng(6.2442, -75.5812),
    zoom: 12,
  );
  late final Stream<QuerySnapshot<Map<String, dynamic>>> _streamMensajeros;

  late final Stream<QuerySnapshot<Map<String, dynamic>>> _streamUbicaciones;
  @override
  void initState() {
    super.initState();
    cargarMarcadores();
    _streamMensajeros = _db.collection('mensajeros').snapshots();

    _streamUbicaciones = _db.collection('ubicaciones_mensajeros').snapshots();
    _temporizador = Timer.periodic(const Duration(seconds: 10), (_) {
      if (mounted) {
        setState(() {});
      }
    });
  }

  @override
  void dispose() {
    _temporizador?.cancel();
    _controladorMapa?.dispose();
    super.dispose();
  }

  Future<BitmapDescriptor> crearMarcador(Color color) async {
    final recorder = ui.PictureRecorder();
    final canvas = ui.Canvas(recorder);

    final pintura = ui.Paint()
      ..color = color
      ..isAntiAlias = true;

    final borde = ui.Paint()
      ..color = Colors.white
      ..style = ui.PaintingStyle.stroke
      ..strokeWidth = 4
      ..isAntiAlias = true;

    final forma = ui.Path()
      ..moveTo(32, 76)
      ..cubicTo(24, 64, 6, 45, 6, 32)
      ..arcToPoint(const Offset(58, 32), radius: const Radius.circular(26))
      ..cubicTo(58, 45, 40, 64, 32, 76)
      ..close();

    canvas.drawPath(forma, pintura);
    canvas.drawPath(forma, borde);

    canvas.drawCircle(
      const Offset(32, 31),
      10,
      ui.Paint()..color = Colors.white,
    );

    final imagen = await recorder.endRecording().toImage(64, 80);

    try {
      final bytes = await imagen.toByteData(format: ui.ImageByteFormat.png);

      if (bytes == null) {
        throw StateError('No fue posible crear el marcador.');
      }

      return BitmapDescriptor.bytes(
        bytes.buffer.asUint8List(bytes.offsetInBytes, bytes.lengthInBytes),
        width: 32,
        height: 40,
      );
    } finally {
      imagen.dispose();
    }
  }

  Future<void> cargarMarcadores() async {
    try {
      final disponible = await crearMarcador(const Color(0xFF16A34A));

      final ocupado = await crearMarcador(const Color(0xFFF59E0B));

      if (!mounted) return;

      setState(() {
        _marcadorDisponible = disponible;
        _marcadorOcupado = ocupado;
      });
    } catch (e) {
      debugPrint('Error al cargar marcadores: $e');
    }
  }

  bool ubicacionReciente(Map<String, dynamic> datos) {
    final fecha = datos['ultimaActualizacion'];

    if (fecha is! Timestamp) return false;

    final segundos = DateTime.now().difference(fecha.toDate()).inSeconds;

    return segundos >= 0 && segundos <= 90;
  }

  String ultimaConexion(Map<String, dynamic>? datos) {
    if (datos == null) return 'Sin ubicación registrada';

    final fecha = datos['ultimaActualizacion'];

    if (fecha is! Timestamp) {
      return 'Sin ubicación registrada';
    }

    final segundos = DateTime.now().difference(fecha.toDate()).inSeconds;

    if (segundos <= 0) return 'Ahora mismo';
    if (segundos == 1) return 'Hace 1 segundo';

    if (segundos < 60) {
      return 'Hace $segundos segundos';
    }

    final minutos = segundos ~/ 60;

    if (minutos == 1) return 'Hace 1 minuto';

    if (minutos < 60) {
      return 'Hace $minutos minutos';
    }

    final horas = minutos ~/ 60;

    if (horas == 1) return 'Hace 1 hora';

    return 'Hace $horas horas';
  }

  Widget indicador(String titulo, int cantidad, Color color) {
    return Expanded(
      child: Card(
        margin: const EdgeInsets.symmetric(horizontal: 3),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(
                  '$cantidad',
                  style: TextStyle(
                    fontSize: 25,
                    fontWeight: FontWeight.bold,
                    color: color,
                  ),
                ),
              ),
              const SizedBox(height: 4),
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(
                  titulo,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 12),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: const Text('MAPA DE MENSAJEROS'),
      ),
      body: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        stream: _streamMensajeros,
        builder: (context, mensajerosSnapshot) {
          if (mensajerosSnapshot.hasError) {
            return const Center(
              child: Text('No fue posible consultar los mensajeros.'),
            );
          }

          if (!mensajerosSnapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }

          return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: _streamUbicaciones,
            builder: (context, ubicacionesSnapshot) {
              if (ubicacionesSnapshot.hasError) {
                return const Center(
                  child: Text('No fue posible consultar las ubicaciones.'),
                );
              }

              if (!ubicacionesSnapshot.hasData) {
                return const Center(child: CircularProgressIndicator());
              }

              final ubicaciones = {
                for (final documento in ubicacionesSnapshot.data!.docs)
                  documento.id: documento.data(),
              };

              final mensajeros = mensajerosSnapshot.data!.docs;

              final Set<Marker> marcadores = {};

              final List<Widget> tarjetas = [];

              int disponibles = 0;
              int ocupados = 0;
              int desconectados = 0;

              for (final documento in mensajeros) {
                final datos = documento.data();

                final uid = documento.id;

                final nombre = datos['nombre']?.toString() ?? 'Mensajero';

                final activo = datos['activo'] == true;

                final disponible = datos['disponible'] == true;

                final ocupado = tieneServiciosAdmin(datos);

                final ubicacion = ubicaciones[uid];

                final gpsActivo =
                    ubicacion != null && ubicacionReciente(ubicacion);

                String estado;
                Color color;
                double colorMarcador;

                if (!activo) {
                  estado = 'Cuenta suspendida';
                  color = Colors.red;
                  colorMarcador = BitmapDescriptor.hueRed;
                  desconectados++;
                } else if (capacidadDisponibleAdmin(datos) && gpsActivo) {
                  estado = 'Disponible - ${contadorServiciosAdmin(datos)}';
                  color = Colors.green;
                  colorMarcador = BitmapDescriptor.hueGreen;
                  disponibles++;
                } else if (ocupado) {
                  estado = 'Ocupado - ${contadorServiciosAdmin(datos)}';
                  color = Colors.orange;
                  colorMarcador = BitmapDescriptor.hueOrange;
                  ocupados++;
                } else {
                  estado = disponible
                      ? 'Desconectado - GPS sin actualizar'
                      : 'Desconectado';

                  color = Colors.grey;
                  colorMarcador = BitmapDescriptor.hueRed;
                  desconectados++;
                }

                LatLng? posicion;

                if (ubicacion != null &&
                    activo &&
                    gpsActivo &&
                    (disponible || ocupado)) {
                  final latitud = ubicacion['latitud'];
                  final longitud = ubicacion['longitud'];

                  if (latitud is num && longitud is num) {
                    posicion = LatLng(latitud.toDouble(), longitud.toDouble());

                    marcadores.add(
                      Marker(
                        markerId: MarkerId(uid),
                        position: posicion,
                        icon:
                            ocupado &&
                                !(capacidadDisponibleAdmin(datos) && gpsActivo)
                            ? (_marcadorOcupado ??
                                  BitmapDescriptor.defaultMarkerWithHue(
                                    colorMarcador,
                                  ))
                            : (_marcadorDisponible ??
                                  BitmapDescriptor.defaultMarkerWithHue(
                                    colorMarcador,
                                  )),
                        infoWindow: InfoWindow(title: nombre, snippet: estado),
                      ),
                    );
                  }
                }

                final destinoMapa = posicion;

                tarjetas.add(
                  Card(
                    margin: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 4,
                    ),
                    child: ListTile(
                      leading: CircleAvatar(
                        backgroundColor: _amarillo,
                        child: const Icon(
                          Icons.delivery_dining,
                          color: Colors.black,
                        ),
                      ),
                      title: Text(
                        nombre,
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                      subtitle: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            estado,
                            style: TextStyle(
                              color: color,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          Text(ultimaConexion(ubicacion)),
                          if (ocupado && !gpsActivo)
                            const Text(
                              'GPS sin señal reciente',
                              style: TextStyle(color: Colors.red),
                            ),
                        ],
                      ),
                      trailing: IconButton(
                        icon: const Icon(Icons.my_location),
                        color: Colors.blue,
                        onPressed: destinoMapa == null
                            ? null
                            : () {
                                _controladorMapa?.animateCamera(
                                  CameraUpdate.newLatLngZoom(destinoMapa, 17),
                                );
                              },
                      ),
                    ),
                  ),
                );
              }

              return Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.all(8),
                    child: Row(
                      children: [
                        indicador('Disponibles', disponibles, Colors.green),
                        indicador('Ocupados', ocupados, Colors.orange),
                        indicador('Desconectados', desconectados, Colors.grey),
                      ],
                    ),
                  ),

                  Expanded(
                    flex: 3,
                    child: /* STUDIO70_MAPA_DEMO_V1 */
                        (!kIsWeb &&
                            defaultTargetPlatform == TargetPlatform.android &&
                            FirebaseConexiones.entornoDocumentalLocal)
                        ? const Center(
                            child: Padding(
                              padding: EdgeInsets.all(16),
                              child: Text(
                                'Mapa desactivado en STUDIO 70 DEMO.\n'
                                'Las operaciones del servicio siguen disponibles.',
                                textAlign: TextAlign.center,
                              ),
                            ),
                          )
                        : GoogleMap(
                            initialCameraPosition: _posicionInicial,
                            markers: marcadores,
                            myLocationButtonEnabled: false,
                            zoomControlsEnabled: true,
                            onMapCreated: (controller) {
                              _controladorMapa = controller;
                            },
                          ),
                  ),

                  Container(
                    width: double.infinity,
                    color: Colors.black,
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      'MENSAJEROS EN EL SISTEMA (${mensajeros.length})',
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),

                  Expanded(
                    flex: 2,
                    child: tarjetas.isEmpty
                        ? const Center(
                            child: Text('No hay mensajeros registrados.'),
                          )
                        : ListView(children: tarjetas),
                  ),
                ],
              );
            },
          );
        },
      ),
    );
  }
}
