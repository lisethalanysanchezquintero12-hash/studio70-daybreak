import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import 'firebase_conexiones.dart';
import 'servicio_documental.dart';

class DocumentacionAdmin extends StatefulWidget {
  final String mensajeroId;
  final String nombre;

  const DocumentacionAdmin({
    super.key,
    required this.mensajeroId,
    required this.nombre,
  });

  @override
  State<DocumentacionAdmin> createState() => _DocumentacionAdminState();
}

class _DocumentacionAdminState extends State<DocumentacionAdmin> {
  static const adminUid = '0kNQGzNnWnSGykVKbHrvgGTA1KR2';

  static const amarillo = Color(0xFFFFC107);

  static const titulos = <String, String>{
    'foto_perfil': 'Fotografia de perfil',
    'cedula_frontal': 'Cedula - Parte frontal',
    'cedula_trasera': 'Cedula - Parte trasera',
    'licencia_conduccion': 'Licencia de conduccion',
    'tarjeta_propiedad': 'Tarjeta de propiedad',
    'soat': 'SOAT',
    'tecnomecanica': 'Revision tecnomecanica',
  };

  Map<String, Map<String, dynamic>> _documentos = {};

  StreamSubscription<dynamic>? _suscripcion;

  bool _cargando = true;
  bool _visualizando = false;
  bool _sesionInvalidada = false;

  String? _error;
  String? _tituloImagen;

  ui.Image? _imagen;

  int _generacion = 0;
  DialogRoute<bool>? _rutaRevision;

  void _cerrarDialogoRevision() {
    final ruta = _rutaRevision;
    _rutaRevision = null;

    if (ruta == null) return;

    WidgetsBinding.instance.addPostFrameCallback((_) {
      final navegador = ruta.navigator;

      if (navegador != null && ruta.isActive) {
        navegador.removeRoute(ruta);
      }
    });

    WidgetsBinding.instance.ensureVisualUpdate();
  }

  bool get sesionValida {
    final usuario = FirebaseConexiones.auth.currentUser;

    return mounted &&
        !_sesionInvalidada &&
        FirebaseConexiones.documentacionHabilitada &&
        usuario != null &&
        !usuario.isAnonymous &&
        usuario.uid == adminUid;
  }

  @override
  void initState() {
    super.initState();

    _suscripcion = FirebaseConexiones.auth.authStateChanges().listen(
      (usuario) {
        if (usuario == null ||
            usuario.isAnonymous ||
            usuario.uid != adminUid) {
          _invalidarSesionAdministrativa();
        }
      },
      onError: (Object _) {
        _invalidarSesionAdministrativa();
      },
      onDone: _invalidarSesionAdministrativa,
    );

    consultar();
  }

  void _liberarImagen() {
    _imagen?.dispose();
    _imagen = null;
    _tituloImagen = null;
  }

  @override
  void dispose() {
    _generacion++;
    _cerrarDialogoRevision();
    _suscripcion?.cancel();
    _liberarImagen();
    super.dispose();
  }

  void _invalidarSesionAdministrativa() {
    if (!mounted || _sesionInvalidada) return;

    _generacion++;
    _cerrarDialogoRevision();

    setState(() {
      _sesionInvalidada = true;
      _revisando = false;
      _documentos = {};
      _cargando = false;
      _visualizando = false;
      _error = null;
      _liberarImagen();
    });
  }

  bool _consultaEnCurso = false;

  Future<void> consultar() async {
    if (!sesionValida || _consultaEnCurso || _visualizando || _revisando) {
      return;
    }

    _consultaEnCurso = true;

    final generacion = ++_generacion;

    setState(() {
      _cargando = true;
      _error = null;
      _documentos = {};
      _liberarImagen();
    });

    try {
      final documentos = await ServicioDocumental.consultarDocumentos(
        mensajeroId: widget.mensajeroId,
      );

      if (!sesionValida || generacion != _generacion) {
        return;
      }

      setState(() {
        _documentos = documentos;
      });
    } catch (error) {
      if (!sesionValida || generacion != _generacion) {
        return;
      }

      setState(() {
        _error = ServicioDocumental.mensajeErrorLectura(error);
      });
    } finally {
      _consultaEnCurso = false;

      if (sesionValida && generacion == _generacion) {
        setState(() {
          _cargando = false;
        });
      }
    }
  }

  Future<void> visualizar(String tipo, String versionId) async {
    if (!sesionValida || _visualizando || _cargando || _revisando) {
      return;
    }

    final generacion = ++_generacion;

    setState(() {
      _visualizando = true;
      _liberarImagen();
    });

    ui.Codec? codec;
    ui.Image? imagenTemporal;

    try {
      final bytes = await ServicioDocumental.obtenerDocumentoPrivado(
        mensajeroId: widget.mensajeroId,
        tipo: tipo,
        versionId: versionId,
      );

      if (!sesionValida || generacion != _generacion) {
        bytes.fillRange(0, bytes.length, 0);
        return;
      }

      try {
        codec = await ui.instantiateImageCodec(bytes);
      } finally {
        bytes.fillRange(0, bytes.length, 0);
      }

      if (!sesionValida || generacion != _generacion) {
        return;
      }

      final cuadro = await codec.getNextFrame();

      imagenTemporal = cuadro.image;

      if (!sesionValida || generacion != _generacion) {
        return;
      }

      setState(() {
        _imagen = imagenTemporal;
        imagenTemporal = null;
        _tituloImagen = titulos[tipo];
      });
    } catch (error) {
      if (sesionValida && generacion == _generacion) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              ServicioDocumental.mensajeErrorLectura(
                error,
                visualizacion: true,
              ),
            ),
          ),
        );
      }
    } finally {
      codec?.dispose();
      imagenTemporal?.dispose();

      if (sesionValida && generacion == _generacion) {
        setState(() {
          _visualizando = false;
        });
      }
    }
  }

  bool _revisando = false;

  bool puedeRevisar(String tipo, String versionId, String decision) {
    if (!sesionValida ||
        _revisando ||
        _cargando ||
        _consultaEnCurso ||
        _visualizando ||
        _imagen != null ||
        _error != null ||
        !const ['aprobar', 'rechazar'].contains(decision)) {
      return false;
    }

    final documento = _documentos[tipo];

    if (documento == null ||
        documento['existe'] != true ||
        documento['versionId'] != versionId ||
        documento['estado'] != 'pendiente' ||
        documento['estadoAlmacenamiento'] != 'almacenado') {
      return false;
    }

    if (decision == 'aprobar' && documento['vigente'] != true) {
      return false;
    }

    return true;
  }

  Future<void> revisar(String tipo, String versionId, String decision) async {
    if (!puedeRevisar(tipo, versionId, decision)) {
      return;
    }

    final generacion = ++_generacion;
    final aprobacion = decision == 'aprobar';

    setState(() {
      _revisando = true;
    });

    var solicitudEnviada = false;
    String? mensaje;

    try {
      var motivo = '';

      final formulario = GlobalKey<FormState>();

      final navegador = Navigator.of(
        context,
        rootNavigator: true,
      );

      final rutaRevision = DialogRoute<bool>(
        context: context,
        barrierDismissible: false,
        builder: (contextoDialogo) {
          if (!sesionValida || generacion != _generacion) {
            return const SizedBox.shrink();
          }

          return AlertDialog(
            title: Text(
              aprobacion ? 'Confirmar aprobacion' : 'Rechazar documento',
            ),
            content: SingleChildScrollView(
              child: Form(
                key: formulario,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Mensajero: ${widget.nombre}'),
                    const SizedBox(height: 8),
                    Text('Documento: ${titulos[tipo]}'),
                    const SizedBox(height: 16),
                    Text(
                      aprobacion
                          ? 'Confirma que revisaste el documento y '
                                'que cumple los requisitos.'
                          : 'Indica claramente por que el documento '
                                'debe corregirse.',
                    ),
                    if (!aprobacion) ...[
                      const SizedBox(height: 16),
                      TextFormField(
                        maxLength: 300,
                        maxLines: 3,
                        decoration: const InputDecoration(
                          labelText: 'Motivo del rechazo',
                          border: OutlineInputBorder(),
                        ),
                        onChanged: (valor) {
                          if (sesionValida && generacion == _generacion) {
                            motivo = valor;
                          } else {
                            motivo = '';
                          }
                        },
                        validator: (valor) {
                          final texto = valor ?? '';

                          if (texto.length > 300 ||
                              texto.trim().length < 5 ||
                              RegExp(r'[\x00-\x1F\x7F-\x9F]').hasMatch(texto)) {
                            return 'Escribe entre 5 y 300 caracteres validos.';
                          }

                          return null;
                        },
                      ),
                    ],
                    const SizedBox(height: 8),
                    const Text(
                      'La decision quedara registrada en el historial.',
                    ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: () {
                  Navigator.pop(contextoDialogo, false);
                },
                child: const Text('Cancelar'),
              ),
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: aprobacion ? Colors.green : Colors.red,
                  foregroundColor: Colors.white,
                ),
                onPressed: () {
                  if (!sesionValida || generacion != _generacion) {
                    Navigator.pop(contextoDialogo, false);
                    return;
                  }

                  if (formulario.currentState?.validate() != true) {
                    return;
                  }

                  Navigator.pop(contextoDialogo, true);
                },
                child: Text(aprobacion ? 'Aprobar' : 'Rechazar'),
              ),
            ],
          );
        },
      );

      if (!sesionValida || generacion != _generacion) {
        motivo = '';
        return;
      }

      _rutaRevision = rutaRevision;

      bool? confirmar;

      try {
        confirmar = await navegador.push<bool>(rutaRevision);
      } finally {
        if (identical(_rutaRevision, rutaRevision)) {
          _rutaRevision = null;
        }

        if (!sesionValida || generacion != _generacion) {
          motivo = '';
        }
      }

      if (!sesionValida || generacion != _generacion || confirmar != true) {
        motivo = '';
        return;
      }

      final documento = _documentos[tipo];

      if (documento == null ||
          documento['versionId'] != versionId ||
          documento['estado'] != 'pendiente' ||
          documento['estadoAlmacenamiento'] != 'almacenado' ||
          (aprobacion && documento['vigente'] != true)) {
        return;
      }

      solicitudEnviada = true;

      await ServicioDocumental.revisarDocumento(
        mensajeroId: widget.mensajeroId,
        tipo: tipo,
        versionId: versionId,
        decision: decision,
        motivoRechazo: aprobacion ? null : motivo.trim(),
      );

      if (!sesionValida || generacion != _generacion) {
        return;
      }

      mensaje = aprobacion
          ? 'Documento aprobado correctamente.'
          : 'Documento rechazado correctamente.';
    } catch (error) {
      if (sesionValida && generacion == _generacion) {
        mensaje = ServicioDocumental.mensajeErrorRevision(error);
      }
    } finally {
      if (sesionValida && generacion == _generacion) {
        setState(() {
          _revisando = false;

          if (solicitudEnviada) {
            _documentos = {};
            _cargando = true;
            _liberarImagen();
          }
        });

        if (mensaje != null && mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(mensaje)));
        }

        if (solicitudEnviada) {
          await consultar();
        }
      }
    }
  }

  String textoEstado(String? estado) {
    switch (estado) {
      case 'pendiente':
        return 'Pendiente de revision';
      case 'aprobado':
        return 'Aprobado';
      case 'rechazado':
        return 'Rechazado';
      default:
        return 'Sin documento';
    }
  }

  Color colorEstado(String? estado) {
    switch (estado) {
      case 'pendiente':
        return Colors.orange.shade800;
      case 'aprobado':
        return Colors.green.shade800;
      case 'rechazado':
        return Colors.red.shade800;
      default:
        return Colors.grey.shade700;
    }
  }

  Widget tarjetaDocumento(String tipo) {
    final documento = _documentos[tipo];

    final existe = documento?['existe'] == true;
    final estado = documento?['estado'] as String?;
    final versionId = documento?['versionId'];
    final vencimiento = documento?['fechaVencimiento'];
    final dias = documento?['diasRestantes'];

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      color: Colors.white,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  tipo == 'foto_perfil'
                      ? Icons.person
                      : Icons.description_outlined,
                  color: colorEstado(estado),
                  size: 32,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        titulos[tipo]!,
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 16,
                        ),
                      ),
                      Text(
                        textoEstado(estado),
                        style: TextStyle(
                          color: colorEstado(estado),
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (estado == 'rechazado' &&
                documento?['motivoRechazo'] is String) ...[
              const SizedBox(height: 12),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.red.shade50,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: Colors.red.shade200),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Motivo del rechazo:',
                      style: TextStyle(
                        color: Colors.red.shade800,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      documento!['motivoRechazo'] as String,
                      style: TextStyle(color: Colors.red.shade900),
                    ),
                  ],
                ),
              ),
            ],
            if (vencimiento is String) ...[
              const SizedBox(height: 12),
              Text('Vencimiento: $vencimiento'),
              if (dias is int)
                Text(
                  dias < 0 ? 'Documento vencido' : 'Dias restantes: $dias',
                  style: TextStyle(
                    color: dias < 0
                        ? Colors.red.shade800
                        : dias <= 30
                        ? Colors.orange.shade800
                        : Colors.green.shade800,
                  ),
                ),
            ],
            if (existe && versionId is String) ...[
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: amarillo,
                    foregroundColor: Colors.black,
                  ),
                  onPressed:
                      !sesionValida ||
                          _visualizando ||
                          _cargando ||
                          _revisando ||
                          _consultaEnCurso
                      ? null
                      : () => visualizar(tipo, versionId),
                  icon: const Icon(Icons.visibility),
                  label: const Text('Visualizar documento'),
                ),
              ),
              if (estado == 'pendiente') ...[
                const SizedBox(height: 12),
                Wrap(
                  spacing: 12,
                  runSpacing: 8,
                  children: [
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.green.shade800,
                        foregroundColor: Colors.white,
                      ),
                      onPressed: puedeRevisar(tipo, versionId, 'aprobar')
                          ? () => revisar(tipo, versionId, 'aprobar')
                          : null,
                      icon: const Icon(Icons.check_circle_outline),
                      label: const Text('Aprobar'),
                    ),
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.red.shade800,
                        foregroundColor: Colors.white,
                      ),
                      onPressed: puedeRevisar(tipo, versionId, 'rechazar')
                          ? () => revisar(tipo, versionId, 'rechazar')
                          : null,
                      icon: const Icon(Icons.cancel_outlined),
                      label: const Text('Rechazar'),
                    ),
                  ],
                ),
                if (documento?['vigente'] != true) ...[
                  const SizedBox(height: 8),
                  Text(
                    'Este documento no puede aprobarse por su vigencia.',
                    style: TextStyle(color: Colors.red.shade800),
                  ),
                ],
              ],
            ],
          ],
        ),
      ),
    );
  }

  Widget contenido() {
    if (!sesionValida) {
      return const Center(child: Text('Acceso administrativo requerido.'));
    }

    if (_cargando || _visualizando || _revisando) {
      return const Center(child: CircularProgressIndicator(color: amarillo));
    }

    if (_imagen != null) {
      return Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(16),
            child: Text(
              _tituloImagen ?? 'Documento privado',
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
            ),
          ),
          Expanded(
            child: InteractiveViewer(
              minScale: 1,
              maxScale: 5,
              child: Center(
                child: RawImage(image: _imagen, fit: BoxFit.contain),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(16),
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: amarillo,
                foregroundColor: Colors.black,
              ),
              onPressed: () {
                setState(_liberarImagen);
              },
              icon: const Icon(Icons.close),
              label: const Text('Cerrar documento'),
            ),
          ),
        ],
      );
    }

    if (_error != null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_error!),
            const SizedBox(height: 16),
            ElevatedButton(
              onPressed: consultar,
              child: const Text('Reintentar'),
            ),
          ],
        ),
      );
    }

    final enviados = _documentos.values
        .where((d) => d['existe'] == true)
        .length;

    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 700),
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text(
              widget.nombre,
              style: const TextStyle(fontSize: 23, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            Text('$enviados de 7 documentos enviados'),
            const SizedBox(height: 12),
            LinearProgressIndicator(
              value: enviados / 7,
              color: amarillo,
              backgroundColor: Colors.black12,
            ),
            const SizedBox(height: 16),
            const Text('Entorno de pruebas. Solo documentos ficticios.'),
            const SizedBox(height: 16),
            ...titulos.keys.map(tarjetaDocumento),
            const Text(
              'La visualizacion no implica aprobacion documental.',
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF2F2F2),
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: const Text('Revision documental'),
        actions: [
          IconButton(
            tooltip: 'Actualizar documentos',
            onPressed: !sesionValida || _cargando || _visualizando || _revisando
                ? null
                : consultar,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: SafeArea(child: contenido()),
    );
  }
}
