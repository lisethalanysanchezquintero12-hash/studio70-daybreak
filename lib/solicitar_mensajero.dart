import 'firebase_conexiones.dart';

import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'buscador_direcciones.dart';
import 'google_places_service.dart';
import 'mapa_recorrido.dart';

class SolicitarMensajero extends StatefulWidget {
  const SolicitarMensajero({super.key});

  @override
  State<SolicitarMensajero> createState() => _SolicitarMensajeroState();
}

class _SolicitarMensajeroState extends State<SolicitarMensajero> {
  final _formKey = GlobalKey<FormState>();

  final _nombreController = TextEditingController();
  final _telefonoController = TextEditingController();
  final _descripcionController = TextEditingController();

  UbicacionSeleccionada? _recogida;
  UbicacionSeleccionada? _entrega;

  Map<String, dynamic>? _cotizacion;

  bool _cotizando = false;
  bool _confirmando = false;
  bool _confirmado = false;

  String _error = '';

  int _versionDirecciones = 0;

  @override
  void dispose() {
    _nombreController.dispose();
    _telefonoController.dispose();
    _descripcionController.dispose();
    super.dispose();
  }

  String _formatoPesos(num valor) {
    final texto = valor.round().toString();

    return '\$${texto.replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (coincidencia) => '.')}';
  }

  void _cambiarRecogida(UbicacionSeleccionada? ubicacion) {
    if (_confirmando || _confirmado) return;

    setState(() {
      _recogida = ubicacion;
      _cotizacion = null;
      _error = '';
      _versionDirecciones++;
    });

    _cotizarAutomaticamente();
  }

  void _cambiarEntrega(UbicacionSeleccionada? ubicacion) {
    if (_confirmando || _confirmado) return;

    setState(() {
      _entrega = ubicacion;
      _cotizacion = null;
      _error = '';
      _versionDirecciones++;
    });

    _cotizarAutomaticamente();
  }

  Future<void> _cotizarAutomaticamente() async {
    if (_recogida == null || _entrega == null) {
      return;
    }

    if (_cotizando || _confirmando || _confirmado) return;

    await _cotizarServicio();
  }

  Future<void> _cotizarServicio() async {
    final origen = _recogida;
    final destino = _entrega;

    if (origen == null || destino == null) {
      return;
    }

    if (_cotizando || _confirmando || _confirmado) return;

    final version = _versionDirecciones;

    setState(() {
      _cotizando = true;
      _cotizacion = null;
      _error = '';
    });

    try {
      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'cotizarServicio',
      );

      final respuesta = await funcion.call({
        'origen': {
          'latitud': origen.latitud,
          'longitud': origen.longitud,
          'direccion': origen.direccion,
          'municipio': origen.municipio,
          'barrio': origen.barrio,
          'departamento': origen.departamento,
          'placeId': origen.placeId,
        },
        'destino': {
          'latitud': destino.latitud,
          'longitud': destino.longitud,
          'direccion': destino.direccion,
          'municipio': destino.municipio,
          'barrio': destino.barrio,
          'departamento': destino.departamento,
          'placeId': destino.placeId,
        },
      });

      if (!mounted || version != _versionDirecciones) {
        return;
      }

      final datos = Map<String, dynamic>.from(respuesta.data as Map);

      if (datos['exitoso'] != true) {
        throw Exception('Cotización no disponible');
      }

      setState(() {
        _cotizacion = datos;
      });
    } on FirebaseFunctionsException catch (e) {
      if (!mounted || version != _versionDirecciones) {
        return;
      }

      setState(() {
        _error = e.message ?? 'No fue posible calcular el servicio.';
      });
    } catch (e) {
      if (!mounted || version != _versionDirecciones) {
        return;
      }

      debugPrint('Error cotizando: $e');

      setState(() {
        _error = 'No fue posible calcular el servicio.';
      });
    } finally {
      if (mounted) {
        setState(() {
          _cotizando = false;
        });

        if (version != _versionDirecciones &&
            _recogida != null &&
            _entrega != null) {
          _cotizarAutomaticamente();
        }
      }
    }
  }

  Widget campo(
    String titulo,
    String ejemplo,
    IconData icono, {
    required TextEditingController controller,
    TextInputType teclado = TextInputType.text,
    int lineas = 1,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: TextFormField(
        controller: controller,
        enabled: !_confirmando && !_confirmado,
        keyboardType: teclado,
        maxLines: lineas,
        decoration: InputDecoration(
          labelText: titulo,
          hintText: ejemplo,
          prefixIcon: Icon(icono),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
        ),
        validator: (valor) {
          if (valor == null || valor.trim().isEmpty) {
            return 'Completa este campo';
          }

          return null;
        },
      ),
    );
  }

  String _formatoDuracion(dynamic valor) {
    final texto = valor.toString();

    final segundos = double.tryParse(texto.replaceAll('s', ''));

    if (segundos == null) {
      return texto;
    }

    final minutos = (segundos / 60).ceil();

    return '$minutos min';
  }

  Widget _mostrarCotizacion() {
    final datos = _cotizacion;

    if (datos == null) {
      return const SizedBox.shrink();
    }

    final distancia = (datos['distanciaKm'] as num).toStringAsFixed(2);

    final precio = datos['precioTotal'] as num;

    final duracion = _formatoDuracion(datos['duracion']);

    return Container(
      margin: const EdgeInsets.only(bottom: 24),
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF8E1),
        border: Border.all(color: Colors.amber),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        children: [
          const Icon(Icons.delivery_dining, size: 45, color: Colors.black),
          const SizedBox(height: 10),
          const Text(
            'Valor del servicio',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500),
          ),
          const SizedBox(height: 6),
          Text(
            _formatoPesos(precio),
            style: const TextStyle(
              fontSize: 34,
              fontWeight: FontWeight.bold,
              color: Colors.black,
            ),
          ),
          const SizedBox(height: 4),
          const Text('Pesos colombianos'),
          const Divider(height: 30),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceEvenly,
            children: [
              Column(
                children: [
                  const Icon(Icons.route),
                  const SizedBox(height: 6),
                  Text(
                    '$distancia km',
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 17,
                    ),
                  ),
                  const Text('Distancia'),
                ],
              ),
              Column(
                children: [
                  const Icon(Icons.schedule),
                  const SizedBox(height: 6),
                  Text(
                    duracion,
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 17,
                    ),
                  ),
                  const Text('Tiempo de recorrido'),
                ],
              ),
            ],
          ),
        ],
      ),
    );
  }

  // STUDIO70_SELECTOR_PAGO_ANDROID_V1

  static const bool _pagosEntornoLocal = bool.fromEnvironment(
    'USE_EMULATORS',
    defaultValue: false,
  );

  String? _cotizacionPagoPendiente;
  String? _uidPagoPendiente;
  String? _metodoPagoPendiente;

  Future<String?> _seleccionarMetodoPago(String cotizacionId) async {
    if (!_pagosEntornoLocal) return 'efectivo';

    final usuario = FirebaseConexiones.auth.currentUser;
    final uid = usuario?.uid;

    if (uid == null || uid.isEmpty) {
      throw StateError('Sesion no disponible.');
    }

    if (_cotizacionPagoPendiente == cotizacionId) {
      if (_uidPagoPendiente != uid) {
        throw StateError('La sesion del pago ha cambiado.');
      }

      return _metodoPagoPendiente;
    }

    final precio = _cotizacion?['precioTotal'];

    if (precio is! num ||
        !precio.isFinite ||
        precio <= 0 ||
        precio != precio.roundToDouble()) {
      throw StateError('Precio de cotizacion inconsistente.');
    }

    int? saldoDisponible;
    int? saldoPromocional;
    int? saldoRecargas;

    if (usuario != null && !usuario.isAnonymous) {
      try {
        await usuario.reload();

        final actual = FirebaseConexiones.auth.currentUser;

        if (actual?.uid == uid && actual?.emailVerified == true) {
          await actual!.getIdToken(true);

          final respuesta = await FirebaseConexiones.funciones
              .httpsCallable('consultarBilleteraCliente')
              .call(<String, dynamic>{});

          final datos = Map<String, dynamic>.from(respuesta.data as Map);

          final billetera = datos['billetera'];

          if (datos['exitoso'] == true &&
              datos['existe'] == true &&
              billetera is Map) {
            final disponible = billetera['saldoDisponible'];
            final promocional = billetera['saldoPromocional'];
            final recargas = billetera['saldoRecargas'];

            if (disponible is int &&
                promocional is int &&
                recargas is int &&
                disponible >= 0 &&
                promocional >= 0 &&
                recargas >= 0 &&
                disponible == promocional + recargas) {
              saldoDisponible = disponible;
              saldoPromocional = promocional;
              saldoRecargas = recargas;
            }
          }
        }
      } catch (_) {
        saldoDisponible = null;
        saldoPromocional = null;
        saldoRecargas = null;
      }
    }

    if (!mounted) return null;

    if (FirebaseConexiones.auth.currentUser?.uid != uid ||
        _cotizacion?['cotizacionId'] != cotizacionId) {
      throw StateError('La cotizacion o la sesion ha cambiado.');
    }

    final puedePagar = saldoDisponible != null && saldoDisponible >= precio;

    final metodo = await showDialog<String>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Metodo de pago'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Valor del servicio'),
              Text(
                _formatoPesos(precio),
                style: const TextStyle(
                  fontSize: 28,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const Divider(),
              ElevatedButton.icon(
                onPressed: () => Navigator.of(dialogContext).pop('efectivo'),
                icon: const Icon(Icons.payments_outlined),
                label: const Text('PAGAR EN EFECTIVO'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: Colors.amber,
                  foregroundColor: Colors.black,
                ),
              ),
              const SizedBox(height: 12),
              const Text(
                'Mi billetera',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
              if (saldoDisponible != null) ...[
                Text('Disponible: ${_formatoPesos(saldoDisponible)}'),
                Text('Bono: ${_formatoPesos(saldoPromocional!)}'),
                Text('Recargas: ${_formatoPesos(saldoRecargas!)}'),
              ] else
                const Text('Billetera no disponible. Verifica tu cuenta.'),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: puedePagar
                    ? () => Navigator.of(dialogContext).pop('billetera')
                    : null,
                icon: const Icon(Icons.account_balance_wallet),
                label: const Text('PAGAR CON BILLETERA'),
              ),
              if (saldoDisponible != null && !puedePagar)
                const Text('Saldo insuficiente.'),
              const SizedBox(height: 8),
              const Text(
                'El servidor verifica el saldo y las condiciones '
                'del bono antes de confirmar el servicio.',
                style: TextStyle(fontSize: 12),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Cancelar'),
          ),
        ],
      ),
    );

    if (!mounted || metodo == null) return null;

    if (FirebaseConexiones.auth.currentUser?.uid != uid ||
        _cotizacion?['cotizacionId'] != cotizacionId) {
      throw StateError('La cotizacion o la sesion ha cambiado.');
    }

    if (metodo != 'efectivo' && metodo != 'billetera') {
      throw StateError('Metodo de pago incorrecto.');
    }

    _cotizacionPagoPendiente = cotizacionId;
    _uidPagoPendiente = uid;
    _metodoPagoPendiente = metodo;

    return metodo;
  }

  // CONFIRMACION REAL DEL SERVICIO

  Future<void> _confirmarServicio() async {
    if (_confirmando || _confirmado || _cotizando) {
      return;
    }

    if (!_formKey.currentState!.validate()) {
      return;
    }

    final origen = _recogida;
    final destino = _entrega;
    final id = _cotizacion?['cotizacionId'];

    if (origen == null || destino == null || id is! String || id.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Debes cotizar nuevamente.')),
      );

      return;
    }

    FocusScope.of(context).unfocus();

    setState(() {
      _confirmando = true;
    });

    try {
      final metodoPago = await _seleccionarMetodoPago(id);

      if (!mounted || metodoPago == null) return;

      if (_cotizacion?['cotizacionId'] != id) {
        throw StateError('Debes cotizar nuevamente.');
      }

      if (_pagosEntornoLocal &&
          FirebaseConexiones.auth.currentUser?.uid != _uidPagoPendiente) {
        throw StateError('La sesion del pago ha cambiado.');
      }

      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'confirmarServicio',
      );

      final respuesta = await funcion.call({
        'cotizacionId': id,
        if (_pagosEntornoLocal) 'metodoPago': metodoPago,
        'nombre': _nombreController.text.trim(),
        'telefono': _telefonoController.text.trim(),
        'descripcion': _descripcionController.text.trim(),
        'direccionRecogida': origen.direccion,
        'direccionEntrega': destino.direccion,
        'municipioRecogida': origen.municipio,
        'barrioRecogida': origen.barrio,
        'departamentoRecogida': origen.departamento,
        'municipioEntrega': destino.municipio,
        'barrioEntrega': destino.barrio,
        'departamentoEntrega': destino.departamento,
      });

      if (!mounted) return;

      final datos = Map<String, dynamic>.from(respuesta.data as Map);

      final codigo = datos['codigoRastreo'];

      if (datos['exitoso'] != true || codigo is! String || codigo.isEmpty) {
        throw StateError('Respuesta de confirmación incompleta');
      }

      setState(() {
        _confirmado = true;
      });

      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (dialogContext) => AlertDialog(
          title: const Column(
            children: [
              Icon(Icons.check_circle, color: Colors.green, size: 65),
              SizedBox(height: 12),
              Text('¡Servicio confirmado!', textAlign: TextAlign.center),
            ],
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'Tu solicitud fue registrada correctamente.',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 20),
              const Text(
                'Código de seguimiento',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.grey.shade100,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: SelectableText(
                  codigo,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 17,
                  ),
                ),
              ),
              const SizedBox(height: 15),
              const Text(
                'Estado: pendiente de asignación',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 10),
              const Text(
                'Guarda este código para consultar tu envío.',
                textAlign: TextAlign.center,
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () {
                Navigator.of(dialogContext).pop();
              },
              child: const Text('Aceptar'),
            ),
          ],
        ),
      );

      if (!mounted) return;

      Navigator.of(context).pop();
    } on FirebaseFunctionsException catch (e) {
      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message ?? 'No se pudo confirmar.')),
      );

      if (e.code == 'failed-precondition') {
        setState(() {
          _cotizacion = null;
          _error = 'Cotiza nuevamente para continuar.';
        });
      }
    } catch (e) {
      if (!mounted) return;

      debugPrint('Error confirmando servicio: $e');

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'No se pudo verificar la confirmación. '
            'Intenta nuevamente sin cambiar los datos.',
          ),
        ),
      );
    } finally {
      if (mounted) {
        setState(() {
          _confirmando = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_confirmando || _confirmado,
      child: Scaffold(
        backgroundColor: Colors.white,
        appBar: AppBar(
          backgroundColor: Colors.black,
          foregroundColor: Colors.white,
          title: const Text('Solicitar mensajero'),
        ),
        body: AbsorbPointer(
          absorbing: _confirmando || _confirmado,
          child: SafeArea(
            top: false,
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(24),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 500),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Icon(
                          Icons.delivery_dining,
                          size: 80,
                          color: Colors.amber,
                        ),
                        const SizedBox(height: 15),
                        const Text(
                          '¿Qué vamos a enviar?',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 26,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          'Selecciona las direcciones y '
                          'conoce el precio de tu envío.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: Colors.black54, fontSize: 15),
                        ),
                        const SizedBox(height: 30),

                        BuscadorDirecciones(
                          titulo: 'Dirección de recogida',
                          ejemplo: 'Escribe la dirección de origen',
                          icono: Icons.my_location,
                          onSeleccionada: _cambiarRecogida,
                        ),

                        BuscadorDirecciones(
                          titulo: 'Dirección de entrega',
                          ejemplo: 'Escribe la dirección de destino',
                          icono: Icons.location_on,
                          onSeleccionada: _cambiarEntrega,
                        ),

                        if (_cotizando)
                          const Padding(
                            padding: EdgeInsets.all(20),
                            child: Column(
                              children: [
                                CircularProgressIndicator(color: Colors.amber),
                                SizedBox(height: 12),
                                Text('Calculando el valor del envío...'),
                              ],
                            ),
                          ),

                        if (_error.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 20),
                            child: Column(
                              children: [
                                Text(
                                  _error,
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(color: Colors.red),
                                ),
                                TextButton(
                                  onPressed: _cotizando
                                      ? null
                                      : _cotizarServicio,
                                  child: const Text('Intentar nuevamente'),
                                ),
                              ],
                            ),
                          ),

                        if (_cotizacion != null &&
                            _recogida != null &&
                            _entrega != null)
                          MapaRecorrido(
                            origen: _recogida!,
                            destino: _entrega!,
                            polyline: _cotizacion!['polyline'] as String? ?? '',
                          ),

                        _mostrarCotizacion(),

                        campo(
                          'Nombre del destinatario',
                          'Nombre completo',
                          Icons.person,
                          controller: _nombreController,
                        ),

                        campo(
                          'Teléfono de contacto',
                          'Número de celular',
                          Icons.phone,
                          controller: _telefonoController,
                          teclado: TextInputType.phone,
                        ),

                        campo(
                          'Descripción del paquete',
                          '¿Qué necesitas enviar?',
                          Icons.inventory_2,
                          controller: _descripcionController,
                          lineas: 3,
                        ),

                        const SizedBox(height: 10),

                        ElevatedButton(
                          onPressed:
                              _cotizacion != null &&
                                  !_cotizando &&
                                  !_confirmando &&
                                  !_confirmado
                              ? _confirmarServicio
                              : null,
                          style: ElevatedButton.styleFrom(
                            backgroundColor: Colors.amber,
                            foregroundColor: Colors.black,
                            padding: const EdgeInsets.symmetric(vertical: 18),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                          ),
                          child: _confirmando
                              ? const Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    SizedBox(
                                      width: 22,
                                      height: 22,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 3,
                                        color: Colors.black,
                                      ),
                                    ),
                                    SizedBox(width: 12),
                                    Text('Confirmando servicio...'),
                                  ],
                                )
                              : Text(
                                  _confirmado
                                      ? 'Servicio confirmado'
                                      : 'Confirmar servicio',
                                  style: const TextStyle(
                                    fontSize: 18,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
