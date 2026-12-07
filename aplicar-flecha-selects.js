/* aplicar-flecha-selects.js — dibuja la flecha ▾ en las listas desplegables de public/almacen.html (Categoría, Unidad, etc.)
 * para que se vean como lista seleccionable y no como caja de texto. Solo agrega un bloque <style>. Idempotente.
 *   node aplicar-flecha-selects.js [carpeta-del-servidor]      (sin pm2 restart; Ctrl+F5)
 * Respaldo: public/almacen.html.backup-flecha-<sello>
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'almacen.html');
if (!fs.existsSync(f)) { console.error('FALTA ' + f); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
const MARCA = 'flecha-selects-v1';
if (s.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
if (s.split('</head>').length !== 2) { console.error('ABORTO (no se escribió nada): </head> debe aparecer 1 vez, aparece ' + (s.split('</head>').length - 1)); process.exit(1); }
const css = '<style>/* ' + MARCA + ' */\n' +
  'select{-webkit-appearance:none;-moz-appearance:none;appearance:none;cursor:pointer;padding-right:40px;' +
  "background-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='9' viewBox='0 0 14 9'%3E%3Cpath d='M1.5 1.5l5.5 5.5 5.5-5.5' fill='none' stroke='%23666' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\");" +
  'background-repeat:no-repeat;background-position:right 15px center;background-size:14px 9px}\n' +
  'select:focus{background-image:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'14\' height=\'9\' viewBox=\'0 0 14 9\'%3E%3Cpath d=\'M1.5 1.5l5.5 5.5 5.5-5.5\' fill=\'none\' stroke=\'%23f98a1a\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E")}\n' +
  '</style>\n';
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-flecha-' + sello);
fs.writeFileSync(f, s.replace('</head>', css + '</head>'));
console.log('APLICADO. Respaldo: almacen.html.backup-flecha-' + sello + '\nRecarga con Ctrl+F5 (no hace falta pm2 restart).');
