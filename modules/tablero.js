/* modules/tablero.js — números del tablero de inicio
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db, stockDe } = require('../db');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api, redondea } = ctx;

  /* ===================== TABLERO =====================
   * Números para la pantalla de inicio. Todo se calcula de la base en vivo:
   * aquí NO se guarda nada ni se cachea, para que el tablero no pueda
   * contradecir a las pantallas de detalle.
   *
   * El desfase sale del mismo comparativoCompras que usa Proyectos, y por eso
   * respeta las dos separaciones que costó trabajo dejar claras:
   *   - la mano de obra no se compra, así que no cuenta como faltante;
   *   - lo cotizado y aún no comprado es compromiso pendiente, no ahorro.
   */
  /* proyecto-excluir-tablero-v1: los proyectos con excluir_tablero=1 (históricos/heredados) NO entran a
     ningún KPI, total, gráfica, conteo ni listado del tablero: ni el proyecto, ni las cotizaciones ligadas
     a él, ni los movimientos de almacén cargados a él. opciones.incluirHistoricos=true los vuelve a sumar
     (switch "Incluir históricos" de la pantalla, apagado por omisión). El valor del inventario no se
     toca: es existencia física del almacén y no pertenece a un proyecto. */
  const SQL_EXCL = "SELECT id FROM proyectos WHERE COALESCE(excluir_tablero,0)=1";
  api.getTablero = (token, opciones) => {
    const u = exigir(token);
    const incluirHist = !!(opciones && opciones.incluirHistoricos === true);
    /* filtro para tablas que traen id_proyecto (cotizaciones, entradas, salidas) */
    const fueraHist = (col) => incluirHist ? '' : ` AND COALESCE(${col},'') NOT IN (${SQL_EXCL})`;
    let nHist = 0;
    try { nHist = db.prepare(`SELECT COUNT(*) n FROM proyectos WHERE COALESCE(excluir_tablero,0)=1`).get().n; } catch (e) { nHist = 0; }
    const historicos = { excluidos: nHist, incluidos: incluirHist };
    /* El tablero enseña dinero: venta, utilidad y sobrecosto. Eso NO puede
       viajar al navegador de quien no tiene el módulo, aunque la pantalla
       luego lo esconda: esconder en el frontend no es proteger. Se recorta
       aquí, del lado del servidor. */
    const vePrecios   = !!(u.accesos && u.accesos.cotizacion);
    const veProyectos = !!(u.accesos && u.accesos.proyectos);
    const veAlmacen   = !!(u.accesos && u.accesos.almacen);

    const puede = { precios: vePrecios, proyectos: veProyectos, almacen: veAlmacen };

    if (!vePrecios && !veProyectos && !veAlmacen) {
      return { puede, cotizaciones: null, proyectos: null, almacen: null, historicos,
               recientes: { cotizaciones: [], movimientos: [] } };
    }

    const cot = db.prepare(`
    SELECT estatus, COUNT(*) n, COALESCE(SUM(subtotal*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) venta,
           COALESCE(SUM(costo*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) costo, COALESCE(SUM(utilidad*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) utilidad
    FROM cotizaciones c WHERE COALESCE(estatus,'')<>'Cancelada'${fueraHist('c.id_proyecto')} GROUP BY estatus`).all();
    const porEstatus = {};
    cot.forEach(r => porEstatus[r.estatus || 'Sin estatus'] = r.n);
    const aut = cot.find(r => r.estatus === 'Autorizada') || { n: 0, venta: 0, costo: 0, utilidad: 0 };
    const autUSD = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(subtotal),0) venta FROM cotizaciones WHERE estatus='Autorizada' AND moneda='USD'" + fueraHist('id_proyecto')).get();   /* cotizacion-moneda-v2 */

    const proyectos = veProyectos
      ? db.prepare('SELECT id,nombre,cliente,estatus,fecha_inicio,COALESCE(excluir_tablero,0) excluir_tablero FROM proyectos' +
        (incluirHist ? '' : ' WHERE COALESCE(excluir_tablero,0)=0') + ' ORDER BY fecha_inicio DESC').all()
      : [];

    /* Un comparativo por proyecto. Son pocos y la consulta es barata; si algún
       día crece, aquí es donde habría que paginar. */
    let impactoTotal = 0, pendienteTotal = 0, sinCostoTotal = 0;
    const filas = proyectos.map(p => {
      const c = api.comparativoCompras(token, p.id);
      impactoTotal += c.impactoPrecio;
      pendienteTotal += c.pendienteComprar;
      sinCostoTotal += c.renglonesSinCosto;
      return {
        id: p.id, nombre: p.nombre, cliente: p.cliente, estatus: p.estatus,
        totalCotizado: c.totalCotizado, totalReal: c.totalReal,
        impactoPrecio: c.impactoPrecio, impactoPct: c.impactoPct,
        pendienteComprar: c.pendienteComprar, costoServicio: c.costoServicio,
        renglonesSinCosto: c.renglonesSinCosto,
        historico: !!p.excluir_tablero
      };
    });

    /* Inventario valuado al COSTO del material, no al precio de venta. */
    const mats = veAlmacen
      ? db.prepare('SELECT id,nombre,unidad,stock_min,costo FROM materiales WHERE COALESCE(es_servicio,0)=0').all()
      : [];
    let valorInventario = 0;
    const bajoMinimo = [];
    mats.forEach(m => {
      const s = stockDe(m.id);
      valorInventario += s * (m.costo || 0);
      if ((m.stock_min || 0) > 0 && s < m.stock_min)
        bajoMinimo.push({ id: m.id, nombre: m.nombre, unidad: m.unidad, stock: s, minimo: m.stock_min });
    });

    const movs = veAlmacen ? db.prepare(`
    SELECT id, fecha, descripcion, cantidad, unidad, 'Entrada' tipo, costo, id_proyecto
      FROM entradas WHERE 1=1${fueraHist('id_proyecto')}
    UNION ALL
    SELECT id, fecha, descripcion, cantidad, unidad, 'Salida' tipo, NULL costo, id_proyecto
      FROM salidas WHERE 1=1${fueraHist('id_proyecto')}
    ORDER BY fecha DESC, id DESC LIMIT 8`).all() : [];

    const ultimasCot = vePrecios ? db.prepare(`
    SELECT id, fecha, cliente, descripcion, total, estatus, id_proyecto
    FROM cotizaciones WHERE COALESCE(estatus,'')<>'Cancelada'${fueraHist('id_proyecto')} ORDER BY fecha DESC, id DESC LIMIT 6`).all() : [];

    return {
      puede, historicos,
      cotizaciones: !vePrecios ? null : {
        total: cot.reduce((a, r) => a + r.n, 0),
        porEstatus,
        autorizadas: aut.n, autorizadasUSD: autUSD.n, ventaAutorizadaUSD: redondea(autUSD.venta),
        ventaAutorizada: redondea(aut.venta),
        utilidadAutorizada: redondea(aut.utilidad),
        utilidadPct: aut.venta > 0 ? redondea(aut.utilidad * 100 / aut.venta, 1) : null
      },
      proyectos: !veProyectos ? null : {
        total: proyectos.length,
        abiertos: proyectos.filter(p => p.estatus === 'Abierto').length,
        impactoPrecio: redondea(impactoTotal),
        pendienteComprar: redondea(pendienteTotal),
        renglonesSinCosto: sinCostoTotal,
        filas
      },
      /* El valor del inventario es dinero: se manda solo a quien ve precios.
         El conteo de materiales y el bajo mínimo sí los necesita almacén. */
      almacen: !veAlmacen ? null : {
        materiales: mats.length,
        valorInventario: vePrecios ? redondea(valorInventario) : null,
        bajoMinimo
      },
      recientes: { cotizaciones: ultimasCot, movimientos: movs }
    };
  };
};
