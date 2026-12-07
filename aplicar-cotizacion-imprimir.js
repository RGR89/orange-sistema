/* aplicar-cotizacion-imprimir.js  (marca: cotizacion-imprimir-v1)
   QUÉ HACE (pedido de Rodolfo, 30/11/2026): en Cotización › Resumen › Acciones agrega el botón
   "Imprimir" debajo de "Enviar". Guarda si hay cambios (sin cambiar el estatus), arma el PDF de la
   cotización y abre la ventana de impresión de Windows. Imprime el documento, no la pantalla.
   Mientras arma el PDF dice "Preparando…". Si el navegador no deja imprimir el PDF incrustado, lo abre en otra pestaña.
   Servidor: /descargar/cotizacion/<archivo>?ver=1 entrega el PDF "para ver" (inline) en lugar de descarga,
   que es lo que necesita la impresión. Sin ?ver=1 todo sigue igual (los permisos de descarga no cambian).
   Lo que NO cambia: Enviar, Descargar, el PDF que se genera, estatus, permisos.
   Toca: public/cotizacion.html y server.js (respaldos *.backup-cotizacion-imprimir-<sello>).
   Exige cotizacion-enviar-v1. Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-cotizacion-imprimir.js --simular
                                 node aplicar-cotizacion-imprimir.js   && pm2 restart orange   (luego Ctrl+F5)
   Reversa: copiar cada *.backup-cotizacion-imprimir-<sello> sobre su archivo y pm2 restart orange. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'cotizacion-imprimir-v1', TAG = 'cotizacion-imprimir';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const HTM = path.join(DIR, 'public', 'cotizacion.html'), SRV = path.join(DIR, 'server.js');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(HTM)) fallo('No encuentro ' + HTM + '.');
if (!fs.existsSync(SRV)) fallo('No encuentro ' + SRV + '.');
let htm = fs.readFileSync(HTM, 'utf8'), srv = fs.readFileSync(SRV, 'utf8');
const ya = [htm.includes(MARCA), srv.includes(MARCA)];
if (ya[0] && ya[1]) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (ya[0] || ya[1]) fallo('Estado mezclado: solo ' + (ya[0] ? 'cotizacion.html' : 'server.js') + ' trae ' + MARCA + '. Restaura el respaldo.');
const ANC = "  const f = path.join(DIR_COT, path.basename(req.params.archivo));\n  if (!fs.existsSync(f)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');\n";
const nA = srv.split(ANC).length - 1;
if (nA !== 1) fallo('server.js: la ruta /descargar/cotizacion aparece ' + nA + ' veces (esperaba 1).');
srv = srv.replace(ANC, () => ANC +
  "  if (req.query.ver) {   /* cotizacion-imprimir-v1: para imprimir se abre en el navegador, no se descarga */\n" +
  "    res.set('Content-Disposition', 'inline; filename=\"' + path.basename(f) + '\"');\n" +
  "    return res.sendFile(f);\n  }\n");
try { new vm.Script(require('module').wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis (' + e.message + ').'); }
if (!htm.includes('cotizacion-enviar-v1')) fallo('Falta cotizacion-enviar-v1 (el botón Enviar). Aplícalo primero.');
[['function guardar(generar, despues)', 'guardar(generar, despues)'], ['exportarCotizacion(TOKEN', 'exportarCotizacion'], ['function hayCambios()', 'hayCambios']]
  .forEach(e => { if (!htm.includes(e[0])) fallo('cotizacion.html no trae ' + e[1] + '.'); });
const n = htm.split('</body>').length - 1;
if (n !== 1) fallo('"</body>" aparece ' + n + ' veces (esperaba 1).');
const EXTRA = "<!-- cotizacion-imprimir-v1: botón Imprimir debajo de Enviar (pedido 30/11/2026) -->\n<style>\n  #btnImprimir{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;margin-top:8px;font-weight:600;transition:background-color .12s,border-color .12s,color .12s}\n  #btnImprimir svg{width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}\n  #btnImprimir:hover:not(:disabled){background:rgba(249,132,25,.10);border-color:rgba(249,132,25,.40);color:var(--naranja-d)}\n  #btnImprimir:active:not(:disabled){background:var(--naranja);border-color:var(--naranja);color:#fff}\n  #btnImprimir:disabled{opacity:.7;cursor:wait}\n</style>\n<script>\n/* cotizacion-imprimir-v1: guarda si hace falta, arma el PDF y abre la ventana de impresión (imprime el documento, no la pantalla) */\n(function(){\n  var ICO = '<svg viewBox=\"0 0 24 24\"><path d=\"M6 9V3h12v6\"/><rect x=\"3\" y=\"9\" width=\"18\" height=\"8\" rx=\"2\"/><path d=\"M6 14h12v7H6z\"/></svg>';\n  function boton(t, ocupado){ var b = document.getElementById('btnImprimir'); if (!b) return; b.disabled = !!ocupado; b.innerHTML = ICO + t; }\n  function imprimePdf(id){\n    boton('Preparando…', true);\n    google.script.run.withSuccessHandler(function(r){\n      var url = r.url + (String(r.url).indexOf('?') >= 0 ? '&' : '?') + 'ver=1&v=' + Date.now();   /* ver=1: el servidor lo manda para ver, no como descarga */\n      var vie = document.getElementById('cotImpFrame'); if (vie) vie.remove();\n      var f = document.createElement('iframe'); f.id = 'cotImpFrame';\n      f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';\n      var listo = false;\n      f.onload = function(){\n        if (listo) return; listo = true;\n        setTimeout(function(){\n          try { f.contentWindow.focus(); f.contentWindow.print(); }\n          catch (e) { window.open(url, '_blank'); }   /* si el navegador no deja imprimir el PDF incrustado, lo abre en otra pestaña */\n          boton('Imprimir', false);\n        }, 400);\n      };\n      f.src = url; document.body.appendChild(f);\n      setTimeout(function(){ if (!listo) { listo = true; window.open(url, '_blank'); boton('Imprimir', false); } }, 15000);\n    }).withFailureHandler(function(e){\n      boton('Imprimir', false); alert('No se pudo preparar el PDF para imprimir: ' + (e && e.message || e));\n    }).exportarCotizacion(TOKEN, id, 'pdf');\n  }\n  window.imprimirCot = function(){\n    var hayQueGuardar = !COT_ID || (typeof hayCambios === 'function' && hayCambios());\n    if (hayQueGuardar) guardar(false, function(r){ imprimePdf((r && r.id) || COT_ID); });\n    else imprimePdf(COT_ID);\n  };\n  function arma(){\n    if (document.getElementById('btnImprimir')) return;\n    var env = document.getElementById('btnEnviar') || document.querySelector('button[onclick^=\"guardar(true)\"]'); if (!env) return;\n    var b = document.createElement('button'); b.type = 'button'; b.id = 'btnImprimir'; b.className = 'btn sec';\n    b.title = 'Guarda si hace falta y manda el PDF de la cotización a la impresora';\n    b.innerHTML = ICO + 'Imprimir'; b.onclick = function(e){ if (e) e.preventDefault(); imprimirCot(); };\n    env.parentNode.insertBefore(b, env.nextSibling);\n  }\n  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(arma, 0); }); else setTimeout(arma, 0);\n})();\n</script>\n";
htm = htm.replace('</body>', () => EXTRA + '</body>');
const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
while ((m = re.exec(htm))) { i++; try { new vm.Script(m[1], { filename: 'cotizacion.html#script' + i }); } catch (e) { fallo('el script ' + i + ' quedaría con error de sintaxis (' + e.message + ').'); } }
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificarían cotizacion.html y server.js. No escribí nada.'); process.exit(0); }
fs.copyFileSync(HTM, HTM + '.backup-' + TAG + '-' + sello);
fs.copyFileSync(SRV, SRV + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(HTM, htm); fs.writeFileSync(SRV, srv);
console.log('✓ cotizacion.html y server.js (respaldos .backup-' + TAG + '-' + sello + ')');
console.log('Listo. Ahora: pm2 restart orange  y recarga Cotizaciones con Ctrl+F5.');
