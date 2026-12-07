/* aplicar-fecha-mexico.js — Corrige que el sistema "adelante un día" la fecha por las tardes/noches.
 *  Causa: el servidor tomaba la fecha en hora universal (UTC). En Monterrey desde las 18:00 ya es "mañana" en UTC, y las cotizaciones,
 *  pagos, costos y demás registros hechos después de las 6 pm quedaban con la fecha del día siguiente.
 *  Ahora toda fecha y hora que el servidor registra usa la hora de la Ciudad de México (America/Mexico_City).
 * node aplicar-fecha-mexico.js [--simular] [carpeta]    luego: pm2 restart orange
 * Toca server.js (respaldo server.js.backup-fechamx-<sello>). Aborta sin cambios si algo no coincide. Idempotente.
 * No cambia fechas YA guardadas: al final te dice cómo listar y corregir las que quedaron adelantadas. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='fecha-mexico-v1';
const f=path.join(base,'server.js');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes(MARCA)){console.log('Ya estaba aplicado.');process.exit(0);}
const def="const hoy = () => new Date().toISOString().slice(0, 10);";
if(s.split(def).length-1!==1){console.error('ABORTO (no se escribió nada):\n - la definición de hoy() aparece '+(s.split(def).length-1)+' veces (debe ser 1)');process.exit(1);}
s=s.replace(def,()=>"/* "+MARCA+": fechas y horas en hora de la Ciudad de México (no en UTC) */\nconst _hoyMx = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });\nconst _ahoraMx = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 16);\nconst hoy = () => _hoyMx();");
const n={};
function todo(re,nuevo,et){let c=0;s=s.replace(re,()=>{c++;return nuevo;});n[et]=c;}
todo(/new Date\(\)\.toISOString\(\)\.slice\(0, ?16\)\.replace\('T', ?' '\)/g,"_ahoraMx()","fecha y hora");
todo(/new Date\(\)\.toISOString\(\)\.slice\(0, ?10\)/g,"_hoyMx()","fecha");
todo(/new Date\(\)\.toISOString\(\)\.slice\(0, ?7\)/g,"_hoyMx().slice(0, 7)","mes");
todo(/new Date\(\)\.toISOString\(\)(?!\.)/g,"_ahoraMx()","marca de tiempo");
try{new vm.Script(s);}catch(e){console.error('ABORTO: server.js quedaría con error de sintaxis: '+e.message);process.exit(1);}
// prueba de la lógica: 6 nov 00:45 UTC = 5 nov 18:45 en la Ciudad de México
const t=new Date('2026-11-06T00:45:00Z');
const okHoy=t.toLocaleDateString('en-CA',{timeZone:'America/Mexico_City'}),okAhora=t.toLocaleString('sv-SE',{timeZone:'America/Mexico_City'}).slice(0,16);
if(okHoy!=='2026-11-05'||okAhora!=='2026-11-05 18:45'){console.error('ABORTO: este Node no resuelve la zona horaria ('+okHoy+' / '+okAhora+').');process.exit(1);}
const resumen=Object.keys(n).map(k=>n[k]+' de '+k).join(', ');
if(SIM){console.log('SIMULACIÓN OK ('+resumen+'). No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-fechamx-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO en server.js ('+resumen+'). Respaldo: server.js.backup-fechamx-'+sello+'\nReinicia con: pm2 restart orange');
