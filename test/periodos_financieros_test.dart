import 'package:flutter_test/flutter_test.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:studio70_prueba/periodos_financieros.dart';

void main() {
  Map<String, dynamic> servicio(DateTime fecha) {
    return {
      'estado': 'entregado',
      'precioTotal': 12000,
      'comisionEmpresa': 1200,
      'gananciaMensajero': 10800,
      'fechaEntrega': Timestamp.fromDate(fecha),
    };
  }

  test('01 - Ganancias del mismo dia', () {
    final resultado = PeriodosFinancieros.calcular([
      servicio(DateTime.utc(2026, 12, 3, 15)),
    ], ahora: DateTime.utc(2026, 12, 3, 20));

    expect(resultado.hoy, 10800);
    expect(resultado.semana, 10800);
    expect(resultado.mes, 10800);
    expect(resultado.acumulado, 10800);
    expect(resultado.servicios, 1);
  });

  test('02 - Cambio de dia en Colombia', () {
    final resultado = PeriodosFinancieros.calcular([
      servicio(DateTime.utc(2026, 12, 4, 4, 59)),
    ], ahora: DateTime.utc(2026, 12, 4, 5));

    expect(resultado.hoy, 0);
    expect(resultado.semana, 10800);
    expect(resultado.mes, 10800);
    expect(resultado.acumulado, 10800);
  });

  test('03 - Cambio de semana el lunes', () {
    final resultado = PeriodosFinancieros.calcular([
      servicio(DateTime.utc(2026, 12, 7, 4, 59)),
    ], ahora: DateTime.utc(2026, 12, 7, 5));

    expect(resultado.hoy, 0);
    expect(resultado.semana, 0);
    expect(resultado.mes, 10800);
    expect(resultado.acumulado, 10800);
  });

  test('04 - Cambio de mes', () {
    final resultado = PeriodosFinancieros.calcular([
      servicio(DateTime.utc(2026, 12, 1, 4, 59)),
    ], ahora: DateTime.utc(2026, 12, 1, 5));

    expect(resultado.hoy, 0);
    expect(resultado.semana, 10800);
    expect(resultado.mes, 0);
    expect(resultado.acumulado, 10800);
  });

  test('05 - Cambio de ano', () {
    final resultado = PeriodosFinancieros.calcular([
      servicio(DateTime.utc(2027, 1, 1, 4, 59)),
    ], ahora: DateTime.utc(2027, 1, 1, 5));

    expect(resultado.hoy, 0);
    expect(resultado.semana, 10800);
    expect(resultado.mes, 0);
    expect(resultado.acumulado, 10800);
  });

  test('06 - Rechazar servicios futuros', () {
    final resultado = PeriodosFinancieros.calcular([
      servicio(DateTime.utc(2026, 12, 4, 20)),
    ], ahora: DateTime.utc(2026, 12, 3, 20));

    expect(resultado.acumulado, 0);
    expect(resultado.servicios, 0);
  });

  test('07 - Rechazar servicios pendientes', () {
    final datos = servicio(DateTime.utc(2026, 12, 3, 15))
      ..['estado'] = 'pendiente';

    final resultado = PeriodosFinancieros.calcular([
      datos,
    ], ahora: DateTime.utc(2026, 12, 3, 20));

    expect(resultado.acumulado, 0);
    expect(resultado.servicios, 0);
  });

  test('08 - Rechazar comision incorrecta', () {
    final datos = servicio(DateTime.utc(2026, 12, 3, 15))
      ..['comisionEmpresa'] = 100
      ..['gananciaMensajero'] = 11900;

    final resultado = PeriodosFinancieros.calcular([
      datos,
    ], ahora: DateTime.utc(2026, 12, 3, 20));

    expect(resultado.acumulado, 0);
    expect(resultado.servicios, 0);
  });

  test('09 - Sumar multiples servicios', () {
    final resultado = PeriodosFinancieros.calcular([
      servicio(DateTime.utc(2026, 12, 3, 15)),
      servicio(DateTime.utc(2026, 12, 2, 15)),
      servicio(DateTime.utc(2026, 11, 25, 15)),
    ], ahora: DateTime.utc(2026, 12, 3, 20));

    expect(resultado.hoy, 10800);
    expect(resultado.semana, 21600);
    expect(resultado.mes, 21600);
    expect(resultado.acumulado, 32400);
    expect(resultado.servicios, 3);
  });

  test('10 - Historial sin servicios', () {
    final resultado = PeriodosFinancieros.calcular(
      [],
      ahora: DateTime.utc(2026, 12, 3, 20),
    );

    expect(resultado.hoy, 0);
    expect(resultado.semana, 0);
    expect(resultado.mes, 0);
    expect(resultado.acumulado, 0);
    expect(resultado.servicios, 0);
  });
}
