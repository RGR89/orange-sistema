/* modules/proyecto-sin-factura.js — proyecto pagado en efectivo, sin factura (proyecto-sin-factura-v1)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db, siguienteId } = require('../db');
const { _hoyMx } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api, redondea, _monedaProy, exigirAdministrativo, _trasladaPagosProy, _avisaCuentasPorReportes,
    exigirCobranza, calcCuenta, proyectosDeCuenta } = ctx;

  /* ═══════════ proyecto-sin-factura-v1: proyecto pagado en efectivo, sin factura ═══════════
     La casilla vive en proyectos (sin_factura). Se cobra en la CUENTA DUEÑA si la cotización ya se cobra en una cuenta por
     reportes (regla de cotizacion-una-vez); si no, en la cuenta propia del proyecto (con IVA, como con la 1ª factura). */
  try { db.exec('ALTER TABLE proyectos ADD COLUMN sin_factura INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE proyectos ADD COLUMN sin_factura_por TEXT'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE proyectos ADD COLUMN sin_factura_fecha TEXT'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE proyectos ADD COLUMN estatus_antes_archivo TEXT'); } catch (e) { /* ya existe */ }
  const _PY_MSG_FACT = 'Este proyecto está marcado como "Sin factura (pago en efectivo)". Desmarca la casilla en Proyectos › Administrativo antes de subir una factura.';
  /* estatus: sin caracteres invisibles (ancho cero, BOM, espacio duro) y sin espacios a los lados */
  const _pyNormEst = s => String(s == null ? '' : s).replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '').trim();
  const _pyEs = (s, v) => _pyNormEst(s).toLowerCase() === v;
  /* lista blanca de estatus de proyecto (los que hay en la BD y en el desplegable al 18/11/2026); "Cerrado" solo con el botón */
  const _PY_ESTATUS = ['Abierto', 'En proceso de cierre', 'Archivado', 'Cerrado'];
  const _pyCanonEst = s => { const n = _pyNormEst(s).toLowerCase(); return _PY_ESTATUS.find(x => x.toLowerCase() === n) || ''; };
  function _pySinFactura(idProyecto) {
    if (!idProyecto) return false;
    const p = db.prepare('SELECT sin_factura FROM proyectos WHERE id=?').get(String(idProyecto));
    return !!(p && Number(p.sin_factura) === 1);
  }
  /* Cuenta PROPIA del proyecto (tipo proyecto). */
  function _pyCuenta(idProyecto) {
    if (!idProyecto) return null;
    return db.prepare("SELECT * FROM cobranza WHERE tipo='proyecto' AND id_proyecto=? ORDER BY rowid LIMIT 1").get(String(idProyecto)) || null;
  }
  /* Cómo se cobra la cotización del proyecto:
     'propia'  = tiene cuenta propia y ninguna cuenta por reportes lo trae;
     'duena'   = no tiene cuenta propia y una cuenta por reportes suma su cotización (la misma consulta de proyectosDeCuenta);
     'doble'   = tiene cuenta propia Y alguna cuenta mensual que trae un reporte del proyecto (de cualquier tipo y fecha)
                 tiene saldo negativo. En caso de duda se marca doble (decisión del director 19/11): un falso positivo solo
                 frena el cierre y los pagos en efectivo hasta revisar a mano; un falso negativo cobraría dos veces;
     'ninguna' = ninguna de las dos. */
  function _pyCobro(idProyecto) {
    const id = String(idProyecto || '');
    const own = _pyCuenta(id);
    if (own) {
      const ms = db.prepare("SELECT DISTINCT c.* FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio JOIN cobranza c ON c.id=x.id_cobranza WHERE r.id_proyecto=? AND c.tipo='mensual' AND c.id<>? ORDER BY c.fecha_alta, c.id").all(id, own.id);
      for (const m of ms) { const cal = calcCuenta(m); if (cal.saldo < -0.005) return { modo: 'doble', propia: own, otra: m, saldoOtra: cal.saldo, monedaOtra: cal.moneda }; }
      return { modo: 'propia', cuenta: own };
    }
    const d = id ? db.prepare('SELECT c.id FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio JOIN cobranza c ON c.id=x.id_cobranza WHERE r.id_proyecto=? GROUP BY c.id ORDER BY c.fecha_alta, c.id LIMIT 1').get(id) : null;
    const otra = d ? db.prepare('SELECT * FROM cobranza WHERE id=?').get(d.id) : null;
    const otraCobra = !!(otra && otra.tipo === 'mensual');
    if (otraCobra && proyectosDeCuenta(otra.id)[id]) return { modo: 'duena', cuenta: otra };
    return { modo: 'ninguna' };
  }
  /* Facturas activas del proyecto: las de Administrativo (id_proyecto), las subidas a su cuenta propia (id_cobranza)
     y las que cubren su cuenta propia por reparto (cobranza_factura_cuentas). */
  function _pyFacturasActivas(idProyecto) {
    if (!idProyecto) return 0;
    const id = String(idProyecto);
    return db.prepare("SELECT COUNT(*) n FROM documentos d WHERE COALESCE(d.eliminado,0)=0 AND (d.id_proyecto=?" +
      " OR d.id_cobranza IN (SELECT c.id FROM cobranza c WHERE c.tipo='proyecto' AND c.id_proyecto=?)" +
      " OR d.id IN (SELECT l.id_documento FROM cobranza_factura_cuentas l JOIN cobranza c ON c.id=l.id_cobranza WHERE c.tipo='proyecto' AND c.id_proyecto=?))").get(id, id, id).n;
  }
  function _pyMon(n, moneda) {
    const v = redondea(Number(n) || 0), s = Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (v < 0 ? '-' : '') + (moneda === 'USD' ? 'US$' : '$') + s;
  }
  /* Mensaje del caso 'doble' (requisito, candado de pago y pantalla). */
  function _pyMsgDoble(cb) {
    return 'La cotización puede estar cobrada en dos cuentas: ' + cb.propia.id + ' (del proyecto) y ' + cb.otra.id +
      ' (saldo negativo ' + _pyMon(Math.abs(cb.saldoOtra), cb.monedaOtra) + '). Revisa en Cobranza antes de registrar más pagos o cerrar.';
  }
  /* Requisitos 4 y 5 del cierre cuando el proyecto va sin factura (misma forma de respuesta). */
  const _pyBaseCierre = ctx._cierreEvalua;
  ctx._cierreEvalua = function (token, p) {
    const r = _pyBaseCierre(token, p);
    try {
      if (!p || !p.id) return r;
      let sf = p.sin_factura;
      if (sf === undefined) { const x = db.prepare('SELECT sin_factura FROM proyectos WHERE id=?').get(p.id); sf = x ? x.sin_factura : 0; }
      if (!Number(sf)) return r;
      const nAut = db.prepare("SELECT COUNT(*) n FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'").get(p.id).n;
      const okF = nAut > 0;
      const reqF = { k: 'factura', ok: okF, txt: okF ? 'Sin factura (pago en efectivo)' : 'Sin factura (no hay cotización autorizada)' };
      let reqP;
      const cb = _pyCobro(p.id);
      if (cb.modo === 'doble') reqP = { k: 'pago', ok: false, txt: _pyMsgDoble(cb) };
      else if (cb.modo === 'duena') {
        const cal = calcCuenta(cb.cuenta), ok = cal.total > 0 && cal.saldo <= 0.005;
        reqP = { k: 'pago', ok, txt: ok ? 'Pagado al 100%' : 'Falta cobrar ' + _pyMon(cal.saldo, cal.moneda) + ' en ' + cb.cuenta.id + ' (pagado ' + _pyMon(cal.pagado, cal.moneda) + ' de ' + _pyMon(cal.total, cal.moneda) + ')' };
      } else if (cb.modo === 'propia') {
        const cal = calcCuenta(cb.cuenta), ok = cal.total > 0 && cal.saldo <= 1;
        reqP = { k: 'pago', ok, txt: ok ? 'Pagado al 100%' : 'Falta cobrar ' + _pyMon(cal.saldo, cal.moneda) + ' (pagado ' + _pyMon(cal.pagado, cal.moneda) + ' de ' + _pyMon(cal.total, cal.moneda) + ')' };
      } else reqP = { k: 'pago', ok: false, txt: 'Falta registrar el pago en Cobranza' };
      const req = r.req.map(x => x.k === 'factura' ? reqF : (x.k === 'pago' ? reqP : x));
      return { ...r, req, listo: req.every(x => x.ok) };
    } catch (e) { console.error('[proyecto-sin-factura] cierre:', e.message); return r; }
  };
  /* sincronizarCobranza: la misma lógica que la original (huella comprobada por el parche) más dos reglas:
     - un proyecto "sin factura" cuya cotización se cobra en otra cuenta (dueña) NO recibe cuenta propia, ni al cerrarse;
     - un proyecto "sin factura" sin cuenta dueña recibe su cuenta propia con los mismos valores que pone la original. */
  ctx.sincronizarCobranza = function (u) {
    const base = db.prepare("SELECT p.* FROM proyectos p WHERE (p.estatus='Cerrado' OR EXISTS (SELECT 1 FROM documentos d WHERE d.id_proyecto=p.id AND COALESCE(d.eliminado,0)=0))" +
      " AND NOT EXISTS (SELECT 1 FROM cobranza c WHERE c.id_proyecto=p.id)").all();
    const extra = db.prepare('SELECT p.* FROM proyectos p WHERE COALESCE(p.sin_factura,0)=1 AND NOT EXISTS (SELECT 1 FROM cobranza c WHERE c.id_proyecto=p.id)').all();
    const vistos = new Set(), faltan = [];
    base.concat(extra).forEach(p => {
      if (vistos.has(p.id)) return; vistos.add(p.id);
      if (Number(p.sin_factura) === 1 && _pyCobro(p.id).modo !== 'ninguna') return;
      faltan.push(p);
    });
    for (const p of faltan) {
      const iva = db.prepare("SELECT MAX(iva_pct) v FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'").get(p.id).v;
      db.prepare('INSERT INTO cobranza(id,tipo,id_proyecto,id_cliente,cliente,concepto,ref,moneda,monto_base,iva_pct,adicionales,notas,fecha_alta,creado_por) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(siguienteId('cuentaCobro'), 'proyecto', p.id, p.id_cliente || '', p.cliente || '', p.nombre || p.id, p.id,
             _monedaProy(p.id), 0, iva == null ? 16 : iva, 0, '', _hoyMx(), u ? u.nombre : 'sistema');
      try { const _c = db.prepare('SELECT id FROM cobranza WHERE id_proyecto=? ORDER BY rowid DESC').get(p.id); if (_c) { _trasladaPagosProy(p, _c.id); _avisaCuentasPorReportes(p, _c.id); } } catch (e) { console.error('cierre-proyectos: no pude pasar los pagos a Cobranza:', e.message); }
    }
  };
  /* Lo que Proyectos › Administrativo muestra del cobro (de la cuenta propia o de la dueña, con el IVA que esa cuenta tenga). */
  function _pyCobroPub(idProyecto) {
    const cb = _pyCobro(idProyecto);
    if (cb.modo === 'doble') return { modo: 'doble', idCuenta: cb.propia.id, cuentas: [cb.propia.id, cb.otra.id], mensaje: _pyMsgDoble(cb) };
    if (cb.modo === 'ninguna') return null;
    const cal = calcCuenta(cb.cuenta);
    return { modo: cb.modo, idCuenta: cb.cuenta.id, total: cal.total, pagado: cal.pagado, saldo: cal.saldo, moneda: cal.moneda, ivaPct: cal.ivaPct };
  }
  function _pyPagosPropia(idProyecto) {
    const own = _pyCuenta(idProyecto);
    if (!own) return { id: '', n: 0 };
    return { id: own.id, n: db.prepare('SELECT COUNT(*) n FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0').get(own.id).n };
  }
  /* Pagos vigentes de la cuenta DUEÑA (solo en modo 'duena'): si los hay, la cotización ya se cobró ahí. */
  function _pyPagosDuena(idProyecto) {
    const cb = _pyCobro(idProyecto);
    if (cb.modo !== 'duena') return { id: '', n: 0 };
    return { id: cb.cuenta.id, n: db.prepare('SELECT COUNT(*) n FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0').get(cb.cuenta.id).n };
  }
  /* Marcar / desmarcar la casilla (Administración y Cobranza). */
  api.proyectoSinFactura = (token, idProyecto, marcar) => {
    const u = exigirAdministrativo(token);
    const id = String(idProyecto || '');
    const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(id);
    if (!p) throw new Error('No encuentro ese proyecto.');
    /* Decisión 19/11 (opción A): también se marca en un proyecto Cerrado sin facturas; el estatus NO se toca. */
    const on =marcar === true || marcar === 1 || marcar === '1' || marcar === 'true';
    if (on) {
      if (_pyFacturasActivas(id) > 0) throw new Error('No se puede: este proyecto ya tiene facturas registradas.');
      db.transaction(() => {
        if (Number(p.sin_factura) !== 1) db.prepare('UPDATE proyectos SET sin_factura=1, sin_factura_por=?, sin_factura_fecha=? WHERE id=?').run(u.nombre || '', _hoyMx(), id);
        if (_pyCobro(id).modo === 'ninguna') {
          ctx.sincronizarCobranza(u);
          if (!_pyCuenta(id)) throw new Error('No se pudo crear la cuenta de Cobranza del proyecto. No se guardó la marca.');
        }
      })();
    } else if (Number(p.sin_factura) === 1) {
      const pg = _pyPagosPropia(id);   /* solo la cuenta PROPIA del proyecto; los pagos de una cuenta dueña no cuentan */
      if (pg.n > 0) throw new Error('No se puede quitar la marca: la cuenta ' + pg.id + ' del proyecto ya tiene pagos registrados sin factura.');
      const pd = _pyPagosDuena(id);   /* cuenta dueña con pagos: si se desmarca y luego se factura, se cobraría dos veces */
      if (pd.n > 0) throw new Error('No se puede quitar la marca: la cotización de este proyecto se cobra en ' + pd.id + ' y esa cuenta ya tiene pagos registrados. Si el cliente ahora quiere factura, revisa esa cuenta en Cobranza y anula los pagos que correspondan a este proyecto.');
      db.prepare('UPDATE proyectos SET sin_factura=0, sin_factura_por=NULL, sin_factura_fecha=NULL WHERE id=?').run(id);
    }
    const q = db.prepare('SELECT sin_factura_por, sin_factura_fecha FROM proyectos WHERE id=?').get(id) || {};
    const cp = on ? _pyCobroPub(id) : null;
    return { ok: true, sinFactura: on, por: on ? (q.sin_factura_por || '') : '', fecha: on ? (q.sin_factura_fecha || '') : '', idCuenta: cp ? cp.idCuenta : '' };
  };
  /* adminProyecto: estado de la casilla y, si está marcada, cómo va el cobro (campos nuevos; no se quita nada). */
  const _pyBaseAdm = api.adminProyecto;
  api.adminProyecto = (token, idProyecto) => {
    const r = _pyBaseAdm(token, idProyecto);
    try {
      const p = db.prepare('SELECT estatus, sin_factura, sin_factura_por, sin_factura_fecha FROM proyectos WHERE id=?').get(String(idProyecto || ''));
      if (p && r && typeof r === 'object') {
        const activo = Number(p.sin_factura) === 1, nFact = _pyFacturasActivas(idProyecto), cerrado = _pyEs(p.estatus, 'cerrado');
        const pg = activo ? _pyPagosPropia(idProyecto) : { id: '', n: 0 };
        const pd = activo ? _pyPagosDuena(idProyecto) : { id: '', n: 0 };
        r.sinFactura = { activo, por: activo ? (p.sin_factura_por || '') : '', fecha: activo ? (p.sin_factura_fecha || '') : '',
                         puede: nFact === 0, facturas: nFact, cerrado, pagosPropia: pg.n, cuentaPropia: pg.id,
                         pagosDuena: pd.n, cuentaDuena: pd.id };
        if (activo) { const cp = _pyCobroPub(idProyecto); if (cp) r.cobroEfectivo = cp; }
      }
    } catch (e) { console.error('[proyecto-sin-factura] adminProyecto:', e.message); }
    return r;
  };
  /* Con la casilla marcada no se sube factura al proyecto (ni en Administrativo ni en su cuenta propia de Cobranza). */
  const _pyBaseGFA = api.guardarFacturaAnticipo;
  api.guardarFacturaAnticipo = (token, d) => {
    exigirAdministrativo(token);
    d = d || {};
    if (_pySinFactura(d.idProyecto)) throw new Error(_PY_MSG_FACT);
    const cot = d.idCotizacion ? db.prepare('SELECT id_proyecto FROM cotizaciones WHERE id=?').get(String(d.idCotizacion)) : null;
    if (cot && _pySinFactura(cot.id_proyecto)) throw new Error(_PY_MSG_FACT);
    return _pyBaseGFA(token, d);
  };
  const _pyBaseCSF = api.cobranzaSubirFactura;
  api.cobranzaSubirFactura = (token, idCuenta, d) => {
    exigirCobranza(token);
    const rep = Array.isArray((d || {}).reparto) ? d.reparto : [];
    const ids = [idCuenta].concat(rep.map(x => (x || {}).id));
    ids.forEach((idc, i) => {
      const c = db.prepare('SELECT id, tipo, id_proyecto FROM cobranza WHERE id=?').get(String(idc || ''));
      if (!c || c.tipo !== 'proyecto' || !_pySinFactura(c.id_proyecto)) return;
      if (i === 0 || String(idc) === String(idCuenta)) throw new Error(_PY_MSG_FACT);
      throw new Error('La cuenta ' + c.id + ' (proyecto ' + c.id_proyecto + ') está marcada como "Sin factura (pago en efectivo)": quítala del reparto o desmarca la casilla en Proyectos › Administrativo.');
    });
    return _pyBaseCSF(token, idCuenta, d);
  };
  /* En la cuenta PROPIA de un proyecto que se factura, cada pago va ligado a una factura. */
  const _pyBasePago = api.cobranzaRegistrarPago;
  api.cobranzaRegistrarPago = (token, idCuenta, d) => {
    exigirCobranza(token);
    const c = db.prepare('SELECT tipo, id_proyecto FROM cobranza WHERE id=?').get(String(idCuenta || ''));
    const conFactura = !!(d && d.idDocumento !== undefined && d.idDocumento !== null && d.idDocumento !== '');
    if (c && c.tipo === 'proyecto' && !conFactura && !_pySinFactura(c.id_proyecto))
      throw new Error('Esta cuenta es de un proyecto que se factura: el pago debe ligarse a una de sus facturas. Si el cliente paga sin factura, marca "Sin factura (pago en efectivo)" en Proyectos › Administrativo.');
    if (c && c.tipo === 'proyecto' && !conFactura) {   /* marcado sin factura pero con posible cobro doble: no se aceptan más pagos en efectivo */
      const cb = _pyCobro(c.id_proyecto);
      if (cb.modo === 'doble') throw new Error(_pyMsgDoble(cb));
    }
    return _pyBasePago(token, idCuenta, d);
  };
  /* Estatus: "Cerrado" solo con el botón "Cerrar proyecto"; archivar guarda el estatus anterior y desarchivar lo restaura;
     si no llega estatus se conserva el actual. */
  const _pyBaseAct = api.actualizarProyecto;
  api.actualizarProyecto = (token, id, d) => {
    exigir(token);
    d = d || {};
    const act = db.prepare('SELECT estatus, estatus_antes_archivo FROM proyectos WHERE id=?').get(id);
    let est = _pyNormEst(d.estatus);
    if (act) {
      if (d.restaurarEstatus && _pyEs(act.estatus, 'archivado')) est = _pyCanonEst(act.estatus_antes_archivo) || 'Abierto';
      else if (!est) est = act.estatus || 'Abierto';
      else {
        const canon = _pyCanonEst(est);
        if (!canon) throw new Error('Estatus no válido: "' + est + '". Elige Abierto, En proceso de cierre o Archivado.');
        if (canon === 'Cerrado' && !_pyEs(act.estatus, 'cerrado')) throw new Error('Para cerrar el proyecto usa el botón "Cerrar proyecto" cuando cumpla los requisitos.');
        est = canon;
      }
      d = { ...d, estatus: est };
    }
    const r = _pyBaseAct(token, id, d);
    try {
      if (act && _pyEs(est, 'archivado') && !_pyEs(act.estatus, 'archivado')) db.prepare('UPDATE proyectos SET estatus_antes_archivo=? WHERE id=?').run(act.estatus || 'Abierto', id);
      else if (act && !_pyEs(est, 'archivado') && _pyEs(act.estatus, 'archivado')) db.prepare('UPDATE proyectos SET estatus_antes_archivo=NULL WHERE id=?').run(id);
    } catch (e) { console.error('[proyecto-sin-factura] archivo:', e.message); }
    return r;
  };
  /* Cobranza: la cuenta propia dice si su proyecto va sin factura (la pantalla muestra entonces "Registrar pago"). */
  const _pyBaseDet = api.cobranzaDetalle;
  api.cobranzaDetalle = (token, id) => {
    const r = _pyBaseDet(token, id);
    try { if (r && r.cuenta && r.cuenta.tipo === 'proyecto' && _pySinFactura(r.cuenta.idProyecto)) r.cuenta.sinFactura = true; }
    catch (e) { console.error('[proyecto-sin-factura] cobranzaDetalle:', e.message); }
    return r;
  };
  const _pyBaseListar = api.cobranzaListar;
  api.cobranzaListar = (token) => {
    const r = _pyBaseListar(token);
    try {
      const sf = new Set(db.prepare('SELECT id FROM proyectos WHERE COALESCE(sin_factura,0)=1').all().map(x => x.id));
      const lista = Array.isArray(r) ? r : (r && r.cuentas) || [];
      if (sf.size) lista.forEach(c => { if (c && c.tipo === 'proyecto' && sf.has(c.idProyecto)) c.sinFactura = true; });
    } catch (e) { console.error('[proyecto-sin-factura] cobranzaListar:', e.message); }
    return r;
  };
  /* /proyecto-sin-factura-v1 */
};
