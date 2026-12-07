/* aplicar-mayusculas-todo.js — TODO lo que se escribe (o se pega) en cualquier módulo entra en MAYÚSCULAS al instante.
 *  Se agrega UN solo bloque al final de public/gas-shim.js, que ya cargan todas las pantallas (login, cotización, almacén, clientes, personal, calendario, cobranza…).
 *  · Convierte mientras escribes, sin mover el cursor, y antes de que la pantalla lea el valor (así se guarda ya en mayúsculas). Incluye lo pegado y los acentos/ñ.
 *  · NO convierte: contraseñas, usuario de inicio de sesión, correos, direcciones web, números/fechas/archivos, cuadros de búsqueda y el campo de escaneo de Almacén
 *    (buscar en mayúsculas podría fallar contra datos viejos en minúsculas), ni campos de solo lectura. Un campo puede quedar libre con el atributo data-minusculas.
 *  · No toca la base de datos: lo que ya está guardado en minúsculas se pasa a mayúsculas solo si lo editas y lo guardas.
 * node aplicar-mayusculas-todo.js [--simular] [carpeta]    luego: solo Ctrl+F5 (no hace falta reiniciar el servidor)
 * Toca public/gas-shim.js (respaldo *.backup-mayus-<sello>). Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='mayusculas-todo-v1';
const f=path.join(base,'public','gas-shim.js');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
if(s.includes(MARCA)){console.log('Ya estaba aplicado.');process.exit(0);}
const bloque=String.raw`

/* ${MARCA}: todo lo que se escribe o pega entra en MAYÚSCULAS (salvo contraseñas, usuario, correos, URLs, búsquedas y escaneo) */
(function(){
  var SALTA = /correo|mail|url|token|pass|contras|usuario|user|login|^usr$|^entrada$|input$|q$|search|busqueda/i;
  function aplica(t){
    if (!t || t.readOnly || t.disabled || (t.hasAttribute && t.hasAttribute('data-minusculas'))) return false;
    if (t.tagName === 'TEXTAREA') { /* ok */ }
    else if (t.tagName === 'INPUT') { var ty = String(t.getAttribute('type') || 'text').toLowerCase(); if (ty !== 'text') return false; }
    else return false;
    var clave = (t.id || '') + ' ' + (t.name || '') + ' ' + (t.getAttribute('autocomplete') || '');
    return !SALTA.test(t.id || '') && !/correo|mail|url|user|pass|search/i.test(clave);
  }
  document.addEventListener('input', function(e){
    var t = e.target;
    if (e.isComposing || !aplica(t)) return;
    var v = t.value, u = v.toUpperCase();
    if (v === u) return;
    var s = t.selectionStart, en = t.selectionEnd;
    t.value = u;
    try { t.setSelectionRange(s, en); } catch (x) {}
  }, true);
})();
`;
const nuevo=s.replace(/\s*$/,'')+bloque;
try{new vm.Script(nuevo);}catch(e){console.error('ABORTO: '+e.message);process.exit(1);}
if(SIM){console.log('SIMULACIÓN OK. Se modificaría public/gas-shim.js. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-mayus-'+sello);fs.writeFileSync(f,nuevo);
console.log('APLICADO en gas-shim.js. Respaldo: gas-shim.js.backup-mayus-'+sello+'\nSolo falta Ctrl+F5 en el navegador.');
