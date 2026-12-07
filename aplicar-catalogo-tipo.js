/* aplicar-catalogo-tipo.js — Catálogo único con TIPO: Material o Servicio (mano de obra).
 *  · Al dar de alta un producto (Almacén › Productos) y al agregar una partida nueva en la cotización, el sistema PREGUNTA si es Material o Servicio.
 *  · Los servicios NO aparecen en Almacén: ni en órdenes de entrada/salida/devolución, ni en Inventario, ni en la captura de reportes.
 *  · Productos tiene filtro Materiales / Servicios / Todos (por defecto Materiales).
 *  · En cotizaciones y proyectos, los servicios del catálogo cuentan como MANO DE OBRA (no entran al comparativo de compras).
 *  · Los servicios ya colados en el catálogo: se marcan solos los que se llaman "MANO DE OBRA…" y no tienen movimientos; el resto se lista para que los revises.
 *   node aplicar-catalogo-tipo.js [--simular] [carpeta-del-servidor]     y luego: pm2 restart orange   +  Ctrl+F5
 * Toca: server.js, public/almacen.html, public/cotizacion.html, public/inventario.html (respaldos *.backup-tipocat-<sello>) y, solo si aplica, datos.db (con respaldo previo).
 * Revisa TODO antes de escribir; si algo no coincide aborta sin cambiar nada. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const args = process.argv.slice(2);
const SIM = args.includes('--simular');
const base = path.resolve(args.filter(a => !a.startsWith('--'))[0] || '.');
const MARCA = 'catalogo-tipo-v1';
const errores = [], cambios = [];

function leer(rel) {
  const f = path.join(base, rel);
  if (!fs.existsSync(f)) { errores.push('FALTA ' + f); return null; }
  return { f, s: fs.readFileSync(f, 'utf8'), rel };
}
function rep(a, viejo, nuevo, et) {
  const n = a.s.split(viejo).length - 1;
  if (n !== 1) { errores.push(a.rel + ': "' + et + '" aparece ' + n + ' veces (debe ser 1)'); return; }
  a.s = a.s.replace(viejo, () => nuevo);
}
function repRe(a, re, nuevo, et) {
  const m = a.s.match(re);
  if (!m || m.length !== 1) { errores.push(a.rel + ': "' + et + '" no coincide exactamente una vez'); return; }
  a.s = a.s.replace(re, () => nuevo);
}
const SERV_SQL = "SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1";

/* ═════════════ server.js ═════════════ */
const sv = leer('server.js');
if (sv && !sv.s.includes(MARCA)) {
  rep(sv, "materiales: db.prepare('SELECT id,codigo,nombre,categoria,unidad,costo FROM materiales').all(),",
          "materiales: db.prepare('SELECT id,codigo,nombre,categoria,unidad,costo FROM materiales WHERE COALESCE(es_servicio,0)=0').all(),   /* " + MARCA + ": los servicios no van al almacén */", 'getDatosAlmacen');
  rep(sv, "materiales: db.prepare('SELECT id,codigo,nombre,unidad FROM materiales ORDER BY nombre').all(),",
          "materiales: db.prepare('SELECT id,codigo,nombre,unidad FROM materiales WHERE COALESCE(es_servicio,0)=0 ORDER BY nombre').all(),", 'getDatosIniciales');
  rep(sv, "const materiales = db.prepare('SELECT * FROM materiales ORDER BY nombre').all().map(m => {\n    const t = tot.get(m.id) || { entradas: 0, salidas: 0, reportado: 0 };",
          "const materiales = db.prepare('SELECT * FROM materiales WHERE COALESCE(es_servicio,0)=0 ORDER BY nombre').all().map(m => {\n    const t = tot.get(m.id) || { entradas: 0, salidas: 0, reportado: 0 };", 'getInventario');
  rep(sv, "descripcion: x.nombre, unidad: x.unidad, precioVenta: x.precio,\n             costo: x.costo, claveSat: x.claveSat };",
          "descripcion: x.nombre, unidad: x.unidad, precioVenta: x.precio,\n             costo: x.costo, claveSat: x.claveSat, esServicio: !!x.esServicio };", 'getDatosCotizacion.productos');
  rep(sv, "id: p.id, tipo: p.tipo, idMaterial: p.id_material, marca: p.marca, modelo: p.modelo,",
          "id: p.id, tipo: p.tipo, idMaterial: p.id_material, marca: p.marca, modelo: p.modelo,\n      esServicio: !!(p.id_material && (db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(p.id_material) || {}).es_servicio),", 'getCotizacion.partidas');
  /* Mano de obra = partida sin material O material marcado como servicio */
  rep(sv, "SUM(CASE WHEN cp.id_material <> '' THEN cp.cantidad*cp.costo END)",
          "SUM(CASE WHEN cp.id_material <> '' AND cp.id_material NOT IN (" + SERV_SQL + ") THEN cp.cantidad*cp.costo END)", 'metaDe costoMaterial');
  rep(sv, "SUM(CASE WHEN cp.id_material  = '' THEN cp.cantidad*cp.costo END)",
          "SUM(CASE WHEN cp.id_material  = '' OR cp.id_material IN (" + SERV_SQL + ") THEN cp.cantidad*cp.costo END)", 'metaDe costoServicio');
  rep(sv, "SUM(CASE WHEN cp.id_material  = '' THEN cp.importe END)",
          "SUM(CASE WHEN cp.id_material  = '' OR cp.id_material IN (" + SERV_SQL + ") THEN cp.importe END)", 'metaDe ventaServicio');
  rep(sv, "    FROM cotizacion_partidas cp\n    JOIN cotizaciones c ON c.id = cp.id_cotizacion\n    WHERE c.id_proyecto=? AND c.estatus='Autorizada' AND cp.id_material <> ''",
          "    FROM cotizacion_partidas cp\n    JOIN cotizaciones c ON c.id = cp.id_cotizacion\n    WHERE c.id_proyecto=? AND c.estatus='Autorizada' AND cp.id_material <> '' AND cp.id_material NOT IN (" + SERV_SQL + ")", 'comparativoCompras.cotizado');
  rep(sv, "    FROM cotizacion_partidas cp JOIN cotizaciones c ON c.id = cp.id_cotizacion\n    WHERE c.id_proyecto=? AND c.estatus='Autorizada' AND cp.id_material <> ''\n    GROUP BY cp.id_material`).all(idProyecto);",
          "    FROM cotizacion_partidas cp JOIN cotizaciones c ON c.id = cp.id_cotizacion\n    WHERE c.id_proyecto=? AND c.estatus='Autorizada' AND cp.id_material <> '' AND cp.id_material NOT IN (" + SERV_SQL + ")\n    GROUP BY cp.id_material`).all(idProyecto);", 'datosDeProyecto.cotizado');
  /* Alta de producto: hay que decir si es material o servicio */
  rep(sv, "api.crearProducto = (token, d) => {\n  const u = exigir(token);",
          "api.crearProducto = (token, d) => {\n  const u = exigir(token);\n  if (d.esServicio === undefined || d.esServicio === null || d.esServicio === '') throw new Error('Indica si es Material o Servicio.');", 'crearProducto');
  sv.s = sv.s.replace("api.crearProducto = (token, d) => {", () => "/* " + MARCA + " */\napi.crearProducto = (token, d) => {");
  if (!errores.length) { try { new vm.Script(Module.wrap(sv.s)); } catch (e) { errores.push('server.js quedaría con error de sintaxis: ' + e.message); } }
  cambios.push(sv);
}

/* ═════════════ public/almacen.html ═════════════ */
const al = leer('public/almacen.html');
if (al && !al.s.includes(MARCA)) {
  repRe(al, /<div class="field"><label[^>]*><input type="checkbox" id="p_serv"[^>]*>[^\n]*?<\/label><\/div>/g,
    '<div class="field"><!-- ' + MARCA + ' --><label>Tipo <span class="opt">· obligatorio</span></label><select id="p_serv"><option value="">Elige: ¿es material o servicio?</option><option value="0">Material (se compra y se almacena)</option><option value="1">Servicio / mano de obra (no se almacena)</option></select></div>', 'casilla Servicio');
  rep(al, "var _sv=document.getElementById('p_serv');if(_sv)_sv.checked=false;", "var _sv=document.getElementById('p_serv');if(_sv)_sv.value='';", 'limpiarForm');
  rep(al, "var _sv=document.getElementById('p_serv');if(_sv)_sv.checked=!!p.esServicio;", "var _sv=document.getElementById('p_serv');if(_sv)_sv.value=p.esServicio?'1':'0';", 'editarProd');
  rep(al, "esServicio:!!(document.getElementById('p_serv')||{}).checked};", "esServicio:(document.getElementById('p_serv')||{}).value==='1'};", 'guardarProducto.esServicio');
  rep(al, "guardarProducto(){var nombre=document.getElementById('p_nombre').value.trim();if(!nombre){alert('Escribe la descripción.');return;}",
          "guardarProducto(){var nombre=document.getElementById('p_nombre').value.trim();if(!nombre){alert('Escribe la descripción.');return;}\n    if((document.getElementById('p_serv')||{}).value===''){alert('Indica si es Material o Servicio.');return;}", 'guardarProducto.valida');
  rep(al, "function okPNew(r){restP();var p=r.producto;PRODL.unshift(p);renderProd();\n    MAT[p.id]=",
          "function okPNew(r){restP();var p=r.producto;PRODL.unshift(p);renderProd();\n    if(p.esServicio){cerrarForm();toast('Servicio agregado al catálogo: '+p.id);return;}\n    MAT[p.id]=", 'okPNew');
  rep(al, "var i=PRODL.map(function(x){return x.id;}).indexOf(r.id);if(i>=0)PRODL[i]=p;",
          "var i=PRODL.map(function(x){return x.id;}).indexOf(r.id);if(i>=0)PRODL[i]=p;if(p.esServicio&&MAT[p.id])delete MAT[p.id];", 'okPEdit');
  rep(al, '<div class="field"><select id="pcat"',
          '<div class="field"><select id="ptipo" onchange="renderProd()" title="Filtrar por tipo"><option value="0">Materiales</option><option value="1">Servicios / mano de obra</option><option value="">Todos</option></select></div><div class="field"><select id="pcat"', 'filtro de tipo');
  rep(al, "var arr=PRODL.filter(function(p){return !q||p.nombre.sa().indexOf(q)>=0||String(p.codigo).indexOf(q)>=0;});",
          "var tp=(document.getElementById('ptipo')||{}).value;\n    var arr=PRODL.filter(function(p){if(tp==='0'&&p.esServicio)return false;if(tp==='1'&&!p.esServicio)return false;return !q||p.nombre.sa().indexOf(q)>=0||String(p.codigo).indexOf(q)>=0;});", 'renderProd0');
  rep(al, "<span class=\"tag\">'+(p.categoria||", "'+(p.esServicio?'<span class=\"tag\" style=\"background:#dff0f6;color:#1f6f8b\">servicio</span>':'')+'<span class=\"tag\">'+(p.categoria||", 'etiqueta servicio');
  if (!errores.length) {
    const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
    while ((m = re.exec(al.s))) { i++; try { new vm.Script(m[1]); } catch (e) { errores.push('almacen.html: el script #' + i + ' quedaría con error: ' + e.message); } }
  }
  cambios.push(al);
}

/* ═════════════ public/inventario.html ═════════════ */
const iv = leer('public/inventario.html');
if (iv && !iv.s.includes(MARCA)) {
  rep(iv, "['servicio','Servicios',c.servicios],", "/* " + MARCA + ": los servicios ya no se listan en Inventario */", 'chip Servicios');
  if (!errores.length) {
    const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
    while ((m = re.exec(iv.s))) { i++; try { new vm.Script(m[1]); } catch (e) { errores.push('inventario.html: script #' + i + ' con error: ' + e.message); } }
  }
  cambios.push(iv);
}

/* ═════════════ public/cotizacion.html ═════════════ */
const ct = leer('public/cotizacion.html');
if (ct && !ct.s.includes(MARCA)) {
  /* 1) partidas nuevas: preguntar el tipo */
  rep(ct, "function addManual(bi){\n  var q = (bloques[bi].q||'').trim();\n  bloques[bi].partidas.push({ marca:'', modelo:'', descripcion:q||'Partida nueva', unidad:'PZA',\n    claveSat:'', cantidad:1, precio:0, costo:0, manual:true });\n  bloques[bi].q=''; render();\n}",
`/* ${MARCA}: toda partida nueva pregunta si es Material o Servicio (mano de obra) */
function pideTipo(cb){
  var m = document.createElement('div'); m.id = 'tipoModal';
  m.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(10,14,20,.55);display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML = '<div style="background:var(--sup);color:var(--texto);border:1px solid var(--linea);border-radius:14px;box-shadow:var(--s3);max-width:430px;width:100%;padding:20px">' +
    '<div style="font-weight:800;font-size:16px;margin-bottom:4px">¿Qué es esta partida?</div>' +
    '<div style="color:var(--texto-2);font-size:12.5px;margin-bottom:14px">Se usa para separar la utilidad y para que la mano de obra no llegue al almacén.</div>' +
    '<button class="btn sec" id="tpMat" style="display:block;width:100%;text-align:left;margin-bottom:8px;padding:12px 14px">📦 Material<br><span style="font-weight:500;font-size:11.5px;opacity:.9">Se compra y se almacena. Entra al comparativo de compras.</span></button>' +
    '<button class="btn sec" id="tpSrv" style="display:block;width:100%;text-align:left;margin-bottom:10px;padding:12px 14px">🛠️ Servicio / mano de obra<br><span style="font-weight:500;font-size:11.5px;color:var(--texto-2)">Se ejecuta, no se compra. No aparece en Almacén.</span></button>' +
    '<button class="btn sec" id="tpNo" style="width:100%">Cancelar</button></div>';
  document.body.appendChild(m);
  function cierra(t){ m.remove(); if (t) cb(t); }
  m.querySelector('#tpMat').onclick = function(){ cierra('material'); };
  m.querySelector('#tpSrv').onclick = function(){ cierra('servicio'); };
  m.querySelector('#tpNo').onclick = function(){ cierra(null); };
  m.addEventListener('click', function(e){ if (e.target === m) cierra(null); });
}
function addManual(bi){
  var q = (bloques[bi].q||'').trim();
  pideTipo(function(t){
    bloques[bi].partidas.push({ marca:'', modelo:'', descripcion:q||'Partida nueva', unidad:(t==='servicio'?'SERV':'PZA'),
      claveSat:'', cantidad:1, precio:0, costo:0, manual:true, tipoNuevo:t, esServicio:(t==='servicio') });
    bloques[bi].q=''; render();
  });
}
function cambiaTipo(bi,pi,t){
  var p = bloques[bi].partidas[pi]; p.tipoNuevo = t; p.esServicio = (t==='servicio');
  if (t==='servicio' && (!p.unidad || p.unidad==='PZA')) p.unidad = 'SERV';
  if (t==='material' && p.unidad==='SERV') p.unidad = 'PZA';
  render();
}
function avisoManual(bi,pi,p){
  var srv = (p.tipoNuevo === 'servicio');
  var chips = '<span style="display:inline-flex;gap:4px">' +
    '<button class="btn mini ' + (srv ? 'sec' : 'pri') + '" onclick="cambiaTipo('+bi+','+pi+',\\'material\\')">Material</button>' +
    '<button class="btn mini ' + (srv ? 'pri' : 'sec') + '" onclick="cambiaTipo('+bi+','+pi+',\\'servicio\\')">Servicio</button></span>';
  return '<div class="avisoManual">' + chips +
    '<span>' + (srv
      ? 'Cuenta como <b>mano de obra</b>: no entra al almacén ni al comparativo de compras.'
      : '⚠️ Material fuera del catálogo: guárdalo para que entre al almacén y al comparativo de compras.') + '</span>' +
    '<button class="btn verde mini" style="margin-left:auto;white-space:nowrap" onclick="guardarEnCatalogo('+bi+','+pi+')">＋ Guardar en catálogo como ' + (srv ? 'servicio' : 'material') + '</button></div>';
}`, 'addManual');
  /* 2) aviso de la partida manual */
  rep(ct, "          '<div class=\"avisoManual\">' +\n            '<span>⚠️</span>' +\n            '<span>No está en el catálogo, así que cuenta como <b>mano de obra</b> y no entrará al comparativo de compras.</span>' +\n            '<button class=\"btn verde mini\" style=\"margin-left:auto;white-space:nowrap\" onclick=\"guardarEnCatalogo('+bi+','+pi+')\">＋ Guardar en catálogo</button>' +\n          '</div>' +",
          "          avisoManual(bi,pi,p) +", 'aviso de partida manual');
  /* 3) guardar en catálogo con su tipo */
  rep(ct, "costo: p.costo, precioVenta: p.precio, claveSat: p.claveSat || ''", "costo: p.costo, precioVenta: p.precio, claveSat: p.claveSat || '', esServicio: (p.tipoNuevo === 'servicio')", 'crearProducto desde cotización');
  rep(ct, "p.idMaterial = r.id;", "p.idMaterial = r.id; p.esServicio = (p.tipoNuevo === 'servicio');", 'idMaterial = r.id');
  rep(ct, "unidad:p.unidad, claveSat:p.claveSat, precioVenta:p.precio, costo:p.costo });", "unidad:p.unidad, claveSat:p.claveSat, precioVenta:p.precio, costo:p.costo, esServicio:!!p.esServicio });", 'CATALOGO.push');
  /* 4) partidas del catálogo que son servicio */
  rep(ct, "var servicio = !p.idMaterial;", "var servicio = !p.idMaterial || !!p.esServicio;", 'servicio en fila');
  rep(ct, "unidad:p.unidad, claveSat:p.claveSat, cantidad:1, precio:p.precioVenta, costo:p.costo });", "unidad:p.unidad, claveSat:p.claveSat, cantidad:1, precio:p.precioVenta, costo:p.costo, esServicio:!!p.esServicio });", 'addp');
  rep(ct, "return '<div onclick=\"addp('+bi+','+gi+')\"><b>'+esc(p.marca)+'</b> '", "return '<div onclick=\"addp('+bi+','+gi+')\">'+(p.esServicio?'<span class=\"pill info\">servicio</span> ':'')+'<b>'+esc(p.marca)+'</b> '", 'buscador');
  /* 5) al abrir una cotización guardada */
  rep(ct, "precio:p.precio||0, costo:p.costo||0, manual:!p.idMaterial };", "precio:p.precio||0, costo:p.costo||0, manual:!p.idMaterial, esServicio:!!p.esServicio, tipoNuevo:(p.idMaterial ? '' : 'servicio') };", 'abrirCot');
  /* 6) aviso al guardar con materiales fuera del catálogo */
  rep(ct, "if (!bloques.length) { alert('Agrega al menos un bloque con partidas.'); return; }",
          "if (!bloques.length) { alert('Agrega al menos un bloque con partidas.'); return; }\n  var sinCat = 0; bloques.forEach(function(b){ b.partidas.forEach(function(p){ if (p.manual && p.tipoNuevo === 'material') sinCat++; }); });\n  if (sinCat && !confirm('Hay ' + sinCat + ' material(es) que no están en el catálogo. Se guardarán, pero se tratarán como mano de obra: no entrarán al almacén ni al comparativo de compras.\\n\\n¿Guardar así?')) return;", 'guardar: aviso');
  if (!errores.length) {
    const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
    while ((m = re.exec(ct.s))) { i++; try { new vm.Script(m[1]); } catch (e) { errores.push('cotizacion.html: script #' + i + ' con error: ' + e.message); } }
  }
  cambios.push(ct);
}

/* ═════════════ Servicios ya colados en el catálogo ═════════════ */
let Database = null, dbInfo = null;
try { Database = require(path.join(base, 'node_modules', 'better-sqlite3')); } catch (e) { try { Database = require('better-sqlite3'); } catch (e2) {} }
const fDb = path.join(base, 'datos.db');
let marcar = [], revisar = [];
if (Database && fs.existsSync(fDb)) {
  try {
    const db = new Database(fDb, { readonly: true });
    const mov = (id) => db.prepare("SELECT (SELECT COUNT(*) FROM entradas WHERE id_material=?) + (SELECT COUNT(*) FROM salidas WHERE id_material=?) + (SELECT COUNT(*) FROM reporte_materiales WHERE id_material=?) n").get(id, id, id).n;
    db.prepare("SELECT id,nombre FROM materiales WHERE COALESCE(es_servicio,0)=0").all().forEach(m => {
      const n = String(m.nombre || '').trim();
      const sinMov = mov(m.id) === 0;
      if (/^MANO DE OBRA/i.test(n) && sinMov) marcar.push(m);
      else if (/^(MANO DE OBRA|SERVICIO|INSTALACI[OÓ]N|CONFIGURACI[OÓ]N|PROGRAMACI[OÓ]N|VISITA|DESMONTAJE|MANTENIMIENTO|PUESTA EN MARCHA|CAPACITACI[OÓ]N)/i.test(n)) revisar.push(Object.assign({ movimientos: !sinMov }, m));
    });
    db.close();
  } catch (e) { dbInfo = 'No pude revisar datos.db: ' + e.message; }
}

if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }
const resumenDb = () => (marcar.length ? '\nSe marcarían como SERVICIO (sin movimientos):\n' + marcar.map(m => '  ' + m.id + '  ' + String(m.nombre).slice(0, 70)).join('\n') : '\n(ningún material "MANO DE OBRA…" por marcar)') +
  (revisar.length ? '\nParecen servicios pero NO los toco (revísalos en Productos → editar → Tipo):\n' + revisar.map(m => '  ' + m.id + '  ' + String(m.nombre).slice(0, 70) + (m.movimientos ? '   [tiene movimientos]' : '')).join('\n') : '') + (dbInfo ? '\n' + dbInfo : '');
if (!cambios.length && !marcar.length) { console.log('Ya estaba aplicado. Nada que hacer.' + resumenDb()); process.exit(0); }
if (SIM) { console.log('SIMULACIÓN OK: se modificarían ' + (cambios.map(a => path.basename(a.f)).join(', ') || '(archivos ya aplicados)') + '. No se escribió nada.' + resumenDb()); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
cambios.forEach(a => { fs.copyFileSync(a.f, a.f + '.backup-tipocat-' + sello); fs.writeFileSync(a.f, a.s); });
if (marcar.length && Database) {
  const dir = path.join(base, 'respaldos'); fs.mkdirSync(dir, { recursive: true });
  const resp = path.join(dir, 'antes-tipo-catalogo-' + sello + '.db');
  const ro = new Database(fDb, { readonly: true }); ro.exec("VACUUM INTO '" + resp.replace(/'/g, "''") + "'"); ro.close();
  const db = new Database(fDb); db.pragma('busy_timeout = 15000');
  db.transaction(() => { const u = db.prepare('UPDATE materiales SET es_servicio=1 WHERE id=?'); marcar.forEach(m => u.run(m.id)); })();
  db.close();
  console.log('Respaldo de la base: ' + resp);
}
console.log('APLICADO en ' + (cambios.map(a => path.basename(a.f)).join(', ') || '(sin cambios de archivos)') + '. Respaldos: *.backup-tipocat-' + sello + resumenDb() +
  '\nAhora: pm2 restart orange   y en el navegador Ctrl+F5.');
