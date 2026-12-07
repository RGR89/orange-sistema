/* aplicar-cotizacion-sin-nueva.js  (marca: cotizacion-sin-nueva-v1)
   — va DESPUÉS de: cotizacion-lista-pagina-v1 (lo exige: "Nueva cotización" vive en la lista).
   QUÉ HACE (pedido de Rodolfo, 26/11/2026): dentro de una cotización ya no se muestra el botón "Nueva" de la barra.
   Para empezar una nueva: "← Cotizaciones" y luego "Nueva cotización".
   Toca: public/cotizacion.html (respaldo cotizacion.html.backup-cotizacion-sin-nueva-<sello>). Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-cotizacion-sin-nueva.js --simular
                                 node aplicar-cotizacion-sin-nueva.js   (no hace falta reiniciar; Ctrl+F5)
   Reversa: copiar el *.backup-cotizacion-sin-nueva-<sello> sobre public/cotizacion.html. */
const fs = require('fs'), path = require('path');
const SIM = process.argv.includes('--simular');
const MARCA = 'cotizacion-sin-nueva-v1', TAG = 'cotizacion-sin-nueva';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const HTM = path.join(DIR, 'public', 'cotizacion.html');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(HTM)) fallo('No encuentro ' + HTM + '.');
let htm = fs.readFileSync(HTM, 'utf8');
if (htm.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (!htm.includes('cotizacion-lista-pagina-v1')) fallo('cotizacion.html no trae cotizacion-lista-pagina-v1. Aplica antes aplicar-cotizacion-lista-pagina.js.');
const n = htm.split('</body>').length - 1;
if (n !== 1) fallo('"</body>" aparece ' + n + ' veces (esperaba 1).');
if (!/<button[^>]*onclick="nuevaCot\(\)"/.test(htm)) fallo('no encontré el botón "Nueva" de la barra.');
const CSS = '<style>/* cotizacion-sin-nueva-v1: sin botón "Nueva" dentro de la cotización (la nueva se crea desde la lista) */\n' +
  '  .cabecera .acciones > button[onclick="nuevaCot()"]{display:none !important}\n</style>\n';
htm = htm.replace('</body>', () => CSS + '</body>');
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificaría cotizacion.html. No escribí nada.'); process.exit(0); }
fs.copyFileSync(HTM, HTM + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(HTM, htm);
console.log('✓ cotizacion.html (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo. Recarga Cotización con Ctrl+F5.');
