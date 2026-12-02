import 'package:cloud_firestore/cloud_firestore.dart';

class ValidadorFinanciero {
  static bool esServicioValido(
    Map<String, dynamic> datos, {
    DateTime? ahora,
  }) {
    if (datos['estado'] != 'entregado') {
      return false;
    }

    final precio = datos['precioTotal'];
    final comision = datos['comisionEmpresa'];
    final ganancia = datos['gananciaMensajero'];
    final fecha = datos['fechaEntrega'];

    if (precio is! int ||
        comision is! int ||
        ganancia is! int) {
      return false;
    }

    if (precio < 6000 ||
        comision < 0 ||
        ganancia < 0) {
      return false;
    }

    if (comision + ganancia != precio) {
      return false;
    }

    if (fecha is! Timestamp) {
      return false;
    }

    if (fecha.toDate().isAfter(ahora ?? DateTime.now())) {
      return false;
    }

    return true;
  }
}
