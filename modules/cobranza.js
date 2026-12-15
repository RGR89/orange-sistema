/* modules/cobranza.js — cobranza: cuentas, OT, reportes, pagos, facturas y estado de cuenta
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const storage = require('../lib/storage');
const { db, siguienteId } = require('../db');
const { _ruta, _kDescarga } = require('../lib/archivos');
const { execFileP, _enColaDocs } = require('../lib/documentos');
const { _hoyMx, _ahoraMx } = require('../lib/fechas');
const { validarSesion, exigir } = require('../lib/sesion');
const RAIZ = path.join(__dirname, '..');   /* carpeta del sistema (antes __dirname en server.js) */

module.exports = function cargar(ctx) {
  const { api, app, redondea, _monedaProy, _trasladaPagosProy, _avisaCuentasPorReportes } = ctx;
  Object.assign(ctx, { exigirCobranza, sincronizarCobranza, calcCuenta, proyectosDeCuenta, _cobradoDocCob,
    _pdfReporteCompleto });   /* funciones (declaradas abajo) */

  /* ===================== COBRANZA =====================
   * Seguimiento de lo que falta por cobrar de proyectos CERRADOS y de
   * servicios sueltos. Una CUENTA (COB-###) tiene PAGOS (PAG-####) de tipo
   * Anticipo o Abono. El saldo NUNCA se guarda: se calcula siempre como
   * (presupuesto + adicionales, con IVA) − pagos vigentes.
   * Los montos base se capturan SIN IVA y el sistema calcula el IVA.
   * La moneda es de la cuenta; si es USD cada pago lleva su tipo de cambio. */
  const DIR_EC = storage.rutaLocal('estados-cuenta');   /* fase2-storage-v1 */
  const LEYENDA_IVA = pct => 'El sistema calcula el IVA (' + pct + '%) sobre el monto base; los importes de este estado de cuenta ya lo incluyen.';
  function exigirCobranza(token) {
    const u = exigir(token);
    if (!(u.accesos && u.accesos.cobranza)) throw new Error('No tienes acceso a Cobranza.');
    return u;
  }
  /* Todo proyecto en estatus Cerrado tiene su cuenta. Se crea sola la primera vez. */
  function sincronizarCobranza(u) {
    const faltan = db.prepare(`SELECT p.* FROM proyectos p WHERE (p.estatus='Cerrado' OR EXISTS (SELECT 1 FROM documentos d WHERE d.id_proyecto=p.id AND COALESCE(d.eliminado,0)=0))
    AND NOT EXISTS (SELECT 1 FROM cobranza c WHERE c.id_proyecto=p.id)`).all();
    for (const p of faltan) {
      const iva = db.prepare(`SELECT MAX(iva_pct) v FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'`).get(p.id).v;
      db.prepare(`INSERT INTO cobranza(id,tipo,id_proyecto,id_cliente,cliente,concepto,ref,moneda,monto_base,iva_pct,adicionales,notas,fecha_alta,creado_por)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(siguienteId('cuentaCobro'), 'proyecto', p.id, p.id_cliente || '', p.cliente || '', p.nombre || p.id, p.id,
             _monedaProy(p.id), 0, iva == null ? 16 : iva, 0, '', _hoyMx(), u ? u.nombre : 'sistema');
      try { const _c = db.prepare('SELECT id FROM cobranza WHERE id_proyecto=? ORDER BY rowid DESC').get(p.id); if (_c) { _trasladaPagosProy(p, _c.id); _avisaCuentasPorReportes(p, _c.id); } } catch (e) { console.error('cierre-proyectos: no pude pasar los pagos a Cobranza:', e.message); }
    }
  }
  function calcCuenta(c) {
    const pagos = db.prepare(`SELECT * FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 ORDER BY fecha, id`).all(c.id);
    let base = Number(c.monto_base) || 0, cotizacion = '', nOT = 0, nRep = 0, sinMontoRep = 0, montoCotPry = 0, nPry = 0;
    if (c.tipo === 'proyecto') {
      const r = db.prepare(`SELECT COALESCE(SUM(subtotal),0) s, GROUP_CONCAT(id, ', ') ids
                          FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'`).get(c.id_proyecto);
      base = r.s; cotizacion = r.ids || '';
    } else if (c.tipo === 'mensual') {
      /* Servicio mensual: el monto sale de los reportes vinculados (cada uno con su monto, sin IVA). */
      const r = db.prepare(`SELECT COALESCE(SUM(x.monto),0) s, COUNT(*) n,
                                 SUM(CASE WHEN COALESCE(x.monto,0)<=0 AND (LOWER(r.tipo_trabajo) LIKE '%servicio%' OR r.tipo_trabajo='Ambos' OR COALESCE(r.id_proyecto,'')='') THEN 1 ELSE 0 END) sm
                                 FROM cobranza_reportes x LEFT JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=?`).get(c.id);
      base = r.s; nRep = r.n; sinMontoRep = r.sm || 0;
      /* Reportes de proyecto: suma la cotización autorizada de cada proyecto (una vez por proyecto). */
      const pr = proyectosDeCuenta(c.id);
      montoCotPry = 0; nPry = Object.keys(pr).length;
      Object.keys(pr).forEach(idP => { montoCotPry += montoCotProyecto(idP).monto; });
      base = redondea(base + montoCotPry);
      const ots = db.prepare('SELECT id_ot FROM cobranza_ot WHERE id_cobranza=? ORDER BY id_ot').all(c.id).map(x => x.id_ot);
      nOT = ots.length;
      cotizacion = ots.length ? ots.join(', ')
        : db.prepare('SELECT folio FROM cobranza_reportes WHERE id_cobranza=? ORDER BY folio').all(c.id).map(x => x.folio).join(', ');
    }
    const iva = c.iva_pct == null ? 16 : Number(c.iva_pct), f = 1 + iva / 100;
    const presupuesto = redondea(base * f), adicionalesIva = redondea((Number(c.adicionales) || 0) * f);
    const total = redondea(presupuesto + adicionalesIva);
    const pagado = redondea(pagos.reduce((s, p) => s + p.monto, 0));
    const pagadoMxn = redondea(pagos.reduce((s, p) => s + (p.monto_mxn || 0), 0));
    const saldo = redondea(total - pagado);
    const conAnt = pagos.some(p => p.tipo === 'Anticipo'), nAbonos = pagos.filter(p => p.tipo === 'Abono').length;
    let etapa = 'Sin pagos';
    if (total > 0 && saldo <= 0.005) etapa = 'Liquidada';
    else if (nAbonos > 0) etapa = 'Abonando';
    else if (conAnt) etapa = 'Con anticipo';
    const proy = c.id_proyecto ? db.prepare('SELECT fecha_fin, COALESCE(excluir_tablero,0) excluir_tablero FROM proyectos WHERE id=?').get(c.id_proyecto) : null;   /* proyecto-excluir-tablero-v1 */
    return {
      id: c.id, tipo: c.tipo, idProyecto: c.id_proyecto || '', idCliente: c.id_cliente || '', cliente: c.cliente || '',
      concepto: c.concepto || '', ref: c.ref || '', moneda: c.moneda || 'MXN', ivaPct: iva,
      montoBase: redondea(base), adicionales: Number(c.adicionales) || 0, adicionalesIva, presupuesto, total,
      pagado, pagadoMxn, saldo, etapa, cotizacion, notas: c.notas || '', nPagos: pagos.length,
      fechaFin: (proy && proy.fecha_fin) || c.fecha_alta || '', ultimoPago: pagos.length ? pagos[pagos.length - 1].fecha : '',
      sinMonto: total <= 0, leyendaIva: LEYENDA_IVA(iva), periodo: c.periodo || '', nOT, nRep, sinMontoRep, montoCotPry, nPry,
      historico: !!(proy && proy.excluir_tablero)   /* proyecto-excluir-tablero-v1: solo para el badge; la cuenta funciona igual */
    };
  }
  function pagoPub(p) {
    return { id: p.id, tipo: p.tipo, fecha: p.fecha, monto: p.monto, tc: p.tc || 0, montoMxn: p.monto_mxn || 0,
             comentario: p.comentario || '', registro: p.registro || '', anulado: !!p.anulado };
  }
  api.cobranzaListar = (token) => {
    const u = exigirCobranza(token);
    ctx.sincronizarCobranza(u);
    const cuentas = db.prepare('SELECT * FROM cobranza ORDER BY id DESC').all().map(calcCuenta);
    const mes = _hoyMx().slice(0, 7);
    const k = { porCobrarMXN: 0, porCobrarUSD: 0, anticiposMXN: 0, abonosMesMXN: 0, conSaldo: 0 };
    for (const c of cuentas) {
      if (c.saldo > 0.005) { k.conSaldo++; if (c.moneda === 'USD') k.porCobrarUSD += c.saldo; else k.porCobrarMXN += c.saldo; }
    }
    const pg = db.prepare(`SELECT tipo, fecha, monto_mxn FROM cobranza_pagos WHERE COALESCE(anulado,0)=0`).all();
    for (const p of pg) {
      if (p.tipo === 'Anticipo') k.anticiposMXN += p.monto_mxn || 0;
      if (p.tipo !== 'Anticipo' && String(p.fecha).slice(0, 7) === mes) k.abonosMesMXN += p.monto_mxn || 0;
    }
    Object.keys(k).forEach(x => { k[x] = redondea(k[x]); });
    return { puedeEliminar: u.nivel === 'Administrador total', cuentas, kpis: k, clientes: db.prepare('SELECT id,nombre FROM clientes ORDER BY nombre').all() };
  };
  api.cobranzaDetalle = (token, id) => {
    exigirCobranza(token);
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
    if (!c) throw new Error('No encuentro esa cuenta.');
    const pagos = db.prepare(`SELECT * FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 ORDER BY fecha, id`).all(id);
    const det = { cuenta: calcCuenta(c), pagos: pagos.map(pagoPub), ots: [], sueltos: [] };
    if (c.tipo === 'mensual') {
      const ots = db.prepare(`SELECT o.id, o.fecha, o.estatus, o.descripcion, COALESCE(cl.nombre, o.cliente_temporal, '') cliente
                            FROM cobranza_ot x JOIN ordenes_trabajo o ON o.id=x.id_ot LEFT JOIN clientes cl ON cl.id=o.id_cliente
                            WHERE x.id_cobranza=? ORDER BY o.fecha, o.id`).all(id);
      const reps = db.prepare(`SELECT x.folio, x.id_ot, x.monto, x.desc_corta, r.fecha, r.tipo_trabajo, r.descripcion, r.id_proyecto,
                                    COALESCE(p.nombre,'') tecnico
                             FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio LEFT JOIN personal p ON p.id=r.id_tecnico
                             WHERE x.id_cobranza=? ORDER BY r.fecha, x.folio`).all(id);
      const matMap = materialesDe(reps.map(r => r.folio));
      const primeroPry = proyectosDeCuenta(id);
      for (const k in _cachePry) delete _cachePry[k];
      const pubRep = r => ({
        folio: r.folio, fecha: r.fecha, tipo: r.tipo_trabajo || '', tecnico: r.tecnico, idProyecto: r.id_proyecto || '',
        descripcion: String(r.descripcion || '').slice(0, 140), descCorta: r.desc_corta || descPorOmision(r), materiales: matMap[r.folio] || [], proyecto: infoProyecto(r.id_proyecto),
        cot: r.id_proyecto ? { suma: primeroPry[r.id_proyecto] === r.folio, incluidaEn: primeroPry[r.id_proyecto] === r.folio ? '' : primeroPry[r.id_proyecto], monto: montoCotProyecto(r.id_proyecto).monto } : null,
        monto: r.monto || 0, cobrable: reporteCobrable(r.tipo_trabajo, r.id_proyecto)
      });
      det.ots = ots.map(o => ({
        id: o.id, fecha: o.fecha, estatus: o.estatus || '', descripcion: o.descripcion || '', cliente: o.cliente,
        reportes: reps.filter(r => r.id_ot === o.id).map(pubRep)
      }));
      /* Los reportes se pueden ligar directo a la cuenta, sin OT (las OT del calendario aún no se usan a fondo). */
      det.sueltos = reps.filter(r => !r.id_ot).map(pubRep);
    }
    return det;
  };
  /* Solo un reporte ligado a un PROYECTO no lleva monto (ya hay una cotización detrás).
     Servicio y Ambos se cobran siempre; una instalación que NO está en un proyecto también se cobra, con el monto que captures. */
  function reporteCobrable(tipo, idProyecto) { return /Servicio/i.test(tipo || '') || tipo === 'Ambos' || !String(idProyecto || '').trim(); }
  /* Servicio suelto (sin proyecto): se captura el monto SIN IVA. */
  api.cobranzaNuevaCuenta = (token, d) => {
    const u = exigirCobranza(token);
    d = d || {};
    /* Lo normal: una cuenta "por reportes" (tipo mensual): cliente + nombre; se le vinculan los reportes del técnico y
       se va acumulando. Un cliente puede tener varias cuentas abiertas. 'servicio' (monto manual) queda solo por compatibilidad. */
    const legado = d.tipo === 'servicio';
    const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
    const hoy = _hoyMx();
    const periodo = /^\d{4}-\d{2}$/.test(String(d.periodo || '')) ? String(d.periodo) : hoy.slice(0, 7);
    let concepto = String(d.concepto || '').trim();
    if (!concepto && !legado) concepto = 'Servicios de ' + MESES[parseInt(periodo.slice(5), 10) - 1] + ' ' + periodo.slice(0, 4);
    const monto = legado ? Number(d.montoBase) : 0;
    if (legado && !(monto > 0)) throw new Error('Captura el monto del servicio (sin IVA).');
    if (!concepto) throw new Error('Describe el servicio.');
    const cli = d.idCliente ? db.prepare('SELECT id,nombre FROM clientes WHERE id=?').get(d.idCliente) : null;
    const nombre = cli ? cli.nombre : String(d.cliente || '').trim();
    if (!nombre) throw new Error('Elige o escribe el cliente.');
    if (!legado && !cli) throw new Error('Elige un cliente de la lista.');
    const moneda = d.moneda === 'USD' ? 'USD' : 'MXN';
    const iva = d.ivaPct == null || d.ivaPct === '' ? 16 : Number(d.ivaPct);
    if (!(iva >= 0 && iva <= 100)) throw new Error('IVA no válido.');
    const id = siguienteId('cuentaCobro');
    db.prepare(`INSERT INTO cobranza(id,tipo,id_proyecto,id_cliente,cliente,concepto,ref,moneda,monto_base,iva_pct,adicionales,notas,fecha_alta,creado_por,periodo)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, legado ? 'servicio' : 'mensual', '', cli ? cli.id : '', nombre, concepto, String(d.ref || '').trim(), moneda, monto, iva, 0, '',
           hoy, u.nombre, periodo);
    return { id };
  };
  /* Eliminar una cuenta de servicio (solo administrador). Libera sus reportes y OT para poder cobrarlos en otra cuenta.
     Las cuentas de proyecto no se eliminan: nacen solas de un proyecto Cerrado y se volverían a crear. */
  api.cobranzaEliminarCuenta = (token, id) => {
    const u = exigirCobranza(token);
    if (u.nivel !== 'Administrador total') throw new Error('Solo el administrador puede eliminar cuentas.');
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
    if (!c) throw new Error('No encuentro esa cuenta.');
    if (c.tipo === 'proyecto') throw new Error('Las cuentas de proyecto no se eliminan: nacen solas con la primera factura del proyecto y solo se manejan desde Administración.');
    db.transaction(() => {
      db.prepare('DELETE FROM cobranza_reportes WHERE id_cobranza=?').run(id);
      db.prepare('DELETE FROM cobranza_ot WHERE id_cobranza=?').run(id);
      db.prepare('DELETE FROM cobranza_pagos WHERE id_cobranza=?').run(id);
      db.prepare('DELETE FROM cobranza WHERE id=?').run(id);
    })();
    return { ok: true };
  };
  /* Adicionales, notas, moneda y (solo servicios) concepto, monto base e IVA. */
  api.cobranzaGuardarCuenta = (token, id, d) => {
    exigirCobranza(token);
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
    if (!c) throw new Error('No encuentro esa cuenta.');
    d = d || {};
    const hayPagos = db.prepare(`SELECT COUNT(*) n FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0`).get(id).n;
    const adic = d.adicionales === '' || d.adicionales == null ? 0 : Number(d.adicionales);
    if (!(adic >= 0)) throw new Error('Los adicionales no pueden ser negativos.');
    const moneda = d.moneda === 'USD' ? 'USD' : 'MXN';
    if (moneda !== (c.moneda || 'MXN') && hayPagos) throw new Error('No se puede cambiar la moneda: la cuenta ya tiene pagos. Anúlalos primero.');
    const notas = String(d.notas || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 4).join('\n');
    let concepto = c.concepto, monto = c.monto_base, iva = c.iva_pct, cliente = c.cliente;
    if (c.tipo === 'mensual') {
      concepto = String(d.concepto || '').trim() || c.concepto;
      iva = d.ivaPct == null || d.ivaPct === '' ? c.iva_pct : Number(d.ivaPct);
      if (!(iva >= 0 && iva <= 100)) throw new Error('IVA no válido.');
    }
    if (c.tipo === 'servicio') {
      concepto = String(d.concepto || '').trim() || c.concepto;
      monto = Number(d.montoBase);
      if (!(monto > 0)) throw new Error('El monto del servicio debe ser mayor a cero.');
      iva = d.ivaPct == null || d.ivaPct === '' ? 16 : Number(d.ivaPct);
      if (!(iva >= 0 && iva <= 100)) throw new Error('IVA no válido.');
    }
    db.transaction(() => {
      db.prepare('UPDATE cobranza SET concepto=?, monto_base=?, iva_pct=?, adicionales=?, moneda=?, notas=? WHERE id=?')
        .run(concepto, monto, iva, adic, moneda, notas, id);
      const nuevo = calcCuenta(db.prepare('SELECT * FROM cobranza WHERE id=?').get(id));
      if (nuevo.saldo < -0.005) throw new Error('Con ese cambio los pagos registrados superarían el total de la cuenta.');   // deshace todo
    })();
    return { ok: true };
  };
  /* ---- OT y reportes de una cuenta mensual ---- */
  function cuentaMensual(id) {
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
    if (!c) throw new Error('No encuentro esa cuenta.');
    if (c.tipo !== 'mensual') throw new Error('Solo las cuentas de servicio mensual llevan OT y reportes.');
    return c;
  }
  function revisaSaldo(id) {
    const cal = calcCuenta(db.prepare('SELECT * FROM cobranza WHERE id=?').get(id));
    if (cal.saldo < -0.005) throw new Error('Con ese cambio los pagos registrados superarían el total de la cuenta.');
  }
  /* OT disponibles (las que aún no están en ninguna cuenta). Se filtran por cliente en pantalla. */
  api.cobranzaOTDisponibles = (token) => {
    exigirCobranza(token);
    return db.prepare(`SELECT o.id, o.fecha, o.estatus, o.descripcion, o.id_cliente idCliente,
                            COALESCE(cl.nombre, o.cliente_temporal, '') cliente
                     FROM ordenes_trabajo o LEFT JOIN clientes cl ON cl.id=o.id_cliente
                     WHERE o.id NOT IN (SELECT id_ot FROM cobranza_ot) ORDER BY o.fecha DESC, o.id DESC`).all()
      .map(o => ({ ...o, descripcion: String(o.descripcion || '').slice(0, 140), estatus: o.estatus || '' }));
  };
  /* Reportes que aún no están ligados a ninguna cuenta. */
  api.cobranzaReportesDisponibles = (token, idCuenta, todos) => {
    exigirCobranza(token);
    let filtro = '', par = [];
    if (idCuenta && !todos) {
      const c = cuentaMensual(idCuenta);
      /* Los reportes del cliente de la cuenta (por id o, si el cliente está duplicado, por el mismo nombre). */
      filtro = ` AND (r.id_cliente=? OR (cl.nombre IS NOT NULL AND LOWER(TRIM(cl.nombre))=LOWER(TRIM(?))))`;
      par = [c.id_cliente || '', c.cliente || ''];
    }
    const lista = db.prepare(`SELECT r.folio, r.fecha, r.tipo_trabajo tipo, r.descripcion, r.id_cliente idCliente, r.id_proyecto idProyecto,
                            COALESCE(cl.nombre,'') cliente, COALESCE(p.nombre,'') tecnico
                     FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente LEFT JOIN personal p ON p.id=r.id_tecnico
                     WHERE r.folio NOT IN (SELECT folio FROM cobranza_reportes) AND COALESCE(r.eliminado,0)=0` + filtro + ` ORDER BY r.fecha DESC, r.folio DESC`).all(...par)
      .map(r => ({ ...r, descripcion: String(r.descripcion || '').slice(0, 140), cobrable: reporteCobrable(r.tipo, r.idProyecto) }));
    const mm = materialesDe(lista.map(r => r.folio));
    for (const k in _cachePry) delete _cachePry[k];
    return lista.map(r => ({ ...r, materiales: mm[r.folio] || [], proyecto: infoProyecto(r.idProyecto) }));
  };
  api.cobranzaAgregarOT = (token, idCuenta, idOt) => {
    const u = exigirCobranza(token);
    cuentaMensual(idCuenta);
    const o = db.prepare('SELECT id FROM ordenes_trabajo WHERE id=?').get(String(idOt || ''));
    if (!o) throw new Error('No encuentro esa OT.');
    const ya = db.prepare('SELECT id_cobranza FROM cobranza_ot WHERE id_ot=?').get(o.id);
    if (ya) throw new Error(o.id + ' ya está en la cuenta ' + ya.id_cobranza + '.');
    db.prepare('INSERT INTO cobranza_ot(id_cobranza,id_ot,fecha_alta,registro) VALUES(?,?,?,?)')
      .run(idCuenta, o.id, _hoyMx(), u.nombre);
    return { ok: true };
  };
  api.cobranzaQuitarOT = (token, idCuenta, idOt) => {
    exigirCobranza(token);
    cuentaMensual(idCuenta);
    db.transaction(() => {
      db.prepare('DELETE FROM cobranza_reportes WHERE id_cobranza=? AND id_ot=?').run(idCuenta, idOt);
      db.prepare('DELETE FROM cobranza_ot WHERE id_cobranza=? AND id_ot=?').run(idCuenta, idOt);
      revisaSaldo(idCuenta);          // si falla, se deshace todo
    })();
    return { ok: true };
  };
  function vinculaUno(u, idCuenta, idOt, folio, monto) {
    if (idOt && !db.prepare('SELECT 1 FROM cobranza_ot WHERE id_cobranza=? AND id_ot=?').get(idCuenta, idOt)) throw new Error('Esa OT no está en la cuenta.');
    const r = db.prepare('SELECT folio, tipo_trabajo, id_proyecto FROM reportes WHERE folio=?').get(String(folio || ''));
    if (!r) throw new Error('No encuentro el reporte ' + folio + '.');
    const ya = db.prepare('SELECT id_cobranza FROM cobranza_reportes WHERE folio=?').get(r.folio);
    if (ya) throw new Error(r.folio + ' ya está en la cuenta ' + ya.id_cobranza + '.');
    /* cobranza-desde-factura-v1: candado, un reporte de proyecto se cobra en la cuenta del proyecto */
    if (r.id_proyecto && !reporteCobrable(r.tipo_trabajo, r.id_proyecto)) {
      const cp = db.prepare("SELECT id FROM cobranza WHERE tipo='proyecto' AND id_proyecto=?").get(r.id_proyecto);
      if (cp) throw new Error(r.folio + ' es del proyecto ' + r.id_proyecto + ', que se cobra en su propia cuenta (' + cp.id + '). No se vincula a una cuenta por reportes para no cobrarlo dos veces.');
    }
    let m = 0;
    if (reporteCobrable(r.tipo_trabajo, r.id_proyecto)) {
      m = monto === '' || monto == null ? 0 : redondea(monto);
      if (!(m >= 0)) throw new Error('El monto no puede ser negativo.');
    }
    db.prepare('INSERT INTO cobranza_reportes(folio,id_cobranza,id_ot,monto,fecha_alta,registro) VALUES(?,?,?,?,?,?)')
      .run(r.folio, idCuenta, idOt || '', m, _hoyMx(), u.nombre);
  }
  /* Vincula un reporte (idOt es opcional: '' = directo a la cuenta). */
  api.cobranzaVincularReporte = (token, idCuenta, idOt, folio, monto) => {
    const u = exigirCobranza(token);
    cuentaMensual(idCuenta);
    vinculaUno(u, idCuenta, idOt, folio, monto);
    return { ok: true };
  };
  /* Varios a la vez: items = [{folio, monto}]. Todo o nada. */
  api.cobranzaVincularReportes = (token, idCuenta, items, idOt) => {
    const u = exigirCobranza(token);
    cuentaMensual(idCuenta);
    if (!Array.isArray(items) || !items.length) throw new Error('No elegiste ningún reporte.');
    db.transaction(() => { items.forEach(x => vinculaUno(u, idCuenta, idOt || '', x.folio, x.monto)); })();
    return { ok: true, n: items.length };
  };
  api.cobranzaDesvincularReporte = (token, idCuenta, folio) => {
    exigirCobranza(token);
    cuentaMensual(idCuenta);
    db.transaction(() => {
      db.prepare('DELETE FROM cobranza_reportes WHERE id_cobranza=? AND folio=?').run(idCuenta, folio);
      revisaSaldo(idCuenta);
    })();
    return { ok: true };
  };
  /* Descripción corta para el renglón del estado de cuenta: primera frase, sin muletillas, cortada en palabra completa. */
  /* Monto (sin IVA) de las cotizaciones AUTORIZADAS de un proyecto. */
  function montoCotProyecto(idP) {
    const r = db.prepare(`SELECT COALESCE(SUM(subtotal),0) s, GROUP_CONCAT(id, ', ') ids FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'`).get(idP);
    return { monto: Number(r.s) || 0, ids: r.ids || '' };
  }
  /* Nombre de la cotización del proyecto (la autorizada primero): título, o descripción, o folio + proyecto. */
  function nombreCotProyecto(idP) {
    if (!idP) return '';
    const c = db.prepare(`SELECT c.id, c.titulo, c.descripcion, p.nombre pn FROM cotizaciones c LEFT JOIN proyectos p ON p.id=c.id_proyecto
                        WHERE c.id_proyecto=? ORDER BY CASE WHEN c.estatus='Autorizada' THEN 0 ELSE 1 END, c.id LIMIT 1`).get(idP);
    if (!c) return '';
    const t = String(c.titulo || '').replace(/\s+/g, ' ').trim() || String(c.descripcion || '').replace(/\s+/g, ' ').trim() || (c.id + (c.pn ? ' ' + c.pn : ''));
    return t.length > 56 ? t.slice(0, 55).replace(/\s+\S*$/, '').replace(/[\s,:\-–]+$/, '') + '…' : t;
  }
  /* Descripción que lleva el reporte en el estado de cuenta si nadie la escribió: reporte de proyecto = nombre de su cotización. */
  function descPorOmision(r) {
    return (r.id_proyecto && nombreCotProyecto(r.id_proyecto)) || cortaDesc(r.descripcion || r.tipo_trabajo);
  }
  /* Proyectos cuyos reportes están en la cuenta: la cotización de cada proyecto se suma UNA vez (en su primer reporte). */
  function proyectosDeCuenta(idCuenta) {
    const filas = db.prepare(`SELECT x.folio, r.id_proyecto FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio
                            WHERE x.id_cobranza=? ORDER BY r.fecha, x.folio`).all(idCuenta);
    const primero = {};
    filas.forEach(f => { if (f.id_proyecto && !primero[f.id_proyecto]) primero[f.id_proyecto] = f.folio; });
    /* cotizacion-una-vez-v1: la cotización de un proyecto se cobra en UNA sola cuenta: la más antigua que trae un reporte de ese proyecto. */
    Object.keys(primero).forEach(idP => {
      const dueno = db.prepare(`SELECT c.id FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio JOIN cobranza c ON c.id=x.id_cobranza
                              WHERE r.id_proyecto=? GROUP BY c.id ORDER BY c.fecha_alta, c.id LIMIT 1`).get(idP);
      if (dueno && dueno.id !== idCuenta) delete primero[idP];
      /* cobranza-desde-factura-v1: si el proyecto tiene su propia cuenta, esta cuenta no suma su cotización */
      else if (db.prepare("SELECT 1 FROM cobranza WHERE tipo='proyecto' AND id_proyecto=? AND id<>?").get(idP, idCuenta)) delete primero[idP];
    });
    return primero;   // { idProyecto: folioDelPrimerReporte }
  }
  /* Proyecto de un reporte con su(s) cotización(es) y, si ya existe, la cuenta de cobranza del proyecto (solo informativo). */
  const _cachePry = {};
  function infoProyecto(idP) {
    if (!idP) return null;
    if (_cachePry[idP] !== undefined) return _cachePry[idP];
    const p = db.prepare('SELECT id, nombre, estatus FROM proyectos WHERE id=?').get(idP);
    if (!p) return (_cachePry[idP] = null);
    const cot = db.prepare(`SELECT id, fecha, estatus, subtotal, iva, total FROM cotizaciones WHERE id_proyecto=? ORDER BY CASE WHEN estatus='Autorizada' THEN 0 ELSE 1 END, id`).all(idP);
    const cta = db.prepare(`SELECT id FROM cobranza WHERE tipo='proyecto' AND id_proyecto=? LIMIT 1`).get(idP);
    return (_cachePry[idP] = { id: p.id, nombre: p.nombre || '', estatus: p.estatus || '',
      cotizaciones: cot.map(c => ({ id: c.id, fecha: c.fecha, estatus: c.estatus || '', subtotal: Number(c.subtotal) || 0, total: Number(c.total) || 0 })),
      cuenta: cta ? cta.id : '' });
  }
  /* Materiales de los reportes (reporte_materiales): { folio: [{material, cantidad, unidad}] } */
  function materialesDe(folios) {
    const out = {};
    if (!folios.length) return out;
    try {
      const q = db.prepare('SELECT folio, id_material, descripcion, cantidad, unidad FROM reporte_materiales WHERE folio IN (' + folios.map(() => '?').join(',') + ') ORDER BY rowid').all(...folios);
      q.forEach(m => { (out[m.folio] = out[m.folio] || []).push({ material: m.descripcion || m.id_material || '', cantidad: Math.round((Number(m.cantidad) || 0) * 100) / 100, unidad: m.unidad || '' }); });
    } catch (e) { /* base sin reporte_materiales */ }
    return out;
  }
  function cortaDesc(t, max) {
    max = max || 44;
    let s = String(t || '').replace(/\s+/g, ' ').trim();
    s = s.split(/[.;\n]/)[0].trim();
    s = s.replace(/^(se\s+(realiz[oó]|procedi[oó]\s+a|llev[oó]\s+a\s+cabo|efectu[oó]|hizo)\s+|realizaci[oó]n\s+de\s+|se\s+)/i, '').trim();
    if (s.length > max) { const c = s.slice(0, max + 1); const i = c.lastIndexOf(' '); s = (i > max * 0.5 ? c.slice(0, i) : s.slice(0, max)).replace(/[\s,:\-–]+$/, '') + '…'; }
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }
  api.cobranzaDescCorta = (token, idCuenta, folio, texto) => {
    exigirCobranza(token);
    cuentaMensual(idCuenta);
    const x = db.prepare('SELECT folio FROM cobranza_reportes WHERE id_cobranza=? AND folio=?').get(idCuenta, folio);
    if (!x) throw new Error('Ese reporte no está en la cuenta.');
    const t = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 56);
    db.prepare('UPDATE cobranza_reportes SET desc_corta=? WHERE id_cobranza=? AND folio=?').run(t || null, idCuenta, folio);
    return { ok: true };
  };
  api.cobranzaMontoReporte = (token, idCuenta, folio, monto) => {
    exigirCobranza(token);
    cuentaMensual(idCuenta);
    const x = db.prepare('SELECT x.folio, r.tipo_trabajo, r.id_proyecto FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? AND x.folio=?').get(idCuenta, folio);
    if (!x) throw new Error('Ese reporte no está en la cuenta.');
    if (!reporteCobrable(x.tipo_trabajo, x.id_proyecto)) throw new Error('Un reporte ligado a un proyecto no lleva monto: ya tiene su cotización.');
    const m = monto === '' || monto == null ? 0 : redondea(monto);
    if (!(m >= 0)) throw new Error('El monto no puede ser negativo.');
    db.transaction(() => {
      db.prepare('UPDATE cobranza_reportes SET monto=? WHERE id_cobranza=? AND folio=?').run(m, idCuenta, folio);
      revisaSaldo(idCuenta);
    })();
    return { ok: true };
  };
  api.cobranzaRegistrarPago = (token, idCuenta, d) => {
    const u = exigirCobranza(token);
    d = d || {};
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
    if (!c) throw new Error('No encuentro esa cuenta.');
    const cal = calcCuenta(c);
    if (cal.total <= 0) throw new Error('La cuenta no tiene monto a cobrar todavía. Captura el presupuesto (cotización autorizada) o el monto del servicio.');
    /* cobranza-finiquito-v1 */
    const tipo = ({ 'Anticipo': 'Anticipo', 'Abono': 'Abono', 'Finiquito': 'Finiquito', 'Pago total': 'Pago total' })[d.tipo] || '';
    if (!tipo) throw new Error('Elige el tipo de pago: Anticipo, Abono, Finiquito o Pago total.');
    const fecha = String(d.fecha || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Fecha no válida.');
    /* cobranza-factura-v1: cuentas en USD -> el cliente paga en pesos: monto MXN + tipo de cambio = USD que se descuentan */
    let _mxnIn = null, _tcIn = 0;
    if (cal.moneda === 'USD' && d.montoMxn !== undefined && d.montoMxn !== null && d.montoMxn !== '') {
      _tcIn = Number(d.tc);
      if (!(_tcIn > 0)) throw new Error('Captura el tipo de cambio de este pago.');
      _mxnIn = redondea(d.montoMxn);
      if (!(_mxnIn > 0)) throw new Error('El monto debe ser mayor a cero.');
    }
    let monto = _mxnIn !== null ? redondea(_mxnIn / _tcIn) : redondea(d.monto);
    if (_mxnIn !== null && tipo === 'Finiquito' && Math.abs(monto - cal.saldo) <= 1) monto = cal.saldo;   // redondeo del tipo de cambio
    let idDoc = null;
    if (d.idDocumento !== undefined && d.idDocumento !== null && d.idDocumento !== '') {
      idDoc = Number(d.idDocumento);
      if (!_docsDeCuentaCob(c).some(x => x.id === idDoc)) throw new Error('Esa factura no pertenece a esta cuenta.');
    }
    if (!(monto > 0)) throw new Error('El monto debe ser mayor a cero.');
    if (monto > cal.saldo + 0.005) throw new Error('El pago (' + monto.toFixed(2) + ') es mayor al saldo pendiente (' + cal.saldo.toFixed(2) + ').');
    if ((tipo === 'Finiquito' || tipo === 'Pago total') && monto < cal.saldo - 0.005)
      throw new Error('Un ' + tipo.toLowerCase() + ' debe liquidar el saldo completo (' + cal.saldo.toFixed(2) + '). Si es un pago parcial, regístralo como Abono.');
    if (tipo === 'Pago total' && cal.nPagos > 0) throw new Error('El pago total es para una cuenta sin pagos. Esta ya tiene pagos: usa Finiquito.');
    let tc = 0, mxn = monto;
    if (cal.moneda === 'USD') {
      tc = Number(d.tc);
      if (!(tc > 0)) throw new Error('Captura el tipo de cambio de este pago.');
      mxn = redondea(monto * tc);
    }
    if (_mxnIn !== null) mxn = _mxnIn;
    const id = siguienteId('pagoCobro');
    db.prepare(`INSERT INTO cobranza_pagos(id,id_cobranza,tipo,fecha,monto,tc,monto_mxn,comentario,registro,fecha_alta)
              VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .run(id, idCuenta, tipo, fecha, monto, tc, mxn, String(d.comentario || '').trim().slice(0, 120), u.nombre,
           _ahoraMx());
    if (idDoc !== null) db.prepare('UPDATE cobranza_pagos SET id_documento=? WHERE id=?').run(idDoc, id);
    return { id };
  };
  /* cobranza-factura-v1: facturas ligadas a los pagos de Cobranza */
  const DIR_FACT_COB = storage.rutaLocal('facturas');   /* fase2-storage-v1 */
  db.exec(`CREATE TABLE IF NOT EXISTS documentos(
  id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT, id_proyecto TEXT, id_cotizacion TEXT, id_cobranza TEXT,
  uuid TEXT, serie TEXT, folio TEXT, fecha TEXT, subtotal REAL, iva REAL, total REAL, rfc_receptor TEXT, moneda TEXT,
  archivo_xml TEXT, archivo_pdf TEXT, sha_xml TEXT, sha_pdf TEXT, subido_por TEXT, fecha_subida TEXT,
  eliminado INTEGER DEFAULT 0, eliminado_por TEXT, fecha_eliminado TEXT, motivo_eliminado TEXT)`);
  try { db.exec('ALTER TABLE cobranza_pagos ADD COLUMN id_documento INTEGER'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE documentos ADD COLUMN id_cobranza TEXT'); } catch (e) { /* ya existe */ }
  function _cfdiAtrib(tag, nombre) { const m = String(tag || '').match(new RegExp('\\b' + nombre + '="([^"]*)"')); return m ? m[1] : ''; }
  function _cfdiCob(xml) {
    xml = String(xml || '');
    const comp = (xml.match(/<(?:\w+:)?Comprobante\b[^>]*>/) || [''])[0];
    if (!comp) throw new Error('Ese XML no parece un CFDI (no encuentro el Comprobante).');
    const rec = (xml.match(/<(?:\w+:)?Receptor\b[^>]*>/) || [''])[0];
    const tim = (xml.match(/<(?:\w+:)?TimbreFiscalDigital\b[^>]*>/) || [''])[0];
    const uuid = _cfdiAtrib(tim, 'UUID').toUpperCase();
    if (!uuid) throw new Error('El XML no está timbrado (no trae UUID).');
    const subtotal = parseFloat(_cfdiAtrib(comp, 'SubTotal')) || 0, total = parseFloat(_cfdiAtrib(comp, 'Total')) || 0;
    const trasl = (xml.match(/<(?:\w+:)?Impuestos\b[^>]*TotalImpuestosTrasladados="([^"]*)"/) || [])[1];
    const iva = trasl != null ? (parseFloat(trasl) || 0) : Math.round((total - subtotal) * 100) / 100;
    return { uuid, serie: _cfdiAtrib(comp, 'Serie'), folio: _cfdiAtrib(comp, 'Folio'), fecha: _cfdiAtrib(comp, 'Fecha').slice(0, 10),
             subtotal, iva, total, rfc: _cfdiAtrib(rec, 'Rfc'), moneda: _cfdiAtrib(comp, 'Moneda') || 'MXN' };
  }
  function _pryCuentaCob(c) {
    const s = new Set(); if (c.id_proyecto) s.add(c.id_proyecto);
    db.prepare(`SELECT DISTINCT r.id_proyecto p FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? AND COALESCE(r.id_proyecto,'')<>''`)
      .all(c.id).forEach(x => s.add(x.p));
    return [...s];
  }
  /* Facturas de la cuenta: las que se subieron a ella + las de sus proyectos (pestaña Administrativo). */
  function _docsDeCuentaCobBase(c) {
    const pr = _pryCuentaCob(c);
    return db.prepare(`SELECT * FROM documentos WHERE COALESCE(eliminado,0)=0 AND (id_cobranza=?` + (pr.length ? ` OR id_proyecto IN (` + pr.map(() => '?').join(',') + `)` : '') + `) ORDER BY fecha, id`)
      .all(c.id, ...pr);
  }
  function _etiquetaDocCob(d) { return (d.serie ? d.serie + '-' : '') + (d.folio || String(d.uuid || '').slice(0, 8)); }
  function _cobradoDocCob(d) {
    return redondea(db.prepare(`SELECT COALESCE(SUM(CASE WHEN ?='MXN' THEN monto_mxn ELSE monto END),0) s FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0`).get(d.moneda || 'MXN', d.id).s);
  }
  api.cobranzaFacturas = (token, idCuenta) => {
    const u = exigirCobranza(token);
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
    if (!c) throw new Error('No encuentro esa cuenta.');
    const docs = _docsDeCuentaCob(c).map(d => {
      const cobrado = _cobradoDocCob(d), total = Number(d.total) || 0, falta = Math.max(0, redondea(total - cobrado));
      return { id: d.id, tipo: d.tipo || 'Factura', etiqueta: _etiquetaDocCob(d), uuid: d.uuid || '', fecha: d.fecha || '', total, moneda: d.moneda || 'MXN',
               cobrado, falta, estado: cobrado <= 0.005 ? 'Pendiente' : (falta <= 1 ? 'Pagada' : 'Parcial'),
               origen: d.id_cobranza === c.id ? 'cuenta' : 'proyecto', idProyecto: d.id_proyecto || '', pdf: !!d.archivo_pdf, xml: !!d.archivo_xml };
    });
    const pagos = {};
    db.prepare(`SELECT id, id_documento FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0`).all(idCuenta).forEach(p => {
      const d = p.id_documento ? docs.find(x => x.id === p.id_documento) : null;
      pagos[p.id] = d ? d.etiqueta : (p.id_documento ? '(factura quitada)' : '');
    });
    const sinFactura = redondea(db.prepare(`SELECT COALESCE(SUM(monto_mxn),0) s FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 AND id_documento IS NULL`).get(idCuenta).s);
    return { docs, pagos, resumen: { facturado: redondea(docs.reduce((s, d) => s + d.total, 0)), cobrado: redondea(docs.reduce((s, d) => s + d.cobrado, 0)), sinFactura },
             puedeQuitar: u.nivel === 'Administrador total' };
  };
  api.cobranzaLeerFactura = (token, d) => {
    exigirCobranza(token);
    const x = _cfdiCob(Buffer.from(String((d || {}).xmlB64 || ''), 'base64').toString('utf8'));
    const dup = db.prepare('SELECT id_proyecto, id_cobranza FROM documentos WHERE uuid=? AND COALESCE(eliminado,0)=0').get(x.uuid);
    return { ...x, duplicada: dup ? ('Ya está registrada en ' + (dup.id_cobranza || dup.id_proyecto || '—') + '.') : '' };
  };
  api.cobranzaSubirFactura = (token, idCuenta, d) => {
    const u = exigirCobranza(token);
    d = d || {};
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
    if (!c) throw new Error('No encuentro esa cuenta.');
    const xml = Buffer.from(String(d.xmlB64 || ''), 'base64'), pdf = Buffer.from(String(d.pdfB64 || ''), 'base64');
    const x = _cfdiCob(xml.toString('utf8'));
    const dup = db.prepare('SELECT id_proyecto, id_cobranza FROM documentos WHERE uuid=? AND COALESCE(eliminado,0)=0').get(x.uuid);
    if (dup) throw new Error('Esa factura ya está registrada (UUID repetido) en ' + (dup.id_cobranza || dup.id_proyecto || '—') + '.');
    if (!pdf.length || pdf.slice(0, 5).toString() !== '%PDF-') throw new Error('El PDF no es válido (elige el PDF de la factura).');
    const dir = storage.clave('facturas', String(idCuenta).replace(/[^\w.-]/g, '_'));   /* fase2-storage-v1 */
    storage.asegurarCarpetaSync(dir);
    const stem = [idCuenta, 'factura', x.uuid].join('_').replace(/[^\w.-]/g, '_');
    storage.guardarArchivoSync(storage.clave(dir, stem + '.xml'), xml); storage.guardarArchivoSync(storage.clave(dir, stem + '.pdf'), pdf);
    const sha = b => crypto.createHash('sha256').update(b).digest('hex');
    const info = db.prepare(`INSERT INTO documentos(tipo,id_proyecto,id_cotizacion,id_cobranza,uuid,serie,folio,fecha,subtotal,iva,total,rfc_receptor,moneda,archivo_xml,archivo_pdf,sha_xml,sha_pdf,subido_por,fecha_subida)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run('Factura', '', '', idCuenta, x.uuid, x.serie, x.folio, x.fecha, x.subtotal, x.iva, x.total, x.rfc, x.moneda,
        stem + '.xml', stem + '.pdf', sha(xml), sha(pdf), u.nombre || '', new Date().toISOString());
    return { ok: true, id: info.lastInsertRowid };
  };
  api.cobranzaQuitarFactura = (token, id, motivo) => {
    const u = exigirCobranza(token);
    if (u.nivel !== 'Administrador total') throw new Error('Solo el administrador puede quitar una factura.');
    const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(id);
    if (!f) throw new Error('No encuentro esa factura.');
    if (!f.id_cobranza) throw new Error('Esa factura es de un proyecto: se quita desde la pestaña Administrativo del proyecto.');
    const dir = storage.clave('facturas', String(f.id_cobranza).replace(/[^\w.-]/g, '_')), dest = storage.clave('facturas', '_eliminadas');   /* fase2-storage-v1 */
    storage.asegurarCarpetaSync(dest);
    const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    db.transaction(() => {
      [f.archivo_xml, f.archivo_pdf].forEach(n => { if (!n) return; const o = storage.clave(dir, n); if (storage.existeArchivoSync(o)) storage.moverSync(o, storage.clave(dest, sello + '_' + n)); });
      db.prepare('UPDATE cobranza_pagos SET id_documento=NULL WHERE id_documento=?').run(id);
      db.prepare('UPDATE documentos SET eliminado=1, eliminado_por=?, fecha_eliminado=?, motivo_eliminado=? WHERE id=?').run(u.nombre || '', new Date().toISOString(), String(motivo || '').slice(0, 160), id);
    })();
    return { ok: true };
  };
  app.get('/descargar/factura-cobranza/:id/:tipo', (req, res) => {
    const u = validarSesion(String(req.query.t || ''));
    if (!(u && u.accesos && u.accesos.cobranza)) return res.status(403).send('Sin acceso.');
    const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(+req.params.id);
    if (!f) return res.status(404).send('No encuentro esa factura.');
    const n = req.params.tipo === 'xml' ? f.archivo_xml : f.archivo_pdf;
    const k = n ? storage.clave('facturas', String(f.id_cobranza || f.id_proyecto || '').replace(/[^\w.-]/g, '_'), n) : null;   /* fase2-storage-v1 */
    if (!k || !storage.existeArchivoSync(k)) return res.status(404).send('El archivo no está en el servidor.');
    res.download(storage.rutaLocal(k), n);
  });
  api.cobranzaAnularPago = (token, idPago, motivo) => {
    const u = exigirCobranza(token);
    const p = db.prepare('SELECT * FROM cobranza_pagos WHERE id=?').get(idPago);
    if (!p) throw new Error('No encuentro ese pago.');
    db.prepare(`UPDATE cobranza_pagos SET anulado=1, anulado_por=?, anulado_fecha=?, motivo_anulacion=? WHERE id=?`)
      .run(u.nombre, _ahoraMx(), String(motivo || '').slice(0, 160), idPago);
    return { ok: true };
  };
  /* Estado de cuenta sobre la plantilla real. formato: 'xlsx' | 'pdf' */
  /* Une varios PDF en uno: pdfunite (poppler-utils), qpdf o Python (pypdf/PyPDF2), lo que haya en el servidor. */
  /* cobranza-factura-multi-v1: una factura que cubre varias cuentas del mismo cliente */
  db.exec(`CREATE TABLE IF NOT EXISTS cobranza_factura_cuentas(
  id INTEGER PRIMARY KEY AUTOINCREMENT, id_documento INTEGER NOT NULL, id_cobranza TEXT NOT NULL, monto REAL DEFAULT 0, UNIQUE(id_documento, id_cobranza))`);
  try { db.exec('ALTER TABLE cobranza_pagos ADD COLUMN grupo TEXT'); } catch (e) { /* ya existe */ }
  function _docsDeCuentaCob(c) {
    const a = _docsDeCuentaCobBase(c), ids = new Set(a.map(d => d.id));
    db.prepare(`SELECT d.* FROM documentos d JOIN cobranza_factura_cuentas l ON l.id_documento=d.id
              WHERE l.id_cobranza=? AND COALESCE(d.eliminado,0)=0 ORDER BY d.fecha, d.id`).all(c.id).forEach(d => { if (!ids.has(d.id)) a.push(d); });
    return a;
  }
  function _mismoClienteCob(a, b) {
    const na = String(a.cliente || '').trim().toLowerCase(), nb = String(b.cliente || '').trim().toLowerCase();
    return !!((a.id_cliente && a.id_cliente === b.id_cliente) || (na && na === nb));
  }
  function _xmlDeSolicitudCob(d) { return Buffer.from(String((d || {}).xmlB64 || ''), 'base64').toString('utf8'); }
  /* Cuentas del mismo cliente (en pesos, abiertas) que una factura puede cubrir junto con la cuenta actual. */
  api.cobranzaFacturaCandidatas = (token, idCuenta, d) => {
    exigirCobranza(token);
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
    if (!c) throw new Error('No encuentro esa cuenta.');
    const x = _cfdiCob(_xmlDeSolicitudCob(d)), cal = calcCuenta(c);
    const out = { total: x.total, moneda: x.moneda, actual: { id: c.id, concepto: c.concepto || '', cotizacion: cal.cotizacion || '', saldo: cal.saldo }, cuentas: [], aviso: '' };
    if (x.moneda !== 'MXN' || cal.moneda !== 'MXN') { out.aviso = 'Solo se puede repartir una factura en pesos entre cuentas en pesos.'; return out; }
    db.prepare('SELECT * FROM cobranza WHERE id<>? ORDER BY id').all(c.id).forEach(o => {
      if (!_mismoClienteCob(c, o)) return;
      const k = calcCuenta(o);
      if (k.moneda !== 'MXN' || k.total <= 0 || k.saldo <= 0.005) return;
      out.cuentas.push({ id: o.id, concepto: o.concepto || '', cotizacion: k.cotizacion || '', saldo: k.saldo });
    });
    return out;
  };
  /* Subir factura con reparto: valida ANTES de guardar archivos; si trae menos de 2 cuentas, es la subida de siempre. */
  const _subirFacturaBase = api.cobranzaSubirFactura;
  api.cobranzaSubirFactura = (token, idCuenta, d) => {
    const rep = Array.isArray((d || {}).reparto) ? d.reparto : [];
    if (rep.length < 2) return _subirFacturaBase(token, idCuenta, d);
    exigirCobranza(token);
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
    if (!c) throw new Error('No encuentro esa cuenta.');
    const x = _cfdiCob(_xmlDeSolicitudCob(d));
    if (x.moneda !== 'MXN') throw new Error('Solo se puede repartir una factura en pesos.');
    const vistos = new Set(), filas = [];
    rep.forEach(r => {
      const id = String((r || {}).id || ''), monto = redondea((r || {}).monto);
      if (!id || vistos.has(id)) throw new Error('El reparto trae una cuenta repetida o vacía.');
      vistos.add(id);
      if (!(monto > 0)) throw new Error('El monto de ' + id + ' debe ser mayor a cero.');
      const o = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
      if (!o) throw new Error('No encuentro la cuenta ' + id + '.');
      if (o.id !== c.id && !_mismoClienteCob(c, o)) throw new Error('La cuenta ' + id + ' es de otro cliente.');
      if ((o.moneda || 'MXN') !== 'MXN') throw new Error('La cuenta ' + id + ' está en dólares: no se puede repartir con una factura en pesos.');
      filas.push({ id, monto });
    });
    if (!vistos.has(c.id)) throw new Error('El reparto debe incluir la cuenta desde la que subes la factura.');
    const suma = redondea(filas.reduce((s, f) => s + f.monto, 0));
    if (Math.abs(suma - x.total) > 0.02) throw new Error('Lo repartido (' + suma.toFixed(2) + ') no es igual al total de la factura (' + x.total.toFixed(2) + ').');
    const r = _subirFacturaBase(token, idCuenta, { xmlB64: d.xmlB64, pdfB64: d.pdfB64 });
    const ins = db.prepare('INSERT OR REPLACE INTO cobranza_factura_cuentas(id_documento,id_cobranza,monto) VALUES(?,?,?)');
    db.transaction(() => { filas.forEach(f => ins.run(r.id, f.id, f.monto)); })();
    return { ...r, cuentas: filas.length };
  };
  /* Pago único repartido entre las cuentas que cubre una factura: un pago por cuenta, ligados entre sí (grupo). */
  api.cobranzaRegistrarPagoRepartido = (token, d) => {
    exigirCobranza(token);
    d = d || {};
    const idDoc = Number(d.idDocumento);
    const doc = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(idDoc);
    if (!doc) throw new Error('No encuentro esa factura.');
    const links = db.prepare('SELECT id_cobranza FROM cobranza_factura_cuentas WHERE id_documento=?').all(idDoc).map(l => l.id_cobranza);
    const rep = (Array.isArray(d.reparto) ? d.reparto : []).map(r => ({ id: String((r || {}).id || ''), monto: redondea((r || {}).monto) })).filter(r => r.monto > 0);
    if (!rep.length) throw new Error('Captura cuánto se aplica a cada cuenta.');
    const vistos = new Set();
    rep.forEach(r => {
      if (vistos.has(r.id)) throw new Error('El reparto trae una cuenta repetida (' + r.id + ').');
      vistos.add(r.id);
      if (!links.includes(r.id)) throw new Error('La cuenta ' + r.id + ' no está cubierta por esa factura.');
    });
    const grupo = 'PG-' + Date.now().toString(36).toUpperCase();
    db.transaction(() => {
      rep.forEach(r => {
        let res;
        try { res = api.cobranzaRegistrarPago(token, r.id, { tipo: d.tipo, fecha: d.fecha, monto: r.monto, comentario: d.comentario, idDocumento: idDoc }); }
        catch (e) { throw new Error(r.id + ': ' + (e && e.message ? e.message : e)); }
        db.prepare('UPDATE cobranza_pagos SET grupo=? WHERE id=?').run(grupo, res.id);
      });
    })();
    return { ok: true, grupo, cuentas: rep.length };
  };
  /* Las cuentas ven la factura compartida y los pagos repartidos. */
  const _facturasBase = api.cobranzaFacturas;
  api.cobranzaFacturas = (token, idCuenta) => {
    const r = _facturasBase(token, idCuenta);
    r.docs.forEach(d => {
      const ls = db.prepare('SELECT id_cobranza, monto FROM cobranza_factura_cuentas WHERE id_documento=? ORDER BY id_cobranza').all(d.id);
      if (ls.length < 2) return;
      d.cubre = ls.map(l => {
        const o = db.prepare('SELECT * FROM cobranza WHERE id=?').get(l.id_cobranza), k = o ? calcCuenta(o) : null;
        return { id: l.id_cobranza, concepto: o ? (o.concepto || '') : '', cotizacion: k ? (k.cotizacion || '') : '', monto: l.monto, saldo: k ? k.saldo : 0, etapa: k ? k.etapa : '' };
      });
      if (d.origen === 'proyecto' && ls.some(l => l.id_cobranza === idCuenta)) d.origen = 'compartida';
    });
    r.grupos = {};
    db.prepare(`SELECT id, grupo FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 AND COALESCE(grupo,'')<>''`).all(idCuenta).forEach(p => {
      const cuentas = db.prepare('SELECT id_cobranza FROM cobranza_pagos WHERE grupo=? AND COALESCE(anulado,0)=0').all(p.grupo).map(x => x.id_cobranza);
      if (cuentas.length < 2) return;
      r.grupos[p.id] = { n: cuentas.length, cuentas };
      if (r.pagos && r.pagos[p.id]) r.pagos[p.id] += ' · repartido en ' + cuentas.length + ' cuentas';
    });
    return r;
  };
  const _quitarFacturaBase = api.cobranzaQuitarFactura;
  api.cobranzaQuitarFactura = (token, id, motivo) => {
    const r = _quitarFacturaBase(token, id, motivo);
    db.prepare('DELETE FROM cobranza_factura_cuentas WHERE id_documento=?').run(id);
    return r;
  };
  const _anularPagoBase = api.cobranzaAnularPago;
  api.cobranzaAnularPago = (token, idPago, motivo) => {
    const p = db.prepare('SELECT grupo FROM cobranza_pagos WHERE id=?').get(idPago);
    if (!p || !p.grupo) return _anularPagoBase(token, idPago, motivo);
    const ids = db.prepare('SELECT id FROM cobranza_pagos WHERE grupo=? AND COALESCE(anulado,0)=0').all(p.grupo).map(x => x.id);
    db.transaction(() => { ids.forEach(i => _anularPagoBase(token, i, motivo)); })();
    return { ok: true, anulados: ids.length };
  };
  /* anexos-pdf-sync-v1: genera el PDF de un reporte COMPLETO antes de seguir (el generador escribe de forma asíncrona) */
  /* fase2-async-v1: antes _pdfReporteSync (execFileSync); ahora espera al proceso hijo sin bloquear. */
  /* fase2-storage-v1: recibe la CLAVE del PDF ('pdfs/REP-0001.pdf'), no la ruta. */
  async function _pdfReporteCompleto(folio, kRuta) {
    try { await storage.eliminarArchivo(kRuta); } catch (e) { /* se sobrescribe */ }
    await execFileP(process.execPath, ['-e', "const { db } = require('./db'); require('./pdf-reporte').generarPdfReporte(db, process.argv[1], process.argv[2]);", String(folio), storage.rutaLocal(kRuta)],
      { cwd: RAIZ, timeout: 60000, maxBuffer: 10 * 1024 * 1024 });
    const inf = await storage.info(kRuta);
    if (!inf || inf.tamano < 200) throw new Error('El PDF de ' + folio + ' no quedó generado.');
  }
  async function unePdf(kPartes, kSalida) {   /* fase2-async-v1 · fase2-storage-v1: recibe CLAVES */
    const partes = kPartes.map(k => storage.rutaLocal(k)), salida = storage.rutaLocal(kSalida);
    const intentos = [
      ['pdfunite', [...partes, salida]],
      ['qpdf', ['--empty', '--pages', ...partes, '--', salida]],
      ['python3', ['-c', 'import sys\ntry:\n    from pypdf import PdfWriter\nexcept ImportError:\n    from PyPDF2 import PdfWriter\nw = PdfWriter()\nfor p in sys.argv[2:]:\n    w.append(p)\nw.write(sys.argv[1])', salida, ...partes]]
    ];
    for (const [cmd, args] of intentos) {
      try { await storage.eliminarArchivo(kSalida); await execFileP(cmd, args, { timeout: 120000 }); if (await storage.existeArchivo(kSalida)) return; } catch (e) { /* prueba el siguiente */ }
    }
    throw new Error('No hay con qué unir los PDF en el servidor. Instala poppler-utils (apt-get install -y poppler-utils).');
  }
  api.cobranzaEstadoCuenta = (token, idCuenta, formato, anexar) => _enColaDocs(async () => {   /* fase2-async-v1 */
    /* elaborado-iva-v1 */
    const _uEC = exigirCobranza(token);
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
    if (!c) throw new Error('No encuentro esa cuenta.');
    const cal = calcCuenta(c);
    const pagos = db.prepare(`SELECT * FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 ORDER BY fecha, id`).all(idCuenta);
    const plantilla = path.join(RAIZ, 'plantilla-estado-cuenta.xlsx');
    if (!fs.existsSync(plantilla)) throw new Error('Falta plantilla-estado-cuenta.xlsx en /root/orange-local/');
    await storage.asegurarCarpeta('estados-cuenta');   /* fase2-storage-v1 */
    const datos = {
      plantilla, fechaActualizacion: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }),
      cliente: cal.cliente, proyecto: cal.concepto, cotizacion: cal.tipo === 'mensual' ? (cal.cotizacion || '').slice(0, 60) : (cal.cotizacion || cal.ref),
      presupuesto: cal.presupuesto, adicionales: cal.adicionalesIva, moneda: cal.moneda,
      elaboradoPor: (_uEC && _uEC.nombre) || '', ivaPct: cal.ivaPct == null ? 16 : Number(cal.ivaPct),
      leyendaIva: cal.leyendaIva,
      notas: (cal.tipo === 'mensual'
        ? [(cal.nOT ? 'OT incluidas: ' + cal.nOT + ' · ' : '') + 'Reportes: ' + cal.nRep + (cal.montoCotPry > 0 ? ' · Cotizaciones de proyecto: $' + cal.montoCotPry.toLocaleString('en-US', { minimumFractionDigits: 2 }) : '') + ' · Subtotal sin IVA: $' + cal.montoBase.toLocaleString('en-US', { minimumFractionDigits: 2 })]
        : []).concat(String(cal.notas || '').split('\n')),
      /* Servicios realizados: un renglón por reporte vinculado (solo cuentas por reportes). */
      servicios: cal.tipo !== 'mensual' ? [] : (() => { const pr = proyectosDeCuenta(idCuenta); return db.prepare(`SELECT x.folio, x.monto, x.desc_corta, r.fecha, r.tipo_trabajo, r.descripcion, r.id_proyecto
                  FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? ORDER BY r.fecha, x.folio`).all(idCuenta)
        .map(r => ({ folio: r.folio, fecha: r.fecha,
                     monto: reporteCobrable(r.tipo_trabajo, r.id_proyecto) ? (r.monto || 0) : (r.id_proyecto && pr[r.id_proyecto] === r.folio && montoCotProyecto(r.id_proyecto).monto > 0 ? montoCotProyecto(r.id_proyecto).monto : null),
                     incluido: !!(r.id_proyecto && !reporteCobrable(r.tipo_trabajo, r.id_proyecto) && pr[r.id_proyecto] !== r.folio),
                     descripcion: r.desc_corta || descPorOmision(r) })); })(),
      pagos: pagos.map(p => ({ fecha: p.fecha, monto: p.monto, tc: p.tc || 0, montoMxn: p.monto_mxn || 0,
                               tipo: p.tipo, comentario: p.comentario || '' }))
    };
    const base = 'ESTADO-DE-CUENTA-' + idCuenta;
    const kTmp = storage.clave('estados-cuenta', '.' + idCuenta + '.json'), tmp = storage.rutaLocal(kTmp);
    const xlsx = _ruta('estados-cuenta', base + '.xlsx');
    await storage.guardarArchivo(kTmp, JSON.stringify(datos), { encoding: 'utf8' });
    try {
      await execFileP('python3', [path.join(RAIZ, 'generar-estado-cuenta.py'), tmp, xlsx], { encoding: 'utf8', timeout: 60000 });
    } catch (e) {
      throw new Error('No se pudo generar el Excel: ' + String(e.stderr || e.message).slice(0, 400));
    } finally { await storage.eliminarArchivo(kTmp); }
    if (formato === 'pdf') {
      const lo = fmt => ['-env:UserInstallation=file://' + path.join(DIR_EC, '.lo'), '--headless', '--convert-to', fmt, '--outdir', DIR_EC, xlsx];
      const kPdfEsperado = storage.clave('estados-cuenta', base + '.pdf');
      try {
        /* Logos nítidos: sin comprimir con pérdida ni reducir la resolución de las imágenes (LibreOffice 7.4 o más nuevo). */
        try {
          await storage.eliminarArchivo(kPdfEsperado);
          await execFileP('soffice', lo('pdf:calc_pdf_Export:{"UseLosslessCompression":{"type":"boolean","value":"true"},"ReduceImageResolution":{"type":"boolean","value":"false"}}'),
                       { encoding: 'utf8', timeout: 120000 });
          if (!(await storage.existeArchivo(kPdfEsperado))) throw new Error('sin PDF');
        } catch (e1) {
          await execFileP('soffice', lo('pdf'), { encoding: 'utf8', timeout: 120000 });     // LibreOffice más viejo: PDF normal
        }
      } catch (e) {
        throw new Error('No se pudo generar el PDF (¿está instalado LibreOffice?): ' + String(e.stderr || e.message).slice(0, 300));
      }
      const pdfBase = storage.clave('estados-cuenta', base + '.pdf');
      if (anexar && cal.tipo === 'mensual' && datos.servicios.length) {
        /* Anexos: el PDF de cada reporte vinculado, en orden, detrás del estado de cuenta. */
        const partes = [pdfBase], faltan = [];
        for (const sv of datos.servicios) {
          try {
            const r = storage.clave('pdfs', String(sv.folio).replace(/[^A-Za-z0-9-]/g, '') + '.pdf');
            await _pdfReporteCompleto(sv.folio, r);
            if (await storage.existeArchivo(r)) partes.push(r); else faltan.push(sv.folio);
          } catch (e) { faltan.push(sv.folio); }
        }
        if (partes.length > 1) {
          const conAnexos = storage.clave('estados-cuenta', base + '-con-reportes.pdf');
          await unePdf(partes, conAnexos);
          return { url: '/descargar/estado-cuenta/' + base + '-con-reportes.pdf', anexados: partes.length - 1, faltan };
        }
        return { url: '/descargar/estado-cuenta/' + base + '.pdf', anexados: 0, faltan };
      }
      return { url: '/descargar/estado-cuenta/' + base + '.pdf' };
    }
    return { url: '/descargar/estado-cuenta/' + base + '.xlsx' };
  });
  app.get('/descargar/estado-cuenta/:archivo', (req, res) => {
    const kf = _kDescarga('estados-cuenta', req.params.archivo);   /* fase2-storage-v1 */
    if (!kf || !/\.(xlsx|pdf)$/.test(kf) || !storage.existeArchivoSync(kf)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
    const f = storage.rutaLocal(kf);
    /* cobranza-nombre-archivo-v1: ESTADO DE CUENTA - COT-(folio) - CLIENTE */
    let nombreDescarga = path.basename(f);
    try {
      const m = path.basename(f).match(/^ESTADO-DE-CUENTA-(.+?)(?:-con-reportes)?\.(xlsx|pdf)$/);
      const c = m && db.prepare('SELECT * FROM cobranza WHERE id=?').get(m[1]);
      if (c) {
        const pr = new Set(); if (c.id_proyecto) pr.add(c.id_proyecto);
        db.prepare("SELECT DISTINCT r.id_proyecto p FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? AND COALESCE(r.id_proyecto,'')<>''").all(c.id).forEach(x => pr.add(x.p));
        const cots = [];
        pr.forEach(p => db.prepare("SELECT id FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY id").all(p).forEach(x => { if (!cots.includes(x.id)) cots.push(x.id); }));
        const limpia = t => String(t || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
        const partes = ['ESTADO DE CUENTA', limpia(cots.length ? cots.join(', ') : c.id), limpia(c.cliente).toUpperCase()].filter(Boolean);
        nombreDescarga = partes.join(' - ').slice(0, 150).replace(/[. ]+$/, '') + path.extname(f);
      }
    } catch (e) { /* si algo falla se baja con el nombre de siempre */ }
    res.download(f, nombreDescarga);
  });
};
