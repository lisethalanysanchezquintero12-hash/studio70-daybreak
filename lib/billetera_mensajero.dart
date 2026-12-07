import 'dart:math';

import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'firebase_conexiones.dart';

class BilleteraMensajero extends StatefulWidget {
  const BilleteraMensajero({super.key});

  @override
  State<BilleteraMensajero> createState() => _BilleteraMensajeroState();
}

class _BilleteraMensajeroState extends State<BilleteraMensajero> {
  bool _ocupado = false;
  bool _cargado = false;
  int _saldo = 0;
  String? _error;
  String? _recargaIdPendiente;
  int? _montoPendiente;

  List<Map<String, dynamic>> _movimientos = [];
  List<Map<String, dynamic>> _recargas = [];

  @override
  void initState() {
    super.initState();
    _actualizar();
  }

  String _cop(int valor) {
    final texto = valor.toString();
    final resultado = StringBuffer();

    for (var i = 0; i < texto.length; i++) {
      if (i > 0 && (texto.length - i) % 3 == 0) {
        resultado.write('.');
      }
      resultado.write(texto[i]);
    }

    return '\$$resultado';
  }

  String _nuevoId() {
    final random = Random.secure();

    return List.generate(
      20,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
  }

  List<Map<String, dynamic>> _lista(dynamic datos) {
    return (datos as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  }

  Future<void> _consultar() async {
    final resultados = await Future.wait([
      FirebaseConexiones.funciones
          .httpsCallable('consultarBilleteraMensajero')
          .call(),
      FirebaseConexiones.funciones
          .httpsCallable('consultarRecargasMensajero')
          .call(),
    ]);

    final billetera = Map<String, dynamic>.from(resultados[0].data as Map);

    final recargas = Map<String, dynamic>.from(resultados[1].data as Map);

    final saldo = billetera['saldo'] as int;
    final movimientos = _lista(billetera['movimientos']);
    final solicitudes = _lista(recargas['recargas']);

    if (!mounted) return;

    setState(() {
      _saldo = saldo;
      _movimientos = movimientos;
      _recargas = solicitudes;
      _cargado = true;
      _error = null;
    });
  }

  Future<void> _actualizar() async {
    if (_ocupado) return;

    setState(() {
      _ocupado = true;
      _error = null;
    });

    try {
      await _consultar();
    } on FirebaseFunctionsException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message ?? 'No fue posible consultar.';
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _error = 'No fue posible consultar la billetera.';
        });
      }
    } finally {
      if (mounted) {
        setState(() => _ocupado = false);
      }
    }
  }

  Future<void> _solicitar(int monto) async {
    if (_ocupado) return;

    if (_montoPendiente != null && _montoPendiente != monto) {
      return;
    }

    setState(() => _ocupado = true);

    try {
      _recargaIdPendiente ??= _nuevoId();
      _montoPendiente = monto;

      await FirebaseConexiones.funciones
          .httpsCallable('solicitarRecargaMensajero')
          .call({'recargaId': _recargaIdPendiente, 'monto': monto});

      _recargaIdPendiente = null;
      _montoPendiente = null;

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Recarga solicitada. Pendiente de verificacion.'),
        ),
      );

      await _consultar();
    } on FirebaseFunctionsException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message ?? 'No fue posible completar la operacion.';
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _error = 'No fue posible completar la operacion.';
        });
      }
    } finally {
      if (mounted) {
        setState(() => _ocupado = false);
      }
    }
  }

  String _fecha(dynamic valor) {
    if (valor is! num) return '';

    final fecha = DateTime.fromMillisecondsSinceEpoch(valor.toInt()).toLocal();

    return '${fecha.day}/${fecha.month}/${fecha.year}';
  }

  String _tipo(String tipo) {
    switch (tipo) {
      case 'recarga':
        return 'Recarga';
      case 'comision':
        return 'Comision de servicio';
      case 'devolucion':
        return 'Devolucion de comision';
      default:
        return 'Movimiento';
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Mi billetera'),
        actions: [
          IconButton(
            onPressed: _ocupado ? null : _actualizar,
            icon: const Icon(Icons.refresh),
            tooltip: 'Actualizar saldo',
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_ocupado) const LinearProgressIndicator(),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(_error!, style: const TextStyle(color: Colors.red)),
            ),
          Card(
            color: Colors.black,
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                children: [
                  const Text(
                    'SALDO DISPONIBLE',
                    style: TextStyle(color: Colors.white70),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    _cargado ? _cop(_saldo) : '--',
                    style: const TextStyle(
                      color: Colors.amber,
                      fontSize: 36,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const Text('COP', style: TextStyle(color: Colors.white)),
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),
          const Text(
            'Recargar saldo',
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 8),
          const Text(
            'Las recargas se acreditan despues de '
            'la verificacion administrativa del pago.',
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [10000, 20000, 30000].map((monto) {
              final bloqueado =
                  _ocupado ||
                  !_cargado ||
                  (_montoPendiente != null && _montoPendiente != monto);

              return ElevatedButton(
                onPressed: bloqueado ? null : () => _solicitar(monto),
                child: Text(_cop(monto)),
              );
            }).toList(),
          ),
          const SizedBox(height: 24),
          const Text(
            'Mis recargas',
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
          ),
          if (_cargado && _recargas.isEmpty)
            const ListTile(title: Text('No tienes recargas registradas.')),
          ..._recargas.map((r) {
            return ListTile(
              leading: const Icon(Icons.payments_outlined),
              title: Text(_cop(r['monto'] as int)),
              subtitle: Text(_fecha(r['fechaCreacion'])),
              trailing: Text(r['estado'].toString()),
            );
          }),
          const Divider(),
          const Text(
            'Historial de movimientos',
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
          ),
          if (_cargado && _movimientos.isEmpty)
            const ListTile(title: Text('No tienes movimientos registrados.')),
          ..._movimientos.map((m) {
            final tipo = m['tipo'].toString();
            final debito = tipo == 'comision';

            return ListTile(
              leading: Icon(
                debito ? Icons.remove_circle_outline : Icons.add_circle_outline,
                color: debito ? Colors.red : Colors.green,
              ),
              title: Text(_tipo(tipo)),
              subtitle: Text(_fecha(m['fecha'])),
              trailing: Text(
                '${debito ? "-" : "+"}${_cop(m['monto'] as int)}',
                style: TextStyle(
                  color: debito ? Colors.red : Colors.green,
                  fontWeight: FontWeight.bold,
                ),
              ),
            );
          }),
        ],
      ),
    );
  }
}
