import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'firebase_conexiones.dart';

class RegistroMensajero extends StatefulWidget {
  const RegistroMensajero({super.key});

  @override
  State<RegistroMensajero> createState() => _RegistroMensajeroState();
}

class _RegistroMensajeroState extends State<RegistroMensajero> {
  final _formulario = GlobalKey<FormState>();

  final _nombre = TextEditingController();
  final _telefono = TextEditingController();
  final _correo = TextEditingController();
  final _municipio = TextEditingController();
  final _placa = TextEditingController();

  String _vehiculo = 'moto';
  String? _error;

  bool _enviando = false;
  bool _enviado = false;
  bool _consentimiento = false;

  bool get _motorizado => _vehiculo == 'moto' || _vehiculo == 'carro';

  @override
  void dispose() {
    _nombre.dispose();
    _telefono.dispose();
    _correo.dispose();
    _municipio.dispose();
    _placa.dispose();
    super.dispose();
  }

  String? _validarTexto(String? valor, int minimo, int maximo) {
    final texto = (valor ?? '').trim();

    if (texto.length < minimo ||
        texto.length > maximo ||
        RegExp(r'[\x00-\x1f\x7f]').hasMatch(texto)) {
      return 'Revisa este campo.';
    }

    return null;
  }

  Widget _campo({
    required TextEditingController controller,
    required String etiqueta,
    required IconData icono,
    required String? Function(String?) validar,
    TextInputType teclado = TextInputType.text,
    int? maximo,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: TextFormField(
        controller: controller,
        enabled: !_enviando,
        keyboardType: teclado,
        autocorrect: false,
        maxLength: maximo,
        validator: validar,
        decoration: InputDecoration(
          labelText: etiqueta,
          prefixIcon: Icon(icono),
          counterText: '',
          border: const OutlineInputBorder(),
        ),
      ),
    );
  }

  Future<void> _enviarSolicitud() async {
    if (_enviando || _enviado) return;

    FocusScope.of(context).unfocus();

    if (_formulario.currentState?.validate() != true) {
      return;
    }

    if (!_consentimiento) {
      setState(() {
        _error =
            'Debes autorizar el uso de tus datos para revisar la solicitud.';
      });
      return;
    }

    setState(() {
      _enviando = true;
      _error = null;
    });

    try {
      final auth = FirebaseConexiones.auth;

      if (auth.currentUser == null) {
        await auth.signInAnonymously();
      }

      if (!mounted) return;

      final usuario = auth.currentUser;

      if (usuario == null || !usuario.isAnonymous) {
        setState(() {
          _error = 'Cierra tu sesion actual antes de realizar una inscripcion.';
        });
        return;
      }

      final resultado = await FirebaseConexiones.funciones
          .httpsCallable('solicitarInscripcionMensajero')
          .call({
            'nombre': _nombre.text.trim(),
            'telefono': _telefono.text.trim(),
            'correo': _correo.text.trim().toLowerCase(),
            'municipio': _municipio.text.trim(),
            'tipoVehiculo': _vehiculo,
            'consentimiento': _consentimiento,
            'placa': _motorizado ? _placa.text.trim().toUpperCase() : '',
          });

      if (!mounted) return;

      if (auth.currentUser?.uid != usuario.uid) {
        throw StateError('La sesion cambio.');
      }

      final datos = resultado.data;

      if (datos is! Map || datos['exitoso'] != true) {
        throw StateError('Respuesta incorrecta.');
      }

      _nombre.clear();
      _telefono.clear();
      _correo.clear();
      _municipio.clear();
      _placa.clear();

      setState(() {
        _enviado = true;
        _error = null;
      });
    } on FirebaseFunctionsException catch (e) {
      if (!mounted) return;

      setState(() {
        _error = switch (e.code) {
          'resource-exhausted' =>
            'Has alcanzado el limite de solicitudes. Intenta mas tarde.',
          'invalid-argument' => 'Revisa los datos del formulario.',
          'permission-denied' => 'No fue posible autorizar la solicitud.',
          _ => 'No fue posible confirmar el envio. Intenta nuevamente.',
        };
      });
    } catch (_) {
      if (!mounted) return;

      setState(() {
        _error = 'No fue posible confirmar el envio. Revisa tu conexion.';
      });
    } finally {
      if (mounted) {
        setState(() => _enviando = false);
      }
    }
  }

  Widget _confirmacion() {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(
              Icons.check_circle_outline,
              color: Colors.green,
              size: 90,
            ),
            const SizedBox(height: 20),
            Text(
              'Solicitud recibida',
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            const SizedBox(height: 16),
            const Text(
              'Tu inscripcion sera revisada por nuestro equipo. '
              'Si es autorizada, nos comunicaremos contigo '
              'para entregarte los datos de acceso.',
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 12),
            const Text(
              'No necesitas crear una cuenta ni enviar documentos '
              'hasta recibir nuestra autorizacion.',
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 24),
            FilledButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Volver al inicio'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_enviando,
      child: Scaffold(
        appBar: AppBar(title: const Text('Quiero ser mensajero')),
        body: SafeArea(
          child: _enviado
              ? _confirmacion()
              : Form(
                  key: _formulario,
                  child: ListView(
                    padding: const EdgeInsets.all(20),
                    children: [
                      Center(
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(20),
                          child: Image.asset(
                            'assets/branding/studio70_logo.png',
                            width: 180,
                            height: 180,
                            fit: BoxFit.contain,
                          ),
                        ),
                      ),
                      const SizedBox(height: 20),
                      Text(
                        'Forma parte de STUDIO 70',
                        textAlign: TextAlign.center,
                        style: Theme.of(context).textTheme.headlineSmall,
                      ),
                      const SizedBox(height: 12),
                      const Text(
                        'Completa tus datos para solicitar tu ingreso. '
                        'Nuestro equipo revisara tu inscripcion.',
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 24),
                      _campo(
                        controller: _nombre,
                        etiqueta: 'Nombre completo',
                        icono: Icons.person_outline,
                        maximo: 100,
                        validar: (v) => _validarTexto(v, 3, 100),
                      ),
                      _campo(
                        controller: _telefono,
                        etiqueta: 'Numero de WhatsApp',
                        icono: Icons.phone_outlined,
                        teclado: TextInputType.phone,
                        maximo: 10,
                        validar: (v) {
                          if (!RegExp(r'^3[0-9]{9}$')
                              .hasMatch((v ?? '').trim())) {
                            return 'Ingresa un celular colombiano valido.';
                          }
                          return null;
                        },
                      ),
                      _campo(
                        controller: _correo,
                        etiqueta: 'Correo electronico',
                        icono: Icons.email_outlined,
                        teclado: TextInputType.emailAddress,
                        maximo: 254,
                        validar: (v) {
                          final correo = (v ?? '').trim();

                          if (_validarTexto(correo, 5, 254) != null ||
                              !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
                                  .hasMatch(correo)) {
                            return 'Ingresa un correo valido.';
                          }

                          return null;
                        },
                      ),
                      _campo(
                        controller: _municipio,
                        etiqueta: 'Municipio',
                        icono: Icons.location_on_outlined,
                        maximo: 80,
                        validar: (v) => _validarTexto(v, 2, 80),
                      ),
                      DropdownButtonFormField<String>(
                        initialValue: _vehiculo,
                        decoration: const InputDecoration(
                          labelText: 'Tipo de vehiculo',
                          prefixIcon: Icon(Icons.delivery_dining),
                          border: OutlineInputBorder(),
                        ),
                        items: const [
                          DropdownMenuItem(
                            value: 'moto',
                            child: Text('Motocicleta'),
                          ),
                          DropdownMenuItem(
                            value: 'bicicleta',
                            child: Text('Bicicleta'),
                          ),
                          DropdownMenuItem(
                            value: 'carro',
                            child: Text('Automovil'),
                          ),
                          DropdownMenuItem(
                            value: 'a_pie',
                            child: Text('A pie'),
                          ),
                        ],
                        onChanged: _enviando
                            ? null
                            : (valor) {
                                if (valor == null) return;

                                setState(() {
                                  _vehiculo = valor;

                                  if (!_motorizado) {
                                    _placa.clear();
                                  }
                                });
                              },
                      ),
                      const SizedBox(height: 16),
                      if (_motorizado)
                        _campo(
                          controller: _placa,
                          etiqueta: 'Placa del vehiculo',
                          icono: Icons.badge_outlined,
                          maximo: 6,
                          validar: (v) {
                            if (!RegExp(r'^[A-Z]{3}[0-9]{2}[A-Z0-9]$')
                                .hasMatch((v ?? '').trim().toUpperCase())) {
                              return 'Ingresa una placa valida.';
                            }

                            return null;
                          },
                        ),
                      CheckboxListTile(
                        contentPadding: EdgeInsets.zero,
                        value: _consentimiento,
                        onChanged: _enviando
                            ? null
                            : (valor) {
                                setState(() {
                                  _consentimiento = valor == true;
                                });
                              },
                        title: const Text(
                          'Autorizo a Studio 70 a utilizar estos datos '
                          'para revisar mi inscripcion y contactarme.',
                        ),
                      ),
                      if (_error != null) ...[
                        const SizedBox(height: 12),
                        Text(
                          _error!,
                          style: TextStyle(
                            color: Theme.of(context).colorScheme.error,
                          ),
                        ),
                      ],
                      const SizedBox(height: 20),
                      FilledButton.icon(
                        onPressed: _enviando ? null : _enviarSolicitud,
                        icon: _enviando
                            ? const SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                ),
                              )
                            : const Icon(Icons.send_outlined),
                        label: Text(
                          _enviando ? 'ENVIANDO...' : 'ENVIAR SOLICITUD',
                        ),
                      ),
                      const SizedBox(height: 20),
                      const Text(
                        'La inscripcion no garantiza la aprobacion '
                        'como mensajero.',
                        textAlign: TextAlign.center,
                      ),
                    ],
                  ),
                ),
        ),
      ),
    );
  }
}
