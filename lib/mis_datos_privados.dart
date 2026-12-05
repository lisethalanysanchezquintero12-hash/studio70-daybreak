import 'dart:async';

import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:cloud_firestore/cloud_firestore.dart';

import 'firebase_conexiones.dart';
import 'servicio_datos_privados.dart';

class MisDatosPrivados extends StatefulWidget {
  const MisDatosPrivados({super.key, required this.uid});

  final String uid;

  @override
  State<MisDatosPrivados> createState() => _MisDatosPrivadosState();
}

class _MisDatosPrivadosState extends State<MisDatosPrivados> {
  Map<String, dynamic>? _datos;

  bool _cargando = true;
  bool _autorizado = false;
  bool _consultaIniciada = false;
  bool _accesoRevocado = false;

  String? _error;

  int _generacion = 0;

  StreamSubscription<dynamic>? _sesion;
  StreamSubscription<DocumentSnapshot<Map<String, dynamic>>>? _perfil;

  bool get _sesionValida {
    final usuario = FirebaseConexiones.auth.currentUser;

    return const bool.fromEnvironment('USE_EMULATORS') &&
        FirebaseConexiones.app.options.projectId ==
            'demo-studio70-restauracion' &&
        usuario != null &&
        !usuario.isAnonymous &&
        usuario.uid == widget.uid;
  }

  @override
  void initState() {
    super.initState();

    if (!_sesionValida) {
      _cargando = false;
      _accesoRevocado = true;
      _error = 'Acceso no autorizado.';
      return;
    }

    _sesion = FirebaseConexiones.auth.authStateChanges().listen(
      (_) {
        if (!_sesionValida) {
          _revocarAcceso();
        }
      },
      onError: (Object _) {
        _revocarAcceso();
      },
    );

    _perfil = FirebaseConexiones.firestore
        .collection('mensajeros')
        .doc(widget.uid)
        .snapshots(includeMetadataChanges: true)
        .listen(
          (snapshot) {
            if (!mounted || _accesoRevocado) return;

            if (!_sesionValida) {
              _revocarAcceso();
              return;
            }

            final perfil = snapshot.data();

            if (snapshot.metadata.isFromCache) {
              _generacion++;

              setState(() {
                _datos?.clear();
                _datos = null;
                _autorizado = false;
                _consultaIniciada = false;
                _cargando = true;
              });

              return;
            }

            if (!snapshot.exists ||
                perfil == null ||
                perfil['rol'] != 'mensajero' ||
                perfil['activo'] != true) {
              _revocarAcceso();
              return;
            }

            if (!_consultaIniciada) {
              _consultaIniciada = true;
              _autorizado = true;
              unawaited(_consultar());
            }
          },
          onError: (Object _) {
            _revocarAcceso();
          },
        );
  }

  void _revocarAcceso() {
    if (!mounted) return;

    _generacion++;

    setState(() {
      _datos?.clear();
      _datos = null;
      _autorizado = false;
      _accesoRevocado = true;
      _cargando = false;
      _error = 'Acceso no autorizado o cuenta no habilitada.';
    });
  }

  Future<void> _consultar() async {
    if (!mounted || !_sesionValida || !_autorizado || _accesoRevocado) {
      return;
    }

    final generacion = ++_generacion;

    setState(() {
      _datos?.clear();
      _datos = null;
      _error = null;
      _cargando = true;
    });

    try {
      final resultado = await ServicioDatosPrivados.consultar();

      if (!mounted ||
          !_sesionValida ||
          !_autorizado ||
          _accesoRevocado ||
          generacion != _generacion) {
        resultado?.clear();
        return;
      }

      setState(() {
        _datos = resultado;
        _cargando = false;
      });
    } on FirebaseFunctionsException catch (e) {
      if (!mounted || generacion != _generacion) return;

      if (!_sesionValida ||
          e.code == 'permission-denied' ||
          e.code == 'unauthenticated' ||
          e.code == 'not-found') {
        _revocarAcceso();
        return;
      }

      setState(() {
        _cargando = false;

        _error = e.code == 'resource-exhausted'
            ? 'Limite de consultas alcanzado. Intenta mas tarde.'
            : 'No fue posible consultar tu informacion.';
      });
    } catch (_) {
      if (!mounted || generacion != _generacion) return;

      setState(() {
        _cargando = false;
        _error = 'No fue posible consultar tu informacion.';
      });
    }
  }

  Widget _campo(String titulo, String valor, IconData icono) {
    return ListTile(
      leading: Icon(icono),
      title: Text(titulo),
      subtitle: Text(
        valor,
        style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
      ),
    );
  }

  Widget _contenido() {
    if (!_sesionValida || _accesoRevocado) {
      return const Text('Acceso no autorizado.');
    }

    if (_cargando) {
      return const Padding(
        padding: EdgeInsets.all(24),
        child: Center(child: CircularProgressIndicator()),
      );
    }

    if (_error != null) {
      return Text(_error!);
    }

    if (!_autorizado) {
      return const Text('Acceso no autorizado.');
    }

    final datos = _datos;

    if (datos == null) {
      return const Text(
        'Todavia no tienes informacion registrada. '
        'Comunicate con el administrador.',
      );
    }

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Identificacion personal',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        _campo(
          'Numero de cedula',
          datos['numeroCedula'].toString(),
          Icons.badge_outlined,
        ),
        const Divider(),
        const Text(
          'Mi motocicleta',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        _campo('Placa', datos['placa'].toString(), Icons.pin_outlined),
        _campo('Marca', datos['marca'].toString(), Icons.two_wheeler),
        _campo(
          'Referencia',
          datos['referencia'].toString(),
          Icons.description_outlined,
        ),
        _campo('Modelo', datos['modelo'].toString(), Icons.calendar_today),
        _campo('Cilindraje', '${datos['cilindraje']} cc', Icons.speed),
        const Divider(),
        const Row(
          children: [
            Icon(Icons.lock_outline, size: 18),
            SizedBox(width: 8),
            Expanded(child: Text('Informacion privada. Solo lectura.')),
          ],
        ),
        const SizedBox(height: 12),
        const Text(
          'Para actualizar tus datos, comunicate '
          'con el administrador.',
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Mis datos personales y vehiculares'),
      content: SizedBox(
        width: 420,
        child: SingleChildScrollView(child: _contenido()),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cerrar'),
        ),
      ],
    );
  }

  @override
  void dispose() {
    _generacion++;

    _sesion?.cancel();
    _perfil?.cancel();

    _datos?.clear();
    _datos = null;

    super.dispose();
  }
}
