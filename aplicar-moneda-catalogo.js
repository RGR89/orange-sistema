/* aplicar-moneda-catalogo.js — Corrige el aviso "el costo no se guarda al catálogo" en cotizaciones en dólares.
 *  Ahora "Guardar en catálogo" SÍ guarda: convierte costo y precio a pesos con el tipo de cambio estimado de la cotización (el catálogo está en pesos).
 *  Si falta el tipo de cambio, lo pide. Requiere haber aplicado antes aplicar-cotizacion-moneda.js.
 * node aplicar-moneda-catalogo.js [--simular] [carpeta]    luego: solo Ctrl+F5 (no hace falta reiniciar)
 * Toca public/cotizacion.html (respaldo *.backup-moncat-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='moneda-catalogo-v1',err=[];
const f=path.join(base,'public','cotizacion.html');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes(MARCA)){console.log('Ya estaba aplicado.');process.exit(0);}
function rep(v,n,et){const c=s.split(v).length-1;if(c!==1){err.push('"'+et+'" aparece '+c+' veces (debe ser 1)'+(et==='aviso'?' — ¿aplicaste antes aplicar-cotizacion-moneda.js?':''));return;}s=s.replace(v,()=>n);}
rep("  if (esUSD()) { alert('Esta cotización está en dólares y el catálogo está en pesos: el costo no se guarda al catálogo desde aquí.'); return; }",
"  /* "+MARCA+": el catálogo está en pesos; en dólares se convierte con el tipo de cambio estimado */\n  var _tcC = esUSD() ? (Number(COND.tipoCambio) || 0) : 1;\n  if (esUSD() && !(_tcC > 0)) { alert('Captura primero el tipo de cambio estimado: el catálogo está en pesos y el costo se convierte con él.'); return; }",'aviso');
rep("unidad:p.unidad, claveSat:p.claveSat, precioVenta:p.precio, costo:p.costo, esServicio:!!p.esServicio });","unidad:p.unidad, claveSat:p.claveSat, precioVenta:round(p.precio*_tcC), costo:round(p.costo*_tcC), esServicio:!!p.esServicio });",'push catálogo');
rep("costo: p.costo, precioVenta: p.precio, claveSat: p.claveSat || '',","costo: round(p.costo*_tcC), precioVenta: round(p.precio*_tcC), claveSat: p.claveSat || '',",'alta catálogo');
if(!err.length){const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(s))){i++;try{new vm.Script(m[1]);}catch(e){err.push('script #'+i+': '+e.message);}}}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(SIM){console.log('SIMULACIÓN OK. Se modificaría public/cotizacion.html. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-moncat-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO en cotizacion.html. Respaldo: cotizacion.html.backup-moncat-'+sello+'\nSolo falta Ctrl+F5 en el navegador.');
