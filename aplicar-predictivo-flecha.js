/* aplicar-predictivo-flecha.js — Desplegables con búsqueda (Categoría, Proveedor, Cliente, Responsable, Proyecto…): les pone la flecha ▾.
 * Causa: predictivo.js cambia los <select> largos por una caja de texto (.pred-in) y esconde el <select>; la flecha estaba en el <select> escondido.
 * Arreglo: la flecha se dibuja en la caja .pred-in. Gris en tema claro, gris claro en tema oscuro (elegido, o automático con el sistema en oscuro).
 * Solo cambia public/predictivo.js (lo cargan las pantallas; no se toca ningún .html ni server.js).
 *   node aplicar-predictivo-flecha.js [carpeta-del-servidor]      (no requiere pm2 restart; Ctrl+F5)
 * Respaldo: public/predictivo.js.backup-predflecha-<sello>. Aborta sin escribir si algo no coincide. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'predictivo.js');
if (!fs.existsSync(f)) { console.error('ABORTO (no se escribió nada):\n - FALTA ' + f); process.exit(1); }
let J = fs.readFileSync(f, 'utf8');
const MARCA = 'predictivo-flecha-v1';
if (J.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
const ANCLA = "    '.pred-in{width:100%;box-sizing:border-box;text-overflow:ellipsis}' +\n";
const n = J.split(ANCLA).length - 1;
if (n !== 1) { console.error('ABORTO (no se escribió nada):\n - la línea de estilo ".pred-in" aparece ' + n + ' veces (debe ser 1); predictivo.js no es la versión esperada'); process.exit(1); }
const svg = c => "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='9' viewBox='0 0 14 9'%3E%3Cpath d='M1.5 1.5l5.5 5.5 5.5-5.5' fill='none' stroke='%23" + c + "' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")";
const q = s => "    '" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' +\n";
const nuevo = ANCLA +
  "    '/* " + MARCA + " */' +\n" +
  q('html body input.pred-in{background-image:' + svg('666') + '!important;background-repeat:no-repeat!important;background-position:right 14px center!important;background-size:14px 9px!important;padding-right:38px!important}') +
  q('html[data-tema="oscuro"] body input.pred-in{background-image:' + svg('b9c2cf') + '!important}') +
  q('@media (prefers-color-scheme: dark){html:not([data-tema="claro"]) body input.pred-in{background-image:' + svg('b9c2cf') + '!important}}');
const J2 = J.replace(ANCLA, nuevo);
try { new vm.Script(J2); } catch (e) { console.error('ABORTO (no se escribió nada):\n - predictivo.js quedaría con error de sintaxis: ' + e.message); process.exit(1); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-predflecha-' + sello);
fs.writeFileSync(f, J2);
console.log('APLICADO. Respaldo: public/predictivo.js.backup-predflecha-' + sello + '\nAhora Ctrl+F5 en el navegador (no hace falta pm2 restart).');
