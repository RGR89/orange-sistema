/* modules/consultas.js — módulo Consultas: resúmenes, detalle de reportes/cotizaciones y Excel SAT
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const path = require('path');
const storage = require('../lib/storage');
const { db, stockDe } = require('../db');
const { _ruta } = require('../lib/archivos');
const { execFileP, _enColaDocs } = require('../lib/documentos');
const { exigir } = require('../lib/sesion');
const { nombreMap } = require('../lib/nombres');
const RAIZ = path.join(__dirname, '..');   /* carpeta del sistema (antes __dirname en server.js) */

module.exports = function cargar(ctx) {
  const { api, redondea, _catUS, minutosTrabajados } = ctx;

  /* ===================== CONSULTAS =====================
   *
   * Consultas tenía siete tipos y cuatro de ellos —clientes, personal,
   * proveedores e inventario— eran una copia de una pantalla que ya existe.
   * Quedan los tres que no tienen otro dueño:
   *
   *   · reportes de servicio  — reportes.html solo CAPTURA. Hasta ahora no
   *     había ninguna pantalla en todo el sistema que enseñara un reporte
   *     terminado, con sus horas, su material y sus fotos.
   *   · órdenes de entrada    — 512 renglones que solo se ven aquí
   *   · órdenes de salida     — 206 renglones que solo se ven aquí
   *
   * Las órdenes se devuelven AGRUPADAS por folio. Una compra de 27 piezas es
   * un documento, no 27 renglones sueltos: verla partida era justo lo que
   * hacía inservible la tabla anterior.
   */


  /* Lo que necesita la lista de las tres secciones, de un solo viaje. El
   * detalle de cada documento se pide aparte, al hacer clic: traer los 718
   * renglones de una vez para que el 99% no se vea es tráfico regalado. */
  api.consultasResumen = (token) => {
    const u = exigir(token);
    if (!u.accesos.consultas) throw new Error('No tienes acceso a Consultas.');
    const vePrecios = !!(u.accesos && u.accesos.cotizacion);
    const per = nombreMap('personal'), cli = nombreMap('clientes'), prov = nombreMap('proveedores');
    const pry = {}; db.prepare('SELECT id,nombre FROM proyectos').all().forEach(p => pry[p.id] = p.nombre);

    /* ── Reportes ── */
    const conMat = {};
    try {
      db.prepare(`SELECT folio, COUNT(*) n, SUM(CASE WHEN COALESCE(adicional,0)>0 THEN 1 ELSE 0 END) adic
                FROM reporte_materiales GROUP BY folio`).all()
        .forEach(r => conMat[r.folio] = { n: r.n, adic: r.adic });
    } catch (e) { /* base vieja */ }

    const todosRep = db.prepare('SELECT * FROM reportes ORDER BY fecha DESC, rowid DESC').all().map(r => {
      const m = conMat[r.folio] || { n: 0, adic: 0 };
      return {
        folio: r.folio, fecha: r.fecha,
        tecnico: per[r.id_tecnico] || r.id_tecnico || '',
        cliente: cli[r.id_cliente] || r.id_cliente || '',
        tipo: r.tipo_trabajo || '', estatus: r.estatus || '',
        proyecto: r.id_proyecto ? (pry[r.id_proyecto] || r.id_proyecto) : '',
        minutos: minutosTrabajados(r.hora_inicio, r.hora_fin),
        materiales: m.n, conAdicional: m.adic > 0,
        tienePdf: !!String(r.url_pdf || ''),
        fotos: contarFotos(r), eliminado: !!r.eliminado
      };
    });
    const reportes = todosRep.filter(r => !r.eliminado);   /* reportes-eliminar-v1 */
    const reportesEliminados = u.accesos.personal ? todosRep.filter(r => r.eliminado) : [];

    /* ── Órdenes ── */
    const agrupa = (tabla) => {
      const esE = tabla === 'entradas';
      const col = esE ? 'id_proveedor' : 'id_cliente';
      const nom = esE ? prov : cli;
      const costo = esE ? 'SUM(CASE WHEN COALESCE(costo,0)=0 THEN 1 ELSE 0 END) sinCosto,' : '';
      return db.prepare(`
      SELECT id_orden, MIN(fecha) fecha, COUNT(*) renglones, SUM(cantidad) piezas,
             ${costo} MAX(${col}) contraparte, MAX(registro) registro, MAX(id_proyecto) id_proyecto,
             MAX(COALESCE(anulada,0)) anulada
      FROM ${tabla} WHERE COALESCE(id_orden,'')<>''
      GROUP BY id_orden ORDER BY fecha DESC, id_orden DESC`).all().map(r => ({
          orden: r.id_orden, fecha: r.fecha, anulada: !!r.anulada,
          renglones: r.renglones, piezas: redondea(r.piezas, 2),
          contraparte: nom[r.contraparte] || r.contraparte || '',
          registro: per[r.registro] || r.registro || '',
          proyecto: r.id_proyecto ? (pry[r.id_proyecto] || r.id_proyecto) : '',
          /* Sin permiso de precios no viaja ni la cuenta de renglones sin costo:
             saber cuántos faltan ya es información de compras. */
          sinCosto: (esE && vePrecios) ? r.sinCosto : null
        }));
    };

    /* Para el admin: cuántas solicitudes de anulación están pendientes. */
    let solicitudesPendientes = 0;
    try {
      if (u.accesos.personal) {
        solicitudesPendientes = db.prepare("SELECT COUNT(*) c FROM solicitudes_anulacion WHERE estatus='Pendiente'").get().c;
      }
    } catch (e) {}

    return { vePrecios, reportes, reportesEliminados, entradas: agrupa('entradas'), salidas: agrupa('salidas'),
             esAdmin: !!u.accesos.personal, solicitudesPendientes };
  };

  /* Cuántas fotos trae un reporte. link_fotos guarda o una liga vieja de Drive
   * (de la época de Apps Script) o la lista de archivos que ahora se escriben
   * en /fotos. Se distinguen porque la nueva es un JSON. */
  function contarFotos(r) {
    const v = String(r.link_fotos || '').trim();
    if (!v) return 0;
    try { const a = JSON.parse(v); return Array.isArray(a) ? a.length : 0; }
    catch (e) { return 0; }   /* liga de Drive: no se puede contar desde aquí */
  }

  api.detalleReporte = (token, folio) => {
    const u = exigir(token);
    if (!(u.accesos.consultas || u.accesos.proyectos)) throw new Error('No tienes acceso a Consultas ni a Proyectos.');
    const r = db.prepare('SELECT * FROM reportes WHERE folio=?').get(String(folio || ''));
    if (!r) throw new Error('No encontré el reporte ' + folio);
    /* Sin acceso a Consultas, solo los reportes que están ligados a un proyecto. */
    if (!u.accesos.consultas && !r.id_proyecto) throw new Error('No tienes acceso a Consultas.');
    const per = nombreMap('personal'), cli = nombreMap('clientes');
    const pry = db.prepare('SELECT nombre FROM proyectos WHERE id=?').get(r.id_proyecto || '') || null;

    let materiales = [];
    try {
      materiales = db.prepare('SELECT * FROM reporte_materiales WHERE folio=? ORDER BY rowid').all(r.folio)
        .map(m => ({
          material: m.descripcion || m.id_material, id: m.id_material,
          cantidad: redondea(m.cantidad, 2), unidad: m.unidad || '',
          adicional: redondea(Number(m.adicional) || 0, 2)
        }));
    } catch (e) { /* base vieja */ }

    let fotos = [];
    const v = String(r.link_fotos || '').trim();
    if (v) { try { const a = JSON.parse(v); if (Array.isArray(a)) fotos = a; } catch (e) {} }

    return {
      folio: r.folio, fecha: r.fecha,
      tecnico: per[r.id_tecnico] || r.id_tecnico || '',
      cliente: cli[r.id_cliente] || r.id_cliente || '',
      direccion: r.direccion || '', tipo: r.tipo_trabajo || '',
      descripcion: r.descripcion || '', estatus: r.estatus || '',
      horaInicio: r.hora_inicio || '', horaFin: r.hora_fin || '',
      fechaInstalacion: r.fecha_instalacion || '',
      minutos: minutosTrabajados(r.hora_inicio, r.hora_fin),
      proyecto: pry ? pry.nombre : '', idProyecto: r.id_proyecto || '',
      /* La liga de Drive de los reportes viejos se manda tal cual: siguen
         sirviendo aunque el PDF nuevo todavía no exista. */
      urlPdf: r.url_pdf || '', fotos,
      ligaFotosVieja: (v && !fotos.length) ? v : '',
      materiales,
      eliminado: !!r.eliminado, eliminadoPor: per[r.eliminado_por] || r.eliminado_por || '', eliminadoFecha: r.eliminado_fecha || '',
      motivoEliminacion: r.motivo_eliminacion || '', esAdmin: !!u.accesos.personal, puedeEliminar: !!(u.accesos.personal || u.accesos.consultas),
      solicitudPendiente: (() => {
        const sp = db.prepare("SELECT * FROM solicitudes_anulacion WHERE id_orden=? AND tipo='reportes' AND estatus='Pendiente' ORDER BY rowid DESC").get(r.folio);
        return sp ? { id: sp.id, quien: per[sp.solicita] || sp.solicita, fecha: sp.fecha, motivo: sp.motivo || '' } : null;
      })()
    };
  };

  /* consultas-cotizaciones-v1: cotizaciones y proyectos para el módulo Consultas */
  function _puedeVerCotConsulta(u) { return !!(u && u.accesos && (u.accesos.consultas || u.accesos.cotizacion || u.accesos.proyectos)); }
  api.consultasCotizaciones = (token) => {
    const u = exigir(token);
    if (!_puedeVerCotConsulta(u)) throw new Error('No tienes acceso a Consultas.');
    const vePrecios = !!(u.accesos && u.accesos.cotizacion);
    const pry = {}; db.prepare('SELECT id,nombre,estatus FROM proyectos').all().forEach(p => pry[p.id] = p);
    const cotizaciones = db.prepare('SELECT id,fecha,cliente,descripcion,estatus,id_proyecto,total,moneda FROM cotizaciones ORDER BY fecha DESC, id DESC').all().map(c => {
      const p = c.id_proyecto ? (pry[c.id_proyecto] || {}) : {};
      return { id: c.id, fecha: c.fecha, cliente: c.cliente || '', descripcion: c.descripcion || '', estatus: c.estatus || '',
               idProyecto: c.id_proyecto || '', proyecto: p.nombre || '', proyectoEstatus: p.estatus || '',
               total: vePrecios ? (Number(c.total) || 0) : null, moneda: c.moneda || 'MXN' };
    });
    return { vePrecios, cotizaciones };
  };
  api.detalleCotizacionConsulta = (token, id) => {
    const u = exigir(token);
    if (!_puedeVerCotConsulta(u)) throw new Error('No tienes acceso a Consultas.');
    const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(String(id || ''));
    if (!c) throw new Error('No encontré la cotización ' + id);
    const vePrecios = !!(u.accesos && u.accesos.cotizacion);
    const bloques = [];
    db.prepare('SELECT * FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(c.id).forEach(p => {
      let b = bloques.find(x => x.nombre === (p.bloque || ''));
      if (!b) { b = { nombre: p.bloque || '', partidas: [], subtotal: 0 }; bloques.push(b); }
      const importe = redondea((Number(p.cantidad) || 0) * (Number(p.precio) || 0));
      b.subtotal += importe;
      const mat = p.id_material ? (db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(p.id_material) || {}) : {};
      b.partidas.push({
        servicio: !p.id_material || !!mat.es_servicio,
        marca: p.marca || '', modelo: p.modelo || '', descripcion: p.descripcion || '',
        unidad: p.unidad || '', cantidad: Number(p.cantidad) || 0,
        precio: vePrecios ? (Number(p.precio) || 0) : null, importe: vePrecios ? importe : null
      });
    });
    bloques.forEach(b => { b.subtotal = vePrecios ? redondea(b.subtotal) : null; });
    let proyecto = null;
    if (c.id_proyecto) {
      const p = db.prepare('SELECT id,nombre,cliente,estatus,responsable,fecha_inicio,fecha_fin FROM proyectos WHERE id=?').get(c.id_proyecto);
      if (p) {
        const resp = (db.prepare('SELECT nombre FROM personal WHERE id=?').get(p.responsable) || {}).nombre || p.responsable || '';
        let reps = [];
        try { reps = db.prepare('SELECT hora_inicio,hora_fin FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0').all(p.id); }
        catch (e) { reps = db.prepare('SELECT hora_inicio,hora_fin FROM reportes WHERE id_proyecto=?').all(p.id); }
        let min = 0, conHoras = 0;
        reps.forEach(r => { const m = minutosTrabajados(r.hora_inicio, r.hora_fin); if (m != null) { min += m; conHoras++; } });
        proyecto = {
          id: p.id, nombre: p.nombre || '', cliente: p.cliente || '', estatus: p.estatus || '', responsable: resp,
          fechaInicio: p.fecha_inicio || '', fechaFin: p.fecha_fin || '',
          cotizaciones: db.prepare("SELECT id,estatus FROM cotizaciones WHERE id_proyecto=? AND COALESCE(estatus,'')<>'Cancelada' ORDER BY id").all(p.id),
          reportes: reps.length, minutos: conHoras ? min : null
        };
      }
    }
    return {
      id: c.id, fecha: c.fecha, cliente: c.cliente || '', atencion: c.atencion || '', ciudad: c.ciudad || '', descripcion: c.descripcion || '',
      estatus: c.estatus || '', moneda: c.moneda || 'MXN', vePrecios, proyecto,
      subtotal: vePrecios ? c.subtotal : null, iva: vePrecios ? c.iva : null, total: vePrecios ? c.total : null,
      bloques
    };
  };

  /* consultas-excel-sat-v1 */
  const DIR_SAT = storage.rutaLocal('cotizaciones-sat');   /* fase2-storage-v1 */
  api.excelCotizacionConsulta = (token, id) => _enColaDocs(async () => {   /* fase2-async-v1 */
    const u = exigir(token);
    if (!(u.accesos && u.accesos.cotizacion)) throw new Error('Necesitas el permiso de Cotización para bajar precios.');
    const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(String(id || ''));
    if (!c) throw new Error('No encontré la cotización ' + id);
    const partidas = db.prepare('SELECT * FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(c.id).map(p => {
      const _cu = _catUS(p.id_material, p.unidad, p.clave_sat);
      const _ku = db.prepare('SELECT clave_sat FROM unidades WHERE nombre=?').get(_cu.unidad);
      return { cantidad: Number(p.cantidad) || 0, claveSat: _cu.claveSat, unidad: _cu.unidad, claveUnidad: String((_ku && _ku.clave_sat) || '').trim(), descripcion: p.descripcion || '', precio: Number(p.precio) || 0 };
    });
    if (!partidas.length) throw new Error('La cotización no tiene partidas.');
    await storage.asegurarCarpeta('cotizaciones-sat');   /* fase2-storage-v1 */
    const kTmp = storage.clave('cotizaciones-sat', c.id + '.json'), tmp = storage.rutaLocal(kTmp), salida = _ruta('cotizaciones-sat', c.id + ' SAT.xlsx');
    await storage.guardarArchivo(kTmp, JSON.stringify({ id: c.id, cliente: c.cliente || '', descripcion: c.descripcion || '', partidas }));
    try { await execFileP('python3', [path.join(RAIZ, 'generar-cotizacion-sat.py'), tmp, salida], { encoding: 'utf8', timeout: 60000 }); }
    catch (e) { throw new Error('No se pudo generar el Excel: ' + String(e.stderr || e.message).slice(-300)); }
    finally { try { await storage.eliminarArchivo(kTmp); } catch (e) {} }
    return { url: '/descargar/cotizacion-sat/' + encodeURIComponent(c.id + ' SAT.xlsx') };
  });

  api.getConsulta = (token, tipo) => {
    const u = exigir(token);
    if (!u.accesos.consultas) throw new Error('No tienes acceso a Consultas.');
    const per = nombreMap('personal'), cli = nombreMap('clientes'), prov = nombreMap('proveedores');
    if (tipo === 'reportes') {
      const filas = db.prepare('SELECT * FROM reportes WHERE COALESCE(eliminado,0)=0 ORDER BY rowid DESC').all().map(r => ({
        folio: r.folio, fecha: r.fecha, tecnico: per[r.id_tecnico] || r.id_tecnico, cliente: cli[r.id_cliente] || r.id_cliente,
        direccion: r.direccion, tipo: r.tipo_trabajo, estatus: r.estatus, pdf: r.url_pdf
      }));
      return { tipo, agrupable: false, filtroTecnico: true, columnas: [['folio', 'Folio'], ['fecha', 'Fecha'], ['tecnico', 'Técnico'], ['cliente', 'Cliente'], ['direccion', 'Dirección'], ['tipo', 'Tipo'], ['estatus', 'Estatus']], filas };
    }
    if (tipo === 'entradas' || tipo === 'salidas') {
      const esE = tipo === 'entradas';
      const filas = db.prepare(`SELECT * FROM ${tipo} ORDER BY rowid DESC`).all().map(r => {
        const f = { orden: r.id_orden, fecha: r.fecha, material: r.descripcion, cantidad: r.cantidad, unidad: r.unidad, cliente: cli[r.id_cliente] || r.id_cliente, registro: per[r.registro] || r.registro };
        if (esE) f.proveedor = prov[r.id_proveedor] || r.id_proveedor; else f.proyecto = r.proyecto;
        return f;
      });
      const cols = [['orden', 'Orden'], ['fecha', 'Fecha'], ['material', 'Material'], ['cantidad', 'Cantidad'], ['unidad', 'Unidad'], ['cliente', 'Cliente']];
      cols.push(esE ? ['proveedor', 'Proveedor'] : ['proyecto', 'Proyecto']); cols.push(['registro', 'Registró']);
      return { tipo, agrupable: true, grupo: 'orden', columnas: cols, filas };
    }
    if (tipo === 'inventario') {
      const filas = db.prepare('SELECT * FROM materiales').all().map(m => ({ codigo: m.codigo, producto: m.nombre, categoria: m.categoria, unidad: m.unidad, stockMin: m.stock_min, stock: stockDe(m.id), bajo: stockDe(m.id) <= m.stock_min }));
      return { tipo, agrupable: false, columnas: [['codigo', 'Código'], ['producto', 'Producto'], ['categoria', 'Categoría'], ['unidad', 'Unidad'], ['stockMin', 'Stock mín.'], ['stock', 'Stock']], filas };
    }
    if (tipo === 'clientes') {
      const filas = db.prepare('SELECT * FROM clientes ORDER BY rowid DESC').all().map(c => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, contacto: c.contacto, telefono: c.telefono, correo: c.correo, direccion: c.direccion }));
      return { tipo, agrupable: false, columnas: [['id', 'ID'], ['nombre', 'Nombre'], ['tipo', 'Tipo'], ['contacto', 'Contacto'], ['telefono', 'Teléfono'], ['correo', 'Correo'], ['direccion', 'Dirección']], filas };
    }
    if (tipo === 'personal') {
      const filas = db.prepare('SELECT * FROM personal ORDER BY rowid DESC').all().map(r => ({ id: r.id, nombre: r.nombre, rol: r.rol, nivel: r.nivel, usuario: r.usuario, telefono: r.telefono, almacen: r.acceso_almacen, estatus: r.estatus }));
      return { tipo, agrupable: false, columnas: [['id', 'ID'], ['nombre', 'Nombre'], ['rol', 'Rol'], ['nivel', 'Nivel'], ['usuario', 'Usuario'], ['telefono', 'Teléfono'], ['almacen', 'Almacén'], ['estatus', 'Estatus']], filas };
    }
    if (tipo === 'proveedores') {
      const filas = db.prepare('SELECT * FROM proveedores ORDER BY rowid DESC').all().map(p => ({ id: p.id, nombre: p.nombre, tipo: p.tipo, contacto: p.contacto, telefono: p.telefono, correo: p.correo, direccion: p.direccion }));
      return { tipo, agrupable: false, columnas: [['id', 'ID'], ['nombre', 'Nombre'], ['tipo', 'Tipo'], ['contacto', 'Contacto'], ['telefono', 'Teléfono'], ['correo', 'Correo'], ['direccion', 'Dirección']], filas };
    }
    throw new Error('Tipo desconocido: ' + tipo);
  };
};
