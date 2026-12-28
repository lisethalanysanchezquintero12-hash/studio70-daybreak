import 'firebase_conexiones.dart';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

class MapaPrueba extends StatelessWidget {
  const MapaPrueba({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Mapa STUDIO 70')),
      body: /* STUDIO70_MAPA_DEMO_V1 */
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
              initialCameraPosition: const CameraPosition(
                target: LatLng(6.2442, -75.5812),
                zoom: 13,
              ),
              zoomControlsEnabled: true,
              mapType: MapType.normal,
            ),
    );
  }
}
