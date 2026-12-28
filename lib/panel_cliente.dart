import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import 'chat_servicio.dart';
import 'firebase_conexiones.dart';
import 'evidencias_servicio_widget.dart';
import 'billetera_cliente.dart';
import 'servicio_auth_cliente.dart';
import 'solicitar_mensajero.dart';
import 'rastrear_envio.dart';
import 'identidad_mensajero_rastreo.dart';

class PanelCliente extends StatefulWidget {
  const PanelCliente({super.key});

  @override
  State<PanelCliente> createState() => _PanelClienteState();
}

class _PanelClienteState extends State<PanelCliente> {
  final FirebaseAuth _auth = FirebaseConexiones.auth;

  StreamSubscription<User?>? _sesion;
  StreamSubscription<DocumentSnapshot<Map<String, dynamic>>>? _perfilSub;
  StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? _serviciosSub;

  String? _uid;
  String _nombre = '';
  String _mensaje = '';
  String _filtro = 'todos';
  bool _navegando = false;
  Route<void>? _rutaHija;

  void _cerrarRutaHija() {
    final ruta = _rutaHija;
    _rutaHija = null;

    if (ruta == null) return;

    WidgetsBinding.instance.addPostFrameCallback((_) {
      final navegador = ruta.navigator;

      if (navegador != null && ruta.isActive) {
        navegador.removeRoute(ruta);
      }
    });
  }

  bool get _accesoConfirmado =>
      mounted && _sesionValida && _perfilValido && _servidorConfirmado;

  Future<void> _abrirPantalla(Widget pantalla) async {
    if (!_accesoConfirmado || _navegando) return;

    setState(() => _navegando = true);

    Route<void>? ruta;

    try {
      await ServicioAuthCliente.consultarPerfil();

      if (!mounted) return;
      if (!_accesoConfirmado) return;

      final navegador = Navigator.of(context);

      final nuevaRuta = MaterialPageRoute<void>(builder: (_) => pantalla);

      ruta = nuevaRuta;
      _rutaHija = nuevaRuta;

      await navegador.push<void>(nuevaRuta);
    } catch (_) {
      if (mounted) _invalidar();
    } finally {
      if (identical(_rutaHija, ruta)) {
        _rutaHija = null;
      }

      if (mounted) {
        setState(() => _navegando = false);
      }
    }
  }

  void _solicitarSalida() {
    if (!mounted || _navegando || !_sesionValida) return;
    Navigator.of(context).pop(true);
  }

  bool _coincideFiltro(QueryDocumentSnapshot<Map<String, dynamic>> documento) {
    final estado = _estado(documento.data());

    if (_filtro == 'todos') return true;

    if (_filtro == 'ruta') {
      return const {'asignado', 'recogido', 'en_camino'}.contains(estado);
    }

    return estado == _filtro;
  }

  Widget _chipFiltro(String texto, String valor) {
    return ChoiceChip(
      label: Text(texto),
      selected: _filtro == valor,
      selectedColor: Colors.amber.shade200,
      onSelected: (seleccionado) {
        if (!_accesoConfirmado) return;
        setState(() {
          _filtro = seleccionado ? valor : 'todos';
        });
      },
    );
  }

  int _generacionServicios = 0;
  bool _invalidada = false;
  bool _perfilValido = false;
  bool _cargando = true;
  bool _servidorConfirmado = false;

  List<QueryDocumentSnapshot<Map<String, dynamic>>> _servicios = [];

  bool get _sesionValida {
    final usuario = _auth.currentUser;

    return !_invalidada &&
        _uid != null &&
        usuario != null &&
        !usuario.isAnonymous &&
        usuario.emailVerified &&
        usuario.uid == _uid;
  }

  @override
  void initState() {
    super.initState();

    _uid = _auth.currentUser?.uid;

    if (!_sesionValida) {
      _invalidada = true;
      _cargando = false;
      _mensaje = 'Debes iniciar sesión como cliente.';
      return;
    }

    final inicial = Completer<void>();

    _sesion = _auth.authStateChanges().listen(
      (usuario) {
        if (usuario == null ||
            usuario.isAnonymous ||
            usuario.uid != _uid ||
            !usuario.emailVerified) {
          _invalidar();
        }

        if (!inicial.isCompleted) {
          inicial.complete();
        }
      },
      onError: (Object error) {
        _invalidar();

        if (!inicial.isCompleted) {
          inicial.complete();
        }
      },
      onDone: () {
        _invalidar();

        if (!inicial.isCompleted) {
          inicial.complete();
        }
      },
    );

    unawaited(_iniciar(inicial.future));
  }

  void _invalidar() {
    _cerrarRutaHija();
    _invalidada = true;

    unawaited(_perfilSub?.cancel());
    unawaited(_serviciosSub?.cancel());

    if (!mounted) return;

    setState(() {
      _nombre = '';
      _servicios = [];
      _perfilValido = false;
      _servidorConfirmado = false;
      _cargando = false;
      _mensaje = 'La sesión ya no está disponible.';
    });
  }

  Future<void> _iniciar(Future<void> inicial) async {
    try {
      await inicial.timeout(const Duration(seconds: 5));

      if (!mounted || !_sesionValida) return;

      await ServicioAuthCliente.consultarPerfil();

      if (!mounted || !_sesionValida) return;

      _perfilSub = FirebaseConexiones.firestore
          .collection('clientes')
          .doc(_uid!)
          .snapshots(includeMetadataChanges: true)
          .listen(
            _recibirPerfil,
            onError: (Object error) => _invalidar(),
            onDone: _invalidar,
          );
    } catch (_) {
      _invalidar();
    }
  }

  void _recibirPerfil(DocumentSnapshot<Map<String, dynamic>> documento) {
    if (!mounted || !_sesionValida) return;

    if (documento.metadata.isFromCache || documento.metadata.hasPendingWrites) {
      _cerrarRutaHija();
      _generacionServicios++;
      unawaited(_serviciosSub?.cancel());
      _serviciosSub = null;

      setState(() {
        _perfilValido = false;
        _nombre = '';
        _servicios = [];
        _servidorConfirmado = false;
        _cargando = false;
        _mensaje = 'Esperando confirmación del servidor.';
      });
      return;
    }

    final datos = documento.data();

    if (!documento.exists ||
        datos == null ||
        datos['uid'] != _uid ||
        datos['activo'] != true) {
      _invalidar();
      return;
    }

    setState(() {
      _perfilValido = true;
      _nombre = datos['nombre'] is String
          ? datos['nombre'] as String
          : 'Cliente';
      _mensaje = '';
    });

    if (_serviciosSub != null) return;

    final generacion = ++_generacionServicios;

    _serviciosSub = FirebaseConexiones.firestore
        .collection('solicitudes')
        .where('usuarioId', isEqualTo: _uid)
        .snapshots(includeMetadataChanges: true)
        .listen(
          (resultado) {
            if (generacion != _generacionServicios) return;
            _recibirServicios(resultado);
          },
          onError: (Object error) {
            if (generacion == _generacionServicios) {
              _invalidar();
            }
          },
          onDone: () {
            if (generacion == _generacionServicios) {
              _invalidar();
            }
          },
        );
  }

  void _recibirServicios(QuerySnapshot<Map<String, dynamic>> resultado) {
    if (!mounted || !_sesionValida) return;

    if (!_perfilValido) return;

    if (resultado.metadata.isFromCache ||
        resultado.metadata.hasPendingWrites ||
        resultado.docs.any((doc) => doc.metadata.hasPendingWrites)) {
      _cerrarRutaHija();
      setState(() {
        _servicios = [];
        _servidorConfirmado = false;
        _cargando = false;
        _mensaje = 'Esperando conexión con el servidor.';
      });
      return;
    }

    if (resultado.docs.any((doc) => doc.data()['usuarioId'] != _uid)) {
      _invalidar();
      return;
    }

    final servicios = resultado.docs.toList()
      ..sort((a, b) {
        final fechaA = a.data()['fechaCreacion'];
        final fechaB = b.data()['fechaCreacion'];

        final tiempoA = fechaA is Timestamp ? fechaA.millisecondsSinceEpoch : 0;

        final tiempoB = fechaB is Timestamp ? fechaB.millisecondsSinceEpoch : 0;

        return tiempoB.compareTo(tiempoA);
      });

    setState(() {
      _servicios = servicios;
      _servidorConfirmado = true;
      _cargando = false;
      _mensaje = '';
    });
  }

  String _estado(Map<String, dynamic> datos) {
    final valor = datos['estado'];

    return valor is String
        ? valor.trim().toLowerCase().replaceAll(' ', '_')
        : '';
  }

  String _tituloEstado(String estado) {
    switch (estado) {
      case 'pendiente':
        return 'Solicitud recibida';
      case 'asignado':
        return 'Mensajero asignado';
      case 'recogido':
        return 'Paquete recogido';
      case 'en_camino':
        return 'En camino';
      case 'entregado':
        return 'Entregado';
      case 'cancelado':
        return 'Cancelado';
      default:
        return 'Estado no reconocido';
    }
  }

  Widget _contador(String titulo, int cantidad, IconData icono, Color color) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          children: [
            Icon(icono, color: color, size: 28),
            const SizedBox(height: 8),
            Text(
              '$cantidad',
              style: const TextStyle(fontSize: 27, fontWeight: FontWeight.bold),
            ),
            Text(titulo, textAlign: TextAlign.center),
          ],
        ),
      ),
    );
  }

  Widget _tarjetaServicio(
    QueryDocumentSnapshot<Map<String, dynamic>> documento,
  ) {
    final datos = documento.data();

    if (!_accesoConfirmado ||
        datos['usuarioId'] != _uid ||
        documento.metadata.isFromCache ||
        documento.metadata.hasPendingWrites) {
      return const SizedBox.shrink();
    }

    final estado = _estado(datos);
    final fecha = datos['fechaCreacion'];

    final fechaTexto = fecha is Timestamp
        ? fecha.toDate().toLocal().toString().split('.').first
        : 'Fecha no disponible';

    final precio = datos['precioTotal'];

    final precioTexto = precio is num && precio.isFinite && precio >= 0
        ? 'COP ${precio.round().toString().replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => '.')}'
        : 'Valor no disponible';

    return Card(
      child: ExpansionTile(
        key: ValueKey(documento.id),
        leading: const Icon(
          Icons.local_shipping_outlined,
          color: Colors.black87,
        ),
        title: Text(_tituloEstado(estado)),
        subtitle: Text('$fechaTexto\n$precioTexto'),
        children: [
          Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'Detalles del servicio',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 12),
                const Text(
                  'Identificador del servicio',
                  style: TextStyle(fontWeight: FontWeight.w600),
                ),
                SelectableText(documento.id),
                const SizedBox(height: 12),
                Text('Fecha: $fechaTexto'),
                const SizedBox(height: 8),
                Text('Valor: $precioTexto'),
                const SizedBox(height: 8),
                Text('Estado: ${_tituloEstado(estado)}'),
                if (const {
                      'asignado',
                      'recogido',
                      'en_camino',
                    }.contains(estado) &&
                    datos['mensajeroId'] is String &&
                    (datos['mensajeroId'] as String).isNotEmpty)
                  IdentidadMensajeroRastreo(
                    key: ValueKey(
                      '$_uid:${documento.id}:'
                      '${datos['mensajeroId']}:$estado',
                    ),
                    servicioId: documento.id,
                  ),
                const Divider(height: 32),
                const Text(
                  'Progreso del servicio',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 8),
                if (ChatServicioFirebase.disponible &&
                    _uid != null &&
                    FirebaseConexiones.auth.currentUser?.uid == _uid &&
                    datos['usuarioId'] == _uid &&
                    datos['mensajeroId'] is String &&
                    (datos['mensajeroId'] as String).isNotEmpty)
                  AccesoChatServicio(
                    key: ValueKey('chat:cliente:${documento.id}'),
                    servicioId: documento.id,
                    rol: 'cliente',
                    estadoServicio: estado,
                  ),
                _progresoServicio(estado),
                EvidenciasServicioWidget(
                  key: ValueKey('evidencias:$_uid:${documento.id}'),
                  servicioId: documento.id,
                  versionEvidencias: datos['versionEvidencias'],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _progresoServicio(String estado) {
    const estados = [
      'pendiente',
      'asignado',
      'recogido',
      'en_camino',
      'entregado',
    ];

    const nombres = [
      'Solicitud recibida',
      'Mensajero asignado',
      'Paquete recogido',
      'En camino',
      'Entregado',
    ];

    if (estado == 'cancelado') {
      return const ListTile(
        leading: Icon(Icons.cancel, color: Colors.red),
        title: Text('Servicio cancelado'),
      );
    }

    final actual = estados.indexOf(estado);

    if (actual < 0) {
      return const Text('Estado no reconocido.');
    }

    return Column(
      children: List.generate(
        estados.length,
        (indice) => ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Icon(
            indice <= actual
                ? Icons.check_circle
                : Icons.radio_button_unchecked,
            color: indice <= actual ? Colors.green : Colors.grey,
          ),
          title: Text(nombres[indice]),
          trailing: indice == actual ? const Text('Actual') : null,
        ),
      ),
    );
  }

  @override
  void dispose() {
    _cerrarRutaHija();
    _invalidada = true;
    unawaited(_sesion?.cancel());
    unawaited(_perfilSub?.cancel());
    unawaited(_serviciosSub?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final autorizado = _accesoConfirmado;
    final visibles = _servicios.where(_coincideFiltro).toList();

    final pendientes = _servicios
        .where((doc) => _estado(doc.data()) == 'pendiente')
        .length;

    final enRuta = _servicios
        .where(
          (doc) => const {
            'asignado',
            'recogido',
            'en_camino',
          }.contains(_estado(doc.data())),
        )
        .length;

    final entregados = _servicios
        .where((doc) => _estado(doc.data()) == 'entregado')
        .length;

    final cancelados = _servicios
        .where((doc) => _estado(doc.data()) == 'cancelado')
        .length;

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: const Text('Mi cuenta STUDIO 70'),
        actions: [
          IconButton(
            tooltip: 'Cerrar sesi\u00f3n',
            onPressed: _sesionValida && !_navegando ? _solicitarSalida : null,
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: !autorizado
            ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: _cargando
                      ? const CircularProgressIndicator(color: Colors.amber)
                      : Text(
                          _mensaje.isEmpty
                              ? 'Validando información del servidor.'
                              : _mensaje,
                          textAlign: TextAlign.center,
                        ),
                ),
              )
            : ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  const Icon(
                    Icons.account_circle,
                    size: 76,
                    color: Colors.amber,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    '¡Hola, $_nombre!',
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 25,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Gestiona y consulta tus servicios.',
                    textAlign: TextAlign.center,
                  ),
                  // STUDIO70_BILLETERA_CLIENTE_ANDROID_V1
                  const SizedBox(height: 24),
                  SizedBox(
                    height: 52,
                    child: FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: Colors.black,
                        foregroundColor: Colors.amber,
                      ),
                      onPressed: _navegando
                          ? null
                          : () => _abrirPantalla(const BilleteraCliente()),
                      icon: const Icon(Icons.account_balance_wallet_outlined),
                      label: const Text('Mi billetera'),
                    ),
                  ),
                  const SizedBox(height: 24),
                  SizedBox(
                    height: 52,
                    child: FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: Colors.amber,
                        foregroundColor: Colors.black,
                      ),
                      onPressed: _navegando
                          ? null
                          : () => _abrirPantalla(SolicitarMensajero()),
                      icon: const Icon(Icons.add_circle_outline),
                      label: const Text('Solicitar mensajero'),
                    ),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: _navegando
                        ? null
                        : () => _abrirPantalla(const RastrearEnvio()),
                    icon: const Icon(Icons.location_on_outlined),
                    label: const Text('Rastrear env\u00edo'),
                  ),
                  const SizedBox(height: 20),
                  Row(
                    children: [
                      Expanded(
                        child: _contador(
                          'Pendientes',
                          pendientes,
                          Icons.receipt_long,
                          Colors.orange,
                        ),
                      ),
                      Expanded(
                        child: _contador(
                          'En ruta',
                          enRuta,
                          Icons.delivery_dining,
                          Colors.blue,
                        ),
                      ),
                    ],
                  ),
                  Row(
                    children: [
                      Expanded(
                        child: _contador(
                          'Entregados',
                          entregados,
                          Icons.check_circle,
                          Colors.green,
                        ),
                      ),
                      Expanded(
                        child: _contador(
                          'Cancelados',
                          cancelados,
                          Icons.cancel,
                          Colors.red,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 20),
                  Text(
                    'Historial de servicios (${_servicios.length})',
                    style: const TextStyle(
                      fontSize: 19,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      _chipFiltro('Todos', 'todos'),
                      _chipFiltro('Pendientes', 'pendiente'),
                      _chipFiltro('En ruta', 'ruta'),
                      _chipFiltro('Entregados', 'entregado'),
                      _chipFiltro('Cancelados', 'cancelado'),
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (_servicios.isEmpty)
                    const Padding(
                      padding: EdgeInsets.all(24),
                      child: Text(
                        'Todavía no tienes servicios solicitados.',
                        textAlign: TextAlign.center,
                      ),
                    ),
                  if (_servicios.isNotEmpty && visibles.isEmpty)
                    const Padding(
                      padding: EdgeInsets.all(24),
                      child: Text(
                        'No tienes servicios en este estado.',
                        textAlign: TextAlign.center,
                      ),
                    ),
                  ...visibles.map(_tarjetaServicio),
                ],
              ),
      ),
    );
  }
}
