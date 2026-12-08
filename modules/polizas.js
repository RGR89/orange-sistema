/* modules/polizas.js — pólizas de mantenimiento (polizas-v1)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db, siguienteId } = require('../db');
const { _hoyMx } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api, redondea, exigirCobranza, calcCuenta } = ctx;
  Object.assign(ctx, { _pzPub, _pzExigirVer, _pzExigirAdmin });   /* funciones (declaradas abajo) */

  /* ═══════════ polizas-v1: PÓLIZAS DE MANTENIMIENTO ═══════════
     Una póliza = cliente + importe (IVA incluido) + calendario (cuándo se factura, cuándo se paga, qué periodo cubre, cada cuánto).
     Al registrar la factura de un periodo nace su cuenta en Cobranza (tipo servicio) con el importe de la póliza. */
  db.exec(`CREATE TABLE IF NOT EXISTS polizas(
  id TEXT PRIMARY KEY, id_cliente TEXT, cliente TEXT, concepto TEXT, importe REAL, iva_pct REAL DEFAULT 16, moneda TEXT DEFAULT 'MXN',
  inicio TEXT, estatus TEXT DEFAULT 'Activa', cada_meses INTEGER DEFAULT 1, primera_factura TEXT, f_regla TEXT, p_regla TEXT, cubre TEXT,
  anticipacion INTEGER DEFAULT 5, visitas TEXT, notas TEXT, creado_por TEXT, fecha_alta TEXT)`);
  db.exec(`CREATE TABLE IF NOT EXISTS poliza_omitidas(id_poliza TEXT, clave TEXT, motivo TEXT, por TEXT, fecha TEXT, PRIMARY KEY(id_poliza, clave))`);
  ['id_poliza TEXT', 'poliza_clave TEXT', 'fecha_pago_esp TEXT'].forEach(c => { try { db.exec('ALTER TABLE cobranza ADD COLUMN ' + c); } catch (e) { /* ya existe */ } });
  const _PZ_MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
  const _PZ_DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const _pzD = (y, m, d) => new Date(Date.UTC(y, m, d));
  const _pzIso = dt => dt.toISOString().slice(0, 10);
  function _pzNthDow(y, m, dow, n) {
    if (n > 0) { const w = _pzD(y, m, 1).getUTCDay(); return _pzD(y, m, 1 + ((dow - w + 7) % 7) + (n - 1) * 7); }
    const ult = _pzD(y, m + 1, 0), ld = ult.getUTCDate(), lw = ult.getUTCDay();
    return _pzD(y, m, ld - ((lw - dow + 7) % 7) + (n + 1) * 7);
  }
  function _pzHabilAnt(dt) { while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) dt = new Date(dt.getTime() - 86400000); return dt; }
  function _pzRestaHabiles(dt, n) { let k = 0; while (k < n) { dt = new Date(dt.getTime() - 86400000); const w = dt.getUTCDay(); if (w !== 0 && w !== 6) k++; } return dt; }
  /* regla de fecha: {t:'dow',dow,n} (n>0: n-ésimo; -1 último; -2 penúltimo) o {t:'dia',dia} (a más tardar: si cae en fin de semana, el hábil anterior) */
  function _pzFecha(r, y, m) {
    const b = _pzD(y, m, 1); y = b.getUTCFullYear(); m = b.getUTCMonth();
    if (r.t === 'dow') return _pzNthDow(y, m, r.dow, r.n);
    return _pzHabilAnt(_pzD(y, m, Math.min(Number(r.dia) || 1, _pzD(y, m + 1, 0).getUTCDate())));
  }
  function _pzPeriodo(y, m, n) {
    const a = _pzD(y, m, 1), z = _pzD(y, m + n - 1, 1);
    if (n <= 1) return _PZ_MESES[a.getUTCMonth()] + ' ' + a.getUTCFullYear();
    return a.getUTCFullYear() === z.getUTCFullYear() ? _PZ_MESES[a.getUTCMonth()] + '–' + _PZ_MESES[z.getUTCMonth()] + ' ' + z.getUTCFullYear()
      : _PZ_MESES[a.getUTCMonth()] + ' ' + a.getUTCFullYear() + '–' + _PZ_MESES[z.getUTCMonth()] + ' ' + z.getUTCFullYear();
  }
  function _pzOcurrencias(p, lim) {
    const f = JSON.parse(p.f_regla), pg = JSON.parse(p.p_regla), cu = JSON.parse(p.cubre);
    const y0 = Number(String(p.primera_factura).slice(0, 4)), m0 = Number(String(p.primera_factura).slice(5, 7)) - 1;
    const cada = Math.max(1, Number(p.cada_meses) || 1), ant = Number(p.anticipacion) || 5, out = [];
    for (let k = 0; k < 600; k++) {
      const mi = m0 + k * cada, clave = _pzD(y0, mi, 1).toISOString().slice(0, 7);
      if ((lim.hasta && clave > lim.hasta) || (lim.max && out.length >= lim.max)) break;
      const fF = _pzFecha(f, y0, mi), fP = _pzFecha(pg, y0, mi + (Number(pg.mes) || 0));
      out.push({ k, clave, fFactura: _pzIso(fF), fPago: _pzIso(fP), periodo: _pzPeriodo(y0, mi + (Number(cu.off) || 0), Number(cu.n) || 1),
                 avisoDesde: _pzIso(_pzRestaHabiles(fF, ant)) });
    }
    return out;
  }
  const _pzOrd = ['primer', 'segundo', 'tercer', 'cuarto', 'quinto'];
  function _pzTxtRegla(r, tipo) {
    if (!r) return '';
    if (r.t === 'dow') {
      const d = _PZ_DIAS[r.dow];
      return (r.n === -1 ? 'último ' : r.n === -2 ? 'penúltimo ' : (_pzOrd[r.n - 1] || r.n + '.º') + ' ') + d + (tipo === 'pago' ? (r.mes === 1 ? ' del mes siguiente' : r.mes > 1 ? ' de ' + r.mes + ' meses después' : ' del mes') : '');
    }
    return tipo === 'pago' ? 'a más tardar el día ' + r.dia + (r.mes === 1 ? ' del mes siguiente' : ' del mes de la factura') : 'día ' + r.dia + ' (a más tardar)';
  }
  function _pzTxtCubre(c) {
    if (c.n <= 1) return c.off ? 'el mes siguiente' : 'el mes de la factura';
    return c.off ? 'los ' + c.n + ' meses siguientes' : 'los ' + c.n + ' meses desde el mes de la factura';
  }
  function _pzEstadoOc(p, o, hoy, cuenta) {
    if (db.prepare('SELECT 1 FROM poliza_omitidas WHERE id_poliza=? AND clave=?').get(p.id, o.clave)) return { estado: 'Omitida' };
    if (cuenta) {
      const cal = calcCuenta(cuenta);
      const est = cal.total > 0 && cal.saldo <= 0.005 ? 'Pagada' : (cuenta.fecha_pago_esp && cuenta.fecha_pago_esp < hoy ? 'Vencida' : 'Por cobrar');
      return { estado: est, idCuenta: cuenta.id, saldo: cal.saldo, total: cal.total };
    }
    if (p.estatus !== 'Activa') return { estado: 'En pausa' };
    if (hoy < o.avisoDesde) return { estado: 'Programada' };
    return { estado: hoy <= o.fFactura ? 'Toca facturar' : 'Factura atrasada' };
  }
  function _pzPub(p, completo) {
    const hoy = _hoyMx(), h = _pzD(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 1 + 14, 1).toISOString().slice(0, 7);
    const f = JSON.parse(p.f_regla), pg = JSON.parse(p.p_regla), cu = JSON.parse(p.cubre);
    const cuentas = db.prepare('SELECT * FROM cobranza WHERE id_poliza=?').all(p.id), porClave = {};
    cuentas.forEach(c => { porClave[c.poliza_clave] = c; });
    const ocs = _pzOcurrencias(p, { hasta: h }).map(o => ({ ...o, ..._pzEstadoOc(p, o, hoy, porClave[o.clave]) }));
    const claves = new Set(ocs.map(o => o.clave));
    cuentas.filter(c => !claves.has(c.poliza_clave)).forEach(c => {
      const cal = calcCuenta(c);
      ocs.push({ k: -1, clave: c.poliza_clave, fFactura: '', fPago: c.fecha_pago_esp || '', periodo: String(c.concepto || '').replace(/^P[ÓO]LIZA DE MANTENIMIENTO\s*/i, ''), avisoDesde: '',
                 estado: cal.total > 0 && cal.saldo <= 0.005 ? 'Pagada' : 'Por cobrar', idCuenta: c.id, saldo: cal.saldo, total: cal.total, fueraCalendario: true });
    });
    ocs.sort((a, b) => a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0);
    const proxima = ocs.find(o => ['Toca facturar', 'Factura atrasada', 'Programada'].includes(o.estado)) || null;
    const cobro = ocs.find(o => ['Vencida', 'Por cobrar'].includes(o.estado)) || null;
    const iva = p.iva_pct == null ? 16 : Number(p.iva_pct), importe = Number(p.importe) || 0;
    const r = {
      id: p.id, idCliente: p.id_cliente, cliente: p.cliente, concepto: p.concepto, importe, ivaPct: iva, base: redondea(importe / (1 + iva / 100)),
      iva: redondea(importe - importe / (1 + iva / 100)), moneda: p.moneda || 'MXN', inicio: p.inicio, estatus: p.estatus, cadaMeses: Number(p.cada_meses) || 1,
      renueva: (() => { if (!p.inicio) return ''; let y = Number(p.inicio.slice(0, 4)) + 1; while (y + '-' + p.inicio.slice(5) <= hoy) y++; return y + '-' + p.inicio.slice(5); })(),
      fTxt: _pzTxtRegla(f, 'factura'), pTxt: _pzTxtRegla(pg, 'pago'), cTxt: _pzTxtCubre(cu), anticipacion: Number(p.anticipacion) || 5,
      proxima, cobro, aviso: !!(proxima && ['Toca facturar', 'Factura atrasada'].includes(proxima.estado)) || !!(cobro && cobro.estado === 'Vencida')
    };
    if (completo) {
      r.fRegla = f; r.pRegla = pg; r.cubre = cu; r.primeraFactura = p.primera_factura; r.notas = p.notas || ''; r.hoy = hoy;
      const desde = _pzD(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 1 - 3, 1).toISOString().slice(0, 7);
      r.ocurrencias = ocs.filter(o => o.clave >= desde || o.idCuenta).slice(0, 9);
      const _o0 = _pzOcurrencias(p, { max: 1 })[0] || {}; r.primeraPago = _o0.fPago || ''; r.primeraFFactura = _o0.fFactura || '';
      r.conCuentas = cuentas.length > 0;
    }
    return r;
  }
  function _pzExigirVer(token) { const u = exigir(token); if (!(u.accesos && (u.accesos.cobranza || u.accesos.personal))) throw new Error('No tienes acceso a Pólizas.'); return u; }
  function _pzExigirAdmin(token) { const u = exigir(token); if (!(u.accesos && u.accesos.personal)) throw new Error('Solo el administrador da de alta o cambia pólizas.'); return u; }
  api.polizaListar = (token) => {
    const u = ctx._pzExigirVer(token);
    const l = db.prepare('SELECT * FROM polizas ORDER BY cliente, id').all().map(p => _pzPub(p, false));
    return { polizas: l, esAdmin: !!u.accesos.personal, hoy: _hoyMx() };
  };
  api.polizaDetalle = (token, id) => {
    const u = ctx._pzExigirVer(token);
    const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(id);
    if (!p) throw new Error('No encuentro esa póliza.');
    return { ..._pzPub(p, true), esAdmin: !!u.accesos.personal, puedeFacturar: !!u.accesos.cobranza };
  };
  function _pzLimpiaRegla(r, tipo) {
    r = r || {};
    if (r.t === 'dow') {
      const dow = Number(r.dow), n = Number(r.n), mes = tipo === 'pago' ? Math.max(0, Math.min(3, Number(r.mes) || 0)) : 0;
      if (!(dow >= 0 && dow <= 6) || !([-2, -1, 1, 2, 3, 4, 5].includes(n))) throw new Error('La regla de ' + tipo + ' no es válida.');
      return tipo === 'pago' ? { t: 'dow', dow, n, mes } : { t: 'dow', dow, n };
    }
    if (r.t === 'dia') {
      const dia = Number(r.dia), mes = tipo === 'pago' ? Math.max(0, Math.min(3, Number(r.mes) || 0)) : 0;
      if (!(dia >= 1 && dia <= 31)) throw new Error('La regla de ' + tipo + ' no es válida.');
      return tipo === 'pago' ? { t: 'dia', dia, mes } : { t: 'dia', dia };
    }
    throw new Error('Falta elegir cómo se repite ' + (tipo === 'pago' ? 'el pago' : 'la factura') + '.');
  }
  function _pzArma(d) {
    d = d || {};
    const cada = Number(d.cadaMeses);
    if (![1, 2, 3, 4, 6, 12].includes(cada)) throw new Error('Elige cada cuánto se factura.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.primeraFactura || ''))) throw new Error('Toca en el calendario el día de la factura.');
    const cu = d.cubre || {}, n = Number(cu.n), off = Number(cu.off) ? 1 : 0;
    if (!(n >= 1 && n <= 12)) throw new Error('Elige qué periodo cubre cada factura.');
    const ant = d.anticipacion == null || d.anticipacion === '' ? 5 : Number(d.anticipacion);
    if (!(ant >= 0 && ant <= 30)) throw new Error('Los días de aviso no son válidos.');
    return { cada_meses: cada, primera_factura: String(d.primeraFactura), f_regla: JSON.stringify(_pzLimpiaRegla(d.fRegla, 'factura')),
             p_regla: JSON.stringify(_pzLimpiaRegla(d.pRegla, 'pago')), cubre: JSON.stringify({ off, n }), anticipacion: Math.round(ant) };
  }
  api.polizaFechas = (token, d) => {
    ctx._pzExigirVer(token);
    const a = _pzArma(d);
    return { ocurrencias: _pzOcurrencias(a, { max: Math.max(1, Math.min(24, Number((d || {}).max) || 8)) }) };
  };
  api.polizaGuardar = (token, d) => {
    const u = _pzExigirAdmin(token);
    d = d || {};
    const a = _pzArma(d);
    const importe = redondea(d.importe);
    if (!(importe > 0)) throw new Error('Captura el importe de la póliza (IVA incluido).');
    const iva = d.ivaPct == null || d.ivaPct === '' ? 16 : Number(d.ivaPct);
    if (!(iva >= 0 && iva <= 100)) throw new Error('IVA no válido.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.inicio || ''))) throw new Error('Captura la fecha de inicio de la póliza.');
    const notas = String(d.notas || '').trim();
    const concepto = (String(d.concepto || '').trim() || 'PÓLIZA DE MANTENIMIENTO').toUpperCase();
    if (d.id) {
      const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(d.id);
      if (!p) throw new Error('No encuentro esa póliza.');
      const hay = db.prepare('SELECT COUNT(*) n FROM cobranza WHERE id_poliza=?').get(p.id).n;
      if (hay && (a.cada_meses !== p.cada_meses)) throw new Error('No se puede cambiar cada cuánto se factura: la póliza ya tiene cobros. Termina esta póliza y crea otra.');
      if (hay) a.primera_factura = p.primera_factura;   // el mes ancla no se mueve si ya hay cuentas
      db.prepare(`UPDATE polizas SET concepto=?, importe=?, iva_pct=?, inicio=?, cada_meses=?, primera_factura=?, f_regla=?, p_regla=?, cubre=?, anticipacion=?, notas=?, area=? WHERE id=?`)
        .run(concepto, importe, iva, d.inicio, a.cada_meses, a.primera_factura, a.f_regla, a.p_regla, a.cubre, a.anticipacion, notas, String(d.area||'').trim().toUpperCase(), p.id);
      return { id: p.id };
    }
    const cli = d.idCliente ? db.prepare('SELECT id,nombre FROM clientes WHERE id=?').get(d.idCliente) : null;
    if (!cli) throw new Error('Elige un cliente de la lista.');
    const mx = db.prepare("SELECT MAX(CAST(SUBSTR(id,5) AS INTEGER)) m FROM polizas").get().m || 0;
    const id = 'POL-' + String(mx + 1).padStart(3, '0');
    db.prepare(`INSERT INTO polizas(id,id_cliente,cliente,concepto,importe,iva_pct,moneda,inicio,estatus,cada_meses,primera_factura,f_regla,p_regla,cubre,anticipacion,notas,creado_por,fecha_alta,area)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, cli.id, cli.nombre, concepto, importe, iva, 'MXN', d.inicio, 'Activa', a.cada_meses, a.primera_factura, a.f_regla, a.p_regla, a.cubre, a.anticipacion, notas, u.nombre, _hoyMx(), String(d.area||'').trim().toUpperCase());
    return { id };
  };
  api.polizaEstatus = (token, id, estatus) => {
    _pzExigirAdmin(token);
    if (!['Activa', 'Pausada', 'Terminada'].includes(estatus)) throw new Error('Estatus no válido.');
    if (!db.prepare('SELECT 1 FROM polizas WHERE id=?').get(id)) throw new Error('No encuentro esa póliza.');
    db.prepare('UPDATE polizas SET estatus=? WHERE id=?').run(estatus, id);
    return { ok: true };
  };
  api.polizaOmitir = (token, id, clave, motivo, quitar) => {
    const u = _pzExigirAdmin(token);
    if (quitar) { db.prepare('DELETE FROM poliza_omitidas WHERE id_poliza=? AND clave=?').run(id, clave); return { ok: true }; }
    if (db.prepare('SELECT 1 FROM cobranza WHERE id_poliza=? AND poliza_clave=?').get(id, clave)) throw new Error('Ese periodo ya tiene su cuenta en Cobranza.');
    db.prepare('INSERT OR REPLACE INTO poliza_omitidas(id_poliza,clave,motivo,por,fecha) VALUES(?,?,?,?,?)').run(id, clave, String(motivo || '').trim().toUpperCase(), u.nombre || '', _hoyMx());
    return { ok: true };
  };
  api.polizaLeerFactura = (token, d) => {
    ctx._pzExigirVer(token);
    d = d || {};
    const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(d.id);
    if (!p) throw new Error('No encuentro esa póliza.');
    const x = api.cobranzaLeerFactura(token, { xmlB64: d.xmlB64 });
    return { ...x, importe: Number(p.importe) || 0, coincide: Math.abs((Number(x.total) || 0) - (Number(p.importe) || 0)) <= 1 };
  };
  api.polizaFacturar = (token, d) => {
    const u = exigirCobranza(token);
    d = d || {};
    const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(d.id);
    if (!p) throw new Error('No encuentro esa póliza.');
    const o = _pzOcurrencias(p, { hasta: String(d.clave || '') }).find(x => x.clave === d.clave);
    if (!o) throw new Error('Ese periodo no pertenece al calendario de la póliza.');
    if (db.prepare('SELECT 1 FROM cobranza WHERE id_poliza=? AND poliza_clave=?').get(p.id, o.clave)) throw new Error('Ese periodo ya tiene su cuenta en Cobranza.');
    if (db.prepare('SELECT 1 FROM poliza_omitidas WHERE id_poliza=? AND clave=?').get(p.id, o.clave)) throw new Error('Ese periodo está omitido.');
    const x = api.cobranzaLeerFactura(token, { xmlB64: d.xmlB64 });
    if (x.duplicada) throw new Error(x.duplicada);
    const iva = p.iva_pct == null ? 16 : Number(p.iva_pct), base = redondea(Number(p.importe) / (1 + iva / 100));
    const id = siguienteId('cuentaCobro');
    db.prepare(`INSERT INTO cobranza(id,tipo,id_proyecto,id_cliente,cliente,concepto,ref,moneda,monto_base,iva_pct,adicionales,notas,fecha_alta,creado_por,periodo,id_poliza,poliza_clave,fecha_pago_esp)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, 'servicio', '', p.id_cliente || '', p.cliente || '', (String(p.concepto || 'PÓLIZA DE MANTENIMIENTO') + ' ' + o.periodo).toUpperCase(), p.id, p.moneda || 'MXN', base, iva, 0, '',
           _hoyMx(), u.nombre, o.clave, p.id, o.clave, o.fPago);
    try { api.cobranzaSubirFactura(token, id, { xmlB64: d.xmlB64, pdfB64: d.pdfB64 }); }
    catch (e) { db.prepare('DELETE FROM cobranza WHERE id=?').run(id); throw e; }
    return { ok: true, idCuenta: id, venceEl: o.fPago };
  };
  /* La cuenta de una póliza no cambia su concepto, monto ni IVA desde Cobranza: eso lo define la póliza. */
  const _guardaCuentaPz = api.cobranzaGuardarCuenta;
  api.cobranzaGuardarCuenta = (token, id, d) => {
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
    if (c && c.id_poliza) d = { ...(d || {}), concepto: c.concepto, montoBase: c.monto_base, ivaPct: c.iva_pct };
    return _guardaCuentaPz(token, id, d);
  };
  /* Cobranza ve de qué póliza es cada cuenta y cuándo debe pagarse. */
  const _listarCobPz = api.cobranzaListar;
  api.cobranzaListar = (token) => {
    const r = _listarCobPz(token), hoy = _hoyMx();
    const lista = Array.isArray(r) ? r : (r && r.cuentas) || [];
    lista.forEach(c => {
      const x = db.prepare('SELECT id_poliza, fecha_pago_esp FROM cobranza WHERE id=?').get(c.id);
      if (x && x.id_poliza) { c.poliza = x.id_poliza; c.venceEl = x.fecha_pago_esp || ''; c.vencida = !!(x.fecha_pago_esp && x.fecha_pago_esp < hoy && c.saldo > 0.005); }
    });
    return r;
  };

  Object.assign(ctx, { _PZ_MESES });
};
