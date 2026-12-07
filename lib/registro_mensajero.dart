import 'package:flutter/material.dart';

class RegistroMensajero extends StatefulWidget {
  const RegistroMensajero({super.key});

  @override
  State<RegistroMensajero> createState() => _RegistroMensajeroState();
}

class _RegistroMensajeroState extends State<RegistroMensajero> {
  final _formulario = GlobalKey<FormState>();

  final _nombre = TextEditingController();
  final _telefono = TextEditingController();
  final _municipio = TextEditingController();
  final _placa = TextEditingController();
  final _correo = TextEditingController();
  final _contrasena = TextEditingController();
  final _confirmacion = TextEditingController();

  String _vehiculo = 'moto';

  bool _ocultarContrasena = true;
  bool _ocultarConfirmacion = true;

  bool get _motorizado => _vehiculo == 'moto' || _vehiculo == 'carro';

  @override
  void dispose() {
    _nombre.dispose();
    _telefono.dispose();
    _municipio.dispose();
    _placa.dispose();
    _correo.dispose();
    _contrasena.dispose();
    _confirmacion.dispose();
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
    bool ocultar = false,
    Widget? sufijo,
    int? maximo,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: TextFormField(
        controller: controller,
        keyboardType: teclado,
        obscureText: ocultar,
        autocorrect: false,
        enableSuggestions: !ocultar,
        maxLength: maximo,
        validator: validar,
        decoration: InputDecoration(
          labelText: etiqueta,
          prefixIcon: Icon(icono),
          suffixIcon: sufijo,
          counterText: '',
          border: const OutlineInputBorder(),
        ),
      ),
    );
  }

  void _validarFormulario() {
    FocusScope.of(context).unfocus();

    if (!(_formulario.currentState?.validate() ?? false)) {
      return;
    }

    _contrasena.clear();
    _confirmacion.clear();

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'Formulario validado. El registro de cuentas '
          'todavia no esta habilitado.',
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Quiero ser mensajero')),
      body: SafeArea(
        child: Form(
          key: _formulario,
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              const Icon(Icons.delivery_dining, size: 76),
              const SizedBox(height: 12),
              Text(
                'Forma parte de STUDIO 70',
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              const SizedBox(height: 8),
              const Text(
                'Completa tus datos para solicitar una cuenta.',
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
                etiqueta: 'Numero de celular',
                icono: Icons.phone_outlined,
                teclado: TextInputType.phone,
                maximo: 10,
                validar: (v) {
                  if (!RegExp(r'^3[0-9]{9}$').hasMatch((v ?? '').trim())) {
                    return 'Ingresa un celular colombiano valido.';
                  }
                  return null;
                },
              ),

              _campo(
                controller: _municipio,
                etiqueta: 'Municipio',
                icono: Icons.location_city_outlined,
                maximo: 80,
                validar: (v) => _validarTexto(v, 2, 80),
              ),

              DropdownButtonFormField<String>(
                initialValue: _vehiculo,
                decoration: const InputDecoration(
                  labelText: 'Tipo de vehiculo',
                  prefixIcon: Icon(Icons.two_wheeler),
                  border: OutlineInputBorder(),
                ),
                items: const [
                  DropdownMenuItem(value: 'moto', child: Text('Moto')),
                  DropdownMenuItem(
                    value: 'bicicleta',
                    child: Text('Bicicleta'),
                  ),
                  DropdownMenuItem(value: 'carro', child: Text('Carro')),
                  DropdownMenuItem(value: 'a_pie', child: Text('A pie')),
                ],
                onChanged: (valor) {
                  if (valor == null) return;

                  setState(() {
                    _vehiculo = valor;

                    if (!_motorizado) {
                      _placa.clear();
                    }
                  });
                },
              ),

              const SizedBox(height: 14),

              if (_motorizado)
                _campo(
                  controller: _placa,
                  etiqueta: 'Placa del vehiculo',
                  icono: Icons.badge_outlined,
                  maximo: 6,
                  validar: (v) {
                    final placa = (v ?? '').trim().toUpperCase();

                    if (!RegExp(r'^[A-Z]{3}[0-9]{2}[A-Z0-9]$')
                        .hasMatch(placa)) {
                      return 'Ingresa una placa valida.';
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

                  if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(correo)) {
                    return 'Ingresa un correo valido.';
                  }

                  return null;
                },
              ),

              _campo(
                controller: _contrasena,
                etiqueta: 'Contrasena',
                icono: Icons.lock_outline,
                ocultar: _ocultarContrasena,
                maximo: 128,
                validar: (v) {
                  if ((v ?? '').length < 8) {
                    return 'Usa al menos 8 caracteres.';
                  }

                  return null;
                },
                sufijo: IconButton(
                  tooltip: 'Mostrar u ocultar contrasena',
                  icon: Icon(
                    _ocultarContrasena
                        ? Icons.visibility_off
                        : Icons.visibility,
                  ),
                  onPressed: () {
                    setState(() {
                      _ocultarContrasena = !_ocultarContrasena;
                    });
                  },
                ),
              ),

              _campo(
                controller: _confirmacion,
                etiqueta: 'Confirmar contrasena',
                icono: Icons.lock_outline,
                ocultar: _ocultarConfirmacion,
                maximo: 128,
                validar: (v) {
                  if (v != _contrasena.text) {
                    return 'Las contrasenas no coinciden.';
                  }

                  return null;
                },
                sufijo: IconButton(
                  tooltip: 'Mostrar u ocultar confirmacion',
                  icon: Icon(
                    _ocultarConfirmacion
                        ? Icons.visibility_off
                        : Icons.visibility,
                  ),
                  onPressed: () {
                    setState(() {
                      _ocultarConfirmacion = !_ocultarConfirmacion;
                    });
                  },
                ),
              ),

              const SizedBox(height: 8),

              const Card(
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(
                    'Tu cuenta debera ser aprobada por un '
                    'administrador. Despues podras cargar tus '
                    'documentos. No podras recibir servicios '
                    'hasta completar ambas aprobaciones.',
                  ),
                ),
              ),

              const SizedBox(height: 16),

              FilledButton.icon(
                onPressed: _validarFormulario,
                icon: const Icon(Icons.person_add_alt_1),
                label: const Text('Validar formulario'),
              ),

              const SizedBox(height: 12),

              const Text(
                'Registro en preparacion. Todavia no se '
                'crearan cuentas ni se enviaran datos.',
                textAlign: TextAlign.center,
              ),

              const SizedBox(height: 20),
            ],
          ),
        ),
      ),
    );
  }
}
