/**********************************************************************
 * lib/storage.js — Capa de almacenamiento de archivos (fase2-storage-v1)
 *
 * Todo archivo que el sistema guarda o lee (cotizaciones, PDFs, fotos,
 * facturas, estados de cuenta, reportes mensuales, logos y la carpeta de
 * Operaciones del NAS) pasa por aquí. server.js ya no arma rutas de disco:
 * habla en CLAVES, que son rutas relativas con el ÁREA como primer tramo:
 *
 *     'pdfs/OE-0295.pdf'
 *     'cotizaciones/COT-0060.xlsx'
 *     'facturas/PRY-0012/PRY-0012_COT-0060_anticipo_<uuid>.pdf'
 *     'nas/Cliente X/PROYECTOS/22. AUTOMATIZACION/01 COTIZACION'
 *
 * Así la misma clave sirve mañana como "object key" de Cloudflare R2 / S3.
 *
 * Driver 'local' (el único por ahora y el de siempre): cada área es una
 * carpeta del disco, EXACTAMENTE la misma de antes de esta capa:
 *     cotizaciones, fotos, pdfs, cotizaciones-sat, facturas, estados-cuenta,
 *     reportes-mensuales, logos-clientes  →  <carpeta del sistema>/<área>
 *     nas  →  $OD_NAS_MONTAJE/01 Orange Domotics Operaciones  (/mnt/operacion por omisión)
 *
 * Multi-empresa (SaaS, a futuro): toda función acepta opts.empresaId. Si se
 * pasa (o si existe OD_STORAGE_PREFIJO), la clave se guarda bajo
 * 'empresas/<empresaId>/'. Sin empresaId todo queda donde siempre.
 *
 * Variables de entorno (todas opcionales; sin ellas = comportamiento actual):
 *     OD_STORAGE_DRIVER   'local' (único soportado hoy)
 *     OD_STORAGE_RAIZ     carpeta base de las áreas locales (por omisión, la del sistema)
 *     OD_STORAGE_PREFIJO  empresa por omisión (vacío = sin prefijo)
 *     OD_NAS_MONTAJE      punto de montaje del NAS (por omisión /mnt/operacion)
 *
 * Cada operación existe en versión async (fs.promises) y, para el código
 * que todavía es síncrono, en versión ...Sync con el mismo resultado.
 **********************************************************************/
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const DRIVER = String(process.env.OD_STORAGE_DRIVER || 'local').trim().toLowerCase();
if (DRIVER !== 'local') {
  /* Mejor no arrancar que escribir en el disco local creyendo que va a la nube. */
  throw new Error('[storage] OD_STORAGE_DRIVER="' + DRIVER + '" aún no está implementado (solo "local").');
}

const RAIZ = path.resolve(process.env.OD_STORAGE_RAIZ || path.join(__dirname, '..'));
const NAS_MONTAJE = process.env.OD_NAS_MONTAJE || '/mnt/operacion';
const NAS_BASE = path.join(NAS_MONTAJE, '01 Orange Domotics Operaciones');
const PREFIJO = String(process.env.OD_STORAGE_PREFIJO || '').trim();

const AREAS_LOCALES = ['cotizaciones', 'fotos', 'pdfs', 'cotizaciones-sat', 'facturas', 'estados-cuenta', 'reportes-mensuales', 'logos-clientes',
  'planos'];   /* proyectos-planos-v1: PDF originales de los planos de cada proyecto y fotos de recorrido */
const AREAS = Object.freeze(AREAS_LOCALES.concat(['nas']));

/* ---------- claves y rutas ---------- */

/* Arma una clave a partir de tramos: clave('facturas', 'PRY-1', 'a.pdf') → 'facturas/PRY-1/a.pdf'.
   Acepta tramos que ya traen '/' (p. ej. proyectos.carpeta_nas). Los vacíos se omiten. */
function clave(...tramos) {
  return tramos.filter(t => t !== undefined && t !== null && String(t) !== '')
    .map(t => String(t).split(/[\\/]+/).filter(Boolean).join('/')).filter(Boolean).join('/');
}
function _partes(k) {
  const s = String(k || '').split(/[\\/]+/).filter(Boolean);
  if (!s.length) throw new Error('[storage] clave vacía');
  const area = s[0];
  if (AREAS.indexOf(area) < 0) throw new Error('[storage] área desconocida: "' + area + '"');
  if (s.some(t => t === '..' || t === '.')) throw new Error('[storage] clave no válida: ' + k);
  return { area, resto: s.slice(1) };
}
function _empresa(opts) {
  const e = String((opts && opts.empresaId) || PREFIJO || '').trim();
  if (e && !/^[A-Za-z0-9_-]{1,64}$/.test(e)) throw new Error('[storage] empresaId no válido: ' + e);
  return e;
}
function raizArea(area, opts) {
  if (AREAS.indexOf(area) < 0) throw new Error('[storage] área desconocida: "' + area + '"');
  const e = _empresa(opts);
  if (area === 'nas') return e ? path.join(NAS_BASE, 'empresas', e) : NAS_BASE;
  return e ? path.join(RAIZ, 'empresas', e, area) : path.join(RAIZ, area);
}
/* Ruta real en disco de una clave. Solo para lo que forzosamente necesita un archivo local
   (python3, soffice, pdfunite, res.download, express.static, generadores de PDF). */
function rutaLocal(k, opts) {
  const { area, resto } = _partes(k);
  const base = raizArea(area, opts);
  const abs = path.join(base, ...resto);
  if (abs !== base && !abs.startsWith(base + path.sep)) throw new Error('[storage] la clave se sale de su área: ' + k);
  return abs;
}
/* Inverso de rutaLocal: de una ruta absoluta (p. ej. guardada en la BD) a su clave; null si no es de ninguna área. */
function claveDeRuta(abs, opts) {
  if (!abs) return null;
  const a = path.resolve(String(abs));
  let mejor = null;
  for (const area of AREAS) {
    const base = raizArea(area, opts);
    if (a === base || a.startsWith(base + path.sep)) {
      if (!mejor || base.length > mejor.base.length) mejor = { area, base };
    }
  }
  if (!mejor) return null;
  return clave(mejor.area, path.relative(mejor.base, a));
}
function nombre(k) { return path.posix.basename(clave(k)); }
function extension(k) { return path.posix.extname(clave(k)); }
function carpetaDe(k) { return path.posix.dirname(clave(k)); }

/* ---------- permisos del NAS ----------
   proyecto-carpeta-nas-permisos-v1: lo que el sistema crea en el NAS queda abierto a todos sus usuarios. */
function _abre(abs, esDir) {
  try { fs.chmodSync(abs, esDir ? 0o777 : 0o666); } catch (e) { console.error('[carpeta-nas] permiso:', e.message); }
}
async function _abreP(abs, esDir) {
  try { await fsp.chmod(abs, esDir ? 0o777 : 0o666); } catch (e) { console.error('[carpeta-nas] permiso:', e.message); }
}

/* ---------- NAS ---------- */
/* ¿El NAS está montado de verdad? Si /mnt/operacion es solo una carpeta del contenedor, NO
   (así no se llena el disco del servidor creyendo que es el NAS). */
function nasMontado() {
  try {
    const mi = fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n');
    const montado = mi.some(l => (l.split(' ')[4] || '') === NAS_MONTAJE);
    return montado && fs.existsSync(NAS_BASE) && fs.statSync(NAS_BASE).isDirectory();
  } catch (e) { return false; }
}

/* ---------- existencia e información ---------- */
function existeArchivoSync(k, opts) { return fs.existsSync(rutaLocal(k, opts)); }
async function existeArchivo(k, opts) {
  try { await fsp.access(rutaLocal(k, opts)); return true; } catch (e) { return false; }
}
function _info(st) { return st ? { tamano: st.size, modificadoMs: st.mtimeMs, esCarpeta: st.isDirectory() } : null; }
function infoSync(k, opts) { try { return _info(fs.statSync(rutaLocal(k, opts))); } catch (e) { return null; } }
async function info(k, opts) { try { return _info(await fsp.stat(rutaLocal(k, opts))); } catch (e) { return null; } }
function esCarpetaSync(k, opts) { const i = infoSync(k, opts); return !!(i && i.esCarpeta); }

/* ---------- carpetas ---------- */
/* Crea la carpeta (y sus padres) si no existe. opts.abierta: permisos 777 (NAS). */
function asegurarCarpetaSync(k, opts) {
  const abs = rutaLocal(k, opts);
  if (fs.existsSync(abs)) return abs;
  fs.mkdirSync(abs, { recursive: true });
  if (opts && opts.abierta) _abre(abs, true);
  return abs;
}
async function asegurarCarpeta(k, opts) {
  const abs = rutaLocal(k, opts);
  if (await existeArchivo(k, opts)) return abs;
  await fsp.mkdir(abs, { recursive: true });
  if (opts && opts.abierta) await _abreP(abs, true);
  return abs;
}
/* Crea UNA carpeta (el padre debe existir); falla si ya existe. Es lo que se usa en el NAS para no inventar rutas. */
function crearCarpetaSync(k, opts) {
  const abs = rutaLocal(k, opts);
  fs.mkdirSync(abs);
  if (opts && opts.abierta) _abre(abs, true);
  return abs;
}
async function crearCarpeta(k, opts) {
  const abs = rutaLocal(k, opts);
  await fsp.mkdir(abs);
  if (opts && opts.abierta) await _abreP(abs, true);
  return abs;
}
/* Nombres dentro de una carpeta. opts.soloCarpetas: solo subcarpetas. Si la carpeta no existe → error (como readdir). */
function listarSync(k, opts) {
  const abs = rutaLocal(k, opts);
  if (opts && opts.soloCarpetas) return fs.readdirSync(abs, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
  return fs.readdirSync(abs);
}
async function listar(k, opts) {
  const abs = rutaLocal(k, opts);
  if (opts && opts.soloCarpetas) return (await fsp.readdir(abs, { withFileTypes: true })).filter(d => d.isDirectory()).map(d => d.name);
  return fsp.readdir(abs);
}

/* ---------- archivos ---------- */
/* Guarda (sobrescribe). Crea la carpeta si falta. opts.abierto: permisos 666 (NAS). opts.encoding para texto. */
function guardarArchivoSync(k, datos, opts) {
  const abs = rutaLocal(k, opts);
  const dir = path.dirname(abs);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(abs, datos, opts && opts.encoding ? opts.encoding : undefined);
  if (opts && opts.abierto) _abre(abs, false);
  return abs;
}
async function guardarArchivo(k, datos, opts) {
  const abs = rutaLocal(k, opts);
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  await fsp.writeFile(abs, datos, opts && opts.encoding ? opts.encoding : undefined);
  if (opts && opts.abierto) await _abreP(abs, false);
  return abs;
}
function leerArchivoSync(k, opts) { return fs.readFileSync(rutaLocal(k, opts), opts && opts.encoding ? opts.encoding : undefined); }
async function leerArchivo(k, opts) { return fsp.readFile(rutaLocal(k, opts), opts && opts.encoding ? opts.encoding : undefined); }
/* Borra si existe; no falla si no estaba. Regresa true si borró algo. */
function eliminarArchivoSync(k, opts) {
  try { fs.unlinkSync(rutaLocal(k, opts)); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}
async function eliminarArchivo(k, opts) {
  try { await fsp.unlink(rutaLocal(k, opts)); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}
/* Copia entre claves (también entre áreas: pdfs → nas). opts.abierto: permisos 666 en el destino. */
function copiarArchivoSync(origen, destino, opts) {
  const d = rutaLocal(destino, opts);
  fs.copyFileSync(rutaLocal(origen, opts), d);
  if (opts && opts.abierto) _abre(d, false);
  return d;
}
async function copiarArchivo(origen, destino, opts) {
  const d = rutaLocal(destino, opts);
  await fsp.copyFile(rutaLocal(origen, opts), d);
  if (opts && opts.abierto) await _abreP(d, false);
  return d;
}
/* Mueve / renombra (archivo o carpeta) dentro del mismo almacenamiento. */
function moverSync(origen, destino, opts) { fs.renameSync(rutaLocal(origen, opts), rutaLocal(destino, opts)); }
async function mover(origen, destino, opts) { await fsp.rename(rutaLocal(origen, opts), rutaLocal(destino, opts)); }

module.exports = {
  DRIVER, AREAS, RAIZ, NAS_MONTAJE, NAS_BASE,
  clave, rutaLocal, claveDeRuta, raizArea, nombre, extension, carpetaDe,
  nasMontado,
  existeArchivo, existeArchivoSync, info, infoSync, esCarpetaSync,
  asegurarCarpeta, asegurarCarpetaSync, crearCarpeta, crearCarpetaSync, listar, listarSync,
  guardarArchivo, guardarArchivoSync, leerArchivo, leerArchivoSync,
  eliminarArchivo, eliminarArchivoSync, copiarArchivo, copiarArchivoSync, mover, moverSync
};
