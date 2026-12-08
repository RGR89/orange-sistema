/* modules/administrativo.js — Proyectos › Administrativo: facturas, estado de pago y cierre de proyecto
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const crypto = require('crypto');
const storage = require('../lib/storage');
const { db, siguienteId } = require('../db');
const { _hoyMx, _ahoraMx } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api, redondea } = ctx;
  Object.assign(ctx, { _puedeAdmin, exigirAdministrativo, _cierreEvalua, _trasladaPagosProy,
    _avisaCuentasPorReportes });   /* funciones (declaradas abajo) */

  /* ═══════════ administrativo-facturas-v1: ADMINISTRATIVO (facturas de anticipo) ═══════════ */
  const DIR_FACT = storage.rutaLocal('facturas');   /* fase2-storage-v1 */
  db.exec(`CREATE TABLE IF NOT EXISTS documentos(
  id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT, id_proyecto TEXT, id_cotizacion TEXT, id_cobranza TEXT,
  uuid TEXT, serie TEXT, folio TEXT, fecha TEXT, subtotal REAL, iva REAL, total REAL, rfc_receptor TEXT, moneda TEXT,
  archivo_xml TEXT, archivo_pdf TEXT, sha_xml TEXT, sha_pdf TEXT, subido_por TEXT, fecha_subida TEXT,
  eliminado INTEGER DEFAULT 0, eliminado_por TEXT, fecha_eliminado TEXT, motivo_eliminado TEXT)`);
  function _puedeAdmin(u) { return !!(u && u.accesos && (u.accesos.cobranza || u.accesos.personal)); }
  function exigirAdministrativo(token) { const u = exigir(token); if (!_puedeAdmin(u)) throw new Error('No tienes acceso al área administrativa.'); return u; }
  function _atrib(tag, nombre) { const m = String(tag || '').match(new RegExp('\\b' + nombre + '="([^"]*)"')); return m ? m[1] : ''; }
  function _leerCfdi(xml) {
    xml = String(xml || '');
    const comp = (xml.match(/<(?:\w+:)?Comprobante\b[^>]*>/) || [''])[0];
    if (!comp) throw new Error('Ese XML no parece un CFDI (no encuentro el Comprobante).');
    const rec = (xml.match(/<(?:\w+:)?Receptor\b[^>]*>/) || [''])[0];
    const tim = (xml.match(/<(?:\w+:)?TimbreFiscalDigital\b[^>]*>/) || [''])[0];
    const uuid = _atrib(tim, 'UUID').toUpperCase();
    if (!uuid) throw new Error('El XML no está timbrado (no trae UUID).');
    const subtotal = parseFloat(_atrib(comp, 'SubTotal')) || 0, total = parseFloat(_atrib(comp, 'Total')) || 0;
    const trasl = (xml.match(/<(?:\w+:)?Impuestos\b[^>]*TotalImpuestosTrasladados="([^"]*)"/) || [])[1];
    const iva = trasl != null ? (parseFloat(trasl) || 0) : Math.round((total - subtotal) * 100) / 100;
    return { uuid, serie: _atrib(comp, 'Serie'), folio: _atrib(comp, 'Folio'), fecha: _atrib(comp, 'Fecha').slice(0, 10),
             subtotal, iva, total, rfc: _atrib(rec, 'Rfc'), moneda: _atrib(comp, 'Moneda') || 'MXN' };
  }
  /* administrativo-tipo-v1 */
  function _pctDe(d) {
    if (d && d.tipo === 'total') return 100;
    if (d && d.tipo === 'otro') { const p = parseFloat(d.pct); if (!(p > 0 && p <= 100)) throw new Error('El porcentaje debe ser mayor que 0 y hasta 100.'); return Math.round(p * 100) / 100; }
    return 70;
  }
  function _tipoDoc(pct) { return pct === 70 ? 'Factura de anticipo' : pct === 100 ? 'Factura de pago total' : 'Factura parcial (' + pct + '%)'; }
  function _anticipoDe(idCot, pct) {
    const c = db.prepare('SELECT id,total,id_proyecto,estatus,moneda,tipo_cambio FROM cotizaciones WHERE id=?').get(idCot);
    if (!c) throw new Error('No encuentro la cotización ' + idCot);
    return { cot: c, anticipo: Math.round((c.total || 0) * (pct || 70) ) / 100 };
  }
  function _checaFactura(d) {
    const x = _leerCfdi(Buffer.from(String(d.xmlB64 || ''), 'base64').toString('utf8'));
    let pct = _pctDe(d);
    let { cot, anticipo } = _anticipoDe(d.idCotizacion, pct);
    const resto = d.tipo === 'resto';   /* segunda-factura-v1: finiquito = lo que falta por facturar */
    if (resto) {
      const fi = _factInfo(d.idCotizacion);
      if (fi.restante <= 1) throw new Error('La cotización ' + cot.id + ' ya está facturada al 100%.');
      anticipo = fi.restante; pct = fi.pctResta;
    }
    const avisos = [];
    /* factura-moneda-tc-v1: factura en otra moneda que su cotización (lo normal: cotización en USD, factura en MXN).
       El tipo de cambio de la factura sale de d.tc; si no viene, se sugiere total de la factura ÷ lo esperado.
       El avance de la cotización se lleva con el EQUIVALENTE en la moneda de la cotización. */
    const mf = String(x.moneda || 'MXN').toUpperCase(), mc = String(cot.moneda || 'MXN').toUpperCase();
    const cruzada = mf !== mc, tcCot = Number(cot.tipo_cambio) || 0;
    let tc = 0, tcSug = 0, equiv = x.total;
    const sm = m => m === 'USD' ? 'US$' : '$';
    if (cruzada) {
      if (mc === 'USD') tcSug = anticipo > 0 ? redondea(x.total / anticipo, 4) : tcCot;
      else tcSug = x.total > 0 ? redondea(anticipo / x.total, 4) : tcCot;
      tc = Number(d.tc) > 0 ? redondea(Number(d.tc), 4) : tcSug;
      if (!(tc > 0)) throw new Error('Captura el tipo de cambio de la factura.');
      equiv = mc === 'USD' ? redondea(x.total / tc) : redondea(x.total * tc);
    }
    if (Math.abs(equiv - anticipo) > 1) avisos.push(cruzada
      ? 'Al tipo de cambio ' + tc + ', la factura (' + sm(mf) + x.total.toFixed(2) + ' ' + mf + ') equivale a ' + sm(mc) + equiv.toFixed(2) + ' y no coincide con el ' + pct + '% de ' + cot.id + ' (' + sm(mc) + anticipo.toFixed(2) + ').'
      : 'El total de la factura ($' + x.total.toFixed(2) + ') no coincide con el ' + pct + '% de ' + cot.id + ' ($' + anticipo.toFixed(2) + ').');
    const dup = db.prepare('SELECT id,id_proyecto,id_cotizacion FROM documentos WHERE uuid=? AND COALESCE(eliminado,0)=0').get(x.uuid);
    if (!dup) {   /* segunda-factura-v1: tope del 100% (factura-moneda-tc-v1: con el equivalente) */
      const fi = _factInfo(cot.id);
      if (fi.total > 0 && fi.facturado + equiv > fi.total + 1) throw new Error('Esta factura (' + sm(mc) + equiv.toFixed(2) + (cruzada ? ' equivalentes' : '') + ') rebasa el 100% de ' + cot.id + ': ya se facturó ' + sm(mc) + fi.facturado.toFixed(2) + ' de ' + sm(mc) + fi.total.toFixed(2) + ' y faltan ' + sm(mc) + fi.restante.toFixed(2) + '.');
    }
    return { x, cot, anticipo, pct, avisos, dup, resto, cruzada, tc, tcSug, tcCot, equiv, monedaFact: mf, monedaCot: mc };
  }

  api.leerFacturaXml = (token, d) => {
    exigirAdministrativo(token);
    const r = _checaFactura(d);
    return { ...r.x, cruzada: r.cruzada, tc: r.tc, tcSug: r.tcSug, tcCot: r.tcCot, equiv: r.equiv, monedaFact: r.monedaFact, monedaCot: r.monedaCot, anticipo: r.anticipo, pct: r.pct, avisos: r.avisos, duplicada: r.dup ? ('Ya está registrada en ' + (r.dup.id_proyecto || '—') + ' / ' + (r.dup.id_cotizacion || '—')) : '' };
  };
  api.adminProyecto = (token, idProyecto) => {
    exigirAdministrativo(token);
    const cots = db.prepare("SELECT id,fecha,descripcion,total,moneda,tipo_cambio FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY id").all(idProyecto);
    const docs = db.prepare('SELECT id,tipo,id_cotizacion,uuid,serie,folio,fecha,subtotal,iva,total,rfc_receptor,moneda,tc_factura,total_equiv,archivo_xml,archivo_pdf,subido_por,fecha_subida FROM documentos WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 ORDER BY id').all(idProyecto);
    return { puedeQuitar: !!(exigir(token).accesos || {}).personal,
      cotizaciones: cots.map(c => {
        const ds = docs.filter(x => x.id_cotizacion === c.id);
        return { ...c, anticipo: Math.round((c.total || 0) * 0.7 * 100) / 100, facturado: Math.round(ds.reduce((s, x) => s + (x.total || 0), 0) * 100) / 100, pendiente: ds.length === 0 };
      }), documentos: docs };
  };
  /* cierre-proyectos-v1: aviso de cierre + estado de pago de las facturas del proyecto */
  ['pago_estado TEXT', 'pago_monto REAL', 'pago_fecha TEXT', 'pago_tc REAL', 'pago_por TEXT', 'pago_trasladado INTEGER DEFAULT 0']
    .forEach(c => { try { db.exec('ALTER TABLE documentos ADD COLUMN ' + c); } catch (e) { /* ya existe */ } });
  const _ESTADOS_PAGO = { pendiente: 'Pendiente', parcial: 'Parcial', pagada: 'Pagada' };
  const _OT_FIN = /terminad|cancelad|cerrad|completad|finalizad|realizad|anulad/i;
  function _cierreEvalua(token, p) {
    const req = [];
    /* 1. Material cotizado comprado e instalado */
    let falta = [];
    try {
      api.comparativoCompras(token, p.id).filas.forEach(f => { if ((f.cantCotizada || 0) > 0 && (f.cantPendiente || 0) > 0.0001) falta.push(f.descripcion || f.idMaterial); });
    } catch (e) { /* sin comparativo */ }
    let sinInstalar = [];
    try {
      (api.datosDeProyecto(token, p.id) || { materiales: [] }).materiales.forEach(m => { if ((m.cotizada || 0) > 0 && (m.pendiente || 0) > 0.0001) sinInstalar.push(m.nombre); });
    } catch (e) { /* sin datos */ }
    const nMat = new Set(falta.concat(sinInstalar)).size;
    req.push({ k: 'material', ok: nMat === 0,
      txt: nMat === 0 ? 'Material cotizado comprado e instalado' : (falta.length ? falta.length + ' material(es) sin comprar' : '') + (falta.length && sinInstalar.length ? ' · ' : '') + (sinInstalar.length ? sinInstalar.length + ' sin instalar' : '') });
    /* 2. Sin reportes abiertos (órdenes de trabajo del proyecto sin terminar) */
    const abiertos = db.prepare(`SELECT id, estatus FROM ordenes_trabajo WHERE id_proyecto=? AND COALESCE(folio_reporte,'')=''`).all(p.id)
      .filter(o => !_OT_FIN.test(String(o.estatus || '')));
    req.push({ k: 'reportes', ok: abiertos.length === 0, txt: abiertos.length === 0 ? 'Sin reportes abiertos' : (abiertos.length === 1 ? 'Hay 1 reporte abierto' : 'Hay ' + abiertos.length + ' reportes abiertos') });
    /* 3. Cotizaciones autorizadas o rechazadas */
    const cots = db.prepare(`SELECT id, estatus FROM cotizaciones WHERE id_proyecto=?`).all(p.id);
    const sinResolver = cots.filter(c => c.estatus === 'Borrador' || c.estatus === 'Enviada');
    const aut = cots.filter(c => c.estatus === 'Autorizada');
    req.push({ k: 'cotizaciones', ok: sinResolver.length === 0 && aut.length > 0,
      txt: sinResolver.length ? sinResolver.length + ' cotización(es) en ' + [...new Set(sinResolver.map(c => c.estatus.toLowerCase()))].join('/') + ' (' + sinResolver.map(c => c.id).join(', ') + ')'
         : aut.length ? 'Cotizaciones autorizadas o rechazadas' : 'No tiene cotizaciones autorizadas' });
    /* 4. Factura registrada para cada cotización autorizada */
    const docs = db.prepare(`SELECT * FROM documentos WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 ORDER BY id`).all(p.id);
    const sinFact = aut.filter(c => !_factInfo(c.id).cerrada);   /* segunda-factura-v1: se exige el 100% facturado */
    req.push({ k: 'factura', ok: aut.length > 0 && sinFact.length === 0,
      txt: !aut.length ? 'Sin factura (no hay cotización autorizada)' : sinFact.length === 0 ? 'Factura registrada' : 'Falta facturar ' + sinFact.map(c => { const f = _factInfo(c.id); return c.id + (f.n ? ' (resta ' + f.pctResta + '%)' : ''); }).join(', ') });
    /* 5. Facturas pagadas */
    const noPag = docs.filter(d => _estadoPagoDoc(d) !== 'Pagada');
    req.push({ k: 'pago', ok: docs.length > 0 && noPag.length === 0,
      txt: !docs.length ? 'Factura pendiente de pago' : noPag.length === 0 ? 'Factura pagada' : (noPag.length === 1 ? 'Factura ' : noPag.length + ' facturas ') + (noPag.some(d => _estadoPagoDoc(d) === 'Parcial') ? 'con pago parcial' : 'pendiente de pago') });
    return { id: p.id, nombre: p.nombre || '', cliente: p.cliente || '', estatus: p.estatus || '', listo: req.every(r => r.ok), req };
  }
  api.cierreProyecto = (token, idProyecto) => {
    exigir(token);
    const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
    if (!p) throw new Error('No encuentro ese proyecto.');
    return ctx._cierreEvalua(token, p);
  };
  api.proyectosPorCerrar = (token) => {
    exigir(token);
    return db.prepare(`SELECT * FROM proyectos WHERE estatus IN ('Abierto','En proceso de cierre') ORDER BY id`).all()
      .map(p => ctx._cierreEvalua(token, p)).filter(r => r.listo)
      .map(r => ({ id: r.id, nombre: r.nombre, cliente: r.cliente, req: r.req }));
  };
  api.cerrarProyecto = (token, idProyecto) => {
    const u = exigir(token);
    const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
    if (!p) throw new Error('No encuentro ese proyecto.');
    if (p.estatus === 'Cerrado') throw new Error('El proyecto ya está cerrado.');
    const ev = ctx._cierreEvalua(token, p);
    if (!ev.listo) throw new Error('Todavía no cumple para cerrarse: ' + ev.req.filter(r => !r.ok).map(r => r.txt).join('; ') + '.');
    db.prepare(`UPDATE proyectos SET estatus='Cerrado', fecha_fin=CASE WHEN COALESCE(fecha_fin,'')='' THEN ? ELSE fecha_fin END WHERE id=?`).run(_hoyMx(), idProyecto);
    try { ctx.sincronizarCobranza(u); } catch (e) { console.error('cierre: no pude crear la cuenta de Cobranza:', e.message); }
    return { ok: true };
  };
  /* Estado de pago de una factura del proyecto (antes de que exista la cuenta de Cobranza). */
  api.facturaEstadoPago = (token, d) => {
    const u = exigirAdministrativo(token);
    d = d || {};
    const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(Number(d.id));
    if (!f || !f.id_proyecto) throw new Error('No encuentro esa factura.');
    if (db.prepare('SELECT 1 FROM cobranza WHERE id_proyecto=?').get(f.id_proyecto))
      throw new Error('Este proyecto ya tiene cuenta en Cobranza: registra el pago allá.');
    const est = _ESTADOS_PAGO[String(d.estado || '').toLowerCase()];
    if (!est) throw new Error('Elige el estado de pago: Pendiente, Parcial o Pagada.');
    const total = Number(f.total) || 0;
    if (est === 'Pendiente') {
      db.prepare('UPDATE documentos SET pago_estado=NULL, pago_monto=NULL, pago_fecha=NULL, pago_tc=NULL, pago_por=NULL, pago_trasladado=0 WHERE id=?').run(f.id);
      return { ok: true };
    }
    const fecha = String(d.fecha || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Captura la fecha del pago.');
    let monto = est === 'Pagada' ? total : redondea(d.monto);
    if (!(monto > 0)) throw new Error('El monto pagado debe ser mayor a cero.');
    if (est === 'Parcial' && monto >= total - 0.005) throw new Error('El monto alcanza el total de la factura: márcala como Pagada.');
    if (monto > total + 0.005) throw new Error('El monto es mayor al total de la factura.');
    let tc = 0;
    if (String(f.moneda || 'MXN').toUpperCase() === 'USD') {
      tc = Number(d.tc);
      if (!(tc > 0)) throw new Error('La factura es en USD: captura el tipo de cambio del pago.');
    }
    db.prepare('UPDATE documentos SET pago_estado=?, pago_monto=?, pago_fecha=?, pago_tc=?, pago_por=?, pago_trasladado=0 WHERE id=?')
      .run(est, monto, fecha, tc || null, u.nombre || '', f.id);
    return { ok: true };
  };
  /* Al crearse la cuenta de Cobranza de un proyecto, los pagos capturados en Proyectos pasan como pagos de la cuenta. */
  function _trasladaPagosProy(p, idCuenta) {
    const docs = db.prepare(`SELECT * FROM documentos WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 AND pago_estado IN ('Parcial','Pagada') AND COALESCE(pago_trasladado,0)=0 ORDER BY pago_fecha, id`).all(p.id);
    for (const f of docs) {
      const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta), cal = ctx.calcCuenta(c);
      let monto = redondea(f.pago_monto);
      if (cal.saldo > 0.005 && monto > cal.saldo) monto = cal.saldo;     // por diferencia de IVA/redondeo no se rebasa el saldo
      if (!(monto > 0)) continue;
      let tipo;
      if (cal.nPagos === 0) tipo = monto >= cal.total - 0.5 ? 'Pago total' : 'Anticipo';
      else tipo = (cal.saldo - monto) <= 0.5 ? 'Finiquito' : 'Abono';
      const usd = cal.moneda === 'USD', tc = usd ? (Number(f.pago_tc) || 0) : 0, mxn = usd ? redondea(monto * tc) : monto;
      const id = siguienteId('pagoCobro');
      db.prepare(`INSERT INTO cobranza_pagos(id,id_cobranza,tipo,fecha,monto,tc,monto_mxn,comentario,registro,fecha_alta) VALUES(?,?,?,?,?,?,?,?,?,?)`)
        .run(id, idCuenta, tipo, f.pago_fecha || _hoyMx(), monto, tc, mxn, 'Capturado en Proyectos', f.pago_por || 'sistema', _ahoraMx());
      db.prepare('UPDATE cobranza_pagos SET id_documento=? WHERE id=?').run(f.id, id);
      db.prepare('UPDATE documentos SET pago_trasladado=1 WHERE id=?').run(f.id);
    }
  }
  /* adminProyecto: cada factura trae su estado de pago (de Proyectos o, ya en Cobranza, de sus pagos). */
  const _adminBaseCierre = api.adminProyecto;
  api.adminProyecto = (token, idProyecto) => {
    const r = _adminBaseCierre(token, idProyecto);
    const cta = db.prepare('SELECT id FROM cobranza WHERE id_proyecto=?').get(idProyecto);
    r.enCobranza = !!cta;
    r.documentos = r.documentos.map(x => {
      const f = db.prepare('SELECT moneda,pago_estado,pago_monto,pago_fecha,pago_tc FROM documentos WHERE id=?').get(x.id) || {};
      let pago;
      if (cta) {
        const cobrado = ctx._cobradoDocCob(db.prepare('SELECT * FROM documentos WHERE id=?').get(x.id)), total = Number(x.total) || 0;
        const ult = db.prepare('SELECT fecha FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0 ORDER BY fecha DESC, id DESC').get(x.id);
        pago = { estado: cobrado <= 0.005 ? 'Pendiente' : (total - cobrado <= 1 ? 'Pagada' : 'Parcial'), monto: cobrado, fecha: ult ? ult.fecha : '', tc: 0, fuente: 'cobranza' };
      } else pago = { estado: f.pago_estado || 'Pendiente', monto: f.pago_monto || 0, fecha: f.pago_fecha || '', tc: f.pago_tc || 0, fuente: 'proyecto' };
      return { ...x, moneda: f.moneda || 'MXN', pago };
    });
    return r;
  };

  api.guardarFacturaAnticipo = (token, d) => {
    const u = exigirAdministrativo(token);
    const r = _checaFactura(d);
    if (r.dup) throw new Error('Esa factura ya está registrada (UUID repetido): ' + (r.dup.id_proyecto || '—') + ' / ' + (r.dup.id_cotizacion || '—') + '.');
    if (r.cot.id_proyecto !== d.idProyecto) throw new Error('La cotización ' + r.cot.id + ' no pertenece al proyecto ' + d.idProyecto + '.');
    if (r.avisos.length && !d.confirmaDiferencia) throw new Error('Falta confirmar: ' + r.avisos.join(' '));
    const pdf = Buffer.from(String(d.pdfB64 || ''), 'base64'), xml = Buffer.from(String(d.xmlB64 || ''), 'base64');
    if (!pdf.length || pdf.slice(0, 5).toString() !== '%PDF-') throw new Error('El PDF no es válido (elige el PDF de la factura).');
    const dir = storage.clave('facturas', String(d.idProyecto).replace(/[^\w.-]/g, '_'));   /* fase2-storage-v1 */
    storage.asegurarCarpetaSync(dir);
    const stem = [d.idProyecto, r.cot.id, r.pct === 70 ? 'anticipo' : r.pct === 100 ? 'total' : 'parcial', r.x.uuid].join('_').replace(/[^\w.-]/g, '_');
    storage.guardarArchivoSync(storage.clave(dir, stem + '.xml'), xml); storage.guardarArchivoSync(storage.clave(dir, stem + '.pdf'), pdf);
    const sha = b => crypto.createHash('sha256').update(b).digest('hex');
    const info = db.prepare(`INSERT INTO documentos(tipo,id_proyecto,id_cotizacion,uuid,serie,folio,fecha,subtotal,iva,total,rfc_receptor,moneda,archivo_xml,archivo_pdf,sha_xml,sha_pdf,subido_por,fecha_subida)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run((r.resto ? 'Factura de finiquito' : _tipoDoc(r.pct)), d.idProyecto, r.cot.id, r.x.uuid, r.x.serie, r.x.folio, r.x.fecha, r.x.subtotal, r.x.iva, r.x.total, r.x.rfc, r.x.moneda,
        stem + '.xml', stem + '.pdf', sha(xml), sha(pdf), u.nombre || '', _ahoraMx());
    if (r.cruzada) db.prepare('UPDATE documentos SET tc_factura=?, total_equiv=? WHERE id=?').run(r.tc, r.equiv, info.lastInsertRowid);   /* factura-moneda-tc-v1 */
    return { ok: true, id: info.lastInsertRowid };
  };
  ['tc_factura REAL', 'total_equiv REAL'].forEach(c => { try { db.exec('ALTER TABLE documentos ADD COLUMN ' + c); } catch (e) { /* ya existe */ } });
  /* factura-moneda-tc-v1: cambiar el tipo de cambio de una factura que está en otra moneda que su cotización */
  api.cambiarTcFactura = (token, id, tc) => {
    exigirAdministrativo(token);
    const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(Number(id));
    if (!f || !f.id_cotizacion) throw new Error('No encuentro esa factura.');
    const c = db.prepare('SELECT id,total,moneda FROM cotizaciones WHERE id=?').get(f.id_cotizacion);
    if (!c) throw new Error('No encuentro la cotización ' + f.id_cotizacion + '.');
    const mf = String(f.moneda || 'MXN').toUpperCase(), mc = String(c.moneda || 'MXN').toUpperCase();
    if (mf === mc) throw new Error('Esta factura está en la misma moneda que su cotización: no lleva tipo de cambio.');
    tc = redondea(Number(tc), 4);
    if (!(tc > 0 && tc < 1000)) throw new Error('Captura un tipo de cambio válido.');
    if (db.prepare('SELECT 1 FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0').get(f.id))
      throw new Error('Esta factura ya tiene pagos registrados. Para cambiar su tipo de cambio, primero quita esos pagos (en Estado de pago o en Cobranza).');
    const equiv = mc === 'USD' ? redondea(f.total / tc) : redondea(f.total * tc);
    const otros = db.prepare('SELECT COALESCE(SUM(CASE WHEN total_equiv IS NOT NULL THEN total_equiv ELSE total END),0) s FROM documentos WHERE id_cotizacion=? AND id<>? AND COALESCE(eliminado,0)=0').get(c.id, f.id).s;
    const sm = mc === 'USD' ? 'US$' : '$';
    if (otros + equiv > (Number(c.total) || 0) + 1) throw new Error('Con ese tipo de cambio la factura equivale a ' + sm + equiv.toFixed(2) + ' y rebasaría el 100% de ' + c.id + ' (' + sm + Number(c.total || 0).toFixed(2) + ').');
    db.prepare('UPDATE documentos SET tc_factura=?, total_equiv=? WHERE id=?').run(tc, equiv, f.id);
    return { ok: true, tc, equiv };
  };
  api.quitarFactura = (token, id, motivo) => {
    const u = exigir(token);
    if (!(u.accesos && u.accesos.personal)) throw new Error('Solo un administrador puede quitar una factura.');
    const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(id);
    if (!f) throw new Error('No encuentro esa factura.');
    const dir = storage.clave('facturas', String(f.id_proyecto).replace(/[^\w.-]/g, '_')), dest = storage.clave('facturas', '_eliminadas');   /* fase2-storage-v1 */
    storage.asegurarCarpetaSync(dest);
    const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    [f.archivo_xml, f.archivo_pdf].forEach(n => { if (!n) return; const o = storage.clave(dir, n); if (storage.existeArchivoSync(o)) storage.moverSync(o, storage.clave(dest, sello + '_' + n)); });
    db.prepare('UPDATE documentos SET eliminado=1, eliminado_por=?, fecha_eliminado=?, motivo_eliminado=? WHERE id=?').run(u.nombre || '', _ahoraMx(), String(motivo || ''), id);
    return { ok: true };
  };

  /* cobranza-desde-factura-v1: la cuenta de Cobranza del proyecto nace con la PRIMERA factura; el estado de pago de Proyectos se registra como pago en esa cuenta */
  function _estadoPagoDoc(d) {
    const cta = db.prepare('SELECT id FROM cobranza WHERE id_proyecto=?').get(d.id_proyecto);
    if (!cta) return d.pago_estado || 'Pendiente';
    const cobrado = ctx._cobradoDocCob(d), total = Number(d.total) || 0;
    return cobrado <= 0.005 ? 'Pendiente' : (total - cobrado <= 1 ? 'Pagada' : 'Parcial');
  }
  /* Si reportes del proyecto estaban en cuentas "por reportes", la cuenta del proyecto lo deja anotado (la cotización se cobra solo en la del proyecto). */
  function _avisaCuentasPorReportes(p, idCuenta) {
    const cs = db.prepare(`SELECT DISTINCT c.id FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio JOIN cobranza c ON c.id=x.id_cobranza
                         WHERE r.id_proyecto=? AND c.id<>? AND c.tipo<>'proyecto'`).all(p.id, idCuenta);
    if (!cs.length) return;
    const conPagos = cs.filter(c => db.prepare('SELECT 1 FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0').get(c.id));
    let nota = '⚠ Reportes de este proyecto están en la(s) cuenta(s) ' + cs.map(c => c.id).join(', ') + ' (por reportes): la cotización se cobra solo en esta cuenta.';
    if (conPagos.length) nota += ' ' + conPagos.map(c => c.id).join(', ') + ' ya tiene(n) pagos: revisa que este proyecto no se haya cobrado ya allá.';
    const act = db.prepare('SELECT notas FROM cobranza WHERE id=?').get(idCuenta);
    db.prepare('UPDATE cobranza SET notas=? WHERE id=?').run(((act && act.notas) ? act.notas + '\n' : '') + nota, idCuenta);
  }
  /* Estado de pago de una factura: Pendiente / Parcial / Pagada. Con cuenta de Cobranza (la normal) se registra como PAGO de la cuenta. */
  api.facturaEstadoPago = (token, d) => {
    const u = exigirAdministrativo(token);
    d = d || {};
    const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(Number(d.id));
    if (!f || !f.id_proyecto) throw new Error('No encuentro esa factura.');
    const est = _ESTADOS_PAGO[String(d.estado || '').toLowerCase()];
    if (!est) throw new Error('Elige el estado de pago: Pendiente, Parcial o Pagada.');
    const total = Number(f.total) || 0;
    let monto = 0, fecha = '', tc = 0;
    if (est !== 'Pendiente') {
      fecha = String(d.fecha || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Captura la fecha del pago.');
      monto = est === 'Pagada' ? total : redondea(d.monto);
      if (!(monto > 0)) throw new Error('El monto pagado debe ser mayor a cero.');
      if (est === 'Parcial' && monto >= total - 0.005) throw new Error('El monto alcanza el total de la factura: márcala como Pagada.');
      if (monto > total + 0.005) throw new Error('El monto es mayor al total de la factura.');
      if (String(f.moneda || 'MXN').toUpperCase() === 'USD') {
        tc = Number(d.tc);
        if (!(tc > 0)) throw new Error('La factura es en USD: captura el tipo de cambio del pago.');
      }
    }
    try { ctx.sincronizarCobranza(u); } catch (e) { console.error('cobranza-desde-factura:', e.message); }
    const cta = db.prepare('SELECT * FROM cobranza WHERE id_proyecto=?').get(f.id_proyecto);
    if (!cta) {   // sin cuenta (no debería pasar): se guarda en la factura y pasa a Cobranza cuando exista la cuenta
      if (est === 'Pendiente') db.prepare('UPDATE documentos SET pago_estado=NULL, pago_monto=NULL, pago_fecha=NULL, pago_tc=NULL, pago_por=NULL, pago_trasladado=0 WHERE id=?').run(f.id);
      else db.prepare('UPDATE documentos SET pago_estado=?, pago_monto=?, pago_fecha=?, pago_tc=?, pago_por=?, pago_trasladado=0 WHERE id=?').run(est, monto, fecha, tc || null, u.nombre || '', f.id);
      return { ok: true };
    }
    const previos = db.prepare('SELECT id, comentario FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0').all(f.id);
    if (previos.some(p => p.comentario !== 'Capturado en Proyectos'))
      throw new Error('Los pagos de esta factura ya se registran en Cobranza: ahí se modifican.');
    db.transaction(() => {
      previos.forEach(p => db.prepare('UPDATE cobranza_pagos SET anulado=1, anulado_por=?, anulado_fecha=?, motivo_anulacion=? WHERE id=?')
        .run(u.nombre || '', _hoyMx(), 'Cambio de estado de pago desde Proyectos', p.id));
      if (est !== 'Pendiente') {
        const cal = ctx.calcCuenta(cta);
        if (cal.total <= 0) throw new Error('La cuenta del proyecto aún no tiene monto (necesita una cotización autorizada).');
        if (cal.saldo <= 0.005) throw new Error('La cuenta de Cobranza del proyecto ya está liquidada.');
        /* factura-moneda-tc-v1: factura en pesos de una cuenta en dólares → se descuenta su equivalente al TC de la factura */
        let _mxnF = null, _tcF = 0;
        if (cal.moneda === 'USD' && String(f.moneda || 'MXN').toUpperCase() !== 'USD') {
          _tcF = Number(f.tc_factura) || 0;
          if (!(_tcF > 0)) throw new Error('La factura es en pesos y la cuenta en dólares: falta el tipo de cambio de la factura (captúralo con "Cambiar TC").');
          _mxnF = monto; monto = redondea(monto / _tcF); d.__montoDoc = _mxnF;
        }
        if (monto > cal.saldo) monto = cal.saldo;       // por diferencias de IVA o redondeo no se rebasa el saldo
        let tipo;
        if (cal.nPagos === 0) tipo = monto >= cal.total - 0.5 ? 'Pago total' : 'Anticipo';
        else tipo = (cal.saldo - monto) <= 0.5 ? 'Finiquito' : 'Abono';
        const usd = cal.moneda === 'USD', tcp = usd ? (_mxnF !== null ? _tcF : tc) : 0, mxn = _mxnF !== null ? _mxnF : (usd ? redondea(monto * tcp) : monto);   /* factura-moneda-tc-v1 */
        const id = siguienteId('pagoCobro');
        db.prepare('INSERT INTO cobranza_pagos(id,id_cobranza,tipo,fecha,monto,tc,monto_mxn,comentario,registro,fecha_alta) VALUES(?,?,?,?,?,?,?,?,?,?)')
          .run(id, cta.id, tipo, fecha, monto, tcp, mxn, 'Capturado en Proyectos', u.nombre || '', _ahoraMx());
        db.prepare('UPDATE cobranza_pagos SET id_documento=? WHERE id=?').run(f.id, id);
      }
      db.prepare('UPDATE documentos SET pago_estado=?, pago_monto=?, pago_fecha=?, pago_tc=?, pago_por=?, pago_trasladado=1 WHERE id=?')
        .run(est === 'Pendiente' ? null : est, est === 'Pendiente' ? null : (d.__montoDoc != null ? d.__montoDoc : monto), est === 'Pendiente' ? null : fecha, est === 'Pendiente' ? null : (tc || null), est === 'Pendiente' ? null : (u.nombre || ''), f.id);
    })();
    return { ok: true };
  };
  /* adminProyecto: dice si el estado de pago de cada factura se puede cambiar desde Proyectos (no si ya hay pagos capturados en Cobranza). */
  const _adminBaseDF = api.adminProyecto;
  api.adminProyecto = (token, idProyecto) => {
    const r = _adminBaseDF(token, idProyecto);
    const cta = db.prepare('SELECT id FROM cobranza WHERE id_proyecto=?').get(idProyecto);
    r.cuentaCobranza = cta ? cta.id : '';
    r.documentos = r.documentos.map(x => {
      const pr = db.prepare("SELECT comentario FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0").all(x.id);
      return { ...x, pago: { ...(x.pago || {}), editable: !pr.some(p => p.comentario !== 'Capturado en Proyectos') } };
    });
    return r;
  };
  /* Al registrar una factura, la cuenta de Cobranza del proyecto nace de inmediato (con su saldo por cobrar). */
  const _guardaFacturaDF = api.guardarFacturaAnticipo;
  api.guardarFacturaAnticipo = (token, d) => {
    const r = _guardaFacturaDF(token, d);
    try { ctx.sincronizarCobranza(exigirAdministrativo(token)); } catch (e) { console.error('cobranza-desde-factura: no pude crear la cuenta:', e.message); }
    return r;
  };

  /* segunda-factura-v1: una cotización admite varias facturas hasta sumar el 100%; al llegar al 100% se cierra la subida */
  function _factInfo(idCot) {
    const c = db.prepare('SELECT total FROM cotizaciones WHERE id=?').get(idCot) || {};
    const total = Number(c.total) || 0;
    const fact = db.prepare('SELECT COALESCE(SUM(CASE WHEN total_equiv IS NOT NULL THEN total_equiv ELSE total END),0) s, COUNT(*) n FROM documentos WHERE id_cotizacion=? AND COALESCE(eliminado,0)=0').get(idCot);
    const facturado = Math.round((fact.s || 0) * 100) / 100;
    const restante = Math.max(0, Math.round((total - facturado) * 100) / 100);
    return { total, facturado, restante, n: fact.n || 0, cerrada: fact.n > 0 && restante <= 1,
             pctFact: total > 0 ? Math.round(facturado * 10000 / total) / 100 : 0, pctResta: total > 0 ? Math.round(restante * 10000 / total) / 100 : 0 };
  }
  const _adminBaseSF = api.adminProyecto;
  api.adminProyecto = (token, idProyecto) => {
    const r = _adminBaseSF(token, idProyecto);
    r.cotizaciones = r.cotizaciones.map(c => {
      const f = _factInfo(c.id);
      return { ...c, facturado: f.facturado, restante: f.restante, pctFact: f.pctFact, pctResta: f.pctResta, cerrada: f.cerrada, nFacturas: f.n, pendiente: !f.cerrada };
    });
    return r;
  };
};
