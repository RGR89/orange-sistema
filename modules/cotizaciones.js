/* modules/cotizaciones.js — cotizaciones: datos, guardado, Excel/PDF, catálogo de conceptos, estatus, duplicar y cancelar
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const fs = require('fs');
const path = require('path');
const storage = require('../lib/storage');
const { db, siguienteId, CONVENCIONES } = require('../db');
const { _ruta } = require('../lib/archivos');
const { execFileP, _enColaDocs } = require('../lib/documentos');
const { _ahoraMx, hoy } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');
const { nombreMap } = require('../lib/nombres');
const RAIZ = path.join(__dirname, '..');   /* carpeta del sistema (antes __dirname en server.js) */

module.exports = function cargar(ctx) {
  const { api, clienteIgual, redondea, mapProducto, registrarCosto, _catUS } = ctx;
  Object.assign(ctx, { _monedaProy });   /* funciones (declaradas abajo) */

  /* ===================== COTIZACIONES ===================== */
  /* Estructura: cotización → bloques con nombre → partidas.
   * Partida de tipo 'material' viene del catálogo y trae su costo.
   * Partida de tipo 'servicio' es mano de obra: precio y costo capturados
   * a mano. Ese costo es lo que hace que la utilidad sea NETA y no inflada. */
  const ESTATUS_COT = ['Borrador', 'Enviada', 'Autorizada', 'Rechazada'];

  function totalesDe(bloques) {
    let subtotal = 0, costo = 0;
    (bloques || []).forEach(b => (b.partidas || []).forEach(p => {
      const cant = Number(p.cantidad) || 0;
      subtotal += cant * (Number(p.precio) || 0);
      costo += cant * (Number(p.costo) || 0);
    }));
    return { subtotal: redondea(subtotal), costo: redondea(costo), utilidad: redondea(subtotal - costo) };
  }

  /* Muestra cuál sería el siguiente folio SIN emitirlo. Emitirlo aquí quemaría
     un número cada vez que alguien abre la pantalla sin guardar nada. */
  function siguienteFolioCot() {
    const c = CONVENCIONES.cotizacion;
    let max = 0;
    for (const r of db.prepare('SELECT id FROM cotizaciones').all()) {
      const n = parseInt(String(r.id).replace(c.prefijo, ''), 10);
      if (!isNaN(n) && n > max) max = n;
    }
    const marca = db.prepare("SELECT maximo FROM folios_maximos WHERE concepto='cotizacion'").get();
    if (marca && marca.maximo > max) max = marca.maximo;
    return c.prefijo + String(max + 1).padStart(c.ancho, '0');
  }

  api.getDatosCotizacion = (token) => {
    exigir(token);
    /* 'productos' usa los nombres de campo que espera la pantalla de cotización
       (marca, modelo, descripcion, precioVenta). 'materiales' queda por si otra
       pantalla lo pide con los nombres del catálogo. */
    const productos = db.prepare('SELECT * FROM materiales ORDER BY nombre').all().map(m => {
      const x = mapProducto(m);
      return { id: x.id, marca: m.tipo_almacen || '', modelo: m.id_cliente || '',
               descripcion: x.nombre, unidad: x.unidad, precioVenta: x.precio,
               costo: x.costo, claveSat: x.claveSat, esServicio: !!x.esServicio };
    });
    return {
      url: '',
      folio: siguienteFolioCot(),
      productos,
      unidades: db.prepare('SELECT nombre, clave_sat claveSat FROM unidades ORDER BY nombre').all(),
      clientes: db.prepare('SELECT id,nombre,contacto atencion,correo,direccion FROM clientes ORDER BY nombre').all(),
      /* marca y modelo salen de las columnas que la hoja traía mal etiquetadas
         como tipo_almacen e id_cliente: en realidad son marca y modelo. */
      materiales: db.prepare('SELECT * FROM materiales ORDER BY nombre').all().map(m => {
        const x = mapProducto(m);
        return { id: x.id, nombre: x.nombre, unidad: x.unidad, costo: x.costo,
                 precio: x.precio, claveSat: x.claveSat, margenPct: x.margenPct,
                 marca: m.tipo_almacen || '', modelo: m.id_cliente || '' };
      }),
      bloques: db.prepare('SELECT nombre FROM bloques ORDER BY nombre').all().map(r => r.nombre),
      condiciones: condicionesActuales(),
      estatus: ESTATUS_COT
    };
  };

  api.agregarBloque = (token, nombre) => {
    exigir(token);
    const n = String(nombre || '').trim();
    if (!n) throw new Error('Escribe el nombre del bloque.');
    db.prepare('INSERT OR IGNORE INTO bloques(nombre) VALUES(?)').run(n);
    return n;
  };

  api.listarCotizaciones = (token, filtro) => {
    const uL = exigir(token); const adminL = !!uL.accesos.personal;
    let sql = `SELECT id,fecha,cliente,descripcion,subtotal,total,costo,utilidad,estatus
             FROM cotizaciones WHERE 1=1`;
    const args = [];
    if (filtro && filtro.estatus) { if (filtro.estatus === 'Cancelada' && !adminL) return []; sql += ' AND estatus=?'; args.push(filtro.estatus); }
    else if (!(filtro && filtro.incluirCanceladas && adminL)) sql += " AND COALESCE(estatus,'')<>'Cancelada'";
    if (filtro && filtro.idCliente) { sql += ' AND id_cliente=?'; args.push(filtro.idCliente); }
    sql += ' ORDER BY id DESC LIMIT 1000';
    return db.prepare(sql).all(...args).map(c => ({
      ...c, utilidadPct: c.subtotal > 0 ? redondea(c.utilidad * 100 / c.subtotal, 1) : null
    }));
  };

  /* cotizacion-moneda-v2 */
  try { db.exec("ALTER TABLE cotizaciones ADD COLUMN moneda TEXT DEFAULT 'MXN'"); } catch (e) { /* ya existe */ }
  try { db.exec("ALTER TABLE cotizaciones ADD COLUMN tipo_cambio REAL DEFAULT 1"); } catch (e) { /* ya existe */ }
  function _monedaProy(idProyecto) { const r = db.prepare("SELECT moneda FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY id LIMIT 1").get(idProyecto); return (r && r.moneda === 'USD') ? 'USD' : 'MXN'; }
  api.getCotizacion = (token, id) => {
    exigir(token);
    const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(id);
    if (!c) throw new Error('No encontré la cotización ' + id);
    const partidas = db.prepare('SELECT * FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(id);
    const bloques = [];
    partidas.forEach(p => {
      let b = bloques.find(x => x.nombre === p.bloque);
      if (!b) { b = { nombre: p.bloque, partidas: [] }; bloques.push(b); }
      b.partidas.push({
        id: p.id, tipo: p.tipo, idMaterial: p.id_material, marca: p.marca, modelo: p.modelo,
        esServicio: !!(p.id_material && (db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(p.id_material) || {}).es_servicio),
        descripcion: p.descripcion, unidad: _catUS(p.id_material, p.unidad, p.clave_sat).unidad, cantidad: p.cantidad,
        precio: p.precio, costo: p.costo, claveSat: _catUS(p.id_material, p.unidad, p.clave_sat).claveSat
      });
    });
    return { ...c, utilidadPct: c.subtotal > 0 ? redondea(c.utilidad * 100 / c.subtotal, 1) : null, bloques };
  };

  /* Guarda una cotización nueva o reemplaza las partidas de una existente.
   * Las partidas se reescriben completas: es más simple y más seguro que
   * intentar casar renglón por renglón desde el navegador. */
  api.guardarCotizacion = (token, d) => {
    const u = exigir(token);
    const bloques = (d.bloques || []).filter(b => (b.partidas || []).length);
    if (!bloques.length) throw new Error('La cotización no tiene ni una partida.');
    if (!d.cliente && !d.idCliente) throw new Error('Falta el cliente.');
    /* cotizacion-moneda-v2: en dólares el tipo de cambio estimado es obligatorio */
    const _cu = !!(d.condiciones && /usd/i.test(String(d.condiciones.codigoMoneda || '')));
    const _tc = _cu ? Number(d.condiciones.tipoCambio) : 1;
    if (_cu && !(_tc > 0)) throw new Error('Captura el tipo de cambio estimado de la cotización en dólares.');

    const t = totalesDe(bloques);
    const ivaPct = d.ivaPct === undefined || d.ivaPct === null || d.ivaPct === '' ? 16 : Number(d.ivaPct);
    const iva = redondea(t.subtotal * ivaPct / 100);
    /* La pantalla permite escribir un cliente que no existe todavía. */
    if (!d.idCliente && d.clienteNuevo && d.cliente) {
      const nuevo = clienteIgual(d.cliente) || api.crearCliente(token, { nombre: d.cliente, tipo: 'Comercial', contacto: d.atencion || '' });
      d.idCliente = nuevo.id;
    }
    const esNueva = !d.id;
    const id = d.id || siguienteId('cotizacion');
    /* Las condiciones se congelan con la cotización. */
    const condicionesJSON = JSON.stringify(d.condiciones || condicionesActuales());
    const hoyStr = hoy();
    const nomCliente = d.cliente || (db.prepare('SELECT nombre FROM clientes WHERE id=?').get(d.idCliente) || {}).nombre || '';
    const titulo = (id + ' ' + nomCliente + ' ' + (d.descripcion || '')).toUpperCase().trim();

    const guardar = db.transaction(() => {
      if (esNueva) {
        db.prepare(`INSERT INTO cotizaciones(id,fecha,id_cliente,cliente,ciudad,atencion,descripcion,titulo,
                    subtotal,iva,total,costo,utilidad,iva_pct,notas,estatus,creado_por,fecha_alta,condiciones)
                  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(id, d.fecha || hoyStr, d.idCliente || '', nomCliente, d.ciudad || '', d.atencion || '',
               d.descripcion || '', titulo, t.subtotal, iva, redondea(t.subtotal + iva), t.costo,
               t.utilidad, ivaPct, d.notas || '', d.estatus || 'Borrador', u.id, hoyStr, condicionesJSON);
      } else {
        const prev = db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id);
        if (!prev) throw new Error('No encontré la cotización ' + id);
        db.prepare(`UPDATE cotizaciones SET fecha=?,id_cliente=?,cliente=?,ciudad=?,atencion=?,descripcion=?,
                    titulo=?,subtotal=?,iva=?,total=?,costo=?,utilidad=?,iva_pct=?,notas=?,estatus=?,condiciones=COALESCE(?,condiciones) WHERE id=?`)
          .run(d.fecha || hoyStr, d.idCliente || '', nomCliente, d.ciudad || '', d.atencion || '',
               d.descripcion || '', titulo, t.subtotal, iva, redondea(t.subtotal + iva), t.costo,
               t.utilidad, ivaPct, d.notas || '', prev.estatus === 'Autorizada' ? 'Autorizada' : (d.estatus || prev.estatus), d.condiciones ? condicionesJSON : null, id);
        db.prepare('DELETE FROM cotizacion_partidas WHERE id_cotizacion=?').run(id);
      }

      const ins = db.prepare(`INSERT INTO cotizacion_partidas(id,id_cotizacion,bloque,orden,tipo,id_material,
                              marca,modelo,descripcion,unidad,cantidad,precio,costo,importe,clave_sat)
                            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      let n = 0;
      bloques.forEach(b => {
        db.prepare('INSERT OR IGNORE INTO bloques(nombre) VALUES(?)').run(b.nombre || 'Sin bloque');
        (b.partidas || []).forEach(p => {
          n++;
          const cant = Number(p.cantidad) || 0, precio = Number(p.precio) || 0;
          ins.run(id + '-' + n, id, b.nombre || 'Sin bloque', n, p.tipo || 'material',
                  p.idMaterial || '', p.marca || '', p.modelo || '', p.descripcion || '',
                  _catUS(p.idMaterial, p.unidad, p.claveSat).unidad, cant, precio, Number(p.costo) || 0,
                  redondea(cant * precio), _catUS(p.idMaterial, p.unidad, p.claveSat).claveSat);
          // el costo del día queda en la bitácora, ligado a esta cotización
          if (p.idMaterial && Number(p.costo) > 0) registrarCosto(p.idMaterial, Number(p.costo), u.id, 'Cotización ' + id);
        });
      });
    });
    guardar();
    /* cotizacion-moneda-v2: moneda y tipo de cambio estimado de esta cotización */
    if (d.condiciones) db.prepare('UPDATE cotizaciones SET moneda=?, tipo_cambio=? WHERE id=?').run(_cu ? 'USD' : 'MXN', _tc, id);
    return api.getCotizacion(token, id);
  };

  /* La pantalla llama crearCotizacion; es la misma operación que guardar.
     d.generar viene del botón "Guardar y enviar". */
  api.crearCotizacion = (token, d) => {
    const r = api.guardarCotizacion(token, Object.assign({}, d, { estatus: d && d.generar ? 'Enviada' : (d && d.estatus) || undefined }));
    return Object.assign({ folio: r.id }, r);
  };

  /* ---- Condiciones comerciales ---- */
  function condicionesActuales() {
    const o = {};
    db.prepare('SELECT clave,valor FROM configuracion').all().forEach(r => { o[r.clave] = r.valor; });
    return o;
  }
  api.getConfiguracion = (token) => { exigir(token); return condicionesActuales(); };
  api.setConfiguracion = (token, obj) => {
    exigir(token);
    const ins = db.prepare(`INSERT INTO configuracion(clave,valor) VALUES(?,?)
                          ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor`);
    db.transaction(() => { Object.entries(obj || {}).forEach(([k, v]) => ins.run(k, String(v == null ? '' : v))); })();
    return condicionesActuales();
  };

  /* ---- Excel sobre la plantilla real ----
   * El generador es Python (openpyxl) porque es lo único que rellena la
   * plantilla conservando logo, imágenes, celdas combinadas y formato de
   * impresión. server.js solo le pasa los datos y le pide el archivo. */
  const DIR_COT = storage.rutaLocal('cotizaciones');   /* fase2-storage-v1 */
  /* aplicar-cotizador-mejoras */
  /* aplicar-cotizador-uso-diario */
  api.exportarCotizacion = (token, id, formato) => _enColaDocs(async () => {   /* fase2-async-v1 */
    const u = exigir(token);
    const c = api.getCotizacion(token, id);
    await storage.asegurarCarpeta('cotizaciones');   /* fase2-storage-v1 */

    const plantilla = path.join(RAIZ, 'plantilla-cotizacion.xlsx');
    if (!fs.existsSync(plantilla)) throw new Error('Falta plantilla-cotizacion.xlsx en /root/orange-local/');

    const cond = c.condiciones ? JSON.parse(c.condiciones) : condicionesActuales();
    // Si nadie configuró quién elabora, va quien está generando el archivo:
    // el documento no debe salir con el renglón en blanco.
    if (!cond.elaboro) cond.elaboro = u.nombre;
    const datos = {
      id: c.id, fecha: c.fecha, ciudad: c.ciudad, cliente: c.cliente, atencion: c.atencion,
      descripcion: c.descripcion, ivaPct: c.iva_pct, moneda: c.moneda || 'MXN', plantilla,
      condiciones: cond, notasProyecto: cond.notasProyecto, notas: c.notas || '' /* cotizacion-notas-v1 */, bloques: c.bloques
    };
    const kTmp = storage.clave('cotizaciones', '.' + c.id + '.json'), tmp = storage.rutaLocal(kTmp);
    const salida = _ruta('cotizaciones', c.id + '.xlsx');
    await storage.guardarArchivo(kTmp, JSON.stringify(datos), { encoding: 'utf8' });
    try {
      await execFileP('python3', [path.join(RAIZ, 'generar-cotizacion.py'), tmp, salida],
                   { encoding: 'utf8', timeout: 60000 });
    } catch (e) {
      throw new Error('No se pudo generar el Excel: ' + String(e.stderr || e.message).slice(0, 400));
    } finally { await storage.eliminarArchivo(kTmp); }

    db.prepare('UPDATE cotizaciones SET ruta_archivo=?, fecha_generado=? WHERE id=?')
      .run(salida, _ahoraMx(), c.id);
    if (formato === 'pdf') {
      /* PDF: se convierte el mismo Excel con LibreOffice, así sale idéntico a la plantilla. */
      const kPdf = storage.clave('cotizaciones', c.id + '.pdf');
      try {
        await storage.eliminarArchivo(kPdf);
        await execFileP('soffice', ['-env:UserInstallation=file://' + path.join(DIR_COT, '.lo'), '--headless', '--convert-to', 'pdf', '--outdir', DIR_COT, salida],
                     { encoding: 'utf8', timeout: 120000 });
        if (!(await storage.existeArchivo(kPdf))) throw new Error('LibreOffice no generó el PDF');
        try { await execFileP('python3', [path.join(RAIZ, 'enlace-pdf.py'), storage.rutaLocal(kPdf)], { encoding: 'utf8', timeout: 30000 }); } catch (e) { /* sin enlace, el PDF sirve igual */ }
      } catch (e) {
        throw new Error('No se pudo generar el PDF (¿está instalado LibreOffice?): ' + String(e.stderr || e.message).slice(0, 300));
      }
      return { id: c.id, url: '/descargar/cotizacion/' + encodeURIComponent(c.id) + '.pdf' };
    }
    return { id: c.id, url: '/descargar/cotizacion/' + encodeURIComponent(c.id) + '.xlsx' };
  });



  /* cotizacion-catalogo-v1: Catálogo de conceptos (Excel SIN precios: marca, modelo, descripción, cantidad) */
  api.exportarCatalogo = (token, id) => _enColaDocs(async () => {   /* fase2-async-v1 */
    exigir(token);
    const c = api.getCotizacion(token, id);
    await storage.asegurarCarpeta('cotizaciones');   /* fase2-storage-v1 */
    const plantilla = path.join(RAIZ, 'plantilla-cotizacion.xlsx');
    if (!fs.existsSync(plantilla)) throw new Error('Falta plantilla-cotizacion.xlsx en /root/orange-local/');
    const bloques = (c.bloques || []).map(b => ({
      nombre: b.nombre,
      partidas: (b.partidas || []).map(p => ({ marca: p.marca, modelo: p.modelo, descripcion: p.descripcion, cantidad: p.cantidad, unidad: p.unidad }))
    }));
    const datos = { id: c.id, fecha: c.fecha, ciudad: c.ciudad, cliente: c.cliente, atencion: c.atencion, descripcion: c.descripcion, plantilla, bloques };
    const kTmp = storage.clave('cotizaciones', '.' + c.id + '-catalogo.json'), tmp = storage.rutaLocal(kTmp);
    const salida = _ruta('cotizaciones', c.id + '-catalogo.xlsx');
    await storage.guardarArchivo(kTmp, JSON.stringify(datos), { encoding: 'utf8' });
    try {
      await execFileP('python3', [path.join(RAIZ, 'generar-catalogo.py'), tmp, salida], { encoding: 'utf8', timeout: 60000 });
    } catch (e) {
      throw new Error('No se pudo generar el catálogo: ' + String(e.stderr || e.message).slice(0, 400));
    } finally { await storage.eliminarArchivo(kTmp); }
    return { id: c.id, url: '/descargar/cotizacion/' + encodeURIComponent(c.id + '-catalogo') + '.xlsx' };
  });


  api.cambiarEstatusCotizacion = (token, id, estatus, idProyecto) => {
    const u = exigir(token);
    if (ESTATUS_COT.indexOf(estatus) < 0) throw new Error('Estatus no válido: ' + estatus);
    const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(id);
    if (!c) throw new Error('No encontré la cotización ' + id);

    let proyecto = null;
    /* Al autorizar nace el proyecto, salvo que se pida ligarla a uno existente
       (una ampliación de obra: la meta del proyecto se suma). */
    if (estatus === 'Autorizada' && !c.id_proyecto) {
      if (idProyecto) {
        if (!db.prepare('SELECT 1 FROM proyectos WHERE id=?').get(idProyecto))
          throw new Error('No encontré el proyecto ' + idProyecto);
        proyecto = idProyecto;
      } else {
        proyecto = siguienteId('proyecto');
        db.prepare(`INSERT INTO proyectos(id,nombre,id_cliente,cliente,direccion,fecha_inicio,
                    estatus,responsable,notas,fecha_alta,creado_por)
                  VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
          .run(proyecto, c.descripcion || ('Proyecto ' + c.cliente), c.id_cliente, c.cliente,
               c.ciudad || '', hoy(), 'Abierto', u.id, '', hoy(), u.id);
      }
      db.prepare('UPDATE cotizaciones SET id_proyecto=? WHERE id=?').run(proyecto, id);
    }
    db.prepare('UPDATE cotizaciones SET estatus=? WHERE id=?').run(estatus, id);
    return { id, estatus, idProyecto: proyecto || c.id_proyecto || null };
  };

  api.duplicarCotizacion = (token, id) => {
    const original = api.getCotizacion(token, id);
    return api.guardarCotizacion(token, {
      idCliente: original.id_cliente, cliente: original.cliente, ciudad: original.ciudad,
      atencion: original.atencion, descripcion: (original.descripcion || '') + ' (copia)',
      notas: original.notas, ivaPct: original.iva_pct, estatus: 'Borrador', bloques: original.bloques,
      condiciones: original.condiciones ? JSON.parse(original.condiciones) : undefined
    });
  };

  /* cot-eliminar-autorizacion-v1: eliminar = cancelar; solo el administrador; los demás piden autorización */
  db.exec(`CREATE TABLE IF NOT EXISTS cotizacion_eliminaciones(
  id TEXT PRIMARY KEY, id_cotizacion TEXT, solicita TEXT, fecha TEXT, motivo TEXT, estatus TEXT, estatus_previo TEXT,
  resuelta_por TEXT, resuelta_fecha TEXT, restaurada_por TEXT, restaurada_fecha TEXT)`);
  function _idEC() { return 'ELC-' + String(db.prepare("SELECT COALESCE(MAX(CAST(SUBSTR(id,5) AS INTEGER)),0) m FROM cotizacion_eliminaciones").get().m + 1).padStart(4, '0'); }
  /* Cancela la cotización (no borra nada) y deja el rastro: quién, cuándo, motivo y su estatus anterior. */
  function _cancelarCot(id, quien, motivo, idSolicitud) {
    const c = db.prepare('SELECT id,estatus FROM cotizaciones WHERE id=?').get(id);
    if (!c) throw new Error('No encontré la cotización ' + id + '.');
    if (c.estatus === 'Cancelada') throw new Error('La cotización ' + id + ' ya está cancelada.');
    db.transaction(() => {
      db.prepare("UPDATE cotizaciones SET estatus='Cancelada' WHERE id=?").run(id);
      if (idSolicitud) db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Autorizada', estatus_previo=?, resuelta_por=?, resuelta_fecha=? WHERE id=?").run(c.estatus, quien, hoy(), idSolicitud);
      else db.prepare("INSERT INTO cotizacion_eliminaciones(id,id_cotizacion,solicita,fecha,motivo,estatus,estatus_previo,resuelta_por,resuelta_fecha) VALUES(?,?,?,?,?, 'Autorizada', ?,?,?)")
        .run(_idEC(), id, quien, hoy(), motivo || '', c.estatus, quien, hoy());
      db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id_cotizacion=? AND estatus='Pendiente'").run(quien, hoy(), id);
    })();
  }
  /* Qué cuelga de la cotización, para avisar antes de cancelar. */
  api.infoCancelarCot = (token, id) => {
    const u = exigir(token);
    id = String(id || '');
    const c = db.prepare('SELECT id,estatus,id_proyecto FROM cotizaciones WHERE id=?').get(id);
    if (!c) throw new Error('No encontré la cotización ' + id + '.');
    const r = { id, estatus: c.estatus, esAdmin: !!u.accesos.personal, idProyecto: c.id_proyecto || '', proyecto: '', reportes: 0, entradas: 0, salidas: 0, cuentas: 0, otrasAutorizadas: 0 };
    if (c.id_proyecto) {
      const p = db.prepare('SELECT nombre FROM proyectos WHERE id=?').get(c.id_proyecto); r.proyecto = p ? p.nombre : '';
      r.reportes = db.prepare('SELECT COUNT(*) n FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0').get(c.id_proyecto).n;
      r.entradas = db.prepare('SELECT COUNT(DISTINCT id_orden) n FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0').get(c.id_proyecto).n;
      r.salidas = db.prepare('SELECT COUNT(DISTINCT id_orden) n FROM salidas WHERE id_proyecto=? AND COALESCE(anulada,0)=0').get(c.id_proyecto).n;
      try { r.cuentas = db.prepare('SELECT COUNT(*) n FROM cobranza WHERE id_proyecto=?').get(c.id_proyecto).n; } catch (e) {}
      r.otrasAutorizadas = db.prepare("SELECT COUNT(*) n FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' AND id<>?").get(c.id_proyecto, id).n;
    }
    return r;
  };
  api.eliminarCotizacion = (token, id, motivo) => {
    const u = exigir(token);
    id = String(id || ''); motivo = String(motivo || '').trim();
    const c = db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id);
    if (!c) throw new Error('No encontré la cotización ' + id + '.');
    if (c.estatus === 'Cancelada') throw new Error('La cotización ' + id + ' ya está cancelada.');
    if (u.accesos.personal) { _cancelarCot(id, u.id, motivo, null); return { id, cancelada: true }; }
    if (!u.accesos.cotizacion) throw new Error('No tienes acceso a Cotizaciones.');
    if (!motivo) throw new Error('Escribe el motivo para pedir la eliminación.');
    const ya = db.prepare("SELECT id FROM cotizacion_eliminaciones WHERE id_cotizacion=? AND estatus='Pendiente'").get(id);
    if (ya) return { id, solicitada: true, yaExistia: true, idSolicitud: ya.id };
    const idS = _idEC();
    db.prepare("INSERT INTO cotizacion_eliminaciones(id,id_cotizacion,solicita,fecha,motivo,estatus) VALUES(?,?,?,?,?, 'Pendiente')").run(idS, id, u.id, hoy(), motivo);
    return { id, solicitada: true, idSolicitud: idS };
  };
  /* Solicitudes pendientes, solo para el administrador. */
  api.solicitudesEliminarCot = (token) => {
    const u = exigir(token);
    if (!u.accesos.personal) throw new Error('Solo un administrador puede ver las solicitudes.');
    const per = nombreMap('personal');
    return db.prepare(`SELECT e.id, e.id_cotizacion, e.solicita, e.fecha, e.motivo, c.cliente, c.total, c.estatus est, c.id_proyecto
                     FROM cotizacion_eliminaciones e LEFT JOIN cotizaciones c ON c.id=e.id_cotizacion
                     WHERE e.estatus='Pendiente' ORDER BY e.rowid DESC`).all()
      .map(s => ({ id: s.id, cotizacion: s.id_cotizacion, cliente: s.cliente || '', total: s.total || 0, estatusCot: s.est || '', idProyecto: s.id_proyecto || '',
                   solicita: per[s.solicita] || s.solicita, fecha: s.fecha, motivo: s.motivo || '' }));
  };
  api.resolverEliminarCot = (token, idSolicitud, aprobar) => {
    const u = exigir(token);
    if (!u.accesos.personal) throw new Error('Solo un administrador puede resolver solicitudes.');
    const s = db.prepare('SELECT * FROM cotizacion_eliminaciones WHERE id=?').get(String(idSolicitud || ''));
    if (!s) throw new Error('No encontré la solicitud ' + idSolicitud + '.');
    if (s.estatus !== 'Pendiente') throw new Error('Esa solicitud ya fue ' + String(s.estatus).toLowerCase() + '.');
    if (aprobar) {
      try { _cancelarCot(s.id_cotizacion, u.id, s.motivo, s.id); }
      catch (e) {
        db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
        return { ok: true, cerrada: true, aviso: 'La solicitud se cerró sin cancelar: ' + e.message };
      }
      return { ok: true, cancelada: true, id: s.id_cotizacion };
    }
    db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
    return { ok: true, rechazada: true, id: s.id_cotizacion };
  };
  api.restaurarCotizacion = (token, id) => {
    const u = exigir(token);
    if (!u.accesos.personal) throw new Error('Solo un administrador puede restaurar cotizaciones.');
    id = String(id || '');
    const c = db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id);
    if (!c) throw new Error('No encontré la cotización ' + id + '.');
    if (c.estatus !== 'Cancelada') throw new Error('La cotización ' + id + ' no está cancelada.');
    const prev = db.prepare("SELECT id, estatus_previo FROM cotizacion_eliminaciones WHERE id_cotizacion=? AND estatus='Autorizada' AND restaurada_fecha IS NULL ORDER BY rowid DESC LIMIT 1").get(id);
    const nuevo = prev && ['Borrador', 'Enviada', 'Autorizada', 'Rechazada'].indexOf(prev.estatus_previo) >= 0 ? prev.estatus_previo : 'Borrador';
    db.transaction(() => {
      db.prepare('UPDATE cotizaciones SET estatus=? WHERE id=?').run(nuevo, id);
      if (prev) db.prepare('UPDATE cotizacion_eliminaciones SET restaurada_por=?, restaurada_fecha=? WHERE id=?').run(u.id, hoy(), prev.id);
    })();
    return { id, estatus: nuevo };
  };
};
