/* aplicar-admin-porcentaje.js  (marca: administrativo-pct-real-v1)
   Proyectos → pestaña Administrativo: después de guardar la factura, la pantalla decía SIEMPRE "factura de anticipo"
   y "ESPERADO · 70%", aunque hubieras registrado Pago total (100%) u otro porcentaje.
   Ahora, cuando la cotización ya tiene factura, muestra lo que de verdad se registró:
     · el aviso dice el tipo real ("factura de pago total", "factura de anticipo", "factura parcial (50%)")
     · la tarjeta de la derecha dice "FACTURADO · 100%" con el monto facturado
   Antes de guardar nada cambia (el selector 70% / 100% / otro ya funcionaba).
   No toca datos ni el servidor: solo public/proyectos.html (respaldo proyectos.html.backup-admpct-<sello>).
   Uso (en /root/orange-local):  node aplicar-admin-porcentaje.js --simular
                                 node aplicar-admin-porcentaje.js      (luego Ctrl+F5; no hace falta reiniciar) */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'administrativo-pct-real-v1';
const F = path.join(__dirname, 'public', 'proyectos.html');
if (!fs.existsSync(F)) { console.error('No encuentro ' + F); process.exit(1); }
let h = fs.readFileSync(F, 'utf8');
if (h.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
const veces = (t, s) => t.split(s).length - 1;
function unico(s, et) { const n = veces(h, s); if (n !== 1) { console.error('ABORTO: "' + et + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco. No escribí nada.'); process.exit(1); } }
unico('function pintaAdmin(){', 'pintaAdmin');
unico('id="admEspEt"', 'tarjeta ESPERADO');
unico('Esta cotización ya tiene su factura de anticipo', 'aviso de factura registrada');
if (veces(h, '</body>') < 1) { console.error('ABORTO: no encuentro </body>.'); process.exit(1); }
const SCRIPT = `<script>
/* ${MARCA} */
(function(){
  var _pinta = window.pintaAdmin;
  function pctDeTipo(t, total, suma){
    t = String(t || '').toLowerCase();
    if (t.indexOf('total') >= 0) return 100;
    if (t.indexOf('anticipo') >= 0) return 70;
    var m = t.match(/\\((\\d+(?:\\.\\d+)?)\\s*%\\)/); if (m) return parseFloat(m[1]);
    return total > 0 ? Math.round(suma * 10000 / total) / 100 : 0;
  }
  window.pintaAdmin = function(){
    var r = _pinta.apply(this, arguments);
    try {
      var c = admSel(); if (!c || c.pendiente) return r;
      var docs = (ADM.documentos || []).filter(function(x){ return x.id_cotizacion === c.id; });
      if (!docs.length) return r;
      var suma = docs.reduce(function(s, x){ return s + (x.total || 0); }, 0);
      var pct = docs.length === 1 ? pctDeTipo(docs[0].tipo, c.total, suma) : (c.total > 0 ? Math.round(suma * 10000 / c.total) / 100 : 0);
      var et = docs.length === 1 ? String(docs[0].tipo || 'Factura').toLowerCase() : 'facturas (' + docs.length + ')';
      var sec = $('secAdministrativo');
      var bs = sec.querySelectorAll('.admAviso.ok b');
      for (var i = 0; i < bs.length; i++) {
        if (bs[i].textContent.indexOf('ya tiene su factura de anticipo') >= 0) { bs[i].textContent = 'Esta cotización ya tiene su ' + et; break; }
      }
      var e1 = $('admEspEt'), e2 = $('admEsp');
      if (e1) e1.textContent = 'FACTURADO · ' + pct + '%';
      if (e2) e2.textContent = admFmt(suma);
    } catch (e) { /* si algo falla, queda la pantalla de siempre */ }
    return r;
  };
})();
</script>
`;
const i = h.lastIndexOf('</body>'); h = h.slice(0, i) + SCRIPT + h.slice(i);
const m = h.match(/<script>\n\/\* administrativo-pct-real-v1 \*\/[\s\S]*?<\/script>/);
try { new vm.Script(m[0].replace(/^<script>|<\/script>$/g, '')); } catch (e) { console.error('ABORTO: el script nuevo tiene error: ' + e.message); process.exit(1); }
if (SIM) { console.log('SIMULACIÓN correcta: se modificaría public/proyectos.html. No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
fs.copyFileSync(F, F + '.backup-admpct-' + sello); fs.writeFileSync(F, h, 'utf8');
console.log('Listo (' + MARCA + '). Respaldo proyectos.html.backup-admpct-' + sello + '. Ctrl+F5 en Proyectos.');
