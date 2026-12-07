/* aplicar-cotizacion-unidad-pieza.js — En el cotizador la unidad "PZA" pasa a "PIEZA" (y "SERV" a "SERVICIO") en TODOS los casos.
 *  Causa: las partidas nuevas nacían con "PZA"/"SERV" (texto viejo) y así se quedaban en la línea, aunque el producto en el catálogo ya es PIEZA.
 *  Ahora: partida nueva = PIEZA/SERVICIO; al darla de alta en el catálogo y al abrir o agregar cualquier partida, la unidad se normaliza a la oficial de la lista.
 *  No toca la base de datos ni las cotizaciones ya guardadas (se actualizan solo si las abres y las guardas).
 * node aplicar-cotizacion-unidad-pieza.js [--simular] [carpeta]    luego: solo Ctrl+F5 (no hace falta reiniciar)
 * Toca public/cotizacion.html (respaldo *.backup-unipza-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='unidad-pieza-v1',MARCA2='unidad-pieza-v2',err=[];
const f=path.join(base,'public','cotizacion.html');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes(MARCA2)){console.log('Ya estaba aplicado.');process.exit(0);}
const yaV1=s.includes(MARCA);   /* si ya se aplicó la primera versión, solo se agrega la normalización al pintar */
function rep(v,n,et,opc){const c=s.split(v).length-1;if(c!==1){if(opc&&c===0)return;err.push('"'+et+'" aparece '+c+' veces (debe ser 1)');return;}s=s.replace(v,()=>n);}
if(!yaV1){
rep("var UNIDADES=[]; /* unidades-homogeneas-v1 */","var UNIDADES=[]; /* unidades-homogeneas-v1 */\n/* "+MARCA+": nombre oficial de la unidad (PZA→PIEZA, SERV→SERVICIO…) */\nfunction normUni(u){ var k=String(u||'').trim().replace(/\\.$/,'').toUpperCase(); var A={PZA:'PIEZA',PZ:'PIEZA',PZAS:'PIEZA',PIEZAS:'PIEZA',SERV:'SERVICIO',SERVICIOS:'SERVICIO',MTS:'METRO LINEAL',MT:'METRO LINEAL',M:'METRO LINEAL',METRO:'METRO LINEAL',METROS:'METRO LINEAL',LOTES:'LOTE',BOBINAS:'BOBINA',CAJAS:'CAJA',JUEGOS:'JUEGO',ROLLOS:'ROLLO',BOLSAS:'BOLSA'}; return A[k]||k; }",'normUni');
rep("unidad:(t==='servicio'?'SERV':'PZA'),","unidad:(t==='servicio'?'SERVICIO':'PIEZA'),",'partida nueva');
rep("if (t==='servicio' && (!p.unidad || p.unidad==='PZA')) p.unidad = 'SERV';","if (t==='servicio' && (!p.unidad || normUni(p.unidad)==='PIEZA')) p.unidad = 'SERVICIO';",'tipo servicio');
rep("if (t==='material' && p.unidad==='SERV') p.unidad = 'PZA';","if (t==='material' && normUni(p.unidad)==='SERVICIO') p.unidad = 'PIEZA';",'tipo material');
rep("if (!p.unidad) { alert('Elige la unidad.'); return; }","if (!p.unidad) { alert('Elige la unidad.'); return; }\n  p.unidad = normUni(p.unidad);",'alta catálogo unidad');
rep("unidad: p.unidad || 'PZA',","unidad: normUni(p.unidad) || 'PIEZA',",'alta catálogo envío');
rep("unidad:p.unidad||'PZA', claveSat:p.claveSat||''","unidad:normUni(p.unidad)||'PIEZA', claveSat:p.claveSat||''",'abrir cotización');
rep("unidad:p.unidad, claveSat:p.claveSat, cantidad:1, precio:","unidad:normUni(p.unidad), claveSat:p.claveSat, cantidad:1, precio:",'agregar del catálogo');
rep("unidad:p.unidad, cantidad:p.cantidad, precio:p.precio, costo:p.costo, claveSat:p.claveSat };","unidad:normUni(p.unidad), cantidad:p.cantidad, precio:p.precio, costo:p.costo, claveSat:p.claveSat };",'guardar');
rep("+ esc(p.unidad) + ' · ' + satInput(bi,pi,p))","+ esc(normUni(p.unidad)) + ' · ' + satInput(bi,pi,p))",'texto de la línea',true);
}
/* v2: todo lo que se pinta (cotización abierta, borrador recuperado, partida agregada) usa el nombre oficial de la unidad */
rep("function render(){","function render(){\n  /* "+MARCA2+" */\n  bloques.forEach(function(b){ (b.partidas||[]).forEach(function(p){ if (p.unidad) p.unidad = normUni(p.unidad); }); });",'render');
if(!err.length){const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(s))){i++;try{new vm.Script(m[1]);}catch(e){err.push('script #'+i+': '+e.message);}}}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(SIM){console.log('SIMULACIÓN OK. Se modificaría public/cotizacion.html. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-unipza-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO en cotizacion.html. Respaldo: cotizacion.html.backup-unipza-'+sello+'\nSolo falta Ctrl+F5 en el navegador.');
