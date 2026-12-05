import 'package:flutter_test/flutter_test.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:studio70_prueba/validador_financiero.dart';

void main() {
  final ahora = DateTime.utc(2026, 12, 1, 20);

  Map<String, dynamic> servicioValido() {
    return {
      'estado': 'entregado',
      'precioTotal': 12000,
      'comisionEmpresa': 1200,
      'gananciaMensajero': 10800,
      'fechaEntrega': Timestamp.fromDate(
        ahora.subtract(const Duration(hours: 1)),
      ),
    };
  }

  bool validar(Map<String, dynamic> datos) {
    return ValidadorFinanciero.esServicioValido(
      datos,
      ahora: ahora,
    );
  }

  test('01 - Aceptar servicio entregado valido', () {
    expect(validar(servicioValido()), isTrue);
  });

  test('02 - Aceptar tarifa minima de 6000', () {
    final datos = servicioValido()
      ..['precioTotal'] = 6000
      ..['comisionEmpresa'] = 600
      ..['gananciaMensajero'] = 5400;

    expect(validar(datos), isTrue);
  });

  test('03 - Rechazar servicio cancelado', () {
    final datos = servicioValido()
      ..['estado'] = 'cancelado';

    expect(validar(datos), isFalse);
  });

  test('04 - Rechazar servicio pendiente', () {
    final datos = servicioValido()
      ..['estado'] = 'pendiente';

    expect(validar(datos), isFalse);
  });

  test('05 - Rechazar servicio asignado', () {
    final datos = servicioValido()
      ..['estado'] = 'asignado';

    expect(validar(datos), isFalse);
  });

  test('06 - Rechazar servicio recogido', () {
    final datos = servicioValido()
      ..['estado'] = 'recogido';

    expect(validar(datos), isFalse);
  });

  test('07 - Rechazar servicio en camino', () {
    final datos = servicioValido()
      ..['estado'] = 'en_camino';

    expect(validar(datos), isFalse);
  });

  test('08 - Rechazar precio inferior al minimo', () {
    final datos = servicioValido()
      ..['precioTotal'] = 5000
      ..['comisionEmpresa'] = 500
      ..['gananciaMensajero'] = 4500;

    expect(validar(datos), isFalse);
  });

  test('09 - Rechazar comision negativa', () {
    final datos = servicioValido()
      ..['comisionEmpresa'] = -100
      ..['gananciaMensajero'] = 12100;

    expect(validar(datos), isFalse);
  });

  test('10 - Rechazar ganancia negativa', () {
    final datos = servicioValido()
      ..['comisionEmpresa'] = 12100
      ..['gananciaMensajero'] = -100;

    expect(validar(datos), isFalse);
  });

  test('11 - Rechazar valores inconsistentes', () {
    final datos = servicioValido()
      ..['gananciaMensajero'] = 9999;

    expect(validar(datos), isFalse);
  });

  test('12 - Rechazar servicio sin fecha de entrega', () {
    final datos = servicioValido()
      ..remove('fechaEntrega');

    expect(validar(datos), isFalse);
  });

  test('13 - Rechazar fecha de entrega futura', () {
    final datos = servicioValido()
      ..['fechaEntrega'] = Timestamp.fromDate(
        ahora.add(const Duration(days: 1)),
      );

    expect(validar(datos), isFalse);
  });

  test('14 - Rechazar precio en formato texto', () {
    final datos = servicioValido()
      ..['precioTotal'] = '12000';

    expect(validar(datos), isFalse);
  });

  test('15 - Rechazar registro financiero incompleto', () {
    final datos = servicioValido()
      ..remove('gananciaMensajero');

    expect(validar(datos), isFalse);
  });
    test('16 - Rechazar comision diferente al 10%', () {
    final datos = servicioValido()
      ..['comisionEmpresa'] = 100
      ..['gananciaMensajero'] = 11900;

    expect(validar(datos), isFalse);
  });

  test('17 - Aceptar redondeo correcto de comision', () {
    final datos = servicioValido()
      ..['precioTotal'] = 12755
      ..['comisionEmpresa'] = 1276
      ..['gananciaMensajero'] = 11479;

    expect(validar(datos), isTrue);
  });

  test('18 - Rechazar redondeo incorrecto de comision', () {
    final datos = servicioValido()
      ..['precioTotal'] = 12755
      ..['comisionEmpresa'] = 1275
      ..['gananciaMensajero'] = 11480;

    expect(validar(datos), isFalse);
  });
}

