import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:file_picker/file_picker.dart';
import 'package:cloud_functions/cloud_functions.dart';

import 'firebase_conexiones.dart';
import 'servicio_documental.dart';

class DocumentacionMensajero extends StatefulWidget {
  const DocumentacionMensajero({super.key});

  @override
  State<DocumentacionMensajero> createState() => _DocumentacionMensajeroState();
}

class _DocumentacionMensajeroState extends State<DocumentacionMensajero> {
  static const amarillo = Color(0xFFFFC107);

  final Map<String, Map<String, dynamic>> _enviados = {};

  bool _consultando = false;
  bool _consultaValida = false;
  String? _errorConsulta;
  String? _procesando;
  String? _uid;
  bool _sesionInvalidada = false;
  StreamSubscription<User?>? _escuchaSesion;

  static const documentos = {
    'foto_perfil': 'Fotografía de perfil',
    'cedula_frontal': 'Cédula - Frente',
    'cedula_trasera': 'Cédula - Reverso',
    'licencia_conduccion': 'Licencia de conducción',
    'tarjeta_propiedad': 'Tarjeta de propiedad',
    'soat': 'SOAT',
    'tecnomecanica': 'Revisión tecnomecánica',
  };

  @override
  void initState() {
    super.initState();

    final usuario = FirebaseConexiones.auth.currentUser;

    if (FirebaseConexiones.documentacionHabilitada &&
        usuario != null &&
        !usuario.isAnonymous) {
      _uid = usuario.uid;

      _escuchaSesion =
          FirebaseConexiones.auth.authStateChanges().listen(
        (usuarioActual) {
          if (usuarioActual == null ||
              usuarioActual.isAnonymous ||
              usuarioActual.uid != _uid ||
              !FirebaseConexiones.documentacionHabilitada) {
            _invalidarSesion();
          }
        },
        onError: (Object error) {
          _invalidarSesion();
        },
      );

      consultarDocumentos();
    } else {
      _sesionInvalidada = true;
    }
  }

  void _limpiarEstadoDocumental() {
    _enviados.clear();
    _consultaValida = false;
    _consultando = false;
    _errorConsulta = null;
    _procesando = null;
    _uid = null;
  }

  void _invalidarSesion() {
    if (_sesionInvalidada) return;

    _sesionInvalidada = true;

    if (mounted) {
      setState(_limpiarEstadoDocumental);
    } else {
      _limpiarEstadoDocumental();
    }
  }

  @override
  void dispose() {
    _sesionInvalidada = true;
    final escucha = _escuchaSesion;
    _escuchaSesion = null;

    if (escucha != null) {
      unawaited(escucha.cancel());
    }

    _limpiarEstadoDocumental();
    super.dispose();
  }

  bool get sesionValida {
    final usuario = FirebaseConexiones.auth.currentUser;

    return mounted &&
        !_sesionInvalidada &&
        FirebaseConexiones.documentacionHabilitada &&
        _uid != null &&
        usuario != null &&
        !usuario.isAnonymous &&
        usuario.uid == _uid;
  }

  Future<void> consultarDocumentos() async {
    if (!sesionValida || _consultando) return;

    setState(() {
      _consultando = true;
      _consultaValida = false;
      _errorConsulta = null;
    });

    try {
      final resultado = await ServicioDocumental.consultarDocumentos();

      if (!sesionValida) return;

      setState(() {
        _enviados
          ..clear()
          ..addAll(resultado);

        _consultaValida = true;
      });
    } catch (error) {
      if (!sesionValida) return;

      setState(() {
        _consultaValida = false;
        _errorConsulta = ServicioDocumental.mensajeErrorLectura(error);
      });
    } finally {
      if (sesionValida) {
        setState(() {
          _consultando = false;
        });
      }
    }
  }

  String textoEstado(Map<String, dynamic>? documento) {
    if (documento == null) {
      return _consultaValida ? 'Sin documento' : 'Estado sin confirmar';
    }

    return switch (documento['estado']) {
      'pendiente' => 'Pendiente de revision',
      'aprobado' => 'Aprobado',
      'rechazado' => 'Rechazado',
      _ => 'Estado sin confirmar',
    };
  }

  Color colorEstado(Map<String, dynamic>? documento) {
    return switch (documento?['estado']) {
      'pendiente' => Colors.orange.shade800,
      'aprobado' => Colors.green.shade800,
      'rechazado' => Colors.red.shade800,
      _ => Colors.grey,
    };
  }

  void mostrarMensaje(String mensaje, {bool error = false}) {
    if (!sesionValida) return;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(mensaje),
        backgroundColor: error ? Colors.red : Colors.green,
      ),
    );
  }

  Future<String?> seleccionarVencimiento() async {
    if (!sesionValida) return null;

    final hoy = DateTime.now();

    final fecha = await showDatePicker(
      context: context,
      initialDate: hoy,
      firstDate: DateTime(1900),
      lastDate: DateTime(2100, 12, 31),
      helpText: 'Fecha de vencimiento del documento',
    );

    if (!sesionValida || fecha == null) return null;

    return '${fecha.year.toString().padLeft(4, '0')}-'
        '${fecha.month.toString().padLeft(2, '0')}-'
        '${fecha.day.toString().padLeft(2, '0')}';
  }

  bool permiteCarga(String tipo) {
    if (!documentos.containsKey(tipo) ||
        !sesionValida ||
        !_consultaValida ||
        _consultando) {
      return false;
    }

    final documento = _enviados[tipo];

    if (documento == null) return true;

    if (documento['estadoAlmacenamiento'] != 'almacenado') {
      return false;
    }

    if (documento['estado'] == 'rechazado') {
      return true;
    }

    return documento['estado'] == 'aprobado' &&
        documento['requiereVencimiento'] == true &&
        documento['vigente'] == false &&
        documento['estadoVencimiento'] == 'vencido' &&
        documento['diasRestantes'] is int &&
        (documento['diasRestantes'] as int) < 0;
  }

  String textoBoton(String tipo) {
    if (_procesando == tipo) return 'Procesando...';

    if (!_consultaValida || _consultando || !sesionValida) {
      return 'Actualiza los documentos';
    }

    final documento = _enviados[tipo];

    if (documento == null) return 'Seleccionar documento';

    if (permiteCarga(tipo)) {
      return documento['estado'] == 'rechazado'
          ? 'Corregir documento'
          : 'Renovar documento';
    }

    return switch (documento['estado']) {
      'pendiente' => 'En revision',
      'aprobado' when documento['vigente'] == true => 'Documento aprobado',
      _ => 'Carga no disponible',
    };
  }

  Future<void> subir(String tipo) async {
    if (_procesando != null || !permiteCarga(tipo)) {
      return;
    }

    setState(() {
      _procesando = tipo;
    });

    try {
      String? vencimiento;

      if (ServicioDocumental.requiereVencimiento(tipo)) {
        vencimiento = await seleccionarVencimiento();

        if (!sesionValida || vencimiento == null) return;
      }

      final archivo = await FilePicker.pickFile(
        type: FileType.custom,
        allowedExtensions: ['jpg', 'jpeg', 'png'],
      );

      if (!sesionValida || archivo == null) return;

      final tamano = await archivo.length();

      if (!sesionValida) return;

      if (tamano == null ||
          tamano <= 0 ||
          tamano > ServicioDocumental.tamanoMaximo) {
        mostrarMensaje(
          'Selecciona una imagen legible de máximo 5 MB.',
          error: true,
        );
        return;
      }

      final bytes = BytesBuilder(copy: true);

      await for (final bloque in archivo.readAsByteStream()) {
        if (!sesionValida) return;

        if (bytes.length + bloque.length > ServicioDocumental.tamanoMaximo) {
          mostrarMensaje('La imagen supera el tamaño permitido.', error: true);
          return;
        }

        bytes.add(bloque);
      }

      if (!sesionValida) return;

      if (bytes.length != tamano) {
        mostrarMensaje('No fue posible leer la imagen completa.', error: true);
        return;
      }

      final contenido = bytes.takeBytes();

      if (!ServicioDocumental.imagenCompatible(contenido)) {
        mostrarMensaje('Selecciona una imagen JPG o PNG válida.', error: true);
        return;
      }

      if (!mounted || !sesionValida) return;

      final confirmar = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Confirmar documento'),
          content: Text(
            '¿Deseas enviar ${documentos[tipo]} '
            'para revisión administrativa?'
            '${vencimiento == null ? "" : "\n\nVencimiento: $vencimiento"}',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancelar'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Enviar'),
            ),
          ],
        ),
      );

      if (!sesionValida || confirmar != true || !permiteCarga(tipo)) {
        return;
      }

      final respuesta = await ServicioDocumental.subirDocumento(
        tipo: tipo,
        contenido: contenido,
        fechaVencimiento: vencimiento,
      );

      if (!sesionValida) return;

      setState(() {
        _enviados[tipo] = respuesta;
      });

      mostrarMensaje('Documento recibido y pendiente de revisión.');

      await consultarDocumentos();
    } on FirebaseFunctionsException catch (e) {
      final mensaje = switch (e.code) {
        'permission-denied' =>
          'No tienes autorización para enviar este documento.',
        'unauthenticated' => 'Debes iniciar sesión nuevamente.',
        'resource-exhausted' =>
          'Límite alcanzado o sistema ocupado. Intenta más tarde.',
        'invalid-argument' => 'El documento no cumple los requisitos.',
        'failed-precondition' =>
          'El documento no admite una nueva carga en este momento. '
              'Actualiza la informacion.',
        _ =>
          'No fue posible confirmar el envío. Evita repetirlo inmediatamente.',
      };

      mostrarMensaje(mensaje, error: true);
      await consultarDocumentos();
    } catch (_) {
      mostrarMensaje(
        'No fue posible confirmar el envío del documento.',
        error: true,
      );

      await consultarDocumentos();
    } finally {
      if (sesionValida) {
        setState(() {
          _procesando = null;
        });
      }
    }
  }

  IconData iconoDocumento(String tipo) {
    switch (tipo) {
      case 'foto_perfil':
        return Icons.person;
      case 'cedula_frontal':
      case 'cedula_trasera':
      case 'licencia_conduccion':
        return Icons.badge;
      case 'tarjeta_propiedad':
        return Icons.two_wheeler;
      case 'soat':
        return Icons.shield;
      default:
        return Icons.assignment;
    }
  }

  Widget tarjetaDocumento(String tipo, String titulo) {
    final enviado = sesionValida ? _enviados[tipo] : null;
    final procesando = _procesando == tipo;

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                CircleAvatar(
                  backgroundColor: amarillo,
                  foregroundColor: Colors.black,
                  child: Icon(iconoDocumento(tipo)),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        titulo,
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 5),
                      Text(
                        textoEstado(enviado),
                        style: TextStyle(color: colorEstado(enviado)),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (sesionValida &&
                _consultaValida &&
                !_consultando &&
                enviado?['estado'] == 'rechazado' &&
                enviado?['motivoRechazo'] is String) ...[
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
                      enviado!['motivoRechazo'] as String,
                      style: TextStyle(color: Colors.red.shade900),
                    ),
                  ],
                ),
              ),
            ],
            if (tipo == 'tecnomecanica')
              const Padding(
                padding: EdgeInsets.only(top: 10),
                child: Text('Cuando corresponda legalmente.'),
              ),
            if (enviado?['fechaVencimiento'] != null)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Text('Vencimiento: ${enviado!['fechaVencimiento']}'),
              ),
            if (enviado?['diasRestantes'] is int)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  (enviado!['diasRestantes'] as int) < 0
                      ? 'Documento vencido'
                      : '${enviado['diasRestantes']} dias restantes',
                  style: TextStyle(
                    color: (enviado['diasRestantes'] as int) < 0
                        ? Colors.red
                        : Colors.black87,
                  ),
                ),
              ),
            const SizedBox(height: 12),
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: amarillo,
                foregroundColor: Colors.black,
                padding: const EdgeInsets.all(15),
              ),
              onPressed: _procesando != null || !permiteCarga(tipo)
                  ? null
                  : () => subir(tipo),
              icon: procesando
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : Icon(
                      permiteCarga(tipo)
                          ? Icons.upload_file
                          : enviado?['estado'] == 'pendiente'
                          ? Icons.schedule
                          : enviado?['estado'] == 'aprobado' &&
                                enviado?['vigente'] == true
                          ? Icons.check_circle
                          : Icons.lock_outline,
                    ),
              label: Text(textoBoton(tipo)),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: _procesando == null,
      child: Scaffold(
        backgroundColor: const Color(0xFFF2F2F2),
        appBar: AppBar(
          title: const Text('Mi documentación'),
          actions: [
            IconButton(
              tooltip: 'Actualizar documentos',
              onPressed: _consultando || _procesando != null || !sesionValida
                  ? null
                  : consultarDocumentos,
              icon: const Icon(Icons.refresh),
            ),
          ],
          backgroundColor: Colors.black,
          foregroundColor: Colors.white,
        ),
        body: !sesionValida
            ? const Center(child: Text('Debes iniciar sesión.'))
            : SafeArea(
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 650),
                    child: ListView(
                      padding: const EdgeInsets.all(20),
                      children: [
                        const Icon(
                          Icons.verified_user,
                          size: 65,
                          color: Colors.black,
                        ),
                        const SizedBox(height: 15),
                        const Text(
                          'Mi documentación',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 26,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 10),
                        const Text(
                          'Carga imágenes claras y legibles '
                          'de tus documentos.',
                          textAlign: TextAlign.center,
                        ),
                        const SizedBox(height: 20),
                        const Card(
                          child: Padding(
                            padding: EdgeInsets.all(16),
                            child: Text(
                              'MODO DE PRUEBAS\n'
                              'Utiliza únicamente documentos ficticios.\n'
                              'Formatos JPG y PNG. Máximo 5 MB.',
                              textAlign: TextAlign.center,
                            ),
                          ),
                        ),
                        const SizedBox(height: 15),
                        if (_consultando)
                          const Padding(
                            padding: EdgeInsets.all(12),
                            child: Center(child: CircularProgressIndicator()),
                          ),
                        if (_errorConsulta != null)
                          Card(
                            child: Padding(
                              padding: const EdgeInsets.all(16),
                              child: Column(
                                children: [
                                  Text(
                                    _errorConsulta!,
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(color: Colors.red),
                                  ),
                                  TextButton(
                                    onPressed:
                                        _consultando || _procesando != null
                                        ? null
                                        : consultarDocumentos,
                                    child: const Text('Reintentar consulta'),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        Text(
                          _consultaValida
                              ? '${_enviados.length} de ${documentos.length} documentos enviados'
                              : 'Informacion documental sin confirmar',
                          textAlign: TextAlign.center,
                        ),
                        const SizedBox(height: 10),
                        LinearProgressIndicator(
                          value: _consultaValida
                              ? _enviados.length / documentos.length
                              : null,
                          color: amarillo,
                        ),
                        const SizedBox(height: 20),
                        ...documentos.entries.map(
                          (doc) => tarjetaDocumento(doc.key, doc.value),
                        ),
                        const SizedBox(height: 15),
                        const Text(
                          'Enviar un documento no significa '
                          'que haya sido aprobado.',
                          textAlign: TextAlign.center,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
      ),
    );
  }
}
