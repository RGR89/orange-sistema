/* modules/seguridad.js — seguridad-v1: permiso de costos (_costosFiltra) y limpieza de sesiones
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db } = require('../db');
const { validarSesion } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api, numOpc, _usrEsAdmin, _permLee } = ctx;
  Object.assign(ctx, { _costosFiltra, tienePermisoCostos });   /* funciones (declaradas abajo); tienePermisoCostos: cotizacion-financiera-v1 */

  /* seguridad-v1 (costos): el permiso especial "Ver costos y utilidad" se respeta en el SERVIDOR.
     - Quien no lo tiene recibe null en costo, utilidad, margen, impacto y costos de partidas/entradas.
     - El recorte se hace solo en la respuesta que sale al navegador (_costosFiltra, en el despachador /api/:fn):
       las llamadas internas entre funciones api.* siguen viendo los números completos.
     - Al guardar, si un usuario sin el permiso manda el costo vacío o en 0 (porque no lo vio), se conserva el costo
       que ya estaba (o el del catálogo, como haría la pantalla), para que consultar y guardar no borre costos. */
  function tienePermisoCostos(usr) {
    try {
      const u = (typeof usr === 'string') ? validarSesion(usr) : usr;
      if (!u || !u.id) return false;
      if (u.nivel === 'Administrador total' || _usrEsAdmin(u)) return true;
      const f = db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(u.id);
      const p = _permLee(f && f.permisos_v2);
      /* sin permisos_v2 todavía: misma regla que la migración (Cotización o Almacén => costos) */
      if (!p) return !!(u.accesos && (u.accesos.cotizacion || u.accesos.almacen));
      const e = Array.isArray(p.e) ? p.e : [];
      return e.includes('costos') || e.includes('usuarios');
    } catch (e) { console.error('[costos-servidor] permiso:', e.message); return false; }
  }
  function _cNull(o, claves) {
    if (!o || typeof o !== 'object') return;
    claves.forEach(k => { if (Object.prototype.hasOwnProperty.call(o, k)) o[k] = null; });
  }
  function _cCada(a, claves) { if (Array.isArray(a)) a.forEach(x => _cNull(x, claves)); }
  function _cCotizacion(c) {
    _cNull(c, ['costo', 'utilidad', 'utilidadPct', 'margen_pct']);
    if (c && Array.isArray(c.bloques)) c.bloques.forEach(b => _cCada(b && b.partidas, ['costo']));
  }
  function _cProductos(r) {
    _cCada(r && r.productos, ['costo', 'margenPct']);
    _cNull(r && r.producto, ['costo', 'margenPct']);
  }
  function _cMeta(m) { _cNull(m, ['costo', 'utilidad', 'utilidadPct', 'costoMaterial', 'costoServicio']); }
  function _cProyecto(p) {
    if (!p || typeof p !== 'object') return;
    _cCada(p.cotizaciones, ['costo', 'utilidad']);
    _cCada(p.entradas, ['costo']);
    _cMeta(p.meta);
    _cNull(p.comprado, ['importe']);
  }
  const _COSTOS_FILTROS = {
    listarCotizaciones: r => _cCada(r, ['costo', 'utilidad', 'utilidadPct']),
    getCotizacion: _cCotizacion, guardarCotizacion: _cCotizacion, crearCotizacion: _cCotizacion, duplicarCotizacion: _cCotizacion,
    getDatosCotizacion: r => { _cCada(r.productos, ['costo']); _cCada(r.materiales, ['costo', 'margenPct']); },
    verCotizacionProyecto: r => _cNull(r, ['costo', 'utilidad']),
    getProyecto: _cProyecto, actualizarProyecto: _cProyecto,
    listarProyectos: r => { if (Array.isArray(r)) r.forEach(p => { _cMeta(p && p.meta); _cNull(p && p.comprado, ['importe']); _cNull(p, ['desfase']); }); },
    comparativoCompras: r => {
      _cCada(r.filas, ['costoCotizado', 'costoReal', 'difUnitario', 'difPct', 'importeCotizado', 'importeReal', 'impactoPrecio', 'pendiente']);
      _cNull(r, ['costoServicio', 'totalCotizado', 'totalReal', 'impactoPrecio', 'impactoPct', 'pendienteComprar', 'adicionalesAparte']);
    },
    getDatosProductos: _cProductos, aplicarMargen: _cProductos, crearProducto: _cProductos, actualizarProducto: _cProductos,
    getHistorialCostos: r => _cCada(r, ['costo']),
    getTablero: r => {
      _cNull(r.cotizaciones, ['utilidadAutorizada', 'utilidadPct']);
      if (r.proyectos) {
        _cNull(r.proyectos, ['impactoPrecio', 'pendienteComprar']);
        _cCada(r.proyectos.filas, ['totalCotizado', 'totalReal', 'impactoPrecio', 'impactoPct', 'pendienteComprar', 'costoServicio']);
      }
      _cNull(r.almacen, ['valorInventario']);
      _cCada(r.recientes && r.recientes.movimientos, ['costo']);
    },
    registrarOrdenEntrada: r => _cCada(r.cambiosDeCosto, ['antes', 'ahora'])
  };
  /* Se llama desde el despachador con la respuesta YA calculada; solo recorta si el usuario no tiene el permiso. */
  function _costosFiltra(fn, token, r) {
    if (r == null || typeof r !== 'object' || !Object.prototype.hasOwnProperty.call(_COSTOS_FILTROS, fn)) return r;
    if (tienePermisoCostos(token)) return r;
    try { _COSTOS_FILTROS[fn](r); } catch (e) { console.error('[costos-servidor]', fn, e.message); }
    return r;
  }
  /* Guardado: costos que el usuario sin permiso no vio (llegan vacíos o en 0) se conservan. */
  (function () {
    const _vacio = v => !(Number(v) > 0);
    const _baseGC = api.guardarCotizacion;
    api.guardarCotizacion = function (token, d) {
      try {
        if (d && typeof d === 'object' && Array.isArray(d.bloques) && !tienePermisoCostos(token)) {
          const prev = d.id ? db.prepare('SELECT id_material, descripcion, costo FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(String(d.id)) : [];
          const porClave = {}, porMat = {};
          prev.forEach(x => {
            const k = (x.id_material || '') + '|' + String(x.descripcion || '').trim().toUpperCase();
            if (!(k in porClave)) porClave[k] = x.costo;
            if (x.id_material && !(x.id_material in porMat)) porMat[x.id_material] = x.costo;
          });
          /* en dólares el catálogo (en pesos) no sirve de respaldo: solo se conserva lo ya guardado */
          const ant = d.id ? db.prepare('SELECT moneda FROM cotizaciones WHERE id=?').get(String(d.id)) : null;
          const usd = !!(d.condiciones && /usd/i.test(String(d.condiciones.codigoMoneda || ''))) || !!(ant && ant.moneda === 'USD');
          d = Object.assign({}, d, { bloques: d.bloques.map(b => Object.assign({}, b, { partidas: ((b && b.partidas) || []).map(p => {
            if (!p || typeof p !== 'object' || !_vacio(p.costo)) return p;
            const k = (p.idMaterial || '') + '|' + String(p.descripcion || '').trim().toUpperCase();
            let c = null;
            if (k in porClave) c = porClave[k];                                   /* la misma partida ya guardada */
            else if (p.idMaterial && !usd) { const m = db.prepare('SELECT costo FROM materiales WHERE id=?').get(p.idMaterial); if (m) c = m.costo; }   /* lo que pone la pantalla */
            if (c == null && p.idMaterial && (p.idMaterial in porMat)) c = porMat[p.idMaterial];   /* respaldo: mismo material en esta cotización */
            return c == null ? p : Object.assign({}, p, { costo: Number(c) || 0 });
          }) })) });
        }
      } catch (e) { console.error('[costos-servidor] guardarCotizacion:', e.message); }
      return _baseGC.apply(this, [token, d].concat(Array.prototype.slice.call(arguments, 2)));
    };
    const _baseAP = api.actualizarProducto;
    api.actualizarProducto = function (token, id, d) {
      try {
        if (d && typeof d === 'object' && !tienePermisoCostos(token)) {
          const m = db.prepare('SELECT costo, margen_pct FROM materiales WHERE id=?').get(id);
          if (m) {
            d = Object.assign({}, d);
            if (numOpc(d.costo) === null) d.costo = m.costo;
            if (numOpc(d.margenPct) === null) d.margenPct = m.margen_pct;
          }
        }
      } catch (e) { console.error('[costos-servidor] actualizarProducto:', e.message); }
      return _baseAP.apply(this, [token, id, d].concat(Array.prototype.slice.call(arguments, 3)));
    };
    const _baseOE = api.registrarOrdenEntrada;
    api.registrarOrdenEntrada = function (token, orden) {
      try {
        if (orden && typeof orden === 'object' && Array.isArray(orden.lineas) && !tienePermisoCostos(token)) {
          orden = Object.assign({}, orden, { lineas: orden.lineas.map(l => {
            if (!l || typeof l !== 'object' || numOpc(l.costo) !== null) return l;
            const m = db.prepare('SELECT costo FROM materiales WHERE id=?').get(l.idMaterial);
            return (m && Number(m.costo) > 0) ? Object.assign({}, l, { costo: Number(m.costo) }) : l;   /* lo que la pantalla prellenaba */
          }) });
        }
      } catch (e) { console.error('[costos-servidor] registrarOrdenEntrada:', e.message); }
      return _baseOE.apply(this, [token, orden].concat(Array.prototype.slice.call(arguments, 2)));
    };
  })();
  /* /seguridad-v1 (costos) */

  /* seguridad-v1 (sesiones): borra las sesiones vencidas al arrancar y cada 6 horas. */
  function _limpiarSesionesVencidas() {
    try {
      const r = db.prepare('DELETE FROM sesiones WHERE expira < ?').run(Date.now());
      if (r.changes) console.log('[sesiones] vencidas borradas: ' + r.changes);
    } catch (e) { console.error('[sesiones] limpieza:', e.message); }
  }
  _limpiarSesionesVencidas();
  setInterval(_limpiarSesionesVencidas, 6 * 3600 * 1000).unref();
  /* /seguridad-v1 (sesiones) */
};
