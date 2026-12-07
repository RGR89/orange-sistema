/* aplicar-menu-auto.js  (marca: menu-auto-v2)
   QUÉ HACE (pedido de Rodolfo, 01/12/2026): el menú de la izquierda SIEMPRE está en íconos y, al poner el ratón
   sobre él, se expande normal a su ancho completo; al quitar el ratón se vuelve a plegar. Se quita el botón
   "Ocultar menú". En celular (≤900 px) el menú sigue igual (se abre con ☰).
   Toca: public/gas-shim.js (respaldo gas-shim.js.backup-menu-auto-<sello>). Exige menu-plegable-v1.
   Uso (en /root/orange-local):  node aplicar-menu-auto.js --simular
                                 node aplicar-menu-auto.js        (no hace falta reiniciar; Ctrl+F5 en el navegador)
   Reversa: copiar el respaldo sobre public/gas-shim.js y Ctrl+F5. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'menu-auto-v2', TAG = 'menu-auto';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const F = path.join(DIR, 'public', 'gas-shim.js');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(F)) fallo('No encuentro ' + F + '.');
let s = fs.readFileSync(F, 'utf8');
if (s.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
const INI = '/* menu-plegable-v1:', FIN = '/* /menu-plegable-v1 */';
const a = s.split(INI).length - 1, b = s.split(FIN).length - 1;
if (a !== 1 || b !== 1) fallo('gas-shim.js: el bloque menu-plegable-v1 no es el esperado (' + a + '/' + b + ').');
const i0 = s.indexOf(INI), i1 = s.indexOf(FIN) + FIN.length;
if (i1 <= i0) fallo('gas-shim.js: el bloque menu-plegable-v1 está desordenado.');
const NUEVO = "/* menu-plegable-v1: el menú de la izquierda se puede plegar a solo íconos (computadora).\n   En celular (≤900 px) el menú sigue como siempre (se abre con ☰).\n   menu-auto-v2 (01/12/2026, pedido de Rodolfo): el menú SIEMPRE está en íconos y, al poner el ratón sobre él,\n   se expande normal (a su ancho completo); al quitar el ratón se vuelve a plegar. Ya no hay botón. */\n(function(){\n  var raiz = document.documentElement;\n  raiz.classList.add('latPleg');\n  try { localStorage.removeItem('od_menu_plegado'); } catch (e) {}\n  var css = [\n    '@media (min-width:901px){',\n    '  .lateral{transition:width .2s ease,padding .2s ease}',\n    '  html.latPleg .lateral{width:70px;padding:20px 11px;overflow-x:hidden}',\n    '  html.latPleg .lateral .marca{width:34px;height:34px;flex-shrink:0;overflow:hidden;padding:0;margin:0 auto 18px}',\n    '  html.latPleg .lateral .seccion{font-size:0;height:1px;padding:0;margin:10px 6px;background:var(--linea)}',\n    '  html.latPleg .lateral .nav{font-size:0;justify-content:center;padding:9px 0;gap:0}',\n    '  html.latPleg .lateral .nav .ic{font-size:17px;width:auto}',\n    '  html.latPleg .lateral .nav:hover{transform:none}',\n    '  html.latPleg .lateral .quien{padding:6px;justify-content:center;background:none}',\n    '  html.latPleg .lateral .quien > :not(.avatar){display:none}',\n    '  html.latPleg .lateral .salir{font-size:0;padding:7px 0}',\n    '  html.latPleg .lateral .salir::before{content:\"\\\\23FB\";font-size:14px}',\n    '}',\n    '.latBtn{display:none !important}'\n  ].join('\\n');\n  function escritorio(){ return window.matchMedia ? window.matchMedia('(min-width:901px)').matches : true; }\n  function reacomoda(){ setTimeout(function(){ try { window.dispatchEvent(new Event('resize')); } catch (e) {} }, 230); }\n  function arma(){\n    try {\n      var lat = document.querySelector('.lateral');\n      if (!lat || document.getElementById('odLatCss')) return;\n      var st = document.createElement('style'); st.id = 'odLatCss'; st.textContent = css; document.head.appendChild(st);\n      var navs = lat.querySelectorAll('.nav');\n      for (var i = 0; i < navs.length; i++) { var t = (navs[i].textContent || '').trim(); if (t && !navs[i].getAttribute('title')) navs[i].setAttribute('title', t); }\n      var tAbre = null, tCierra = null;\n      lat.addEventListener('mouseenter', function(){\n        clearTimeout(tCierra);\n        tAbre = setTimeout(function(){ if (escritorio() && raiz.classList.contains('latPleg')) { raiz.classList.remove('latPleg'); reacomoda(); } }, 150);\n      });\n      lat.addEventListener('mouseleave', function(){\n        clearTimeout(tAbre);\n        tCierra = setTimeout(function(){ if (!raiz.classList.contains('latPleg')) { raiz.classList.add('latPleg'); reacomoda(); } }, 400);\n      });\n    } catch (e) {}\n  }\n  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arma); else arma();\n})();\n/* /menu-plegable-v1 */\n";
s = s.slice(0, i0) + NUEVO + s.slice(i1);
try { new vm.Script(s, { filename: 'gas-shim.js' }); } catch (e) { fallo('gas-shim.js quedaría con error de sintaxis (' + e.message + ').'); }
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificaría gas-shim.js. No escribí nada.'); process.exit(0); }
fs.copyFileSync(F, F + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(F, s);
console.log('✓ gas-shim.js (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo. Recarga con Ctrl+F5 (no hace falta reiniciar).');
