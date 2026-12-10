/* modules/levantamientos.js — Levantamientos: prospectos y visitas de obra con su carpeta en el NAS (levantamientos-v1, 10/12/2026)
   server.js lo carga en el grupo 2, ANTES de permisos-candado (así el candado envuelve sus funciones como a todas).
   ctx trae api, app y lo que publican los módulos anteriores (ctx._nas lo publica modules/nas.js);
   ctx.X en línea = algo de un módulo posterior (ctx._permRevisaSubida, de permisos-candado).

   Flujo: Nuevo → En levantamiento → En ingeniería → Cotizado (o Descartado).
   NAS: al dar de alta se crea la carpeta de la obra con la MISMA convención que los proyectos (cliente › PROYECTOS si existe ›
   "NN. OBRA") y adentro la subcarpeta Levantamiento. La app es la puerta a esa subcarpeta: lista, sube, sirve en línea
   (PDF e imágenes) o como descarga (DWG, DXF y lo demás) y borra (con Editar).
   Cotizaciones: /app/cotizaciones?lev=LEV-001 llena la cotización con los datos del levantamiento; al guardarla por primera
   vez queda ligada (cotizacion_id) y el levantamiento pasa a Cotizado. Al autorizarla, el proyecto que nace hereda la carpeta
   del levantamiento (carpeta_nas = ruta_nas) y se le agregan las subcarpetas de siempre: no se pierde Levantamiento.

   Permisos (módulo "levantamientos" de permisos_v2): Editar = alta, cambios, estatus, responsable, subir y borrar archivos.
   Ver = consulta; si además es el responsable asignado, sube archivos y anota en la bitácora (el técnico en campo).

   Sembrado en plano (levantamientos-sembrado-v1): sobre cualquier PDF de la subcarpeta se siembran equipos y trazos
   (canalización / ranura) desde la pantalla. levSembradoLeer / levSembradoGuardar guardan el JSON en levantamiento_sembrados
   (coordenadas normalizadas 0 a 1 por página). El PDF sembrado lo arma la pantalla (pdf-lib) y lo sube por
   POST /subir/levantamiento/:id con X-Reemplazar: 1, que solo reemplaza si el nombre termina en "SEMBRADO.pdf".
   Guardar el sembrado pide lo mismo que subir archivos (Editar, o Ver + ser el responsable asignado). */
const path = require('path');
const express = require('express');
const storage = require('../lib/storage');
const { db, siguienteId } = require('../db');
const { hoy, _ahoraMx } = require('../lib/fechas');
const { exigir, validarSesion } = require('../lib/sesion');
const { _S, MAYUS_AL_GUARDAR } = require('../lib/mayusculas');

module.exports = function cargar(ctx) {
  const { api, app, _nas, _permPantalla } = ctx;

  const ESTATUS = ['Nuevo', 'En levantamiento', 'En ingeniería', 'Cotizado', 'Descartado'];
  const LEV_SUB = 'Levantamiento';                  /* subcarpeta de la obra donde viven planos, fotos y PDFs */
  const MAX_MB = Number(process.env.OD_LEV_MAX_MB) || 200;
  /* Nunca se guardan (ejecutables y scripts). Todo lo demás se acepta y lo que no sea PDF o imagen se sirve como descarga. */
  const EXT_PROHIBIDAS = new Set(['.exe', '.bat', '.cmd', '.com', '.msi', '.ps1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.scr', '.dll', '.sh', '.lnk', '.hta', '.html', '.htm']);
  const EN_LINEA = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };

  /* mayúsculas al guardar, como el resto del sistema (el correo no) */
  try {
    const campos = { campos: ['cliente', 'obra', 'direccion', 'ciudad', 'contacto', 'notas', 'requerimientos'] };
    Object.assign(MAYUS_AL_GUARDAR, { levCrear: { 1: campos }, levActualizar: { 2: campos }, levNota: { 2: _S },
      /* levantamientos-sembrado-v1: las notas técnicas de equipos y trazos */
      levSembradoGuardar: { 3: { hijos: { equipos: { campos: ['nota'] }, trazos: { campos: ['nota'] } } } } });
  } catch (e) { console.error('[levantamientos] mayúsculas:', e.message); }

  /* ───────── permisos ───────── */
  function _permV2(u) {
    try { const r = db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(u.id); const q = r && r.permisos_v2 ? JSON.parse(r.permisos_v2) : null; return q && q.m ? q : null; }
    catch (e) { return null; }
  }
  function _esAdmin(u) { return !!(u && u.nivel === 'Administrador total' && u.accesos && u.accesos.personal); }
  /* 0 Sin acceso · 1 Ver · 2 Editar. Sin permisos_v2 (respaldo): va con Cotizaciones. */
  function _nivel(u) {
    if (_esAdmin(u)) return 2;
    const q = _permV2(u);
    if (q) { if (Array.isArray(q.e) && q.e.includes('usuarios')) return 2; const n = Number(q.m.levantamientos); return n === 1 || n === 2 ? n : 0; }
    const a = u.accesos || {};
    if (a.levantamientos !== undefined) return a.levantamientos ? 2 : 0;
    return a.cotizacion ? 2 : 0;
  }
  function _acceso(token, pide) {
    const u = exigir(token), nivel = _nivel(u);
    if (nivel < 1) throw new Error('No tienes acceso a Levantamientos.');
    if (pide === 'editar' && nivel < 2) throw new Error('Tu permiso en Levantamientos es solo de consulta.');
    return { u, nivel };
  }
  function _lev(id) {
    const l = db.prepare('SELECT * FROM levantamientos WHERE id=?').get(String(id == null ? '' : id));
    if (!l) throw new Error('No encontré el levantamiento ' + id + '.');
    return l;
  }
  /* El asignado con Ver también sube archivos y anota; con Editar, cualquiera. */
  function _puedeSubir(a, l) { return a.nivel >= 2 || (!!l.asignado_a && l.asignado_a === a.u.id); }

  /* ───────── bitácora ───────── */
  function _bit(idLev, u, tipo, texto) {
    try { db.prepare('INSERT INTO levantamiento_bitacora(id_levantamiento, fecha, id_personal, tipo, texto) VALUES(?,?,?,?,?)').run(idLev, _ahoraMx(), u ? u.id : '', tipo, String(texto || '').slice(0, 2000)); }
    catch (e) { console.error('[levantamientos] bitácora:', e.message); }
  }
  function _toca(id) { try { db.prepare('UPDATE levantamientos SET actualizado=? WHERE id=?').run(_ahoraMx(), id); } catch (e) { /* nada */ } }
  function _nombres() { const m = {}; db.prepare('SELECT id, nombre FROM personal').all().forEach(p => { m[p.id] = p.nombre; }); return m; }

  /* ───────── NAS ───────── */
  const _kObra = l => _nas._nasK(l.ruta_nas);
  const _kSub = l => storage.clave(_nas._nasK(l.ruta_nas), LEV_SUB);
  function _nasInfo(l) {
    const r = { montado: _nas._nasMontado(), carpeta: l.ruta_nas || null, rutaWin: l.ruta_nas ? _nas._nasRutaWin(l.ruta_nas) : null, existe: false, sub: LEV_SUB };
    if (l.ruta_nas && r.montado) r.existe = storage.existeArchivoSync(_kObra(l));
    return r;
  }
  function _tipoArchivo(ext) {
    if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif', '.bmp', '.tif', '.tiff'].includes(ext)) return 'imagen';
    if (ext === '.pdf') return 'pdf';
    if (['.dwg', '.dxf', '.dwf', '.rvt', '.skp', '.ifc'].includes(ext)) return 'plano';
    if (['.xls', '.xlsx', '.xlsm', '.csv', '.ods'].includes(ext)) return 'excel';
    if (['.doc', '.docx', '.odt', '.txt', '.rtf', '.ppt', '.pptx'].includes(ext)) return 'documento';
    if (['.mp4', '.mov', '.avi', '.m4v', '.3gp'].includes(ext)) return 'video';
    if (['.zip', '.rar', '.7z'].includes(ext)) return 'comprimido';
    return 'otro';
  }
  async function _archivos(l) {
    if (!l.ruta_nas || !_nas._nasMontado()) return [];
    const k = _kSub(l);
    if (!(await storage.existeArchivo(k))) return [];
    const nombres = (await storage.listar(k)).filter(n => !/^[@#.~]/.test(n) && !/^~\$/.test(n) && !/^(thumbs\.db|desktop\.ini)$/i.test(n));
    const out = [];
    for (const n of nombres) {
      const inf = await storage.info(storage.clave(k, n));
      if (!inf || inf.esCarpeta) continue;
      const ext = path.extname(n).toLowerCase();
      out.push({ nombre: n, ext: ext.replace('.', ''), tipo: _tipoArchivo(ext), tamano: inf.tamano, fechaMs: inf.modificadoMs, enLinea: !!EN_LINEA[ext],
        url: '/descargar/levantamiento/' + encodeURIComponent(l.id) + '/' + encodeURIComponent(n) });
    }
    out.sort((a, b) => b.fechaMs - a.fechaMs || a.nombre.localeCompare(b.nombre));
    return out;
  }
  /* Carpeta del cliente que le toca: la que ya se guardó (en el cliente del catálogo o en un levantamiento anterior del
     mismo prospecto) si sigue existiendo; si no, null y la pantalla pregunta (como al autorizar una cotización). */
  function _carpetaClienteConocida(l) {
    const vale = c => !!(c && storage.existeArchivoSync(_nas._nasK(c)));
    if (l.carpeta_cliente && vale(l.carpeta_cliente)) return l.carpeta_cliente;
    if (l.id_cliente) {
      const c = db.prepare('SELECT carpeta_nas FROM clientes WHERE id=?').get(l.id_cliente);
      if (c && vale(c.carpeta_nas)) return c.carpeta_nas;
    }
    const otro = db.prepare("SELECT carpeta_cliente FROM levantamientos WHERE id<>? AND COALESCE(carpeta_cliente,'')<>'' AND ((?<>'' AND id_cliente=?) OR upper(cliente)=upper(?)) ORDER BY id DESC LIMIT 1")
      .get(l.id, l.id_cliente || '', l.id_cliente || '', l.cliente || '');
    if (otro && vale(otro.carpeta_cliente)) return otro.carpeta_cliente;
    return null;
  }
  function _opciones(l) {
    const { todas, opciones } = _nas._nasOpcionesCliente(l.cliente || '');
    return { estado: 'elegir', cliente: l.cliente || '', nombreNuevo: _nas._nasTitulo(l.cliente || ''), opciones, todas, obra: l.obra || '', rutaWinBase: _nas.NAS_WIN };
  }
  /* Crea "<cliente>[/PROYECTOS]/NN. OBRA/Levantamiento". Si ya la tiene, solo asegura la subcarpeta. */
  async function _creaCarpeta(l, carpetaCliente, u) {
    _nas._nasExige();
    if (l.ruta_nas && await storage.existeArchivo(_kObra(l))) {
      await storage.asegurarCarpeta(_kSub(l), { abierta: true });
      return { estado: 'yaTiene' };
    }
    const cliDir = _nas._nasLimpio(carpetaCliente, 80);
    if (!cliDir) throw new Error('Falta el nombre de la carpeta del cliente.');
    const kCli = _nas._nasK(cliDir);
    if (storage.carpetaDe(kCli) !== 'nas') throw new Error('Nombre de carpeta de cliente no válido.');
    if (!(await storage.existeArchivo(kCli))) await storage.crearCarpeta(kCli, { abierta: true });
    const d = _nas._nasDestinoCliente(cliDir);
    const desc = _nas._nasLimpio(String(l.obra || l.id).toUpperCase().replace(/^\s*\d{1,4}\s*[.\-)]\s*/, ''), 90) || l.id;
    const nombre = _nas._nasConsec(d.ultimo + 1) + '. ' + desc;
    const kObra = storage.clave(d.dest, nombre);
    if (await storage.existeArchivo(kObra)) throw new Error('Ya existe la carpeta "' + nombre + '".');
    await storage.crearCarpeta(kObra, { abierta: true });
    await storage.crearCarpeta(storage.clave(kObra, LEV_SUB), { abierta: true });
    const rel = _nas._nasRel(kObra);
    db.prepare('UPDATE levantamientos SET ruta_nas=?, carpeta_cliente=?, actualizado=? WHERE id=?').run(rel, cliDir, _ahoraMx(), l.id);
    if (l.id_cliente) db.prepare("UPDATE clientes SET carpeta_nas=? WHERE id=? AND COALESCE(carpeta_nas,'')=''").run(cliDir, l.id_cliente);
    _bit(l.id, u, 'nas', 'Carpeta creada en el NAS: ' + rel + '/' + LEV_SUB);
    console.log('[levantamientos]', l.id, '→ NAS', rel, 'por', u && u.nombre);
    return { estado: 'creada', carpeta: rel };
  }
  /* Al dar de alta (o desde la ficha): crea si ya se sabe la carpeta del cliente; si no, regresa las opciones. Nunca truena el alta. */
  async function _preparaCarpeta(l, carpetaCliente, u) {
    if (!_nas._nasMontado()) return { estado: 'sinNas' };
    try {
      const cli = carpetaCliente || _carpetaClienteConocida(l);
      if (cli) return await _creaCarpeta(l, cli, u);
      return _opciones(l);
    } catch (e) { return { estado: 'error', error: e.message }; }
  }

  /* ───────── lectura ───────── */
  function _pub(l, nom) {
    return {
      id: l.id, idCliente: l.id_cliente || '', cliente: l.cliente || '', esProspecto: !!l.es_prospecto, obra: l.obra || '', direccion: l.direccion || '',
      ciudad: l.ciudad || '', contacto: l.contacto || '', telefono: l.telefono || '', correo: l.correo || '', estatus: l.estatus || 'Nuevo',
      creadoPor: l.creado_por || '', creadoPorNombre: nom[l.creado_por] || '', asignadoA: l.asignado_a || '', asignadoNombre: nom[l.asignado_a] || '',
      fechaVisita: l.fecha_visita || '', horaVisita: l.hora_visita || '', notas: l.notas || '', requerimientos: l.requerimientos || '',
      rutaNas: l.ruta_nas || '', cotizacionId: l.cotizacion_id || '', idProyecto: l.id_proyecto || '', fechaAlta: l.fecha_alta || '', actualizado: l.actualizado || ''
    };
  }
  api.levListar = (token) => {
    const a = _acceso(token, 'ver');
    const nom = _nombres();
    const levs = db.prepare('SELECT * FROM levantamientos ORDER BY id DESC').all().map(l => _pub(l, nom));
    const personal = db.prepare("SELECT id, nombre, rol FROM personal WHERE COALESCE(estatus,'Activo')='Activo' ORDER BY nombre").all();
    const clientes = a.nivel >= 2 ? db.prepare('SELECT id, nombre, contacto, telefono, correo, direccion FROM clientes ORDER BY nombre').all() : [];
    return { levantamientos: levs, personal, clientes, estatus: ESTATUS, nivel: a.nivel, yo: { id: a.u.id, nombre: a.u.nombre },
      puedeCotizar: !!(a.u.accesos && a.u.accesos.cotizacion), nasMontado: _nas._nasMontado() };
  };
  api.levDetalle = async (token, id) => {
    const a = _acceso(token, 'ver');
    const l = _lev(id), nom = _nombres();
    const bitacora = db.prepare('SELECT * FROM levantamiento_bitacora WHERE id_levantamiento=? ORDER BY id DESC').all(l.id)
      .map(b => ({ id: b.id, fecha: b.fecha, tipo: b.tipo, texto: b.texto, quien: nom[b.id_personal] || '' }));
    let cotizacion = null, proyecto = null;
    if (l.cotizacion_id) {
      const c = db.prepare('SELECT id, estatus, total, moneda, id_proyecto FROM cotizaciones WHERE id=?').get(l.cotizacion_id);
      if (c) cotizacion = { id: c.id, estatus: c.estatus, total: c.total, moneda: c.moneda || 'MXN', idProyecto: c.id_proyecto || '' };
    }
    const idP = l.id_proyecto || (cotizacion && cotizacion.idProyecto) || '';
    if (idP) { const p = db.prepare('SELECT id, nombre, estatus FROM proyectos WHERE id=?').get(idP); if (p) proyecto = p; }
    const nas = _nasInfo(l);
    let archivos = [], errorNas = '';
    try { archivos = await _archivos(l); } catch (e) { errorNas = 'No pude leer la carpeta del NAS: ' + e.message; }
    const sembrados = {};
    try {
      db.prepare('SELECT archivo, equipos, trazos, actualizado FROM levantamiento_sembrados WHERE id_levantamiento=?').all(l.id)
        .forEach(s => { sembrados[s.archivo] = { equipos: s.equipos || 0, trazos: s.trazos || 0, actualizado: s.actualizado || '' }; });
    } catch (e) { console.error('[levantamientos] sembrados:', e.message); }
    return { lev: _pub(l, nom), bitacora, cotizacion, proyecto, nas, archivos, errorNas, sembrados,
      puede: { editar: a.nivel >= 2, subir: _puedeSubir(a, l), borrar: a.nivel >= 2, anotar: _puedeSubir(a, l), cotizar: a.nivel >= 2 && !!(a.u.accesos && a.u.accesos.cotizacion) } };
  };
  api.levArchivos = async (token, id) => {
    _acceso(token, 'ver');
    const l = _lev(id);
    return { nas: _nasInfo(l), archivos: await _archivos(l) };
  };

  /* ───────── escritura ───────── */
  const _txt = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 300);
  function _limpia(d) {
    d = d || {};
    const fv = _txt(d.fechaVisita, 10), hv = _txt(d.horaVisita, 5);
    if (fv && !/^\d{4}-\d{2}-\d{2}$/.test(fv)) throw new Error('La fecha de visita no es válida.');
    if (hv && !/^\d{2}:\d{2}$/.test(hv)) throw new Error('La hora de visita no es válida.');
    const correo = _txt(d.correo, 120).toLowerCase();
    if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) throw new Error('El correo no es válido.');
    return { obra: _txt(d.obra, 150), direccion: _txt(d.direccion, 300), ciudad: _txt(d.ciudad, 80), contacto: _txt(d.contacto, 120),
      telefono: _txt(d.telefono, 60), correo, fecha_visita: fv, hora_visita: hv, notas: _txt(d.notas, 4000), requerimientos: _txt(d.requerimientos, 4000) };
  }
  function _cliente(d) {
    const idC = _txt(d && d.idCliente, 20);
    if (idC) {
      const c = db.prepare('SELECT id, nombre FROM clientes WHERE id=?').get(idC);
      if (!c) throw new Error('No encontré el cliente ' + idC + '.');
      return { id_cliente: c.id, cliente: c.nombre, es_prospecto: 0 };
    }
    const n = _txt(d && d.cliente, 150);
    if (!n) throw new Error('Escribe el cliente o el nombre del prospecto.');
    return { id_cliente: '', cliente: n, es_prospecto: 1 };
  }
  function _persona(id) {
    if (!id) return '';
    const p = db.prepare("SELECT id FROM personal WHERE id=? AND COALESCE(estatus,'Activo')='Activo'").get(String(id));
    if (!p) throw new Error('La persona asignada no existe o está inactiva.');
    return p.id;
  }
  api.levCrear = async (token, d, carpetaCliente) => {
    const { u } = _acceso(token, 'editar');
    const c = _cliente(d), x = _limpia(d);
    if (!x.obra) throw new Error('Escribe el nombre del proyecto u obra.');
    const asignado = _persona(d && d.asignadoA);
    let id;
    db.transaction(() => {
      id = siguienteId('levantamiento');
      db.prepare(`INSERT INTO levantamientos(id, id_cliente, cliente, es_prospecto, obra, direccion, ciudad, contacto, telefono, correo, estatus,
        creado_por, asignado_a, fecha_visita, hora_visita, notas, requerimientos, fecha_alta, actualizado) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, c.id_cliente, c.cliente, c.es_prospecto, x.obra, x.direccion, x.ciudad, x.contacto, x.telefono, x.correo, 'Nuevo',
          u.id, asignado, x.fecha_visita, x.hora_visita, x.notas, x.requerimientos, hoy(), _ahoraMx());
    })();
    _bit(id, u, 'alta', 'Alta del levantamiento' + (asignado ? ' · responsable: ' + (_nombres()[asignado] || asignado) : ''));
    const nas = await _preparaCarpeta(_lev(id), carpetaCliente, u);
    return Object.assign(await api.levDetalle(token, id), { nasAlta: nas });
  };
  api.levActualizar = async (token, id, d) => {
    const { u } = _acceso(token, 'editar');
    const l = _lev(id), c = _cliente(d), x = _limpia(d);
    if (!x.obra) throw new Error('Escribe el nombre del proyecto u obra.');
    db.prepare(`UPDATE levantamientos SET id_cliente=?, cliente=?, es_prospecto=?, obra=?, direccion=?, ciudad=?, contacto=?, telefono=?, correo=?,
      fecha_visita=?, hora_visita=?, notas=?, requerimientos=?, actualizado=? WHERE id=?`)
      .run(c.id_cliente, c.cliente, c.es_prospecto, x.obra, x.direccion, x.ciudad, x.contacto, x.telefono, x.correo, x.fecha_visita, x.hora_visita,
        x.notas, x.requerimientos, _ahoraMx(), l.id);
    if (c.id_cliente && l.carpeta_cliente) db.prepare("UPDATE clientes SET carpeta_nas=? WHERE id=? AND COALESCE(carpeta_nas,'')=''").run(l.carpeta_cliente, c.id_cliente);
    _bit(l.id, u, 'datos', 'Datos generales actualizados');
    return api.levDetalle(token, l.id);
  };
  api.levCambiarEstatus = async (token, id, estatus) => {
    const { u } = _acceso(token, 'editar');
    const l = _lev(id);
    if (ESTATUS.indexOf(estatus) < 0) throw new Error('Estatus no válido: ' + estatus);
    if (estatus !== l.estatus) {
      db.prepare('UPDATE levantamientos SET estatus=?, actualizado=? WHERE id=?').run(estatus, _ahoraMx(), l.id);
      _bit(l.id, u, 'estatus', 'Estatus: ' + (l.estatus || 'Nuevo') + ' → ' + estatus);
    }
    return api.levDetalle(token, l.id);
  };
  api.levAsignar = async (token, id, idPersonal) => {
    const { u } = _acceso(token, 'editar');
    const l = _lev(id), nuevo = _persona(idPersonal);
    if (nuevo !== (l.asignado_a || '')) {
      db.prepare('UPDATE levantamientos SET asignado_a=?, actualizado=? WHERE id=?').run(nuevo, _ahoraMx(), l.id);
      _bit(l.id, u, 'asignado', nuevo ? 'Responsable: ' + (_nombres()[nuevo] || nuevo) : 'Sin responsable asignado');
    }
    return api.levDetalle(token, l.id);
  };
  api.levNota = async (token, id, texto) => {
    const a = _acceso(token, 'ver');
    const l = _lev(id);
    if (!_puedeSubir(a, l)) throw new Error('Solo el responsable asignado o quien tiene Editar en Levantamientos puede anotar.');
    const t = _txt(texto, 2000);
    if (!t) throw new Error('Escribe la nota.');
    _bit(l.id, a.u, 'nota', t); _toca(l.id);
    return api.levDetalle(token, l.id);
  };
  api.levNasOpciones = (token, id) => {
    _acceso(token, 'editar');
    const l = _lev(id);
    if (!_nas._nasMontado()) return { estado: 'sinNas' };
    const conocida = _carpetaClienteConocida(l);
    return Object.assign(_opciones(l), { conocida });
  };
  api.levCrearCarpeta = async (token, id, carpetaCliente) => {
    const { u } = _acceso(token, 'editar');
    const l = _lev(id);
    const r = await _creaCarpeta(l, carpetaCliente || _carpetaClienteConocida(l), u);
    return Object.assign(await api.levDetalle(token, l.id), { nasAlta: r });
  };
  api.levEliminarArchivo = async (token, id, nombre) => {
    const { u } = _acceso(token, 'editar');
    const l = _lev(id);
    _nas._nasExige();
    const k = _claveArchivo(l, nombre);
    if (!k || !(await storage.existeArchivo(k))) throw new Error('Ese archivo ya no está en la carpeta.');
    const inf = await storage.info(k);
    if (!inf || inf.esCarpeta) throw new Error('Solo se borran archivos.');
    await storage.eliminarArchivo(k);
    _bit(l.id, u, 'archivo', 'Archivo borrado: ' + path.basename(String(nombre)));
    _toca(l.id);
    return { nas: _nasInfo(l), archivos: await _archivos(l) };
  };
  /* Para el cotizador: los datos con los que se llena la cotización nueva. */
  api.levParaCotizacion = (token, id) => {
    _acceso(token, 'ver');
    const l = _lev(id);
    return { id: l.id, idCliente: l.id_cliente || '', cliente: l.cliente || '', atencion: l.contacto || '', ciudad: l.ciudad || '',
      descripcion: l.obra || '', cotizacionId: l.cotizacion_id || '', estatus: l.estatus || '' };
  };

  /* clave del archivo dentro de Levantamiento: solo el nombre, nunca subcarpetas ni '..' */
  function _claveArchivo(l, nombre) {
    if (!l.ruta_nas) return null;
    const n = path.basename(String(nombre || ''));
    if (!n || n === '.' || n === '..' || n !== String(nombre || '')) return null;
    return storage.clave(_kSub(l), n);
  }

  /* ───────── sembrado en plano (levantamientos-sembrado-v1) ───────── */
  const SEM_MAX_BYTES = 4 * 1024 * 1024;
  const _num = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
  const _id = v => String(v == null ? '' : v).replace(/[^\w.-]/g, '').slice(0, 40);
  const _nota = v => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 500);
  /* Solo pasan los campos conocidos y números dentro de rango: lo que guarda la BD es siempre un sembrado válido. */
  function _limpiaSembrado(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('El sembrado no tiene el formato esperado.');
    const equipos = (Array.isArray(d.equipos) ? d.equipos : []).slice(0, 5000).map(e => ({
      id: _id(e && e.id), tipo: _id(e && e.tipo), pag: Math.round(_num(e && e.pag, 1, 9999, 1)), x: _num(e && e.x, 0, 1, 0.5), y: _num(e && e.y, 0, 1, 0.5),
      rot: Math.round(_num(e && e.rot, -360, 360, 0)), num: Math.round(_num(e && e.num, 0, 9999, 0)), nota: _nota(e && e.nota)
    })).filter(e => e.id && e.tipo);
    const trazos = (Array.isArray(d.trazos) ? d.trazos : []).slice(0, 2000).map(t => ({
      id: _id(t && t.id), tipo: t && t.tipo === 'ranura' ? 'ranura' : 'canal', pag: Math.round(_num(t && t.pag, 1, 9999, 1)),
      color: /^#[0-9a-f]{6}$/i.test(String(t && t.color)) ? String(t.color) : '', grosor: _num(t && t.grosor, 0.2, 12, 2),
      num: Math.round(_num(t && t.num, 0, 9999, 0)), nota: _nota(t && t.nota),
      pts: (Array.isArray(t && t.pts) ? t.pts : []).slice(0, 5000).map(p => [_num(p && p[0], 0, 1, 0), _num(p && p[1], 0, 1, 0)])
    })).filter(t => t.id && t.pts.length >= 2);
    return { v: 1, tamIcono: _num(d.tamIcono, 0.3, 4, 1), equipos, trazos };
  }
  function _archivoPdf(l, archivo) {
    const k = _claveArchivo(l, archivo);
    if (!k) throw new Error('Nombre de archivo no válido.');
    if (path.extname(String(archivo)).toLowerCase() !== '.pdf') throw new Error('El sembrado solo se hace sobre archivos PDF.');
    return k;
  }
  api.levSembradoLeer = async (token, id, archivo) => {
    const a = _acceso(token, 'ver');
    const l = _lev(id);
    _archivoPdf(l, archivo);
    const r = db.prepare('SELECT * FROM levantamiento_sembrados WHERE id_levantamiento=? AND archivo=?').get(l.id, String(archivo));
    let datos = null;
    if (r && r.datos) { try { datos = JSON.parse(r.datos); } catch (e) { datos = null; } }
    const nom = r && r.actualizado_por ? (_nombres()[r.actualizado_por] || '') : '';
    return { datos, version: r ? r.version || 0 : 0, actualizado: r ? r.actualizado || '' : '', quien: nom, puedeEditar: _puedeSubir(a, l) };
  };
  /* versionBase = la versión que tenía la pantalla al abrir o al guardar la última vez. Si otro guardó en medio, regresa
     { conflicto:true } sin guardar (la pantalla pregunta). forzar = guardar de todos modos. */
  api.levSembradoGuardar = async (token, id, archivo, datos, versionBase, forzar) => {
    const a = _acceso(token, 'ver');
    const l = _lev(id);
    if (!_puedeSubir(a, l)) throw new Error('Solo el responsable asignado o quien tiene Editar en Levantamientos puede sembrar en el plano.');
    const k = _archivoPdf(l, archivo);
    if (_nas._nasMontado() && !(await storage.existeArchivo(k))) throw new Error('Ese PDF ya no está en la carpeta del levantamiento.');
    const limpio = _limpiaSembrado(datos);
    const json = JSON.stringify(limpio);
    if (Buffer.byteLength(json) > SEM_MAX_BYTES) throw new Error('El sembrado es demasiado grande para guardarse (más de 4 MB).');
    const nombre = String(archivo);
    let res = null;
    db.transaction(() => {
      const r = db.prepare('SELECT id, version, actualizado, actualizado_por FROM levantamiento_sembrados WHERE id_levantamiento=? AND archivo=?').get(l.id, nombre);
      const ver = r ? r.version || 0 : 0;
      if (!forzar && versionBase != null && Number(versionBase) !== ver) {
        res = { conflicto: true, version: ver, actualizado: r ? r.actualizado || '' : '', quien: r ? (_nombres()[r.actualizado_por] || '') : '' };
        return;
      }
      const ahora = _ahoraMx();
      if (r) db.prepare('UPDATE levantamiento_sembrados SET datos=?, version=?, equipos=?, trazos=?, actualizado=?, actualizado_por=? WHERE id=?')
        .run(json, ver + 1, limpio.equipos.length, limpio.trazos.length, ahora, a.u.id, r.id);
      else db.prepare('INSERT INTO levantamiento_sembrados(id_levantamiento, archivo, datos, version, equipos, trazos, creado, actualizado, actualizado_por) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(l.id, nombre, json, 1, limpio.equipos.length, limpio.trazos.length, ahora, ahora, a.u.id);
      res = { ok: true, version: ver + 1, actualizado: ahora, nuevo: !r, equipos: limpio.equipos.length, trazos: limpio.trazos.length };
    })();
    if (res && res.nuevo) { _bit(l.id, a.u, 'sembrado', 'Sembrado en plano iniciado sobre ' + nombre); _toca(l.id); }
    return res;
  };

  /* ───────── cotizaciones ───────── */
  /* La primera vez que se guarda una cotización que viene de un levantamiento (d.idLevantamiento), queda ligada. */
  const _baseGuardarCot = api.guardarCotizacion;
  api.guardarCotizacion = (token, d, ...resto) => {
    const idLev = d && d.idLevantamiento ? String(d.idLevantamiento).toUpperCase() : '';
    const esNueva = !(d && d.id);
    const r = _baseGuardarCot(token, d, ...resto);
    if (idLev && esNueva && r && r.id) {
      try {
        const l = db.prepare('SELECT * FROM levantamientos WHERE id=?').get(idLev);
        if (l && !l.cotizacion_id) {
          const u = validarSesion(token);
          db.prepare(`UPDATE levantamientos SET cotizacion_id=?, estatus=CASE WHEN estatus='Descartado' THEN estatus ELSE 'Cotizado' END,
            id_cliente=CASE WHEN COALESCE(id_cliente,'')='' THEN ? ELSE id_cliente END, es_prospecto=CASE WHEN ?<>'' THEN 0 ELSE es_prospecto END, actualizado=? WHERE id=?`)
            .run(r.id, r.id_cliente || '', r.id_cliente || '', _ahoraMx(), l.id);
          if (r.id_cliente && l.carpeta_cliente) db.prepare("UPDATE clientes SET carpeta_nas=? WHERE id=? AND COALESCE(carpeta_nas,'')=''").run(l.carpeta_cliente, r.id_cliente);
          _bit(l.id, u, 'cotizacion', 'Cotización ' + r.id + ' generada' + (l.estatus !== 'Descartado' && l.estatus !== 'Cotizado' ? ' · estatus: Cotizado' : ''));
          r.idLevantamiento = l.id;
        }
      } catch (e) { console.error('[levantamientos] ligar cotización:', e.message); }
    }
    return r;
  };
  /* El proyecto hereda la carpeta del levantamiento (si aún no tiene una): carpeta_nas = ruta_nas y las subcarpetas de siempre. */
  async function _heredaCarpeta(idProyecto, u) {
    try {
      if (!idProyecto) return;
      const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
      if (!p) return;
      const l = db.prepare("SELECT l.* FROM levantamientos l JOIN cotizaciones c ON c.id = l.cotizacion_id WHERE c.id_proyecto=? ORDER BY l.id LIMIT 1").get(p.id);
      if (!l) return;
      if (!l.id_proyecto) db.prepare('UPDATE levantamientos SET id_proyecto=? WHERE id=?').run(p.id, l.id);
      if (p.carpeta_nas || !l.ruta_nas || !_nas._nasMontado()) return;
      const k = _kObra(l);
      if (!(await storage.existeArchivo(k))) return;
      for (const s of _nas.NAS_SUBS) await storage.asegurarCarpeta(storage.clave(k, s), { abierta: true });
      db.prepare("UPDATE proyectos SET carpeta_nas=? WHERE id=? AND COALESCE(carpeta_nas,'')=''").run(l.ruta_nas, p.id);
      if (p.id_cliente && l.carpeta_cliente) db.prepare("UPDATE clientes SET carpeta_nas=? WHERE id=? AND COALESCE(carpeta_nas,'')=''").run(l.carpeta_cliente, p.id_cliente);
      _bit(l.id, u, 'proyecto', 'El proyecto ' + p.id + ' usa la carpeta del levantamiento: ' + l.ruta_nas);
      console.log('[levantamientos]', p.id, 'hereda la carpeta de', l.id, '→', l.ruta_nas);
    } catch (e) { console.error('[levantamientos] heredar carpeta:', e.message); }
  }
  function _proyDeRef(ref) {
    try {
      if (/^COT-/i.test(String(ref || ''))) { const c = db.prepare('SELECT id_proyecto FROM cotizaciones WHERE id=?').get(ref); return c && c.id_proyecto; }
      return ref;
    } catch (e) { return null; }
  }
  const _baseEstatusCot = api.cambiarEstatusCotizacion;
  api.cambiarEstatusCotizacion = (token, id, estatus, ...resto) => {
    const despues = async (x) => {
      if (estatus === 'Autorizada') {
        const c = db.prepare('SELECT id_proyecto FROM cotizaciones WHERE id=?').get(id);
        if (c && c.id_proyecto) await _heredaCarpeta(c.id_proyecto, validarSesion(token));
      }
      return x;
    };
    const r = _baseEstatusCot(token, id, estatus, ...resto);
    return (r && typeof r.then === 'function') ? r.then(despues) : despues(r);
  };
  for (const fn of ['nasPreparar', 'nasCrearCarpeta', 'nasEstadoProyecto']) {
    const base = api[fn];
    if (typeof base !== 'function') { console.error('[levantamientos] no existe api.' + fn); continue; }
    api[fn] = async (token, ref, ...resto) => {
      await _heredaCarpeta(_proyDeRef(ref), validarSesion(token));
      return base(token, ref, ...resto);
    };
  }

  /* ───────── archivos: subir y servir ───────── */
  /* POST /subir/levantamiento/:id  (cuerpo = el archivo tal cual; encabezados X-Od-Token y X-Nombre con el nombre en encodeURIComponent) */
  app.post('/subir/levantamiento/:id', express.raw({ type: () => true, limit: MAX_MB + 'mb' }), async (req, res) => {
    try {
      let t = String(req.get('x-od-token') || '').trim();
      if (!t) t = ctx._dsCookie(req, 'od_token');
      const u = t ? validarSesion(t) : null;
      if (!u) return res.status(401).json({ __error: 'Sesión no válida. Inicia sesión de nuevo.' });
      const nivel = _nivel(u);
      if (nivel < 1) return res.status(403).json({ __error: 'No tienes acceso a Levantamientos.' });
      const l = _lev(req.params.id);
      const a = { u, nivel };
      const asignado = nivel < 2 && _puedeSubir(a, l);
      if (!_puedeSubir(a, l)) return res.status(403).json({ __error: 'Solo el responsable asignado o quien tiene Editar en Levantamientos puede subir archivos.' });
      const fallo = typeof ctx._permRevisaSubida === 'function' ? ctx._permRevisaSubida(u, '/subir/levantamiento', ['levantamientos'], asignado ? 'ver' : 'editar', _permPantalla(req)) : '';
      if (fallo) return res.status(403).json({ __error: fallo });
      _nas._nasExige();
      if (!l.ruta_nas || !(await storage.existeArchivo(_kObra(l)))) return res.status(409).json({ __error: 'El levantamiento aún no tiene carpeta en el NAS. Créala primero desde la ficha.' });
      let nombre = '';
      try { nombre = decodeURIComponent(String(req.get('x-nombre') || '')); } catch (e) { nombre = ''; }
      nombre = path.basename(nombre.replace(/\\/g, '/'));
      const ext = path.extname(nombre).toLowerCase();
      let base = _nas._nasLimpio(path.basename(nombre, path.extname(nombre)), 140);
      if (!base) base = 'ARCHIVO ' + Date.now();
      if (EXT_PROHIBIDAS.has(ext)) return res.status(415).json({ __error: 'No se aceptan archivos ' + ext + ' (ejecutables o páginas web).' });
      const datos = req.body;
      if (!Buffer.isBuffer(datos) || !datos.length) return res.status(400).json({ __error: 'No llegó el archivo (o está vacío).' });
      await storage.asegurarCarpeta(_kSub(l), { abierta: true });
      /* levantamientos-sembrado-v1: el PDF sembrado se reemplaza (mismo nombre) en lugar de crear "(2)", "(3)"… */
      const reemplaza = String(req.get('x-reemplazar') || '') === '1' && ext === '.pdf' && /SEMBRADO$/i.test(base);
      let final = base + ext, n = 2;
      const yaEstaba = reemplaza && await storage.existeArchivo(storage.clave(_kSub(l), final));
      if (!reemplaza) while (await storage.existeArchivo(storage.clave(_kSub(l), final))) final = base + ' (' + (n++) + ')' + ext;
      await storage.guardarArchivo(storage.clave(_kSub(l), final), datos, { abierto: true });
      _bit(l.id, u, 'archivo', (yaEstaba ? 'Archivo reemplazado: ' : 'Archivo subido: ') + final);
      _toca(l.id);
      console.log('[levantamientos]', l.id, 'subió', final, '(' + datos.length + ' bytes) por', u.nombre);
      res.json({ ok: true, nombre: final, archivos: await _archivos(_lev(l.id)) });
    } catch (e) {
      const tam = e && (e.type === 'entity.too.large' || e.status === 413);
      res.status(tam ? 413 : 500).json({ __error: tam ? 'El archivo pasa de ' + MAX_MB + ' MB.' : (e.message || String(e)) });
    }
  });
  /* Errores del lector de cuerpo (archivo demasiado grande) en JSON, para que la pantalla los muestre. */
  app.use('/subir/levantamiento', (err, req, res, next) => {
    if (!err) return next();
    const tam = err.type === 'entity.too.large' || err.status === 413;
    res.status(tam ? 413 : 400).json({ __error: tam ? 'El archivo pasa de ' + MAX_MB + ' MB.' : err.message });
  });
  /* GET /descargar/levantamiento/:id/:archivo[?modo=ver]. La sesión y el permiso Ver ya los revisó el middleware de descargas
     (permisos-fase2-v1 + PERM_DESCARGAS); aquí se revisan otra vez por si el candado está en modo registro.
     PDF e imágenes con ?modo=ver se sirven "inline" (visor dentro de la app); lo demás siempre como descarga. */
  app.get('/descargar/levantamiento/:id/:archivo', async (req, res) => {
    try {
      let t = req.query ? req.query.t : '';
      if (Array.isArray(t)) t = t[0];
      t = String(t || '').trim() || ctx._dsCookie(req, 'od_token');
      const u = t ? validarSesion(t) : null;
      if (!u) return res.status(401).type('text').send('Sesión no válida.');
      if (_nivel(u) < 1) return res.status(403).type('text').send('No tienes acceso a Levantamientos.');
      const l = _lev(req.params.id);
      if (!_nas._nasMontado()) return res.status(503).type('text').send('El NAS no está disponible en este momento.');
      const k = _claveArchivo(l, req.params.archivo);
      const inf = k ? await storage.info(k) : null;
      if (!inf || inf.esCarpeta) return res.status(404).type('text').send('No encontré ese archivo en la carpeta del levantamiento.');
      const nombre = path.basename(k), ext = path.extname(nombre).toLowerCase();
      const enLinea = req.query.modo === 'ver' && !!EN_LINEA[ext];
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'private, max-age=120');
      if (enLinea) {
        res.type(EN_LINEA[ext]);
        res.set('Content-Disposition', "inline; filename*=UTF-8''" + encodeURIComponent(nombre));
        return res.sendFile(storage.rutaLocal(k));
      }
      return res.download(storage.rutaLocal(k), nombre);
    } catch (e) { res.status(500).type('text').send(e.message || String(e)); }
  });
};
