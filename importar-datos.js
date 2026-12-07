/**********************************************************************
 * ORANGE DOMOTICS — Importador de datos desde Google Sheets
 * --------------------------------------------------------------------
 * LIMPIA los datos actuales (sin tocar usuarios/contraseñas) y carga
 * la información real desde datos-orange.json.
 *
 * USO (en la carpeta del proyecto, junto a datos.db y node_modules):
 *   node importar-datos.js
 *
 * Después, aplica la limpieza de tu db.js:
 *   node db.js --migrar
 **********************************************************************/
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB = path.join(__dirname, 'datos.db');
const JSON_FILE = path.join(__dirname, 'datos-orange.json');

if (!fs.existsSync(DB))       { console.error('No encuentro datos.db en', __dirname); process.exit(1); }
if (!fs.existsSync(JSON_FILE)){ console.error('No encuentro datos-orange.json en', __dirname); process.exit(1); }

const data = JSON.parse(fs.readFileSync(JSON_FILE, 'utf8'));
const db = new Database(DB);
db.pragma('foreign_keys = OFF');

// Tablas que se LIMPIAN y recargan. personal/sesiones/configuracion/bloques NO se tocan.
const TABLAS = ['clientes','proveedores','direcciones','materiales','entradas','salidas',
                'reportes','reporte_materiales','ordenes_trabajo','historial_costos',
                'cotizaciones','cotizacion_partidas'];

function colsDe(tabla){ return db.prepare(`PRAGMA table_info(${tabla})`).all().map(c=>c.name); }

function insertarDict(tabla, filas){
  if (!filas.length) return 0;
  const colsTabla = new Set(colsDe(tabla));
  const cols = Object.keys(filas[0]).filter(c => colsTabla.has(c));
  const ph = cols.map(()=>'?').join(',');
  const stmt = db.prepare(`INSERT INTO ${tabla}(${cols.join(',')}) VALUES(${ph})`);
  let n=0;
  for (const f of filas){ stmt.run(cols.map(c => f[c] === undefined ? null : f[c])); n++; }
  return n;
}

const resumen = [];
const tx = db.transaction(()=>{
  // 1) limpieza
  for (const t of TABLAS) db.prepare(`DELETE FROM ${t}`).run();
  db.prepare('DELETE FROM folios_maximos').run();      // se reconstruye en --migrar
  db.prepare('DELETE FROM categorias').run();
  db.prepare('DELETE FROM unidades').run();

  // 2) carga de tablas con columnas
  for (const t of TABLAS){
    const n = insertarDict(t, data[t] || []);
    resumen.push([t, n]);
  }
  // 3) catálogos simples
  const insC = db.prepare('INSERT OR IGNORE INTO categorias(nombre) VALUES(?)');
  const insU = db.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)');
  let nc=0,nu=0;
  for (const c of data.categorias||[]){ insC.run(c); nc++; }
  for (const u of data.unidades||[]){ insU.run(u); nu++; }
  resumen.push(['categorias', nc]); resumen.push(['unidades', nu]);
});
tx();

console.log('=== IMPORTACIÓN COMPLETA ===');
for (const [t,n] of resumen) console.log(`  ${t.padEnd(22)} ${n} registros`);
const usuarios = db.prepare('SELECT COUNT(*) c FROM personal').get().c;
console.log(`\n  personal (INTACTO): ${usuarios} usuarios — NO se tocaron`);
console.log('\nAhora corre:  node db.js --migrar');
