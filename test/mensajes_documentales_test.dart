import 'package:flutter_test/flutter_test.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:studio70_prueba/servicio_documental.dart';

void main() {
  const secreto = 'RUTA_PRIVADA_TOKEN_INTERNO_123';

  FirebaseFunctionsException crearError(String codigo) {
    return FirebaseFunctionsException(
      code: codigo,
      message: secreto,
      details: secreto,
    );
  }

  const casos = <String, String>{
    'resource-exhausted':
        'Has alcanzado el limite de operaciones documentales. '
        'Intenta mas tarde.',
    'unauthenticated': 'Debes iniciar sesion nuevamente.',
    'permission-denied': 'No tienes autorizacion para realizar esta operacion.',
    'not-found':
        'El documento solicitado ya no esta disponible. '
        'Actualiza la informacion.',
    'unavailable':
        'Servicio temporalmente no disponible. '
        'Intenta mas tarde.',
    'deadline-exceeded':
        'Servicio temporalmente no disponible. '
        'Intenta mas tarde.',
    'aborted':
        'La operacion fue interrumpida. '
        'Intenta nuevamente.',
    'data-loss': 'No fue posible verificar la informacion documental.',
    'failed-precondition':
        'No fue posible verificar la informacion documental.',
    'invalid-argument': 'La solicitud documental no es valida.',
  };

  group('Mensajes documentales', () {
    for (final caso in casos.entries) {
      test('Mensaje correcto: ${caso.key}', () {
        final mensaje = ServicioDocumental.mensajeErrorLectura(
          crearError(caso.key),
        );

        expect(mensaje, caso.value);
        expect(mensaje, isNot(contains(secreto)));
      });
    }

    test('Error interno durante consulta', () {
      expect(
        ServicioDocumental.mensajeErrorLectura(crearError('internal')),
        'No fue posible consultar los documentos.',
      );
    });

    test('Error interno durante visualizacion', () {
      expect(
        ServicioDocumental.mensajeErrorLectura(
          crearError('internal'),
          visualizacion: true,
        ),
        'No fue posible visualizar el documento.',
      );
    });

    test('Codigo desconocido durante consulta', () {
      expect(
        ServicioDocumental.mensajeErrorLectura(
          crearError('codigo-desconocido'),
        ),
        'No fue posible consultar los documentos.',
      );
    });

    test('Codigo desconocido durante visualizacion', () {
      expect(
        ServicioDocumental.mensajeErrorLectura(
          crearError('codigo-desconocido'),
          visualizacion: true,
        ),
        'No fue posible visualizar el documento.',
      );
    });

    test('Excepcion generica durante consulta', () {
      expect(
        ServicioDocumental.mensajeErrorLectura(Exception(secreto)),
        'No fue posible consultar los documentos.',
      );
    });

    test('Excepcion generica durante visualizacion', () {
      expect(
        ServicioDocumental.mensajeErrorLectura(
          Exception(secreto),
          visualizacion: true,
        ),
        'No fue posible visualizar el documento.',
      );
    });

    test('StateError no expone informacion interna', () {
      final mensaje = ServicioDocumental.mensajeErrorLectura(
        StateError(secreto),
      );

      expect(mensaje, isNot(contains(secreto)));
    });

    test('ArgumentError no expone informacion interna', () {
      final mensaje = ServicioDocumental.mensajeErrorLectura(
        ArgumentError(secreto),
      );

      expect(mensaje, isNot(contains(secreto)));
    });

    test('Limite de visualizacion conserva mensaje seguro', () {
      expect(
        ServicioDocumental.mensajeErrorLectura(
          crearError('resource-exhausted'),
          visualizacion: true,
        ),
        casos['resource-exhausted'],
      );
    });

    test('Acceso denegado durante visualizacion', () {
      expect(
        ServicioDocumental.mensajeErrorLectura(
          crearError('permission-denied'),
          visualizacion: true,
        ),
        casos['permission-denied'],
      );
    });
  });
}
