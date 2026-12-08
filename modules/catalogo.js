/* modules/catalogo.js — catálogo de productos, costos, utilidad, categorías y unidades SAT
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db, siguienteId, stockDe } = require('../db');
const { _ahoraMx } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api } = ctx;
  Object.assign(ctx, { precioDe, mapProducto, registrarCosto, numOpc, _catUS });   /* funciones (declaradas abajo) */

  /* ===================== PRODUCTOS ===================== */
  /* REGLA DE PRECIO (Fase 1): el costo manda.
   *   - Si el producto tiene precio de lista capturado, ESE gana.
   *   - Si no, el precio sale de costo x (1 + margen/100).
   * Así funcionan los dos casos: el producto con precio negociado y el que
   * solo tiene costo de proveedor. */
  const redondea = (n, d = 2) => Math.round(Number(n) * Math.pow(10, d)) / Math.pow(10, d);

  function margenDe(m) {
    if (m.margen_pct !== null && m.margen_pct !== undefined) return Number(m.margen_pct);
    if (m.costo > 0 && m.precio_venta > 0) return redondea((m.precio_venta - m.costo) * 100 / m.costo, 1);
    return null;
  }
  function precioDe(m) {
    if (m.precio_venta > 0) return redondea(m.precio_venta);
    const mg = margenDe(m);
    if (m.costo > 0 && mg !== null) return redondea(m.costo * (1 + mg / 100));
    return 0;
  }
  function mapProducto(m) {
    return {
      id: m.id, codigo: m.codigo, nombre: m.nombre, categoria: m.categoria, unidad: m.unidad,
      stockMin: m.stock_min, stock: m.es_servicio ? 0 : stockDe(m.id), notas: m.notas,
      costo: m.costo || 0, precioVenta: m.precio_venta || 0, claveSat: m.clave_sat || '', marca: m.tipo_almacen || '', modelo: m.id_cliente || '',
      margenPct: margenDe(m), precio: precioDe(m), esServicio: !!m.es_servicio
    };
  }

  /* Bitácora de costos: se agrega un renglón cada vez que el costo cambia.
   * Nunca se modifica el anterior — sin esto no se puede explicar por qué una
   * cotización de hoy salió distinta a la del mes pasado. */
  function registrarCosto(idMaterial, costo, idUsuario, origen) {
    if (!(costo > 0)) return;
    const ult = db.prepare('SELECT costo FROM historial_costos WHERE id_material=? ORDER BY id DESC LIMIT 1').get(idMaterial);
    if (ult && Number(ult.costo) === Number(costo)) return;   // mismo costo, no duplicar
    db.prepare('INSERT INTO historial_costos(id,fecha,id_material,costo,origen,usuario) VALUES(?,?,?,?,?,?)')
      .run(siguienteId('costo'), _ahoraMx(),
           idMaterial, Number(costo), origen || 'Catálogo', idUsuario || '');
  }

  /* Normaliza lo que llega del formulario. Campo vacío = null, no cero:
   * un margen sin capturar no es lo mismo que un margen de 0%. */
  function numOpc(v) {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? null : n;
  }

  api.getDatosProductos = (token) => {
    exigir(token);
    const productos = db.prepare('SELECT * FROM materiales ORDER BY rowid DESC').all().map(mapProducto);
    return {
      url: '', productos,
      categorias: db.prepare('SELECT nombre FROM categorias').all().map(r => r.nombre),
      unidades: db.prepare('SELECT nombre FROM unidades').all().map(r => r.nombre)
    };
  };
  /* catalogo-tipo-v1 */
  /* unidades-homogeneas-v1: unidad y clave SAT homogéneas */
  try { db.exec('ALTER TABLE unidades ADD COLUMN clave_sat TEXT'); } catch (e) { /* ya existe */ }
  const _UNIDADES_BASE = [["PIEZA","H87"],["SERVICIO","E48"],["LOTE","XLT"],["BOBINA","XBB"],["METRO LINEAL","LM"],["CAJA","XBX"],["JUEGO","SET"],["ROLLO","XRO"],["BOLSA","XBG"]];
  _UNIDADES_BASE.forEach(([n, k]) => {
    db.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)').run(n);
    db.prepare("UPDATE unidades SET clave_sat=? WHERE nombre=? AND COALESCE(clave_sat,'')=''").run(k, n);
  });
  db.prepare("DELETE FROM unidades WHERE nombre<>upper(nombre) AND upper(nombre) IN (SELECT nombre FROM unidades)").run();
  const _ALIAS_UNI = {"PZA":"PIEZA","PZ":"PIEZA","PZAS":"PIEZA","PIEZAS":"PIEZA","SERV":"SERVICIO","SERVICIOS":"SERVICIO","MTS":"METRO LINEAL","MT":"METRO LINEAL","M":"METRO LINEAL","METRO":"METRO LINEAL","METROS":"METRO LINEAL","LOTES":"LOTE","BOBINAS":"BOBINA","CAJAS":"CAJA","JUEGOS":"JUEGO","ROLLOS":"ROLLO","BOLSAS":"BOLSA"};
  function _limpiaSat(s) { return String(s == null ? '' : s).replace(/[\u200B-\u200D\u2060\uFEFF\s]/g, ''); }
  function _unidadCanon(u) {
    const k = String(u || '').trim().replace(/\.$/, '').toUpperCase(); if (!k) return '';
    const w = _ALIAS_UNI[k] || k;
    const r = db.prepare('SELECT nombre FROM unidades WHERE upper(nombre)=? ORDER BY (nombre=upper(nombre)) DESC').get(w);
    return r ? r.nombre : '';
  }
  /* unidad y clave SAT de una partida: si está ligada a un producto, MANDA el catálogo */
  function _catUS(idMaterial, unidad, claveSat) {
    let uni = _unidadCanon(unidad) || String(unidad || '').trim(), sat = _limpiaSat(claveSat);
    if (idMaterial) {
      const m = db.prepare('SELECT unidad,clave_sat FROM materiales WHERE id=?').get(idMaterial);
      if (m) { const c = _unidadCanon(m.unidad); if (c) uni = c; const s = _limpiaSat(m.clave_sat); if (s) sat = s; }
    }
    return { unidad: uni || 'PIEZA', claveSat: sat };
  }
  function _validaProducto(d, id) {
    d = Object.assign({}, d || {});
    let serv = d.esServicio;
    if ((serv === undefined || serv === null || serv === '') && id) { const r = db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(id); if (r) serv = !!r.es_servicio; }
    if (serv === undefined || serv === null || serv === '') return d;  /* el tipo lo exige crearProducto */
    serv = (serv === true || serv === 1 || serv === '1' || serv === 'true');
    let uni = _unidadCanon(d.unidad);
    if (!uni && serv) uni = _unidadCanon('SERVICIO');
    if (!uni) throw new Error('Elige la unidad de la lista (ahí está su clave SAT de unidad).');
    const sat = _limpiaSat(d.claveSat);
    if (!serv && !/^\d{8}$/.test(sat)) throw new Error('La clave SAT es obligatoria en materiales (8 dígitos).');
    if (serv && sat && !/^\d{8}$/.test(sat)) throw new Error('La clave SAT debe tener 8 dígitos.');
    d.unidad = uni; d.claveSat = sat; return d;
  }
  api.crearProducto = (token, d) => {
    d = _validaProducto(d, null);
    const u = exigir(token);
    if (d.esServicio === undefined || d.esServicio === null || d.esServicio === '') throw new Error('Indica si es Material o Servicio.');
    const id = siguienteId('material');
    const costo = numOpc(d.costo), precio = numOpc(d.precioVenta), margen = numOpc(d.margenPct);
    db.prepare(`INSERT INTO materiales(id,codigo,nombre,categoria,unidad,stock_min,notas,
                costo,precio_venta,clave_sat,margen_pct) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, d.codigo || '', d.nombre, d.categoria || '', d.unidad || '',
           Number(d.stockMin) || 0, d.notas || '', costo, precio, d.claveSat || '', margen);
    db.prepare('UPDATE materiales SET es_servicio=? WHERE id=?').run(d.esServicio ? 1 : 0, id);
    /* catalogo-marca-modelo-v1: marca y modelo (en la tabla se llaman tipo_almacen e id_cliente) */
    if (d.marca !== undefined || d.modelo !== undefined) db.prepare('UPDATE materiales SET tipo_almacen=?, id_cliente=? WHERE id=?').run(String(d.marca || '').trim(), String(d.modelo || '').trim(), id);
    registrarCosto(id, costo, u.id, 'Alta de producto');
    return { id, producto: mapProducto(db.prepare('SELECT * FROM materiales WHERE id=?').get(id)) };
  };
  api.actualizarProducto = (token, id, d) => {
    d = _validaProducto(d, id);
    const u = exigir(token);
    const antes = db.prepare('SELECT costo FROM materiales WHERE id=?').get(id);
    const costo = numOpc(d.costo), precio = numOpc(d.precioVenta), margen = numOpc(d.margenPct);
    db.prepare(`UPDATE materiales SET codigo=?,nombre=?,categoria=?,unidad=?,stock_min=?,notas=?,
                costo=?,precio_venta=?,clave_sat=?,margen_pct=? WHERE id=?`)
      .run(d.codigo || '', d.nombre, d.categoria || '', d.unidad || '', Number(d.stockMin) || 0,
           d.notas || '', costo, precio, d.claveSat || '', margen, id);
    if (d.esServicio !== undefined) db.prepare('UPDATE materiales SET es_servicio=? WHERE id=?').run(d.esServicio ? 1 : 0, id);
    if (d.marca !== undefined || d.modelo !== undefined) db.prepare('UPDATE materiales SET tipo_almacen=?, id_cliente=? WHERE id=?').run(String(d.marca || '').trim(), String(d.modelo || '').trim(), id);
    if (antes && Number(antes.costo || 0) !== Number(costo || 0)) registrarCosto(id, costo, u.id, 'Cambio en catálogo');
    return { id, producto: mapProducto(db.prepare('SELECT * FROM materiales WHERE id=?').get(id)) };
  };
  /* Utilidad en bloque. No es un margen global escondido: escribe el valor en
   * cada producto, uno por uno, y después cada quien se edita por separado.
   * Por omisión solo toca los que NO tienen utilidad capturada, para no pisar
   * los márgenes reales que ya venían de la hoja. */
  function filtroMargen(f) {
    let where = ' WHERE 1=1';
    const args = [];
    if (f && f.categoria) { where += ' AND categoria=?'; args.push(f.categoria); }
    if (f && f.soloSinUtilidad) where += ' AND margen_pct IS NULL';
    if (f && f.soloConCosto) where += ' AND costo > 0';
    return { where, args };
  }
  api.contarMargen = (token, filtro) => {
    exigir(token);
    const { where, args } = filtroMargen(filtro);
    return db.prepare('SELECT COUNT(*) c FROM materiales' + where).get(...args).c;
  };
  api.aplicarMargen = (token, filtro) => {
    exigir(token);
    const margen = numOpc(filtro && filtro.margenPct);
    if (margen === null) throw new Error('Captura el porcentaje de utilidad.');
    if (margen < -100) throw new Error('La utilidad no puede ser menor a -100%.');
    const { where, args } = filtroMargen(filtro);
    const r = db.prepare('UPDATE materiales SET margen_pct=?' + where).run(margen, ...args);
    return {
      actualizados: r.changes,
      productos: db.prepare('SELECT * FROM materiales ORDER BY rowid DESC').all().map(mapProducto)
    };
  };
  api.getHistorialCostos = (token, idMaterial) => {
    exigir(token);
    return db.prepare('SELECT id,fecha,costo,origen,usuario FROM historial_costos WHERE id_material=? ORDER BY id DESC LIMIT 20')
      .all(idMaterial);
  };
  api.eliminarProducto = (token, id) => { exigir(token); db.prepare('DELETE FROM materiales WHERE id=?').run(id); return { id, eliminado: true }; };
  api.agregarCategoria = (token, nombre) => { exigir(token); db.prepare('INSERT OR IGNORE INTO categorias(nombre) VALUES(?)').run(String(nombre).trim()); return String(nombre).trim(); };
  api.agregarUnidad = (token, nombre, claveSat) => {
    const u = exigir(token);
    if (!(u.accesos && u.accesos.personal)) throw new Error('Solo el administrador puede dar de alta una unidad nueva (necesita su clave SAT).');
    const n = String(nombre || '').trim().toUpperCase(), k = String(claveSat || '').trim().toUpperCase();
    if (!n) throw new Error('Escribe el nombre de la unidad.');
    if (!/^[A-Z0-9]{2,3}$/.test(k)) throw new Error('La clave SAT de la unidad lleva 2 o 3 caracteres (ej. H87, E48, LM).');
    db.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)').run(n);
    db.prepare("UPDATE unidades SET clave_sat=? WHERE nombre=? AND COALESCE(clave_sat,'')=''").run(k, n);
    return n;
  };

  Object.assign(ctx, { redondea });
};
