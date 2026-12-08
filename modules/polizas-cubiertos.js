/* modules/polizas-cubiertos.js — reportes cubiertos por póliza (polizas-e2a-v1)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db } = require('../db');
const { _hoyMx } = require('../lib/fechas');

module.exports = function cargar(ctx) {
  const { api, exigirCobranza, _pzExigirAdmin } = ctx;

  /* ═══════════ polizas-e2a-v1: REPORTES CUBIERTOS POR PÓLIZA ═══════════
     Un reporte "cubierto por póliza" no se cobra: no sale en Cobranza como disponible ni se puede vincular a una cuenta.
     La oficina lo marca/desmarca en Pólizas › Reportes del cliente. Si la póliza tiene encendido "los reportes nuevos
     nacen cubiertos", todo reporte NUEVO del cliente que no sea de proyecto nace marcado. */
  try { db.exec('ALTER TABLE reportes ADD COLUMN cubierto_poliza INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE reportes ADD COLUMN id_poliza TEXT'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE reportes ADD COLUMN cubierto_por TEXT'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE reportes ADD COLUMN cubierto_fecha TEXT'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE polizas ADD COLUMN reportes_cubiertos INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
  /* Reportes del cliente de la póliza: por id o, si el cliente está duplicado, por el mismo nombre (criterio de cobranzaReportesDisponibles).
     Requiere "LEFT JOIN clientes cl ON cl.id=r.id_cliente" en la consulta. */
  const _e2aClienteSql = '(r.id_cliente=? OR (cl.nombre IS NOT NULL AND LOWER(TRIM(cl.nombre))=LOWER(TRIM(?))))';
  const _e2aClientePar = p => [p.id_cliente || '', p.cliente || ''];
  const _e2aSi = v => v === true || v === 1 || v === '1' || v === 'true';
  function _e2aPoliza(id) {
    const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(String(id == null ? '' : id));
    if (!p) throw new Error('No encuentro esa póliza.');
    return p;
  }
  /* Póliza activa con "nacen cubiertos" encendido que corresponde al cliente del reporte, o null. */
  function _e2aPolizaQueCubre(idCliente) {
    const id = String(idCliente == null ? '' : idCliente);
    if (!id) return null;
    const cli = db.prepare('SELECT nombre FROM clientes WHERE id=?').get(id);
    const nom = cli && cli.nombre ? String(cli.nombre).trim() : '';
    return db.prepare("SELECT * FROM polizas WHERE estatus='Activa' AND COALESCE(reportes_cubiertos,0)=1 AND (id_cliente=? OR (?<>'' AND LOWER(TRIM(COALESCE(cliente,'')))=LOWER(TRIM(?)))) ORDER BY id LIMIT 1").get(id, nom, nom) || null;
  }
  /* Si el reporte está cubierto, no se puede vincular a una cuenta. */
  function _e2aNoCubierto(folio) {
    const x = db.prepare('SELECT folio, id_poliza FROM reportes WHERE folio=? AND COALESCE(cubierto_poliza,0)=1').get(String(folio == null ? '' : folio));
    if (x) throw new Error(x.folio + ' está cubierto por la póliza ' + (x.id_poliza || '') + ' y no se cobra. Si se va a cobrar aparte, quítale la marca en Pólizas › Reportes del cliente.');
  }
  /* crearReporte (ya envuelta por avisos-v2): tras crear, si el cliente tiene póliza con "nacen cubiertos", se marca. */
  const _e2aBaseRep = api.crearReporte;
  api.crearReporte = (...a) => {
    const r = _e2aBaseRep(...a);
    try {
      const rep = r && r.folio ? db.prepare('SELECT folio, id_cliente, id_proyecto FROM reportes WHERE folio=?').get(r.folio) : null;
      if (rep && !String(rep.id_proyecto == null ? '' : rep.id_proyecto).trim()) {
        const p = _e2aPolizaQueCubre(rep.id_cliente);
        if (p) db.prepare("UPDATE reportes SET cubierto_poliza=1, id_poliza=?, cubierto_por='SISTEMA', cubierto_fecha=? WHERE folio=?").run(p.id, _hoyMx(), rep.folio);
      }
    } catch (e) { console.error('[polizas-e2a]', e.message); }
    return r;
  };
  /* Cobranza: los cubiertos no aparecen como disponibles. */
  const _e2aBaseDisp = api.cobranzaReportesDisponibles;
  api.cobranzaReportesDisponibles = (...a) => {
    const r = _e2aBaseDisp(...a);
    if (!Array.isArray(r)) return r;
    let cub;
    try { cub = new Set(db.prepare('SELECT folio FROM reportes WHERE COALESCE(cubierto_poliza,0)=1').all().map(x => x.folio)); }
    catch (e) { console.error('[polizas-e2a]', e.message); return r; }
    if (!cub.size) return r;
    return r.filter(x => !(x && cub.has(x.folio)));
  };
  /* Cobranza: candado al vincular (uno o varios). */
  const _e2aBaseVinc = api.cobranzaVincularReporte;
  api.cobranzaVincularReporte = (token, idCuenta, idOt, folio, monto) => {
    exigirCobranza(token);
    _e2aNoCubierto(folio);
    return _e2aBaseVinc(token, idCuenta, idOt, folio, monto);
  };
  const _e2aBaseVincs = api.cobranzaVincularReportes;
  api.cobranzaVincularReportes = (token, idCuenta, items, idOt) => {
    exigirCobranza(token);
    if (Array.isArray(items)) items.forEach(x => _e2aNoCubierto((x || {}).folio));
    return _e2aBaseVincs(token, idCuenta, items, idOt);
  };
  /* Pólizas › Reportes del cliente. mes = 'YYYY-MM' | 'anteriores' | '' (el más reciente). */
  api.polizaReportes = (token, idPoliza, mes) => {
    const u = ctx._pzExigirVer(token);
    const p = _e2aPoliza(idPoliza);
    const par = _e2aClientePar(p);
    const meses = db.prepare('SELECT DISTINCT substr(r.fecha,1,7) m FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente WHERE COALESCE(r.eliminado,0)=0 AND ' + _e2aClienteSql + ' ORDER BY m DESC')
      .all(...par).map(x => String(x.m || '')).filter(m => /^\d{4}-\d{2}$/.test(m));
    const recientes = meses.slice(0, 3), hayAnteriores = meses.length > 3;
    let m = String(mes == null ? '' : mes);
    if (!(m === 'anteriores' ? hayAnteriores : meses.indexOf(m) >= 0)) m = meses[0] || '';
    let filas = [];
    if (m) {
      const ant = m === 'anteriores';
      filas = db.prepare("SELECT r.folio, r.fecha, r.tipo_trabajo tipo, r.descripcion, r.id_proyecto, COALESCE(r.cubierto_poliza,0) cub, COALESCE(pe.nombre,'') tecnico, " +
          "(SELECT cr.id_cobranza FROM cobranza_reportes cr WHERE cr.folio=r.folio LIMIT 1) cuenta " +
          'FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente LEFT JOIN personal pe ON pe.id=r.id_tecnico ' +
          'WHERE COALESCE(r.eliminado,0)=0 AND ' + _e2aClienteSql + (ant ? ' AND substr(r.fecha,1,7) < ?' : ' AND substr(r.fecha,1,7) = ?') +
          ' ORDER BY r.fecha, r.folio')
        .all(...par, ant ? recientes[recientes.length - 1] : m);
    }
    const reportes = filas.map(x => {
      const idProyecto = String(x.id_proyecto == null ? '' : x.id_proyecto).trim(), cuenta = x.cuenta ? String(x.cuenta) : '';
      const cubierto = Number(x.cub) === 1;
      return { folio: x.folio, fecha: x.fecha || '', tecnico: x.tecnico || '', tipo: x.tipo || '', descripcion: String(x.descripcion || '').slice(0, 140),
               idProyecto, cuenta, cubierto, puede: !idProyecto && (cubierto || !cuenta),
               motivo: idProyecto ? 'Proyecto ' + idProyecto : (cuenta ? 'En cuenta ' + cuenta : '') };
    });
    const resumen = { cubiertos: 0, aparte: 0, proyecto: 0 };
    reportes.forEach(x => { if (x.cubierto) resumen.cubiertos++; else if (x.idProyecto) resumen.proyecto++; else resumen.aparte++; });
    return { idPoliza: p.id, cliente: p.cliente || '', mes: m, recientes, hayAnteriores, nacenCubiertos: Number(p.reportes_cubiertos) === 1,
             esAdmin: !!(u.accesos && u.accesos.personal), reportes, resumen };
  };
  api.polizaMarcarReporte = (token, idPoliza, folio, on) => {
    const u = ctx._pzExigirVer(token);
    const p = _e2aPoliza(idPoliza);
    const x = db.prepare('SELECT r.folio, r.id_proyecto, (SELECT cr.id_cobranza FROM cobranza_reportes cr WHERE cr.folio=r.folio LIMIT 1) cuenta ' +
        'FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente WHERE r.folio=? AND COALESCE(r.eliminado,0)=0 AND ' + _e2aClienteSql)
      .get(String(folio == null ? '' : folio), ..._e2aClientePar(p));
    if (!x) throw new Error('Ese reporte no es de este cliente.');
    if (_e2aSi(on)) {
      const idP = String(x.id_proyecto == null ? '' : x.id_proyecto).trim();
      if (idP) throw new Error(x.folio + ' es del proyecto ' + idP + ': se cobra en su proyecto, no entra a la póliza.');
      if (x.cuenta) throw new Error(x.folio + ' ya está en la cuenta ' + x.cuenta + '. Quítalo de esa cuenta antes de marcarlo como cubierto por póliza.');
      db.prepare('UPDATE reportes SET cubierto_poliza=1, id_poliza=?, cubierto_por=?, cubierto_fecha=? WHERE folio=?').run(p.id, u.nombre || '', _hoyMx(), x.folio);
    } else {
      db.prepare("UPDATE reportes SET cubierto_poliza=0, id_poliza='', cubierto_por=?, cubierto_fecha=? WHERE folio=?").run(u.nombre || '', _hoyMx(), x.folio);
    }
    return { ok: true };
  };
  api.polizaMarcarMes = (token, idPoliza, mes) => {
    const u = ctx._pzExigirVer(token);
    const p = _e2aPoliza(idPoliza);
    const m = String(mes == null ? '' : mes);
    if (!/^\d{4}-\d{2}$/.test(m)) throw new Error('Elige un mes.');
    const hoy = _hoyMx();
    let n = 0;
    db.transaction(() => {
      const folios = db.prepare("SELECT r.folio FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente WHERE COALESCE(r.eliminado,0)=0 AND COALESCE(r.cubierto_poliza,0)=0 " +
          "AND TRIM(COALESCE(r.id_proyecto,''))='' AND NOT EXISTS (SELECT 1 FROM cobranza_reportes cr WHERE cr.folio=r.folio) AND substr(r.fecha,1,7)=? AND " + _e2aClienteSql)
        .all(m, ..._e2aClientePar(p)).map(x => x.folio);
      const up = db.prepare('UPDATE reportes SET cubierto_poliza=1, id_poliza=?, cubierto_por=?, cubierto_fecha=? WHERE folio=?');
      folios.forEach(f => { up.run(p.id, u.nombre || '', hoy, f); n++; });
    })();
    return { ok: true, n };
  };
  api.polizaReportesNacen = (token, idPoliza, on) => {
    _pzExigirAdmin(token);
    const p = _e2aPoliza(idPoliza);
    db.prepare('UPDATE polizas SET reportes_cubiertos=? WHERE id=?').run(_e2aSi(on) ? 1 : 0, p.id);
    return { ok: true };
  };
  /* /polizas-e2a-v1 */
};
