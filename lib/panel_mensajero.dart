import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'historial_mensajero.dart';
import 'ubicacion_mensajero.dart';

class PanelMensajero extends StatefulWidget {
  const PanelMensajero({super.key});

  @override
  State<PanelMensajero> createState() => _PanelMensajeroState();
}

class _PanelMensajeroState extends State<PanelMensajero> {
  final UbicacionMensajero _ubicacionGPS = UbicacionMensajero();
  @override
  void initState() {
    super.initState();

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        recuperarGPS();
      }
    });
  }

  Future<void> recuperarGPS() async {
    try {
      final usuario = FirebaseAuth.instance.currentUser;

      if (usuario == null || usuario.isAnonymous) return;

      final perfil = await _db.collection('mensajeros').doc(usuario.uid).get();

      final datos = perfil.data();

      if (!mounted || datos == null) return;

      if (datos['activo'] == true &&
          datos['rol'] == 'mensajero' &&
          (datos['disponible'] == true || datos['servicioActualId'] != null)) {
        final iniciado = await _ubicacionGPS.iniciar(usuario.uid);

        if (!iniciado && mounted) {
          mostrarMensaje('No fue posible recuperar el GPS.', error: true);
        }
      }
    } catch (e) {
      if (mounted) {
        mostrarMensaje('Error al recuperar la ubicación.', error: true);
      }
    }
  }

  @override
  void dispose() {
    _ubicacionGPS.dispose();
    super.dispose();
  }

  bool _aceptando = false;
  bool _actualizandoEstado = false;
  bool _cambiandoDisponibilidad = false;
  bool _cerrandoSesion = false;

  String? _servicioAceptando;

  final FirebaseFirestore _db = FirebaseFirestore.instance;
  final Color _amarillo = const Color(0xFFFFC107);

  bool get _procesando =>
      _aceptando ||
      _actualizandoEstado ||
      _cambiandoDisponibilidad ||
      _cerrandoSesion;

  // FORMATO DE PRECIOS

  String formatoPrecio(dynamic valor) {
    final numero = valor is num ? valor.round() : 0;

    final texto = numero.toString().replaceAllMapped(
      RegExp(r'(\d)(?=(\d{3})+(?!\d))'),
      (match) => '${match[1]}.',
    );

    return '\$$texto';
  }

  // FORMATO DE DISTANCIA

  String formatoDistancia(dynamic valor) {
    if (valor is! num) return 'No disponible';

    return '${valor.toStringAsFixed(2)} km';
  }

  // FORMATO DE DURACION

  String formatoDuracion(dynamic valor) {
    if (valor == null) return 'No disponible';

    final segundos = double.tryParse(valor.toString().replaceAll('s', ''));

    if (segundos == null) return 'No disponible';

    final minutos = (segundos / 60).ceil();

    return '$minutos min';
  }

  // UBICACION APROXIMADA

  String formatoUbicacion(dynamic valor) {
    if (valor is! Map) {
      return 'Ubicación no disponible';
    }

    final latitud = valor['latitud'];
    final longitud = valor['longitud'];

    if (latitud is! num || longitud is! num) {
      return 'Ubicación no disponible';
    }

    return '${latitud.toStringAsFixed(2)}, '
        '${longitud.toStringAsFixed(2)}';
  }

  // MOSTRAR MENSAJES

  void mostrarMensaje(String mensaje, {bool error = false}) {
    if (!mounted) return;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(mensaje),
        backgroundColor: error ? Colors.red : Colors.green,
      ),
    );
  }

  // CERRAR SESION

  Future<void> cerrarSesion() async {
    if (_procesando) return;

    setState(() {
      _cerrandoSesion = true;
    });

    try {
      final usuario = FirebaseAuth.instance.currentUser;

      if (usuario != null && !usuario.isAnonymous) {
        final referencia = _db.collection('mensajeros').doc(usuario.uid);

        final perfil = await referencia.get();
        final datos = perfil.data();
        if (datos != null && datos['servicioActualId'] != null) {
          mostrarMensaje(
            'Debes finalizar el servicio activo antes de cerrar sesión.',
            error: true,
          );
          return;
        }
        if (datos != null &&
            datos['activo'] == true &&
            datos['rol'] == 'mensajero') {
          await referencia.update({'disponible': false});
        }
      }
      _ubicacionGPS.detener();
      await FirebaseAuth.instance.signOut();
      await FirebaseAuth.instance.signInAnonymously();

      if (!mounted) return;

      Navigator.of(context).popUntil((route) => route.isFirst);
    } catch (e) {
      mostrarMensaje('No fue posible cerrar sesión: $e', error: true);
    } finally {
      if (mounted) {
        setState(() {
          _cerrandoSesion = false;
        });
      }
    }
  }

  // CAMBIAR DISPONIBILIDAD

  Future<void> cambiarDisponibilidad(String uid, bool disponible) async {
    if (_procesando) return;

    setState(() {
      _cambiandoDisponibilidad = true;
    });

    try {
      await _db.collection('mensajeros').doc(uid).update({
        'disponible': disponible,
      });
      if (disponible) {
        final gpsIniciado = await _ubicacionGPS.iniciar(uid);

        if (!gpsIniciado) {
          _ubicacionGPS.detener();

          await _db.collection('mensajeros').doc(uid).update({
            'disponible': false,
          });

          mostrarMensaje(
            'Debes activar los permisos de ubicación para recibir servicios.',
            error: true,
          );

          return;
        }
      } else {
        _ubicacionGPS.detener();
      }
      mostrarMensaje(
        disponible ? 'Ahora estás disponible' : 'Ahora estás desconectado',
      );
    } catch (e) {
      mostrarMensaje('No fue posible cambiar la disponibilidad.', error: true);
    } finally {
      if (mounted) {
        setState(() {
          _cambiandoDisponibilidad = false;
        });
      }
    }
  }

  // ACEPTAR SERVICIO

  Future<void> aceptarServicio(String servicioId) async {
    if (_procesando) return;

    setState(() {
      _aceptando = true;
      _servicioAceptando = servicioId;
    });

    try {
      final confirmar = await showDialog<bool>(
        context: context,
        builder: (context) {
          return AlertDialog(
            title: const Text('Aceptar servicio'),
            content: const Text(
              '¿Deseas aceptar este servicio? '
              'Al confirmarlo quedarás ocupado '
              'hasta finalizar la entrega.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancelar'),
              ),
              ElevatedButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Confirmar'),
              ),
            ],
          );
        },
      );

      if (confirmar != true || !mounted) return;

      final funcion = FirebaseFunctions.instanceFor(region: 'us-central1')
          .httpsCallable('aceptarServicio');

      final respuesta = await funcion.call({'servicioId': servicioId});

      final datos = respuesta.data;

      if (datos is Map && datos['exitoso'] == true) {
        mostrarMensaje('¡Servicio asignado correctamente!');
      } else {
        mostrarMensaje('No fue posible aceptar el servicio.', error: true);
      }
    } on FirebaseFunctionsException catch (e) {
      mostrarMensaje(
        e.message ?? 'El servicio ya no está disponible.',
        error: true,
      );
    } catch (e) {
      mostrarMensaje('Ocurrió un error al aceptar el servicio.', error: true);
    } finally {
      if (mounted) {
        setState(() {
          _aceptando = false;
          _servicioAceptando = null;
        });
      }
    }
  }

  // ACTUALIZAR ESTADO DESDE EL SERVIDOR

  Future<void> actualizarEstadoServicio(
    String servicioId,
    String nuevoEstado,
    String titulo,
  ) async {
    if (_procesando) return;

    setState(() {
      _actualizandoEstado = true;
    });

    try {
      final confirmar = await showDialog<bool>(
        context: context,
        builder: (context) {
          return AlertDialog(
            title: Text(titulo),
            content: Text(
              nuevoEstado == 'entregado'
                  ? 'Confirma únicamente si entregaste '
                        'el paquete. Volverás a estar '
                        'disponible para nuevos servicios.'
                  : '¿Confirmas que completaste '
                        'esta etapa del servicio?',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancelar'),
              ),
              ElevatedButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Confirmar'),
              ),
            ],
          );
        },
      );

      if (confirmar != true || !mounted) return;

      final funcion = FirebaseFunctions.instanceFor(region: 'us-central1')
          .httpsCallable('actualizarEstadoServicio');

      final respuesta = await funcion.call({
        'servicioId': servicioId,
        'nuevoEstado': nuevoEstado,
      });

      final datos = respuesta.data;

      if (datos is Map && datos['exitoso'] == true) {
        mostrarMensaje(
          nuevoEstado == 'entregado'
              ? '¡Servicio finalizado correctamente!'
              : 'Estado actualizado correctamente.',
        );
      } else {
        mostrarMensaje('No fue posible confirmar el cambio.', error: true);
      }
    } on FirebaseFunctionsException catch (e) {
      mostrarMensaje(
        e.message ?? 'No fue posible actualizar el servicio.',
        error: true,
      );
    } catch (e) {
      mostrarMensaje(
        'No fue posible verificar el cambio. '
        'Revisa el estado.',
        error: true,
      );
    } finally {
      if (mounted) {
        setState(() {
          _actualizandoEstado = false;
        });
      }
    }
  }

  // NOMBRES DE LOS ESTADOS

  String etiquetaEstado(dynamic estado) {
    switch (estado) {
      case 'asignado':
        return 'Asignado';

      case 'recogido':
        return 'Paquete recogido';

      case 'en_camino':
        return 'En camino';

      case 'entregado':
        return 'Entregado';

      default:
        return estado?.toString() ?? 'No disponible';
    }
  }

  // BOTONES PARA CAMBIAR ESTADO

  Widget controlesEstado(String servicioId, dynamic estado) {
    final String siguiente;
    final String titulo;
    final IconData icono;

    switch (estado) {
      case 'asignado':
        siguiente = 'recogido';
        titulo = 'Confirmar recogida del paquete';
        icono = Icons.inventory_2;
        break;

      case 'recogido':
        siguiente = 'en_camino';
        titulo = 'Iniciar recorrido';
        icono = Icons.delivery_dining;
        break;

      case 'en_camino':
        siguiente = 'entregado';
        titulo = 'Confirmar entrega';
        icono = Icons.check_circle;
        break;

      default:
        return const SizedBox.shrink();
    }

    return ElevatedButton.icon(
      style: ElevatedButton.styleFrom(
        backgroundColor: siguiente == 'entregado' ? Colors.green : _amarillo,

        foregroundColor: siguiente == 'entregado' ? Colors.white : Colors.black,

        padding: const EdgeInsets.all(18),
      ),

      onPressed: _procesando
          ? null
          : () => actualizarEstadoServicio(servicioId, siguiente, titulo),

      icon: _actualizandoEstado
          ? const SizedBox(
              width: 20,
              height: 20,
              child: CircularProgressIndicator(strokeWidth: 2),
            )
          : Icon(icono),

      label: Text(
        _actualizandoEstado ? 'Procesando...' : titulo.toUpperCase(),
        textAlign: TextAlign.center,
      ),
    );
  }

  // TARJETA DE SERVICIO DISPONIBLE

  Widget tarjetaServicio(String servicioId, Map<String, dynamic> datos) {
    final procesando = _servicioAceptando == servicioId;

    return Card(
      margin: const EdgeInsets.only(bottom: 16),
      color: Colors.white,

      child: Padding(
        padding: const EdgeInsets.all(20),

        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,

          children: [
            const Row(
              children: [
                Icon(Icons.delivery_dining, color: Colors.green, size: 30),

                SizedBox(width: 10),

                Expanded(
                  child: Text(
                    'Nuevo servicio disponible',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                  ),
                ),
              ],
            ),

            const SizedBox(height: 20),

            const Text(
              'Tu ganancia por este servicio',
              textAlign: TextAlign.center,
            ),

            const SizedBox(height: 5),

            Text(
              formatoPrecio(datos['gananciaMensajero']),

              textAlign: TextAlign.center,

              style: const TextStyle(
                fontSize: 36,
                fontWeight: FontWeight.bold,
                color: Colors.green,
              ),
            ),

            const SizedBox(height: 20),

            Row(
              children: [
                Expanded(
                  child: Column(
                    children: [
                      const Icon(Icons.route),

                      const SizedBox(height: 5),

                      const Text('Distancia'),

                      Text(
                        formatoDistancia(datos['distanciaKm']),

                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 18,
                        ),
                      ),
                    ],
                  ),
                ),

                Expanded(
                  child: Column(
                    children: [
                      const Icon(Icons.schedule),

                      const SizedBox(height: 5),

                      const Text('Tiempo estimado'),

                      Text(
                        formatoDuracion(datos['duracion']),

                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 18,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),

            const SizedBox(height: 15),

            const Divider(),

            ListTile(
              contentPadding: EdgeInsets.zero,

              leading: const Icon(Icons.location_on, color: Colors.green),

              title: const Text('Recogida aproximada'),

              subtitle: Text(formatoUbicacion(datos['origenAproximado'])),
            ),

            ListTile(
              contentPadding: EdgeInsets.zero,

              leading: const Icon(Icons.location_on, color: Colors.red),

              title: const Text('Entrega aproximada'),

              subtitle: Text(formatoUbicacion(datos['destinoAproximado'])),
            ),

            const Text(
              'Los datos completos del cliente '
              'estarán disponibles después de '
              'aceptar el servicio.',

              style: TextStyle(fontSize: 12, color: Colors.grey),
            ),

            const SizedBox(height: 20),

            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: _amarillo,
                foregroundColor: Colors.black,
                padding: const EdgeInsets.all(18),
              ),

              onPressed: _procesando ? null : () => aceptarServicio(servicioId),

              icon: procesando
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.check_circle),

              label: Text(
                procesando ? 'Procesando...' : 'ACEPTAR SERVICIO',

                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
            ),
          ],
        ),
      ),
    );
  }

  // LISTA DE SERVICIOS DISPONIBLES

  Widget serviciosDisponibles() {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: _db
          .collection('servicios_disponibles')
          .where('estado', isEqualTo: 'disponible')
          .snapshots(),

      builder: (context, snapshot) {
        if (snapshot.hasError) {
          debugPrint('ERROR SERVICIOS DISPONIBLES: ${snapshot.error}');
          return const Card(
            child: Padding(
              padding: EdgeInsets.all(20),

              child: Text(
                'No fue posible consultar los '
                'servicios disponibles.',
              ),
            ),
          );
        }

        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Center(
            child: Padding(
              padding: EdgeInsets.all(30),
              child: CircularProgressIndicator(),
            ),
          );
        }

        final documentos = snapshot.data?.docs ?? [];

        if (documentos.isEmpty) {
          return const Card(
            child: Padding(
              padding: EdgeInsets.all(30),

              child: Column(
                children: [
                  Icon(Icons.search, size: 55, color: Colors.grey),

                  SizedBox(height: 15),

                  Text(
                    'Buscando nuevos servicios...',

                    style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
                  ),

                  SizedBox(height: 8),

                  Text(
                    'Los nuevos pedidos aparecerán '
                    'automáticamente aquí.',

                    textAlign: TextAlign.center,
                  ),
                ],
              ),
            ),
          );
        }

        return Column(
          children: documentos.map((documento) {
            return tarjetaServicio(documento.id, documento.data());
          }).toList(),
        );
      },
    );
  }

  // CAMPO DE INFORMACION DEL SERVICIO

  Widget informacion(IconData icono, String titulo, dynamic valor) {
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Icon(icono),
      title: Text(titulo),

      subtitle: SelectableText(valor?.toString() ?? 'No disponible'),
    );
  }

  // SERVICIO ACTUAL DEL MENSAJERO

  Widget servicioActual(String servicioId) {
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: _db.collection('solicitudes').doc(servicioId).snapshots(),

      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return const Card(
            child: Padding(
              padding: EdgeInsets.all(20),

              child: Text(
                'No fue posible cargar '
                'el servicio asignado.',
              ),
            ),
          );
        }

        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Center(child: CircularProgressIndicator());
        }

        final datos = snapshot.data?.data();

        if (datos == null) {
          return const Text('No se encontró el servicio.');
        }

        return Card(
          color: Colors.white,

          child: Padding(
            padding: const EdgeInsets.all(20),

            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,

              children: [
                const Icon(Icons.check_circle, color: Colors.green, size: 55),

                const SizedBox(height: 10),

                Text(
                  etiquetaEstado(datos['estado']),

                  textAlign: TextAlign.center,

                  style: const TextStyle(
                    fontSize: 24,
                    fontWeight: FontWeight.bold,
                  ),
                ),

                const SizedBox(height: 10),

                const Text('Tu ganancia', textAlign: TextAlign.center),

                Text(
                  formatoPrecio(datos['gananciaMensajero']),

                  textAlign: TextAlign.center,

                  style: const TextStyle(
                    fontSize: 32,
                    color: Colors.green,
                    fontWeight: FontWeight.bold,
                  ),
                ),

                const Divider(),

                informacion(Icons.qr_code, 'Código del servicio', servicioId),

                informacion(
                  Icons.location_on,
                  'Dirección de recogida',
                  datos['direccionRecogida'],
                ),

                informacion(
                  Icons.flag,
                  'Dirección de entrega',
                  datos['direccionEntrega'],
                ),

                informacion(
                  Icons.person,
                  'Nombre del destinatario',
                  datos['nombre'],
                ),

                informacion(
                  Icons.phone,
                  'Teléfono de contacto',
                  datos['telefono'],
                ),

                informacion(
                  Icons.inventory_2,
                  'Descripción del paquete',
                  datos['descripcion'],
                ),

                informacion(
                  Icons.route,
                  'Distancia',
                  formatoDistancia(datos['distanciaKm']),
                ),

                informacion(
                  Icons.schedule,
                  'Tiempo estimado',
                  formatoDuracion(datos['duracion']),
                ),

                informacion(
                  Icons.info_outline,
                  'Estado actual',
                  etiquetaEstado(datos['estado']),
                ),

                const SizedBox(height: 15),

                Container(
                  padding: const EdgeInsets.all(15),

                  decoration: BoxDecoration(
                    color: const Color(0xFFFFF3CD),

                    borderRadius: BorderRadius.circular(12),
                  ),

                  child: const Text(
                    'Tienes un servicio activo. '
                    'No puedes aceptar otro hasta '
                    'finalizarlo.',

                    textAlign: TextAlign.center,
                  ),
                ),

                const SizedBox(height: 15),

                controlesEstado(servicioId, datos['estado']),
              ],
            ),
          ),
        );
      },
    );
  }

  // PANTALLA PRINCIPAL

  @override
  Widget build(BuildContext context) {
    final usuario = FirebaseAuth.instance.currentUser;

    return Scaffold(
      backgroundColor: const Color(0xFFF2F2F2),

      appBar: AppBar(
        title: const Text('STUDIO 70 | MENSAJERO'),

        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        automaticallyImplyLeading: false,

        actions: [
          IconButton(
            icon: const Icon(Icons.logout),
            tooltip: 'Cerrar sesión',

            onPressed: _procesando ? null : cerrarSesion,
          ),
        ],
      ),

      body: usuario == null || usuario.isAnonymous
          ? const Center(child: Text('Debes iniciar sesión'))
          : StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
              stream: _db.collection('mensajeros').doc(usuario.uid).snapshots(),

              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return const Center(child: Text('Error al cargar el perfil'));
                }

                if (snapshot.connectionState == ConnectionState.waiting) {
                  return const Center(child: CircularProgressIndicator());
                }

                final datos = snapshot.data?.data();

                if (datos == null ||
                    datos['activo'] != true ||
                    datos['rol'] != 'mensajero') {
                  return const Center(child: Text('Acceso no autorizado'));
                }

                final nombre = datos['nombre'] ?? 'Mensajero';

                final servicioId = datos['servicioActualId'];

                final ocupado = servicioId is String && servicioId.isNotEmpty;

                final disponible = datos['disponible'] == true && !ocupado;

                return Center(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(20),

                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 650),

                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,

                        children: [
                          CircleAvatar(
                            radius: 45,
                            backgroundColor: _amarillo,

                            child: const Icon(
                              Icons.delivery_dining,
                              size: 50,
                              color: Colors.black,
                            ),
                          ),

                          const SizedBox(height: 20),

                          Text(
                            'Hola, $nombre',

                            textAlign: TextAlign.center,

                            style: const TextStyle(
                              fontSize: 26,
                              fontWeight: FontWeight.bold,
                            ),
                          ),

                          const SizedBox(height: 8),

                          const Text(
                            'Bienvenido a tu panel de trabajo',

                            textAlign: TextAlign.center,
                          ),

                          const SizedBox(height: 25),

                          Card(
                            child: SwitchListTile(
                              title: Text(
                                ocupado
                                    ? 'Ocupado'
                                    : disponible
                                    ? 'Disponible'
                                    : 'No disponible',

                                style: TextStyle(
                                  fontWeight: FontWeight.bold,

                                  color: ocupado
                                      ? Colors.orange
                                      : disponible
                                      ? Colors.green
                                      : Colors.grey,
                                ),
                              ),

                              subtitle: Text(
                                ocupado
                                    ? 'Tienes un servicio activo'
                                    : disponible
                                    ? 'Recibiendo servicios'
                                    : 'No estás recibiendo servicios',
                              ),

                              secondary: Icon(
                                Icons.circle,

                                color: ocupado
                                    ? Colors.orange
                                    : disponible
                                    ? Colors.green
                                    : Colors.grey,
                              ),

                              value: disponible,

                              onChanged: _procesando || ocupado
                                  ? null
                                  : (valor) {
                                      cambiarDisponibilidad(usuario.uid, valor);
                                    },
                            ),
                          ),

                          const SizedBox(height: 25),

                          if (ocupado) ...[
                            const Text(
                              'Mi servicio actual',

                              style: TextStyle(
                                fontSize: 22,
                                fontWeight: FontWeight.bold,
                              ),
                            ),

                            const SizedBox(height: 15),

                            servicioActual(servicioId),
                          ] else ...[
                            const Text(
                              'Servicios disponibles',

                              style: TextStyle(
                                fontSize: 22,
                                fontWeight: FontWeight.bold,
                              ),
                            ),

                            const SizedBox(height: 15),

                            if (disponible)
                              serviciosDisponibles()
                            else
                              const Card(
                                child: Padding(
                                  padding: EdgeInsets.all(30),

                                  child: Column(
                                    children: [
                                      Icon(
                                        Icons.power_settings_new,
                                        size: 50,
                                        color: Colors.grey,
                                      ),

                                      SizedBox(height: 15),

                                      Text(
                                        'Estás desconectado',

                                        style: TextStyle(
                                          fontSize: 18,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),

                                      SizedBox(height: 8),

                                      Text(
                                        'Activa tu disponibilidad '
                                        'para recibir nuevos servicios.',

                                        textAlign: TextAlign.center,
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                          ],

                          const SizedBox(height: 25),
                          ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFFFFC107),
                              foregroundColor: Colors.black,
                              padding: const EdgeInsets.all(18),
                            ),
                            onPressed: () {
                              Navigator.of(context).push(
                                MaterialPageRoute(
                                  builder: (context) => HistorialMensajero(),
                                ),
                              );
                            },
                            icon: const Icon(Icons.account_balance_wallet),
                            label: const Text('MIS GANANCIAS E HISTORIAL'),
                          ),

                          const SizedBox(height: 15),
                          ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: Colors.black,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.all(18),
                            ),

                            onPressed: _procesando ? null : cerrarSesion,

                            icon: const Icon(Icons.logout),

                            label: Text(
                              _cerrandoSesion
                                  ? 'Cerrando sesión...'
                                  : 'Cerrar sesión',
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
    );
  }
}
