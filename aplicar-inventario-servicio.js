/* aplicar-inventario-servicio.js
 * Materiales tipo "Servicio / mano de obra" (no se almacenan):
 *   · Casilla "Servicio / mano de obra" en la ficha del producto (Almacén > Productos).
 *   · Un servicio ya NO sale como "por cuadrar", ni "en negativo", ni "bajo mínimo", ni cuenta en el valor del inventario,
 *     ni genera el aviso de existencia negativa al reportar. Sigue pudiéndose reportar y cotizar normal.
 *   · En Inventario aparece con la etiqueta "servicio", existencia "—" y un filtro nuevo "Servicios".
 *   · Marca de una vez los materiales que ya se llaman "MANO DE OBRA" (nombre o categoría) y te lista cuáles marcó; se corrige con la casilla.
 * Toca: server.js, db.js, public/almacen.html, public/inventario.html y agrega la columna materiales.es_servicio en datos.db (con respaldo).
 * Uso: node aplicar-inventario-servicio.js [carpeta-del-servidor]
 * Idempotente. Si un fragmento no aparece exactamente una vez, ABORTA sin escribir nada y los lista todos. Respaldos .backup-servicio-<sello>.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const MARCA = 'aplicar-inventario-servicio';
const cuenta = (t, s) => t.split(s).length - 1;

const CAMBIOS = {
  'db.js': [
    ["['requiere_serie', 'TEXT'], ['tipo_default', 'TEXT'], ['margen_pct', 'REAL']],",
     "['requiere_serie', 'TEXT'], ['tipo_default', 'TEXT'], ['margen_pct', 'REAL'], ['es_servicio', 'INTEGER DEFAULT 0']],"]
  ],
  'server.js': [
    ["margenPct: margenDe(m), precio: precioDe(m)", "margenPct: margenDe(m), precio: precioDe(m), esServicio: !!m.es_servicio"],
    ["stockMin: m.stock_min, stock: stockDe(m.id), notas: m.notas,", "stockMin: m.stock_min, stock: m.es_servicio ? 0 : stockDe(m.id), notas: m.notas,"],
    ["  registrarCosto(id, costo, u.id, 'Alta de producto');",
     "  db.prepare('UPDATE materiales SET es_servicio=? WHERE id=?').run(d.esServicio ? 1 : 0, id);\n  registrarCosto(id, costo, u.id, 'Alta de producto');"],
    ["  if (antes && Number(antes.costo || 0) !== Number(costo || 0)) registrarCosto(id, costo, u.id, 'Cambio en catálogo');",
     "  if (d.esServicio !== undefined) db.prepare('UPDATE materiales SET es_servicio=? WHERE id=?').run(d.esServicio ? 1 : 0, id);\n  if (antes && Number(antes.costo || 0) !== Number(costo || 0)) registrarCosto(id, costo, u.id, 'Cambio en catálogo');"],
    ["const stock = redondea(t.entradas - t.salidas, 2);", "const esServ = !!m.es_servicio;\n    const stock = esServ ? 0 : redondea(t.entradas - t.salidas, 2);"],
    ["id: m.id, codigo: m.codigo || '', nombre: m.nombre,", "id: m.id, esServicio: esServ, codigo: m.codigo || '', nombre: m.nombre,"],
    ["sinRespaldo: redondea(Math.max(0, t.reportado - t.salidas), 2)", "sinRespaldo: esServ ? 0 : redondea(Math.max(0, t.reportado - t.salidas), 2)"],
    ["? db.prepare('SELECT id,nombre,unidad,stock_min,costo FROM materiales').all()", "? db.prepare('SELECT id,nombre,unidad,stock_min,costo FROM materiales WHERE COALESCE(es_servicio,0)=0').all()"],
    ["    if (s < 0) {\n      const nom = (db.prepare(",
     "    if (s < 0 && !(db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(m.idMaterial) || {}).es_servicio) {\n      const nom = (db.prepare("]
  ],
  'public/almacen.html': [
    ['<div class="field"><label>Notas <span class="opt">· opcional</span></label><textarea id="p_notas"></textarea></div>',
     '<div class="field"><label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="p_serv" style="width:auto"> Servicio / mano de obra <span class="opt">· no se almacena (no sale en “por cuadrar”)</span></label></div>\n      <div class="field"><label>Notas <span class="opt">· opcional</span></label><textarea id="p_notas"></textarea></div>'],
    ["document.getElementById('p_min').value='0';", "document.getElementById('p_min').value='0';var _sv=document.getElementById('p_serv');if(_sv)_sv.checked=false;"],
    ["document.getElementById('p_sat').value=p.claveSat||'';calcPrecio();", "document.getElementById('p_sat').value=p.claveSat||'';var _sv=document.getElementById('p_serv');if(_sv)_sv.checked=!!p.esServicio;calcPrecio();"],
    ["margenPct:document.getElementById('p_margen').value,claveSat:document.getElementById('p_sat').value.trim()};",
     "margenPct:document.getElementById('p_margen').value,claveSat:document.getElementById('p_sat').value.trim(),esServicio:!!(document.getElementById('p_serv')||{}).checked};"]
  ],
  'public/inventario.html': [
    ["    enCero:    MAT.filter(function(m){ return m.stock === 0; }).length,", "    enCero:    MAT.filter(function(m){ return m.stock === 0 && !m.esServicio; }).length,"],
    ["    porCuadrar:MAT.filter(function(m){ return m.sinRespaldo > 0; }).length,", "    porCuadrar:MAT.filter(function(m){ return m.sinRespaldo > 0; }).length,\n    servicios: MAT.filter(function(m){ return m.esServicio; }).length,"],
    ["function esBajo(m){ return m.stockMin > 0 && m.stock < m.stockMin; }", "function esBajo(m){ return !m.esServicio && m.stockMin > 0 && m.stock < m.stockMin; }"],
    ["    ['porCuadrar','Por cuadrar',c.porCuadrar],", "    ['porCuadrar','Por cuadrar',c.porCuadrar],\n    ['servicio','Servicios',c.servicios],"],
    ["    case 'enCero':     return m.stock === 0;", "    case 'enCero':     return m.stock === 0 && !m.esServicio;\n    case 'servicio':   return !!m.esServicio;"],
    ["    if (m.stock < 0)       pill = ' <span class=\"pill mal\">negativo</span>';", "    if (m.esServicio)      pill = ' <span class=\"pill info\">servicio</span>';\n    else if (m.stock < 0)  pill = ' <span class=\"pill mal\">negativo</span>';"],
    ["'<td class=\"num fuerte\">' + m.stock + '</td>' +", "'<td class=\"num fuerte\">' + (m.esServicio ? '—' : m.stock) + '</td>' +"]
  ]
};

const nuevos = {}, errores = [];
for (const rel of Object.keys(CAMBIOS)) {
  const ruta = path.join(base, rel);
  if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
  let t = fs.readFileSync(ruta, 'utf8');
  if (t.includes(MARCA)) { nuevos[rel] = null; continue; }
  let malo = false;
  for (const [a, b] of CAMBIOS[rel]) {
    const n = cuenta(t, a);
    if (n !== 1) { errores.push('en ' + rel + ' el fragmento aparece ' + n + ' veces (debe ser 1):\n    ' + a.slice(0, 150).replace(/\n/g, '\n    ')); malo = true; continue; }
    t = t.replace(a, () => b);
  }
  if (malo) continue;
  if (rel.endsWith('.html')) t = t.replace('</body>', `<!-- ${MARCA} -->\n</body>`);
  else t = t.replace(/\n$/, '') + `\n/* ${MARCA} */\n`;
  try {
    const src = rel.endsWith('.js') ? t : [...t.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(x => x[1]).join('\n;\n');
    new vm.Script(src, { filename: rel });
  } catch (e) { errores.push('sintaxis en ' + rel + ': ' + e.message); continue; }
  nuevos[rel] = t;
}
if (errores.length) { console.error('ABORTO (no se escribió nada):\n- ' + errores.join('\n- ')); process.exit(1); }

for (const rel of Object.keys(nuevos)) {
  if (nuevos[rel] === null) { console.log('Ya aplicado: ' + rel); continue; }
  const ruta = path.join(base, rel);
  fs.copyFileSync(ruta, ruta + '.backup-servicio-' + sello);
  fs.writeFileSync(ruta, nuevos[rel]);
  console.log('OK ' + rel + '  (respaldo .backup-servicio-' + sello + ')');
}

/* Base de datos: columna + marcar los que ya se llaman "mano de obra". */
try {
  const Database = require(path.join(base, 'node_modules', 'better-sqlite3'));
  const db = new Database(path.join(base, 'datos.db'));
  const cols = db.prepare('PRAGMA table_info(materiales)').all().map(c => c.name);
  const nueva = !cols.includes('es_servicio');
  const marcar = nueva || process.argv.includes('--marcar');
  if (nueva) {
    db.exec(`VACUUM INTO '${path.join(base, 'datos.db.backup-servicio-' + sello).replace(/'/g, "''")}'`);
    db.exec('ALTER TABLE materiales ADD COLUMN es_servicio INTEGER DEFAULT 0');
    console.log('OK datos.db: columna es_servicio agregada (respaldo datos.db.backup-servicio-' + sello + ')');
  }
  if (marcar) {
    const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    const marcados = db.prepare('SELECT id,nombre,categoria FROM materiales').all()
      .filter(m => /MANO\s*DE\s*OBRA/.test(norm(m.nombre)) || /MANO\s*DE\s*OBRA|^SERVICIO/.test(norm(m.categoria)));
    const up = db.prepare('UPDATE materiales SET es_servicio=1 WHERE id=?');
    db.transaction(() => marcados.forEach(m => up.run(m.id)))();
    console.log('Marcados como servicio (' + marcados.length + '):' + (marcados.length ? '\n  ' + marcados.map(m => m.id + '  ' + m.nombre + (m.categoria ? '  [' + m.categoria + ']' : '')).join('\n  ') : ' ninguno — márcalos con la casilla en Almacén > Productos'));
  } else console.log('datos.db: la columna es_servicio ya existía; no se tocó nada (usa --marcar para marcar los que se llaman "mano de obra").');
  db.close();
} catch (e) { console.error('AVISO: no pude preparar datos.db (' + e.message + '). El servidor la agrega solo al reiniciar; reinicia y vuelve a correr: node aplicar-inventario-servicio.js --marcar'); }
console.log('Listo. Reinicia: pm2 restart orange');
