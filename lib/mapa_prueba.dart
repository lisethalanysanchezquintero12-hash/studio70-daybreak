import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

class MapaPrueba extends StatelessWidget {
  const MapaPrueba({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Mapa STUDIO 70'),
      ),
      body: GoogleMap(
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