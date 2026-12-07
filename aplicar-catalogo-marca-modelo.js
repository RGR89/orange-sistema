/* aplicar-catalogo-marca-modelo.js — la MARCA y el MODELO ya no se pierden al guardar un producto en el catálogo.
 * Causa: al guardar una partida de la cotización en el catálogo (o dar de alta desde Almacén) solo se guardaban nombre, unidad, costo, precio y clave SAT;
 * la marca y el modelo se quedaban únicamente en la cotización, por eso el producto del catálogo salía sin modelo (y no se podía buscar por él).
 *  · Cotizador: al guardar en el catálogo se manda también marca y modelo.
 *  · Almacén: el formulario del producto trae los campos Marca y Modelo (para altas y ediciones).
 *  · Datos: a los productos que no tienen marca/modelo se los copia de lo último que escribiste en sus cotizaciones (respaldo en respaldos/antes-marcamodelo-<sello>.db). Nunca pisa uno que ya exista.
 * node aplicar-catalogo-marca-modelo.js [--simular] [carpeta]    luego: pm2 restart orange  +  Ctrl+F5
 * Toca server.js, public/cotizacion.html, public/almacen.html y datos.db (respaldos *.backup-marcamodelo-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm'),Module=require('module');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='catalogo-marca-modelo-v1',err=[],cambios=[];
function leer(rel){const f=path.join(base,rel);if(!fs.existsSync(f)){err.push('FALTA '+f);return null;}return{f,rel,s:fs.readFileSync(f,'utf8')};}
function rep(o,v,n,et){const c=o.s.split(v).length-1;if(c!==1){err.push(o.rel+': "'+et+'" aparece '+c+' veces (debe ser 1)');return;}o.s=o.s.replace(v,()=>n);}
const sv=leer('server.js');
if(sv&&!sv.s.includes(MARCA)){
  rep(sv,"  registrarCosto(id, costo, u.id, 'Alta de producto');",
`  /* ${MARCA}: marca y modelo (en la tabla se llaman tipo_almacen e id_cliente) */
  if (d.marca !== undefined || d.modelo !== undefined) db.prepare('UPDATE materiales SET tipo_almacen=?, id_cliente=? WHERE id=?').run(String(d.marca || '').trim(), String(d.modelo || '').trim(), id);
  registrarCosto(id, costo, u.id, 'Alta de producto');`,'crearProducto');
  rep(sv,"  if (d.esServicio !== undefined) db.prepare('UPDATE materiales SET es_servicio=? WHERE id=?').run(d.esServicio ? 1 : 0, id);",
`  if (d.esServicio !== undefined) db.prepare('UPDATE materiales SET es_servicio=? WHERE id=?').run(d.esServicio ? 1 : 0, id);
  if (d.marca !== undefined || d.modelo !== undefined) db.prepare('UPDATE materiales SET tipo_almacen=?, id_cliente=? WHERE id=?').run(String(d.marca || '').trim(), String(d.modelo || '').trim(), id);`,'actualizarProducto');
  if(!sv.s.includes("marca: m.tipo_almacen || '', modelo: m.id_cliente || '',\n    margenPct")&&!sv.s.includes("claveSat: m.clave_sat || '', marca: m.tipo_almacen || '', modelo: m.id_cliente || '',")){
    rep(sv,"costo: m.costo || 0, precioVenta: m.precio_venta || 0, claveSat: m.clave_sat || '',","costo: m.costo || 0, precioVenta: m.precio_venta || 0, claveSat: m.clave_sat || '', marca: m.tipo_almacen || '', modelo: m.id_cliente || '',",'mapProducto');
  }
  if(!err.length){try{new vm.Script(Module.wrap(sv.s));}catch(e){err.push('server.js: '+e.message);}}
  cambios.push(sv);
}
const ct=leer('public/cotizacion.html');
if(ct&&!ct.s.includes(MARCA)){
  rep(ct,"costo: p.costo, precioVenta: p.precio, claveSat: p.claveSat || '', esServicio: (p.tipoNuevo === 'servicio')","costo: p.costo, precioVenta: p.precio, claveSat: p.claveSat || '', esServicio: (p.tipoNuevo === 'servicio'),\n    marca: p.marca || '', modelo: p.modelo || '' /* "+MARCA+" */",'alta desde cotización');
  if(!err.length){const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(ct.s))){i++;try{new vm.Script(m[1]);}catch(e){err.push('cotizacion.html script #'+i+': '+e.message);}}}
  cambios.push(ct);
}
const al=leer('public/almacen.html');
if(al&&!al.s.includes(MARCA)){
  rep(al,`<div class="field"><label>Código QR/barras</label><div class="codebox"><input type="text" id="p_codigo" placeholder="Escanea o escribe"><button onclick="escanearProducto()">▣</button></div></div>`,
`<div class="field"><label>Código QR/barras</label><div class="codebox"><input type="text" id="p_codigo" placeholder="Escanea o escribe"><button onclick="escanearProducto()">▣</button></div></div>
      <div class="row2"><!-- ${MARCA} -->
        <div class="field"><label>Marca</label><input type="text" id="p_marca" placeholder="Ej. HIKVISION"></div>
        <div class="field"><label>Modelo</label><input type="text" id="p_modelo" placeholder="Ej. DS-7632NXI-K2"></div>
      </div>`,'campos marca/modelo');
  rep(al,"['p_nombre','p_codigo','p_notas','p_costo','p_precio','p_margen','p_sat']","['p_nombre','p_codigo','p_notas','p_costo','p_precio','p_margen','p_sat','p_marca','p_modelo']",'limpiar formulario');
  rep(al,"document.getElementById('p_sat').value=p.claveSat||'';","document.getElementById('p_sat').value=p.claveSat||'';document.getElementById('p_marca').value=p.marca||'';document.getElementById('p_modelo').value=p.modelo||'';",'cargar al editar');
  rep(al,"claveSat:document.getElementById('p_sat').value.trim(),","claveSat:document.getElementById('p_sat').value.trim(),marca:document.getElementById('p_marca').value.trim(),modelo:document.getElementById('p_modelo').value.trim(),",'guardar producto');
  if(!err.length){const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(al.s))){i++;try{new vm.Script(m[1]);}catch(e){err.push('almacen.html script #'+i+': '+e.message);}}}
  cambios.push(al);
}
let Database=null,plan=null;
const fdb=path.join(base,'datos.db');
if(fs.existsSync(fdb)){
  try{
    Database=require(path.join(base,'node_modules','better-sqlite3'));
    const d=new Database(fdb,{readonly:true});
    const dePart={};
    d.prepare("SELECT id_material,marca,modelo FROM cotizacion_partidas WHERE COALESCE(id_material,'')<>'' ORDER BY rowid").all().forEach(r=>{
      const m=String(r.marca||'').trim(),mo=String(r.modelo||'').trim();if(m||mo)dePart[r.id_material]={marca:m,modelo:mo};});
    plan=d.prepare("SELECT id,nombre,COALESCE(tipo_almacen,'') marca,COALESCE(id_cliente,'') modelo FROM materiales").all()
      .filter(m=>!m.marca&&!m.modelo&&dePart[m.id]).map(m=>({id:m.id,nombre:m.nombre,a:dePart[m.id]}));
    d.close();
  }catch(e){err.push('no pude leer datos.db: '+e.message);}
}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
const hayDatos=plan&&plan.length>0;
if(!cambios.length&&!hayDatos){console.log('Nada que hacer (ya estaba aplicado).');process.exit(0);}
const resumen=plan?'\nDatos: '+plan.length+' productos sin marca/modelo recibirían los de sus cotizaciones'+(plan.length?' (p.ej. '+plan.slice(0,3).map(p=>p.id+' → '+[p.a.marca,p.a.modelo].filter(Boolean).join(' ')).join('; ')+')':'')+'.':'';
if(SIM){console.log('SIMULACIÓN OK. Se modificarían: '+(cambios.map(x=>path.basename(x.f)).join(', ')||'(ningún archivo de código)')+resumen+'\nNo se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
cambios.forEach(x=>{fs.copyFileSync(x.f,x.f+'.backup-marcamodelo-'+sello);fs.writeFileSync(x.f,x.s);});
let msg='';
if(hayDatos){
  const dir=path.join(base,'respaldos');fs.mkdirSync(dir,{recursive:true});
  const d=new Database(fdb);
  d.exec("VACUUM INTO '"+path.join(dir,'antes-marcamodelo-'+sello+'.db').replace(/'/g,"''")+"'");
  d.transaction(()=>plan.forEach(p=>d.prepare("UPDATE materiales SET tipo_almacen=?,id_cliente=? WHERE id=? AND COALESCE(tipo_almacen,'')='' AND COALESCE(id_cliente,'')=''").run(p.a.marca,p.a.modelo,p.id)))();
  d.close();msg=resumen+'\nRespaldo de la base: respaldos/antes-marcamodelo-'+sello+'.db';
}
console.log('APLICADO'+(cambios.length?' en '+cambios.map(x=>path.basename(x.f)).join(', ')+'. Respaldos: *.backup-marcamodelo-'+sello:'')+msg+'\nAhora: pm2 restart orange   y Ctrl+F5.');
