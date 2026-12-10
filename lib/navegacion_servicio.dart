import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

class NavegacionServicio extends StatelessWidget {
  const NavegacionServicio({
    super.key,
    required this.direccion,
    required this.titulo,
  });

  final String direccion;
  final String titulo;

  Future<void> _abrir(BuildContext context, Uri uri) async {
    bool abierto = false;

    try {
      abierto = await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      abierto = false;
    }

    if (!context.mounted) return;

    if (!abierto) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('No fue posible abrir la aplicaci\u00f3n de mapas.'),
        ),
      );
    }
  }

  Future<void> _seleccionar(BuildContext context) async {
    final destino = direccion.trim();

    if (destino.isEmpty || destino == 'No disponible') {
      return;
    }

    final opcion = await showModalBottomSheet<String>(
      context: context,
      builder: (sheetContext) {
        return SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  titulo,
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Text(destino, textAlign: TextAlign.center),
              ),
              const Divider(),
              ListTile(
                leading: const Icon(Icons.map),
                title: const Text('Google Maps'),
                onTap: () {
                  Navigator.pop(sheetContext, 'google');
                },
              ),
              ListTile(
                leading: const Icon(Icons.navigation),
                title: const Text('Waze'),
                onTap: () {
                  Navigator.pop(sheetContext, 'waze');
                },
              ),
              ListTile(
                leading: const Icon(Icons.explore),
                title: const Text('Otra aplicaci\u00f3n de mapas'),
                onTap: () {
                  Navigator.pop(sheetContext, 'otra');
                },
              ),
            ],
          ),
        );
      },
    );

    if (!context.mounted || opcion == null) return;

    final Uri uri;

    switch (opcion) {
      case 'google':
        uri = Uri.https('www.google.com', '/maps/dir/', {
          'api': '1',
          'destination': destino,
          'dir_action': 'navigate',
        });
        break;

      case 'waze':
        uri = Uri.https('waze.com', '/ul', {'q': destino, 'navigate': 'yes'});
        break;

      default:
        uri = Uri.parse('geo:0,0?q=${Uri.encodeComponent(destino)}');
    }

    await _abrir(context, uri);
  }

  @override
  Widget build(BuildContext context) {
    final destino = direccion.trim();

    final habilitado = destino.isNotEmpty && destino != 'No disponible';

    return OutlinedButton.icon(
      onPressed: habilitado ? () => _seleccionar(context) : null,
      icon: const Icon(Icons.navigation),
      label: Text(titulo),
    );
  }
}
