/* aplicar-cotizacion-unidad-estilo.js — Cotizador: la lista de Unidad (y cualquier lista desplegable de la partida) usa el mismo estilo que las cajas de texto (borde, fondo, esquinas, foco naranja, claro/oscuro). Solo HTML: Ctrl+F5.
 * node aplicar-cotizacion-unidad-estilo.js [--simular] [carpeta]   (respaldo cotizacion.html.backup-unest-<sello>) */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const f=path.join(base,'public/cotizacion.html');if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes('cotizacion-unidad-estilo-v1')){console.log('Ya estaba aplicado.');process.exit(0);}
const V="  td input.txt{text-align:left}";
if(s.split(V).length-1!==1){console.error('ABORTO (no se escribió nada): no encuentro el ancla de estilos.');process.exit(1);}
const N=V+String.raw`
  /* cotizacion-unidad-estilo-v1: mismas reglas que input */
  td select.txt{font-family:inherit;font-size:12.5px;padding:6px 28px 6px 8px;border:1px solid var(--linea);border-radius:8px;background-color:var(--sup-2);color:var(--texto);text-align:left;
    transition:border-color .16s ease,box-shadow .16s ease,background-color .16s ease;cursor:pointer;
    -webkit-appearance:none;-moz-appearance:none;appearance:none;
    background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%238b929c' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    background-repeat:no-repeat;background-position:right 9px center}
  td select.txt:focus{outline:none;border-color:var(--naranja);background-color:var(--sup);box-shadow:0 0 0 3px rgba(249,132,25,.13)}
  td select.txt option{background:var(--sup);color:var(--texto)}`;
s=s.replace(V,()=>N);
const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m;while((m=re.exec(s))){try{new vm.Script(m[1]);}catch(e){console.error('ABORTO sintaxis: '+e.message);process.exit(1);}}
if(SIM){console.log('SIMULACIÓN OK. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);fs.copyFileSync(f,f+'.backup-unest-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO. Ctrl+F5.');
