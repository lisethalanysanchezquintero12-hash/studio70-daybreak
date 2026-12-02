import 'dart:async';

import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

class MapaRastreoCliente extends StatefulWidget {
  final String codigo;

  const MapaRastreoCliente({super.key, required this.codigo});

  @override
  State<MapaRastreoCliente> createState() => _MapaRastreoClienteState();
}

class _MapaRastreoClienteState extends State<MapaRastreoCliente> {
  final FirebaseFirestore _db = FirebaseFirestore.instance;

  GoogleMapController? _controladorMapa;

  Timer? _temporizador;

  bool _centradoInicial = false;

  final Color _amarillo = const Color(0xFFFFC107);

  @override
  void initState() {
    super.initState();

    _temporizador = Timer.periodic(const Duration(seconds: 5), (_) {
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

  Widget mensaje(
    String texto, {
    IconData icono = Icons.info_outline,
    Color color = Colors.grey,
  }) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      margin: const EdgeInsets.only(top: 15),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(15),
      ),
      child: Column(
        children: [
          Icon(icono, color: color, size: 40),
          const SizedBox(height: 10),
          Text(texto, textAlign: TextAlign.center),
        ],
      ),
    );
  }

  bool estadoActivo(String estado) {
    return ['asignado', 'recogido', 'en_camino'].contains(estado);
  }

  Widget mostrarMapa(String mensajeroId, Map<String, dynamic> datos) {
    final latitud = datos['latitud'];
    final longitud = datos['longitud'];
    final actualizacion = datos['ultimaActualizacion'];

    if (latitud is! num || longitud is! num || actualizacion is! Timestamp) {
      return mensaje(
        'Esperando ubicación del mensajero.',
        icono: Icons.gps_not_fixed,
      );
    }

    final segundos = DateTime.now()
        .difference(actualizacion.toDate())
        .inSeconds;

    if (segundos >= 60) {
      _centradoInicial = false;

      return mensaje(
        'El mensajero no tiene señal GPS reciente. '
        'Esperando una nueva ubicación.',
        icono: Icons.gps_off,
        color: Colors.orange,
      );
    }

    final posicion = LatLng(latitud.toDouble(), longitud.toDouble());

    return Card(
      margin: const EdgeInsets.only(top: 20),
      clipBehavior: Clip.antiAlias,
      child: Column(
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(15),
            color: Colors.black,
            child: const Text(
              'UBICACIÓN DE TU MENSAJERO',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: Colors.white,
                fontWeight: FontWeight.bold,
              ),
            ),
          ),

          Container(
            padding: const EdgeInsets.all(12),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(Icons.circle, color: Colors.green, size: 12),
                const SizedBox(width: 8),
                Text(
                  'Actualizado hace '
                  '${segundos < 0 ? 0 : segundos} segundos',
                  style: const TextStyle(
                    color: Colors.green,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ],
            ),
          ),

          SizedBox(
            height: 350,
            child: GoogleMap(
              initialCameraPosition: CameraPosition(target: posicion, zoom: 15),

              onMapCreated: (controlador) {
                _controladorMapa = controlador;

                if (!_centradoInicial) {
                  _centradoInicial = true;

                  controlador.moveCamera(
                    CameraUpdate.newLatLngZoom(posicion, 15),
                  );
                }
              },

              markers: {
                Marker(
                  markerId: MarkerId(mensajeroId),
                  position: posicion,
                  infoWindow: const InfoWindow(
                    title: 'Tu mensajero',
                    snippet: 'Última ubicación recibida',
                  ),
                ),
              },

              myLocationEnabled: false,
              myLocationButtonEnabled: false,
              zoomControlsEnabled: true,
              mapToolbarEnabled: false,
            ),
          ),

          Padding(
            padding: const EdgeInsets.all(15),
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: _amarillo,
                foregroundColor: Colors.black,
                minimumSize: const Size(double.infinity, 45),
              ),

              onPressed: () {
                _controladorMapa?.animateCamera(
                  CameraUpdate.newLatLngZoom(posicion, 16),
                );
              },

              icon: const Icon(Icons.my_location),

              label: const Text('Localizar mi mensajero'),
            ),
          ),

          const Padding(
            padding: EdgeInsets.fromLTRB(15, 0, 15, 15),
            child: Text(
              'La ubicación puede presentar pequeñas '
              'variaciones según la señal GPS.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.grey, fontSize: 12),
            ),
          ),
        ],
      ),
    );
  }

  Widget consultarUbicacion(String mensajeroId) {
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      key: ValueKey(mensajeroId),

      stream: _db
          .collection('ubicaciones_mensajeros')
          .doc(mensajeroId)
          .snapshots(),

      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return mensaje(
            'Ubicación temporalmente no disponible.',
            icono: Icons.gps_off,
            color: Colors.orange,
          );
        }

        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Padding(
            padding: EdgeInsets.all(25),
            child: CircularProgressIndicator(),
          );
        }

        if (!snapshot.hasData || !snapshot.data!.exists) {
          return mensaje(
            'Esperando la señal GPS del mensajero.',
            icono: Icons.gps_not_fixed,
          );
        }

        final datos = snapshot.data!.data();

        if (datos == null) {
          return mensaje('Ubicación no disponible.');
        }

        return mostrarMapa(mensajeroId, datos);
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final usuario = FirebaseAuth.instance.currentUser;

    if (usuario == null) {
      return mensaje('No tienes una sesión activa.', icono: Icons.lock_outline);
    }

    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      key: ValueKey(widget.codigo),

      stream: _db.collection('solicitudes').doc(widget.codigo).snapshots(),

      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return mensaje(
            'El mapa GPS está disponible únicamente '
            'para el cliente que solicitó el servicio.',
            icono: Icons.lock_outline,
          );
        }

        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Padding(
            padding: EdgeInsets.all(20),
            child: CircularProgressIndicator(),
          );
        }

        if (!snapshot.hasData || !snapshot.data!.exists) {
          return const SizedBox.shrink();
        }

        final datos = snapshot.data!.data();

        if (datos == null) {
          return const SizedBox.shrink();
        }
       
        if (datos['usuarioId'] != usuario.uid) {
          return mensaje(
            'No tienes autorización para consultar '
            'esta ubicación.',
            icono: Icons.lock_outline,
          );
        }

        final estado = (datos['estado'] ?? '')
            .toString()
            .toLowerCase()
            .replaceAll(' ', '_');

        if (!estadoActivo(estado)) {
          return const SizedBox.shrink();
        }

        final mensajeroId = datos['mensajeroId'];

        if (mensajeroId is! String || mensajeroId.isEmpty) {
          return mensaje(
            'Esperando la asignación del mensajero.',
            icono: Icons.delivery_dining,
          );
        }

        return consultarUbicacion(mensajeroId);
      },
    );
  }
}
