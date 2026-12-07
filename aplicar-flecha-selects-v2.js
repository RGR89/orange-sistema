/* aplicar-flecha-selects-v2.js — flecha ▾ en TODAS las listas desplegables de public/almacen.html, con prioridad máxima
 * (va al final de <body>, selector "html body select" y !important, para ganarle a los estilos de la interfaz de escritorio).
 * Reemplaza a aplicar-flecha-selects.js (si ya lo corriste no pasa nada, este lo complementa).
 *   node aplicar-flecha-selects-v2.js [carpeta-del-servidor]      (sin pm2 restart; Ctrl+F5)
 * Respaldo: public/almacen.html.backup-flecha2-<sello>
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'almacen.html');
if (!fs.existsSync(f)) { console.error('FALTA ' + f); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
const MARCA = 'flecha-selects-v2';
if (s.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
const n = s.split('</body>').length - 1;
if (n !== 1) { console.error('ABORTO (no se escribió nada): </body> debe aparecer 1 vez, aparece ' + n); process.exit(1); }
const arrow = c => "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='9' viewBox='0 0 14 9'%3E%3Cpath d='M1.5 1.5l5.5 5.5 5.5-5.5' fill='none' stroke='%23" + c + "' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")";
const css = '<style>/* ' + MARCA + ' */\n' +
  'html body select:not(#_f1){-webkit-appearance:none!important;-moz-appearance:none!important;appearance:none!important;cursor:pointer!important;padding-right:42px!important;' +
  'background-image:' + arrow('666') + '!important;background-repeat:no-repeat!important;background-position:right 16px center!important;background-size:14px 9px!important}\n' +
  'html body select:not(#_f1):focus{background-image:' + arrow('f98a1a') + '!important}\n</style>\n';
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-flecha2-' + sello);
fs.writeFileSync(f, s.replace('</body>', css + '</body>'));
console.log('APLICADO. Respaldo: almacen.html.backup-flecha2-' + sello + '\nRecarga con Ctrl+F5 (no hace falta pm2 restart).');
