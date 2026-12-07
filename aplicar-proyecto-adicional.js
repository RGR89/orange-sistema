/* aplicar-proyecto-adicional.js  (marca: proyecto-adicional-v1)
   Adicionales a un proyecto existente (mismo cliente, misma obra):
   1) Cotizaciones → Estatus → "Autorizada": ya no sale la ventanita del navegador. Dentro de la misma barra eliges
      "Proyecto nuevo" (como siempre) o "Adicional de un proyecto existente" (lista de proyectos abiertos del MISMO cliente).
   2) La cotización queda ligada a ese proyecto y marcada ADICIONAL. Su material se suma a lo que falta por comprar/instalar
      y Cobranza suma su venta (con IVA) al total a cobrar del proyecto. No se crea otro proyecto.
   3) Proyectos → pestaña Cotizaciones: etiqueta ADICIONAL junto al folio y resumen Original / Adicionales / Total.
   Reglas: solo proyectos Abiertos o En proceso de cierre, del mismo cliente y en la misma moneda.
   Las cotizaciones que ya existen NO se marcan solas como adicionales.
   Toca server.js, public/cotizacion.html y public/proyectos.html (respaldos *.backup-adicional-<sello>).
   Aborta sin escribir nada si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-proyecto-adicional.js --simular
                                 node aplicar-proyecto-adicional.js  &&  pm2 restart orange   (luego Ctrl+F5) */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'proyecto-adicional-v1';
const SRV = path.join(__dirname, 'server.js'), COT = path.join(__dirname, 'public', 'cotizacion.html'), PRY = path.join(__dirname, 'public', 'proyectos.html');
for (const f of [SRV, COT, PRY]) if (!fs.existsSync(f)) { console.error('No encuentro ' + f); process.exit(1); }
let srv = fs.readFileSync(SRV, 'utf8'), cot = fs.readFileSync(COT, 'utf8'), pry = fs.readFileSync(PRY, 'utf8');
const marcados = [srv, cot, pry].map(t => t.includes(MARCA));
if (marcados.every(Boolean)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.some(Boolean)) { console.error('ABORTO: los archivos no están en el mismo estado (alguno ya tiene ' + MARCA + '). No escribí nada.'); process.exit(1); }
const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) { const n = veces(t, s); if (n !== 1) { console.error('ABORTO: "' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco. No escribí nada.'); process.exit(1); } }
const BT = s => s.replace(/§/g, '`');

/* ───────────── SERVIDOR ───────────── */
const ANC_SRV = '/* EL COMPARATIVO: material por material, lo cotizado contra lo comprado. */';
unico(srv, ANC_SRV, 'punto de inserción en server.js');
unico(srv, 'api.cambiarEstatusCotizacion = (token, id, estatus, idProyecto) => {', 'cambiarEstatusCotizacion');
unico(srv, 'api.getProyecto = (token, id) => {', 'getProyecto');
const API = BT(String.raw`/* ${MARCA}: cotización adicional de un proyecto existente */
try { db.exec('ALTER TABLE cotizaciones ADD COLUMN es_adicional INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
function _mismoClienteAdic(a, b) {
  const na = String(a.cliente || '').trim().toLowerCase(), nb = String(b.cliente || '').trim().toLowerCase();
  return !!((a.id_cliente && a.id_cliente === b.id_cliente) || (na && na === nb));
}
function _monedaProyAdic(idP) {
  const r = db.prepare(§SELECT DISTINCT COALESCE(NULLIF(moneda,''),'MXN') m FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'§).all(idP).map(x => x.m);
  return r;
}
/* Proyectos a los que se le puede ligar esta cotización como adicional. */
api.proyectosParaAdicional = (token, idCot) => {
  exigir(token);
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(idCot);
  if (!c) throw new Error('No encontré la cotización ' + idCot);
  if (c.id_proyecto) return { yaTiene: true, cliente: c.cliente || '', proyectos: [] };
  const mon = c.moneda || 'MXN';
  const ps = db.prepare(§SELECT id,nombre,id_cliente,cliente,estatus FROM proyectos WHERE estatus IN ('Abierto','En proceso de cierre') ORDER BY fecha_inicio DESC, id DESC§).all()
    .filter(p => _mismoClienteAdic(c, p))
    .filter(p => _monedaProyAdic(p.id).every(m => m === mon));
  return { yaTiene: false, cliente: c.cliente || '', moneda: mon, proyectos: ps.map(p => ({ id: p.id, nombre: p.nombre || '', estatus: p.estatus || '' })) };
};
const _cambiarEstatusBase = api.cambiarEstatusCotizacion;
api.cambiarEstatusCotizacion = (token, id, estatus, idProyecto) => {
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(id);
  const aAdicional = !!(c && estatus === 'Autorizada' && !c.id_proyecto && idProyecto);
  if (aAdicional) {
    const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
    if (!p) throw new Error('No encontré el proyecto ' + idProyecto);
    if (['Abierto', 'En proceso de cierre'].indexOf(p.estatus || 'Abierto') < 0)
      throw new Error('El proyecto ' + idProyecto + ' está ' + p.estatus + ': reábrelo antes de ligarle un adicional.');
    if (!_mismoClienteAdic(c, p)) throw new Error('El proyecto ' + idProyecto + ' es de otro cliente.');
    const mon = c.moneda || 'MXN';
    if (!_monedaProyAdic(idProyecto).every(m => m === mon)) throw new Error('El proyecto ' + idProyecto + ' está en otra moneda que esta cotización (' + mon + ').');
  }
  const r = _cambiarEstatusBase(token, id, estatus, idProyecto);
  if (aAdicional) db.prepare('UPDATE cotizaciones SET es_adicional=1 WHERE id=?').run(id);
  return r;
};
const _getProyectoBase = api.getProyecto;
api.getProyecto = (token, id) => {
  const r = _getProyectoBase(token, id);
  if (r && Array.isArray(r.cotizaciones)) {
    const m = {};
    db.prepare('SELECT id, es_adicional FROM cotizaciones WHERE id_proyecto=?').all(id).forEach(x => { m[x.id] = x.es_adicional ? 1 : 0; });
    r.cotizaciones.forEach(c => { c.es_adicional = m[c.id] || 0; });
  }
  return r;
};

`);
srv = srv.replace(ANC_SRV, () => API + ANC_SRV);
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { console.error('ABORTO: server.js no compila: ' + e.message); process.exit(1); }

/* ───────────── COTIZACIONES (barra de estatus) ───────────── */
unico(cot, 'function setEstatus(e){', 'setEstatus en cotizacion.html');
unico(cot, '</body>', '</body> en cotizacion.html');
const PANT_COT = String.raw`
<!-- ${MARCA} -->
<style>
  .autBox{margin-top:12px;border:1.5px solid var(--naranja,#f58220);border-radius:12px;padding:12px;background:var(--sup-2,#fffaf4)}
  .autBox .tt{font-weight:800;font-size:13px;margin-bottom:6px}
  .autBox label.op{display:flex;gap:8px;align-items:flex-start;padding:7px 2px;font-size:13px;cursor:pointer}
  .autBox label.op small{display:block;color:var(--texto-3);font-size:11.5px;font-weight:400;margin-top:1px}
  .autBox label.op.off{opacity:.5;cursor:default}
  .autBox select{width:100%;margin:4px 0 2px;padding:9px 10px;border:1px solid var(--linea);border-radius:8px;background:var(--sup);color:var(--texto);font-family:inherit;font-size:13px}
  .autBox .pie{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
  .autBox .err{margin-top:8px;font-size:12px;color:var(--rojo,#c0392b)}
</style>
<script>
(function(){ /* ${MARCA} */
  var setOrig = window.setEstatus;
  function barra(){ return document.getElementById('estatusBar'); }
  function cierra(){ var b = document.getElementById('autBox'); if (b) b.remove(); }
  window.autCancela = cierra;
  window.autCambia = function(){
    var ad = document.querySelector('input[name="autModo"]:checked');
    var esAd = ad && ad.value === 'adicional';
    var s = document.getElementById('autSel'); if (s) s.disabled = !esAd;
    var bt = document.getElementById('autOk'); if (bt) bt.textContent = esAd ? 'Autorizar como adicional' : 'Autorizar y crear proyecto';
  };
  window.autConfirma = function(){
    var ad = document.querySelector('input[name="autModo"]:checked');
    var esAd = ad && ad.value === 'adicional', sel = document.getElementById('autSel');
    var idP = esAd && sel ? sel.value : '';
    var err = document.getElementById('autErr'), bt = document.getElementById('autOk');
    err.textContent = '';
    if (esAd && !idP) { err.textContent = 'Elige el proyecto al que se le suma.'; return; }
    bt.disabled = true;
    google.script.run
      .withSuccessHandler(function(r){
        pintaEstatus(r.estatus);
        var c = barra();
        if (c && esAd) c.insertAdjacentHTML('beforeend', '<div style="font-size:11.5px;color:var(--texto-2);margin-top:6px">Ligada al proyecto <b>' + esc(r.idProyecto || idP) + '</b> como adicional.</div>');
        else if (c && r.idProyecto) c.insertAdjacentHTML('beforeend', '<div style="font-size:11.5px;color:var(--texto-2);margin-top:6px">Proyecto <b>' + esc(r.idProyecto) + '</b> creado.</div>');
      })
      .withFailureHandler(function(e){ bt.disabled = false; err.textContent = (e && e.message) ? e.message : String(e); })
      .cambiarEstatusCotizacion(TOKEN, COT_ID, 'Autorizada', esAd ? idP : undefined);
  };
  window.setEstatus = function(e){
    if (e !== 'Autorizada' || !COT_ID) return setOrig.apply(this, arguments);
    var id = COT_ID;
    google.script.run
      .withSuccessHandler(function(r){
        if (r.yaTiene) return setOrig(e);                       // ya tiene proyecto: flujo de siempre
        cierra();
        var b = barra(); if (!b) return;
        var hay = r.proyectos.length > 0;
        var h = '<div class="autBox" id="autBox"><div class="tt">Autorizar ' + esc(id) + (r.cliente ? ' · ' + esc(r.cliente) : '') + '</div>' +
          '<label class="op"><input type="radio" name="autModo" value="nuevo" checked onchange="autCambia()"><span><b>Proyecto nuevo</b><small>Nace su propio proyecto y su cuenta de cobranza.</small></span></label>' +
          '<label class="op' + (hay ? '' : ' off') + '"><input type="radio" name="autModo" value="adicional"' + (hay ? '' : ' disabled') + ' onchange="autCambia()"><span><b>Adicional de un proyecto existente</b>' +
          '<small>' + (hay ? 'Solo proyectos abiertos de este cliente (' + r.proyectos.length + ').' : 'Este cliente no tiene proyectos abiertos en ' + esc(r.moneda || 'MXN') + '.') + '</small></span></label>' +
          (hay ? '<select id="autSel" disabled>' + r.proyectos.map(function(p){ return '<option value="' + esc(p.id) + '">' + esc(p.id) + ' · ' + esc(p.nombre) + (/cierre/i.test(p.estatus) ? ' (en cierre)' : '') + '</option>'; }).join('') + '</select>' : '') +
          '<div class="err" id="autErr"></div>' +
          '<div class="pie"><button class="btn pri mini" type="button" id="autOk" onclick="autConfirma()">Autorizar y crear proyecto</button>' +
          '<button class="btn sec mini" type="button" onclick="autCancela()">Cancelar</button></div></div>';
        b.insertAdjacentHTML('beforeend', h);
      })
      .withFailureHandler(function(er){ alert(er.message); })
      .proyectosParaAdicional(TOKEN, id);
  };
})();
</script>
`;
const cotOut = cot.replace('</body>', () => PANT_COT + '</body>');

/* ───────────── PROYECTOS (pestaña Cotizaciones) ───────────── */
unico(pry, 'function pintaCotizaciones(){', 'pintaCotizaciones en proyectos.html');
unico(pry, '</body>', '</body> en proyectos.html');
const PANT_PRY = String.raw`
<!-- ${MARCA} -->
<style>
  .pillAdic{display:inline-block;margin-left:8px;padding:2px 9px;border-radius:20px;font-size:10.5px;font-weight:800;letter-spacing:.04em;background:rgba(245,130,32,.15);color:#b45f06;vertical-align:middle}
  .resAdic{display:flex;gap:28px;flex-wrap:wrap;margin:14px 18px 6px;padding:12px 16px;border-radius:11px;background:var(--sup-2,#f7f5f3);font-size:12.5px;color:var(--texto-2)}
  .resAdic b{display:block;font-size:17px;color:var(--texto);margin-top:2px}
</style>
<script>
(function(){ /* ${MARCA} */
  var orig = window.pintaCotizaciones;
  window.pintaCotizaciones = function(){
    orig.apply(this, arguments);
    var cots = (window.PROY || PROY || {}).cotizaciones || [];
    var adic = {}; cots.forEach(function(c){ if (c.es_adicional) adic[c.id] = 1; });
    var sec = document.getElementById('secCotizaciones'); if (!sec) return;
    sec.querySelectorAll('tr.clic').forEach(function(tr){
      var m = (tr.getAttribute('onclick') || '').match(/verCot\('([^']+)'\)/);
      var f = tr.querySelector('.folio');
      if (m && f && adic[m[1]] && !tr.querySelector('.pillAdic')) f.insertAdjacentHTML('afterend', '<span class="pillAdic">ADICIONAL</span>');
    });
    /* resumen (solo si hay algún adicional autorizado y el usuario ve precios) */
    var aut = cots.filter(function(c){ return c.estatus === 'Autorizada'; });
    var nAd = aut.filter(function(c){ return c.es_adicional; });
    if (!nAd.length || typeof VE_PRECIOS === 'undefined' || !VE_PRECIOS) return;
    var mon = {}; aut.forEach(function(c){ mon[c.moneda || 'MXN'] = 1; });
    if (Object.keys(mon).length !== 1) return;               // mezcla de monedas: no se suma
    var suma = function(a){ return a.reduce(function(s, c){ return s + (Number(c.subtotal) || 0); }, 0); };
    var orig$ = suma(aut.filter(function(c){ return !c.es_adicional; })), ad$ = suma(nAd), ref = aut[0];
    var h = '<div class="resAdic"><div>Original<b>' + cmon(ref, orig$) + '</b></div>' +
            '<div>Adicionales (' + nAd.length + ')<b>+ ' + cmon(ref, ad$) + '</b></div>' +
            '<div>Total del proyecto<b>' + cmon(ref, orig$ + ad$) + '</b></div></div>';
    var tarj = sec.querySelector('.tarjeta'); if (tarj) tarj.insertAdjacentHTML('beforeend', h);
  };
})();
</script>
`;
const pryOut = pry.replace('</body>', () => PANT_PRY + '</body>');
for (const [n, t] of [['cotizacion.html', cotOut], ['proyectos.html', pryOut]]) {
  const sc = [...t.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  for (const s of sc) { try { new vm.Script(s); } catch (e) { console.error('ABORTO: un script de ' + n + ' no compila: ' + e.message); process.exit(1); } }
}
if (SIM) { console.log('SIMULACIÓN OK: server.js (bloque nuevo), public/cotizacion.html (barra de estatus) y public/proyectos.html (etiqueta ADICIONAL + resumen). No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
for (const f of [SRV, COT, PRY]) fs.copyFileSync(f, f + '.backup-adicional-' + sello);
fs.writeFileSync(SRV, srv); fs.writeFileSync(COT, cotOut); fs.writeFileSync(PRY, pryOut);
console.log('LISTO. Respaldos: *.backup-adicional-' + sello + '\nAhora: pm2 restart orange  y Ctrl+F5 en el navegador.');
