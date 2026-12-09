import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:firebase_core/firebase_core.dart';

import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:cloud_firestore/cloud_firestore.dart';

import 'firebase_options.dart';
import 'firebase_conexiones.dart';
import 'firebase_fcm_pruebas.dart';
import 'notificaciones_fcm.dart';

import 'package:flutter/services.dart';

import 'solicitar_mensajero.dart';
import 'login_admin.dart';
import 'rastrear_envio.dart';
import 'login_mensajero.dart';
import 'registro_mensajero.dart';
import 'login_cliente.dart';
import 'panel_mensajero.dart';
import 'acceso_documental_aspirante.dart';
import 'cotizacion_prueba.dart';

const bool usarEmuladores = bool.fromEnvironment(
  'USE_EMULATORS',
  defaultValue: false,
);

const bool usarFcmPruebas = bool.fromEnvironment(
  'USE_FCM_TEST',
  defaultValue: false,
);

const FirebaseOptions opcionesEmuladores = FirebaseOptions(
  apiKey: 'AIzaSy000000000000000000000000000000000',
  appId: '1:1234567890:web:studio70demo',
  messagingSenderId: '1234567890',
  projectId: 'demo-studio70-restauracion',
  authDomain: 'demo-studio70-restauracion.firebaseapp.com',
);

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final esAndroid = !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  if (usarFcmPruebas && (!usarEmuladores || !esAndroid || !kDebugMode)) {
    throw StateError('FCM de pruebas requiere Android Debug y emuladores.');
  }

  if (esAndroid && kDebugMode && !usarEmuladores) {
    throw StateError('Android Debug debe utilizar los emuladores.');
  }

  if (usarEmuladores) {
    FirebaseApp appOperativa;

    if (esAndroid && kDebugMode) {
      final appFcm = await Firebase.initializeApp(
        options: FirebaseFcmPruebas.android,
      );

      if (appFcm.options.projectId != 'studio-70-fcm-pruebas') {
        throw StateError('Proyecto FCM incorrecto.');
      }

      await FirebaseMessaging.instance.setAutoInitEnabled(false);

      appOperativa = await Firebase.initializeApp(
        name: 'studio70_operativa',
        options: opcionesEmuladores,
      );

      debugPrint('STUDIO 70: Firebase FCM independiente');
    } else {
      appOperativa = await Firebase.initializeApp(options: opcionesEmuladores);
    }

    if (appOperativa.options.projectId != 'demo-studio70-restauracion') {
      throw StateError('Proyecto operativo incorrecto.');
    }

    FirebaseConexiones.configurar(appOperativa);

    if (kIsWeb || esAndroid) {
      await FirebaseConexiones.configurarStoragePruebas();
      debugPrint('STUDIO 70: Storage local conectado al puerto 9198');
    }

    await FirebaseConexiones.configurarAuthLocal();

    FirebaseConexiones.firestore.useFirestoreEmulator(
      '127.0.0.1',
      8281,
      automaticHostMapping: false,
    );

    FirebaseConexiones.funciones.useFunctionsEmulator(
      '127.0.0.1',
      5201,
      automaticHostMapping: false,
    );

    debugPrint(
      'STUDIO 70: Proyecto operativo ${appOperativa.options.projectId}',
    );

    debugPrint('STUDIO 70: Instancia ${appOperativa.name}');
    debugPrint('STUDIO 70: FCM pruebas solicitado: $usarFcmPruebas');
    debugPrint('STUDIO 70 - MODO RESTAURACION');
  } else {
    final appProduccion = await Firebase.initializeApp(
      options: DefaultFirebaseOptions.currentPlatform,
    );

    FirebaseConexiones.configurar(appProduccion);

    if (appProduccion.options.projectId != 'studio-70-d91e3') {
      throw StateError('Proyecto de produccion incorrecto.');
    }

    final appCheck = FirebaseAppCheck.instanceFor(app: appProduccion);

    if (kIsWeb) {
      await appCheck.activate(
        providerWeb: ReCaptchaEnterpriseProvider(
          '6Lc5HzguAAAAAIlt6GtmCITteuImB_e6CwDPskBa',
        ),
      );
    } else if (esAndroid) {
      await appCheck.activate(
        providerAndroid: const AndroidPlayIntegrityProvider(),
      );
    } else if (defaultTargetPlatform == TargetPlatform.iOS) {
      await appCheck.activate(providerApple: const AppleAppAttestProvider());
    } else {
      throw UnsupportedError('Plataforma sin App Check de produccion.');
    }

    debugPrint('STUDIO 70 - MODO PRODUCCION');
  }

  final usuarioInicial = await FirebaseConexiones.auth.authStateChanges().first;

  if (usuarioInicial == null) {
    await FirebaseConexiones.auth.signInAnonymously();
  }

  if (NotificacionesFcm.instancia.habilitado) {
    try {
      await NotificacionesFcm.instancia.iniciarRecepcion();
    } catch (_) {
      debugPrint('STUDIO 70: No se pudo iniciar el receptor FCM');
    }
  }

  runApp(const Studio70App());
}

class Studio70App extends StatelessWidget {
  const Studio70App({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'Studio 70 - Mensajería a tu alcance',
      theme: ThemeData(colorSchemeSeed: Colors.amber, useMaterial3: true),
      home: const RecuperarSesion(),
    );
  }
}

class Inicio extends StatelessWidget {
  const Inicio({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: const Text('STUDIO 70'),
        centerTitle: true,
      ),
      body: SafeArea(
        top: false,
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(25),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(24),
                  child: Image.asset(
                    'assets/branding/studio70_logo.png',
                    width: 280,
                    height: 280,
                    fit: BoxFit.contain,
                    semanticLabel: 'Studio 70 - Mensajería a tu alcance',
                  ),
                ),

                const SizedBox(height: 18),

                const Text('Medellín y Valle de Aburrá'),

                const SizedBox(height: 35),

                // SOLICITAR MENSAJERO
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: Colors.amber,
                    foregroundColor: Colors.black,
                    minimumSize: const Size(280, 55),
                  ),
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (context) => const SolicitarMensajero(),
                      ),
                    );
                  },
                  icon: const Icon(Icons.local_shipping),
                  label: const Text('Solicitar mensajero'),
                ),

                const SizedBox(height: 15),

                // RASTREAR ENVIO
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: Colors.black,
                    foregroundColor: Colors.white,
                    minimumSize: const Size(280, 55),
                  ),
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (context) => const RastrearEnvio(),
                      ),
                    );
                  },
                  icon: const Icon(Icons.location_on),
                  label: const Text('Rastrear mi envío'),
                ),

                const SizedBox(height: 15),

                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: Colors.amber,
                    foregroundColor: Colors.black,
                    minimumSize: const Size(280, 55),
                  ),
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (context) => const LoginCliente(),
                      ),
                    );
                  },
                  icon: const Icon(Icons.person_outline),
                  label: const Text('Mi cuenta de cliente'),
                ),

                const SizedBox(height: 15),

                if (usarEmuladores && kDebugMode) ...[
                  // BOTON TEMPORAL DE COTIZACIONES
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: Colors.green,
                      foregroundColor: Colors.white,
                      minimumSize: const Size(280, 55),
                    ),
                    onPressed: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (context) => const CotizacionPrueba(),
                        ),
                      );
                    },
                    icon: const Icon(Icons.calculate),
                    label: const Text('Probar cotización'),
                  ),
                ],
                const SizedBox(height: 30),

                const Text('Tu envío, nuestro compromiso.'),

                const SizedBox(height: 25),

                if (NotificacionesFcm.instancia.modoPruebas &&
                    NotificacionesFcm.instancia.habilitado) ...[
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: Colors.blue,
                      foregroundColor: Colors.white,
                      minimumSize: const Size(280, 55),
                    ),
                    onPressed: () async {
                      final fid = await NotificacionesFcm.instancia
                          .obtenerIdentificadorPrueba();

                      if (!context.mounted) return;

                      if (fid == null) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text('No fue posible registrar FCM'),
                          ),
                        );
                        return;
                      }

                      await showDialog<void>(
                        context: context,
                        builder: (dialogContext) => AlertDialog(
                          title: const Text('FCM registrado'),
                          content: const Text(
                            'Identificador obtenido correctamente. '
                            'Puedes copiarlo para realizar una prueba privada.',
                          ),
                          actions: [
                            TextButton(
                              onPressed: () async {
                                await Clipboard.setData(
                                  ClipboardData(text: fid),
                                );

                                if (!dialogContext.mounted) return;

                                Navigator.of(dialogContext).pop();

                                if (!context.mounted) return;

                                ScaffoldMessenger.of(context).showSnackBar(
                                  const SnackBar(
                                    content: Text('Identificador FCM copiado'),
                                  ),
                                );
                              },
                              child: const Text('Copiar identificador'),
                            ),
                            TextButton(
                              onPressed: () =>
                                  Navigator.of(dialogContext).pop(),
                              child: const Text('Cerrar'),
                            ),
                          ],
                        ),
                      );
                    },
                    icon: const Icon(Icons.cloud_done),
                    label: const Text('Registrar FCM de prueba'),
                  ),
                  const SizedBox(height: 15),
                ],
                // ACCESO ADMINISTRATIVO
                OutlinedButton.icon(
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (context) => const LoginAdmin(),
                      ),
                    );
                  },
                  icon: const Icon(Icons.lock_outline),
                  label: const Text('Acceso administrativo'),
                ),

                const SizedBox(height: 12),

                OutlinedButton.icon(
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (context) => const RegistroMensajero(),
                      ),
                    );
                  },
                  icon: const Icon(Icons.person_add_alt_1),
                  label: const Text('Quiero ser mensajero'),
                ),

                const SizedBox(height: 12),

                // ACCESO MENSAJEROS
                OutlinedButton.icon(
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (context) => const LoginMensajero(),
                      ),
                    );
                  },
                  icon: const Icon(Icons.delivery_dining),
                  label: const Text('Acceso mensajeros'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class RecuperarSesion extends StatefulWidget {
  const RecuperarSesion({super.key});

  @override
  State<RecuperarSesion> createState() => _RecuperarSesionState();
}

class _RecuperarSesionState extends State<RecuperarSesion> {
  bool _verificando = true;
  bool _error = false;

  @override
  void initState() {
    super.initState();

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        recuperarSesion();
      }
    });
  }

  Future<void> recuperarSesion() async {
    if (!mounted) return;

    setState(() {
      _verificando = true;
      _error = false;
    });

    try {
      final usuario = FirebaseConexiones.auth.currentUser;

      if (kIsWeb || usuario == null || usuario.isAnonymous) {
        if (!mounted) return;

        setState(() {
          _verificando = false;
        });

        return;
      }

      final uid = usuario.uid;

      bool autorizado = false;

      try {
        final documento = await FirebaseConexiones.firestore
            .collection('mensajeros')
            .doc(uid)
            .get(const GetOptions(source: Source.server))
            .timeout(const Duration(seconds: 15));

        final datos = documento.data();

        autorizado =
            documento.exists &&
            datos != null &&
            datos['rol'] == 'mensajero' &&
            datos['activo'] == true;
      } on FirebaseException catch (e) {
        if (e.code != 'permission-denied') {
          rethrow;
        }
      }

      if (!mounted) return;

      if (FirebaseConexiones.auth.currentUser?.uid != uid) {
        throw StateError('La sesion ha cambiado.');
      }

      if (autorizado) {
        setState(() {
          _verificando = false;
        });

        Navigator.of(context)
            .push(MaterialPageRoute(builder: (_) => const PanelMensajero()));

        return;
      }

      bool aspiranteAutorizado = false;

      try {
        final acceso = await AccesoDocumentalAspirante.consultar(uid)
            .timeout(const Duration(seconds: 15));

        aspiranteAutorizado = acceso['autorizado'] == true;
      } on FirebaseException catch (e) {
        if (e.code != 'permission-denied') {
          rethrow;
        }
      }

      if (!mounted) return;

      if (FirebaseConexiones.auth.currentUser?.uid != uid) {
        throw StateError('La sesion ha cambiado.');
      }

      setState(() {
        _verificando = false;
      });

      if (aspiranteAutorizado) {
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => AccesoDocumentalAspirante(uid: uid),
          ),
        );
      }
    } catch (_) {
      if (!mounted) return;

      setState(() {
        _verificando = false;
        _error = true;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_verificando) {
      return const Scaffold(
        backgroundColor: Colors.black,
        body: Center(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              ClipRRect(
                borderRadius: BorderRadius.all(Radius.circular(24)),
                child: Image(
                  image: AssetImage('assets/branding/studio70_logo.png'),
                  width: 260,
                  height: 260,
                  fit: BoxFit.contain,
                  semanticLabel: 'Studio 70 - Mensajería a tu alcance',
                ),
              ),
              SizedBox(height: 25),
              CircularProgressIndicator(color: Colors.amber),
              SizedBox(height: 20),
              Text(
                'Verificando sesión...',
                style: TextStyle(color: Colors.white),
              ),
            ],
          ),
        ),
      );
    }

    if (_error) {
      return Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(25),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(Icons.wifi_off, size: 60),
                const SizedBox(height: 20),
                const Text(
                  'No fue posible verificar tu sesión.',
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 20),
                ElevatedButton(
                  onPressed: recuperarSesion,
                  child: const Text('Reintentar'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return const Inicio();
  }
}
