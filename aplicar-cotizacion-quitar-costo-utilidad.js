/* aplicar-cotizacion-quitar-costo-utilidad.js — Cotizador: quita de "Totales" el renglón "Costo / Utilidad" (queda el cuadro "Utilidad por tipo").
 *   node aplicar-cotizacion-quitar-costo-utilidad.js [--simular] [carpeta-del-servidor]     y luego Ctrl+F5 (no hace falta reiniciar Orange)
 * Toca solo public/cotizacion.html (respaldo cotizacion.html.backup-quitacu-<sello>). El renglón se oculta (no se borra el elemento) para no romper el cálculo. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const args = process.argv.slice(2);
const SIM = args.includes('--simular');
const base = path.resolve(args.filter(a => !a.startsWith('--'))[0] || '.');
const f = path.join(base, 'public', 'cotizacion.html');
if (!fs.existsSync(f)) { console.error('ABORTO (no se escribió nada):\n - FALTA ' + f); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
const viejo = '<div class="tot chico" style="border-top:1px solid var(--linea);margin-top:7px;padding-top:8px">';
const nuevo = '<div class="tot chico" style="display:none"><!-- quitar-costo-utilidad-v1 -->';
if (s.includes('quitar-costo-utilidad-v1')) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
const n = s.split(viejo).length - 1;
if (n !== 1) { console.error('ABORTO (no se escribió nada):\n - el renglón "Costo / Utilidad" aparece ' + n + ' veces (debe ser 1); cotizacion.html no es la versión esperada'); process.exit(1); }
if (!s.includes('id="tMar"')) { console.error('ABORTO: no encuentro tMar'); process.exit(1); }
s = s.replace(viejo, () => nuevo);
const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
while ((m = re.exec(s))) { i++; try { new vm.Script(m[1]); } catch (e) { console.error('ABORTO: el script #' + i + ' quedaría con error: ' + e.message); process.exit(1); } }
if (SIM) { console.log('SIMULACIÓN OK: se modificaría cotizacion.html. No se escribió nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-quitacu-' + sello); fs.writeFileSync(f, s);
console.log('APLICADO en cotizacion.html. Respaldo: cotizacion.html.backup-quitacu-' + sello + '\nAhora, en el navegador: Ctrl+F5.');
