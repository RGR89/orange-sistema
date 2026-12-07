/* aplicar-cobranza-layout.js  (marca: cobranza-layout-v1)
   Cobranza, pantalla nueva:
   - Lista de cuentas más ancha (nombres completos).
   - Centro (reportes + registrar pago) ocupa la mitad de la pantalla.
   - "Saldo de la cuenta" y "Pagos registrados" pasan a una columna delgada a la derecha.
   - El bloque de estado de cuenta ya no está a la vista: botón "Previsualizar estado de cuenta"
     (arriba, junto al nombre del cliente) lo abre en una ventana grande con Excel/PDF. Se cierra con ✕, Esc o clic fuera.
   - Se oculta "Pago total": un pago del 100% se registra como Finiquito.
   Solo cambia public/cobranza.html (no toca el servidor).
   Uso (en /root/orange-local):  node aplicar-cobranza-layout.js --simular
                                 node aplicar-cobranza-layout.js        (luego Ctrl+F5, no hace falta reiniciar) */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'cobranza-layout-v1';
const HTM = path.join(__dirname, 'public', 'cobranza.html');
if (!fs.existsSync(HTM)) { console.error('No encuentro ' + HTM); process.exit(1); }
let h = fs.readFileSync(HTM, 'utf8');
if (h.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
const veces = (t, s) => t.split(s).length - 1;
if (veces(h, '</body>') !== 1) { console.error('ABORTO: esperaba un solo </body>. No escribí nada.'); process.exit(1); }
for (const ancla of ['class="cobGrid"', 'id="centro"', 'id="prev"', 'id="lista"']) {
  if (veces(h, ancla) < 1) { console.error('ABORTO: no encuentro ' + ancla + ' en cobranza.html. No escribí nada.'); process.exit(1); }
}

const BLOQUE = `
<!-- ${MARCA} -->
<style>
  /* Lista más ancha · centro a la mitad · columna delgada de saldo a la derecha */
  .cobGrid{grid-template-columns:minmax(0,1.35fr) minmax(0,2fr) minmax(0,.9fr);grid-template-areas:"lista centro saldo"}
  .gSaldo{grid-area:saldo}
  @media (max-width:1250px){ .cobGrid{grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);grid-template-areas:"lista centro" "lista saldo"} }
  @media (max-width:1000px){ .cobGrid{grid-template-columns:1fr;grid-template-areas:"lista" "centro" "saldo"} }
  .gLista .listaCat{max-height:calc(100vh - 300px)}
  /* Estado de cuenta: oculto; se muestra en ventana al presionar el botón */
  .gPrev{display:none}
  body.verPrev .gPrev{display:block;position:fixed;z-index:60;left:max(16px,14vw);right:max(16px,14vw);top:5vh;bottom:5vh;
    overflow:auto;margin:0!important;box-shadow:0 24px 70px rgba(0,0,0,.45)}
  #prevFondo{display:none;position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:55}
  body.verPrev #prevFondo{display:block}
  #prevCerrar{display:none;position:fixed;z-index:61;top:calc(5vh - 15px);right:calc(max(16px,14vw) - 15px);width:32px;height:32px;box-shadow:0 2px 8px rgba(0,0,0,.3);border-radius:50%;
    border:1px solid var(--linea);background:var(--sup);color:var(--texto);font-size:16px;cursor:pointer;line-height:1}
  body.verPrev #prevCerrar{display:block}
  #btnPrevEC{float:right;margin:0 0 6px 12px;white-space:nowrap}
  /* Pago total fuera: un pago del 100% se registra como Finiquito */
  label:has(> input[name="tipoPago"][value="Pago total"]){display:none}
</style>
<script>
(function(){ /* ${MARCA} */
  var cg = document.querySelector('.cobGrid'); if (!cg) return;
  var col = document.createElement('div'); col.id = 'colSaldo'; col.className = 'gSaldo'; cg.appendChild(col);
  var fondo = document.createElement('div'); fondo.id = 'prevFondo'; document.body.appendChild(fondo);
  var x = document.createElement('button'); x.id = 'prevCerrar'; x.type = 'button'; x.textContent = '\\u2715';
  x.setAttribute('aria-label', 'Cerrar vista previa'); document.body.appendChild(x);
  function abre(){ document.body.classList.add('verPrev'); var p = document.getElementById('prev'); if (p) p.scrollTop = 0; }
  function cierra(){ document.body.classList.remove('verPrev'); }
  fondo.addEventListener('click', cierra); x.addEventListener('click', cierra);
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape') cierra(); });
  function acomoda(){
    var ce = document.getElementById('centro'); if (!ce) return;
    col.innerHTML = '';
    Array.prototype.slice.call(ce.children).forEach(function(n){
      var t = n.textContent || '';
      if (/Saldo de la cuenta|Pagos registrados/.test(t) && !/Registrar pago|Reportes de la cuenta/.test(t)) col.appendChild(n);
    });
    if (ce.querySelector('#btnPrevEC')) return;
    var dest = ce.querySelector('.cab2') || ce.firstElementChild;
    if (!dest || /Cargando|sinElegir/.test(dest.innerHTML.slice(0, 200))) return;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'btnPrevEC'; b.className = 'btn pri';
    b.textContent = '\\u25A4 Previsualizar estado de cuenta'; b.addEventListener('click', abre);
    dest.insertBefore(b, dest.firstChild);
  }
  var original = window.pintaCentro;
  if (typeof original === 'function') {
    window.pintaCentro = function(){ var r = original.apply(this, arguments); try { acomoda(); } catch (e) {} return r; };
    try { acomoda(); } catch (e) {}
  }
})();
</script>
`;
const out = h.replace('</body>', () => BLOQUE + '</body>');
const sc = [...out.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
for (const s of sc) { try { new vm.Script(s); } catch (e) { console.error('ABORTO: un script no compila: ' + e.message); process.exit(1); } }
if (SIM) { console.log('SIMULACIÓN OK: se agregaría el bloque de estilos y script (' + MARCA + ') a public/cobranza.html. No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
fs.copyFileSync(HTM, HTM + '.backup-layout-' + sello);
fs.writeFileSync(HTM, out);
console.log('LISTO. Respaldo: public/cobranza.html.backup-layout-' + sello + '\nAhora: Ctrl+F5 en el navegador (no hace falta pm2 restart).');
