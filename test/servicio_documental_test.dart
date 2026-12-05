import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:studio70_prueba/servicio_documental.dart';

void main() {
  group('Tipos documentales', () {
    const tipos = {
      'foto_perfil': false,
      'cedula_frontal': false,
      'cedula_trasera': false,
      'licencia_conduccion': true,
      'tarjeta_propiedad': false,
      'soat': true,
      'tecnomecanica': true,
    };

    for (final tipo in tipos.entries) {
      test('Vencimiento de ${tipo.key}', () {
        expect(ServicioDocumental.requiereVencimiento(tipo.key), tipo.value);
      });
    }

    test('Existen exactamente siete tipos', () {
      expect(ServicioDocumental.tiposDocumentos, tipos);
    });

    test('Rechaza tipo desconocido', () {
      expect(
        () => ServicioDocumental.requiereVencimiento('desconocido'),
        throwsArgumentError,
      );
    });

    test('Rechaza tipo vacio', () {
      expect(
        () => ServicioDocumental.requiereVencimiento(''),
        throwsArgumentError,
      );
    });

    test('Rechaza ruta manipulada', () {
      expect(
        () => ServicioDocumental.requiereVencimiento('../soat'),
        throwsArgumentError,
      );
    });
  });

  group('Fechas documentales', () {
    const validas = ['2026-12-04', '2028-02-29', '1900-01-01', '9999-12-31'];

    for (final fecha in validas) {
      test('Acepta $fecha', () {
        expect(ServicioDocumental.fechaValida(fecha), isTrue);
      });
    }

    const invalidas = [
      '',
      '2026-02-29',
      '2026-04-31',
      '2026-13-01',
      '2026-00-01',
      '2026-01-00',
      '2026-1-01',
      '04/12/2026',
      '1899-12-31',
      '2026-12-04T00:00:00',
      ' 2026-12-04',
      '2026-12-04 ',
    ];

    for (final fecha in invalidas) {
      test('Rechaza fecha [$fecha]', () {
        expect(ServicioDocumental.fechaValida(fecha), isFalse);
      });
    }
  });

  group('Firmas preliminares de archivos', () {
    test('Reconoce firma JPEG', () {
      expect(
        ServicioDocumental.imagenCompatible(
          Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xE0]),
        ),
        isTrue,
      );
    });

    test('Reconoce firma PNG', () {
      expect(
        ServicioDocumental.imagenCompatible(
          Uint8List.fromList([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
        ),
        isTrue,
      );
    });

    test('Rechaza archivo vacio', () {
      expect(ServicioDocumental.imagenCompatible(Uint8List(0)), isFalse);
    });

    test('Rechaza texto', () {
      expect(
        ServicioDocumental.imagenCompatible(
          Uint8List.fromList('Texto de prueba'.codeUnits),
        ),
        isFalse,
      );
    });

    test('Rechaza PDF provisionalmente', () {
      expect(
        ServicioDocumental.imagenCompatible(
          Uint8List.fromList('%PDF-1.7'.codeUnits),
        ),
        isFalse,
      );
    });

    test('Rechaza firma JPEG incompleta', () {
      expect(
        ServicioDocumental.imagenCompatible(Uint8List.fromList([0xFF, 0xD8])),
        isFalse,
      );
    });

    test('Rechaza firma PNG incompleta', () {
      expect(
        ServicioDocumental.imagenCompatible(
          Uint8List.fromList([0x89, 0x50, 0x4E, 0x47]),
        ),
        isFalse,
      );
    });

    test('Rechaza firma PNG alterada', () {
      expect(
        ServicioDocumental.imagenCompatible(
          Uint8List.fromList([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x00]),
        ),
        isFalse,
      );
    });

    test('Limite de archivo de 5 MiB', () {
      expect(ServicioDocumental.tamanoMaximo, 5242880);
    });
  });
}
