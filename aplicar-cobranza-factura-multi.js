/* aplicar-cobranza-factura-multi.js  (marca: cobranza-factura-multi-v1)
   Cobranza: UNA factura que cubre VARIAS cuentas (cotizaciones) del mismo cliente — cada cuenta conserva su saldo y estado de cuenta.
   1) Subir factura: lista las otras cuentas abiertas del mismo cliente (en pesos), marcas cuáles cubre y cuánto de la factura le toca a cada una
      (propone el saldo; no deja guardar si lo repartido no es igual al total de la factura).
   2) Registrar pago: si la factura elegida cubre varias cuentas, "Repartir este pago entre las cuentas de la factura":
      reparte el monto recibido proporcional al saldo (editable) y registra un pago en cada cuenta, todos ligados a la misma factura.
   3) Anular un pago repartido anula el de todas las cuentas (con aviso). En Finiquito cada cuenta debe cubrir su saldo.
   4) Cada cuenta ve la factura en su tarjeta "Facturas" ("Cubre 3 cuentas: COB-043 $30,000 · ...").
   Reglas: solo cuentas del mismo cliente, en pesos y factura en pesos. Los pagos y facturas que ya existen no cambian.
   REQUIERE tener aplicado antes: aplicar-cobranza-finiquito.js y aplicar-cobranza-factura.js.
   Toca server.js y public/cobranza.html (respaldos *.backup-multi-<sello>). Aborta sin escribir nada si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-cobranza-factura-multi.js --simular
                                 node aplicar-cobranza-factura-multi.js  &&  pm2 restart orange   (luego Ctrl+F5) */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'cobranza-factura-multi-v1';
const SRV = path.join(__dirname, 'server.js'), HTM = path.join(__dirname, 'public', 'cobranza.html');
for (const f of [SRV, HTM]) if (!fs.existsSync(f)) { console.error('No encuentro ' + f); process.exit(1); }
let srv = fs.readFileSync(SRV, 'utf8'), htm = fs.readFileSync(HTM, 'utf8');
if (srv.includes(MARCA) && htm.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (srv.includes(MARCA) !== htm.includes(MARCA)) { console.error('ABORTO: server.js y cobranza.html no están en el mismo estado (uno ya tiene ' + MARCA + '). No escribí nada.'); process.exit(1); }
if (!srv.includes('cobranza-factura-v1') || !htm.includes('cobranza-factura-v1')) { console.error('ABORTO: primero aplica aplicar-cobranza-finiquito.js y aplicar-cobranza-factura.js (este parche se monta sobre ellos). No escribí nada.'); process.exit(1); }
const veces = (t, s) => t.split(s).length - 1;
function reemplaza(t, de, a, etiqueta) {
  const n = veces(t, de);
  if (n !== 1) { console.error('ABORTO: "' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). No escribí nada.'); process.exit(1); }
  return t.replace(de, () => a);
}
const BT = s => s.replace(/§/g, '`');

/* ───────────── SERVIDOR ───────────── */
const API = BT(String.raw`/* ${MARCA}: una factura que cubre varias cuentas del mismo cliente */
db.exec(§CREATE TABLE IF NOT EXISTS cobranza_factura_cuentas(
  id INTEGER PRIMARY KEY AUTOINCREMENT, id_documento INTEGER NOT NULL, id_cobranza TEXT NOT NULL, monto REAL DEFAULT 0, UNIQUE(id_documento, id_cobranza))§);
try { db.exec('ALTER TABLE cobranza_pagos ADD COLUMN grupo TEXT'); } catch (e) { /* ya existe */ }
function _docsDeCuentaCob(c) {
  const a = _docsDeCuentaCobBase(c), ids = new Set(a.map(d => d.id));
  db.prepare(§SELECT d.* FROM documentos d JOIN cobranza_factura_cuentas l ON l.id_documento=d.id
              WHERE l.id_cobranza=? AND COALESCE(d.eliminado,0)=0 ORDER BY d.fecha, d.id§).all(c.id).forEach(d => { if (!ids.has(d.id)) a.push(d); });
  return a;
}
function _mismoClienteCob(a, b) {
  const na = String(a.cliente || '').trim().toLowerCase(), nb = String(b.cliente || '').trim().toLowerCase();
  return !!((a.id_cliente && a.id_cliente === b.id_cliente) || (na && na === nb));
}
function _xmlDeSolicitudCob(d) { return Buffer.from(String((d || {}).xmlB64 || ''), 'base64').toString('utf8'); }
/* Cuentas del mismo cliente (en pesos, abiertas) que una factura puede cubrir junto con la cuenta actual. */
api.cobranzaFacturaCandidatas = (token, idCuenta, d) => {
  exigirCobranza(token);
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const x = _cfdiCob(_xmlDeSolicitudCob(d)), cal = calcCuenta(c);
  const out = { total: x.total, moneda: x.moneda, actual: { id: c.id, concepto: c.concepto || '', cotizacion: cal.cotizacion || '', saldo: cal.saldo }, cuentas: [], aviso: '' };
  if (x.moneda !== 'MXN' || cal.moneda !== 'MXN') { out.aviso = 'Solo se puede repartir una factura en pesos entre cuentas en pesos.'; return out; }
  db.prepare('SELECT * FROM cobranza WHERE id<>? ORDER BY id').all(c.id).forEach(o => {
    if (!_mismoClienteCob(c, o)) return;
    const k = calcCuenta(o);
    if (k.moneda !== 'MXN' || k.total <= 0 || k.saldo <= 0.005) return;
    out.cuentas.push({ id: o.id, concepto: o.concepto || '', cotizacion: k.cotizacion || '', saldo: k.saldo });
  });
  return out;
};
/* Subir factura con reparto: valida ANTES de guardar archivos; si trae menos de 2 cuentas, es la subida de siempre. */
const _subirFacturaBase = api.cobranzaSubirFactura;
api.cobranzaSubirFactura = (token, idCuenta, d) => {
  const rep = Array.isArray((d || {}).reparto) ? d.reparto : [];
  if (rep.length < 2) return _subirFacturaBase(token, idCuenta, d);
  exigirCobranza(token);
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const x = _cfdiCob(_xmlDeSolicitudCob(d));
  if (x.moneda !== 'MXN') throw new Error('Solo se puede repartir una factura en pesos.');
  const vistos = new Set(), filas = [];
  rep.forEach(r => {
    const id = String((r || {}).id || ''), monto = redondea((r || {}).monto);
    if (!id || vistos.has(id)) throw new Error('El reparto trae una cuenta repetida o vacía.');
    vistos.add(id);
    if (!(monto > 0)) throw new Error('El monto de ' + id + ' debe ser mayor a cero.');
    const o = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
    if (!o) throw new Error('No encuentro la cuenta ' + id + '.');
    if (o.id !== c.id && !_mismoClienteCob(c, o)) throw new Error('La cuenta ' + id + ' es de otro cliente.');
    if ((o.moneda || 'MXN') !== 'MXN') throw new Error('La cuenta ' + id + ' está en dólares: no se puede repartir con una factura en pesos.');
    filas.push({ id, monto });
  });
  if (!vistos.has(c.id)) throw new Error('El reparto debe incluir la cuenta desde la que subes la factura.');
  const suma = redondea(filas.reduce((s, f) => s + f.monto, 0));
  if (Math.abs(suma - x.total) > 0.02) throw new Error('Lo repartido (' + suma.toFixed(2) + ') no es igual al total de la factura (' + x.total.toFixed(2) + ').');
  const r = _subirFacturaBase(token, idCuenta, { xmlB64: d.xmlB64, pdfB64: d.pdfB64 });
  const ins = db.prepare('INSERT OR REPLACE INTO cobranza_factura_cuentas(id_documento,id_cobranza,monto) VALUES(?,?,?)');
  db.transaction(() => { filas.forEach(f => ins.run(r.id, f.id, f.monto)); })();
  return { ...r, cuentas: filas.length };
};
/* Pago único repartido entre las cuentas que cubre una factura: un pago por cuenta, ligados entre sí (grupo). */
api.cobranzaRegistrarPagoRepartido = (token, d) => {
  exigirCobranza(token);
  d = d || {};
  const idDoc = Number(d.idDocumento);
  const doc = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(idDoc);
  if (!doc) throw new Error('No encuentro esa factura.');
  const links = db.prepare('SELECT id_cobranza FROM cobranza_factura_cuentas WHERE id_documento=?').all(idDoc).map(l => l.id_cobranza);
  const rep = (Array.isArray(d.reparto) ? d.reparto : []).map(r => ({ id: String((r || {}).id || ''), monto: redondea((r || {}).monto) })).filter(r => r.monto > 0);
  if (!rep.length) throw new Error('Captura cuánto se aplica a cada cuenta.');
  const vistos = new Set();
  rep.forEach(r => {
    if (vistos.has(r.id)) throw new Error('El reparto trae una cuenta repetida (' + r.id + ').');
    vistos.add(r.id);
    if (!links.includes(r.id)) throw new Error('La cuenta ' + r.id + ' no está cubierta por esa factura.');
  });
  const grupo = 'PG-' + Date.now().toString(36).toUpperCase();
  db.transaction(() => {
    rep.forEach(r => {
      let res;
      try { res = api.cobranzaRegistrarPago(token, r.id, { tipo: d.tipo, fecha: d.fecha, monto: r.monto, comentario: d.comentario, idDocumento: idDoc }); }
      catch (e) { throw new Error(r.id + ': ' + (e && e.message ? e.message : e)); }
      db.prepare('UPDATE cobranza_pagos SET grupo=? WHERE id=?').run(grupo, res.id);
    });
  })();
  return { ok: true, grupo, cuentas: rep.length };
};
/* Las cuentas ven la factura compartida y los pagos repartidos. */
const _facturasBase = api.cobranzaFacturas;
api.cobranzaFacturas = (token, idCuenta) => {
  const r = _facturasBase(token, idCuenta);
  r.docs.forEach(d => {
    const ls = db.prepare('SELECT id_cobranza, monto FROM cobranza_factura_cuentas WHERE id_documento=? ORDER BY id_cobranza').all(d.id);
    if (ls.length < 2) return;
    d.cubre = ls.map(l => {
      const o = db.prepare('SELECT * FROM cobranza WHERE id=?').get(l.id_cobranza), k = o ? calcCuenta(o) : null;
      return { id: l.id_cobranza, concepto: o ? (o.concepto || '') : '', cotizacion: k ? (k.cotizacion || '') : '', monto: l.monto, saldo: k ? k.saldo : 0, etapa: k ? k.etapa : '' };
    });
    if (d.origen === 'proyecto' && ls.some(l => l.id_cobranza === idCuenta)) d.origen = 'compartida';
  });
  r.grupos = {};
  db.prepare(§SELECT id, grupo FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 AND COALESCE(grupo,'')<>''§).all(idCuenta).forEach(p => {
    const cuentas = db.prepare('SELECT id_cobranza FROM cobranza_pagos WHERE grupo=? AND COALESCE(anulado,0)=0').all(p.grupo).map(x => x.id_cobranza);
    if (cuentas.length < 2) return;
    r.grupos[p.id] = { n: cuentas.length, cuentas };
    if (r.pagos && r.pagos[p.id]) r.pagos[p.id] += ' · repartido en ' + cuentas.length + ' cuentas';
  });
  return r;
};
const _quitarFacturaBase = api.cobranzaQuitarFactura;
api.cobranzaQuitarFactura = (token, id, motivo) => {
  const r = _quitarFacturaBase(token, id, motivo);
  db.prepare('DELETE FROM cobranza_factura_cuentas WHERE id_documento=?').run(id);
  return r;
};
const _anularPagoBase = api.cobranzaAnularPago;
api.cobranzaAnularPago = (token, idPago, motivo) => {
  const p = db.prepare('SELECT grupo FROM cobranza_pagos WHERE id=?').get(idPago);
  if (!p || !p.grupo) return _anularPagoBase(token, idPago, motivo);
  const ids = db.prepare('SELECT id FROM cobranza_pagos WHERE grupo=? AND COALESCE(anulado,0)=0').all(p.grupo).map(x => x.id);
  db.transaction(() => { ids.forEach(i => _anularPagoBase(token, i, motivo)); })();
  return { ok: true, anulados: ids.length };
};
`);
srv = reemplaza(srv, 'function _docsDeCuentaCob(c) {', 'function _docsDeCuentaCobBase(c) {', 'función de facturas de la cuenta');
srv = reemplaza(srv, 'function unePdf(partes, salida) {', API + 'function unePdf(partes, salida) {', 'punto de inserción en server.js');
if (veces(srv, 'api.cobranzaAnularPago = (token, idPago, motivo) => {') !== 2) { console.error('ABORTO: esperaba la anulación de pagos original y la mía. No escribí nada.'); process.exit(1); }
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { console.error('ABORTO: server.js no compila: ' + e.message); process.exit(1); }

/* ───────────── PANTALLA ───────────── */
if (veces(htm, '</body>') !== 1) { console.error('ABORTO: esperaba un solo </body> en cobranza.html. No escribí nada.'); process.exit(1); }
for (const ancla of ['function guardaPago', 'function anulaPago', 'function recarga', 'window.fcAbreSubir', 'window.fcGuarda', 'window.fcElige']) {
  if (veces(htm, ancla) < 1) { console.error('ABORTO: no encuentro ' + ancla + ' en cobranza.html (¿está aplicado cobranza-factura?). No escribí nada.'); process.exit(1); }
}
const LINEA_COBRADO = `'<div class="s">Cobrado ' + dinero(d.cobrado) + (d.falta > 0.005 ? ' · Falta ' + dinero(d.falta) : '') + '</div>' +`;
htm = reemplaza(htm, LINEA_COBRADO,
  `(d.cubre ? '<div class="s">Cubre ' + d.cubre.length + ' cuentas:<br>' + d.cubre.map(function(x){ return esc(x.id) + ' · ' + dinero(x.monto); }).join('<br>') + '</div>' : '') +\n        ` + LINEA_COBRADO,
  'línea Cobrado de la tarjeta de facturas');

const PANTALLA = String.raw`
<!-- ${MARCA} -->
<style>
  #fcFondo .fcPanel{max-width:580px}
  .rsFila,.rpFila{display:grid;grid-template-columns:24px 1fr 108px;gap:10px;align-items:center;padding:9px 4px;border-bottom:1px solid var(--linea);font-size:12.5px}
  .rpFila{grid-template-columns:1fr 96px 112px}
  .rsFila small,.rpFila small{display:block;color:var(--texto-2);font-size:11px}
  .rsFila input[type=number],.rpFila input[type=number]{width:100%;text-align:right;font-weight:700;padding:7px 8px;border:1px solid var(--linea);border-radius:8px;background:var(--sup);color:var(--texto)}
  .rsCab{font-size:11.5px;font-weight:700;letter-spacing:.04em;color:var(--texto-2);margin:14px 0 4px}
  .rsTot{display:flex;justify-content:space-between;margin-top:10px;padding:9px 12px;border-radius:9px;font-size:12.5px;font-weight:700}
  .rsTot.ok{background:rgba(22,163,74,.13);color:#1d7a3a}.rsTot.mal{background:rgba(220,38,38,.12);color:#c0392b}
  .rpBox{margin:2px 0 12px;padding:10px 12px;border:1px dashed var(--linea);border-radius:10px}
  .rpBox label.rpTg{display:flex;align-items:center;gap:8px;font-weight:700;font-size:12.5px;cursor:pointer}
  .rpHead{display:grid;grid-template-columns:1fr 96px 112px;gap:10px;font-size:10.5px;font-weight:700;color:var(--texto-2);margin-top:10px;padding:0 4px}
  .rpHead span+span{text-align:right}
</style>
<script>
(function(){ /* ${MARCA} */
  function g(id){ return document.getElementById(id); }
  function cuentaAct(){ return (typeof cuentaDe === 'function') ? cuentaDe() : null; }
  function din(n){ return '$' + n2(n); }
  function r2(n){ return Math.round((Number(n) || 0) * 100) / 100; }
  var MF = { id: '', data: null };

  /* ── datos de facturas de la cuenta (para el reparto del pago) ── */
  function cargaMF(cb){
    var c = cuentaAct(); if (!c) return;
    var id = c.id;
    google.script.run
      .withSuccessHandler(function(r){ var a = cuentaAct(); if (!a || a.id !== id) return; MF = { id: id, data: r }; if (cb) cb(); })
      .withFailureHandler(function(){})
      .cobranzaFacturas(TOKEN, id);
  }
  var pcOrig = window.pintaCentro;
  if (typeof pcOrig === 'function') {
    window.pintaCentro = function(){
      var r = pcOrig.apply(this, arguments);
      setTimeout(function(){ var c = cuentaAct(); if (c) { MF = { id: c.id, data: (MF.id === c.id ? MF.data : null) }; cargaMF(function(){ rpPanel(); }); } }, 0);
      return r;
    };
  }

  /* ───────── 1) Registrar pago repartido ───────── */
  var RP = { doc: null, filas: [], textoBtn: '' };
  function docElegido(){
    var v = g('pDoc') && g('pDoc').value, D = MF.data; if (!v || !D) return null;
    return D.docs.filter(function(x){ return String(x.id) === String(v); })[0] || null;
  }
  function rpPanel(){
    var viejo = g('rpBox'), c = cuentaAct(), on = viejo && g('rpOn') && g('rpOn').checked;
    var d = docElegido();
    if (!c || !g('pDocCampo') || c.moneda === 'USD' || !d || !d.cubre || d.cubre.length < 2) { if (viejo) { viejo.remove(); rpRestauraBtn(); } return; }
    if (viejo && RP.doc === d.id) return;           // ya está pintado para esta factura
    if (viejo) viejo.remove();
    RP = { doc: d.id, filas: d.cubre.map(function(x){ return { id: x.id, txt: (x.cotizacion || x.concepto || ''), saldo: Math.max(0, r2(x.saldo)), monto: 0 }; }), textoBtn: '' };
    var h = '<div class="rpBox" id="rpBox"><label class="rpTg"><input type="checkbox" id="rpOn" onchange="rpToggle()"> Repartir este pago entre las cuentas de la factura</label>' +
      '<div id="rpTabla" style="display:none"><div class="rpHead"><span>CUENTA</span><span>SALDO</span><span>SE APLICA</span></div>';
    RP.filas.forEach(function(f, i){
      h += '<div class="rpFila"><div><b>' + esc(f.id) + '</b>' + (f.id === c.id ? ' <small style="display:inline">(esta cuenta)</small>' : '') + '<small>' + esc(f.txt) + '</small></div>' +
           '<div style="text-align:right">' + din(f.saldo) + '</div>' +
           '<input type="number" step="0.01" min="0" id="rpm' + i + '" value="0.00"' + (f.saldo <= 0.005 ? ' disabled' : '') + ' oninput="rpEdita()"></div>';
    });
    h += '<div class="rsTot mal" id="rpTot"></div></div></div>';
    g('pDocCampo').insertAdjacentHTML('afterend', h);
  }
  function rpRestauraBtn(){ var b = g('btnPago'); if (b && RP.textoBtn) { b.textContent = RP.textoBtn; RP.textoBtn = ''; } }
  function rpActivo(){ return !!(g('rpOn') && g('rpOn').checked); }
  function rpTipo(){ var t = document.querySelector('input[name="tipoPago"]:checked'); return t ? t.value : ''; }
  function rpSuma(){ var s = 0; RP.filas.forEach(function(f, i){ s += parseFloat(g('rpm' + i) ? g('rpm' + i).value : 0) || 0; }); return r2(s); }
  function rpEstado(){
    var tot = r2(parseFloat(g('pMonto') ? g('pMonto').value : 0) || 0), s = rpSuma(), el = g('rpTot'); if (!el) return;
    var ok = tot > 0 && Math.abs(s - tot) < 0.005;
    el.className = 'rsTot ' + (ok ? 'ok' : 'mal');
    el.innerHTML = '<span>Repartido</span><span>' + din(s) + ' de ' + din(tot) + (ok ? ' ✓' : '') + '</span>';
    var n = RP.filas.filter(function(f, i){ return (parseFloat(g('rpm' + i).value) || 0) > 0; }).length;
    var b = g('btnPago'); if (b && rpActivo()) b.textContent = 'Registrar pago en ' + n + ' cuenta' + (n === 1 ? '' : 's');
  }
  /* proporcional al saldo; nunca más que el saldo de cada cuenta */
  function rpReparte(){
    var tot = r2(parseFloat(g('pMonto') ? g('pMonto').value : 0) || 0), fin = rpTipo() === 'Finiquito';
    if (fin) { tot = 0; RP.filas.forEach(function(f){ tot = r2(tot + f.saldo); }); if (g('pMonto')) g('pMonto').value = tot.toFixed(2); }
    var sumaS = 0; RP.filas.forEach(function(f){ sumaS += f.saldo; });
    var resta = tot;
    RP.filas.forEach(function(f){ f.monto = 0; });
    if (sumaS > 0) RP.filas.forEach(function(f){ var p = Math.min(f.saldo, resta, r2(tot * f.saldo / sumaS)); f.monto = r2(p); resta = r2(resta - f.monto); });
    RP.filas.forEach(function(f){ if (resta > 0.004) { var x = Math.min(resta, r2(f.saldo - f.monto)); if (x > 0) { f.monto = r2(f.monto + x); resta = r2(resta - x); } } });
    RP.filas.forEach(function(f, i){ if (g('rpm' + i)) g('rpm' + i).value = f.monto.toFixed(2); });
    rpEstado();
  }
  window.rpToggle = function(){
    var on = rpActivo(), t = g('rpTabla'); if (t) t.style.display = on ? 'block' : 'none';
    var b = g('btnPago');
    if (on) { if (b && !RP.textoBtn) RP.textoBtn = b.textContent; rpReparte(); } else rpRestauraBtn();
  };
  window.rpEdita = function(){ rpEstado(); };
  if (document.addEventListener) document.addEventListener('input', function(e){ if (e.target && e.target.id === 'pMonto' && rpActivo() && rpTipo() !== 'Finiquito') rpReparte(); });
  /* al elegir factura: muestra u oculta el reparto */
  var elOrig = window.fcElige;
  window.fcElige = function(){
    if (typeof elOrig === 'function') elOrig.apply(this, arguments);
    var v = g('pDoc') && g('pDoc').value;
    var ya = MF.data && MF.id === (cuentaAct() || {}).id;
    if (ya) rpPanel(); else cargaMF(function(){ rpPanel(); });
    if (!v) { var b = g('rpBox'); if (b) b.remove(); rpRestauraBtn(); }
  };
  var autoOrig = window.autoMontoPago;
  window.autoMontoPago = function(){
    if (typeof autoOrig === 'function') autoOrig.apply(this, arguments);
    if (rpActivo()) rpReparte();
  };
  var gpOrig = window.guardaPago;
  window.guardaPago = function(){
    if (!rpActivo()) return gpOrig.apply(this, arguments);
    var c = cuentaAct(); if (!c) return;
    var er = g('errPago'), b = g('btnPago'), tot = r2(parseFloat(g('pMonto').value) || 0), s = rpSuma();
    var muestra = function(t){ er.textContent = t; er.style.display = 'block'; };
    er.style.display = 'none';
    if (!(tot > 0)) return muestra('Captura el monto recibido.');
    if (Math.abs(s - tot) >= 0.005) return muestra('Lo repartido (' + din(s) + ') debe ser igual al monto recibido (' + din(tot) + ').');
    var reparto = []; RP.filas.forEach(function(f, i){ var m = r2(parseFloat(g('rpm' + i).value) || 0); if (m > 0) reparto.push({ id: f.id, monto: m }); });
    var d = { idDocumento: g('pDoc').value, tipo: rpTipo(), fecha: g('pFecha').value, comentario: g('pCom').value, reparto: reparto };
    b.disabled = true;
    google.script.run
      .withSuccessHandler(function(){ b.disabled = false; recarga(c.id); })
      .withFailureHandler(function(e){ b.disabled = false; muestra(msg(e)); })
      .cobranzaRegistrarPagoRepartido(TOKEN, d);
  };

  /* anular un pago repartido: avisa que se anulan todos */
  var anOrig = window.anulaPago;
  if (typeof anOrig === 'function') window.anulaPago = function(id){
    var G = MF.data && MF.data.grupos && MF.data.grupos[id];
    if (G && G.n > 1 && !confirm('Este pago se repartió entre ' + G.n + ' cuentas (' + G.cuentas.join(', ') + ').\nAl anularlo se anulan los pagos de todas esas cuentas. ¿Continuar?')) return;
    return anOrig.apply(this, arguments);
  };

  /* ───────── 2) Subir factura que cubre varias cuentas ───────── */
  var RS = { xml: '', pdf: '', info: null, sel: {}, monto: {} };
  function leeB64(file, cb){ var r = new FileReader(); r.onload = function(){ cb(String(r.result).split(',')[1] || ''); }; r.readAsDataURL(file); }
  function rsExtras(){ return (RS.info ? RS.info.cuentas : []).filter(function(x){ return RS.sel[x.id]; }); }
  function rsError(t){ var e = g('rsErr'); if (e) { e.textContent = t || ''; e.style.display = t ? 'block' : 'none'; } }
  function rsPinta(){
    var box = g('rsBox'); if (!box) return;
    var I = RS.info;
    if (!I) { box.innerHTML = ''; return; }
    if (I.aviso) { box.innerHTML = '<div class="fcDatos" style="margin-top:10px">' + esc(I.aviso) + '</div>'; return; }
    if (!I.cuentas.length) { box.innerHTML = ''; return; }
    var h = '<div class="rsCab">ESTA FACTURA CUBRE (otras cuentas abiertas del mismo cliente)</div>';
    h += '<div class="rsFila"><input type="checkbox" checked disabled><div><b>' + esc(I.actual.id) + '</b> · ' + esc(I.actual.cotizacion || I.actual.concepto) + '<small>Cuenta actual · saldo ' + din(I.actual.saldo) + '</small></div>' +
         '<div>' + (rsExtras().length ? '<input type="number" step="0.01" min="0" id="rsm_' + I.actual.id + '" value="' + (RS.monto[I.actual.id] || 0).toFixed(2) + '" oninput="rsEdita()">' : '') + '</div></div>';
    I.cuentas.forEach(function(x){
      var on = !!RS.sel[x.id];
      h += '<div class="rsFila"><input type="checkbox" ' + (on ? 'checked' : '') + ' onchange="rsMarca(\'' + esc(x.id) + '\', this.checked)"><div><b>' + esc(x.id) + '</b> · ' + esc(x.cotizacion || x.concepto) + '<small>saldo ' + din(x.saldo) + '</small></div>' +
           '<div>' + (on ? '<input type="number" step="0.01" min="0" id="rsm_' + x.id + '" value="' + (RS.monto[x.id] || 0).toFixed(2) + '" oninput="rsEdita()">' : '') + '</div></div>';
    });
    h += '<div class="rsTot mal" id="rsTot" style="display:none"></div><div class="fcErr" id="rsErr" style="display:none"></div>';
    box.innerHTML = h;
    rsEstado();
  }
  /* propone el saldo de cada cuenta hasta cubrir el total de la factura (el resto a la cuenta actual) */
  function rsPropone(){
    var I = RS.info; if (!I) return;
    var resta = r2(I.total); RS.monto = {};
    var orden = [I.actual].concat(rsExtras());
    orden.forEach(function(x, i){ var m = i === orden.length - 1 ? resta : Math.min(r2(x.saldo), resta); RS.monto[x.id] = Math.max(0, r2(m)); resta = r2(resta - RS.monto[x.id]); });
  }
  window.rsMarca = function(id, on){ RS.sel[id] = !!on; rsPropone(); rsPinta(); };
  function rsSuma(){
    var I = RS.info, s = 0; if (!I) return 0;
    [I.actual].concat(rsExtras()).forEach(function(x){ var e = g('rsm_' + x.id); s += parseFloat(e ? e.value : 0) || 0; });
    return r2(s);
  }
  function rsEstado(){
    var el = g('rsTot'), I = RS.info; if (!el || !I) return;
    if (!rsExtras().length) { el.style.display = 'none'; return; }
    var s = rsSuma(), ok = Math.abs(s - r2(I.total)) < 0.005;
    el.style.display = 'flex'; el.className = 'rsTot ' + (ok ? 'ok' : 'mal');
    el.innerHTML = '<span>Repartido</span><span>' + din(s) + ' de ' + din(I.total) + (ok ? ' ✓' : '') + '</span>';
  }
  window.rsEdita = function(){ rsEstado(); };
  var abreOrig = window.fcAbreSubir;
  window.fcAbreSubir = function(){
    abreOrig.apply(this, arguments);
    var f = g('fcFondo'), c = cuentaAct(); if (!f || !c || c.moneda === 'USD') return;
    RS = { xml: '', pdf: '', info: null, sel: {}, monto: {} };
    var e0 = f.querySelector('.fcErr'); if (e0) e0.insertAdjacentHTML('beforebegin', '<div id="rsBox"></div>');
    g('fcXml').addEventListener('change', function(){
      var fl = this.files[0]; RS.xml = ''; RS.info = null; RS.sel = {}; RS.monto = {}; rsPinta();
      if (!fl) return;
      leeB64(fl, function(x){
        RS.xml = x;
        google.script.run.withSuccessHandler(function(r){ if (RS.xml !== x) return; RS.info = r; rsPinta(); })
          .withFailureHandler(function(){}).cobranzaFacturaCandidatas(TOKEN, c.id, { xmlB64: x });
      });
    });
    g('fcPdf').addEventListener('change', function(){ var fl = this.files[0]; RS.pdf = ''; if (fl) leeB64(fl, function(x){ RS.pdf = x; }); });
  };
  var guardaOrig = window.fcGuarda;
  window.fcGuarda = function(){
    var I = RS.info, ex = rsExtras();
    if (!I || !ex.length) return guardaOrig.apply(this, arguments);
    var c = cuentaAct(); if (!c) return;
    if (!RS.xml || !RS.pdf) return rsError('Elige el XML y el PDF de la factura.');
    var s = rsSuma();
    if (Math.abs(s - r2(I.total)) >= 0.005) return rsError('Lo repartido (' + din(s) + ') debe ser igual al total de la factura (' + din(I.total) + ').');
    var reparto = [I.actual].concat(ex).map(function(x){ return { id: x.id, monto: r2(parseFloat(g('rsm_' + x.id).value) || 0) }; });
    if (reparto.some(function(x){ return !(x.monto > 0); })) return rsError('Cada cuenta marcada debe llevar un monto mayor a cero.');
    var b = g('fcGuardar'); if (b) b.disabled = true; rsError('');
    google.script.run
      .withSuccessHandler(function(){ fcCierra(); recarga(c.id); })
      .withFailureHandler(function(e){ if (b) b.disabled = false; rsError(msg(e)); })
      .cobranzaSubirFactura(TOKEN, c.id, { xmlB64: RS.xml, pdfB64: RS.pdf, reparto: reparto });
  };
})();
</script>
`;
const out = htm.replace('</body>', () => PANTALLA + '</body>');
const sc = [...out.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
for (const s of sc) { try { new vm.Script(s); } catch (e) { console.error('ABORTO: un script de cobranza.html no compila: ' + e.message); process.exit(1); } }

if (SIM) { console.log('SIMULACIÓN OK: server.js (2 cambios + bloque nuevo) y public/cobranza.html (1 cambio + bloque nuevo). No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
fs.copyFileSync(SRV, SRV + '.backup-multi-' + sello);
fs.copyFileSync(HTM, HTM + '.backup-multi-' + sello);
fs.writeFileSync(SRV, srv); fs.writeFileSync(HTM, out);
console.log('LISTO. Respaldos: *.backup-multi-' + sello + '\nAhora: pm2 restart orange  y Ctrl+F5 en el navegador.');
