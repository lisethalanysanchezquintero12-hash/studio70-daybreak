import 'package:cloud_firestore/cloud_firestore.dart';

class ValidadorFinanciero {
  static const int tarifaMinima = 6000;
  static const double porcentajeComision = 0.10;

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

    if (precio < tarifaMinima ||
        comision < 0 ||
        ganancia < 0) {
      return false;
    }

    // VALIDAR COMISION DEL 10%
    final comisionEsperada =
        (precio * porcentajeComision).round();

    if (comision != comisionEsperada) {
      return false;
    }

    // VALIDAR GANANCIA DEL MENSAJERO
    if (ganancia != precio - comisionEsperada) {
      return false;
    }

    // VALIDAR FECHA DE ENTREGA
    if (fecha is! Timestamp) {
      return false;
    }

    if (fecha.toDate().isAfter(
      ahora ?? DateTime.now(),
    )) {
      return false;
    }

    return true;
  }
}