import 'firebase_conexiones.dart';

import 'dart:math';

class SugerenciaDireccion {
  final String placeId;
  final String descripcion;

  const SugerenciaDireccion({required this.placeId, required this.descripcion});
}

class UbicacionSeleccionada {
  final String direccion;
  final double latitud;
  final double longitud;
  final String municipio;
  final String barrio;
  final String departamento;
  final String placeId;

  const UbicacionSeleccionada({
    required this.direccion,
    required this.latitud,
    required this.longitud,
    this.municipio = '',
    this.barrio = '',
    this.departamento = '',
    this.placeId = '',
  });
}

class GooglePlacesService {
  final _funciones = FirebaseConexiones.funciones;

  String? _token;

  String _generarToken() {
    final random = Random.secure();

    return List.generate(
      16,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
  }

  Future<List<SugerenciaDireccion>> buscarDirecciones(String texto) async {
    if (texto.trim().length < 3) {
      return [];
    }

    _token ??= _generarToken();

    final respuesta = await _funciones.httpsCallable('buscarDirecciones').call({
      'texto': texto.trim(),
      'sessionToken': _token,
    });

    final datos = Map<String, dynamic>.from(respuesta.data as Map);

    final sugerencias = datos['sugerencias'] as List;

    return sugerencias.map((elemento) {
      final item = Map<String, dynamic>.from(elemento as Map);

      return SugerenciaDireccion(
        placeId: item['placeId'] as String,
        descripcion: item['descripcion'] as String,
      );
    }).toList();
  }

  Future<UbicacionSeleccionada> obtenerUbicacion(
    SugerenciaDireccion sugerencia,
  ) async {
    try {
      final respuesta = await _funciones.httpsCallable('obtenerUbicacion').call(
        {'placeId': sugerencia.placeId, 'sessionToken': _token},
      );

      final datos = Map<String, dynamic>.from(respuesta.data as Map);

      return UbicacionSeleccionada(
        direccion: datos['direccion'] as String,
        latitud: (datos['latitud'] as num).toDouble(),
        longitud: (datos['longitud'] as num).toDouble(),
        municipio: datos['municipio'] as String? ?? '',
        barrio: datos['barrio'] as String? ?? '',
        departamento: datos['departamento'] as String? ?? '',
        placeId: datos['placeId'] as String,
      );
    } finally {
      _token = null;
    }
  }

  void reiniciarSesion() {
    _token = null;
  }
}
