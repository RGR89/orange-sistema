/* aplicar-administrativo-diseno-c.js — La pestaña Administrativo queda como la opción C del diseño:
 * izquierda "Registrar factura de anticipo" (XML/PDF, datos leídos, validaciones, Guardar); derecha anticipo esperado, facturas guardadas y quién ve esto.
 * Requiere aplicar-administrativo-facturas.js. Solo HTML: luego Ctrl+F5.
 * node aplicar-administrativo-diseno-c.js [--simular] [carpeta]   (respaldo *.backup-admc-<sello>) */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const f=path.join(base,'public/proyectos.html');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes('administrativo-diseno-c-v1')){console.log('Ya estaba aplicado.');process.exit(0);}
const J0='\n/* ═══ administrativo-facturas-v1 ═══ */',J1='\n/* ── Enlazar pestañas ── */';
const i=s.indexOf(J0),j=s.indexOf(J1);
if(i<0||j<i){console.error('ABORTO: no encuentro el bloque de administrativo-facturas-v1 (aplica primero aplicar-administrativo-facturas.js).');process.exit(1);}
const JS=String.raw`
/* ═══ administrativo-facturas-v1 · administrativo-diseno-c-v1 ═══ */
var ADM = null, ADM_F = {cot:'', xmlB64:'', pdfB64:'', lectura:null};
function admB64(file, cb){ var r = new FileReader(); r.onload = function(){ cb(String(r.result).split(',')[1] || ''); }; r.readAsDataURL(file); }
function admFmt(n){ return pesosC.format(n || 0); }
function cargarAdmin(){
  $('secAdministrativo').innerHTML = '<div class="sinDatos">Cargando…</div>';
  google.script.run.withSuccessHandler(function(d){ ADM = d; pintaAdmin(); })
    .withFailureHandler(function(e){ $('secAdministrativo').innerHTML = '<div class="sinDatos">' + esc(e && e.message || e) + '</div>'; })
    .adminProyecto(TOKEN, PROY.id);
}
function admSel(){ var c = ADM.cotizaciones; return c.filter(function(x){ return x.id === ADM_F.cot; })[0] || c.filter(function(x){ return x.pendiente; })[0] || c[0]; }
function pintaAdmin(){
  var cots = ADM.cotizaciones;
  if (!cots.length) { $('secAdministrativo').innerHTML = '<div class="sinDatos"><span class="ic">🧾</span>Este proyecto no tiene cotizaciones autorizadas.</div>'; return; }
  var c = admSel(); ADM_F = {cot: c.id, xmlB64:'', pdfB64:'', lectura:null};
  var h = '<div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start">';
  /* Izquierda: registrar */
  h += '<div class="tarjeta" style="flex:3 1 560px;padding:22px 24px;margin:0">';
  h += '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;align-items:center"><h3 class="tituloTarj" style="padding:0">Registrar factura de anticipo</h3>' +
       (c.pendiente ? '<span class="pill ojo">Pendiente</span>' : '<span class="pill ok">Anticipo facturado</span>') + '</div>';
  if (cots.length > 1) {
    h += '<div style="margin-top:10px"><label class="meta">Cotización </label><select id="admCot" onchange="ADM_F.cot=this.value;pintaAdmin()">' +
      cots.map(function(x){ return '<option value="' + esc(x.id) + '"' + (x.id === c.id ? ' selected' : '') + '>' + esc(x.id) + (x.pendiente ? ' · pendiente' : ' · facturado') + '</option>'; }).join('') + '</select></div>';
  } else h += '<div class="meta" style="margin-top:6px">' + esc(c.id) + ' · ' + esc(c.descripcion || '') + '</div>';
  if (!c.pendiente) {
    h += '<div class="admAviso ok" style="margin-top:14px"><b>Esta cotización ya tiene su factura de anticipo</b> (' + admFmt(c.facturado) + '). Puedes consultarla a la derecha.</div>';
  } else {
    h += '<div class="admGrid" style="margin-top:14px">' +
      '<div class="admBox" id="admBoxX"><div class="meta"><b>XML (CFDI)</b></div><div id="admNomX" style="font-size:13px;margin:4px 0">Falta el XML</div><input type="file" id="admXml" accept=".xml,text/xml"></div>' +
      '<div class="admBox" id="admBoxP"><div class="meta"><b>PDF</b></div><div id="admNomP" style="font-size:13px;margin:4px 0">Falta el PDF</div><input type="file" id="admPdf" accept=".pdf,application/pdf"></div></div>' +
      '<div id="admLect"><div class="admDatos"><div style="flex:1 1 100%;border-top:none"><small>DATOS LEÍDOS DEL XML</small><span class="meta">Elige el XML y aquí aparecen UUID, folio, fecha, RFC, subtotal, IVA y total.</span></div></div></div>' +
      '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px"><button class="btn sec" onclick="pintaAdmin()">Cancelar</button>' +
      '<button class="btn pri" id="admGuarda" onclick="admGuarda()" disabled>Guardar factura</button></div>';
  }
  h += '</div>';
  /* Derecha */
  h += '<div style="flex:1 1 280px;display:flex;flex-direction:column;gap:14px">';
  h += '<div class="tarjeta" style="padding:18px 20px;margin:0"><div class="meta">ANTICIPO ESPERADO · 70%</div><div style="font-size:24px;font-weight:700;margin-top:6px">' + admFmt(c.anticipo) + '</div><div class="meta">de ' + admFmt(c.total) + ' con IVA</div></div>';
  h += '<div class="tarjeta" style="padding:18px 20px;margin:0"><div style="font-weight:700;margin-bottom:8px">Ya guardadas</div>';
  if (!ADM.documentos.length) h += '<div class="meta">Aún no hay facturas guardadas para este proyecto.</div>';
  ADM.documentos.forEach(function(x){
    h += '<div style="border-top:1px solid var(--linea);padding:10px 0;font-size:13px"><b>' + esc((x.serie || '') + (x.serie && x.folio ? '-' : '') + (x.folio || 'Factura')) + '</b> · ' + esc(x.id_cotizacion) +
      '<div class="meta">' + esc(dia(x.fecha)) + ' · ' + admFmt(x.total) + '</div><div class="meta" style="font-family:monospace;font-size:10.5px;word-break:break-all">' + esc(x.uuid) + '</div>' +
      '<div style="margin-top:6px;display:flex;gap:6px"><button class="btn sec" onclick="admBaja(' + x.id + ',\'pdf\')">PDF</button><button class="btn sec" onclick="admBaja(' + x.id + ',\'xml\')">XML</button>' +
      (ADM.puedeQuitar ? '<button class="btn sec" onclick="admQuitar(' + x.id + ')">Quitar</button>' : '') + '</div></div>';
  });
  h += '</div><div class="tarjeta" style="padding:18px 20px;margin:0"><div style="font-weight:700;margin-bottom:8px">Quién ve esto</div><div class="meta" style="line-height:1.5">Administración y Cobranza suben y consultan. Solo el administrador puede quitar una factura, y queda registrado. Los archivos se guardan en el servidor.</div></div>';
  h += '</div></div>';
  $('secAdministrativo').innerHTML = h;
  if ($('admXml')) {
    $('admXml').onchange = function(){ var f = this.files[0]; if (!f) return; admB64(f, function(b){ ADM_F.xmlB64 = b; $('admNomX').textContent = f.name; admLee(); }); };
    $('admPdf').onchange = function(){ var f = this.files[0]; if (!f) return; admB64(f, function(b){ ADM_F.pdfB64 = b; $('admNomP').textContent = f.name; admListo(); }); };
  }
}
function admBaja(id, tipo){ window.open('/descargar/factura/' + id + '/' + tipo + '?t=' + encodeURIComponent(TOKEN), '_blank'); }
function admQuitar(id){
  var m = prompt('¿Por qué quitas esta factura? (queda en el registro)'); if (m === null) return;
  google.script.run.withSuccessHandler(cargarAdmin).withFailureHandler(function(e){ alert(e && e.message || e); }).quitarFactura(TOKEN, id, m);
}
function admLee(){
  $('admLect').innerHTML = '<div class="meta">Leyendo el XML…</div>';
  google.script.run.withSuccessHandler(function(x){
    ADM_F.lectura = x;
    var d = function(t, v){ return '<div><small>' + t + '</small><b>' + esc(v) + '</b></div>'; };
    var h = '<div class="admDatos"><div style="flex:1 1 100%;border-top:none;background:var(--sup-2)"><small>DATOS LEÍDOS DEL XML</small></div>' + d('UUID', x.uuid) + d('Serie y folio', (x.serie || '') + (x.serie && x.folio ? '-' : '') + (x.folio || '—')) + d('Fecha', dia(x.fecha)) + d('RFC receptor', x.rfc) +
            d('Subtotal', admFmt(x.subtotal)) + d('IVA', admFmt(x.iva)) + d('Total', admFmt(x.total)) + '</div>';
    h += x.duplicada ? '<div class="admAviso mal"><b>UUID repetido:</b> ' + esc(x.duplicada) + '. No se puede guardar otra vez.</div>'
                     : '<div class="admAviso ok"><b>UUID nuevo:</b> no existe otra factura con este folio fiscal.</div>';
    h += x.avisos.length ? '<div class="admAviso ojo">' + x.avisos.map(esc).join(' ') + '<br><label><input type="checkbox" id="admConf" onchange="admListo()"> Guardar de todos modos</label></div>'
                         : '<div class="admAviso ok"><b>Total correcto:</b> coincide con el 70% de ' + esc(ADM_F.cot) + '.</div>';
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
s=s.slice(0,i)+JS+s.slice(j);
const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,n=0;
while((m=re.exec(s))){n++;try{new vm.Script(m[1]);}catch(e){console.error('ABORTO (sintaxis script #'+n+'): '+e.message);process.exit(1);}}
if(SIM){console.log('SIMULACIÓN OK. Se modificaría proyectos.html. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-admc-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO. Respaldo: proyectos.html.backup-admc-'+sello+'\nSolo cambió HTML: Ctrl+F5.');
