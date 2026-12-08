/* lib/archivos.js — ayudas de rutas sobre lib/storage.js: _ruta() y _kDescarga()
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. */
const path = require('path');
const storage = require('./storage');

const _ruta = (...tramos) => storage.rutaLocal(storage.clave(...tramos));
/* Clave de un archivo pedido por URL: solo el nombre, nunca '.', '..' ni subcarpetas. null = no válido. */
function _kDescarga(area, archivo) { const n = path.basename(String(archivo || '')); return (!n || n === '.' || n === '..') ? null : storage.clave(area, n); }

module.exports = { _ruta, _kDescarga };
