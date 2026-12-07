/* aplicar-calendario-varios-tecnicos.js — Calendario: a una actividad (pendiente) se le pueden asignar VARIOS técnicos.
 * El campo "Técnico(s)" pasa de lista desplegable a casillas; se guardan como ids separados por coma (las actividades con un solo técnico siguen igual).
 * Vista del día / monitor muestran los nombres juntos ("Ana, Luis").
 * node aplicar-calendario-varios-tecnicos.js [--simular] [carpeta]    luego: pm2 restart orange   y Ctrl+F5
 * Toca server.js y public/calendario.html (respaldos *.backup-caltec-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='calendario-varios-tecnicos-v1',err=[],cambios=[];
function leer(rel){const f=path.join(base,rel);if(!fs.existsSync(f)){err.push('FALTA '+f);return null;}return{f,rel,s:fs.readFileSync(f,'utf8')};}
function rep(o,v,n,et){const c=o.s.split(v).length-1;if(c!==1){err.push(o.rel+': "'+et+'" aparece '+c+' veces (debe ser 1)');return;}o.s=o.s.replace(v,()=>n);}
function sintaxis(o){if(err.length)return;if(o.rel.endsWith('.js')){try{new vm.Script(o.s);}catch(e){err.push(o.rel+': '+e.message);}return;}const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(o.s))){i++;try{new vm.Script(m[1]);}catch(e){err.push(o.rel+' script #'+i+': '+e.message);}}}
const sv=leer('server.js');
if(sv&&!sv.s.includes(MARCA)){
  rep(sv,"tecnicoNombre: per[e.id_tecnico] || '',","tecnicoNombre: String(e.id_tecnico || '').split(',').map(x => per[x.trim()] || x.trim()).filter(Boolean).join(', '), /* "+MARCA+" */",'nombres de técnicos');
  sintaxis(sv);cambios.push(sv);
}
const ca=leer('public/calendario.html');
if(ca&&!ca.s.includes(MARCA)){
  rep(ca,".campoCal{margin-bottom:12px}",".campoCal{margin-bottom:12px}\n/* "+MARCA+" */\n.tecChecks{display:flex;flex-wrap:wrap;gap:6px;max-height:150px;overflow-y:auto}\n.campoCal .tecChk{display:inline-flex;align-items:center;gap:6px;margin:0;padding:6px 10px;border:1px solid var(--linea,#e3e6ea);border-radius:999px;font-size:13px;font-weight:600;cursor:pointer;text-transform:none;letter-spacing:0}\n.campoCal .tecChk input{width:auto;padding:0;margin:0;accent-color:var(--naranja,#F98419)}\n.campoCal .tecChk.on{border-color:var(--naranja,#F98419);background:rgba(249,132,25,.12)}",'css');
  rep(ca,'<select id="evTecnico" data-pred><option value="">— Sin asignar —</option></select>','<div id="evTecnico" class="tecChecks"></div>','campo técnico');
  rep(ca,"sel2.innerHTML+='<option value=\"'+p.id+'\">'+esc(p.nombre)+'</option>';","sel2.innerHTML+='<label class=\"tecChk\"><input type=\"checkbox\" value=\"'+p.id+'\" onchange=\"this.parentNode.classList.toggle(\\'on\\',this.checked)\"> '+esc(p.nombre)+'</label>';",'casillas');
  rep(ca,"$('evTecnico').value='';","setTecs('');",'nuevo');
  rep(ca,"$('evTecnico').value=p.idTecnico||'';","setTecs(p.idTecnico||'');",'editar');
  rep(ca,"idTecnico:$('evTecnico').value,","idTecnico:getTecs(),",'guardar');
  rep(ca,"function cerrarModal(){",String.raw`function setTecs(ids){
  var l=String(ids||'').split(',').map(function(x){return x.trim();});
  document.querySelectorAll('#evTecnico input').forEach(function(c){ c.checked=l.indexOf(c.value)>=0; c.parentNode.classList.toggle('on',c.checked); });
}
function getTecs(){
  return Array.prototype.map.call(document.querySelectorAll('#evTecnico input:checked'),function(c){return c.value;}).join(',');
}
function cerrarModal(){`,'funciones');
  sintaxis(ca);cambios.push(ca);
}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(!cambios.length){console.log('Ya estaba aplicado.');process.exit(0);}
if(SIM){console.log('SIMULACIÓN OK. Se modificarían: '+cambios.map(x=>path.basename(x.f)).join(', ')+'. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
cambios.forEach(x=>{fs.copyFileSync(x.f,x.f+'.backup-caltec-'+sello);fs.writeFileSync(x.f,x.s);});
console.log('APLICADO en '+cambios.map(x=>path.basename(x.f)).join(', ')+'. Respaldos: *.backup-caltec-'+sello+'\nReinicia con: pm2 restart orange   y luego Ctrl+F5.');
