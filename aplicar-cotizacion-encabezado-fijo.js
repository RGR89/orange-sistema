/* aplicar-cotizacion-encabezado-fijo.js — Cotización: al bajar por una cotización larga, la fila de encabezados de cada bloque
 * (DESCRIPCIÓN · CANT · VENTA · COSTO · % · IMPORTE) se queda fija justo debajo de la cabecera "Cotización", para no perder la columna.
 *  - Cada bloque tiene su propio encabezado fijo: se queda mientras recorres las partidas de ESE bloque y lo releva el del siguiente.
 *  - Se calcula la altura real de la cabecera (no un número fijo), también en modo claro/oscuro y al cambiar el tamaño de la ventana.
 *  - Si en una pantalla angosta la tabla necesita desplazarse de lado, se deja como estaba (no se activa) para no cortar columnas.
 * Solo cambia public/cotizacion.html (pantalla). No toca el servidor, la base ni el PDF. Idempotente.
 *   node aplicar-cotizacion-encabezado-fijo.js [carpeta-del-servidor]      (sin pm2 restart; Ctrl+F5)
 * Respaldo: public/cotizacion.html.backup-encfijo-<sello>.  Aborta SIN escribir y lista todo lo que no coincida.
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'cotizacion.html');
if (!fs.existsSync(f)) { console.error('FALTA ' + f); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
const MARCA = 'encabezado-fijo-v1';
if (s.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }

const A_CSS = '  th.num{text-align:right}\n';
const A_BODY = '</body>';
const CSS = '  /* ' + MARCA + ' */\n' +
  '  .tablaWrap.fija{overflow:visible}\n' +
  '  .tablaWrap.fija th{position:sticky;top:var(--altCab,72px);z-index:6;box-shadow:0 1px 0 var(--linea)}\n';
const JS = '<script>/* ' + MARCA + ' */\n' +
  '(function(){\n' +
  '  var cola = 0;\n' +
  '  function ajusta(){\n' +
  '    cola = 0;\n' +
  '    var cab = document.querySelector(".cabecera");\n' +
  '    if (cab) document.documentElement.style.setProperty("--altCab", cab.offsetHeight + "px");\n' +
  '    var ws = document.querySelectorAll(".tablaWrap");\n' +
  '    for (var i = 0; i < ws.length; i++) {\n' +
  '      var w = ws[i], t = w.querySelector("table");\n' +
  '      if (!t) continue;\n' +
  '      var cabe = t.getBoundingClientRect().width <= w.clientWidth + 1;\n' +
  '      if (cabe !== w.classList.contains("fija")) w.classList.toggle("fija", cabe);\n' +
  '    }\n' +
  '  }\n' +
  '  function pide(){ if (!cola) cola = requestAnimationFrame(ajusta); }\n' +
  '  window.addEventListener("resize", pide);\n' +
  '  new MutationObserver(pide).observe(document.body, { childList: true, subtree: true });\n' +
  '  if (window.ResizeObserver) { var c = document.querySelector(".cabecera"); if (c) new ResizeObserver(pide).observe(c); }\n' +
  '  pide();\n' +
  '})();\n</script>\n';

const errores = [];
const cuenta = (t) => s.split(t).length - 1;
[['CSS (th.num)', A_CSS], ['cierre </body>', A_BODY]].forEach(([n, t]) => { const c = cuenta(t); if (c !== 1) errores.push(n + ': aparece ' + c + ' veces (debe ser 1)'); });
['class="tablaWrap"', '.cabecera{'].forEach(t => { if (!s.includes(t)) errores.push('no encuentro "' + t + '" en cotizacion.html'); });
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }

const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-encfijo-' + sello);
s = s.replace(A_CSS, () => A_CSS + CSS).replace(A_BODY, () => JS + A_BODY);
fs.writeFileSync(f, s);
console.log('APLICADO en public/cotizacion.html. Respaldo: cotizacion.html.backup-encfijo-' + sello + '\nRecarga con Ctrl+F5 (no hace falta pm2 restart).');
