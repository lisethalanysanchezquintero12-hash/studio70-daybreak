import 'dart:async';
import 'package:flutter/material.dart';

import 'google_places_service.dart';

class BuscadorDirecciones extends StatefulWidget {
  final String titulo;
  final String ejemplo;
  final IconData icono;
  final ValueChanged<UbicacionSeleccionada?> onSeleccionada;

  const BuscadorDirecciones({
    super.key,
    required this.titulo,
    required this.ejemplo,
    required this.icono,
    required this.onSeleccionada,
  });

  @override
  State<BuscadorDirecciones> createState() =>
      _BuscadorDireccionesState();
}

class _BuscadorDireccionesState
    extends State<BuscadorDirecciones> {
  final _controller = TextEditingController();
  final _servicio = GooglePlacesService();

  Timer? _temporizador;

  List<SugerenciaDireccion> _sugerencias = [];

  UbicacionSeleccionada? _ubicacion;

  bool _buscando = false;
  bool _seleccionando = false;

  String _error = '';
  int _consultaActual = 0;

  @override
  void dispose() {
    _temporizador?.cancel();
    _controller.dispose();
    _servicio.reiniciarSesion();
    super.dispose();
  }

  void _buscar(String texto) {
    _temporizador?.cancel();

    final consulta = ++_consultaActual;

    setState(() {
      _ubicacion = null;
      _error = '';
      _sugerencias = [];
      _buscando = false;
    });

    widget.onSeleccionada(null);

    if (texto.trim().length < 3) {
      if (texto.trim().isEmpty) {
        _servicio.reiniciarSesion();
      }
      return;
    }

    _temporizador = Timer(
      const Duration(milliseconds: 500),
      () async {
        if (!mounted || consulta != _consultaActual) {
          return;
        }

        setState(() {
          _buscando = true;
        });

        try {
          final resultados =
              await _servicio.buscarDirecciones(texto);

          if (!mounted || consulta != _consultaActual) {
            return;
          }

          setState(() {
            _sugerencias = resultados;

            if (resultados.isEmpty) {
              _error = 'No encontramos direcciones.';
            }
          });
        } catch (e) {
          if (!mounted || consulta != _consultaActual) {
            return;
          }

          debugPrint('Error Google Places: $e');

          setState(() {
            _error = 'No fue posible buscar direcciones.';
          });
        } finally {
          if (mounted && consulta == _consultaActual) {
            setState(() {
              _buscando = false;
            });
          }
        }
      },
    );
  }

  Future<void> _seleccionar(
    SugerenciaDireccion sugerencia,
  ) async {
    if (_seleccionando) return;

    _temporizador?.cancel();
    _consultaActual++;

    setState(() {
      _seleccionando = true;
      _buscando = false;
      _sugerencias = [];
      _error = '';
    });

    try {
      final ubicacion =
          await _servicio.obtenerUbicacion(sugerencia);

      if (!mounted) return;

      setState(() {
        _ubicacion = ubicacion;
        _controller.text = ubicacion.direccion;
      });

      widget.onSeleccionada(ubicacion);

      FocusScope.of(context).unfocus();
    } catch (e) {
      if (!mounted) return;

      debugPrint('Error al seleccionar direccion: $e');

      setState(() {
        _ubicacion = null;
        _error = 'No fue posible obtener la ubicación.';
      });

      widget.onSeleccionada(null);
    } finally {
      if (mounted) {
        setState(() {
          _seleccionando = false;
        });
      }
    }
  }

  void _limpiar() {
    if (_seleccionando) return;

    _temporizador?.cancel();
    _consultaActual++;

    _controller.clear();
    _servicio.reiniciarSesion();

    setState(() {
      _ubicacion = null;
      _sugerencias = [];
      _buscando = false;
      _error = '';
    });

    widget.onSeleccionada(null);
  }

  Widget _mostrarSugerencias() {
    return Padding(
      padding: const EdgeInsets.only(top: 5),
      child: Material(
        color: Colors.white,
        elevation: 2,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: BorderSide(
            color: Colors.grey.shade300,
          ),
        ),
        child: Column(
          children: [
            ..._sugerencias.map(
              (sugerencia) => Column(
                children: [
                  ListTile(
                    leading: const Icon(
                      Icons.location_on_outlined,
                      color: Colors.black54,
                    ),
                    title: Text(
                      sugerencia.descripcion,
                      style: const TextStyle(
                        fontSize: 14,
                      ),
                    ),
                    trailing: const Icon(
                      Icons.chevron_right,
                      size: 20,
                    ),
                    onTap: () =>
                        _seleccionar(sugerencia),
                  ),
                  Divider(
                    height: 1,
                    color: Colors.grey.shade200,
                  ),
                ],
              ),
            ),
            const Padding(
              padding: EdgeInsets.all(10),
              child: Align(
                alignment: Alignment.centerRight,
                child: Text(
                  'Google Maps',
                  style: TextStyle(
                    fontSize: 12,
                    color: Colors.black54,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextFormField(
            controller: _controller,
            enabled: !_seleccionando,
            onChanged: _buscar,
            decoration: InputDecoration(
              labelText: widget.titulo,
              hintText: widget.ejemplo,
              prefixIcon: Icon(
                widget.icono,
                color: _ubicacion != null
                    ? Colors.green
                    : Colors.black54,
              ),
              suffixIcon: _buscando || _seleccionando
                  ? const Padding(
                      padding: EdgeInsets.all(14),
                      child: SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.amber,
                        ),
                      ),
                    )
                  : _controller.text.isNotEmpty
                      ? IconButton(
                          onPressed: _limpiar,
                          icon: const Icon(Icons.close),
                        )
                      : null,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            validator: (valor) {
              if (_ubicacion == null) {
                return 'Selecciona una dirección de la lista';
              }

              return null;
            },
          ),

          if (_sugerencias.isNotEmpty)
            _mostrarSugerencias(),

          if (_ubicacion != null)
            const Padding(
              padding: EdgeInsets.only(top: 8),
              child: Row(
                children: [
                  Icon(
                    Icons.check_circle,
                    color: Colors.green,
                    size: 18,
                  ),
                  SizedBox(width: 6),
                  Text(
                    'Ubicación seleccionada',
                    style: TextStyle(
                      color: Colors.green,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ],
              ),
            ),

          if (_error.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                _error,
                style: const TextStyle(
                  color: Colors.red,
                  fontSize: 13,
                ),
              ),
            ),
        ],
      ),
    );
  }
}