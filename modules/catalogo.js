/* modules/catalogo.js — catálogo de productos, costos, utilidad, categorías y unidades SAT
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db, siguienteId, stockDe, CONVENCIONES } = require('../db');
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
      margenPct: margenDe(m), precio: precioDe(m), esServicio: !!m.es_servicio, proveedor: m.proveedor || ''
    };
  }

  /* Bitácora de costos: se agrega un renglón cada vez que el costo cambia.
   * Nunca se modifica el anterior — sin esto no se puede explicar por qué una
   * cotización de hoy salió distinta a la del mes pasado. */
  function registrarCosto(idMaterial, costo, idUsuario, origen) {
    if (!(costo > 0)) return;
    const ult = db.prepare('SELECT costo FROM historial_costos WHERE id_material=? ORDER BY rowid DESC LIMIT 1').get(idMaterial);   /* importar-catalogo-v1: rowid y no id (HC-10000 < HC-9999 como texto) */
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
    return db.prepare('SELECT id,fecha,costo,origen,usuario FROM historial_costos WHERE id_material=? ORDER BY rowid DESC LIMIT 20')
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

  /* ===================== importar-catalogo-v1: carga masiva desde Excel / CSV =====================
     materialesPrevisualizarImport(token, archivo, op) → columnas, mapeo, conteos y las primeras 10 filas (no escribe nada)
     materialesImportarMasivo(token, archivo, op)      → hace lo mismo y lo guarda en UNA transacción
       archivo = { nombre, base64 }
       op = { mapeo: {modelo, marca, descripcion, costo, claveSat, unidad, categoria} (índice de columna, -1 = no viene),
              filaEncabezado, proveedor, moneda: 'MXN'|'USD', tipoCambio, unidad, marcaFija,
              actualizarExistentes, actualizarDescripcion, modoPrecio: 'costo'|'margen', margenPct }
     Llave: UPPER(marca)+UPPER(modelo) (en la tabla: tipo_almacen e id_cliente).
     El catálogo está en PESOS (igual que moneda-catalogo-v1): una lista en USD se convierte con el tipo de cambio.
     Existe → costo, clave SAT y (si se pide) descripción; proveedor solo si estaba vacío.
     Nuevo → unidad por omisión (PIEZA), proveedor indicado, tipo Material; la clave SAT de 8 dígitos es obligatoria. */
  const IMP = require('../lib/importar-materiales');
  const _impMay = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toUpperCase();
  function _impLlave(marca, modelo) { return _impMay(marca) + '\u0001' + _impMay(modelo); }
  function _impGuardia(token, fn) {
    const u = exigir(token);
    if (typeof ctx._permExigeSiempre === 'function') ctx._permExigeSiempre(u, fn);
    else if (!(u.accesos && u.accesos.almacen)) throw new Error('No tienes permiso para editar el catálogo.');
    return u;
  }
  async function _impAnaliza(archivo, op) {
    op = (op && typeof op === 'object') ? op : {};
    if (!archivo || typeof archivo.base64 !== 'string' || !archivo.base64) throw new Error('Elige un archivo .xlsx o .csv.');
    const nombre = String(archivo.nombre || '');
    if (!/\.(xlsx|xlsm|csv|txt|xls)$/i.test(nombre)) throw new Error('El archivo debe ser .xlsx o .csv.');
    const buf = Buffer.from(archivo.base64, 'base64');
    const { hoja, filas } = await IMP.leerTabla(buf, nombre);
    const auto = IMP.detectarEncabezado(filas);
    let filaEnc = auto.fila;
    if (op.filaEncabezado !== undefined && op.filaEncabezado !== null && op.filaEncabezado !== '' && Number(op.filaEncabezado) >= 0) filaEnc = Math.min(Math.floor(Number(op.filaEncabezado)), Math.max(filas.length - 1, 0));
    const det = filaEnc === auto.fila ? auto : IMP.detectarEncabezado(filas, filaEnc);
    const columnas = det.columnas;
    const mapeo = {};
    const mIn = (op.mapeo && typeof op.mapeo === 'object') ? op.mapeo : null;
    IMP.CAMPOS.forEach(k => {
      const v = mIn && mIn[k] !== undefined && mIn[k] !== null && mIn[k] !== '' ? Number(mIn[k]) : (mIn ? -1 : det.mapeo[k]);
      mapeo[k] = (Number.isInteger(v) && v >= 0 && v < Math.max(columnas.length, 1)) ? v : -1;
    });
    const moneda = String(op.moneda || (det.formato === 'SYSCOM' ? 'USD' : 'MXN')).toUpperCase() === 'USD' ? 'USD' : 'MXN';
    const tc = moneda === 'USD' ? numOpc(op.tipoCambio) : 1;
    const proveedor = _impMay(op.proveedor || (det.formato === 'SYSCOM' ? 'SYSCOM' : ''));
    const uniDef = _unidadCanon(op.unidad || 'PIEZA') || _unidadCanon('PIEZA') || 'PIEZA';
    const marcaFija = _impMay(op.marcaFija);
    const actExist = op.actualizarExistentes !== false;
    const actDesc = !!op.actualizarDescripcion;
    const modoPrecio = op.modoPrecio === 'margen' ? 'margen' : 'costo';
    const margen = modoPrecio === 'margen' ? numOpc(op.margenPct) : null;

    /* qué falta para poder importar (la vista previa se muestra igual) */
    const faltas = [];
    if (mapeo.modelo < 0) faltas.push('Elige la columna del Modelo.');
    if (mapeo.marca < 0 && !marcaFija) faltas.push('Elige la columna de la Marca (o escribe una marca fija).');
    if (mapeo.costo < 0) faltas.push('Elige la columna del Costo / precio.');
    if (mapeo.descripcion < 0) faltas.push('Elige la columna de la Descripción.');
    if (moneda === 'USD' && !(tc > 0)) faltas.push('Escribe el tipo de cambio: el catálogo está en pesos y los costos en USD se convierten con él.');
    if (!proveedor) faltas.push('Escribe el proveedor.');
    if (modoPrecio === 'margen' && (margen === null || margen < -100)) faltas.push('Escribe el % de utilidad para recalcular el precio.');

    /* catálogo actual por marca+modelo */
    const porLlave = new Map();
    db.prepare('SELECT * FROM materiales').all().forEach(m => {
      if (!String(m.id_cliente || '').trim()) return;
      const k = _impLlave(m.tipo_almacen, m.id_cliente);
      if (!porLlave.has(k)) porLlave.set(k, []);
      porLlave.get(k).push(m);
    });

    const cel = (f, k) => (mapeo[k] >= 0 ? f[mapeo[k]] : '');
    const txt = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    const vistos = new Map();
    const res = [];
    const cuenta = { nuevos: 0, actualizar: 0, omitidos: 0, errores: 0, total: 0 };
    for (let r = filaEnc + 1; r < filas.length; r++) {
      const f = filas[r] || [];
      if (f.every(c => String(c).trim() === '')) continue;
      cuenta.total++;
      const modelo = _impMay(cel(f, 'modelo'));
      const marca = _impMay(cel(f, 'marca')) || marcaFija;
      const descOrig = txt(cel(f, 'descripcion'));
      const descripcion = _impMay(IMP.limpiarDescripcion(descOrig, modelo));
      const costoArch = IMP.numeroDe(cel(f, 'costo'));
      const costo = (costoArch > 0 && tc > 0) ? redondea(costoArch * tc, 2) : null;
      const satTxt = txt(cel(f, 'claveSat'));
      const sat = IMP.claveSat8(cel(f, 'claveSat'));
      const uniArch = mapeo.unidad >= 0 ? _unidadCanon(cel(f, 'unidad')) : '';
      const categoria = mapeo.categoria >= 0 ? _impMay(cel(f, 'categoria')) : '';
      const x = { fila: r + 1, marca, modelo, descripcionOriginal: descOrig, descripcion, costoArchivo: costoArch, costo, claveSat: sat, unidad: uniArch || uniDef, categoria, accion: '', motivo: '', id: '' };
      const mal = (m) => { x.accion = 'error'; x.motivo = m; cuenta.errores++; };
      const omite = (m) => { x.accion = 'omitido'; x.motivo = m; cuenta.omitidos++; };
      if (!modelo) mal('Sin modelo');
      else if (!marca) mal('Sin marca');
      else if (!(costoArch > 0)) mal('Sin costo válido' + (txt(cel(f, 'costo')) ? ' ("' + txt(cel(f, 'costo')).slice(0, 20) + '")' : ''));
      else {
        const k = _impLlave(marca, modelo);
        if (vistos.has(k)) omite('Repetido en el archivo (fila ' + vistos.get(k) + ')');
        else {
          vistos.set(k, x.fila);
          const ex = porLlave.get(k) || [];
          if (ex.length > 1) mal('Hay ' + ex.length + ' materiales con esa marca y modelo (' + ex.map(m => m.id).join(', ') + ')');
          else if (ex.length === 1) {
            const m = ex[0]; x.id = m.id;
            if (!actExist) omite('Ya existe (' + m.id + ') y elegiste no actualizar existentes');
            else {
              const cambios = [];
              if (Number(m.costo || 0) !== costo) cambios.push('costo');
              if (sat && sat !== String(m.clave_sat || '')) cambios.push('clave SAT');
              if (actDesc && descripcion && descripcion !== String(m.nombre || '')) cambios.push('descripción');
              if (modoPrecio === 'margen' && margen !== null && (Number(m.margen_pct) !== margen || m.margen_pct === null || Number(m.precio_venta) > 0)) cambios.push('precio');
              if (!cambios.length) omite('Ya está igual (' + m.id + ')');
              else {
                x.accion = 'actualizar'; x.cambios = cambios; cuenta.actualizar++;
                x.costoAnterior = Number(m.costo || 0); x.descripcionActual = m.nombre || '';
                if (!sat && satTxt) x.motivo = 'Clave SAT del archivo no es de 8 dígitos: se conserva la actual';
              }
            }
          } else if (!sat) mal(satTxt ? 'Clave SAT inválida ("' + satTxt.slice(0, 15) + '"): deben ser 8 dígitos' : 'Sin clave SAT (obligatoria en materiales nuevos)');
          else if (!descripcion) mal('Sin descripción');
          else { x.accion = 'nuevo'; cuenta.nuevos++; }
        }
      }
      res.push(x);
    }
    const tipo = (a) => res.filter(x => x.accion === a);
    return {
      archivo: nombre, hoja, formato: det.formato, filaEncabezado: filaEnc, filaEncabezadoDetectada: auto.fila,
      columnas, mapeo, moneda, tipoCambio: moneda === 'USD' ? tc : 1, proveedor, unidad: uniDef, marcaFija,
      actualizarExistentes: actExist, actualizarDescripcion: actDesc, modoPrecio, margenPct: margen,
      faltas, cuenta, filas: res,
      muestra: res.slice(0, 10),
      errores: tipo('error').concat(tipo('omitido')).slice(0, 200).map(x => ({ fila: x.fila, modelo: x.modelo, accion: x.accion, motivo: x.motivo }))
    };
  }

  api.materialesPrevisualizarImport = async (token, archivo, op) => {
    _impGuardia(token, 'materialesPrevisualizarImport');
    const a = await _impAnaliza(archivo, op);
    delete a.filas;
    return a;
  };

  api.materialesImportarMasivo = async (token, archivo, op) => {
    const u = _impGuardia(token, 'materialesImportarMasivo');
    const a = await _impAnaliza(archivo, op);
    if (a.faltas.length) throw new Error(a.faltas.join(' '));
    const nuevos = a.filas.filter(x => x.accion === 'nuevo'), act = a.filas.filter(x => x.accion === 'actualizar');
    if (!nuevos.length && !act.length) throw new Error('No hay nada que importar: todos los renglones se omiten o tienen error.');
    const origen = 'Importación ' + (a.proveedor || 'Excel') + (a.moneda === 'USD' ? ' (USD × ' + a.tipoCambio + ')' : '');
    const margen = a.modoPrecio === 'margen' ? a.margenPct : null;
    const ins = db.prepare(`INSERT INTO materiales(id,codigo,nombre,categoria,unidad,stock_min,notas,costo,precio_venta,clave_sat,margen_pct,tipo_almacen,id_cliente,es_servicio,proveedor)
                            VALUES(?,?,?,?,?,0,'',?,NULL,?,?,?,?,0,?)`);
    const upd = db.prepare(`UPDATE materiales SET costo=?, clave_sat=CASE WHEN ?<>'' THEN ? ELSE clave_sat END,
                            nombre=CASE WHEN ?=1 AND ?<>'' THEN ? ELSE nombre END,
                            proveedor=CASE WHEN COALESCE(proveedor,'')='' THEN ? ELSE proveedor END WHERE id=?`);
    const updPrecio = db.prepare('UPDATE materiales SET margen_pct=?, precio_venta=NULL WHERE id=?');
    const regCat = db.prepare('INSERT OR IGNORE INTO categorias(nombre) VALUES(?)');
    const conv = CONVENCIONES.material, convHc = CONVENCIONES.costo;
    const insHc = db.prepare('INSERT INTO historial_costos(id,fecha,id_material,costo,origen,usuario) VALUES(?,?,?,?,?,?)');
    const fechaHc = _ahoraMx();
    const subeFolio = db.prepare(`INSERT INTO folios_maximos(concepto,maximo) VALUES(?,?)
                                  ON CONFLICT(concepto) DO UPDATE SET maximo=MAX(maximo, excluded.maximo)`);
    /* Folios en bloque: siguienteId() revisa toda la tabla en cada llamada; con miles de renglones se pide UNA vez y se cuenta. */
    let hcN = null;
    const bitacora = (idMat, costo) => {
      if (hcN === null) hcN = parseInt(siguienteId('costo').slice(convHc.prefijo.length), 10); else hcN++;
      insHc.run(convHc.prefijo + String(hcN).padStart(convHc.ancho, '0'), fechaHc, idMat, Number(costo), origen, u.id || '');
    };
    const hecho = db.transaction(() => {
      let n = 0, ultimo = 0;
      if (nuevos.length) { const id0 = siguienteId('material'); n = parseInt(id0.slice(conv.prefijo.length), 10); }
      const ids = [];
      nuevos.forEach((x, i) => {
        const num = n + i; ultimo = num;
        const id = conv.prefijo + String(num).padStart(conv.ancho, '0');
        ins.run(id, '', x.descripcion, x.categoria || '', x.unidad, x.costo, x.claveSat, margen, x.marca, x.modelo, a.proveedor);
        if (x.categoria) regCat.run(x.categoria);
        bitacora(id, x.costo);
        ids.push(id);
      });
      if (ultimo) subeFolio.run('material', ultimo);
      act.forEach(x => {
        upd.run(x.costo, x.claveSat || '', x.claveSat || '', a.actualizarDescripcion ? 1 : 0, x.descripcion || '', x.descripcion || '', a.proveedor, x.id);
        if (margen !== null) updPrecio.run(margen, x.id);
        if (Number(x.costoAnterior || 0) !== Number(x.costo)) bitacora(x.id, x.costo);   /* como registrarCosto: solo si el costo cambió */
      });
      if (hcN !== null) subeFolio.run('costo', hcN);
      return ids;
    })();
    console.log('[importar-catalogo]', u.nombre || u.id, a.archivo, 'nuevos', nuevos.length, 'actualizados', act.length, 'omitidos', a.cuenta.omitidos, 'errores', a.cuenta.errores);
    return {
      nuevos: nuevos.length, actualizados: act.length, omitidos: a.cuenta.omitidos, errores: a.cuenta.errores, total: a.cuenta.total,
      primerId: hecho[0] || '', ultimoId: hecho[hecho.length - 1] || '', detalleErrores: a.errores,
      productos: db.prepare('SELECT * FROM materiales ORDER BY rowid DESC').all().map(mapProducto)
    };
  };
  /* /importar-catalogo-v1 */

  Object.assign(ctx, { redondea });
};
