/* aplicar-cotizacion-clave-sat.js — Cotizador: la "Clave SAT" de cada partida guardada (material o servicio) ahora se puede
 * escribir/corregir directo en la partida (antes solo salía "SAT —" de lectura). Se guarda con la cotización y sale en el
 * Excel de Consultas. Solo toca public/cotizacion.html. node aplicar-cotizacion-clave-sat.js [--simular] [carpeta]  ->  Ctrl+F5 */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const f=path.join(base,'public/cotizacion.html');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes('clave-sat-editable-v1')){console.log('Ya estaba aplicado.');process.exit(0);}
const err=[];
function rep(v,n,et){const c=s.split(v).length-1;if(c!==1){err.push('"'+et+'" aparece '+c+' veces (debe ser 1)');return;}s=s.replace(v,()=>n);}
rep("' · SAT ' + esc(p.claveSat||'—')) +","' · ' + satInput(bi,pi,p)) +",'SAT de material');
rep("'<span class=\"pill info\">servicio</span> se ejecuta, no se compra'","'<span class=\"pill info\">servicio</span> se ejecuta, no se compra · ' + satInput(bi,pi,p)",'SAT de servicio');
rep("function setP(bi,pi,campo,val){",
`/* clave-sat-editable-v1 */
function satInput(bi,pi,p){
  return '<input class="txt" type="text" value="'+esc(p.claveSat||'')+'" placeholder="Clave SAT" title="Clave SAT (producto o servicio)" onchange="setP('+bi+','+pi+',\\'claveSat\\',this.value)" style="display:inline-block;width:110px;padding:2px 6px;font-size:11px;height:auto">';
}
function setP(bi,pi,campo,val){`,'setP');
if(!err.length){const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(s))){i++;try{new vm.Script(m[1]);}catch(e){err.push('script #'+i+': '+e.message);}}}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(SIM){console.log('SIMULACIÓN OK. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-clavesat-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO. Respaldo: cotizacion.html.backup-clavesat-'+sello+'\nSolo cambió HTML: Ctrl+F5 en el navegador.');
