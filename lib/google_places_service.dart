
import 'dart:js_interop';

@JS('google.maps.importLibrary')
external JSPromise<JSObject> _importLibrary(JSString nombre);

@JS()
extension type _PlacesLibrary(JSObject _) implements JSObject {
  @JS('AutocompleteSuggestion')
  external _AutocompleteSuggestion get autocompleteSuggestion;
}

@JS()
extension type _AutocompleteSuggestion(JSObject _)
    implements JSObject {
  external JSPromise<_AutocompleteResponse>
      fetchAutocompleteSuggestions(JSObject request);
}

@JS()
extension type _AutocompleteResponse(JSObject _)
    implements JSObject {
  external JSArray<_Suggestion> get suggestions;
}

@JS()
extension type _Suggestion(JSObject _) implements JSObject {
  external _PlacePrediction? get placePrediction;
}

@JS()
extension type _PlacePrediction(JSObject _)
    implements JSObject {
  external String get placeId;
  external _PredictionText get text;
  external _Place toPlace();
}

@JS()
extension type _PredictionText(JSObject _)
    implements JSObject {
  @JS('toString')
  external JSString obtenerTexto();
}

@JS()
extension type _Place(JSObject _) implements JSObject {
  external JSPromise<JSObject> fetchFields(JSObject request);
  external _LatLng? get location;
  external String? get formattedAddress;
  external JSArray<_AddressComponent>? get addressComponents;
}

@JS()
extension type _AddressComponent(JSObject _)
    implements JSObject {
  external String? get longText;
  external String? get shortText;
  external JSArray<JSString> get types;
}

@JS()
extension type _LatLng(JSObject _) implements JSObject {
  external double lat();
  external double lng();
}

@JS('google.maps.places.AutocompleteSessionToken')
extension type _SessionToken._(JSObject _)
    implements JSObject {
  external factory _SessionToken();
}

class SugerenciaDireccion {
  final String placeId;
  final String descripcion;
  final _PlacePrediction _prediccion;

  SugerenciaDireccion._(
    this._prediccion, {
    required this.placeId,
    required this.descripcion,
  });
}

class UbicacionSeleccionada {
  final String direccion;
  final double latitud;
  final double longitud;
  final String municipio;
  final String barrio;
  final String departamento;
  final String placeId;

  const UbicacionSeleccionada({
    required this.direccion,
    required this.latitud,
    required this.longitud,
    this.municipio = '',
    this.barrio = '',
    this.departamento = '',
    this.placeId = '',
  });
}

class GooglePlacesService {
  _SessionToken? _token;

  String _obtenerComponente(
    List<_AddressComponent> componentes,
    List<String> tipos,
  ) {
    for (final tipo in tipos) {
      for (final componente in componentes) {
        final tiposComponente = componente.types.toDart
            .map((elemento) => elemento.toDart)
            .toList();

        if (tiposComponente.contains(tipo)) {
          final texto = componente.longText?.trim() ?? '';

          if (texto.isNotEmpty) {
            return texto;
          }
        }
      }
    }

    return '';
  }

  Future<List<SugerenciaDireccion>> buscarDirecciones(
    String texto,
  ) async {
    if (texto.trim().length < 3) {
      return [];
    }

    final biblioteca = _PlacesLibrary(
      await _importLibrary('places'.toJS).toDart,
    );

    _token ??= _SessionToken();

    final solicitud = {
      'input': texto.trim(),
      'language': 'es',
      'region': 'co',
      'includedRegionCodes': ['co'],
      'sessionToken': _token,
      'locationBias': {
        'south': 6.00,
        'north': 6.50,
        'west': -75.75,
        'east': -75.35,
      },
    }.jsify() as JSObject;

    final respuesta = await biblioteca
        .autocompleteSuggestion
        .fetchAutocompleteSuggestions(solicitud)
        .toDart;

    final sugerencias = <SugerenciaDireccion>[];

    for (final sugerencia in respuesta.suggestions.toDart) {
      final prediccion = sugerencia.placePrediction;

      if (prediccion == null) continue;

      sugerencias.add(
        SugerenciaDireccion._(
          prediccion,
          placeId: prediccion.placeId,
          descripcion: prediccion.text.obtenerTexto().toDart,
        ),
      );
    }

    return sugerencias;
  }

  Future<UbicacionSeleccionada> obtenerUbicacion(
    SugerenciaDireccion sugerencia,
  ) async {
    final lugar = sugerencia._prediccion.toPlace();

    try {
      final solicitud = {
        'fields': [
          'formattedAddress',
          'location',
          'addressComponents',
        ],
      }.jsify() as JSObject;

      await lugar.fetchFields(solicitud).toDart;

      final ubicacion = lugar.location;

      if (ubicacion == null) {
        throw Exception(
          'No se encontraron las coordenadas.',
        );
      }

      final componentes =
          lugar.addressComponents?.toDart ??
              <_AddressComponent>[];

      final municipio = _obtenerComponente(
        componentes,
        [
          'administrative_area_level_2',
          'locality',
        ],
      );

      final barrio = _obtenerComponente(
        componentes,
        [
          'neighborhood',
          'sublocality_level_2',
          'sublocality_level_1',
          'sublocality',
        ],
      );

      final departamento = _obtenerComponente(
        componentes,
        [
          'administrative_area_level_1',
        ],
      );

      return UbicacionSeleccionada(
        direccion:
            lugar.formattedAddress ?? sugerencia.descripcion,
        latitud: ubicacion.lat(),
        longitud: ubicacion.lng(),
        municipio: municipio,
        barrio: barrio,
        departamento: departamento,
        placeId: sugerencia.placeId,
      );
    } finally {
      _token = null;
    }
  }

  void reiniciarSesion() {
    _token = null;
  }
}
