import 'dart:async';

import 'package:flutter_test/flutter_test.dart';

import '../lib/continuidad_auth_aspirante.dart';

void main() {
  const anonimo = IdentidadAuthAspirante(uid: 'usuario-prueba', anonimo: true);

  const registrado = IdentidadAuthAspirante(
    uid: 'usuario-prueba',
    anonimo: false,
  );

  const diferente = IdentidadAuthAspirante(uid: 'otro-usuario', anonimo: false);

  group('Continuidad aspirante', () {
    test('acepta identidad inicial valida', () {
      final control = ContinuidadAuthAspirante(anonimo);

      expect(control.valida, isTrue);
      expect(control.uid, anonimo.uid);
    });

    test('rechaza uid vacio', () {
      expect(
        () => ContinuidadAuthAspirante(
          const IdentidadAuthAspirante(uid: '', anonimo: true),
        ),
        throwsArgumentError,
      );
    });

    test('conserva identidad estable', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.exigir(anonimo);

      expect(control.valida, isTrue);
    });

    test('invalida al cerrar sesion', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.observar(null);

      expect(control.valida, isFalse);
    });

    test('invalida cambio de uid', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.observar(diferente);

      expect(control.valida, isFalse);
    });

    test('no recupera identidad despues de invalidacion', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.observar(diferente);
      control.observar(anonimo);

      expect(control.valida, isFalse);
      expect(() => control.exigir(anonimo), throwsStateError);
    });

    test('rechaza cambio anonimo no autorizado', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.observar(registrado);

      expect(control.valida, isFalse);
    });

    test('permite vinculacion con mismo uid', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.iniciarVinculacion(anonimo);
      control.observar(registrado);
      control.confirmarVinculacion(registrado);

      expect(control.valida, isTrue);
      expect(control.uid, anonimo.uid);
      expect(control.vinculacionPendiente, isFalse);
    });

    test('permite confirmar vinculacion sin evento previo', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.iniciarVinculacion(anonimo);
      control.confirmarVinculacion(registrado);

      expect(control.valida, isTrue);
    });

    test('rechaza vinculacion con otro uid', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.iniciarVinculacion(anonimo);

      expect(() => control.confirmarVinculacion(diferente), throwsStateError);

      expect(control.valida, isFalse);
    });

    test('rechaza vinculacion sin cambio de estado', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.iniciarVinculacion(anonimo);

      expect(() => control.confirmarVinculacion(anonimo), throwsStateError);

      expect(control.valida, isFalse);
    });

    test('rechaza doble inicio de vinculacion', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.iniciarVinculacion(anonimo);

      expect(() => control.iniciarVinculacion(anonimo), throwsStateError);
    });

    test('rechaza vinculacion de cuenta registrada', () {
      final control = ContinuidadAuthAspirante(registrado);

      expect(() => control.iniciarVinculacion(registrado), throwsStateError);
    });

    test('invalida vinculacion cancelada', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.iniciarVinculacion(anonimo);
      control.cancelarVinculacion();

      expect(control.valida, isFalse);
    });

    test('rechaza retorno inesperado a anonimo', () {
      final control = ContinuidadAuthAspirante(registrado);

      control.observar(anonimo);

      expect(control.valida, isFalse);
    });

    test('invalida error externo', () {
      final control = ContinuidadAuthAspirante(registrado);

      control.invalidar();

      expect(() => control.exigir(registrado), throwsStateError);
    });

    test('control cerrado no puede reutilizarse', () {
      final control = ContinuidadAuthAspirante(anonimo);

      control.cerrar();

      expect(control.valida, isFalse);
      expect(() => control.exigir(anonimo), throwsStateError);
    });
  });

  group('Bloqueo de operaciones', () {
    test('devuelve resultado y libera bloqueo', () async {
      final bloqueo = BloqueoAuthAspirante();

      final resultado = await bloqueo.ejecutar(() async => 70);

      expect(resultado, 70);
      expect(bloqueo.activa, isFalse);
    });

    test('rechaza operaciones simultaneas', () async {
      final bloqueo = BloqueoAuthAspirante();
      final pendiente = Completer<void>();

      final primera = bloqueo.ejecutar(() => pendiente.future);

      expect(bloqueo.activa, isTrue);

      try {
        await expectLater(bloqueo.ejecutar(() async {}), throwsStateError);
      } finally {
        pendiente.complete();
        await primera;
      }

      expect(bloqueo.activa, isFalse);
    });

    test('libera bloqueo despues de error', () async {
      final bloqueo = BloqueoAuthAspirante();

      await expectLater(
        bloqueo.ejecutar<void>(() async => throw StateError('Error de prueba')),
        throwsStateError,
      );

      expect(bloqueo.activa, isFalse);

      expect(await bloqueo.ejecutar(() async => true), isTrue);
    });
  });

  group('Entorno de autenticacion', () {
    test('acepta entorno local confirmado', () {
      expect(
        () => EntornoAuthAspirante.verificar(
          usarEmuladores: true,
          proyecto: 'demo-studio70-restauracion',
          conexionesLocalesConfirmadas: true,
        ),
        returnsNormally,
      );
    });

    test('rechaza produccion', () {
      expect(
        () => EntornoAuthAspirante.verificar(
          usarEmuladores: true,
          proyecto: 'studio-70-d91e3',
          conexionesLocalesConfirmadas: true,
        ),
        throwsStateError,
      );
    });

    test('rechaza emuladores deshabilitados', () {
      expect(
        () => EntornoAuthAspirante.verificar(
          usarEmuladores: false,
          proyecto: 'demo-studio70-restauracion',
          conexionesLocalesConfirmadas: true,
        ),
        throwsStateError,
      );
    });

    test('rechaza conexiones no confirmadas', () {
      expect(
        () => EntornoAuthAspirante.verificar(
          usarEmuladores: true,
          proyecto: 'demo-studio70-restauracion',
          conexionesLocalesConfirmadas: false,
        ),
        throwsStateError,
      );
    });

    test('rechaza otro proyecto demo', () {
      expect(
        () => EntornoAuthAspirante.verificar(
          usarEmuladores: true,
          proyecto: 'demo-studio70-integracion',
          conexionesLocalesConfirmadas: true,
        ),
        throwsStateError,
      );
    });
  });
}
