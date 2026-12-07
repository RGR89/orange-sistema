/* aplicar-calendario-cliente.js — Calendario: el CLIENTE aparece junto al título de cada actividad en Mes, Semana, Lista y en la vista monitor.
 * Solo HTML: luego Ctrl+F5.   node aplicar-calendario-cliente.js [--simular] [carpeta]   (respaldo *.backup-calcli-<sello>) */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const f=path.join(base,'public/calendario.html');if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes('calendario-cliente-v1')){console.log('Ya estaba aplicado.');process.exit(0);}
const R=[
["if(!MONITOR) return undefined;","if(!MONITOR){ var q=a.event.extendedProps||{}; /* calendario-cliente-v1 */\n        return { html:(a.timeText&&a.view.type.indexOf('list')<0?'<b>'+esc(a.timeText)+'</b> ':'')+esc(a.event.title)+(q.cliente?' <span class=\"evCli\">· '+esc(q.cliente)+'</span>':'') }; }"],
["+esc(a.event.title)+(t?' · <span class=\"tec\">'+esc(t)+'</span>':'')+'</div>' };","+esc(a.event.title)+(p.cliente?' <span class=\"evCli\">· '+esc(p.cliente)+'</span>':'')+(t?' · <span class=\"tec\">'+esc(t)+'</span>':'')+'</div>' };"],
[".evM .tec{opacity:.92;font-weight:600}",".evM .tec{opacity:.92;font-weight:600}\n.evCli{opacity:.85;font-weight:600}"]];
for(const [v,n] of R){if(s.split(v).length-1!==1){console.error('ABORTO (no se escribió nada): no encuentro un ancla en calendario.html.');process.exit(1);}s=s.replace(v,()=>n);}
const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m;while((m=re.exec(s))){try{new vm.Script(m[1]);}catch(e){console.error('ABORTO sintaxis: '+e.message);process.exit(1);}}
if(SIM){console.log('SIMULACIÓN OK. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);fs.copyFileSync(f,f+'.backup-calcli-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO. Ctrl+F5.');
