import 'package:cloud_firestore/cloud_firestore.dart';

import 'validador_financiero.dart';

class PeriodosFinancieros {
  final int hoy;
  final int semana;
  final int mes;
  final int acumulado;
  final int servicios;

  const PeriodosFinancieros({
    required this.hoy,
    required this.semana,
    required this.mes,
    required this.acumulado,
    required this.servicios,
  });

  static DateTime horaColombia(DateTime fecha) {
    return fecha.toUtc().subtract(const Duration(hours: 5));
  }

  static PeriodosFinancieros calcular(
    Iterable<Map<String, dynamic>> documentos, {
    DateTime? ahora,
  }) {
    final instanteActual = ahora ?? DateTime.now();

    final fechaActual = horaColombia(instanteActual);

    final inicioHoy = DateTime.utc(
      fechaActual.year,
      fechaActual.month,
      fechaActual.day,
    );

    final inicioSemana = inicioHoy.subtract(
      Duration(days: fechaActual.weekday - 1),
    );

    final inicioMes = DateTime.utc(fechaActual.year, fechaActual.month, 1);

    int hoy = 0;
    int semana = 0;
    int mes = 0;
    int acumulado = 0;
    int servicios = 0;

    for (final datos in documentos) {
      if (!ValidadorFinanciero.esServicioValido(datos, ahora: instanteActual)) {
        continue;
      }

      final ganancia = datos['gananciaMensajero'] as int;

      final fechaEntrega = horaColombia(
        (datos['fechaEntrega'] as Timestamp).toDate(),
      );

      acumulado += ganancia;
      servicios++;

      if (!fechaEntrega.isBefore(inicioHoy)) {
        hoy += ganancia;
      }

      if (!fechaEntrega.isBefore(inicioSemana)) {
        semana += ganancia;
      }

      if (!fechaEntrega.isBefore(inicioMes)) {
        mes += ganancia;
      }
    }

    return PeriodosFinancieros(
      hoy: hoy,
      semana: semana,
      mes: mes,
      acumulado: acumulado,
      servicios: servicios,
    );
  }
}
