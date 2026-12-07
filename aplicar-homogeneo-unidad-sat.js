/* aplicar-homogeneo-unidad-sat.js — UNIDAD y CLAVE SAT homogéneas en todo el sistema (el catálogo manda).
 *  · Una sola lista de unidades CON su clave SAT de unidad: PIEZA=H87, SERVICIO=E48, LOTE=XLT, BOBINA=XBB, METRO LINEAL=LM, CAJA=XBX, JUEGO=SET, ROLLO=XRO, BOLSA=XBG
 *    (las 4 últimas son las estándar; si tu contador usa otra, se corrige en la tabla `unidades`, columna clave_sat).
 *  · Productos: unidad obligatoria (de la lista) y clave SAT obligatoria de 8 dígitos en MATERIALES (en servicios es opcional). Servicio sin unidad = SERVICIO.
 *  · Cotizador: la unidad y la clave SAT de una partida ligada a un producto SIEMPRE salen del catálogo (ya no se editan en la cotización).
 *    Partida nueva: unidad se elige de la lista, y para guardarla en el catálogo (material) pide la clave SAT.
 *  · Almacén: "Agregar nueva unidad" pide su clave SAT (solo administrador).
 *  · Datos: PZA/Pieza/PIEZA -> PIEZA, SERV -> SERVICIO, etc. en productos; limpia espacios/caracteres invisibles de las claves SAT; saca de la clave los valores que no son
 *    clave (p.ej. números de parte). Las COTIZACIONES YA GUARDADAS no se tocan (documentos ya emitidos): se actualizan solo si las reabres y guardas.
 *  · Crea pendientes-catalogo-<sello>.csv con los productos a los que les falta unidad o clave SAT.
 * node aplicar-homogeneo-unidad-sat.js [--simular] [carpeta-del-servidor]    luego: pm2 restart orange  +  Ctrl+F5
 * Toca server.js, public/almacen.html, public/cotizacion.html, datos.db (+ generar-cotizacion-sat.py si existe). Respaldos *.backup-homog-<sello> y respaldos/antes-homogeneo-<sello>.db.
 * Aborta sin cambiar nada si algo no coincide. Requiere aplicar-catalogo-tipo.js ya aplicado. Idempotente. */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const args = process.argv.slice(2);
const SIM = args.includes('--simular');
const base = path.resolve(args.filter(a => !a.startsWith('--'))[0] || '.');
const MARCA = 'unidades-homogeneas-v1';
const errores = [], cambios = [];
function leer(rel, opcional) { const f = path.join(base, rel); if (!fs.existsSync(f)) { if (!opcional) errores.push('FALTA ' + f); return null; } return { f, rel, s: fs.readFileSync(f, 'utf8') }; }
function rep(a, v, n, et) { const c = a.s.split(v).length - 1; if (c !== 1) { errores.push(a.rel + ': "' + et + '" aparece ' + c + ' veces (debe ser 1)'); return; } a.s = a.s.replace(v, () => n); }

const UNIDADES_BASE = [['PIEZA', 'H87'], ['SERVICIO', 'E48'], ['LOTE', 'XLT'], ['BOBINA', 'XBB'], ['METRO LINEAL', 'LM'], ['CAJA', 'XBX'], ['JUEGO', 'SET'], ['ROLLO', 'XRO'], ['BOLSA', 'XBG']];
const ALIAS = { PZA: 'PIEZA', PZ: 'PIEZA', PZAS: 'PIEZA', PIEZAS: 'PIEZA', SERV: 'SERVICIO', SERVICIOS: 'SERVICIO', MTS: 'METRO LINEAL', MT: 'METRO LINEAL', M: 'METRO LINEAL', METRO: 'METRO LINEAL', METROS: 'METRO LINEAL', LOTES: 'LOTE', BOBINAS: 'BOBINA', CAJAS: 'CAJA', JUEGOS: 'JUEGO', ROLLOS: 'ROLLO', BOLSAS: 'BOLSA' };
const CANON = new Set(UNIDADES_BASE.map(x => x[0]));
const limpiaSat = s => String(s == null ? '' : s).replace(/[​-‍⁠﻿\s]/g, '');
const canonUni = u => { const k = String(u || '').trim().replace(/\.$/, '').toUpperCase(); if (!k) return ''; const w = ALIAS[k] || k; return CANON.has(w) ? w : ''; };

/* ═════════════ server.js ═════════════ */
const sv = leer('server.js');
if (sv && !sv.s.includes(MARCA)) {
  const HELP = `/* ${MARCA}: unidad y clave SAT homogéneas */
try { db.exec('ALTER TABLE unidades ADD COLUMN clave_sat TEXT'); } catch (e) { /* ya existe */ }
const _UNIDADES_BASE = ${JSON.stringify(UNIDADES_BASE)};
_UNIDADES_BASE.forEach(([n, k]) => {
  db.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)').run(n);
  db.prepare("UPDATE unidades SET clave_sat=? WHERE nombre=? AND COALESCE(clave_sat,'')=''").run(k, n);
});
db.prepare("DELETE FROM unidades WHERE nombre<>upper(nombre) AND upper(nombre) IN (SELECT nombre FROM unidades)").run();
const _ALIAS_UNI = ${JSON.stringify(ALIAS)};
function _limpiaSat(s) { return String(s == null ? '' : s).replace(/[\\u200B-\\u200D\\u2060\\uFEFF\\s]/g, ''); }
function _unidadCanon(u) {
  const k = String(u || '').trim().replace(/\\.$/, '').toUpperCase(); if (!k) return '';
  const w = _ALIAS_UNI[k] || k;
  const r = db.prepare('SELECT nombre FROM unidades WHERE upper(nombre)=? ORDER BY (nombre=upper(nombre)) DESC').get(w);
  return r ? r.nombre : '';
}
/* unidad y clave SAT de una partida: si está ligada a un producto, MANDA el catálogo */
function _catUS(idMaterial, unidad, claveSat) {
  let uni = _unidadCanon(unidad) || String(unidad || '').trim(), sat = _limpiaSat(claveSat);
  if (idMaterial) {
    const m = db.prepare('SELECT unidad,clave_sat FROM materiales WHERE id=?').get(idMaterial);
    if (m) { const c = _unidadCanon(m.unidad); if (c) uni = c; const s = _limpiaSat(m.clave_sat); if (s) sat = s; }
  }
  return { unidad: uni || 'PIEZA', claveSat: sat };
}
function _validaProducto(d, id) {
  d = Object.assign({}, d || {});
  let serv = d.esServicio;
  if ((serv === undefined || serv === null || serv === '') && id) { const r = db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(id); if (r) serv = !!r.es_servicio; }
  if (serv === undefined || serv === null || serv === '') return d;  /* el tipo lo exige crearProducto */
  serv = (serv === true || serv === 1 || serv === '1' || serv === 'true');
  let uni = _unidadCanon(d.unidad);
  if (!uni && serv) uni = _unidadCanon('SERVICIO');
  if (!uni) throw new Error('Elige la unidad de la lista (ahí está su clave SAT de unidad).');
  const sat = _limpiaSat(d.claveSat);
  if (!serv && !/^\\d{8}$/.test(sat)) throw new Error('La clave SAT es obligatoria en materiales (8 dígitos).');
  if (serv && sat && !/^\\d{8}$/.test(sat)) throw new Error('La clave SAT debe tener 8 dígitos.');
  d.unidad = uni; d.claveSat = sat; return d;
}
`;
  rep(sv, 'api.crearProducto = (token, d) => {', HELP + 'api.crearProducto = (token, d) => {\n  d = _validaProducto(d, null);', 'crearProducto');
  rep(sv, 'api.actualizarProducto = (token, id, d) => {', 'api.actualizarProducto = (token, id, d) => {\n  d = _validaProducto(d, id);', 'actualizarProducto');
  rep(sv, 'descripcion: p.descripcion, unidad: p.unidad, cantidad: p.cantidad,', 'descripcion: p.descripcion, unidad: _catUS(p.id_material, p.unidad, p.clave_sat).unidad, cantidad: p.cantidad,', 'getCotizacion unidad');
  rep(sv, 'precio: p.precio, costo: p.costo, claveSat: p.clave_sat\n', 'precio: p.precio, costo: p.costo, claveSat: _catUS(p.id_material, p.unidad, p.clave_sat).claveSat\n', 'getCotizacion clave SAT');
  rep(sv, "p.unidad || 'PZA', cant, precio, Number(p.costo) || 0,", "_catUS(p.idMaterial, p.unidad, p.claveSat).unidad, cant, precio, Number(p.costo) || 0,", 'guardar unidad');
  rep(sv, "redondea(cant * precio), p.claveSat || '');", "redondea(cant * precio), _catUS(p.idMaterial, p.unidad, p.claveSat).claveSat);", 'guardar clave SAT');
  rep(sv, 'folio: siguienteFolioCot(),\n    productos,', "folio: siguienteFolioCot(),\n    productos,\n    unidades: db.prepare('SELECT nombre, clave_sat claveSat FROM unidades ORDER BY nombre').all(),", 'getDatosCotizacion unidades');
  rep(sv, "api.agregarUnidad = (token, nombre) => { exigir(token); db.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)').run(String(nombre).trim()); return String(nombre).trim(); };",
`api.agregarUnidad = (token, nombre, claveSat) => {
  const u = exigir(token);
  if (!(u.accesos && u.accesos.personal)) throw new Error('Solo el administrador puede dar de alta una unidad nueva (necesita su clave SAT).');
  const n = String(nombre || '').trim().toUpperCase(), k = String(claveSat || '').trim().toUpperCase();
  if (!n) throw new Error('Escribe el nombre de la unidad.');
  if (!/^[A-Z0-9]{2,3}$/.test(k)) throw new Error('La clave SAT de la unidad lleva 2 o 3 caracteres (ej. H87, E48, LM).');
  db.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)').run(n);
  db.prepare("UPDATE unidades SET clave_sat=? WHERE nombre=? AND COALESCE(clave_sat,'')=''").run(k, n);
  return n;
};`, 'agregarUnidad');
  /* Excel de Consultas (si está instalado): clave de unidad y SAT del catálogo */
  if (sv.s.includes('consultas-excel-sat-v1')) {
    rep(sv, "    let sat = String(p.clave_sat || '').trim();\n    if (!sat && p.id_material) { const m = db.prepare('SELECT clave_sat FROM materiales WHERE id=?').get(p.id_material); sat = String((m && m.clave_sat) || '').trim(); }\n    return { cantidad: Number(p.cantidad) || 0, claveSat: sat, unidad: p.unidad || '', descripcion: p.descripcion || '', precio: Number(p.precio) || 0 };",
`    const _cu = _catUS(p.id_material, p.unidad, p.clave_sat);
    const _ku = db.prepare('SELECT clave_sat FROM unidades WHERE nombre=?').get(_cu.unidad);
    return { cantidad: Number(p.cantidad) || 0, claveSat: _cu.claveSat, unidad: _cu.unidad, claveUnidad: String((_ku && _ku.clave_sat) || '').trim(), descripcion: p.descripcion || '', precio: Number(p.precio) || 0 };`, 'Excel de Consultas');
  }
  if (!errores.length) { try { new vm.Script(Module.wrap(sv.s)); } catch (e) { errores.push('server.js quedaría con error de sintaxis: ' + e.message); } }
  cambios.push(sv);
}

/* ═════════════ public/almacen.html ═════════════ */
const al = leer('public/almacen.html');
if (al && !al.s.includes(MARCA)) {
  if (!al.s.includes('p_serv')) errores.push('almacen.html: primero aplica aplicar-catalogo-tipo.js');
  rep(al, '<label>Clave SAT <span class="opt">· opcional</span></label>', '<label>Clave SAT <span class="opt">· obligatoria en materiales</span></label>', 'etiqueta clave SAT');
  rep(al, "    if((document.getElementById('p_serv')||{}).value===''){alert('Indica si es Material o Servicio.');return;}",
`    if((document.getElementById('p_serv')||{}).value===''){alert('Indica si es Material o Servicio.');return;}
    /* ${MARCA} */
    var _esS=(document.getElementById('p_serv')||{}).value==='1';
    var _uv=document.getElementById('p_uni').value;
    if(!_esS&&(!_uv||_uv==='__new__')){alert('Elige la unidad.');return;}
    var _sat=document.getElementById('p_sat').value.replace(/[\\u200B-\\u200D\\u2060\\uFEFF\\s]/g,'');
    if(!_esS&&!/^\\d{8}$/.test(_sat)){alert('La clave SAT es obligatoria en materiales (8 dígitos).');return;}
    if(_esS&&_sat&&!/^\\d{8}$/.test(_sat)){alert('La clave SAT debe tener 8 dígitos.');return;}
    document.getElementById('p_sat').value=_sat;`, 'validación al guardar producto');
  rep(al, "var n=prompt('Nueva '+tipo+':');if(!n){s.value='';return;}n=n.trim();if(!n){s.value='';return;}",
          "var n=prompt('Nueva '+tipo+':');if(!n){s.value='';return;}n=n.trim();if(!n){s.value='';return;}\n    var k='';if(tipo==='unidad'){k=prompt('Clave SAT de la unidad (ej. H87 pieza, E48 servicio, LM metro, XBX caja):');if(!k||!k.trim()){s.value='';return;}k=k.trim();}", 'prompt de unidad nueva');
  rep(al, '[fn](TOKEN,n);}', '[fn](TOKEN,n,k);}', 'llamada de unidad nueva');
  if (!errores.length) { const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0; while ((m = re.exec(al.s))) { i++; try { new vm.Script(m[1]); } catch (e) { errores.push('almacen.html script #' + i + ': ' + e.message); } } }
  cambios.push(al);
}

/* ═════════════ public/cotizacion.html ═════════════ */
const ct = leer('public/cotizacion.html');
if (ct && !ct.s.includes(MARCA)) {
  rep(ct, "var FOLIO='COT-…', CLIENTES=[], CATALOGO=[],", "var UNIDADES=[]; /* " + MARCA + " */\nvar FOLIO='COT-…', CLIENTES=[], CATALOGO=[],", 'variables');
  rep(ct, 'CATALOGO = res.productos || [];', 'CATALOGO = res.productos || []; UNIDADES = res.unidades || [];', 'carga de unidades');
  rep(ct, `'<input class="txt" type="text" value="'+esc(p.unidad)+'" placeholder="Unidad" onchange="setP('+bi+','+pi+',\\'unidad\\',this.value)" style="flex:0 0 82px">' +`, 'selUni(bi,pi,p) +', 'campo unidad');
  rep(ct, 'function setP(bi,pi,campo,val){',
`/* ${MARCA}: la unidad se elige de la lista (misma que Almacén) */
function selUni(bi,pi,p){
  var A={PZA:'PIEZA',PZ:'PIEZA',PZAS:'PIEZA',PIEZAS:'PIEZA',SERV:'SERVICIO',SERVICIOS:'SERVICIO',MTS:'METRO LINEAL',MT:'METRO LINEAL',M:'METRO LINEAL',METRO:'METRO LINEAL',METROS:'METRO LINEAL'};
  var cur=String(p.unidad||'').trim().toUpperCase(),want=A[cur]||cur,hit=false;
  var h='<select class="txt" title="Unidad (con su clave SAT)" onchange="setP('+bi+','+pi+',\\'unidad\\',this.value)" style="flex:0 0 136px"><option value="">Unidad…</option>';
  UNIDADES.forEach(function(u){var sel=u.nombre.toUpperCase()===want;if(sel)hit=true;h+='<option value="'+esc(u.nombre)+'"'+(sel?' selected':'')+'>'+esc(u.nombre)+(u.claveSat?' · '+esc(u.claveSat):'')+'</option>';});
  if(cur&&!hit)h=h.replace('<option value="">Unidad…</option>','<option value="">Unidad…</option><option value="'+esc(p.unidad)+'" selected>'+esc(p.unidad)+'</option>');
  return h+'</select>';
}
function setP(bi,pi,campo,val){`, 'setP');
  rep(ct, "  if (!nombre) { alert('Escribe la descripción antes de guardarlo en el catálogo.'); return; }",
`  if (!nombre) { alert('Escribe la descripción antes de guardarlo en el catálogo.'); return; }
  var _satC = String(p.claveSat||'').replace(/[\\u200B-\\u200D\\u2060\\uFEFF\\s]/g,'');
  if (p.tipoNuevo !== 'servicio' && !/^\\d{8}$/.test(_satC)) { alert('Para guardarlo en el catálogo, la clave SAT es obligatoria (8 dígitos).'); return; }
  if (!p.unidad) { alert('Elige la unidad.'); return; }
  p.claveSat = _satC;`, 'guardar en catálogo');
  /* si está instalada la casilla editable de clave SAT en partidas guardadas, se bloquea: se corrige en el catálogo */
  if (ct.s.includes('clave-sat-editable-v1')) {
    rep(ct, `  return '<input class="txt" type="text" value="'+esc(p.claveSat||'')+'" placeholder="Clave SAT" title="Clave SAT (producto o servicio)" onchange="setP('+bi+','+pi+',\\'claveSat\\',this.value)" style="display:inline-block;width:110px;padding:2px 6px;font-size:11px;height:auto">';`,
            `  return 'SAT ' + esc(p.claveSat||'—');`, 'bloqueo de clave SAT');
  }
  if (!errores.length) { const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0; while ((m = re.exec(ct.s))) { i++; try { new vm.Script(m[1]); } catch (e) { errores.push('cotizacion.html script #' + i + ': ' + e.message); } } }
  cambios.push(ct);
}

/* ═════════════ generar-cotizacion-sat.py (si existe) ═════════════ */
const py = leer('generar-cotizacion-sat.py', true);
if (py && !py.s.includes('claveUnidad')) {
  rep(py, "    uni = UNIDADES.get(str(p.get('unidad') or '').strip().upper().rstrip('.'), '')", "    uni = str(p.get('claveUnidad') or '').strip().upper() or UNIDADES.get(str(p.get('unidad') or '').strip().upper().rstrip('.'), '')", 'Python: clave de unidad');
  cambios.push(py);
}

/* ═════════════ datos.db ═════════════ */
let plan = null;
const fdb = path.join(base, 'datos.db');
let Database = null;
if (fs.existsSync(fdb)) {
  try {
    Database = require(path.join(base, 'node_modules', 'better-sqlite3'));
    const d = new Database(fdb, { readonly: true });
    const mats = d.prepare('SELECT id,nombre,unidad,clave_sat,COALESCE(es_servicio,0) es_servicio FROM materiales').all();
    plan = { uni: [], sat: [], pend: [], deCot: 0 };
    /* lo último que se capturó en cotizaciones para cada producto (clave SAT de 8 dígitos y unidad conocida) */
    const dePart = {};
    d.prepare("SELECT id_material, unidad, clave_sat FROM cotizacion_partidas WHERE COALESCE(id_material,'')<>'' ORDER BY rowid").all().forEach(r => {
      const o = dePart[r.id_material] || (dePart[r.id_material] = {});
      const k = limpiaSat(r.clave_sat); if (/^\d{8}$/.test(k)) o.sat = k;
      const u = canonUni(r.unidad); if (u) o.uni = u;
    });
    mats.forEach(m => {
      const pc = dePart[m.id] || {};
      let nu = m.es_servicio && !String(m.unidad || '').trim() ? 'SERVICIO' : canonUni(m.unidad);
      if (!nu && pc.uni) { nu = pc.uni; plan.deCot++; }
      if (nu && nu !== m.unidad) plan.uni.push({ id: m.id, a: nu });
      let ns = limpiaSat(m.clave_sat);
      let valido = /^\d{8}$/.test(ns);
      if (!valido && pc.sat) { plan.sat.push({ id: m.id, a: pc.sat, deCot: true }); plan.deCot++; ns = pc.sat; valido = true; }
      else if (!valido && ns) plan.sat.push({ id: m.id, a: '', antes: m.clave_sat });
      else if (valido && ns !== m.clave_sat) plan.sat.push({ id: m.id, a: ns });
      const falta = [];
      if (!nu) falta.push('UNIDAD');
      if (!m.es_servicio && !valido) falta.push('CLAVE SAT' + (ns ? ' (había "' + ns + '", no es clave)' : ''));
      if (falta.length) plan.pend.push({ m, falta: falta.join(' + ') });
    });
    d.close();
  } catch (e) { errores.push('no pude leer datos.db: ' + e.message); }
}
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }
const hayDatos = plan && (plan.uni.length || plan.sat.length);
const resumen = plan ? '\nDatos: ' + plan.uni.length + ' productos cambian de unidad (PZA/Pieza/SERV… a la lista única), ' + plan.sat.length + ' claves SAT se limpian, se vacían por no ser clave o se traen de tus cotizaciones (' + plan.deCot + ' datos de unidad/clave tomados de cotizaciones); ' + plan.pend.length + ' productos quedan pendientes (unidad o clave SAT) -> CSV.' : '';
if (!cambios.length && !hayDatos) { console.log('Nada que cambiar (ya estaba aplicado).' + resumen); process.exit(0); }
if (SIM) { console.log('SIMULACIÓN OK. Se modificarían: ' + (cambios.map(a => path.basename(a.f)).join(', ') || '(ningún archivo de código)') + resumen + '\nNo se escribió nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
cambios.forEach(a => { fs.copyFileSync(a.f, a.f + '.backup-homog-' + sello); fs.writeFileSync(a.f, a.s); });
let msg = '';
if (plan) {
  const dir = path.join(base, 'respaldos'); fs.mkdirSync(dir, { recursive: true });
  const d = new Database(fdb);
  d.exec("VACUUM INTO '" + path.join(dir, 'antes-homogeneo-' + sello + '.db').replace(/'/g, "''") + "'");
  d.transaction(() => {
    try { d.exec('ALTER TABLE unidades ADD COLUMN clave_sat TEXT'); } catch (e) { /* ya existe */ }
    UNIDADES_BASE.forEach(([n, k]) => {
      d.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)').run(n);
      d.prepare("UPDATE unidades SET clave_sat=? WHERE nombre=? AND COALESCE(clave_sat,'')=''").run(k, n);
    });
    d.prepare("DELETE FROM unidades WHERE nombre<>upper(nombre) AND upper(nombre) IN (SELECT nombre FROM unidades)").run();
    plan.uni.forEach(c => d.prepare('UPDATE materiales SET unidad=? WHERE id=?').run(c.a, c.id));
    plan.sat.forEach(c => d.prepare('UPDATE materiales SET clave_sat=? WHERE id=?').run(c.a, c.id));
  })();
  d.close();
  const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
  const csv = '﻿id,nombre,tipo,unidad_actual,clave_sat_actual,falta\n' + plan.pend.map(p => [p.m.id, p.m.nombre, p.m.es_servicio ? 'Servicio' : 'Material', p.m.unidad, p.m.clave_sat, p.falta].map(q).join(',')).join('\n') + '\n';
  const fcsv = path.join(base, 'pendientes-catalogo-' + sello + '.csv'); fs.writeFileSync(fcsv, csv);
  msg = resumen + '\nRespaldo de la base: respaldos/antes-homogeneo-' + sello + '.db\nPendientes por capturar en Almacén: ' + path.basename(fcsv);
}
console.log('APLICADO' + (cambios.length ? ' en ' + cambios.map(a => path.basename(a.f)).join(', ') + '. Respaldos: *.backup-homog-' + sello : '') + msg + '\nAhora: pm2 restart orange   y Ctrl+F5.');
