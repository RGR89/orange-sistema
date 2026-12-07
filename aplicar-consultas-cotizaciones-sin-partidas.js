/* aplicar-consultas-cotizaciones-sin-partidas.js — quita las partidas de la ficha de Cotizaciones/Proyectos en Consultas
 * (queda: datos de la cotización, total, y el proyecto con todas sus COT, reportes y horas).
 * node aplicar-consultas-cotizaciones-sin-partidas.js [--simular] [carpeta]   luego: pm2 restart orange + Ctrl+F5 */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const f=path.join(base,'public/consultas.html');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes('consultas-sin-partidas-v1')){console.log('Ya estaba aplicado.');process.exit(0);}
if(!s.includes('consultas-cotizaciones-v1')){console.error('ABORTO: primero aplica aplicar-consultas-cotizaciones.js');process.exit(1);}
const i=s.indexOf("  h += '<div class=\"subtitulo\">Partidas</div>';");
const fin="  $('ficha').innerHTML = h;\n}\n\nfunction S(){";
const j=s.indexOf(fin);
if(i<0||j<0||j<i||s.split(fin).length!==2){console.error('ABORTO: no encontré el bloque de partidas (nada escrito).');process.exit(1);}
s=s.slice(0,i)+"  /* consultas-sin-partidas-v1 */\n"+s.slice(j);
const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,n=0;
while((m=re.exec(s))){n++;try{new vm.Script(m[1]);}catch(e){console.error('ABORTO: error de sintaxis en script #'+n+': '+e.message);process.exit(1);}}
if(SIM){console.log('SIMULACIÓN OK. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-sinpartidas-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO. Respaldo: consultas.html.backup-sinpartidas-'+sello+'\nAhora: pm2 restart orange (opcional, solo cambió HTML) y Ctrl+F5.');
