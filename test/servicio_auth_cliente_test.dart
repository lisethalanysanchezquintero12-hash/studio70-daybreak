import 'package:flutter_test/flutter_test.dart';

import '../lib/servicio_auth_cliente.dart';

void main() {
  group('Validacion del nombre del cliente', () {
    test('01 - Nombre valido', () {
      expect(
        ServicioAuthCliente.validarNombre('Cliente Prueba'),
        'Cliente Prueba',
      );
    });

    test('02 - Elimina espacios exteriores', () {
      expect(
        ServicioAuthCliente.validarNombre('  Cliente Prueba  '),
        'Cliente Prueba',
      );
    });

    test('03 - Nombre vacio rechazado', () {
      expect(() => ServicioAuthCliente.validarNombre(''), throwsArgumentError);
    });

    test('04 - Nombre demasiado corto', () {
      expect(
        () => ServicioAuthCliente.validarNombre('AB'),
        throwsArgumentError,
      );
    });

    test('05 - Nombre de longitud minima', () {
      expect(ServicioAuthCliente.validarNombre('Ana'), 'Ana');
    });

    test('06 - Nombre de longitud maxima', () {
      final nombre = List.filled(100, 'A').join();

      expect(ServicioAuthCliente.validarNombre(nombre), nombre);
    });

    test('07 - Nombre superior al limite', () {
      final nombre = List.filled(101, 'A').join();

      expect(
        () => ServicioAuthCliente.validarNombre(nombre),
        throwsArgumentError,
      );
    });

    test('08 - Caracter nulo rechazado', () {
      final nombre = 'Cliente${String.fromCharCode(0)}Prueba';

      expect(
        () => ServicioAuthCliente.validarNombre(nombre),
        throwsArgumentError,
      );
    });

    test('09 - Caracter DEL rechazado', () {
      final nombre = 'Cliente${String.fromCharCode(127)}Prueba';

      expect(
        () => ServicioAuthCliente.validarNombre(nombre),
        throwsArgumentError,
      );
    });

    test('10 - Salto de linea interno rechazado', () {
      expect(
        () => ServicioAuthCliente.validarNombre('Cliente\nPrueba'),
        throwsArgumentError,
      );
    });
  });

  group('Validacion del telefono colombiano', () {
    test('11 - Celular valido', () {
      expect(ServicioAuthCliente.validarTelefono('3000000000'), '3000000000');
    });

    test('12 - Espacios exteriores eliminados', () {
      expect(ServicioAuthCliente.validarTelefono(' 3000000000 '), '3000000000');
    });

    test('13 - Telefono vacio', () {
      expect(
        () => ServicioAuthCliente.validarTelefono(''),
        throwsArgumentError,
      );
    });

    test('14 - Telefono demasiado corto', () {
      expect(
        () => ServicioAuthCliente.validarTelefono('300000000'),
        throwsArgumentError,
      );
    });

    test('15 - Telefono demasiado largo', () {
      expect(
        () => ServicioAuthCliente.validarTelefono('30000000000'),
        throwsArgumentError,
      );
    });

    test('16 - Prefijo no autorizado', () {
      expect(
        () => ServicioAuthCliente.validarTelefono('2000000000'),
        throwsArgumentError,
      );
    });

    test('17 - Telefono con letras', () {
      expect(
        () => ServicioAuthCliente.validarTelefono('300ABC0000'),
        throwsArgumentError,
      );
    });

    test('18 - Telefono con espacios internos', () {
      expect(
        () => ServicioAuthCliente.validarTelefono('300 0000000'),
        throwsArgumentError,
      );
    });
  });

  group('Validacion del correo electronico', () {
    test('19 - Correo valido', () {
      expect(
        ServicioAuthCliente.validarCorreo('cliente@studio70.test'),
        'cliente@studio70.test',
      );
    });

    test('20 - Espacios exteriores eliminados', () {
      expect(
        ServicioAuthCliente.validarCorreo(' cliente@studio70.test '),
        'cliente@studio70.test',
      );
    });

    test('21 - Correo vacio', () {
      expect(() => ServicioAuthCliente.validarCorreo(''), throwsArgumentError);
    });

    test('22 - Correo sin arroba', () {
      expect(
        () => ServicioAuthCliente.validarCorreo('cliente.studio70.test'),
        throwsArgumentError,
      );
    });

    test('23 - Correo sin dominio completo', () {
      expect(
        () => ServicioAuthCliente.validarCorreo('cliente@studio70'),
        throwsArgumentError,
      );
    });

    test('24 - Correo con espacios internos', () {
      expect(
        () => ServicioAuthCliente.validarCorreo('cliente prueba@studio70.test'),
        throwsArgumentError,
      );
    });

    test('25 - Correo superior al limite', () {
      final correo = '${List.filled(255, 'a').join()}@studio70.test';

      expect(
        () => ServicioAuthCliente.validarCorreo(correo),
        throwsArgumentError,
      );
    });
  });
}
