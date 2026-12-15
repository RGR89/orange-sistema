/* Vista financiera (cotizacion-financiera-v1) — 100% interna, para revisar un proyecto entre socios
   en tablet horizontal o monitor. Pantalla completa dentro de Cotizaciones (capa fija sobre el menú).
   Los números salen del servidor (api cotFinanciera), que exige SIEMPRE el permiso "Ver costos y utilidad":
   esta pantalla no calcula nada con datos sin guardar. Gráficas en SVG/HTML propios (sin librerías):
   - Dona: costo vs utilidad bruta sobre el subtotal.
   - Barras horizontales por especialidad (bloque): costo + utilidad = venta, con % de margen.
   - Materiales/equipos vs mano de obra: misma barra, con costo, venta y utilidad.
   Color por papel, igual en las tres: Costo = azul, Utilidad = naranja. Tooltips al pasar el ratón o tocar. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken } from '../api';
import './VistaFinanciera.css';

const fmtDe = (moneda) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: moneda === 'USD' ? 'USD' : 'MXN', maximumFractionDigits: 0 });
const fmtDec = (moneda) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: moneda === 'USD' ? 'USD' : 'MXN' });
const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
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

export default function VistaFinanciera({ id, onCerrar, sinGuardar }) {
  const raiz = useRef(null);
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [cargando, setCargando] = useState(true);
  const [completa, setCompleta] = useState(false);
  const [tip, setTip] = useState(null);           /* { x, y, titulo, filas:[[k,v]] } */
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

  const fmt = useMemo(() => fmtDe(d && d.moneda), [d]);
  const fmt2 = useMemo(() => fmtDec(d && d.moneda), [d]);

  return (
    <div className="vfin" ref={raiz} role="dialog" aria-modal="true" aria-label="Vista financiera" onClick={() => setTip(null)}>
      <header className="vfBarra">
        <button className="vfBtn" type="button" onClick={cerrar} title="Volver a la cotización (Esc)"><Ico d={IC.cerrar} /><span>Cerrar</span></button>
        <div className="vfBarraTit"><b>Vista financiera</b><span>Interna · no compartir con el cliente</span></div>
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
          style={{ left: Math.max(8, Math.min(tip.x + 14, tip.w - 250)), top: Math.max(8, tip.y - 12), transform: 'translateY(-100%)' }}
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

        {/* ── encabezado ejecutivo ── */}
        <section className="vfEnc">
          <div className="vfEncIzq">
            <div className="vfFolio">{d.folio}</div>
            <h1 className="vfCliente">{d.cliente || 'Sin cliente'}</h1>
            <div className="vfProyecto">{d.proyecto || 'Sin descripción del proyecto'}</div>
          </div>
          <dl className="vfDatos">
            <div><dt>Fecha</dt><dd>{fechaMx(d.fecha)}</dd></div>
            <div><dt>Estatus</dt><dd><span className={`vfEst e-${String(d.estatus || '').toLowerCase()}`}>{d.estatus || '—'}</span></dd></div>
            <div><dt>Moneda</dt><dd>{d.moneda}{usd && d.tipoCambio ? <small> · TC {d.tipoCambio}</small> : ''}</dd></div>
            {d.idProyecto && <div><dt>Proyecto</dt><dd>{d.idProyecto}</dd></div>}
          </dl>
        </section>

        {/* ── KPIs ── */}
        <section className="vfKpis">
          <div className="vfKpi">
            <div className="vfKpiT">Venta total</div>
            <div className="vfKpiN">{fmt.format(d.venta.total)}</div>
            <div className="vfKpiD"><span>Subtotal <b>{fmt.format(d.venta.subtotal)}</b></span><span>IVA {d.venta.ivaPct}% <b>{fmt.format(d.venta.iva)}</b></span></div>
          </div>
          <div className="vfKpi">
            <div className="vfKpiT"><i className="vfSw costo" />Costo total</div>
            <div className="vfKpiN">{fmt.format(d.costo)}</div>
            <div className="vfKpiD"><span>Materiales/equipos <b>{fmt.format(d.tipos.material.costo)}</b></span><span>Mano de obra <b>{fmt.format(d.tipos.manoObra.costo)}</b></span></div>
          </div>
          <div className={`vfKpi util ${est.c}`}>
            <div className="vfKpiT"><i className="vfSw util" />Utilidad bruta</div>
            <div className="vfKpiN">{fmt.format(d.utilidad)}</div>
            <div className="vfKpiD"><span>Margen real sobre subtotal</span><Pill p={d.margenPct} bajo={bajo} /></div>
          </div>
          {kpiFlujo()}
        </section>
        {usd && (
          <div className="vfNota">Cotización en dólares{d.tipoCambio ? <> · con TC estimado {d.tipoCambio}: venta ≈ <b>{PESOS.format(d.venta.subtotal * d.tipoCambio)}</b>, utilidad ≈ <b>{PESOS.format(d.utilidad * d.tipoCambio)}</b> (sin IVA)</> : ' · sin tipo de cambio capturado'}.</div>
        )}

        {/* ── gráficas ── */}
        <section className="vfGraf">
          <div className="vfTarj dona">
            <div className="vfTarjT">Composición de la venta <small>sobre el subtotal</small></div>
            {dona()}
          </div>
          <div className="vfTarj esp">
            <div className="vfTarjT">Por especialidad <small>costo + utilidad = venta · margen</small></div>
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
            <Ico d={IC.flecha} />Resumen por especialidad
          </button>
          {abierto.tabla && tabla()}
        </section>
        <div className="vfPie">Cifras de la cotización guardada, sin IVA salvo donde se indica. Margen = utilidad ÷ venta. Margen bajo: menos de {bajo}%.</div>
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
          <div className="vfKpiD"><span>La condición de pago no indica un % de anticipo{f.condicionPago ? ':' : '.'}</span>{f.condicionPago && <span className="vfCond">“{f.condicionPago}”</span>}</div>
        </div>
      );
    }
    const cubreMat = f.coberturaMaterialesPct != null && f.coberturaMaterialesPct >= 100;
    const cubreTot = f.coberturaTotalPct != null && f.coberturaTotalPct >= 100;
    const est = cubreTot ? 'bien' : cubreMat ? 'bien' : 'aviso';
    const max = Math.max(f.anticipoSinIva || 0, f.costoTotal || 0, 1);
    const w = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
    return (
      <div className={`vfKpi flujo ${est}`}>
        <div className="vfKpiT">Cobertura de flujo · anticipo {pctTxt(f.anticipoPct)}</div>
        <div className="vfKpiN">{fmt.format(f.anticipo)}<small> con IVA</small></div>
        <div className="vfMedidor" {...tipProps('Cobertura del anticipo', [
          ['Anticipo sin IVA', fmt2.format(f.anticipoSinIva)], ['Costo materiales/equipos', fmt2.format(f.costoMateriales)],
          ['Costo total', fmt2.format(f.costoTotal)], ['Cubre materiales', pctTxt(f.coberturaMaterialesPct)], ['Cubre costo total', pctTxt(f.coberturaTotalPct)]])}>
          <div className="vfMedFila"><span>Anticipo</span><div className="vfMedPista"><div className="vfMedBarra ant" style={{ width: w(f.anticipoSinIva) }} /></div></div>
          <div className="vfMedFila"><span>Costo total</span><div className="vfMedPista"><div className="vfMedBarra costo" style={{ width: w(f.costoTotal) }} />
            {f.costoMateriales > 0 && <div className="vfMedMarca" style={{ left: w(f.costoMateriales) }} title="Costo de materiales" />}</div></div>
        </div>
        {f.costoMateriales > 0 && <div className="vfMedNota"><i className="vfMedMarcaMini" />costo de materiales/equipos · cobertura sin IVA</div>}
        <div className="vfKpiD">
          <span className={`vfCubre ${cubreMat ? 'bien' : 'aviso'}`}><Ico d={cubreMat ? IC.ok : IC.alerta} />Materiales {pctTxt(f.coberturaMaterialesPct)}</span>
          <span className={`vfCubre ${cubreTot ? 'bien' : 'aviso'}`}><Ico d={cubreTot ? IC.ok : IC.alerta} />Costo total {pctTxt(f.coberturaTotalPct)}</span>
        </div>
      </div>
    );
  }

  /* ── Gráfica 1: dona costo vs utilidad ── */
  function dona() {
    const sub = d.venta.subtotal, c = d.costo, u = d.utilidad;
    const R = 80, r = 54, cx = 100, cy = 100, C = 2 * Math.PI * ((R + r) / 2), grosor = R - r;
    const perdida = u < 0;
    const partes = sub > 0 && !perdida
      ? [{ k: 'costo', n: 'Costo', v: c, p: c / sub }, { k: 'util', n: 'Utilidad bruta', v: u, p: u / sub }].filter((x) => x.p > 0)
      : (c > 0 ? [{ k: 'costo', n: 'Costo', v: c, p: 1 }] : []);
    let acc = 0;
    const gap = partes.length > 1 ? 1.2 : 0;   /* separación de 2px aprox. entre segmentos */
    return (
      <div className="vfDona">
        <svg viewBox="0 0 200 200" className="vfDonaSvg">
          <circle cx={cx} cy={cy} r={(R + r) / 2} fill="none" className="vfPistaSvg" strokeWidth={grosor} />
          {partes.map((x) => {
            const largo = Math.max(0, x.p * C - gap), ini = acc * C + gap / 2; acc += x.p;
            return (
              <circle key={x.k} cx={cx} cy={cy} r={(R + r) / 2} fill="none" className={`vfSeg ${x.k}`} strokeWidth={grosor}
                strokeDasharray={`${largo} ${C - largo}`} strokeDashoffset={-ini} transform={`rotate(-90 ${cx} ${cy})`}
                {...tipProps(x.n, [['Monto', fmt2.format(x.v)], ['Del subtotal', pctTxt(sub > 0 ? Math.round(x.v / sub * 1000) / 10 : null)]])} />
            );
          })}
          <text x={cx} y={cy - 4} textAnchor="middle" className={`vfDonaN ${perdida ? 'mal' : ''}`}>{pctTxt(d.margenPct)}</text>
          <text x={cx} y={cy + 17} textAnchor="middle" className="vfDonaL">{perdida ? 'pérdida' : 'margen bruto'}</text>
        </svg>
        <ul className="vfLeyenda">
          <li><i className="vfSw costo" /><span>Costo</span><b>{fmt.format(c)}</b><em>{pctTxt(sub > 0 ? Math.round(c / sub * 1000) / 10 : null)}</em></li>
          <li><i className="vfSw util" /><span>Utilidad</span><b className={perdida ? 'mal' : ''}>{fmt.format(u)}</b><em>{pctTxt(d.margenPct)}</em></li>
          <li className="tot"><i className="vfSw subt" /><span>Subtotal</span><b>{fmt.format(sub)}</b><em>100%</em></li>
        </ul>
        {perdida && <div className="vfCubre aviso" style={{ marginTop: 8 }}><Ico d={IC.alerta} />El costo supera la venta por {fmt.format(-u)}</div>}
      </div>
    );
  }

  /* Barra apilada costo + utilidad (largo = venta). Con pérdida: costo completo y una marca donde queda la venta. */
  function barra(nombre, o, max) {
    const pc = max > 0 ? (o.costo / max) * 100 : 0;
    const pu = max > 0 ? (Math.max(0, o.utilidad) / max) * 100 : 0;
    const pv = max > 0 ? (o.venta / max) * 100 : 0;
    const filas = [['Venta', fmt2.format(o.venta)], ['Costo', fmt2.format(o.costo), 'costo'], ['Utilidad', fmt2.format(o.utilidad), 'util'], ['Margen', pctTxt(o.margenPct)]];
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
              <div className="vfEspNom" title={x.nombre}>{x.nombre}</div>
              {barra(x.nombre, x, max)}
              <div className="vfEspVal"><b>{fmt.format(x.venta)}</b><Pill p={x.margenPct} bajo={d.alertas.margenBajoPct} solo /></div>
            </div>
          ))}
        </div>
      </>
    );
  }

  /* ── Gráfica 3: materiales/equipos vs mano de obra ── */
  function tipos() {
    const t = [['Materiales/equipos', d.tipos.material], ['Mano de obra', d.tipos.manoObra]];
    const max = Math.max(...t.map(([, o]) => Math.max(o.venta, o.costo)), 1);
    return (
      <div className="vfTipos">
        {t.map(([n, o]) => (
          <div className="vfTipo" key={n}>
            <div className="vfTipoCab"><b>{n}</b><span>{o.partidas} {o.partidas === 1 ? 'partida' : 'partidas'}</span></div>
            {barra(n, o, max)}
            <div className="vfTipoNum">
              <div><span><i className="vfSw costo" />Costo</span><b>{fmt.format(o.costo)}</b></div>
              <div><span>Venta</span><b>{fmt.format(o.venta)}</b></div>
              <div><span><i className="vfSw util" />Utilidad</span><b className={o.utilidad < 0 ? 'mal' : ''}>{fmt.format(o.utilidad)}</b></div>
              <div><span>Margen</span><Pill p={o.margenPct} bajo={d.alertas.margenBajoPct} solo /></div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  function tabla() {
    const lista = [...d.especialidades].sort((a, b) => b.venta - a.venta);
    const tot = { costo: d.costo, venta: d.venta.subtotal, utilidad: d.utilidad, margenPct: d.margenPct };
    return (
      <div className="vfTablaW">
        <table className="vfTabla">
          <thead><tr><th>Especialidad</th><th className="n">Partidas</th><th className="n">Costo</th><th className="n">Venta</th><th className="n">Utilidad</th><th className="n">Margen</th><th className="n">% de la venta</th></tr></thead>
          <tbody>
            {lista.map((x) => (
              <tr key={x.nombre}>
                <td>{x.nombre}{x.sinCosto > 0 && <span className="vfMini aviso"><Ico d={IC.alerta} />{x.sinCosto} sin costo</span>}</td>
                <td className="n">{x.partidas}</td>
                <td className="n">{fmt2.format(x.costo)}</td>
                <td className="n">{fmt2.format(x.venta)}</td>
                <td className={`n ${x.utilidad < 0 ? 'mal' : ''}`}>{fmt2.format(x.utilidad)}</td>
                <td className="n"><Pill p={x.margenPct} bajo={d.alertas.margenBajoPct} solo /></td>
                <td className="n">{pctTxt(tot.venta > 0 ? Math.round(x.venta / tot.venta * 1000) / 10 : null)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td>Total</td><td className="n">{d.alertas.partidas}</td><td className="n">{fmt2.format(tot.costo)}</td><td className="n">{fmt2.format(tot.venta)}</td>
            <td className={`n ${tot.utilidad < 0 ? 'mal' : ''}`}>{fmt2.format(tot.utilidad)}</td><td className="n"><Pill p={tot.margenPct} bajo={d.alertas.margenBajoPct} solo /></td><td className="n">100%</td></tr></tfoot>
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
                <span className="vfAlNum">{p.cantidad} × {fmt2.format(p.precio)}<b>{fmt2.format(p.venta)}</b></span></li>
            ))}</ul>
          </div>
        )}
        {a.margenBajo.length > 0 && (
          <div className="vfAlGrupo">
            <div className="vfAlT aviso"><Ico d={IC.alerta} />Margen bajo o pérdida ({a.margenBajo.length})<small>menos de {a.margenBajoPct}%</small></div>
            <ul>{a.margenBajo.map((p, i) => (
              <li key={i}><span className="vfAlDesc"><b>{p.descripcion || '(sin descripción)'}</b><small>{p.bloque}{p.modelo ? ` · ${p.modelo}` : ''} · costo {fmt2.format(p.costo)} · precio {fmt2.format(p.precio)}</small></span>
                <span className="vfAlNum"><Pill p={p.margenPct} bajo={a.margenBajoPct} solo /><b className={p.utilidad < 0 ? 'mal' : ''}>{fmt2.format(p.utilidad)}</b></span></li>
            ))}</ul>
          </div>
        )}
      </div>
    );
  }
}
