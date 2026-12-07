/* aplicar-calendario-monitor-tema.js
 * El usuario monitor ("calendario", acceso SOLO) ahora puede cambiar entre modo claro y oscuro:
 * botón 🌙 / ☀️ junto a "Salir" en el encabezado. Se acuerda de la elección en esa pantalla (igual que el resto del sistema).
 * Requiere haber aplicado antes aplicar-calendario-monitor-v2.js.
 * Toca: public/calendario.html (solo ese archivo; no hace falta reiniciar PM2).
 * Uso: node aplicar-calendario-monitor-tema.js [carpeta-del-servidor]
 * Idempotente. Si un fragmento no aparece exactamente una vez, ABORTA sin escribir nada y los lista todos. Respaldo .backup-caltema-<sello>.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const ruta = path.join(base, 'public', 'calendario.html');
if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
let t = fs.readFileSync(ruta, 'utf8');
if (t.includes('aplicar-calendario-monitor-tema')) { console.log('Ya aplicado.'); process.exit(0); }
const CAMBIOS = [
  ['#btnSalirMon{display:none}', '#btnSalirMon,#btnTemaMon{display:none}'],
  ['body.monitor #btnSalirMon{display:inline-flex}', 'body.monitor #btnSalirMon,body.monitor #btnTemaMon{display:inline-flex}'],
  ['<button class="btn sec" id="btnSalirMon" onclick="salir()">Salir</button>',
   '<button class="btn sec" id="btnTemaMon" onclick="cambiaTema()" title="Cambiar entre claro y oscuro">🌙</button>\n      <button class="btn sec" id="btnSalirMon" onclick="salir()">Salir</button>'],
  ["  var n=t==='oscuro'?'claro':'oscuro';",
   "  var osc0=t==='oscuro'||(!t&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);\n  var n=osc0?'claro':'oscuro';"],
  ["var b=$('btnTema'); if(b) b.textContent=t==='oscuro'?'☀️':'🌙';",
   "var b=$('btnTema'); if(b) b.textContent=t==='oscuro'?'☀️':'🌙';\n  var m=$('btnTemaMon'); if(m){ var osc=t==='oscuro'||(!t&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches); m.textContent=osc?'☀️':'🌙'; }"]
];
const errores = []; let n = t;
for (const [a, b] of CAMBIOS) {
  const c = n.split(a).length - 1;
  if (c !== 1) { errores.push('el fragmento aparece ' + c + ' veces (debe ser 1):\n    ' + a); continue; }
  n = n.replace(a, () => b);
}
if (errores.length) { console.error('ABORTO (no se escribió nada). Revisa que ya esté aplicado aplicar-calendario-monitor-v2.js:\n- ' + errores.join('\n- ')); process.exit(1); }
n = n.replace('</body>', '<!-- aplicar-calendario-monitor-tema -->\n</body>');
try { new vm.Script([...n.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(x => x[1]).join('\n;\n'), { filename: 'calendario.html' }); }
catch (e) { console.error('ABORTO: error de sintaxis: ' + e.message); process.exit(1); }
fs.copyFileSync(ruta, ruta + '.backup-caltema-' + sello);
fs.writeFileSync(ruta, n);
console.log('OK public/calendario.html (respaldo .backup-caltema-' + sello + ')\nListo. No hace falta reiniciar: recarga la pantalla del monitor (Ctrl+F5).');
