/* fusionar-clientes.js — fusiona clientes repetidos y borra los que quedan vacíos.
 * Sin argumentos = SIMULACRO (no cambia nada). Con --aplicar = hace los cambios (antes respalda datos.db).
 * Uso: node fusionar-clientes.js [--aplicar] [carpeta]
 * Decisiones de Rodolfo (21/10/2026), según revisar-clientes.js:  ORIGEN -> SE QUEDA
 */
const path = require('path'), fs = require('fs');
const aplicar = process.argv.includes('--aplicar');
const base = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || '.');
const FUSIONES = { 'CLI-055': 'CLI-001', 'CLI-059': 'CLI-013', 'CLI-058': 'CLI-013', 'CLI-057': 'CLI-050' };
const BORRAR = ['CLI-056', 'CLI-062'];
const TABLAS = ['cotizaciones', 'proyectos', 'reportes', 'ordenes_trabajo', 'eventos_calendario', 'cobranza', 'salidas', 'entradas', 'direcciones'];
const ruta = path.join(base, 'datos.db');
if (!fs.existsSync(ruta)) { console.error('No encuentro ' + ruta); process.exit(1); }
const Database = require(path.join(base, 'node_modules', 'better-sqlite3'));
const db = new Database(ruta);
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const cli = id => db.prepare('SELECT id,nombre FROM clientes WHERE id=?').get(id);
const cnt = (t, id) => { try { return db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE id_cliente=?`).get(id).n; } catch (e) { return 0; } };
const tieneTabla = t => { try { db.prepare(`SELECT id_cliente FROM ${t} LIMIT 1`).get(); return true; } catch (e) { return false; } };

// Verificaciones: todo debe existir y los nombres deben coincidir; si no, no se toca nada.
const errores = [];
Object.entries(FUSIONES).forEach(([o, d]) => {
  const a = cli(o), b = cli(d);
  if (!a) errores.push(o + ' no existe'); if (!b) errores.push(d + ' no existe');
  if (a && b && norm(a.nombre) !== norm(b.nombre)) errores.push(`${o} "${a.nombre}" y ${d} "${b.nombre}" no tienen el mismo nombre`);
});
BORRAR.forEach(id => { const c = cli(id); if (!c) errores.push(id + ' no existe'); else { const u = TABLAS.reduce((s, t) => s + (t === 'direcciones' ? 0 : cnt(t, id)), 0); if (u) errores.push(`${id} ${c.nombre} ahora SÍ tiene ${u} registros: no se borra`); } });
if (errores.length) { console.error('ABORTO (nada se modificó):\n - ' + errores.join('\n - ')); process.exit(1); }

const ops = [];
Object.entries(FUSIONES).forEach(([o, d]) => TABLAS.filter(tieneTabla).forEach(t => { const n = cnt(t, o); if (n) ops.push([t, o, d, n]); }));
console.log(aplicar ? '== APLICANDO ==' : '== SIMULACRO (usa --aplicar para ejecutar) ==');
ops.forEach(([t, o, d, n]) => console.log(`  ${t}: ${n} registro(s) de ${o} pasan a ${d}`));
Object.keys(FUSIONES).concat(BORRAR).forEach(id => console.log(`  se borra cliente ${id} (${cli(id).nombre})`));
if (!aplicar) { console.log('\nNada se modificó.'); process.exit(0); }

const resp = path.join(base, `datos.db.backup-fusion-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`);
db.exec(`VACUUM INTO '${resp.replace(/'/g, "''")}'`);
console.log('Respaldo: ' + resp);
db.transaction(() => {
  ops.forEach(([t, o, d]) => db.prepare(`UPDATE ${t} SET id_cliente=? WHERE id_cliente=?`).run(d, o));
  Object.keys(FUSIONES).concat(BORRAR).forEach(id => {
    const resto = TABLAS.reduce((s, t) => s + cnt(t, id), 0);
    if (resto) throw new Error(id + ' aún tiene ' + resto + ' registros; se cancela todo');
    db.prepare('DELETE FROM clientes WHERE id=?').run(id);
  });
})();
console.log('Listo. Clientes ahora: ' + db.prepare('SELECT COUNT(*) n FROM clientes').get().n);
console.log('Para deshacer: detén la app (pm2 stop orange), copia el respaldo sobre datos.db y pm2 start orange.');
