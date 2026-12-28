import 'inscripciones_admin.dart';
import 'recargas_admin.dart';
import 'firebase_conexiones.dart';
import 'evidencias_servicio_widget.dart';

import 'package:material_ui/material_ui.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'mapa_mensajeros_admin.dart';
import 'finanzas_admin.dart';
import 'gestion_mensajeros.dart';
import 'chat_moderacion_admin.dart';

class PanelAdmin extends StatelessWidget {
  const PanelAdmin({super.key});

  static const String adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

  Color colorEstado(String estado) {
    switch (estado) {
      case 'pendiente':
        return Colors.orange;
      case 'asignado':
        return Colors.blue;
      case 'recogido':
        return Colors.purple;
      case 'en camino':
        return Colors.indigo;
      case 'entregado':
        return Colors.green;
      case 'cancelado':
        return Colors.red;
      default:
        return Colors.grey;
    }
  }

  Future<void> cambiarEstado(
    BuildContext context,
    String id,
    String estado,
  ) async {
    try {
      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'cambiarEstadoServicioAdmin',
      );

      await funcion.call({'servicioId': id, 'nuevoEstado': estado});

      if (!context.mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Estado actualizado correctamente'),
          backgroundColor: Colors.green,
        ),
      );
    } on FirebaseFunctionsException catch (e) {
      if (!context.mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(e.message ?? 'No fue posible actualizar el estado'),
          backgroundColor: Colors.red,
        ),
      );
    } catch (e) {
      if (!context.mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Error al actualizar el servicio'),
          backgroundColor: Colors.red,
        ),
      );
    }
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
              child: Text('No tienes permisos de administrador'),
            ),
          );
        }

        return Scaffold(
          backgroundColor: const Color(0xFFF5F5F5),
          appBar: AppBar(
            backgroundColor: Colors.black,
            foregroundColor: Colors.white,
            title: const Text('STUDIO 70 | ADMIN'),
            actions: [
              IconButton(
                icon: const Icon(Icons.person_add_alt_1, color: Colors.amber),
                tooltip: 'Nuevos aspirantes',
                onPressed: () {
                  if (FirebaseConexiones.auth.currentUser?.uid != adminUid) {
                    return;
                  }

                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const InscripcionesAdmin(),
                    ),
                  );
                },
              ),

              IconButton(
                icon: const Icon(
                  Icons.logout,
                  color: Colors.redAccent,
                  size: 30,
                ),
                tooltip: 'Cerrar sesión',
                onPressed: () async {
                  final confirmar = await showDialog<bool>(
                    context: context,
                    builder: (dialogContext) => AlertDialog(
                      title: const Text('Cerrar sesión'),
                      content: const Text(
                        '¿Deseas cerrar la sesión administrativa?',
                      ),
                      actions: [
                        TextButton(
                          onPressed: () =>
                              Navigator.of(dialogContext).pop(false),
                          child: const Text('Cancelar'),
                        ),
                        TextButton(
                          onPressed: () =>
                              Navigator.of(dialogContext).pop(true),
                          child: const Text('Cerrar sesión'),
                        ),
                      ],
                    ),
                  );

                  if (confirmar != true || !context.mounted) {
                    return;
                  }

                  try {
                    await FirebaseConexiones.auth.signOut();

                    await FirebaseConexiones.auth.signInAnonymously();

                    if (!context.mounted) return;

                    Navigator.of(context).popUntil((route) => route.isFirst);
                  } catch (_) {
                    if (!context.mounted) return;

                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('No fue posible completar la salida.'),
                        backgroundColor: Colors.red,
                      ),
                    );
                  }
                },
              ),
              IconButton(
                icon: const Icon(Icons.groups, color: Colors.amber, size: 30),
                tooltip: 'Gestionar mensajeros',
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (context) => const GestionMensajeros(),
                    ),
                  );
                },
              ),
              IconButton(
                icon: const Icon(
                  Icons.location_on,
                  color: Colors.amber,
                  size: 30,
                ),
                tooltip: 'Mapa de mensajeros en tiempo real',
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (context) => const MapaMensajerosAdmin(),
                    ),
                  );
                },
              ),
              IconButton(
                icon: const Icon(Icons.payments_outlined, color: Colors.amber),
                tooltip: 'Recargas de mensajeros',
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (context) => const RecargasAdmin(),
                    ),
                  );
                },
              ),

              IconButton(
                icon: const Icon(
                  Icons.account_balance_wallet,
                  color: Colors.amber,
                  size: 30,
                ),
                tooltip: 'Panel financiero',
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (context) => const FinanzasAdmin(),
                    ),
                  );
                },
              ),
            ],
          ),
          floatingActionButton: const AccesoModeracionChatAdmin(),
          body: StreamBuilder<QuerySnapshot>(
            stream: FirebaseConexiones.firestore
                .collection('solicitudes')
                .orderBy('fechaCreacion', descending: true)
                .snapshots(),
            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return Center(child: Text('Error: ${snapshot.error}'));
              }

              if (snapshot.connectionState == ConnectionState.waiting) {
                return const Center(child: CircularProgressIndicator());
              }

              final solicitudes = snapshot.data!.docs;

              if (solicitudes.isEmpty) {
                return const Center(
                  child: Text('No hay solicitudes registradas'),
                );
              }

              return Column(
                children: [
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(20),
                    color: Colors.amber,
                    child: Text(
                      'Total de solicitudes: ${solicitudes.length}',
                      style: const TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                  Expanded(
                    child: ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: solicitudes.length,
                      itemBuilder: (context, index) {
                        final documento = solicitudes[index];

                        final datos = documento.data() as Map<String, dynamic>;

                        final estado =
                            datos['estado']?.toString() ?? 'pendiente';

                        return Card(
                          margin: const EdgeInsets.only(bottom: 16),
                          elevation: 2,
                          child: Padding(
                            padding: const EdgeInsets.all(20),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  datos['nombre']?.toString() ?? 'Sin nombre',
                                  style: const TextStyle(
                                    fontSize: 22,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(height: 10),
                                Text('Código: ${documento.id}'),
                                const Divider(),
                                Text('Teléfono: ${datos['telefono'] ?? ''}'),
                                const SizedBox(height: 8),
                                Text(
                                  'Recogida: ${datos['direccionRecogida'] ?? ''}',
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  'Entrega: ${datos['direccionEntrega'] ?? ''}',
                                ),
                                const SizedBox(height: 8),
                                Text('Paquete: ${datos['descripcion'] ?? ''}'),
                                const SizedBox(height: 15),
                                Chip(
                                  backgroundColor: colorEstado(estado),
                                  label: Text(
                                    estado.toUpperCase(),
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 10),
                                EvidenciasServicioWidget(
                                  key: ValueKey(
                                    'evidencias-admin:${documento.id}',
                                  ),
                                  servicioId: documento.id,
                                  versionEvidencias: datos['versionEvidencias'],
                                ),
                                PopupMenuButton<String>(
                                  onSelected: (nuevoEstado) {
                                    cambiarEstado(
                                      context,
                                      documento.id,
                                      nuevoEstado,
                                    );
                                  },
                                  itemBuilder: (context) => [
                                    for (final opcion
                                        in (<String, List<String>>{
                                              'pendiente': ['cancelado'],
                                              'asignado': [
                                                'recogido',
                                                'cancelado',
                                              ],
                                              'recogido': ['en_camino'],
                                              'en_camino': ['entregado'],
                                              'entregado': [],
                                              'cancelado': [],
                                            }[estado] ??
                                            <String>[]))
                                      PopupMenuItem<String>(
                                        value: opcion,
                                        child: Text(
                                          opcion
                                              .replaceAll('_', ' ')
                                              .toUpperCase(),
                                        ),
                                      ),
                                  ],
                                  child: Container(
                                    padding: const EdgeInsets.all(14),
                                    decoration: BoxDecoration(
                                      color: Colors.black,
                                      borderRadius: BorderRadius.circular(10),
                                    ),
                                    child: const Text(
                                      'Cambiar estado',
                                      style: TextStyle(color: Colors.white),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                ],
              );
            },
          ),
        );
      },
    );
  }
}
