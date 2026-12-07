/* corregir-margenes-40.js
 * Productos dados de alta con utilidad (margen_pct) mal capturada: 1.4 y 0.4  ->  40 %.
 * Por omisión SOLO SIMULA (no escribe nada) y muestra: cuáles productos son, su precio hoy y cómo quedaría.
 *   node corregir-margenes-40.js [carpeta-del-servidor]                simula
 *   node corregir-margenes-40.js [carpeta-del-servidor] --aplicar      aplica (respaldo datos.db.backup-margen40-<sello> con VACUUM INTO)
 * Opciones:  --valores=1.4,0.4   qué valores corregir (por omisión 1.4 y 0.4)      --nuevo=40   el porcentaje nuevo
 * Regla de precio del sistema: si el producto tiene PRECIO DE LISTA capturado, ese gana y el cambio de utilidad no mueve el precio
 * (solo corrige el % que se ve). Si NO tiene precio de lista, el precio = costo x (1 + utilidad/100): ahí SÍ cambia el precio.
 * Las cotizaciones ya guardadas NO cambian (sus precios quedan congelados).
 * También lista (sin tocar) otros productos con utilidad menor a 10 % por si hay más capturados igual de mal.
 * Después no hace falta reiniciar pm2.
 */
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const base = path.resolve(args.find(a => !a.startsWith('--')) || '.');
const aplicar = args.includes('--aplicar');
const opt = (n, d) => { const a = args.find(x => x.startsWith('--' + n + '=')); return a ? a.split('=')[1] : d; };
const valores = String(opt('valores', '1.4,0.4')).split(',').map(Number).filter(x => !isNaN(x));
const nuevo = Number(opt('nuevo', '40'));
const dbf = path.join(base, 'datos.db');
if (!fs.existsSync(dbf)) { console.error('FALTA ' + dbf); process.exit(1); }
let Database;
try { Database = require(path.join(base, 'node_modules', 'better-sqlite3')); } catch (e) { Database = require('better-sqlite3'); }
const db = new Database(dbf);
const redondea = (n, d = 2) => Math.round(Number(n) * Math.pow(10, d)) / Math.pow(10, d);
const money = n => '$' + Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const todos = db.prepare('SELECT id,codigo,nombre,costo,precio_venta,margen_pct FROM materiales WHERE margen_pct IS NOT NULL').all();
const objetivo = todos.filter(m => valores.some(v => Math.abs(Number(m.margen_pct) - v) < 1e-9));
const otros = todos.filter(m => Number(m.margen_pct) > 0 && Number(m.margen_pct) < 10 && !objetivo.includes(m));
const precioAntes = m => m.precio_venta > 0 ? m.precio_venta : (m.costo > 0 ? m.costo * (1 + m.margen_pct / 100) : 0);
console.log('Productos con utilidad en {' + valores.join(', ') + '}: ' + objetivo.length + '  ->  ' + nuevo + ' %\n');
for (const m of objetivo) {
  const fijo = m.precio_venta > 0;
  const antes = precioAntes(m), despues = fijo ? m.precio_venta : (m.costo > 0 ? m.costo * (1 + nuevo / 100) : 0);
  console.log(` ${String(m.id).padEnd(10)} ${String(m.nombre || '').slice(0, 44).padEnd(44)} utilidad ${String(m.margen_pct).padStart(4)}% -> ${nuevo}%   costo ${money(m.costo || 0)}   precio ${money(antes)} -> ${money(despues)}` +
    (fijo ? '   (tiene precio de lista: el precio NO cambia)' : (m.costo > 0 ? '' : '   (sin costo: no hay precio que calcular)')));
}
if (otros.length) {
  console.log('\nOtros con utilidad menor a 10 % (NO se tocan; revisa si también están mal):');
  for (const m of otros.slice(0, 40)) console.log(` ${String(m.id).padEnd(10)} ${String(m.nombre || '').slice(0, 44).padEnd(44)} utilidad ${m.margen_pct}%`);
  if (otros.length > 40) console.log(' … y ' + (otros.length - 40) + ' más');
}
if (!objetivo.length) { console.log('\nNada que corregir.'); db.close(); process.exit(0); }
if (!aplicar) { console.log('\nSIMULACIÓN: no se escribió nada. Para aplicar agrega --aplicar'); db.close(); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const resp = path.join(base, 'datos.db.backup-margen40-' + sello);
db.exec("VACUUM INTO '" + resp.replace(/'/g, "''") + "'");
const up = db.prepare('UPDATE materiales SET margen_pct=? WHERE id=?');
db.transaction(() => { for (const m of objetivo) up.run(nuevo, m.id); })();
console.log('\nAPLICADO: ' + objetivo.length + ' productos ahora con ' + nuevo + ' %.  Respaldo: ' + path.basename(resp));
db.close();
