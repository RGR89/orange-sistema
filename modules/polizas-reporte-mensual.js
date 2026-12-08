/* modules/polizas-reporte-mensual.js — reporte mensual de pólizas (polizas-e2b-v1)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const express = require('express');
const fs = require('fs');
const path = require('path');
const storage = require('../lib/storage');
const { db } = require('../db');
const { _ruta, _kDescarga } = require('../lib/archivos');
const { execFileP, _enColaDocs } = require('../lib/documentos');
const { _hoyMx } = require('../lib/fechas');
const RAIZ = path.join(__dirname, '..');   /* carpeta del sistema (antes __dirname en server.js) */

module.exports = function cargar(ctx) {
  const { api, app, _PZ_MESES, avisar } = ctx;

  /* ═══════════ polizas-e2b-v1: REPORTE MENSUAL DE PÓLIZAS ═══════════
     Reporte mensual de actividades (Condocasa y Acre) que elabora la oficina a partir de los
     reportes de técnico "cubiertos por póliza" (polizas-e2a-v1) + actividades de Administración
     de TI capturadas a mano. Al terminar, genera un Excel/PDF con el formato real de Sara
     (plantilla-reporte-mensual.xlsx + generar-reporte-mensual.py, mismo mecanismo que ya usa
     el estado de cuenta: Python/openpyxl llena la plantilla y luego 'soffice' la convierte a PDF). */
  try { db.exec('ALTER TABLE polizas ADD COLUMN area TEXT'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE polizas ADD COLUMN reporte_mensual INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE clientes ADD COLUMN logo_url TEXT'); } catch (e) { /* ya existe */ }
  db.exec("CREATE TABLE IF NOT EXISTS reportes_mensuales(id TEXT PRIMARY KEY, id_poliza TEXT NOT NULL, mes TEXT NOT NULL, resumen TEXT, elaborado_por TEXT, fecha_generado TEXT, enviado INTEGER DEFAULT 0, enviado_por TEXT, enviado_fecha TEXT, url_pdf TEXT, url_xlsx TEXT, fecha_alta TEXT NOT NULL, UNIQUE(id_poliza, mes))");
  db.exec("CREATE TABLE IF NOT EXISTS reportes_mensuales_items(id INTEGER PRIMARY KEY AUTOINCREMENT, id_reporte_mensual TEXT NOT NULL, folio TEXT NOT NULL, incluir INTEGER DEFAULT 1, seccion TEXT, texto TEXT, estatus TEXT NOT NULL DEFAULT 'COMPLETADO', UNIQUE(id_reporte_mensual, folio))");
  db.exec("CREATE TABLE IF NOT EXISTS reportes_mensuales_ti(id INTEGER PRIMARY KEY AUTOINCREMENT, id_reporte_mensual TEXT NOT NULL, fecha TEXT, seccion TEXT, descripcion TEXT NOT NULL, estatus TEXT NOT NULL DEFAULT 'COMPLETADO')");
  /* Condocasa y Acre nacen con reporte mensual (decisión de Rodolfo, 13/11/2026); Aurum no, de momento. */
  db.prepare("UPDATE polizas SET area='SISTEMAS / TI', reporte_mensual=1 WHERE reporte_mensual=0 AND UPPER(cliente) IN ('CONDOCASA','ACRE')").run();

  const DIR_RM = storage.rutaLocal('reportes-mensuales');   /* fase2-storage-v1 */
  storage.asegurarCarpetaSync('reportes-mensuales');
  const DIR_LOGOS_CLIENTE = storage.rutaLocal('logos-clientes');
  storage.asegurarCarpetaSync('logos-clientes');
  app.use('/logos-clientes', express.static(DIR_LOGOS_CLIENTE, { fallthrough: true, maxAge: '7d' }));

  /* primer día HÁBIL de un mes 'YYYY-MM' (hacia adelante desde el día 1); análoga a _pzHabilAnt/_pzRestaHabiles, que van hacia atrás */
  function _rmPrimerHabilDeMes(mesIso) {
    let dt = new Date(mesIso + '-01T12:00:00Z');
    while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) dt = new Date(dt.getTime() + 86400000);
    return dt;
  }
  function _rmMesSiguiente(mesIso) { const y = Number(mesIso.slice(0, 4)), m = Number(mesIso.slice(5, 7)); const d = new Date(Date.UTC(y, m, 1)); return d.toISOString().slice(0, 7); }
  function _rmMesTexto(mesIso) { return _PZ_MESES[Number(mesIso.slice(5, 7)) - 1] + ' ' + mesIso.slice(0, 4); }
  /* El último mes calendario YA TERMINADO (hoy es cualquier día de diciembre → noviembre). */
  function _rmMesAnteriorCompleto() {
    const hoy = _hoyMx(), y = Number(hoy.slice(0, 4)), mm = Number(hoy.slice(5, 7)) - 1;
    return new Date(Date.UTC(y, mm - 1, 1)).toISOString().slice(0, 7);
  }
  /* Estatus derivado del mes (nunca se guarda en BD): En curso / Toca enviar / Atrasado / PDF listo / Enviado. */
  function _rmEstatusMes(mesIso, fila) {
    const hoy = _hoyMx(), mesActual = hoy.slice(0, 7);
    if (mesIso >= mesActual) return 'En curso';
    if (fila && fila.fecha_generado) return fila.enviado ? 'Enviado' : 'PDF listo';
    const limite = _rmMesSiguiente(mesIso) + '-07';
    return hoy <= limite ? 'Toca enviar' : 'Atrasado';
  }
  function _rmPoliza(idPoliza) {
    const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(String(idPoliza == null ? '' : idPoliza));
    if (!p) throw new Error('No encuentro esa póliza.');
    if (!Number(p.reporte_mensual)) throw new Error('Esta póliza no lleva reporte mensual.');
    return p;
  }
  function _rmSiguienteFolio() {
    const mx = db.prepare("SELECT MAX(CAST(SUBSTR(id,5) AS INTEGER)) m FROM reportes_mensuales").get().m || 0;
    return 'RPM-' + String(mx + 1).padStart(4, '0');
  }
  /* Ordena las filas del reporte final: primero sin sección (TI por id, luego técnico por fecha),
     después cada sección distinta (en el orden en que aparece) con el mismo orden TI-luego-técnico. */
  function _rmArmaFilas(items, tis) {
    const secciones = [], vistos = new Set();
    const marcaSeccion = s => { s = String(s || '').trim(); if (s && !vistos.has(s)) { vistos.add(s); secciones.push(s); } };
    tis.forEach(x => marcaSeccion(x.seccion));
    items.forEach(x => marcaSeccion(x.seccion));
    const filas = [];
    const grupo = s => {
      tis.filter(x => String(x.seccion || '').trim() === s).forEach(x => filas.push({ tipo: 'dato', fecha: fmtDiaMes(x.fecha), folio: null, texto: x.descripcion, estatus: x.estatus }));
      items.filter(x => String(x.seccion || '').trim() === s).sort((a, b) => (a.fecha || '') < (b.fecha || '') ? -1 : 1)
        .forEach(x => filas.push({ tipo: 'dato', fecha: fmtDiaMes(x.fecha), folio: x.folio, texto: x.texto, estatus: x.estatus }));
    };
    grupo('');
    secciones.forEach(s => { if (s) { filas.push({ tipo: 'seccion', texto: s }); grupo(s); } });
    return filas;
  }
  function fmtDiaMes(iso) { iso = String(iso || ''); return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : ''; }
  /* Reportes de técnico candidatos de una póliza+mes (cubiertos por póliza, aún vigentes). */
  function _rmCandidatos(idPoliza, mes) {
    return db.prepare("SELECT folio, fecha, descripcion FROM reportes WHERE id_poliza=? AND COALESCE(cubierto_poliza,0)=1 AND COALESCE(eliminado,0)=0 AND substr(fecha,1,7)=? ORDER BY fecha, folio").all(idPoliza, mes);
  }
  api.polizaReporteMensualDetalle = (token, idPoliza, mes) => {
    ctx._pzExigirVer(token);
    const p = _rmPoliza(idPoliza);
    let m = String(mes || '');
    if (!/^\d{4}-\d{2}$/.test(m)) m = _rmMesAnteriorCompleto();
    const fila = db.prepare('SELECT * FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(p.id, m);
    const cand = _rmCandidatos(p.id, m);
    const overrides = fila ? db.prepare('SELECT * FROM reportes_mensuales_items WHERE id_reporte_mensual=?').all(fila.id) : [];
    const porFolio = {}; overrides.forEach(x => { porFolio[x.folio] = x; });
    const items = cand.map(r => {
      const o = porFolio[r.folio];
      return { folio: r.folio, fecha: r.fecha, incluir: o ? !!o.incluir : true, seccion: o ? (o.seccion || '') : '', texto: o && o.texto != null ? o.texto : r.descripcion, estatus: o ? o.estatus : 'COMPLETADO' };
    });
    const ti = fila ? db.prepare('SELECT * FROM reportes_mensuales_ti WHERE id_reporte_mensual=? ORDER BY id').all(fila.id) : [];
    const cli = db.prepare('SELECT logo_url FROM clientes WHERE id=?').get(p.id_cliente);
    return {
      idPoliza: p.id, cliente: p.cliente, area: p.area || '', mes: m, mesTexto: _rmMesTexto(m),
      estatus: _rmEstatusMes(m, fila), items, ti, resumen: fila ? (fila.resumen || '') : '',
      elaboradoPor: fila ? fila.elaborado_por : '', fechaGenerado: fila ? fila.fecha_generado : '',
      enviado: !!(fila && fila.enviado), enviadoPor: fila ? fila.enviado_por : '', enviadoFecha: fila ? fila.enviado_fecha : '',
      urlPdf: fila ? fila.url_pdf : '', urlXlsx: fila ? fila.url_xlsx : '', logoUrl: (cli && cli.logo_url) || ''
    };
  };
  function _rmGuardaBorrador(u, p, mes, payload) {
    payload = payload || {};
    let fila = db.prepare('SELECT * FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(p.id, mes);
    if (!fila) {
      const id = _rmSiguienteFolio();
      db.prepare('INSERT INTO reportes_mensuales(id,id_poliza,mes,fecha_alta) VALUES(?,?,?,?)').run(id, p.id, mes, _hoyMx());
      fila = db.prepare('SELECT * FROM reportes_mensuales WHERE id=?').get(id);
    }
    db.prepare('UPDATE reportes_mensuales SET resumen=? WHERE id=?').run(String(payload.resumen || '').trim().toUpperCase() || null, fila.id);
    const validos = new Set(_rmCandidatos(p.id, mes).map(x => x.folio));
    db.transaction(() => {
      db.prepare('DELETE FROM reportes_mensuales_items WHERE id_reporte_mensual=?').run(fila.id);
      db.prepare('DELETE FROM reportes_mensuales_ti WHERE id_reporte_mensual=?').run(fila.id);
      (Array.isArray(payload.items) ? payload.items : []).forEach(x => {
        if (!x || !validos.has(x.folio)) return;
        db.prepare('INSERT INTO reportes_mensuales_items(id_reporte_mensual,folio,incluir,seccion,texto,estatus) VALUES(?,?,?,?,?,?)')
          .run(fila.id, x.folio, x.incluir === false ? 0 : 1, String(x.seccion || '').trim().toUpperCase(), x.texto == null ? null : String(x.texto).toUpperCase(), String(x.estatus || 'COMPLETADO').toUpperCase());
      });
      (Array.isArray(payload.ti) ? payload.ti : []).forEach(x => {
        if (!x || !String(x.descripcion || '').trim()) return;
        db.prepare('INSERT INTO reportes_mensuales_ti(id_reporte_mensual,fecha,seccion,descripcion,estatus) VALUES(?,?,?,?,?)')
          .run(fila.id, String(x.fecha || '').trim(), String(x.seccion || '').trim().toUpperCase(), String(x.descripcion).trim().toUpperCase(), String(x.estatus || 'COMPLETADO').toUpperCase());
      });
    })();
    return db.prepare('SELECT * FROM reportes_mensuales WHERE id=?').get(fila.id);
  }
  api.polizaReporteMensualGuardar = (token, idPoliza, mes, payload) => {
    const u = ctx._pzExigirVer(token);
    const p = _rmPoliza(idPoliza);
    if (!/^\d{4}-\d{2}$/.test(String(mes))) throw new Error('Mes no válido.');
    _rmGuardaBorrador(u, p, mes, payload);
    return { ok: true };
  };
  api.polizaReporteMensualGenerar = (token, idPoliza, mes, payload) => _enColaDocs(async () => {   /* fase2-async-v1 */
    const u = ctx._pzExigirVer(token);
    const p = _rmPoliza(idPoliza);
    if (!/^\d{4}-\d{2}$/.test(String(mes))) throw new Error('Mes no válido.');
    const fila = _rmGuardaBorrador(u, p, mes, payload);
    const cli = db.prepare('SELECT id, nombre, logo_url FROM clientes WHERE id=?').get(p.id_cliente);
    if (!cli || !cli.logo_url) return { faltaLogo: true, idCliente: p.id_cliente };
    const cand = _rmCandidatos(p.id, mes);
    const overrides = db.prepare('SELECT * FROM reportes_mensuales_items WHERE id_reporte_mensual=? AND incluir=1').all(fila.id);
    const porFolio = {}; cand.forEach(r => { porFolio[r.folio] = r; });
    const items = overrides.filter(o => porFolio[o.folio]).map(o => ({ folio: o.folio, fecha: porFolio[o.folio].fecha, seccion: o.seccion, texto: o.texto != null ? o.texto : porFolio[o.folio].descripcion, estatus: o.estatus }));
    const ti = db.prepare('SELECT * FROM reportes_mensuales_ti WHERE id_reporte_mensual=?').all(fila.id);
    const filas = _rmArmaFilas(items, ti);
    const plantilla = path.join(RAIZ, 'plantilla-reporte-mensual.xlsx');
    if (!fs.existsSync(plantilla)) throw new Error('Falta plantilla-reporte-mensual.xlsx en /root/orange-local/');
    const datos = { plantilla, mes: _rmMesTexto(mes), area: p.area || '', logoCliente: _ruta('logos-clientes', path.basename(cli.logo_url)), resumen: fila.resumen || '', elaboradoPor: u.nombre || '', filas };
    const base = fila.id, kTmp = storage.clave('reportes-mensuales', '.' + base + '.json'), tmp = storage.rutaLocal(kTmp), xlsx = _ruta('reportes-mensuales', base + '.xlsx'), kPdf = storage.clave('reportes-mensuales', base + '.pdf');   /* fase2-storage-v1 */
    await storage.guardarArchivo(kTmp, JSON.stringify(datos), { encoding: 'utf8' });
    try {
      await execFileP('python3', [path.join(RAIZ, 'generar-reporte-mensual.py'), tmp, xlsx], { encoding: 'utf8', timeout: 60000 });
    } catch (e) {
      throw new Error('No se pudo generar el Excel: ' + String(e.stderr || e.message).slice(0, 400));
    } finally { await storage.eliminarArchivo(kTmp); }
    const lo = fmt => ['-env:UserInstallation=file://' + path.join(DIR_RM, '.lo'), '--headless', '--convert-to', fmt, '--outdir', DIR_RM, xlsx];
    try {
      await storage.eliminarArchivo(kPdf);
      try {
        await execFileP('soffice', lo('pdf:calc_pdf_Export:{"UseLosslessCompression":{"type":"boolean","value":"true"},"ReduceImageResolution":{"type":"boolean","value":"false"}}'), { encoding: 'utf8', timeout: 120000 });
        if (!(await storage.existeArchivo(kPdf))) throw new Error('sin PDF');
      } catch (e1) {
        await execFileP('soffice', lo('pdf'), { encoding: 'utf8', timeout: 120000 });
      }
    } catch (e) {
      throw new Error('No se pudo generar el PDF (¿está instalado LibreOffice?): ' + String(e.stderr || e.message).slice(0, 300));
    }
    const urlPdf = '/descargar/reporte-mensual/' + base + '.pdf', urlXlsx = '/descargar/reporte-mensual/' + base + '.xlsx';
    db.prepare('UPDATE reportes_mensuales SET elaborado_por=?, fecha_generado=?, url_pdf=?, url_xlsx=? WHERE id=?').run(u.nombre || '', _hoyMx(), urlPdf, urlXlsx, fila.id);
    return { ok: true, urlPdf, urlXlsx };
  });
  api.polizaReporteMensualMarcarEnviado = (token, idPoliza, mes) => {
    const u = ctx._pzExigirVer(token);
    const p = _rmPoliza(idPoliza);
    const fila = db.prepare('SELECT * FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(p.id, String(mes));
    if (!fila || !fila.fecha_generado) throw new Error('Primero genera el PDF de este mes.');
    db.prepare('UPDATE reportes_mensuales SET enviado=1, enviado_por=?, enviado_fecha=? WHERE id=?').run(u.nombre || '', _hoyMx(), fila.id);
    return { ok: true };
  };
  api.clienteLogoGuardar = (token, idCliente, dataUrl) => {
    ctx._pzExigirVer(token);
    const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new Error('El logotipo debe ser una imagen PNG o JPG.');
    const cli = db.prepare('SELECT id FROM clientes WHERE id=?').get(idCliente);
    if (!cli) throw new Error('No encuentro ese cliente.');
    const ext = m[1] === 'png' ? 'png' : 'jpg';
    const archivo = String(idCliente).replace(/[^A-Za-z0-9-]/g, '') + '.' + ext;
    storage.guardarArchivoSync(storage.clave('logos-clientes', archivo), Buffer.from(m[2], 'base64'));   /* fase2-storage-v1 */
    const logoUrl = '/logos-clientes/' + archivo;
    db.prepare('UPDATE clientes SET logo_url=? WHERE id=?').run(logoUrl, cli.id);
    return { ok: true, logoUrl };
  };
  app.get('/descargar/reporte-mensual/:archivo', (req, res) => {
    const kf = _kDescarga('reportes-mensuales', req.params.archivo);   /* fase2-storage-v1 */
    if (!kf || !/\.(xlsx|pdf)$/.test(kf) || !storage.existeArchivoSync(kf)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
    const f = storage.rutaLocal(kf);
    res.download(f, 'REPORTE MENSUAL - ' + path.basename(f));
  });
  /* Detalle de póliza: área, si lleva reporte mensual y los últimos meses con su estatus derivado. */
  const _rmBaseDetalle = api.polizaDetalle;
  api.polizaDetalle = (token, id) => {
    const r = _rmBaseDetalle(token, id);
    try {
      const row = db.prepare('SELECT area, reporte_mensual FROM polizas WHERE id=?').get(id);
      r.area = (row && row.area) || '';
      r.reporteMensual = !!(row && Number(row.reporte_mensual));
      if (r.reporteMensual) {
        const mesAnterior = _rmMesAnteriorCompleto(), mesActual = _hoyMx().slice(0, 7);
        r.reporteMensualRecientes = [mesAnterior, mesActual].map(mes => {
          const fila = db.prepare('SELECT * FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(id, mes);
          const nTec = _rmCandidatos(id, mes).length, nTi = fila ? db.prepare('SELECT COUNT(*) n FROM reportes_mensuales_ti WHERE id_reporte_mensual=?').get(fila.id).n : 0;
          const estatus = _rmEstatusMes(mes, fila);
          const detalle = estatus === 'En curso'
            ? nTec + ' reporte(s) de técnico · ' + nTi + ' actividad(es) de TI hasta hoy'
            : (estatus === 'Toca enviar' ? 'Enviar a más tardar el ' + (_rmMesSiguiente(mes) + '-07').slice(8, 10) + '/' + (_rmMesSiguiente(mes) + '-07').slice(5, 7) + ' · ' : '')
              + nTec + ' reporte(s) de técnico · ' + nTi + ' actividad(es) de TI';
          return { mes, estatus, detalle };
        }).reverse();
      }
    } catch (e) { console.error('[polizas-e2b]', e.message); }
    return r;
  };
  /* Tablero de Pólizas: aviso de reporte mensual pendiente, por póliza. */
  const _rmBaseListar = api.polizaListar;
  api.polizaListar = (token) => {
    const r = _rmBaseListar(token);
    try {
      const mesAnterior = _rmMesAnteriorCompleto();
      (r.polizas || []).forEach(p => {
        const row = db.prepare('SELECT reporte_mensual FROM polizas WHERE id=?').get(p.id);
        if (!row || !Number(row.reporte_mensual)) return;
        const fila = db.prepare('SELECT fecha_generado FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(p.id, mesAnterior);
        if (fila && fila.fecha_generado) return;
        const est = _rmEstatusMes(mesAnterior, fila);
        if (est === 'Toca enviar' || est === 'Atrasado') p.reporteMensualPendiente = { mes: mesAnterior, mesTexto: _rmMesTexto(mesAnterior), estatus: est, limite: _rmMesSiguiente(mesAnterior) + '-07' };
      });
    } catch (e) { console.error('[polizas-e2b]', e.message); }
    return r;
  };
  /* Aviso por Slack: una vez cuando toca enviar, una vez si se atrasa (igual que el de "toca facturar"). */
  function _avRevisaReportesMensuales() {
    try {
      const hoy = _hoyMx(), mes = _rmMesAnteriorCompleto();
      const mesEnvio = _rmMesSiguiente(mes), primerHabil = _rmPrimerHabilDeMes(mesEnvio).toISOString().slice(0, 10), limite = mesEnvio + '-07';
      db.prepare("SELECT * FROM polizas WHERE estatus='Activa' AND COALESCE(reporte_mensual,0)=1").all().forEach(p => {
        const fila = db.prepare('SELECT fecha_generado FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(p.id, mes);
        if (fila && fila.fecha_generado) return;
        if (hoy >= primerHabil) avisar('reporte_mensual', 'Toca enviar el reporte mensual de ' + p.cliente + ' (' + _rmMesTexto(mes) + ').', 'rm:' + p.id + ':' + mes + ':toca', { unaVez: true });
        if (hoy > limite) avisar('reporte_mensual', 'Reporte mensual atrasado de ' + p.cliente + ' (' + _rmMesTexto(mes) + ', debía enviarse el ' + limite.slice(8, 10) + '/' + limite.slice(5, 7) + ').', 'rm:' + p.id + ':' + mes + ':atr', { unaVez: true });
      });
    } catch (e) { console.error('[avisos] reportes mensuales:', e.message); }
  }
  /* /polizas-e2b-v1 */

  setInterval(_avRevisaReportesMensuales, 30 * 60 * 1000).unref(); setTimeout(_avRevisaReportesMensuales, 20000).unref();
};
