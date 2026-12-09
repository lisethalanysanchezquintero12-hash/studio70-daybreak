import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

class NotificacionesServicio {
  NotificacionesServicio._();

  static final NotificacionesServicio instancia = NotificacionesServicio._();

  final FlutterLocalNotificationsPlugin _plugin =
      FlutterLocalNotificationsPlugin();

  bool _inicializado = false;

  static const String canalId = 'studio70_nuevos_servicios_v1';
  static const String canalNombre = 'Nuevos servicios Studio 70';

  bool get compatible =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  Future<bool> inicializar() async {
    if (!compatible) return false;
    if (_inicializado) return true;

    final resultado = await _plugin.initialize(
      settings: const InitializationSettings(
        android: AndroidInitializationSettings('ic_studio70_notification'),
      ),
      onDidReceiveNotificationResponse: (respuesta) {
        debugPrint('STUDIO 70: Notificacion seleccionada');
      },
    );

    if (resultado != true) return false;

    final android = _plugin
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >();

    if (android == null) return false;

    await android.createNotificationChannel(
      const AndroidNotificationChannel(
        canalId,
        canalNombre,
        description: 'Alertas de nuevos servicios de mensajeria',
        importance: Importance.max,
        playSound: true,
        enableVibration: true,
      ),
    );

    _inicializado = true;

    debugPrint('STUDIO 70: Notificaciones locales inicializadas');

    return true;
  }

  Future<bool> solicitarPermiso() async {
    if (!await inicializar()) return false;

    final android = _plugin
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >();

    return await android?.requestNotificationsPermission() ?? false;
  }

  Future<bool> mostrarPrueba() async {
    if (!await solicitarPermiso()) {
      debugPrint('STUDIO 70: Permiso de notificaciones no concedido');
      return false;
    }

    const detalles = NotificationDetails(
      android: AndroidNotificationDetails(
        canalId,
        canalNombre,
        channelDescription: 'Alertas de nuevos servicios de mensajeria',
        importance: Importance.max,
        priority: Priority.high,
        playSound: true,
        enableVibration: true,
        autoCancel: true,
      ),
    );

    await _plugin.show(
      id: 70001,
      title: 'Studio 70 - Nuevo servicio',
      body: 'Notificacion de prueba. Tienes un nuevo servicio disponible.',
      notificationDetails: detalles,
      payload: 'prueba_local',
    );

    debugPrint('STUDIO 70: Notificacion de prueba enviada al sistema');

    return true;
  }

  Future<bool> mostrarRemota({
    required String titulo,
    required String mensaje,
  }) async {
    if (!await inicializar()) return false;

    const detalles = NotificationDetails(
      android: AndroidNotificationDetails(
        canalId,
        canalNombre,
        channelDescription: 'Alertas de nuevos servicios de mensajeria',
        importance: Importance.max,
        priority: Priority.high,
        playSound: true,
        enableVibration: true,
        autoCancel: true,
      ),
    );

    final id = DateTime.now().millisecondsSinceEpoch.remainder(2147483647);

    await _plugin.show(
      id: id,
      title: titulo,
      body: mensaje,
      notificationDetails: detalles,
      payload: 'fcm_prueba',
    );

    debugPrint('STUDIO 70: Notificacion FCM mostrada');

    return true;
  }
}
