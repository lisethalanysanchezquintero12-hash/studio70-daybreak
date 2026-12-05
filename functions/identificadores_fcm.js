/**
 * Valida el formato de un Firebase Installation ID.
 * @param {string} fid Identificador de instalacion.
 * @return {boolean} Resultado de la validacion.
 */
function fidValido(fid) {
  return typeof fid === "string" &&
    fid.length === 22 &&
    /^[cdef][A-Za-z0-9_-]{21}$/.test(fid);
}

/**
 * Identifica un token utilizado en simulaciones locales.
 * @param {string} token Identificador simulado.
 * @return {boolean} Resultado de la validacion.
 */
function tokenSimuladoValido(token) {
  return typeof token === "string" &&
    token.length >= 20 &&
    token.length <= 4096 &&
    !/\s/.test(token) &&
    /^STUDIO70_(ANDROID_PRUEBA|TOKEN_SIMULADO)_[A-Za-z0-9_-]+$/
        .test(token);
}

module.exports = {
  fidValido,
  tokenSimuladoValido,
};
