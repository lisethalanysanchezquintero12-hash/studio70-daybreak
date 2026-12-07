class IdentidadAuthAspirante {
  const IdentidadAuthAspirante({required this.uid, required this.anonimo});

  final String uid;
  final bool anonimo;
}

class ContinuidadAuthAspirante {
  ContinuidadAuthAspirante(IdentidadAuthAspirante identidad)
    : _identidad = identidad {
    if (identidad.uid.trim().isEmpty) {
      throw ArgumentError('Identidad invalida.');
    }
  }

  IdentidadAuthAspirante _identidad;

  bool _invalidada = false;
  bool _vinculacionPendiente = false;
  bool _cerrada = false;

  bool get valida => !_invalidada && !_cerrada;

  bool get vinculacionPendiente => valida && _vinculacionPendiente;

  String get uid => _identidad.uid;

  void invalidar() {
    _invalidada = true;
    _vinculacionPendiente = false;
  }

  void observar(IdentidadAuthAspirante? actual) {
    if (!valida) {
      return;
    }

    if (actual == null || actual.uid != _identidad.uid) {
      invalidar();
      return;
    }

    if (actual.anonimo == _identidad.anonimo) {
      return;
    }

    if (_vinculacionPendiente && _identidad.anonimo && !actual.anonimo) {
      _identidad = actual;
      _vinculacionPendiente = false;
      return;
    }

    invalidar();
  }

  void exigir(IdentidadAuthAspirante? actual) {
    observar(actual);

    if (!valida) {
      throw StateError('Continuidad de sesion perdida.');
    }
  }

  void iniciarVinculacion(IdentidadAuthAspirante? actual) {
    exigir(actual);

    if (!_identidad.anonimo || _vinculacionPendiente) {
      throw StateError('Vinculacion no autorizada.');
    }

    _vinculacionPendiente = true;
  }

  void confirmarVinculacion(IdentidadAuthAspirante? actual) {
    exigir(actual);

    if (_identidad.anonimo || _vinculacionPendiente) {
      invalidar();
      throw StateError('Vinculacion no confirmada.');
    }
  }

  void cancelarVinculacion() {
    invalidar();
  }

  void cerrar() {
    _cerrada = true;
    _vinculacionPendiente = false;
  }
}

class BloqueoAuthAspirante {
  bool _activa = false;

  bool get activa => _activa;

  Future<T> ejecutar<T>(Future<T> Function() operacion) async {
    if (_activa) {
      throw StateError('Operacion de autenticacion activa.');
    }

    _activa = true;

    try {
      return await operacion();
    } finally {
      _activa = false;
    }
  }
}

class EntornoAuthAspirante {
  EntornoAuthAspirante._();

  static void verificar({
    required bool usarEmuladores,
    required String proyecto,
    required bool conexionesLocalesConfirmadas,
  }) {
    if (!usarEmuladores ||
        proyecto != 'demo-studio70-restauracion' ||
        !conexionesLocalesConfirmadas) {
      throw StateError('Entorno de autenticacion no autorizado.');
    }
  }
}
