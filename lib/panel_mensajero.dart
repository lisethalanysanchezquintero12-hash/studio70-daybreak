import 'navegacion_servicio.dart';
import 'billetera_mensajero.dart';
import 'documentacion_mensajero.dart';
import 'mis_datos_privados.dart';
import 'notificaciones_fcm.dart';
import 'chat_servicio.dart';
import 'firebase_conexiones.dart';
import 'captura_evidencia_servicio.dart';
import 'dispositivo_mensajero.dart';

import 'dart:async';
import 'dart:typed_data';

import 'servicio_documental.dart';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';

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
  Timer? _monitorGPS;

  final ValueNotifier<Position?> _posicionReciente = ValueNotifier<Position?>(
    null,
  );

  bool _procesandoFid = false;
  bool _registroInicialPendiente = false;
  String? _uidPanelFcm;

  int _intentosFid = 0;
  DateTime? _proximoIntentoFid;

  static const List<int> _esperasFid = [15, 30, 60, 120, 300];

  void reiniciarReintentosFid() {
    _intentosFid = 0;
    _proximoIntentoFid = null;
  }

  void programarReintentoFid() {
    final segundos = _esperasFid[_intentosFid];

    _proximoIntentoFid = DateTime.now().add(Duration(seconds: segundos));

    if (_intentosFid < _esperasFid.length - 1) {
      _intentosFid++;
    }

    debugPrint('STUDIO 70: Reintento FCM programado en $segundos segundos');
  }

  Future<void> procesarIdentificadorPendiente() async {
    if (!mounted ||
        _cerrandoSesion ||
        _procesandoFid ||
        !NotificacionesFcm.instancia.habilitado) {
      return;
    }

    final dispositivo = DispositivoMensajero.instancia;

    if (dispositivo.procesando) return;

    final proximo = _proximoIntentoFid;

    if (proximo != null && DateTime.now().isBefore(proximo)) {
      return;
    }

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous || usuario.uid != _uidPanelFcm) {
      return;
    }

    final uid = usuario.uid;

    final fid = dispositivo.tomarIdentificadorPendiente();

    if (fid == null && !_registroInicialPendiente) return;

    if (fid != null && dispositivo.identificadorVinculado(fid)) {
      _registroInicialPendiente = false;
      reiniciarReintentosFid();
      debugPrint('STUDIO 70: Evento FCM duplicado omitido');
      return;
    }

    _procesandoFid = true;

    try {
      final registrado = await dispositivo.registrar(fidRecibido: fid);

      if (!mounted ||
          _cerrandoSesion ||
          FirebaseConexiones.auth.currentUser?.uid != uid) {
        return;
      }

      if (registrado) {
        _registroInicialPendiente = false;
        reiniciarReintentosFid();

        debugPrint('STUDIO 70: Identificador FCM actualizado');
      } else {
        _registroInicialPendiente = true;

        if (fid != null) {
          dispositivo.recuperarIdentificadorPendiente(fid);
        }

        programarReintentoFid();

        debugPrint('STUDIO 70: Actualizacion FCM pendiente de reintento');
      }
    } finally {
      _procesandoFid = false;
    }
  }

  StreamSubscription<String>? _escuchaFid;
  bool _gpsReciente = false;

  Uint8List? _fotoPerfil;
  MemoryImage? _imagenPerfil;
  String? _uidFotoPerfil;
  int _generacionFoto = 0;
  StreamSubscription<dynamic>? _escuchaSesionFoto;

  bool get _fotografiaHabilitada => FirebaseConexiones.documentacionHabilitada;

  void _limpiarFotoPerfil() {
    _generacionFoto++;

    final imagenAnterior = _imagenPerfil;

    _imagenPerfil = null;
    _fotoPerfil = null;
    _uidFotoPerfil = null;

    if (imagenAnterior != null) {
      unawaited(imagenAnterior.evict());
    }
  }

  Future<void> _cargarFotoPerfil() async {
    if (!mounted || _cerrandoSesion || !_fotografiaHabilitada) {
      return;
    }

    final usuario = FirebaseConexiones.auth.currentUser;

    if (usuario == null || usuario.isAnonymous || usuario.uid != _uidPanelFcm) {
      return;
    }

    final uid = usuario.uid;
    final generacion = ++_generacionFoto;

    Uint8List? bytes;

    try {
      bytes = await ServicioDocumental.obtenerFotoPerfilMensajero();

      final actual = FirebaseConexiones.auth.currentUser;

      if (!mounted ||
          _cerrandoSesion ||
          generacion != _generacionFoto ||
          actual == null ||
          actual.isAnonymous ||
          actual.uid != uid) {
        bytes?.fillRange(0, bytes.length, 0);
        return;
      }

      final imagenAnterior = _imagenPerfil;

      setState(() {
        _fotoPerfil = bytes;
        _imagenPerfil = bytes == null ? null : MemoryImage(bytes);
        _uidFotoPerfil = bytes == null ? null : uid;
      });

      if (imagenAnterior != null) {
        unawaited(imagenAnterior.evict());
      }
    } catch (_) {
      if (!mounted || _cerrandoSesion || generacion != _generacionFoto) {
        return;
      }

      setState(_limpiarFotoPerfil);

      debugPrint('STUDIO 70: Fotografia de perfil no disponible.');
    }
  }

  Widget _avatarMensajero(String uid) {
    final usuario = FirebaseConexiones.auth.currentUser;

    final mostrarFoto =
        !_cerrandoSesion &&
        usuario != null &&
        !usuario.isAnonymous &&
        usuario.uid == uid &&
        _uidFotoPerfil == uid &&
        _fotoPerfil != null &&
        _imagenPerfil != null;

    return CircleAvatar(
      radius: 45,
      backgroundColor: _amarillo,
      child: mostrarFoto
          ? ClipOval(
              child: Image(
                image: _imagenPerfil!,
                width: 90,
                height: 90,
                fit: BoxFit.cover,
                gaplessPlayback: false,
                errorBuilder: (context, error, stackTrace) {
                  return const Icon(
                    Icons.delivery_dining,
                    size: 50,
                    color: Colors.black,
                  );
                },
              ),
            )
          : const Icon(Icons.delivery_dining, size: 50, color: Colors.black),
    );
  }

  Future<void> _recuperarFotografiaAlIniciar() async {
    try {
      await _capturaEvidencias.recuperarAlIniciar();
    } catch (_) {
      if (!mounted) return;

      mostrarMensaje(
        'Hay una captura pendiente. Revisa la evidencia antes de continuar.',
      );
    }
  }

  @override
  void initState() {
    super.initState();

    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (!mounted) return;
      await _recuperarFotografiaAlIniciar();
    });

    _uidPanelFcm = FirebaseConexiones.auth.currentUser?.uid;

    if (_fotografiaHabilitada) {
      _escuchaSesionFoto = FirebaseConexiones.auth.authStateChanges().listen((
        usuario,
      ) {
        if (!mounted) return;

        if (usuario == null ||
            usuario.isAnonymous ||
            usuario.uid != _uidPanelFcm) {
          setState(_limpiarFotoPerfil);
        }
      });

      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && !_cerrandoSesion) {
          unawaited(_cargarFotoPerfil());
        }
      });
    }

    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (!mounted || _cerrandoSesion) return;

      final dispositivo = DispositivoMensajero.instancia;

      if (!dispositivo.compatible) return;

      const usarEmuladores = bool.fromEnvironment(
        'USE_EMULATORS',
        defaultValue: false,
      );

      if (!usarEmuladores && !NotificacionesFcm.instancia.modoProduccion) {
        return;
      }

      if (NotificacionesFcm.instancia.habilitado) {
        final uid = FirebaseConexiones.auth.currentUser?.uid;

        _escuchaFid ??= NotificacionesFcm.instancia.cambiosIdentificador.listen(
          (fid) {
            if (!mounted || _cerrandoSesion) return;

            if (uid == null ||
                FirebaseConexiones.auth.currentUser?.uid != uid) {
              return;
            }

            dispositivo.guardarIdentificadorPendiente(fid);
          },
        );
      }

      final usuario = FirebaseConexiones.auth.currentUser;

      if (usuario == null ||
          usuario.isAnonymous ||
          usuario.uid != _uidPanelFcm) {
        return;
      }

      final registrado = await dispositivo.registrar();

      if (!mounted ||
          _cerrandoSesion ||
          FirebaseConexiones.auth.currentUser?.uid != _uidPanelFcm) {
        return;
      }

      if (!registrado) {
        if (NotificacionesFcm.instancia.habilitado) {
          _registroInicialPendiente = true;
          programarReintentoFid();
        }

        mostrarMensaje(
          'No fue posible activar las notificaciones. '
          'Se reintentara automaticamente en modo FCM.',
          error: true,
        );
      }
    });
    _monitorGPS = Timer.periodic(const Duration(seconds: 3), (_) {
      if (!mounted) return;

      unawaited(procesarIdentificadorPendiente());

      final reciente = _ubicacionGPS.gpsReciente;

      _posicionReciente.value = _ubicacionGPS.ultimaPosicionReciente;

      if (_gpsReciente != reciente) {
        setState(() {
          _gpsReciente = reciente;
        });
      }
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        recuperarGPS();
      }
    });
  }

  Future<void> recuperarGPS() async {
    try {
      final usuario = FirebaseConexiones.auth.currentUser;

      if (usuario == null || usuario.isAnonymous) return;

      final perfil = await _db.collection('mensajeros').doc(usuario.uid).get();

      final datos = perfil.data();

      if (!mounted || datos == null) return;

      if (datos['activo'] == true &&
          datos['rol'] == 'mensajero' &&
          (datos['disponible'] == true ||
              _serviciosActivos(datos).isNotEmpty)) {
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
    _escuchaSesionFoto?.cancel();
    _limpiarFotoPerfil();
    _escuchaFid?.cancel();
    DispositivoMensajero.instancia.limpiarIdentificadorPendiente();
    _monitorGPS?.cancel();
    _posicionReciente.dispose();
    _ubicacionGPS.dispose();
    super.dispose();
  }

  bool _aceptando = false;
  bool _actualizandoEstado = false;
  bool _cambiandoDisponibilidad = false;
  bool _cerrandoSesion = false;
  bool _misDatosAbiertos = false;

  String? _servicioAceptando;

  final FirebaseFirestore _db = FirebaseConexiones.firestore;
  final Color _amarillo = const Color(0xFFFFC107);

  bool get _procesando =>
      _aceptando ||
      _actualizandoEstado ||
      _cambiandoDisponibilidad ||
      _cerrandoSesion;

  static const int _maxServiciosActivos = 10;

  bool _verificandoCierreGps = false;

  void _programarCierreGps(String uid) {
    if (!mounted ||
        _procesando ||
        _verificandoCierreGps ||
        !_ubicacionGPS.activo) {
      return;
    }

    _verificandoCierreGps = true;

    WidgetsBinding.instance.addPostFrameCallback((_) async {
      try {
        if (!mounted ||
            _procesando ||
            FirebaseConexiones.auth.currentUser?.uid != uid ||
            !_ubicacionGPS.activo) {
          return;
        }

        final perfil = await _db
            .collection('mensajeros')
            .doc(uid)
            .get(const GetOptions(source: Source.server));

        if (!mounted ||
            _procesando ||
            FirebaseConexiones.auth.currentUser?.uid != uid ||
            !_ubicacionGPS.activo) {
          return;
        }

        final datos = perfil.data();

        if (datos == null ||
            perfil.metadata.isFromCache ||
            perfil.metadata.hasPendingWrites) {
          return;
        }

        if (datos['activo'] == true &&
            datos['rol'] == 'mensajero' &&
            datos['disponible'] == false &&
            _serviciosActivos(datos).isEmpty) {
          _ubicacionGPS.detener();

          debugPrint('STUDIO 70: GPS detenido sin servicios activos');
        }
      } catch (e) {
        debugPrint('STUDIO 70: cierre GPS pendiente de verificacion');
      } finally {
        _verificandoCierreGps = false;
      }
    });
  }

  List<String> _serviciosActivos(Map<String, dynamic> datos) {
    final anterior = datos['servicioActualId'];
    final patron = RegExp(r'^[A-Za-z0-9]{20}$');

    if (!datos.containsKey('serviciosActivosIds')) {
      if (anterior == null) return const <String>[];

      if (anterior is String && patron.hasMatch(anterior)) {
        return <String>[anterior];
      }

      throw const FormatException('Servicio anterior invalido');
    }

    final activos = datos['serviciosActivosIds'];

    if (activos is! List ||
        activos.length > _maxServiciosActivos ||
        activos.any((id) => id is! String || !patron.hasMatch(id))) {
      throw const FormatException('Servicios activos invalidos');
    }

    final lista = activos.cast<String>().toList();

    if (lista.toSet().length != lista.length ||
        anterior != (lista.isEmpty ? null : lista.first)) {
      throw const FormatException('Perfil operativo inconsistente');
    }

    return lista;
  }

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

  // DISTANCIA APROXIMADA HASTA LA RECOGIDA

  double? distanciaHastaRecogida(dynamic origen) {
    final posicion = _ubicacionGPS.ultimaPosicionReciente;

    if (posicion == null || origen is! Map) {
      return null;
    }

    final latitud = origen['latitud'];
    final longitud = origen['longitud'];

    if (latitud is! num || longitud is! num) {
      return null;
    }

    if (!latitud.isFinite ||
        !longitud.isFinite ||
        latitud.abs() > 90 ||
        longitud.abs() > 180 ||
        !posicion.latitude.isFinite ||
        !posicion.longitude.isFinite ||
        posicion.latitude.abs() > 90 ||
        posicion.longitude.abs() > 180) {
      return null;
    }

    final metros = Geolocator.distanceBetween(
      posicion.latitude,
      posicion.longitude,
      latitud.toDouble(),
      longitud.toDouble(),
    );

    if (!metros.isFinite || metros < 0) {
      return null;
    }

    return metros / 1000;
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

    final dispositivo = DispositivoMensajero.instancia;

    if (dispositivo.procesando) {
      mostrarMensaje(
        'Estamos actualizando las notificaciones. '
        'Espera un momento e intenta nuevamente.',
        error: true,
      );
      return;
    }

    final uidCierre = FirebaseConexiones.auth.currentUser?.uid;

    dispositivo.limpiarIdentificadorPendiente();

    setState(() {
      _cerrandoSesion = true;
      _limpiarFotoPerfil();
    });

    try {
      final usuario = FirebaseConexiones.auth.currentUser;

      if (usuario != null && !usuario.isAnonymous) {
        final referencia = _db.collection('mensajeros').doc(usuario.uid);

        final perfil = await referencia.get();
        final datos = perfil.data();
        if (datos == null || _serviciosActivos(datos).isNotEmpty) {
          mostrarMensaje(
            'Debes finalizar todos los servicios y verificar tu perfil antes de cerrar sesión.',
            error: true,
          );
          return;
        }
        if (datos['activo'] == true && datos['rol'] == 'mensajero') {
          await referencia.update({'disponible': false});
        }
      }
      _ubicacionGPS.detener();
      final desvinculado = await DispositivoMensajero.instancia.desvincular();

      if (!mounted) return;

      if (!desvinculado) {
        mostrarMensaje(
          'No fue posible desvincular el dispositivo. Intenta nuevamente.',
          error: true,
        );
        return;
      }

      await FirebaseConexiones.auth.signOut();
      await FirebaseConexiones.auth.signInAnonymously();

      if (!mounted) return;

      Navigator.of(context).popUntil((route) => route.isFirst);
    } catch (e) {
      mostrarMensaje('No fue posible cerrar sesión: $e', error: true);
    } finally {
      if (mounted) {
        final usuarioActual = FirebaseConexiones.auth.currentUser;

        if (NotificacionesFcm.instancia.habilitado &&
            uidCierre != null &&
            usuarioActual != null &&
            !usuarioActual.isAnonymous &&
            usuarioActual.uid == uidCierre &&
            usuarioActual.uid == _uidPanelFcm) {
          dispositivo.limpiarIdentificadorPendiente();

          _registroInicialPendiente = true;

          reiniciarReintentosFid();
          programarReintentoFid();

          debugPrint('STUDIO 70: Recuperacion FCM tras cierre interrumpido');
        }

        setState(() {
          _cerrandoSesion = false;
        });

        if (usuarioActual != null &&
            !usuarioActual.isAnonymous &&
            usuarioActual.uid == _uidPanelFcm) {
          unawaited(_cargarFotoPerfil());
        }
      }
    }
  }

  Future<void> reconectarGPS(String uid) async {
    if (_procesando) return;

    setState(() {
      _cambiandoDisponibilidad = true;
    });

    try {
      _ubicacionGPS.detener();

      final iniciado = await _ubicacionGPS.iniciar(uid);

      if (!mounted) return;

      setState(() {
        _gpsReciente = _ubicacionGPS.gpsReciente;
      });

      mostrarMensaje(
        iniciado
            ? 'Conexion GPS recuperada correctamente.'
            : 'No fue posible recuperar el GPS. Verifica tu conexion.',
        error: !iniciado,
      );
    } catch (e) {
      mostrarMensaje('Error al recuperar la conexion GPS.', error: true);
    } finally {
      if (mounted) {
        setState(() {
          _cambiandoDisponibilidad = false;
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
          await _db.collection('mensajeros').doc(uid).update({
            'disponible': false,
          });

          final perfil = await _db
              .collection('mensajeros')
              .doc(uid)
              .get(const GetOptions(source: Source.server));

          final datos = perfil.data();

          if (datos != null && _serviciosActivos(datos).isEmpty) {
            _ubicacionGPS.detener();
          }

          mostrarMensaje(
            'Debes activar los permisos de ubicación para recibir servicios.',
            error: true,
          );

          return;
        }
      } else {
        final perfil = await _db
            .collection('mensajeros')
            .doc(uid)
            .get(const GetOptions(source: Source.server));

        final datos = perfil.data();

        if (datos == null) {
          throw StateError('Perfil operativo no disponible');
        }

        if (_serviciosActivos(datos).isEmpty) {
          _ubicacionGPS.detener();
        }
      }
      mostrarMensaje(
        disponible
            ? 'Ahora estás disponible'
            : 'No recibirás nuevos servicios. Finaliza los pendientes.',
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

    if (!_ubicacionGPS.gpsReciente) {
      mostrarMensaje(
        'Tu GPS no está actualizado. Verifica tu conexión.',
        error: true,
      );
      return;
    }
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
              'Se descontará la comisión correspondiente. '
              'Puedes gestionar hasta 10 servicios activos.',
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
      if (!_ubicacionGPS.gpsReciente) {
        mostrarMensaje(
          'Se perdió la conexión GPS. Intenta nuevamente.',
          error: true,
        );
        return;
      }
      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'aceptarServicio',
      );

      final respuesta = await funcion.call({
        'servicioId': servicioId,
        'versionMultiservicio': 1,
        if (_pagosEntornoLocal) 'versionPagos': 1,
      });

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

  final CapturaEvidenciaServicio _capturaEvidencias =
      CapturaEvidenciaServicio();

  Future<void> _completarEntregaCombo(
    String servicioId,
    Map<String, dynamic> datos,
  ) async {
    if (_procesando || _actualizandoEstado) return;
    final ordenRaw = datos['entregaActual'];
    if (ordenRaw is! int || ordenRaw < 1 || ordenRaw > 10 ||
        datos['versionCombo'] != 1 || datos['versionEvidencias'] != 1) {
      mostrarMensaje('Datos de la parada no compatibles.', error: true);
      return;
    }
    final orden = ordenRaw;
    final receptorController = TextEditingController();
    final receptor = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Confirmar entrega $orden'),
        content: TextField(
          controller: receptorController,
          autofocus: true,
          maxLength: 100,
          textCapitalization: TextCapitalization.words,
          decoration: InputDecoration(
            labelText: 'Nombre de quien recibe',
            hintText: (datos['nombreReceptorAutorizado'] ?? '').toString(),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, receptorController.text.trim()),
            child: const Text('Continuar'),
          ),
        ],
      ),
    );
    receptorController.dispose();
    if (!mounted || receptor == null || receptor.trim().isEmpty) return;
    setState(() => _actualizandoEstado = true);
    try {
      final confirmada = await _capturaEvidencias.asegurarEvidencia(
        servicioId: servicioId,
        tipo: 'entrega_$orden',
      );
      if (!mounted) return;
      if (!confirmada) {
        mostrarMensaje('Captura cancelada. La entrega no avanzó.', error: true);
        return;
      }
      final respuesta = await FirebaseConexiones.funciones
          .httpsCallable('completarEntregaCombo')
          .call({
            'servicioId': servicioId,
            'ordenEntrega': orden,
            'nombreReceptorReal': receptor.trim(),
          });
      final resultado = respuesta.data;
      if (resultado is! Map || resultado['exitoso'] != true ||
          resultado['orden'] != orden) {
        throw const FormatException('Respuesta de entrega inválida.');
      }
      if (mounted) {
        if (resultado['final'] == true || resultado['estado'] == 'entregado') {
          mostrarMensaje('¡Combo completado! Todas las entregas fueron confirmadas.');
        } else {
          mostrarMensaje('Entrega $orden confirmada. Siguiente parada: ${resultado['entregaActual']}.');
        }
      }
    } on FirebaseFunctionsException catch (e) {
      if (mounted) mostrarMensaje(e.message ?? 'No fue posible confirmar la entrega.', error: true);
    } catch (_) {
      if (mounted) mostrarMensaje('No fue posible verificar la entrega. Revisa el estado.', error: true);
    } finally {
      if (mounted) setState(() => _actualizandoEstado = false);
    }
  }

  Future<void> actualizarEstadoServicio(
    String servicioId,
    String nuevoEstado,
    String titulo,
    dynamic versionEvidencias,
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
                        'este paquete. Los demás servicios '
                        'activos continuarán normalmente.'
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

      if (versionEvidencias != null && versionEvidencias != 1) {
        mostrarMensaje('Version fotografica no compatible.', error: true);
        return;
      }

      if (versionEvidencias == 1 &&
          (nuevoEstado == 'recogido' || nuevoEstado == 'entregado')) {
        final tipo = nuevoEstado == 'recogido' ? 'recogida' : 'entrega';

        final confirmada = await _capturaEvidencias.asegurarEvidencia(
          servicioId: servicioId,
          tipo: tipo,
        );

        if (!mounted) return;

        if (!confirmada) {
          mostrarMensaje(
            'Captura cancelada. El estado no cambio.',
            error: true,
          );
          return;
        }
      }

      final funcion = FirebaseConexiones.funciones.httpsCallable(
        'actualizarEstadoServicio',
      );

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

  Widget controlesEstado(
    String servicioId,
    dynamic estado,
    dynamic versionEvidencias,
    Map<String, dynamic> datos,
  ) {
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

      onPressed: _procesando || _actualizandoEstado
          ? null
          : () {
              if (datos['modalidad'] == 'combo' && siguiente == 'entregado') {
                _completarEntregaCombo(servicioId, datos);
              } else {
                actualizarEstadoServicio(
                  servicioId, siguiente, titulo, versionEvidencias,
                );
              }
            },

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

  // STUDIO70_PREPAGADOS_ANDROID_V1

  static const bool _pagosEntornoLocal = bool.fromEnvironment(
    'USE_EMULATORS',
    defaultValue: false,
  );

  bool _metodoPagoReconocido(Map<String, dynamic> datos) {
    final metodo = datos['metodoPago'];

    return metodo == null || metodo == 'efectivo' || metodo == 'billetera';
  }

  Widget _avisoMetodoPago(Map<String, dynamic> datos) {
    final metodo = datos['metodoPago'];

    final prepagado = metodo == 'billetera';
    final reconocido = _metodoPagoReconocido(datos);

    final Color fondo;
    final Color color;
    final IconData icono;
    final String titulo;
    final String descripcion;

    if (!reconocido) {
      fondo = const Color(0xFFFFF3E0);
      color = const Color(0xFF9A3412);
      icono = Icons.warning_amber;
      titulo = 'METODO DE PAGO NO VERIFICADO';
      descripcion = 'No cobres al cliente hasta verificar el pago.';
    } else if (prepagado) {
      fondo = const Color(0xFFE8F5E9);
      color = const Color(0xFF166534);
      icono = Icons.account_balance_wallet;
      titulo = 'PAGADO CON BILLETERA';
      descripcion =
          'NO COBRAR AL CLIENTE. '
          'Tu ganancia se acredita al completar la entrega.';
    } else {
      fondo = const Color(0xFFFFF8E1);
      color = const Color(0xFF854D0E);
      icono = Icons.payments_outlined;
      titulo = 'PAGO EN EFECTIVO';
      descripcion = 'El valor del servicio se cobra en efectivo.';
    }

    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: fondo,
        border: Border.all(color: color),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Icon(icono, color: color, size: 30),
          const SizedBox(height: 8),
          Text(
            titulo,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: color,
              fontWeight: FontWeight.bold,
              fontSize: 17,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            descripcion,
            textAlign: TextAlign.center,
            style: TextStyle(color: color),
          ),
          if (reconocido && !prepagado && datos['precioTotal'] is num)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                'Valor del servicio: '
                '${formatoPrecio(datos['precioTotal'])}',
                textAlign: TextAlign.center,
                style: TextStyle(color: color, fontWeight: FontWeight.bold),
              ),
            ),
        ],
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
            informacion(
              Icons.location_on,
              'Direcci\u00f3n de recogida',
              datos['direccionRecogida'] ??
                  'Direcci\u00f3n disponible al aceptar',
            ),
            NavegacionServicio(
              direccion: datos['direccionRecogida']?.toString() ?? '',
              titulo: 'Mapa de recogida',
            ),
            informacion(
              Icons.flag,
              'Direcci\u00f3n de entrega',
              datos['direccionEntrega'] ??
                  'Direcci\u00f3n disponible al aceptar',
            ),
            NavegacionServicio(
              direccion: datos['direccionEntrega']?.toString() ?? '',
              titulo: 'Mapa de entrega',
            ),
            const Divider(),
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

            _avisoMetodoPago(datos),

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

                      const Text(
                        'Distancia del domicilio',
                        textAlign: TextAlign.center,
                      ),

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

            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFFEFF6FF),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFBFDBFE)),
              ),
              child: Row(
                children: [
                  const Icon(
                    Icons.my_location,
                    color: Color(0xFF2563EB),
                    size: 32,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Distancia hasta la recogida',
                          style: TextStyle(fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 5),
                        ValueListenableBuilder<Position?>(
                          valueListenable: _posicionReciente,
                          builder: (context, posicion, child) {
                            final distanciaRecogida = distanciaHastaRecogida(
                              datos['origenAproximado'],
                            );

                            return Text(
                              distanciaRecogida == null
                                  ? 'No disponible'
                                  : '${distanciaRecogida.toStringAsFixed(1)} km',
                              style: const TextStyle(
                                fontSize: 24,
                                fontWeight: FontWeight.bold,
                                color: Color(0xFF2563EB),
                              ),
                            );
                          },
                        ),
                      ],
                    ),
                  ),
                ],
              ),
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

              onPressed:
                  _procesando ||
                      !_metodoPagoReconocido(datos) ||
                      (datos['metodoPago'] == 'billetera' &&
                          !_pagosEntornoLocal)
                  ? null
                  : () => aceptarServicio(servicioId),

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

                _avisoMetodoPago(datos),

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
                NavegacionServicio(
                  direccion: datos['direccionRecogida']?.toString() ?? '',
                  titulo: 'Navegar a recogida',
                ),

                informacion(
                  Icons.flag,
                  'Dirección de entrega',
                  datos['direccionEntrega'],
                ),
                NavegacionServicio(
                  direccion: datos['direccionEntrega']?.toString() ?? '',
                  titulo: 'Navegar a entrega',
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
                    'Gestiona este servicio de manera independiente. '
                    'Verifica los datos antes de confirmar cada etapa.',

                    textAlign: TextAlign.center,
                  ),
                ),

                const SizedBox(height: 15),

                if (ChatServicioFirebase.disponible &&
                    datos['mensajeroId'] ==
                        FirebaseConexiones.auth.currentUser?.uid &&
                    datos['estado'] is String)
                  AccesoChatServicio(
                    key: ValueKey('chat:mensajero:$servicioId'),
                    servicioId: servicioId,
                    rol: 'mensajero',
                    estadoServicio: datos['estado'] as String,
                  ),
                controlesEstado(
                  servicioId,
                  datos['estado'],
                  datos['versionEvidencias'],
                  Map<String, dynamic>.from(datos),
                ),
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
    final usuario = FirebaseConexiones.auth.currentUser;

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
                  _ubicacionGPS.detener();
                  return const Center(child: Text('Acceso no autorizado'));
                }

                final nombre = datos['nombre'] ?? 'Mensajero';

                final List<String> activos;

                try {
                  activos = _serviciosActivos(datos);
                } on FormatException {
                  return const Center(
                    child: Text(
                      'No fue posible verificar tus servicios activos.',
                    ),
                  );
                }

                final ocupado = activos.isNotEmpty;
                final capacidadCompleta =
                    activos.length >= _maxServiciosActivos;
                final disponible = datos['disponible'] == true;

                if (!disponible && activos.isEmpty) {
                  _programarCierreGps(usuario.uid);
                }

                final disponibleReal =
                    disponible && !capacidadCompleta && _gpsReciente;
                return SafeArea(
                  top: false,
                  child: Center(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.all(20),

                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 650),

                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,

                          children: [
                            _avatarMensajero(usuario.uid),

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

                            if (FirebaseConexiones.documentacionHabilitada) ...[
                              const SizedBox(height: 20),
                              ElevatedButton.icon(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: _amarillo,
                                  foregroundColor: Colors.black,
                                  padding: const EdgeInsets.all(16),
                                ),
                                onPressed: _procesando || ocupado || disponible
                                    ? null
                                    : () async {
                                        final actual =
                                            FirebaseConexiones.auth.currentUser;

                                        if (actual == null ||
                                            actual.isAnonymous ||
                                            actual.uid != usuario.uid) {
                                          return;
                                        }

                                        await Navigator.of(context).push(
                                          MaterialPageRoute<void>(
                                            builder: (_) =>
                                                const DocumentacionMensajero(),
                                          ),
                                        );

                                        if (!mounted || _cerrandoSesion) {
                                          return;
                                        }

                                        final sesionActual =
                                            FirebaseConexiones.auth.currentUser;

                                        if (sesionActual == null ||
                                            sesionActual.isAnonymous ||
                                            sesionActual.uid != usuario.uid) {
                                          return;
                                        }

                                        await _cargarFotoPerfil();
                                      },
                                icon: const Icon(Icons.folder_shared),
                                label: const Text('Mi documentación'),
                              ),
                              const SizedBox(height: 10),
                              ElevatedButton.icon(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: _amarillo,
                                  foregroundColor: Colors.black,
                                  padding: const EdgeInsets.all(16),
                                ),
                                onPressed:
                                    _procesando ||
                                        ocupado ||
                                        disponible ||
                                        _misDatosAbiertos
                                    ? null
                                    : () async {
                                        if (!mounted ||
                                            _procesando ||
                                            _misDatosAbiertos) {
                                          return;
                                        }

                                        final actual =
                                            FirebaseConexiones.auth.currentUser;

                                        if (actual == null ||
                                            actual.isAnonymous ||
                                            actual.uid != usuario.uid ||
                                            actual.uid != _uidPanelFcm) {
                                          return;
                                        }

                                        final uid = actual.uid;

                                        setState(() {
                                          _misDatosAbiertos = true;
                                        });

                                        try {
                                          await showDialog<void>(
                                            context: context,
                                            barrierDismissible: false,
                                            builder: (_) =>
                                                MisDatosPrivados(uid: uid),
                                          );
                                        } finally {
                                          if (mounted) {
                                            setState(() {
                                              _misDatosAbiertos = false;
                                            });
                                          }
                                        }
                                      },
                                icon: const Icon(Icons.badge_outlined),
                                label: const Text(
                                  'Mis datos personales y vehiculares',
                                ),
                              ),
                              if (ocupado || disponible)
                                const Padding(
                                  padding: EdgeInsets.only(top: 8),
                                  child: Text(
                                    'Debes estar no disponible para gestionar tus documentos.',
                                    textAlign: TextAlign.center,
                                  ),
                                ),
                            ],

                            const SizedBox(height: 25),

                            Card(
                              child: SwitchListTile(
                                title: Text(
                                  capacidadCompleta
                                      ? 'Capacidad completa'
                                      : disponibleReal
                                      ? 'Disponible'
                                      : disponible
                                      ? 'GPS sin conexion reciente'
                                      : 'No disponible',
                                  style: TextStyle(
                                    fontWeight: FontWeight.bold,
                                    color: capacidadCompleta
                                        ? Colors.orange
                                        : disponibleReal
                                        ? Colors.green
                                        : Colors.grey,
                                  ),
                                ),
                                subtitle: Text(
                                  '${activos.length}/$_maxServiciosActivos '
                                  'servicios activos',
                                ),
                                secondary: const Icon(Icons.delivery_dining),
                                value: disponible,
                                onChanged:
                                    _procesando ||
                                        (capacidadCompleta && !disponible)
                                    ? null
                                    : (valor) {
                                        cambiarDisponibilidad(
                                          usuario.uid,
                                          valor,
                                        );
                                      },
                              ),
                            ),

                            const SizedBox(height: 12),

                            LinearProgressIndicator(
                              value: activos.length / _maxServiciosActivos,
                              color: capacidadCompleta
                                  ? Colors.orange
                                  : Colors.green,
                              backgroundColor: Colors.black12,
                              minHeight: 8,
                            ),

                            const SizedBox(height: 12),

                            Text(
                              'Capacidad restante: '
                              '${_maxServiciosActivos - activos.length}',
                              textAlign: TextAlign.center,
                            ),

                            const SizedBox(height: 25),

                            if ((disponible || ocupado) && !_gpsReciente) ...[
                              ElevatedButton.icon(
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: _amarillo,
                                  foregroundColor: Colors.black,
                                  padding: const EdgeInsets.all(18),
                                ),
                                onPressed: _procesando
                                    ? null
                                    : () => reconectarGPS(usuario.uid),
                                icon: const Icon(Icons.gps_fixed),
                                label: const Text('RECUPERAR GPS'),
                              ),
                              const SizedBox(height: 20),
                            ],
                            if (ocupado) ...[
                              Text(
                                'Mis servicios activos (${activos.length})',
                                style: const TextStyle(
                                  fontSize: 22,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),

                              const SizedBox(height: 15),

                              for (final id in activos)
                                Padding(
                                  key: ValueKey(id),
                                  padding: const EdgeInsets.only(bottom: 16),
                                  child: servicioActual(id),
                                ),

                              const SizedBox(height: 15),
                            ],
                            ...[
                              const Text(
                                'Servicios disponibles',

                                style: TextStyle(
                                  fontSize: 22,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),

                              const SizedBox(height: 15),

                              if (capacidadCompleta)
                                const Card(
                                  child: Padding(
                                    padding: EdgeInsets.all(20),
                                    child: Text(
                                      'Alcanzaste el limite de 10 servicios. '
                                      'Finaliza uno para liberar capacidad.',
                                      textAlign: TextAlign.center,
                                    ),
                                  ),
                                )
                              else if (disponibleReal)
                                serviciosDisponibles()
                              else if (disponible)
                                const Card(
                                  child: Padding(
                                    padding: EdgeInsets.all(25),
                                    child: Column(
                                      children: [
                                        Icon(
                                          Icons.gps_off,
                                          size: 50,
                                          color: Colors.red,
                                        ),
                                        SizedBox(height: 15),
                                        Text(
                                          'GPS sin conexión reciente',
                                          style: TextStyle(
                                            fontSize: 18,
                                            fontWeight: FontWeight.bold,
                                          ),
                                        ),
                                        SizedBox(height: 10),
                                        Text(
                                          'Verifica tu ubicación y conexión a internet '
                                          'para volver a recibir servicios.',
                                          textAlign: TextAlign.center,
                                        ),
                                      ],
                                    ),
                                  ),
                                )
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
                                foregroundColor: Colors.amber,
                                padding: const EdgeInsets.all(18),
                              ),
                              onPressed: () {
                                Navigator.of(context).push(
                                  MaterialPageRoute(
                                    builder: (context) =>
                                        const BilleteraMensajero(),
                                  ),
                                );
                              },
                              icon: const Icon(Icons.account_balance_wallet),
                              label: const Text('MI BILLETERA'),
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
                  ),
                );
              },
            ),
    );
  }
}
