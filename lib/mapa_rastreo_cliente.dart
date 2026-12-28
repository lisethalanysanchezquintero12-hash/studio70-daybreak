import 'package:flutter/foundation.dart';

import 'firebase_conexiones.dart';

import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';

import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';

import 'package:google_maps_flutter/google_maps_flutter.dart';

class MapaRastreoCliente extends StatefulWidget {
  final String codigo;

  const MapaRastreoCliente({super.key, required this.codigo});

  @override
  State<MapaRastreoCliente> createState() => _MapaRastreoClienteState();
}

class _MapaRastreoClienteState extends State<MapaRastreoCliente> {
  final FirebaseFirestore _db = FirebaseConexiones.firestore;

  GoogleMapController? _controladorMapa;

  Timer? _temporizador;

  Stream<DocumentSnapshot<Map<String, dynamic>>>? _streamSolicitud;
  Stream<DocumentSnapshot<Map<String, dynamic>>>? _streamUbicacion;

  String? _codigoSuscrito;
  String? _mensajeroSuscrito;

  Stream<DocumentSnapshot<Map<String, dynamic>>> _solicitudActual() {
    if (_streamSolicitud == null || _codigoSuscrito != widget.codigo) {
      _codigoSuscrito = widget.codigo;
      _streamUbicacion = null;
      _mensajeroSuscrito = null;

      _streamSolicitud = _db
          .collection('solicitudes')
          .doc(widget.codigo)
          .snapshots(includeMetadataChanges: true);
    }

    return _streamSolicitud!;
  }

  Stream<DocumentSnapshot<Map<String, dynamic>>> _ubicacionActual(
    String mensajeroId,
  ) {
    if (_streamUbicacion == null || _mensajeroSuscrito != mensajeroId) {
      _mensajeroSuscrito = mensajeroId;

      _streamUbicacion = _db
          .collection('ubicaciones_mensajeros')
          .doc(mensajeroId)
          .snapshots(includeMetadataChanges: true);
    }

    return _streamUbicacion!;
  }

  StreamSubscription<User?>? _suscripcionSesion;
  FirebaseAuth? _authSesion;
  String? _uidSesion;
  bool _sesionValida = false;
  bool _sesionInvalidada = false;

  bool _sesionVigente(String uid) {
    return mounted &&
        !_sesionInvalidada &&
        _sesionValida &&
        _uidSesion == uid &&
        identical(_authSesion, FirebaseConexiones.auth) &&
        _authSesion?.currentUser?.uid == uid;
  }

  void _invalidarSesion() {
    if (!mounted || _sesionInvalidada) return;

    setState(() {
      _sesionInvalidada = true;
      _temporizador?.cancel();
      _streamSolicitud = null;
      _streamUbicacion = null;
      _codigoSuscrito = null;
      _mensajeroSuscrito = null;
      _sesionValida = false;
      _centradoInicial = false;
      _controladorMapa = null;
    });
  }

  bool _centradoInicial = false;

  final Color _amarillo = const Color(0xFFFFC107);

  @override
  void initState() {
    super.initState();

    final auth = FirebaseConexiones.auth;
    _authSesion = auth;
    _uidSesion = auth.currentUser?.uid;

    _suscripcionSesion = auth.authStateChanges().listen(
      (usuario) {
        if (!mounted || _sesionInvalidada) return;

        if (_uidSesion == null ||
            usuario == null ||
            usuario.uid != _uidSesion ||
            !identical(auth, FirebaseConexiones.auth) ||
            auth.currentUser?.uid != _uidSesion) {
          _invalidarSesion();
          return;
        }

        if (!_sesionValida) {
          setState(() {
            _sesionValida = true;
          });
        }
      },
      onError: (Object error) {
        _invalidarSesion();
      },
      onDone: _invalidarSesion,
    );

    _temporizador = Timer.periodic(const Duration(seconds: 5), (_) {
      if (mounted) {
        setState(() {});
      }
    });
  }

  @override
  void dispose() {
    _sesionInvalidada = true;
    _sesionValida = false;
    _suscripcionSesion?.cancel();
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

  Widget mostrarMapa(
    String mensajeroId,
    Map<String, dynamic> datos,
    String uid,
  ) {
    if (!_sesionVigente(uid)) {
      return const SizedBox.shrink();
    }

    final codigoMapa = widget.codigo;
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
                    initialCameraPosition: CameraPosition(
                      target: posicion,
                      zoom: 15,
                    ),

                    onMapCreated: (controlador) {
                      if (!_sesionVigente(uid) ||
                          widget.codigo != codigoMapa ||
                          _mensajeroSuscrito != mensajeroId) {
                        return;
                      }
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
                if (!_sesionVigente(uid) ||
                    widget.codigo != codigoMapa ||
                    _mensajeroSuscrito != mensajeroId) {
                  return;
                }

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

  Widget consultarUbicacion(String mensajeroId, String uid) {
    if (!_sesionVigente(uid)) {
      return const SizedBox.shrink();
    }
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      key: ValueKey("$uid/${widget.codigo}/$mensajeroId"),

      stream: _ubicacionActual(mensajeroId),

      builder: (context, snapshot) {
        if (!_sesionVigente(uid)) {
          return const SizedBox.shrink();
        }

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

        if (snapshot.data!.metadata.isFromCache ||
            snapshot.data!.metadata.hasPendingWrites) {
          return mensaje('Esperando ubicación GPS verificada.');
        }

        return mostrarMapa(mensajeroId, datos, uid);
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || !_sesionVigente(usuario.uid)) {
      return mensaje('No tienes una sesión activa.', icono: Icons.lock_outline);
    }

    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      key: ValueKey("${usuario.uid}/${widget.codigo}"),

      stream: _solicitudActual(),

      builder: (context, snapshot) {
        if (!_sesionVigente(usuario.uid)) {
          return const SizedBox.shrink();
        }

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

        if (snapshot.data!.metadata.isFromCache ||
            snapshot.data!.metadata.hasPendingWrites) {
          return mensaje('Esperando autorización del servidor.');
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

        return consultarUbicacion(mensajeroId, usuario.uid);
      },
    );
  }
}
