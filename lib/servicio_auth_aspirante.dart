class ServicioAuthAspirante {
  ServicioAuthAspirante._();

  static final RegExp _controles = RegExp(r'[\x00-\x1F\x7F]');

  static String _validarTexto(String valor, int minimo, int maximo) {
    final texto = valor.trim();

    if (texto.length < minimo ||
        texto.length > maximo ||
        _controles.hasMatch(texto)) {
      throw ArgumentError('Texto invalido.');
    }

    return texto;
  }

  static String validarNombre(String valor) {
    return _validarTexto(valor, 3, 100);
  }

  static String validarMunicipio(String valor) {
    return _validarTexto(valor, 2, 80);
  }

  static String validarTelefono(String valor) {
    final telefono = valor.trim();

    if (!RegExp(r'^3[0-9]{9}$').hasMatch(telefono)) {
      throw ArgumentError('Telefono invalido.');
    }

    return telefono;
  }

  static String validarCorreo(String valor) {
    final correo = valor.trim();

    if (correo.length > 254 ||
        _controles.hasMatch(correo) ||
        !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(correo)) {
      throw ArgumentError('Correo invalido.');
    }

    return correo;
  }

  static void validarContrasena(String contrasena, String confirmacion) {
    if (contrasena.length < 8 ||
        contrasena.length > 128 ||
        contrasena != confirmacion) {
      throw ArgumentError('Contrasena invalida.');
    }
  }

  static String validarTipoVehiculo(String valor) {
    final tipo = valor.trim().toLowerCase();

    const permitidos = {'moto', 'bicicleta', 'carro', 'a_pie'};

    if (!permitidos.contains(tipo)) {
      throw ArgumentError('Vehiculo invalido.');
    }

    return tipo;
  }

  static String validarPlaca(String valor, String tipoVehiculo) {
    final tipo = validarTipoVehiculo(tipoVehiculo);
    final placa = valor.trim().toUpperCase();

    final motorizado = tipo == 'moto' || tipo == 'carro';

    if (motorizado) {
      if (!RegExp(r'^[A-Z]{3}[0-9]{2}[A-Z0-9]$').hasMatch(placa)) {
        throw ArgumentError('Placa invalida.');
      }
    } else if (placa.isNotEmpty) {
      throw ArgumentError('Vehiculo no requiere placa.');
    }

    return placa;
  }

  static Map<String, String> prepararSolicitud({
    required String nombre,
    required String telefono,
    required String municipio,
    required String tipoVehiculo,
    required String placa,
  }) {
    final tipo = validarTipoVehiculo(tipoVehiculo);

    return Map<String, String>.unmodifiable({
      'nombre': validarNombre(nombre),
      'telefono': validarTelefono(telefono),
      'municipio': validarMunicipio(municipio),
      'tipoVehiculo': tipo,
      'placa': validarPlaca(placa, tipo),
    });
  }
}
