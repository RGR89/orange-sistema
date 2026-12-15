/* Vista financiera (cotizacion-financiera-v1, pulido visual v2) — 100% interna, para revisar un proyecto entre
   socios en tablet horizontal o monitor. Pantalla completa dentro de Cotizaciones (capa fija sobre el menú).
   Los números salen del servidor (api cotFinanciera), que exige SIEMPRE el permiso "Ver costos y utilidad":
   esta pantalla no calcula nada con datos sin guardar. Gráficas en SVG/HTML propios (sin librerías):
   - Dona: costo vs utilidad bruta sobre el subtotal.
   - Barras horizontales por especialidad (bloque): costo + utilidad = venta, con % de margen.
   - Materiales/equipos vs mano de obra: misma barra, con costo, venta y utilidad.
   Paleta ejecutiva: Costo = slate (estructura), Utilidad = naranja de marca (acento). Verde/ámbar/rojo sobrios
   solo para salud (márgenes y cobertura), siempre con ícono + texto. Tooltips al pasar el ratón o tocar. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken } from '../api';
import { MARCA_SVG } from '../marca';
import './VistaFinanciera.css';

/* Cifras: "$150,878" grande y el código de moneda aparte, pequeño. */
const NUM0 = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const NUM2 = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dinero = (v, dec) => `${Number(v) < 0 ? '−' : ''}$${(dec ? NUM2 : NUM0).format(Math.abs(Number(v) || 0))}`;
const pctTxt = (p) => (p == null ? '—' : `${Number(p).toLocaleString('es-MX', { maximumFractionDigits: 1 })}%`);
function fechaMx(s) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(s || '—'); }
function msgDe(e) { return e && e.message ? e.message : String(e); }

const Ico = ({ d }) => <svg viewBox="0 0 24 24" aria-hidden="true">{d}</svg>;
const IC = {
  cerrar: <path d="M6 6l12 12M18 6L6 18" />,
  pantalla: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  salirPantalla: <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />,
  refrescar: <path d="M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5" />,
  alerta: <><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18h.01" /></>,
  ok: <path d="M5 12l5 5 9-10" />,
  flecha: <path d="M6 9l6 6 6-6" />,
};

/* Estado de un margen: bueno / bajo / pérdida (siempre con ícono + texto, nunca solo color). */
function estadoMargen(p, bajo) {
  if (p == null) return { c: 'neutro', t: 'Sin venta' };
  if (p < 0) return { c: 'mal', t: 'Pérdida' };
  if (p < bajo) return { c: 'aviso', t: 'Margen bajo' };
  return { c: 'bien', t: 'Sano' };
}
function Pill({ p, bajo, solo }) {
  const e = estadoMargen(p, bajo);
  return <span className={`vfPill ${e.c}`}>{e.c !== 'bien' && e.c !== 'neutro' && <Ico d={IC.alerta} />}{pctTxt(p)}{!solo && e.c !== 'bien' ? ` · ${e.t}` : ''}</span>;
}
/* Monto con la moneda en pequeño. */
function Monto({ v, moneda, dec, className = '' }) {
  return <span className={`vfMonto ${Number(v) < 0 ? 'neg ' : ''}${className}`}><span className="vfMon">{moneda}</span>{dinero(v, dec)}</span>;
}

export default function VistaFinanciera({ id, onCerrar, sinGuardar }) {
  const raiz = useRef(null);
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [cargando, setCargando] = useState(true);
  const [completa, setCompleta] = useState(false);
  const [tip, setTip] = useState(null);           /* { x, y, titulo, filas:[[k,v,muestra]] } */
  const [abierto, setAbierto] = useState({ tabla: true, alertas: true });

  const cargar = useCallback(async () => {
    setCargando(true); setErr('');
    try { const r = await api('cotFinanciera', getToken(), id); setD(r); }
    catch (e) { setErr(msgDe(e)); }
    setCargando(false);
  }, [id]);
  useEffect(() => { cargar(); }, [cargar]);

  /* Pantalla completa (Fullscreen API; Safari/iPad con prefijo webkit). Sin soporte: el botón no aparece. */
  const fsSoportado = typeof document !== 'undefined' && !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  useEffect(() => {
    const f = () => setCompleta(!!(document.fullscreenElement || document.webkitFullscreenElement));
    document.addEventListener('fullscreenchange', f); document.addEventListener('webkitfullscreenchange', f);
    return () => { document.removeEventListener('fullscreenchange', f); document.removeEventListener('webkitfullscreenchange', f); };
  }, []);
  async function alternaPantalla() {
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen(); else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else {
        const el = raiz.current;
        if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' }); else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      }
    } catch { /* el navegador lo negó: se queda como está */ }
  }
  async function cerrar() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else if (document.webkitFullscreenElement) document.webkitExitFullscreen(); } catch { /* nada */ }
    onCerrar();
  }
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !document.fullscreenElement && !document.webkitFullscreenElement) { if (tip) setTip(null); else onCerrar(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onCerrar, tip]);
  /* sin scroll de la página de atrás mientras está abierta */
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, []);

  /* ── tooltip compartido: ratón (hover) y toque (tap) ── */
  const muestra = useCallback((e, titulo, filas) => {
    const caja = raiz.current.getBoundingClientRect();
    setTip({ x: e.clientX - caja.left, y: e.clientY - caja.top, w: caja.width, titulo, filas });
  }, []);
  const tipProps = (titulo, filas) => ({
    onPointerEnter: (e) => { if (e.pointerType === 'mouse') muestra(e, titulo, filas); },
    onPointerMove: (e) => { if (e.pointerType === 'mouse') muestra(e, titulo, filas); },
    onPointerLeave: (e) => { if (e.pointerType === 'mouse') setTip(null); },
    onClick: (e) => { e.stopPropagation(); muestra(e, titulo, filas); },
    tabIndex: 0, role: 'button', 'aria-label': `${titulo}: ${filas.map(([k, v]) => `${k} ${v}`).join(', ')}`,
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); muestra({ clientX: r.left + r.width / 2, clientY: r.top }, titulo, filas); } },
  });

  const mon = d ? d.moneda : 'MXN';
  const t2 = useMemo(() => (v) => `${dinero(v, true)} ${mon}`, [mon]);   /* texto para tooltips y aria */

  return (
    <div className="vfin" ref={raiz} role="dialog" aria-modal="true" aria-label="Vista financiera" onClick={() => setTip(null)}>
      <header className="vfBarra">
        <button className="vfBtn" type="button" onClick={cerrar} title="Volver a la cotización (Esc)"><Ico d={IC.cerrar} /><span>Cerrar</span></button>
        <div className="vfMarca" aria-label="Orange Domotics" dangerouslySetInnerHTML={{ __html: MARCA_SVG }} />
        <div className="vfBarraTit"><b>Vista financiera</b><span>Uso interno</span></div>
        <div className="vfBarraAcc">
          <button className="vfBtn" type="button" onClick={cargar} disabled={cargando} title="Volver a leer la cotización guardada"><Ico d={IC.refrescar} /><span>Actualizar</span></button>
          {fsSoportado && (
            <button className="vfBtn pri" type="button" onClick={alternaPantalla} title="Oculta las barras del navegador para presentar">
              <Ico d={completa ? IC.salirPantalla : IC.pantalla} /><span>{completa ? 'Salir de pantalla completa' : 'Pantalla completa'}</span>
            </button>
          )}
        </div>
      </header>

      <div className="vfLienzo" onScroll={() => { if (tip) setTip(null); }}>
        {err && <div className="vfError"><Ico d={IC.alerta} /><div><b>No se pudo abrir la vista financiera.</b><div>{err}</div></div></div>}
        {!err && !d && <div className="vfCargando"><div className="vfGiro" />Calculando…</div>}
        {d && contenido()}
      </div>

      {tip && (
        <div className="vfTip" role="tooltip"
          style={{ left: Math.max(8, Math.min(tip.x + 14, tip.w - 260)), top: Math.max(8, tip.y - 12), transform: 'translateY(-100%)' }}
          onClick={(e) => e.stopPropagation()}>
          <div className="vfTipT">{tip.titulo}</div>
          {tip.filas.map(([k, v, sw]) => <div className="vfTipF" key={k}><span>{sw && <i className={`vfSw ${sw}`} />}{k}</span><b>{v}</b></div>)}
        </div>
      )}
    </div>
  );

  /* ═══════════ contenido ═══════════ */
  function contenido() {
    const bajo = d.alertas.margenBajoPct;
    const est = estadoMargen(d.margenPct, bajo);
    const usd = d.moneda === 'USD';
    const nAlertas = d.alertas.sinCosto.length + d.alertas.margenBajo.length;
    return (
      <>
        {sinGuardar && <div className="vfAviso"><Ico d={IC.alerta} />Hay cambios sin guardar en la cotización: aquí se ve la versión guardada. Guarda y toca Actualizar para verlos.</div>}

        {/* ── encabezado ejecutivo: una sola franja ── */}
        <section className="vfEnc">
          <div className="vfEncIzq">
            <div className="vfEncMeta">
              <span className="vfFolio">{d.folio}</span>
              <span className={`vfEst e-${String(d.estatus || '').toLowerCase()}`}>{d.estatus || '—'}</span>
            </div>
            <h1 className="vfCliente">{d.cliente || 'Sin cliente'}</h1>
            <div className="vfProyecto">{d.proyecto || 'Sin descripción del proyecto'}</div>
          </div>
          <dl className="vfDatos">
            <div><dt>Fecha</dt><dd>{fechaMx(d.fecha)}</dd></div>
            <div><dt>Moneda</dt><dd>{d.moneda}{usd && <span className="vfTc">TC {d.tipoCambio ? Number(d.tipoCambio).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : '—'}</span>}</dd></div>
            {d.idProyecto && <div><dt>Proyecto</dt><dd>{d.idProyecto}</dd></div>}
            {usd && (
              <div className="vfConv"><dt>Equivalente en pesos</dt>
                <dd>{d.tipoCambio
                  ? <><span>Venta <Monto v={d.venta.subtotal * d.tipoCambio} moneda="MXN" /></span><span>Utilidad <Monto v={d.utilidad * d.tipoCambio} moneda="MXN" /></span></>
                  : <span className="g">Sin tipo de cambio capturado</span>}</dd>
              </div>
            )}
          </dl>
        </section>

        {/* ── KPIs ── */}
        <section className="vfKpis">
          <div className="vfKpi">
            <div className="vfKpiT">Venta total <span className="g">con IVA</span></div>
            <Monto v={d.venta.total} moneda={mon} className="vfKpiN" />
            <dl className="vfKpiD">
              <div><dt>Subtotal</dt><dd>{dinero(d.venta.subtotal)}</dd></div>
              <div><dt>IVA {d.venta.ivaPct}%</dt><dd>{dinero(d.venta.iva)}</dd></div>
            </dl>
          </div>
          <div className="vfKpi">
            <div className="vfKpiT"><i className="vfSw costo" />Costo total</div>
            <Monto v={d.costo} moneda={mon} className="vfKpiN" />
            <dl className="vfKpiD">
              <div><dt>Materiales/equipos</dt><dd>{dinero(d.tipos.material.costo)}</dd></div>
              <div><dt>Mano de obra</dt><dd>{dinero(d.tipos.manoObra.costo)}</dd></div>
            </dl>
          </div>
          <div className={`vfKpi util k-${est.c}`}>
            <div className="vfKpiT"><i className="vfSw util" />Utilidad bruta</div>
            <Monto v={d.utilidad} moneda={mon} className="vfKpiN" />
            <dl className="vfKpiD">
              <div><dt>Margen real</dt><dd><Pill p={d.margenPct} bajo={bajo} /></dd></div>
              <div><dt>Subtotal</dt><dd>{dinero(d.venta.subtotal)}</dd></div>
            </dl>
          </div>
          {kpiFlujo()}
        </section>

        {/* ── gráficas ── */}
        <section className="vfGraf">
          <div className="vfTarj dona">
            <div className="vfTarjT">Composición de la venta <small>sobre el subtotal</small></div>
            {dona()}
          </div>
          <div className="vfTarj esp">
            <div className="vfTarjT">Por especialidad <small>costo + utilidad = venta</small></div>
            {barrasEsp()}
          </div>
          <div className="vfTarj tipos">
            <div className="vfTarjT">Materiales/equipos vs mano de obra</div>
            {tipos()}
          </div>
        </section>

        {/* ── resumen y alertas ── */}
        <section className="vfBloque">
          <button className="vfPlegar" type="button" aria-expanded={abierto.alertas} onClick={() => setAbierto((a) => ({ ...a, alertas: !a.alertas }))}>
            <Ico d={IC.flecha} />Alertas
            {nAlertas ? <span className="vfCuenta aviso"><Ico d={IC.alerta} />{nAlertas}</span> : <span className="vfCuenta bien"><Ico d={IC.ok} />Sin alertas</span>}
          </button>
          {abierto.alertas && alertas()}
        </section>
        <section className="vfBloque">
          <button className="vfPlegar" type="button" aria-expanded={abierto.tabla} onClick={() => setAbierto((a) => ({ ...a, tabla: !a.tabla }))}>
            <Ico d={IC.flecha} />Resumen por especialidad <span className="vfPlegarSub">cifras en {mon}, sin IVA</span>
          </button>
          {abierto.tabla && tabla()}
        </section>
        <div className="vfPie">Cifras de la cotización guardada, en {mon} y sin IVA salvo donde se indica. Margen = utilidad ÷ venta. Margen bajo: menos de {bajo}%.</div>
      </>
    );
  }

  function kpiFlujo() {
    const f = d.flujo;
    if (f.anticipoPct == null) {
      return (
        <div className="vfKpi">
          <div className="vfKpiT">Cobertura de flujo</div>
          <div className="vfKpiN apagado">Sin anticipo</div>
          <div className="vfKpiNota">La condición de pago no indica un % de anticipo{f.condicionPago ? ':' : '.'}
            {f.condicionPago && <span className="vfCond">“{f.condicionPago}”</span>}</div>
        </div>
      );
    }
    const mat = f.costoMateriales || 0;
    const dif = (f.anticipoSinIva || 0) - mat;
    const cub = f.coberturaMaterialesPct;
    const estado = !(mat > 0) ? 'neutro' : dif >= 0 ? 'bien' : (cub != null && cub >= 50 ? 'aviso' : 'mal');
    const max = Math.max(f.anticipoSinIva || 0, mat, 1);
    const w = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
    const difTot = (f.anticipoSinIva || 0) - (f.costoTotal || 0);
    return (
      <div className={`vfKpi flujo k-${estado}`}>
        <div className="vfKpiT">Cobertura de flujo <span className="g">anticipo {pctTxt(f.anticipoPct)}</span></div>
        <Monto v={f.anticipoSinIva} moneda={mon} className="vfKpiN" />
        <div className="vfKpiSub">Anticipo sin IVA · con IVA {dinero(f.anticipo)}</div>
        {mat > 0 ? (
          <span className={`vfBadge ${estado}`}>
            <Ico d={dif >= 0 ? IC.ok : IC.alerta} />
            {dif >= 0 ? <>Cubre materiales · +{dinero(dif)} sobrante</> : <>Faltan {dinero(-dif)} para materiales</>}
          </span>
        ) : <span className="vfBadge neutro">Sin costo de materiales</span>}
        <div className="vfMedidor" {...tipProps('Cobertura del anticipo (sin IVA)', [
          ['Anticipo sin IVA', t2(f.anticipoSinIva)], ['Costo materiales/equipos', t2(mat)], ['Cubre materiales', pctTxt(cub)],
          ['Costo total', t2(f.costoTotal)], ['Cubre costo total', pctTxt(f.coberturaTotalPct)]])}>
          <div className="vfMedFila"><span>Anticipo</span><div className="vfMedPista"><div className={`vfMedBarra ant ${estado}`} style={{ width: w(f.anticipoSinIva) }} /></div><b>{pctTxt(cub)}</b></div>
          <div className="vfMedFila"><span>Materiales</span><div className="vfMedPista"><div className="vfMedBarra costo" style={{ width: w(mat) }} /></div><b>{dinero(mat)}</b></div>
        </div>
        <div className="vfKpiNota">Contra el costo total ({dinero(f.costoTotal)}): {difTot >= 0 ? <>cubre todo, sobran {dinero(difTot)}</> : <>faltan {dinero(-difTot)}</>} · {pctTxt(f.coberturaTotalPct)}</div>
      </div>
    );
  }

  /* ── Gráfica 1: dona costo vs utilidad ── */
  function dona() {
    const sub = d.venta.subtotal, c = d.costo, u = d.utilidad;
    const R = 84, r = 68, cx = 100, cy = 100, rm = (R + r) / 2, C = 2 * Math.PI * rm, grosor = R - r;
    const perdida = u < 0;
    const partes = sub > 0 && !perdida
      ? [{ k: 'costo', n: 'Costo', v: c, p: c / sub }, { k: 'util', n: 'Utilidad bruta', v: u, p: u / sub }].filter((x) => x.p > 0)
      : (c > 0 ? [{ k: 'costo', n: 'Costo', v: c, p: 1 }] : []);
    let acc = 0;
    const gap = partes.length > 1 ? 2 : 0;   /* separación entre segmentos */
    const pctDe = (v) => pctTxt(sub > 0 ? Math.round(v / sub * 1000) / 10 : null);
    return (
      <div className="vfDona">
        <svg viewBox="0 0 200 200" className="vfDonaSvg">
          <circle cx={cx} cy={cy} r={rm} fill="none" className="vfPistaSvg" strokeWidth={grosor} />
          {partes.map((x) => {
            const largo = Math.max(0, x.p * C - gap), ini = acc * C + gap / 2; acc += x.p;
            return (
              <circle key={x.k} cx={cx} cy={cy} r={rm} fill="none" className={`vfSeg ${x.k}`} strokeWidth={grosor}
                strokeDasharray={`${largo} ${C - largo}`} strokeDashoffset={-ini} transform={`rotate(-90 ${cx} ${cy})`}
                {...tipProps(x.n, [['Monto', t2(x.v)], ['Del subtotal', pctDe(x.v)]])} />
            );
          })}
          <text x={cx} y={cy - 4} textAnchor="middle" dominantBaseline="middle" className={`vfDonaN ${perdida ? 'mal' : ''}`}>{pctTxt(d.margenPct)}</text>
          <text x={cx} y={cy + 22} textAnchor="middle" dominantBaseline="middle" className="vfDonaL">{perdida ? 'PÉRDIDA' : 'MARGEN BRUTO'}</text>
        </svg>
        <ul className="vfLeyenda">
          <li><i className="vfSw costo" /><span>Costo</span><b>{dinero(c)}</b><em>{pctDe(c)}</em></li>
          <li><i className="vfSw util" /><span>Utilidad</span><b className={perdida ? 'mal' : ''}>{dinero(u)}</b><em>{pctTxt(d.margenPct)}</em></li>
          <li className="tot"><i className="vfSw subt" /><span>Subtotal <small>{mon}</small></span><b>{dinero(sub)}</b><em>100%</em></li>
        </ul>
        {perdida && <span className="vfBadge mal" style={{ marginTop: 10 }}><Ico d={IC.alerta} />El costo supera la venta por {dinero(-u)}</span>}
      </div>
    );
  }

  /* Barra apilada costo + utilidad (largo = venta). Con pérdida: costo completo y una marca donde queda la venta. */
  function barra(nombre, o, max) {
    const pc = max > 0 ? (o.costo / max) * 100 : 0;
    const pu = max > 0 ? (Math.max(0, o.utilidad) / max) * 100 : 0;
    const pv = max > 0 ? (o.venta / max) * 100 : 0;
    const filas = [['Venta', t2(o.venta)], ['Costo', t2(o.costo), 'costo'], ['Utilidad', t2(o.utilidad), 'util'], ['Margen', pctTxt(o.margenPct)]];
    return (
      <div className="vfBarra2" {...tipProps(nombre, filas)}>
        {pc > 0 && <div className={`vfB costo${pu > 0 ? '' : ' fin'}`} style={{ width: `${pc}%` }} />}
        {pu > 0 && <div className="vfB util fin" style={{ width: `${pu}%` }} />}
        {o.utilidad < 0 && <div className="vfBVenta" style={{ left: `${pv}%` }} />}
      </div>
    );
  }

  /* ── Gráfica 2: por especialidad ── */
  function barrasEsp() {
    const lista = [...d.especialidades].sort((a, b) => b.venta - a.venta);
    if (!lista.length) return <p className="vfVacio">La cotización no tiene partidas.</p>;
    const max = Math.max(...lista.map((x) => Math.max(x.venta, x.costo)), 1);
    return (
      <>
        <div className="vfLeyendaH"><span><i className="vfSw costo" />Costo</span><span><i className="vfSw util" />Utilidad</span><span className="g">largo total = venta</span></div>
        <div className="vfEsp">
          {lista.map((x) => (
            <div className="vfEspFila" key={x.nombre}>
              <div className="vfEspNom">{x.nombre}</div>
              {barra(x.nombre, x, max)}
              <div className="vfEspVal"><b>{dinero(x.venta)}</b><Pill p={x.margenPct} bajo={d.alertas.margenBajoPct} solo /></div>
            </div>
          ))}
        </div>
      </>
    );
  }

  /* ── Gráfica 3: materiales/equipos vs mano de obra (el que no tiene partidas va en una fila discreta) ── */
  function tipos() {
    const t = [['Materiales/equipos', d.tipos.material], ['Mano de obra', d.tipos.manoObra]];
    const llenos = t.filter(([, o]) => o.partidas > 0), vacios = t.filter(([, o]) => !(o.partidas > 0));
    const max = Math.max(...llenos.map(([, o]) => Math.max(o.venta, o.costo)), 1);
    return (
      <div className={`vfTipos n${llenos.length}`}>
        {llenos.map(([n, o]) => (
          <div className="vfTipo" key={n}>
            <div className="vfTipoCab"><b>{n}</b><span>{o.partidas} {o.partidas === 1 ? 'partida' : 'partidas'}</span></div>
            {barra(n, o, max)}
            <dl className="vfTipoNum">
              <div><dt><i className="vfSw costo" />Costo</dt><dd>{dinero(o.costo)}</dd></div>
              <div><dt>Venta</dt><dd>{dinero(o.venta)}</dd></div>
              <div><dt><i className="vfSw util" />Utilidad</dt><dd className={o.utilidad < 0 ? 'mal' : ''}>{dinero(o.utilidad)}</dd></div>
              <div><dt>Margen</dt><dd><Pill p={o.margenPct} bajo={d.alertas.margenBajoPct} solo /></dd></div>
            </dl>
          </div>
        ))}
        {vacios.map(([n]) => <div className="vfTipoVacio" key={n}><b>{n}</b><span>Sin partidas en esta cotización</span></div>)}
      </div>
    );
  }

  function tabla() {
    const lista = [...d.especialidades].sort((a, b) => b.venta - a.venta);
    const tot = { costo: d.costo, venta: d.venta.subtotal, utilidad: d.utilidad, margenPct: d.margenPct };
    return (
      <div className="vfTablaW">
        <table className="vfTabla">
          <thead><tr><th>Especialidad</th><th className="n">Partidas</th><th className="n">Costo</th><th className="n">Venta</th><th className="n">Utilidad</th><th className="n">Margen</th><th className="n">% venta</th></tr></thead>
          <tbody>
            {lista.map((x) => (
              <tr key={x.nombre}>
                <td>{x.nombre}{x.sinCosto > 0 && <span className="vfMini mal"><Ico d={IC.alerta} />{x.sinCosto} sin costo</span>}</td>
                <td className="n">{x.partidas}</td>
                <td className="n">{dinero(x.costo, true)}</td>
                <td className="n">{dinero(x.venta, true)}</td>
                <td className={`n ${x.utilidad < 0 ? 'mal' : ''}`}>{dinero(x.utilidad, true)}</td>
                <td className="n"><Pill p={x.margenPct} bajo={d.alertas.margenBajoPct} solo /></td>
                <td className="n">{pctTxt(tot.venta > 0 ? Math.round(x.venta / tot.venta * 1000) / 10 : null)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td>Total</td><td className="n">{d.alertas.partidas}</td><td className="n">{dinero(tot.costo, true)}</td><td className="n">{dinero(tot.venta, true)}</td>
            <td className={`n ${tot.utilidad < 0 ? 'mal' : ''}`}>{dinero(tot.utilidad, true)}</td><td className="n"><Pill p={tot.margenPct} bajo={d.alertas.margenBajoPct} solo /></td><td className="n">100%</td></tr></tfoot>
        </table>
      </div>
    );
  }

  function alertas() {
    const a = d.alertas;
    if (!a.sinCosto.length && !a.margenBajo.length) {
      return <div className="vfSinAlertas"><Ico d={IC.ok} />Todas las partidas tienen costo capturado y margen de {a.margenBajoPct}% o más.</div>;
    }
    return (
      <div className="vfAlertas">
        {a.sinCosto.length > 0 && (
          <div className="vfAlGrupo">
            <div className="vfAlT mal"><Ico d={IC.alerta} />Sin costo capturado ({a.sinCosto.length})<small>la utilidad sale inflada hasta que se capture</small></div>
            <ul>{a.sinCosto.map((p, i) => (
              <li key={i}><span className="vfAlDesc"><b>{p.descripcion || '(sin descripción)'}</b><small>{p.bloque}{p.modelo ? ` · ${p.modelo}` : ''} · {p.manoObra ? 'Mano de obra' : 'Material'}</small></span>
                <span className="vfAlNum">{p.cantidad} × {dinero(p.precio, true)}<b>{dinero(p.venta, true)}</b></span></li>
            ))}</ul>
          </div>
        )}
        {a.margenBajo.length > 0 && (
          <div className="vfAlGrupo">
            <div className="vfAlT aviso"><Ico d={IC.alerta} />Margen bajo o pérdida ({a.margenBajo.length})<small>menos de {a.margenBajoPct}%</small></div>
            <ul>{a.margenBajo.map((p, i) => (
              <li key={i}><span className="vfAlDesc"><b>{p.descripcion || '(sin descripción)'}</b><small>{p.bloque}{p.modelo ? ` · ${p.modelo}` : ''} · costo {dinero(p.costo, true)} · precio {dinero(p.precio, true)}</small></span>
                <span className="vfAlNum"><Pill p={p.margenPct} bajo={a.margenBajoPct} solo /><b className={p.utilidad < 0 ? 'mal' : ''}>{dinero(p.utilidad, true)}</b></span></li>
            ))}</ul>
          </div>
        )}
      </div>
    );
  }
}
