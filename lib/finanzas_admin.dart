import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'validador_financiero.dart';

class FinanzasAdmin extends StatefulWidget {
  const FinanzasAdmin({super.key});

  @override
  State<FinanzasAdmin> createState() =>
      _FinanzasAdminState();
}

class _FinanzasAdminState extends State<FinanzasAdmin> {
  static const String adminUid =
      '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

  final Color amarillo = const Color(0xFFFFC107);

  String periodo = 'Hoy';

  String formatoPrecio(num valor) {
    final texto = valor.round().toString();

    return '\$${texto.replaceAllMapped(
      RegExp(r'\B(?=(\d{3})+(?!\d))'),
      (match) => '.',
    )}';
  }

  num numero(dynamic valor) {
    return valor is num ? valor : 0;
  }

  DateTime fechaColombia(DateTime fecha) {
    return fecha.toUtc().subtract(
      const Duration(hours: 5),
    );
  }

  bool pertenecePeriodo(DateTime fecha) {
    final hoy = fechaColombia(DateTime.now());
    final fechaServicio = fechaColombia(fecha);

    final inicioHoy = DateTime.utc(
      hoy.year,
      hoy.month,
      hoy.day,
    );

    final inicioSemana = inicioHoy.subtract(
      Duration(days: hoy.weekday - 1),
    );

    final inicioMes = DateTime.utc(
      hoy.year,
      hoy.month,
      1,
    );

    if (fechaServicio.isAfter(hoy)) {
      return false;
    }

    switch (periodo) {
      case 'Hoy':
        return !fechaServicio.isBefore(inicioHoy);

      case 'Semana':
        return !fechaServicio.isBefore(inicioSemana);

      case 'Mes':
        return !fechaServicio.isBefore(inicioMes);

      default:
        return true;
    }
  }

  Widget tarjeta(
    String titulo,
    String valor,
    IconData icono,
    Color color,
  ) {
    return Card(
      color: Colors.white,
      elevation: 1,
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              icono,
              color: color,
              size: 30,
            ),

            const SizedBox(height: 12),

            Text(
              titulo,
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 14,
                color: Colors.black87,
              ),
            ),

            const SizedBox(height: 8),

            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                valor,
                style: TextStyle(
                  fontSize: 25,
                  fontWeight: FontWeight.bold,
                  color: color,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget filaEstado(
    String titulo,
    int cantidad,
    Color color,
  ) {
    return ListTile(
      leading: Icon(
        Icons.circle,
        color: color,
        size: 16,
      ),

      title: Text(titulo),

      trailing: Text(
        cantidad.toString(),
        style: const TextStyle(
          fontSize: 20,
          fontWeight: FontWeight.bold,
        ),
      ),
    );
  }

  Widget tituloSeccion(String titulo) {
    return Padding(
      padding: const EdgeInsets.only(
        top: 25,
        bottom: 12,
      ),
      child: Text(
        titulo,
        style: const TextStyle(
          fontSize: 22,
          fontWeight: FontWeight.bold,
        ),
      ),
    );
  }

  Widget controlMensajeros() {
    return StreamBuilder<
        QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance
          .collection('mensajeros')
          .snapshots(),

      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return const Card(
            child: Padding(
              padding: EdgeInsets.all(20),
              child: Text(
                'Error al consultar los mensajeros.',
              ),
            ),
          );
        }

        if (!snapshot.hasData) {
          return const Center(
            child: CircularProgressIndicator(),
          );
        }

        int disponibles = 0;
        int ocupados = 0;
        int desconectados = 0;
        int inactivos = 0;

        for (final documento in snapshot.data!.docs) {
          final datos = documento.data();

          if (datos['activo'] != true ||
              datos['rol'] != 'mensajero') {
            inactivos++;
            continue;
          }

          final servicioActual =
              datos['servicioActualId'];

          if (servicioActual != null &&
              servicioActual.toString().isNotEmpty) {
            ocupados++;
          } else if (datos['disponible'] == true) {
            disponibles++;
          } else {
            desconectados++;
          }
        }

        return Card(
          color: Colors.white,
          child: Column(
            children: [
              filaEstado(
                'Disponibles',
                disponibles,
                Colors.green,
              ),

              const Divider(height: 1),

              filaEstado(
                'Ocupados',
                ocupados,
                Colors.orange,
              ),

              const Divider(height: 1),

              filaEstado(
                'No disponibles',
                desconectados,
                Colors.grey,
              ),

              const Divider(height: 1),

              filaEstado(
                'Inactivos',
                inactivos,
                Colors.red,
              ),
            ],
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),

      builder: (context, authSnapshot) {
        if (authSnapshot.connectionState ==
            ConnectionState.waiting) {
          return const Scaffold(
            body: Center(
              child: CircularProgressIndicator(),
            ),
          );
        }

        if (authSnapshot.data?.uid != adminUid) {
          return Scaffold(
            appBar: AppBar(
              title: const Text('Acceso restringido'),
            ),
            body: const Center(
              child: Text(
                'No tienes permisos de administrador',
              ),
            ),
          );
        }

        return Scaffold(
          backgroundColor: const Color(0xFFF2F2F2),

          appBar: AppBar(
            backgroundColor: Colors.black,
            foregroundColor: Colors.white,
            title: const Text(
              'STUDIO 70 | FINANZAS',
            ),
          ),

          body: StreamBuilder<
              QuerySnapshot<Map<String, dynamic>>>(
            stream: FirebaseFirestore.instance
                .collection('solicitudes')
                .snapshots(),

            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return const Center(
                  child: Text(
                    'Error al consultar las finanzas.',
                  ),
                );
              }

              if (!snapshot.hasData) {
                return const Center(
                  child: CircularProgressIndicator(),
                );
              }

              num totalGenerado = 0;
              num comisionEmpresa = 0;
              num gananciasMensajeros = 0;

              int pendientes = 0;
              int asignados = 0;
              int recogidos = 0;
              int enCamino = 0;
              int entregados = 0;
              int cancelados = 0;
              int entregadosPeriodo = 0;
              int registrosIncompletos = 0;

              final documentos = snapshot.data!.docs;

              for (final documento in documentos) {
                final datos = documento.data();

                final estado =
                    datos['estado']?.toString() ?? '';

                switch (estado) {
                  case 'pendiente':
                    pendientes++;
                    break;

                  case 'asignado':
                    asignados++;
                    break;

                  case 'recogido':
                    recogidos++;
                    break;

                  case 'en_camino':
                  case 'en camino':
                    enCamino++;
                    break;

                  case 'entregado':
                    entregados++;
                    break;

                  case 'cancelado':
                    cancelados++;
                    break;
                }

                if (estado != 'entregado') {
                  continue;
                }

                final fecha = datos['fechaEntrega'];

                if (fecha is! Timestamp || !ValidadorFinanciero.esServicioValido(datos)) {
                  registrosIncompletos++;
                  continue;
                }

                if (!pertenecePeriodo(fecha.toDate())) {
                  continue;
                }

                entregadosPeriodo++;

                totalGenerado += numero(
                  datos['precioTotal'],
                );

                comisionEmpresa += numero(
                  datos['comisionEmpresa'],
                );

                gananciasMensajeros += numero(
                  datos['gananciaMensajero'],
                );
              }

              return Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(20),

                  child: ConstrainedBox(
                    constraints: const BoxConstraints(
                      maxWidth: 950,
                    ),

                    child: Column(
                      crossAxisAlignment:
                          CrossAxisAlignment.stretch,

                      children: [
                        CircleAvatar(
                          radius: 42,
                          backgroundColor: amarillo,
                          child: const Icon(
                            Icons.account_balance_wallet,
                            size: 42,
                            color: Colors.black,
                          ),
                        ),

                        const SizedBox(height: 18),

                        const Text(
                          'Panel financiero',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 28,
                            fontWeight: FontWeight.bold,
                          ),
                        ),

                        const SizedBox(height: 8),

                        const Text(
                          'Control de ingresos y operaciones',
                          textAlign: TextAlign.center,
                        ),

                        const SizedBox(height: 25),

                        Wrap(
                          alignment: WrapAlignment.center,
                          spacing: 10,
                          runSpacing: 10,

                          children: [
                            for (final opcion in [
                              'Hoy',
                              'Semana',
                              'Mes',
                              'Total',
                            ])
                              ChoiceChip(
                                label: Text(opcion),

                                selected: periodo == opcion,

                                selectedColor: amarillo,

                                onSelected: (seleccionado) {
                                  if (seleccionado) {
                                    setState(() {
                                      periodo = opcion;
                                    });
                                  }
                                },
                              ),
                          ],
                        ),

                        tituloSeccion(
                          'Resumen financiero',
                        ),

                        GridView.extent(
                          maxCrossAxisExtent: 450,
                          mainAxisExtent: 165,
                          crossAxisSpacing: 10,
                          mainAxisSpacing: 10,
                          shrinkWrap: true,
                          physics:
                              const NeverScrollableScrollPhysics(),

                          children: [
                            tarjeta(
                              'Total generado',
                              formatoPrecio(totalGenerado),
                              Icons.payments_outlined,
                              Colors.black87,
                            ),

                            tarjeta(
                              'Comisión Studio 70',
                              formatoPrecio(comisionEmpresa),
                              Icons.trending_up,
                              Colors.green,
                            ),

                            tarjeta(
                              'Ganancias mensajeros',
                              formatoPrecio(
                                gananciasMensajeros,
                              ),
                              Icons.delivery_dining,
                              Colors.blue,
                            ),

                            tarjeta(
                              'Servicios entregados',
                              entregadosPeriodo.toString(),
                              Icons.check_circle_outline,
                              Colors.green,
                            ),
                          ],
                        ),

                        const SizedBox(height: 15),

                        const Card(
                          color: Color(0xFFFFF3CD),
                          child: Padding(
                            padding: EdgeInsets.all(15),
                            child: Text(
                              'Estos valores corresponden a '
                              'servicios finalizados. No representan '
                              'necesariamente dinero recaudado.',
                              textAlign: TextAlign.center,
                            ),
                          ),
                        ),

                        if (registrosIncompletos > 0)
                          Card(
                            color: const Color(0xFFFFF3CD),
                            child: Padding(
                              padding: const EdgeInsets.all(15),
                              child: Text(
                                '$registrosIncompletos servicios '
                                'entregados no tienen información '
                                'financiera o fecha de entrega '
                                'completa y fueron excluidos '
                                'del resumen financiero.',
                              ),
                            ),
                          ),

                        tituloSeccion(
                          'Control de operaciones',
                        ),

                        Card(
                          color: Colors.white,

                          child: Column(
                            children: [
                              filaEstado(
                                'Total de solicitudes',
                                documentos.length,
                                Colors.black,
                              ),

                              const Divider(height: 1),

                              filaEstado(
                                'Pendientes',
                                pendientes,
                                Colors.orange,
                              ),

                              const Divider(height: 1),

                              filaEstado(
                                'Asignados',
                                asignados,
                                Colors.blue,
                              ),

                              const Divider(height: 1),

                              filaEstado(
                                'Paquetes recogidos',
                                recogidos,
                                Colors.purple,
                              ),

                              const Divider(height: 1),

                              filaEstado(
                                'En camino',
                                enCamino,
                                Colors.indigo,
                              ),

                              const Divider(height: 1),

                              filaEstado(
                                'Entregados',
                                entregados,
                                Colors.green,
                              ),

                              const Divider(height: 1),

                              filaEstado(
                                'Cancelados',
                                cancelados,
                                Colors.red,
                              ),
                            ],
                          ),
                        ),

                        tituloSeccion(
                          'Control de mensajeros',
                        ),

                        controlMensajeros(),

                        const SizedBox(height: 25),

                        ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: Colors.black,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.all(18),
                          ),

                          onPressed: () {
                            Navigator.of(context).pop();
                          },

                          icon: const Icon(
                            Icons.arrow_back,
                          ),

                          label: const Text(
                            'Volver al panel administrativo',
                          ),
                        ),

                        const SizedBox(height: 20),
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
