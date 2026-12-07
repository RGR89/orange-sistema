/* diagnostico-anexo.js  — SOLO LEE (no cambia nada del sistema).
   Dice por qué un reporte no se pudo anexar al estado de cuenta (ej. REP-0003): intenta generar su PDF y muestra el error real.
   Uso (en /root/orange-local):  node diagnostico-anexo.js REP-0003 */
const path = require('path'), fs = require('fs'), os = require('os');
const folio = String(process.argv[2] || '').toUpperCase();
if (!folio) { console.error('Uso: node diagnostico-anexo.js REP-0003'); process.exit(1); }
const { db } = require('./db');
const { generarPdfReporte } = require('./pdf-reporte');
const r = db.prepare('SELECT * FROM reportes WHERE folio=?').get(folio);
if (!r) { console.log('✘ No existe el reporte ' + folio + ' en la tabla reportes.'); process.exit(0); }
const vacio = Object.keys(r).filter(k => r[k] === null || r[k] === '');
console.log('Reporte ' + folio + ': fecha=' + r.fecha + ' · cliente=' + (r.id_cliente || r.cliente || '—') + ' · proyecto=' + (r.id_proyecto || '—') + ' · tipo=' + (r.tipo_trabajo || '—') + ' · eliminado=' + (r.eliminado || 0));
console.log('Campos vacíos: ' + (vacio.join(', ') || 'ninguno'));
const cuentas = db.prepare('SELECT id_cobranza, monto FROM cobranza_reportes WHERE folio=?').all(folio);
console.log('Vinculado a cuentas de Cobranza: ' + (cuentas.map(c => c.id_cobranza + ' ($' + c.monto + ')').join(', ') || 'ninguna'));
const arch = path.join(__dirname, 'pdfs', folio.replace(/[^A-Za-z0-9-]/g, '') + '.pdf');
console.log('PDF en /pdfs: ' + (fs.existsSync(arch) ? 'sí (' + fs.statSync(arch).size + ' bytes, ' + fs.statSync(arch).mtime.toISOString() + ')' : 'no existe'));
const prueba = path.join(os.tmpdir(), 'diag-' + folio + '.pdf');
try {
  generarPdfReporte(db, folio, prueba);
  console.log(fs.existsSync(prueba) ? '✔ El PDF se generó bien en una prueba (' + fs.statSync(prueba).size + ' bytes). El fallo pudo ser pasajero o de permisos en /pdfs.' : '✘ generarPdfReporte terminó sin error pero NO creó el archivo.');
} catch (e) {
  console.log('✘ Error real al generar el PDF:\n' + String(e && e.stack || e).slice(0, 1500));
  if (e && e.stderr) console.log('stderr: ' + String(e.stderr).slice(0, 800));
}
try { fs.unlinkSync(prueba); } catch (e) { /* nada */ }
