/* revisar-clientes.js — SOLO LECTURA. No cambia nada.
 * Busca clientes repetidos y dice cuáles se pueden borrar sin afectar nada y cuáles tienen historia.
 * Uso:  node revisar-clientes.js [carpeta-del-servidor]      (por defecto: .)
 *
 * Qué cuenta como "historia" (si un cliente aparece ahí, NO se borra a la ligera):
 *   cotizaciones, proyectos, reportes, órdenes de trabajo, eventos del calendario, cuentas de cobranza,
 *   salidas y entradas de almacén.  Las direcciones guardadas se muestran aparte (se pueden pasar al que se queda).
 * OJO: materiales.id_cliente NO es un cliente (guarda el MODELO del producto); no se cuenta.
 */
const path = require('path'), fs = require('fs');
const base = path.resolve(process.argv[2] || '.');
const ruta = path.join(base, 'datos.db');
if (!fs.existsSync(ruta)) { console.error('No encuentro ' + ruta); process.exit(1); }
const Database = require(path.join(base, 'node_modules', 'better-sqlite3'));
const db = new Database(ruta, { readonly: true, fileMustExist: true });

const USOS = [
  ['cotizaciones', 'cotizaciones', 'id_cliente'], ['proyectos', 'proyectos', 'id_cliente'], ['reportes', 'reportes', 'id_cliente'],
  ['órdenes de trabajo', 'ordenes_trabajo', 'id_cliente'], ['calendario', 'eventos_calendario', 'id_cliente'],
  ['cobranza', 'cobranza', 'id_cliente'], ['salidas', 'salidas', 'id_cliente'], ['entradas', 'entradas', 'id_cliente']
];
const cnt = (t, c, v) => { try { return db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${c}=?`).get(v).n; } catch (e) { return 0; } };
const dirs = id => cnt('direcciones', 'id_cliente', id);

const quita = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const SUF = /\b(S\.?\s?A\.?\s?P?\.?\s?I?\.?\s?DE\s+C\.?\s?V\.?|S\.?\s?DE\s+R\.?\s?L\.?(\s+DE\s+C\.?\s?V\.?)?|SA\s+DE\s+CV|S\.?A\.?|A\.?C\.?|S\.?C\.?)\b/g;
const norm = s => quita(s).toUpperCase().replace(SUF, ' ').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const tel = s => String(s || '').replace(/\D/g, '').slice(-10);

const clientes = db.prepare('SELECT * FROM clientes ORDER BY id').all().map(c => {
  const uso = {}; let total = 0;
  USOS.forEach(([et, t, col]) => { const n = cnt(t, col, c.id); if (n) { uso[et] = n; total += n; } });
  return { ...c, uso, total, dirs: dirs(c.id), n: norm(c.nombre), t: tel(c.telefono), m: String(c.correo || '').trim().toLowerCase() };
});

const grupos = [], vistos = new Set();
const unir = (pred, motivo) => {
  clientes.forEach((a, i) => {
    if (vistos.has(a.id)) return;
    const g = clientes.filter((b, j) => j >= i && !vistos.has(b.id) && (b.id === a.id || pred(a, b)));
    if (g.length > 1) { g.forEach(x => vistos.add(x.id)); grupos.push({ motivo, g }); }
  });
};
unir((a, b) => a.n && a.n === b.n, 'mismo nombre');
unir((a, b) => a.n.length >= 5 && b.n.length >= 5 && (a.n.startsWith(b.n) || b.n.startsWith(a.n)), 'nombre parecido (revisa tú)');
unir((a, b) => (a.t.length === 10 && a.t === b.t) || (a.m && a.m === b.m), 'mismo teléfono o correo (revisa tú)');

const linea = c => {
  const u = Object.entries(c.uso).map(([k, v]) => v + ' ' + k).join(', ');
  return `${c.id.padEnd(8)} ${String(c.nombre).slice(0, 34).padEnd(34)} ${u || 'sin historia'}${c.dirs ? ' · ' + c.dirs + ' dirección(es)' : ''}`;
};
console.log(`\nClientes: ${clientes.length} · grupos con repetidos: ${grupos.length}\n`);
let borrables = [], fusionar = [];
grupos.forEach((x, k) => {
  const ord = x.g.slice().sort((a, b) => b.total - a.total || b.dirs - a.dirs || a.id.localeCompare(b.id));
  const queda = ord[0];
  console.log(`── Grupo ${k + 1} (${x.motivo}) ──`);
  ord.forEach(c => {
    let marca;
    if (c === queda) marca = 'CONSERVAR';
    else if (c.total === 0) { marca = c.dirs ? 'borrable (pasa antes sus direcciones al que se queda)' : 'SE PUEDE BORRAR'; borrables.push(c); }
    else { marca = 'FUSIONAR primero (tiene historia)'; fusionar.push(c); }
    console.log('  ' + linea(c) + '\n      → ' + marca);
  });
  console.log('');
});
console.log('════ RESUMEN ════');
console.log('Se pueden borrar sin afectar nada: ' + borrables.length + (borrables.length ? '\n  ' + borrables.map(c => c.id + ' ' + c.nombre).join('\n  ') : ''));
console.log('Tienen historia (no borrar; hay que fusionarlos con el que se queda): ' + fusionar.length + (fusionar.length ? '\n  ' + fusionar.map(c => c.id + ' ' + c.nombre + ' (' + Object.entries(c.uso).map(([k, v]) => v + ' ' + k).join(', ') + ')').join('\n  ') : ''));
console.log('\nNada se modificó. "Parecido" y "mismo teléfono/correo" son sugerencias: confirma tú que son la misma empresa.');
db.close();
