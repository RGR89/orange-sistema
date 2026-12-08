/* modules/cotizacion-autorizada.js — cotización autorizada = solo lectura; solicitudes de edición (cot-editar-autorizada-v1)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db } = require('../db');
const { hoy } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');
const { nombreMap } = require('../lib/nombres');
const { _S, MAYUS_AL_GUARDAR } = require('../lib/mayusculas');

module.exports = function cargar(ctx) {
  const { api, _avPesos, avisar } = ctx;

  /* ═══════════ cot-editar-autorizada-v1: COTIZACIÓN AUTORIZADA = SOLO LECTURA ═══════════
     El administrador (accesos.personal, mismo criterio que eliminarCotizacion) la edita directo: se avisa por Slack con el
     total anterior y el nuevo y queda en la bitácora. Los demás piden autorización con motivo; si se autoriza, pueden guardar
     UNA vez (la solicitud pasa a "Usada") y se vuelve a bloquear. Estatus de solicitud: Pendiente | Autorizada | Rechazada | Usada. */
  db.exec("CREATE TABLE IF NOT EXISTS cotizacion_ediciones(id TEXT PRIMARY KEY, id_cotizacion TEXT, solicita TEXT, fecha TEXT, motivo TEXT, estatus TEXT, resuelta_por TEXT, resuelta_fecha TEXT, usada_fecha TEXT, total_antes REAL, total_despues REAL)");
  /* el índice va DESPUÉS de crear la tabla */
  try { db.exec("CREATE INDEX IF NOT EXISTS idx_cot_ediciones_cot ON cotizacion_ediciones(id_cotizacion, estatus)"); } catch (e) { console.error('[cot-editar-autorizada] índice:', e.message); }
  /* el motivo se guarda en MAYÚSCULAS (argumento 2: token, id, motivo) */
  try { MAYUS_AL_GUARDAR.solicitarEditarCot = { 2: _S }; } catch (e) { console.error('[cot-editar-autorizada] mayúsculas:', e.message); }
  function _idEdc() { return 'EDC-' + String(db.prepare("SELECT COALESCE(MAX(CAST(SUBSTR(id,5) AS INTEGER)),0) m FROM cotizacion_ediciones").get().m + 1).padStart(4, '0'); }
  function _edcEsAdmin(u) { return !!(u && u.accesos && u.accesos.personal); }
  /* Total con IVA en texto: pesos con el formato de avisos; dólares como lo hace el aviso de pagos. */
  function _edcMonto(c) {
    const n = Number(c && c.total) || 0;
    if (c && c.moneda === 'USD') return 'US$' + n.toFixed(2);
    return (typeof _avPesos === 'function') ? _avPesos(n) : '$' + n.toFixed(2);
  }
  function _edcAvisa(texto, ref) {
    try { if (typeof avisar === 'function') avisar('solicitud', texto, ref); }
    catch (e) { console.error('[cot-editar-autorizada] aviso:', e.message); }
  }
  function _edcCot(id) { return db.prepare('SELECT id, estatus, total, moneda FROM cotizaciones WHERE id=?').get(String(id == null ? '' : id)); }

  /* Pedir autorización para editar una cotización autorizada. */
  api.solicitarEditarCot = (token, id, motivo) => {
    const u = exigir(token);
    id = String(id == null ? '' : id); motivo = String(motivo == null ? '' : motivo).trim();
    const c = _edcCot(id);
    if (!c) throw new Error('No encontré la cotización ' + id + '.');
    if (c.estatus !== 'Autorizada') throw new Error('La cotización ' + id + ' no está AUTORIZADA (está ' + (c.estatus || 'sin estatus') + '): solo las autorizadas piden permiso para editarse.');
    if (_edcEsAdmin(u)) return { id, admin: true };
    if (!u.accesos.cotizacion) throw new Error('No tienes acceso a Cotizaciones.');
    if (!motivo) throw new Error('Escribe el motivo del cambio para pedir la autorización.');
    const pend = db.prepare("SELECT id FROM cotizacion_ediciones WHERE id_cotizacion=? AND solicita=? AND estatus='Pendiente' ORDER BY rowid DESC LIMIT 1").get(id, u.id);
    if (pend) return { id, solicitada: true, yaExistia: true, idSolicitud: pend.id };
    const aut = db.prepare("SELECT id FROM cotizacion_ediciones WHERE id_cotizacion=? AND solicita=? AND estatus='Autorizada' ORDER BY rowid DESC LIMIT 1").get(id, u.id);
    if (aut) return { id, yaAutorizada: true, idSolicitud: aut.id };
    const idS = _idEdc();
    db.prepare("INSERT INTO cotizacion_ediciones(id,id_cotizacion,solicita,fecha,motivo,estatus) VALUES(?,?,?,?,?,'Pendiente')").run(idS, id, u.id, hoy(), motivo);
    _edcAvisa((u.nombre || '') + ' pide editar la cotización ' + id + ' (AUTORIZADA, ' + _edcMonto(c) + ' con IVA). Motivo: ' + motivo + '. Falta autorizarlo.', 'sol:edc:' + idS);
    return { id, solicitada: true, idSolicitud: idS };
  };
  /* Solicitudes de edición pendientes, solo para el administrador (misma forma que solicitudesEliminarCot + tipo). */
  api.solicitudesEditarCot = (token) => {
    const u = exigir(token);
    if (!_edcEsAdmin(u)) throw new Error('Solo un administrador puede ver las solicitudes.');
    const per = nombreMap('personal');
    return db.prepare("SELECT e.id, e.id_cotizacion, e.solicita, e.fecha, e.motivo, c.cliente, c.total, c.estatus est, c.id_proyecto " +
                      "FROM cotizacion_ediciones e LEFT JOIN cotizaciones c ON c.id=e.id_cotizacion " +
                      "WHERE e.estatus='Pendiente' ORDER BY e.rowid DESC").all()
      .map(s => ({ id: s.id, cotizacion: s.id_cotizacion, cliente: s.cliente || '', total: s.total || 0, estatusCot: s.est || '', idProyecto: s.id_proyecto || '',
                   solicita: per[s.solicita] || s.solicita, fecha: s.fecha, motivo: s.motivo || '', tipo: 'editar' }));
  };
  api.resolverEditarCot = (token, idSolicitud, aprobar) => {
    const u = exigir(token);
    if (!_edcEsAdmin(u)) throw new Error('Solo un administrador puede resolver solicitudes.');
    const s = db.prepare('SELECT * FROM cotizacion_ediciones WHERE id=?').get(String(idSolicitud == null ? '' : idSolicitud));
    if (!s) throw new Error('No encontré la solicitud ' + idSolicitud + '.');
    if (s.estatus !== 'Pendiente') throw new Error('Esa solicitud ya fue ' + String(s.estatus || '').toLowerCase() + '.');
    db.prepare('UPDATE cotizacion_ediciones SET estatus=?, resuelta_por=?, resuelta_fecha=? WHERE id=?').run(aprobar ? 'Autorizada' : 'Rechazada', u.id, hoy(), s.id);
    return aprobar ? { ok: true, autorizada: true, id: s.id_cotizacion } : { ok: true, rechazada: true, id: s.id_cotizacion };
  };
  /* Lo que la pantalla necesita para pintar la tarjeta de Estatus. ultima = la solicitud más reciente de ESTE usuario
     para esa cotización, salvo que ya esté Usada (entonces no hay solicitud vigente). */
  api.estadoEdicionCot = (token, id) => {
    const u = exigir(token);
    id = String(id == null ? '' : id);
    const c = _edcCot(id);
    if (!c) throw new Error('No encontré la cotización ' + id + '.');
    const esAdmin = _edcEsAdmin(u), estatus = c.estatus || '';
    const s = db.prepare('SELECT * FROM cotizacion_ediciones WHERE id_cotizacion=? AND solicita=? ORDER BY rowid DESC LIMIT 1').get(id, u.id);
    let ultima = null;
    if (s && s.estatus !== 'Usada') {
      const per = nombreMap('personal');
      ultima = { id: s.id, estatus: s.estatus || '', fecha: s.fecha || '', motivo: s.motivo || '',
                 resueltaPor: s.resuelta_por ? (per[s.resuelta_por] || s.resuelta_por) : '', resueltaFecha: s.resuelta_fecha || '' };
    }
    const bloqueada = estatus === 'Autorizada' && !esAdmin && !(ultima && ultima.estatus === 'Autorizada');
    return { esAdmin, estatus, bloqueada, ultima };
  };
  /* guardarCotizacion (ya envuelta por avisos-v2): candado para las autorizadas. Misma firma y misma respuesta. */
  const _edcBaseGuarda = api.guardarCotizacion;
  api.guardarCotizacion = (token, d, ...resto) => {
    const id = d && d.id ? String(d.id) : '';
    const c = id ? _edcCot(id) : null;
    /* Una CANCELADA tampoco la modifica un no-admin: si no, "Guardar y enviar" la regresaba a Enviada
       y de ahí se podía editar y volver a autorizar sin nadie (hallazgo del revisor, 18/11/2026). */
    if (c && c.estatus === 'Cancelada') {
      const uc = exigir(token);
      if (!_edcEsAdmin(uc)) throw new Error('La cotización ' + id + ' está CANCELADA: solo un administrador puede restaurarla o modificarla.');
    }
    if (!c || c.estatus !== 'Autorizada') return _edcBaseGuarda(token, d, ...resto);
    const u = exigir(token);
    const antes = { total: c.total, moneda: c.moneda };
    if (_edcEsAdmin(u)) {
      const r = _edcBaseGuarda(token, d, ...resto);
      let despues = antes;
      try { despues = _edcCot(id) || antes; } catch (e) { console.error('[cot-editar-autorizada]', e.message); }
      try {
        db.prepare("INSERT INTO cotizacion_ediciones(id,id_cotizacion,solicita,fecha,motivo,estatus,resuelta_por,resuelta_fecha,usada_fecha,total_antes,total_despues) VALUES(?,?,?,?,?,'Usada',?,?,?,?,?)")
          .run(_idEdc(), id, u.id, hoy(), 'EDICIÓN DIRECTA DE ADMINISTRADOR', u.id, hoy(), hoy(), Number(antes.total) || 0, Number(despues.total) || 0);
      } catch (e) { console.error('[cot-editar-autorizada] bitácora:', e.message); }
      _edcAvisa((u.nombre || '') + ' editó la cotización AUTORIZADA ' + id + ': total antes ' + _edcMonto(antes) + ', ahora ' + _edcMonto(despues) + '.', 'edc:adm:' + id + ':' + Date.now());
      return r;
    }
    const sol = db.prepare("SELECT id FROM cotizacion_ediciones WHERE id_cotizacion=? AND solicita=? AND estatus='Autorizada' ORDER BY rowid DESC LIMIT 1").get(id, u.id);
    if (!sol) throw new Error('La cotización ' + id + ' está AUTORIZADA y no se puede modificar. Usa "Solicitar edición" para pedir autorización al administrador.');
    const r = _edcBaseGuarda(token, d, ...resto);   /* si truena, la autorización sigue vigente */
    let despues = antes;
    try { despues = _edcCot(id) || antes; } catch (e) { console.error('[cot-editar-autorizada]', e.message); }
    try {
      db.prepare("UPDATE cotizacion_ediciones SET estatus='Usada', usada_fecha=?, total_antes=?, total_despues=? WHERE id=? AND estatus='Autorizada'")
        .run(hoy(), Number(antes.total) || 0, Number(despues.total) || 0, sol.id);
    } catch (e) { console.error('[cot-editar-autorizada] marcar usada:', e.message); }
    _edcAvisa((u.nombre || '') + ' editó la cotización ' + id + ' con autorización: total antes ' + _edcMonto(antes) + ', ahora ' + _edcMonto(despues) + '.', 'edc:usa:' + sol.id);
    return r;
  };
  /* cambiarEstatusCotizacion (ya envuelta por proyecto-adicional y avisos-v2): un no administrador no saca una cotización
     de Autorizada (si la pasara a Borrador/Enviada/Rechazada podría editarla y volver a autorizarla). */
  const _edcBaseCamb = api.cambiarEstatusCotizacion;
  api.cambiarEstatusCotizacion = (...a) => {
    const c = _edcCot(a[1]);
    if (c && c.estatus === 'Autorizada' && a[2] !== 'Autorizada') {
      const u = exigir(a[0]);
      if (!_edcEsAdmin(u)) throw new Error('La cotización ' + c.id + ' está AUTORIZADA: solo un administrador puede cambiarle el estatus.');
    }
    return _edcBaseCamb(...a);
  };
  /* /cot-editar-autorizada-v1 */
};
