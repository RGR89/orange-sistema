/* revisar-categorias.js  —  SOLO LEE (no escribe nada). Lista las categorías de productos con cuántos productos tiene cada una,
 * 3 ejemplos, las que están vacías y las que parecen duplicadas (mayúsculas, acentos, plural/singular, espacios).
 * Uso: node revisar-categorias.js [carpeta-del-servidor]      Pega aquí el resultado y te propongo cómo juntarlas.
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');
const dbf = path.join(base, 'datos.db');
if (!fs.existsSync(dbf)) { console.error('FALTA ' + dbf); process.exit(1); }
let Database;
try { Database = require(path.join(base, 'node_modules', 'better-sqlite3')); } catch (e) { Database = require('better-sqlite3'); }
const db = new Database(dbf, { readonly: true });
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  .split(' ').map(w => w.length > 3 ? w.replace(/(es|s)$/, '') : w).join(' ');
const prods = db.prepare('SELECT id,nombre,categoria FROM materiales').all();
const tabla = db.prepare('SELECT nombre FROM categorias').all().map(r => r.nombre);
const mapa = new Map();
for (const p of prods) { const c = p.categoria || '(sin categoría)'; if (!mapa.has(c)) mapa.set(c, []); mapa.get(c).push(p); }
for (const c of tabla) if (!mapa.has(c)) mapa.set(c, []);
const filas = [...mapa.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
console.log('Productos: ' + prods.length + '   Categorías distintas: ' + filas.length + '   (en la lista de categorías: ' + tabla.length + ')\n');
for (const [c, ps] of filas) {
  console.log(String(ps.length).padStart(4) + '  ' + JSON.stringify(c) + (tabla.includes(c) ? '' : '   [solo en productos]') +
    (ps.length ? '   ej: ' + ps.slice(0, 3).map(p => String(p.nombre || '').slice(0, 28)).join(' | ') : '   (VACÍA)'));
}
const grupos = new Map();
for (const [c] of filas) { const k = norm(c); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(c); }
const dup = [...grupos.values()].filter(g => g.length > 1);
if (dup.length) { console.log('\nPARECEN LA MISMA (mayúsculas/acentos/plural):'); for (const g of dup) console.log('  ' + g.map(x => JSON.stringify(x)).join('  ~  ')); }
db.close();
