/* lib/mayusculas.js — mayúsculas al guardar (mayusculas-al-guardar-v2), lo aplica el despachador /api/:fn
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. */

/* mayusculas-al-guardar-v2: todo lo que se capture se guarda en MAYÚSCULAS (solo los campos de texto de esta lista; ver aplicar-mayusculas-al-guardar.js).
   Índice = posición del argumento (0 = token). 'S' = el argumento es el texto mismo. */
const _ENLACE = v => /https?:\/\//i.test(v) || /^\s*\//.test(v) || /drive\.google/i.test(v);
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
/* facturacion-f1: los clientes además llevan RFC y razón social en mayúsculas (correo_facturacion NO) */
const _CLI = { campos: _P.campos.concat(['rfc', 'razon_social']) };
const _COT = { campos: ['cliente', 'ciudad', 'atencion', 'descripcion', 'notas'],
  hijos: { bloques: { campos: ['nombre'], hijos: { partidas: { campos: ['descripcion', 'unidad'] } } } } };
const _PROD = { campos: ['nombre', 'categoria', 'unidad', 'notas'] };
const MAYUS_AL_GUARDAR = {
  crearCliente: { 1: _CLI }, actualizarCliente: { 2: _CLI },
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

module.exports = { _S, MAYUS_AL_GUARDAR, _mayusArgs };
