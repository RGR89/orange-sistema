/* modules/nas.js — carpeta del proyecto en el NAS (crear, copiar cotizaciones, mandar compras/salidas/facturas)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const path = require('path');
const storage = require('../lib/storage');
const { db } = require('../db');
const { generarPdfReporte } = require('../pdf-reporte');
const { generarPdfOrden } = require('../pdf-orden');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api } = ctx;

  /* ═══ proyecto-carpeta-nas-v1: carpeta del proyecto en el NAS (30/11/2026) ═══
     OPERACION del NAS está montada en el contenedor en /mnt/operacion (Proxmox: /mnt/nas-operacion → mp0).
     Reglas de Rodolfo:
       · Cada cliente es una carpeta en "01 Orange Domotics Operaciones".
       · Si el cliente tiene PROYECTOS, el proyecto nuevo va adentro; si no, va suelto en la carpeta del cliente.
       · Nombre: consecutivo del cliente + ". " + descripción  (22. AUTOMATIZACION DE ILUMINACION LAS CALZADAS).
       · Cliente nuevo: se crea su carpeta y adentro "01. DESCRIPCIÓN".
       · Adentro: 01 COTIZACION (PDF y Excel de las cotizaciones autorizadas) · 02 PROYECTO · 03 COMPRAS · 04 SALIDAS · 05 FACTURAS.
       · La 1a vez de cada cliente se pregunta cuál es su carpeta y se guarda en clientes.carpeta_nas.
     Seguridad: si /mnt/operacion no es un montaje real, NO se crea nada (no se llena el disco del servidor). */
  /* fase2-storage-v1: el montaje y la base del NAS se definen en lib/storage.js (misma variable OD_NAS_MONTAJE, mismo
     valor por omisión). Aquí todo se maneja con claves 'nas/<ruta relativa>'; carpeta_nas en la BD sigue siendo la ruta relativa. */
  const NAS_MONTAJE = storage.NAS_MONTAJE;
  const _nasK = rel => storage.clave('nas', rel);
  const _nasRel = k => String(k).replace(/^nas(\/|$)/, '');
  const NAS_WIN = process.env.OD_NAS_WIN || '\\\\192.168.88.69\\NAS.ORANGE\\OPERACION\\01 Orange Domotics Operaciones';
  const NAS_SUBS = ['01 COTIZACION', '02 REPORTES', '03 COMPRAS', '04 SALIDAS', '05 FACTURAS', '06 PLANOS'];   /* proyectos-planos-v1: 06 PLANOS */   /* proyecto-carpeta-nas-reportes-v1: antes 02 PROYECTO */
  function _nasMigra02(kRaiz) {   /* 02 PROYECTO → 02 REPORTES en las carpetas que ya existían */
    try {
      const vieja = storage.clave(kRaiz, '02 PROYECTO'), nueva = storage.clave(kRaiz, '02 REPORTES');
      if (storage.existeArchivoSync(vieja) && !storage.existeArchivoSync(nueva)) { storage.moverSync(vieja, nueva); console.log('[carpeta-nas] 02 PROYECTO → 02 REPORTES en', _nasRel(kRaiz)); }
    } catch (e) { console.error('[carpeta-nas] renombrar 02:', e.message); }
  }
  (function nasColumnas() {
    for (const t of ['clientes', 'proyectos']) {
      try {
        const cols = db.prepare('PRAGMA table_info(' + t + ')').all().map(c => c.name);
        if (cols.indexOf('carpeta_nas') < 0) db.prepare('ALTER TABLE ' + t + ' ADD COLUMN carpeta_nas TEXT').run();
      } catch (e) { console.error('[carpeta-nas] columna en ' + t + ':', e.message); }
    }
  })();
  /* proyecto-carpeta-nas-permisos-v1: lo que crea el sistema queda abierto a todos los usuarios del NAS
     (fase2-storage-v1: ahora con { abierta: true } / { abierto: true } en las funciones de storage). */
  function _nasMontado() { return storage.nasMontado(); }
  function _nasExige() { if (!_nasMontado()) throw new Error('El NAS no está disponible en este momento (no se ve la carpeta de Operaciones). El proyecto no se afecta; intenta de nuevo más tarde.'); }
  function _nasLimpio(s, max) {
    let t = String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (max) t = t.slice(0, max).trim();
    return t.replace(/[. ]+$/, '');
  }
  function _nasNorm(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
      .replace(/[^A-Z0-9 ]+/g, ' ')
      .replace(/\b(ING|LIC|ARQ|DR|DRA|SR|SRA|SRES|CP|C P|MTRO|MTRA|SA|DE CV|CV|S A|SAPI|SC)\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  /* Nombre sugerido para una carpeta de cliente nueva, al estilo de las que ya hay: "ING. DANIEL DOMINGUEZ" → "Daniel Dominguez" */
  function _nasTitulo(s) {
    const t = String(s || '').replace(/^\s*((ING|LIC|ARQ|DR|DRA|SR|SRA|C\.?\s?P|MTRO|MTRA)\.?\s+)+/i, '').trim();
    const chicas = ['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'E'];
    return _nasLimpio(t.split(/\s+/).map((w, i) => {
      const W = w.toUpperCase();
      if (i > 0 && chicas.indexOf(W) >= 0) return W.toLowerCase();
      return W.charAt(0) + W.slice(1).toLowerCase();
    }).join(' '), 80);
  }
  function _nasDirs(kDir) {
    try {
      return storage.listarSync(kDir, { soloCarpetas: true }).filter(n => !/^[@#.~_$]/.test(n));
    } catch (e) { return []; }
  }
  function _nasDestinoCliente(carpetaCliente) {
    const dir = _nasK(carpetaCliente);
    const subs = _nasDirs(dir);
    const pro = subs.find(n => n.toUpperCase() === 'PROYECTOS');
    const cue = subs.find(n => n.toUpperCase() === 'CUENTAS');
    const dest = pro ? storage.clave(dir, pro) : dir;
    let ultimo = 0;
    _nasDirs(dest).forEach(n => { const m = n.match(/^\s*(\d{1,4})\s*[.\-)]/); if (m) ultimo = Math.max(ultimo, parseInt(m[1], 10)); });
    return { dir, dest, relDest: _nasRel(dest), tieneProyectos: !!pro, tieneCuentas: !!cue, ultimo };
  }
  function _nasConsec(n) { return n < 10 ? '0' + n : String(n); }
  function _nasRutaWin(rel) { return NAS_WIN + (rel ? '\\' + rel.split(path.sep).join('\\') : ''); }
  function _nasProyDe(ref) {
    let idP = ref;
    if (/^COT-/i.test(String(ref || ''))) {
      const c = db.prepare('SELECT id_proyecto FROM cotizaciones WHERE id=?').get(ref);
      idP = c && c.id_proyecto;
      if (!idP) throw new Error('La cotización ' + ref + ' no tiene proyecto.');
    }
    const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idP);
    if (!p) throw new Error('No encontré el proyecto ' + idP);
    const cli = p.id_cliente ? db.prepare('SELECT * FROM clientes WHERE id=?').get(p.id_cliente) : null;
    const cots = db.prepare("SELECT id, descripcion, cliente FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY fecha_alta, id").all(p.id);
    return { p, cli, cots };
  }
  function _nasDescripcion(p, cots) {
    const base = (cots[0] && cots[0].descripcion) || p.nombre || p.id;
    return _nasLimpio(String(base).toUpperCase(), 90) || p.id;
  }
  /* Guarda en 01 COTIZACION el PDF y el Excel de las cotizaciones autorizadas del proyecto que aún no estén. */
  async function _nasCopiaCots(token, rel, cots) {   /* fase2-async-v1 */
    const dest = storage.clave('nas', rel, NAS_SUBS[0]);
    await storage.asegurarCarpeta(dest, { abierta: true });
    const hechos = [], fallas = [];
    for (const c of cots) {
      const yaEsta = (await storage.listar(dest)).some(n => n.toUpperCase().startsWith(c.id.toUpperCase() + ' ') || n.toUpperCase().startsWith(c.id.toUpperCase() + '.'));
      if (yaEsta) continue;
      try {
        await api.exportarCotizacion(token, c.id, 'pdf');      /* genera el Excel y el PDF en cotizaciones/ */
        const nom = _nasLimpio(c.id + ' ' + (c.descripcion || ''), 110);
        for (const ext of ['.pdf', '.xlsx']) {
          const src = storage.clave('cotizaciones', c.id + ext);
          if (await storage.existeArchivo(src)) await storage.copiarArchivo(src, storage.clave(dest, nom + ext), { abierto: true });
        }
        hechos.push(c.id);
      } catch (e) { fallas.push(c.id + ': ' + String(e.message || e).slice(0, 160)); }
    }
    return { hechos, fallas };
  }
  function _nasEstado(p) {
    const rel = p.carpeta_nas || '';
    const r = { proyecto: p.id, montado: _nasMontado(), carpeta: rel || null, rutaWin: rel ? _nasRutaWin(rel) : null, existe: false, subs: [] };
    if (rel && r.montado) {
      const k = _nasK(rel);
      r.existe = storage.existeArchivoSync(k);
      if (r.existe) _nasMigra02(k);
      if (r.existe) r.subs = NAS_SUBS.map(s => {
        let n = null;
        try { n = storage.listarSync(storage.clave(k, s)).filter(x => !/^[@#.~]/.test(x)).length; } catch (e) { n = null; }
        return { nombre: s, archivos: n };
      });
    }
    return r;
  }
  async function _nasCrea(token, p, cots, carpetaCliente, nombreProyecto, u) {   /* fase2-async-v1 */
    _nasExige();
    const cliDir = _nasLimpio(carpetaCliente, 80);
    if (!cliDir) throw new Error('Falta el nombre de la carpeta del cliente.');
    const kCli = _nasK(cliDir);
    if (storage.carpetaDe(kCli) !== 'nas') throw new Error('Nombre de carpeta de cliente no válido.');
    if (!(await storage.existeArchivo(kCli))) await storage.crearCarpeta(kCli, { abierta: true });
    const d = _nasDestinoCliente(cliDir);
    const desc = _nasLimpio(String(nombreProyecto || _nasDescripcion(p, cots)).toUpperCase().replace(/^\s*\d{1,4}\s*[.\-)]\s*/, ''), 90);
    if (!desc) throw new Error('Falta el nombre de la carpeta del proyecto.');
    const nombre = _nasConsec(d.ultimo + 1) + '. ' + desc;
    const kProy = storage.clave(d.dest, nombre);
    if (await storage.existeArchivo(kProy)) throw new Error('Ya existe la carpeta "' + nombre + '".');
    await storage.crearCarpeta(kProy, { abierta: true });
    for (const s of NAS_SUBS) await storage.asegurarCarpeta(storage.clave(kProy, s), { abierta: true });
    const rel = _nasRel(kProy);
    db.prepare('UPDATE proyectos SET carpeta_nas=? WHERE id=?').run(rel, p.id);
    if (p.id_cliente) db.prepare('UPDATE clientes SET carpeta_nas=? WHERE id=?').run(cliDir, p.id_cliente);
    const cop = await _nasCopiaCots(token, rel, cots);
    try { console.log('[carpeta-nas]', p.id, '→', rel, 'por', u && u.nombre); } catch (e) {}
    return Object.assign(_nasEstado(db.prepare('SELECT * FROM proyectos WHERE id=?').get(p.id)), { estado: 'creada', copiadas: cop.hechos, fallas: cop.fallas });
  }
  /* Al autorizar (o desde el proyecto): si ya tiene carpeta, solo guarda las cotizaciones que falten;
     si el cliente ya tiene carpeta conocida, crea la del proyecto sin preguntar; si no, regresa opciones. */
  api.nasPreparar = async (token, ref) => {   /* fase2-async-v1 */
    const u = exigir(token);
    const { p, cli, cots } = _nasProyDe(ref);
    if (!_nasMontado()) return { estado: 'sinNas', proyecto: p.id };
    if (p.carpeta_nas && await storage.existeArchivo(_nasK(p.carpeta_nas))) {
      const cop = await _nasCopiaCots(token, p.carpeta_nas, cots);
      return Object.assign(_nasEstado(p), { estado: 'yaTiene', copiadas: cop.hechos, fallas: cop.fallas });
    }
    const nombreCli = (cli && cli.nombre) || p.cliente || '';
    const guardada = cli && cli.carpeta_nas;
    if (guardada && await storage.existeArchivo(_nasK(guardada))) return _nasCrea(token, p, cots, guardada, null, u);
    const { todas, opciones } = _nasOpcionesCliente(nombreCli);   /* levantamientos-v1: la búsqueda de carpetas parecidas vive en su función */
    return {
      estado: 'elegir', proyecto: p.id, cotizaciones: cots.map(c => c.id), cliente: nombreCli,
      nombreNuevo: _nasTitulo(nombreCli), descripcion: _nasDescripcion(p, cots), opciones, todas, rutaWinBase: NAS_WIN
    };
  };
  /* Carpetas de cliente del NAS que se parecen al nombre (máx. 4) y la lista completa. */
  function _nasOpcionesCliente(nombreCli) {
    const todas = _nasDirs('nas');
    const objetivo = _nasNorm(nombreCli), tk = objetivo.split(' ').filter(x => x.length > 1);
    const opciones = todas.map(n => {
      const nn = _nasNorm(n), t2 = nn.split(' ').filter(x => x.length > 1);
      let sc = 0;
      if (nn && nn === objetivo) sc = 1;
      else if (tk.length && t2.length) {
        const comunes = tk.filter(x => t2.indexOf(x) >= 0).length;
        sc = comunes / Math.max(tk.length, t2.length);
        if (comunes && (objetivo.indexOf(nn) >= 0 || nn.indexOf(objetivo) >= 0)) sc = Math.max(sc, 0.8);
      }
      return { nombre: n, sc };
    }).filter(o => o.sc >= 0.34 && !/^00(\s|\.|-|_|$)/.test(o.nombre)).sort((a, b) => b.sc - a.sc).slice(0, 4)
      .map(o => { const d = _nasDestinoCliente(o.nombre); return { nombre: o.nombre, parecido: Math.round(o.sc * 100), tieneProyectos: d.tieneProyectos, ultimo: d.ultimo }; });
    return { todas, opciones };
  }
  /* Vista previa del destino para una carpeta de cliente (existente o nueva). */
  api.nasDestino = (token, carpetaCliente) => {
    exigir(token); _nasExige();
    const cliDir = _nasLimpio(carpetaCliente, 80);
    if (!cliDir) return { existe: false, consecutivo: '01', relDest: '' };
    const existe = storage.existeArchivoSync(_nasK(cliDir));
    if (!existe) return { existe: false, consecutivo: '01', relDest: cliDir, rutaWin: _nasRutaWin(cliDir) };
    const d = _nasDestinoCliente(cliDir);
    return { existe: true, tieneProyectos: d.tieneProyectos, consecutivo: _nasConsec(d.ultimo + 1), relDest: d.relDest, rutaWin: _nasRutaWin(d.relDest) };
  };
  api.nasCrearCarpeta = async (token, ref, carpetaCliente, nombreProyecto) => {   /* fase2-async-v1 */
    const u = exigir(token);
    const { p, cots } = _nasProyDe(ref);
    if (p.carpeta_nas && _nasMontado() && await storage.existeArchivo(_nasK(p.carpeta_nas)))
      return Object.assign(_nasEstado(p), { estado: 'yaTiene' });
    return _nasCrea(token, p, cots, carpetaCliente, nombreProyecto, u);
  };
  api.nasEstadoProyecto = (token, idProyecto) => {
    exigir(token);
    const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
    if (!p) throw new Error('No encontré el proyecto ' + idProyecto);
    return _nasEstado(p);
  };
  /* /proyecto-carpeta-nas-v1 */
  /* ═══ proyecto-carpeta-nas-mandar-v1: mandar compras, salidas y facturas al NAS con botón (opción A, 30/11/2026) ═══
     Nada se copia solo. En Proyectos › Resumen › "Carpeta en el NAS" la tarjeta dice cuántos documentos del
     sistema no están en el NAS y el botón "Mandar documentos al NAS" abre la lista con palomitas:
       03 COMPRAS  ← PDF de cada orden de entrada del proyecto   (OE-0295 PROVEEDOR.pdf)
       04 SALIDAS  ← PDF de cada orden de salida del proyecto    (OS-0171.pdf)
       05 FACTURAS ← PDF y XML de cada factura del proyecto      (OD-617 Factura de pago total.pdf / .xml)
     "Ya está en el NAS" = en esa subcarpeta hay un archivo que empieza con el folio. No borra nada del NAS. */
  function _nasYaEsta(kDir, clave, ext) {
    try {
      const K = clave.toUpperCase();
      return storage.listarSync(kDir).find(n => { const N = n.toUpperCase(); return (N.startsWith(K + ' ') || N.startsWith(K + '.')) && (!ext || path.extname(N) === ext.toUpperCase()); }) || null;
    } catch (e) { return null; }
  }
  function _nasDocsProyecto(p) {
    const out = [];
    db.prepare("SELECT folio, fecha, tipo_trabajo FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 AND COALESCE(folio,'')<>'' ORDER BY fecha, folio").all(p.id).forEach(r => {   /* proyecto-carpeta-nas-reportes-v1 */
      out.push({ grupo: '02 REPORTES', clave: r.folio, tipo: 'reporte', etiqueta: r.folio + (r.tipo_trabajo ? ' · ' + r.tipo_trabajo : ''), nombre: r.folio, fecha: r.fecha, anulada: false, archivos: [storage.clave('pdfs', String(r.folio).replace(/[^A-Za-z0-9-]/g, '') + '.pdf')] });
    });
    const ent = db.prepare("SELECT id_orden, MAX(id_proveedor) AS prov, MIN(fecha) AS fecha, MIN(COALESCE(anulada,0)) AS anu FROM entradas WHERE id_proyecto=? AND COALESCE(id_orden,'')<>'' AND COALESCE(tipo_entrada,'') NOT LIKE 'Devoluci%' GROUP BY id_orden ORDER BY id_orden").all(p.id);
    ent.forEach(o => {
      let prov = ''; try { const r = o.prov && db.prepare('SELECT nombre FROM proveedores WHERE id=?').get(o.prov); prov = r ? r.nombre : ''; } catch (e) {}
      out.push({ grupo: '03 COMPRAS', clave: o.id_orden, tipo: 'entradas', etiqueta: o.id_orden + (prov ? ' · ' + prov : ''), nombre: o.id_orden + (prov ? ' ' + String(prov).toUpperCase() : ''),
        fecha: o.fecha, anulada: !!o.anu, archivos: [storage.clave('pdfs', o.id_orden + '.pdf')] });
    });
    const sal = db.prepare("SELECT id_orden, MIN(fecha) AS fecha, MIN(COALESCE(anulada,0)) AS anu FROM salidas WHERE id_proyecto=? AND COALESCE(id_orden,'')<>'' GROUP BY id_orden ORDER BY id_orden").all(p.id);
    sal.forEach(o => out.push({ grupo: '04 SALIDAS', clave: o.id_orden, tipo: 'salidas', etiqueta: o.id_orden, nombre: o.id_orden, fecha: o.fecha, anulada: !!o.anu, archivos: [storage.clave('pdfs', o.id_orden + '.pdf')] }));
    db.prepare('SELECT * FROM documentos WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 ORDER BY fecha, id').all(p.id).forEach(f => {
      const folio = ((f.serie ? f.serie + '-' : '') + (f.folio || '')).trim() || String(f.uuid || f.id).slice(0, 8);
      const arch = [];
      [f.archivo_pdf, f.archivo_xml].forEach(a => {
        if (!a) return;
        const c = [storage.clave('facturas', String(f.id_proyecto || '').replace(/[^\w.-]/g, '_'), a)];
        if (f.id_cobranza) c.push(storage.clave('facturas', String(f.id_cobranza).replace(/[^\w.-]/g, '_'), a));
        arch.push(c.find(x => storage.existeArchivoSync(x)) || c[0]);
      });
      out.push({ grupo: '05 FACTURAS', clave: folio, tipo: 'factura', etiqueta: folio + ' · ' + (f.tipo || 'Factura') + (arch.length > 1 ? ' (PDF y XML)' : ''), nombre: folio + ' ' + (f.tipo || 'Factura'), fecha: f.fecha, anulada: false, archivos: arch });
    });
    return out;
  }
  function _nasRaizProyecto(idProyecto) {
    _nasExige();
    const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
    if (!p) throw new Error('No encontré el proyecto ' + idProyecto);
    if (!p.carpeta_nas) throw new Error('El proyecto ' + idProyecto + ' aún no tiene carpeta en el NAS.');
    const raiz = _nasK(p.carpeta_nas);
    if (!storage.existeArchivoSync(raiz)) throw new Error('No encuentro la carpeta del proyecto en el NAS.');
    _nasMigra02(raiz);
    return { p, raiz };
  }
  api.nasPendientes = (token, idProyecto) => {
    exigir(token);
    const { p, raiz } = _nasRaizProyecto(idProyecto);
    const docs = _nasDocsProyecto(p).map(d => {
      const dir = storage.clave(raiz, d.grupo);
      const ya = d.archivos.every(a => !!_nasYaEsta(dir, d.clave, path.extname(a)));
      const hay = d.archivos.length > 0 && d.archivos.every(a => storage.existeArchivoSync(a));
      if (!hay && (d.tipo === 'entradas' || d.tipo === 'salidas')) { try { generarPdfOrden(db, d.tipo, d.clave, storage.rutaLocal(d.archivos[0])); } catch (e) {} }
      if (!hay && d.tipo === 'reporte') { try { generarPdfReporte(db, d.clave, storage.rutaLocal(d.archivos[0])); } catch (e) {} }   /* lo prepara para cuando le den Mandar */
      return { grupo: d.grupo, clave: d.clave, etiqueta: d.etiqueta, fecha: d.fecha, anulada: d.anulada, enNas: ya };
    });
    const porGrupo = {};
    docs.forEach(d => { if (!d.enNas) porGrupo[d.grupo] = (porGrupo[d.grupo] || 0) + 1; });
    return { proyecto: p.id, carpeta: p.carpeta_nas, docs, porGrupo, total: docs.filter(d => !d.enNas).length };
  };
  api.nasMandar = (token, idProyecto, claves) => {
    const u = exigir(token);
    const { p, raiz } = _nasRaizProyecto(idProyecto);
    const quiero = new Set((claves || []).map(String));
    const hechos = [], fallas = [];
    _nasDocsProyecto(p).filter(d => quiero.has(d.grupo + '|' + d.clave)).forEach(d => {
      const dir = storage.clave(raiz, d.grupo);
      try {
        storage.asegurarCarpetaSync(dir, { abierta: true });
        let n = 0;
        d.archivos.forEach(src => {
          const inf = storage.infoSync(src);
          if (!inf) throw new Error('no encuentro el archivo en el sistema' + (d.tipo !== 'factura' ? ' (se está generando, intenta de nuevo en unos segundos)' : ''));
          if (Date.now() - inf.modificadoMs < 3000) throw new Error('el PDF se está generando, intenta de nuevo en unos segundos');
          const ext = path.extname(src);
          const ya = _nasYaEsta(dir, d.clave, ext);
          const dest = storage.clave(dir, ya || (_nasLimpio(d.nombre, 120) + ext));
          storage.copiarArchivoSync(src, dest, { abierto: true }); n++;
        });
        if (n) hechos.push(d.clave);
      } catch (e) { fallas.push(d.clave + ': ' + String(e.message || e).slice(0, 140)); }
    });
    if (hechos.length) console.log('[carpeta-nas]', p.id, 'mandados al NAS por', u && u.nombre, ':', hechos.join(', '));
    return Object.assign(_nasEstado(db.prepare('SELECT * FROM proyectos WHERE id=?').get(p.id)), { hechos, fallas });
  };
  /* /proyecto-carpeta-nas-mandar-v1 */

  /* levantamientos-v1: ayudas del NAS para modules/levantamientos.js (misma convención de carpetas que los proyectos). */
  Object.assign(ctx, { _nas: { NAS_SUBS, NAS_WIN, _nasK, _nasRel, _nasMontado, _nasExige, _nasLimpio, _nasTitulo, _nasDirs,
    _nasDestinoCliente, _nasConsec, _nasRutaWin, _nasOpcionesCliente } });
};
