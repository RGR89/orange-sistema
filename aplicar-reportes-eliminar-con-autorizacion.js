/* aplicar-reportes-eliminar-con-autorizacion.js — Reportes: eliminar = marcarlo ELIMINADO (no se borra nada); solo el administrador; los demás piden autorización.
 *  · Administrador: en Consultas › Reportes, "Eliminar reporte" (motivo opcional). Puede Restaurarlo después (filtro "Eliminados").
 *  · Usuario con acceso a Consultas: "Solicitar eliminación" (motivo obligatorio). La solicitud llega al botón "Solicitudes" del administrador, junto con las de almacén.
 *  · Un reporte eliminado se oculta de la lista, de las horas/visitas del proyecto, del material usado/pendiente del proyecto, del movimiento de materiales,
 *    del cruce reportado-vs-movido de Inventario y de los reportes disponibles para cobranza. NO se borra: PDF, fotos y partidas quedan; el folio no se reutiliza.
 *  · Si el reporte ya está en una cuenta de Cobranza NO se puede eliminar: primero hay que quitarlo de esa cuenta (así no se descuadra un estado de cuenta).
 *   node aplicar-reportes-eliminar-con-autorizacion.js [carpeta-del-servidor]      (luego: pm2 restart orange; Ctrl+F5)
 * Toca server.js, db.js y public/consultas.html (respaldos *.backup-elimrep-<sello>). Revisa TODO antes de escribir: si algo no coincide aborta sin tocar nada. Idempotente. */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const base = path.resolve(process.argv[2] || '.');
const fS = path.join(base, 'server.js'), fD = path.join(base, 'db.js'), fH = path.join(base, 'public', 'consultas.html');
const errores = [];
[fS, fD, fH].forEach(f => { if (!fs.existsSync(f)) errores.push('FALTA ' + f); });
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }
let S = fs.readFileSync(fS, 'utf8'), Db = fs.readFileSync(fD, 'utf8'), H = fs.readFileSync(fH, 'utf8');
const MARCA = 'reportes-eliminar-v1';
const marcas = [S.includes(MARCA), Db.includes(MARCA), H.includes(MARCA)];
if (marcas.every(Boolean)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
if (marcas.some(Boolean)) errores.push('aplicado a medias (marca en: ' + ['server.js', 'db.js', 'consultas.html'].filter((_, i) => marcas[i]).join(', ') + ')');
const cuenta = (t, x) => t.split(x).length - 1;

/* ---------- server.js ---------- */
const ANCLA_BLOQUE = "/* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════";
const SERVER = [
  [ANCLA_BLOQUE, null, 'bloque de anulación de órdenes'],
  ["  return filas.map(s => {\n    const tabla = s.tipo === 'entradas' ? 'entradas' : 'salidas';",
   "  return filas.map(s => {\n    if (s.tipo === 'reportes') {\n      const i = db.prepare('SELECT COUNT(*) renglones, SUM(cantidad) piezas FROM reporte_materiales WHERE folio=?').get(s.id_orden) || {};\n      return { id: s.id, tipo: 'reportes', orden: s.id_orden, fecha: s.fecha, motivo: s.motivo || '',\n               solicita: per[s.solicita] || s.solicita, renglones: i.renglones || 0, piezas: redondea(i.piezas || 0, 2) };\n    }\n    const tabla = s.tipo === 'entradas' ? 'entradas' : 'salidas';", 'lista de solicitudes'],
  ["  if (s.estatus !== 'Pendiente') throw new Error('Esa solicitud ya fue ' + s.estatus.toLowerCase() + '.');\n  const tabla = s.tipo === 'entradas' ? 'entradas' : 'salidas';",
   "  if (s.estatus !== 'Pendiente') throw new Error('Esa solicitud ya fue ' + s.estatus.toLowerCase() + '.');\n  if (s.tipo === 'reportes') {   /* " + MARCA + " */\n    if (aprobar) {\n      _eliminarReporte(s.id_orden, s.solicita, s.motivo);\n      db.prepare(\"UPDATE solicitudes_anulacion SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id=?\").run(u.id, hoy(), s.id);\n      return { ok: true, eliminado: true, orden: s.id_orden, folio: s.id_orden };\n    }\n    db.prepare(\"UPDATE solicitudes_anulacion SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?\").run(u.id, hoy(), s.id);\n    return { ok: true, rechazada: true, orden: s.id_orden, folio: s.id_orden };\n  }\n  const tabla = s.tipo === 'entradas' ? 'entradas' : 'salidas';", 'resolver solicitud'],
  ["r.reportes = db.prepare('SELECT COUNT(*) n FROM reportes WHERE id_proyecto=?').get(c.id_proyecto).n;",
   "r.reportes = db.prepare('SELECT COUNT(*) n FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0').get(c.id_proyecto).n;", 'conteo de reportes al cancelar cotización'],
  ["WHERE rm.id_material=? ORDER BY r.fecha DESC, rm.rowid DESC LIMIT 40",
   "WHERE rm.id_material=? AND COALESCE(r.eliminado,0)=0 ORDER BY r.fecha DESC, rm.rowid DESC LIMIT 40", 'movimientos de material'],
  ["FROM reportes WHERE id_tecnico=? ORDER BY rowid DESC LIMIT 1", "FROM reportes WHERE id_tecnico=? AND COALESCE(eliminado,0)=0 ORDER BY rowid DESC LIMIT 1", 'última visita del técnico'],
  ["WHERE r.id_proyecto=? AND rm.id_material=?", "WHERE r.id_proyecto=? AND rm.id_material=? AND COALESCE(r.eliminado,0)=0", 'material usado por proyecto'],
  ["WHERE r.id_proyecto=? GROUP BY rm.id_material", "WHERE r.id_proyecto=? AND COALESCE(r.eliminado,0)=0 GROUP BY rm.id_material", 'comparativo de material del proyecto'],
  ["FROM reportes WHERE id_proyecto=? ORDER BY fecha, folio", "FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 ORDER BY fecha, folio", 'trabajo del proyecto'],
  ["const reportes = db.prepare('SELECT * FROM reportes ORDER BY fecha DESC, rowid DESC').all().map(r => {", "const todosRep = db.prepare('SELECT * FROM reportes ORDER BY fecha DESC, rowid DESC').all().map(r => {", 'lista de Consultas (1)'],
  ["      fotos: contarFotos(r)\n    };\n  });",
   "      fotos: contarFotos(r), eliminado: !!r.eliminado\n    };\n  });\n  const reportes = todosRep.filter(r => !r.eliminado);   /* " + MARCA + " */\n  const reportesEliminados = u.accesos.personal ? todosRep.filter(r => r.eliminado) : [];", 'lista de Consultas (2)'],
  ["  return { vePrecios, reportes, entradas: agrupa('entradas'), salidas: agrupa('salidas'),", "  return { vePrecios, reportes, reportesEliminados, entradas: agrupa('entradas'), salidas: agrupa('salidas'),", 'respuesta de Consultas'],
  ["    ligaFotosVieja: (v && !fotos.length) ? v : '',\n    materiales\n  };",
   "    ligaFotosVieja: (v && !fotos.length) ? v : '',\n    materiales,\n    eliminado: !!r.eliminado, eliminadoPor: per[r.eliminado_por] || r.eliminado_por || '', eliminadoFecha: r.eliminado_fecha || '',\n    motivoEliminacion: r.motivo_eliminacion || '', esAdmin: !!u.accesos.personal, puedeEliminar: !!(u.accesos.personal || u.accesos.consultas),\n    solicitudPendiente: (() => {\n      const sp = db.prepare(\"SELECT * FROM solicitudes_anulacion WHERE id_orden=? AND tipo='reportes' AND estatus='Pendiente' ORDER BY rowid DESC\").get(r.folio);\n      return sp ? { id: sp.id, quien: per[sp.solicita] || sp.solicita, fecha: sp.fecha, motivo: sp.motivo || '' } : null;\n    })()\n  };", 'detalle de reporte'],
  ["db.prepare('SELECT * FROM reportes ORDER BY rowid DESC').all().map(r => ({", "db.prepare('SELECT * FROM reportes WHERE COALESCE(eliminado,0)=0 ORDER BY rowid DESC').all().map(r => ({", 'consulta antigua de reportes'],
  ["WHERE r.folio NOT IN (SELECT folio FROM cobranza_reportes)", "WHERE r.folio NOT IN (SELECT folio FROM cobranza_reportes) AND COALESCE(r.eliminado,0)=0", 'reportes disponibles para cobranza']
];
SERVER.forEach(([a, , n]) => { const c = cuenta(S, a); if (c !== 1) errores.push('server.js: ' + n + ' aparece ' + c + ' veces (debe ser 1)'); });
['nombreMap', 'redondea', 'hoy', 'exigir', 'siguienteId'].forEach(n => { if (!new RegExp('(function ' + n + '\\b|const ' + n + '\\b)').test(S) && !new RegExp('\\b' + n + '\\b').test(S.split('require(\'./db\')')[0])) errores.push('server.js: no encuentro ' + n); });

/* ---------- db.js ---------- */
const D_OLD = "acumula('SELECT id_material, SUM(cantidad) total FROM reporte_materiales GROUP BY id_material', 'reportado');";
const D_NEW = "acumula('SELECT rm.id_material id_material, SUM(rm.cantidad) total FROM reporte_materiales rm LEFT JOIN reportes r ON r.folio = rm.folio WHERE COALESCE(r.eliminado,0)=0 GROUP BY rm.id_material', 'reportado');   /* " + MARCA + " */";
if (cuenta(Db, D_OLD) !== 1) errores.push('db.js: la línea del cruce "reportado" aparece ' + cuenta(Db, D_OLD) + ' veces (debe ser 1). Mándame tu db.js actual.');

/* ---------- consultas.html ---------- */
const HT = {
  D0: "var D = { reportes: [], entradas: [], salidas: [] };",
  LISTA: "    lista: function(){ return D.reportes; },",
  FILT: "    filtros: function(a){\n      return [\n        ['todos','Todos', a.length],",
  SINPDF: "        ['sinPdf','Sin PDF', a.filter(function(r){ return !r.tienePdf; }).length]\n      ];",
  PASA: "    pasa: function(r, f){\n      if (f === 'instalacion') return /instal/i.test(r.tipo);",
  FOTOS: "      if (r.fotos)        e += ' <span class=\"pill info\">' + r.fotos + ' foto(s)</span>';",
  FIN: "  $('ficha').innerHTML = h;\n}\n\nfunction pintaOrden(o){",
  RECARGA: "function recargarYReabrir(orden){",
  MODAL1: "'<div><b>' + esc(s.orden) + '</b> · ' + (s.tipo==='entradas'?'Entrada':'Salida') +\n        ' · ' + s.renglones + ' renglón(es)</div>' +",
  MODAL2: "        '<button class=\"btn pri\" onclick=\"resolver(\\'' + esc(s.id) + '\\',true)\">Autorizar</button>' +\n        '<button class=\"btn sec\" onclick=\"resolver(\\'' + esc(s.id) + '\\',false)\">Rechazar</button></div></div>';",
  PINTA: "  D = { reportes: d.reportes || [], entradas: d.entradas || [], salidas: d.salidas || [] };",
  TITULO: "<b style=\"font-size:15px\">Solicitudes de anulación</b>"
};
Object.entries(HT).forEach(([k, a]) => { const c = cuenta(H, a); if (c !== 1) errores.push('consultas.html: ancla ' + k + ' aparece ' + c + ' veces (debe ser 1)'); });
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }

/* ---------- armar server.js ---------- */
const S_BLOQUE = String.raw`/* ${MARCA}: eliminar un reporte = marcarlo ELIMINADO (no se borra nada). Solo el administrador; los demás piden autorización (solicitudes_anulacion, tipo 'reportes'). */
(function () {
  const cols = db.prepare('PRAGMA table_info(reportes)').all().map(c => c.name);
  [['eliminado', 'INTEGER DEFAULT 0'], ['eliminado_por', 'TEXT'], ['eliminado_fecha', 'TEXT'], ['motivo_eliminacion', 'TEXT']]
    .forEach(([n, t]) => { if (!cols.includes(n)) db.exec('ALTER TABLE reportes ADD COLUMN ' + n + ' ' + t); });
})();
function _repLibreDeCobranza(folio) {
  let l = null; try { l = db.prepare('SELECT id_cobranza FROM cobranza_reportes WHERE folio=?').get(folio); } catch (e) { /* sin cobranza */ }
  if (l) throw new Error('El reporte ' + folio + ' está en la cuenta de cobranza ' + l.id_cobranza + '. Quítalo de esa cuenta antes de eliminarlo.');
}
function _eliminarReporte(folio, quien, motivo) {
  _repLibreDeCobranza(folio);
  db.prepare('UPDATE reportes SET eliminado=1, eliminado_por=?, eliminado_fecha=?, motivo_eliminacion=? WHERE folio=?')
    .run(quien, hoy(), String(motivo || '').trim().toUpperCase(), folio);
}
api.eliminarReporte = (token, folio, motivo) => {
  const u = exigir(token); folio = String(folio || ''); motivo = String(motivo || '').trim().toUpperCase();
  const r = db.prepare('SELECT folio, COALESCE(eliminado,0) eliminado FROM reportes WHERE folio=?').get(folio);
  if (!r) throw new Error('No encontré el reporte ' + folio + '.');
  if (r.eliminado) throw new Error('El reporte ' + folio + ' ya está eliminado.');
  if (u.accesos.personal) {
    _eliminarReporte(folio, u.id, motivo);
    db.prepare("UPDATE solicitudes_anulacion SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id_orden=? AND tipo='reportes' AND estatus='Pendiente'").run(u.id, hoy(), folio);
    return { ok: true, eliminado: true, folio };
  }
  if (!u.accesos.consultas) throw new Error('No tienes acceso a Consultas.');
  if (!motivo) throw new Error('Escribe el motivo para pedir la eliminación.');
  _repLibreDeCobranza(folio);
  const yaPend = db.prepare("SELECT id FROM solicitudes_anulacion WHERE id_orden=? AND tipo='reportes' AND estatus='Pendiente'").get(folio);
  if (yaPend) return { ok: true, solicitada: true, yaExistia: true, idSolicitud: yaPend.id, folio };
  const id = siguienteId('solicitud');
  db.prepare("INSERT INTO solicitudes_anulacion(id,tipo,id_orden,solicita,fecha,motivo,estatus) VALUES(?, 'reportes', ?, ?, ?, ?, 'Pendiente')").run(id, folio, u.id, hoy(), motivo);
  return { ok: true, solicitada: true, idSolicitud: id, folio };
};
api.restaurarReporte = (token, folio) => {
  const u = exigir(token);
  if (!u.accesos.personal) throw new Error('Solo un administrador puede restaurar un reporte.');
  folio = String(folio || '');
  const r = db.prepare('SELECT COALESCE(eliminado,0) eliminado FROM reportes WHERE folio=?').get(folio);
  if (!r) throw new Error('No encontré el reporte ' + folio + '.');
  if (!r.eliminado) throw new Error('El reporte ' + folio + ' no está eliminado.');
  db.prepare('UPDATE reportes SET eliminado=0, eliminado_por=NULL, eliminado_fecha=NULL, motivo_eliminacion=NULL WHERE folio=?').run(folio);
  return { ok: true, restaurado: true, folio };
};

`;
let S2 = S;
for (const [a, nuevo] of SERVER) S2 = S2.replace(a, () => (nuevo === null ? S_BLOQUE + a : nuevo));

/* ---------- armar db.js ---------- */
const Db2 = Db.replace(D_OLD, () => D_NEW);

/* ---------- armar consultas.html ---------- */
let H2 = H;
const rep = (clave, nuevo) => { H2 = H2.replace(HT[clave], () => nuevo); };
rep('D0', "var D = { reportes: [], reportesEl: [], entradas: [], salidas: [] };\nvar REP_ACT = null;   /* " + MARCA + " */");
rep('LISTA', "    lista: function(){ return FILTRO === 'eliminados' ? D.reportesEl : D.reportes; },");
rep('FILT', "    filtros: function(a){\n      a = D.reportes;   /* los conteos son siempre de los reportes vigentes */\n      return [\n        ['todos','Todos', a.length],");
rep('SINPDF', "        ['sinPdf','Sin PDF', a.filter(function(r){ return !r.tienePdf; }).length]\n      ].concat(ES_ADMIN ? [['eliminados','Eliminados', D.reportesEl.length]] : []);");
rep('PASA', "    pasa: function(r, f){\n      if (f === 'eliminados') return true;\n      if (f === 'instalacion') return /instal/i.test(r.tipo);");
rep('FOTOS', HT.FOTOS + "\n      if (FILTRO === 'eliminados') e += ' <span class=\"pill\" style=\"background:#fde8e8;color:#c0392b\">ELIMINADO</span>';");
rep('PINTA', "  D = { reportes: d.reportes || [], reportesEl: d.reportesEliminados || [], entradas: d.entradas || [], salidas: d.salidas || [] };");
rep('TITULO', "<b style=\"font-size:15px\">Solicitudes de anulación y eliminación</b>");
rep('MODAL1', "'<div><b>' + esc(s.orden) + '</b> · ' + (s.tipo==='reportes'?'Reporte':(s.tipo==='entradas'?'Entrada':'Salida')) +\n        ' · ' + s.renglones + (s.tipo==='reportes' ? ' material(es)' : ' renglón(es)') + '</div>' +");
rep('MODAL2', "        '<button class=\"btn pri\" onclick=\"' + (s.tipo==='reportes'?'resolverRep':'resolver') + '(\\'' + esc(s.id) + '\\',true)\">Autorizar</button>' +\n        '<button class=\"btn sec\" onclick=\"' + (s.tipo==='reportes'?'resolverRep':'resolver') + '(\\'' + esc(s.id) + '\\',false)\">Rechazar</button></div></div>';");
rep('FIN', String.raw`  REP_ACT = r;   /* ${MARCA} */
  if (r.eliminado) {
    h += '<div class="subtitulo">Eliminación</div><div class="parrafo" style="border-top:none;color:#c0392b"><b>Reporte eliminado</b>' +
      (r.eliminadoPor ? ' · solicitó ' + esc(r.eliminadoPor) : '') + (r.eliminadoFecha ? ' · ' + esc(dia(r.eliminadoFecha)) : '') +
      (r.motivoEliminacion ? '<br>Motivo: ' + esc(r.motivoEliminacion) : '') +
      '<br><span style="color:var(--texto-3)">No cuenta en proyectos ni en materiales. El PDF y las fotos se conservan.</span></div>';
    if (r.esAdmin) h += '<div class="accionesFicha"><button class="btn sec" onclick="restaurarRepActual()">Restaurar reporte</button></div>';
  } else if (r.solicitudPendiente) {
    var sp = r.solicitudPendiente;
    h += '<div class="subtitulo">Solicitud de eliminación</div><div class="parrafo" style="border-top:none">Solicitada por <b>' + esc(sp.quien) + '</b>' +
      (sp.fecha ? ' · ' + esc(dia(sp.fecha)) : '') + (sp.motivo ? '<br>Motivo: ' + esc(sp.motivo) : '') + '</div>';
    if (r.esAdmin) h += '<div class="accionesFicha">' +
      '<button class="btn pri" onclick="resolverRep(\'' + esc(sp.id) + '\',true)">Autorizar eliminación</button>' +
      '<button class="btn sec" onclick="resolverRep(\'' + esc(sp.id) + '\',false)">Rechazar</button></div>';
  } else if (r.puedeEliminar) {
    h += '<div class="accionesFicha">' + (r.esAdmin
      ? '<button class="btn sec" style="color:#c0392b" onclick="eliminarRepActual()">Eliminar reporte</button>'
      : '<button class="btn sec" onclick="solicitarRepActual()">Solicitar eliminación</button>') + '</div>';
  }
` + HT.FIN);
rep('RECARGA', String.raw`/* ── Eliminar reportes (${MARCA}) ── */
function recargaRep(folio){
  google.script.run.withSuccessHandler(function(d){
    pinta(d); verSeccion('reportes');
    if (folio){ ELEGIDO = folio; elegir(folio); }
  }).withFailureHandler(function(){ cargar(); }).consultasResumen(TOKEN);
}
function eliminarRepActual(){
  var r = REP_ACT; if (!r) return;
  if (!confirm('¿Eliminar el reporte ' + r.folio + '?\n\nDejará de contar en proyectos y materiales. No se borra: podrás restaurarlo.')) return;
  var motivo = prompt('Motivo de la eliminación (opcional):','');
  if (motivo === null) return;
  google.script.run.withSuccessHandler(function(){ recargaRep(r.folio); }).withFailureHandler(srvErr).eliminarReporte(TOKEN, r.folio, motivo);
}
function solicitarRepActual(){
  var r = REP_ACT; if (!r) return;
  var motivo = prompt('¿Por qué quieres eliminar el reporte ' + r.folio + '? (se enviará al administrador)','');
  if (motivo === null) return;
  if (!String(motivo).trim()){ alert('Escribe el motivo para pedir la eliminación.'); return; }
  google.script.run.withSuccessHandler(function(x){
    alert(x && x.yaExistia ? 'Ya había una solicitud pendiente para este reporte.' : 'Solicitud enviada. Un administrador la revisará.');
    recargaRep(r.folio);
  }).withFailureHandler(srvErr).eliminarReporte(TOKEN, r.folio, motivo);
}
function restaurarRepActual(){
  var r = REP_ACT; if (!r) return;
  if (!confirm('¿Restaurar el reporte ' + r.folio + '? Volverá a contar en proyectos y materiales.')) return;
  google.script.run.withSuccessHandler(function(){ recargaRep(r.folio); }).withFailureHandler(srvErr).restaurarReporte(TOKEN, r.folio);
}
function resolverRep(idSolicitud, aprobar){
  if (aprobar && !confirm('¿Autorizar la eliminación del reporte? Dejará de contar en proyectos y materiales (podrás restaurarlo).')) return;
  if (!aprobar && !confirm('¿Rechazar esta solicitud de eliminación?')) return;
  google.script.run.withSuccessHandler(function(x){
    cerrarModalSolic(); recargaRep((x && x.folio) || (REP_ACT ? REP_ACT.folio : ''));
  }).withFailureHandler(srvErr).resolverAnulacion(TOKEN, idSolicitud, aprobar);
}
` + HT.RECARGA);

/* ---------- verificación previa a escribir ---------- */
const post = [];
try { new vm.Script(Module.wrap(S2)); } catch (e) { post.push('server.js quedaría con error de sintaxis: ' + e.message); }
try { new vm.Script(Module.wrap(Db2)); } catch (e) { post.push('db.js quedaría con error de sintaxis: ' + e.message); }
const re = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi; let m, k = 0;
while ((m = re.exec(H2))) { k++; if (/src=/.test(m[0].slice(0, m[0].indexOf('>')))) continue; try { new vm.Script(m[1]); } catch (e) { post.push('consultas.html quedaría con error de sintaxis en <script> #' + k + ': ' + e.message); } }
if (post.length) { console.error('ABORTO (no se escribió nada):\n - ' + post.join('\n - ')); process.exit(1); }

/* ---------- escribir con respaldo ---------- */
const sello = new Date(Date.now() - 6 * 3600e3).toISOString().replace(/\D/g, '').slice(0, 12);
[[fS, S, S2], [fD, Db, Db2], [fH, H, H2]].forEach(([f, orig, nuevo]) => { fs.writeFileSync(f + '.backup-elimrep-' + sello, orig); fs.writeFileSync(f, nuevo); });
console.log('APLICADO (' + MARCA + ').\n  server.js, db.js y public/consultas.html actualizados (respaldos *.backup-elimrep-' + sello + ').\n  Falta: pm2 restart orange   y   Ctrl+F5 en el navegador.\n  La base recibe 4 columnas nuevas en reportes (eliminado, eliminado_por, eliminado_fecha, motivo_eliminacion) la primera vez que arranca.');
