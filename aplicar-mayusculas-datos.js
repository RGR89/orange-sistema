/* aplicar-mayusculas-datos.js — Convierte a MAYÚSCULAS los textos que ya están guardados (nombres, descripciones, direcciones, notas y motivos).
 *   node aplicar-mayusculas-datos.js --simular [carpeta]   → solo muestra qué cambiaría; NO escribe nada.
 *   node aplicar-mayusculas-datos.js [carpeta]             → respaldo de la base + conversión (todo en una sola transacción; si algo falla no queda nada a medias).
 * NO toca: estatus, tipos, roles, permisos, usuario, correos, enlaces/rutas, tokens, contraseñas, códigos, folios ni configuración.
 * Los valores que sean un enlace (http…) o una ruta (/…) se dejan como están. Catálogos (categorías, unidades, bloques): si al convertir queda un nombre repetido, se UNIFICAN en uno.
 * Respaldo: respaldos/antes-mayusculas-<sello>.db dentro de la carpeta del servidor. Idempotente.
 */
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const SIM = args.includes('--simular');
const base = path.resolve(args.filter(a => !a.startsWith('--'))[0] || '.');
const fDb = path.join(base, 'datos.db');
if (!fs.existsSync(fDb)) { console.error('ABORTO: no encuentro ' + fDb); process.exit(1); }
let Database; try { Database = require(path.join(base, 'node_modules', 'better-sqlite3')); } catch (e) { Database = require('better-sqlite3'); }
const db = new Database(fDb); db.pragma('busy_timeout = 15000');

/* [tabla, columna] */
const CATALOGOS = [['categorias', 'nombre'], ['unidades', 'nombre'], ['bloques', 'nombre']];            // clave = el propio nombre → se unifican
const COLUMNAS = [
  ['cotizacion_partidas', 'unidad'], ['entradas', 'unidad'], ['materiales', 'unidad'], ['reporte_materiales', 'unidad'], ['salidas', 'unidad'],
  ['cotizacion_partidas', 'descripcion'], ['entradas', 'descripcion'], ['materiales', 'nombre'], ['reporte_materiales', 'descripcion'],
  ['salidas', 'descripcion'], ['ordenes_trabajo', 'descripcion'], ['reportes', 'descripcion'],
  ['direcciones', 'direccion'], ['proveedores', 'direccion'], ['reportes', 'direccion'], ['proyectos', 'direccion'], ['cotizaciones', 'ciudad'],
  ['materiales', 'notas'], ['entradas', 'notas'], ['salidas', 'notas'], ['entradas', 'motivo_anulacion'], ['salidas', 'motivo_anulacion'],
  ['solicitudes_anulacion', 'motivo'], ['salidas', 'proyecto'],
];
const esEnlace = v => /https?:\/\//i.test(v) || /^\s*\//.test(v) || /drive\.google/i.test(v);
const mayus = v => v.toUpperCase();
const existe = (t, c) => { try { return db.prepare('PRAGMA table_info("' + t + '")').all().some(x => x.name === c); } catch (e) { return false; } };
const corto = s => String(s).replace(/\s+/g, ' ').slice(0, 50);

const informe = [], errores = [], omitidas = [];
let totalFilas = 0, totalUnif = 0;

function proceso() {
  /* 1) Catálogos: nombre es la clave → insertar la versión en mayúsculas (si no existe) y borrar la anterior = unificar */
  for (const [t, c] of CATALOGOS) {
    if (!existe(t, c)) { omitidas.push(t + '.' + c); continue; }
    const filas = db.prepare('SELECT "' + c + '" v FROM "' + t + '"').all().map(r => r.v).filter(v => typeof v === 'string');
    let cambios = 0, unif = [];
    for (const v of filas) {
      const n = mayus(v); if (n === v) continue;
      const yaEsta = db.prepare('SELECT 1 FROM "' + t + '" WHERE "' + c + '"=?').get(n);
      if (yaEsta) unif.push(v + ' → ' + n + ' (ya existía; se unifican)');
      else db.prepare('INSERT INTO "' + t + '"("' + c + '") VALUES(?)').run(n);
      db.prepare('DELETE FROM "' + t + '" WHERE "' + c + '"=?').run(v);
      cambios++;
    }
    if (cambios) informe.push(t + '.' + c + ': ' + cambios + ' convertidos' + (unif.length ? '  |  unificados: ' + unif.join('; ') : ''));
    totalFilas += cambios; totalUnif += unif.length;
  }
  /* 2) Resto de columnas, fila por fila (rowid) */
  for (const [t, c] of COLUMNAS) {
    if (!existe(t, c)) { omitidas.push(t + '.' + c); continue; }
    const filas = db.prepare('SELECT rowid id, "' + c + '" v FROM "' + t + '" WHERE "' + c + '" IS NOT NULL AND "' + c + '" GLOB \'*[a-záéíóúñü]*\'').all();
    let cam = 0, urls = 0, ej = [];
    for (const r of filas) {
      if (typeof r.v !== 'string') continue;
      if (esEnlace(r.v)) { urls++; continue; }
      const n = mayus(r.v); if (n === r.v) continue;
      try { db.prepare('UPDATE "' + t + '" SET "' + c + '"=? WHERE rowid=?').run(n, r.id); cam++; if (ej.length < 2) ej.push(corto(r.v) + ' → ' + corto(n)); }
      catch (e) { errores.push(t + '.' + c + ' (fila ' + r.id + '): ' + e.message + '  valor: ' + corto(r.v)); }
    }
    if (cam || urls) informe.push(t + '.' + c + ': ' + cam + ' convertidos' + (urls ? ', ' + urls + ' enlaces/rutas sin tocar' : '') + (ej.length ? '   ej: ' + JSON.stringify(ej) : ''));
    totalFilas += cam;
  }
}
db.exec('BEGIN IMMEDIATE');
try { proceso(); } catch (e) { errores.push('error inesperado: ' + e.message); }
if (errores.length) {
  db.exec('ROLLBACK');
  console.error('ABORTO (no se cambió nada). Problemas:\n - ' + errores.join('\n - ')); process.exit(1);
}
if (SIM) {
  db.exec('ROLLBACK');
  console.log('SIMULACIÓN (no se escribió nada):\n' + (informe.join('\n') || '(nada que convertir)') + '\n\nTotal que se convertiría: ' + totalFilas + ' valores' + (totalUnif ? ' (' + totalUnif + ' nombres de catálogo se unifican)' : '') + (omitidas.length ? '\nColumnas que no existen en esta base (omitidas): ' + omitidas.join(', ') : ''));
  process.exit(0);
}
if (!totalFilas) { db.exec('ROLLBACK'); console.log('No hay nada que convertir (ya estaba todo en mayúsculas).'); process.exit(0); }
/* respaldo de la base ANTES de confirmar (VACUUM INTO no puede ir dentro de la transacción: se hace en una conexión aparte) */
db.exec('ROLLBACK');
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const dirResp = path.join(base, 'respaldos'); fs.mkdirSync(dirResp, { recursive: true });
const fResp = path.join(dirResp, 'antes-mayusculas-' + sello + '.db');
db.prepare('VACUUM INTO ?').run(fResp);
const bk = new Database(fResp, { readonly: true }); const okBk = bk.prepare('PRAGMA integrity_check').get(); bk.close();
if (!okBk || okBk.integrity_check !== 'ok') { console.error('ABORTO: el respaldo no pasó la revisión de integridad. No se cambió nada.'); process.exit(1); }
informe.length = 0; errores.length = 0; omitidas.length = 0; totalFilas = 0; totalUnif = 0;
db.exec('BEGIN IMMEDIATE');
try { proceso(); } catch (e) { errores.push('error inesperado: ' + e.message); }
if (errores.length) { db.exec('ROLLBACK'); console.error('ABORTO (no se cambió nada; el respaldo queda en ' + fResp + '):\n - ' + errores.join('\n - ')); process.exit(1); }
db.exec('COMMIT');
console.log('APLICADO.\n' + informe.join('\n') + '\n\nTotal: ' + totalFilas + ' valores convertidos' + (totalUnif ? ' (' + totalUnif + ' nombres de catálogo unificados)' : '') +
  '\nRespaldo (integridad OK): ' + fResp + '\nNo hace falta reiniciar pm2; Ctrl+F5 en el navegador.');
