import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'firebase_options.dart';
import 'solicitar_mensajero.dart';
import 'login_admin.dart';
import 'rastrear_envio.dart';
import 'login_mensajero.dart';
import 'mapa_prueba.dart';
import 'cotizacion_prueba.dart';

const bool usarEmuladores = bool.fromEnvironment(
  'USE_EMULATORS',
  defaultValue: false,
);

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  if (usarEmuladores) {
    await Firebase.initializeApp(
  options: const FirebaseOptions(
    apiKey: 'demo-api-key',
    appId: '1:1234567890:web:studio70demo',
    messagingSenderId: '1234567890',
    projectId: 'demo-studio70',
    authDomain: 'demo-studio70.firebaseapp.com',
  ),
);

    await FirebaseAuth.instance.useAuthEmulator(
      '127.0.0.1',
      9099,
    );

    FirebaseFirestore.instance.useFirestoreEmulator(
      '127.0.0.1',
      8081,
    );

    FirebaseFunctions.instanceFor(
      region: 'us-central1',
    ).useFunctionsEmulator(
      '127.0.0.1',
      5001,
    );

    debugPrint('STUDIO 70 - MODO PRUEBAS LOCALES');
  } else {
    await Firebase.initializeApp(
      options: DefaultFirebaseOptions.currentPlatform,
    );

    if (kIsWeb) {
      await FirebaseAppCheck.instance.activate(
        providerWeb: ReCaptchaEnterpriseProvider(
          '6Lc5HzguAAAAAIlt6GtmCITteuImB_e6CwDPskBa',
        ),
      );
    }

    debugPrint('STUDIO 70 - MODO PRODUCCION');
  }

  if (FirebaseAuth.instance.currentUser == null) {
    await FirebaseAuth.instance.signInAnonymously();
  }

  runApp(const Studio70App());
}

class Studio70App extends StatelessWidget {
  const Studio70App({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'Studio 70',
      theme: ThemeData(
        colorSchemeSeed: Colors.amber,
        useMaterial3: true,
      ),
      home: const Inicio(),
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
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(25),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const CircleAvatar(
                radius: 55,
                backgroundColor: Colors.amber,
                child: Icon(
                  Icons.delivery_dining,
                  size: 65,
                  color: Colors.black,
                ),
              ),

              const SizedBox(height: 25),

              const Text(
                'Studio 70',
                style: TextStyle(
                  fontSize: 35,
                  fontWeight: FontWeight.bold,
                ),
              ),

              const SizedBox(height: 10),

              const Text(
                'Tu mensajería rápida y segura',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 18),
              ),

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
                      builder: (context) =>
                          const SolicitarMensajero(),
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
                      builder: (context) =>
                          const RastrearEnvio(),
                    ),
                  );
                },
                icon: const Icon(Icons.location_on),
                label: const Text('Rastrear mi envío'),
              ),

              const SizedBox(height: 15),

              // BOTON TEMPORAL GOOGLE MAPS
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: Colors.blue,
                  foregroundColor: Colors.white,
                  minimumSize: const Size(280, 55),
                ),
                onPressed: () {
                  Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (context) =>
                          const MapaPrueba(),
                    ),
                  );
                },
                icon: const Icon(Icons.map),
                label: const Text('Probar Google Maps'),
              ),

              const SizedBox(height: 15),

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
                      builder: (context) =>
                          const CotizacionPrueba(),
                    ),
                  );
                },
                icon: const Icon(Icons.calculate),
                label: const Text('Probar cotización'),
              ),

              const SizedBox(height: 30),

              const Text('Tu envío, nuestro compromiso.'),

              const SizedBox(height: 25),

              // ACCESO ADMINISTRATIVO
              OutlinedButton.icon(
                onPressed: () {
                  Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (context) =>
                          const LoginAdmin(),
                    ),
                  );
                },
                icon: const Icon(Icons.lock_outline),
                label: const Text('Acceso administrativo'),
              ),

              const SizedBox(height: 12),

              // ACCESO MENSAJEROS
              OutlinedButton.icon(
                onPressed: () {
                  Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (context) =>
                          const LoginMensajero(),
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
    );
  }
}