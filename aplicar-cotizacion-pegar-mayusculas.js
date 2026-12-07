/* aplicar-cotizacion-pegar-mayusculas.js — En la pantalla de Cotización, todo texto que se PEGA entra en MAYÚSCULAS al instante.
 *  · Aplica a los campos de texto y cuadros de texto (descripción, notas, atención, ciudad, descripción de partidas, condiciones…).
 *  · No toca: números, correos, fechas, campos de solo lectura, ni lo que se ESCRIBE a mano (solo lo pegado).
 *  · Mantiene el "deshacer" (Ctrl+Z) y avisa a la pantalla del cambio, igual que si lo hubieras escrito.
 * node aplicar-cotizacion-pegar-mayusculas.js [--simular] [carpeta]    luego: solo Ctrl+F5 (no hace falta reiniciar)
 * Toca public/cotizacion.html (respaldo *.backup-pegar-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='pegar-mayusculas-v1',err=[];
const f=path.join(base,'public','cotizacion.html');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes(MARCA)){console.log('Ya estaba aplicado.');process.exit(0);}
const v="var TOKEN = localStorage.getItem('od_token') || '';";
const c=s.split(v).length-1;
if(c!==1)err.push('"TOKEN" aparece '+c+' veces (debe ser 1)');
else s=s.replace(v,()=>v+String.raw`

/* ${MARCA}: lo que se pega entra en MAYÚSCULAS */
document.addEventListener('paste', function(e){
  var t = e.target;
  if (!t || t.readOnly || t.disabled) return;
  var esTexto = t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|search)?$/i.test(t.getAttribute('type') || ''));
  if (!esTexto || /correo|mail|url|token|pass/i.test((t.id || '') + ' ' + (t.name || ''))) return;
  var cb = e.clipboardData || window.clipboardData; if (!cb) return;
  var txt = cb.getData('text'); if (!txt) return;
  e.preventDefault();
  var up = txt.toUpperCase();
  var ok = false; try { ok = document.execCommand('insertText', false, up); } catch (x) {}
  if (!ok) { t.setRangeText(up, t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input', { bubbles:true })); }
}, true);`);
if(!err.length){const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(s))){i++;try{new vm.Script(m[1]);}catch(e){err.push('script #'+i+': '+e.message);}}}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(SIM){console.log('SIMULACIÓN OK. Se modificaría public/cotizacion.html. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-pegar-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO en cotizacion.html. Respaldo: cotizacion.html.backup-pegar-'+sello+'\nSolo falta Ctrl+F5 en el navegador.');
