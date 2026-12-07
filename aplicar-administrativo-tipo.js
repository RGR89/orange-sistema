/* aplicar-administrativo-tipo.js — Al registrar la factura se elige el TIPO: "Anticipo (70%)", "Pago total (100%)" u "Otro porcentaje" (con campo).
 * El esperado y el aviso de diferencia se calculan con ese porcentaje; la factura queda guardada con su tipo.
 * Requiere aplicar-administrativo-facturas.js y aplicar-administrativo-diseno-c.js.
 * node aplicar-administrativo-tipo.js [--simular] [carpeta]    luego: pm2 restart orange   y Ctrl+F5
 * Toca server.js y public/proyectos.html (respaldos *.backup-admtipo-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='administrativo-tipo-v1',err=[],cambios=[];
function leer(rel){const f=path.join(base,rel);if(!fs.existsSync(f)){err.push('FALTA '+f);return null;}return{f,rel,s:fs.readFileSync(f,'utf8')};}
function rep(o,v,n,et){const c=o.s.split(v).length-1;if(c!==1){err.push(o.rel+': "'+et+'" aparece '+c+' veces (debe ser 1)');return;}o.s=o.s.replace(v,()=>n);}
function sintaxis(o){if(err.length)return;if(o.rel.endsWith('.js')){try{new vm.Script(o.s);}catch(e){err.push(o.rel+': '+e.message);}return;}const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(o.s))){i++;try{new vm.Script(m[1]);}catch(e){err.push(o.rel+' script #'+i+': '+e.message);}}}

const sv=leer('server.js');
if(sv&&!sv.s.includes(MARCA)){
  rep(sv,"function _anticipoDe(idCot) {","/* "+MARCA+" */\nfunction _pctDe(d) {\n  if (d && d.tipo === 'total') return 100;\n  if (d && d.tipo === 'otro') { const p = parseFloat(d.pct); if (!(p > 0 && p <= 100)) throw new Error('El porcentaje debe ser mayor que 0 y hasta 100.'); return Math.round(p * 100) / 100; }\n  return 70;\n}\nfunction _tipoDoc(pct) { return pct === 70 ? 'Factura de anticipo' : pct === 100 ? 'Factura de pago total' : 'Factura parcial (' + pct + '%)'; }\nfunction _anticipoDe(idCot, pct) {",'_anticipoDe');
  rep(sv,"return { cot: c, anticipo: Math.round((c.total || 0) * 0.7 * 100) / 100 };","return { cot: c, anticipo: Math.round((c.total || 0) * (pct || 70) ) / 100 };",'cálculo');
  rep(sv,"const { cot, anticipo } = _anticipoDe(d.idCotizacion);","const pct = _pctDe(d);\n  const { cot, anticipo } = _anticipoDe(d.idCotizacion, pct);",'checa');
  rep(sv,"no coincide con el 70% de ' + cot.id","no coincide con el ' + pct + '% de ' + cot.id",'aviso');
  rep(sv,"return { x, cot, anticipo, avisos, dup };","return { x, cot, anticipo, pct, avisos, dup };",'retorno');
  rep(sv,"anticipo: r.anticipo, avisos: r.avisos,","anticipo: r.anticipo, pct: r.pct, avisos: r.avisos,",'lectura');
  rep(sv,"x.id_cotizacion === c.id && x.tipo === 'Factura de anticipo'","x.id_cotizacion === c.id",'pendiente');
  rep(sv,"[d.idProyecto, r.cot.id, 'anticipo', r.x.uuid]","[d.idProyecto, r.cot.id, r.pct === 70 ? 'anticipo' : r.pct === 100 ? 'total' : 'parcial', r.x.uuid]",'nombre de archivo');
  rep(sv,".run('Factura de anticipo', d.idProyecto",".run(_tipoDoc(r.pct), d.idProyecto",'tipo guardado');
  sintaxis(sv);cambios.push(sv);
}
const pr=leer('public/proyectos.html');
if(pr&&!pr.s.includes(MARCA)){
  rep(pr,"  .admGrid{display:flex;","  /* "+MARCA+" */\n  .admCtl{font-family:inherit;font-size:13px;padding:8px 10px;border:1px solid var(--linea);border-radius:8px;background:var(--sup-2);color:var(--texto)}\n  .admGrid{display:flex;",'css');
  rep(pr,"var ADM = null, ADM_F = {cot:'', xmlB64:'', pdfB64:'', lectura:null};","var ADM = null, ADM_F = {cot:'', xmlB64:'', pdfB64:'', lectura:null, tipo:'anticipo', pct:70}; /* "+MARCA+" */",'estado');
  rep(pr,"ADM_F = {cot: c.id, xmlB64:'', pdfB64:'', lectura:null};","ADM_F = {cot: c.id, xmlB64:'', pdfB64:'', lectura:null, tipo:'anticipo', pct:70};",'reinicio');
  rep(pr,"h += '<div class=\"admGrid\" style=\"margin-top:14px\">' +","h += admTipoHtml() + '<div class=\"admGrid\" style=\"margin-top:14px\">' +",'selector');
  rep(pr,"<div class=\"meta\">ANTICIPO ESPERADO · 70%</div><div style=\"font-size:24px;font-weight:700;margin-top:6px\">' + admFmt(c.anticipo)","<div class=\"meta\" id=\"admEspEt\">ESPERADO · 70%</div><div id=\"admEsp\" style=\"font-size:24px;font-weight:700;margin-top:6px\">' + admFmt(c.anticipo)",'esperado');
  rep(pr,"+ '</b> · ' + esc(x.id_cotizacion) +","+ '</b> · ' + esc(x.id_cotizacion) + ' · ' + esc(x.tipo) +",'tipo en lista');
  rep(pr,"coincide con el 70% de ' + esc(ADM_F.cot)","coincide con el ' + x.pct + '% de ' + esc(ADM_F.cot)",'mensaje ok');
  rep(pr,".leerFacturaXml(TOKEN, {xmlB64: ADM_F.xmlB64, idCotizacion: ADM_F.cot});",".leerFacturaXml(TOKEN, {xmlB64: ADM_F.xmlB64, idCotizacion: ADM_F.cot, tipo: ADM_F.tipo, pct: ADM_F.pct});",'lectura');
  rep(pr,"pdfB64: ADM_F.pdfB64, confirmaDiferencia:","pdfB64: ADM_F.pdfB64, tipo: ADM_F.tipo, pct: ADM_F.pct, confirmaDiferencia:",'guardado');
  rep(pr,"function admBaja(id, tipo){",String.raw`function admTipoHtml(){
  return '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:14px"><label class="meta" for="admTipo"><b>Tipo de factura</b></label>' +
    '<select id="admTipo" class="admCtl" onchange="admTipo()"><option value="anticipo">Anticipo (70%)</option><option value="total">Pago total (100%)</option><option value="otro">Otro porcentaje</option></select>' +
    '<span id="admPctWrap" style="display:none"><input id="admPct" class="admCtl" type="number" min="1" max="100" step="0.01" value="50" style="width:90px" oninput="admTipo()"> %</span></div>';
}
function admTipo(){
  var t = $('admTipo').value; ADM_F.tipo = t;
  $('admPctWrap').style.display = t === 'otro' ? '' : 'none';
  var p = t === 'total' ? 100 : t === 'otro' ? (parseFloat($('admPct').value) || 0) : 70; ADM_F.pct = p;
  var c = admSel();
  $('admEspEt').textContent = (t === 'anticipo' ? 'ANTICIPO ESPERADO' : 'ESPERADO') + ' · ' + p + '%';
  $('admEsp').textContent = admFmt((c.total || 0) * p / 100);
  if (ADM_F.xmlB64 && p > 0) admLee();
}
function admBaja(id, tipo){`,'funciones');
  rep(pr,"Registrar factura de anticipo</h3>'","Registrar factura</h3>'",'título');
  rep(pr,"'<span class=\"pill ok\">Anticipo facturado</span>'","'<span class=\"pill ok\">Factura registrada</span>'",'pill');
  sintaxis(pr);cambios.push(pr);
}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(!cambios.length){console.log('Ya estaba aplicado.');process.exit(0);}
if(SIM){console.log('SIMULACIÓN OK. Se modificarían: '+cambios.map(x=>path.basename(x.f)).join(', ')+'. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
cambios.forEach(x=>{fs.copyFileSync(x.f,x.f+'.backup-admtipo-'+sello);fs.writeFileSync(x.f,x.s);});
console.log('APLICADO en '+cambios.map(x=>path.basename(x.f)).join(', ')+'. Respaldos: *.backup-admtipo-'+sello+'\nReinicia con: pm2 restart orange   y luego Ctrl+F5.');
