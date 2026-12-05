import 'firebase_conexiones.dart';
import 'documentacion_admin.dart';
import 'formulario_datos_privados.dart';

import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_functions/cloud_functions.dart';

class GestionMensajeros extends StatelessWidget {
  const GestionMensajeros({super.key});

  static const String adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

  static const Color amarillo = Color(0xFFFFC107);

  static bool _documentacionAbierta = false;
  static bool _datosPrivadosAbiertos = false;

  String estadoMensajero(Map<String, dynamic> datos) {
    if (datos['activo'] != true) {
      return 'Inactivo';
    }

    if (datos['servicioActualId'] != null &&
        datos['servicioActualId'].toString().isNotEmpty) {
      return 'Ocupado';
    }

    if (datos['disponible'] == true) {
      return 'Disponible';
    }

    return 'No disponible';
  }

  Color colorEstado(String estado) {
    switch (estado) {
      case 'Disponible':
        return Colors.green;
      case 'Ocupado':
        return Colors.orange;
      case 'Inactivo':
        return Colors.red;
      default:
        return Colors.grey;
    }
  }

  Widget dato(IconData icono, String titulo, String valor) {
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Icon(icono),
      title: Text(titulo),
      subtitle: Text(valor),
    );
  }

  Widget tarjetaMensajero(
    BuildContext context,
    QueryDocumentSnapshot<Map<String, dynamic>> documento,
  ) {
    final datos = documento.data();
    final estado = estadoMensajero(datos);
    final color = colorEstado(estado);

    return Card(
      color: Colors.white,
      margin: const EdgeInsets.only(bottom: 18),
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const CircleAvatar(
                  radius: 28,
                  backgroundColor: amarillo,
                  child: Icon(
                    Icons.delivery_dining,
                    color: Colors.black,
                    size: 30,
                  ),
                ),
                const SizedBox(width: 15),
                Expanded(
                  child: Text(
                    datos['nombre']?.toString() ?? 'Sin nombre',
                    style: const TextStyle(
                      fontSize: 21,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
                Icon(Icons.circle, color: color, size: 15),
              ],
            ),

            const SizedBox(height: 15),

            Text(
              estado,
              style: TextStyle(
                color: color,
                fontSize: 17,
                fontWeight: FontWeight.bold,
              ),
            ),

            const Divider(),

            dato(
              Icons.email_outlined,
              'Correo electrónico',
              datos['correo']?.toString() ?? 'Sin correo',
            ),

            dato(
              Icons.phone,
              'Teléfono',
              datos['telefono']?.toString() ?? 'Sin teléfono',
            ),

            dato(
              Icons.verified_user,
              'Estado de la cuenta',
              datos['activo'] == true
                  ? 'Cuenta habilitada'
                  : 'Cuenta deshabilitada',
            ),

            dato(
              Icons.inventory_2_outlined,
              'Servicio actual',
              datos['servicioActualId']?.toString() ?? 'Sin servicio activo',
            ),

            const Divider(),

            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: amarillo,
                  foregroundColor: Colors.black,
                ),
                onPressed: estado == 'Ocupado'
                    ? null
                    : () async {
                        final editado = await showDialog<bool>(
                          context: context,
                          barrierDismissible: false,
                          builder: (_) => _EditarMensajero(
                            mensajeroId: documento.id,
                            datos: datos,
                          ),
                        );
                        if (editado == true && context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text(
                                'Mensajero actualizado correctamente.',
                              ),
                            ),
                          );
                        }
                      },
                icon: const Icon(Icons.edit),
                label: const Text('Editar mensajero'),
              ),
            ),
            const SizedBox(height: 8),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: datos['activo'] == true
                      ? Colors.red.shade700
                      : Colors.green.shade700,
                  foregroundColor: Colors.white,
                ),
                onPressed: estado == 'Ocupado'
                    ? null
                    : () async {
                        final cambiado = await showDialog<bool>(
                          context: context,
                          barrierDismissible: false,
                          builder: (_) => _CambiarEstadoMensajero(
                            mensajeroId: documento.id,
                            nombre: datos['nombre']?.toString() ?? 'Mensajero',
                            activo: datos['activo'] != true,
                          ),
                        );
                        if (cambiado == true && context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text(
                                'Estado actualizado correctamente.',
                              ),
                            ),
                          );
                        }
                      },
                icon: Icon(
                  datos['activo'] == true ? Icons.block : Icons.check_circle,
                ),
                label: Text(
                  datos['activo'] == true
                      ? 'Suspender cuenta'
                      : 'Reactivar cuenta',
                ),
              ),
            ),
            if (const bool.fromEnvironment('USE_EMULATORS') &&
                FirebaseConexiones.app.options.projectId ==
                    'demo-studio70-restauracion') ...[
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: amarillo,
                    foregroundColor: Colors.black,
                  ),
                  onPressed: () async {
                    if (_documentacionAbierta) return;

                    final usuario = FirebaseConexiones.auth.currentUser;

                    if (usuario == null ||
                        usuario.isAnonymous ||
                        usuario.uid != adminUid ||
                        !context.mounted) {
                      return;
                    }

                    _documentacionAbierta = true;

                    try {
                      await Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => DocumentacionAdmin(
                            mensajeroId: documento.id,
                            nombre: datos['nombre']?.toString() ?? 'Mensajero',
                          ),
                        ),
                      );
                    } finally {
                      _documentacionAbierta = false;
                    }
                  },
                  icon: const Icon(Icons.folder_shared),
                  label: const Text('Documentación'),
                ),
              ),
            ],

            if (const bool.fromEnvironment('USE_EMULATORS') &&
                FirebaseConexiones.app.options.projectId ==
                    'demo-studio70-restauracion') ...[
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: amarillo,
                    foregroundColor: Colors.black,
                  ),
                  onPressed: () async {
                    if (_datosPrivadosAbiertos || _documentacionAbierta) {
                      return;
                    }

                    final usuario = FirebaseConexiones.auth.currentUser;

                    if (usuario == null ||
                        usuario.isAnonymous ||
                        usuario.uid != adminUid ||
                        !context.mounted) {
                      return;
                    }

                    _datosPrivadosAbiertos = true;

                    try {
                      final guardado = await showDialog<bool>(
                        context: context,
                        barrierDismissible: false,
                        builder: (_) => FormularioDatosPrivados(
                          mensajeroId: documento.id,
                          nombre: datos['nombre']?.toString() ?? 'Mensajero',
                        ),
                      );

                      final actual = FirebaseConexiones.auth.currentUser;

                      if (guardado == true &&
                          context.mounted &&
                          actual != null &&
                          !actual.isAnonymous &&
                          actual.uid == adminUid) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text(
                              'Datos privados guardados correctamente.',
                            ),
                            backgroundColor: Colors.green,
                          ),
                        );
                      }
                    } finally {
                      _datosPrivadosAbiertos = false;
                    }
                  },
                  icon: const Icon(Icons.badge_outlined),
                  label: const Text('Datos personales y vehiculares'),
                ),
              ),
            ],

            if (estado == 'Ocupado')
              const Text(
                'Finaliza el servicio activo antes de suspender la cuenta.',
              ),
            const SizedBox(height: 12),
            Text(
              'ID: ${documento.id}',
              style: const TextStyle(color: Colors.grey, fontSize: 12),
            ),
          ],
        ),
      ),
    );
  }

  Widget indicador(String titulo, int cantidad, Color color) {
    return Card(
      color: Colors.white,
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              cantidad.toString(),
              style: TextStyle(
                fontSize: 28,
                color: color,
                fontWeight: FontWeight.bold,
              ),
            ),
            const SizedBox(height: 5),
            Text(titulo, textAlign: TextAlign.center),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseConexiones.auth.authStateChanges(),
      builder: (context, authSnapshot) {
        if (authSnapshot.connectionState == ConnectionState.waiting) {
          return const Scaffold(
            body: Center(child: CircularProgressIndicator()),
          );
        }

        if (authSnapshot.data?.uid != adminUid) {
          return Scaffold(
            appBar: AppBar(title: const Text('Acceso restringido')),
            body: const Center(
              child: Text('No tienes permisos de administrador.'),
            ),
          );
        }

        return Scaffold(
          backgroundColor: const Color(0xFFF2F2F2),

          appBar: AppBar(
            backgroundColor: Colors.black,
            foregroundColor: Colors.white,
            title: const Text('STUDIO 70 | MENSAJEROS'),
          ),

          body: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: FirebaseConexiones.firestore
                .collection('mensajeros')
                .snapshots(),

            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return const Center(
                  child: Text('No fue posible consultar los mensajeros.'),
                );
              }

              if (snapshot.connectionState == ConnectionState.waiting) {
                return const Center(child: CircularProgressIndicator());
              }

              final mensajeros = snapshot.data?.docs ?? [];

              int disponibles = 0;
              int ocupados = 0;
              int inactivos = 0;
              int noDisponibles = 0;

              for (final documento in mensajeros) {
                final estado = estadoMensajero(documento.data());

                switch (estado) {
                  case 'Disponible':
                    disponibles++;
                    break;

                  case 'Ocupado':
                    ocupados++;
                    break;

                  case 'Inactivo':
                    inactivos++;
                    break;

                  default:
                    noDisponibles++;
                }
              }

              return Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(20),

                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 900),

                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,

                      children: [
                        const CircleAvatar(
                          radius: 45,
                          backgroundColor: amarillo,
                          child: Icon(
                            Icons.groups,
                            size: 48,
                            color: Colors.black,
                          ),
                        ),

                        const SizedBox(height: 20),

                        const Text(
                          'Gestión de mensajeros',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 28,
                            fontWeight: FontWeight.bold,
                          ),
                        ),

                        const SizedBox(height: 8),

                        const Text(
                          'Administra tu equipo de trabajo',
                          textAlign: TextAlign.center,
                        ),

                        const SizedBox(height: 25),

                        ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: amarillo,
                            foregroundColor: Colors.black,
                            padding: const EdgeInsets.all(18),
                          ),
                          onPressed: () =>
                              showDialog<bool>(
                                context: context,
                                barrierDismissible: false,
                                builder: (_) => const _RegistroMensajero(),
                              ).then((creado) {
                                if (creado == true && context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text(
                                        'Mensajero registrado correctamente.',
                                      ),
                                    ),
                                  );
                                }
                              }),
                          icon: const Icon(Icons.person_add),
                          label: const Text('Registrar mensajero'),
                        ),
                        const SizedBox(height: 25),

                        Wrap(
                          alignment: WrapAlignment.center,
                          spacing: 10,
                          runSpacing: 10,
                          children: [
                            SizedBox(
                              width: 150,
                              child: indicador(
                                'Total',
                                mensajeros.length,
                                Colors.black,
                              ),
                            ),
                            SizedBox(
                              width: 150,
                              child: indicador(
                                'Disponibles',
                                disponibles,
                                Colors.green,
                              ),
                            ),
                            SizedBox(
                              width: 150,
                              child: indicador(
                                'Ocupados',
                                ocupados,
                                Colors.orange,
                              ),
                            ),
                            SizedBox(
                              width: 150,
                              child: indicador(
                                'No disponibles',
                                noDisponibles,
                                Colors.grey,
                              ),
                            ),
                            SizedBox(
                              width: 150,
                              child: indicador(
                                'Inactivos',
                                inactivos,
                                Colors.red,
                              ),
                            ),
                          ],
                        ),

                        const SizedBox(height: 30),

                        const Text(
                          'Mensajeros registrados',
                          style: TextStyle(
                            fontSize: 23,
                            fontWeight: FontWeight.bold,
                          ),
                        ),

                        const SizedBox(height: 15),

                        if (mensajeros.isEmpty)
                          const Card(
                            child: Padding(
                              padding: EdgeInsets.all(30),
                              child: Text(
                                'No hay mensajeros registrados.',
                                textAlign: TextAlign.center,
                              ),
                            ),
                          ),

                        for (final documento in mensajeros)
                          tarjetaMensajero(context, documento),
                      ],
                    ),
                  ),
                ),
              );
            },
          ),
        );
      },
    );
  }
}

class _RegistroMensajero extends StatefulWidget {
  const _RegistroMensajero();

  @override
  State<_RegistroMensajero> createState() => _RegistroMensajeroState();
}

class _RegistroMensajeroState extends State<_RegistroMensajero> {
  final _form = GlobalKey<FormState>();
  final _nombre = TextEditingController();
  final _correo = TextEditingController();
  final _telefono = TextEditingController();
  final _password = TextEditingController();
  bool _guardando = false;
  bool _ocultar = true;
  String? _error;

  @override
  void dispose() {
    _nombre.dispose();
    _correo.dispose();
    _telefono.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _registrar() async {
    if (_guardando || !_form.currentState!.validate()) return;
    setState(() {
      _guardando = true;
      _error = null;
    });
    try {
      final resultado = await FirebaseConexiones.funciones
          .httpsCallable('crearMensajero')
          .call({
            'nombre': _nombre.text.trim(),
            'correo': _correo.text.trim(),
            'telefono': _telefono.text.trim(),
            'password': _password.text,
          });
      if (!mounted) return;
      final datos = resultado.data;
      if (datos is! Map || datos['exitoso'] != true) {
        throw StateError('Respuesta inesperada');
      }
      setState(() => _guardando = false);
      Navigator.of(context).pop(true);
    } on FirebaseFunctionsException catch (e) {
      if (!mounted) return;
      setState(() {
        _guardando = false;
        _error = e.message ?? 'No fue posible registrar el mensajero.';
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _guardando = false;
        _error = 'No se pudo confirmar el registro. Revisa la lista antes de reintentar.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_guardando,
      child: AlertDialog(
        title: const Text('Registrar mensajero'),
        content: SizedBox(
          width: 420,
          child: SingleChildScrollView(
            child: Form(
              key: _form,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextFormField(
                    controller: _nombre,
                    enabled: !_guardando,
                    decoration: const InputDecoration(
                      labelText: 'Nombre completo',
                    ),
                    validator: (v) =>
                        v == null ||
                            v.trim().length < 3 ||
                            v.trim().length > 100
                        ? 'Ingresa entre 3 y 100 caracteres'
                        : null,
                  ),
                  TextFormField(
                    controller: _correo,
                    enabled: !_guardando,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(
                      labelText: 'Correo electrónico',
                    ),
                    validator: (v) =>
                        !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
                            .hasMatch(v?.trim() ?? '')
                        ? 'Ingresa un correo válido'
                        : null,
                  ),
                  TextFormField(
                    controller: _telefono,
                    enabled: !_guardando,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Teléfono (10 dígitos)',
                    ),
                    validator: (v) =>
                        !RegExp(r'^\d{10}$').hasMatch(v?.trim() ?? '')
                        ? 'Ingresa 10 dígitos'
                        : null,
                  ),
                  TextFormField(
                    controller: _password,
                    enabled: !_guardando,
                    obscureText: _ocultar,
                    autocorrect: false,
                    enableSuggestions: false,
                    decoration: InputDecoration(
                      labelText: 'Contraseña de acceso',
                      suffixIcon: IconButton(
                        onPressed: _guardando
                            ? null
                            : () => setState(() => _ocultar = !_ocultar),
                        icon: Icon(
                          _ocultar ? Icons.visibility : Icons.visibility_off,
                        ),
                      ),
                    ),
                    validator: (v) =>
                        v == null || v.length < 8 || v.length > 128
                        ? 'Usa entre 8 y 128 caracteres'
                        : null,
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 16),
                    Text(_error!, style: const TextStyle(color: Colors.red)),
                  ],
                ],
              ),
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: _guardando ? null : () => Navigator.of(context).pop(),
            child: const Text('Cancelar'),
          ),
          ElevatedButton(
            onPressed: _guardando ? null : _registrar,
            style: ElevatedButton.styleFrom(
              backgroundColor: GestionMensajeros.amarillo,
              foregroundColor: Colors.black,
            ),
            child: Text(_guardando ? 'Registrando...' : 'Registrar'),
          ),
        ],
      ),
    );
  }
}

class _CambiarEstadoMensajero extends StatefulWidget {
  final String mensajeroId;
  final String nombre;
  final bool activo;

  const _CambiarEstadoMensajero({
    required this.mensajeroId,
    required this.nombre,
    required this.activo,
  });

  @override
  State<_CambiarEstadoMensajero> createState() =>
      _CambiarEstadoMensajeroState();
}

class _CambiarEstadoMensajeroState extends State<_CambiarEstadoMensajero> {
  bool _guardando = false;
  String? _error;

  Future<void> _confirmar() async {
    if (_guardando) return;
    setState(() {
      _guardando = true;
      _error = null;
    });
    try {
      final resultado = await FirebaseConexiones.funciones
          .httpsCallable('cambiarEstadoMensajero')
          .call({'mensajeroId': widget.mensajeroId, 'activo': widget.activo});
      if (!mounted) return;
      final datos = resultado.data;
      if (datos is! Map || datos['exitoso'] != true) {
        throw StateError('Respuesta inesperada');
      }
      setState(() => _guardando = false);
      Navigator.of(context).pop(true);
    } on FirebaseFunctionsException catch (e) {
      if (!mounted) return;
      setState(() {
        _guardando = false;
        _error = e.message ?? 'No fue posible actualizar la cuenta.';
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _guardando = false;
        _error = 'No se pudo confirmar el cambio. Revisa el estado antes de reintentar.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final accion = widget.activo ? 'Reactivar' : 'Suspender';
    return PopScope(
      canPop: !_guardando,
      child: AlertDialog(
        title: Text('$accion cuenta'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '¿Deseas ${accion.toLowerCase()} la cuenta de ${widget.nombre}?',
            ),
            const SizedBox(height: 12),
            Text(
              widget.activo
                  ? 'El mensajero deberá activar su disponibilidad para recibir servicios.'
                  : 'El mensajero no podrá recibir nuevos servicios.',
            ),
            if (_error != null) ...[
              const SizedBox(height: 12),
              Text(_error!, style: const TextStyle(color: Colors.red)),
            ],
          ],
        ),
        actions: [
          TextButton(
            onPressed: _guardando ? null : () => Navigator.of(context).pop(),
            child: const Text('Cancelar'),
          ),
          ElevatedButton(
            onPressed: _guardando ? null : _confirmar,
            style: ElevatedButton.styleFrom(
              backgroundColor: widget.activo
                  ? Colors.green.shade700
                  : Colors.red.shade700,
              foregroundColor: Colors.white,
            ),
            child: Text(_guardando ? 'Procesando...' : accion),
          ),
        ],
      ),
    );
  }
}

class _EditarMensajero extends StatefulWidget {
  final String mensajeroId;
  final Map<String, dynamic> datos;
  const _EditarMensajero({required this.mensajeroId, required this.datos});

  @override
  State<_EditarMensajero> createState() => _EditarMensajeroState();
}

class _EditarMensajeroState extends State<_EditarMensajero> {
  final _form = GlobalKey<FormState>();
  final _nombre = TextEditingController();
  final _correo = TextEditingController();
  final _telefono = TextEditingController();
  final _password = TextEditingController();
  bool _guardando = false;
  bool _ocultar = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _nombre.text = widget.datos['nombre']?.toString() ?? '';
    _correo.text = widget.datos['correo']?.toString() ?? '';
    _telefono.text = widget.datos['telefono']?.toString() ?? '';
  }

  @override
  void dispose() {
    _nombre.dispose();
    _correo.dispose();
    _telefono.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _guardar() async {
    if (_guardando || !_form.currentState!.validate()) return;
    setState(() {
      _guardando = true;
      _error = null;
    });
    try {
      final resultado = await FirebaseConexiones.funciones
          .httpsCallable('editarMensajero')
          .call({
            'mensajeroId': widget.mensajeroId,
            'nombre': _nombre.text.trim(),
            'correo': _correo.text.trim(),
            'telefono': _telefono.text.trim(),
            'password': _password.text,
          });
      if (!mounted) return;
      final datos = resultado.data;
      if (datos is! Map || datos['exitoso'] != true) {
        throw StateError('Respuesta inesperada');
      }
      setState(() => _guardando = false);
      Navigator.of(context).pop(true);
    } on FirebaseFunctionsException catch (e) {
      if (!mounted) return;
      setState(() {
        _guardando = false;
        _error = e.message ?? 'No fue posible actualizar el mensajero.';
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _guardando = false;
        _error = 'No se pudo confirmar la edición. Revisa los datos antes de reintentar.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_guardando,
      child: AlertDialog(
        title: const Text('Editar mensajero'),
        content: SizedBox(
          width: 420,
          child: SingleChildScrollView(
            child: Form(
              key: _form,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextFormField(
                    controller: _nombre,
                    enabled: !_guardando,
                    decoration: const InputDecoration(
                      labelText: 'Nombre completo',
                    ),
                    validator: (v) =>
                        v == null ||
                            v.trim().length < 3 ||
                            v.trim().length > 100
                        ? 'Ingresa entre 3 y 100 caracteres'
                        : null,
                  ),
                  TextFormField(
                    controller: _correo,
                    enabled: !_guardando,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(
                      labelText: 'Correo electrónico',
                    ),
                    validator: (v) =>
                        (v?.trim().length ?? 0) > 254 ||
                            !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
                                .hasMatch(v?.trim() ?? '')
                        ? 'Ingresa un correo válido'
                        : null,
                  ),
                  TextFormField(
                    controller: _telefono,
                    enabled: !_guardando,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Teléfono (10 dígitos)',
                    ),
                    validator: (v) =>
                        !RegExp(r'^\d{10}$').hasMatch(v?.trim() ?? '')
                        ? 'Ingresa 10 dígitos'
                        : null,
                  ),
                  TextFormField(
                    controller: _password,
                    enabled: !_guardando,
                    obscureText: _ocultar,
                    autocorrect: false,
                    enableSuggestions: false,
                    decoration: InputDecoration(
                      labelText: 'Nueva contraseña (opcional)',
                      helperText: 'Déjala vacía para conservar la actual.',
                      suffixIcon: IconButton(
                        onPressed: _guardando
                            ? null
                            : () => setState(() => _ocultar = !_ocultar),
                        icon: Icon(
                          _ocultar ? Icons.visibility : Icons.visibility_off,
                        ),
                      ),
                    ),
                    validator: (v) =>
                        v != null &&
                            v.isNotEmpty &&
                            (v.length < 8 || v.length > 128)
                        ? 'Usa entre 8 y 128 caracteres'
                        : null,
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 16),
                    Text(_error!, style: const TextStyle(color: Colors.red)),
                  ],
                ],
              ),
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: _guardando ? null : () => Navigator.of(context).pop(),
            child: const Text('Cancelar'),
          ),
          ElevatedButton(
            onPressed: _guardando ? null : _guardar,
            style: ElevatedButton.styleFrom(
              backgroundColor: GestionMensajeros.amarillo,
              foregroundColor: Colors.black,
            ),
            child: Text(_guardando ? 'Guardando...' : 'Guardar cambios'),
          ),
        ],
      ),
    );
  }
}
