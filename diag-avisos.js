/* diag-avisos.js — SOLO LEE. Revisa por qué llegan avisos dobles a Slack.
   Uso (en /root/orange-local):  node diag-avisos.js */
const path = require('path'), fs = require('fs');
const Database = require(path.join(__dirname, 'node_modules', 'better-sqlite3'));
const dbf = ['datos.db', 'orange.db'].map(f => path.join(__dirname, f)).find(f => fs.existsSync(f));
const db = new Database(dbf, { readonly: true });
console.log('== Grupos de avisos ==');
db.prepare('SELECT * FROM aviso_grupos ORDER BY id').all().forEach(g => {
  const t = db.prepare('SELECT tipo FROM aviso_grupo_tipos WHERE id_grupo=?').all(g.id).map(x => x.tipo).join(', ');
  console.log('#' + g.id, '|', g.nombre, '| canal:', g.canal, '| activo:', g.activo, '| tipos:', t);
});
console.log('\n== Mismo aviso enviado 2+ veces al mismo canal (últimos 14 días) ==');
const desde = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
const dup = db.prepare(`SELECT e.tipo, e.ref, d.telefono canal, COUNT(*) n, GROUP_CONCAT(e.fecha || ' g' || e.id_grupo, ' | ') cuando, MAX(e.texto) texto
  FROM aviso_eventos e JOIN aviso_destinos d ON d.id_evento=e.id WHERE e.fecha >= ? GROUP BY e.tipo, e.ref, d.telefono HAVING n > 1 ORDER BY MAX(e.id) DESC LIMIT 25`).all(desde);
if (!dup.length) console.log('(ninguno)');
dup.forEach(r => console.log(r.n + 'x', r.tipo, r.ref, '→', r.canal, '|', r.cuando, '\n    ', String(r.texto).slice(0, 120)));
console.log('\n== Últimos 15 avisos ==');
db.prepare(`SELECT e.id, e.fecha, e.tipo, e.ref, e.id_grupo, e.estado, d.telefono canal FROM aviso_eventos e LEFT JOIN aviso_destinos d ON d.id_evento=e.id ORDER BY e.id DESC LIMIT 15`).all()
  .forEach(r => console.log(r.id, r.fecha, r.tipo, r.ref, 'g' + r.id_grupo, r.canal, r.estado));
