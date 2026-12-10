import 'identidad_mensajero_rastreo.dart';
import 'firebase_conexiones.dart';

import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';

import 'mapa_rastreo_cliente.dart';

class RastrearEnvio extends StatefulWidget {
  const RastrearEnvio({super.key});

  @override
  State<RastrearEnvio> createState() => _RastrearEnvioState();
}

class _RastrearEnvioState extends State<RastrearEnvio> {
  final _codigoController = TextEditingController();

  String? _codigo;
  String? _mensaje;

  final List<String> _estados = [
    'pendiente',
    'asignado',
    'recogido',
    'en camino',
    'entregado',
  ];

  final List<String> _titulos = [
    'Solicitud recibida',
    'Mensajero asignado',
    'Paquete recogido',
    'En camino',
    'Entregado',
  ];

  final List<IconData> _iconos = [
    Icons.receipt_long,
    Icons.delivery_dining,
    Icons.inventory_2,
    Icons.local_shipping,
    Icons.check_circle,
  ];

  @override
  void dispose() {
    _codigoController.dispose();
    super.dispose();
  }

  void buscarEnvio() {
    final codigo = _codigoController.text.trim();

    FocusScope.of(context).unfocus();

    setState(() {
      _codigo = null;
      _mensaje = null;

      if (codigo.isEmpty || codigo.contains('/')) {
        _mensaje = 'Ingresa un código de solicitud válido.';
      } else if (FirebaseConexiones.auth.currentUser == null) {
        _mensaje = 'No tienes una sesión activa.';
      } else {
        _codigo = codigo;
      }
    });
  }

  Widget mostrarEstado(Map<String, dynamic> datos) {
    final estado = (datos['estado'] ?? 'pendiente')
        .toString()
        .toLowerCase()
        .replaceAll('_', ' ');

    final posicion = _estados.indexOf(estado);

    return Card(
      margin: const EdgeInsets.only(top: 25),
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Información del envío',
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 15),

            Text('Código: $_codigo'),

            const Divider(height: 35),

            const Text(
              'Estado actual',
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
            ),

            const SizedBox(height: 15),

            if (estado == 'cancelado')
              const ListTile(
                leading: Icon(Icons.cancel, color: Colors.red, size: 40),
                title: Text(
                  'ENVÍO CANCELADO',
                  style: TextStyle(
                    color: Colors.red,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              )
            else if (posicion == -1)
              Text('Estado: $estado')
            else
              ...List.generate(_estados.length, (index) {
                final completado = index < posicion;
                final actual = index == posicion;

                final color = actual
                    ? Colors.blue
                    : completado
                    ? Colors.green
                    : Colors.grey;

                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: CircleAvatar(
                    backgroundColor: color,
                    child: Icon(
                      completado ? Icons.check : _iconos[index],
                      color: Colors.white,
                    ),
                  ),
                  title: Text(
                    _titulos[index],
                    style: TextStyle(
                      fontWeight: actual ? FontWeight.bold : FontWeight.normal,
                      color: color,
                    ),
                  ),
                  subtitle: Text(
                    actual
                        ? 'Estado actual'
                        : completado
                        ? 'Completado'
                        : 'Pendiente',
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.grey[100],

      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: const Text('STUDIO 70 | RASTREO'),
      ),

      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(25),

          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 550),

            child: Column(
              children: [
                const CircleAvatar(
                  radius: 50,
                  backgroundColor: Colors.amber,
                  child: Icon(
                    Icons.local_shipping,
                    size: 50,
                    color: Colors.black,
                  ),
                ),

                const SizedBox(height: 25),

                const Text(
                  'Rastrear mi envío',
                  style: TextStyle(fontSize: 30, fontWeight: FontWeight.bold),
                ),

                const SizedBox(height: 10),

                const Text(
                  'Consulta el estado de tu servicio',
                  textAlign: TextAlign.center,
                ),

                const SizedBox(height: 30),

                TextField(
                  controller: _codigoController,
                  autocorrect: false,
                  enableSuggestions: false,
                  onSubmitted: (_) => buscarEnvio(),
                  decoration: InputDecoration(
                    labelText: 'Código de solicitud',
                    hintText: 'Ingresa tu código',
                    prefixIcon: const Icon(Icons.qr_code),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),

                const SizedBox(height: 20),

                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: Colors.amber,
                    foregroundColor: Colors.black,
                    minimumSize: const Size(double.infinity, 55),
                  ),
                  onPressed: buscarEnvio,
                  icon: const Icon(Icons.search),
                  label: const Text('Consultar envío'),
                ),

                if (_mensaje != null)
                  Padding(
                    padding: const EdgeInsets.all(15),
                    child: Text(
                      _mensaje!,
                      style: const TextStyle(color: Colors.red),
                    ),
                  ),

                if (_codigo != null)
                  StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
                    key: ValueKey(_codigo),

                    stream: FirebaseConexiones.firestore
                        .collection('rastreo')
                        .doc(_codigo!)
                        .snapshots(),

                    builder: (context, snapshot) {
                      if (snapshot.hasError) {
                        return Padding(
                          padding: const EdgeInsets.all(20),
                          child: Text(
                            'Error: ${snapshot.error}',
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: Colors.red),
                          ),
                        );
                      }

                      if (snapshot.connectionState == ConnectionState.waiting) {
                        return const Padding(
                          padding: EdgeInsets.all(25),
                          child: CircularProgressIndicator(),
                        );
                      }

                      if (!snapshot.hasData || !snapshot.data!.exists) {
                        return const Padding(
                          padding: EdgeInsets.all(20),
                          child: Text('No encontramos la solicitud.'),
                        );
                      }

                      return Column(
                        children: [
                          mostrarEstado(snapshot.data!.data()!),
                          if (!snapshot.data!.metadata.isFromCache &&
                              !snapshot.data!.metadata.hasPendingWrites &&
                              const [
                                'asignado',
                                'recogido',
                                'en_camino',
                              ].contains(snapshot.data!.data()!['estado']))
                            IdentidadMensajeroRastreo(
                              key: ValueKey(
                                '${FirebaseConexiones.auth.currentUser?.uid}:'
                                '${_codigo!}:'
                                '${snapshot.data!.data()!['mensajeroId']}:'
                                '${snapshot.data!.data()!['estado']}',
                              ),
                              servicioId: _codigo!,
                            ),

                          MapaRastreoCliente(
                            key: ValueKey(_codigo),
                            codigo: _codigo!,
                          ),
                        ],
                      );
                    },
                  ),

                const SizedBox(height: 30),

                const Text(
                  'Tu envío, nuestro compromiso.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.grey),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
