/* aplicar-administrativo-facturas.js — Pestaña "Administrativo" en el expediente del proyecto: factura de anticipo (PDF + XML).
 *  · Tabla `documentos`; archivos en /root/orange-local/facturas/<PRY>/ (disco, no en la BD); SHA-256 de cada archivo.
 *  · Al subir el XML se leen UUID, serie/folio, fecha, subtotal, IVA, total y RFC receptor; se bloquea UUID repetido;
 *    se compara el total contra el 70% de la cotización (si no coincide pide confirmar).
 *  · Ven y suben: usuarios con acceso a Cobranza o administradores. Quitar: solo administrador, "suave" (se mueve a facturas/_eliminadas y queda registro).
 *  · Autorizar NO exige la factura: aquí solo se muestra "pendiente".
 * node aplicar-administrativo-facturas.js [--simular] [carpeta]    luego: pm2 restart orange   y Ctrl+F5
 * Toca server.js y public/proyectos.html (respaldos *.backup-admfact-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='administrativo-facturas-v1',err=[],cambios=[];
function leer(rel){const f=path.join(base,rel);if(!fs.existsSync(f)){err.push('FALTA '+f);return null;}return{f,rel,s:fs.readFileSync(f,'utf8')};}
function rep(o,v,n,et){const c=o.s.split(v).length-1;if(c!==1){err.push(o.rel+': "'+et+'" aparece '+c+' veces (debe ser 1)');return;}o.s=o.s.replace(v,()=>n);}
function sintaxis(o){if(err.length)return;if(o.rel.endsWith('.js')){try{new vm.Script(o.s);}catch(e){err.push(o.rel+': '+e.message);}return;}const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(o.s))){i++;try{new vm.Script(m[1]);}catch(e){err.push(o.rel+' script #'+i+': '+e.message);}}}

/* ───────────── SERVIDOR: API ───────────── */
const API = String.raw`/* ═══════════ ${MARCA}: ADMINISTRATIVO (facturas de anticipo) ═══════════ */
const DIR_FACT = path.join(__dirname, 'facturas');
db.exec(` + '`' + String.raw`CREATE TABLE IF NOT EXISTS documentos(
  id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT, id_proyecto TEXT, id_cotizacion TEXT, id_cobranza TEXT,
  uuid TEXT, serie TEXT, folio TEXT, fecha TEXT, subtotal REAL, iva REAL, total REAL, rfc_receptor TEXT, moneda TEXT,
  archivo_xml TEXT, archivo_pdf TEXT, sha_xml TEXT, sha_pdf TEXT, subido_por TEXT, fecha_subida TEXT,
  eliminado INTEGER DEFAULT 0, eliminado_por TEXT, fecha_eliminado TEXT, motivo_eliminado TEXT)` + '`' + String.raw`);
function _puedeAdmin(u) { return !!(u && u.accesos && (u.accesos.cobranza || u.accesos.personal)); }
function exigirAdministrativo(token) { const u = exigir(token); if (!_puedeAdmin(u)) throw new Error('No tienes acceso al área administrativa.'); return u; }
function _atrib(tag, nombre) { const m = String(tag || '').match(new RegExp('\\b' + nombre + '="([^"]*)"')); return m ? m[1] : ''; }
function _leerCfdi(xml) {
  xml = String(xml || '');
  const comp = (xml.match(/<(?:\w+:)?Comprobante\b[^>]*>/) || [''])[0];
  if (!comp) throw new Error('Ese XML no parece un CFDI (no encuentro el Comprobante).');
  const rec = (xml.match(/<(?:\w+:)?Receptor\b[^>]*>/) || [''])[0];
  const tim = (xml.match(/<(?:\w+:)?TimbreFiscalDigital\b[^>]*>/) || [''])[0];
  const uuid = _atrib(tim, 'UUID').toUpperCase();
  if (!uuid) throw new Error('El XML no está timbrado (no trae UUID).');
  const subtotal = parseFloat(_atrib(comp, 'SubTotal')) || 0, total = parseFloat(_atrib(comp, 'Total')) || 0;
  const trasl = (xml.match(/<(?:\w+:)?Impuestos\b[^>]*TotalImpuestosTrasladados="([^"]*)"/) || [])[1];
  const iva = trasl != null ? (parseFloat(trasl) || 0) : Math.round((total - subtotal) * 100) / 100;
  return { uuid, serie: _atrib(comp, 'Serie'), folio: _atrib(comp, 'Folio'), fecha: _atrib(comp, 'Fecha').slice(0, 10),
           subtotal, iva, total, rfc: _atrib(rec, 'Rfc'), moneda: _atrib(comp, 'Moneda') || 'MXN' };
}
function _anticipoDe(idCot) {
  const c = db.prepare('SELECT id,total,id_proyecto,estatus FROM cotizaciones WHERE id=?').get(idCot);
  if (!c) throw new Error('No encuentro la cotización ' + idCot);
  return { cot: c, anticipo: Math.round((c.total || 0) * 0.7 * 100) / 100 };
}
function _checaFactura(d) {
  const x = _leerCfdi(Buffer.from(String(d.xmlB64 || ''), 'base64').toString('utf8'));
  const { cot, anticipo } = _anticipoDe(d.idCotizacion);
  const avisos = [];
  if (Math.abs(x.total - anticipo) > 1) avisos.push('El total de la factura ($' + x.total.toFixed(2) + ') no coincide con el 70% de ' + cot.id + ' ($' + anticipo.toFixed(2) + ').');
  const dup = db.prepare('SELECT id,id_proyecto,id_cotizacion FROM documentos WHERE uuid=? AND COALESCE(eliminado,0)=0').get(x.uuid);
  return { x, cot, anticipo, avisos, dup };
}
api.leerFacturaXml = (token, d) => {
  exigirAdministrativo(token);
  const r = _checaFactura(d);
  return { ...r.x, anticipo: r.anticipo, avisos: r.avisos, duplicada: r.dup ? ('Ya está registrada en ' + (r.dup.id_proyecto || '—') + ' / ' + (r.dup.id_cotizacion || '—')) : '' };
};
api.adminProyecto = (token, idProyecto) => {
  exigirAdministrativo(token);
  const cots = db.prepare("SELECT id,fecha,descripcion,total FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY id").all(idProyecto);
  const docs = db.prepare('SELECT id,tipo,id_cotizacion,uuid,serie,folio,fecha,subtotal,iva,total,rfc_receptor,archivo_xml,archivo_pdf,subido_por,fecha_subida FROM documentos WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 ORDER BY id').all(idProyecto);
  return { puedeQuitar: !!(exigir(token).accesos || {}).personal,
    cotizaciones: cots.map(c => {
      const ds = docs.filter(x => x.id_cotizacion === c.id && x.tipo === 'Factura de anticipo');
      return { ...c, anticipo: Math.round((c.total || 0) * 0.7 * 100) / 100, facturado: Math.round(ds.reduce((s, x) => s + (x.total || 0), 0) * 100) / 100, pendiente: ds.length === 0 };
    }), documentos: docs };
};
api.guardarFacturaAnticipo = (token, d) => {
  const u = exigirAdministrativo(token);
  const r = _checaFactura(d);
  if (r.dup) throw new Error('Esa factura ya está registrada (UUID repetido): ' + (r.dup.id_proyecto || '—') + ' / ' + (r.dup.id_cotizacion || '—') + '.');
  if (r.cot.id_proyecto !== d.idProyecto) throw new Error('La cotización ' + r.cot.id + ' no pertenece al proyecto ' + d.idProyecto + '.');
  if (r.avisos.length && !d.confirmaDiferencia) throw new Error('Falta confirmar: ' + r.avisos.join(' '));
  const pdf = Buffer.from(String(d.pdfB64 || ''), 'base64'), xml = Buffer.from(String(d.xmlB64 || ''), 'base64');
  if (!pdf.length || pdf.slice(0, 5).toString() !== '%PDF-') throw new Error('El PDF no es válido (elige el PDF de la factura).');
  const dir = path.join(DIR_FACT, String(d.idProyecto).replace(/[^\w.-]/g, '_'));
  fs.mkdirSync(dir, { recursive: true });
  const stem = [d.idProyecto, r.cot.id, 'anticipo', r.x.uuid].join('_').replace(/[^\w.-]/g, '_');
  fs.writeFileSync(path.join(dir, stem + '.xml'), xml); fs.writeFileSync(path.join(dir, stem + '.pdf'), pdf);
  const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const info = db.prepare(` + '`' + String.raw`INSERT INTO documentos(tipo,id_proyecto,id_cotizacion,uuid,serie,folio,fecha,subtotal,iva,total,rfc_receptor,moneda,archivo_xml,archivo_pdf,sha_xml,sha_pdf,subido_por,fecha_subida)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)` + '`' + String.raw`).run('Factura de anticipo', d.idProyecto, r.cot.id, r.x.uuid, r.x.serie, r.x.folio, r.x.fecha, r.x.subtotal, r.x.iva, r.x.total, r.x.rfc, r.x.moneda,
      stem + '.xml', stem + '.pdf', sha(xml), sha(pdf), u.nombre || '', new Date().toISOString());
  return { ok: true, id: info.lastInsertRowid };
};
api.quitarFactura = (token, id, motivo) => {
  const u = exigir(token);
  if (!(u.accesos && u.accesos.personal)) throw new Error('Solo un administrador puede quitar una factura.');
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(id);
  if (!f) throw new Error('No encuentro esa factura.');
  const dir = path.join(DIR_FACT, String(f.id_proyecto).replace(/[^\w.-]/g, '_')), dest = path.join(DIR_FACT, '_eliminadas');
  fs.mkdirSync(dest, { recursive: true });
  const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  [f.archivo_xml, f.archivo_pdf].forEach(n => { const o = path.join(dir, n); if (n && fs.existsSync(o)) fs.renameSync(o, path.join(dest, sello + '_' + n)); });
  db.prepare('UPDATE documentos SET eliminado=1, eliminado_por=?, fecha_eliminado=?, motivo_eliminado=? WHERE id=?').run(u.nombre || '', new Date().toISOString(), String(motivo || ''), id);
  return { ok: true };
};

`;
/* ───────────── SERVIDOR: descarga (con token) ───────────── */
const RUTA = String.raw`/* ${MARCA}: descarga de factura (requiere sesión) */
app.get('/descargar/factura/:id/:tipo', (req, res) => {
  const u = validarSesion(String(req.query.t || ''));
  if (!_puedeAdmin(u)) return res.status(403).send('Sin acceso.');
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(+req.params.id);
  if (!f) return res.status(404).send('No encuentro esa factura.');
  const n = req.params.tipo === 'xml' ? f.archivo_xml : f.archivo_pdf;
  const p = path.join(DIR_FACT, String(f.id_proyecto).replace(/[^\w.-]/g, '_'), n || '');
  if (!n || !fs.existsSync(p)) return res.status(404).send('El archivo no está en el servidor.');
  res.download(p, n);
});
`;

/* ───────────── HTML ───────────── */
const CSS = String.raw`
  /* ${MARCA} */
  .admGrid{display:flex;flex-wrap:wrap;gap:14px;margin-bottom:14px}
  .admGrid > div{flex:1 1 220px}
  .admBox{border:1px dashed var(--linea);border-radius:12px;padding:14px 16px;background:var(--sup-2)}
  .admDatos{display:flex;flex-wrap:wrap;border:1px solid var(--linea);border-radius:12px;overflow:hidden;margin:12px 0}
  .admDatos > div{flex:1 1 150px;padding:10px 14px;border-top:1px solid var(--linea)}
  .admDatos small{display:block;color:var(--texto-3);font-size:11px}
  .admAviso{border-radius:10px;padding:9px 14px;font-size:13px;margin-top:8px}
  .admAviso.ok{background:rgba(22,163,74,.12);color:var(--verde)}
  .admAviso.mal{background:rgba(220,38,38,.12);color:var(--rojo)}
  .admAviso.ojo{background:rgba(217,119,6,.13);color:var(--ambar)}
`;
const JS = String.raw`
/* ═══ ${MARCA} ═══ */
var ADM = null, ADM_F = {xml:null, pdf:null, lectura:null};
function admB64(file, cb){ var r = new FileReader(); r.onload = function(){ cb(String(r.result).split(',')[1] || ''); }; r.readAsDataURL(file); }
function cargarAdmin(){
  $('secAdministrativo').innerHTML = '<div class="sinDatos">Cargando…</div>';
  google.script.run.withSuccessHandler(function(d){ ADM = d; pintaAdmin(); })
    .withFailureHandler(function(e){ $('secAdministrativo').innerHTML = '<div class="sinDatos">' + esc(e && e.message || e) + '</div>'; })
    .adminProyecto(TOKEN, PROY.id);
}
function admFmt(n){ return pesosC.format(n || 0); }
function pintaAdmin(){
  var cots = ADM.cotizaciones, h = '';
  if (!cots.length) { $('secAdministrativo').innerHTML = '<div class="sinDatos"><span class="ic">🧾</span>Este proyecto no tiene cotizaciones autorizadas.</div>'; return; }
  cots.forEach(function(c){
    h += '<div class="tarjeta" style="padding:18px"><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between">' +
      '<h3 class="tituloTarj" style="padding:0">Anticipo de ' + esc(c.id) + '</h3>' +
      (c.pendiente ? '<span class="pill ojo">Factura de anticipo pendiente</span>' : '<span class="pill ok">Anticipo facturado</span>') + '</div>' +
      '<div class="admGrid" style="margin-top:12px">' +
      '<div><div class="meta">Total con IVA</div><b>' + admFmt(c.total) + '</b></div>' +
      '<div><div class="meta">Anticipo esperado (70%)</div><b>' + admFmt(c.anticipo) + '</b></div>' +
      '<div><div class="meta">Facturado de anticipo</div><b>' + admFmt(c.facturado) + '</b></div></div>';
    if (c.pendiente) h += '<button class="btn pri" onclick="admAbre(\'' + esc(c.id) + '\')">Registrar factura de anticipo</button>';
    h += '</div>';
  });
  h += '<div class="tarjeta"><h3 class="tituloTarj">Documentos fiscales</h3>';
  if (!ADM.documentos.length) h += '<div class="sinDatos" style="padding:20px">Aún no hay facturas guardadas.</div>';
  else {
    h += '<div class="scrollx"><table><thead><tr><th>Tipo</th><th>Cotización</th><th>Folio</th><th class="ocultaChico">UUID</th><th>Fecha</th><th class="num">Total</th><th>Archivos</th>' + (ADM.puedeQuitar ? '<th></th>' : '') + '</tr></thead><tbody>';
    ADM.documentos.forEach(function(x){
      h += '<tr><td>' + esc(x.tipo) + '</td><td><span class="folio">' + esc(x.id_cotizacion) + '</span></td><td>' + esc((x.serie || '') + (x.serie && x.folio ? '-' : '') + (x.folio || '')) + '</td>' +
        '<td class="ocultaChico" style="font-family:monospace;font-size:11px">' + esc(x.uuid) + '</td><td>' + esc(dia(x.fecha)) + '</td><td class="num">' + admFmt(x.total) + '</td>' +
        '<td><button class="btn sec" onclick="admBaja(' + x.id + ',\'pdf\')">PDF</button> <button class="btn sec" onclick="admBaja(' + x.id + ',\'xml\')">XML</button></td>' +
        (ADM.puedeQuitar ? '<td><button class="btn sec" onclick="admQuitar(' + x.id + ')">Quitar</button></td>' : '') + '</tr>';
    });
    h += '</tbody></table></div>';
  }
  h += '</div><div class="meta" style="margin-top:10px">Los archivos se guardan en el servidor. Solo un administrador puede quitar una factura y queda registrado.</div>' +
       '<div id="admForm"></div>';
  $('secAdministrativo').innerHTML = h;
}
function admBaja(id, tipo){ window.open('/descargar/factura/' + id + '/' + tipo + '?t=' + encodeURIComponent(TOKEN), '_blank'); }
function admQuitar(id){
  var m = prompt('¿Por qué quitas esta factura? (queda en el registro)'); if (m === null) return;
  google.script.run.withSuccessHandler(cargarAdmin).withFailureHandler(function(e){ alert(e && e.message || e); }).quitarFactura(TOKEN, id, m);
}
function admAbre(idCot){
  ADM_F = {xml:null, pdf:null, lectura:null, cot:idCot, xmlB64:'', pdfB64:''};
  var c = ADM.cotizaciones.filter(function(x){ return x.id === idCot; })[0];
  $('admForm').innerHTML = '<div class="tarjeta" style="padding:20px;margin-top:14px" id="admCaja"><h3 class="tituloTarj" style="padding:0">Registrar factura de anticipo · ' + esc(idCot) + '</h3>' +
    '<div class="meta">Anticipo esperado (70%): <b>' + admFmt(c.anticipo) + '</b></div>' +
    '<div class="admGrid" style="margin-top:12px"><div class="admBox"><b>XML (CFDI)</b><br><input type="file" id="admXml" accept=".xml,text/xml"></div>' +
    '<div class="admBox"><b>PDF</b><br><input type="file" id="admPdf" accept=".pdf,application/pdf"></div></div>' +
    '<div id="admLect"></div><div id="admBtns" style="display:flex;gap:10px;justify-content:flex-end;margin-top:12px"><button class="btn sec" onclick="$(\'admForm\').innerHTML=\'\'">Cancelar</button>' +
    '<button class="btn pri" id="admGuarda" onclick="admGuarda()" disabled>Guardar factura</button></div></div>';
  $('admXml').onchange = function(){ var f = this.files[0]; if (!f) return; admB64(f, function(b){ ADM_F.xmlB64 = b; ADM_F.xml = f.name; admLee(); }); };
  $('admPdf').onchange = function(){ var f = this.files[0]; if (!f) return; admB64(f, function(b){ ADM_F.pdfB64 = b; ADM_F.pdf = f.name; admListo(); }); };
  $('admCaja').scrollIntoView({behavior:'smooth', block:'center'});
}
function admLee(){
  $('admLect').innerHTML = '<div class="meta">Leyendo el XML…</div>';
  google.script.run.withSuccessHandler(function(x){
    ADM_F.lectura = x;
    var d = function(t, v){ return '<div><small>' + t + '</small><b>' + esc(v) + '</b></div>'; };
    var h = '<div class="admDatos">' + d('UUID', x.uuid) + d('Serie y folio', (x.serie || '') + (x.serie && x.folio ? '-' : '') + (x.folio || '—')) + d('Fecha', dia(x.fecha)) + d('RFC receptor', x.rfc) +
            d('Subtotal', admFmt(x.subtotal)) + d('IVA', admFmt(x.iva)) + d('Total', admFmt(x.total)) + '</div>';
    if (x.duplicada) h += '<div class="admAviso mal"><b>UUID repetido:</b> ' + esc(x.duplicada) + '. No se puede guardar otra vez.</div>';
    else h += '<div class="admAviso ok"><b>UUID nuevo:</b> no existe otra factura con este folio fiscal.</div>';
    if (x.avisos.length) h += '<div class="admAviso ojo">' + x.avisos.map(esc).join(' ') + '<br><label><input type="checkbox" id="admConf" onchange="admListo()"> Guardar de todos modos</label></div>';
    else h += '<div class="admAviso ok"><b>Total correcto:</b> coincide con el 70% de ' + esc(ADM_F.cot) + '.</div>';
    $('admLect').innerHTML = h; admListo();
  }).withFailureHandler(function(e){ ADM_F.lectura = null; $('admLect').innerHTML = '<div class="admAviso mal">' + esc(e && e.message || e) + '</div>'; admListo(); })
    .leerFacturaXml(TOKEN, {xmlB64: ADM_F.xmlB64, idCotizacion: ADM_F.cot});
}
function admListo(){
  var x = ADM_F.lectura, ok = !!(x && !x.duplicada && ADM_F.pdfB64 && (!x.avisos.length || ($('admConf') && $('admConf').checked)));
  if ($('admGuarda')) $('admGuarda').disabled = !ok;
}
function admGuarda(){
  $('admGuarda').disabled = true;
  google.script.run.withSuccessHandler(function(){ cargarAdmin(); })
    .withFailureHandler(function(e){ alert(e && e.message || e); admListo(); })
    .guardarFacturaAnticipo(TOKEN, {idProyecto: PROY.id, idCotizacion: ADM_F.cot, xmlB64: ADM_F.xmlB64, pdfB64: ADM_F.pdfB64, confirmaDiferencia: !!($('admConf') && $('admConf').checked)});
}
`;

const sv=leer('server.js');
if(sv&&!sv.s.includes(MARCA)){
  rep(sv,'/* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════',API+'/* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════','ancla de API');
  rep(sv,"app.get('/descargar/cotizacion/:archivo'",RUTA+"app.get('/descargar/cotizacion/:archivo'",'ancla de ruta');
  sintaxis(sv);cambios.push(sv);
}
const pr=leer('public/proyectos.html');
if(pr&&!pr.s.includes(MARCA)){
  rep(pr,`<button class="pestana" role="tab" data-tab="cotizaciones" aria-selected="false">Cotizaciones</button>`,
   `<button class="pestana" role="tab" data-tab="cotizaciones" aria-selected="false">Cotizaciones</button>\n      <button class="pestana" role="tab" data-tab="administrativo" id="tabAdm" aria-selected="false" style="display:none">Administrativo</button>`,'botón de pestaña');
  rep(pr,`<div class="seccion-exp" data-sec="cotizaciones" id="secCotizaciones"></div>`,
   `<div class="seccion-exp" data-sec="cotizaciones" id="secCotizaciones"></div>\n        <div class="seccion-exp" data-sec="administrativo" id="secAdministrativo"></div>`,'sección');
  rep(pr,`  else if (tab === 'cotizaciones') pintaCotizaciones();\n}`,`  else if (tab === 'cotizaciones') pintaCotizaciones();\n  else if (tab === 'administrativo') cargarAdmin();\n}`,'verTab');
  rep(pr,`      VE_PRECIOS = !!(u.accesos && u.accesos.cotizacion);\n`,`      VE_PRECIOS = !!(u.accesos && u.accesos.cotizacion);\n      if (u.accesos && (u.accesos.cobranza || u.accesos.personal)) $('tabAdm').style.display = ''; /* ${MARCA} */\n`,'permiso');
  rep(pr,`  .seccion-exp{display:none}`,CSS+`  .seccion-exp{display:none}`,'css');
  rep(pr,`/* ── Enlazar pestañas ── */`,JS+`\n/* ── Enlazar pestañas ── */`,'js');
  sintaxis(pr);cambios.push(pr);
}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(!cambios.length){console.log('Ya estaba aplicado.');process.exit(0);}
if(SIM){console.log('SIMULACIÓN OK. Se modificarían: '+cambios.map(x=>path.basename(x.f)).join(', ')+'. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
cambios.forEach(x=>{fs.copyFileSync(x.f,x.f+'.backup-admfact-'+sello);fs.writeFileSync(x.f,x.s);});
console.log('APLICADO en '+cambios.map(x=>path.basename(x.f)).join(', ')+'. Respaldos: *.backup-admfact-'+sello+'\nReinicia con: pm2 restart orange   y luego Ctrl+F5.');
