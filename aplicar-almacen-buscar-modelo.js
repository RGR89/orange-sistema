/* aplicar-almacen-buscar-modelo.js — En Almacén los productos también se buscan por MARCA y MODELO (antes solo por nombre y código).
 *  · Orden de entrada/salida: al teclear, la lista de sugerencias filtra por nombre, marca, modelo, código o folio MAT, y muestra marca · modelo.
 *  · Al escanear un código desconocido ("¿Cuál es este código?"): la búsqueda para vincular también encuentra por modelo y muestra marca · modelo.
 *  · Pestaña Catálogo: el buscador incluye marca y modelo y los muestra bajo el nombre.
 * node aplicar-almacen-buscar-modelo.js [--simular] [carpeta]    luego: pm2 restart orange  +  Ctrl+F5
 * Toca server.js y public/almacen.html (respaldos *.backup-buscamodelo-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm'),Module=require('module');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='almacen-buscar-modelo-v1',err=[],cambios=[];
function leer(rel){const f=path.join(base,rel);if(!fs.existsSync(f)){err.push('FALTA '+f);return null;}return{f,rel,s:fs.readFileSync(f,'utf8')};}
function rep(o,v,n,et,todos){const c=o.s.split(v).length-1;if(c<1||(!todos&&c!==1)){err.push(o.rel+': "'+et+'" aparece '+c+' veces'+(todos?' (debe ser al menos 1)':' (debe ser 1)'));return;}o.s=o.s.split(v).join(n);}
const sv=leer('server.js');
if(sv&&!sv.s.includes(MARCA)){
  rep(sv,"materiales: db.prepare('SELECT id,codigo,nombre,categoria,unidad,costo FROM materiales WHERE COALESCE(es_servicio,0)=0').all(),",
         "materiales: db.prepare(\"SELECT id,codigo,nombre,categoria,unidad,costo,COALESCE(tipo_almacen,'') marca,COALESCE(id_cliente,'') modelo FROM materiales WHERE COALESCE(es_servicio,0)=0\").all(), /* "+MARCA+" */",'materiales de Almacén');
  rep(sv,"costo: m.costo || 0, precioVenta: m.precio_venta || 0, claveSat: m.clave_sat || '',","costo: m.costo || 0, precioVenta: m.precio_venta || 0, claveSat: m.clave_sat || '', marca: m.tipo_almacen || '', modelo: m.id_cliente || '',",'mapProducto');
  if(!err.length){try{new vm.Script(Module.wrap(sv.s));}catch(e){err.push('server.js: '+e.message);}}
  cambios.push(sv);
}
const al=leer('public/almacen.html');
if(al&&!al.s.includes(MARCA)){
  rep(al,'function pintar(d){',
`/* ${MARCA}: buscar por nombre, marca, modelo, código o folio */
function txtMat(m){return ((m.nombre||'')+' '+(m.marca||'')+' '+(m.modelo||'')+' '+(m.codigo||'')+' '+(m.id||'')).sa();}
function etiq(m){var mm=[m.marca,m.modelo].filter(Boolean).join(' ');return (m.codigo||m.id)+(mm?' · '+mm:'');}
function pintar(d){`,'pintar');
  rep(al,'esc(m.codigo || m.id)','esc(etiq(m))','etiqueta de sugerencias',true);
  rep(al,"return (m.nombre||'').sa().indexOf(term)>=0 || (m.codigo||'').sa().indexOf(term)>=0;","return txtMat(m).indexOf(term)>=0;",'filtro al teclear');
  rep(al,"var parciales = MATL.filter(function(m){ return (m.nombre||'').toUpperCase().indexOf(texto.toUpperCase()) >= 0; });","var parciales = MATL.filter(function(m){ return txtMat(m).indexOf(texto.sa()) >= 0; });",'coincidencia parcial');
  rep(al,"return (x.nombre||'').sa().indexOf(termino.sa()) >= 0;","return txtMat(x).indexOf(termino.sa()) >= 0;",'búsqueda para vincular',true);
  rep(al,"'<b>' + esc(m.nombre) + '</b>' +","'<b>' + esc(m.nombre) + '</b>' + ((m.marca||m.modelo) ? '<br><span style=\"color:var(--texto-3);font-size:11px\">' + esc([m.marca,m.modelo].filter(Boolean).join(' · ')) + '</span>' : '') +",'lista de vincular');
  rep(al,"return !q||p.nombre.sa().indexOf(q)>=0||String(p.codigo).indexOf(q)>=0;","return !q||p.nombre.sa().indexOf(q)>=0||String(p.codigo).indexOf(q)>=0||((p.marca||'')+' '+(p.modelo||'')).sa().indexOf(q)>=0;",'buscador del catálogo');
  rep(al,"[p.codigo].filter(Boolean).join(' · ')","[p.marca,p.modelo,p.codigo].filter(Boolean).join(' · ')",'subtítulo del catálogo');
  if(!err.length){const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(al.s))){i++;try{new vm.Script(m[1]);}catch(e){err.push('almacen.html script #'+i+': '+e.message);}}}
  al.s=al.s.replace('function txtMat(m){','/* '+MARCA+' */\nfunction txtMat(m){');
  cambios.push(al);
}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(!cambios.length){console.log('Ya estaba aplicado.');process.exit(0);}
if(SIM){console.log('SIMULACIÓN OK. Se modificarían: '+cambios.map(x=>path.basename(x.f)).join(', ')+'. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
cambios.forEach(x=>{fs.copyFileSync(x.f,x.f+'.backup-buscamodelo-'+sello);fs.writeFileSync(x.f,x.s);});
console.log('APLICADO en '+cambios.map(x=>path.basename(x.f)).join(', ')+'. Respaldos: *.backup-buscamodelo-'+sello+'\nAhora: pm2 restart orange   y Ctrl+F5.');
