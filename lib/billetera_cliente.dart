import 'dart:async';
import 'dart:math';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import 'firebase_conexiones.dart';
import 'servicio_auth_cliente.dart';

class BilleteraCliente extends StatefulWidget {
  const BilleteraCliente({super.key});

  @override
  State<BilleteraCliente> createState() => _BilleteraClienteState();
}

class _BilleteraClienteState extends State<BilleteraCliente> {
  final FirebaseAuth _auth = FirebaseConexiones.auth;

  StreamSubscription<User?>? _sesion;

  String? _uid;
  bool _invalidada = false;
  bool _ocupada = true;
  bool _autorizada = false;
  bool _bonoRecibido = false;

  String _mensaje = '';

  Map<String, dynamic> _saldo = {};
  List<Map<String, dynamic>> _recargas = [];
  List<Map<String, dynamic>> _movimientos = [];

  String? _cursorRecargas;
  String? _cursorMovimientos;

  final Map<int, String> _recargasPendientes = {};

  bool get _sesionValida {
    final usuario = _auth.currentUser;

    return mounted &&
        !_invalidada &&
        _uid != null &&
        usuario != null &&
        usuario.uid == _uid &&
        !usuario.isAnonymous &&
        usuario.emailVerified;
  }

  @override
  void initState() {
    super.initState();

    _uid = _auth.currentUser?.uid;

    if (!_sesionValida) {
      _invalidar();
      return;
    }

    _sesion = _auth.userChanges().listen(
      (usuario) {
        if (usuario == null ||
            usuario.uid != _uid ||
            usuario.isAnonymous ||
            !usuario.emailVerified) {
          _invalidar();
        }
      },
      onError: (Object error) => _invalidar(),
      onDone: _invalidar,
    );

    unawaited(_iniciar());
  }

  void _invalidar() {
    _invalidada = true;

    if (!mounted) return;

    setState(() {
      _autorizada = false;
      _ocupada = false;
      _saldo = {};
      _recargas = [];
      _movimientos = [];
      _cursorRecargas = null;
      _cursorMovimientos = null;
      _bonoRecibido = false;
      _recargasPendientes.clear();
      _mensaje = 'La sesion ya no esta disponible.';
    });
  }

  void _verificarSesion() {
    if (!_sesionValida) {
      throw StateError('Sesion no autorizada.');
    }
  }

  Map<String, dynamic> _mapa(dynamic valor) {
    if (valor is! Map) {
      throw const FormatException('Respuesta invalida.');
    }

    return Map<String, dynamic>.from(valor);
  }

  List<Map<String, dynamic>> _lista(dynamic valor) {
    if (valor is! List) {
      throw const FormatException('Historial invalido.');
    }

    return valor.map(_mapa).toList();
  }

  int _entero(dynamic valor) {
    if (valor is! num ||
        !valor.isFinite ||
        valor < 0 ||
        valor != valor.round()) {
      throw const FormatException('Valor financiero invalido.');
    }

    return valor.toInt();
  }

  String _dinero(dynamic valor) {
    final numero = _entero(valor);

    return '\$ ${numero.toString().replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => '.')}';
  }

  String _fecha(dynamic valor) {
    if (valor is! num || !valor.isFinite) {
      return 'Fecha no disponible';
    }

    return DateTime.fromMillisecondsSinceEpoch(valor.toInt())
        .toLocal()
        .toString()
        .split('.')
        .first;
  }

  Future<Map<String, dynamic>> _llamar(
    String nombre,
    Map<String, dynamic> datos,
  ) async {
    _verificarSesion();

    final usuario = _auth.currentUser!;

    await usuario.getIdToken(true);

    _verificarSesion();

    final callable = FirebaseConexiones.funciones.httpsCallable(
      nombre,
      options: HttpsCallableOptions(timeout: const Duration(seconds: 60)),
    );

    final respuesta = await callable.call(datos);

    _verificarSesion();

    final resultado = _mapa(respuesta.data);

    if (resultado['exitoso'] != true) {
      throw StateError('Operacion no confirmada.');
    }

    return resultado;
  }

  void _aplicarSaldo(Map<String, dynamic> respuesta) {
    final saldo = _mapa(respuesta['billetera']);

    for (final campo in [
      'saldoDisponible',
      'saldoPromocional',
      'saldoRecargas',
      'saldoReservado',
    ]) {
      _entero(saldo[campo]);
    }

    _saldo = saldo;

    if (respuesta['bonoRecibido'] is bool) {
      _bonoRecibido = respuesta['bonoRecibido'] == true;
    }
  }

  Future<void> _cargarTodo() async {
    final saldo = await _llamar('consultarBilleteraCliente', {});

    final recargas = await _llamar('consultarRecargasCliente', {
      'cursor': null,
    });

    final movimientos = await _llamar('consultarMovimientosCliente', {
      'cursor': null,
    });

    _verificarSesion();

    final listaRecargas = _lista(recargas['recargas']);
    final listaMovimientos = _lista(movimientos['movimientos']);

    setState(() {
      _aplicarSaldo(saldo);
      _recargas = listaRecargas;
      _movimientos = listaMovimientos;
      _cursorRecargas = recargas['siguienteCursor'] as String?;
      _cursorMovimientos = movimientos['siguienteCursor'] as String?;
      _autorizada = true;
    });
  }

  Future<void> _iniciar() async {
    try {
      await ServicioAuthCliente.consultarPerfil();

      _verificarSesion();

      await _cargarTodo();
    } catch (error) {
      _mostrarError(error);
    } finally {
      if (mounted && !_invalidada) {
        setState(() => _ocupada = false);
      }
    }
  }

  void _mostrarError(Object error) {
    if (!mounted || _invalidada) return;

    if (!_sesionValida ||
        (error is FirebaseFunctionsException &&
            const {
              'unauthenticated',
              'permission-denied',
            }.contains(error.code))) {
      _invalidar();
      return;
    }

    setState(() {
      _autorizada = false;
      _saldo = {};
      _recargas = [];
      _movimientos = [];
      _mensaje = 'No fue posible confirmar la informacion. Actualiza antes de continuar.';
    });
  }

  Future<void> _operacion(Future<void> Function() accion) async {
    if (_ocupada || !_sesionValida) return;

    setState(() {
      _ocupada = true;
      _mensaje = '';
    });

    try {
      await accion();
    } catch (error) {
      _mostrarError(error);
    } finally {
      if (mounted && !_invalidada) {
        setState(() => _ocupada = false);
      }
    }
  }

  Future<void> _activarBono() async {
    await _operacion(() async {
      final resultado = await _llamar('inicializarBilleteraCliente', {});

      await _cargarTodo();

      if (!_sesionValida) return;

      setState(() {
        _mensaje = resultado['bonoOtorgado'] == true
            ? 'Bono de bienvenida asignado correctamente.'
            : 'Billetera consultada correctamente.';
      });
    });
  }

  String _generarId() {
    final random = Random.secure();

    return List.generate(
      24,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
  }

  Future<void> _solicitarRecarga(int monto) async {
    if (_ocupada || !_autorizada || !_sesionValida) return;

    await _operacion(() async {
      final confirmar = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Solicitar recarga'),
          content: Text(
            'Solicitar una recarga de ${_dinero(monto)}. '
            'El saldo solo se acredita despues de la aprobacion administrativa.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancelar'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Confirmar'),
            ),
          ],
        ),
      );

      if (confirmar != true) return;

      _verificarSesion();

      final id = _recargasPendientes.putIfAbsent(monto, _generarId);

      await _llamar('solicitarRecargaCliente', {
        'recargaId': id,
        'monto': monto,
      });

      _recargasPendientes.remove(monto);

      await _cargarTodo();

      if (!_sesionValida) return;

      setState(() {
        _mensaje = 'Solicitud registrada. Pendiente de aprobacion.';
      });
    });
  }

  Future<void> _masRecargas() async {
    await _operacion(() async {
      final cursor = _cursorRecargas;
      if (cursor == null) return;

      final resultado = await _llamar('consultarRecargasCliente', {
        'cursor': cursor,
      });

      _verificarSesion();

      setState(() {
        _recargas.addAll(_lista(resultado['recargas']));
        _cursorRecargas = resultado['siguienteCursor'] as String?;
      });
    });
  }

  Future<void> _masMovimientos() async {
    await _operacion(() async {
      final cursor = _cursorMovimientos;
      if (cursor == null) return;

      final resultado = await _llamar('consultarMovimientosCliente', {
        'cursor': cursor,
      });

      _verificarSesion();

      setState(() {
        _movimientos.addAll(_lista(resultado['movimientos']));
        _cursorMovimientos = resultado['siguienteCursor'] as String?;
      });
    });
  }

  Widget _tarjeta(List<Widget> hijos) {
    return Card(
      color: const Color(0xff202020),
      margin: const EdgeInsets.only(bottom: 16),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: hijos,
        ),
      ),
    );
  }

  Widget _titulo(String texto) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Text(
        texto,
        style: const TextStyle(
          fontSize: 19,
          color: Colors.amber,
          fontWeight: FontWeight.bold,
        ),
      ),
    );
  }

  String _tipoMovimiento(dynamic tipo) {
    switch (tipo) {
      case 'bono_bienvenida':
        return 'Bono de bienvenida';
      case 'recarga':
        return 'Recarga aprobada';
      case 'reserva':
      case 'reserva_servicio':
        return 'Saldo reservado para servicio';
      case 'devolucion':
      case 'devolucion_servicio':
        return 'Devolucion de saldo';
      case 'liquidacion':
      case 'liquidacion_servicio':
        return 'Pago de servicio liquidado';
      default:
        return 'Movimiento financiero';
    }
  }

  Widget _movimiento(Map<String, dynamic> datos) {
    return ListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(_tipoMovimiento(datos['tipo'])),
      subtitle: Text(_fecha(datos['fecha'])),
      trailing: Text(
        _dinero(datos['monto']),
        style: const TextStyle(
          color: Colors.amber,
          fontWeight: FontWeight.bold,
        ),
      ),
    );
  }

  @override
  void dispose() {
    _invalidada = true;
    unawaited(_sesion?.cancel());
    _saldo.clear();
    _recargas.clear();
    _movimientos.clear();
    _recargasPendientes.clear();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final mostrar = _sesionValida && _autorizada;

    return Theme(
      data: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: const Color(0xff111111),
        colorScheme: const ColorScheme.dark(
          primary: Colors.amber,
          onPrimary: Colors.black,
        ),
      ),
      child: Scaffold(
        appBar: AppBar(
          backgroundColor: Colors.black,
          foregroundColor: Colors.amber,
          title: const Text('Mi billetera'),
          actions: [
            IconButton(
              tooltip: 'Actualizar',
              onPressed: _ocupada || !_sesionValida
                  ? null
                  : () => _operacion(_cargarTodo),
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        body: SafeArea(
          child: Column(
            children: [
              if (_ocupada) const LinearProgressIndicator(color: Colors.amber),
              if (_mensaje.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(_mensaje, textAlign: TextAlign.center),
                ),
              if (!mostrar)
                Expanded(
                  child: Center(
                    child: Text(
                      _ocupada
                          ? 'Consultando billetera...'
                          : 'Informacion financiera no disponible.',
                    ),
                  ),
                )
              else
                Expanded(
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      Container(
                        padding: const EdgeInsets.all(22),
                        margin: const EdgeInsets.only(bottom: 16),
                        decoration: BoxDecoration(
                          color: Colors.amber,
                          borderRadius: BorderRadius.circular(18),
                        ),
                        child: DefaultTextStyle(
                          style: const TextStyle(
                            color: Colors.black,
                            fontSize: 15,
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text('Saldo disponible'),
                              const SizedBox(height: 8),
                              Text(
                                _dinero(_saldo['saldoDisponible']),
                                style: const TextStyle(
                                  fontSize: 36,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const Divider(color: Colors.black26),
                              Text(
                                'Promocional: ${_dinero(_saldo['saldoPromocional'])}',
                              ),
                              const SizedBox(height: 8),
                              Text(
                                'Recargado: ${_dinero(_saldo['saldoRecargas'])}',
                              ),
                              const SizedBox(height: 8),
                              Text(
                                'Reservado: ${_dinero(_saldo['saldoReservado'])}',
                              ),
                            ],
                          ),
                        ),
                      ),
                      _tarjeta([
                        _titulo('Bono de bienvenida'),
                        const Text(
                          '\$10.000 COP',
                          style: TextStyle(
                            color: Colors.amber,
                            fontSize: 28,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 12),
                        Text(
                          _bonoRecibido
                              ? 'Bono asignado. Su uso depende de la elegibilidad del pedido.'
                              : 'Consulta si puedes recibir el beneficio.',
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          'El saldo promocional no es retirable ni transferible.',
                        ),
                        const SizedBox(height: 14),
                        FilledButton(
                          onPressed: _ocupada ? null : _activarBono,
                          child: Text(
                            _bonoRecibido
                                ? 'Consultar beneficio'
                                : 'Activar billetera',
                          ),
                        ),
                      ]),
                      _tarjeta([
                        _titulo('Recargar saldo'),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            for (final monto in [10000, 20000, 30000])
                              OutlinedButton(
                                onPressed: _ocupada
                                    ? null
                                    : () => _solicitarRecarga(monto),
                                child: Text(_dinero(monto)),
                              ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'Las solicitudes requieren verificacion administrativa.',
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          'No realices transferencias durante las pruebas.',
                        ),
                      ]),
                      _tarjeta([
                        _titulo('Mis recargas'),
                        if (_recargas.isEmpty)
                          const Text('No tienes recargas registradas.'),
                        for (final recarga in _recargas)
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            title: Text(_dinero(recarga['monto'])),
                            subtitle: Text('Estado: ${recarga['estado']}'),
                          ),
                        if (_cursorRecargas != null)
                          TextButton(
                            onPressed: _ocupada ? null : _masRecargas,
                            child: const Text('Ver mas recargas'),
                          ),
                      ]),
                      _tarjeta([
                        _titulo('Movimientos de mi billetera'),
                        if (_movimientos.isEmpty)
                          const Text('No tienes movimientos registrados.'),
                        for (final movimiento in _movimientos)
                          _movimiento(movimiento),
                        if (_cursorMovimientos != null)
                          TextButton(
                            onPressed: _ocupada ? null : _masMovimientos,
                            child: const Text('Ver mas movimientos'),
                          ),
                      ]),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
