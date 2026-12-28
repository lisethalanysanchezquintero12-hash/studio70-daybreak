import 'package:flutter_test/flutter_test.dart';
import 'package:studio70_prueba/solicitar_combo.dart';
import 'package:studio70_prueba/ruta_activa_mensajero.dart';

Map<String, dynamic> cotizacion() => {
  'exitoso': true,
  'modalidad': 'combo',
  'versionTarifa': 2,
  'moneda': 'COP',
  'cantidadEntregas': 2,
  'cotizacionId': 'ABCDEFGHIJKLMNOPQRST',
  'fechaVencimiento': DateTime.now().millisecondsSinceEpoch + 60000,
  'precioTotal': 25000,
  'entregas': [
    {
      'orden': 1,
      'zona': 'bello',
      'precio': 10000,
      'destino': {'direccion': 'Bello'},
    },
    {
      'orden': 2,
      'zona': 'sabaneta',
      'precio': 15000,
      'destino': {'direccion': 'Sabaneta'},
    },
  ],
};

void main() {
  test('01 cotizacion valida y precio por parada', () {
    final c = CotizacionComboVista.parse(cotizacion(), 2);
    expect(c.total, 25000);
    expect(c.vigente, isTrue);
    expect(pesosCombo(c.total), r'$25.000');
  });
  test('02 cotizacion incoherente o vencida', () {
    expect(
      () => CotizacionComboVista.parse({...cotizacion(), 'precioTotal': 1}, 2),
      throwsFormatException,
    );
    expect(
      () => CotizacionComboVista.parse(cotizacion(), 3),
      throwsFormatException,
    );
    final c = CotizacionComboVista.parse({
      ...cotizacion(),
      'fechaVencimiento': 1,
    }, 2);
    expect(c.vigente, isFalse);
  });
  test('03 ruta vial y geometria invalida', () {
    final p = decodificarRutaActiva(r'_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(p.length, 3);
    expect(p.first.latitude, closeTo(38.5, 0.00001));
    expect(() => decodificarRutaActiva(''), throwsFormatException);
    expect(() => decodificarRutaActiva('_'), throwsFormatException);
  });
}
