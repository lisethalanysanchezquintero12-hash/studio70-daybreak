import 'firebase_conexiones.dart';

import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';

import 'panel_mensajero.dart';
import 'acceso_documental_aspirante.dart';

class LoginMensajero extends StatefulWidget {
  const LoginMensajero({super.key});

  @override
  State<LoginMensajero> createState() => _LoginMensajeroState();
}

class _LoginMensajeroState extends State<LoginMensajero> {
  final _correoController = TextEditingController();
  final _passwordController = TextEditingController();

  bool _cargando = false;
  bool _ocultarPassword = true;
  String _mensaje = '';

  @override
  void dispose() {
    _correoController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> iniciarSesion() async {
    if (_cargando) return;

    final correo = _correoController.text.trim();
    final password = _passwordController.text;

    if (correo.isEmpty || password.isEmpty) {
      setState(() {
        _mensaje = 'Completa todos los campos.';
      });
      return;
    }

    setState(() {
      _cargando = true;
      _mensaje = '';
    });

    bool autenticado = false;

    try {
      final credencial = await FirebaseConexiones.auth
          .signInWithEmailAndPassword(email: correo, password: password);

      autenticado = true;

      final uid = credencial.user!.uid;

      final documento = await FirebaseConexiones.firestore
          .collection('mensajeros')
          .doc(uid)
          .get();

      final datos = documento.data();

      if (!documento.exists ||
          datos == null ||
          datos['rol'] != 'mensajero' ||
          datos['activo'] != true) {
        final acceso = await AccesoDocumentalAspirante.consultar(uid);

        if (FirebaseConexiones.auth.currentUser?.uid != uid) {
          throw StateError('La sesion ha cambiado.');
        }

        if (acceso['autorizado'] == true) {
          if (!mounted) return;

          await Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => AccesoDocumentalAspirante(uid: uid),
            ),
          );

          return;
        }

        await FirebaseConexiones.auth.signOut();
        autenticado = false;

        if (!mounted) return;

        setState(() {
          _mensaje = 'No tienes autorización como mensajero activo.';
        });

        return;
      }

      if (!mounted) return;

      setState(() {
        _mensaje = 'Bienvenido, ${datos['nombre']}';
      });

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Inicio de sesión exitoso'),
          backgroundColor: Colors.green,
        ),
      );

      if (!mounted) return;

      Navigator.pushReplacement(
        context,
        MaterialPageRoute(builder: (context) => const PanelMensajero()),
      );
    } on FirebaseAuthException catch (e) {
      if (autenticado) {
        await FirebaseConexiones.auth.signOut();
      }

      if (!mounted) return;

      setState(() {
        if (e.code == 'invalid-credential' ||
            e.code == 'wrong-password' ||
            e.code == 'user-not-found') {
          _mensaje = 'Correo o contraseña incorrectos.';
        } else if (e.code == 'user-disabled') {
          _mensaje = 'Tu cuenta está deshabilitada.';
        } else {
          _mensaje = 'No fue posible iniciar sesión.';
        }
      });
    } catch (e) {
      if (autenticado) {
        await FirebaseConexiones.auth.signOut();
      }

      if (!mounted) return;

      setState(() {
        _mensaje = 'Error al verificar la cuenta.';
      });
    } finally {
      if (mounted) {
        setState(() {
          _cargando = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF3F3F3),

      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: const Text('STUDIO 70 | MENSAJEROS'),
      ),

      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(25),

          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 450),

            child: Column(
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
                  'Acceso de mensajeros',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 28, fontWeight: FontWeight.bold),
                ),

                const SizedBox(height: 10),

                const Text(
                  'Ingresa a tu cuenta para gestionar tus servicios',
                  textAlign: TextAlign.center,
                ),

                const SizedBox(height: 30),

                TextField(
                  controller: _correoController,
                  keyboardType: TextInputType.emailAddress,
                  decoration: InputDecoration(
                    labelText: 'Correo electrónico',
                    prefixIcon: const Icon(Icons.email),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(15),
                    ),
                  ),
                ),

                const SizedBox(height: 20),

                TextField(
                  controller: _passwordController,
                  obscureText: _ocultarPassword,
                  decoration: InputDecoration(
                    labelText: 'Contraseña',
                    prefixIcon: const Icon(Icons.lock),
                    suffixIcon: IconButton(
                      icon: Icon(
                        _ocultarPassword
                            ? Icons.visibility
                            : Icons.visibility_off,
                      ),
                      onPressed: () {
                        setState(() {
                          _ocultarPassword = !_ocultarPassword;
                        });
                      },
                    ),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(15),
                    ),
                  ),
                ),

                const SizedBox(height: 25),

                SizedBox(
                  width: double.infinity,
                  height: 55,

                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: Colors.amber,
                      foregroundColor: Colors.black,
                    ),

                    onPressed: _cargando ? null : iniciarSesion,

                    child: _cargando
                        ? const CircularProgressIndicator(color: Colors.black)
                        : const Text(
                            'Iniciar sesión',
                            style: TextStyle(
                              fontSize: 17,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                  ),
                ),

                const SizedBox(height: 20),

                Text(
                  _mensaje,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: _mensaje.startsWith('Bienvenido')
                        ? Colors.green
                        : Colors.red,
                    fontWeight: FontWeight.bold,
                  ),
                ),

                const SizedBox(height: 25),

                const Text(
                  'Acceso exclusivo para mensajeros autorizados',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.grey, fontSize: 12),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
