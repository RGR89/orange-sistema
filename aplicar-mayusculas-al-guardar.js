/* aplicar-mayusculas-al-guardar.js — server.js: lo que se capture de aquí en adelante se guarda SIEMPRE en MAYÚSCULAS
 * (nombres, descripciones, direcciones, notas y motivos), aunque se escriba en minúsculas.
 * Cómo: en el despachador /api/:fn, antes de ejecutar la función se convierten SOLO los campos de texto de la lista;
 * no se tocan estatus, tipos, correos, usuario, claves, códigos, folios, marcas/modelos ni enlaces (http…) o rutas (/…).
 *   node aplicar-mayusculas-al-guardar.js [--simular] [carpeta-del-servidor]      (luego: pm2 restart orange)
 * Respaldo: server.js.backup-mayusal-<sello>. Revisa TODO antes de escribir y aborta sin tocar nada si algo no coincide. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const args = process.argv.slice(2);
const SIM = args.includes('--simular');
const base = path.resolve(args.filter(a => !a.startsWith('--'))[0] || '.');
const f = path.join(base, 'server.js');
if (!fs.existsSync(f)) { console.error('ABORTO (no se escribió nada):\n - FALTA ' + f); process.exit(1); }
const S = fs.readFileSync(f, 'utf8');
const MARCA = 'mayusculas-al-guardar-v2';
if (S.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
if (S.includes('mayusculas-al-guardar-v1')) { console.error('ABORTO: ya hay una versión v1 aplicada; avísame antes de continuar.'); process.exit(1); }
const ANCLA_DISP = "app.post('/api/:fn', (req, res) => {";
const ANCLA_EJEC = "res.json(fn.apply(null, args));";
const errores = [];
[[ANCLA_DISP, 'el despachador'], [ANCLA_EJEC, 'la ejecución del despachador']].forEach(([a, nom]) => {
  const n = S.split(a).length - 1; if (n !== 1) errores.push(nom + ' "' + a + '" aparece ' + n + ' veces (debe ser 1)');
});
const FUNCIONES = ['crearCliente','actualizarCliente','crearDireccion','crearProveedor','actualizarProveedor','crearPersonal','actualizarPersonal',
  'crearProducto','actualizarProducto','agregarCategoria','agregarUnidad','agregarBloque','guardarCotizacion','crearCotizacion','eliminarCotizacion','actualizarProyecto',
  'registrarOrdenEntrada','registrarOrdenSalida','registrarDevolucion','crearReporte','anularOrden','crearEvento','actualizarEvento',
  'cobranzaNuevaCuenta','cobranzaGuardarCuenta','cobranzaAnularPago','cobranzaDescCorta','vincularSustituto'];
FUNCIONES.forEach(fn => { const c = S.split('api.' + fn + ' = ').length - 1; if (c !== 1) errores.push('api.' + fn + ' aparece ' + c + ' veces (debe ser 1); server.js no es la versión esperada'); });
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }

const BLOQUE = `/* ${MARCA}: todo lo que se capture se guarda en MAYÚSCULAS (solo los campos de texto de esta lista; ver aplicar-mayusculas-al-guardar.js).
   Índice = posición del argumento (0 = token). 'S' = el argumento es el texto mismo. */
const _ENLACE = v => /https?:\\/\\//i.test(v) || /^\\s*\\//.test(v) || /drive\\.google/i.test(v);
const _MAY = v => (typeof v === 'string' && v && !_ENLACE(v)) ? v.toUpperCase() : v;
function _mayusObj(o, spec) {
  if (!o || typeof o !== 'object') return o;
  const c = Array.isArray(o) ? o.slice() : Object.assign({}, o);
  (spec.campos || []).forEach(k => { if (typeof c[k] === 'string') c[k] = _MAY(c[k]); });
  Object.keys(spec.hijos || {}).forEach(k => { if (Array.isArray(c[k])) c[k] = c[k].map(x => _mayusObj(x, spec.hijos[k])); });
  return c;
}
const _S = 'S';
const _P = { campos: ['nombre', 'contacto', 'direccion', 'notas'] };
const _COT = { campos: ['cliente', 'ciudad', 'atencion', 'descripcion', 'notas'],
  hijos: { bloques: { campos: ['nombre'], hijos: { partidas: { campos: ['descripcion', 'unidad'] } } } } };
const _PROD = { campos: ['nombre', 'categoria', 'unidad', 'notas'] };
const MAYUS_AL_GUARDAR = {
  crearCliente: { 1: _P }, actualizarCliente: { 2: _P },
  crearDireccion: { 1: { campos: ['etiqueta', 'direccion', 'notas'] } },
  crearProveedor: { 1: _P }, actualizarProveedor: { 2: _P },
  crearPersonal: { 1: { campos: ['nombre'] } }, actualizarPersonal: { 2: { campos: ['nombre'] } },
  crearProducto: { 1: _PROD }, actualizarProducto: { 2: _PROD },
  agregarCategoria: { 1: _S }, agregarUnidad: { 1: _S }, agregarBloque: { 1: _S },
  guardarCotizacion: { 1: _COT }, crearCotizacion: { 1: _COT },
  eliminarCotizacion: { 2: _S },
  actualizarProyecto: { 2: { campos: ['nombre', 'direccion', 'responsable', 'notas'] } },
  registrarOrdenEntrada: { 1: { hijos: { lineas: { campos: ['notas', 'unidad'] } } } },
  registrarOrdenSalida: { 1: { hijos: { lineas: { campos: ['notas', 'unidad', 'proyecto'] } } } },
  registrarDevolucion: { 1: { hijos: { lineas: { campos: ['notas', 'unidad'] } } } },
  crearReporte: { 1: { campos: ['direccion', 'descripcion'], hijos: { materiales: { campos: ['unidad'] } } } },
  anularOrden: { 3: _S },
  crearEvento: { 1: { campos: ['titulo', 'descripcion'] } }, actualizarEvento: { 2: { campos: ['titulo', 'descripcion'] } },
  cobranzaNuevaCuenta: { 1: { campos: ['concepto', 'ref', 'cliente'] } },
  cobranzaGuardarCuenta: { 2: { campos: ['concepto', 'notas'] } },
  cobranzaAnularPago: { 2: _S }, cobranzaDescCorta: { 3: _S }, vincularSustituto: { 4: _S },
};
function _mayusArgs(fn, args) {
  const reglas = MAYUS_AL_GUARDAR[fn]; if (!reglas) return args;
  const a = args.slice();
  Object.keys(reglas).forEach(i => { const r = reglas[i]; if (+i < a.length) a[i] = (r === _S) ? _MAY(a[i]) : _mayusObj(a[i], r); });
  return a;
}

`;
let S2 = S.replace(ANCLA_DISP, () => BLOQUE + ANCLA_DISP);
S2 = S2.replace(ANCLA_EJEC, () => "res.json(fn.apply(null, _mayusArgs(req.params.fn, args)));");
try { new vm.Script(Module.wrap(S2)); } catch (e) { console.error('ABORTO (no se escribió nada):\n - server.js quedaría con error de sintaxis: ' + e.message); process.exit(1); }
if (SIM) { console.log('SIMULACIÓN: se aplicaría a ' + FUNCIONES.length + ' funciones de guardado (sintaxis OK). No se escribió nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-mayusal-' + sello);
fs.writeFileSync(f, S2);
console.log('APLICADO (' + FUNCIONES.length + ' funciones de guardado). Respaldo: server.js.backup-mayusal-' + sello + '\nAhora: pm2 restart orange   (unos segundos de corte).');
