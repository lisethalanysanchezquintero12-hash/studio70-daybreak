import 'dart:async';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:material_ui/material_ui.dart';

import 'buscador_direcciones.dart';
import 'firebase_conexiones.dart';
import 'google_places_service.dart';

class _Entrega {
  final nombre = TextEditingController();
  final telefono = TextEditingController();
  final receptor = TextEditingController();
  final descripcion = TextEditingController();
  UbicacionSeleccionada? destino;

  Map<String, dynamic> datos(int orden) => {
    'orden': orden,
    'nombre': nombre.text.trim(),
    'telefono': telefono.text.trim(),
    'nombreReceptorAutorizado': receptor.text.trim(),
    'descripcion': descripcion.text.trim(),
  };

  void dispose() {
    nombre.dispose();
    telefono.dispose();
    receptor.dispose();
    descripcion.dispose();
  }
}

String pesosCombo(int valor) {
  final formato = valor.toString().replaceAllMapped(
    RegExp(r'\B(?=(\d{3})+(?!\d))'),
    (_) => '.',
  );
  return '\$$formato';
}

class CotizacionComboVista {
  final String id;
  final int vencimiento;
  final int total;
  final List<Map<String, dynamic>> entregas;

  const CotizacionComboVista(
    this.id,
    this.vencimiento,
    this.total,
    this.entregas,
  );

  factory CotizacionComboVista.parse(dynamic raw, int cantidad) {
    if (raw is! Map ||
        raw['exitoso'] != true ||
        raw['modalidad'] != 'combo' ||
        raw['versionTarifa'] != 2 ||
        raw['moneda'] != 'COP' ||
        raw['cantidadEntregas'] != cantidad) {
      throw const FormatException('Cotizacion combo no valida');
    }
    final id = raw['cotizacionId'];
    final vencimiento = raw['fechaVencimiento'];
    final total = raw['precioTotal'];
    final lista = raw['entregas'];
    if (id is! String ||
        !RegExp(r'^[A-Za-z0-9]{20}$').hasMatch(id) ||
        vencimiento is! int ||
        total is! int ||
        total <= 0 ||
        lista is! List ||
        lista.length != cantidad ||
        cantidad < 2 ||
        cantidad > 10) {
      throw const FormatException('Cotizacion incompleta');
    }
    final resultado = <Map<String, dynamic>>[];
    var suma = 0;
    for (var i = 0; i < lista.length; i++) {
      final e = lista[i];
      if (e is! Map ||
          e['orden'] != i + 1 ||
          e['precio'] is! int ||
          (e['precio'] as int) <= 0 ||
          e['zona'] is! String ||
          e['destino'] is! Map ||
          e['destino']['direccion'] is! String) {
        throw const FormatException('Parada no valida');
      }
      suma += e['precio'] as int;
      resultado.add(Map<String, dynamic>.from(e));
    }
    if (suma != total) {
      throw const FormatException('Precio inconsistente');
    }
    return CotizacionComboVista(id, vencimiento, total, resultado);
  }

  bool get vigente => DateTime.now().millisecondsSinceEpoch < vencimiento;
}

class SolicitarCombo extends StatefulWidget {
  const SolicitarCombo({super.key});

  @override
  State<SolicitarCombo> createState() => _SolicitarComboState();
}

class _SolicitarComboState extends State<SolicitarCombo> {
  final _form = GlobalKey<FormState>();
  final _remitente = TextEditingController();
  final _celular = TextEditingController();
  final _entregas = <_Entrega>[_Entrega(), _Entrega()];
  UbicacionSeleccionada? _origen;
  CotizacionComboVista? _cotizacion;
  Map<String, dynamic>? _confirmacionPendiente;
  StreamSubscription<dynamic>? _auth;
  String? _uid;
  bool _sesion = false;
  bool _ocupado = false;
  bool _confirmado = false;
  int _revision = 0;
  String _error = '';
  String _metodo = 'efectivo';

  bool get _editable =>
      _sesion && !_ocupado && !_confirmado && _confirmacionPendiente == null;

  @override
  void initState() {
    super.initState();
    final a = FirebaseConexiones.auth;
    _uid = a.currentUser?.uid;
    _sesion =
        _uid != null &&
        FirebaseConexiones.entornoDocumentalLocal &&
        a.currentUser?.isAnonymous == false &&
        a.currentUser?.emailVerified == true;
    _auth = a.authStateChanges().listen((u) {
      if (!mounted) {
        return;
      }
      if (!_sesion ||
          u?.uid != _uid ||
          u?.isAnonymous != false ||
          u?.emailVerified != true) {
        setState(() {
          _sesion = false;
          _revision++;
          _cotizacion = null;
          _confirmacionPendiente = null;
          _error = 'La sesion cambio. Regresa al panel.';
        });
      }
    });
  }

  bool _vigente(int revision) =>
      mounted &&
      _sesion &&
      _revision == revision &&
      FirebaseConexiones.auth.currentUser?.uid == _uid;

  @override
  void dispose() {
    _auth?.cancel();
    _remitente.dispose();
    _celular.dispose();
    for (final e in _entregas) {
      e.dispose();
    }
    super.dispose();
  }

  void _cambiar(VoidCallback cambio) {
    if (!_editable) {
      return;
    }
    setState(() {
      cambio();
      _revision++;
      _cotizacion = null;
      _error = '';
    });
  }

  Future<void> _cotizar() async {
    if (!_editable ||
        _origen == null ||
        _entregas.any((e) => e.destino == null)) {
      return;
    }
    final rev = ++_revision;
    setState(() {
      _ocupado = true;
      _cotizacion = null;
      _error = '';
    });
    try {
      final q = await FirebaseConexiones.funciones
          .httpsCallable('cotizarComboServicio')
          .call({
            'origenPlaceId': _origen!.placeId,
            'destinosPlaceId': _entregas
                .map((e) => e.destino!.placeId)
                .toList(),
          });
      if (!_vigente(rev)) {
        return;
      }
      final c = CotizacionComboVista.parse(q.data, _entregas.length);
      if (!c.vigente) {
        throw const FormatException('Cotizacion vencida');
      }
      setState(() {
        _cotizacion = c;
      });
    } on FirebaseFunctionsException catch (e) {
      if (_vigente(rev)) {
        setState(() {
          _error = e.message ?? 'No fue posible cotizar.';
        });
      }
    } catch (_) {
      if (_vigente(rev)) {
        setState(() {
          _error = 'No fue posible verificar la cotizacion.';
        });
      }
    } finally {
      if (mounted) {
        setState(() {
          _ocupado = false;
        });
      }
    }
  }

  Future<void> _confirmar() async {
    if (!_sesion || _ocupado || _confirmado) {
      return;
    }
    final c = _cotizacion;
    if (c == null) {
      return;
    }
    if (_confirmacionPendiente == null) {
      if (!c.vigente) {
        setState(() {
          _cotizacion = null;
          _error = 'La cotizacion vencio. Cotiza de nuevo.';
        });
        return;
      }
      if (!_form.currentState!.validate()) {
        return;
      }
      final paradas = [
        for (var i = 0; i < _entregas.length; i++) _entregas[i].datos(i + 1),
      ];
      final primera = paradas.first;
      final aceptar = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Confirmar combo'),
          content: Text(
            '${paradas.length} entregas por ${pesosCombo(c.total)}. '
            'Un solo servicio, pago en ${_metodo == "billetera" ? "billetera" : "efectivo"}.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancelar'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Confirmar'),
            ),
          ],
        ),
      );
      if (!mounted ||
          aceptar != true ||
          !_sesion ||
          _cotizacion != c ||
          FirebaseConexiones.auth.currentUser?.uid != _uid) {
        return;
      }
      _confirmacionPendiente = {
        'modalidad': 'combo',
        'versionCombo': 1,
        'versionContactos': 1,
        'cotizacionId': c.id,
        'metodoPago': _metodo,
        'nombreRemitente': _remitente.text.trim(),
        'telefonoRemitente': _celular.text.trim(),
        'nombre': primera['nombre'],
        'telefono': primera['telefono'],
        'nombreReceptorAutorizado': primera['nombreReceptorAutorizado'],
        'descripcion': primera['descripcion'],
        'entregas': paradas,
      };
    }
    final rev = _revision;
    setState(() {
      _ocupado = true;
      _error = '';
    });
    try {
      final r = await FirebaseConexiones.funciones
          .httpsCallable('confirmarComboServicio')
          .call(_confirmacionPendiente!);
      if (!_vigente(rev) || !mounted) {
        return;
      }
      final d = r.data;
      if (d is! Map ||
          d['exitoso'] != true ||
          d['codigoRastreo'] is! String ||
          d['precioTotal'] != c.total) {
        throw const FormatException('Respuesta invalida');
      }
      setState(() {
        _confirmado = true;
        _confirmacionPendiente = null;
      });
      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => AlertDialog(
          title: const Text('Combo confirmado'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('${_entregas.length} entregas · ${pesosCombo(c.total)}'),
              const Text('Codigo de seguimiento'),
              SelectableText(d['codigoRastreo'] as String),
            ],
          ),
          actions: [
            FilledButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Listo'),
            ),
          ],
        ),
      );
      if (mounted) Navigator.of(context).pop();
    } on FirebaseFunctionsException catch (e) {
      if (_vigente(rev)) {
        setState(() {
          // Rechazo definitivo: el servidor no creo la solicitud.
          if ([
            'invalid-argument',
            'permission-denied',
            'failed-precondition',
            'not-found',
            'unauthenticated',
          ].contains(e.code)) {
            _confirmacionPendiente = null;
            _cotizacion = null;
          }
          _error = e.message ?? 'No se pudo confirmar. Revisa tu historial.';
        });
      }
    } catch (_) {
      if (_vigente(rev)) {
        setState(() {
          _error = 'No se pudo comprobar la respuesta. Reintenta la misma solicitud; no crees otra.';
        });
      }
    } finally {
      if (mounted) {
        setState(() {
          _ocupado = false;
        });
      }
    }
  }

  Widget _campo(
    String titulo,
    TextEditingController controller,
    int max, {
    bool telefono = false,
    int lineas = 1,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextFormField(
      controller: controller,
      enabled: _editable,
      maxLength: max,
      maxLines: lineas,
      keyboardType: telefono ? TextInputType.phone : TextInputType.text,
      decoration: InputDecoration(
        labelText: titulo,
        border: const OutlineInputBorder(),
        counterText: '',
      ),
      validator: (s) {
        final v = s?.trim() ?? '';
        if (v.isEmpty || v.length > max) {
          return 'Completa este dato';
        }
        if (telefono &&
            !RegExp(r'^\+?[0-9]{7,15}$')
                .hasMatch(v.replaceAll(RegExp(r'[\s()-]'), ''))) {
          return 'Celular no valido';
        }
        return null;
      },
    ),
  );

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_ocupado && _confirmacionPendiente == null,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Combo de domicilios'),
          backgroundColor: Colors.black,
          foregroundColor: Colors.white,
        ),
        body: !_sesion
            ? const Center(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: Text(
                    'Inicia sesion con una cuenta de cliente verificada en Studio 70 Demo.',
                  ),
                ),
              )
            : SafeArea(
                child: Form(
                  key: _form,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      const Text(
                        'Una recogida, varias entregas',
                        style: TextStyle(
                          fontSize: 23,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const Text(
                        'Tarifa especial desde 2 domicilios. Recogida en Medellin.',
                      ),
                      const SizedBox(height: 16),
                      AbsorbPointer(
                        absorbing: !_editable,
                        child: BuscadorDirecciones(
                          titulo: 'Direccion de recogida',
                          ejemplo: 'Origen comun en Medellin',
                          icono: Icons.my_location,
                          onSeleccionada: (u) => _cambiar(() {
                            _origen = u;
                          }),
                        ),
                      ),
                      _campo('Nombre del remitente', _remitente, 100),
                      _campo(
                        'Celular del remitente',
                        _celular,
                        30,
                        telefono: true,
                      ),
                      for (var i = 0; i < _entregas.length; i++)
                        _tarjetaEntrega(_entregas[i], i),
                      OutlinedButton.icon(
                        onPressed: _editable && _entregas.length < 10
                            ? () => _cambiar(() {
                                _entregas.add(_Entrega());
                              })
                            : null,
                        icon: const Icon(Icons.add),
                        label: const Text('Agregar domicilio'),
                      ),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed:
                            _editable &&
                                _origen != null &&
                                _entregas.every((e) => e.destino != null)
                            ? _cotizar
                            : null,
                        child: const Text('Calcular tarifa del combo'),
                      ),
                      if (_cotizacion case final c?) ...[
                        const Divider(),
                        for (final e in c.entregas)
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            title: Text(
                              'Entrega ${e["orden"]} · ${e["zona"].toString().replaceAll("_", " ")}',
                            ),
                            subtitle: Text(
                              (e['destino'] as Map)['direccion'] as String,
                            ),
                            trailing: Text(pesosCombo(e['precio'] as int)),
                          ),
                        Text(
                          'Total: ${pesosCombo(c.total)} COP',
                          style: const TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 24,
                          ),
                        ),
                        const SizedBox(height: 12),
                        const Text('Metodo de pago'),
                        Wrap(
                          spacing: 8,
                          children: [
                            for (final m in ['efectivo', 'billetera'])
                              ChoiceChip(
                                label: Text(
                                  m == 'efectivo' ? 'Efectivo' : 'Billetera',
                                ),
                                selected: _metodo == m,
                                onSelected: _editable
                                    ? (_) => setState(() {
                                        _metodo = m;
                                      })
                                    : null,
                              ),
                          ],
                        ),
                        FilledButton(
                          onPressed: _ocupado || _confirmado
                              ? null
                              : _confirmar,
                          child: Text(
                            _confirmacionPendiente == null
                                ? 'Confirmar combo'
                                : 'Reintentar misma confirmacion',
                          ),
                        ),
                      ],
                      if (_confirmacionPendiente != null && !_ocupado)
                        TextButton(
                          onPressed: () => Navigator.of(context).pop(),
                          child: const Text(
                            'Volver al historial y comprobar el pedido',
                          ),
                        ),
                      if (_ocupado)
                        const Center(
                          child: Padding(
                            padding: EdgeInsets.all(12),
                            child: CircularProgressIndicator(),
                          ),
                        ),
                      if (_error.isNotEmpty)
                        Text(_error, style: const TextStyle(color: Colors.red)),
                    ],
                  ),
                ),
              ),
      ),
    );
  }

  Widget _tarjetaEntrega(_Entrega e, int i) => Card(
    key: ObjectKey(e),
    child: Padding(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Domicilio ${i + 1}',
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              if (_entregas.length > 2)
                IconButton(
                  tooltip: 'Quitar domicilio',
                  icon: const Icon(Icons.delete_outline),
                  onPressed: _editable
                      ? () {
                          _cambiar(() {
                            _entregas.remove(e);
                          });
                          WidgetsBinding.instance.addPostFrameCallback((_) {
                            e.dispose();
                          });
                        }
                      : null,
                ),
            ],
          ),
          AbsorbPointer(
            absorbing: !_editable,
            child: BuscadorDirecciones(
              titulo: 'Direccion de entrega',
              ejemplo: 'Selecciona el destino',
              icono: Icons.location_on,
              onSeleccionada: (u) => _cambiar(() {
                e.destino = u;
              }),
            ),
          ),
          _campo('Nombre del destinatario', e.nombre, 100),
          _campo('Celular', e.telefono, 30, telefono: true),
          _campo('Persona autorizada para recibir', e.receptor, 100),
          _campo('Descripcion del paquete', e.descripcion, 500, lineas: 2),
        ],
      ),
    ),
  );
}
