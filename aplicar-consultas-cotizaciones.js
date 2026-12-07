/* aplicar-consultas-cotizaciones.js — Consultas: nueva pestaña "Cotizaciones / Proyectos".
 *   · Lista de cotizaciones con su proyecto (PRY-…); filtros: Todas, Autorizadas, Enviadas, Borrador, Con proyecto, Canceladas; búsqueda por folio, cliente, descripción o proyecto.
 *   · Ficha: datos de la cotización, su proyecto (estatus, TODAS las cotizaciones del proyecto, reportes y horas) y las partidas por bloque.
 *   · Precios, costos y utilidad: SOLO los ve quien tiene el módulo de Cotización (igual que en el resto del sistema). Los demás ven partidas y cantidades.
 *   · Se puede exportar a CSV con el botón Exportar de siempre.
 *   node aplicar-consultas-cotizaciones.js [--simular] [carpeta-del-servidor]     y luego: pm2 restart orange  +  Ctrl+F5
 * Toca server.js y public/consultas.html (respaldos *.backup-concot-<sello>). Revisa antes de escribir; aborta sin cambiar nada si algo no coincide. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const args = process.argv.slice(2);
const SIM = args.includes('--simular');
const base = path.resolve(args.filter(a => !a.startsWith('--'))[0] || '.');
const MARCA = 'consultas-cotizaciones-v1';
const errores = [], cambios = [];
function leer(rel) { const f = path.join(base, rel); if (!fs.existsSync(f)) { errores.push('FALTA ' + f); return null; } return { f, rel, s: fs.readFileSync(f, 'utf8') }; }
function rep(a, viejo, nuevo, et) {
  const n = a.s.split(viejo).length - 1;
  if (n !== 1) { errores.push(a.rel + ': "' + et + '" aparece ' + n + ' veces (debe ser 1)'); return; }
  a.s = a.s.replace(viejo, () => nuevo);
}

/* ═════════════ server.js ═════════════ */
const sv = leer('server.js');
if (sv && !sv.s.includes(MARCA)) {
  const API = `/* ${MARCA}: cotizaciones y proyectos para el módulo Consultas */
function _puedeVerCotConsulta(u) { return !!(u && u.accesos && (u.accesos.consultas || u.accesos.cotizacion || u.accesos.proyectos)); }
api.consultasCotizaciones = (token) => {
  const u = exigir(token);
  if (!_puedeVerCotConsulta(u)) throw new Error('No tienes acceso a Consultas.');
  const vePrecios = !!(u.accesos && u.accesos.cotizacion);
  const pry = {}; db.prepare('SELECT id,nombre,estatus FROM proyectos').all().forEach(p => pry[p.id] = p);
  const cotizaciones = db.prepare('SELECT id,fecha,cliente,descripcion,estatus,id_proyecto,total FROM cotizaciones ORDER BY fecha DESC, id DESC').all().map(c => {
    const p = c.id_proyecto ? (pry[c.id_proyecto] || {}) : {};
    return { id: c.id, fecha: c.fecha, cliente: c.cliente || '', descripcion: c.descripcion || '', estatus: c.estatus || '',
             idProyecto: c.id_proyecto || '', proyecto: p.nombre || '', proyectoEstatus: p.estatus || '',
             total: vePrecios ? (Number(c.total) || 0) : null };
  });
  return { vePrecios, cotizaciones };
};
api.detalleCotizacionConsulta = (token, id) => {
  const u = exigir(token);
  if (!_puedeVerCotConsulta(u)) throw new Error('No tienes acceso a Consultas.');
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(String(id || ''));
  if (!c) throw new Error('No encontré la cotización ' + id);
  const vePrecios = !!(u.accesos && u.accesos.cotizacion);
  const bloques = [];
  db.prepare('SELECT * FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(c.id).forEach(p => {
    let b = bloques.find(x => x.nombre === (p.bloque || ''));
    if (!b) { b = { nombre: p.bloque || '', partidas: [], subtotal: 0 }; bloques.push(b); }
    const importe = redondea((Number(p.cantidad) || 0) * (Number(p.precio) || 0));
    b.subtotal += importe;
    const mat = p.id_material ? (db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(p.id_material) || {}) : {};
    b.partidas.push({
      servicio: !p.id_material || !!mat.es_servicio,
      marca: p.marca || '', modelo: p.modelo || '', descripcion: p.descripcion || '',
      unidad: p.unidad || '', cantidad: Number(p.cantidad) || 0,
      precio: vePrecios ? (Number(p.precio) || 0) : null, importe: vePrecios ? importe : null
    });
  });
  bloques.forEach(b => { b.subtotal = vePrecios ? redondea(b.subtotal) : null; });
  let proyecto = null;
  if (c.id_proyecto) {
    const p = db.prepare('SELECT id,nombre,cliente,estatus,responsable,fecha_inicio,fecha_fin FROM proyectos WHERE id=?').get(c.id_proyecto);
    if (p) {
      const resp = (db.prepare('SELECT nombre FROM personal WHERE id=?').get(p.responsable) || {}).nombre || p.responsable || '';
      let reps = [];
      try { reps = db.prepare('SELECT hora_inicio,hora_fin FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0').all(p.id); }
      catch (e) { reps = db.prepare('SELECT hora_inicio,hora_fin FROM reportes WHERE id_proyecto=?').all(p.id); }
      let min = 0, conHoras = 0;
      reps.forEach(r => { const m = minutosTrabajados(r.hora_inicio, r.hora_fin); if (m != null) { min += m; conHoras++; } });
      proyecto = {
        id: p.id, nombre: p.nombre || '', cliente: p.cliente || '', estatus: p.estatus || '', responsable: resp,
        fechaInicio: p.fecha_inicio || '', fechaFin: p.fecha_fin || '',
        cotizaciones: db.prepare("SELECT id,estatus FROM cotizaciones WHERE id_proyecto=? AND COALESCE(estatus,'')<>'Cancelada' ORDER BY id").all(p.id),
        reportes: reps.length, minutos: conHoras ? min : null
      };
    }
  }
  return {
    id: c.id, fecha: c.fecha, cliente: c.cliente || '', atencion: c.atencion || '', ciudad: c.ciudad || '', descripcion: c.descripcion || '',
    estatus: c.estatus || '', vePrecios, proyecto,
    subtotal: vePrecios ? c.subtotal : null, iva: vePrecios ? c.iva : null, total: vePrecios ? c.total : null,
    bloques
  };
};

`;
  rep(sv, '/* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════', API + '/* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════', 'ancla del bloque de anulación');
  if (!errores.length) { try { new vm.Script(Module.wrap(sv.s)); } catch (e) { errores.push('server.js quedaría con error de sintaxis: ' + e.message); } }
  cambios.push(sv);
}

/* ═════════════ public/consultas.html ═════════════ */
const ht = leer('public/consultas.html');
if (ht && !ht.s.includes(MARCA)) {
  rep(ht, 'Órdenes de salida<span class="n" id="nSal">0</span></button>\n    </div>',
          'Órdenes de salida<span class="n" id="nSal">0</span></button>\n      <button class="pestana" role="tab" data-sec="cotizaciones" aria-selected="false">\n        Cotizaciones / Proyectos<span class="n" id="nCot">0</span></button><!-- ' + MARCA + ' -->\n    </div>', 'pestañas');
  rep(ht, 'var D = { reportes: [], reportesEl: [], entradas: [], salidas: [] };', 'var D = { reportes: [], reportesEl: [], entradas: [], salidas: [], cot: [] }, COT_PRECIOS = false;', 'D inicial');
  rep(ht, "D = { reportes: d.reportes || [], reportesEl: d.reportesEliminados || [], entradas: d.entradas || [], salidas: d.salidas || [] };",
          "D = { reportes: d.reportes || [], reportesEl: d.reportesEliminados || [], entradas: d.entradas || [], salidas: d.salidas || [], cot: D.cot || [] };", 'pinta: D');
  rep(ht, "$('nSal').textContent = D.salidas.length;", "$('nSal').textContent = D.salidas.length;\n  cargaCot();", 'pinta: contadores');
  rep(ht, "var nombre = SEC === 'reportes' ? 'reportes' : 'órdenes';", "var nombre = SEC === 'reportes' ? 'reportes' : (SEC === 'cotizaciones' ? 'cotizaciones' : 'órdenes');", 'render: nombre');
  rep(ht, "var q = SEC === 'reportes' ? 'un reporte' : 'una orden';", "var q = SEC === 'reportes' ? 'un reporte' : (SEC === 'cotizaciones' ? 'una cotización' : 'una orden');", 'fichaVacia');
  rep(ht, "  } else {\n    google.script.run.withSuccessHandler(pintaOrden).withFailureHandler(falla)\n      .detalleOrden(TOKEN, SEC, id);",
          "  } else if (SEC === 'cotizaciones') {\n    google.script.run.withSuccessHandler(pintaCot).withFailureHandler(falla)\n      .detalleCotizacionConsulta(TOKEN, id);\n  } else {\n    google.script.run.withSuccessHandler(pintaOrden).withFailureHandler(falla)\n      .detalleOrden(TOKEN, SEC, id);", 'elegir');
  rep(ht, "function S(){ return SECCIONES[SEC]; }",
`/* ${MARCA}: sección Cotizaciones / Proyectos */
var EST_COT = { 'Autorizada':'ok', 'Enviada':'info', 'Borrador':'gris', 'Rechazada':'mal', 'Cancelada':'mal' };
function pillCot(e){ return '<span class="pill ' + (EST_COT[e] || 'gris') + '">' + esc(e || '—') + '</span>'; }
SECCIONES.cotizaciones = {
  lista: function(){ return D.cot; },
  buscar: 'Buscar por folio, cliente, descripción o proyecto…',
  columnas: function(){
    return '<tr><th>Cotización</th><th class="ocultaChico">Fecha</th><th>Cliente</th><th class="ocultaMini">Descripción</th>' +
           '<th class="ocultaMini">Proyecto</th>' + (COT_PRECIOS ? '<th class="num ocultaChico">Total</th>' : '') + '</tr>';
  },
  fila: function(c){
    return '<td><span class="folio">' + esc(c.id) + '</span> ' + pillCot(c.estatus) + '</td>' +
           '<td class="fecha ocultaChico">' + esc(dia(c.fecha)) + '</td>' +
           '<td>' + esc(c.cliente || '—') + '</td>' +
           '<td class="ocultaMini">' + esc(c.descripcion || '—') + '</td>' +
           '<td class="ocultaMini">' + (c.idProyecto ? '<span class="folio">' + esc(c.idProyecto) + '</span><div class="sub2">' + esc(c.proyecto) + '</div>' : '—') + '</td>' +
           (COT_PRECIOS ? '<td class="num ocultaChico">' + (c.total != null ? pesos.format(c.total) : '') + '</td>' : '');
  },
  clave: function(c){ return c.id; },
  texto: function(c){ return [c.id, c.cliente, c.descripcion, c.idProyecto, c.proyecto, c.estatus].join(' '); },
  filtros: function(a){
    var n = function(f){ return a.filter(function(c){ return SECCIONES.cotizaciones.pasa(c, f); }).length; };
    return [['todos','Todas',n('todos')],['Autorizada','Autorizadas',n('Autorizada')],['Enviada','Enviadas',n('Enviada')],
            ['Borrador','Borrador',n('Borrador')],['conProyecto','Con proyecto',n('conProyecto')],['Cancelada','Canceladas',n('Cancelada')]];
  },
  pasa: function(c, f){
    if (f === 'todos') return c.estatus !== 'Cancelada';
    if (f === 'conProyecto') return !!c.idProyecto && c.estatus !== 'Cancelada';
    return c.estatus === f;
  },
  csv: function(a){
    return [['Cotizacion','Fecha','Cliente','Descripcion','Estatus','Proyecto','Nombre proyecto'].concat(COT_PRECIOS ? ['Total'] : [])]
      .concat(a.map(function(c){
        return [c.id,c.fecha,c.cliente,c.descripcion,c.estatus,c.idProyecto,c.proyecto].concat(COT_PRECIOS ? [c.total == null ? '' : c.total] : []);
      }));
  }
};
function cargaCot(){
  google.script.run.withSuccessHandler(function(r){
    D.cot = (r && r.cotizaciones) || []; COT_PRECIOS = !!(r && r.vePrecios);
    $('nCot').textContent = D.cot.filter(function(c){ return c.estatus !== 'Cancelada'; }).length;
    if (SEC === 'cotizaciones') { pintaFiltros(); render(); }
  }).withFailureHandler(function(){ $('nCot').textContent = '—'; }).consultasCotizaciones(TOKEN);
}
function pintaCot(r){
  if (!r || r.id !== ELEGIDO) return;
  var h = '<div class="fichaTop"><div class="nom">' + esc(r.id) + '</div>' +
    '<div class="meta">' + esc(dia(r.fecha)) + ' · ' + esc(r.cliente || '—') + '</div>' +
    (r.total != null ? '<div class="gran">' + pesos.format(r.total) + ' <small>total con IVA</small></div>' : '') +
    '<div class="etiquetas">' + pillCot(r.estatus) + '</div></div>';
  h += '<dl class="desglose">' +
    '<dt>Descripción</dt><dd>' + esc(r.descripcion || '—') + '</dd>' +
    (r.atencion ? '<dt>Atención</dt><dd>' + esc(r.atencion) + '</dd>' : '') +
    (r.ciudad ? '<dt>Ciudad</dt><dd>' + esc(r.ciudad) + '</dd>' : '') + '</dl>';
  if (r.proyecto) {
    var p = r.proyecto;
    h += '<div class="subtitulo">Proyecto</div><dl class="desglose">' +
      '<dt>Folio</dt><dd><span class="folio">' + esc(p.id) + '</span> ' + esc(p.nombre) + '</dd>' +
      '<dt>Estatus</dt><dd>' + esc(p.estatus || '—') + '</dd>' +
      (p.responsable ? '<dt>Responsable</dt><dd>' + esc(p.responsable) + '</dd>' : '') +
      (p.fechaInicio ? '<dt>Inicio</dt><dd>' + esc(dia(p.fechaInicio)) + (p.fechaFin ? ' → ' + esc(dia(p.fechaFin)) : '') + '</dd>' : '') +
      '<dt>Cotizaciones</dt><dd>' + p.cotizaciones.map(function(c){ return '<span class="folio">' + esc(c.id) + '</span>'; }).join(', ') + '</dd>' +
      '<dt>Reportes</dt><dd>' + p.reportes + (p.minutos != null ? ' · ' + horas(p.minutos) + ' h' : '') + '</dd></dl>';
  } else {
    h += '<div class="subtitulo">Proyecto</div><div class="parrafo" style="border-top:none">Esta cotización todavía no tiene proyecto (se crea al autorizarla).</div>';
  }
  h += '<div class="subtitulo">Partidas</div>';
  (r.bloques || []).forEach(function(b){
    h += '<div class="parrafo" style="border-top:none;padding-bottom:2px"><b>◆ ' + esc(b.nombre || 'Sin bloque') + '</b>' +
         (b.subtotal != null ? ' <span style="float:right">' + pesos.format(b.subtotal) + '</span>' : '') + '</div><div class="listaReng">';
    h += b.partidas.map(function(m){
      var sub = [m.marca, m.modelo].filter(Boolean).join(' · ');
      return '<div class="reng"><div class="d"><b>' + esc(m.descripcion) + '</b>' +
        '<span>' + (m.servicio ? '<span class="pill info">servicio</span> ' : '') + esc(sub) +
        (m.precio != null ? ' ' + pesos.format(m.precio) + ' c/u' : '') + '</span></div>' +
        '<div class="q">' + m.cantidad + '<em>' + esc(m.unidad) + '</em></div></div>';
    }).join('');
    h += '</div>';
  });
  if (r.subtotal != null) {
    h += '<dl class="desglose" style="margin-top:8px"><dt>Subtotal</dt><dd>' + pesos.format(r.subtotal) + '</dd>' +
         '<dt>IVA</dt><dd>' + pesos.format(r.iva) + '</dd><dt>Total</dt><dd><b>' + pesos.format(r.total) + '</b></dd></dl>';
  }
  $('ficha').innerHTML = h;
}

function S(){ return SECCIONES[SEC]; }`, 'S()');
  if (!errores.length) {
    const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
    while ((m = re.exec(ht.s))) { i++; try { new vm.Script(m[1]); } catch (e) { errores.push('consultas.html: el script #' + i + ' quedaría con error: ' + e.message); } }
  }
  cambios.push(ht);
}
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }
if (!cambios.length) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
if (SIM) { console.log('SIMULACIÓN OK: se modificarían ' + cambios.map(a => path.basename(a.f)).join(', ') + '. No se escribió nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
cambios.forEach(a => { fs.copyFileSync(a.f, a.f + '.backup-concot-' + sello); fs.writeFileSync(a.f, a.s); });
console.log('APLICADO en ' + cambios.map(a => path.basename(a.f)).join(', ') + '. Respaldos: *.backup-concot-' + sello + '\nAhora: pm2 restart orange   y en el navegador Ctrl+F5.');
