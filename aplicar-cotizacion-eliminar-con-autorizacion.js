/* aplicar-cotizacion-eliminar-con-autorizacion.js — Cotizaciones: eliminar = CANCELAR, solo el administrador; los demás piden autorización.
 *  · Administrador: "Eliminar" cancela la cotización al momento (motivo opcional). Puede cancelar también las AUTORIZADAS.
 *  · Usuario con acceso a Cotizaciones: "Solicitar eliminación" (motivo obligatorio). Queda una solicitud pendiente y la cotización sigue visible.
 *  · El administrador ve un aviso rojo arriba de la lista de Cotizaciones con las solicitudes: Autorizar (cancela) o Rechazar.
 *  · Una cotización Cancelada se oculta de la lista normal, del tablero y de los totales; NO se borra nada: queda quién la pidió, quién la autorizó,
 *    cuándo y el motivo (tabla cotizacion_eliminaciones). El administrador la ve en el filtro "Cancelada" y puede Restaurarla (vuelve a su estatus anterior).
 *  · Al cancelar una AUTORIZADA el proyecto, sus compras, reportes y cobranza NO se borran; solo deja de sumar esa cotización a la meta del proyecto.
 *    La pantalla avisa de eso antes de confirmar. El folio nunca se reutiliza.
 *   node aplicar-cotizacion-eliminar-con-autorizacion.js [carpeta-del-servidor]      (luego: pm2 restart orange; Ctrl+F5)
 * Respaldos: server.js.backup-elimcot-<sello> y public/cotizacion.html.backup-elimcot-<sello>. Revisa TODO antes de escribir: si algo no coincide aborta sin tocar nada. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const base = path.resolve(process.argv[2] || '.');
const fS = path.join(base, 'server.js'), fH = path.join(base, 'public', 'cotizacion.html');
const errores = [];
[fS, fH].forEach(f => { if (!fs.existsSync(f)) errores.push('FALTA ' + f); });
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }
let S = fs.readFileSync(fS, 'utf8'), H = fs.readFileSync(fH, 'utf8');
const MARCA = 'cot-eliminar-autorizacion-v1';
if (S.includes(MARCA) && H.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
if (S.includes(MARCA) !== H.includes(MARCA)) errores.push('aplicado a medias: la marca está solo en ' + (S.includes(MARCA) ? 'server.js' : 'cotizacion.html'));
const cuenta = (t, x) => t.split(x).length - 1;

/* ---------- server.js ---------- */
const S_ELIM = "api.eliminarCotizacion = (token, id) => {\n  exigir(token);\n  const c = db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id);\n  if (c && c.estatus === 'Autorizada') throw new Error('No se puede borrar una cotización autorizada.');\n  db.transaction(() => {\n    db.prepare('DELETE FROM cotizacion_partidas WHERE id_cotizacion=?').run(id);\n    db.prepare('DELETE FROM cotizaciones WHERE id=?').run(id);\n  })();\n  return { id, eliminado: true };\n};\n";
const S_LIST1 = "api.listarCotizaciones = (token, filtro) => {\n  exigir(token);\n";
const S_LIST2 = "  if (filtro && filtro.estatus) { sql += ' AND estatus=?'; args.push(filtro.estatus); }\n  if (filtro && filtro.idCliente) { sql += ' AND id_cliente=?'; args.push(filtro.idCliente); }\n";
const S_TAB1 = "    FROM cotizaciones GROUP BY estatus`).all();";
const S_TAB2 = "    FROM cotizaciones ORDER BY fecha DESC, id DESC LIMIT 6`).all() : [];";
[[S_ELIM, 'api.eliminarCotizacion'], [S_LIST1, 'inicio de listarCotizaciones'], [S_LIST2, 'filtro de estatus de listarCotizaciones'], [S_TAB1, 'consulta del tablero'], [S_TAB2, 'últimas cotizaciones del tablero']]
  .forEach(([a, n]) => { const c = cuenta(S, a); if (c !== 1) errores.push('server.js: ' + n + ' aparece ' + c + ' veces (debe ser 1)'); });
['nombreMap', 'hoy', 'exigir'].forEach(n => { if (!new RegExp('(function ' + n + '\\b|const ' + n + '\\b)').test(S)) errores.push('server.js: no encuentro la función ' + n); });

/* ---------- cotizacion.html ---------- */
const H_VAR = "cliSel=null, COT_ID=null, ESTATUS=null;";
const H_SES = "    var u = res.usuario;\n    $('quienN')";
const H_ELIM = "function eliminaCot(id){\n  if (!confirm('¿Eliminar ' + id + '? Esto no se puede deshacer.')) return;\n  google.script.run.withSuccessHandler(function(){\n    if (COT_ID === id) { SAVED = estadoCot(); COT_ID = null; nuevaCot(); }\n    cerrarLista(); abrirLista();\n  }).withFailureHandler(function(e){ alert(e.message); }).eliminarCotizacion(TOKEN, id);\n}\n";
const H_CAJA = "'<div class=\"chipsL\" id=\"lChips\"></div></div><div id=\"lcuerpo\"></div></div></div>';";
const H_FOCO = "pintaLista(); var q = $('lq'); if (q) q.focus();";
const H_LIST = ".withFailureHandler(function(e){ alert(e.message); }).listarCotizaciones(TOKEN, {});";
const H_ESTS = "var ests = ['', 'Borrador', 'Enviada', 'Autorizada', 'Rechazada'];";
const H_CNT = "return !e || c.estatus === e; }).length;";
const H_FIL = "if (LF.est && c.estatus !== LF.est) return false;";
const H_CLS = "var clase = c.estatus==='Autorizada' ? 'ok' : (c.estatus==='Rechazada' ? 'mal' : 'info');";
const H_BTN = "(c.estatus === 'Autorizada' ? '' : '<button class=\"btn sec mini\" style=\"color:var(--rojo)\" onclick=\"eliminaCot(\\''+esc(c.id)+'\\')\">Eliminar</button>') +";
const H_BAR = "  var clase = est==='Autorizada' ? 'ok' : (est==='Rechazada' ? 'mal' : 'info');\n  var h = '<span class=\"pill '+clase+'\">'+esc(est)+'</span>';\n";
[[H_VAR, 'variables de arranque'], [H_SES, 'carga de sesión'], [H_ELIM, 'función eliminaCot'], [H_CAJA, 'caja de la lista'], [H_FOCO, 'apertura de la lista'], [H_LIST, 'llamada listarCotizaciones'],
 [H_ESTS, 'chips de estatus'], [H_CNT, 'conteo de chips'], [H_FIL, 'filtro de la lista'], [H_CLS, 'color del estatus en la lista'], [H_BTN, 'botón Eliminar de la lista'], [H_BAR, 'barra de estatus']]
  .forEach(([a, n]) => { const c = cuenta(H, a); if (c !== 1) errores.push('cotizacion.html: ' + n + ' aparece ' + c + ' veces (debe ser 1)'); });
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }

/* ---------- armar server.js ---------- */
const S_NUEVO = String.raw`/* ${MARCA}: eliminar = cancelar; solo el administrador; los demás piden autorización */
db.exec(\`CREATE TABLE IF NOT EXISTS cotizacion_eliminaciones(
  id TEXT PRIMARY KEY, id_cotizacion TEXT, solicita TEXT, fecha TEXT, motivo TEXT, estatus TEXT, estatus_previo TEXT,
  resuelta_por TEXT, resuelta_fecha TEXT, restaurada_por TEXT, restaurada_fecha TEXT)\`);
function _idEC() { return 'ELC-' + String(db.prepare("SELECT COALESCE(MAX(CAST(SUBSTR(id,5) AS INTEGER)),0) m FROM cotizacion_eliminaciones").get().m + 1).padStart(4, '0'); }
/* Cancela la cotización (no borra nada) y deja el rastro: quién, cuándo, motivo y su estatus anterior. */
function _cancelarCot(id, quien, motivo, idSolicitud) {
  const c = db.prepare('SELECT id,estatus FROM cotizaciones WHERE id=?').get(id);
  if (!c) throw new Error('No encontré la cotización ' + id + '.');
  if (c.estatus === 'Cancelada') throw new Error('La cotización ' + id + ' ya está cancelada.');
  db.transaction(() => {
    db.prepare("UPDATE cotizaciones SET estatus='Cancelada' WHERE id=?").run(id);
    if (idSolicitud) db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Autorizada', estatus_previo=?, resuelta_por=?, resuelta_fecha=? WHERE id=?").run(c.estatus, quien, hoy(), idSolicitud);
    else db.prepare("INSERT INTO cotizacion_eliminaciones(id,id_cotizacion,solicita,fecha,motivo,estatus,estatus_previo,resuelta_por,resuelta_fecha) VALUES(?,?,?,?,?, 'Autorizada', ?,?,?)")
      .run(_idEC(), id, quien, hoy(), motivo || '', c.estatus, quien, hoy());
    db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id_cotizacion=? AND estatus='Pendiente'").run(quien, hoy(), id);
  })();
}
/* Qué cuelga de la cotización, para avisar antes de cancelar. */
api.infoCancelarCot = (token, id) => {
  const u = exigir(token);
  id = String(id || '');
  const c = db.prepare('SELECT id,estatus,id_proyecto FROM cotizaciones WHERE id=?').get(id);
  if (!c) throw new Error('No encontré la cotización ' + id + '.');
  const r = { id, estatus: c.estatus, esAdmin: !!u.accesos.personal, idProyecto: c.id_proyecto || '', proyecto: '', reportes: 0, entradas: 0, salidas: 0, cuentas: 0, otrasAutorizadas: 0 };
  if (c.id_proyecto) {
    const p = db.prepare('SELECT nombre FROM proyectos WHERE id=?').get(c.id_proyecto); r.proyecto = p ? p.nombre : '';
    r.reportes = db.prepare('SELECT COUNT(*) n FROM reportes WHERE id_proyecto=?').get(c.id_proyecto).n;
    r.entradas = db.prepare('SELECT COUNT(DISTINCT id_orden) n FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0').get(c.id_proyecto).n;
    r.salidas = db.prepare('SELECT COUNT(DISTINCT id_orden) n FROM salidas WHERE id_proyecto=? AND COALESCE(anulada,0)=0').get(c.id_proyecto).n;
    try { r.cuentas = db.prepare('SELECT COUNT(*) n FROM cobranza WHERE id_proyecto=?').get(c.id_proyecto).n; } catch (e) {}
    r.otrasAutorizadas = db.prepare("SELECT COUNT(*) n FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' AND id<>?").get(c.id_proyecto, id).n;
  }
  return r;
};
api.eliminarCotizacion = (token, id, motivo) => {
  const u = exigir(token);
  id = String(id || ''); motivo = String(motivo || '').trim();
  const c = db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id);
  if (!c) throw new Error('No encontré la cotización ' + id + '.');
  if (c.estatus === 'Cancelada') throw new Error('La cotización ' + id + ' ya está cancelada.');
  if (u.accesos.personal) { _cancelarCot(id, u.id, motivo, null); return { id, cancelada: true }; }
  if (!u.accesos.cotizacion) throw new Error('No tienes acceso a Cotizaciones.');
  if (!motivo) throw new Error('Escribe el motivo para pedir la eliminación.');
  const ya = db.prepare("SELECT id FROM cotizacion_eliminaciones WHERE id_cotizacion=? AND estatus='Pendiente'").get(id);
  if (ya) return { id, solicitada: true, yaExistia: true, idSolicitud: ya.id };
  const idS = _idEC();
  db.prepare("INSERT INTO cotizacion_eliminaciones(id,id_cotizacion,solicita,fecha,motivo,estatus) VALUES(?,?,?,?,?, 'Pendiente')").run(idS, id, u.id, hoy(), motivo);
  return { id, solicitada: true, idSolicitud: idS };
};
/* Solicitudes pendientes, solo para el administrador. */
api.solicitudesEliminarCot = (token) => {
  const u = exigir(token);
  if (!u.accesos.personal) throw new Error('Solo un administrador puede ver las solicitudes.');
  const per = nombreMap('personal');
  return db.prepare(\`SELECT e.id, e.id_cotizacion, e.solicita, e.fecha, e.motivo, c.cliente, c.total, c.estatus est, c.id_proyecto
                     FROM cotizacion_eliminaciones e LEFT JOIN cotizaciones c ON c.id=e.id_cotizacion
                     WHERE e.estatus='Pendiente' ORDER BY e.rowid DESC\`).all()
    .map(s => ({ id: s.id, cotizacion: s.id_cotizacion, cliente: s.cliente || '', total: s.total || 0, estatusCot: s.est || '', idProyecto: s.id_proyecto || '',
                 solicita: per[s.solicita] || s.solicita, fecha: s.fecha, motivo: s.motivo || '' }));
};
api.resolverEliminarCot = (token, idSolicitud, aprobar) => {
  const u = exigir(token);
  if (!u.accesos.personal) throw new Error('Solo un administrador puede resolver solicitudes.');
  const s = db.prepare('SELECT * FROM cotizacion_eliminaciones WHERE id=?').get(String(idSolicitud || ''));
  if (!s) throw new Error('No encontré la solicitud ' + idSolicitud + '.');
  if (s.estatus !== 'Pendiente') throw new Error('Esa solicitud ya fue ' + String(s.estatus).toLowerCase() + '.');
  if (aprobar) {
    try { _cancelarCot(s.id_cotizacion, u.id, s.motivo, s.id); }
    catch (e) {
      db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
      return { ok: true, cerrada: true, aviso: 'La solicitud se cerró sin cancelar: ' + e.message };
    }
    return { ok: true, cancelada: true, id: s.id_cotizacion };
  }
  db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
  return { ok: true, rechazada: true, id: s.id_cotizacion };
};
api.restaurarCotizacion = (token, id) => {
  const u = exigir(token);
  if (!u.accesos.personal) throw new Error('Solo un administrador puede restaurar cotizaciones.');
  id = String(id || '');
  const c = db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id);
  if (!c) throw new Error('No encontré la cotización ' + id + '.');
  if (c.estatus !== 'Cancelada') throw new Error('La cotización ' + id + ' no está cancelada.');
  const prev = db.prepare("SELECT id, estatus_previo FROM cotizacion_eliminaciones WHERE id_cotizacion=? AND estatus='Autorizada' AND restaurada_fecha IS NULL ORDER BY rowid DESC LIMIT 1").get(id);
  const nuevo = prev && ['Borrador', 'Enviada', 'Autorizada', 'Rechazada'].indexOf(prev.estatus_previo) >= 0 ? prev.estatus_previo : 'Borrador';
  db.transaction(() => {
    db.prepare('UPDATE cotizaciones SET estatus=? WHERE id=?').run(nuevo, id);
    if (prev) db.prepare('UPDATE cotizacion_eliminaciones SET restaurada_por=?, restaurada_fecha=? WHERE id=?').run(u.id, hoy(), prev.id);
  })();
  return { id, estatus: nuevo };
};
`.replace(/\\`/g, '`');
let S2 = S.replace(S_ELIM, () => S_NUEVO);
S2 = S2.replace(S_LIST1, () => "api.listarCotizaciones = (token, filtro) => {\n  const uL = exigir(token); const adminL = !!uL.accesos.personal;\n");
S2 = S2.replace(S_LIST2, () => "  if (filtro && filtro.estatus) { if (filtro.estatus === 'Cancelada' && !adminL) return []; sql += ' AND estatus=?'; args.push(filtro.estatus); }\n  else if (!(filtro && filtro.incluirCanceladas && adminL)) sql += \" AND COALESCE(estatus,'')<>'Cancelada'\";\n  if (filtro && filtro.idCliente) { sql += ' AND id_cliente=?'; args.push(filtro.idCliente); }\n");
S2 = S2.replace(S_TAB1, () => "    FROM cotizaciones WHERE COALESCE(estatus,'')<>'Cancelada' GROUP BY estatus`).all();");
S2 = S2.replace(S_TAB2, () => "    FROM cotizaciones WHERE COALESCE(estatus,'')<>'Cancelada' ORDER BY fecha DESC, id DESC LIMIT 6`).all() : [];");

/* ---------- armar cotizacion.html ---------- */
const H_NUEVO = String.raw`/* ${MARCA} */
function eliminaCot(id){
  google.script.run.withSuccessHandler(function(i){
    var aviso = '';
    if (i.estatus === 'Autorizada') {
      aviso = '\n\n⚠ Esta cotización está AUTORIZADA' + (i.idProyecto ? ' y ligada al proyecto ' + i.idProyecto + (i.proyecto ? ' (' + i.proyecto + ')' : '') : '') + '.';
      if (i.idProyecto) aviso += '\nEl proyecto NO se borra: conserva ' + i.reportes + ' reporte(s), ' + i.entradas + ' entrada(s) y ' + i.salidas + ' salida(s) de almacén' + (i.cuentas ? ' y ' + i.cuentas + ' cuenta(s) de cobranza' : '') + '.' +
        (i.otrasAutorizadas ? '' : '\nSin esta cotización el proyecto se queda sin meta cotizada.');
    }
    var msg = i.esAdmin
      ? '¿Cancelar ' + id + '? Dejará de aparecer en la lista (queda guardada y se puede restaurar).' + aviso + '\n\nMotivo (opcional):'
      : 'No tienes permiso para eliminar cotizaciones. Se enviará una solicitud al administrador y la cotización seguirá visible hasta que la autorice.' + aviso + '\n\nEscribe el motivo:';
    var motivo = prompt(msg, '');
    if (motivo === null) return;
    motivo = String(motivo).trim();
    if (!i.esAdmin && !motivo) { alert('Escribe el motivo para enviar la solicitud.'); return; }
    google.script.run.withSuccessHandler(function(r){
      if (r && r.solicitada) { alert(r.yaExistia ? 'Ya había una solicitud pendiente para ' + id + '.' : 'Solicitud enviada al administrador.'); cerrarLista(); abrirLista(); return; }
      if (COT_ID === id) { SAVED = estadoCot(); COT_ID = null; nuevaCot(); }
      cerrarLista(); abrirLista();
    }).withFailureHandler(function(e){ alert(e.message); }).eliminarCotizacion(TOKEN, id, motivo);
  }).withFailureHandler(function(e){ alert(e.message); }).infoCancelarCot(TOKEN, id);
}
function restauraCot(id){
  if (!confirm('¿Restaurar ' + id + '? Vuelve a su estatus anterior y aparece otra vez en la lista.')) return;
  google.script.run.withSuccessHandler(function(r){
    if (COT_ID === id) pintaEstatus(r.estatus);
    if ($('capaLista')) { cerrarLista(); abrirLista(); }
  }).withFailureHandler(function(e){ alert(e.message); }).restaurarCotizacion(TOKEN, id);
}
function cargaSol(){
  var d = $('lSol'); if (!d || !ES_ADMIN) return;
  google.script.run.withSuccessHandler(function(a){
    a = a || []; if (!d) return;
    if (!a.length) { d.innerHTML = ''; return; }
    d.innerHTML = '<div style="margin:0 18px 8px;padding:10px 12px;border-radius:10px;background:rgba(220,38,38,.08);border:1px solid rgba(220,38,38,.25)">' +
      '<b style="color:var(--rojo);font-size:12.5px">' + a.length + (a.length === 1 ? ' solicitud de eliminación pendiente' : ' solicitudes de eliminación pendientes') + '</b>' +
      a.map(function(s){
        return '<div style="margin-top:8px;font-size:12.5px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:220px">' +
          '<b>' + esc(s.cotizacion) + '</b> · ' + esc(s.cliente) + ' · ' + fmt.format(s.total || 0) + (s.estatusCot === 'Autorizada' ? ' · <b style="color:var(--rojo)">AUTORIZADA</b>' : '') +
          '<div style="color:var(--texto-3);font-size:11.5px">' + esc(s.solicita) + ' · ' + esc(s.fecha) + ' — “' + esc(s.motivo) + '”</div></div>' +
          '<button class="btn sec mini" onclick="resuelveElim(\'' + esc(s.id) + '\',true)">Autorizar</button>' +
          '<button class="btn sec mini" onclick="resuelveElim(\'' + esc(s.id) + '\',false)">Rechazar</button></div>';
      }).join('') + '</div>';
  }).withFailureHandler(function(){}).solicitudesEliminarCot(TOKEN);
}
function resuelveElim(idSol, ap){
  if (!confirm(ap ? '¿Autorizar? La cotización se cancelará (se puede restaurar).' : '¿Rechazar la solicitud? La cotización se queda como está.')) return;
  google.script.run.withSuccessHandler(function(r){
    if (r && r.aviso) alert(r.aviso);
    cerrarLista(); abrirLista();
  }).withFailureHandler(function(e){ alert(e.message); }).resolverEliminarCot(TOKEN, idSol, !!ap);
}
`.replace(/\\`/g, '`');
let H2 = H.replace(H_VAR, () => "cliSel=null, COT_ID=null, ESTATUS=null, ES_ADMIN=false;");
H2 = H2.replace(H_SES, () => "    var u = res.usuario;\n    ES_ADMIN = !!(u.accesos && u.accesos.personal);\n    $('quienN')");
H2 = H2.replace(H_ELIM, () => H_NUEVO);
H2 = H2.replace(H_CAJA, () => "'<div class=\"chipsL\" id=\"lChips\"></div></div><div id=\"lSol\"></div><div id=\"lcuerpo\"></div></div></div>';");
H2 = H2.replace(H_FOCO, () => "pintaLista(); var q = $('lq'); if (q) q.focus(); cargaSol();");
H2 = H2.replace(H_LIST, () => ".withFailureHandler(function(e){ alert(e.message); }).listarCotizaciones(TOKEN, { incluirCanceladas: ES_ADMIN });");
H2 = H2.replace(H_ESTS, () => "var ests = ['', 'Borrador', 'Enviada', 'Autorizada', 'Rechazada'].concat(ES_ADMIN ? ['Cancelada'] : []);");
H2 = H2.replace(H_CNT, () => "return e ? c.estatus === e : c.estatus !== 'Cancelada'; }).length;");
H2 = H2.replace(H_FIL, () => "if (LF.est ? c.estatus !== LF.est : c.estatus === 'Cancelada') return false;");
H2 = H2.replace(H_CLS, () => "var clase = c.estatus==='Autorizada' ? 'ok' : ((c.estatus==='Rechazada' || c.estatus==='Cancelada') ? 'mal' : 'info');");
H2 = H2.replace(H_BTN, () => "(c.estatus === 'Cancelada' ? (ES_ADMIN ? '<button class=\"btn sec mini\" onclick=\"restauraCot(\\''+esc(c.id)+'\\')\">Restaurar</button>' : '') : '<button class=\"btn sec mini\" style=\"color:var(--rojo)\" onclick=\"eliminaCot(\\''+esc(c.id)+'\\')\">'+(ES_ADMIN ? 'Eliminar' : 'Solicitar eliminación')+'</button>') +");
H2 = H2.replace(H_BAR, () => "  if (est === 'Cancelada') {\n    c.innerHTML = '<span class=\"pill mal\">Cancelada</span><div style=\"font-size:11px;color:var(--texto-3);margin-top:8px\">Está cancelada y no aparece en la lista normal.' +\n      (ES_ADMIN ? '</div><div style=\"margin-top:9px\"><button class=\"btn sec mini\" onclick=\"restauraCot(\\''+esc(COT_ID)+'\\')\">Restaurar</button></div>' : ' Solo un administrador puede restaurarla.</div>');\n    return;\n  }\n" + H_BAR);

/* ---------- comprobar ---------- */
const post = [];
['api.eliminarCotizacion = (token, id, motivo)', 'api.infoCancelarCot', 'api.solicitudesEliminarCot', 'api.resolverEliminarCot', 'api.restaurarCotizacion'].forEach(n => { if (cuenta(S2, n) !== 1) post.push('server.js: falta ' + n); });
['function eliminaCot(id)', 'function restauraCot(id)', 'function cargaSol()', 'function resuelveElim(idSol, ap)', 'ES_ADMIN=false'].forEach(n => { if (cuenta(H2, n) !== 1) post.push('cotizacion.html: falta ' + n); });
try { new vm.Script(Module.wrap(S2)); } catch (e) { post.push('server.js quedaría con error de sintaxis: ' + e.message); }
const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g; let m, k = 0;
while ((m = re.exec(H2))) { k++; try { new vm.Script(m[1]); } catch (e) { post.push('cotizacion.html quedaría con error de sintaxis en <script> #' + k + ': ' + e.message); } }
if (post.length) { console.error('ABORTO (no se escribió nada):\n - ' + post.join('\n - ')); process.exit(1); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(fS, fS + '.backup-elimcot-' + sello); fs.copyFileSync(fH, fH + '.backup-elimcot-' + sello);
fs.writeFileSync(fS, S2); fs.writeFileSync(fH, H2);
console.log('APLICADO. Respaldos: server.js.backup-elimcot-' + sello + ' y public/cotizacion.html.backup-elimcot-' + sello + '\nAhora: pm2 restart orange   (unos segundos de corte) y Ctrl+F5 en el navegador.');
