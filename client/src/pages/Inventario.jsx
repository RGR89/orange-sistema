/* ═══════════ Inventario (React) ═══════════
   Copia fiel de public/inventario.html con sus parches (aplicar-inventario-servicio: los servicios ya no se
   listan; permisos-v2-v1: el módulo usa su propio permiso 'inventario'; categorias-filtro: selector de
   categoría con conteo). Qué contesta esta pantalla: cuánto hay de un material y a dónde se fue.
   - Avisos arriba (existencia negativa, por cuadrar, bajo mínimo).
   - Buscador sin acentos (String.prototype.sa de predictivo.js) por nombre, código o categoría.
   - Selector de categoría y filtros con conteo (Todos, Con existencia, En cero, En negativo, Bajo mínimo,
     Por cuadrar, Sin código). Los conteos se calculan una vez por carga, no al escribir.
   - Ficha a la derecha: existencia, desglose (entradas, salidas, reportado, mínimo, código y costo solo
     con vePrecios), aviso de "por cuadrar" y los últimos 40 movimientos (movimientosDeMaterial).
   - Exportar a CSV lo que se está viendo (con BOM para Excel).
   El costo lo manda el servidor solo a quien tiene permiso (vePrecios); sin él la columna se oculta.
   Las llamadas al servidor son EXACTAMENTE las de producción: getSesion, getInventario, movimientosDeMaterial.
   Diferencias a propósito: sin botón de tema (lo maneja el menú de la SPA). Producción no usa alert,
   confirm ni prompt en esta pantalla, ni tiene ajustes, conteos físicos ni ligas a otras pantallas. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from '../api';
import './Inventario.css';
import { BotonMenu } from '../shell';
import { Th, useOrden } from '../orden';   /* orden-columnas-v1 */
import { ajustaHistorial, capaGuardada, quitaFiltroUrl, useCapa, useFiltroUrl } from '../navegacion';   /* ux-navegacion-v1 */

/* String.prototype.sa() de predictivo.js: minúsculas sin acentos */
const sa = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const msg = (e) => (e && e.message ? e.message : String(e || 'Error'));
const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

/* Bajo mínimo solo cuenta si HAY mínimo capturado. Con stock_min en 0 cualquier material daría
   "bajo mínimo" y el aviso perdería todo su valor. */
const esBajo = (m) => !m.esServicio && m.stockMin > 0 && m.stock < m.stockMin;

/* Cuántos caen en cada filtro. Se calcula una vez por carga: si la cuenta se recalculara al escribir,
   los números bailarían con cada letra. */
function cuentas(MAT) {
  return {
    todos: MAT.length,
    conStock: MAT.filter((m) => m.stock > 0).length,
    enCero: MAT.filter((m) => m.stock === 0 && !m.esServicio).length,
    negativo: MAT.filter((m) => m.stock < 0).length,
    bajoMin: MAT.filter(esBajo).length,
    porCuadrar: MAT.filter((m) => m.sinRespaldo > 0).length,
    servicios: MAT.filter((m) => m.esServicio).length,
    sinCodigo: MAT.filter((m) => !m.codigo).length,
  };
}

function pasaFiltro(m, FILTRO, cat) {
  if (cat && (m.categoria || '(sin categoría)') !== cat) return false;
  switch (FILTRO) {
    case 'conStock': return m.stock > 0;
    case 'enCero': return m.stock === 0 && !m.esServicio;
    case 'servicio': return !!m.esServicio;
    case 'negativo': return m.stock < 0;
    case 'bajoMin': return esBajo(m);
    case 'porCuadrar': return m.sinRespaldo > 0;
    case 'sinCodigo': return !m.codigo;
    default: return true;
  }
}

/* orden-columnas-v1 */
const COL_LISTA = { nombre: (m) => m.nombre, codigo: (m) => m.codigo, stock: [(m) => m.stock, 'num'], unidad: (m) => m.unidad, costo: [(m) => m.costo || null, 'num'] };

export default function Inventario() {
  const TOKEN = getToken();
  const navigate = useNavigate();

  const [MAT, setMAT] = useState([]);
  const [VE_PRECIOS, setVePrecios] = useState(false);
  const [FILTRO, setFiltro] = useState('todos');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const ord = useOrden();
  useFiltroUrl(setFiltro);   /* tablero-clic-v1: ?filtro=bajoMin */
  const eligeFiltro = (f) => { setFiltro(f); quitaFiltroUrl(); };
  const [ELEGIDO, setElegido] = useState('');
  const elegidoRef = useRef('');
  /* movimientos: null = cargando | { error } | { movimientos } */
  const [movs, setMovs] = useState(null);
  const [cuenta, setCuenta] = useState(() => cuentas([]));

  const [capa, setCapa] = useState('Cargando el inventario…');
  const [falla, setFalla] = useState('');
  const [expirada, setExpirada] = useState(false);

  const envRef = useRef(null), wrapRef = useRef(null);

  /* ── Carga ── */
  const volverA = useRef('');
  const pinta = useCallback((d) => {
    const m = (d && d.materiales) || [];
    setMAT(m);
    setVePrecios(!!(d && d.vePrecios));
    setCuenta(cuentas(m));
    setCapa('');
  }, []);

  const cargar = useCallback(() => {
    setFalla(''); setCapa('Cargando el inventario…');
    elegidoRef.current = ''; setElegido(''); setMovs(null);
    api('getInventario', TOKEN).then((d) => {
      pinta(d);
      const id = volverA.current; volverA.current = '';
      if (id) elegir(id); else ajustaHistorial();
    }, (e) => { setCapa(''); setFalla(msg(e)); });
  }, [TOKEN, pinta]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!TOKEN) { setCapa(''); setExpirada(true); return; }
    api('getSesion', TOKEN).then((res) => {
      if (!res || res.error || !res.usuario) { setCapa(''); setExpirada(true); return; }
      volverA.current = capaGuardada('mat');   /* al recargar o volver de otro módulo, reabre la ficha */
      cargar();
    }, () => { setCapa(''); setExpirada(true); });
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  /* El degradado del borde derecho solo aparece si de verdad hay algo más a la derecha (avisaDesliz). */
  useEffect(() => {
    const e = envRef.current, w = wrapRef.current; if (!e || !w) return undefined;
    const hay = () => e.classList.toggle('hayMas', w.scrollWidth - w.clientWidth - w.scrollLeft > 4);
    w.addEventListener('scroll', hay); window.addEventListener('resize', hay); hay();
    return () => { w.removeEventListener('scroll', hay); window.removeEventListener('resize', hay); };
  });

  /* ── Lista ── */
  function visibles() {
    const qq = sa(q).trim();
    return ord.aplica(MAT, COL_LISTA).filter((m) => {
      if (!pasaFiltro(m, FILTRO, catVal)) return false;
      if (!qq) return true;
      return sa(m.nombre || '').indexOf(qq) >= 0 ||
        sa(String(m.codigo || '')).indexOf(qq) >= 0 ||
        sa(m.categoria || '').indexOf(qq) >= 0;
    });
  }

  /* Selector de categoría: solo las categorías que hay en los materiales, con su conteo. */
  const cats = {};
  MAT.forEach((m) => { const c = m.categoria || '(sin categoría)'; cats[c] = (cats[c] || 0) + 1; });
  const ks = Object.keys(cats).sort((a, b) => a.localeCompare(b, 'es'));
  /* Si la categoría elegida ya no existe tras recargar, vuelve a "Todas" (como s.value = '' en producción). */
  const catVal = cat && cats[cat] ? cat : '';

  /* ── Ficha del material ── */
  function elegir(id) {
    elegidoRef.current = id; setElegido(id); setMovs(null);
    api('movimientosDeMaterial', TOKEN, id).then((d) => {
      if (!d || d.id !== elegidoRef.current) return;   /* llegó tarde: ya eligieron otro */
      setMovs({ movimientos: d.movimientos || [] });
    }, (e) => { if (elegidoRef.current === id) setMovs({ error: msg(e) }); });
  }

  useCapa('mat', ELEGIDO, { nivel: 1, cerrar: () => { elegidoRef.current = ''; setElegido(''); setMovs(null); }, reabrir: (id) => elegir(id) });   /* ux-navegacion-v1 */

  /* ── Exportar: se arma aquí para no pedirle otro viaje al servidor ── */
  function exportar() {
    const arr = visibles();
    const cab = ['ID', 'Codigo', 'Material', 'Categoria', 'Unidad', 'Existencia', 'Minimo', 'Entradas', 'Salidas', 'Reportado'];
    if (VE_PRECIOS) cab.push('Costo');
    /* Las comillas dentro de un campo se duplican; si no, un nombre con comillas parte el renglón. */
    const cel = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const filas = arr.map((m) => {
      const f = [m.id, m.codigo, m.nombre, m.categoria, m.unidad, m.stock, m.stockMin, m.entradas, m.salidas, m.reportado];
      if (VE_PRECIOS) f.push(m.costo);
      return f.map(cel).join(',');
    });
    /* El BOM va porque sin él Excel en Windows abre los acentos como ├í. */
    const csv = '﻿' + cab.map(cel).join(',') + '\n' + filas.join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'inventario.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  }

  const arr = visibles();
  const bajada = capa && !MAT.length ? 'Cargando…'
    : (arr.length === MAT.length ? MAT.length + ' materiales' : arr.length + ' de ' + MAT.length + ' materiales');

  const defs = [
    ['todos', 'Todos', cuenta.todos],
    ['conStock', 'Con existencia', cuenta.conStock],
    ['enCero', 'En cero', cuenta.enCero],
    ['negativo', 'En negativo', cuenta.negativo],
    ['bajoMin', 'Bajo mínimo', cuenta.bajoMin],
    ['porCuadrar', 'Por cuadrar', cuenta.porCuadrar],
    /* catalogo-tipo-v1: los servicios ya no se listan en Inventario */
    ['sinCodigo', 'Sin código', cuenta.sinCodigo],
  ];

  const m = ELEGIDO ? MAT.find((x) => x.id === ELEGIDO) : null;

  function ficha() {
    if (!m) {
      return (<div className="sinElegir"><span className="ic">◧</span>
        Elige un material de la lista para ver su existencia y sus movimientos.</div>);
    }
    const clase = m.stock < 0 ? ' mal' : (esBajo(m) ? ' ojo' : '');
    const ms = movs && movs.movimientos;
    return (<>
      <div className="fichaTop">
        <div className="nom">{m.nombre}</div>
        <div className="meta">{m.id} · {m.categoria || 'sin categoría'}</div>
        <div className={'gran' + clase}>{m.stock} <small>{m.unidad || ''}</small></div>
        {m.stock < 0 ? <span className="pill mal">salió más de lo que entró</span>
          : esBajo(m) ? <span className="pill ojo">por debajo del mínimo de {m.stockMin}</span> : null}
      </div>

      <dl className="desglose">
        <dt>Entradas</dt><dd>{m.entradas}</dd>
        <dt>Salidas</dt><dd>{m.salidas}</dd>
        <dt>Reportado por técnico</dt><dd className="apagado">{m.reportado}</dd>
        <dt>Stock mínimo</dt>{m.stockMin > 0 ? <dd>{m.stockMin}</dd> : <dd className="apagado">sin capturar</dd>}
        <dt>Código</dt>{m.codigo ? <dd>{m.codigo}</dd> : <dd className="apagado">sin capturar</dd>}
        {VE_PRECIOS && <><dt>Costo</dt>{m.costo > 0 ? <dd>{pesos.format(m.costo)}</dd> : <dd className="apagado">sin capturar</dd>}</>}
      </dl>

      {/* Lo reportado no descuenta existencia. Cuando sobra contra las salidas, el que tiene que hacer algo es almacén. */}
      {m.sinRespaldo > 0 && (
        <div className="aviso" style={{ margin: '14px 18px' }}><span className="ic">🔎</span><div>
          Los técnicos reportaron <b>{m.sinRespaldo} {m.unidad || ''}</b> de más contra lo que almacén registró
          como salida. Falta capturar esa salida.</div></div>
      )}

      <div className="movs">
        {!movs ? <><div className="t">Movimientos</div><div className="mv"><div className="d"><span>Cargando…</span></div></div></>
          : movs.error ? <><div className="t">Movimientos</div><div className="mv"><div className="d"><span>{movs.error}</span></div></div></>
            : <>
              <div className="t">Movimientos · {ms.length}</div>
              {!ms.length ? <div className="mv"><div className="d"><span>Sin movimientos registrados.</span></div></div>
                : ms.map((v, i) => {
                  let signo, cl, titulo;
                  if (v.clase === 'entrada') { signo = '+'; cl = 'mas'; titulo = 'Entrada'; }
                  else if (v.clase === 'salida') { signo = '−'; cl = 'menos'; titulo = 'Salida'; }
                  else { signo = ''; cl = 'neutro'; titulo = 'Reporte'; }
                  const sub = [v.folio, v.contra, v.quien, v.notas].filter(Boolean).join(' · ');
                  return (
                    <div className="mv" key={i}>
                      <div className="f">{String(v.fecha || '').slice(0, 10)}</div>
                      <div className="d"><b>{titulo}{v.clase === 'reporte' ? ' (no descuenta)' : ''}</b><span>{sub}</span></div>
                      <div className={'q ' + cl}>{signo}{v.cantidad}</div>
                    </div>);
                })}
            </>}
      </div>
    </>);
  }

  return (
    <div className="inv">
      <div className="principal">
        <header className="cabecera">
          <BotonMenu />
          <div>
            <div className="titulo">Inventario</div>
            <div className="bajada">{bajada}</div>
          </div>
          <div className="acciones">
            <button type="button" className="btn sec" onClick={cargar}>↻<span className="rotulo"> Actualizar</span></button>
            <button type="button" className="btn sec" onClick={exportar}>⇩<span className="rotulo"> Exportar</span></button>
          </div>
        </header>

        <main className="lienzo">
          <div>
            {cuenta.negativo > 0 && (
              <button type="button" className="aviso clic" onClick={() => eligeFiltro('negativo')}><span className="ic">⚠️</span><span><b>{cuenta.negativo} material(es) con existencia negativa.</b>{' '}
                Salió más de lo que entró: falta capturar la compra, o una salida se registró de más.</span><span className="ver">Ver</span></button>
            )}
            {cuenta.porCuadrar > 0 && (
              <button type="button" className="aviso clic" onClick={() => eligeFiltro('porCuadrar')}><span className="ic">🔎</span><span><b>{cuenta.porCuadrar} material(es) por cuadrar.</b>{' '}
                Los técnicos reportaron más de lo que almacén registró como salida.</span><span className="ver">Ver</span></button>
            )}
            {cuenta.bajoMin > 0 && (
              <button type="button" className="aviso clic" onClick={() => eligeFiltro('bajoMin')}><span className="ic">📉</span><span><b>{cuenta.bajoMin} material(es) por debajo del mínimo.</b></span><span className="ver">Ver</span></button>
            )}
          </div>

          <div className="conFicha">
            <div className="tarjeta" style={{ marginBottom: 0 }}>
              <div className="buscador">
                <span className="lupa">⌕</span>
                <input id="q" type="text" autoComplete="off" placeholder="Buscar por nombre, código o categoría…"
                  value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <div className="selCat">
                <select id="fCat" title="Filtrar por categoría" value={catVal} onChange={(e) => setCat(e.target.value)}>
                  <option value="">Todas las categorías ({MAT.length})</option>
                  {ks.map((c) => <option key={c} value={c}>{c} ({cats[c]})</option>)}
                </select>
              </div>
              <div className="filtros">
                {defs.map((d) => (
                  <button key={d[0]} type="button" className="filtro" aria-pressed={FILTRO === d[0]}
                    onClick={() => eligeFiltro(d[0])}>{d[1]}<span className="n">{d[2]}</span></button>))}
              </div>
              <div className="listaMat conDesliz" ref={envRef}>
                <div className="tablaWrap" ref={wrapRef}>
                  <table>
                    <thead><tr>
                      <Th o={ord} k="nombre">Material</Th>
                      <Th o={ord} k="codigo" className="ocultaChico">Código</Th>
                      <Th o={ord} k="stock" className="num">Existencia</Th>
                      <Th o={ord} k="unidad" className="ocultaMini">Unidad</Th>
                      {VE_PRECIOS && <Th o={ord} k="costo" className="num ocultaMini">Costo</Th>}
                    </tr></thead>
                    <tbody>
                      {!arr.length
                        ? (MAT.length > 0 || !capa) && <tr><td colSpan={5}><div className="vacio"><b>Ningún material coincide</b>Prueba con otra palabra o quita el filtro.</div></td></tr>
                        : arr.map((x) => (
                          <tr key={x.id} className={'clic' + (x.id === ELEGIDO ? ' elegido' : '')} data-id={x.id} onClick={() => elegir(x.id)}>
                            <td><div className="nombreMat">{x.nombre}
                              {x.esServicio ? <>{' '}<span className="pill info">servicio</span></>
                                : x.stock < 0 ? <>{' '}<span className="pill mal">negativo</span></>
                                  : esBajo(x) ? <>{' '}<span className="pill ojo">bajo mínimo</span></> : null}
                              {x.sinRespaldo > 0 && <>{' '}<span className="pill info">por cuadrar</span></>}
                            </div>
                            <div className="bajoCat">{x.categoria || 'sin categoría'}</div></td>
                            <td className="ocultaChico codigo">{x.codigo || '—'}</td>
                            <td className="num fuerte">{x.esServicio ? '—' : x.stock}</td>
                            <td className="ocultaMini">{x.unidad || '—'}</td>
                            {VE_PRECIOS && <td className="num ocultaMini">{x.costo > 0 ? pesos.format(x.costo) : '—'}</td>}
                          </tr>))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="tarjeta ficha" style={{ marginBottom: 0 }}>{ficha()}</div>
          </div>
        </main>
      </div>

      {(capa || falla || expirada) && (
        <div className="capa">
          {expirada ? <>
            <p style={{ fontWeight: 800, color: 'var(--texto)' }}>Tu sesión terminó</p>
            <p>Inicia sesión de nuevo para continuar.</p>
            <button type="button" className="btn pri" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
          </> : falla ? <>
            <p style={{ fontWeight: 800, color: 'var(--texto)' }}>No se pudo cargar</p>
            <p>{falla}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn sec" onClick={cargar}>Reintentar</button>
              {/sin acceso|no tienes acceso|no tienes permiso/i.test(falla) && <button type="button" className="btn pri" onClick={() => navigate('/')}>Volver al tablero</button>}
            </div>
          </> : <><div className="giro" /><p>{capa}</p></>}
        </div>
      )}
    </div>
  );
}
