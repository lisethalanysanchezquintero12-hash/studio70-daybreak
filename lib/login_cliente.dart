import 'dart:async';

import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';

import 'firebase_conexiones.dart';
import 'servicio_auth_cliente.dart';
import 'panel_cliente.dart';

enum _ModoCliente {
  ingreso,
  registro,
  recuperarRegistro,
  recuperarClave,
  sesionActual,
}

class LoginCliente extends StatefulWidget {
  const LoginCliente({super.key});

  @override
  State<LoginCliente> createState() => _LoginClienteState();
}

class _LoginClienteState extends State<LoginCliente> {
  final _correo = TextEditingController();
  final _clave = TextEditingController();
  final _confirmacion = TextEditingController();
  final _nombre = TextEditingController();
  final _telefono = TextEditingController();

  _ModoCliente _modo = _ModoCliente.ingreso;

  bool _ocupado = false;
  bool _ocultar = true;
  bool _exito = false;

  String _mensaje = '';

  StreamSubscription<User?>? _vigilancia;
  Timer? _limiteVigilancia;

  String? _identidadObservada;
  String? _uidValidado;

  bool _sesionInvalidada = false;
  bool _vigilanciaLista = false;
  bool _permitirTransicion = false;
  bool _salidaDesdePanel = false;

  String _identidad(User? usuario) {
    if (usuario == null) return 'sin-sesion';
    return '${usuario.uid}:${usuario.isAnonymous}';
  }

  void _invalidarPantalla() {
    if (!mounted || _sesionInvalidada) return;

    _limiteVigilancia?.cancel();

    _correo.clear();
    _clave.clear();
    _confirmacion.clear();
    _nombre.clear();
    _telefono.clear();

    setState(() {
      _uidValidado = null;
      _sesionInvalidada = true;
      _exito = false;
      _ocultar = true;
      _mensaje = 'La sesi\u00f3n cambi\u00f3.';
    });
  }

  void _observarSesion(User? usuario) {
    if (!mounted || _sesionInvalidada) return;

    final identidad = _identidad(usuario);

    if (!_vigilanciaLista) {
      if (identidad != _identidadObservada) {
        _invalidarPantalla();
        return;
      }

      _limiteVigilancia?.cancel();

      setState(() {
        _vigilanciaLista = true;
      });

      return;
    }

    if (identidad == _identidadObservada) return;

    if (!_permitirTransicion) {
      _invalidarPantalla();
      return;
    }

    _identidadObservada = identidad;

    setState(() {
      _uidValidado = null;
      _exito = false;
      _mensaje = '';
    });
  }

  void _comprobarPantalla() {
    if (!mounted ||
        _sesionInvalidada ||
        !_vigilanciaLista ||
        _identidad(FirebaseConexiones.auth.currentUser) !=
            _identidadObservada) {
      _invalidarPantalla();
      throw StateError('Continuidad de sesion invalidada.');
    }
  }

  @override
  void initState() {
    super.initState();

    final auth = FirebaseConexiones.auth;

    _identidadObservada = _identidad(auth.currentUser);

    _limiteVigilancia = Timer(const Duration(seconds: 5), _invalidarPantalla);

    _vigilancia = auth.authStateChanges().listen(
      _observarSesion,
      onError: (Object error) => _invalidarPantalla(),
      onDone: _invalidarPantalla,
    );

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario != null && !usuario.isAnonymous) {
      _modo = _ModoCliente.sesionActual;
    }
  }

  @override
  void dispose() {
    _limiteVigilancia?.cancel();
    unawaited(_vigilancia?.cancel());
    _correo.dispose();
    _clave.dispose();
    _confirmacion.dispose();
    _nombre.dispose();
    _telefono.dispose();
    super.dispose();
  }

  void _cambiarModo(_ModoCliente modo) {
    if (_ocupado) return;

    _clave.clear();
    _confirmacion.clear();
    _nombre.clear();
    _telefono.clear();

    setState(() {
      _modo = modo;
      _mensaje = '';
      _exito = false;
      _ocultar = true;
    });
  }

  void _informar(String mensaje, {bool exito = false}) {
    if (!mounted || _sesionInvalidada) return;

    setState(() {
      _mensaje = mensaje;
      _exito = exito;
    });
  }

  Future<bool> _confirmarCambio() async {
    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null) return true;

    if (!usuario.isAnonymous) {
      throw StateError('Existe una sesion activa.');
    }

    final uid = usuario.uid;

    final respuesta = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Cambiar de cuenta'),
        content: const Text(
          'Los servicios solicitados como invitado no se '
          'trasladan autom\u00e1ticamente a otra cuenta. '
          'Conserva tus c\u00f3digos de rastreo antes de continuar.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Continuar'),
          ),
        ],
      ),
    );

    return mounted &&
        respuesta == true &&
        FirebaseConexiones.auth.currentUser?.uid == uid &&
        FirebaseConexiones.auth.currentUser?.isAnonymous == true;
  }

  String _mensajeError(Object error) {
    if (error is ArgumentError) {
      return 'Revisa los datos ingresados.';
    }

    if (error is FirebaseAuthException) {
      switch (error.code) {
        case 'invalid-credential':
        case 'wrong-password':
        case 'user-not-found':
          return 'Correo o contrasena incorrectos.';
        case 'email-already-in-use':
        case 'credential-already-in-use':
          return 'La cuenta ya existe. Ingresa o retoma tu registro.';
        case 'weak-password':
          return 'Elige una contrasena mas segura.';
        case 'too-many-requests':
          return 'Demasiados intentos. Intenta mas tarde.';
        case 'network-request-failed':
          return 'Revisa tu conexi\u00f3n a internet.';
        case 'user-disabled':
          return 'No fue posible acceder a esta cuenta.';
      }
    }

    return 'No fue posible completar la operacion. '
        'Verifica tu cuenta o utiliza Continuar registro.';
  }

  Future<void> _ejecutar(Future<void> Function() operacion) async {
    if (_ocupado || _sesionInvalidada || !_vigilanciaLista) {
      return;
    }

    if (_identidad(FirebaseConexiones.auth.currentUser) !=
        _identidadObservada) {
      _invalidarPantalla();
      return;
    }

    FocusScope.of(context).unfocus();

    setState(() {
      _ocupado = true;
      _mensaje = '';
      _exito = false;
    });

    try {
      await operacion();
    } catch (error) {
      _informar(_mensajeError(error));
    } finally {
      _permitirTransicion = false;

      if (mounted) {
        _clave.clear();
        _ocultar = true;
        _confirmacion.clear();

        setState(() {
          _ocupado = false;

          final usuario = FirebaseConexiones.auth.currentUser;

          if (usuario != null && !usuario.isAnonymous) {
            _modo = _ModoCliente.sesionActual;
          } else if (_modo == _ModoCliente.sesionActual) {
            _modo = _ModoCliente.ingreso;
          }
        });
      }
    }

    if (_salidaDesdePanel) {
      _salidaDesdePanel = false;
      if (mounted && !_sesionInvalidada) {
        await _salir();
      }
    }
  }

  Future<void> _finalizarTransicion() async {
    try {
      if (!mounted || _sesionInvalidada) return;

      final auth = FirebaseConexiones.auth;

      if (auth.currentUser == null) {
        await auth.signInAnonymously();
      }

      await Future<void>.delayed(Duration.zero);

      _comprobarPantalla();
    } catch (_) {
      _invalidarPantalla();
      rethrow;
    } finally {
      _permitirTransicion = false;
    }
  }

  Future<void> _validarAcceso() async {
    _comprobarPantalla();
    final uid = FirebaseConexiones.auth.currentUser?.uid;

    await ServicioAuthCliente.consultarPerfil();

    if (!mounted ||
        uid == null ||
        FirebaseConexiones.auth.currentUser?.uid != uid) {
      throw StateError('La sesion ha cambiado.');
    }

    _comprobarPantalla();

    setState(() {
      _uidValidado = uid;
    });

    _nombre.clear();
    _telefono.clear();

    _informar('Cuenta de cliente verificada correctamente.', exito: true);

    _clave.clear();
    _confirmacion.clear();
    _ocultar = true;

    await _abrirPanelValidado(uid);
  }

  Future<void> _abrirPanelValidado(String uid) async {
    _comprobarPantalla();

    final usuario = FirebaseConexiones.auth.currentUser;

    if (!mounted ||
        _sesionInvalidada ||
        _uidValidado != uid ||
        usuario == null ||
        usuario.uid != uid ||
        usuario.isAnonymous ||
        !usuario.emailVerified) {
      throw StateError('Acceso al panel no autorizado.');
    }

    final cerrar = await Navigator.of(
      context,
    ).push<bool>(MaterialPageRoute<bool>(builder: (_) => const PanelCliente()));

    if (cerrar == true &&
        mounted &&
        !_sesionInvalidada &&
        FirebaseConexiones.auth.currentUser?.uid == uid) {
      _salidaDesdePanel = true;
    }

    if (!mounted) return;

    _comprobarPantalla();
  }

  Future<void> _procesar() async {
    await _ejecutar(() async {
      switch (_modo) {
        case _ModoCliente.ingreso:
          final correo = ServicioAuthCliente.validarCorreo(_correo.text);
          final clave = _clave.text;

          if (clave.isEmpty) {
            throw ArgumentError('Contrasena requerida.');
          }

          if (!await _confirmarCambio()) return;

          _comprobarPantalla();

          _permitirTransicion = true;

          try {
            await ServicioAuthCliente.iniciarSesion(
              correo: correo,
              contrasena: clave,
              confirmarCambioCuentaAnonima: true,
            );
          } finally {
            await _finalizarTransicion();
          }

          await _validarAcceso();
          break;

        case _ModoCliente.registro:
          final correo = ServicioAuthCliente.validarCorreo(_correo.text);
          final clave = _clave.text;

          if (clave != _confirmacion.text ||
              clave.length < 8 ||
              clave.length > 128) {
            _informar(
              'Las contrase\u00f1as deben coincidir y tener '
              'entre 8 y 128 caracteres.',
            );
            return;
          }

          _comprobarPantalla();

          _permitirTransicion = true;

          try {
            await ServicioAuthCliente.crearCuenta(
              correo: correo,
              contrasena: clave,
            );
          } finally {
            await _finalizarTransicion();
          }

          _informar(
            'Cuenta creada. Verifica tu correo electr\u00f3nico '
            'y completa tu perfil.',
            exito: true,
          );
          break;

        case _ModoCliente.recuperarRegistro:
          final correo = ServicioAuthCliente.validarCorreo(_correo.text);
          final nombre = ServicioAuthCliente.validarNombre(_nombre.text);
          final telefono = ServicioAuthCliente.validarTelefono(_telefono.text);
          final clave = _clave.text;

          if (clave.isEmpty) {
            throw ArgumentError('Contrasena requerida.');
          }

          if (!await _confirmarCambio()) return;

          _comprobarPantalla();

          _permitirTransicion = true;

          final bool completado;

          try {
            completado = await ServicioAuthCliente.retomarRegistro(
              correo: correo,
              contrasena: clave,
              nombre: nombre,
              telefono: telefono,
              confirmarCambioCuentaAnonima: true,
            );
          } finally {
            await _finalizarTransicion();
          }

          if (completado) {
            await _validarAcceso();
          } else {
            _informar(
              'Revisa tu correo y vuelve a continuar el registro.',
              exito: true,
            );
          }
          break;

        case _ModoCliente.recuperarClave:
          await ServicioAuthCliente.recuperarContrasena(_correo.text);

          _informar(
            'Si existe una cuenta asociada, revisa tu correo '
            'para recuperar la contrasena.',
            exito: true,
          );
          break;

        case _ModoCliente.sesionActual:
          await _validarAcceso();
          break;
      }
    });
  }

  Future<void> _completarPerfil() async {
    await _ejecutar(() async {
      final nombre = ServicioAuthCliente.validarNombre(_nombre.text);
      final telefono = ServicioAuthCliente.validarTelefono(_telefono.text);

      final usuario = FirebaseConexiones.auth.currentUser;
      final correo = usuario?.email;
      final clave = _clave.text;

      if (usuario == null ||
          usuario.isAnonymous ||
          correo == null ||
          clave.isEmpty ||
          usuario.uid == '0kNQGzNnWnSGykVKbHrvgGTA1KR2') {
        throw StateError('Cuenta no autorizada.');
      }

      final uid = usuario.uid;

      if (!await ServicioAuthCliente.correoVerificado()) {
        _informar('Primero verifica tu correo electr\u00f3nico.');
        return;
      }

      if (FirebaseConexiones.auth.currentUser?.uid != uid) {
        throw StateError('La sesion ha cambiado.');
      }

      _comprobarPantalla();

      await ServicioAuthCliente.completarRegistro(
        contrasena: clave,
        nombre: nombre,
        telefono: telefono,
      );

      await _validarAcceso();
    });
  }

  Future<void> _reenviar() async {
    await _ejecutar(() async {
      await ServicioAuthCliente.reenviarVerificacion();

      _informar(
        'Revisa tu correo y la carpeta de mensajes no deseados.',
        exito: true,
      );
    });
  }

  Future<void> _salir() async {
    await _ejecutar(() async {
      final auth = FirebaseConexiones.auth;
      final uid = auth.currentUser?.uid;

      final confirmar = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Cerrar sesi\u00f3n'),
          content: const Text(
            'Volver\u00e1s al modo invitado. '
            'Podr\u00e1s ingresar nuevamente con tu cuenta.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Cancelar'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('Cerrar sesi\u00f3n'),
            ),
          ],
        ),
      );

      if (!mounted ||
          confirmar != true ||
          uid == null ||
          auth.currentUser?.uid != uid) {
        return;
      }

      _comprobarPantalla();

      _permitirTransicion = true;

      try {
        await auth.signOut();
      } finally {
        await _finalizarTransicion();
      }

      if (!mounted) return;

      _nombre.clear();
      _telefono.clear();
      _correo.clear();

      _informar('Sesi\u00f3n cerrada.', exito: true);
    });
  }

  Widget _campo(
    TextEditingController controller,
    String etiqueta,
    IconData icono, {
    bool secreto = false,
    TextInputType? teclado,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: TextField(
        controller: controller,
        enabled: !_ocupado,
        keyboardType: teclado,
        obscureText: secreto && _ocultar,
        autocorrect: !secreto,
        enableSuggestions: !secreto,
        decoration: InputDecoration(
          labelText: etiqueta,
          prefixIcon: Icon(icono),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
          suffixIcon: secreto
              ? IconButton(
                  onPressed: _ocupado
                      ? null
                      : () => setState(() => _ocultar = !_ocultar),
                  icon: Icon(
                    _ocultar ? Icons.visibility : Icons.visibility_off,
                  ),
                )
              : null,
        ),
      ),
    );
  }

  Widget _boton(String texto, VoidCallback accion) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: SizedBox(
        width: double.infinity,
        height: 52,
        child: ElevatedButton(
          style: ElevatedButton.styleFrom(
            backgroundColor: Colors.amber,
            foregroundColor: Colors.black,
          ),
          onPressed: _ocupado ? null : accion,
          child: Text(texto),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final sesion = _modo == _ModoCliente.sesionActual;

    final perfilValidado =
        sesion &&
        !_sesionInvalidada &&
        _uidValidado != null &&
        FirebaseConexiones.auth.currentUser?.uid == _uidValidado;
    final registro = _modo == _ModoCliente.registro;
    final retomar = _modo == _ModoCliente.recuperarRegistro;
    final recuperar = _modo == _ModoCliente.recuperarClave;

    final titulo = switch (_modo) {
      _ModoCliente.ingreso => 'Acceso de clientes',
      _ModoCliente.registro => 'Crear mi cuenta',
      _ModoCliente.recuperarRegistro => 'Continuar registro',
      _ModoCliente.recuperarClave => 'Recuperar contrase\u00f1a',
      _ModoCliente.sesionActual => 'Mi cuenta',
    };

    return PopScope(
      canPop: !_ocupado,
      child: Scaffold(
        backgroundColor: Colors.white,
        appBar: AppBar(
          backgroundColor: Colors.black,
          foregroundColor: Colors.white,
          title: const Text('STUDIO 70 | CLIENTES'),
          centerTitle: true,
        ),
        body: _sesionInvalidada
            ? const Center(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: Text(
                    'La sesi\u00f3n cambi\u00f3. Regresa al inicio.',
                    textAlign: TextAlign.center,
                  ),
                ),
              )
            : !_vigilanciaLista
            ? const Center(child: CircularProgressIndicator())
            : SafeArea(
                child: Center(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(25),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 450),
                      child: Column(
                        children: [
                          const CircleAvatar(
                            radius: 50,
                            backgroundColor: Colors.amber,
                            child: Icon(
                              Icons.person_outline,
                              size: 60,
                              color: Colors.black,
                            ),
                          ),
                          const SizedBox(height: 20),
                          Text(
                            titulo,
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontSize: 28,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 10),
                          const Text(
                            'Tu mensajer\u00eda r\u00e1pida y segura',
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: 25),
                          if (!sesion)
                            _campo(
                              _correo,
                              'Correo electr\u00f3nico',
                              Icons.email_outlined,
                              teclado: TextInputType.emailAddress,
                            ),
                          if (sesion) ...[
                            _boton(
                              perfilValidado
                                  ? 'Entrar a mi panel'
                                  : 'Verificar mi cuenta',
                              _procesar,
                            ),
                            if (!perfilValidado)
                              const Text(
                                'Si tu registro est\u00e1 pendiente, verifica '
                                'tu correo y completa los siguientes datos.',
                                textAlign: TextAlign.center,
                              ),
                            const SizedBox(height: 20),
                          ],
                          if (retomar || (sesion && !perfilValidado)) ...[
                            _campo(_nombre, 'Nombre completo', Icons.person),
                            _campo(
                              _telefono,
                              'Celular colombiano',
                              Icons.phone,
                              teclado: TextInputType.phone,
                            ),
                          ],
                          if (!recuperar && !perfilValidado)
                            _campo(
                              _clave,
                              'Contrasena',
                              Icons.lock_outline,
                              secreto: true,
                            ),
                          if (registro)
                            _campo(
                              _confirmacion,
                              'Confirmar contrase\u00f1a',
                              Icons.lock_outline,
                              secreto: true,
                            ),
                          if (sesion) ...[
                            if (!perfilValidado)
                              _boton('Completar mi perfil', _completarPerfil),
                            if (!perfilValidado)
                              TextButton(
                                onPressed: _ocupado ? null : _reenviar,
                                child: const Text('Reenviar verificaci\u00f3n'),
                              ),
                            OutlinedButton.icon(
                              onPressed: _ocupado ? null : _salir,
                              icon: const Icon(Icons.logout),
                              label: const Text('Cerrar sesi\u00f3n'),
                            ),
                          ] else ...[
                            _boton(
                              _modo == _ModoCliente.ingreso
                                  ? 'Iniciar sesi\u00f3n'
                                  : titulo,
                              _procesar,
                            ),
                            if (_modo == _ModoCliente.ingreso) ...[
                              TextButton(
                                onPressed: _ocupado
                                    ? null
                                    : () => _cambiarModo(
                                        _ModoCliente.recuperarClave,
                                      ),
                                child: const Text(
                                  '\u00bfOlvidaste tu contrase\u00f1a?',
                                ),
                              ),
                              OutlinedButton(
                                onPressed: _ocupado
                                    ? null
                                    : () => _cambiarModo(_ModoCliente.registro),
                                child: const Text('Crear mi cuenta'),
                              ),
                              TextButton(
                                onPressed: _ocupado
                                    ? null
                                    : () => _cambiarModo(
                                        _ModoCliente.recuperarRegistro,
                                      ),
                                child: const Text(
                                  'Continuar registro pendiente',
                                ),
                              ),
                            ] else
                              TextButton(
                                onPressed: _ocupado
                                    ? null
                                    : () => _cambiarModo(_ModoCliente.ingreso),
                                child: const Text('Volver al ingreso'),
                              ),
                          ],
                          if (_ocupado) ...[
                            const SizedBox(height: 15),
                            const CircularProgressIndicator(),
                          ],
                          if (_mensaje.isNotEmpty) ...[
                            const SizedBox(height: 15),
                            Text(
                              _mensaje,
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: _exito ? Colors.green : Colors.red,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
      ),
    );
  }
}
