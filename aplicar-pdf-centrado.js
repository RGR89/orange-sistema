/* aplicar-pdf-centrado.js — El PDF (y la impresión) de la cotización sale CENTRADO en las dos hojas.
 *  Antes: márgenes izquierdo y derecho distintos (0.24" y 0.12") y la columna "#" muy ancha dejaba la hoja 1 cargada a la derecha.
 *  Ahora: márgenes iguales, contenido centrado en la hoja y columna "#" más angosta (el logo y el título no se tocan).
 *  Medido sobre tu PDF COT-17499: hoja 1 izq/der 62/21 px → 37/29 px; hoja 2 izq/der 23/19 px → 27/27 px (a 100 ppp).
 * node aplicar-pdf-centrado.js [--simular] [carpeta]    No hace falta reiniciar: el siguiente PDF que exportes ya sale centrado.
 * Toca generar-cotizacion.py (respaldo *.backup-centrado-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),cp=require('child_process');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='pdf-centrado-v1';
const f=path.join(base,'generar-cotizacion.py');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes(MARCA)){console.log('Ya estaba aplicado.');process.exit(0);}
const v="    ws.page_margins.bottom = 0.62";
const c=s.split(v).length-1;
if(c!==1){console.error('ABORTO (no se escribió nada):\n - "márgenes" aparece '+c+' veces (debe ser 1)');process.exit(1);}
s=s.replace(v,()=>"    # "+MARCA+": márgenes izquierdo/derecho iguales, contenido centrado y columna # más angosta\n    ws.column_dimensions['A'].width = 12.0\n    ws.page_margins.left = 0.2362\n    ws.page_margins.right = 0.2362\n    ws.print_options.horizontalCentered = True\n"+v);
const tmp=path.join(require('os').tmpdir(),'chk-centrado-'+process.pid+'.py');fs.writeFileSync(tmp,s);
try{cp.execFileSync('python3',['-c','import ast,sys;ast.parse(open(sys.argv[1],encoding="utf8").read())',tmp]);}catch(e){console.error('ABORTO: el script Python quedaría con error de sintaxis.');process.exit(1);}finally{try{fs.unlinkSync(tmp);}catch(e){}}
if(SIM){console.log('SIMULACIÓN OK. Se modificaría generar-cotizacion.py. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-centrado-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO en generar-cotizacion.py. Respaldo: generar-cotizacion.py.backup-centrado-'+sello+'\nExporta un PDF nuevo para verlo (los ya generados no cambian).');
