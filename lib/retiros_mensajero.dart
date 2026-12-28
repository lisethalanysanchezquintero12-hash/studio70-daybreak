import 'dart:async';
import 'dart:math';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'firebase_conexiones.dart';

// STUDIO70_RETIROS_ANDROID_V1

class RetirosMensajero extends StatefulWidget {
  const RetirosMensajero({super.key});

  @override
  State<RetirosMensajero> createState() => _RetirosMensajeroState();
}

class _RetirosMensajeroState extends State<RetirosMensajero> {
  static const bool _local = bool.fromEnvironment(
    'USE_EMULATORS',
    defaultValue: false,
  );

  late final String _uid;
  StreamSubscription<dynamic>? _sesion;

  final _monto = TextEditingController();
  final _numero = TextEditingController();
  final _titular = TextEditingController();

  String _entidad = 'nequi';
  String _tipoCuenta = 'ahorros';

  bool _ocupado = false;
  bool _confirmando = false;
  bool _sesionValida = true;
  bool _cargado = false;

  int _disponible = 0;
  int _reservado = 0;
  int _minimo = 60000;

  String? _error;
  String? _pendiente;

  // STUDIO70_RECUPERACION_RETIROS_ANDROID_V2
  String? _idOriginal;
  int? _montoOriginal;
  Map<String, dynamic>? _destinoOriginal;

  bool get _reintentoSeguro =>
      _pendiente != null &&
      _idOriginal == _pendiente &&
      _montoOriginal != null &&
      _destinoOriginal != null;

  void _limpiarDatosOriginales() {
    _idOriginal = null;
    _montoOriginal = null;
    _destinoOriginal = null;
  }

  bool _mismosDatos(int monto, Map<String, dynamic> destino) {
    final original = _destinoOriginal;

    if (!_reintentoSeguro ||
        original == null ||
        monto != _montoOriginal ||
        original.length != destino.length) {
      return false;
    }

    return original.entries.every(
      (entrada) => destino[entrada.key] == entrada.value,
    );
  }

  String? _siguiente;

  final List<String?> _cursores = [null];
  int _pagina = 0;

  List<Map<String, dynamic>> _retiros = [];

  String get _clave => 'studio70_retiro_pendiente_$_uid';

  @override
  void initState() {
    super.initState();

    _uid = FirebaseConexiones.auth.currentUser?.uid ?? '';

    _sesion = FirebaseConexiones.auth.authStateChanges().listen((usuario) {
      if (!mounted || usuario?.uid == _uid) return;

      setState(() {
        _sesionValida = false;
        _cargado = false;
        _disponible = 0;
        _reservado = 0;
        _retiros = [];
        _pendiente = null;
        _limpiarDatosOriginales();
        _error = 'La sesion ha cambiado.';
      });

      _monto.clear();
      _numero.clear();
      _titular.clear();
    });

    _actualizar();
  }

  @override
  void dispose() {
    _sesion?.cancel();
    _limpiarDatosOriginales();
    _monto.dispose();
    _numero.dispose();
    _titular.dispose();
    super.dispose();
  }

  void _verificar() {
    final usuario = FirebaseConexiones.auth.currentUser;

    if (!_local ||
        FirebaseConexiones.app.options.projectId != 'demo-studio70-mejoras' ||
        !FirebaseConexiones.authLocalConfigurada ||
        !_sesionValida ||
        _uid.isEmpty ||
        usuario == null ||
        usuario.isAnonymous ||
        usuario.uid != _uid) {
      throw StateError('Sesion no autorizada.');
    }
  }

  Future<Map<String, dynamic>> _llamar(
    String nombre,
    Map<String, dynamic> datos,
  ) async {
    _verificar();

    await FirebaseConexiones.auth.currentUser!.getIdToken(true);

    _verificar();

    final respuesta = await FirebaseConexiones.funciones
        .httpsCallable(
          nombre,
          options: HttpsCallableOptions(timeout: const Duration(seconds: 60)),
        )
        .call(datos);

    _verificar();

    final resultado = Map<String, dynamic>.from(respuesta.data as Map);

    if (resultado['exitoso'] != true) {
      throw StateError('Respuesta inconsistente.');
    }

    return resultado;
  }

  String _cop(int valor) {
    final texto = valor.toString();
    final salida = StringBuffer();

    for (var i = 0; i < texto.length; i++) {
      if (i > 0 && (texto.length - i) % 3 == 0) {
        salida.write('.');
      }

      salida.write(texto[i]);
    }

    return '\$$salida';
  }

  String _nuevoId() {
    final random = Random.secure();

    return List.generate(
      24,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
  }

  bool _idValido(dynamic valor) {
    return valor is String && RegExp(r'^[A-Za-z0-9_-]{20,80}$').hasMatch(valor);
  }

  Future<void> _recuperarPendiente() async {
    _verificar();

    final prefs = await SharedPreferences.getInstance();
    await prefs.reload();

    _verificar();

    final id = prefs.getString(_clave);

    if (id != null && !_idValido(id)) {
      throw StateError('Solicitud pendiente inconsistente.');
    }

    _pendiente = id;
  }

  Future<void> _guardarPendiente(String id) async {
    _verificar();

    final prefs = await SharedPreferences.getInstance();

    _verificar();

    if (!await prefs.setString(_clave, id)) {
      throw StateError('No fue posible proteger la solicitud.');
    }

    _verificar();
    _pendiente = id;
  }

  Future<void> _limpiarPendiente() async {
    _verificar();

    final prefs = await SharedPreferences.getInstance();

    _verificar();

    if (!await prefs.remove(_clave)) {
      throw StateError('No fue posible cerrar la solicitud local.');
    }

    _verificar();
    _pendiente = null;
    _limpiarDatosOriginales();
  }

  Map<String, dynamic> _validarRetiro(dynamic valor) {
    final r = Map<String, dynamic>.from(valor as Map);

    if (!_idValido(r['retiroId']) ||
        r['mensajeroId'] != _uid ||
        r['moneda'] != 'COP' ||
        r['monto'] is! int ||
        (r['monto'] as int) < 60000 ||
        !['pendiente', 'pagado', 'rechazado'].contains(r['estado']) ||
        r.containsKey('operacionId')) {
      throw StateError('Retiro inconsistente.');
    }

    if (r['destino'] != null) {
      final destino = Map<String, dynamic>.from(r['destino'] as Map);

      if (destino.containsKey('numero') || destino.containsKey('titular')) {
        throw StateError('Respuesta bancaria no autorizada.');
      }
    }

    return r;
  }

  Future<void> _buscarSolicitudPendiente() async {
    final id = _pendiente;

    if (id == null) return;

    String? cursor;
    final visitados = <String>{};

    for (var pagina = 0; pagina < 100; pagina++) {
      _verificar();

      final respuesta = await _llamar('consultarRetirosGanancias', {
        'cursor': cursor,
      });

      final lista = (respuesta['retiros'] as List).map(_validarRetiro).toList();

      if (lista.any((r) => r['retiroId'] == id)) {
        await _limpiarPendiente();
        return;
      }

      final siguiente = respuesta['siguienteCursor'];

      if (siguiente == null) return;

      if (siguiente is! String ||
          !_idValido(siguiente) ||
          !visitados.add(siguiente)) {
        throw StateError('Paginacion de recuperacion inconsistente.');
      }

      cursor = siguiente;
    }

    throw StateError('Recuperacion incompleta. Consulta al administrador.');
  }

  Future<void> _cargar(int pagina) async {
    final ganancias = await _llamar('consultarGananciasMensajero', {});

    final disponible = ganancias['saldoDisponible'];
    final reservado = ganancias['reservadoRetiros'];
    final minimo = ganancias['retiroMinimo'];

    if (ganancias['moneda'] != 'COP' ||
        disponible is! int ||
        reservado is! int ||
        minimo is! int ||
        disponible < 0 ||
        reservado < 0 ||
        minimo != 60000 ||
        ganancias['saldoTotal'] != disponible + reservado ||
        ganancias['saldoGanancias'] != disponible ||
        ganancias['puedeRetirar'] != (disponible >= minimo)) {
      throw StateError('Resumen financiero inconsistente.');
    }

    final respuesta = await _llamar('consultarRetirosGanancias', {
      'cursor': _cursores[pagina],
    });

    final retiros = (respuesta['retiros'] as List).map(_validarRetiro).toList();

    final siguiente = respuesta['siguienteCursor'];

    if (siguiente != null && !_idValido(siguiente)) {
      throw StateError('Paginacion inconsistente.');
    }

    if (_pendiente != null && retiros.any((r) => r['retiroId'] == _pendiente)) {
      await _limpiarPendiente();
    }

    _verificar();

    if (!mounted) return;

    setState(() {
      _disponible = disponible;
      _reservado = reservado;
      _minimo = minimo;
      _retiros = retiros;
      _pagina = pagina;
      _siguiente = siguiente as String?;
      _cargado = true;
    });
  }

  Future<void> _actualizar({int pagina = 0}) async {
    if (_ocupado || !_sesionValida || !mounted) return;

    setState(() {
      _ocupado = true;
      _error = null;
      _cargado = false;
      _retiros = [];
    });

    try {
      await _recuperarPendiente();
      await _buscarSolicitudPendiente();

      if (pagina == 0) {
        _cursores
          ..clear()
          ..add(null);
      }

      await _cargar(pagina);
    } catch (_) {
      if (!mounted) return;

      setState(() {
        _error = 'No fue posible consultar tus retiros.';
      });
    } finally {
      if (mounted) {
        setState(() => _ocupado = false);
      }
    }
  }

  String? _validarFormulario() {
    final monto = int.tryParse(_monto.text.trim());
    final numero = _numero.text.trim();
    final titular = _titular.text.trim();

    if (monto == null || monto < _minimo) {
      return 'El retiro minimo es ${_cop(_minimo)}.';
    }

    if (_pendiente == null && monto > _disponible) {
      return 'Ganancias disponibles insuficientes.';
    }

    if (titular.length < 3 ||
        titular.length > 100 ||
        RegExp(r'[\x00-\x1f\x7f]').hasMatch(titular)) {
      return 'Ingresa el nombre completo del titular.';
    }

    if (_entidad == 'bancolombia') {
      if (!RegExp(r'^[0-9]{6,17}$').hasMatch(numero)) {
        return 'Numero de cuenta invalido.';
      }
    } else if (!RegExp(r'^3[0-9]{9}$').hasMatch(numero)) {
      return 'Ingresa un celular colombiano de 10 digitos.';
    }

    return null;
  }

  Future<void> _solicitar() async {
    if (_ocupado || _confirmando || !_cargado || !_sesionValida) {
      return;
    }

    final error = _validarFormulario();

    if (error != null) {
      setState(() => _error = error);
      return;
    }

    final monto = int.parse(_monto.text.trim());

    final destino = <String, dynamic>{
      'entidad': _entidad,
      'numero': _numero.text.trim(),
      'titular': _titular.text.trim(),
      'tipoCuenta': _entidad == 'bancolombia' ? _tipoCuenta : 'movil',
    };

    if (_pendiente != null && !_mismosDatos(monto, destino)) {
      setState(() {
        _error =
            'No puedes cambiar los datos de una solicitud '
            'pendiente. Actualiza el historial o consulta '
            'al administrador.';
      });
      return;
    }

    setState(() => _confirmando = true);

    bool? confirmado;

    try {
      _verificar();

      confirmado = await showDialog<bool>(
        context: context,
        barrierDismissible: false,
        builder: (contexto) => AlertDialog(
          title: const Text('Confirmar retiro'),
          content: SingleChildScrollView(
            child: Text(
              'Monto: ${_cop(monto)} COP\n'
              'Entidad: ${destino['entidad']}\n'
              'Cuenta: ${destino['numero']}\n'
              'Titular: ${destino['titular']}\n'
              'Tipo: ${destino['tipoCuenta']}\n\n'
              'Verifica los datos antes de continuar. '
              'El monto quedara reservado hasta su resolucion.',
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(contexto, false),
              child: const Text('Cancelar'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(contexto, true),
              child: const Text('Confirmar solicitud'),
            ),
          ],
        ),
      );
    } catch (_) {
      confirmado = false;
    } finally {
      if (mounted) {
        setState(() => _confirmando = false);
      }
    }

    if (!mounted || confirmado != true || !_sesionValida) {
      return;
    }

    setState(() {
      _ocupado = true;
      _error = null;
    });

    try {
      _verificar();

      if (_pendiente != null && !_mismosDatos(monto, destino)) {
        throw StateError('Reintento no autorizado.');
      }

      final id = _pendiente ?? _nuevoId();

      _idOriginal = id;
      _montoOriginal = monto;
      _destinoOriginal = Map<String, dynamic>.unmodifiable(destino);

      await _guardarPendiente(id);

      final respuesta = await _llamar('solicitarRetiroGanancias', {
        'retiroId': id,
        'monto': monto,
        'destino': destino,
      });

      final retiro = _validarRetiro(respuesta['retiro']);

      if (retiro['retiroId'] != id ||
          retiro['monto'] != monto ||
          respuesta['creado'] is! bool) {
        throw StateError('Confirmacion inconsistente.');
      }

      await _limpiarPendiente();

      if (!mounted) return;

      _monto.clear();
      _numero.clear();
      _titular.clear();

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Solicitud de retiro registrada.')),
      );

      _cursores
        ..clear()
        ..add(null);

      await _cargar(0);
    } catch (_) {
      if (!mounted) return;

      setState(() {
        _cargado = false;
        _error =
            'No fue posible confirmar la operacion. '
            'Actualiza el historial antes de reintentar. '
            'Conserva los mismos datos de la solicitud.';
      });
    } finally {
      if (mounted) {
        setState(() => _ocupado = false);
      }
    }
  }

  String _fecha(dynamic valor) {
    if (valor is! num) return '';

    final f = DateTime.fromMillisecondsSinceEpoch(valor.toInt()).toLocal();

    return '${f.day}/${f.month}/${f.year}';
  }

  String _estado(Map<String, dynamic> retiro) {
    if (retiro['estado'] == 'pagado') return 'Pagado';
    if (retiro['estado'] == 'rechazado') return 'Rechazado';

    return retiro['procesamientoIniciado'] == true
        ? 'En procesamiento'
        : 'Pendiente';
  }

  Widget _resumen() {
    final faltante = max(0, _minimo - _disponible);

    return Card(
      color: const Color(0xFF171717),
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'GANANCIAS DISPONIBLES',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.white70),
            ),
            const SizedBox(height: 10),
            Text(
              _cargado ? _cop(_disponible) : '--',
              textAlign: TextAlign.center,
              style: const TextStyle(
                color: Colors.greenAccent,
                fontSize: 36,
                fontWeight: FontWeight.bold,
              ),
            ),
            const SizedBox(height: 16),
            Text(
              'Reservado: ${_cargado ? _cop(_reservado) : "--"}',
              style: const TextStyle(color: Colors.white),
            ),
            Text(
              'Retiro minimo: ${_cop(_minimo)} COP',
              style: const TextStyle(color: Colors.white),
            ),
            const SizedBox(height: 12),
            LinearProgressIndicator(
              value: _cargado
                  ? (_disponible / _minimo).clamp(0.0, 1.0).toDouble()
                  : 0,
              color: Colors.amber,
              backgroundColor: Colors.white24,
            ),
            const SizedBox(height: 8),
            if (_cargado)
              Text(
                faltante > 0
                    ? 'Te faltan ${_cop(faltante)} para retirar.'
                    : 'Puedes solicitar un retiro.',
                style: const TextStyle(color: Colors.amber),
              ),
          ],
        ),
      ),
    );
  }

  Widget _formulario() {
    final habilitado =
        !_ocupado &&
        !_confirmando &&
        _cargado &&
        ((_pendiente == null && _disponible >= _minimo) || _reintentoSeguro);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Solicitar retiro',
          style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 12),
        if (_pendiente != null)
          const Padding(
            padding: EdgeInsets.only(bottom: 12),
            child: Text(
              'Existe una solicitud por confirmar. '
              'Actualiza el historial. Si reiniciaste la aplicacion '
              'y no aparece, consulta al administrador. '
              'No generes otra solicitud para el mismo retiro.',
              style: TextStyle(color: Colors.orange),
            ),
          ),
        DropdownButton<String>(
          isExpanded: true,
          value: _entidad,
          items: const [
            DropdownMenuItem(value: 'nequi', child: Text('Nequi')),
            DropdownMenuItem(value: 'daviplata', child: Text('Daviplata')),
            DropdownMenuItem(value: 'bancolombia', child: Text('Bancolombia')),
          ],
          onChanged: habilitado
              ? (valor) {
                  if (valor == null) return;

                  setState(() {
                    _entidad = valor;
                    _numero.clear();
                  });
                }
              : null,
        ),
        if (_entidad == 'bancolombia')
          DropdownButton<String>(
            isExpanded: true,
            value: _tipoCuenta,
            items: const [
              DropdownMenuItem(
                value: 'ahorros',
                child: Text('Cuenta de ahorros'),
              ),
              DropdownMenuItem(
                value: 'corriente',
                child: Text('Cuenta corriente'),
              ),
            ],
            onChanged: habilitado
                ? (valor) {
                    if (valor != null) {
                      setState(() => _tipoCuenta = valor);
                    }
                  }
                : null,
          ),
        TextField(
          controller: _monto,
          enabled: habilitado,
          keyboardType: TextInputType.number,
          inputFormatters: [
            FilteringTextInputFormatter.digitsOnly,
            LengthLimitingTextInputFormatter(15),
          ],
          decoration: const InputDecoration(labelText: 'Monto en COP'),
        ),
        TextField(
          controller: _numero,
          enabled: habilitado,
          keyboardType: TextInputType.number,
          inputFormatters: [
            FilteringTextInputFormatter.digitsOnly,
            LengthLimitingTextInputFormatter(17),
          ],
          decoration: InputDecoration(
            labelText: _entidad == 'bancolombia'
                ? 'Numero de cuenta'
                : 'Numero de celular',
          ),
        ),
        TextField(
          controller: _titular,
          enabled: habilitado,
          maxLength: 100,
          decoration: const InputDecoration(
            labelText: 'Nombre completo del titular',
          ),
        ),
        const SizedBox(height: 12),
        FilledButton.icon(
          onPressed: habilitado ? _solicitar : null,
          icon: const Icon(Icons.account_balance_wallet),
          label: Text(
            _pendiente == null
                ? 'SOLICITAR RETIRO'
                : 'REINTENTAR MISMA SOLICITUD',
          ),
          style: FilledButton.styleFrom(
            backgroundColor: Colors.amber,
            foregroundColor: Colors.black,
          ),
        ),
        const Text(
          'Los retiros son verificados y procesados '
          'manualmente por STUDIO 70.',
          textAlign: TextAlign.center,
        ),
      ],
    );
  }

  Widget _historial() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Historial de retiros',
          style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
        ),
        if (_cargado && _retiros.isEmpty)
          const ListTile(title: Text('No tienes retiros registrados.')),
        ..._retiros.map((r) {
          final destino = r['destino'];

          final cuenta = destino is Map
              ? '${destino['entidad']} ****${destino['ultimosCuatro']}'
              : 'Destino no disponible';

          return Card(
            child: ListTile(
              leading: const Icon(Icons.payments_outlined),
              title: Text(_cop(r['monto'] as int)),
              subtitle: Text(
                '$cuenta\n'
                '${_fecha(r['fechaCreacion'])}\n'
                '${_estado(r)}',
              ),
              isThreeLine: true,
              trailing: r['estado'] == 'pagado'
                  ? const Icon(Icons.check_circle, color: Colors.green)
                  : const Icon(Icons.info_outline),
            ),
          );
        }),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            TextButton(
              onPressed: _ocupado || _confirmando || _pagina == 0
                  ? null
                  : () => _actualizar(pagina: _pagina - 1),
              child: const Text('Anterior'),
            ),
            Text('Pagina ${_pagina + 1}'),
            TextButton(
              onPressed: _ocupado || _confirmando || _siguiente == null
                  ? null
                  : () {
                      final indice = _pagina + 1;

                      if (_cursores.length > indice) {
                        _cursores.removeRange(indice, _cursores.length);
                      }

                      _cursores.add(_siguiente);

                      _actualizar(pagina: indice);
                    },
              child: const Text('Siguiente'),
            ),
          ],
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final autorizada =
        _local &&
        _sesionValida &&
        _uid.isNotEmpty &&
        FirebaseConexiones.auth.currentUser?.uid == _uid;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Mis retiros'),
        actions: [
          IconButton(
            onPressed: !autorizada || _ocupado || _confirmando
                ? null
                : () => _actualizar(),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: !autorizada
          ? const Center(child: Text('Sesion no autorizada.'))
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (_ocupado) const LinearProgressIndicator(),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      _error!,
                      style: const TextStyle(color: Colors.orange),
                    ),
                  ),
                _resumen(),
                const SizedBox(height: 20),
                _formulario(),
                const SizedBox(height: 24),
                const Divider(),
                _historial(),
              ],
            ),
    );
  }
}
