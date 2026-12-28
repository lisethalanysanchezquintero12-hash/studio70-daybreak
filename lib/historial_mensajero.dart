import 'chat_servicio.dart';
import 'firebase_conexiones.dart';

import 'dart:async';

import 'package:flutter/material.dart';

import 'package:cloud_firestore/cloud_firestore.dart';

import 'validador_financiero.dart';
import 'periodos_financieros.dart';

class HistorialMensajero extends StatefulWidget {
  const HistorialMensajero({super.key});

  @override
  State<HistorialMensajero> createState() => _HistorialMensajeroState();
}

class _HistorialMensajeroState extends State<HistorialMensajero>
    with WidgetsBindingObserver {
  Timer? _temporizador;

  Stream<QuerySnapshot<Map<String, dynamic>>>? _streamServicios;

  String? _diaActual;

  String _obtenerDiaColombia() {
    final fecha = horaColombia(DateTime.now());

    return '${fecha.year}-${fecha.month}-${fecha.day}';
  }

  @override
  void initState() {
    super.initState();

    WidgetsBinding.instance.addObserver(this);

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario != null && !usuario.isAnonymous) {
      _streamServicios = FirebaseConexiones.firestore
          .collection('solicitudes')
          .where('mensajeroId', isEqualTo: usuario.uid)
          .where('estado', isEqualTo: 'entregado')
          .snapshots();
    }

    _diaActual = _obtenerDiaColombia();

    _temporizador = Timer.periodic(
      const Duration(seconds: 30),
      (_) => _verificarCambioDeDia(),
    );
  }

  void _verificarCambioDeDia() {
    if (!mounted) return;

    final nuevoDia = _obtenerDiaColombia();

    if (nuevoDia != _diaActual) {
      setState(() {
        _diaActual = nuevoDia;
      });
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _verificarCambioDeDia();
    }
  }

  @override
  void dispose() {
    _temporizador?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  static const Color amarillo = Color(0xFFFFC107);

  // FORMATO DE PRECIOS

  String formatoPrecio(num valor) {
    final texto = valor.round().toString().replaceAllMapped(
      RegExp(r'(\d)(?=(\d{3})+(?!\d))'),
      (match) => '${match[1]}.',
    );

    return '\$$texto';
  }

  // HORA DE COLOMBIA

  DateTime horaColombia(DateTime fecha) {
    return PeriodosFinancieros.horaColombia(fecha);
  }

  // FORMATO DE FECHA

  String formatoFecha(dynamic valor) {
    if (valor is! Timestamp) {
      return 'Fecha no disponible';
    }

    final fecha = horaColombia(valor.toDate());

    final dia = fecha.day.toString().padLeft(2, '0');
    final mes = fecha.month.toString().padLeft(2, '0');
    final hora = fecha.hour.toString().padLeft(2, '0');
    final minuto = fecha.minute.toString().padLeft(2, '0');

    return '$dia/$mes/${fecha.year} - $hora:$minuto';
  }

  // OBTENER GANANCIA

  num obtenerGanancia(Map<String, dynamic> datos) {
    final valor = datos['gananciaMensajero'];

    return valor is num ? valor : 0;
  }

  // TARJETA DE GANANCIAS

  Widget tarjetaGanancia(String titulo, num valor, IconData icono) {
    return Card(
      color: Colors.white,
      child: Padding(
        padding: const EdgeInsets.all(16),

        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,

          children: [
            Icon(icono, color: amarillo, size: 32),

            const SizedBox(height: 10),

            SizedBox(
              height: 44,
              child: Center(
                child: Text(
                  titulo,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 13),
                ),
              ),
            ),

            const SizedBox(height: 8),

            FittedBox(
              fit: BoxFit.scaleDown,

              child: Text(
                formatoPrecio(valor),

                style: const TextStyle(
                  color: Colors.green,
                  fontSize: 25,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  // TARJETA DE SERVICIO ENTREGADO

  Widget tarjetaServicio(String servicioId, Map<String, dynamic> datos) {
    final distancia = datos['distanciaKm'];

    return Card(
      color: Colors.white,
      margin: const EdgeInsets.only(bottom: 15),

      child: Padding(
        padding: const EdgeInsets.all(18),

        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,

          children: [
            Row(
              children: [
                const Icon(Icons.check_circle, color: Colors.green, size: 35),

                const SizedBox(width: 10),

                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,

                    children: [
                      const Text(
                        'Servicio entregado',

                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                        ),
                      ),

                      const SizedBox(height: 4),

                      Text(
                        formatoFecha(datos['fechaEntrega']),

                        style: const TextStyle(
                          color: Colors.grey,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ),
                ),

                Text(
                  '+${formatoPrecio(obtenerGanancia(datos))}',

                  style: const TextStyle(
                    fontSize: 19,
                    color: Colors.green,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ],
            ),

            const Divider(height: 30),

            ListTile(
              contentPadding: EdgeInsets.zero,

              leading: const Icon(Icons.location_on, color: Colors.green),

              title: const Text('Recogida'),

              subtitle: Text(
                datos['direccionRecogida']?.toString() ?? 'No disponible',
              ),
            ),

            ListTile(
              contentPadding: EdgeInsets.zero,

              leading: const Icon(Icons.flag, color: Colors.red),

              title: const Text('Entrega'),

              subtitle: Text(
                datos['direccionEntrega']?.toString() ?? 'No disponible',
              ),
            ),

            ListTile(
              contentPadding: EdgeInsets.zero,

              leading: const Icon(Icons.route),

              title: const Text('Distancia recorrida'),

              subtitle: Text(
                distancia is num
                    ? '${distancia.toStringAsFixed(2)} km'
                    : 'No disponible',
              ),
            ),

            const Divider(),

            if (ChatServicioFirebase.disponible &&
                datos['mensajeroId'] ==
                    FirebaseConexiones.auth.currentUser?.uid &&
                datos['estado'] == 'entregado')
              AccesoChatServicio(
                key: ValueKey('chat:historial:$servicioId'),
                servicioId: servicioId,
                rol: 'mensajero',
                estadoServicio: 'entregado',
              ),
            Text(
              'Código: $servicioId',

              style: const TextStyle(fontSize: 12, color: Colors.grey),
            ),
          ],
        ),
      ),
    );
  }

  // PANTALLA PRINCIPAL

  @override
  Widget build(BuildContext context) {
    final usuario = FirebaseConexiones.auth.currentUser;

    return Scaffold(
      backgroundColor: const Color(0xFFF2F2F2),

      appBar: AppBar(
        title: const Text('STUDIO 70 | MIS GANANCIAS'),
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
      ),

      body: usuario == null || usuario.isAnonymous
          ? const Center(child: Text('Debes iniciar sesión'))
          : StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: _streamServicios,

              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return Center(
                    child: SingleChildScrollView(
                      padding: EdgeInsets.fromLTRB(
                        20,
                        20,
                        20,
                        20 + MediaQuery.paddingOf(context).bottom,
                      ),

                      child: SelectableText(
                        'No fue posible cargar el historial.\n'
                        '${snapshot.error}',

                        textAlign: TextAlign.center,
                      ),
                    ),
                  );
                }

                if (snapshot.connectionState == ConnectionState.waiting) {
                  return const Center(child: CircularProgressIndicator());
                }

                final instanteActual = DateTime.now();

                final documentos = [
                  ...?snapshot.data?.docs.where(
                    (doc) => ValidadorFinanciero.esServicioValido(
                      doc.data(),
                      ahora: instanteActual,
                    ),
                  ),
                ];

                // ORDENAR SERVICIOS POR FECHA

                documentos.sort((a, b) {
                  final fechaA = a.data()['fechaEntrega'];
                  final fechaB = b.data()['fechaEntrega'];

                  final tiempoA = fechaA is Timestamp
                      ? fechaA.millisecondsSinceEpoch
                      : 0;

                  final tiempoB = fechaB is Timestamp
                      ? fechaB.millisecondsSinceEpoch
                      : 0;

                  return tiempoB.compareTo(tiempoA);
                });

                // CALCULAR PERIODOS FINANCIEROS

                final periodos = PeriodosFinancieros.calcular(
                  documentos.map((documento) => documento.data()),
                  ahora: instanteActual,
                );

                final gananciasHoy = periodos.hoy;
                final gananciasSemana = periodos.semana;
                final gananciasMes = periodos.mes;
                final gananciasTotal = periodos.acumulado;

                return SafeArea(
                  top: false,
                  child: Center(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.all(20),

                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 700),

                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,

                          children: [
                            const CircleAvatar(
                              radius: 40,
                              backgroundColor: amarillo,

                              child: Icon(
                                Icons.account_balance_wallet,
                                size: 42,
                                color: Colors.black,
                              ),
                            ),

                            const SizedBox(height: 15),

                            const Text(
                              'Mis ganancias',

                              textAlign: TextAlign.center,

                              style: TextStyle(
                                fontSize: 27,
                                fontWeight: FontWeight.bold,
                              ),
                            ),

                            const SizedBox(height: 8),

                            const Text(
                              'Consulta tus ingresos por '
                              'servicios finalizados.',

                              textAlign: TextAlign.center,
                            ),

                            const SizedBox(height: 20),

                            LayoutBuilder(
                              builder: (context, constraints) {
                                final columnas = constraints.maxWidth < 260
                                    ? 1
                                    : 2;

                                const espacio = 8.0;

                                final anchoTarjeta =
                                    (constraints.maxWidth -
                                        espacio * (columnas - 1)) /
                                    columnas;

                                return Wrap(
                                  spacing: espacio,
                                  runSpacing: espacio,
                                  children: [
                                    SizedBox(
                                      width: anchoTarjeta,
                                      child: tarjetaGanancia(
                                        'Ganancias de hoy',
                                        gananciasHoy,
                                        Icons.today,
                                      ),
                                    ),
                                    SizedBox(
                                      width: anchoTarjeta,
                                      child: tarjetaGanancia(
                                        'Esta semana',
                                        gananciasSemana,
                                        Icons.date_range,
                                      ),
                                    ),
                                    SizedBox(
                                      width: anchoTarjeta,
                                      child: tarjetaGanancia(
                                        'Este mes',
                                        gananciasMes,
                                        Icons.calendar_month,
                                      ),
                                    ),
                                    SizedBox(
                                      width: anchoTarjeta,
                                      child: tarjetaGanancia(
                                        'Ganancias acumuladas',
                                        gananciasTotal,
                                        Icons.trending_up,
                                      ),
                                    ),
                                  ],
                                );
                              },
                            ),

                            const SizedBox(height: 20),

                            Card(
                              color: Colors.white,

                              child: ListTile(
                                contentPadding: const EdgeInsets.all(18),

                                leading: const Icon(
                                  Icons.inventory_2,
                                  color: Colors.green,
                                  size: 35,
                                ),

                                title: const Text(
                                  'Servicios entregados',

                                  style: TextStyle(fontWeight: FontWeight.bold),
                                ),

                                subtitle: const Text(
                                  'Total de servicios finalizados',
                                ),

                                trailing: Text(
                                  '${documentos.length}',

                                  style: const TextStyle(
                                    fontSize: 30,
                                    fontWeight: FontWeight.bold,
                                    color: Colors.green,
                                  ),
                                ),
                              ),
                            ),

                            const SizedBox(height: 25),

                            const Text(
                              'Historial de servicios',

                              style: TextStyle(
                                fontSize: 22,
                                fontWeight: FontWeight.bold,
                              ),
                            ),

                            const SizedBox(height: 15),

                            if (documentos.isEmpty)
                              const Card(
                                child: Padding(
                                  padding: EdgeInsets.all(30),

                                  child: Column(
                                    children: [
                                      Icon(
                                        Icons.history,
                                        size: 55,
                                        color: Colors.grey,
                                      ),

                                      SizedBox(height: 15),

                                      Text(
                                        'Todavía no tienes '
                                        'servicios entregados.',

                                        textAlign: TextAlign.center,
                                      ),
                                    ],
                                  ),
                                ),
                              )
                            else
                              ...documentos.map(
                                (documento) => tarjetaServicio(
                                  documento.id,
                                  documento.data(),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
    );
  }
}
