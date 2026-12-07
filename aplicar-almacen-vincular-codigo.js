/* aplicar-almacen-vincular-codigo.js — Al escanear un código que no existe, en lugar del cuadro de texto del navegador sale una ventana del sistema:
 *  · buscador en vivo: escribes nombre, marca o MODELO (lo que dice la caja) y las coincidencias aparecen al instante, con el formato del sistema
 *    (nombre, marca · modelo, folio MAT y si "Sin código aún" o su código actual);
 *  · sin escribir nada muestra primero los productos que todavía no tienen código;
 *  · elegir uno le asigna el código y lo agrega a la orden (si ya tenía otro código, pregunta antes de reemplazarlo);
 *  · "Es nuevo" da de alta un producto nuevo; Esc o Cancelar cierran sin crear nada.
 * node aplicar-almacen-vincular-codigo.js [--simular] [carpeta]    luego: Ctrl+F5 (solo cambia HTML)
 * Toca public/almacen.html (respaldo *.backup-vinccod-<sello>). Conviene tener aplicado aplicar-almacen-buscar-modelo.js para que muestre/busque marca y modelo. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const f=path.join(base,'public/almacen.html');
if(!fs.existsSync(f)){console.error('FALTA '+f);process.exit(1);}
let s=fs.readFileSync(f,'utf8');
const MARCA='almacen-vincular-codigo-v1';
if(s.includes(MARCA)){console.log('Ya estaba aplicado.');process.exit(0);}
const err=[];
const ANC='function buscarVincular(codigo, sinCod){';
if(s.split(ANC).length!==2)err.push('no encontré buscarVincular (debe haber 1)');
if(!err.length){
s=s.replace(ANC,()=>`/* ${MARCA} */
function buscarVincular(codigo, sinCod){ return abrirVincular(codigo); }
function abrirVincular(codigo){
  var ovId='ovVincBus',viejo=document.getElementById(ovId);if(viejo)viejo.remove();
  var ov=document.createElement('div');ov.id=ovId;
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:500;display:flex;align-items:center;justify-content:center;padding:16px';
  var bt='padding:9px 16px;border-radius:8px;border:1px solid var(--linea);background:var(--sup-2);color:var(--texto);cursor:pointer;font-family:inherit;font-weight:600';
  ov.innerHTML='<div style="background:var(--sup);color:var(--texto);border-radius:14px;max-width:520px;width:100%;max-height:86vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.3)">'+
    '<div style="padding:16px 18px 10px"><div style="font-weight:700;font-size:15px">¿Cuál es «'+esc(codigo)+'»?</div>'+
    '<div style="color:var(--texto-3);font-size:12px;margin-top:3px">Ese código no está en el catálogo. Busca el producto por nombre, marca o modelo (lo que dice la caja) y elígelo para asignarle este código.</div>'+
    '<input id="vincQ" type="text" autocomplete="off" placeholder="Nombre, marca o modelo…" style="margin-top:10px;width:100%;box-sizing:border-box;padding:11px 14px;border:1px solid var(--linea);border-radius:10px;background:var(--sup-2);color:var(--texto);font:inherit"></div>'+
    '<div id="vincLista" style="overflow:auto;border-top:1px solid var(--linea);border-bottom:1px solid var(--linea);min-height:60px"></div>'+
    '<div style="padding:12px 18px;display:flex;gap:8px;justify-content:space-between;align-items:center"><span id="vincN" style="color:var(--texto-3);font-size:12px"></span>'+
    '<span style="display:flex;gap:8px"><button id="vincNuevo" style="'+bt+'">➕ Es nuevo</button><button id="vincCancel" style="'+bt+'">Cancelar</button></span></div></div>';
  document.body.appendChild(ov);
  function cierra(){var o=document.getElementById(ovId);if(o)o.remove();document.removeEventListener('keydown',tecla);$('entrada').focus();}
  function tecla(e){if(e.key==='Escape')cierra();}
  document.addEventListener('keydown',tecla);
  document.getElementById('vincCancel').onclick=cierra;
  document.getElementById('vincNuevo').onclick=function(){var o=document.getElementById(ovId);if(o)o.remove();document.removeEventListener('keydown',tecla);nuevoProducto(codigo);};
  function txt(m){return ((m.nombre||'')+' '+(m.marca||'')+' '+(m.modelo||'')+' '+(m.codigo||'')+' '+(m.id||'')).sa();}
  function pinta(){
    var q=document.getElementById('vincQ').value.trim().sa(),lista=MATL.slice();
    if(q){var ts=q.split(/\\s+/);lista=lista.filter(function(m){var t=txt(m);return ts.every(function(x){return t.indexOf(x)>=0;});});}
    lista.sort(function(x,y){return (x.codigo?1:0)-(y.codigo?1:0)||(x.nombre||'').localeCompare(y.nombre||'','es');});
    var tot=lista.length;lista=lista.slice(0,40);
    var box=document.getElementById('vincLista');
    document.getElementById('vincN').textContent=tot+(tot===1?' coincidencia':' coincidencias')+(tot>40?' (se muestran 40, afina la búsqueda)':'');
    if(!lista.length){box.innerHTML='<div style="padding:18px;color:var(--texto-3);text-align:center">Sin coincidencias. Prueba con otra palabra o el modelo; si de verdad no existe, usa «Es nuevo».</div>';return;}
    box.innerHTML='';
    lista.forEach(function(m){
      var mm=[m.marca,m.modelo].filter(Boolean).join(' · ');
      var b=document.createElement('button');
      b.style.cssText='display:block;width:100%;text-align:left;padding:11px 18px;border:none;border-bottom:1px solid var(--linea);background:none;color:var(--texto);cursor:pointer;font-family:inherit;font-size:13px';
      b.innerHTML='<b>'+esc(m.nombre)+'</b>'+(mm?'<br><span style="color:var(--texto-2);font-size:12px">'+esc(mm)+'</span>':'')+
        '<br><span style="color:var(--texto-3);font-size:11px">'+esc(m.id)+' · '+(m.codigo?'Código actual: '+esc(m.codigo):'<span style="color:var(--verde);font-weight:700">Sin código aún</span>')+'</span>';
      b.onmouseover=function(){b.style.background='var(--sup-2)';};b.onmouseout=function(){b.style.background='none';};
      b.onclick=function(){
        if(m.codigo&&!confirm('«'+m.nombre+'» ya tiene el código '+m.codigo+'.\\n¿Reemplazarlo por '+codigo+'?'))return;
        var o=document.getElementById(ovId);if(o)o.remove();document.removeEventListener('keydown',tecla);
        vincularCodigo(codigo,m.id);
      };
      box.appendChild(b);
    });
  }
  document.getElementById('vincQ').oninput=pinta;
  pinta();setTimeout(function(){var i=document.getElementById('vincQ');if(i)i.focus();},50);
}
function buscarVincularViejo(codigo, sinCod){`);
const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(s))){i++;try{new vm.Script(m[1]);}catch(e){err.push('script #'+i+': '+e.message);}}
}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(SIM){console.log('SIMULACIÓN OK. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.copyFileSync(f,f+'.backup-vinccod-'+sello);fs.writeFileSync(f,s);
console.log('APLICADO. Respaldo: almacen.html.backup-vinccod-'+sello+'\nSolo cambió HTML: Ctrl+F5 en el navegador.');
