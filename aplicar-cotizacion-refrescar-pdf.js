/* aplicar-cotizacion-refrescar-pdf.js  (marca: cotizacion-refrescar-pdf-v1)
   Cotizaciones: el PDF/Excel se quedaba viejo porque el navegador reutilizaba su copia.
   1) Servidor: las descargas de cotización salen con "Cache-Control: no-store" (el navegador ya no las guarda).
   2) Pantalla: los botones Excel y PDF piden el archivo con una dirección distinta cada vez (?v=hora).
   3) Botón nuevo "Refrescar PDF": guarda los cambios pendientes, regenera el PDF y lo baja ya actualizado.
   Toca server.js y public/cotizacion.html (respaldos *.backup-refpdf-<sello>). Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-cotizacion-refrescar-pdf.js --simular
                                 node aplicar-cotizacion-refrescar-pdf.js  &&  pm2 restart orange   (luego Ctrl+F5) */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'cotizacion-refrescar-pdf-v1';
const SRV = path.join(__dirname, 'server.js'), COT = path.join(__dirname, 'public', 'cotizacion.html');
for (const f of [SRV, COT]) if (!fs.existsSync(f)) { console.error('No encuentro ' + f); process.exit(1); }
let srv = fs.readFileSync(SRV, 'utf8'), cot = fs.readFileSync(COT, 'utf8');
const marcados = [srv, cot].map(t => t.includes(MARCA));
if (marcados.every(Boolean)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.some(Boolean)) { console.error('ABORTO: los archivos no están en el mismo estado. No escribí nada.'); process.exit(1); }
const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, et) { const n = veces(t, s); if (n !== 1) { console.error('ABORTO: "' + et + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco. No escribí nada.'); process.exit(1); } }

/* ── servidor ── */
const A1 = "app.get('/descargar/cotizacion/:archivo', (req, res) => {";
unico(srv, A1, 'ruta de descarga de cotización');
srv = srv.replace(A1, A1 + "\n  res.set('Cache-Control', 'no-store'); /* " + MARCA + " */");

/* ── pantalla ── */
const A2 = "window.location.href = r.url;";
unico(cot, A2, 'redirección de descarga');
cot = cot.replace(A2, "window.location.href = r.url + '?v=' + Date.now();");
const A3 = '<button class="btn sec" id="btnPdf" onclick="descargarExcel(\'pdf\')">⬇<span class="rotulo"> PDF</span></button>';
unico(cot, A3, 'botón PDF');
cot = cot.replace(A3, A3 + '\n        <button class="btn sec" id="btnRefPdf" onclick="refrescarPdf()" title="Guarda, regenera el PDF y lo baja con la versión más nueva">🔄<span class="rotulo"> Refrescar PDF</span></button>');
const A4 = '</body>';
const SCRIPT = `<script>
/* ${MARCA} */
(function(){
  var pendiente = null;
  var _marca = window.marcaGuardado;
  window.marcaGuardado = function(){
    var r = _marca.apply(this, arguments);
    var f = pendiente; pendiente = null;
    if (f) setTimeout(f, 900);
    return r;
  };
  function genera(){
    var b = document.getElementById('btnRefPdf'); var antes = b.innerHTML;
    b.disabled = true; b.textContent = 'Generando…';
    google.script.run.withSuccessHandler(function(r){
      b.disabled = false; b.innerHTML = antes; window.location.href = r.url + '?v=' + Date.now();
    }).withFailureHandler(function(e){
      b.disabled = false; b.innerHTML = antes; alert('No se pudo generar: ' + e.message);
    }).exportarCotizacion(TOKEN, COT_ID, 'pdf');
  }
  window.refrescarPdf = function(){
    pendiente = null;
    if (!COT_ID || hayCambios()) { pendiente = genera; guardar(false); }
    else genera();
  };
})();
</script>
`;
if (veces(cot, A4) < 1) { console.error('ABORTO: no encuentro </body>.'); process.exit(1); }
const i = cot.lastIndexOf(A4); cot = cot.slice(0, i) + SCRIPT + cot.slice(i);

/* ── verificación de sintaxis ── */
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { console.error('ABORTO: server.js quedaría con error de sintaxis: ' + e.message); process.exit(1); }
const m = cot.match(/<script>\n\/\* cotizacion-refrescar-pdf-v1 \*\/[\s\S]*?<\/script>/);
try { new vm.Script(m[0].replace(/^<script>|<\/script>$/g, '')); } catch (e) { console.error('ABORTO: el script nuevo tiene error: ' + e.message); process.exit(1); }

if (SIM) { console.log('SIMULACIÓN correcta: se modificarían server.js y public/cotizacion.html. No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
for (const [f, t] of [[SRV, srv], [COT, cot]]) { fs.copyFileSync(f, f + '.backup-refpdf-' + sello); fs.writeFileSync(f, t, 'utf8'); }
console.log('Listo (' + MARCA + '). Respaldos *.backup-refpdf-' + sello + '.');
