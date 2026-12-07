/* aplicar-cotizacion-enviar.js  (marca: cotizacion-enviar-v1)
   — reemplaza al viejo aplicar-cotizacion-mailto.js (NO aplicar los dos; este aborta si encuentra el viejo).
   QUÉ HACE (pedido de Rodolfo, 26/11/2026):
     En Cotización › Resumen › Acciones, "Guardar y enviar" pasa a ser "Enviar" (con ícono de sobre). Al pulsarlo:
       1) Si la cotización es nueva, tiene cambios sin guardar o sigue en Borrador, la guarda (y queda "Enviada",
          como hacía antes). Si ya está Enviada, Autorizada o Rechazada y no tiene cambios, NO la vuelve a guardar
          ni le cambia el estatus.
       2) Abre el programa de correo predeterminado de la PC (mailto:) con: Para = correo del cliente (si lo tiene
          en Clientes), Asunto "Cotización COT-… — descripción — Orange Domotics" y un mensaje ya redactado con tu nombre.
       3) Descarga el PDF de la cotización para que lo arrastres al correo (un mailto no puede adjuntar archivos).
   Toca: public/cotizacion.html (respaldo cotizacion.html.backup-cotizacion-enviar-<sello>). Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-cotizacion-enviar.js --simular
                                 node aplicar-cotizacion-enviar.js   (no hace falta reiniciar; Ctrl+F5)
   Reversa: copiar el *.backup-cotizacion-enviar-<sello> sobre public/cotizacion.html. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'cotizacion-enviar-v1', TAG = 'cotizacion-enviar';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const HTM = path.join(DIR, 'public', 'cotizacion.html');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(HTM)) fallo('No encuentro ' + HTM + '.');
let htm = fs.readFileSync(HTM, 'utf8');
if (htm.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (htm.includes('cotizacion-mailto-v1')) fallo('ya está aplicado el parche viejo cotizacion-mailto-v1; este lo reemplaza. Avísale a Claude.');
const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) { const n = veces(t, s); if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.'); }
['function hayCambios(', 'function descargarExcel(', 'id="quienN"'].forEach(s => { if (!htm.includes(s)) fallo('cotizacion.html no trae "' + s + '".'); });

const A_BTN = '<button class="btn pri" onclick="guardar(true)" style="width:100%;margin-top:11px">Guardar y enviar</button>';
const A_FN = 'function guardar(generar){';
const A_OK = "    titulo(); pintaEstatus(r.estatus); marcaGuardado();\n";
unico(htm, A_BTN, 'botón Guardar y enviar');
unico(htm, A_FN, 'function guardar(generar){');
unico(htm, A_OK, 'después de guardar (titulo/pintaEstatus/marcaGuardado)');
unico(htm, '</body>', '</body>');

htm = htm.replace(A_FN, () => 'function guardar(generar, despues){   /* cotizacion-enviar-v1: despues = qué hacer cuando se guardó */');
htm = htm.replace(A_OK, () => A_OK + "    if (typeof despues === 'function') { try { despues(r); } catch (e) { console.error(e); } }\n");

const JS = [
  '<script>',
  '/* cotizacion-enviar-v1: "Enviar" = guardar si hace falta + abrir el correo predeterminado (mailto) + bajar el PDF */',
  'function enviarCot(){',
  "  var est = typeof ESTATUS === 'string' ? ESTATUS : null;",
  "  var esBorrador = !est || est === 'Borrador';",
  '  var hayQueGuardar = !COT_ID || esBorrador || (typeof hayCambios === "function" && hayCambios());',
  '  if (hayQueGuardar) guardar(esBorrador, function(r){ abreCorreo(r && (r.id || r.folio)); });',
  '  else abreCorreo(COT_ID);',
  '}',
  'function abreCorreo(id){',
  '  id = id || COT_ID; if (!id) return;',
  '  var cli = null;',
  "  try { if (cliSel && cliSel.id) cli = (CLIENTES || []).filter(function(c){ return c.id === cliSel.id; })[0] || null; } catch (e) {}",
  "  var para = String((cli && cli.correo) || '').replace(/\\s+/g, '').toLowerCase();",
  "  var saludo = String($('atencion').value || (cliSel ? cliSel.nombre : '') || '').trim();",
  "  var desc = String($('desc').value || '').trim(), nl = '\\r\\n';",
  "  var yo = String(($('quienN') && $('quienN').textContent) || '').trim();",
  "  var cuerpo = 'Estimado(a) ' + saludo + ':' + nl + nl +",
  "    'Le hacemos llegar la cotización ' + id + (desc ? ' correspondiente a: ' + desc : '') + '.' + nl +",
  "    'Encontrará el detalle en el archivo PDF adjunto. Quedamos atentos a sus comentarios.' + nl + nl +",
  "    'Saludos cordiales,' + nl + (yo ? yo + nl : '') + 'Orange Domotics';",
  "  var asunto = 'Cotización ' + id + (desc ? ' — ' + desc : '') + ' — Orange Domotics';",
  "  var url = 'mailto:' + encodeURIComponent(para).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(asunto) + '&body=' + encodeURIComponent(cuerpo);",
  "  var a = document.createElement('a'); a.href = url; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();",
  "  setTimeout(function(){ try { descargarExcel('pdf'); } catch (e) {} }, 1500);",
  '}',
  '/* el botón conserva su onclick original (así lo encuentra cotizacion-pestanas); aquí cambia su texto y lo que hace */',
  '(function(){',
  '  function arma(){',
  "    var b = document.querySelector('button[onclick^=\"guardar(true)\"]'); if (!b || b.id === 'btnEnviar') return;",
  "    b.id = 'btnEnviar'; b.type = 'button'; b.title = 'Abre tu correo con la cotización y descarga el PDF para adjuntarlo';",
  "    b.style.display = 'inline-flex'; b.style.alignItems = 'center'; b.style.justifyContent = 'center'; b.style.gap = '8px';",
  "    b.innerHTML = '<svg viewBox=\"0 0 24 24\" style=\"width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"M3 7l9 6 9-6\"/></svg>Enviar';",
  '    b.onclick = function(e){ if (e) e.preventDefault(); enviarCot(); return false; };',
  '  }',
  "  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arma); else arma();",
  '})();',
  '</script>',
  ''
].join('\n');
htm = htm.replace('</body>', () => JS + '</body>');

let n = 0;
[...htm.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=["'](?!text\/javascript)[^"']+["'])[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  n++; try { new vm.Script(m[1], { filename: 'cotizacion.html#script' + i }); } catch (e) { fallo('un <script> de cotizacion.html quedaría con error de sintaxis: ' + e.message + '.'); }
});
if (!n) fallo('no encontré scripts en cotizacion.html.');
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificaría cotizacion.html. No escribí nada.'); process.exit(0); }
fs.copyFileSync(HTM, HTM + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(HTM, htm);
console.log('✓ cotizacion.html (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo. Recarga Cotización con Ctrl+F5.');
