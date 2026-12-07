/* aplicar-cotizacion-notas.js — Las NOTAS de la cotización ahora salen en el Excel/PDF.
 *  Causa: el servidor leía las notas de la cotización pero no se las pasaba al generador del Excel, así que la sección "NOTAS" nunca se imprimía.
 *  Ahora cada renglón que escribas en "Notas" sale bajo el título NOTAS, al final de la cotización (igual que ya estaba previsto en el generador).
 * node aplicar-cotizacion-notas.js [--simular] [carpeta]    luego: pm2 restart orange   (los archivos ya generados no cambian: vuelve a generar la cotización)
 * Toca server.js (respaldo server.js.backup-notas-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='cotizacion-notas-v1',err=[];
const f=path.join(base,'server.js');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes(MARCA)){console.log('Ya estaba aplicado.');process.exit(0);}
const v="condiciones: cond, notasProyecto: cond.notasProyecto, bloques: c.bloques";
const c=s.split(v).length-1;
if(c!==1)err.push('"datos del Excel" aparece '+c+' veces (debe ser 1)');
else s=s.replace(v,()=>"condiciones: cond, notasProyecto: cond.notasProyecto, notas: c.notas || '' /* "+MARCA+" */, bloques: c.bloques");
if(!err.length){try{new vm.Script(s);}catch(e){err.push('server.js: '+e.message);}}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(SIM){console.log('SIMULACIÓN OK. Se modificaría server.js. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-notas-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO en server.js. Respaldo: server.js.backup-notas-'+sello+'\nReinicia con: pm2 restart orange');
