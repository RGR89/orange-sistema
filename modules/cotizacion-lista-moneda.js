/* modules/cotizacion-lista-moneda.js — la lista de cotizaciones trae la moneda (cotizacion-lista-moneda-v1)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db } = require('../db');

module.exports = function cargar(ctx) {
  const { api } = ctx;

  /* cotizacion-lista-moneda-v1: la lista de cotizaciones guardadas también trae la moneda (MXN o USD) */
  (function () {
    const _baseLista = api.listarCotizaciones;
    api.listarCotizaciones = function () {
      const r = _baseLista.apply(this, arguments);
      try {
        if (Array.isArray(r) && r.length) {
          const m = {}; db.prepare("SELECT id, COALESCE(moneda,'MXN') moneda FROM cotizaciones").all().forEach(x => { m[x.id] = x.moneda === 'USD' ? 'USD' : 'MXN'; });
          r.forEach(c => { if (c && c.moneda == null) c.moneda = m[c.id] || 'MXN'; });
        }
      } catch (e) { console.error('[cotizacion-lista-moneda]', e.message); }
      return r;
    };
  })();
  /* /cotizacion-lista-moneda-v1 */
};
