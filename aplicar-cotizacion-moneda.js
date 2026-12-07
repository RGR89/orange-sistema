/* aplicar-cotizacion-moneda.js — Cotizaciones en dólares con tipo de cambio ESTIMADO (estrategia tipo Odoo, sin agrandar el sistema).
 *  · Cada cotización guarda SU moneda y SU tipo de cambio estimado (columnas moneda y tipo_cambio). En USD el costo y la venta se capturan en dólares.
 *  · Selector "Moneda" + campo "Tipo de cambio estimado" (obligatorio en USD). Cambia textos de condiciones, importes en pantalla y formato del Excel/PDF (US$).
 *  · Proyectos, Comparativo de compras y Tablero convierten a PESOS con el tipo de cambio de cada cotización: así la utilidad nunca suma dólares con pesos.
 *    Las compras ya son en pesos, por lo que "lo comprado vs lo cotizado" y la utilidad real se comparan en pesos. Se avisa donde hay dólares convertidos.
 *  · Cobranza: la cuenta de un proyecto nuevo nace con la moneda de su cotización (el tipo de cambio de cada pago ya lo captura Cobranza). Facturas: avisa si la moneda del XML no coincide.
 * node aplicar-cotizacion-moneda.js [--simular] [carpeta]    luego: pm2 restart orange   y Ctrl+F5
 * Toca server.js, generar-cotizacion.py y public/{cotizacion,consultas,tablero,proyectos}.html (respaldos *.backup-moneda-<sello>). Respalda también la BD (respaldos/antes-moneda-<sello>.db). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='cotizacion-moneda-v2',err=[],cambios=[];
function leer(rel){const f=path.join(base,rel);if(!fs.existsSync(f)){err.push('FALTA '+f);return null;}return{f,rel,s:fs.readFileSync(f,'utf8')};}
function rep(o,v,n,et,opc){const c=o.s.split(v).length-1;if(c!==1){if(opc&&c===0)return;err.push(o.rel+': "'+et+'" aparece '+c+' veces (debe ser 1)');return;}o.s=o.s.replace(v,()=>n);}
function sintaxis(o){if(err.length)return;if(o.rel.endsWith('.py'))return;if(o.rel.endsWith('.js')){try{new vm.Script(o.s);}catch(e){err.push(o.rel+': '+e.message);}return;}const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(o.s))){i++;try{new vm.Script(m[1]);}catch(e){err.push(o.rel+' script #'+i+': '+e.message);}}}

/* ───── server.js ───── */
const sv=leer('server.js');
if(sv&&!sv.s.includes(MARCA)){
  const F="(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)";   /* factor a pesos de cada cotización */
  rep(sv,"api.getCotizacion = (token, id) => {","/* "+MARCA+" */\ntry { db.exec(\"ALTER TABLE cotizaciones ADD COLUMN moneda TEXT DEFAULT 'MXN'\"); } catch (e) { /* ya existe */ }\ntry { db.exec(\"ALTER TABLE cotizaciones ADD COLUMN tipo_cambio REAL DEFAULT 1\"); } catch (e) { /* ya existe */ }\nfunction _monedaProy(idProyecto) { const r = db.prepare(\"SELECT moneda FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY id LIMIT 1\").get(idProyecto); return (r && r.moneda === 'USD') ? 'USD' : 'MXN'; }\napi.getCotizacion = (token, id) => {",'getCotizacion');
  rep(sv,"  if (!d.cliente && !d.idCliente) throw new Error('Falta el cliente.');","  if (!d.cliente && !d.idCliente) throw new Error('Falta el cliente.');\n  /* "+MARCA+": en dólares el tipo de cambio estimado es obligatorio */\n  const _cu = !!(d.condiciones && /usd/i.test(String(d.condiciones.codigoMoneda || '')));\n  const _tc = _cu ? Number(d.condiciones.tipoCambio) : 1;\n  if (_cu && !(_tc > 0)) throw new Error('Captura el tipo de cambio estimado de la cotización en dólares.');",'validación tc');
  rep(sv,"  guardar();\n  return api.getCotizacion(token, id);","  guardar();\n  /* "+MARCA+": moneda y tipo de cambio estimado de esta cotización */\n  if (d.condiciones) db.prepare('UPDATE cotizaciones SET moneda=?, tipo_cambio=? WHERE id=?').run(_cu ? 'USD' : 'MXN', _tc, id);\n  return api.getCotizacion(token, id);",'guardado de moneda');
  /* META del proyecto (venta, costo, utilidad) siempre en pesos */
  rep(sv,"const r = db.prepare(`SELECT COALESCE(SUM(subtotal),0) venta, COALESCE(SUM(costo),0) costo,","const r = db.prepare(`SELECT COALESCE(SUM(subtotal*"+F+"),0) venta, COALESCE(SUM(costo*"+F+"),0) costo,",'meta 1');
  rep(sv,"COALESCE(SUM(utilidad),0) utilidad, COUNT(*) cotizaciones","COALESCE(SUM(utilidad*"+F+"),0) utilidad, COUNT(*) cotizaciones",'meta 2');
  rep(sv,"FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'`).get(idProyecto);\n  /* El costo de la meta","FROM cotizaciones c WHERE id_proyecto=? AND estatus='Autorizada'`).get(idProyecto);\n  /* El costo de la meta",'meta 3');
  rep(sv,"COALESCE(es_servicio,0)=1) THEN cp.cantidad*cp.costo END),0) costoMaterial","COALESCE(es_servicio,0)=1) THEN cp.cantidad*cp.costo*"+F+" END),0) costoMaterial",'meta mat');
  rep(sv,"COALESCE(es_servicio,0)=1) THEN cp.cantidad*cp.costo END),0) costoServicio","COALESCE(es_servicio,0)=1) THEN cp.cantidad*cp.costo*"+F+" END),0) costoServicio",'meta serv');
  rep(sv,"COALESCE(es_servicio,0)=1) THEN cp.importe END),0) ventaServicio","COALESCE(es_servicio,0)=1) THEN cp.importe*"+F+" END),0) ventaServicio",'meta venta serv');
  rep(sv,"  r.ventaServicio = redondea(partes.ventaServicio);","  r.ventaServicio = redondea(partes.ventaServicio);\n  r.usdEstimado = db.prepare(\"SELECT COUNT(*) n FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' AND moneda='USD'\").get(idProyecto).n > 0;   /* "+MARCA+" */",'meta aviso');
  /* COMPARATIVO: el costo cotizado en pesos (USD × tipo de cambio estimado) contra lo comprado en pesos */
  rep(sv,"THEN SUM(cp.cantidad*cp.costo)/SUM(cp.cantidad) ELSE 0 END costo","THEN SUM(cp.cantidad*cp.costo*"+F+")/SUM(cp.cantidad) ELSE 0 END costo",'comparativo');
  /* TABLERO: todo en pesos; los dólares se avisan aparte */
  rep(sv,"COUNT(*) n, COALESCE(SUM(subtotal),0) venta,","COUNT(*) n, COALESCE(SUM(subtotal*"+F+"),0) venta,",'tablero venta');
  rep(sv,"COALESCE(SUM(costo),0) costo, COALESCE(SUM(utilidad),0) utilidad","COALESCE(SUM(costo*"+F+"),0) costo, COALESCE(SUM(utilidad*"+F+"),0) utilidad",'tablero utilidad');
  rep(sv,"FROM cotizaciones WHERE COALESCE(estatus,'')<>'Cancelada' GROUP BY estatus","FROM cotizaciones c WHERE COALESCE(estatus,'')<>'Cancelada' GROUP BY estatus",'tablero alias');
  rep(sv,"const aut = cot.find(r => r.estatus === 'Autorizada') || { n: 0, venta: 0, costo: 0, utilidad: 0 };","const aut = cot.find(r => r.estatus === 'Autorizada') || { n: 0, venta: 0, costo: 0, utilidad: 0 };\n  const autUSD = db.prepare(\"SELECT COUNT(*) n, COALESCE(SUM(subtotal),0) venta FROM cotizaciones WHERE estatus='Autorizada' AND moneda='USD'\").get();   /* "+MARCA+" */",'tablero usd');
  rep(sv,"      autorizadas: aut.n,","      autorizadas: aut.n, autorizadasUSD: autUSD.n, ventaAutorizadaUSD: redondea(autUSD.venta),",'tablero retorno');
  rep(sv,"SELECT id,fecha,descripcion,subtotal,costo,utilidad,estatus","SELECT id,fecha,descripcion,subtotal,costo,utilidad,estatus,moneda,tipo_cambio",'proyecto cotizaciones');
  rep(sv,"'SELECT id,fecha,cliente,descripcion,estatus,id_proyecto,total FROM cotizaciones ORDER BY fecha DESC, id DESC'","'SELECT id,fecha,cliente,descripcion,estatus,id_proyecto,total,moneda FROM cotizaciones ORDER BY fecha DESC, id DESC'",'consultas lista');
  rep(sv,"total: vePrecios ? (Number(c.total) || 0) : null };","total: vePrecios ? (Number(c.total) || 0) : null, moneda: c.moneda || 'MXN' };",'consultas lista retorno');
  rep(sv,"estatus: c.estatus || '', vePrecios, proyecto,","estatus: c.estatus || '', moneda: c.moneda || 'MXN', vePrecios, proyecto,",'consultas ficha');
  rep(sv,"descripcion: c.descripcion, ivaPct: c.iva_pct, plantilla,","descripcion: c.descripcion, ivaPct: c.iva_pct, moneda: c.moneda || 'MXN', plantilla,",'excel');
  rep(sv,"'MXN', 0, iva == null ? 16 : iva","_monedaProy(p.id), 0, iva == null ? 16 : iva",'cobranza');
  rep(sv,"SELECT id,total,id_proyecto,estatus FROM cotizaciones WHERE id=?","SELECT id,total,id_proyecto,estatus,moneda FROM cotizaciones WHERE id=?",'anticipo moneda',true);
  rep(sv,"  const dup = db.prepare('SELECT id,id_proyecto,id_cotizacion FROM documentos WHERE uuid=?","  if (x.moneda && cot.moneda && x.moneda !== cot.moneda) avisos.push('La factura está en ' + x.moneda + ' y la cotización ' + cot.id + ' en ' + cot.moneda + '.');\n  const dup = db.prepare('SELECT id,id_proyecto,id_cotizacion FROM documentos WHERE uuid=?",'aviso factura',true);
  sintaxis(sv);cambios.push(sv);
}
/* ───── generar-cotizacion.py ───── */
const py=leer('generar-cotizacion.py');
if(py&&!py.s.includes(MARCA)){
  rep(py,"def main():\n","def main():\n    global FORMATO_PESOS  # "+MARCA+"\n",'main');
  rep(py,"    plantilla = d.get('plantilla') or 'plantilla-cotizacion.xlsx'","    USD = str(d.get('moneda') or '').upper() == 'USD'\n    if USD:\n        FORMATO_PESOS = FORMATO_PESOS.replace('\"$\"', '\"US$\"')\n    plantilla = d.get('plantilla') or 'plantilla-cotizacion.xlsx'",'moneda py');
  rep(py,"    # ---- Saltos de hoja, logos, impresión","    if USD:\n        for _k in (0, 1, 3, 5):\n            ws[f'H{totales + _k}'].number_format = FORMATO_PESOS\n    # ---- Saltos de hoja, logos, impresión",'totales py');
  cambios.push(py);
}
/* ───── cotizacion.html ───── */
const ct=leer('public/cotizacion.html');
if(ct&&!ct.s.includes(MARCA)){
  rep(ct,'<div><label>Ciudad</label><input id="ciudad" type="text" placeholder="—"></div>','<div><label>Ciudad</label><input id="ciudad" type="text" placeholder="—"></div>\n            <div><label>Moneda</label><select id="moneda" onchange="cambiaMoneda(this.value)"><option value="MXN">Pesos (MXN)</option><option value="USD">Dólares (USD)</option></select></div>\n            <div id="tcWrap" style="display:none"><label>Tipo de cambio estimado</label><input id="tc" type="number" min="0" step="0.0001" placeholder="Ej. 17.50" oninput="cambiaTC(this.value)"></div>','selector');
  rep(ct,"  textarea{resize:vertical;min-height:64px}","  textarea{resize:vertical;min-height:64px}\n  /* "+MARCA+" */\n  select#moneda{width:100%;font-family:inherit;font-size:13px;padding:9px 32px 9px 11px;border:1px solid var(--linea);border-radius:8px;background-color:var(--sup-2);color:var(--texto);cursor:pointer;-webkit-appearance:none;-moz-appearance:none;appearance:none;transition:border-color .16s ease,box-shadow .16s ease;background-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%238b929c' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\");background-repeat:no-repeat;background-position:right 11px center}\n  select#moneda:focus{outline:none;border-color:var(--naranja);box-shadow:0 0 0 3px rgba(249,132,25,.13)}",'css');
  rep(ct,"var COND_DEF = {}, COND = {};",String.raw`var COND_DEF = {}, COND = {};
/* ${MARCA}: la moneda vive en COND.codigoMoneda (se guarda con las condiciones de la cotización) */
function esUSD(){ return /usd/i.test(String((COND || {}).codigoMoneda || '')); }
function ajustaMoneda(){
  var m = esUSD() ? 'USD' : 'MXN';
  fmt = new Intl.NumberFormat('es-MX', { style:'currency', currency:m });
  if ($('moneda')) $('moneda').value = m;
  if ($('tcWrap')) { $('tcWrap').style.display = m === 'USD' ? '' : 'none'; if ($('tc') && document.activeElement !== $('tc')) $('tc').value = COND.tipoCambio || ''; }
}
function cambiaMoneda(v){
  COND.moneda = v === 'USD' ? 'DÓLARES AMERICANOS' : 'MONEDA NACIONAL';
  COND.codigoMoneda = v === 'USD' ? 'USD' : 'MXN';
  if (v !== 'USD') delete COND.tipoCambio;
  pintaCond(); render();
}
function cambiaTC(v){ COND.tipoCambio = Number(v) > 0 ? Number(v) : 0; pintaTipo(); }
var pesosMX = new Intl.NumberFormat('es-MX', { style:'currency', currency:'MXN' });
var _pintaCond0 = pintaCond;
pintaCond = function(){ _pintaCond0.apply(this, arguments); ajustaMoneda(); };`,'js moneda');
  rep(ct,">Utilidad por tipo</div>' +",">Utilidad por tipo</div>' + notaUSD() +",'aviso usd');
  rep(ct,"function pintaTipo(){","function notaUSD(){\n  if (!esUSD()) return '';\n  var tc = Number(COND.tipoCambio) || 0, v = 0, c = 0;\n  bloques.forEach(function(b){ b.partidas.forEach(function(p){ v += (p.cantidad||0)*(p.precio||0); c += (p.cantidad||0)*(p.costo||0); }); });\n  if (!(tc > 0)) return '<div style=\"font-size:11.5px;color:var(--rojo);margin:6px 0\">Captura el tipo de cambio estimado para ver la utilidad en pesos.</div>';\n  return '<div style=\"font-size:11.5px;color:var(--texto-2);margin:6px 0\">Cotización en dólares, tipo de cambio estimado ' + tc + ': venta ≈ <b>' + pesosMX.format(round(v*tc)) + '</b> · utilidad ≈ <b>' + pesosMX.format(round((v-c)*tc)) + '</b> (en pesos, sin IVA). La compra real se hace en pesos.</div>';\n}\nfunction pintaTipo(){",'nota usd');
  rep(ct,"cantidad:1, precio:p.precioVenta, costo:p.costo, esServicio:!!p.esServicio });","cantidad:1, precio:(esUSD() ? 0 : p.precioVenta), costo:(esUSD() ? 0 : p.costo), esServicio:!!p.esServicio });",'precio catálogo');
  rep(ct,"  if (!(p.costo > 0)) {\n    if (!confirm('Este producto va con costo 0.","  if (esUSD()) { alert('Esta cotización está en dólares y el catálogo está en pesos: el costo no se guarda al catálogo desde aquí.'); return; }\n  if (!(p.costo > 0)) {\n    if (!confirm('Este producto va con costo 0.",'catálogo usd');
  rep(ct,"  if (!$('desc').value.trim()) { alert('Escribe la descripción del servicio.'); return; }","  if (!$('desc').value.trim()) { alert('Escribe la descripción del servicio.'); return; }\n  if (esUSD() && !(Number(COND.tipoCambio) > 0)) { alert('Captura el tipo de cambio estimado de la cotización en dólares.'); return; }",'validación tc');
  sintaxis(ct);cambios.push(ct);
}
/* ───── consultas.html ───── */
const co=leer('public/consultas.html');
if(co&&!co.s.includes(MARCA)){
  rep(co,"var pesos = new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});","var pesos = new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});\n/* "+MARCA+" */\nfunction fm(v,m){ return m === 'USD' ? new Intl.NumberFormat('es-MX',{style:'currency',currency:'USD'}).format(v) : pesos.format(v); }",'pesos');
  rep(co,"pesos.format(c.total)","fm(c.total, c.moneda)",'lista');
  rep(co,"pesos.format(r.total) + ' <small>total con IVA</small>","fm(r.total, r.moneda) + ' <small>total con IVA</small>",'ficha');
  sintaxis(co);cambios.push(co);
}
/* ───── tablero.html ───── */
const tb=leer('public/tablero.html');
if(tb&&!tb.s.includes(MARCA)){
  rep(tb,"C.autorizadas + ' cotización(es) autorizada(s)'","C.autorizadas + ' cotización(es) autorizada(s)' + (C.autorizadasUSD ? ' · ' + C.autorizadasUSD + ' en dólares (USD ' + new Intl.NumberFormat('es-MX',{maximumFractionDigits:0}).format(C.ventaAutorizadaUSD) + ') convertida(s) a pesos con su tipo de cambio estimado' : '') /* "+MARCA+" */",'tablero');
  sintaxis(tb);cambios.push(tb);
}
/* ───── proyectos.html ───── */
const pr=leer('public/proyectos.html');
if(pr&&!pr.s.includes(MARCA)){
  rep(pr,"var pesosC = new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});","var pesosC = new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});\n/* "+MARCA+": cotización en dólares → se muestra en dólares y su equivalente en pesos al tipo de cambio estimado */\nfunction cmon(c, n){ n = Number(n) || 0; if (c.moneda !== 'USD') return pesos.format(n); var tc = Number(c.tipo_cambio) || 1; return 'US$' + new Intl.NumberFormat('es-MX',{maximumFractionDigits:0}).format(n) + '<br><small style=\"color:var(--texto-3)\">≈ ' + pesos.format(n*tc) + ' · TC ' + tc + '</small>'; }",'cmon');
  rep(pr,"'<td class=\"num\">' + pesos.format(c.subtotal) + '</td>' +","'<td class=\"num\">' + cmon(c, c.subtotal) + '</td>' +",'cot subtotal');
  rep(pr,"'<td class=\"num\">' + pesos.format(c.utilidad) + '</td>' : '') +","'<td class=\"num\">' + cmon(c, c.utilidad) + '</td>' : '') +",'cot utilidad');
  rep(pr,"h += '<tr><td><b>Venta</b></td>","h += '<tr><td><b>Venta</b>' + (m.usdEstimado ? '<br><small style=\"color:var(--texto-3)\">incluye dólares a tipo de cambio estimado</small>' : '') + '</td>",'resumen venta');
  sintaxis(pr);cambios.push(pr);
}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(!cambios.length){console.log('Ya estaba aplicado.');process.exit(0);}
if(SIM){console.log('SIMULACIÓN OK. Se modificarían: '+cambios.map(x=>path.basename(x.f)).join(', ')+'. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
try{const Db=require(path.join(base,'node_modules','better-sqlite3'));const dbf=path.join(base,'datos.db');if(fs.existsSync(dbf)){fs.mkdirSync(path.join(base,'respaldos'),{recursive:true});const d=new Db(dbf);d.exec("VACUUM INTO '"+path.join(base,'respaldos','antes-moneda-'+sello+'.db').replace(/'/g,"''")+"'");d.close();console.log('Respaldo de la BD: respaldos/antes-moneda-'+sello+'.db');}}catch(e){console.log('Aviso: no pude respaldar la BD ('+e.message+'). Aun así sigo.');}
cambios.forEach(x=>{fs.copyFileSync(x.f,x.f+'.backup-moneda-'+sello);fs.writeFileSync(x.f,x.s);});
console.log('APLICADO en '+cambios.map(x=>path.basename(x.f)).join(', ')+'. Respaldos: *.backup-moneda-'+sello+'\nReinicia con: pm2 restart orange   y luego Ctrl+F5.');
