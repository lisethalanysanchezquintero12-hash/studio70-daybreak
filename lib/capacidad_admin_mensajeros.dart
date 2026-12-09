const int maxServiciosAdmin = 10;

List<String>? serviciosActivosAdmin(Map<String, dynamic> datos) {
  final anterior = datos['servicioActualId'];
  final patron = RegExp(r'^[A-Za-z0-9]{20}$');

  if (!datos.containsKey('serviciosActivosIds')) {
    if (anterior == null) return <String>[];

    if (anterior is String && patron.hasMatch(anterior)) {
      return <String>[anterior];
    }

    return null;
  }

  final activos = datos['serviciosActivosIds'];

  if (activos is! List ||
      activos.length > maxServiciosAdmin ||
      activos.any((id) => id is! String || !patron.hasMatch(id))) {
    return null;
  }

  final lista = activos.cast<String>().toList();

  if (lista.toSet().length != lista.length ||
      anterior != (lista.isEmpty ? null : lista.first)) {
    return null;
  }

  return lista;
}

bool tieneServiciosAdmin(Map<String, dynamic> datos) {
  final activos = serviciosActivosAdmin(datos);
  return activos == null || activos.isNotEmpty;
}

bool capacidadDisponibleAdmin(Map<String, dynamic> datos) {
  final activos = serviciosActivosAdmin(datos);

  return datos['activo'] == true &&
      datos['disponible'] == true &&
      activos != null &&
      activos.length < maxServiciosAdmin;
}

String resumenServiciosAdmin(Map<String, dynamic> datos) {
  final activos = serviciosActivosAdmin(datos);

  if (activos == null) return 'Perfil por verificar';

  if (activos.isEmpty) return '0/10 - Sin servicios activos';

  return '${activos.length}/10\n${activos.join('\n')}';
}

String contadorServiciosAdmin(Map<String, dynamic> datos) {
  final activos = serviciosActivosAdmin(datos);

  if (activos == null) return 'Perfil por verificar';

  return '${activos.length}/10 servicios activos';
}
