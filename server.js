/**********************************************************************
 * ORANGE DOMOTICS LOCAL — Servidor (Node.js + Express + SQLite)
 * Expone cada función del sistema como POST /api/<funcion>.
 * El adaptador del navegador (gas-shim.js) traduce google.script.run
 * a llamadas fetch a estas rutas, para reaprovechar el frontend.
 **********************************************************************/
const express = require('express');
const fs = require('fs');
const path = require('path');

/* Carga simple de variables de entorno desde .env (sin dependencias).
   fase2-modulos-v1: va ANTES de require('./lib/storage') y de cualquier módulo local que lea process.env al cargarse. */
try {
  const rutaEnv = path.join(__dirname, '.env');
  if (fs.existsSync(rutaEnv)) {
    for (const linea of fs.readFileSync(rutaEnv, 'utf8').split(/\r?\n/)) {
      const s = linea.trim();
      if (!s || s.startsWith('#')) continue;
      const i = s.indexOf('=');
      if (i < 0) continue;
      const k = s.slice(0, i).trim();
      let v = s.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (!(k in process.env)) process.env[k] = v;
    }
  }
} catch (e) { console.error('No se pudo leer .env:', e.message); }

/* fase2-storage-v1: todo archivo del sistema (cotizaciones, PDFs, fotos, facturas, NAS…) pasa por lib/storage.js.
   Claves 'área/ruta' (p. ej. 'pdfs/OE-0295.pdf', 'nas/Cliente/01. PROYECTO'); _ruta() da la ruta real en disco
   solo para lo que la necesita (python3, soffice, res.download, express.static, generadores de PDF). */
const storage = require('./lib/storage');   /* fase2-modulos-v1: server.js ya no la usa directo; se carga DESPUÉS de leer .env (lee OD_NAS_MONTAJE y OD_STORAGE_* al cargarse) */

const { seed } = require('./db');
const { validarSesion } = require('./lib/sesion');
const { _mayusArgs } = require('./lib/mayusculas');

seed(); // crea el esquema y el usuario inicial si no existen


/* fase2-modulos-v1 (Paso 2.3): server.js queda como punto de entrada. Cada dominio vive en modules/<nombre>.js
   y se registra con require('./modules/<nombre>')(ctx), EN EL MISMO ORDEN en que estaba en el server.js de una pieza:
   varios bloques envuelven funciones de bloques anteriores (avisos-v2, cot-editar-autorizada-v1, permisos, candado,
   seguridad-v1…) y el orden de esas envolturas es parte del comportamiento. Ayudas compartidas sin estado en lib/.
   ctx = { api, app, _permAls, _permPantalla, RUTAS } + lo que cada módulo publica para los siguientes. */
const api = {};

/* permisos-fase2-v1: antes del despachador. Guarda qué función pidió la pantalla y desde qué pantalla (Referer),
   para que el candado (al final del archivo) revise SOLO esa llamada y no las internas entre funciones api.*.
   Las funciones que no están en el mapa se anotan como 'sin_mapa' (nunca se bloquean). */
/* seguridad-v1: el contexto de la petición vive en AsyncLocalStorage (antes: variable global _permReq, que podía
   mezclarse entre peticiones concurrentes). Cada petición /api lleva su propio { fn, pantalla, hecho }. */
const { AsyncLocalStorage } = require('node:async_hooks');
const _permAls = new AsyncLocalStorage();
function _permPantalla(req) {
  try {
    const ref = String((req && req.headers && (req.headers.referer || req.headers.referrer)) || '');
    if (!ref) return '';
    const u = new URL(ref, 'http://x');
    const p = u.searchParams.get('p');
    if (p) return String(p).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30);
    const m = u.pathname.match(/\/([A-Za-z0-9_-]+)\.html?$/);
    return m ? m[1].toLowerCase().slice(0, 30) : '';
  } catch (e) { return ''; }
}

const ctx = { api, _permAls, _permPantalla };   /* app y RUTAS se agregan al crear Express */
const cargar = (...nombres) => nombres.forEach(n => require('./modules/' + n)(ctx));

/* ===================== MÓDULOS (1/2): antes de Express ===================== */
cargar('sesion', 'clientes', 'personal', 'catalogo', 'cotizaciones', 'nas', 'proyectos', 'reportes', 'almacen',
  'etiquetas',   /* etiquetas-entradas-v1: antes del candado, para que sus api.* queden con candado */
  'consultas', 'administrativo', 'tablero');

/* ===================== EXPRESS ===================== */
const app = express();
app.use(express.json({ limit: '15mb' }));

/* Ruteo de pantallas por ?p= (reaprovecha la navegación del frontend).
 *
 * El tablero es la pantalla principal. Se logra aquí, mapeando 'inicio' al
 * archivo tablero.html, en vez de editar Login.html y los tres botones de
 * "volver" de almacén, cotización y proyectos: todos apuntan a ?p=inicio y
 * así siguen funcionando sin tocarlos. Un solo lugar que cambiar, y ninguna
 * liga vieja o marcador del navegador se rompe.
 *
 * El menú anterior de tarjetas no se borra: queda en ?p=menu por si hace
 * falta volver a él mientras las demás pantallas se rehacen. */
const RUTAS = { login: 'login', inicio: 'tablero', tablero: 'tablero', menu: 'inicio', reportes: 'reportes', almacen: 'almacen', inventario: 'inventario', clientes: 'clientes', personal: 'personal', proveedores: 'proveedores', consultas: 'consultas', cotizacion: 'cotizacion', proyectos: 'proyectos', calendario: 'calendario', cobranza: 'cobranza', polizas: 'polizas', avisos: 'avisos', test_ios: 'test_ios' };
/* spa-raiz-v1: la raíz ya no sirve las pantallas viejas; todos entran a la SPA
   en /app/. Las ligas viejas /?p=xxx caen en su pantalla equivalente de la SPA
   (los demás parámetros se conservan). no-store para que ni el navegador ni la
   PWA guarden la respuesta vieja. RUTAS se queda por si hay que volver atrás. */
const SPA_DE_P = { cotizacion: 'cotizaciones', reportes: 'reportes', almacen: 'almacen', inventario: 'inventario', clientes: 'clientes', personal: 'personal', proveedores: 'proveedores', consultas: 'consultas', proyectos: 'proyectos', calendario: 'calendario', cobranza: 'cobranza', polizas: 'polizas', avisos: 'avisos' };
app.get(['/', '/index.html'], (req, res) => {
  const q = new URLSearchParams(req.query);
  const destino = SPA_DE_P[q.get('p')] || '';
  q.delete('p');
  const resto = q.toString();
  res.set('Cache-Control', 'no-store');
  res.redirect(302, '/app/' + destino + (resto ? '?' + resto : ''));
});
/* spa-raiz-v1: el SW y el manifiesto siempre se revalidan, para que la PWA instalada tome los cambios */
app.get(['/sw.js', '/manifest.webmanifest'], (req, res, next) => { res.set('Cache-Control', 'no-cache'); next(); });
app.use(express.static(path.join(__dirname, 'public')));
/* fase4-react-v1: SPA en /app conviviendo con el frontend actual */
app.get(['/app', '/app/*'], (req, res) => {
  const indexApp = path.join(__dirname, 'public', 'app', 'index.html');
  if (!fs.existsSync(indexApp)) return res.status(404).send('SPA no compilada. Corre: cd client && npm run build');
  res.sendFile(indexApp);
});
/* Fotos de los reportes. Van en su propia carpeta y no dentro de public/
   para que no se mezclen con el código de las pantallas al respaldar o
   al desplegar. */
app.use('/fotos', express.static(ctx.DIR_FOTOS, { fallthrough: true, maxAge: '7d' }));
/* PDFs de los reportes. Se generan al crear el reporte; este endpoint permite
   además (re)generar el PDF de cualquier folio existente bajo demanda. */
/* permisos-fase2-v1: descargas (/pdfs y /descargar/*, menos las de factura que ya traen su propia guardia).
   Piden sesión (?t=) y Ver en el módulo de la ruta. Sin sesión válida responden una página mínima que toma od_token
   del navegador y reintenta con ?t= (así siguen sirviendo las ligas de Slack); si no hay sesión, pide iniciarla.
   En modo 'registro' la falta de permiso solo se anota; en modo 'bloqueo' responde 403. */
app.use((req, res, next) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const p = String(req.path || '');
    if (!/^\/(pdfs|descargar)(\/|$)/.test(p)) return next();
    if (/^\/descargar\/(factura|factura-cobranza)(\/|$)/.test(p)) return next();
    let t = req.query ? req.query.t : '';
    if (Array.isArray(t)) t = t[0];
    t = String(t || '').split('?')[0].trim();
    if (!t) t = ctx._dsCookie(req, 'od_token');   /* descargas-sesion-v1: también por cookie */
    const u = t ? validarSesion(t) : null;
    if (!u) return res.status(401).set('Cache-Control', 'no-store').type('html').send(ctx._dsAbsoluta(req, ctx._permPaginaDoc('sesion', '')));
    const ruta = ctx._permRutaDescarga(p);
    if (ruta && ruta.m && ruta.m.length) {
      const fallo = ctx._permRevisaDescarga(u, ruta, _permPantalla(req));
      if (fallo) return res.status(403).set('Cache-Control', 'no-store').type('html').send(ctx._dsAbsoluta(req, ctx._permPaginaDoc('permiso', fallo)));
    }
  } catch (e) { console.error('[permisos-fase2] descarga:', e.message); }
  next();
});
/* /permisos-fase2-v1 (descargas) */
app.use('/pdfs', express.static(ctx.DIR_PDF, { fallthrough: true, maxAge: 0, setHeaders: res => res.set('Cache-Control', 'no-cache') }));   /* rapidos-v1: antes maxAge '7d' */
Object.assign(ctx, { app, RUTAS });

/* ===================== MÓDULOS (2/2): con rutas propias y envolturas ===================== */
cargar('cobranza', 'descargas', 'ia', 'calendario', 'polizas', 'avisos', 'polizas-cubiertos',
  'polizas-reporte-mensual', 'cotizacion-autorizada', 'permisos', 'proyecto-sin-factura', 'levantamientos',
  'proyecto-planos',   /* proyectos-planos-v1: antes del candado, para quedar envuelto */
  'proyecto-excluir-tablero',   /* proyecto-excluir-tablero-v1: después de proyecto-sin-factura (envuelve su actualizarProyecto) y antes del candado */
  'permisos-candado',
  'cotizacion-lista-moneda', 'seguridad', 'cotizacion-financiera');   /* cotizacion-financiera-v1: después de seguridad */

/* ===================== DESPACHADOR /api/:fn ===================== */
// Dispatcher: POST /api/<funcion> con body = [arg1, arg2, ...]
/* Usuario monitor (accesos.calendario = 'solo'): únicas funciones permitidas. */
/* aplicar-calendario-monitor */
const FN_MONITOR = new Set(['getSesion', 'cerrarSesion', 'eventosCalendario', 'iniciarSesion']);
function esMonitor(args) {
  try { const t = args[0]; if (typeof t !== 'string') return false; const u = validarSesion(t); return !!(u && u.accesos && u.accesos.calendario === 'solo'); } catch (e) { return false; }
}

app.use('/api', (req, res, next) => {
  let q = null;
  try {
    const fn = String(req.path || '').replace(/^\/+/, '').split('/')[0];
    q = { fn, pantalla: _permPantalla(req), hecho: false };
    if (fn && Object.prototype.hasOwnProperty.call(api, fn) && typeof ctx._permSinMapa === 'function') ctx._permSinMapa(fn, Array.isArray(req.body) ? req.body[0] : '', q.pantalla);
  } catch (e) { q = null; console.error('[permisos-fase2]', e.message); }
  if (q) return _permAls.run(q, next);   /* seguridad-v1: el resto de la petición corre con SU contexto */
  next();
});
/* /permisos-fase2-v1 (despachador) */

app.post('/api/:fn', async (req, res) => {   /* fase2-async-v1 */
  const fn = api[req.params.fn];
  if (!fn) return res.json({ __error: 'Función no encontrada: ' + req.params.fn });
  try {
    const args = Array.isArray(req.body) ? req.body : [];
    if (!FN_MONITOR.has(req.params.fn) && esMonitor(args)) throw new Error('Este usuario es solo monitor del calendario.');
    /* fase2-async-v1: await da el mismo valor si la función es síncrona y espera la promesa si es async.
       El contexto de _permAls (AsyncLocalStorage) sigue vivo después del await; el filtro de costos se aplica al valor ya resuelto. */
    const r = await fn.apply(null, _mayusArgs(req.params.fn, args));
    res.json(ctx._costosFiltra(req.params.fn, args[0], r));   /* seguridad-v1: costos */
  } catch (e) {
    res.json({ __error: e.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Orange Domotics local en http://localhost:' + PORT));
/* aplicar-inventario-servicio */
