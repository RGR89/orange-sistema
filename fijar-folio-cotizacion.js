/* fijar-folio-cotizacion.js
 * Fija el SIGUIENTE folio de cotización (por omisión 17478) y de ahí en adelante continúa: 17479, 17480…
 *   node fijar-folio-cotizacion.js [carpeta-del-servidor] [siguiente-folio] [--aplicar]
 * Sin --aplicar solo muestra qué pasaría. El folio nuevo se ve en el cotizador como COT-17478 (el nombre del archivo PDF/Excel también).
 * Solo SUBE el contador: si ya existe una cotización con número igual o mayor, se niega (para no repetir folios).
 * Respaldo datos.db.backup-folio-<sello> (VACUUM INTO). No hace falta reiniciar pm2. No cambia cotizaciones existentes.
 */
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const pos = args.filter(a => !a.startsWith('--'));
const base = path.resolve(pos[0] || '.');
const siguiente = parseInt(pos[1] || '17478', 10);
const aplicar = args.includes('--aplicar');
const dbf = path.join(base, 'datos.db');
if (!fs.existsSync(dbf)) { console.error('FALTA ' + dbf); process.exit(1); }
if (!(siguiente > 0)) { console.error('Folio inválido'); process.exit(1); }
let Database;
try { Database = require(path.join(base, 'node_modules', 'better-sqlite3')); } catch (e) { Database = require('better-sqlite3'); }
const db = new Database(dbf);
let maxVivo = 0;
for (const r of db.prepare('SELECT id FROM cotizaciones').all()) {
  const m = /^COT-(\d+)$/.exec(String(r.id || '')); if (m) maxVivo = Math.max(maxVivo, parseInt(m[1], 10));
}
const marca = db.prepare("SELECT maximo FROM folios_maximos WHERE concepto='cotizacion'").get();
const actualMax = Math.max(maxVivo, marca ? marca.maximo : 0);
const ver = n => 'COT-' + String(n).padStart(4, '0');
console.log('Última cotización existente: ' + (maxVivo ? ver(maxVivo) : '(ninguna)') + '   Contador guardado: ' + (marca ? marca.maximo : '(sin marca)'));
console.log('Siguiente folio HOY: ' + ver(actualMax + 1) + '   →   después de este cambio: ' + ver(siguiente));
if (actualMax >= siguiente) { console.error('\nNO SE CAMBIA: ya hay folios hasta ' + ver(actualMax) + ' y ' + ver(siguiente) + ' repetiría o bajaría el consecutivo.'); db.close(); process.exit(2); }
if (!aplicar) { console.log('\nSIMULACIÓN: no se escribió nada. Agrega --aplicar para aplicar.'); db.close(); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const resp = path.join(base, 'datos.db.backup-folio-' + sello);
db.exec("VACUUM INTO '" + resp.replace(/'/g, "''") + "'");
db.prepare("INSERT INTO folios_maximos(concepto,maximo) VALUES('cotizacion',?) ON CONFLICT(concepto) DO UPDATE SET maximo=excluded.maximo").run(siguiente - 1);
console.log('\nAPLICADO: la próxima cotización será ' + ver(siguiente) + '.  Respaldo: ' + path.basename(resp));
db.close();
