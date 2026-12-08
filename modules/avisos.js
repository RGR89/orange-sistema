/* modules/avisos.js — avisos por Slack (avisos-v2) y sus ganchos sobre otras funciones
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const path = require('path');
const storage = require('../lib/storage');
const { db } = require('../db');
const { _ruta } = require('../lib/archivos');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api, _pzPub } = ctx;
  Object.assign(ctx, { avisar, _avAdmin });   /* funciones (declaradas abajo) */

  /* ═══════════ avisos-v2: AVISOS POR SLACK ═══════════
     Cada grupo de avisos = un canal de Slack + los tipos de aviso que recibe. Los envíos van en segundo plano:
     nunca frenan la operación que los origina. */
  db.exec(`CREATE TABLE IF NOT EXISTS aviso_config(clave TEXT PRIMARY KEY, valor TEXT);
CREATE TABLE IF NOT EXISTS aviso_grupos(id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT, activo INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS aviso_personas(id INTEGER PRIMARY KEY AUTOINCREMENT, id_grupo INTEGER, nombre TEXT, telefono TEXT);
CREATE TABLE IF NOT EXISTS aviso_grupo_tipos(id_grupo INTEGER, tipo TEXT, PRIMARY KEY(id_grupo, tipo));
CREATE TABLE IF NOT EXISTS aviso_eventos(id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT, tipo TEXT, ref TEXT, texto TEXT, id_grupo INTEGER, grupo TEXT, estado TEXT, ok INTEGER DEFAULT 0, fallos INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS aviso_destinos(id INTEGER PRIMARY KEY AUTOINCREMENT, id_evento INTEGER, nombre TEXT, telefono TEXT, estado TEXT DEFAULT 'Pendiente', error TEXT, wamid TEXT);`);
  try { db.exec('ALTER TABLE aviso_grupos ADD COLUMN canal TEXT'); } catch (e) { /* ya existe */ }
  const AV_TIPOS = [
    { k: 'cot_enviada', n: 'Cotización enviada' }, { k: 'cot_autorizada', n: 'Cotización autorizada (facturar anticipo)' },
    { k: 'orden_entrada', n: 'Orden de entrada registrada' }, { k: 'orden_salida', n: 'Orden de salida registrada' },
    { k: 'reporte', n: 'Reporte generado' }, { k: 'servicio', n: 'Servicio agendado' }, { k: 'cierre', n: 'Proyecto listo para cerrar' },
    { k: 'solicitud', n: 'Solicitud de eliminar reporte o cotización' }, { k: 'poliza', n: 'Póliza: toca facturar / pago vencido' }, { k: 'pago', n: 'Pago registrado en Cobranza' },
    { k: 'reporte_mensual', n: 'Reporte mensual de póliza' }];
  const _avHora = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 16);
  function _avCfg() { const o = {}; db.prepare('SELECT clave, valor FROM aviso_config').all().forEach(r => { o[r.clave] = r.valor; }); return o; }
  function _avListo(c) { return !!c.token; }
  function _avTel(t) {
    let d = String(t || '').replace(/\D/g, '');
    if (d.length === 13 && d.startsWith('521')) d = '52' + d.slice(3);
    if (d.length === 10) d = '52' + d;
    return d.length >= 11 && d.length <= 15 ? d : '';
  }
  function _avCanal(t) { t = String(t || '').trim(); if (/^[CGD][A-Z0-9]{8,}$/.test(t)) return t; return t.replace(/^#/, '').toLowerCase().replace(/\s+/g, '-'); }
  const _avEsc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const _AV_ICO = { cot_enviada: ':outbox_tray:', cot_autorizada: ':white_check_mark:', orden_entrada: ':package:', orden_salida: ':truck:', reporte: ':memo:', servicio: ':calendar:', cierre: ':checkered_flag:', solicitud: ':raising_hand:', poliza: ':shield:', pago: ':moneybag:', reporte_mensual: ':memo:', prueba: ':bell:' };
  const _avPesos = n => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(n) || 0);
  const _avLimpia = t => String(t == null ? '' : t).replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 600);
  /* Registra un aviso para cada grupo activo que lo recibe. opts.unaVez: nunca repetir el mismo aviso (misma clave). */
  function avisar(tipo, texto, ref, opts) {
    try {
      texto = _avLimpia(texto); ref = String(ref || '');
      if (ref) {
        const q = (opts && opts.unaVez) ? db.prepare('SELECT 1 FROM aviso_eventos WHERE tipo=? AND ref=?').get(tipo, ref)
          : db.prepare("SELECT 1 FROM aviso_eventos WHERE tipo=? AND ref=? AND texto=? AND fecha>=?").get(tipo, ref, texto, new Date(Date.now() - 120000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 16));
        if (q) return;
      }
      const cfg = _avCfg(), listo = _avListo(cfg);
      const grupos = db.prepare(`SELECT g.* FROM aviso_grupos g JOIN aviso_grupo_tipos t ON t.id_grupo=g.id WHERE g.activo=1 AND t.tipo=?`).all(tipo);
      grupos.forEach(g => {
        if (!g.canal) return;
        const idE = db.prepare('INSERT INTO aviso_eventos(fecha,tipo,ref,texto,id_grupo,grupo,estado,archivo,creado_ms) VALUES(?,?,?,?,?,?,?,?,?)').run(_avHora(), tipo, ref, texto, g.id, g.nombre, listo ? 'Pendiente' : 'Sin configurar', _avArchivo(tipo, ref), Date.now()).lastInsertRowid;   /* avisos-adjunto-v1 */
        db.prepare('INSERT INTO aviso_destinos(id_evento,nombre,telefono,estado) VALUES(?,?,?,?)').run(idE, '#' + g.canal, g.canal, listo ? 'Pendiente' : 'Sin enviar');
      });
      if (grupos.length) setImmediate(_avProcesa);
    } catch (e) { console.error('[avisos] no pude registrar el aviso:', e.message); }
  }
  function _avHttp(base, ruta, token, cuerpo) {
    return new Promise((ok, mal) => {
      const u = new URL(base.replace(/\/+$/, '') + '/' + ruta), lib = u.protocol === 'http:' ? require('http') : require('https');
      const data = JSON.stringify(cuerpo);
      const rq = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(data), Authorization: 'Bearer ' + token }, timeout: 20000 }, rs => {
        let b = ''; rs.on('data', d => { b += d; });
        rs.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch (e) { /* respuesta no JSON */ } ok({ status: rs.statusCode, json: j }); });
      });
      rq.on('timeout', () => rq.destroy(new Error('Meta no respondió a tiempo.')));
      rq.on('error', mal); rq.write(data); rq.end();
    });
  }
  const _AV_ERR = { channel_not_found: 'No encuentro ese canal en Slack. Revisa el nombre; si es privado, invita al bot con /invite.', not_in_channel: 'El bot no está en ese canal: invítalo con /invite @NombreDelBot.',
    is_archived: 'Ese canal está archivado.', invalid_auth: 'El token de Slack no es válido.', not_authed: 'Falta el token de Slack.', token_revoked: 'El token de Slack fue revocado: genera uno nuevo.',
    account_inactive: 'La cuenta del token está desactivada.', missing_scope: 'Al bot le falta el permiso chat:write (y chat:write.public para canales públicos).', ratelimited: 'Slack pidió esperar un momento: usa Reintentar.', restricted_action: 'Slack no permite al bot escribir en ese canal.' };
  /* avisos-adjunto-v1 (01/12/2026): el aviso lleva pegado su PDF cuando lo hay (un solo mensaje con texto + archivo):
       cotización enviada / autorizada → cotizaciones/COT-xxxxx.pdf · orden de entrada/salida → pdfs/OE|OS-xxxx.pdf
       reporte generado → pdfs/REP-xxxx.pdf
     Espera a que el PDF esté listo (hasta 2 min; la cotización espera uno nuevo hasta 90 s). Si no hay PDF o Slack
     no deja subirlo (falta el permiso files:write), manda el texto solo, como antes. */
  try { db.exec('ALTER TABLE aviso_eventos ADD COLUMN archivo TEXT'); } catch (e) { /* ya existe */ }
  try { db.exec('ALTER TABLE aviso_eventos ADD COLUMN creado_ms INTEGER'); } catch (e) { /* ya existe */ }
  function _avArchivo(tipo, ref) {
    let m;
    if ((tipo === 'cot_enviada' || tipo === 'cot_autorizada') && (m = String(ref).match(/^cot:([^:]+):/))) return _ruta('cotizaciones', path.basename(m[1]) + '.pdf');
    if ((tipo === 'orden_entrada' || tipo === 'orden_salida') && (m = String(ref).match(/^ord:(.+)$/))) return _ruta('pdfs', path.basename(m[1]) + '.pdf');
    if (tipo === 'reporte' && (m = String(ref).match(/^rep:(.+)$/))) return _ruta('pdfs', path.basename(m[1]) + '.pdf');
    return '';
  }
  /* ¿El PDF ya se puede mandar? 'si' | 'espera' | 'no' (sin archivo) */
  function _avListoArchivo(e) {
    if (!e.archivo) return 'no';
    const edad = Date.now() - (Number(e.creado_ms) || 0);
    const st = storage.infoSync(storage.claveDeRuta(e.archivo));   /* fase2-storage-v1: null si no existe */
    const esCot = /^cot_/.test(e.tipo);
    if (st && Date.now() - st.modificadoMs >= 3000) {
      if (!esCot || st.modificadoMs >= (Number(e.creado_ms) || 0) - 60000 || edad > 90000) return 'si';
    }
    return edad > 120000 ? (st ? 'si' : 'no') : 'espera';
  }
  function _avForm(base, ruta, token, campos) {
    return new Promise((ok, mal) => {
      const u = new URL(base.replace(/\/+$/, '') + '/' + ruta), lib = u.protocol === 'http:' ? require('http') : require('https');
      const data = new URLSearchParams(campos).toString();
      const rq = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8', 'Content-Length': Buffer.byteLength(data), Authorization: 'Bearer ' + token }, timeout: 30000 }, rs => {
        let b = ''; rs.on('data', d => { b += d; });
        rs.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch (e) { /* no JSON */ } ok({ status: rs.statusCode, json: j }); });
      });
      rq.on('timeout', () => rq.destroy(new Error('Slack no respondió a tiempo.')));
      rq.on('error', mal); rq.write(data); rq.end();
    });
  }
  function _avSubeBytes(url, buf) {
    return new Promise((ok, mal) => {
      const u = new URL(url), lib = u.protocol === 'http:' ? require('http') : require('https');
      const rq = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length }, timeout: 60000 }, rs => {
        rs.resume(); rs.on('end', () => ok(rs.statusCode));
      });
      rq.on('timeout', () => rq.destroy(new Error('Slack no respondió a tiempo al subir el archivo.')));
      rq.on('error', mal); rq.write(buf); rq.end();
    });
  }
  function _avIdCanal(canal) {
    if (/^[CGD][A-Z0-9]{8,}$/.test(canal)) return canal;
    try { const r = db.prepare('SELECT valor FROM aviso_config WHERE clave=?').get('slack_id:' + canal); return r ? r.valor : ''; } catch (e) { return ''; }
  }
  function _avGuardaIdCanal(canal, id) {
    if (!canal || !id || canal === id) return;
    try { db.prepare('INSERT OR REPLACE INTO aviso_config(clave, valor) VALUES(?,?)').run('slack_id:' + canal, id); } catch (e) { /* no importa */ }
  }
  /* Sube el archivo a Slack. Con hilo (ts) va como respuesta del mensaje; sin hilo, el texto va como comentario del archivo. */
  async function _avSubeArchivo(cfg, idCanal, archivo, comentario, ts) {
    const base = cfg.api_base || 'https://slack.com/api';
    const kArch = storage.claveDeRuta(archivo);   /* fase2-storage-v1 */
    if (!kArch) throw new Error('El archivo no está en el almacenamiento del sistema: ' + path.basename(String(archivo || '')));
    const buf = await storage.leerArchivo(kArch), nombre = path.basename(archivo);
    const r1 = await _avForm(base, 'files.getUploadURLExternal', cfg.token, { filename: nombre, length: String(buf.length) });
    if (!(r1.json && r1.json.ok)) throw new Error((r1.json && r1.json.error) || ('http_' + r1.status));
    const st = await _avSubeBytes(r1.json.upload_url, buf);
    if (st !== 200) throw new Error('subida http_' + st);
    const campos = { files: JSON.stringify([{ id: r1.json.file_id, title: nombre }]), channel_id: idCanal };
    if (comentario) campos.initial_comment = comentario;
    if (ts) campos.thread_ts = ts;
    const r3 = await _avForm(base, 'files.completeUploadExternal', cfg.token, campos);
    if (!(r3.json && r3.json.ok)) throw new Error((r3.json && r3.json.error) || ('http_' + r3.status));
    return true;
  }
  async function _avManda(cfg, canal, texto, tipo, archivo) {
    const t = (AV_TIPOS.filter(x => x.k === tipo)[0] || { n: 'Prueba de avisos' }).n;
    const msg = (_AV_ICO[tipo] || ':bell:') + ' *' + _avEsc(t) + '*\n' + _avEsc(texto);
    let nota = '';
    /* 1) Canal ya conocido + archivo listo → un solo mensaje con el PDF pegado */
    const idCanal = _avIdCanal(canal);
    if (archivo && idCanal) {
      try { await _avSubeArchivo(cfg, idCanal, archivo, msg, ''); return { ok: true, wamid: '', nota: '' }; }
      catch (e) { nota = 'Sin adjunto: ' + (String(e.message) === 'missing_scope' ? 'a la app de Slack le falta el permiso files:write.' : String(e.message).slice(0, 120)); }
    }
    /* 2) Texto (como antes) */
    const r = await _avHttp(cfg.api_base || 'https://slack.com/api', 'chat.postMessage', cfg.token, { channel: canal, text: msg, unfurl_links: false });
    if (r.json && r.json.ok) {
      _avGuardaIdCanal(canal, r.json.channel);
      /* primera vez en ese canal: el PDF va como respuesta del mensaje */
      if (archivo && !nota && r.json.channel) {
        try { await _avSubeArchivo(cfg, r.json.channel, archivo, '', r.json.ts); }
        catch (e) { nota = 'Sin adjunto: ' + (String(e.message) === 'missing_scope' ? 'a la app de Slack le falta el permiso files:write.' : String(e.message).slice(0, 120)); }
      }
      return { ok: true, wamid: r.json.ts || '', nota };
    }
    const code = (r.json && r.json.error) || ('http_' + r.status);
    return { ok: false, error: (_AV_ERR[code] || ('Slack respondió: ' + code)).slice(0, 300) };
  }
  let _avOcupado = false;
  async function _avProcesa() {
    if (_avOcupado) return; _avOcupado = true;
    let esperan = 0, hechos = 0;
    try {
      const cfg = _avCfg(); if (!_avListo(cfg)) return;
      const evs = db.prepare("SELECT * FROM aviso_eventos WHERE estado='Pendiente' ORDER BY id LIMIT 20").all();
      for (const e of evs) {
        const lis = _avListoArchivo(e);
        if (lis === 'espera') { esperan++; continue; }
        const archivo = lis === 'si' ? e.archivo : '';
        const dest = db.prepare("SELECT * FROM aviso_destinos WHERE id_evento=? AND estado='Pendiente'").all(e.id);
        for (const d of dest) {
          try {
            const r = await _avManda(cfg, d.telefono, e.texto, e.tipo, archivo);
            db.prepare('UPDATE aviso_destinos SET estado=?, error=?, wamid=? WHERE id=?').run(r.ok ? 'Enviado' : 'Falló', r.ok ? (r.nota || '') : r.error, r.wamid || '', d.id);
            if (r.nota) console.error('[avisos]', e.ref, r.nota);
          } catch (er) { db.prepare("UPDATE aviso_destinos SET estado='Falló', error=? WHERE id=?").run(String(er.message || er).slice(0, 300), d.id); }
        }
        const c = db.prepare("SELECT SUM(estado='Enviado') ok, SUM(estado='Falló') mal FROM aviso_destinos WHERE id_evento=?").get(e.id);
        db.prepare('UPDATE aviso_eventos SET estado=?, ok=?, fallos=? WHERE id=?').run(c.mal ? (c.ok ? 'Parcial' : 'Falló') : 'Enviado', c.ok || 0, c.mal || 0, e.id);
        hechos++;
      }
    } catch (e) { console.error('[avisos] envío:', e.message); }
    finally {
      _avOcupado = false;
      try {
        if (_avListo(_avCfg())) {
          const pend = db.prepare("SELECT COUNT(*) n FROM aviso_eventos WHERE estado='Pendiente'").get().n;
          if (pend > esperan && hechos) setTimeout(_avProcesa, 300);       /* quedan listos por mandar */
          else if (esperan) setTimeout(_avProcesa, 5000);                   /* esperan su PDF */
        }
      } catch (e) { /* sin pendientes */ }
    }
  }
  setInterval(_avProcesa, 15000).unref();
  /* /avisos-adjunto-v1 */


  /* ── Hooks: cada operación avisa DESPUÉS de hacerse bien; si el aviso falla, la operación no se entera ── */
  function _avUser(token) { try { return exigir(token).nombre || ''; } catch (e) { return ''; } }
  function _avCotCambio(id, antes) {
    const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(id); if (!c || c.estatus === antes) return;
    const quien = c.cliente || 'el cliente', cot = c.id + (c.titulo ? ' (' + c.titulo + ')' : '');
    if (c.estatus === 'Enviada') avisar('cot_enviada', 'Cotización ' + cot + ' enviada a ' + quien + ' por ' + _avPesos(c.total) + ' con IVA.', 'cot:' + c.id + ':env');
    if (c.estatus === 'Autorizada') avisar('cot_autorizada', 'Cotización ' + cot + ' de ' + quien + ' AUTORIZADA por ' + _avPesos(c.total) + ' con IVA. Toca facturar el anticipo al cliente.', 'cot:' + c.id + ':aut');
  }
  const _avEstCot = id => (db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id) || {}).estatus;
  const _avBaseCamb = api.cambiarEstatusCotizacion;
  api.cambiarEstatusCotizacion = (...a) => { const antes = _avEstCot(a[1]); const r = _avBaseCamb(...a); try { _avCotCambio(a[1], antes); } catch (e) { console.error('[avisos]', e.message); } return r; };
  const _avBaseGuarda = api.guardarCotizacion;
  api.guardarCotizacion = (...a) => {
    const d = a[1] || {}, antes = d.id ? _avEstCot(d.id) : undefined, r = _avBaseGuarda(...a);
    try { const id = d.id || (r && (r.id || (r.cotizacion && r.cotizacion.id))); if (id) _avCotCambio(id, antes); } catch (e) { console.error('[avisos]', e.message); }
    return r;
  };
  ['Entrada:entradas:orden_entrada', 'Salida:salidas:orden_salida'].forEach(s => {
    const [n, tabla, tipo] = s.split(':'), f = 'registrarOrden' + n, base = api[f];
    api[f] = (...a) => {
      const r = base(...a);
      try {
        const nom = _avUser(a[0]), nl = r.renglones || ((a[1] || {}).lineas || []).length;
        avisar(tipo, 'Orden de ' + n.toLowerCase() + ' ' + r.idOrden + ' registrada: ' + nl + ' renglón(es)' + (nom ? ' por ' + nom : '') + '.', 'ord:' + r.idOrden);
      } catch (e) { console.error('[avisos]', e.message); }
      return r;
    };
  });
  const _avBaseRep = api.crearReporte;
  api.crearReporte = (...a) => {
    const r = _avBaseRep(...a);
    try {
      const rep = db.prepare('SELECT r.*, c.nombre cliente, p.nombre tecnico FROM reportes r LEFT JOIN clientes c ON c.id=r.id_cliente LEFT JOIN personal p ON p.id=r.id_tecnico WHERE r.folio=?').get(r.folio) || {};
      avisar('reporte', 'Reporte ' + r.folio + ' generado' + (rep.cliente ? ' · ' + rep.cliente : '') + (rep.tecnico ? ' · técnico ' + rep.tecnico : '') + (rep.tipo_trabajo ? ' · ' + rep.tipo_trabajo : '') + '.', 'rep:' + r.folio);
    } catch (e) { console.error('[avisos]', e.message); }
    return r;
  };
  const _avBaseEv = api.crearEvento;
  api.crearEvento = (...a) => {
    const r = _avBaseEv(...a);
    try {
      const d = a[1] || {}, cli = d.idCliente ? (db.prepare('SELECT nombre FROM clientes WHERE id=?').get(d.idCliente) || {}).nombre : '';
      if (String(d.tipo || 'Servicio').toLowerCase().indexOf('servicio') >= 0)
        avisar('servicio', 'Servicio agendado: ' + d.titulo + (cli ? ' · ' + cli : '') + ' · ' + String(d.fechaInicio).replace('T', ' ').slice(0, 16) + '.', 'ev:' + r.id);
    } catch (e) { console.error('[avisos]', e.message); }
    return r;
  };
  const _avBaseElRep = api.eliminarReporte;
  api.eliminarReporte = (...a) => {
    const r = _avBaseElRep(...a);
    try { if (r && r.solicitada && !r.yaExistia) avisar('solicitud', _avUser(a[0]) + ' pide eliminar el reporte ' + r.folio + '. Motivo: ' + String(a[2] || '') + '. Falta autorizarlo.', 'sol:rep:' + r.idSolicitud); } catch (e) { console.error('[avisos]', e.message); }
    return r;
  };
  const _avBaseElCot = api.eliminarCotizacion;
  api.eliminarCotizacion = (...a) => {
    const r = _avBaseElCot(...a);
    try { if (r && r.solicitada && !r.yaExistia) avisar('solicitud', _avUser(a[0]) + ' pide eliminar la cotización ' + r.id + '. Motivo: ' + String(a[2] || '') + '. Falta autorizarlo.', 'sol:cot:' + r.idSolicitud); } catch (e) { console.error('[avisos]', e.message); }
    return r;
  };
  function _avPago(r, idCuenta, monto) {
    const c = db.prepare('SELECT cliente, moneda FROM cobranza WHERE id=?').get(idCuenta) || {};
    const m = c.moneda === 'USD' ? 'US$' + (Number(monto) || 0).toFixed(2) : _avPesos(monto);
    avisar('pago', 'Pago de ' + m + ' registrado en la cuenta ' + idCuenta + (c.cliente ? ' de ' + c.cliente : '') + '.', 'pago:' + idCuenta + ':' + Date.now());
  }
  const _avBasePago = api.cobranzaRegistrarPago;
  api.cobranzaRegistrarPago = (...a) => { const r = _avBasePago(...a); try { _avPago(r, a[1], (a[2] || {}).monto || (a[2] || {}).montoMxn); } catch (e) { console.error('[avisos]', e.message); } return r; };
  const _avBasePagoRep = api.cobranzaRegistrarPagoRepartido;
  api.cobranzaRegistrarPagoRepartido = (...a) => {
    const r = _avBasePagoRep(...a);
    try { ((a[1] || {}).reparto || []).forEach(x => { if (Number(x.monto) > 0) _avPago(r, x.id, x.monto); }); } catch (e) { console.error('[avisos]', e.message); }
    return r;
  };
  /* Proyecto listo para cerrar: se avisa la primera vez que alguien abre Proyectos y el proyecto ya cumple todo. */
  const _avBaseXCerrar = api.proyectosPorCerrar;
  api.proyectosPorCerrar = (...a) => {
    const r = _avBaseXCerrar(...a);
    try { (r || []).forEach(p => avisar('cierre', 'El proyecto ' + p.id + (p.nombre ? ' (' + p.nombre + ')' : '') + (p.cliente ? ' de ' + p.cliente : '') + ' ya cumple todo para cerrarse.', 'cierre:' + p.id, { unaVez: true })); } catch (e) { console.error('[avisos]', e.message); }
    return r;
  };
  /* Pólizas: una vez cuando toca facturar, una vez si la factura se atrasa y una vez si el pago vence. */
  function _avRevisaPolizas() {
    try {
      if (typeof _pzPub !== 'function') return;
      const f = s => { const d = new Date(s + 'T12:00:00Z'); return ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getUTCDay()] + ' ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1); };
      db.prepare("SELECT * FROM polizas WHERE estatus='Activa'").all().forEach(row => {
        const p = _pzPub(row, false), x = p.proxima, c = p.cobro;
        if (x && x.estado === 'Toca facturar') avisar('poliza', 'Póliza ' + p.cliente + ': toca facturar ' + String(x.periodo).toLowerCase() + ' (' + _avPesos(p.importe) + ' con IVA) a más tardar el ' + f(x.fFactura) + '.', 'pz:' + p.id + ':' + x.clave + ':toca', { unaVez: true });
        if (x && x.estado === 'Factura atrasada') avisar('poliza', 'Póliza ' + p.cliente + ': FACTURA ATRASADA de ' + String(x.periodo).toLowerCase() + ' (debía facturarse el ' + f(x.fFactura) + ').', 'pz:' + p.id + ':' + x.clave + ':atr', { unaVez: true });
        if (c && c.estado === 'Vencida') avisar('poliza', 'Póliza ' + p.cliente + ': PAGO VENCIDO de ' + String(c.periodo).toLowerCase() + ' (debía pagar el ' + f(c.fPago) + ').', 'pz:' + p.id + ':' + c.clave + ':venc', { unaVez: true });
      });
    } catch (e) { console.error('[avisos] pólizas:', e.message); }
  }
  setInterval(_avRevisaPolizas, 30 * 60 * 1000).unref(); setTimeout(_avRevisaPolizas, 20000).unref();


  /* ── API de la pantalla Avisos (solo administrador) ── */
  function _avAdmin(token) { const u = exigir(token); if (!(u.accesos && u.accesos.personal)) throw new Error('Solo el administrador maneja los avisos.'); return u; }
  function _avEnmascara(t) { t = String(t || ''); return t ? '••••' + t.slice(-4) : ''; }
  api.avisosEstado = (token) => {
    ctx._avAdmin(token);
    const cfg = _avCfg();
    const grupos = db.prepare('SELECT * FROM aviso_grupos ORDER BY id').all().map(g => ({
      id: g.id, nombre: g.nombre, activo: !!g.activo, canal: g.canal || '',
      tipos: db.prepare('SELECT tipo FROM aviso_grupo_tipos WHERE id_grupo=?').all(g.id).map(t => t.tipo) }));
    const envios = db.prepare('SELECT * FROM aviso_eventos ORDER BY id DESC LIMIT 40').all().map(e => ({
      id: e.id, fecha: e.fecha, tipo: e.tipo, texto: e.texto, grupo: e.grupo, estado: e.estado, ok: e.ok, fallos: e.fallos,
      canal: (db.prepare('SELECT nombre FROM aviso_destinos WHERE id_evento=? LIMIT 1').get(e.id) || {}).nombre || '',
      errores: e.fallos ? db.prepare("SELECT nombre, error FROM aviso_destinos WHERE id_evento=? AND estado='Falló'").all(e.id) : [] }));
    return { tipos: AV_TIPOS, grupos, envios, conexion: { listo: _avListo(cfg), token: _avEnmascara(cfg.token), apiBase: cfg.api_base || '' } };
  };
  api.avisosGuardarConexion = (token, d) => {
    ctx._avAdmin(token); d = d || {};
    const put = (k, v) => db.prepare('INSERT OR REPLACE INTO aviso_config(clave,valor) VALUES(?,?)').run(k, String(v == null ? '' : v).trim());
    if (String(d.token || '').trim() && !/^•/.test(String(d.token))) {
      if (!/^xox[a-z]-/.test(String(d.token).trim())) throw new Error('Ese no parece un token de bot de Slack (empieza con xoxb-).');
      put('token', d.token);
    }
    if (!_avCfg().token) throw new Error('Pega el token del bot de Slack.');
    if (d.apiBase !== undefined) put('api_base', d.apiBase);
    return { ok: true };
  };
  api.avisosPrueba = (token, canal) => {
    ctx._avAdmin(token);
    const cfg = _avCfg(); if (!_avListo(cfg)) throw new Error('Primero guarda el token de Slack.');
    canal = _avCanal(canal); if (!canal) throw new Error('Escribe el canal donde mandar la prueba (por ejemplo #avisos).');
    const idE = db.prepare("INSERT INTO aviso_eventos(fecha,tipo,ref,texto,id_grupo,grupo,estado) VALUES(?,?,?,?,0,'PRUEBA','Pendiente')")
      .run(_avHora(), 'prueba', 'prueba:' + Date.now(), 'Prueba de avisos del sistema Orange Domotics. Si lo lees, la conexión funciona.').lastInsertRowid;
    db.prepare("INSERT INTO aviso_destinos(id_evento,nombre,telefono,estado) VALUES(?,?,?,'Pendiente')").run(idE, '#' + canal, canal);
    setImmediate(_avProcesa);
    return { id: idE };
  };
  api.avisosResultado = (token, id) => {
    ctx._avAdmin(token);
    const e = db.prepare('SELECT estado, ok, fallos FROM aviso_eventos WHERE id=?').get(id) || {};
    return { estado: e.estado || '', ok: e.ok || 0, fallos: e.fallos || 0, error: (db.prepare("SELECT error FROM aviso_destinos WHERE id_evento=? AND estado='Falló'").get(id) || {}).error || '' };
  };
  api.avisosGuardarGrupo = (token, d) => {
    ctx._avAdmin(token); d = d || {};
    const nombre = String(d.nombre || '').trim().toUpperCase(); if (!nombre) throw new Error('Ponle nombre al grupo.');
    const canal = _avCanal(d.canal);
    if (d.id) { db.prepare('UPDATE aviso_grupos SET nombre=?, canal=? WHERE id=?').run(nombre, canal, d.id); return { id: d.id }; }
    return { id: db.prepare('INSERT INTO aviso_grupos(nombre,activo,canal) VALUES(?,1,?)').run(nombre, canal).lastInsertRowid };
  };
  api.avisosActivarGrupo = (token, id, activo) => { ctx._avAdmin(token); db.prepare('UPDATE aviso_grupos SET activo=? WHERE id=?').run(activo ? 1 : 0, id); return { ok: true }; };
  api.avisosEliminarGrupo = (token, id) => {
    ctx._avAdmin(token);
    db.transaction(() => { db.prepare('DELETE FROM aviso_personas WHERE id_grupo=?').run(id); db.prepare('DELETE FROM aviso_grupo_tipos WHERE id_grupo=?').run(id); db.prepare('DELETE FROM aviso_grupos WHERE id=?').run(id); })();
    return { ok: true };
  };
  api.avisosMarcarTipo = (token, idGrupo, tipo, on) => {
    ctx._avAdmin(token);
    if (!AV_TIPOS.some(t => t.k === tipo)) throw new Error('Tipo de aviso desconocido.');
    if (on) db.prepare('INSERT OR IGNORE INTO aviso_grupo_tipos(id_grupo,tipo) VALUES(?,?)').run(idGrupo, tipo);
    else db.prepare('DELETE FROM aviso_grupo_tipos WHERE id_grupo=? AND tipo=?').run(idGrupo, tipo);
    return { ok: true };
  };
  api.avisosReintentar = (token, idEvento) => {
    ctx._avAdmin(token);
    db.prepare("UPDATE aviso_destinos SET estado='Pendiente', error='' WHERE id_evento=? AND estado IN ('Falló','Sin enviar')").run(idEvento);
    db.prepare("UPDATE aviso_eventos SET estado='Pendiente' WHERE id=?").run(idEvento);
    setImmediate(_avProcesa);
    return { ok: true };
  };
  /* /avisos-v2 */

  Object.assign(ctx, { _avPesos });
};
