/* modules/reportes.js — reportes de técnico: alta, fotos, PDF, datos de proyecto y eliminar/restaurar
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const storage = require('../lib/storage');
const { db, siguienteId, stockDe } = require('../db');
const { _ruta } = require('../lib/archivos');
const { hoy } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');
const { nombreMap } = require('../lib/nombres');

module.exports = function cargar(ctx) {
  const { api, direccionesMapa, redondea } = ctx;
  Object.assign(ctx, { minutosTrabajados, _eliminarReporte });   /* funciones (declaradas abajo) */

  /* ===================== REPORTES (técnico) ===================== */
  function nextFolio() {
    const rows = db.prepare('SELECT folio FROM reportes').all();
    let max = 0; rows.forEach(r => { const n = parseInt(String(r.folio).replace('REP-', ''), 10); if (!isNaN(n) && n > max) max = n; });
    return 'REP-' + String(max + 1).padStart(4, '0');
  }
  /* Todo lo que la pantalla de reportes necesita para que el técnico teclee lo
   * menos posible. Cada campo que se manda de más aquí es un campo que él no
   * tiene que llenar con el celular en la mano y el guante puesto. */
  api.getDatosIniciales = (token) => {
    const u = exigir(token);
    const clientes = db.prepare('SELECT * FROM clientes ORDER BY nombre').all()
      .map(c => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, contacto: c.contacto, telefono: c.telefono, correo: c.correo, direccion: c.direccion }));

    const tecnicos = db.prepare("SELECT id,nombre FROM personal WHERE rol='Técnico' ORDER BY nombre").all();

    /* Los proyectos llevan su cliente para que la pantalla pueda filtrarlos:
       al elegir el cliente, casi siempre queda un solo proyecto y se preselecciona.
       Solo abiertos: reportar trabajo contra uno cerrado suele ser un dedazo. */
    const proyectos = db.prepare(`SELECT id,nombre,id_cliente FROM proyectos
                                WHERE estatus='Abierto' ORDER BY fecha_inicio DESC`).all();

    /* Última visita de este técnico: de ahí se puede proponer cliente, dirección
       y tipo de trabajo, porque lo más común es volver al mismo sitio. */
    const ultima = db.prepare(`SELECT id_cliente,direccion,tipo_trabajo,id_proyecto
                             FROM reportes WHERE id_tecnico=? AND COALESCE(eliminado,0)=0 ORDER BY rowid DESC LIMIT 1`).get(u.id) || null;

    return {
      url: '', folio: nextFolio(),
      tecnicos, clientes, direcciones: direccionesMapa(), proyectos,
      materiales: db.prepare('SELECT id,codigo,nombre,unidad FROM materiales WHERE COALESCE(es_servicio,0)=0 ORDER BY nombre').all(),
      /* Quién entró: si es técnico, la pantalla lo preselecciona y ese campo
         deja de existir para él. */
      yo: { id: u.id, nombre: u.nombre, rol: u.rol, esTecnico: tecnicos.some(t => t.id === u.id) },
      ultima
    };
  };
  /* ── Fotos del reporte ──────────────────────────────────────────────
   * La pantalla siempre mandó las fotos en datos.fotos, pero esta función
   * nunca las leía: el técnico las tomaba y se descartaban en silencio.
   * Venía de la migración desde Apps Script, donde se subían a Drive.
   * Ahora se guardan en disco, junto a la base, y en link_fotos queda la
   * lista de rutas en JSON.
   */
  const DIR_FOTOS = storage.rutaLocal('fotos');   /* fase2-storage-v1 */
  const { generarPdfReporte } = require('../pdf-reporte');
  const { generarPdfOrden } = require('../pdf-orden');
  const DIR_PDF = storage.rutaLocal('pdfs');   /* fase2-storage-v1 */
  storage.asegurarCarpetaSync('pdfs');

  /* Agregar columna accesos_json a personal si no existe */
  try { db.exec("ALTER TABLE personal ADD COLUMN accesos_json TEXT"); } catch(e) {}

  const MAX_FOTOS = 12;
  const MAX_BYTES_FOTO = 4 * 1024 * 1024;

  function guardarFotos(folio, fotos) {
    if (!Array.isArray(fotos) || !fotos.length) return [];
    const carpeta = storage.clave('fotos', folio);   /* fase2-storage-v1 */
    storage.asegurarCarpetaSync(carpeta);
    const rutas = [];
    fotos.slice(0, MAX_FOTOS).forEach((f, i) => {
      if (!f || !f.base64) return;
      /* Solo imágenes: el campo viene del navegador y no se puede confiar
         en que traiga lo que dice. */
      const mime = String(f.mime || 'image/jpeg');
      if (!/^image\/(jpeg|jpg|png|webp)$/.test(mime)) return;
      const buf = Buffer.from(f.base64, 'base64');
      if (!buf.length || buf.length > MAX_BYTES_FOTO) return;
      const ext = mime === 'image/png' ? 'png' : (mime === 'image/webp' ? 'webp' : 'jpg');
      /* El nombre lo pone el servidor a partir del folio, nunca el que mandó
         el navegador: un nombre con ../ escribiría fuera de la carpeta. */
      const archivo = String(i + 1) + '.' + ext;
      storage.guardarArchivoSync(storage.clave(carpeta, archivo), buf);
      rutas.push('/fotos/' + folio + '/' + archivo);
    });
    return rutas;
  }

  api.crearReporte = (token, datos) => {
    exigir(token);
    const folio = siguienteId('reporte');

    let rutas = [];
    try {
      rutas = guardarFotos(folio, datos.fotos);
    } catch (e) {
      /* Si el disco falla, el reporte NO se pierde: se guarda sin fotos y se
         avisa. Perder el reporte por una foto sería peor que perder la foto. */
      console.error('[' + folio + '] no se pudieron guardar las fotos:', e.message);
    }

    db.prepare(`INSERT INTO reportes(folio,fecha,id_tecnico,id_cliente,direccion,tipo_trabajo,
                descripcion,estatus,url_pdf,link_fotos,hora_inicio,hora_fin,id_proyecto,fecha_instalacion)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(folio, hoy(), datos.idTecnico, datos.idCliente, datos.direccion, datos.tipoTrabajo,
           datos.descripcion, 'Terminado', '', rutas.length ? JSON.stringify(rutas) : '',
           datos.horaInicio || '', datos.horaFin || '', datos.idProyecto || '',
           /^\d{4}-\d{2}-\d{2}$/.test(String(datos.fechaInstalacion || '')) ? datos.fechaInstalacion : '');

    /* El reparto entre "contra lo cotizado" y "adicional" se decide AQUÍ, no en
       la pantalla: el número de pendiente que vio el técnico se calculó al abrir
       y para cuando guarda ya puede estar viejo — otro técnico pudo reportar el
       mismo material mientras tanto. El servidor es el único que ve el estado
       real en este instante. */
    const ins = db.prepare(`INSERT INTO reporte_materiales(id,folio,id_material,descripcion,cantidad,unidad,adicional)
                          VALUES(?,?,?,?,?,?,?)`);
    const adicionales = [];
    (datos.materiales || []).forEach((m, i) => {
      const desc = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(m.idMaterial) || {}).nombre || '';
      const cant = Number(m.cantidad) || 0;
      let adic = 0;

      if (datos.idProyecto) {
        const meta = pendienteDeMaterial(datos.idProyecto, m.idMaterial);
        adic = redondea(Math.max(0, cant - meta), 2);
        if (adic > 0) adicionales.push({ material: desc || m.idMaterial, cantidad: adic, unidad: m.unidad || '' });
      }
      ins.run('RM-' + folio.replace('REP-', '') + '-' + (i + 1), folio, m.idMaterial, desc, cant, m.unidad, adic);
    });

    /* Existencia negativa: el material reportado se descuenta del inventario
       (stockDe resta reporte_materiales). Si queda en negativo casi siempre es
       una entrada de almacén que nadie capturó. Se avisa al técnico ahí mismo,
       que es cuando alguien puede acordarse de dónde salió. */
    const negativos = [];
    (datos.materiales || []).forEach(m => {
      const s = stockDe(m.idMaterial);
      if (s < 0 && !(db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(m.idMaterial) || {}).es_servicio) {
        const nom = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(m.idMaterial) || {}).nombre || m.idMaterial;
        negativos.push({ material: nom, existencia: redondea(s, 2) });
      }
    });

    /* Genera el PDF del reporte con la marca Orange Domotics. Si algo falla,
       el reporte NO se pierde: queda guardado y el PDF se puede regenerar. */
    let urlPdf = '';
    try {
      generarPdfReporte(db, folio, _ruta('pdfs', folio + '.pdf'));
      urlPdf = '/pdfs/' + folio + '.pdf';
      db.prepare('UPDATE reportes SET url_pdf=? WHERE folio=?').run(urlPdf, folio);
    } catch (e) {
      console.error('[' + folio + '] no se pudo generar el PDF:', e.message);
    }

    return {
      folio, urlPdf,
      fotos: rutas.length, fotosEnviadas: (datos.fotos || []).length,
      adicionales, negativos
    };
  };

  /* Cuánto falta por instalar de un material en un proyecto, AHORA MISMO.
     Se descuenta solo lo que se reportó contra lo cotizado: lo que ya se marcó
     como adicional no consume la meta, porque nunca estuvo prometido. */
  function pendienteDeMaterial(idProyecto, idMaterial) {
    const cot = db.prepare(`
    SELECT COALESCE(SUM(cp.cantidad),0) c
    FROM cotizacion_partidas cp JOIN cotizaciones c2 ON c2.id = cp.id_cotizacion
    WHERE c2.id_proyecto=? AND c2.estatus='Autorizada' AND cp.id_material=?`).get(idProyecto, idMaterial).c;

    /* Sin cotización de por medio, la referencia es lo que se compró para el
       proyecto: instalar lo que se compró no es "adicional". */
    const meta = cot > 0 ? cot : db.prepare(
      'SELECT COALESCE(SUM(cantidad),0) c FROM entradas WHERE id_proyecto=? AND id_material=?')
      .get(idProyecto, idMaterial).c;

    const usada = db.prepare(`
    SELECT COALESCE(SUM(rm.cantidad - COALESCE(rm.adicional,0)),0) c
    FROM reporte_materiales rm JOIN reportes r ON r.folio = rm.folio
    WHERE r.id_proyecto=? AND rm.id_material=? AND COALESCE(r.eliminado,0)=0`).get(idProyecto, idMaterial).c;

    return Math.max(0, meta - usada);
  }

  /* Minutos entre 'HH:MM' y 'HH:MM'. Devuelve null si falta alguna o no
     se entienden; si la salida es menor que la entrada se asume que cruzó
     la medianoche. */
  function minutosTrabajados(ini, fin) {
    const m = t => { const x = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
                     return x ? (+x[1]) * 60 + (+x[2]) : null; };
    const a = m(ini), b = m(fin);
    if (a == null || b == null) return null;
    return b >= a ? b - a : (24 * 60 - a) + b;
  }

  /* Todo lo que cuelga de un proyecto, para llenar el reporte de un solo golpe:
   * su cliente, las direcciones de ese cliente, y sus materiales.
   *
   * Los materiales salen de tres lados y se informan por separado porque
   * significan cosas distintas:
   *   cotizada  → lo que se prometió instalar
   *   comprada  → lo que ya entró al almacén para este proyecto
   *   usada     → lo que los reportes anteriores ya declararon instalado
   * Con eso el técnico ve qué falta por poner, en vez de buscar a ciegas en
   * todo el catálogo.
   */
  api.datosDeProyecto = (token, idProyecto) => {
    exigir(token);
    if (!idProyecto) return null;
    const p = db.prepare('SELECT id,nombre,id_cliente,cliente,direccion FROM proyectos WHERE id=?').get(idProyecto);
    if (!p) return null;

    const cotizado = db.prepare(`
    SELECT cp.id_material, SUM(cp.cantidad) cantidad, MIN(cp.unidad) unidad
    FROM cotizacion_partidas cp JOIN cotizaciones c ON c.id = cp.id_cotizacion
    WHERE c.id_proyecto=? AND c.estatus='Autorizada' AND cp.id_material <> '' AND cp.id_material NOT IN (SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1)
    GROUP BY cp.id_material`).all(idProyecto);

    const comprado = db.prepare(`SELECT id_material, SUM(cantidad) cantidad
                               FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 GROUP BY id_material`).all(idProyecto);

    /* Se separa lo instalado contra lo cotizado de lo adicional: el adicional
       no consume la meta, porque nunca estuvo prometido. */
    const usado = db.prepare(`
    SELECT rm.id_material,
           SUM(rm.cantidad - COALESCE(rm.adicional,0)) contra,
           SUM(COALESCE(rm.adicional,0)) adicional
    FROM reporte_materiales rm JOIN reportes r ON r.folio = rm.folio
    WHERE r.id_proyecto=? AND COALESCE(r.eliminado,0)=0 GROUP BY rm.id_material`).all(idProyecto);

    const mapa = new Map();
    const meter = (id, campo, cant, unidad) => {
      if (!id) return;
      if (!mapa.has(id)) {
        const m = db.prepare('SELECT nombre,unidad FROM materiales WHERE id=?').get(id) || {};
        mapa.set(id, { id, nombre: m.nombre || id, unidad: unidad || m.unidad || '',
                       cotizada: 0, comprada: 0, usada: 0, adicional: 0 });
      }
      mapa.get(id)[campo] += Number(cant) || 0;
    };
    cotizado.forEach(r => meter(r.id_material, 'cotizada', r.cantidad, r.unidad));
    comprado.forEach(r => meter(r.id_material, 'comprada', r.cantidad));
    usado.forEach(r => { meter(r.id_material, 'usada', r.contra); meter(r.id_material, 'adicional', r.adicional); });

    const materiales = [...mapa.values()].map(m => {
      /* Lo pendiente se mide contra lo cotizado; si se compró de más de algo
         que no se cotizó, la referencia es lo comprado. */
      const meta = m.cotizada > 0 ? m.cotizada : m.comprada;
      /* Falta = Cotizado − Instalado − Devuelto */
      m.pendiente = redondea(Math.max(0, meta - m.usada - (m.devuelta || 0)), 2);
      m.instalada = redondea(m.usada + m.adicional, 2);   // lo que de verdad se puso
      return m;
    }).sort((a, b) => b.pendiente - a.pendiente);

    const dirs = db.prepare('SELECT id,etiqueta,direccion FROM direcciones WHERE id_cliente=?').all(p.id_cliente || '');

    return {
      id: p.id, nombre: p.nombre,
      idCliente: p.id_cliente || '', cliente: p.cliente || '',
      direccionProyecto: p.direccion || '',
      direcciones: dirs,
      materiales
    };
  };

  /* Trabajo ejecutado en un proyecto: horas y visitas, NO pesos.
     La mano de obra se cotiza a precio alzado y no hay tarifa por hora, así
     que convertir horas a dinero daría un número que parece exacto y no lo es.
     Se informan en su propia unidad, al lado del monto cotizado. */
  api.trabajoDeProyecto = (token, idProyecto) => {
    exigir(token);
    const filas = db.prepare(`SELECT folio,fecha,id_tecnico,hora_inicio,hora_fin,tipo_trabajo,descripcion
                            FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 ORDER BY fecha, folio`).all(idProyecto);
    const per = nombreMap('personal');
    let minutos = 0, sinHora = 0;
    const visitas = filas.map(r => {
      const min = minutosTrabajados(r.hora_inicio, r.hora_fin);
      if (min == null) sinHora++; else minutos += min;
      return { folio: r.folio, fecha: r.fecha, tecnico: per[r.id_tecnico] || r.id_tecnico,
               horaInicio: r.hora_inicio, horaFin: r.hora_fin,
               horas: min == null ? null : redondea(min / 60, 2),
               tipo: r.tipo_trabajo, descripcion: r.descripcion };
    });
    return { visitas: visitas.length, horas: redondea(minutos / 60, 2), sinHora, filas: visitas };
  };

  /* reportes-eliminar-v1: eliminar un reporte = marcarlo ELIMINADO (no se borra nada). Solo el administrador; los demás piden autorización (solicitudes_anulacion, tipo 'reportes'). */
  (function () {
    const cols = db.prepare('PRAGMA table_info(reportes)').all().map(c => c.name);
    [['eliminado', 'INTEGER DEFAULT 0'], ['eliminado_por', 'TEXT'], ['eliminado_fecha', 'TEXT'], ['motivo_eliminacion', 'TEXT']]
      .forEach(([n, t]) => { if (!cols.includes(n)) db.exec('ALTER TABLE reportes ADD COLUMN ' + n + ' ' + t); });
  })();
  function _repLibreDeCobranza(folio) {
    let l = null; try { l = db.prepare('SELECT id_cobranza FROM cobranza_reportes WHERE folio=?').get(folio); } catch (e) { /* sin cobranza */ }
    if (l) throw new Error('El reporte ' + folio + ' está en la cuenta de cobranza ' + l.id_cobranza + '. Quítalo de esa cuenta antes de eliminarlo.');
  }
  function _eliminarReporte(folio, quien, motivo) {
    _repLibreDeCobranza(folio);
    db.prepare('UPDATE reportes SET eliminado=1, eliminado_por=?, eliminado_fecha=?, motivo_eliminacion=? WHERE folio=?')
      .run(quien, hoy(), String(motivo || '').trim().toUpperCase(), folio);
  }
  api.eliminarReporte = (token, folio, motivo) => {
    const u = exigir(token); folio = String(folio || ''); motivo = String(motivo || '').trim().toUpperCase();
    const r = db.prepare('SELECT folio, COALESCE(eliminado,0) eliminado FROM reportes WHERE folio=?').get(folio);
    if (!r) throw new Error('No encontré el reporte ' + folio + '.');
    if (r.eliminado) throw new Error('El reporte ' + folio + ' ya está eliminado.');
    if (u.accesos.personal) {
      _eliminarReporte(folio, u.id, motivo);
      db.prepare("UPDATE solicitudes_anulacion SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id_orden=? AND tipo='reportes' AND estatus='Pendiente'").run(u.id, hoy(), folio);
      return { ok: true, eliminado: true, folio };
    }
    if (!u.accesos.consultas) throw new Error('No tienes acceso a Consultas.');
    if (!motivo) throw new Error('Escribe el motivo para pedir la eliminación.');
    _repLibreDeCobranza(folio);
    const yaPend = db.prepare("SELECT id FROM solicitudes_anulacion WHERE id_orden=? AND tipo='reportes' AND estatus='Pendiente'").get(folio);
    if (yaPend) return { ok: true, solicitada: true, yaExistia: true, idSolicitud: yaPend.id, folio };
    const id = siguienteId('solicitud');
    db.prepare("INSERT INTO solicitudes_anulacion(id,tipo,id_orden,solicita,fecha,motivo,estatus) VALUES(?, 'reportes', ?, ?, ?, ?, 'Pendiente')").run(id, folio, u.id, hoy(), motivo);
    return { ok: true, solicitada: true, idSolicitud: id, folio };
  };
  api.restaurarReporte = (token, folio) => {
    const u = exigir(token);
    if (!u.accesos.personal) throw new Error('Solo un administrador puede restaurar un reporte.');
    folio = String(folio || '');
    const r = db.prepare('SELECT COALESCE(eliminado,0) eliminado FROM reportes WHERE folio=?').get(folio);
    if (!r) throw new Error('No encontré el reporte ' + folio + '.');
    if (!r.eliminado) throw new Error('El reporte ' + folio + ' no está eliminado.');
    db.prepare('UPDATE reportes SET eliminado=0, eliminado_por=NULL, eliminado_fecha=NULL, motivo_eliminacion=NULL WHERE folio=?').run(folio);
    return { ok: true, restaurado: true, folio };
  };

  Object.assign(ctx, { DIR_FOTOS, DIR_PDF });
};
