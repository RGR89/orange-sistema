/* aplicar-administrativo-botones.js — En Administrativo, los botones de elegir XML/PDF usan el mismo estilo que los demás botones. Solo HTML: Ctrl+F5.
 * node aplicar-administrativo-botones.js [--simular] [carpeta]   (respaldo *.backup-admb-<sello>) */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const f=path.join(base,'public/proyectos.html');if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes('admBtnArch')){console.log('Ya estaba aplicado.');process.exit(0);}
const R=[['<input type="file" id="admXml" accept=".xml,text/xml">','<label class="btn sec admBtnArch" for="admXml" style="cursor:pointer;display:inline-block">Elegir XML</label><input type="file" id="admXml" accept=".xml,text/xml" style="display:none">'],
         ['<input type="file" id="admPdf" accept=".pdf,application/pdf">','<label class="btn sec admBtnArch" for="admPdf" style="cursor:pointer;display:inline-block">Elegir PDF</label><input type="file" id="admPdf" accept=".pdf,application/pdf" style="display:none">']];
for(const [v,n] of R){if(s.split(v).length-1!==1){console.error('ABORTO: no encuentro el botón de archivo (¿aplicaste aplicar-administrativo-diseno-c.js?).');process.exit(1);}s=s.replace(v,()=>n);}
const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m;while((m=re.exec(s))){try{new vm.Script(m[1]);}catch(e){console.error('ABORTO sintaxis: '+e.message);process.exit(1);}}
if(SIM){console.log('SIMULACIÓN OK. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);fs.copyFileSync(f,f+'.backup-admb-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO. Ctrl+F5.');
