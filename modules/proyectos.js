/* modules/proyectos.js — proyectos: meta vs comprado, comparativo, adicionales y sustituciones de modelo
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db } = require('../db');
const { hoy } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');
const { nombreMap } = require('../lib/nombres');

module.exports = function cargar(ctx) {
  const { api, redondea, precioDe } = ctx;

  /* ===================== PROYECTOS ===================== */
  /* La META sale de las cotizaciones AUTORIZADAS ligadas al proyecto. */
  function metaDe(idProyecto) {
    const r = db.prepare(`SELECT COALESCE(SUM(subtotal*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) venta, COALESCE(SUM(costo*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) costo,
                               COALESCE(SUM(utilidad*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) utilidad, COUNT(*) cotizaciones
                        FROM cotizaciones c WHERE id_proyecto=? AND estatus='Autorizada'`).get(idProyecto);
    /* El costo de la meta se parte en dos, porque son cosas distintas:
       - MATERIAL: se compra a un proveedor. Contra esto se compara el almacén.
       - MANO DE OBRA: se ejecuta, no se compra. Si se mezcla con lo comprado,
         aparece para siempre como un faltante que nunca se va a llenar.
       El discriminador es id_material: las partidas sin material son servicio. */
    const partes = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN cp.id_material <> '' AND cp.id_material NOT IN (SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1) THEN cp.cantidad*cp.costo*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END) END),0) costoMaterial,
           COALESCE(SUM(CASE WHEN cp.id_material  = '' OR cp.id_material IN (SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1) THEN cp.cantidad*cp.costo*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END) END),0) costoServicio,
           COALESCE(SUM(CASE WHEN cp.id_material  = '' OR cp.id_material IN (SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1) THEN cp.importe*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END) END),0) ventaServicio
    FROM cotizacion_partidas cp JOIN cotizaciones c ON c.id = cp.id_cotizacion
    WHERE c.id_proyecto=? AND c.estatus='Autorizada'`).get(idProyecto);
    r.costoMaterial = redondea(partes.costoMaterial);
    r.costoServicio = redondea(partes.costoServicio);
    r.ventaServicio = redondea(partes.ventaServicio);
    r.usdEstimado = db.prepare("SELECT COUNT(*) n FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' AND moneda='USD'").get(idProyecto).n > 0;   /* cotizacion-moneda-v2 */
    r.utilidadPct = r.venta > 0 ? redondea(r.utilidad * 100 / r.venta, 1) : null;
    return r;
  }
  /* Lo REAL comprado para el proyecto. Las entradas sin costo capturado se
     cuentan aparte: son las que hacen que el número no sea confiable. */
  function compradoDe(idProyecto) {
    const r = db.prepare(`SELECT COALESCE(SUM(cantidad*COALESCE(costo,0)),0) importe,
                               COUNT(*) renglones,
                               SUM(CASE WHEN costo IS NULL OR costo=0 THEN 1 ELSE 0 END) sinCosto
                        FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0`).get(idProyecto);
    return r;
  }

  api.listarProyectos = (token, filtro) => {
    exigir(token);
    let sql = 'SELECT * FROM proyectos WHERE 1=1';
    const args = [];
    if (filtro && filtro.estatus) { sql += ' AND estatus=?'; args.push(filtro.estatus); }
    sql += ' ORDER BY id DESC LIMIT 200';
    return db.prepare(sql).all(...args).map(p => {
      const m = metaDe(p.id), c = compradoDe(p.id);
      // El desfase se mide SOLO contra el costo de material: la mano de obra
      // no pasa por almacén y compararla contra compras no significa nada.
      /* proyecto-folio-cot-v1: folios de TODAS las cotizaciones ligadas al proyecto (menos las canceladas) */
      const cotFolios = db.prepare("SELECT id FROM cotizaciones WHERE id_proyecto=? AND COALESCE(estatus,'')<>'Cancelada' ORDER BY id").all(p.id).map(r => r.id);
      return { ...p, cotFolios, meta: m, comprado: c,
               desfase: redondea(c.importe - m.costoMaterial), sinCosto: c.sinCosto };
    });
  };

  /* Vista de solo lectura de una cotización LIGADA a un proyecto (para verla desde el proyecto sin abrir el cotizador).
     Sin permiso de Cotización no se mandan precios, costos ni utilidad: solo lo que se cotizó (cantidades). */
  api.verCotizacionProyecto = (token, id) => {
    const u = exigir(token);
    if (!(u.accesos && (u.accesos.proyectos || u.accesos.cotizacion))) throw new Error('No tienes acceso a Proyectos.');
    const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(String(id || ''));
    if (!c) throw new Error('No encontré la cotización ' + id);
    const vePrecios = !!(u.accesos && u.accesos.cotizacion);
    const bloques = [];
    db.prepare('SELECT * FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(c.id).forEach(p => {
      let b = bloques.find(x => x.nombre === p.bloque);
      if (!b) { b = { nombre: p.bloque || '', partidas: [], subtotal: 0 }; bloques.push(b); }
      const importe = redondea((Number(p.cantidad) || 0) * (Number(p.precio) || 0));
      b.subtotal += importe;
      b.partidas.push({
        tipo: p.tipo, marca: p.marca || '', modelo: p.modelo || '', descripcion: p.descripcion || '',
        unidad: p.unidad || '', cantidad: Number(p.cantidad) || 0,
        precio: vePrecios ? (Number(p.precio) || 0) : null, importe: vePrecios ? importe : null
      });
    });
    bloques.forEach(b => { b.subtotal = vePrecios ? redondea(b.subtotal) : null; });
    const pry = c.id_proyecto ? (db.prepare('SELECT nombre FROM proyectos WHERE id=?').get(c.id_proyecto) || {}) : {};
    return {
      id: c.id, fecha: c.fecha, cliente: c.cliente || '', atencion: c.atencion || '', descripcion: c.descripcion || '',
      estatus: c.estatus || '', idProyecto: c.id_proyecto || '', proyecto: pry.nombre || '', ivaPct: c.iva_pct,
      vePrecios,
      subtotal: vePrecios ? c.subtotal : null, iva: vePrecios ? c.iva : null, total: vePrecios ? c.total : null,
      costo: vePrecios ? c.costo : null, utilidad: vePrecios ? c.utilidad : null,
      bloques
    };
  };

  api.getProyecto = (token, id) => {
    exigir(token);
    const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(id);
    if (!p) throw new Error('No encontré el proyecto ' + id);
    return {
      ...p,
      meta: metaDe(id), comprado: compradoDe(id),
      cotizaciones: db.prepare(`SELECT id,fecha,descripcion,subtotal,costo,utilidad,estatus,moneda,tipo_cambio
                              FROM cotizaciones WHERE id_proyecto=? ORDER BY id`).all(id),
      entradas: db.prepare(`SELECT id,fecha,id_material,descripcion,cantidad,unidad,costo,id_orden,id_proveedor
                          FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 ORDER BY id`).all(id),
      salidas: db.prepare(`SELECT id,fecha,id_material,descripcion,cantidad,unidad,id_orden
                         FROM salidas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 ORDER BY id`).all(id)
    };
  };

  api.actualizarProyecto = (token, id, d) => {
    exigir(token);
    db.prepare(`UPDATE proyectos SET nombre=?,direccion=?,estatus=?,responsable=?,notas=?,fecha_fin=?
              WHERE id=?`)
      .run(d.nombre || '', d.direccion || '', d.estatus || 'Abierto', d.responsable || '',
           d.notas || '', d.fechaFin || '', id);
    return api.getProyecto(token, id);
  };

  /* proyecto-adicional-v1: cotización adicional de un proyecto existente */
  try { db.exec('ALTER TABLE cotizaciones ADD COLUMN es_adicional INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
  function _mismoClienteAdic(a, b) {
    const na = String(a.cliente || '').trim().toLowerCase(), nb = String(b.cliente || '').trim().toLowerCase();
    return !!((a.id_cliente && a.id_cliente === b.id_cliente) || (na && na === nb));
  }
  function _monedaProyAdic(idP) {
    const r = db.prepare(`SELECT DISTINCT COALESCE(NULLIF(moneda,''),'MXN') m FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'`).all(idP).map(x => x.m);
    return r;
  }
  /* Proyectos a los que se le puede ligar esta cotización como adicional. */
  api.proyectosParaAdicional = (token, idCot) => {
    exigir(token);
    const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(idCot);
    if (!c) throw new Error('No encontré la cotización ' + idCot);
    if (c.id_proyecto) return { yaTiene: true, cliente: c.cliente || '', proyectos: [] };
    const mon = c.moneda || 'MXN';
    const ps = db.prepare(`SELECT id,nombre,id_cliente,cliente,estatus FROM proyectos WHERE estatus IN ('Abierto','En proceso de cierre') ORDER BY fecha_inicio DESC, id DESC`).all()
      .filter(p => _mismoClienteAdic(c, p))
      .filter(p => _monedaProyAdic(p.id).every(m => m === mon));
    return { yaTiene: false, cliente: c.cliente || '', moneda: mon, proyectos: ps.map(p => ({ id: p.id, nombre: p.nombre || '', estatus: p.estatus || '' })) };
  };
  const _cambiarEstatusBase = api.cambiarEstatusCotizacion;
  api.cambiarEstatusCotizacion = (token, id, estatus, idProyecto) => {
    const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(id);
    const aAdicional = !!(c && estatus === 'Autorizada' && !c.id_proyecto && idProyecto);
    if (aAdicional) {
      const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
      if (!p) throw new Error('No encontré el proyecto ' + idProyecto);
      if (['Abierto', 'En proceso de cierre'].indexOf(p.estatus || 'Abierto') < 0)
        throw new Error('El proyecto ' + idProyecto + ' está ' + p.estatus + ': reábrelo antes de ligarle un adicional.');
      if (!_mismoClienteAdic(c, p)) throw new Error('El proyecto ' + idProyecto + ' es de otro cliente.');
      const mon = c.moneda || 'MXN';
      if (!_monedaProyAdic(idProyecto).every(m => m === mon)) throw new Error('El proyecto ' + idProyecto + ' está en otra moneda que esta cotización (' + mon + ').');
    }
    const r = _cambiarEstatusBase(token, id, estatus, idProyecto);
    if (aAdicional) db.prepare('UPDATE cotizaciones SET es_adicional=1 WHERE id=?').run(id);
    return r;
  };
  const _getProyectoBase = api.getProyecto;
  api.getProyecto = (token, id) => {
    const r = _getProyectoBase(token, id);
    if (r && Array.isArray(r.cotizaciones)) {
      const m = {};
      db.prepare('SELECT id, es_adicional FROM cotizaciones WHERE id_proyecto=?').all(id).forEach(x => { m[x.id] = x.es_adicional ? 1 : 0; });
      r.cotizaciones.forEach(c => { c.es_adicional = m[c.id] || 0; });
    }
    return r;
  };

  /* EL COMPARATIVO: material por material, lo cotizado contra lo comprado. */
  api.comparativoCompras = (token, idProyecto) => {
    exigir(token);
    const cotizado = db.prepare(`
    SELECT cp.id_material, MIN(cp.descripcion) descripcion, MIN(cp.unidad) unidad,
           SUM(cp.cantidad) cantidad,
           CASE WHEN SUM(cp.cantidad)>0 THEN SUM(cp.cantidad*cp.costo*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END))/SUM(cp.cantidad) ELSE 0 END costo
    FROM cotizacion_partidas cp
    JOIN cotizaciones c ON c.id = cp.id_cotizacion
    WHERE c.id_proyecto=? AND c.estatus='Autorizada' AND cp.id_material <> '' AND cp.id_material NOT IN (SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1)
    GROUP BY cp.id_material`).all(idProyecto);

    const comprado = db.prepare(`
    SELECT id_material, SUM(cantidad) cantidad,
           CASE WHEN SUM(cantidad)>0 THEN SUM(cantidad*COALESCE(costo,0))/SUM(cantidad) ELSE 0 END costo,
           SUM(CASE WHEN costo IS NULL OR costo=0 THEN 1 ELSE 0 END) sinCosto
    FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 GROUP BY id_material`).all(idProyecto);

    const mapa = new Map();
    cotizado.forEach(c => mapa.set(c.id_material, {
      idMaterial: c.id_material, descripcion: c.descripcion, unidad: c.unidad,
      cantCotizada: c.cantidad, costoCotizado: redondea(c.costo),
      cantComprada: 0, costoReal: 0, sinCosto: 0
    }));
    /* Sustituciones: el modelo comprado (sustituto) se contabiliza como el cotizado */
    const sust = {};
    try {
      db.prepare('SELECT id_sustituto, id_cotizado FROM sustituciones WHERE id_proyecto=?').all(idProyecto)
        .forEach(s => { sust[s.id_sustituto] = s.id_cotizado; });
    } catch(e) {}

    const compAgg = new Map();
    comprado.forEach(k => {
      const idEf = sust[k.id_material] || k.id_material;
      const a = compAgg.get(idEf) || { cantidad: 0, cxc: 0, sinCosto: 0, subs: {} };
      a.cantidad += k.cantidad;
      a.cxc += k.cantidad * k.costo;
      a.sinCosto += k.sinCosto;
      if (sust[k.id_material]) {
        const nm = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(k.id_material) || {}).nombre || k.id_material;
        a.subs[k.id_material] = nm;
      }
      compAgg.set(idEf, a);
    });

    compAgg.forEach((a, idEf) => {
      let r = mapa.get(idEf);
      if (!r) {
        const m = db.prepare('SELECT nombre,unidad FROM materiales WHERE id=?').get(idEf) || {};
        r = { idMaterial: idEf, descripcion: m.nombre || idEf, unidad: m.unidad || '',
              cantCotizada: 0, costoCotizado: 0, cantComprada: 0, costoReal: 0, sinCosto: 0 };
        mapa.set(idEf, r);
      }
      r.cantComprada = a.cantidad;
      r.costoReal = a.cantidad > 0 ? redondea(a.cxc / a.cantidad) : 0;
      r.sinCosto = a.sinCosto;
      const subIds = Object.keys(a.subs);
      if (subIds.length) r.sustitutos = subIds.map(id => ({ id, nombre: a.subs[id] }));
    });

    /* Se separan dos cosas que NO son lo mismo:
       - impactoPrecio: lo que se encareció o abarató lo YA comprado. Es el
         dinero que de verdad se ganó o se perdió.
       - pendiente: lo cotizado que todavía no se compra, valuado al costo
         cotizado. Es compromiso futuro, no ahorro.
       Mezclarlos hace que un material a medio comprar parezca un ahorro. */
    const filas = [...mapa.values()].map(r => {
      r.difUnitario = redondea(r.costoReal - r.costoCotizado);
      r.difPct = r.costoCotizado > 0 ? redondea(r.difUnitario * 100 / r.costoCotizado, 1) : null;
      r.importeCotizado = redondea(r.cantCotizada * r.costoCotizado);
      r.importeReal = redondea(r.cantComprada * r.costoReal);
      r.impactoPrecio = redondea(r.cantComprada * (r.costoReal - r.costoCotizado));
      r.cantPendiente = redondea(Math.max(0, r.cantCotizada - r.cantComprada), 2);
      r.pendiente = redondea(r.cantPendiente * r.costoCotizado);
      r.noCotizado = r.cantCotizada === 0;          // se compró algo que no estaba cotizado
      r.noComprado = r.cantComprada === 0;          // cotizado pero aún sin comprar
      if (r.noCotizado) r.impactoPrecio = r.importeReal;   // no había meta: todo es sobrecosto
      return r;
    }).sort((a, b) => Math.abs(b.impactoPrecio) - Math.abs(a.impactoPrecio));

    const totalCot = filas.reduce((a, r) => a + r.importeCotizado, 0);
    const totalReal = filas.reduce((a, r) => a + r.importeReal, 0);
    const impactoPrecio = filas.reduce((a, r) => a + r.impactoPrecio, 0);
    const pendiente = filas.reduce((a, r) => a + r.pendiente, 0);
    const m = metaDe(idProyecto);
    return {
      filas,
      /* Se informa aparte para que quede claro que NO es un faltante de compra. */
      costoServicio: m.costoServicio, ventaServicio: m.ventaServicio,
      totalCotizado: redondea(totalCot), totalReal: redondea(totalReal),
      impactoPrecio: redondea(impactoPrecio),
      impactoPct: totalCot > 0 ? redondea(impactoPrecio * 100 / totalCot, 1) : null,
      pendienteComprar: redondea(pendiente),
      renglonesSinCosto: filas.reduce((a, r) => a + (r.sinCosto || 0), 0)
    };
  };

  /* proyecto-adicional-compras-v1: los adicionales comprados/instalados sin cotizar se llevan a una cotización de adicionales */
  try { db.exec("ALTER TABLE cotizaciones ADD COLUMN es_adicional INTEGER DEFAULT 0"); } catch (e) { /* ya existe */ }
  db.exec(`CREATE TABLE IF NOT EXISTS adicionales_proyecto(
  id INTEGER PRIMARY KEY AUTOINCREMENT, id_proyecto TEXT, id_material TEXT, id_cotizacion TEXT,
  cantidad REAL, origen TEXT, motivo TEXT, fecha TEXT, usuario TEXT, UNIQUE(id_proyecto,id_material))`);
  /* Cotización de la que el adicional hereda cliente, moneda y condiciones: la primera autorizada del proyecto. */
  function _refCotAdic(idProyecto) {
    return db.prepare("SELECT * FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY COALESCE(es_adicional,0), id LIMIT 1").get(idProyecto);
  }
  function _tcAdic(ref) { return ref && ref.moneda === 'USD' ? (Number(ref.tipo_cambio) || 1) : 1; }
  function _cotAdicAbierta(idProyecto) {
    return db.prepare("SELECT id FROM cotizaciones WHERE id_proyecto=? AND COALESCE(es_adicional,0)=1 AND estatus='Borrador' ORDER BY id DESC LIMIT 1").get(idProyecto);
  }
  function _dDesdeCotAdic(c, bloques) {
    let cond; try { cond = c.condiciones ? JSON.parse(c.condiciones) : undefined; } catch (e) { cond = undefined; }
    return { id: c.id, fecha: c.fecha, idCliente: c.id_cliente, cliente: c.cliente, ciudad: c.ciudad, atencion: c.atencion,
             descripcion: c.descripcion, ivaPct: c.iva_pct, notas: c.notas, estatus: 'Borrador', condiciones: cond, bloques };
  }

  api.adicionalAgregar = (token, idProyecto, d) => {
    const u = exigir(token);
    d = d || {};
    const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
    if (!p) throw new Error('No encontré el proyecto ' + idProyecto);
    if (['Abierto', 'En proceso de cierre'].indexOf(p.estatus || 'Abierto') < 0)
      throw new Error('El proyecto está ' + p.estatus + ': reábrelo antes de agregarle adicionales.');
    const m = db.prepare('SELECT * FROM materiales WHERE id=?').get(d.idMaterial);
    if (!m) throw new Error('El material no está en el catálogo. Dalo de alta en Almacén y vuelve a intentarlo.');
    if (m.es_servicio) throw new Error('La mano de obra y los servicios se capturan dentro de la cotización.');
    const cant = Number(d.cantidad), precio = Number(d.precio);
    if (!(cant > 0)) throw new Error('Captura la cantidad del adicional.');
    if (!(precio > 0)) throw new Error('Captura el precio de venta del adicional.');
    const ya = db.prepare(`SELECT a.id_cotizacion, c.estatus FROM adicionales_proyecto a JOIN cotizaciones c ON c.id=a.id_cotizacion
                         WHERE a.id_proyecto=? AND a.id_material=?`).get(idProyecto, m.id);
    if (ya && ['Borrador', 'Enviada', 'Autorizada'].indexOf(ya.estatus) >= 0)
      throw new Error('Este material ya está en la cotización ' + ya.id_cotizacion + ' (' + ya.estatus + ').');
    const ref = _refCotAdic(idProyecto);
    if (!ref) throw new Error('El proyecto no tiene una cotización autorizada de la cual tomar cliente y condiciones.');
    const tc = _tcAdic(ref);
    const ce = db.prepare('SELECT SUM(cantidad*COALESCE(costo,0)) t, SUM(cantidad) c FROM entradas WHERE id_proyecto=? AND id_material=? AND COALESCE(anulada,0)=0').get(idProyecto, m.id);
    const costoMx = ce && ce.c > 0 && ce.t > 0 ? ce.t / ce.c : (Number(m.costo) || 0);
    const partida = { tipo: 'material', idMaterial: m.id, marca: '', modelo: '', descripcion: m.nombre, unidad: m.unidad,
                      cantidad: cant, precio: redondea(precio), costo: redondea(costoMx / tc), claveSat: m.clave_sat || '' };

    const abierta = _cotAdicAbierta(idProyecto);
    let cot;
    if (abierta) {
      const c = api.getCotizacion(token, abierta.id);
      let b = c.bloques.find(x => x.nombre === 'ADICIONALES');
      if (!b) { b = { nombre: 'ADICIONALES', partidas: [] }; c.bloques.push(b); }
      b.partidas.push(partida);
      cot = api.guardarCotizacion(token, _dDesdeCotAdic(c, c.bloques));
    } else {
      let cond; try { cond = ref.condiciones ? JSON.parse(ref.condiciones) : {}; } catch (e) { cond = {}; }
      if (ref.moneda === 'USD') cond = Object.assign({}, cond, { codigoMoneda: 'USD', tipoCambio: tc });
      cot = api.guardarCotizacion(token, {
        idCliente: ref.id_cliente, cliente: ref.cliente, ciudad: ref.ciudad || '', atencion: ref.atencion || '',
        descripcion: ('ADICIONALES · ' + (p.nombre || ref.descripcion || '')).toUpperCase(),
        ivaPct: ref.iva_pct, notas: '', estatus: 'Borrador', condiciones: cond,
        bloques: [{ nombre: 'ADICIONALES', partidas: [partida] }]
      });
      db.prepare('UPDATE cotizaciones SET id_proyecto=?, es_adicional=1 WHERE id=?').run(idProyecto, cot.id);
    }
    db.prepare(`INSERT OR REPLACE INTO adicionales_proyecto(id_proyecto,id_material,id_cotizacion,cantidad,origen,motivo,fecha,usuario)
              VALUES(?,?,?,?,?,?,?,?)`)
      .run(idProyecto, m.id, cot.id, cant, d.origen === 'REP' ? 'REP' : 'OE', String(d.motivo || '').toUpperCase().trim(), hoy(), u.id);
    return { idCotizacion: cot.id, nueva: !abierta, material: m.nombre, cantidad: cant, moneda: ref.moneda === 'USD' ? 'USD' : 'MXN' };
  };

  api.adicionalQuitar = (token, idProyecto, idMaterial) => {
    exigir(token);
    const k = db.prepare(`SELECT a.id_cotizacion, c.estatus FROM adicionales_proyecto a JOIN cotizaciones c ON c.id=a.id_cotizacion
                        WHERE a.id_proyecto=? AND a.id_material=?`).get(idProyecto, idMaterial);
    if (!k) throw new Error('Ese material no está marcado como adicional.');
    if (k.estatus !== 'Borrador') throw new Error('La cotización ' + k.id_cotizacion + ' ya está ' + k.estatus + '; solo se quita mientras es borrador.');
    const c = api.getCotizacion(token, k.id_cotizacion);
    c.bloques.forEach(b => { b.partidas = b.partidas.filter(x => x.idMaterial !== idMaterial); });
    const bloques = c.bloques.filter(b => b.partidas.length);
    if (!bloques.length) throw new Error('Es la única partida de ' + k.id_cotizacion + '. Si ya no la quieres, cancélala desde Cotizaciones.');
    api.guardarCotizacion(token, _dDesdeCotAdic(c, bloques));
    db.prepare('DELETE FROM adicionales_proyecto WHERE id_proyecto=? AND id_material=?').run(idProyecto, idMaterial);
    return { ok: true };
  };

  const _comparativoBaseAdic = api.comparativoCompras;
  api.comparativoCompras = (token, idProyecto) => {
    const d = _comparativoBaseAdic(token, idProyecto);
    try {
      const ref = _refCotAdic(idProyecto), tc = _tcAdic(ref);
      const marcas = {};
      db.prepare(`SELECT a.id_material, a.id_cotizacion, a.cantidad, a.motivo, c.estatus FROM adicionales_proyecto a
                JOIN cotizaciones c ON c.id=a.id_cotizacion WHERE a.id_proyecto=?`).all(idProyecto).forEach(x => { marcas[x.id_material] = x; });
      let aparte = 0;
      d.filas.forEach(r => {
        const m = db.prepare('SELECT * FROM materiales WHERE id=?').get(r.idMaterial);
        r.precioSugerido = m ? redondea(precioDe(m) / tc) : 0;
        r.puedeAdicional = !!(r.noCotizado && m && !m.es_servicio && ref);
        const k = marcas[r.idMaterial];
        if (k && r.noCotizado && ['Borrador', 'Enviada'].indexOf(k.estatus) >= 0) {
          r.adicional = { cot: k.id_cotizacion, estatus: k.estatus, cantidad: k.cantidad, motivo: k.motivo || '' };
          aparte += r.importeReal; r.impactoPrecio = 0;
        }
      });
      d.impactoPrecio = redondea(d.filas.reduce((a, r) => a + r.impactoPrecio, 0));
      d.impactoPct = d.totalCotizado > 0 ? redondea(d.impactoPrecio * 100 / d.totalCotizado, 1) : null;
      d.adicionalesAparte = redondea(aparte);
      d.moneda = ref && ref.moneda === 'USD' ? 'USD' : 'MXN';
      const ab = _cotAdicAbierta(idProyecto);
      d.cotAdicionalAbierta = ab ? ab.id : '';
      /* Lo que los técnicos declararon adicional en reportes y no tiene compra en este proyecto. */
      d.reportesAdicionales = db.prepare(`
      SELECT rm.id_material idMaterial, MIN(rm.descripcion) descripcion, MIN(rm.unidad) unidad, SUM(rm.adicional) cantidad, GROUP_CONCAT(DISTINCT rm.folio) folios
      FROM reporte_materiales rm JOIN reportes r ON r.folio = rm.folio
      WHERE r.id_proyecto=? AND COALESCE(r.eliminado,0)=0 AND COALESCE(rm.adicional,0)>0
      GROUP BY COALESCE(NULLIF(rm.id_material,''), rm.descripcion)`).all(idProyecto)
        .map(x => {
          const m = x.idMaterial ? db.prepare('SELECT * FROM materiales WHERE id=?').get(x.idMaterial) : null;
          return Object.assign({}, x, { enCatalogo: !!m, esServicio: !!(m && m.es_servicio), precioSugerido: m ? redondea(precioDe(m) / tc) : 0,
                                        nombre: m ? m.nombre : x.descripcion, unidad: m ? m.unidad : x.unidad, cantidad: redondea(x.cantidad, 2) });
        })
        .filter(x => !x.esServicio && !(x.idMaterial && (marcas[x.idMaterial] || d.filas.some(f => f.idMaterial === x.idMaterial && f.noCotizado))));
    } catch (e) { console.error('[adicionales] comparativo:', e.message); }
    return d;
  };

  /* ═══════ TABLA DE SUSTITUCIONES ═══════════════════════════════════ */
  db.exec(`CREATE TABLE IF NOT EXISTS sustituciones(
  id TEXT PRIMARY KEY, id_proyecto TEXT, id_cotizado TEXT, id_sustituto TEXT,
  motivo TEXT, creado_por TEXT, fecha TEXT,
  UNIQUE(id_proyecto, id_sustituto))`);

  /* ═══════ SUSTITUCIONES DE MODELO POR PROYECTO ═════════════════════ */
  api.vincularSustituto = (token, idProyecto, idCotizado, idSustituto, motivo) => {
    const u = exigir(token);
    if (!idProyecto || !idCotizado || !idSustituto) throw new Error('Faltan datos para la vinculación.');
    if (idCotizado === idSustituto) throw new Error('El material cotizado y el sustituto no pueden ser el mismo.');
    const nom = id => (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(id) || {}).nombre || id;
    let mx = 0;
    db.prepare("SELECT id FROM sustituciones WHERE id LIKE 'SUS-%'").all().forEach(x => {
      const n = parseInt(String(x.id).slice(4), 10); if (!isNaN(n) && n > mx) mx = n;
    });
    const id = 'SUS-' + String(mx + 1).padStart(4, '0');
    db.prepare(`INSERT INTO sustituciones(id,id_proyecto,id_cotizado,id_sustituto,motivo,creado_por,fecha)
              VALUES(?,?,?,?,?,?,?)
              ON CONFLICT(id_proyecto,id_sustituto) DO UPDATE SET id_cotizado=excluded.id_cotizado, motivo=excluded.motivo`)
      .run(id, idProyecto, idCotizado, idSustituto, motivo || '', u.id, hoy());
    return { ok: true, cotizado: nom(idCotizado), sustituto: nom(idSustituto) };
  };

  api.quitarSustituto = (token, idProyecto, idSustituto) => {
    exigir(token);
    const n = db.prepare('DELETE FROM sustituciones WHERE id_proyecto=? AND id_sustituto=?').run(idProyecto, idSustituto).changes;
    return { ok: true, quitadas: n };
  };

  api.sustitucionesProyecto = (token, idProyecto) => {
    exigir(token);
    const nom = id => (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(id) || {}).nombre || id;
    return db.prepare('SELECT * FROM sustituciones WHERE id_proyecto=? ORDER BY rowid').all(idProyecto)
      .map(s => ({ id: s.id, idCotizado: s.id_cotizado, cotizado: nom(s.id_cotizado),
                   idSustituto: s.id_sustituto, sustituto: nom(s.id_sustituto), motivo: s.motivo, fecha: s.fecha }));
  };

  /* ═══════ DESGLOSE DE ÓRDENES POR MATERIAL EN PROYECTO ════════════ */
  api.entradasDeMaterialEnProyecto = (token, idProyecto, idMaterial) => {
    exigir(token);
    if (!idProyecto || !idMaterial) return { idMaterial, nombre: '', ordenes: [] };
    const subs = db.prepare('SELECT id_sustituto FROM sustituciones WHERE id_proyecto=? AND id_cotizado=?')
      .all(idProyecto, idMaterial).map(s => s.id_sustituto);
    const ids = [idMaterial, ...subs];
    const ph = ids.map(() => '?').join(',');
    const filas = db.prepare(
      `SELECT id_orden, fecha, id_material, cantidad, unidad, costo, id_proveedor
     FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 AND id_material IN (${ph})
     ORDER BY fecha, id_orden`).all(idProyecto, ...ids);
    const prov = nombreMap('proveedores');
    const nomMat = id => (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(id) || {}).nombre || id;
    const porOrden = new Map();
    filas.forEach(f => {
      const o = porOrden.get(f.id_orden) || {
        orden: f.id_orden, fecha: f.fecha, proveedor: prov[f.id_proveedor] || f.id_proveedor || '',
        cantidad: 0, unidad: f.unidad || '', renglones: []
      };
      o.cantidad = redondea(o.cantidad + Number(f.cantidad || 0), 2);
      o.renglones.push({
        material: nomMat(f.id_material), esSustituto: f.id_material !== idMaterial,
        cantidad: f.cantidad, unidad: f.unidad || '', costo: redondea(f.costo || 0)
      });
      porOrden.set(f.id_orden, o);
    });
    return { idMaterial, nombre: nomMat(idMaterial), ordenes: [...porOrden.values()] };
  };
};
