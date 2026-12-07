import 'dart:async';

import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'firebase_conexiones.dart';
import 'servicio_datos_privados.dart';

class FormularioDatosPrivados extends StatefulWidget {
  final String mensajeroId;
  final String nombre;

  const FormularioDatosPrivados({
    super.key,
    required this.mensajeroId,
    required this.nombre,
  });

  @override
  State<FormularioDatosPrivados> createState() =>
      _FormularioDatosPrivadosState();
}

class _FormularioDatosPrivadosState extends State<FormularioDatosPrivados> {
  static const _amarillo = Color(0xFFFFC107);

  static const _adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

  final _form = GlobalKey<FormState>();

  final _cedula = TextEditingController();
  final _placa = TextEditingController();
  final _marca = TextEditingController();
  final _referencia = TextEditingController();
  final _modelo = TextEditingController();
  final _cilindraje = TextEditingController();

  StreamSubscription<dynamic>? _escuchaSesion;

  bool _cargando = true;
  bool _guardando = false;
  bool _consultaCorrecta = false;
  bool _existe = false;
  bool _sesionValida = true;
  bool _consultaEnCurso = false;
  int _generacion = 0;

  void _cerrarFormulario(bool resultado) {
    if (!mounted) return;

    final ruta = ModalRoute.of(context);

    if (ruta == null || !ruta.isCurrent) return;

    final navegador = ruta.navigator;

    if (navegador == null) return;

    navegador.pop(resultado);
  }

  void _cerrarFormularioInvalidado() {
    if (!mounted) return;

    final ruta = ModalRoute.of(context);

    if (ruta is! DialogRoute<bool>) return;

    WidgetsBinding.instance.addPostFrameCallback((_) {
      final navegador = ruta.navigator;

      if (navegador != null && ruta.isActive) {
        navegador.removeRoute(ruta);
      }
    });

    WidgetsBinding.instance.ensureVisualUpdate();
  }

  String? _error;

  bool get _autorizado {
    final usuario = FirebaseConexiones.auth.currentUser;

    return _sesionValida &&
        FirebaseConexiones.documentacionHabilitada &&
        usuario != null &&
        !usuario.isAnonymous &&
        usuario.uid == _adminUid;
  }

  bool get _ocupado =>
      _cargando || _guardando || _consultaEnCurso;

  bool _operacionVigente(int generacion) =>
      mounted && _autorizado && generacion == _generacion;

  @override
  void initState() {
    super.initState();

    _escuchaSesion = FirebaseConexiones.auth.authStateChanges().listen(
      (usuario) {
        if (usuario == null ||
            usuario.isAnonymous ||
            usuario.uid != _adminUid) {
          _invalidarSesionAdministrativa();
        }
      },
      onError: (Object _) {
        _invalidarSesionAdministrativa();
      },
      onDone: _invalidarSesionAdministrativa,
    );

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        unawaited(_consultar());
      }
    });
  }

  void _invalidarSesionAdministrativa() {
    if (!mounted || !_sesionValida) return;

    _cerrarFormularioInvalidado();

    _generacion++;
    _consultaEnCurso = false;

    setState(() {
      _sesionValida = false;
      _consultaCorrecta = false;
      _existe = false;
      _cargando = false;
      _guardando = false;
      _limpiarCampos();
      _error = 'La sesion ha cambiado.';
    });
  }

  void _limpiarCampos() {
    _cedula.clear();
    _placa.clear();
    _marca.clear();
    _referencia.clear();
    _modelo.clear();
    _cilindraje.clear();
  }

  @override
  void dispose() {
    _generacion++;
    _sesionValida = false;
    _consultaEnCurso = false;
    _escuchaSesion?.cancel();

    _cedula.dispose();
    _placa.dispose();
    _marca.dispose();
    _referencia.dispose();
    _modelo.dispose();
    _cilindraje.dispose();

    super.dispose();
  }

  String _mensajeError(Object error) {
    if (error is FirebaseFunctionsException) {
      switch (error.code) {
        case 'already-exists':
          return 'La cedula ya pertenece a otro mensajero.';
        case 'permission-denied':
        case 'unauthenticated':
          return 'No tienes autorizacion para esta operacion.';
        case 'resource-exhausted':
          return 'Limite de operaciones alcanzado. Intenta mas tarde.';
        case 'failed-precondition':
          return 'Verifica que el mensajero este fuera de servicio.';
        case 'invalid-argument':
          return 'Revisa los datos ingresados.';
        case 'not-found':
          return 'El mensajero no existe.';
        case 'data-loss':
          return 'Se detectaron datos inconsistentes. No se permite continuar.';
        case 'deadline-exceeded':
        case 'unavailable':
          return 'No se pudo confirmar la operacion. Consulta nuevamente.';
      }
    }

    return 'No fue posible confirmar la operacion. Consulta nuevamente.';
  }

  Future<void> _consultar() async {
    if (!mounted || _guardando || _consultaEnCurso) return;

    if (!_autorizado) {
      setState(() {
        _cargando = false;
        _consultaCorrecta = false;
        _limpiarCampos();
        _error = 'Acceso administrativo requerido.';
      });
      return;
    }

    final generacion = ++_generacion;
    _consultaEnCurso = true;

    setState(() {
      _cargando = true;
      _consultaCorrecta = false;
      _error = null;
      _limpiarCampos();
    });

    try {
      final datos = await ServicioDatosPrivados.consultar(
        mensajeroId: widget.mensajeroId,
      );

      if (!_operacionVigente(generacion)) {
        datos?.clear();
        return;
      }

      setState(() {
        _existe = datos != null;

        if (datos != null) {
          _cedula.text = datos['numeroCedula'] as String;
          _placa.text = datos['placa'] as String;
          _marca.text = datos['marca'] as String;
          _referencia.text = datos['referencia'] as String;
          _modelo.text = (datos['modelo'] as num).toInt().toString();
          _cilindraje.text = (datos['cilindraje'] as num).toInt().toString();
        }

        _consultaCorrecta = true;
      });
    } catch (error) {
      if (!_operacionVigente(generacion)) return;

      setState(() {
        _limpiarCampos();
        _consultaCorrecta = false;
        _error = _mensajeError(error);
      });
    } finally {
      if (_operacionVigente(generacion)) {
        setState(() {
          _consultaEnCurso = false;
          _cargando = false;
        });
      } else if (mounted && generacion == _generacion) {
        _invalidarSesionAdministrativa();
      }
    }
  }

  Future<void> _guardar() async {
    if (_ocupado ||
        !_autorizado ||
        !_consultaCorrecta ||
        _form.currentState?.validate() != true) {
      return;
    }

    final generacion = ++_generacion;

    setState(() {
      _guardando = true;
      _error = null;
    });

    try {
      await ServicioDatosPrivados.guardar(
        mensajeroId: widget.mensajeroId,
        datos: {
          'numeroCedula': _cedula.text.trim(),
          'placa': _placa.text.trim().toUpperCase(),
          'marca': _marca.text.trim(),
          'referencia': _referencia.text.trim(),
          'modelo': _modelo.text.trim(),
          'cilindraje': _cilindraje.text.trim(),
        },
      );

      if (!_operacionVigente(generacion)) {
        if (mounted && generacion == _generacion) {
          _invalidarSesionAdministrativa();
        }
        return;
      }

      setState(() => _guardando = false);

      _cerrarFormulario(true);
    } catch (error) {
      if (!_operacionVigente(generacion)) {
        if (mounted && generacion == _generacion) {
          _invalidarSesionAdministrativa();
        }
        return;
      }

      final requiereConsulta =
          error is! FirebaseFunctionsException ||
          !{
            'already-exists',
            'invalid-argument',
            'resource-exhausted',
            'failed-precondition',
          }.contains(error.code);

      setState(() {
        _guardando = false;
        _error = _mensajeError(error);

        if (requiereConsulta) {
          _consultaCorrecta = false;
          _limpiarCampos();
        }
      });
    }
  }

  Widget _campo({
    required TextEditingController controlador,
    required String titulo,
    required IconData icono,
    required int maximo,
    required String? Function(String?) validar,
    bool numerico = false,
    bool mayusculas = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: TextFormField(
        controller: controlador,
        enabled: !_ocupado && _consultaCorrecta && _autorizado,
        maxLength: maximo,
        autocorrect: false,
        enableSuggestions: false,
        keyboardType: numerico ? TextInputType.number : TextInputType.text,
        textCapitalization: mayusculas
            ? TextCapitalization.characters
            : TextCapitalization.none,
        decoration: InputDecoration(
          labelText: titulo,
          prefixIcon: Icon(icono),
          border: const OutlineInputBorder(),
          counterText: '',
        ),
        validator: validar,
      ),
    );
  }

  String? _validarTexto(String? valor, int minimo, int maximo) {
    final texto = valor?.trim() ?? '';

    if (texto.length < minimo ||
        texto.length > maximo ||
        RegExp(r'[\x00-\x1F\x7F]').hasMatch(texto)) {
      return 'Ingresa un valor valido.';
    }

    return null;
  }

  @override
  Widget build(BuildContext context) {
    if (!_autorizado) {
      return AlertDialog(
        title: const Text('Acceso restringido'),
        content: const Text(
          'La sesion administrativa no esta disponible.',
        ),
        actions: [
          TextButton(
            onPressed: () => _cerrarFormulario(false),
            child: const Text('Cerrar'),
          ),
        ],
      );
    }

    return PopScope(
      canPop: !_guardando,
      child: AlertDialog(
        title: const Text('Datos personales y vehiculares'),
        content: SizedBox(
          width: 460,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  widget.nombre,
                  style: const TextStyle(
                    fontSize: 19,
                    fontWeight: FontWeight.bold,
                  ),
                ),

                const SizedBox(height: 12),

                if (_cargando) const Center(child: CircularProgressIndicator()),

                if (_consultaCorrecta && _autorizado) ...[
                  Text(
                    _existe
                        ? 'Actualizar informacion registrada'
                        : 'Completar informacion del mensajero',
                  ),

                  const SizedBox(height: 20),

                  Form(
                    key: _form,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Text(
                          'Identificacion personal',
                          style: TextStyle(fontWeight: FontWeight.bold),
                        ),

                        const SizedBox(height: 12),

                        _campo(
                          controlador: _cedula,
                          titulo: 'Numero de cedula',
                          icono: Icons.badge_outlined,
                          maximo: 10,
                          numerico: true,
                          validar: (v) =>
                              RegExp(r'^[1-9]\d{4,9}$')
                                  .hasMatch(v?.trim() ?? '')
                              ? null
                              : 'Ingresa una cedula valida.',
                        ),

                        const Divider(),

                        const Text(
                          'Datos de la motocicleta',
                          style: TextStyle(fontWeight: FontWeight.bold),
                        ),

                        const SizedBox(height: 12),

                        _campo(
                          controlador: _placa,
                          titulo: 'Placa',
                          icono: Icons.pin_outlined,
                          maximo: 6,
                          mayusculas: true,
                          validar: (v) =>
                              RegExp(r'^[A-Z]{3}\d{2}[A-Z0-9]$')
                                  .hasMatch((v ?? '').trim().toUpperCase())
                              ? null
                              : 'Ingresa una placa valida.',
                        ),

                        _campo(
                          controlador: _marca,
                          titulo: 'Marca',
                          icono: Icons.two_wheeler,
                          maximo: 50,
                          validar: (v) => _validarTexto(v, 2, 50),
                        ),

                        _campo(
                          controlador: _referencia,
                          titulo: 'Referencia',
                          icono: Icons.description_outlined,
                          maximo: 80,
                          validar: (v) => _validarTexto(v, 1, 80),
                        ),

                        _campo(
                          controlador: _modelo,
                          titulo: 'Modelo (anio)',
                          icono: Icons.calendar_today,
                          maximo: 4,
                          numerico: true,
                          validar: (v) {
                            final texto = v?.trim() ?? '';
                            final anio = int.tryParse(texto);

                            if (!RegExp(r'^\d{4}$').hasMatch(texto) ||
                                anio == null ||
                                anio < 1900 ||
                                anio > DateTime.now().year + 1) {
                              return 'Ingresa un modelo valido.';
                            }

                            return null;
                          },
                        ),

                        _campo(
                          controlador: _cilindraje,
                          titulo: 'Cilindraje (cc)',
                          icono: Icons.speed,
                          maximo: 4,
                          numerico: true,
                          validar: (v) {
                            final texto = v?.trim() ?? '';
                            final cc = int.tryParse(texto);

                            if (!RegExp(r'^\d{1,4}$').hasMatch(texto) ||
                                cc == null ||
                                cc < 1 ||
                                cc > 3000) {
                              return 'Ingresa un cilindraje valido.';
                            }

                            return null;
                          },
                        ),

                        const Text(
                          'El mensajero debe estar fuera de servicio '
                          'para modificar esta informacion.',
                          style: TextStyle(fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                ],

                if (_error != null) ...[
                  const SizedBox(height: 14),
                  Text(_error!, style: const TextStyle(color: Colors.red)),
                ],

                if (!_cargando && !_consultaCorrecta && _autorizado)
                  TextButton.icon(
                    onPressed: _consultar,
                    icon: const Icon(Icons.refresh),
                    label: const Text('Consultar nuevamente'),
                  ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: _guardando
                ? null
                : () => _cerrarFormulario(false),
            child: const Text('Cerrar'),
          ),
          ElevatedButton(
            onPressed: _ocupado || !_consultaCorrecta || !_autorizado
                ? null
                : _guardar,
            style: ElevatedButton.styleFrom(
              backgroundColor: _amarillo,
              foregroundColor: Colors.black,
            ),
            child: Text(_guardando ? 'Guardando...' : 'Guardar datos'),
          ),
        ],
      ),
    );
  }
}
