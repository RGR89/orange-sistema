/* ═══════════ Tablero (React) ═══════════
   Copia fiel de public/tablero.html con sus parches:
   - diferencia-barra-v1: barra "Comprado contra cotizado" (odDifBarra) y colores dmas/dmenos sin rojo ni verde.
   - cotizacion-moneda-v2: la venta autorizada aclara cuántas cotizaciones en dólares se convirtieron a pesos.
   - tablero-acceso-directo-v1: un renglón de proyecto o de cotización abre su expediente.
   - menu-oculto-v1 (gas-shim.js): quien no tiene permiso de Tablero entra directo a su primer módulo
     permitido; si no tiene ninguno ve la tarjeta "Tu cuenta no tiene módulos asignados" con Cerrar sesión.
   Los números salen todos de api.getTablero, que los calcula en vivo contra la base y recorta del lado del
   servidor lo que el usuario no puede ver (cotizaciones/proyectos/almacén en null, valor del inventario en
   null sin permiso de precios). Esta pantalla no hace cuentas propias y dibuja solo lo que llegó.
   Las llamadas al servidor son EXACTAMENTE las de producción: getSesion, getTablero (y cerrarSesion en la
   tarjeta sin módulos).
   Diferencias a propósito: sin botón de tema (lo maneja el menú de la SPA); las ligas van a /app/…
   (/app/proyectos?id=, /app/cotizaciones?id=, /app/cotizaciones). Producción no usa alert, confirm ni
   prompt en esta pantalla; los movimientos de almacén no tienen liga en producción y aquí tampoco.
   - tablero-clic-v1: las tarjetas y el aviso de bajo mínimo abren su lista ya filtrada. Sobrecosto/ahorro y falta por
     comprar mandan los proyectos exactos que suman esa cifra. El valor del inventario no lleva a ningún lado. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from '../api';
import './Tablero.css';
import { BotonMenu } from '../shell';
import { avanceDe, Th, useOrden } from '../orden';   /* orden-columnas-v1 */
import BadgeHistorico from './BadgeHistorico';   /* proyecto-excluir-tablero-v1 */

const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const pesosC = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const msg = (e) => (e && e.message ? e.message : String(e == null ? '' : e));

/* Orden del menú de producción (gas-shim.js, menu-oculto-v1) y su ruta en la SPA. */
const ORDEN = ['tablero', 'calendario', 'cotizacion', 'proyectos', 'levantamientos', 'almacen', 'inventario', 'reportes', 'consultas', 'cobranza', 'polizas', 'clientes', 'proveedores', 'personal', 'avisos'];
const RUTA = { cotizacion: '/cotizaciones' };
const rutaDe = (k) => RUTA[k] || '/' + k;

/* diferencia-barra-v1: odDifBarra(cot, comp, impacto, chico) */
function DifBarra({ cot, comp, impacto, chico }) {
  cot = Number(cot) || 0; comp = Number(comp) || 0;
  const f = pesos;
  const MARCA = 80;   /* la rayita (lo cotizado) va al 80% del ancho; el 20% restante es para lo que excede */
  let azul = 0, nar = 0, txt;
  /* Diferencia a mostrar: la del servidor si viene (impacto de precio); si no, solo el excedente. */
  const dif = (impacto != null) ? Number(impacto) || 0 : (comp > cot ? comp - cot : 0);
  const cls = 'difB' + (chico ? ' ch' : '');
  if (cot <= 0) {
    if (comp <= 0) return <span className={cls}><span className="tx">—</span></span>;
    nar = 100;
    txt = <span className="mas">▲ {f.format(comp)} sin cotizar</span>;
  } else {
    azul = Math.min(comp, cot) / cot * MARCA;
    if (comp > cot) nar = Math.min((comp - cot) / cot, 0.25) * MARCA;
    const pct = comp / cot * 100;
    const pctTx = (pct > 0 && pct < 1) ? '<1' : String(Math.round(pct));
    if (comp <= 0) txt = 'Sin compras aún';
    else {
      txt = <>{pctTx}% comprado</>;
      if (dif >= 1) txt = <>{pctTx}% comprado · <span className="mas">▲ {f.format(dif)} de más</span></>;
      else if (dif <= -1) txt = <>{pctTx}% comprado · <span className="menos">▼ {f.format(-dif)} de menos</span></>;
      else if (Math.abs(comp - cot) < 1) txt = '100% · exacto';
    }
  }
  const t = 'Cotizado ' + f.format(cot) + ' · Comprado ' + f.format(comp) +
    (dif >= 1 ? ' · Pagamos de más ' + f.format(dif) : dif <= -1 ? ' · Pagamos de menos ' + f.format(-dif) : '');
  const naStyle = { left: (cot <= 0 ? 0 : MARCA) + '%', width: nar.toFixed(1) + '%' };
  if (cot <= 0) naStyle.borderRadius = '99px';
  return (
    <span className={cls} title={t}>
      <span className="br">
        {azul > 0 && <i style={{ width: azul.toFixed(1) + '%' }} />}
        {nar > 0 && <i className="sb" style={naStyle} />}
        {cot > 0 && <b />}
      </span>
      <span className="tx">{txt}</span>
    </span>
  );
}

function Cifra({ k, v, p, clase, on, ver }) {
  const cont = <><span className="k">{k}</span><span className={'v ' + (clase || '')}>{v}</span><span className="p">{p}</span></>;
  return on ? <button type="button" className="cifra clic" onClick={on} title={ver}>{cont}</button> : <div className="cifra">{cont}</div>;
}
function Vacio({ t, s }) {
  return <div className="vacio"><b>{t}</b>{s}</div>;
}

/* orden-columnas-v1 */
const COL_PROY = {
  nombre: (p) => p.nombre, cliente: (p) => p.cliente, cotizado: [(p) => p.totalCotizado, 'num'], comprado: [(p) => p.totalReal, 'num'],
  avance: [(p) => avanceDe(p.totalCotizado, p.totalReal), 'num'], falta: [(p) => p.pendienteComprar, 'num'],
  mano: [(p) => p.costoServicio, 'num'], estatus: (p) => p.estatus,
};
const COL_COT = { folio: (c) => c.id, cliente: (c) => c.cliente, total: [(c) => c.total || 0, 'num'], estatus: (c) => c.estatus };
const COL_MOV = { tipo: (m) => m.tipo, material: (m) => m.descripcion, cantidad: [(m) => m.cantidad, 'num'], costo: [(m) => m.costo || null, 'num'], fecha: [(m) => m.fecha, 'fecha'] };

export default function Tablero() {
  const TOKEN = getToken();
  const navigate = useNavigate();

  const [d, setD] = useState(null);
  const [acc, setAcc] = useState({});
  const puedeCot = !!acc.cotizacion;
  const [bajada, setBajada] = useState('Cargando…');
  const [capa, setCapa] = useState('Cargando el tablero…');
  const [falla, setFalla] = useState(null);
  const [expirada, setExpirada] = useState(false);
  const [sinModulos, setSinModulos] = useState(false);
  const lienzoRef = useRef(null);
  /* proyecto-excluir-tablero-v1: "Incluir históricos" apagado por omisión (no se recuerda entre visitas) */
  const [incluirHist, setIncluirHist] = useState(false);
  const inclRef = useRef(false);

  const ir = (ruta) => navigate(ruta);
  const ordP = useOrden(), ordC = useOrden(), ordM = useOrden();

  /* ── Datos ── */
  const cargar = useCallback((incl) => {
    if (typeof incl === 'boolean') inclRef.current = incl;
    setFalla(null);
    setCapa('Cargando el tablero…');
    api('getTablero', TOKEN, { incluirHistoricos: inclRef.current }).then((r) => {
      setD(r || {});
      const C = r && r.cotizaciones, P = r && r.proyectos, A = r && r.almacen;
      setBajada(!C && !P && !A ? 'Sin módulos habilitados'
        : 'Actualizado ' + new Date().toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }));
      setCapa('');
    }, (e) => { setCapa(''); setFalla(msg(e)); });
  }, [TOKEN]);
  function cambiaHist(v) { setIncluirHist(v); cargar(v); }

  /* ── Sesión ── */
  useEffect(() => {
    if (!TOKEN) { setCapa(''); setExpirada(true); return; }
    api('getSesion', TOKEN).then((res) => {
      if (!res || res.error || !res.usuario) { setCapa(''); setExpirada(true); return; }
      const u = res.usuario;
      const acc = u.accesos || {};   /* el mismo que queda en el estado */
      /* El atajo de nueva cotización solo aparece si de verdad puede entrar:
         un botón que lleva a una puerta cerrada es peor que no tenerlo. */
      setAcc(acc);
      /* menu-oculto-v1: sin Tablero se va al primer módulo permitido */
      if (acc.tablero === false && acc.calendario !== 'solo') {
        for (let i = 1; i < ORDEN.length; i++) {
          if (acc[ORDEN[i]]) { navigate(rutaDe(ORDEN[i]), { replace: true }); return; }
        }
        setCapa(''); setSinModulos(true); return;
      }
      cargar();
    }, () => { setCapa(''); setExpirada(true); });
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  /* Marca con un degradado las tablas que se salen del ancho, y lo quita
     cuando el usuario ya llegó al final. */
  useEffect(() => {
    const raiz = lienzoRef.current; if (!raiz) return undefined;
    const ws = Array.from(raiz.querySelectorAll('.tablaWrap'));
    const revisa = (w) => w.classList.toggle('hayMas', w.scrollWidth - w.clientWidth - w.scrollLeft > 4);
    const fns = ws.map((w) => { w.classList.add('conDesliz'); const fn = () => revisa(w); fn(); w.addEventListener('scroll', fn, { passive: true }); return fn; });
    const todas = () => ws.forEach(revisa);
    window.addEventListener('resize', todas);
    return () => { ws.forEach((w, i) => w.removeEventListener('scroll', fns[i])); window.removeEventListener('resize', todas); };
  }, [d]);

  function salirSinModulos() {
    const fuera = () => { setToken(''); window.location.href = '/app/'; };
    if (TOKEN) api('cerrarSesion', TOKEN).then(fuera, fuera); else fuera();
  }

  /* ── Pintado ── */
  function lienzo() {
    if (!d) return null;
    /* El servidor recorta lo que este usuario no puede ver y manda null en esa
       sección. Aquí se dibuja solo lo que llegó: nada de esconder con CSS
       datos que igual viajaron. */
    const C = d.cotizaciones, P = d.proyectos, A = d.almacen;
    const rec = d.recientes || { cotizaciones: [], movimientos: [] };
    const H = d.historicos || { excluidos: 0, incluidos: false };

    if (!C && !P && !A) {
      return (
        <div className="tarjeta"><div className="cuerpo">
          <Vacio t="Tu cuenta no tiene módulos asignados" s="Pídele a Dirección que te habilite los permisos que necesitas." />
        </div></div>
      );
    }

    /* ── Indicadores ──
       El signo importa: impactoPrecio positivo = se pagó MÁS que lo cotizado. */
    const cifras = [];
    const verAut = C && C.autorizadas > 0 ? { on: () => ir('/cotizaciones?filtro=Autorizada'), ver: 'Ver las cotizaciones autorizadas' } : {};
    const verProy = (t, pasa) => {
      const ids = P.filas.filter(pasa).map((p) => p.id);
      return ids.length ? { on: () => navigate('/proyectos', { state: { lista: { t, ids } } }), ver: 'Ver los ' + ids.length + ' proyecto(s)' } : {};
    };
    if (C) {
      cifras.push(<Cifra key="va" {...verAut} k="Venta autorizada" v={pesos.format(C.ventaAutorizada)}
        p={C.autorizadas + ' cotización(es) autorizada(s)' + (C.autorizadasUSD ? ' · ' + C.autorizadasUSD + ' en dólares (USD ' + new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 }).format(C.ventaAutorizadaUSD) + ') convertida(s) a pesos con su tipo de cambio estimado' : '') /* cotizacion-moneda-v2 */} />);
      cifras.push(<Cifra key="ue" {...verAut} k="Utilidad esperada" v={pesos.format(C.utilidadAutorizada)}
        p={C.utilidadPct == null ? 'Sin base para calcular' : C.utilidadPct + '% sobre la venta'} />);
    }
    if (P) {
      const imp = P.impactoPrecio;
      cifras.push(<Cifra key="sc" {...(imp > 0 ? verProy('Con sobrecosto en compras', (p) => p.impactoPrecio > 0) : imp < 0 ? verProy('Con ahorro en compras', (p) => p.impactoPrecio < 0) : {})}
        k={(imp > 0 ? 'Sobrecosto' : (imp < 0 ? 'Ahorro' : 'Diferencia')) + ' en compras'}
        v={pesos.format(Math.abs(imp))}
        p={imp === 0 ? 'Lo comprado coincide con lo cotizado'
          : (imp > 0 ? 'Se pagó de más contra lo cotizado' : 'Se pagó de menos contra lo cotizado')}
        clase={imp > 0 ? 'dmas' : (imp < 0 ? 'dmenos' : '')} />);
      cifras.push(<Cifra key="fc" {...verProy('Falta por comprar', (p) => p.pendienteComprar > 0)} k="Falta por comprar" v={pesos.format(P.pendienteComprar)}
        p="Material cotizado aún no surtido" clase={P.pendienteComprar > 0 ? 'ojo' : ''} />);
      cifras.push(<Cifra key="pa" on={() => ir('/proyectos?filtro=abierto')} ver="Ver los proyectos abiertos" k="Proyectos abiertos" v={P.abiertos} p={P.total + ' en total'} />);
    }
    if (A) {
      cifras.push(A.valorInventario == null
        ? <Cifra key="in" k="Materiales" v={A.materiales} p="En el catálogo" />
        : <Cifra key="in" k="Valor del inventario" v={pesos.format(A.valorInventario)} p={A.materiales + ' material(es) en catálogo'} />);
    }

    return (<>
      {/* ── Avisos que piden acción, arriba de todo ── */}
      {P && P.renglonesSinCosto > 0 && (
        <div className="aviso"><span className="ic">⚠️</span><div><b>{P.renglonesSinCosto} entrada(s) de almacén sin costo capturado.</b>
          {' '}Mientras falten, el comparativo contra lo cotizado queda incompleto y el sobrecosto que ves aquí se queda corto.</div></div>
      )}
      {A && A.bajoMinimo.length > 0 && (
        <button type="button" className="aviso clic" title="Ver estos materiales"
          onClick={() => ir(acc.inventario ? '/inventario?filtro=bajoMin' : '/almacen?catalogo=1&filtro=bajoMin')}><span className="ic">📉</span><span><b>{A.bajoMinimo.length} material(es) por debajo del mínimo:</b>
          {' '}{A.bajoMinimo.map((m) => m.nombre + ' (' + m.stock + ' de ' + m.minimo + ' ' + (m.unidad == null ? '' : m.unidad) + ')').join(' · ')}</span><span className="ver">Ver</span></button>
      )}

      {/* proyecto-excluir-tablero-v1: switch discreto; solo aparece si hay proyectos marcados como históricos */}
      {H.excluidos > 0 && (
        <div className="filtroHist">
          <span className="nota">{H.incluidos
            ? 'Las cifras incluyen ' + H.excluidos + ' proyecto(s) histórico(s).'
            : H.excluidos + ' proyecto(s) histórico(s) fuera de estas cifras.'}</span>
          <label className="swHist" title="Sumar también los proyectos marcados como Histórico / Fuera de tablero">
            <input type="checkbox" role="switch" checked={incluirHist} onChange={(e) => cambiaHist(e.target.checked)} />
            <span className="riel" aria-hidden="true"><i /></span>
            <span>Incluir históricos</span>
          </label>
        </div>
      )}

      {cifras.length > 0 && <div className="cifras">{cifras}</div>}

      {/* ── Proyectos: cotizado contra real ── */}
      {P && (
        <div className="tarjeta"><h2>Proyectos · cotizado contra real</h2>
          <div className="sub">La mano de obra se informa aparte: se ejecuta, no se compra.</div><div className="cuerpo">
            {!P.filas.length ? <Vacio t="Todavía no hay proyectos" s="Un proyecto nace cuando autorizas una cotización." /> : (
              <div className="tablaWrap"><table><thead><tr>
                <Th o={ordP} k="nombre">Proyecto</Th><Th o={ordP} k="cliente" className="ocultaChico">Cliente</Th>
                <Th o={ordP} k="cotizado" className="num ocultaMini">Material cotizado</Th><Th o={ordP} k="comprado" className="num ocultaMini">Comprado</Th>
                <Th o={ordP} k="avance" style={{ minWidth: 160 }}>Comprado contra cotizado</Th><Th o={ordP} k="falta" className="num ocultaChico">Falta comprar</Th>
                <Th o={ordP} k="mano" className="num ocultaChico">Mano de obra</Th><Th o={ordP} k="estatus" className="ocultaChico">Estatus</Th>
              </tr></thead><tbody>
                {ordP.aplica(P.filas, COL_PROY).map((p) => (
                  /* tablero-acceso-directo-v1 */
                  <tr key={p.id} className="clic" onClick={() => ir('/proyectos?id=' + encodeURIComponent(p.id))} title="Abrir el proyecto">
                    <td className="fuerte">{p.nombre}{p.historico ? <BadgeHistorico /> : null}</td>
                    <td className="ocultaChico">{p.cliente}</td>
                    <td className="num ocultaMini">{pesos.format(p.totalCotizado)}</td>
                    <td className="num ocultaMini">{pesos.format(p.totalReal)}</td>
                    <td><DifBarra cot={p.totalCotizado} comp={p.totalReal} impacto={p.impactoPrecio} /></td>
                    <td className="num ocultaChico">{p.pendienteComprar > 0 ? pesos.format(p.pendienteComprar) : '—'}</td>
                    <td className="num ocultaChico">{p.costoServicio > 0 ? pesos.format(p.costoServicio) : '—'}</td>
                    <td className="ocultaChico"><span className={'pill ' + (p.estatus === 'Abierto' ? 'info' : 'gris')}>{p.estatus}</span></td>
                  </tr>
                ))}
              </tbody></table></div>
            )}
          </div></div>
      )}

      {/* ── Dos columnas abajo ── */}
      <div className="dosColumnas">
        {/* Cotizaciones recientes */}
        {C && (
          <div className="tarjeta" style={{ margin: 0 }}><h2>Cotizaciones recientes</h2>
            <div className="sub">Las últimas {rec.cotizaciones.length}</div><div className="cuerpo">
              {!rec.cotizaciones.length ? <Vacio t="Aún no hay cotizaciones" s="Empieza una desde el botón de arriba." /> : (
                <div className="tablaWrap"><table><thead><tr><Th o={ordC} k="folio">Folio</Th><Th o={ordC} k="cliente" className="ocultaMini">Cliente</Th>
                  <Th o={ordC} k="total" className="num">Total</Th><Th o={ordC} k="estatus">Estatus</Th></tr></thead><tbody>
                  {ordC.aplica(rec.cotizaciones, COL_COT).map((c) => {
                    const cls = c.estatus === 'Autorizada' ? 'ok'
                      : (c.estatus === 'Rechazada' ? 'mal'
                        : (c.estatus === 'Enviada' ? 'info' : 'gris'));
                    return (
                      <tr key={c.id} className="clic" onClick={() => ir('/cotizaciones?id=' + encodeURIComponent(c.id))} title="Abrir la cotización">
                        <td className="fuerte">{c.id}</td>
                        <td className="ocultaMini">{c.cliente || '—'}</td>
                        <td className="num">{pesos.format(c.total || 0)}</td>
                        <td><span className={'pill ' + cls}>{c.estatus || '—'}</span></td>
                      </tr>);
                  })}
                </tbody></table></div>
              )}
            </div></div>
        )}

        {/* Movimientos de almacén */}
        {A && (
          <div className="tarjeta" style={{ margin: 0 }}><h2>Movimientos de almacén</h2>
            <div className="sub">Últimas entradas y salidas</div><div className="cuerpo">
              {!rec.movimientos.length ? <Vacio t="Sin movimientos" s="Las entradas y salidas aparecerán aquí." /> : (
                <div className="tablaWrap"><table><thead><tr><Th o={ordM} k="tipo">Tipo</Th><Th o={ordM} k="material">Material</Th>
                  <Th o={ordM} k="cantidad" className="num">Cant.</Th><Th o={ordM} k="costo" className="num">Costo</Th>
                  <Th o={ordM} k="fecha" className="ocultaMini">Fecha</Th></tr></thead><tbody>
                  {ordM.aplica(rec.movimientos, COL_MOV).map((m, i) => (
                    <tr key={m.tipo + '-' + m.id + '-' + i}>
                      <td><span className={'pill ' + (m.tipo === 'Entrada' ? 'ok' : 'ojo')}>{m.tipo}</span></td>
                      <td>{m.descripcion || '—'}</td>
                      <td className="num">{m.cantidad} {m.unidad || ''}</td>
                      <td className="num">{m.costo ? pesosC.format(m.costo) : <span style={{ color: 'var(--ambar)' }}>sin costo</span>}</td>
                      <td className="ocultaMini">{m.fecha}</td>
                    </tr>
                  ))}
                </tbody></table></div>
              )}
            </div></div>
        )}
      </div>
    </>);
  }

  return (
    <div className="tab">
      <div className="principal">
        <header className="cabecera">
          <BotonMenu />
          <div>
            <div className="titulo">Tablero</div>
            <div className="bajada">{bajada}</div>
          </div>
          <div className="acciones">
            <button type="button" className="btn sec" onClick={() => cargar()}>↻<span className="rotulo"> Actualizar</span></button>
            {puedeCot && <button type="button" className="btn pri" onClick={() => ir('/cotizaciones')}>+<span className="rotulo"> Cotización</span></button>}
          </div>
        </header>

        <main className="lienzo" ref={lienzoRef}>{lienzo()}</main>
      </div>

      {(capa || falla != null || expirada) && (
        <div className="capa">
          {expirada ? <>
            <p style={{ fontWeight: 800, color: 'var(--texto)' }}>Tu sesión terminó</p>
            <p>Inicia sesión de nuevo para continuar.</p>
            <button type="button" className="btn pri" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
          </> : falla != null ? <>
            <p style={{ fontWeight: 800, color: 'var(--texto)' }}>No se pudo cargar</p>
            <p>{falla}</p>
            <button type="button" className="btn sec" onClick={() => cargar()}>Reintentar</button>
          </> : <><div className="giro" /><p>{capa}</p></>}
        </div>
      )}

      {sinModulos && (
        <div className="sinModulos"><div>
          <div className="t">Tu cuenta no tiene módulos asignados</div>
          <div className="m">Pídele a Dirección que te habilite los permisos que necesitas.</div>
          <button type="button" onClick={salirSinModulos}>Cerrar sesión</button>
        </div></div>
      )}
    </div>
  );
}
