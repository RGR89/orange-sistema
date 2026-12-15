/* modules/almacen.js — almacén e inventario: órdenes de entrada/salida, anulaciones, devoluciones y códigos de barras
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db, siguienteId, stockDe, totalesDeMovimientos } = require('../db');
const { generarPdfOrden } = require('../pdf-orden');
const { _ruta } = require('../lib/archivos');
const { hoy } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');
const { nombreMap } = require('../lib/nombres');

module.exports = function cargar(ctx) {
  const { api, redondea, registrarCosto, numOpc, _eliminarReporte } = ctx;

  /* ===================== ALMACÉN (órdenes) ===================== */
  api.getDatosAlmacen = (token) => {
    exigir(token);
    return {
      url: '',
      usuarios: db.prepare("SELECT id,nombre FROM personal WHERE acceso_almacen='Sí'").all(),
      materiales: db.prepare("SELECT id,codigo,nombre,categoria,unidad,costo,COALESCE(tipo_almacen,'') marca,COALESCE(id_cliente,'') modelo FROM materiales WHERE COALESCE(es_servicio,0)=0").all(), /* almacen-buscar-modelo-v1 */   /* catalogo-tipo-v1: los servicios no van al almacén */
      clientes: db.prepare('SELECT id,nombre FROM clientes').all(),
      proveedores: db.prepare('SELECT id,nombre FROM proveedores').all(),
      proyectos: db.prepare("SELECT id,nombre,cliente,COALESCE(excluir_tablero,0) excluir_tablero FROM proyectos WHERE estatus IN ('Abierto','En proceso') ORDER BY id DESC").all()
    };
  };
  api.buscarMaterialPorCodigo = (token, codigo) => {
    exigir(token);
    const m = db.prepare('SELECT id,codigo,nombre,categoria,unidad FROM materiales WHERE codigo=?').get(String(codigo));
    return m || null;
  };
  api.stockActual = (token, idMaterial) => { exigir(token); return stockDe(idMaterial); };
  function nextOrden(table, prefix) {
    const rows = db.prepare(`SELECT DISTINCT id_orden FROM ${table}`).all();
    let max = 0; rows.forEach(r => { const n = parseInt(String(r.id_orden).replace(prefix, ''), 10); if (!isNaN(n) && n > max) max = n; });
    return prefix + String(max + 1).padStart(3, '0');
  }
  api.registrarOrdenEntrada = (token, orden) => {
    exigir(token);
    if (!orden.lineas || !orden.lineas.length) throw new Error('La orden no tiene materiales.');
    const u = exigir(token);
    const idOrden = siguienteId('ordenEntrada');
    const ins = db.prepare(`INSERT INTO entradas(id,fecha,id_material,descripcion,cantidad,unidad,
                            id_orden,id_cliente,id_proveedor,registro,notas,costo,id_proyecto)
                          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const cambios = [];
    const tx = db.transaction(() => {
      orden.lineas.forEach((l, i) => {
        const m = db.prepare('SELECT nombre,costo FROM materiales WHERE id=?').get(l.idMaterial) || {};
        const costo = numOpc(l.costo);
        ins.run(idOrden + '-' + (i + 1), hoy(), l.idMaterial, m.nombre || '', Number(l.cantidad),
                l.unidad, idOrden, l.idCliente || '', l.idProveedor || '', orden.registro || '',
                l.notas || '', costo, orden.idProyecto || l.idProyecto || '');
        /* El costo de la última compra pasa a ser el costo vigente del catálogo,
           y el anterior queda en la bitácora. Así las cotizaciones futuras no
           se arman con precios viejos. */
        if (costo > 0 && Number(m.costo || 0) !== costo) {
          db.prepare('UPDATE materiales SET costo=? WHERE id=?').run(costo, l.idMaterial);
          registrarCosto(l.idMaterial, costo, u.id, 'Compra ' + idOrden);
          cambios.push({ idMaterial: l.idMaterial, nombre: m.nombre, antes: Number(m.costo || 0), ahora: costo });
        }
      });
    });
    tx();
    let urlPdf = '';
    try { generarPdfOrden(db, 'entradas', idOrden, _ruta('pdfs', idOrden + '.pdf')); urlPdf = '/pdfs/' + idOrden + '.pdf'; }
    catch (e) { console.error('[' + idOrden + '] PDF no generado:', e.message); }
    return { idOrden, renglones: orden.lineas.length, cambiosDeCosto: cambios, urlPdf };
  };
  api.registrarOrdenSalida = (token, orden) => {
    exigir(token);
    if (!orden.lineas || !orden.lineas.length) throw new Error('La orden no tiene materiales.');
    const req = {};
    orden.lineas.forEach(l => { req[l.idMaterial] = (req[l.idMaterial] || 0) + Number(l.cantidad); });
    for (const id in req) {
      const disp = stockDe(id);
      if (req[id] > disp) {
        const nom = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(id) || {}).nombre || id;
        throw new Error('Stock insuficiente de ' + nom + '. Disponible: ' + disp + ', solicitado: ' + req[id]);
      }
    }
    const idOrden = siguienteId('ordenSalida');
    const ins = db.prepare(`INSERT INTO salidas(id,fecha,id_material,descripcion,cantidad,unidad,
                            id_orden,id_cliente,proyecto,registro,notas,id_proyecto)
                          VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`);
    const tx = db.transaction(() => {
      orden.lineas.forEach((l, i) => {
        const desc = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(l.idMaterial) || {}).nombre || '';
        ins.run(idOrden + '-' + (i + 1), hoy(), l.idMaterial, desc, Number(l.cantidad), l.unidad,
                idOrden, l.idCliente || '', l.proyecto || '', orden.registro || '', l.notas || '',
                orden.idProyecto || l.idProyecto || '');
      });
    });
    tx();
    let urlPdf = '';
    try { generarPdfOrden(db, 'salidas', idOrden, _ruta('pdfs', idOrden + '.pdf')); urlPdf = '/pdfs/' + idOrden + '.pdf'; }
    catch (e) { console.error('[' + idOrden + '] PDF no generado:', e.message); }
    return { idOrden, renglones: orden.lineas.length, urlPdf };
  };

  /* ===================== INVENTARIO =====================
   * Antes esta función mandaba tipoAlmacen, idCliente, clienteNombre y
   * ubicacion siempre en blanco: cuatro columnas que la pantalla dibujaba
   * vacías porque en la base nunca existieron. Se fueron. Lo que queda es lo
   * que sí se puede contestar con los datos de hoy.
   *
   * Los tres totales (entradas, salidas, reportado) viajan junto con cada
   * material para que la ficha de la derecha no tenga que pedir otra vuelta al
   * servidor con cada clic. */
  api.getInventario = (token) => {
    const u = exigir(token);
    /* El costo es dinero: solo lo ve quien tiene el módulo de cotización,
       igual que en el tablero. Esconderlo en el navegador no es esconderlo. */
    const vePrecios = !!(u.accesos && u.accesos.cotizacion);
    const tot = totalesDeMovimientos();
    const materiales = db.prepare('SELECT * FROM materiales WHERE COALESCE(es_servicio,0)=0 ORDER BY nombre').all().map(m => {
      const t = tot.get(m.id) || { entradas: 0, salidas: 0, reportado: 0 };
      const esServ = !!m.es_servicio;
      const stock = esServ ? 0 : redondea(t.entradas - t.salidas, 2);
      return {
        id: m.id, esServicio: esServ, codigo: m.codigo || '', nombre: m.nombre,
        categoria: m.categoria || '', unidad: m.unidad || '',
        stockMin: Number(m.stock_min) || 0, stock,
        costo: vePrecios ? (Number(m.costo) || 0) : null,
        entradas: redondea(t.entradas, 2),
        salidas: redondea(t.salidas, 2),
        reportado: redondea(t.reportado, 2),
        /* Sobra reportado contra lo que salió → falta capturar la salida.
           No es un error del técnico: es trabajo pendiente del almacén. */
        sinRespaldo: esServ ? 0 : redondea(Math.max(0, t.reportado - t.salidas), 2)
      };
    });
    return { materiales, vePrecios };
  };

  /* Los movimientos de UN material, para la ficha de la derecha. Se limita a
   * los últimos 40 porque nadie audita más que eso de un vistazo, y traer 500
   * renglones haría lenta una pantalla que se usa con clics seguidos. */
  api.movimientosDeMaterial = (token, idMaterial) => {
    exigir(token);
    const id = String(idMaterial || '');
    if (!id) throw new Error('Falta el material.');
    const mat = db.prepare('SELECT * FROM materiales WHERE id=?').get(id);
    if (!mat) throw new Error('No encontré el material ' + id);
    const per = nombreMap('personal'), cli = nombreMap('clientes'), prov = nombreMap('proveedores');
    const movs = [];

    db.prepare('SELECT * FROM entradas WHERE id_material=? ORDER BY fecha DESC, rowid DESC LIMIT 40').all(id)
      .forEach(r => movs.push({
        clase: 'entrada', fecha: r.fecha, cantidad: r.cantidad, unidad: r.unidad || mat.unidad,
        folio: r.id_orden || '', quien: per[r.registro] || r.registro || '',
        contra: prov[r.id_proveedor] || r.id_proveedor || '', notas: r.notas || ''
      }));

    db.prepare('SELECT * FROM salidas WHERE id_material=? ORDER BY fecha DESC, rowid DESC LIMIT 40').all(id)
      .forEach(r => movs.push({
        clase: 'salida', fecha: r.fecha, cantidad: r.cantidad, unidad: r.unidad || mat.unidad,
        folio: r.id_orden || '', quien: per[r.registro] || r.registro || '',
        contra: cli[r.id_cliente] || r.id_cliente || '', notas: r.proyecto || r.notas || ''
      }));

    /* El reporte NO mueve existencia (ver stockDe en db.js). Se muestra aparte
       y marcado, para que se vea que la pieza la instaló alguien sin que eso
       vuelva a descontar del almacén. */
    try {
      db.prepare(`SELECT rm.*, r.fecha, r.id_tecnico, r.id_cliente
                FROM reporte_materiales rm LEFT JOIN reportes r ON r.folio = rm.folio
                WHERE rm.id_material=? AND COALESCE(r.eliminado,0)=0 ORDER BY r.fecha DESC, rm.rowid DESC LIMIT 40`).all(id)
        .forEach(r => movs.push({
          clase: 'reporte', fecha: r.fecha || '', cantidad: r.cantidad, unidad: r.unidad || mat.unidad,
          folio: r.folio || '', quien: per[r.id_tecnico] || r.id_tecnico || '',
          contra: cli[r.id_cliente] || r.id_cliente || '',
          notas: Number(r.adicional) > 0 ? ('adicional: ' + redondea(r.adicional, 2)) : ''
        }));
    } catch (e) { /* base sin reporte_materiales */ }

    movs.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
    return { id, nombre: mat.nombre, unidad: mat.unidad || '', movimientos: movs.slice(0, 40) };
  };

  /* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════
     Marca una orden (OE/OS con todos sus renglones) como ANULADA. Los renglones
     anulados dejan de contar en el inventario (ver stockDe en db.js): anular una
     entrada descuenta lo que sumó; anular una salida regresa lo que restó.

     - Admin: anula al instante.
     - Almacén (no admin): crea una SOLICITUD que un admin debe autorizar. */
  function marcarOrdenAnulada(tabla, idOrden, idUsuario, motivo) {
    return db.prepare(
      `UPDATE ${tabla} SET anulada=1, anulada_por=?, anulada_fecha=?, motivo_anulacion=?
     WHERE id_orden=? AND COALESCE(anulada,0)=0`
    ).run(idUsuario, hoy(), motivo || '', idOrden).changes;
  }

  /* Materiales que quedarían en negativo tras anular (aviso, no bloqueo). */
  function negativosTras(idOrden, tabla) {
    const ids = db.prepare(`SELECT DISTINCT id_material FROM ${tabla} WHERE id_orden=?`).all(idOrden).map(r => r.id_material);
    const neg = [];
    ids.forEach(id => { if (id) { const s = stockDe(id); if (s < 0) {
      const nom = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(id) || {}).nombre || id;
      neg.push({ id, nombre: nom, stock: s });
    }}});
    return neg;
  }

  /* ═══════ SOLICITUDES DE CAMBIO DE COSTO EN COTIZACIÓN ═════════════
     Flujo: usuario solicita → admin autoriza → costo se actualiza.
     Igual al flujo de anulación de órdenes. */
  db.exec(`CREATE TABLE IF NOT EXISTS solicitudes_costo(
  id TEXT PRIMARY KEY,
  id_cotizacion TEXT, id_partida TEXT,
  costo_actual REAL, costo_nuevo REAL,
  solicita TEXT, fecha TEXT, motivo TEXT,
  estatus TEXT DEFAULT 'Pendiente',
  resuelta_por TEXT, resuelta_fecha TEXT)`);

  /* solicitudes-costo-quitado-v1: se quitaron solicitarCambioCosto, solicitudesCostoPendientes y resolverCambioCosto (nunca estuvieron conectados). La tabla solicitudes_costo se conserva. */

  api.anularOrden = (token, tipo, idOrden, motivo) => {
    const u = exigir(token);
    if (!u.accesos.almacen) throw new Error('No tienes acceso a Almacén.');
    const tabla = tipo === 'entradas' ? 'entradas' : (tipo === 'salidas' ? 'salidas' : null);
    if (!tabla) throw new Error('Tipo desconocido: ' + tipo);
    const orden = String(idOrden || '');
    const filas = db.prepare(`SELECT COALESCE(anulada,0) anulada FROM ${tabla} WHERE id_orden=?`).all(orden);
    if (!filas.length) throw new Error('No encontré la orden ' + orden);
    if (filas.every(f => f.anulada)) throw new Error('La orden ' + orden + ' ya está anulada.');

    /* Usuario de almacén sin ser admin: se registra una solicitud pendiente. */
    if (!u.accesos.personal) {
      const yaPend = db.prepare("SELECT id FROM solicitudes_anulacion WHERE id_orden=? AND estatus='Pendiente'").get(orden);
      if (yaPend) return { ok: true, solicitada: true, yaExistia: true, idSolicitud: yaPend.id };
      const id = siguienteId('solicitud');
      db.prepare(`INSERT INTO solicitudes_anulacion(id,tipo,id_orden,solicita,fecha,motivo,estatus)
                VALUES(?,?,?,?,?,?, 'Pendiente')`).run(id, tabla, orden, u.id, hoy(), motivo || '');
      return { ok: true, solicitada: true, idSolicitud: id };
    }

    /* Admin: anula directo. */
    const n = marcarOrdenAnulada(tabla, orden, u.id, motivo);
    /* Si había una solicitud pendiente de esta orden, queda resuelta. */
    db.prepare("UPDATE solicitudes_anulacion SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id_orden=? AND estatus='Pendiente'").run(u.id, hoy(), orden);
    return { ok: true, anulada: true, renglones: n, negativos: negativosTras(orden, tabla) };
  };

  /* Lista de solicitudes pendientes, para el admin. */
  api.solicitudesAnulacion = (token) => {
    const u = exigir(token);
    if (!u.accesos.personal) throw new Error('Solo un administrador puede ver las solicitudes.');
    const per = nombreMap('personal');
    const filas = db.prepare("SELECT * FROM solicitudes_anulacion WHERE estatus='Pendiente' ORDER BY rowid DESC").all();
    return filas.map(s => {
      if (s.tipo === 'reportes') {
        const i = db.prepare('SELECT COUNT(*) renglones, SUM(cantidad) piezas FROM reporte_materiales WHERE folio=?').get(s.id_orden) || {};
        return { id: s.id, tipo: 'reportes', orden: s.id_orden, fecha: s.fecha, motivo: s.motivo || '',
                 solicita: per[s.solicita] || s.solicita, renglones: i.renglones || 0, piezas: redondea(i.piezas || 0, 2) };
      }
      const tabla = s.tipo === 'entradas' ? 'entradas' : 'salidas';
      const info = db.prepare(`SELECT COUNT(*) renglones, SUM(cantidad) piezas FROM ${tabla} WHERE id_orden=?`).get(s.id_orden) || {};
      return { id: s.id, tipo: s.tipo, orden: s.id_orden, fecha: s.fecha, motivo: s.motivo || '',
               solicita: per[s.solicita] || s.solicita, renglones: info.renglones || 0, piezas: redondea(info.piezas || 0, 2) };
    });
  };

  /* El admin autoriza (aprobar=true) o rechaza una solicitud. */
  api.resolverAnulacion = (token, idSolicitud, aprobar) => {
    const u = exigir(token);
    if (!u.accesos.personal) throw new Error('Solo un administrador puede resolver solicitudes.');
    const s = db.prepare("SELECT * FROM solicitudes_anulacion WHERE id=?").get(String(idSolicitud || ''));
    if (!s) throw new Error('No encontré la solicitud ' + idSolicitud);
    if (s.estatus !== 'Pendiente') throw new Error('Esa solicitud ya fue ' + s.estatus.toLowerCase() + '.');
    if (s.tipo === 'reportes') {   /* reportes-eliminar-v1 */
      if (aprobar) {
        _eliminarReporte(s.id_orden, s.solicita, s.motivo);
        db.prepare("UPDATE solicitudes_anulacion SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
        return { ok: true, eliminado: true, orden: s.id_orden, folio: s.id_orden };
      }
      db.prepare("UPDATE solicitudes_anulacion SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
      return { ok: true, rechazada: true, orden: s.id_orden, folio: s.id_orden };
    }
    const tabla = s.tipo === 'entradas' ? 'entradas' : 'salidas';
    if (aprobar) {
      const n = marcarOrdenAnulada(tabla, s.id_orden, s.solicita, s.motivo);
      db.prepare("UPDATE solicitudes_anulacion SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
      return { ok: true, anulada: true, orden: s.id_orden, renglones: n, negativos: negativosTras(s.id_orden, tabla) };
    } else {
      db.prepare("UPDATE solicitudes_anulacion SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
      return { ok: true, rechazada: true, orden: s.id_orden };
    }
  };

  api.detalleOrden = (token, tipo, idOrden) => {
    const u = exigir(token);
    if (!u.accesos.consultas) throw new Error('No tienes acceso a Consultas.');
    const esE = tipo === 'entradas';
    if (!esE && tipo !== 'salidas') throw new Error('Tipo desconocido: ' + tipo);
    const vePrecios = !!(u.accesos && u.accesos.cotizacion);
    const orden = String(idOrden || '');
    const filas = db.prepare(`SELECT * FROM ${esE ? 'entradas' : 'salidas'}
                            WHERE id_orden=? ORDER BY rowid`).all(orden);
    if (!filas.length) throw new Error('No encontré la orden ' + orden);

    const per = nombreMap('personal'), cli = nombreMap('clientes'), prov = nombreMap('proveedores');
    const pry = {}; db.prepare('SELECT id,nombre FROM proyectos').all().forEach(p => pry[p.id] = p.nombre);
    const p = filas[0];

    let solicitudPend = null;
    try {
      solicitudPend = db.prepare("SELECT s.*, per.nombre quien FROM solicitudes_anulacion s LEFT JOIN personal per ON per.id=s.solicita WHERE s.id_orden=? AND s.estatus='Pendiente' ORDER BY s.rowid DESC LIMIT 1").get(orden) || null;
    } catch (e) {}

    return {
      orden, tipo, fecha: p.fecha,
      anulada: !!p.anulada,
      anuladaPor: p.anulada_por ? (per[p.anulada_por] || p.anulada_por) : '',
      anuladaFecha: p.anulada_fecha || '',
      motivoAnulacion: p.motivo_anulacion || '',
      esAdmin: !!u.accesos.personal,
      puedeAnular: !!u.accesos.almacen,
      solicitudPendiente: solicitudPend ? { id: solicitudPend.id, quien: solicitudPend.quien || solicitudPend.solicita, fecha: solicitudPend.fecha, motivo: solicitudPend.motivo } : null,
      contraparte: esE ? (prov[p.id_proveedor] || p.id_proveedor || '')
                       : (cli[p.id_cliente] || p.id_cliente || ''),
      etiquetaContraparte: esE ? 'Proveedor' : 'Cliente',
      registro: per[p.registro] || p.registro || '',
      proyecto: p.id_proyecto ? (pry[p.id_proyecto] || p.id_proyecto) : (esE ? '' : (p.proyecto || '')),
      notas: p.notas || '',
      total: vePrecios && esE
        ? redondea(filas.reduce((s, f) => s + (Number(f.costo) || 0) * (Number(f.cantidad) || 0), 0), 2)
        : null,
      renglones: filas.map(f => ({
        material: f.descripcion || f.id_material, id: f.id_material,
        cantidad: redondea(f.cantidad, 2), unidad: f.unidad || '',
        costo: (vePrecios && esE) ? (Number(f.costo) || 0) : null,
        notas: f.notas || ''
      }))
    };
  };

  /* ═══════ DEVOLUCIONES ══════════════════════════════════════════════ */
  api.registrarDevolucion = (token, orden) => {
    const u = exigir(token);
    if (!orden.lineas || !orden.lineas.length) throw new Error('La devolución no tiene materiales.');
    let mx = 0;
    db.prepare("SELECT DISTINCT id_orden FROM entradas WHERE id_orden LIKE 'DEV-%'").all().forEach(r => {
      const n = parseInt(String(r.id_orden).replace(/^DEV-/, ''), 10); if (!isNaN(n) && n > mx) mx = n;
    });
    const idOrden = 'DEV-' + String(mx + 1).padStart(4, '0');
    const ins = db.prepare(`INSERT INTO entradas(id,fecha,id_material,descripcion,cantidad,unidad,
                            id_orden,id_cliente,id_proveedor,registro,notas,costo,id_proyecto,tipo_entrada)
                          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?, 'Devolución')`);
    const tx = db.transaction(() => {
      orden.lineas.forEach((l, i) => {
        const m = db.prepare('SELECT nombre,costo FROM materiales WHERE id=?').get(l.idMaterial) || {};
        ins.run(idOrden + '-' + (i + 1), hoy(), l.idMaterial, m.nombre || '', Number(l.cantidad),
                l.unidad, idOrden, l.idCliente || '', 'DEVOLUCION', orden.registro || '',
                l.notas || '', numOpc(m.costo), orden.idProyecto || l.idProyecto || '');
      });
    });
    tx();
    let urlPdf = '';
    try { generarPdfOrden(db, 'devolucion', idOrden, _ruta('pdfs', idOrden + '.pdf')); urlPdf = '/pdfs/' + idOrden + '.pdf'; }
    catch (e) { console.error('[' + idOrden + '] PDF no generado:', e.message); }
    return { idOrden, renglones: orden.lineas.length, urlPdf };
  };

  /* ═══════ ASIGNAR CÓDIGO DE BARRAS A MATERIAL EXISTENTE ════════════ */
  api.asignarCodigoMaterial = (token, idMaterial, codigo) => {
    exigir(token);
    if (!idMaterial || !codigo) throw new Error('Faltan datos para vincular el código.');
    const m = db.prepare('SELECT id, nombre, codigo FROM materiales WHERE id=?').get(idMaterial);
    if (!m) throw new Error('Material no encontrado: ' + idMaterial);
    const otro = db.prepare('SELECT id, nombre FROM materiales WHERE codigo=? AND id<>?').get(String(codigo), idMaterial);
    if (otro) throw new Error('El código «' + codigo + '» ya está asignado a: ' + otro.nombre);
    db.prepare('UPDATE materiales SET codigo=? WHERE id=?').run(String(codigo), idMaterial);
    return { ok: true, id: idMaterial, nombre: m.nombre, codigoAnterior: m.codigo || '', codigoNuevo: codigo };
  };
};
