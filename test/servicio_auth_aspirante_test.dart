import 'package:flutter_test/flutter_test.dart';

import '../lib/servicio_auth_aspirante.dart';

void main() {
  group('Validaciones aspirantes', () {
    test('01 - Nombre valido', () {
      expect(
        ServicioAuthAspirante.validarNombre('  Juan Perez  '),
        'Juan Perez',
      );
    });

    test('02 - Nombre corto rechazado', () {
      expect(
        () => ServicioAuthAspirante.validarNombre('AB'),
        throwsArgumentError,
      );
    });

    test('03 - Nombre superior al limite', () {
      expect(
        () => ServicioAuthAspirante.validarNombre(List.filled(101, 'A').join()),
        throwsArgumentError,
      );
    });

    test('04 - Nombre con controles rechazado', () {
      expect(
        () => ServicioAuthAspirante.validarNombre('Juan\nPerez'),
        throwsArgumentError,
      );
    });

    test('05 - Municipio valido', () {
      expect(ServicioAuthAspirante.validarMunicipio(' Medellin '), 'Medellin');
    });

    test('06 - Municipio corto rechazado', () {
      expect(
        () => ServicioAuthAspirante.validarMunicipio('A'),
        throwsArgumentError,
      );
    });

    test('07 - Municipio superior al limite', () {
      expect(
        () =>
            ServicioAuthAspirante.validarMunicipio(List.filled(81, 'A').join()),
        throwsArgumentError,
      );
    });

    test('08 - Municipio con controles rechazado', () {
      expect(
        () => ServicioAuthAspirante.validarMunicipio('Me\x00dellin'),
        throwsArgumentError,
      );
    });

    test('09 - Telefono valido', () {
      expect(
        ServicioAuthAspirante.validarTelefono(' 3000000000 '),
        '3000000000',
      );
    });

    test('10 - Telefono corto rechazado', () {
      expect(
        () => ServicioAuthAspirante.validarTelefono('300000000'),
        throwsArgumentError,
      );
    });

    test('11 - Telefono largo rechazado', () {
      expect(
        () => ServicioAuthAspirante.validarTelefono('30000000000'),
        throwsArgumentError,
      );
    });

    test('12 - Prefijo incorrecto rechazado', () {
      expect(
        () => ServicioAuthAspirante.validarTelefono('2000000000'),
        throwsArgumentError,
      );
    });

    test('13 - Telefono con letras rechazado', () {
      expect(
        () => ServicioAuthAspirante.validarTelefono('300ABC0000'),
        throwsArgumentError,
      );
    });

    test('14 - Correo valido', () {
      expect(
        ServicioAuthAspirante.validarCorreo(' prueba@studio70.test '),
        'prueba@studio70.test',
      );
    });

    test('15 - Correo invalido', () {
      expect(
        () => ServicioAuthAspirante.validarCorreo('correo-invalido'),
        throwsArgumentError,
      );
    });

    test('16 - Correo con espacios internos', () {
      expect(
        () => ServicioAuthAspirante.validarCorreo('a b@studio70.test'),
        throwsArgumentError,
      );
    });

    test('17 - Correo demasiado largo', () {
      expect(
        () => ServicioAuthAspirante.validarCorreo(
          '${List.filled(255, 'a').join()}@studio70.test',
        ),
        throwsArgumentError,
      );
    });

    test('18 - Contrasena valida', () {
      expect(
        () => ServicioAuthAspirante.validarContrasena('Prueba123', 'Prueba123'),
        returnsNormally,
      );
    });

    test('19 - Contrasena corta rechazada', () {
      expect(
        () => ServicioAuthAspirante.validarContrasena('1234567', '1234567'),
        throwsArgumentError,
      );
    });

    test('20 - Contrasenas diferentes rechazadas', () {
      expect(
        () => ServicioAuthAspirante.validarContrasena('Prueba123', 'Prueba456'),
        throwsArgumentError,
      );
    });

    test('21 - Contrasena superior al limite', () {
      final clave = List.filled(129, 'A').join();

      expect(
        () => ServicioAuthAspirante.validarContrasena(clave, clave),
        throwsArgumentError,
      );
    });

    test('22 - Vehiculos autorizados', () {
      for (final tipo in ['moto', 'carro', 'bicicleta', 'a_pie']) {
        expect(ServicioAuthAspirante.validarTipoVehiculo(tipo), tipo);
      }
    });

    test('23 - Normalizacion del vehiculo', () {
      expect(ServicioAuthAspirante.validarTipoVehiculo(' MOTO '), 'moto');
    });

    test('24 - Vehiculo desconocido rechazado', () {
      expect(
        () => ServicioAuthAspirante.validarTipoVehiculo('avion'),
        throwsArgumentError,
      );
    });

    test('25 - Placa de moto valida', () {
      expect(ServicioAuthAspirante.validarPlaca(' abc12d ', 'moto'), 'ABC12D');
    });

    test('26 - Placa de carro valida', () {
      expect(ServicioAuthAspirante.validarPlaca('ABC123', 'carro'), 'ABC123');
    });

    test('27 - Moto sin placa rechazada', () {
      expect(
        () => ServicioAuthAspirante.validarPlaca('', 'moto'),
        throwsArgumentError,
      );
    });

    test('28 - Placa incorrecta rechazada', () {
      expect(
        () => ServicioAuthAspirante.validarPlaca('123ABC', 'carro'),
        throwsArgumentError,
      );
    });

    test('29 - Bicicleta sin placa autorizada', () {
      expect(ServicioAuthAspirante.validarPlaca('', 'bicicleta'), '');
    });

    test('30 - Aspirante a pie sin placa autorizado', () {
      expect(ServicioAuthAspirante.validarPlaca('', 'a_pie'), '');
    });

    test('31 - Bicicleta con placa rechazada', () {
      expect(
        () => ServicioAuthAspirante.validarPlaca('ABC123', 'bicicleta'),
        throwsArgumentError,
      );
    });

    test('32 - Aspirante a pie con placa rechazado', () {
      expect(
        () => ServicioAuthAspirante.validarPlaca('ABC123', 'a_pie'),
        throwsArgumentError,
      );
    });

    test('33 - Solicitud contiene exactamente cinco campos', () {
      final datos = ServicioAuthAspirante.prepararSolicitud(
        nombre: 'Juan Perez',
        telefono: '3000000000',
        municipio: 'Medellin',
        tipoVehiculo: 'moto',
        placa: 'ABC12D',
      );

      expect(datos, {
        'nombre': 'Juan Perez',
        'telefono': '3000000000',
        'municipio': 'Medellin',
        'tipoVehiculo': 'moto',
        'placa': 'ABC12D',
      });

      expect(datos.length, 5);
      expect(datos.containsKey('uid'), isFalse);
      expect(datos.containsKey('correo'), isFalse);
      expect(datos.containsKey('contrasena'), isFalse);
      expect(datos.containsKey('rol'), isFalse);
      expect(datos.containsKey('estadoCuenta'), isFalse);
      expect(datos.containsKey('activo'), isFalse);
      expect(datos.containsKey('disponible'), isFalse);
    });

    test('34 - Solicitud no admite modificaciones', () {
      final datos = ServicioAuthAspirante.prepararSolicitud(
        nombre: 'Juan Perez',
        telefono: '3000000000',
        municipio: 'Medellin',
        tipoVehiculo: 'bicicleta',
        placa: '',
      );

      expect(() => datos['estadoCuenta'] = 'aprobado', throwsUnsupportedError);
    });

    test('35 - Solicitud invalida rechazada', () {
      expect(
        () => ServicioAuthAspirante.prepararSolicitud(
          nombre: 'Juan Perez',
          telefono: '123',
          municipio: 'Medellin',
          tipoVehiculo: 'moto',
          placa: 'ABC12D',
        ),
        throwsArgumentError,
      );
    });
  });
}
