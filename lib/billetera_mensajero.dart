import 'dart:math';

import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'firebase_conexiones.dart';
import 'retiros_mensajero.dart';

class BilleteraMensajero extends StatefulWidget {
  const BilleteraMensajero({super.key});

  @override
  State<BilleteraMensajero> createState() => _BilleteraMensajeroState();
}

class _BilleteraMensajeroState extends State<BilleteraMensajero> {
  bool _ocupado = false;
  bool _cargado = false;
  int _saldo = 0;

  // STUDIO70_GANANCIAS_ANDROID_V1
  int? _saldoGanancias;
  bool _consultandoGanancias = false;
  bool _pagosBilleteraHabilitados = false;
  String? _errorGanancias;

  static const bool _gananciasEntornoLocal = bool.fromEnvironment(
    'USE_EMULATORS',
    defaultValue: false,
  );
  String? _error;
  String? _recargaIdPendiente;
  int? _montoPendiente;

  List<Map<String, dynamic>> _movimientos = [];
  List<Map<String, dynamic>> _recargas = [];

  @override
  void initState() {
    super.initState();
    _uidBilletera = FirebaseConexiones.auth.currentUser?.uid ?? '';
    _actualizar();
  }

  late final String _uidBilletera;

  bool _persistenciaLista = false;

  String get _claveRecarga => 'studio70_recarga_pendiente_$_uidBilletera';

  void _verificarSesion() {
    if (_uidBilletera.isEmpty ||
        FirebaseConexiones.auth.currentUser?.uid != _uidBilletera) {
      throw StateError('Sesion de billetera modificada.');
    }
  }

  Future<void> _recuperarPendiente() async {
    _verificarSesion();

    final prefs = await SharedPreferences.getInstance();
    await prefs.reload();

    final guardado = prefs.getString(_claveRecarga);

    _verificarSesion();

    if (guardado != null) {
      final partes = guardado.split('|');

      if (partes.length != 2 ||
          !RegExp(r'^[a-zA-Z0-9_-]{20,80}$').hasMatch(partes[0])) {
        throw StateError('Solicitud local inconsistente.');
      }

      final monto = int.tryParse(partes[1]);

      if (![10000, 20000, 30000].contains(monto)) {
        throw StateError('Monto local inconsistente.');
      }

      _recargaIdPendiente = partes[0];
      _montoPendiente = monto;
    }

    _persistenciaLista = true;
  }

  Future<void> _guardarPendiente() async {
    _verificarSesion();

    final prefs = await SharedPreferences.getInstance();

    final guardado = await prefs.setString(
      _claveRecarga,
      '$_recargaIdPendiente|$_montoPendiente',
    );

    if (!guardado) {
      throw StateError('No fue posible guardar la solicitud.');
    }

    _verificarSesion();
  }

  Future<void> _limpiarPendiente() async {
    _verificarSesion();

    final prefs = await SharedPreferences.getInstance();

    if (!await prefs.remove(_claveRecarga)) {
      throw StateError('No fue posible limpiar la solicitud.');
    }

    _recargaIdPendiente = null;
    _montoPendiente = null;
  }

  Future<void> _copiar(String valor) async {
    await Clipboard.setData(ClipboardData(text: valor));

    if (!mounted) return;

    ScaffoldMessenger.of(context)
        .showSnackBar(const SnackBar(content: Text('Dato copiado')));
  }

  Future<void> _enviarComprobante(Map<String, dynamic> recarga) async {
    try {
      _verificarSesion();

      if (recarga['estado'] != 'pendiente') return;

      final mensaje =
          'Hola STUDIO 70. Envio mi comprobante de recarga.\n'
          'Monto: ${_cop(recarga['monto'] as int)} COP\n'
          'Solicitud: ${recarga['recargaId']}\n'
          'Mensajero: $_uidBilletera';

      final enlace = Uri.https('wa.me', '/573147804694', {'text': mensaje});

      final abierto = await launchUrl(
        enlace,
        mode: LaunchMode.externalApplication,
      );

      if (!abierto) {
        throw StateError('WhatsApp no disponible.');
      }
    } catch (_) {
      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'No fue posible abrir WhatsApp. '
            'Contacta al 3147804694.',
          ),
        ),
      );
    }
  }

  Widget _datosPago() {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'DATOS DE TRANSFERENCIA',
              style: TextStyle(fontWeight: FontWeight.bold),
            ),
            ListTile(
              title: const Text('Nequi'),
              subtitle: const SelectableText('3147804694'),
              trailing: IconButton(
                icon: const Icon(Icons.copy),
                onPressed: () => _copiar('3147804694'),
              ),
            ),
            ListTile(
              title: const Text('Llave de transferencia'),
              subtitle: const SelectableText('1039703747'),
              trailing: IconButton(
                icon: const Icon(Icons.copy),
                onPressed: () => _copiar('1039703747'),
              ),
            ),
            const Text(
              '1. Solicita una recarga.\n'
              '2. Verifica el destinatario y transfiere '
              'el monto exacto.\n'
              '3. En Mis recargas, envia el comprobante '
              'por WhatsApp.\n'
              '4. Espera la aprobacion administrativa.',
            ),
            const SizedBox(height: 8),
            const Text('WhatsApp: 3147804694'),
            const SizedBox(height: 8),
            const Text(
              'Si ya realizaste el pago, no vuelvas '
              'a transferir para reintentar una solicitud.',
              style: TextStyle(fontWeight: FontWeight.bold),
            ),
          ],
        ),
      ),
    );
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

  Future<void> _consultarGanancias() async {
    if (!_gananciasEntornoLocal || !mounted) return;
    if (_consultandoGanancias) return;

    setState(() {
      _consultandoGanancias = true;
      _saldoGanancias = null;
      _pagosBilleteraHabilitados = false;
      _errorGanancias = null;
    });

    try {
      _verificarSesion();

      final usuario = FirebaseConexiones.auth.currentUser;

      if (usuario == null || usuario.isAnonymous) {
        throw StateError('Sesion operativa requerida.');
      }

      await usuario.getIdToken(true);
      _verificarSesion();

      final respuesta = await FirebaseConexiones.funciones
          .httpsCallable(
            'consultarGananciasMensajero',
            options: HttpsCallableOptions(timeout: const Duration(seconds: 60)),
          )
          .call(<String, dynamic>{});

      _verificarSesion();

      final datos = Map<String, dynamic>.from(respuesta.data as Map);

      final saldo = datos['saldoGanancias'];

      if (datos['exitoso'] != true ||
          datos['moneda'] != 'COP' ||
          saldo is! int ||
          saldo < 0 ||
          datos['pagosBilleteraHabilitados'] is! bool) {
        throw StateError('Respuesta de ganancias inconsistente.');
      }

      if (!mounted) return;

      setState(() {
        _saldoGanancias = saldo;
        _pagosBilleteraHabilitados = datos['pagosBilleteraHabilitados'] == true;
      });
    } catch (_) {
      if (!mounted) return;

      setState(() {
        _saldoGanancias = null;
        _pagosBilleteraHabilitados = false;
        _errorGanancias = 'No fue posible consultar tus ganancias.';
      });
    } finally {
      if (mounted) {
        setState(() => _consultandoGanancias = false);
      }
    }
  }

  Widget _tarjetaGanancias() {
    if (!_gananciasEntornoLocal ||
        _uidBilletera.isEmpty ||
        FirebaseConexiones.auth.currentUser?.uid != _uidBilletera) {
      return const SizedBox.shrink();
    }

    return Card(
      color: const Color(0xFF171717),
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Icon(
              Icons.account_balance_wallet,
              color: Colors.greenAccent,
              size: 30,
            ),
            const SizedBox(height: 12),
            const Text(
              'MIS GANANCIAS',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: Colors.white70,
                fontWeight: FontWeight.bold,
              ),
            ),
            const SizedBox(height: 12),
            if (_consultandoGanancias)
              const LinearProgressIndicator()
            else
              Text(
                _saldoGanancias == null ? '--' : _cop(_saldoGanancias!),
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: Colors.greenAccent,
                  fontSize: 36,
                  fontWeight: FontWeight.bold,
                ),
              ),
            const SizedBox(height: 8),
            const Text(
              'Ingresos por servicios pagados con billetera.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.white70),
            ),
            if (_saldoGanancias != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  _pagosBilleteraHabilitados
                      ? 'Servicios prepagados habilitados'
                      : 'Servicios prepagados no habilitados',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.white70),
                ),
              ),
            if (_errorGanancias != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  _errorGanancias!,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.orangeAccent),
                ),
              ),
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: _consultandoGanancias || _ocupado
                  ? null
                  : _consultarGanancias,
              icon: const Icon(Icons.refresh),
              label: const Text('Actualizar ganancias'),
              style: OutlinedButton.styleFrom(
                foregroundColor: Colors.greenAccent,
              ),
            ),
            // STUDIO70_ACCESO_RETIROS_ANDROID_V1
            FilledButton.icon(
              onPressed: _ocupado || _consultandoGanancias
                  ? null
                  : () async {
                      _verificarSesion();

                      await Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => const RetirosMensajero(),
                        ),
                      );

                      if (!mounted ||
                          FirebaseConexiones.auth.currentUser?.uid !=
                              _uidBilletera) {
                        return;
                      }

                      await _consultarGanancias();
                    },
              icon: const Icon(Icons.payments_outlined),
              label: const Text('MIS RETIROS'),
              style: FilledButton.styleFrom(
                backgroundColor: Colors.amber,
                foregroundColor: Colors.black,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _consultar() async {
    _verificarSesion();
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

    _verificarSesion();

    if (!mounted) return;

    setState(() {
      _saldo = saldo;
      _movimientos = movimientos;
      _recargas = solicitudes;
      _cargado = true;
      _error = null;
    });

    await _consultarGanancias();
  }

  Future<void> _actualizar() async {
    if (_ocupado) return;

    setState(() {
      _ocupado = true;
      _error = null;
    });

    try {
      if (!_persistenciaLista) {
        await _recuperarPendiente();
      }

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
    if (_ocupado || !_persistenciaLista || !_cargado) return;

    if (_montoPendiente != null && _montoPendiente != monto) {
      return;
    }

    setState(() => _ocupado = true);

    try {
      _verificarSesion();

      _recargaIdPendiente ??= _nuevoId();
      _montoPendiente = monto;

      await _guardarPendiente();

      await FirebaseConexiones.funciones
          .httpsCallable('solicitarRecargaMensajero')
          .call({'recargaId': _recargaIdPendiente, 'monto': monto});

      await _limpiarPendiente();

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
                    'SALDO PARA COMISIONES',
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
          if (_gananciasEntornoLocal) ...[
            const SizedBox(height: 16),
            _tarjetaGanancias(),
          ],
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
          _datosPago(),
          if (_montoPendiente != null)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                'Solicitud por confirmar: '
                '${_cop(_montoPendiente!)}. '
                'Pulsa el mismo monto para reintentar.',
              ),
            ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [10000, 20000, 30000].map((monto) {
              final bloqueado =
                  _ocupado ||
                  !_cargado ||
                  !_persistenciaLista ||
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
            final pendiente = r['estado'] == 'pendiente';

            return Card(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ListTile(
                    leading: const Icon(Icons.payments_outlined),
                    title: Text(_cop(r['monto'] as int)),
                    subtitle: Text(_fecha(r['fechaCreacion'])),
                    trailing: Text(
                      pendiente
                          ? 'Pendiente'
                          : r['estado'] == 'aprobada'
                          ? 'Aprobada'
                          : r['estado'].toString(),
                    ),
                  ),
                  if (pendiente)
                    Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Text('Identificador de solicitud:'),
                          SelectableText(r['recargaId'].toString()),
                          const SizedBox(height: 8),
                          ElevatedButton.icon(
                            onPressed: _ocupado
                                ? null
                                : () => _enviarComprobante(r),
                            icon: const Icon(Icons.message_outlined),
                            label: const Text(
                              'ENVIAR COMPROBANTE POR WHATSAPP',
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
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
