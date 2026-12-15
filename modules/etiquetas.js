/* modules/etiquetas.js — etiquetas adhesivas (100 × 50 mm) de las Órdenes de Entrada (etiquetas-entradas-v1)
   API:
     etqOrden(token, idOrden)                     → la orden con sus partidas y la etiqueta que le toca a cada una
     etqImprimir(token, idOrden, sel, salida)     → sel = [{id, copias}] (id = renglón de entradas); salida 'zpl' | 'pdf'
                                                    zpl: manda a la impresora por TCP · pdf: {nombre, base64} (páginas de 100 × 50 mm)
     etqConfig(token)                             → impresora configurada (IP, puerto, dpi, codificación, ajustes) y si la puede cambiar
     etqGuardarConfig(token, cfg)                 → guarda la impresora (Editar en Almacén, se exige siempre)
     etqPrueba(token, salida)                     → etiqueta de prueba (conexión, acentos y alineación)
   Configuración: tabla etiquetas_config (lo que se guarda desde la pantalla) y, si ahí está vacío, el .env:
     ETIQUETAS_IP, ETIQUETAS_PUERTO (9100), ETIQUETAS_DPI (203 | 300), ETIQUETAS_CODIFICACION (utf8 | cp1252).
   No se usa la tabla configuracion: esa la leen completa las condiciones comerciales de las cotizaciones.
   Datos de cada etiqueta: cliente del renglón (o el del proyecto), proyecto de la orden, cotización del renglón
   o la primera autorizada del proyecto, folio de la orden y marca · modelo del catálogo (tipo_almacen · id_cliente).
   STOCK ALMACÉN = renglón sin proyecto cuyo cliente falta o se llama STOCK / ALMACÉN. */
const { db } = require('../db');
const { exigir } = require('../lib/sesion');
const ETQ = require('../lib/etiquetas');

const MAX_COPIAS = 100;       /* por partida */
const MAX_ETIQUETAS = 500;    /* por impresión */

module.exports = function cargar(ctx) {
  const { api } = ctx;

  try { db.exec('CREATE TABLE IF NOT EXISTS etiquetas_config(clave TEXT PRIMARY KEY, valor TEXT)'); }
  catch (e) { console.error('[etiquetas] no pude crear etiquetas_config:', e.message); }

  /* ── Configuración de la impresora ── */
  const CLAVES = { ip: 'ETIQUETAS_IP', puerto: 'ETIQUETAS_PUERTO', dpi: 'ETIQUETAS_DPI', codificacion: 'ETIQUETAS_CODIFICACION', ajusteX: 'ETIQUETAS_AJUSTE_X', ajusteY: 'ETIQUETAS_AJUSTE_Y' };
  function cfgLee() {
    const bd = {};
    try { db.prepare('SELECT clave,valor FROM etiquetas_config').all().forEach((r) => { bd[r.clave] = r.valor; }); } catch (e) { /* tabla nueva */ }
    const val = (k) => {
      const v = bd[k];
      if (v != null && String(v).trim() !== '') return { v: String(v).trim(), origen: 'sistema' };
      const env = process.env[CLAVES[k]];
      if (env != null && String(env).trim() !== '') return { v: String(env).trim(), origen: '.env' };
      return { v: '', origen: 'omision' };
    };
    const ip = val('ip'), puerto = val('puerto'), dpi = val('dpi'), cod = val('codificacion'), ax = val('ajusteX'), ay = val('ajusteY');
    const num = (x, def, min, max) => { const n = Number(x); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
    return {
      ip: ip.v,
      puerto: puerto.v ? Math.round(num(puerto.v, 9100, 1, 65535)) : 9100,
      dpi: Number(dpi.v) === 300 ? 300 : 203,
      codificacion: cod.v === 'cp1252' ? 'cp1252' : 'utf8',
      ajusteX: ax.v ? num(ax.v, 0, -5, 5) : 0,
      ajusteY: ay.v ? num(ay.v, 0, -5, 5) : 0,
      origen: { ip: ip.origen, puerto: puerto.origen, dpi: dpi.origen, codificacion: cod.origen, ajusteX: ax.origen, ajusteY: ay.origen }
    };
  }

  /* ── Guardias ── */
  function guardiaVer(token) {
    const u = exigir(token);
    const a = u.accesos || {};
    if (!(a.almacen || a.consultas)) throw new Error('No tienes acceso a Almacén ni a Consultas.');
    return u;
  }
  function puedeConfigurar(u) {
    try {
      if (typeof ctx._permExigeSiempre === 'function') { ctx._permExigeSiempre(u, 'etqGuardarConfig'); return true; }
      return !!(u.accesos && u.accesos.almacen);
    } catch (e) { return false; }
  }

  /* ── Datos de la orden ── */
  const _nom = (tabla, id) => { if (!id) return ''; try { const r = db.prepare('SELECT nombre FROM ' + tabla + ' WHERE id=?').get(id); return r ? (r.nombre || '') : ''; } catch (e) { return ''; } };
  function cotDeProyecto(idProyecto) {
    if (!idProyecto) return '';
    try {
      const r = db.prepare("SELECT id FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY COALESCE(es_adicional,0), id LIMIT 1").get(idProyecto)
        || db.prepare("SELECT id FROM cotizaciones WHERE id_proyecto=? AND COALESCE(estatus,'')<>'Cancelada' ORDER BY id LIMIT 1").get(idProyecto);
      return r ? r.id : '';
    } catch (e) {
      const r = db.prepare("SELECT id FROM cotizaciones WHERE id_proyecto=? ORDER BY CASE WHEN estatus='Autorizada' THEN 0 ELSE 1 END, id LIMIT 1").get(idProyecto);
      return r ? r.id : '';
    }
  }
  const ES_PIEZA = /^(PZA|PZAS|PZ|PIEZA|PIEZAS|H87|EA|UNIDAD|UNIDADES|U|EQUIPO|EQUIPOS|JUEGO|KIT)$/i;
  const ES_STOCK = /(^|[^A-Z])(STOCK|ALMAC[EÉ]N)([^A-Z]|$)/i;
  function datosOrden(idOrden) {
    const orden = String(idOrden || '').trim().toUpperCase();
    if (!orden) throw new Error('Escribe el folio de la orden de entrada.');
    const filas = db.prepare(`SELECT e.id, e.fecha, e.id_material, e.descripcion, e.cantidad, e.unidad, e.id_cliente, e.id_proyecto,
        e.id_cotizacion, e.anulada, m.nombre mat_nombre, m.codigo, COALESCE(m.tipo_almacen,'') marca, COALESCE(m.id_cliente,'') modelo
      FROM entradas e LEFT JOIN materiales m ON m.id = e.id_material WHERE e.id_orden=? ORDER BY e.rowid`).all(orden);
    if (!filas.length) throw new Error('No encontré la orden de entrada ' + orden + '.');
    const pr = {};
    const proyecto = (id) => {
      if (!id) return null;
      if (!(id in pr)) {
        const p = db.prepare('SELECT id,nombre,id_cliente,cliente FROM proyectos WHERE id=?').get(id);
        pr[id] = p ? { folio: p.id, nombre: p.nombre || '', idCliente: p.id_cliente || '', cliente: p.cliente || _nom('clientes', p.id_cliente) } : { folio: id, nombre: '', idCliente: '', cliente: '' };
      }
      return pr[id];
    };
    const partidas = filas.map((f) => {
      const p = proyecto(f.id_proyecto);
      const cliente = _nom('clientes', f.id_cliente) || (p ? p.cliente : '') || '';
      const stock = !p && (!cliente || ES_STOCK.test(cliente));
      const cot = stock ? '' : (f.id_cotizacion || (p ? cotDeProyecto(p.folio) : ''));
      const marcaModelo = [f.marca, f.modelo].map((x) => String(x || '').trim()).filter(Boolean).join(' · ')
        || f.descripcion || f.mat_nombre || f.id_material || '';
      const cant = Number(f.cantidad) || 0;
      const copias = (ES_PIEZA.test(String(f.unidad || '').trim()) && cant >= 1 && Number.isInteger(cant)) ? Math.min(cant, MAX_COPIAS) : 1;
      const etq = { stock, cliente, proyecto: (!stock && p) ? p.nombre : '', folioProyecto: (!stock && p) ? p.folio : '',
                    folioCotizacion: cot, orden, marcaModelo };
      return {
        id: f.id, idMaterial: f.id_material, codigo: f.codigo || '', descripcion: f.descripcion || f.mat_nombre || '',
        marca: f.marca, modelo: f.modelo, cantidad: cant, unidad: f.unidad || '', copias,
        etq, dibujo: ETQ.acomodo(etq)   /* vista previa en pantalla: el mismo acomodo en mm */
      };
    });
    const p0 = proyecto(filas[0].id_proyecto);
    return {
      orden, fecha: filas[0].fecha || '', anulada: filas.every((f) => Number(f.anulada || 0) === 1),
      proyecto: p0 ? { folio: p0.folio, nombre: p0.nombre } : null,
      partidas
    };
  }

  /* ── API ── */
  api.etqOrden = (token, idOrden) => {
    const u = guardiaVer(token);
    const d = datosOrden(idOrden);
    const c = cfgLee();
    return Object.assign(d, { impresora: { ip: c.ip, puerto: c.puerto, dpi: c.dpi }, puedeConfigurar: puedeConfigurar(u), maxCopias: MAX_COPIAS, maxEtiquetas: MAX_ETIQUETAS });
  };

  async function salidaDe(lista, salida, nombre) {
    const total = lista.reduce((s, x) => s + x.copias, 0);
    if (!total) throw new Error('Elige al menos una partida con 1 copia o más.');
    if (total > MAX_ETIQUETAS) throw new Error('Son ' + total + ' etiquetas; el máximo por impresión es ' + MAX_ETIQUETAS + '. Divide la impresión.');
    if (salida === 'pdf') {
      const buf = await ETQ.pdfEtiquetas(lista);
      return { ok: true, salida: 'pdf', etiquetas: total, nombre: nombre + '.pdf', base64: buf.toString('base64') };
    }
    const c = cfgLee();
    const zpl = lista.map((x) => ETQ.zplEtiqueta(x.etq, c, x.copias)).join('');
    await ETQ.enviarZpl(c.ip, c.puerto, zpl);
    return { ok: true, salida: 'zpl', etiquetas: total, destino: c.ip + ':' + c.puerto };
  }

  api.etqImprimir = async (token, idOrden, sel, salida) => {
    guardiaVer(token);
    const d = datosOrden(idOrden);
    const pedidas = new Map();
    (Array.isArray(sel) ? sel : []).forEach((s) => {
      if (!s || s.id == null) return;
      const n = Math.floor(Number(s.copias));
      if (!Number.isFinite(n) || n <= 0) return;
      if (n > MAX_COPIAS) throw new Error('Máximo ' + MAX_COPIAS + ' copias por partida.');
      pedidas.set(String(s.id), n);
    });
    const lista = d.partidas.filter((p) => pedidas.has(String(p.id))).map((p) => ({ etq: p.etq, copias: pedidas.get(String(p.id)) }));
    return salidaDe(lista, salida === 'pdf' ? 'pdf' : 'zpl', 'Etiquetas-' + d.orden);
  };

  const ETQ_PRUEBA = { stock: false, cliente: 'ETIQUETA DE PRUEBA · ÁÉÍÓÚ Ñ Ü',
    proyecto: 'Alineación 100 × 50 mm. Acentos: áéíóú ñ ü ¿¡ (si salen símbolos raros, cambia la codificación)',
    folioProyecto: 'PRY-000', folioCotizacion: 'COT-0000', orden: 'OE-PRUEBA', marcaModelo: 'MARCA · MODELO-123/ÑÚ' };
  api.etqPrueba = async (token, salida) => {
    guardiaVer(token);
    return salidaDe([{ etq: ETQ_PRUEBA, copias: 1 }], salida === 'pdf' ? 'pdf' : 'zpl', 'Etiqueta-prueba');
  };

  api.etqConfig = (token) => {
    const u = guardiaVer(token);
    return Object.assign(cfgLee(), { puedeConfigurar: puedeConfigurar(u), prueba: ETQ.acomodo(ETQ_PRUEBA) });
  };

  api.etqGuardarConfig = (token, cfg) => {
    const u = exigir(token);
    const NO = 'Para cambiar la impresora de etiquetas necesitas Editar en Almacén.';
    if (typeof ctx._permExigeSiempre === 'function') {
      try { ctx._permExigeSiempre(u, 'etqGuardarConfig'); } catch (e) { throw new Error(NO); }
    } else if (!(u.accesos && u.accesos.almacen)) throw new Error(NO);
    cfg = (cfg && typeof cfg === 'object') ? cfg : {};
    const ip = String(cfg.ip == null ? '' : cfg.ip).trim();
    if (ip && !/^[A-Za-z0-9.-]{1,253}$/.test(ip)) throw new Error('La IP de la impresora no es válida (ej. 192.168.88.50).');
    const puerto = String(cfg.puerto == null ? '' : cfg.puerto).trim();
    if (puerto && !(Number.isInteger(Number(puerto)) && Number(puerto) >= 1 && Number(puerto) <= 65535)) throw new Error('El puerto va de 1 a 65535 (normalmente 9100).');
    const dpi = String(cfg.dpi == null ? '' : cfg.dpi).trim();
    if (dpi && dpi !== '203' && dpi !== '300') throw new Error('La resolución es 203 o 300 dpi.');
    const cod = String(cfg.codificacion == null ? '' : cfg.codificacion).trim();
    if (cod && cod !== 'utf8' && cod !== 'cp1252') throw new Error('Codificación desconocida.');
    const aj = (v) => { const s = String(v == null ? '' : v).trim().replace(',', '.'); if (!s) return ''; const n = Number(s); if (!Number.isFinite(n) || n < -5 || n > 5) throw new Error('El ajuste va de -5 a 5 mm.'); return String(n); };
    const valores = { ip, puerto, dpi, codificacion: cod, ajusteX: aj(cfg.ajusteX), ajusteY: aj(cfg.ajusteY) };
    const ins = db.prepare('INSERT INTO etiquetas_config(clave,valor) VALUES(?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor');
    db.transaction(() => { Object.keys(valores).forEach((k) => ins.run(k, valores[k])); })();
    return Object.assign(cfgLee(), { puedeConfigurar: true, prueba: ETQ.acomodo(ETQ_PRUEBA) });
  };
};
