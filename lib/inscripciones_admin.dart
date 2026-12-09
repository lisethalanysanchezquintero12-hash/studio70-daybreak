import 'dart:async';

import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';

import 'firebase_conexiones.dart';
import 'documentacion_admin.dart';

class InscripcionesAdmin extends StatefulWidget {
  const InscripcionesAdmin({super.key});

  @override
  State<InscripcionesAdmin> createState() => _InscripcionesAdminState();
}

class _InscripcionesAdminState extends State<InscripcionesAdmin> {
  static const _adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

  StreamSubscription<User?>? _escucha;

  bool _revocado = false;
  bool _ocupado = false;
  bool _cargado = false;

  String? _error;
  String? _mensaje;

  List<Map<String, dynamic>> _inscripciones = [];

  bool get _autorizado =>
      mounted &&
      !_revocado &&
      FirebaseConexiones.auth.currentUser?.uid == _adminUid;

  @override
  void initState() {
    super.initState();

    _escucha = FirebaseConexiones.auth.authStateChanges().listen((usuario) {
      if (!mounted) return;

      if (usuario?.uid != _adminUid) {
        setState(() {
          _revocado = true;
          _inscripciones = [];
          _error = null;
          _mensaje = null;
        });
      }
    });

    _actualizar();
  }

  @override
  void dispose() {
    _revocado = true;
    _inscripciones.clear();

    final escucha = _escucha;

    if (escucha != null) {
      unawaited(escucha.cancel());
    }

    super.dispose();
  }

  Future<void> _consultar() async {
    if (!_autorizado) return;

    final respuesta = await FirebaseConexiones.funciones
        .httpsCallable('consultarInscripcionesMensajeros')
        .call();

    if (!_autorizado) return;

    final datos = respuesta.data;

    if (datos is! Map ||
        datos['exitoso'] != true ||
        datos['inscripciones'] is! List) {
      throw StateError('Respuesta administrativa incorrecta.');
    }

    final lista = (datos['inscripciones'] as List)
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();

    setState(() {
      _inscripciones = lista;
      _cargado = true;
    });
  }

  Future<void> _actualizar() async {
    if (!_autorizado || _ocupado) return;

    setState(() {
      _ocupado = true;
      _error = null;
    });

    try {
      await _consultar();
    } catch (_) {
      if (!_autorizado) return;

      setState(() {
        _error = 'No fue posible consultar las inscripciones.';
      });
    } finally {
      if (mounted) {
        setState(() => _ocupado = false);
      }
    }
  }

  Future<void> _procesar(
    Map<String, dynamic> inscripcion, {
    required bool aprobar,
  }) async {
    if (!_autorizado || _ocupado) return;

    final id = inscripcion['id'];

    if (id is! String || !RegExp(r'^[a-f0-9]{64}$').hasMatch(id)) {
      return;
    }

    setState(() {
      _ocupado = true;
      _error = null;
      _mensaje = null;
    });

    String? password;

    try {
      if (aprobar) {
        password = await showDialog<String>(
          context: context,
          barrierDismissible: false,
          builder: (_) => _DialogoClave(
            nombre: inscripcion['nombre']?.toString() ?? '',
            correo: inscripcion['correo']?.toString() ?? '',
          ),
        );

        if (!_autorizado || password == null) return;
      } else {
        final confirmar = await showDialog<bool>(
          context: context,
          builder: (dialogContext) => AlertDialog(
            title: const Text('Rechazar inscripcion'),
            content: const Text(
              'La solicitud quedara rechazada y no se creara '
              'una cuenta para este aspirante.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(dialogContext).pop(false),
                child: const Text('Cancelar'),
              ),
              FilledButton(
                onPressed: () => Navigator.of(dialogContext).pop(true),
                child: const Text('Rechazar'),
              ),
            ],
          ),
        );

        if (!_autorizado || confirmar != true) return;
      }

      final respuesta = await FirebaseConexiones.funciones
          .httpsCallable(
            aprobar
                ? 'aprobarInscripcionMensajero'
                : 'rechazarInscripcionMensajero',
          )
          .call({'inscripcionId': id, if (aprobar) 'password': password});

      password = null;

      if (!_autorizado) return;

      final datos = respuesta.data;

      if (datos is! Map || datos['exitoso'] != true) {
        throw StateError('Respuesta incorrecta.');
      }

      setState(() {
        _mensaje = aprobar
            ? 'Cuenta autorizada. Si ya existia, conserva su clave '
                  'original. Confirma los datos de acceso antes de '
                  'entregarlos al aspirante. Debe verificar su correo '
                  'y completar sus documentos.'
            : 'Inscripcion rechazada correctamente.';
      });

      await _consultar();
    } on FirebaseFunctionsException catch (e) {
      if (!_autorizado) return;

      setState(() {
        _error = switch (e.code) {
          'already-exists' =>
            'El correo pertenece a otra cuenta. Requiere revision.',
          'permission-denied' => 'Operacion administrativa no autorizada.',
          'invalid-argument' => 'Revisa los datos y la seguridad de la clave.',
          'failed-precondition' =>
            'La solicitud no puede procesarse en su estado actual.',
          _ =>
            'No fue posible confirmar la operacion. '
                'Actualiza la lista antes de continuar.',
        };
      });
    } catch (_) {
      if (!_autorizado) return;

      setState(() {
        _error =
            'No fue posible confirmar la operacion. '
            'Actualiza la lista antes de continuar.';
      });
    } finally {
      password = null;

      if (mounted) {
        setState(() => _ocupado = false);
      }
    }
  }

  String _estado(String estado) {
    return switch (estado) {
      'pendiente' => 'Pendiente de revision',
      'aprobada' => 'Cuenta autorizada',
      'rechazada' => 'Rechazada',
      'creando_cuenta' => 'Creacion interrumpida: revisar',
      'habilitando_cuenta' => 'Habilitacion interrumpida: revisar',
      _ => 'Estado desconocido',
    };
  }

  String? _uidAspirante(Map<String, dynamic> datos) {
    final id = datos['id'];
    final uid = datos['aspiranteUid'];

    if (id is! String ||
        !RegExp(r'^[a-f0-9]{64}$').hasMatch(id) ||
        uid is! String ||
        uid != 'asp_$id' ||
        datos['estado'] != 'aprobada') {
      return null;
    }

    return uid;
  }

  Future<void> _abrirDocumentos(Map<String, dynamic> datos) async {
    final uid = _uidAspirante(datos);

    if (!_autorizado || _ocupado || uid == null) return;

    setState(() => _ocupado = true);

    try {
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => DocumentacionAdmin(
            mensajeroId: uid,
            nombre: datos['nombre']?.toString() ?? 'Aspirante',
          ),
        ),
      );

      if (!_autorizado) return;

      await _consultar();
    } catch (_) {
      if (!_autorizado) return;

      setState(() {
        _error = 'No fue posible abrir la documentacion.';
      });
    } finally {
      if (mounted) {
        setState(() => _ocupado = false);
      }
    }
  }

  Future<void> _habilitarMensajero(Map<String, dynamic> datos) async {
    final uid = _uidAspirante(datos);

    if (!_autorizado ||
        _ocupado ||
        uid == null ||
        datos['aprobacionOperativa'] == true) {
      return;
    }

    setState(() {
      _ocupado = true;
      _error = null;
      _mensaje = null;
    });

    try {
      final confirmar = await showDialog<bool>(
        context: context,
        barrierDismissible: false,
        builder: (dialogo) => AlertDialog(
          title: const Text('Habilitar mensajero'),
          content: Text(
            'Confirma la segunda aprobacion de '
            '${datos['nombre'] ?? 'este aspirante'}. '
            'Los siete documentos deben estar aprobados '
            'y vigentes.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogo, false),
              child: const Text('Cancelar'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogo, true),
              child: const Text('Habilitar'),
            ),
          ],
        ),
      );

      if (!_autorizado || confirmar != true) return;

      final respuesta = await FirebaseConexiones.funciones
          .httpsCallable('aprobarAspiranteMensajero')
          .call({'mensajeroId': uid});

      if (!_autorizado) return;

      final resultado = respuesta.data;

      if (resultado is! Map ||
          resultado['exitoso'] != true ||
          resultado['mensajeroId'] != uid) {
        throw StateError('Respuesta operativa incorrecta.');
      }

      setState(() {
        _mensaje = 'Mensajero habilitado correctamente.';
      });

      await _consultar();
    } on FirebaseFunctionsException catch (e) {
      if (!_autorizado) return;

      setState(() {
        _error = switch (e.code) {
          'failed-precondition' =>
            e.message ?? 'Revisa los documentos y su vigencia.',
          'permission-denied' => 'Operacion administrativa no autorizada.',
          'already-exists' =>
            'Existe un perfil incompatible. Requiere revision.',
          _ =>
            'No fue posible confirmar la habilitacion. '
                'Actualiza la lista antes de reintentar.',
        };
      });
    } catch (_) {
      if (!_autorizado) return;

      setState(() {
        _error = 'No fue posible confirmar la habilitacion.';
      });
    } finally {
      if (mounted) {
        setState(() => _ocupado = false);
      }
    }
  }

  Widget _tarjeta(Map<String, dynamic> datos) {
    final estado = datos['estado']?.toString() ?? '';
    final pendiente = estado == 'pendiente';
    final recuperable =
        estado == 'creando_cuenta' || estado == 'habilitando_cuenta';

    return Card(
      margin: const EdgeInsets.only(bottom: 16),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              datos['nombre']?.toString() ?? 'Sin nombre',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 8),
            Chip(
              label: Text(
                datos['aprobacionOperativa'] == true
                    ? 'Mensajero habilitado'
                    : _estado(estado),
              ),
            ),
            if (_uidAspirante(datos) != null) ...[
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: _ocupado || !_autorizado
                        ? null
                        : () => _abrirDocumentos(datos),
                    icon: const Icon(Icons.folder_open),
                    label: const Text('Revisar documentos'),
                  ),
                  if (datos['aprobacionOperativa'] != true)
                    FilledButton.icon(
                      onPressed: _ocupado || !_autorizado
                          ? null
                          : () => _habilitarMensajero(datos),
                      icon: const Icon(Icons.verified_user),
                      label: const Text('Habilitar mensajero'),
                    ),
                ],
              ),
            ],
            const Divider(),
            SelectableText('WhatsApp: ${datos['telefono'] ?? ''}'),
            const SizedBox(height: 8),
            SelectableText('Correo: ${datos['correo'] ?? ''}'),
            const SizedBox(height: 8),
            Text('Municipio: ${datos['municipio'] ?? ''}'),
            const SizedBox(height: 8),
            Text('Vehiculo: ${datos['tipoVehiculo'] ?? ''}'),
            if ((datos['placa']?.toString() ?? '').isNotEmpty)
              Text('Placa: ${datos['placa']}'),
            if (pendiente) ...[
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: _ocupado
                    ? null
                    : () => _procesar(datos, aprobar: true),
                icon: const Icon(Icons.person_add_alt_1),
                label: const Text('ACEPTAR Y CREAR CUENTA'),
              ),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: _ocupado
                    ? null
                    : () => _procesar(datos, aprobar: false),
                icon: const Icon(Icons.close),
                label: const Text('RECHAZAR'),
              ),
            ],
            if (recuperable) ...[
              const SizedBox(height: 16),
              const Text(
                'La autorizacion anterior quedo interrumpida. '
                'Usa la misma clave inicial. Si la cuenta ya existe, '
                'su clave no sera modificada.',
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: _ocupado
                    ? null
                    : () => _procesar(datos, aprobar: true),
                icon: const Icon(Icons.refresh),
                label: const Text('RECUPERAR AUTORIZACION'),
              ),
            ],
            if (estado == 'aprobada')
              const Padding(
                padding: EdgeInsets.only(top: 12),
                child: Text(
                  'La autorizacion inicial no habilita '
                  'al mensajero para trabajar.',
                ),
              ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (!_autorizado) {
      return Scaffold(
        appBar: AppBar(title: const Text('Acceso restringido')),
        body: const Center(child: Text('Sesion administrativa no autorizada.')),
      );
    }

    final pendientes = _inscripciones
        .where((e) => e['estado'] == 'pendiente')
        .length;

    return PopScope(
      canPop: !_ocupado,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Nuevos aspirantes'),
          actions: [
            IconButton(
              onPressed: _ocupado ? null : _actualizar,
              icon: const Icon(Icons.refresh),
              tooltip: 'Actualizar inscripciones',
            ),
          ],
        ),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_ocupado) const LinearProgressIndicator(),
            const SizedBox(height: 12),
            Text(
              'Pendientes en la lista: $pendientes',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 8),
            const Text(
              'Revisa las solicitudes antes de crear las cuentas. '
              'La aprobacion documental se realiza posteriormente.',
            ),
            const SizedBox(height: 16),
            if (_mensaje != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: Text(
                  _mensaje!,
                  style: const TextStyle(color: Colors.green),
                ),
              ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: Text(
                  _error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            if (_cargado && _inscripciones.isEmpty)
              const Center(child: Text('No hay inscripciones registradas.')),
            for (final inscripcion in _inscripciones) _tarjeta(inscripcion),
          ],
        ),
      ),
    );
  }
}

class _DialogoClave extends StatefulWidget {
  const _DialogoClave({required this.nombre, required this.correo});

  final String nombre;
  final String correo;

  @override
  State<_DialogoClave> createState() => _DialogoClaveState();
}

class _DialogoClaveState extends State<_DialogoClave> {
  final _form = GlobalKey<FormState>();
  final _clave = TextEditingController();
  final _confirmacion = TextEditingController();

  StreamSubscription<User?>? _escucha;

  bool _ocultar = true;

  @override
  void initState() {
    super.initState();

    _escucha = FirebaseConexiones.auth.authStateChanges().listen((usuario) {
      if (!mounted) return;

      if (usuario?.uid != _InscripcionesAdminState._adminUid) {
        _clave.clear();
        _confirmacion.clear();

        if (ModalRoute.of(context)?.isCurrent == true) {
          Navigator.of(context).pop();
        }
      }
    });
  }

  @override
  void dispose() {
    final escucha = _escucha;

    if (escucha != null) {
      unawaited(escucha.cancel());
    }

    _clave.clear();
    _confirmacion.clear();

    _clave.dispose();
    _confirmacion.dispose();

    super.dispose();
  }

  String? _validar(String? valor) {
    final clave = valor ?? '';

    if (clave.length < 12 ||
        clave.length > 128 ||
        clave.trim() != clave ||
        !RegExp(r'[A-Z]').hasMatch(clave) ||
        !RegExp(r'[a-z]').hasMatch(clave) ||
        !RegExp(r'[0-9]').hasMatch(clave) ||
        !RegExp(r'[^A-Za-z0-9\s]').hasMatch(clave)) {
      return 'Usa 12 caracteres, mayuscula, minuscula, '
          'numero y simbolo.';
    }

    return null;
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Aceptar y crear cuenta'),
      content: SingleChildScrollView(
        child: Form(
          key: _form,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(widget.nombre),
              SelectableText(widget.correo),
              const SizedBox(height: 16),
              const Text(
                'Asigna una clave inicial unica. '
                'Si estas recuperando una autorizacion, usa la clave '
                'original. Una cuenta existente conserva su clave.',
              ),
              const SizedBox(height: 16),
              TextFormField(
                controller: _clave,
                obscureText: _ocultar,
                autocorrect: false,
                enableSuggestions: false,
                maxLength: 128,
                validator: _validar,
                decoration: InputDecoration(
                  labelText: 'Clave inicial',
                  border: const OutlineInputBorder(),
                  suffixIcon: IconButton(
                    onPressed: () {
                      setState(() => _ocultar = !_ocultar);
                    },
                    icon: Icon(
                      _ocultar ? Icons.visibility : Icons.visibility_off,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _confirmacion,
                obscureText: true,
                autocorrect: false,
                enableSuggestions: false,
                validator: (valor) {
                  if (valor != _clave.text) {
                    return 'Las claves no coinciden.';
                  }

                  return null;
                },
                decoration: const InputDecoration(
                  labelText: 'Confirmar clave',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancelar'),
        ),
        FilledButton(
          onPressed: () {
            if (FirebaseConexiones.auth.currentUser?.uid !=
                _InscripcionesAdminState._adminUid) {
              Navigator.of(context).pop();
              return;
            }

            if (_form.currentState?.validate() != true) return;

            Navigator.of(context).pop(_clave.text);
          },
          child: const Text('CREAR CUENTA'),
        ),
      ],
    );
  }
}
