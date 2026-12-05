const sharp = require("sharp");

const {HttpsError} = require(
    "firebase-functions/v2/https",
);

const {
  validarDocumento,
  TAMANO_MAXIMO,
} = require("./documentos_mensajeros");

const LIMITES_IMAGEN = Object.freeze({
  PIXELES_MAXIMOS: 20000000,
  DIMENSION_ENTRADA_MAXIMA: 10000,
  DIMENSION_PERFIL: 1024,
  DIMENSION_DOCUMENTO: 2560,
  CALIDAD_PERFIL: 85,
  CALIDAD_DOCUMENTO: 92,
});

sharp.cache(false);
sharp.concurrency(1);

/**
 * Comprueba la estructura de un PNG no animado.
 * @param {Buffer} archivo Parametro archivo.
 */
function validarPNGEstatico(archivo) {
  const firma = Buffer.from([
    137, 80, 78, 71, 13, 10, 26, 10,
  ]);

  /**
   * Rechaza una estructura PNG invalida.
   */
  function rechazarPNG() {
    throw new HttpsError(
        "invalid-argument",
        "La estructura PNG no es valida.",
    );
  }

  if (!Buffer.isBuffer(archivo) ||
      archivo.length < 45 ||
      !archivo.subarray(0, 8).equals(firma)) {
    rechazarPNG();
  }

  let posicion = 8;
  let bloques = 0;
  let tieneCabecera = false;
  let tieneDatos = false;
  let tieneFinal = false;

  while (posicion < archivo.length) {
    bloques++;

    if (bloques > 10000 ||
        archivo.length - posicion < 12) {
      rechazarPNG();
    }

    const longitud = archivo.readUInt32BE(
        posicion,
    );

    if (longitud > 0x7fffffff ||
        longitud > archivo.length - posicion - 12) {
      rechazarPNG();
    }

    const tipo = archivo.toString(
        "latin1",
        posicion + 4,
        posicion + 8,
    );

    if (!/^[A-Za-z]{4}$/.test(tipo)) {
      rechazarPNG();
    }

    if (tipo === "acTL" ||
        tipo === "fcTL" ||
        tipo === "fdAT") {
      throw new HttpsError(
          "invalid-argument",
          "No se permiten imagenes PNG animadas.",
      );
    }

    if (bloques === 1 && tipo !== "IHDR") {
      rechazarPNG();
    }

    if (tipo === "IHDR") {
      if (tieneCabecera ||
          bloques !== 1 ||
          longitud !== 13) {
        rechazarPNG();
      }

      tieneCabecera = true;
    }

    if (tipo === "IDAT") {
      tieneDatos = true;
    }

    const siguiente = posicion + 12 + longitud;

    if (tipo === "IEND") {
      if (longitud !== 0 ||
          !tieneCabecera ||
          !tieneDatos ||
          siguiente !== archivo.length) {
        rechazarPNG();
      }

      tieneFinal = true;
      posicion = siguiente;
      break;
    }

    posicion = siguiente;
  }

  if (!tieneCabecera ||
      !tieneDatos ||
      !tieneFinal ||
      posicion !== archivo.length) {
    rechazarPNG();
  }
}

/**
 * Normaliza una imagen documental.
 * @param {string} tipo Parametro tipo.
 * @param {Buffer} contenido Parametro contenido.
 * @return {Promise<Object>} Resultado de la operacion.
 */
async function normalizarImagenDocumental(
    tipo,
    contenido,
) {
  const validacion = validarDocumento(
      tipo,
      contenido,
  );

  if (validacion.formato !== "image/png" &&
      validacion.formato !== "image/jpeg") {
    throw new HttpsError(
        "invalid-argument",
        "El archivo debe ser una imagen JPG o PNG.",
    );
  }

  const archivo = Buffer.from(contenido);

  if (validacion.formato === "image/png") {
    validarPNGEstatico(archivo);
  }

  const opciones = {
    limitInputPixels: LIMITES_IMAGEN.PIXELES_MAXIMOS,
    failOn: "warning",
    sequentialRead: true,
  };

  let metadata;

  try {
    metadata = await sharp(
        archivo,
        opciones,
    ).metadata();
  } catch {
    throw new HttpsError(
        "invalid-argument",
        "La imagen esta danada o supera los limites.",
    );
  }

  const formatoEsperado =
    validacion.formato === "image/png" ?
      "png" : "jpeg";

  if (metadata.format !== formatoEsperado) {
    throw new HttpsError(
        "invalid-argument",
        "El formato real de la imagen no coincide.",
    );
  }

  if (!Number.isSafeInteger(metadata.width) ||
      !Number.isSafeInteger(metadata.height) ||
      metadata.width < 1 ||
      metadata.height < 1 ||
      metadata.width >
        LIMITES_IMAGEN.DIMENSION_ENTRADA_MAXIMA ||
      metadata.height >
        LIMITES_IMAGEN.DIMENSION_ENTRADA_MAXIMA ||
      metadata.width * metadata.height >
        LIMITES_IMAGEN.PIXELES_MAXIMOS) {
    throw new HttpsError(
        "invalid-argument",
        "La resolucion de la imagen no esta permitida.",
    );
  }

  if ((metadata.pages || 1) !== 1) {
    throw new HttpsError(
        "invalid-argument",
        "No se permiten imagenes animadas.",
    );
  }

  const esPerfil = tipo === "foto_perfil";

  const dimension = esPerfil ?
    LIMITES_IMAGEN.DIMENSION_PERFIL :
    LIMITES_IMAGEN.DIMENSION_DOCUMENTO;

  const calidad = esPerfil ?
    LIMITES_IMAGEN.CALIDAD_PERFIL :
    LIMITES_IMAGEN.CALIDAD_DOCUMENTO;

  let resultado;

  try {
    resultado = await sharp(archivo, opciones)
        .rotate()
        .resize({
          width: dimension,
          height: dimension,
          fit: "inside",
          withoutEnlargement: true,
        })
        .flatten({
          background: "#ffffff",
        })
        .toColourspace("srgb")
        .jpeg({
          quality: calidad,
          chromaSubsampling: "4:4:4",
        })
        .toBuffer({
          resolveWithObject: true,
        });
  } catch {
    throw new HttpsError(
        "invalid-argument",
        "No fue posible procesar la imagen.",
    );
  }

  if (!Buffer.isBuffer(resultado.data) ||
      resultado.data.length === 0 ||
      resultado.data.length > TAMANO_MAXIMO ||
      resultado.info.format !== "jpeg" ||
      resultado.info.width < 1 ||
      resultado.info.height < 1 ||
      resultado.info.width > dimension ||
      resultado.info.height > dimension) {
    throw new HttpsError(
        "invalid-argument",
        "La imagen procesada no cumple los limites.",
    );
  }

  return {
    tipo,
    formato: "image/jpeg",
    contenido: resultado.data,
    tamano: resultado.data.length,
    tamanoOriginal: archivo.length,
    ancho: resultado.info.width,
    alto: resultado.info.height,
  };
}

module.exports = {
  LIMITES_IMAGEN,
  normalizarImagenDocumental,
};
