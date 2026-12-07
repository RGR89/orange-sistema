/* aplicar-barras-scroll.js  (marca: barras-scroll-v1)
   QUÉ HACE (opción 1 aprobada por Rodolfo el 26/11/2026): las barras de desplazamiento de todo el sistema (página,
   listas, ventanas, tablas anchas) pasan a ser delgadas, grises y redondeadas, sin las flechitas; se oscurecen un poco
   al pasar el ratón. Funcionan igual en modo claro y oscuro. En celular no cambia nada visible.
   Toca: public/gas-shim.js (respaldo gas-shim.js.backup-barras-scroll-<sello>). Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-barras-scroll.js --simular
                                 node aplicar-barras-scroll.js   (no hace falta reiniciar; Ctrl+F5)
   Reversa: copiar el *.backup-barras-scroll-<sello> sobre public/gas-shim.js. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'barras-scroll-v1', TAG = 'barras-scroll';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SHIM = path.join(DIR, 'public', 'gas-shim.js');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(SHIM)) fallo('No encuentro ' + SHIM + '.');
let shim = fs.readFileSync(SHIM, 'utf8');
if (shim.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (!shim.includes('/api/')) fallo('gas-shim.js no es la versión esperada.');
if (shim.includes('odScrollCss')) fallo('gas-shim.js ya trae estilos de barras sin la marca.');
shim = shim.replace(/\s*$/, '') + '\n' + "\n/* barras-scroll-v1: barras de desplazamiento delgadas, grises y redondeadas en todo el sistema (sin flechas).\n   Sirve igual en modo claro y oscuro (gris semitransparente). */\n(function(){\n  try {\n    if (document.getElementById('odScrollCss')) return;\n    var css = [\n      '::-webkit-scrollbar{width:8px;height:8px}',\n      '::-webkit-scrollbar-track{background:transparent}',\n      '::-webkit-scrollbar-thumb{background-color:rgba(128,138,150,.42);border-radius:99px;border:2px solid transparent;background-clip:padding-box}',\n      '::-webkit-scrollbar-thumb:hover{background-color:rgba(128,138,150,.72)}',\n      '::-webkit-scrollbar-thumb:active{background-color:rgba(128,138,150,.9)}',\n      '::-webkit-scrollbar-button{display:none;width:0;height:0}',\n      '::-webkit-scrollbar-corner{background:transparent}',\n      '@supports (-moz-appearance:none){ *{scrollbar-width:thin;scrollbar-color:rgba(128,138,150,.5) transparent} }'\n    ].join('\\n');\n    var st = document.createElement('style'); st.id = 'odScrollCss'; st.textContent = css;\n    (document.head || document.documentElement).appendChild(st);\n  } catch (e) {}\n})();\n/* /barras-scroll-v1 */\n";
try { new vm.Script(shim, { filename: 'gas-shim.js' }); } catch (e) { fallo('gas-shim.js quedaría con error de sintaxis: ' + e.message + '.'); }
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificaría gas-shim.js. No escribí nada.'); process.exit(0); }
fs.copyFileSync(SHIM, SHIM + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(SHIM, shim);
console.log('✓ gas-shim.js (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo. Recarga con Ctrl+F5 (la app instalada: ciérrala y vuelve a abrirla).');
