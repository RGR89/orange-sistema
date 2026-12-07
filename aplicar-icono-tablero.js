/* aplicar-icono-tablero.js — Cambia el icono de Tablero en el menú lateral (▦ → 🎛️) en todas las páginas. Solo HTML: Ctrl+F5.
 * node aplicar-icono-tablero.js [--simular] [carpeta]   (respaldos *.backup-icotab-<sello>) */
const fs=require('fs'),path=require('path');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const dir=path.join(base,'public');if(!fs.existsSync(dir)){console.error('FALTA '+dir);process.exit(1);}
const V='<span class="ic">▦</span>Tablero',N='<span class="ic">🎛️</span>Tablero';
const cambios=[];
for(const n of fs.readdirSync(dir)){ if(!/\.html$/.test(n)||/^_respaldo|-ren\.html$/.test(n)) continue; const f=path.join(dir,n),s=fs.readFileSync(f,'utf8'); if(s.includes(V)) cambios.push([f,n,s.split(V).join(N)]); }
if(!cambios.length){console.log('Nada que cambiar (ya estaba aplicado).');process.exit(0);}
if(SIM){console.log('SIMULACIÓN OK. Se cambiaría en: '+cambios.map(c=>c[1]).join(', ')+'. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
cambios.forEach(([f,n,s])=>{fs.copyFileSync(f,f+'.backup-icotab-'+sello);fs.writeFileSync(f,s);});
console.log('APLICADO en '+cambios.map(c=>c[1]).join(', ')+'. Ctrl+F5.');
