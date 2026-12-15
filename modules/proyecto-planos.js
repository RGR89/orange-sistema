/* modules/proyecto-planos.js — Planos PDF de cada proyecto con capas de recorrido y sembrado (proyectos-planos-v1, 15/12/2026)
   server.js lo carga en el grupo 2, justo después de 'levantamientos' y ANTES de 'permisos-candado' (así el candado envuelve
   sus funciones como a todas). ctx trae api, app y ctx._nas (lo publica modules/nas.js); ctx._permRevisaSubida y ctx._dsCookie
   son de permisos-candado y se leen al momento de usarse.

   Qué guarda:
   - proyecto_planos: un renglón por PDF subido. Área (PLANTA BAJA, AZOTEA…), revisión (1, 2, 3… por área), estatus
     (Vigente / Obsoleto), archivo original, fecha y usuario. Al subir una revisión nueva de un área, las anteriores pasan a
     Obsoleto (si así se pide; es lo que hace la pantalla por omisión).
   - El PDF original se guarda una sola vez en el área local 'planos' (planos/<PRY>/<id>.pdf) y NUNCA se vuelve a escribir:
     las anotaciones y el sembrado viven aparte como capas (JSON) y el PDF anotado se arma en la pantalla al exportar.
   - proyecto_plano_capas: una capa editable por plano/revisión (pines con nota y fotos, marcas rápidas, equipos y trazos del
     Sembrado), con versión para no pisar lo que otro guardó, fecha y usuario. Cada pin y marca lleva quién y cuándo lo puso
     (lo sella el servidor, no la pantalla).
   - proyecto_plano_fotos: fotos de obra de los pines (planos/<PRY>/fotos/<id plano>/<archivo>.jpg).

   NAS: después de guardar en local, copia a "<carpeta del proyecto>/06 PLANOS" (como las subcarpetas 01..05), con el nombre
   "<ÁREA> REV <n>.pdf"; las fotos a "06 PLANOS/FOTOS RECORRIDO/<ÁREA> REV <n>/". Si el NAS no está montado, el proyecto aún no
   tiene carpeta o la copia falla, el guardado local NO falla: el plano queda con nas_estado pendiente/error y el motivo, se
   reintenta solo al listar (cada 5 min como máximo) o con el botón Reintentar.

   Permisos (módulo "proyectos" de permisos_v2): Ver = consultar, abrir el visor, descargar y exportar. Editar = subir planos,
   cambiar estatus, anotar, sembrar, subir fotos y mandar el PDF anotado al NAS. Guardia propia SIEMPRE (aunque el candado
   esté en modo registro). */
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const storage = require('../lib/storage');
const { db } = require('../db');
const { _ahoraMx } = require('../lib/fechas');
const { exigir, validarSesion } = require('../lib/sesion');
const { MAYUS_AL_GUARDAR } = require('../lib/mayusculas');

module.exports = function cargar(ctx) {
  const { api, app, _nas, _permPantalla } = ctx;

  const SUB_NAS = '06 PLANOS';
  const SUB_FOTOS = 'FOTOS RECORRIDO';
  const MAX_MB = Number(process.env.OD_PLANOS_MAX_MB) || 150;
  const FOTO_MAX_MB = 25;
  const CAPAS_MAX_BYTES = 6 * 1024 * 1024;
  const ESTATUS = ['Vigente', 'Obsoleto'];

  /* Tablas (también están en db.js; aquí por si el módulo corre con un db.js anterior). Idempotente. */
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS proyecto_planos(
        id INTEGER PRIMARY KEY AUTOINCREMENT, id_proyecto TEXT NOT NULL, area TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
        estatus TEXT NOT NULL DEFAULT 'Vigente', archivo TEXT NOT NULL, nombre_original TEXT, tamano INTEGER DEFAULT 0, sha1 TEXT,
        notas TEXT, fecha TEXT, subido_por TEXT, estatus_fecha TEXT, estatus_por TEXT,
        nas_estado TEXT DEFAULT 'pendiente', nas_nombre TEXT, nas_error TEXT, nas_fecha TEXT);
      CREATE TABLE IF NOT EXISTS proyecto_plano_capas(
        id INTEGER PRIMARY KEY AUTOINCREMENT, id_plano INTEGER NOT NULL, datos TEXT, version INTEGER DEFAULT 0,
        pines INTEGER DEFAULT 0, marcas INTEGER DEFAULT 0, equipos INTEGER DEFAULT 0, trazos INTEGER DEFAULT 0,
        creado TEXT, actualizado TEXT, actualizado_por TEXT);
      CREATE TABLE IF NOT EXISTS proyecto_plano_fotos(
        id INTEGER PRIMARY KEY AUTOINCREMENT, id_plano INTEGER NOT NULL, archivo TEXT NOT NULL, tamano INTEGER DEFAULT 0,
        fecha TEXT, subido_por TEXT, nas_estado TEXT DEFAULT 'pendiente', nas_error TEXT);
      CREATE INDEX IF NOT EXISTS ix_pplanos_proy ON proyecto_planos(id_proyecto);
      CREATE UNIQUE INDEX IF NOT EXISTS ux_pplano_capas ON proyecto_plano_capas(id_plano);
      CREATE UNIQUE INDEX IF NOT EXISTS ux_pplano_fotos ON proyecto_plano_fotos(id_plano, archivo);
    `);
  } catch (e) { console.error('[planos] tablas:', e.message); }

  /* notas y textos de pines/marcas en mayúsculas al guardar, como el resto del sistema */
  try {
    Object.assign(MAYUS_AL_GUARDAR, {
      planoCapasGuardar: { 2: { hijos: { pines: { campos: ['nota'] }, marcas: { campos: ['texto'] }, equipos: { campos: ['nota'] }, trazos: { campos: ['nota'] } } } }
    });
  } catch (e) { console.error('[planos] mayúsculas:', e.message); }

  /* ───────── permisos (guardia propia) ───────── */
  function _permV2(u) {
    try { const r = db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(u.id); const q = r && r.permisos_v2 ? JSON.parse(r.permisos_v2) : null; return q && q.m ? q : null; }
    catch (e) { return null; }
  }
  function _esAdmin(u) { return !!(u && u.nivel === 'Administrador total' && u.accesos && u.accesos.personal); }
  /* 0 Sin acceso · 1 Ver · 2 Editar. Sin permisos_v2 (respaldo): con acceso a Proyectos = Editar. */
  function _nivel(u) {
    if (_esAdmin(u)) return 2;
    const q = _permV2(u);
    if (q) { if (Array.isArray(q.e) && q.e.includes('usuarios')) return 2; const n = Number(q.m.proyectos); return n === 1 || n === 2 ? n : 0; }
    return u && u.accesos && u.accesos.proyectos ? 2 : 0;
  }
  function _accesoU(u, pide) {
    const nivel = _nivel(u);
    if (nivel < 1) throw new Error('No tienes acceso a Proyectos.');
    if (pide === 'editar' && nivel < 2) throw new Error('Tu permiso en Proyectos es solo de consulta: no puedes cambiar los planos.');
    return { u, nivel };
  }
  const _acceso = (token, pide) => _accesoU(exigir(token), pide);
  function _proy(id) {
    const p = db.prepare('SELECT id, nombre, cliente, carpeta_nas FROM proyectos WHERE id=?').get(String(id == null ? '' : id));
    if (!p) throw new Error('No encontré el proyecto ' + id + '.');
    return p;
  }
  function _plano(id) {
    const n = Number(id);
    const r = Number.isInteger(n) && n > 0 ? db.prepare('SELECT * FROM proyecto_planos WHERE id=?').get(n) : null;
    if (!r) throw new Error('No encontré ese plano.');
    return r;
  }
  function _nombres() { const m = {}; db.prepare('SELECT id, nombre FROM personal').all().forEach(p => { m[p.id] = p.nombre; }); return m; }
  /* Sesión de una ruta de archivos (encabezado, ?t= o cookie) */
  function _usrReq(req, enQuery) {
    let t = String(req.get('x-od-token') || '').trim();
    if (!t && enQuery) { let q = req.query ? req.query.t : ''; if (Array.isArray(q)) q = q[0]; t = String(q || '').trim(); }
    if (!t && typeof ctx._dsCookie === 'function') t = ctx._dsCookie(req, 'od_token');
    return t ? validarSesion(t) : null;
  }

  /* ───────── nombres y claves ───────── */
  const _txt = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 200);
  function _area(v) {
    const a = _txt(v, 80).toUpperCase().replace(/\s+/g, ' ');
    if (!a) throw new Error('Escribe el nombre o área del plano (ej. PLANTA BAJA).');
    return a;
  }
  const _seguro = s => String(s).replace(/[^\w-]/g, '_');
  const _kLocal = (p) => storage.clave('planos', _seguro(p.id_proyecto), p.archivo);
  const _kFotoLocal = (p, archivo) => storage.clave('planos', _seguro(p.id_proyecto), 'fotos', String(p.id), archivo);
  const _nomNas = (p) => (_nas._nasLimpio(p.area, 90) || 'PLANO') + ' REV ' + p.revision;
  function _kNasProy(idProyecto) {
    const pr = db.prepare('SELECT carpeta_nas FROM proyectos WHERE id=?').get(idProyecto);
    if (!pr || !pr.carpeta_nas) return null;
    return _nas._nasK(pr.carpeta_nas);
  }
  function _nasInfo(pr) {
    const r = { montado: _nas._nasMontado(), carpeta: pr.carpeta_nas || null, rutaWin: pr.carpeta_nas ? _nas._nasRutaWin(pr.carpeta_nas) + '\\' + SUB_NAS : null, existe: false, sub: SUB_NAS };
    if (pr.carpeta_nas && r.montado) r.existe = storage.existeArchivoSync(_nas._nasK(pr.carpeta_nas));
    return r;
  }

  /* ───────── copia al NAS (nunca truena el guardado local) ───────── */
  const _upd = (id, o) => db.prepare('UPDATE proyecto_planos SET nas_estado=?, nas_nombre=COALESCE(?, nas_nombre), nas_error=?, nas_fecha=? WHERE id=?')
    .run(o.estado, o.nombre || null, o.error || '', _ahoraMx(), id);
  async function _copiaNas(p) {
    try {
      if (!_nas._nasMontado()) { _upd(p.id, { estado: 'pendiente', error: 'El NAS no está montado; se copiará cuando vuelva.' }); return 'pendiente'; }
      const kProy = _kNasProy(p.id_proyecto);
      if (!kProy) { _upd(p.id, { estado: 'pendiente', error: 'El proyecto aún no tiene carpeta en el NAS; se copiará cuando se cree.' }); return 'pendiente'; }
      if (!(await storage.existeArchivo(kProy))) { _upd(p.id, { estado: 'pendiente', error: 'No encuentro la carpeta del proyecto en el NAS.' }); return 'pendiente'; }
      const dir = storage.clave(kProy, SUB_NAS);
      await storage.asegurarCarpeta(dir, { abierta: true });
      let nombre = p.nas_nombre;
      if (!nombre) {
        const base = _nomNas(p);
        nombre = base + '.pdf';
        let n = 2;
        while (await storage.existeArchivo(storage.clave(dir, nombre))) nombre = base + ' (' + (n++) + ').pdf';
      }
      await storage.copiarArchivo(_kLocal(p), storage.clave(dir, nombre), { abierto: true });
      _upd(p.id, { estado: 'ok', nombre, error: '' });
      await _copiaFotosNas(p, dir);
      return 'ok';
    } catch (e) {
      console.error('[planos] NAS plano', p.id, e.message);
      try { _upd(p.id, { estado: 'error', error: String(e.message || e).slice(0, 300) }); } catch (e2) { /* nada */ }
      return 'error';
    }
  }
  async function _copiaFotosNas(p, dir) {
    const fotos = db.prepare("SELECT * FROM proyecto_plano_fotos WHERE id_plano=? AND COALESCE(nas_estado,'')<>'ok'").all(p.id);
    if (!fotos.length) return;
    const dF = storage.clave(dir, SUB_FOTOS, _nomNas(p));
    await storage.asegurarCarpeta(dF, { abierta: true });
    for (const f of fotos) {
      try {
        await storage.copiarArchivo(_kFotoLocal(p, f.archivo), storage.clave(dF, f.archivo), { abierto: true });
        db.prepare("UPDATE proyecto_plano_fotos SET nas_estado='ok', nas_error='' WHERE id=?").run(f.id);
      } catch (e) { db.prepare("UPDATE proyecto_plano_fotos SET nas_estado='error', nas_error=? WHERE id=?").run(String(e.message || e).slice(0, 300), f.id); }
    }
  }
  /* Reintento automático (al listar): sin esperar y cuando mucho cada 5 minutos por proyecto. */
  const _ultReintento = new Map();
  function _reintentaPendientes(idProyecto) {
    const ahora = Date.now();
    if (ahora - (_ultReintento.get(idProyecto) || 0) < 5 * 60 * 1000) return;
    if (!_nas._nasMontado() || !_kNasProy(idProyecto)) return;
    _ultReintento.set(idProyecto, ahora);
    const pend = db.prepare("SELECT * FROM proyecto_planos WHERE id_proyecto=? AND (COALESCE(nas_estado,'')<>'ok' OR id IN (SELECT id_plano FROM proyecto_plano_fotos WHERE COALESCE(nas_estado,'')<>'ok'))").all(idProyecto);
    if (!pend.length) return;
    (async () => { for (const p of pend) await _copiaNas(p); })().catch(e => console.error('[planos] reintento:', e.message));
  }

  /* ───────── lectura ───────── */
  function _pub(p, nom, capas) {
    const c = capas || {};
    return {
      id: p.id, idProyecto: p.id_proyecto, area: p.area, revision: p.revision, estatus: p.estatus, nombreOriginal: p.nombre_original || '',
      tamano: p.tamano || 0, notas: p.notas || '', fecha: p.fecha || '', subidoPor: nom[p.subido_por] || p.subido_por || '',
      estatusFecha: p.estatus_fecha || '', estatusPor: nom[p.estatus_por] || '',
      nas: { estado: p.nas_estado || 'pendiente', nombre: p.nas_nombre || '', error: p.nas_error || '', fecha: p.nas_fecha || '' },
      capas: { pines: c.pines || 0, marcas: c.marcas || 0, equipos: c.equipos || 0, trazos: c.trazos || 0, version: c.version || 0,
        actualizado: c.actualizado || '', quien: nom[c.actualizado_por] || '' },
      url: '/descargar/plano/' + p.id + '?modo=ver', urlDescarga: '/descargar/plano/' + p.id
    };
  }
  api.planosListar = (token, idProyecto) => {
    const a = _acceso(token, 'ver');
    const pr = _proy(idProyecto);
    _reintentaPendientes(pr.id);
    const nom = _nombres();
    const capas = {};
    db.prepare('SELECT c.* FROM proyecto_plano_capas c JOIN proyecto_planos p ON p.id = c.id_plano WHERE p.id_proyecto=?').all(pr.id).forEach(c => { capas[c.id_plano] = c; });
    const planos = db.prepare('SELECT * FROM proyecto_planos WHERE id_proyecto=? ORDER BY area, revision DESC, id DESC').all(pr.id).map(p => _pub(p, nom, capas[p.id]));
    return { proyecto: { id: pr.id, nombre: pr.nombre || '', cliente: pr.cliente || '' }, planos, nas: _nasInfo(pr), estatus: ESTATUS,
      puede: { editar: a.nivel >= 2 }, maxMb: MAX_MB };
  };
  api.planoEstatus = (token, idPlano, estatus) => {
    const { u } = _acceso(token, 'editar');
    const p = _plano(idPlano);
    if (ESTATUS.indexOf(estatus) < 0) throw new Error('Estatus no válido: ' + estatus);
    if (estatus !== p.estatus) db.prepare('UPDATE proyecto_planos SET estatus=?, estatus_fecha=?, estatus_por=? WHERE id=?').run(estatus, _ahoraMx(), u.id, p.id);
    console.log('[planos]', p.id_proyecto, p.area, 'REV', p.revision, '→', estatus, 'por', u.nombre);
    return api.planosListar(token, p.id_proyecto);
  };
  api.planoReintentarNas = async (token, idPlano) => {
    _acceso(token, 'editar');
    const p = _plano(idPlano);
    _nas._nasExige();
    const r = await _copiaNas(_plano(p.id));
    const res = api.planosListar(token, p.id_proyecto);
    res.reintento = r;
    return res;
  };

  /* ───────── capas: pines, marcas, equipos y trazos ───────── */
  const _num = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
  const _id = v => String(v == null ? '' : v).replace(/[^\w.-]/g, '').slice(0, 40);
  const _nota = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max || 500);
  const _color = (v, def) => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : def);
  const _pts = (v, max) => (Array.isArray(v) ? v : []).slice(0, max || 5000).map(q => [_num(q && q[0], 0, 1, 0), _num(q && q[1], 0, 1, 0)]);
  const TIPOS_MARCA = ['circulo', 'flecha', 'texto', 'tachado', 'resaltado'];
  const RE_FOTO = /^[\w-]{1,80}\.(jpg|png|webp)$/;
  /* Solo pasan los campos conocidos y números dentro de rango. Pines y marcas conservan quién y cuándo los puso
     (lo de la versión guardada); los nuevos se sellan con el usuario y la hora de este guardado. */
  function _limpiaCapas(d, previo, u) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('Las capas del plano no tienen el formato esperado.');
    const ahora = _ahoraMx(), quien = u.nombre || u.id;
    const viejo = { p: {}, m: {} };
    if (previo) { (previo.pines || []).forEach(x => { viejo.p[x.id] = x; }); (previo.marcas || []).forEach(x => { viejo.m[x.id] = x; }); }
    const sello = (x, ant) => (ant ? { por: ant.por || '', fecha: ant.fecha || '' } : { por: quien, fecha: ahora });
    const equipos = (Array.isArray(d.equipos) ? d.equipos : []).slice(0, 5000).map(e => ({
      id: _id(e && e.id), tipo: _id(e && e.tipo), pag: Math.round(_num(e && e.pag, 1, 9999, 1)), x: _num(e && e.x, 0, 1, 0.5), y: _num(e && e.y, 0, 1, 0.5),
      rot: Math.round(_num(e && e.rot, -360, 360, 0)), num: Math.round(_num(e && e.num, 0, 9999, 0)), nota: _nota(e && e.nota)
    })).filter(e => e.id && e.tipo);
    const trazos = (Array.isArray(d.trazos) ? d.trazos : []).slice(0, 2000).map(t => ({
      id: _id(t && t.id), tipo: t && t.tipo === 'ranura' ? 'ranura' : 'canal', pag: Math.round(_num(t && t.pag, 1, 9999, 1)),
      color: _color(t && t.color, ''), grosor: _num(t && t.grosor, 0.2, 12, 2),
      num: Math.round(_num(t && t.num, 0, 9999, 0)), nota: _nota(t && t.nota), pts: _pts(t && t.pts)
    })).filter(t => t.id && t.pts.length >= 2);
    const pines = (Array.isArray(d.pines) ? d.pines : []).slice(0, 2000).map(x => {
      const id = _id(x && x.id);
      return Object.assign({ id, pag: Math.round(_num(x && x.pag, 1, 9999, 1)), x: _num(x && x.x, 0, 1, 0.5), y: _num(x && x.y, 0, 1, 0.5),
        num: Math.round(_num(x && x.num, 0, 9999, 0)), nota: _nota(x && x.nota, 2000),
        fotos: [...new Set((Array.isArray(x && x.fotos) ? x.fotos : []).map(String).filter(f => RE_FOTO.test(f)))].slice(0, 40) }, sello(x, viejo.p[id]));
    }).filter(x => x.id);
    const marcas = (Array.isArray(d.marcas) ? d.marcas : []).slice(0, 3000).map(m => {
      const id = _id(m && m.id), tipo = TIPOS_MARCA.indexOf(m && m.tipo) >= 0 ? m.tipo : 'circulo';
      return Object.assign({ id, tipo, pag: Math.round(_num(m && m.pag, 1, 9999, 1)), color: _color(m && m.color, '#dc2626'),
        grosor: _num(m && m.grosor, 0.5, 12, 2.5), pts: _pts(m && m.pts, 2), texto: _nota(m && m.texto, 300) }, sello(m, viejo.m[id]));
    }).filter(m => m.id && (m.tipo === 'texto' ? m.pts.length >= 1 && m.texto : m.pts.length === 2));
    return { v: 1, tamIcono: _num(d.tamIcono, 0.3, 4, 1), equipos, trazos, pines, marcas };
  }
  api.planoCapasLeer = (token, idPlano) => {
    const a = _acceso(token, 'ver');
    const p = _plano(idPlano);
    const r = db.prepare('SELECT * FROM proyecto_plano_capas WHERE id_plano=?').get(p.id);
    let datos = null;
    if (r && r.datos) { try { datos = JSON.parse(r.datos); } catch (e) { datos = null; } }
    const nom = r && r.actualizado_por ? (_nombres()[r.actualizado_por] || '') : '';
    return { datos, version: r ? r.version || 0 : 0, actualizado: r ? r.actualizado || '' : '', quien: nom, puedeEditar: a.nivel >= 2,
      plano: { id: p.id, area: p.area, revision: p.revision, estatus: p.estatus } };
  };
  /* versionBase = la versión que tenía la pantalla. Si otro guardó en medio, regresa { conflicto:true } sin guardar. */
  api.planoCapasGuardar = (token, idPlano, datos, versionBase, forzar) => {
    const { u } = _acceso(token, 'editar');
    const p = _plano(idPlano);
    let res = null;
    db.transaction(() => {
      const r = db.prepare('SELECT * FROM proyecto_plano_capas WHERE id_plano=?').get(p.id);
      const ver = r ? r.version || 0 : 0;
      if (!forzar && versionBase != null && Number(versionBase) !== ver) {
        res = { conflicto: true, version: ver, actualizado: r ? r.actualizado || '' : '', quien: r ? (_nombres()[r.actualizado_por] || '') : '' };
        return;
      }
      let previo = null;
      if (r && r.datos) { try { previo = JSON.parse(r.datos); } catch (e) { previo = null; } }
      const limpio = _limpiaCapas(datos, previo, u);
      const json = JSON.stringify(limpio);
      if (Buffer.byteLength(json) > CAPAS_MAX_BYTES) throw new Error('Las anotaciones son demasiado grandes para guardarse (más de 6 MB).');
      const ahora = _ahoraMx(), n = [limpio.pines.length, limpio.marcas.length, limpio.equipos.length, limpio.trazos.length];
      if (r) db.prepare('UPDATE proyecto_plano_capas SET datos=?, version=?, pines=?, marcas=?, equipos=?, trazos=?, actualizado=?, actualizado_por=? WHERE id=?')
        .run(json, ver + 1, ...n, ahora, u.id, r.id);
      else db.prepare('INSERT INTO proyecto_plano_capas(id_plano, datos, version, pines, marcas, equipos, trazos, creado, actualizado, actualizado_por) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(p.id, json, 1, ...n, ahora, ahora, u.id);
      res = { ok: true, version: ver + 1, actualizado: ahora, quien: u.nombre || '', datos: limpio, pines: n[0], marcas: n[1], equipos: n[2], trazos: n[3] };
    })();
    return res;
  };

  /* ───────── archivos: subir y servir ───────── */
  function _errSubida(res, e, max) {
    const tam = e && (e.type === 'entity.too.large' || e.status === 413);
    res.status(tam ? 413 : (e && e.status) || 500).json({ __error: tam ? 'El archivo pasa de ' + max + ' MB.' : (e && e.message) || String(e) });
  }
  function _revisaSubida(req, u, fn) {
    const fallo = typeof ctx._permRevisaSubida === 'function' ? ctx._permRevisaSubida(u, fn, ['proyectos'], 'editar', _permPantalla(req)) : '';
    if (fallo) { const e = new Error(fallo); e.status = 403; throw e; }
    try { _accesoU(u, 'editar'); } catch (e) { e.status = 403; throw e; }
  }
  const _hdr = (req, k) => { try { return decodeURIComponent(String(req.get(k) || '')); } catch (e) { return ''; } };

  /* POST /subir/plano/:idProyecto — cuerpo = el PDF tal cual. Encabezados: X-Od-Token, X-Nombre (encodeURIComponent),
     X-Area (encodeURIComponent), X-Obsoleta-Anterior: 1|0 (por omisión 1), X-Notas opcional. */
  app.post('/subir/plano/:idProyecto', express.raw({ type: () => true, limit: MAX_MB + 'mb' }), async (req, res) => {
    try {
      const u = _usrReq(req, false);
      if (!u) return res.status(401).json({ __error: 'Sesión no válida. Inicia sesión de nuevo.' });
      _revisaSubida(req, u, '/subir/plano');
      const pr = _proy(req.params.idProyecto);
      const datos = req.body;
      if (!Buffer.isBuffer(datos) || !datos.length) return res.status(400).json({ __error: 'No llegó el archivo (o está vacío).' });
      if (datos.slice(0, 1024).indexOf('%PDF-') < 0) return res.status(415).json({ __error: 'El archivo no es un PDF.' });
      const area = _area(_hdr(req, 'x-area'));
      const nombreOrig = path.basename(_hdr(req, 'x-nombre').replace(/\\/g, '/')).slice(0, 200) || 'plano.pdf';
      const obsoleta = String(req.get('x-obsoleta-anterior') || '1') !== '0';
      const notas = _txt(_hdr(req, 'x-notas'), 500).toUpperCase();
      const sha1 = crypto.createHash('sha1').update(datos).digest('hex');
      /* el archivo va primero a un nombre provisional; el renglón se crea en una transacción (revisión sin choques) */
      const dirLocal = storage.clave('planos', _seguro(pr.id));
      const tmp = '_subiendo-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex') + '.pdf';
      await storage.guardarArchivo(storage.clave(dirLocal, tmp), datos);
      let id = 0, rev = 0;
      try {
        db.transaction(() => {
          rev = (db.prepare('SELECT MAX(revision) m FROM proyecto_planos WHERE id_proyecto=? AND area=?').get(pr.id, area).m || 0) + 1;
          const ahora = _ahoraMx();
          id = Number(db.prepare(`INSERT INTO proyecto_planos(id_proyecto, area, revision, estatus, archivo, nombre_original, tamano, sha1, notas, fecha, subido_por, nas_estado)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,'pendiente')`).run(pr.id, area, rev, 'Vigente', tmp, nombreOrig, datos.length, sha1, notas, ahora, u.id).lastInsertRowid);
          db.prepare('UPDATE proyecto_planos SET archivo=? WHERE id=?').run(id + '.pdf', id);
          if (obsoleta) db.prepare("UPDATE proyecto_planos SET estatus='Obsoleto', estatus_fecha=?, estatus_por=? WHERE id_proyecto=? AND area=? AND id<>? AND estatus='Vigente'")
            .run(ahora, u.id, pr.id, area, id);
        })();
        await storage.mover(storage.clave(dirLocal, tmp), storage.clave(dirLocal, id + '.pdf'));
      } catch (e) {
        try { await storage.eliminarArchivo(storage.clave(dirLocal, tmp)); } catch (e2) { /* nada */ }
        if (id) try { db.prepare('DELETE FROM proyecto_planos WHERE id=?').run(id); } catch (e3) { /* nada */ }
        throw e;
      }
      const nas = await _copiaNas(_plano(id));
      console.log('[planos]', pr.id, 'subió', area, 'REV', rev, '(' + datos.length + ' bytes) por', u.nombre, '· NAS:', nas);
      res.json(Object.assign({ ok: true, id, revision: rev, nasCopia: nas }, api.planosListar(_tokenDe(req), pr.id)));
    } catch (e) { _errSubida(res, e, MAX_MB); }
  });
  app.use('/subir/plano', (err, req, res, next) => { if (!err) return next(); _errSubida(res, err, MAX_MB); });

  /* POST /subir/plano-foto/:idPlano — foto de obra para un pin (la pantalla ya la reduce a JPEG). Responde { foto }. */
  app.post('/subir/plano-foto/:idPlano', express.raw({ type: () => true, limit: FOTO_MAX_MB + 'mb' }), async (req, res) => {
    try {
      const u = _usrReq(req, false);
      if (!u) return res.status(401).json({ __error: 'Sesión no válida. Inicia sesión de nuevo.' });
      _revisaSubida(req, u, '/subir/plano-foto');
      const p = _plano(req.params.idPlano);
      const datos = req.body;
      if (!Buffer.isBuffer(datos) || datos.length < 8) return res.status(400).json({ __error: 'No llegó la foto.' });
      const ext = datos[0] === 0xFF && datos[1] === 0xD8 ? 'jpg' : datos.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) ? 'png'
        : (datos.slice(0, 4).toString('latin1') === 'RIFF' && datos.slice(8, 12).toString('latin1') === 'WEBP') ? 'webp' : '';
      if (!ext) return res.status(415).json({ __error: 'La foto debe ser JPG, PNG o WEBP.' });
      const ahora = _ahoraMx();
      const archivo = 'FOTO-' + ahora.replace(/\D/g, '').slice(0, 12) + '-' + crypto.randomBytes(3).toString('hex') + '.' + ext;
      await storage.guardarArchivo(_kFotoLocal(p, archivo), datos);
      db.prepare("INSERT INTO proyecto_plano_fotos(id_plano, archivo, tamano, fecha, subido_por, nas_estado) VALUES(?,?,?,?,?,'pendiente')").run(p.id, archivo, datos.length, ahora, u.id);
      /* copia al NAS en segundo plano: la foto ya quedó guardada */
      (async () => {
        try {
          const pp = _plano(p.id);
          if (pp.nas_estado === 'ok') { const k = _kNasProy(pp.id_proyecto); if (k && _nas._nasMontado()) await _copiaFotosNas(pp, storage.clave(k, SUB_NAS)); }
        } catch (e) { console.error('[planos] NAS foto:', e.message); }
      })();
      res.json({ ok: true, foto: archivo, url: '/descargar/plano-foto/' + p.id + '/' + archivo });
    } catch (e) { _errSubida(res, e, FOTO_MAX_MB); }
  });
  app.use('/subir/plano-foto', (err, req, res, next) => { if (!err) return next(); _errSubida(res, err, FOTO_MAX_MB); });

  /* POST /subir/plano-exportado/:idPlano — el PDF con anotaciones y sembrado que arma la pantalla, directo a 06 PLANOS
     como "<ÁREA> REV <n> ANOTADO.pdf" (se reemplaza en cada exportación). El original no se toca. */
  app.post('/subir/plano-exportado/:idPlano', express.raw({ type: () => true, limit: MAX_MB + 'mb' }), async (req, res) => {
    try {
      const u = _usrReq(req, false);
      if (!u) return res.status(401).json({ __error: 'Sesión no válida. Inicia sesión de nuevo.' });
      _revisaSubida(req, u, '/subir/plano-exportado');
      const p = _plano(req.params.idPlano);
      const datos = req.body;
      if (!Buffer.isBuffer(datos) || datos.slice(0, 1024).indexOf('%PDF-') < 0) return res.status(415).json({ __error: 'No llegó un PDF.' });
      _nas._nasExige();
      const k = _kNasProy(p.id_proyecto);
      if (!k || !(await storage.existeArchivo(k))) return res.status(409).json({ __error: 'El proyecto aún no tiene carpeta en el NAS. Créala desde Resumen › Carpeta del proyecto.' });
      const dir = storage.clave(k, SUB_NAS);
      await storage.asegurarCarpeta(dir, { abierta: true });
      const nombre = _nomNas(p) + ' ANOTADO.pdf';
      await storage.guardarArchivo(storage.clave(dir, nombre), datos, { abierto: true });
      if (p.nas_estado !== 'ok') await _copiaNas(p);   /* de paso, el original y las fotos que faltaban */
      else await _copiaFotosNas(p, dir);
      console.log('[planos]', p.id_proyecto, 'PDF anotado al NAS:', nombre, 'por', u.nombre);
      res.json({ ok: true, nombre: SUB_NAS + '/' + nombre });
    } catch (e) { _errSubida(res, e, MAX_MB); }
  });
  app.use('/subir/plano-exportado', (err, req, res, next) => { if (!err) return next(); _errSubida(res, err, MAX_MB); });

  function _tokenDe(req) {
    let t = String(req.get('x-od-token') || '').trim();
    if (!t && typeof ctx._dsCookie === 'function') t = ctx._dsCookie(req, 'od_token');
    return t;
  }

  /* GET /descargar/plano/:idPlano[?modo=ver] y /descargar/plano-foto/:idPlano/:foto. La sesión y Ver en Proyectos ya los
     revisó el middleware de descargas (PERM_DESCARGAS); aquí se revisan otra vez por si el candado está en modo registro. */
  app.get('/descargar/plano/:idPlano', async (req, res) => {
    try {
      const u = _usrReq(req, true);
      if (!u) return res.status(401).type('text').send('Sesión no válida.');
      if (_nivel(u) < 1) return res.status(403).type('text').send('No tienes acceso a Proyectos.');
      const p = _plano(req.params.idPlano);
      const k = _kLocal(p);
      if (!(await storage.existeArchivo(k))) return res.status(404).type('text').send('No encontré el PDF del plano.');
      const nombre = (_nomNas(p) + '.pdf');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'private, max-age=300');
      if (req.query.modo === 'ver') {
        res.type('application/pdf');
        res.set('Content-Disposition', "inline; filename*=UTF-8''" + encodeURIComponent(nombre));
        return res.sendFile(storage.rutaLocal(k));
      }
      return res.download(storage.rutaLocal(k), nombre);
    } catch (e) { res.status(/No encontré/.test(e.message) ? 404 : 500).type('text').send(e.message || String(e)); }
  });
  app.get('/descargar/plano-foto/:idPlano/:foto', async (req, res) => {
    try {
      const u = _usrReq(req, true);
      if (!u) return res.status(401).type('text').send('Sesión no válida.');
      if (_nivel(u) < 1) return res.status(403).type('text').send('No tienes acceso a Proyectos.');
      const p = _plano(req.params.idPlano);
      const f = String(req.params.foto || '');
      if (!RE_FOTO.test(f) || !db.prepare('SELECT 1 FROM proyecto_plano_fotos WHERE id_plano=? AND archivo=?').get(p.id, f)) return res.status(404).type('text').send('No encontré esa foto.');
      const k = _kFotoLocal(p, f);
      if (!(await storage.existeArchivo(k))) return res.status(404).type('text').send('No encontré esa foto.');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'private, max-age=86400');
      res.type(f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
      return res.sendFile(storage.rutaLocal(k));
    } catch (e) { res.status(/No encontré/.test(e.message) ? 404 : 500).type('text').send(e.message || String(e)); }
  });
};
