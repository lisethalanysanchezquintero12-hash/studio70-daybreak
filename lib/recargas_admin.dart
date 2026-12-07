import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'firebase_conexiones.dart';

class RecargasAdmin extends StatefulWidget {
  const RecargasAdmin({super.key});

  @override
  State<RecargasAdmin> createState() => _RecargasAdminState();
}

class _RecargasAdminState extends State<RecargasAdmin> {
  bool _ocupado = false;
  bool _cargado = false;
  String? _error;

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

  String _fecha(dynamic valor) {
    if (valor is! num) return '';

    final fecha = DateTime.fromMillisecondsSinceEpoch(valor.toInt()).toLocal();

    return '${fecha.day}/${fecha.month}/${fecha.year} '
        '${fecha.hour.toString().padLeft(2, '0')}:'
        '${fecha.minute.toString().padLeft(2, '0')}';
  }

  Future<void> _consultar() async {
    final respuesta = await FirebaseConexiones.funciones
        .httpsCallable('consultarRecargasAdmin')
        .call();

    final datos = Map<String, dynamic>.from(respuesta.data as Map);

    final recargas = (datos['recargas'] as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();

    if (!mounted) return;

    setState(() {
      _recargas = recargas;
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
          _error = 'No fue posible consultar las recargas.';
        });
      }
    } finally {
      if (mounted) {
        setState(() => _ocupado = false);
      }
    }
  }

  Future<void> _aprobar(Map<String, dynamic> recarga) async {
    if (_ocupado) return;

    setState(() {
      _ocupado = true;
      _error = null;
    });

    try {
      final referencia = await showDialog<String>(
        context: context,
        barrierDismissible: false,
        builder: (_) => _ConfirmarRecarga(
          monto: _cop(recarga['monto'] as int),
          recargaId: recarga['recargaId'].toString(),
          mensajeroId: recarga['mensajeroId'].toString(),
        ),
      );

      if (referencia == null || !mounted) return;

      await FirebaseConexiones.funciones
          .httpsCallable('aprobarRecargaMensajero')
          .call({
            'recargaId': recarga['recargaId'],
            'referenciaBancaria': referencia,
          });

      if (!mounted) return;

      setState(() {
        _recargas.removeWhere((r) => r['recargaId'] == recarga['recargaId']);
      });

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Recarga aprobada correctamente.')),
      );

      await _consultar();
    } on FirebaseFunctionsException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message ?? 'No fue posible confirmar la recarga.';
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _error =
              'No fue posible confirmar la operacion. '
              'Actualiza antes de reintentar.';
        });
      }
    } finally {
      if (mounted) {
        setState(() => _ocupado = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Recargas de mensajeros'),
        actions: [
          IconButton(
            onPressed: _ocupado ? null : _actualizar,
            icon: const Icon(Icons.refresh),
            tooltip: 'Actualizar recargas',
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
              padding: const EdgeInsets.all(20),
              child: Column(
                children: [
                  const Text(
                    'RECARGAS PENDIENTES',
                    style: TextStyle(color: Colors.white),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    _cargado ? '${_recargas.length}' : '--',
                    style: const TextStyle(
                      color: Colors.amber,
                      fontSize: 36,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const Text(
                    'Hasta 50 solicitudes por consulta',
                    style: TextStyle(color: Colors.white70),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          const Text(
            'Verifica el ingreso real del dinero antes '
            'de acreditar cualquier recarga.',
          ),
          const SizedBox(height: 16),
          if (_cargado && _recargas.isEmpty)
            const ListTile(
              leading: Icon(Icons.check_circle_outline),
              title: Text('No hay recargas pendientes.'),
            ),
          ..._recargas.map((r) {
            return Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _cop(r['monto'] as int),
                      style: const TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text('Mensajero:'),
                    SelectableText(r['mensajeroId'].toString()),
                    const SizedBox(height: 8),
                    const Text('Solicitud:'),
                    SelectableText(r['recargaId'].toString()),
                    const SizedBox(height: 8),
                    Text(_fecha(r['fechaCreacion'])),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        onPressed: _ocupado ? null : () => _aprobar(r),
                        icon: const Icon(Icons.verified),
                        label: const Text('VERIFICAR Y APROBAR'),
                      ),
                    ),
                  ],
                ),
              ),
            );
          }),
        ],
      ),
    );
  }
}

class _ConfirmarRecarga extends StatefulWidget {
  const _ConfirmarRecarga({
    required this.monto,
    required this.recargaId,
    required this.mensajeroId,
  });

  final String monto;
  final String recargaId;
  final String mensajeroId;

  @override
  State<_ConfirmarRecarga> createState() => _ConfirmarRecargaState();
}

class _ConfirmarRecargaState extends State<_ConfirmarRecarga> {
  final _controlador = TextEditingController();
  bool _verificado = false;
  String? _error;

  @override
  void dispose() {
    _controlador.dispose();
    super.dispose();
  }

  void _confirmar() {
    final referencia = _controlador.text.trim().toUpperCase().replaceAll(
      RegExp(r'[\s-]+'),
      '',
    );

    if (!_verificado) return;

    if (!RegExp(r'^[A-Z0-9]{6,80}$').hasMatch(referencia)) {
      setState(() {
        _error = 'Ingresa una referencia bancaria valida.';
      });
      return;
    }

    Navigator.of(context).pop(referencia);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Confirmar recarga'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.monto,
              style: const TextStyle(fontSize: 26, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 12),
            const Text('Mensajero:'),
            SelectableText(widget.mensajeroId),
            const SizedBox(height: 8),
            const Text('Solicitud:'),
            SelectableText(widget.recargaId),
            const SizedBox(height: 16),
            TextField(
              controller: _controlador,
              maxLength: 80,
              decoration: InputDecoration(
                labelText: 'Referencia bancaria',
                errorText: _error,
                border: const OutlineInputBorder(),
              ),
            ),
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: _verificado,
              onChanged: (valor) {
                setState(() {
                  _verificado = valor ?? false;
                });
              },
              title: const Text(
                'Confirme el ingreso real del dinero '
                'y el monto en la cuenta bancaria.',
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancelar'),
        ),
        ElevatedButton(
          onPressed: _verificado ? _confirmar : null,
          child: const Text('ACREDITAR SALDO'),
        ),
      ],
    );
  }
}
