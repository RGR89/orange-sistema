/* aplicar-cotizacion-sin-flechas.js  (marca: cotizacion-sin-flechas-v1)
   QUÉ HACE (pedido de Rodolfo, 01/12/2026): en Cotizaciones quita las flechitas de subir/bajar de todas las celdas
   de números (cantidad, costo, utilidad, tipo de cambio, etc.). Se siguen escribiendo igual. Solo CSS.
   Toca: public/cotizacion.html (respaldo .backup-cotizacion-sin-flechas-<sello>). No hace falta pm2 restart
   (basta recargar la página con Ctrl+F5).
   Uso (en /root/orange-local):  node aplicar-cotizacion-sin-flechas.js --simular
                                 node aplicar-cotizacion-sin-flechas.js
   Reversa: copiar el respaldo sobre public/cotizacion.html. */
const fs = require('fs'), path = require('path');
const SIM = process.argv.includes('--simular');
const MARCA = 'cotizacion-sin-flechas-v1', TAG = 'cotizacion-sin-flechas';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const F = path.join(DIR, 'public', 'cotizacion.html');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(F)) fallo('No encuentro ' + F + '.');
let h = fs.readFileSync(F, 'utf8');
if (h.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
const n = h.split('</head>').length - 1;
if (n !== 1) fallo('cotizacion.html: "</head>" aparece ' + n + ' veces (esperaba 1).');
const CSS = '<style id="cotSinFlechas">/* ' + MARCA + ': sin flechas en las celdas de números */\n' +
  'input[type=number]::-webkit-inner-spin-button,input[type=number]::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}\n' +
  'input[type=number]{-moz-appearance:textfield;appearance:textfield}\n</style>\n';
h = h.replace('</head>', () => CSS + '</head>');
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificaría public/cotizacion.html. No escribí nada.'); process.exit(0); }
fs.copyFileSync(F, F + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(F, h);
console.log('✓ public/cotizacion.html (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo. Recarga Cotizaciones con Ctrl+F5.');
