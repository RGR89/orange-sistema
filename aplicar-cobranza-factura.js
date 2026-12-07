/* aplicar-cobranza-factura.js  (marca: cobranza-factura-v1)
   Cobranza: liga cada pago con la factura que cubre.
   - Registrar pago: selector opcional "Factura que cubre" (vacío = efectivo / sin factura).
   - Tarjeta "Facturas de la cuenta": cada factura con su estado (Pendiente / Parcial / Pagada), cobrado y falta,
     PDF y XML para descargar. En cuentas de proyecto aparecen solas las facturas que ya subiste en Administrativo.
   - "+ Subir factura" en la cuenta (servicios por reportes): lee el XML (UUID, folio, fecha, subtotal, IVA, total),
     rechaza UUID repetido y guarda PDF + XML en el servidor (carpeta facturas/<COB-xxx>/).
   - Cuentas en USD: el cliente paga en pesos. Capturas el monto pagado en MXN y el tipo de cambio; el sistema descuenta
     los USD que resultan (MXN / tipo de cambio). En un Finiquito, si la diferencia es de 1 USD o menos por redondeo, la cuenta queda en cero.
   - Cada pago muestra a qué factura va ligado.
   Toca server.js y public/cobranza.html (respaldos *.backup-factura-<sello>). Aborta sin escribir nada si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-cobranza-factura.js --simular
                                 node aplicar-cobranza-factura.js  &&  pm2 restart orange   (luego Ctrl+F5) */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'cobranza-factura-v1';
const SRV = path.join(__dirname, 'server.js'), HTM = path.join(__dirname, 'public', 'cobranza.html');
for (const f of [SRV, HTM]) if (!fs.existsSync(f)) { console.error('No encuentro ' + f); process.exit(1); }
let srv = fs.readFileSync(SRV, 'utf8'), htm = fs.readFileSync(HTM, 'utf8');
if (srv.includes(MARCA) && htm.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (srv.includes(MARCA) !== htm.includes(MARCA)) { console.error('ABORTO: server.js y cobranza.html no están en el mismo estado (uno ya tiene ' + MARCA + '). No escribí nada.'); process.exit(1); }
const veces = (t, s) => t.split(s).length - 1;
function reemplaza(t, de, a, etiqueta) {
  const n = veces(t, de);
  if (n !== 1) { console.error('ABORTO: "' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). No escribí nada.'); process.exit(1); }
  return t.replace(de, () => a);
}
const BT = s => s.replace(/§/g, '`');

/* ───────────── SERVIDOR ───────────── */
const API = BT(String.raw`/* ${MARCA}: facturas ligadas a los pagos de Cobranza */
const DIR_FACT_COB = path.join(__dirname, 'facturas');
db.exec(§CREATE TABLE IF NOT EXISTS documentos(
  id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT, id_proyecto TEXT, id_cotizacion TEXT, id_cobranza TEXT,
  uuid TEXT, serie TEXT, folio TEXT, fecha TEXT, subtotal REAL, iva REAL, total REAL, rfc_receptor TEXT, moneda TEXT,
  archivo_xml TEXT, archivo_pdf TEXT, sha_xml TEXT, sha_pdf TEXT, subido_por TEXT, fecha_subida TEXT,
  eliminado INTEGER DEFAULT 0, eliminado_por TEXT, fecha_eliminado TEXT, motivo_eliminado TEXT)§);
try { db.exec('ALTER TABLE cobranza_pagos ADD COLUMN id_documento INTEGER'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE documentos ADD COLUMN id_cobranza TEXT'); } catch (e) { /* ya existe */ }
function _cfdiAtrib(tag, nombre) { const m = String(tag || '').match(new RegExp('\\b' + nombre + '="([^"]*)"')); return m ? m[1] : ''; }
function _cfdiCob(xml) {
  xml = String(xml || '');
  const comp = (xml.match(/<(?:\w+:)?Comprobante\b[^>]*>/) || [''])[0];
  if (!comp) throw new Error('Ese XML no parece un CFDI (no encuentro el Comprobante).');
  const rec = (xml.match(/<(?:\w+:)?Receptor\b[^>]*>/) || [''])[0];
  const tim = (xml.match(/<(?:\w+:)?TimbreFiscalDigital\b[^>]*>/) || [''])[0];
  const uuid = _cfdiAtrib(tim, 'UUID').toUpperCase();
  if (!uuid) throw new Error('El XML no está timbrado (no trae UUID).');
  const subtotal = parseFloat(_cfdiAtrib(comp, 'SubTotal')) || 0, total = parseFloat(_cfdiAtrib(comp, 'Total')) || 0;
  const trasl = (xml.match(/<(?:\w+:)?Impuestos\b[^>]*TotalImpuestosTrasladados="([^"]*)"/) || [])[1];
  const iva = trasl != null ? (parseFloat(trasl) || 0) : Math.round((total - subtotal) * 100) / 100;
  return { uuid, serie: _cfdiAtrib(comp, 'Serie'), folio: _cfdiAtrib(comp, 'Folio'), fecha: _cfdiAtrib(comp, 'Fecha').slice(0, 10),
           subtotal, iva, total, rfc: _cfdiAtrib(rec, 'Rfc'), moneda: _cfdiAtrib(comp, 'Moneda') || 'MXN' };
}
function _pryCuentaCob(c) {
  const s = new Set(); if (c.id_proyecto) s.add(c.id_proyecto);
  db.prepare(§SELECT DISTINCT r.id_proyecto p FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? AND COALESCE(r.id_proyecto,'')<>''§)
    .all(c.id).forEach(x => s.add(x.p));
  return [...s];
}
/* Facturas de la cuenta: las que se subieron a ella + las de sus proyectos (pestaña Administrativo). */
function _docsDeCuentaCob(c) {
  const pr = _pryCuentaCob(c);
  return db.prepare(§SELECT * FROM documentos WHERE COALESCE(eliminado,0)=0 AND (id_cobranza=?§ + (pr.length ? § OR id_proyecto IN (§ + pr.map(() => '?').join(',') + §)§ : '') + §) ORDER BY fecha, id§)
    .all(c.id, ...pr);
}
function _etiquetaDocCob(d) { return (d.serie ? d.serie + '-' : '') + (d.folio || String(d.uuid || '').slice(0, 8)); }
function _cobradoDocCob(d) {
  return redondea(db.prepare(§SELECT COALESCE(SUM(CASE WHEN ?='MXN' THEN monto_mxn ELSE monto END),0) s FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0§).get(d.moneda || 'MXN', d.id).s);
}
api.cobranzaFacturas = (token, idCuenta) => {
  const u = exigirCobranza(token);
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const docs = _docsDeCuentaCob(c).map(d => {
    const cobrado = _cobradoDocCob(d), total = Number(d.total) || 0, falta = Math.max(0, redondea(total - cobrado));
    return { id: d.id, tipo: d.tipo || 'Factura', etiqueta: _etiquetaDocCob(d), uuid: d.uuid || '', fecha: d.fecha || '', total, moneda: d.moneda || 'MXN',
             cobrado, falta, estado: cobrado <= 0.005 ? 'Pendiente' : (falta <= 1 ? 'Pagada' : 'Parcial'),
             origen: d.id_cobranza === c.id ? 'cuenta' : 'proyecto', idProyecto: d.id_proyecto || '', pdf: !!d.archivo_pdf, xml: !!d.archivo_xml };
  });
  const pagos = {};
  db.prepare(§SELECT id, id_documento FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0§).all(idCuenta).forEach(p => {
    const d = p.id_documento ? docs.find(x => x.id === p.id_documento) : null;
    pagos[p.id] = d ? d.etiqueta : (p.id_documento ? '(factura quitada)' : '');
  });
  const sinFactura = redondea(db.prepare(§SELECT COALESCE(SUM(monto_mxn),0) s FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 AND id_documento IS NULL§).get(idCuenta).s);
  return { docs, pagos, resumen: { facturado: redondea(docs.reduce((s, d) => s + d.total, 0)), cobrado: redondea(docs.reduce((s, d) => s + d.cobrado, 0)), sinFactura },
           puedeQuitar: u.nivel === 'Administrador total' };
};
api.cobranzaLeerFactura = (token, d) => {
  exigirCobranza(token);
  const x = _cfdiCob(Buffer.from(String((d || {}).xmlB64 || ''), 'base64').toString('utf8'));
  const dup = db.prepare('SELECT id_proyecto, id_cobranza FROM documentos WHERE uuid=? AND COALESCE(eliminado,0)=0').get(x.uuid);
  return { ...x, duplicada: dup ? ('Ya está registrada en ' + (dup.id_cobranza || dup.id_proyecto || '—') + '.') : '' };
};
api.cobranzaSubirFactura = (token, idCuenta, d) => {
  const u = exigirCobranza(token);
  d = d || {};
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const xml = Buffer.from(String(d.xmlB64 || ''), 'base64'), pdf = Buffer.from(String(d.pdfB64 || ''), 'base64');
  const x = _cfdiCob(xml.toString('utf8'));
  const dup = db.prepare('SELECT id_proyecto, id_cobranza FROM documentos WHERE uuid=? AND COALESCE(eliminado,0)=0').get(x.uuid);
  if (dup) throw new Error('Esa factura ya está registrada (UUID repetido) en ' + (dup.id_cobranza || dup.id_proyecto || '—') + '.');
  if (!pdf.length || pdf.slice(0, 5).toString() !== '%PDF-') throw new Error('El PDF no es válido (elige el PDF de la factura).');
  const dir = path.join(DIR_FACT_COB, String(idCuenta).replace(/[^\w.-]/g, '_'));
  fs.mkdirSync(dir, { recursive: true });
  const stem = [idCuenta, 'factura', x.uuid].join('_').replace(/[^\w.-]/g, '_');
  fs.writeFileSync(path.join(dir, stem + '.xml'), xml); fs.writeFileSync(path.join(dir, stem + '.pdf'), pdf);
  const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const info = db.prepare(§INSERT INTO documentos(tipo,id_proyecto,id_cotizacion,id_cobranza,uuid,serie,folio,fecha,subtotal,iva,total,rfc_receptor,moneda,archivo_xml,archivo_pdf,sha_xml,sha_pdf,subido_por,fecha_subida)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)§).run('Factura', '', '', idCuenta, x.uuid, x.serie, x.folio, x.fecha, x.subtotal, x.iva, x.total, x.rfc, x.moneda,
      stem + '.xml', stem + '.pdf', sha(xml), sha(pdf), u.nombre || '', new Date().toISOString());
  return { ok: true, id: info.lastInsertRowid };
};
api.cobranzaQuitarFactura = (token, id, motivo) => {
  const u = exigirCobranza(token);
  if (u.nivel !== 'Administrador total') throw new Error('Solo el administrador puede quitar una factura.');
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(id);
  if (!f) throw new Error('No encuentro esa factura.');
  if (!f.id_cobranza) throw new Error('Esa factura es de un proyecto: se quita desde la pestaña Administrativo del proyecto.');
  const dir = path.join(DIR_FACT_COB, String(f.id_cobranza).replace(/[^\w.-]/g, '_')), dest = path.join(DIR_FACT_COB, '_eliminadas');
  fs.mkdirSync(dest, { recursive: true });
  const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  db.transaction(() => {
    [f.archivo_xml, f.archivo_pdf].forEach(n => { const o = path.join(dir, n || ''); if (n && fs.existsSync(o)) fs.renameSync(o, path.join(dest, sello + '_' + n)); });
    db.prepare('UPDATE cobranza_pagos SET id_documento=NULL WHERE id_documento=?').run(id);
    db.prepare('UPDATE documentos SET eliminado=1, eliminado_por=?, fecha_eliminado=?, motivo_eliminado=? WHERE id=?').run(u.nombre || '', new Date().toISOString(), String(motivo || '').slice(0, 160), id);
  })();
  return { ok: true };
};
app.get('/descargar/factura-cobranza/:id/:tipo', (req, res) => {
  const u = validarSesion(String(req.query.t || ''));
  if (!(u && u.accesos && u.accesos.cobranza)) return res.status(403).send('Sin acceso.');
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(+req.params.id);
  if (!f) return res.status(404).send('No encuentro esa factura.');
  const n = req.params.tipo === 'xml' ? f.archivo_xml : f.archivo_pdf;
  const p = path.join(DIR_FACT_COB, String(f.id_cobranza || f.id_proyecto || '').replace(/[^\w.-]/g, '_'), n || '');
  if (!n || !fs.existsSync(p)) return res.status(404).send('El archivo no está en el servidor.');
  res.download(p, n);
});
`);

srv = reemplaza(srv,
  "  const monto = redondea(d.monto);\n",
  BT(String.raw`  /* ${MARCA}: cuentas en USD -> el cliente paga en pesos: monto MXN + tipo de cambio = USD que se descuentan */
  let _mxnIn = null, _tcIn = 0;
  if (cal.moneda === 'USD' && d.montoMxn !== undefined && d.montoMxn !== null && d.montoMxn !== '') {
    _tcIn = Number(d.tc);
    if (!(_tcIn > 0)) throw new Error('Captura el tipo de cambio de este pago.');
    _mxnIn = redondea(d.montoMxn);
    if (!(_mxnIn > 0)) throw new Error('El monto debe ser mayor a cero.');
  }
  let monto = _mxnIn !== null ? redondea(_mxnIn / _tcIn) : redondea(d.monto);
  if (_mxnIn !== null && tipo === 'Finiquito' && Math.abs(monto - cal.saldo) <= 1) monto = cal.saldo;   // redondeo del tipo de cambio
  let idDoc = null;
  if (d.idDocumento !== undefined && d.idDocumento !== null && d.idDocumento !== '') {
    idDoc = Number(d.idDocumento);
    if (!_docsDeCuentaCob(c).some(x => x.id === idDoc)) throw new Error('Esa factura no pertenece a esta cuenta.');
  }
`), 'monto del pago');
srv = reemplaza(srv,
  "    mxn = redondea(monto * tc);\n  }\n",
  "    mxn = redondea(monto * tc);\n  }\n  if (_mxnIn !== null) mxn = _mxnIn;\n",
  'monto en MXN del pago');
srv = reemplaza(srv,
  "  return { id };\n};\napi.cobranzaAnularPago = (token, idPago, motivo) => {",
  "  if (idDoc !== null) db.prepare('UPDATE cobranza_pagos SET id_documento=? WHERE id=?').run(idDoc, id);\n  return { id };\n};\n" + API + "api.cobranzaAnularPago = (token, idPago, motivo) => {",
  'fin de cobranzaRegistrarPago');
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { console.error('ABORTO: server.js no compila: ' + e.message); process.exit(1); }

/* ───────────── PANTALLA ───────────── */
if (veces(htm, '</body>') !== 1) { console.error('ABORTO: esperaba un solo </body> en cobranza.html. No escribí nada.'); process.exit(1); }
for (const ancla of ['id="centro"', 'function pintaCentro', 'function guardaPago', 'function cuentaDe']) {
  if (veces(htm, ancla) < 1) { console.error('ABORTO: no encuentro ' + ancla + ' en cobranza.html. No escribí nada.'); process.exit(1); }
}
const PANTALLA = String.raw`
<!-- ${MARCA} -->
<style>
  .fcCard{margin-bottom:14px}
  .fcCab{display:flex;align-items:center;gap:10px;padding:14px 18px 8px}
  .fcCab b{flex:1;font-size:13px;font-weight:800}
  .fcDoc{margin:8px 14px 0;border:1px solid var(--linea);border-radius:10px;padding:10px 12px}
  .fcDoc .l1{display:flex;align-items:center;gap:8px}
  .fcDoc .l1 b{flex:1;font-size:13px}
  .fcDoc .s{font-size:12px;color:var(--texto-2);margin-top:3px}
  .fcDoc a,.fcDoc button.fcLink{color:#2b8aa8;font-weight:700;font-size:12px;text-decoration:none;background:none;border:none;cursor:pointer;padding:0;font-family:inherit}
  .fcResumen{padding:10px 18px 14px;font-size:12px;color:var(--texto-2);border-top:1px dashed var(--linea);margin-top:10px}
  .fcVacio{padding:4px 18px 14px;font-size:12.5px;color:var(--texto-2)}
  #fcFondo{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:80;display:flex;align-items:center;justify-content:center;padding:16px}
  #fcFondo .fcPanel{background:var(--sup);color:var(--texto);border-radius:14px;max-width:460px;width:100%;padding:20px;box-shadow:0 24px 70px rgba(0,0,0,.45)}
  #fcFondo .fcPanel h3{margin:0 0 12px;font-size:16px}
  #fcFondo label.fcL{display:block;font-size:11.5px;font-weight:700;margin:12px 0 4px;letter-spacing:.04em;color:var(--texto-2)}
  #fcFondo .fcDatos{border:1px solid var(--linea);border-radius:10px;padding:10px 12px;font-size:12.5px;margin-top:10px}
  #fcFondo .fcErr{border-radius:9px;padding:9px 12px;font-size:12.5px;margin-top:10px;background:rgba(220,38,38,.12);color:#c0392b}
  #fcFondo .fcAcc{display:flex;gap:8px;justify-content:flex-end;margin-top:16px}
  .fcUsd{font-size:12.5px;font-weight:700;color:var(--texto-2);margin-top:5px}
</style>
<script>
(function(){ /* ${MARCA} */
  var FACT = { id: '', data: null };
  function g(id){ return document.getElementById(id); }
  function cuentaAct(){ return (typeof cuentaDe === 'function') ? cuentaDe() : null; }
  function dinero(n, m){ return (typeof money === 'function') ? money(n, m) : '$' + Number(n || 0).toFixed(2); }
  function chip(e){ var k = e === 'Pagada' ? 'ok' : (e === 'Parcial' ? 'info' : 'mal'); return '<span class="pill ' + k + '">' + e.toUpperCase() + '</span>'; }
  function tok(){ return encodeURIComponent(TOKEN); }

  /* ── datos de facturas de la cuenta ── */
  function cargaFact(){
    var c = cuentaAct(); if (!c) return;
    var id = c.id;
    google.script.run
      .withSuccessHandler(function(r){ var a = cuentaAct(); if (!a || a.id !== id) return; FACT = { id: id, data: r }; pintaFact(); })
      .withFailureHandler(function(){})
      .cobranzaFacturas(TOKEN, id);
  }
  function pintaFact(){
    var c = cuentaAct(), D = FACT.data; if (!c || !D || FACT.id !== c.id) return;
    var host = g('colSaldo') || g('centro'); if (!host) return;
    var viejo = g('fcCard'); if (viejo) viejo.remove();
    var h = '<div class="fcCab"><b>Facturas</b><button class="btn sec" type="button" onclick="fcAbreSubir()">+ Subir</button></div>';
    if (!D.docs.length) h += '<div class="fcVacio">Aún no hay facturas. Si el cliente paga sin factura, registra el pago sin elegir una.</div>';
    D.docs.forEach(function(d){
      h += '<div class="fcDoc"><div class="l1"><b>' + esc(d.etiqueta) + '</b>' + chip(d.estado) + '</div>' +
        '<div class="s">' + esc(fechaCorta(d.fecha)) + ' · Total ' + dinero(d.total, d.moneda === 'USD' ? 'USD' : 'MXN') + (d.origen === 'proyecto' ? ' · del proyecto ' + esc(d.idProyecto) : '') + '</div>' +
        '<div class="s">Cobrado ' + dinero(d.cobrado) + (d.falta > 0.005 ? ' · Falta ' + dinero(d.falta) : '') + '</div>' +
        '<div class="s">' + (d.pdf ? '<a href="/descargar/factura-cobranza/' + d.id + '/pdf?t=' + tok() + '" target="_blank" rel="noopener">PDF</a>' : '') +
        (d.pdf && d.xml ? ' · ' : '') + (d.xml ? '<a href="/descargar/factura-cobranza/' + d.id + '/xml?t=' + tok() + '" target="_blank" rel="noopener">XML</a>' : '') +
        (D.puedeQuitar && d.origen === 'cuenta' ? ' · <button class="fcLink" type="button" onclick="fcQuita(' + d.id + ')" style="color:#c0392b">Quitar</button>' : '') + '</div></div>';
    });
    if (D.docs.length || D.resumen.sinFactura > 0)
      h += '<div class="fcResumen">Facturado ' + dinero(D.resumen.facturado) + ' · Cobrado ' + dinero(D.resumen.cobrado) +
           (D.resumen.sinFactura > 0 ? '<br>Pagos sin factura (efectivo): ' + dinero(D.resumen.sinFactura) : '') + '</div>';
    var card = document.createElement('div'); card.id = 'fcCard'; card.className = 'tarjeta fcCard'; card.innerHTML = h;
    var antes = null;
    Array.prototype.slice.call(host.children).forEach(function(n){ if (!antes && /Pagos registrados/.test(n.textContent || '')) antes = n; });
    if (antes) host.insertBefore(card, antes); else host.appendChild(card);
    pintaForma(c, D); pintaPagos(D);
  }

  /* ── formulario de pago: factura + USD por tipo de cambio ── */
  function pintaForma(c, D){
    if (!g('pMonto')) return;
    var abiertas = D.docs.filter(function(d){ return d.estado !== 'Pagada'; });
    var opcs = '<option value="">Sin factura / efectivo</option>' +
      abiertas.map(function(d){ return '<option value="' + d.id + '">' + esc(d.etiqueta) + ' · ' + dinero(d.total, d.moneda === 'USD' ? 'USD' : 'MXN') + ' · ' + d.estado + '</option>'; }).join('');
    if (g('pDoc')) {   /* el formulario ya existe: solo refresca las facturas disponibles (p. ej. después de subir una) */
      var previo = g('pDoc').value; g('pDoc').innerHTML = opcs;
      if (previo && abiertas.some(function(d){ return String(d.id) === String(previo); })) g('pDoc').value = previo;
      return;
    }
    var cam = g('pCom') ? g('pCom').closest('.campo') : null;
    var sel = '<div class="campo" id="pDocCampo"><label for="pDoc">Factura que cubre <span style="font-weight:500;opacity:.7">(opcional)</span></label>' +
      '<select id="pDoc" onchange="fcElige()">' + opcs + '</select></div>';
    if (cam) cam.insertAdjacentHTML('beforebegin', sel); else g('pMonto').closest('.campo').insertAdjacentHTML('afterend', sel);
    if (c.moneda === 'USD') {
      var lb = document.querySelector('label[for="pMonto"]'); if (lb) lb.textContent = 'Monto pagado (MXN)';
      var tl = document.querySelector('label[for="pTc"]'); if (tl) tl.textContent = 'Tipo de cambio (MXN por USD)';
      g('pMonto').closest('.campo').insertAdjacentHTML('beforeend', '<div class="fcUsd" id="pUsd"></div>');
      g('pMonto').addEventListener('input', fcUsd); if (g('pTc')) g('pTc').addEventListener('input', fcUsd);
      fcUsd();
    }
  }
  window.fcUsd = function(){
    var c = cuentaAct(), el = g('pUsd'); if (!c || !el) return;
    var mxn = parseFloat(g('pMonto').value), tc = parseFloat(g('pTc') ? g('pTc').value : 0);
    if (!(mxn > 0) || !(tc > 0)) { el.textContent = 'Captura el monto en pesos y el tipo de cambio: aquí verás los USD que se descuentan.'; return; }
    var usd = Math.round(mxn / tc * 100) / 100, resta = Math.round((c.saldo - usd) * 100) / 100;
    el.textContent = 'Descuenta USD ' + n2(usd) + ' · saldo después: USD ' + n2(Math.max(0, resta));
  };
  window.fcElige = function(){
    var c = cuentaAct(), D = FACT.data, v = g('pDoc') && g('pDoc').value; if (!c || !D || !v) return;
    var d = D.docs.filter(function(x){ return String(x.id) === String(v); })[0]; if (!d || !g('pMonto')) return;
    var monto = d.falta;
    if (c.moneda !== 'USD' && monto > c.saldo) monto = c.saldo;
    g('pMonto').value = Number(monto).toFixed(2);
    if (typeof fcUsd === 'function') fcUsd();
  };
  /* Finiquito: en cuentas MXN llena el saldo; en USD el monto va en pesos, así que no se toca */
  var autoOrig = window.autoMontoPago;
  window.autoMontoPago = function(){
    var c = cuentaAct(); if (!c) return;
    var t = document.querySelector('input[name="tipoPago"]:checked');
    if (t && t.value === 'Finiquito' && c.moneda !== 'USD' && g('pMonto')) g('pMonto').value = Number(c.saldo).toFixed(2);
    if (typeof fcUsd === 'function') fcUsd();
  };
  window.guardaPago = function(){
    var c = cuentaAct(); if (!c) return;
    var t = document.querySelector('input[name="tipoPago"]:checked');
    var d = { tipo: t ? t.value : '', fecha: g('pFecha').value, comentario: g('pCom').value, tc: g('pTc') ? g('pTc').value : 0,
              idDocumento: g('pDoc') ? g('pDoc').value : '' };
    if (c.moneda === 'USD') d.montoMxn = g('pMonto').value; else d.monto = g('pMonto').value;
    var er = g('errPago'); er.style.display = 'none';
    var b = g('btnPago'); b.disabled = true;
    google.script.run
      .withSuccessHandler(function(){ b.disabled = false; recarga(c.id); })
      .withFailureHandler(function(e){ b.disabled = false; er.textContent = msg(e); er.style.display = 'block'; })
      .cobranzaRegistrarPago(TOKEN, c.id, d);
  };

  /* ── "Pagos registrados": a qué factura va cada pago ── */
  function pintaPagos(D){
    document.querySelectorAll('.pagoItem').forEach(function(it){
      if (it.getAttribute('data-fc')) return;
      var x = it.querySelector('button.x'), m = x && (x.getAttribute('onclick') || '').match(/anulaPago\('([^']+)'\)/);
      var sp = it.querySelector('.d span'); if (!m || !sp || !D.pagos || D.pagos[m[1]] === undefined) return;
      it.setAttribute('data-fc', '1');
      sp.textContent += ' · ' + (D.pagos[m[1]] ? 'Factura ' + D.pagos[m[1]] : 'Sin factura');
    });
  }

  /* ── subir factura ── */
  function b64(file, cb){ var r = new FileReader(); r.onload = function(){ cb(String(r.result).split(',')[1] || ''); }; r.readAsDataURL(file); }
  var SUB = { xml: '', pdf: '' };
  window.fcAbreSubir = function(){
    var c = cuentaAct(); if (!c) return;
    SUB = { xml: '', pdf: '' };
    var f = document.createElement('div'); f.id = 'fcFondo';
    f.innerHTML = '<div class="fcPanel"><h3>Subir factura · ' + esc(c.id) + '</h3>' +
      '<label class="fcL" for="fcXml">XML DE LA FACTURA</label><input type="file" id="fcXml" accept=".xml,text/xml">' +
      '<label class="fcL" for="fcPdf">PDF DE LA FACTURA</label><input type="file" id="fcPdf" accept=".pdf,application/pdf">' +
      '<div id="fcDatos"></div><div class="fcErr" id="fcErr" style="display:none"></div>' +
      '<div class="fcAcc"><button class="btn sec" type="button" onclick="fcCierra()">Cancelar</button><button class="btn pri" type="button" id="fcGuardar" onclick="fcGuarda()" disabled>Guardar factura</button></div></div>';
    document.body.appendChild(f);
    g('fcXml').addEventListener('change', function(){
      var fl = this.files[0]; SUB.xml = ''; g('fcDatos').innerHTML = ''; fcErr('');
      if (!fl) return fcListo();
      b64(fl, function(x){
        SUB.xml = x;
        google.script.run.withSuccessHandler(function(r){
          g('fcDatos').innerHTML = '<div class="fcDatos"><b>' + esc((r.serie ? r.serie + '-' : '') + (r.folio || '')) + '</b> · ' + esc(fechaCorta(r.fecha)) + '<br>' +
            'Subtotal ' + dinero(r.subtotal) + ' · IVA ' + dinero(r.iva) + ' · <b>Total ' + dinero(r.total) + '</b> ' + esc(r.moneda) + '<br>' +
            '<span style="opacity:.7">RFC receptor ' + esc(r.rfc) + '<br>UUID ' + esc(r.uuid) + '</span></div>';
          if (r.duplicada) { fcErr(r.duplicada); SUB.xml = ''; }
          fcListo();
        }).withFailureHandler(function(e){ SUB.xml = ''; fcErr(msg(e)); fcListo(); }).cobranzaLeerFactura(TOKEN, { xmlB64: x });
      });
    });
    g('fcPdf').addEventListener('change', function(){
      var fl = this.files[0]; SUB.pdf = '';
      if (!fl) return fcListo();
      b64(fl, function(x){ SUB.pdf = x; fcListo(); });
    });
  };
  function fcErr(t){ var e = g('fcErr'); if (!e) return; e.textContent = t; e.style.display = t ? 'block' : 'none'; }
  function fcListo(){ var b = g('fcGuardar'); if (b) b.disabled = !(SUB.xml && SUB.pdf); }
  window.fcCierra = function(){ var f = g('fcFondo'); if (f) f.remove(); };
  window.fcGuarda = function(){
    var c = cuentaAct(); if (!c) return;
    var b = g('fcGuardar'); b.disabled = true; fcErr('');
    google.script.run.withSuccessHandler(function(){ fcCierra(); cargaFact(); })
      .withFailureHandler(function(e){ b.disabled = false; fcErr(msg(e)); })
      .cobranzaSubirFactura(TOKEN, c.id, { xmlB64: SUB.xml, pdfB64: SUB.pdf });
  };
  window.fcQuita = function(id){
    var motivo = prompt('¿Por qué se quita esta factura? (queda registrado; los pagos ligados quedan sin factura)');
    if (motivo === null) return;
    google.script.run.withSuccessHandler(function(){ cargaFact(); })
      .withFailureHandler(function(e){ alert(msg(e)); })
      .cobranzaQuitarFactura(TOKEN, id, motivo);
  };

  /* ── enganche: cada vez que se pinta el centro, refresca facturas ── */
  var original = window.pintaCentro;
  if (typeof original === 'function') {
    window.pintaCentro = function(){
      var r = original.apply(this, arguments);
      setTimeout(function(){ var c = cuentaAct(); if (!c) return; if (FACT.data && FACT.id === c.id) pintaFact(); cargaFact(); }, 0);
      return r;
    };
  }
})();
</script>
`;
const out = htm.replace('</body>', () => PANTALLA + '</body>');
const sc = [...out.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
for (const s of sc) { try { new vm.Script(s); } catch (e) { console.error('ABORTO: un script de cobranza.html no compila: ' + e.message); process.exit(1); } }

if (SIM) { console.log('SIMULACIÓN OK: server.js (4 cambios) y public/cobranza.html (bloque nuevo). No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
fs.copyFileSync(SRV, SRV + '.backup-factura-' + sello);
fs.copyFileSync(HTM, HTM + '.backup-factura-' + sello);
fs.writeFileSync(SRV, srv); fs.writeFileSync(HTM, out);
console.log('LISTO. Respaldos: *.backup-factura-' + sello + '\nAhora: pm2 restart orange  y Ctrl+F5 en el navegador.');
