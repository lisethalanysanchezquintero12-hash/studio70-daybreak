import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'firebase_conexiones.dart';
import 'documentacion_mensajero.dart';

class AccesoDocumentalAspirante extends StatefulWidget {
  const AccesoDocumentalAspirante({super.key, required this.uid});

  final String uid;

  static Future<Map<String, dynamic>> consultar(String uid) async {
    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous || usuario.uid != uid) {
      throw StateError('Sesion no autorizada.');
    }

    final respuesta = await FirebaseConexiones.funciones
        .httpsCallable('consultarAccesoAspirante')
        .call();

    if (FirebaseConexiones.auth.currentUser?.uid != uid) {
      throw StateError('La sesion ha cambiado.');
    }

    if (respuesta.data is! Map) {
      throw StateError('Respuesta no valida.');
    }

    return Map<String, dynamic>.from(respuesta.data as Map);
  }

  @override
  State<AccesoDocumentalAspirante> createState() =>
      _AccesoDocumentalAspiranteState();
}

class _AccesoDocumentalAspiranteState extends State<AccesoDocumentalAspirante> {
  bool _procesando = false;
  String _mensaje = '';

  bool get _sesionValida {
    final usuario = FirebaseConexiones.auth.currentUser;

    return mounted &&
        usuario != null &&
        !usuario.isAnonymous &&
        usuario.uid == widget.uid;
  }

  Future<void> _verificar({bool enviar = false}) async {
    if (_procesando || !_sesionValida) return;

    setState(() {
      _procesando = true;
      _mensaje = '';
    });

    try {
      await FirebaseConexiones.auth.currentUser!.reload();

      if (!_sesionValida) return;

      final usuario = FirebaseConexiones.auth.currentUser!;

      final token = await usuario.getIdTokenResult(true);

      if (!_sesionValida) return;

      final acceso = await AccesoDocumentalAspirante.consultar(widget.uid);

      if (!_sesionValida) return;

      if (acceso['autorizado'] != true) {
        setState(() {
          _mensaje =
              'Tu autorizacion ya no esta disponible. '
              'Cierra sesion e ingresa nuevamente.';
        });
        return;
      }

      if (usuario.emailVerified &&
          token.claims?['email_verified'] == true &&
          acceso['correoVerificado'] == true) {
        if (!FirebaseConexiones.documentacionHabilitada) {
          setState(() {
            _mensaje = 'La documentacion no esta disponible.';
          });
          return;
        }

        if (!mounted) return;
        await Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => const DocumentacionMensajero()),
        );

        return;
      }

      if (enviar) {
        await usuario.sendEmailVerification();

        if (!_sesionValida) return;

        setState(() {
          _mensaje =
              'Correo de verificacion enviado. '
              'Revisa tu bandeja de entrada y correo no deseado.';
        });
      } else {
        setState(() {
          _mensaje = 'Primero debes verificar tu correo electronico.';
        });
      }
    } on FirebaseFunctionsException {
      if (_sesionValida) {
        setState(() {
          _mensaje = 'No fue posible confirmar tu autorizacion.';
        });
      }
    } catch (_) {
      if (_sesionValida) {
        setState(() {
          _mensaje =
              'No fue posible completar la operacion. '
              'Intenta nuevamente.';
        });
      }
    } finally {
      if (mounted) {
        setState(() {
          _procesando = false;
        });
      }
    }
  }

  Future<void> _cerrarSesion() async {
    if (_procesando) return;

    setState(() {
      _procesando = true;
    });

    try {
      if (FirebaseConexiones.auth.currentUser?.uid == widget.uid) {
        await FirebaseConexiones.auth.signOut();
      }

      if (!mounted) return;

      Navigator.of(context).pop();
    } catch (_) {
      if (!mounted) return;

      setState(() {
        _procesando = false;
        _mensaje = 'No fue posible cerrar la sesion.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('STUDIO 70 | Aspirantes'),
          automaticallyImplyLeading: false,
          backgroundColor: Colors.black,
          foregroundColor: Colors.white,
        ),
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.all(24),
            children: [
              const Icon(Icons.verified_user_outlined, size: 76),
              const SizedBox(height: 20),
              const Text(
                'Cuenta autorizada',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 25, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 16),
              const Text(
                'Verifica tu correo y completa tus documentos. '
                'Solo podras recibir servicios cuando el '
                'administrador apruebe tu documentacion.',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 24),
              FilledButton.icon(
                onPressed: _procesando || !_sesionValida
                    ? null
                    : () => _verificar(enviar: true),
                icon: const Icon(Icons.email_outlined),
                label: const Text('Enviar correo de verificacion'),
              ),
              const SizedBox(height: 12),
              ElevatedButton.icon(
                onPressed: _procesando || !_sesionValida
                    ? null
                    : () => _verificar(),
                icon: const Icon(Icons.folder_open),
                label: const Text('Continuar a mis documentos'),
              ),
              const SizedBox(height: 20),
              if (_procesando) const Center(child: CircularProgressIndicator()),
              Text(_mensaje, textAlign: TextAlign.center),
              const SizedBox(height: 20),
              OutlinedButton.icon(
                onPressed: _procesando ? null : _cerrarSesion,
                icon: const Icon(Icons.logout),
                label: const Text('Cerrar sesion'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
