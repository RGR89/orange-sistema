/* modules/cotizacion-financiera.js — cotizacion-financiera-v1: Vista financiera interna de una cotización.
   Resumen para revisar entre socios: venta, costo, utilidad, cobertura del anticipo, desglose por especialidad
   (bloque) y por tipo (materiales/equipos vs mano de obra) y alertas de partidas sin costo o con margen bajo.
   Seguridad: cada función revisa SIEMPRE el permiso especial "Ver costos y utilidad" (tienePermisoCostos de
   seguridad.js) y Cotización, sin importar el modo del candado (registro/bloqueo). Por eso van en PERM_FN_FUERA:
   el candado no las anota como "sin mapa" y la guardia vive aquí.
   Se carga DESPUÉS de 'seguridad' (usa ctx.tienePermisoCostos). La respuesta no pasa por _costosFiltra. */
const { db } = require('../db');
const { exigir } = require('../lib/sesion');

const MARGEN_BAJO = 20;   /* % de margen sobre venta por debajo del cual una partida o especialidad se marca "margen bajo" */

module.exports = function cargar(ctx) {
  const { api, redondea, _usrEsAdmin } = ctx;

  function _puede(u) {
    if (!u) return false;
    if (typeof ctx.tienePermisoCostos !== 'function' || !ctx.tienePermisoCostos(u)) return false;
    const a = u.accesos || {};
    return !!(a.cotizacion || u.nivel === 'Administrador total' || (typeof _usrEsAdmin === 'function' && _usrEsAdmin(u)));
  }
  function _exige(token) {
    const u = exigir(token);
    if (!_puede(u)) throw new Error('No tienes permiso para ver costos y utilidad. Si lo necesitas, pídeselo al administrador.');
    return u;
  }
  const r2 = n => redondea(Number(n) || 0);
  const pct = (u, v) => (v > 0 ? redondea(u * 100 / v, 1) : null);

  /* "70% DE ANTICIPO…", "ANTICIPO DEL 50 %", "60 % ANTICIPO" → 70 / 50 / 60. Sin número junto a "anticipo" → null. */
  function _anticipoPct(texto) {
    const t = String(texto || '').toUpperCase();
    if (!/ANTICIPO/.test(t)) return null;
    let m = t.match(/(\d{1,3}(?:[.,]\d+)?)\s*%\s*(?:DE\s+|DEL\s+|COMO\s+)?ANTICIPO/) || t.match(/ANTICIPO\s*(?:DE|DEL|:)?\s*(?:EL\s+)?(\d{1,3}(?:[.,]\d+)?)\s*%/);
    if (!m) return null;
    const n = Number(String(m[1]).replace(',', '.'));
    return n > 0 && n <= 100 ? n : null;
  }

  api.cotFinancieraPuede = (token) => ({ puede: _puede(exigir(token)) });

  api.cotFinanciera = (token, id) => {
    _exige(token);
    const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(String(id || ''));
    if (!c) throw new Error('No encontré la cotización ' + id);
    const filas = db.prepare(`SELECT p.*, COALESCE(m.es_servicio, 0) es_serv FROM cotizacion_partidas p
                              LEFT JOIN materiales m ON m.id = p.id_material WHERE p.id_cotizacion=? ORDER BY p.orden`).all(c.id);
    let cond = {};
    try { cond = c.condiciones ? JSON.parse(c.condiciones) : {}; } catch (e) { cond = {}; }

    const tipos = { material: { venta: 0, costo: 0, partidas: 0 }, manoObra: { venta: 0, costo: 0, partidas: 0 } };
    const esp = [], porNombre = {};
    const sinCosto = [], margenBajo = [];
    let venta = 0, costo = 0;
    filas.forEach(p => {
      const cant = Number(p.cantidad) || 0, pu = Number(p.precio) || 0, cu = Number(p.costo) || 0;
      const v = cant * pu, k = cant * cu;
      venta += v; costo += k;
      /* misma regla que la pantalla (esServ): servicio = sin material de catálogo o material marcado como servicio */
      const mo = p.tipo === 'servicio' || !p.id_material || !!p.es_serv;
      const t = mo ? tipos.manoObra : tipos.material;
      t.venta += v; t.costo += k; t.partidas++;
      const nom = p.bloque || 'Sin bloque';
      let b = porNombre[nom];
      if (!b) { b = porNombre[nom] = { nombre: nom, venta: 0, costo: 0, partidas: 0, sinCosto: 0 }; esp.push(b); }
      b.venta += v; b.costo += k; b.partidas++;
      const base = { bloque: nom, descripcion: p.descripcion || '', modelo: p.modelo || '', cantidad: cant, precio: r2(pu), costo: r2(cu), venta: r2(v), manoObra: mo };
      if (!(cu > 0) && cant > 0) { sinCosto.push(base); b.sinCosto++; }
      else if (v > 0 || k > 0) {
        const mp = pct(v - k, v);
        if (mp == null || mp < MARGEN_BAJO) margenBajo.push(Object.assign(base, { utilidad: r2(v - k), margenPct: mp }));
      }
    });
    const cierra = o => Object.assign(o, { venta: r2(o.venta), costo: r2(o.costo), utilidad: r2(o.venta - o.costo), margenPct: pct(o.venta - o.costo, o.venta) });
    esp.forEach(cierra); cierra(tipos.material); cierra(tipos.manoObra);
    margenBajo.sort((a, b) => (a.margenPct == null ? -1e9 : a.margenPct) - (b.margenPct == null ? -1e9 : b.margenPct));

    const subtotal = r2(venta);
    const ivaPct = c.iva_pct == null ? 16 : Number(c.iva_pct);
    const iva = r2(subtotal * ivaPct / 100);
    const total = r2(subtotal + iva);
    const costoT = r2(costo);
    const utilidad = r2(subtotal - costoT);
    const condPago = String(cond.condicionPago || cond.condPago || '');
    const antPct = _anticipoPct(condPago);
    const anticipo = antPct == null ? null : r2(total * antPct / 100);   /* como Administrativo: % del total con IVA */
    const anticipoSinIva = antPct == null ? null : r2(subtotal * antPct / 100);
    const usd = c.moneda === 'USD';
    return {
      folio: c.id, cliente: c.cliente || '', proyecto: c.descripcion || '', idProyecto: c.id_proyecto || '',
      fecha: c.fecha || '', estatus: c.estatus || '', moneda: usd ? 'USD' : 'MXN', tipoCambio: usd ? (Number(c.tipo_cambio) || null) : 1,
      venta: { subtotal, iva, ivaPct, total },
      costo: costoT, utilidad, margenPct: pct(utilidad, subtotal),
      flujo: {
        condicionPago: condPago, anticipoPct: antPct, anticipo, anticipoSinIva,
        costoMateriales: tipos.material.costo, costoTotal: costoT,
        coberturaMaterialesPct: anticipoSinIva == null || !(tipos.material.costo > 0) ? null : redondea(anticipoSinIva * 100 / tipos.material.costo, 1),
        coberturaTotalPct: anticipoSinIva == null || !(costoT > 0) ? null : redondea(anticipoSinIva * 100 / costoT, 1)
      },
      especialidades: esp,
      tipos,
      alertas: { margenBajoPct: MARGEN_BAJO, sinCosto, margenBajo, partidas: filas.length },
      generado: new Date().toISOString()
    };
  };
};
/* /cotizacion-financiera-v1 */
