/* aplicar-cotizacion-quitar-barra.js — Cotizador: quita la barra de colores (y su leyenda) del cuadro "Utilidad por tipo".
 *   node aplicar-cotizacion-quitar-barra.js [--simular] [carpeta-del-servidor]     y luego Ctrl+F5 (no hace falta reiniciar Orange)
 * Toca solo public/cotizacion.html (respaldo cotizacion.html.backup-quitabarra-<sello>). Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const args = process.argv.slice(2);
const SIM = args.includes('--simular');
const base = path.resolve(args.filter(a => !a.startsWith('--'))[0] || '.');
const f = path.join(base, 'public', 'cotizacion.html');
if (!fs.existsSync(f)) { console.error('ABORTO (no se escribió nada):\n - FALTA ' + f); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes('quitar-barra-v1')) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
const viejo = "  var barra = '';\n  if (ut > 0 && um >= 0 && us >= 0) {";
const nuevo = "  var barra = '';   /* quitar-barra-v1: la barra de colores se quitó a petición */\n  if (false && ut > 0 && um >= 0 && us >= 0) {";
const n = s.split(viejo).length - 1;
if (n !== 1) { console.error('ABORTO (no se escribió nada):\n - no encuentro el cuadro "Utilidad por tipo" (aparece ' + n + ' veces). ¿Ya aplicaste aplicar-cotizacion-utilidad-tipo.js?'); process.exit(1); }
s = s.replace(viejo, () => nuevo);
const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
while ((m = re.exec(s))) { i++; try { new vm.Script(m[1]); } catch (e) { console.error('ABORTO: el script #' + i + ' quedaría con error: ' + e.message); process.exit(1); } }
if (SIM) { console.log('SIMULACIÓN OK: se modificaría cotizacion.html. No se escribió nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-quitabarra-' + sello); fs.writeFileSync(f, s);
console.log('APLICADO en cotizacion.html. Respaldo: cotizacion.html.backup-quitabarra-' + sello + '\nAhora, en el navegador: Ctrl+F5.');
