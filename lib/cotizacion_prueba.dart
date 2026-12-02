import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';

class CotizacionPrueba extends StatefulWidget {
  const CotizacionPrueba({super.key});

  @override
  State<CotizacionPrueba> createState() =>
      _CotizacionPruebaState();
}

class _CotizacionPruebaState
    extends State<CotizacionPrueba> {

  bool _cargando = false;
  String _error = '';
  Map<String, dynamic>? _resultado;

  Future<void> cotizarServicio() async {
    setState(() {
      _cargando = true;
      _error = '';
      _resultado = null;
    });

    try {
      final funciones = FirebaseFunctions.instanceFor(
        region: 'us-central1',
      );

      final funcion = funciones.httpsCallable(
        'cotizarServicio',
      );

      final respuesta = await funcion.call({
        'origen': {
          'latitud': 6.2442,
          'longitud': -75.5812,
        },
        'destino': {
          'latitud': 6.1700,
          'longitud': -75.5870,
        },
      });

      if (!mounted) return;

      setState(() {
        _resultado = Map<String, dynamic>.from(
          respuesta.data as Map,
        );
      });
    } on FirebaseFunctionsException catch (e) {
      if (!mounted) return;

      setState(() {
        _error = '${e.code}: ${e.message}';
      });
    } catch (e) {
      if (!mounted) return;

      setState(() {
        _error = e.toString();
      });
    } finally {
      if (mounted) {
        setState(() {
          _cargando = false;
        });
      }
    }
  }

  String dinero(dynamic valor) {
    final numero = (valor as num).round();

    final texto = numero.toString().replaceAllMapped(
      RegExp(r'\B(?=(\d{3})+(?!\d))'),
      (match) => '.',
    );

    return '\$$texto COP';
  }

  Widget dato(String titulo, String valor) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Flexible(
            child: Text(
              titulo,
              style: const TextStyle(fontSize: 15),
            ),
          ),
          const SizedBox(width: 10),
          Flexible(
            child: Text(
              valor,
              textAlign: TextAlign.right,
              style: const TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.bold,
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final resultado = _resultado;

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: const Text('Cotización STUDIO 70'),
      ),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(25),
          child: ConstrainedBox(
            constraints: const BoxConstraints(
              maxWidth: 500,
            ),
            child: Column(
              children: [
                const Icon(
                  Icons.delivery_dining,
                  size: 80,
                  color: Colors.amber,
                ),

                const SizedBox(height: 20),

                const Text(
                  'Prueba de cotización',
                  style: TextStyle(
                    fontSize: 26,
                    fontWeight: FontWeight.bold,
                  ),
                ),

                const SizedBox(height: 15),

                const Text(
                  'Origen: Medellín',
                  style: TextStyle(fontSize: 18),
                ),

                const Text(
                  'Destino: Envigado',
                  style: TextStyle(fontSize: 18),
                ),

                const SizedBox(height: 25),

                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: Colors.amber,
                    foregroundColor: Colors.black,
                    minimumSize: const Size(280, 55),
                  ),
                  onPressed: _cargando
                      ? null
                      : cotizarServicio,
                  icon: const Icon(Icons.calculate),
                  label: const Text(
                    'Calcular cotización',
                  ),
                ),

                const SizedBox(height: 25),

                if (_cargando)
                  const CircularProgressIndicator(
                    color: Colors.amber,
                  ),

                if (_error.isNotEmpty)
                  Text(
                    _error,
                    style: const TextStyle(
                      color: Colors.red,
                    ),
                  ),

                if (resultado != null)
                  Card(
                    elevation: 3,
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        children: [
                          const Text(
                            'COTIZACIÓN EXITOSA',
                            style: TextStyle(
                              color: Colors.green,
                              fontWeight: FontWeight.bold,
                              fontSize: 20,
                            ),
                          ),

                          const Divider(),

                          dato(
                            'Distancia real',
                            '${(resultado['distanciaKm'] as num).toStringAsFixed(2)} km',
                          ),

                          dato(
                            'Tiempo estimado',
                            resultado['duracion'] == null
                                ? 'No disponible'
                                : '${((double.tryParse(resultado['duracion'].toString().replaceAll('s', '')) ?? 0) / 60).ceil()} min',
                          ),

                          const Divider(),

                          dato(
                            'Precio total',
                            dinero(
                              resultado['precioTotal'],
                            ),
                          ),

                          dato(
                            'Comisión STUDIO 70',
                            dinero(
                              resultado['comisionEmpresa'],
                            ),
                          ),

                          dato(
                            'Ganancia mensajero',
                            dinero(
                              resultado['gananciaMensajero'],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}