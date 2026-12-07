/* aplicar-anexos-pdf.js  (marca: anexos-pdf-sync-v1)   — solo server.js
   Corrige "No se pudieron anexar estos reportes: REP-xxxx" al descargar un estado de cuenta con reportes anexos.
   Causa: el generador de PDF de reportes escribe el archivo de forma asíncrona y el servidor lo revisaba (y lo unía) un instante
   después, cuando todavía no existía o estaba a medias. El primer reporte sin PDF previo salía como "no se pudo anexar".
   Ahora cada PDF de reporte se genera completo (en un proceso aparte, esperando a que termine) antes de anexarlo.
   Lo mismo se aplica a "Descargar reporte" (/descargar/reporte/REP-xxxx), que podía entregar un PDF viejo o incompleto.
   Respaldo: server.js.backup-anexos-<sello>. Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-anexos-pdf.js --simular
                                 node aplicar-anexos-pdf.js ; pm2 restart orange */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular'), MARCA = 'anexos-pdf-sync-v1';
const SRV = path.join(__dirname, 'server.js');
if (!fs.existsSync(SRV)) { console.error('No encuentro ' + SRV); process.exit(1); }
let srv = fs.readFileSync(SRV, 'utf8');
if (srv.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
const veces = (t, s) => t.split(s).length - 1;
function cambia(t, a, b, et) { const n = veces(t, a); if (n !== 1) { console.error('ABORTO: "' + et + '" aparece ' + n + ' veces (esperaba 1). Tu server.js es distinto al que conozco. No escribí nada.'); process.exit(1); } return t.replace(a, () => b); }
const HELPER = "/* anexos-pdf-sync-v1: genera el PDF de un reporte COMPLETO antes de seguir (el generador escribe de forma asíncrona) */\nfunction _pdfReporteSync(folio, ruta) {\n  try { if (fs.existsSync(ruta)) fs.unlinkSync(ruta); } catch (e) { /* se sobrescribe */ }\n  execFileSync(process.execPath, ['-e', \"const { db } = require('./db'); require('./pdf-reporte').generarPdfReporte(db, process.argv[1], process.argv[2]);\", String(folio), ruta],\n    { cwd: __dirname, timeout: 60000, stdio: ['ignore', 'ignore', 'pipe'] });\n  if (!fs.existsSync(ruta) || fs.statSync(ruta).size < 200) throw new Error('El PDF de ' + folio + ' no quedó generado.');\n}\n";
srv = cambia(srv, '          generarPdfReporte(db, sv.folio, r);', '          _pdfReporteSync(sv.folio, r);', 'anexo de reportes');
srv = cambia(srv, "    generarPdfReporte(db, folio, ruta);\n    db.prepare('UPDATE reportes SET url_pdf=?", "    _pdfReporteSync(folio, ruta);\n    db.prepare('UPDATE reportes SET url_pdf=?", 'descarga de reporte');
srv = cambia(srv, 'function unePdf(partes, salida) {', HELPER + 'function unePdf(partes, salida) {', 'ancla de inserción');
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { console.error('ABORTO: server.js quedaría con error de sintaxis: ' + e.message); process.exit(1); }
if (SIM) { console.log('SIMULACIÓN correcta: se modificaría server.js. No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
fs.copyFileSync(SRV, SRV + '.backup-anexos-' + sello); fs.writeFileSync(SRV, srv, 'utf8');
console.log('Listo (' + MARCA + '). Respaldo server.js.backup-anexos-' + sello + '. Ahora: pm2 restart orange.');
