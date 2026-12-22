/* Cobranza — copia en React de public/cobranza.html tal como está en producción, con todos sus
   parches: lista a pantalla completa con filtro de moneda (cobranza-pantalla-v1), detalle con
   cifras y pestañas (cobranza-pestanas-v1), reportes de la cuenta con cotización anidada,
   registro de pago con finiquito y factura (cobranza-factura-v1), factura que cubre varias
   cuentas y pago repartido (cobranza-factura-multi-v1), cuenta de proyecto sin factura,
   vista previa y descarga del estado de cuenta, y apertura directa con ?cuenta=COB-NNN.
   Diferencia a propósito: no usa alert/confirm/prompt del navegador. Los avisos salen en un
   recuadro de la misma pantalla y las preguntas en una ventana dentro de ella. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from '../api';
import logoEC from '../assets/cobranza-logo.png';
import './Cobranza.css';
import { BotonMenu } from '../shell';
import { Th, useOrden } from '../orden';   /* orden-columnas-v1 */
import { ajustaHistorial, capaGuardada, puedeSalir, useCapa, useSinGuardar } from '../navegacion';   /* ux-navegacion-v1 */
import { ModalBorrar } from '../seguridad';   /* eliminar-seguro-v1 */
import BadgeHistorico from './BadgeHistorico';   /* proyecto-excluir-tablero-v1 */

/* ── Formato (mismas reglas que cobranza.html) ── */
const n2 = (n) => Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function money(n, mon) { n = Number(n) || 0; let s = '$' + n2(Math.abs(n)); if (n < 0) s = '−' + s; return mon === 'USD' ? s + ' USD' : s; }
function fmtMon(n, mon) { const v = Number(n) || 0; return (v < 0 ? '−' : '') + (mon === 'USD' ? 'US$' : '$') + Math.abs(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fechaCorta(f) { if (!f) return ''; const p = String(f).slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : f; }
function hoyLocal() { const d = new Date(), m = d.getMonth() + 1, dd = d.getDate(); return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd; }
const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function fechaLarga() {
  const d = new Date(), D = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  return D[d.getDay()] + ', ' + MESES_ES[d.getMonth()] + ' ' + (d.getDate() < 10 ? '0' : '') + d.getDate() + ', ' + d.getFullYear();
}
const sinAcentos = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const msg = (e) => (e && e.message ? e.message : String(e || 'Error'));
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pct = (c) => (c.total > 0 ? Math.max(0, Math.min(100, Math.round(c.pagado * 100 / c.total))) : 0);
/* Lo que se escribe entra en MAYÚSCULAS, como en producción (gas-shim mayusculas-todo). */
function up(e) {
  const t = e.target, v = t.value, u = v.toUpperCase();
  if (u !== v) { const s = t.selectionStart, en = t.selectionEnd; t.value = u; try { t.setSelectionRange(s, en); } catch { /* sin selección */ } }
  return u;
}
function leeB64(file) {
  return new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.readAsDataURL(file); });
}
function pillEtapa(e) {
  const m = { 'Sin pagos': 'mal', 'Con anticipo': 'naranja', 'Abonando': 'info', 'Liquidada': 'ok' };
  return <span className={'pill ' + (m[e] || 'gris')}>{e}</span>;
}
const FILTROS = [
  ['cobrar', 'Por cobrar', (c) => c.saldo > 0.005],
  ['Sin pagos', 'Sin pagos', (c) => c.etapa === 'Sin pagos'],
  ['Con anticipo', 'Con anticipo', (c) => c.etapa === 'Con anticipo'],
  ['Abonando', 'Abonando', (c) => c.etapa === 'Abonando'],
  ['Liquidada', 'Liquidadas', (c) => c.etapa === 'Liquidada'],
  ['todas', 'Todas', () => true],
];
const NOMBRES_TAB = { rep: 'Reportes de la cuenta', pago: 'Registrar pago', pagos: 'Pagos registrados', fact: 'Facturas', cuenta: 'Saldo y datos de la cuenta', edo: 'Vista del estado de cuenta' };
const ORDEN_TAB = ['rep', 'pago', 'pagos', 'fact', 'cuenta', 'edo'];
const PRIORIDAD_TAB = ['rep', 'pago', 'cuenta', 'fact', 'pagos', 'edo'];
const ID_CUENTA = /^[A-Z]+-\d+$/i;

/* Campo que guarda al soltarlo (evento change nativo, como onchange="..." en producción). Mientras tiene
   el foco no se pisa lo que el usuario escribe; al refrescar se pone el valor que regresó el servidor. */
function CampoCambio({ valor, onCambio, mayus, ...props }) {
  const ref = useRef(null);
  const cb = useRef(onCambio);
  useEffect(() => { cb.current = onCambio; });
  useEffect(() => { const el = ref.current; if (el && document.activeElement !== el) el.value = valor; }, [valor]);
  useEffect(() => {
    const el = ref.current; if (!el) return undefined;
    const h = () => cb.current(el.value);
    el.addEventListener('change', h);
    return () => el.removeEventListener('change', h);
  }, []);
  return <input ref={ref} defaultValue={valor} onInput={mayus ? up : undefined} {...props} />;
}

/* Materiales del reporte */
function BloqueMat({ ms }) {
  if (!ms || !ms.length) return null;
  return (
    <details className="mats"><summary>{ms.length} material{ms.length === 1 ? '' : 'es'}</summary><div>
      {ms.map((m, i) => <div className="m" key={i}><span>{m.material}</span><b>{m.cantidad}{m.unidad ? ' ' + m.unidad : ''}</b></div>)}
    </div></details>
  );
}
/* Cotización del proyecto del reporte, anidada */
function BloqueCot({ r, enPick }) {
  const p = r.proyecto; if (!p) return null;
  const aut = p.cotizaciones.filter((c) => c.estatus === 'Autorizada');
  const tot = aut.reduce((s, c) => s + c.subtotal, 0);
  let nota = null;
  if (enPick && p.cuenta) nota = <div className="nota2 ojo">Este proyecto se cobra en su propia cuenta ({p.cuenta}): su cotización no se suma aquí.</div>;
  else if (enPick) nota = <div className="nota2">{aut.length ? <>Al vincularlo se suma a la cuenta la cotización autorizada: <b>${n2(tot)}</b> sin IVA (una vez por proyecto).</> : 'Sin cotización autorizada: no sumaría nada.'}</div>;
  else if (r.cot && r.cot.suma) nota = <div className="nota2 suma">{aut.length ? <>✔ Suma a esta cuenta <b>${n2(tot)}</b> sin IVA (cotización autorizada; una sola vez aunque haya varios reportes del proyecto).</> : '⚠ Sin cotización autorizada: no suma nada a esta cuenta.'}</div>;
  else if (r.cot && !r.cot.incluidaEn && p.cuenta) nota = <div className="nota2">Este proyecto se cobra en su propia cuenta ({p.cuenta}). Aquí no se suma su cotización.</div>;
  else if (r.cot) nota = <div className="nota2">Ya incluida arriba, en {r.cot.incluidaEn}. No se suma otra vez.</div>;
  return (
    <div className="cotAnid">
      <div className="pr">Proyecto: <b>{p.nombre || p.id}</b> <span className="sub">{p.id}</span></div>
      {!p.cotizaciones.length && <div className="cot vacia">Este proyecto no tiene cotización ligada.</div>}
      {p.cotizaciones.map((c) => (
        <div className="cot" key={c.id}><b>{c.id}</b> <span className={'pill ' + (c.estatus === 'Autorizada' ? 'info' : 'gris')}>{c.estatus || '—'}</span>
          <span className="mn">Sin IVA <b>${n2(c.subtotal)}</b> · Con IVA <b>${n2(c.total)}</b></span></div>
      ))}
      {nota}
      {p.cuenta && !enPick && r.cot && r.cot.suma && <div className="nota2 ojo">⚠ Este proyecto ya tiene su propia cuenta ({p.cuenta}): revisa que no se cobre dos veces.</div>}
    </div>
  );
}

/* lo capturado en una ventana, sin sus banderas de pantalla, para saber si hubo cambios */
const capturado = (F) => JSON.stringify({ ...F, ini: 0, err: 0, guardando: 0, verLista: 0, act: 0 });
const conIni = (F) => ({ ...F, ini: capturado(F) });

const IcoEdo = () => <svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M9 15h6M9 18h4" /></svg>;
const IcoMas = () => <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>;

function pagoInicial(c) {
  return { tipo: c && c.nPagos > 0 ? 'Abono' : 'Anticipo', monto: '', fecha: hoyLocal(), tc: '', com: '', doc: '', err: '', guardando: false, rp: null };
}

/* orden-columnas-v1 */
const folioDe = (x) => (x.tipo === 'proyecto' ? (x.idProyecto || x.id) : (x.tipo === 'mensual' ? x.id : (x.ref || x.id)));
const COL_LISTA = {
  cuenta: folioDe, cliente: (x) => x.cliente, concepto: (x) => x.concepto, mon: (x) => x.moneda || 'MXN',
  total: [(x) => (x.sinMonto ? null : x.total), 'num'], pagado: [(x) => (x.sinMonto ? null : x.pagado), 'num'],
  avance: [pct, 'num'], saldo: [(x) => (x.sinMonto ? null : x.saldo), 'num'], estado: (x) => (x.sinMonto ? 'Sin monto' : x.etapa),
};

export default function Cobranza() {
  const TOKEN = getToken();
  const navigate = useNavigate();
  const location = useLocation();

  const [YO, setYO] = useState(null);
  const [capa, setCapa] = useState('Cargando…');
  const [errorCarga, setErrorCarga] = useState('');
  const [expirada, setExpirada] = useState(false);
  const [sinAcceso, setSinAcceso] = useState(false);
  const [toast, setToast] = useState(null);
  const tReloj = useRef(null);
  const avisa = useCallback((contenido, mal) => {
    setToast({ contenido, mal: !!mal }); clearTimeout(tReloj.current);
    tReloj.current = setTimeout(() => setToast(null), 8000);
  }, []);
  const alerta = useCallback((e) => avisa(msg(e), true), [avisa]);
  /* Pregunta dentro de la pantalla (reemplaza confirm y prompt) */
  const [pregunta, setPregunta] = useState(null);
  const preguntar = useCallback((opc) => new Promise((res) => setPregunta({ ...opc, valor: '', res })), []);
  function responde(v) { const p = pregunta; setPregunta(null); if (p) p.res(v); }

  /* ── lista ── */
  const [LISTA, setLISTA] = useState([]);
  const [KPIS, setKPIS] = useState({});
  const [CLIENTES, setCLIENTES] = useState([]);
  const [PUEDE_ELIMINAR, setPuedeEliminar] = useState(false);
  const [listo, setListo] = useState(false);
  const [FILTRO, setFILTRO] = useState('cobrar');
  const [CB_MON, setCB_MON] = useState('');
  const [q, setQ] = useState('');
  const ord = useOrden();

  /* ── cuenta elegida ── */
  const [ELEGIDO, setELEGIDO] = useState('');
  const elegidoRef = useRef('');
  const [DET, setDET] = useState(null);
  const [TAB, setTAB] = useState('');
  const [FACT, setFACT] = useState({ id: '', data: null });
  const [P, setP] = useState(pagoInicial(null));
  const [ANEXAR, setANEXAR] = useState(true);
  const [descargando, setDescargando] = useState(false);
  const AUTOPICK = useRef('');

  /* ── ventanas ── */
  const [FORMA, setFORMA] = useState(null);
  const [PICK, setPICK] = useState(null);
  const [SUB, setSUB] = useState(null);
  const subRef = useRef(null);
  useEffect(() => { subRef.current = SUB; }, [SUB]);

  const c = DET ? DET.cuenta : null;

  /* ── Selección y detalle ── */
  const pideFacturas = useCallback((id) => {
    api('cobranzaFacturas', TOKEN, id)
      .then((r) => { if (elegidoRef.current === id) setFACT({ id, data: r }); })
      .catch(() => { /* como en producción: sin tarjeta de facturas */ });
  }, [TOKEN]);
  const ponDetalle = useCallback((id, d) => {
    if (elegidoRef.current !== id) return;
    setDET(d);
    setP(pagoInicial(d.cuenta));
    pideFacturas(id);
  }, [pideFacturas]);

  /* Selector de reportes: se eligen varios con casilla y se vinculan juntos;
     solo salen los del cliente de la cuenta que no estén cobrados ni en otro estado de cuenta. */
  const cargaPick = useCallback((p) => {
    p = { ...p, cargando: true }; setPICK(p);
    api('cobranzaReportesDisponibles', TOKEN, p.cuenta, p.otros)
      .then((r) => { setPICK((x) => (x && x.cuenta === p.cuenta && x.otros === p.otros ? { ...x, datos: r || [], cargando: false } : x)); })
      .catch((e) => { alerta(e); setPICK(null); });
  }, [TOKEN, alerta]);
  const abrePick = useCallback((cuenta) => {
    cargaPick({ cuenta: cuenta.id, cliente: cuenta.cliente, datos: [], sel: {}, otros: false, todos: false, q: '', vinculando: false });
    setTimeout(() => { const i = document.getElementById('pickQ'); if (i) { i.focus(); i.select(); } }, 50);
  }, [cargaPick]);

  const elige = useCallback((id) => {
    if (id !== elegidoRef.current) setTAB('');
    elegidoRef.current = id;
    setELEGIDO(id); setDET(null); setFACT({ id: '', data: null });
    if (!id) return;
    api('cobranzaDetalle', TOKEN, id)
      .then((r) => {
        if (elegidoRef.current !== id) return;
        ponDetalle(id, r);
        if (AUTOPICK.current === id) { AUTOPICK.current = ''; if (r.cuenta.tipo === 'mensual') abrePick(r.cuenta); }
      })
      .catch(alerta);
  }, [TOKEN, ponDetalle, abrePick, alerta]);

  const recarga = useCallback((idElegir) => {
    return api('cobranzaListar', TOKEN)
      .then((r) => {
        setLISTA(r.cuentas || []); setKPIS(r.kpis || {}); setCLIENTES(r.clientes || []); setPuedeEliminar(!!r.puedeEliminar);
        setListo(true); setCapa(''); setErrorCarga('');
        if (idElegir) elige(idElegir);
        else { elegidoRef.current = ''; setELEGIDO(''); setDET(null); setFACT({ id: '', data: null }); }
      })
      .catch((e) => { setCapa(''); setErrorCarga(msg(e)); });
  }, [TOKEN, elige]);

  /* Refresca lista + detalle SIN vaciar la pantalla (conserva la pestaña y el campo en el que estabas). */
  const refresca = useCallback(() => {
    api('cobranzaListar', TOKEN).then((r) => {
      setLISTA(r.cuentas || []); setKPIS(r.kpis || {});
      const id = elegidoRef.current; if (!id) return;
      api('cobranzaDetalle', TOKEN, id).then((d) => ponDetalle(id, d)).catch(alerta);
    }).catch(alerta);
  }, [TOKEN, ponDetalle, alerta]);

  /* ── Arranque: sesión, acceso y ?cuenta= ── */
  const cuentaUrl = useRef('');
  useEffect(() => {
    let vivo = true;
    if (!TOKEN) { setCapa(''); setExpirada(true); return undefined; }
    (async () => {
      try {
        const s = await api('getSesion', TOKEN);
        if (!vivo) return;
        if (!s || s.error || !s.usuario) { setCapa(''); setExpirada(true); return; }
        setYO(s.usuario);
        if (!(s.usuario.accesos && s.usuario.accesos.cobranza)) { setCapa(''); setSinAcceso(true); return; }
        const pedida = cuentaUrl.current; cuentaUrl.current = '';
        const pest = pedida ? capaGuardada('ctatab') : '';
        recarga(pedida).then(() => { if (pest) setTAB(pest); if (!pedida) ajustaHistorial(); });
      } catch { if (vivo) { setCapa(''); setExpirada(true); } }
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* proyecto-sin-factura-v1: /app/cobranza?cuenta=COB-NNN abre esa cuenta directo (la dirección se queda: es la de la capa 'cta') */
  useEffect(() => {
    const qcta = new URLSearchParams(location.search).get('cuenta');
    if (!qcta) return;
    if (!ID_CUENTA.test(qcta)) return;
    const id = qcta.toUpperCase();
    if (id === elegidoRef.current) return;
    if (listo) { elige(id); window.scrollTo(0, 0); } else cuentaUrl.current = id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  /* Escape cierra la pregunta, el selector o el formulario */
  useEffect(() => {
    const k = (e) => {
      if (e.key !== 'Escape') return;
      if (pregunta) responde(null);
      else if (PICK) setPICK(null);
      else if (FORMA) cierraForma();
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  });

  function volverLista() {
    elegidoRef.current = ''; setELEGIDO(''); setDET(null); setFACT({ id: '', data: null });
    window.scrollTo(0, 0);
  }
  function pon(t) { setTAB(t); window.scrollTo(0, 0); }

  /* ── ux-navegacion-v1: cuenta, pestaña y ventanas en el historial; aviso de cambios sin guardar ── */
  const [borra, setBorra] = useState(null);   /* eliminar-seguro-v1: { que: 'cuenta'|'pago'|'factura', id } */
  useCapa('cta', ELEGIDO, { nivel: 1, url: ELEGIDO ? '?cuenta=' + encodeURIComponent(ELEGIDO) : '', cerrar: volverLista, reabrir: (id) => { if (id !== elegidoRef.current) elige(id); } });
  useCapa('ctatab', ELEGIDO && TAB, { nivel: 2, cerrar: () => setTAB(''), reabrir: setTAB });
  useCapa('ctaforma', FORMA ? FORMA.modo : '', { nivel: 3, cerrar: () => setFORMA(null) });
  useCapa('ctapick', !!PICK, { nivel: 3, cerrar: () => setPICK(null) });
  useCapa('ctasub', !!SUB, { nivel: 3, cerrar: () => setSUB(null) });
  useCapa('ctapreg', !!pregunta, { nivel: 4, cerrar: () => responde(null) });
  useSinGuardar(!!FORMA && capturado(FORMA) !== FORMA.ini, { capa: 'ctaforma', nota: 'Lo que capturaste en esta ventana no se ha guardado.' });
  useSinGuardar(!!SUB && !!(SUB.xml || SUB.pdf), { capa: 'ctasub', nota: 'Elegiste una factura que todavía no se guarda.' });
  useSinGuardar(!!(ELEGIDO && c) && !!(P.monto || P.com), { capa: 'cta', nota: 'Empezaste a capturar un pago que todavía no se registra.' });
  const cierraForma = async () => { if (await puedeSalir('ctaforma')) setFORMA(null); };
  const cierraSub = async () => { if (await puedeSalir('ctasub')) setSUB(null); };
  const vuelveLista = async () => { if (await puedeSalir()) volverLista(); };
  const actualiza = async () => { if (await puedeSalir()) recarga(ELEGIDO); };
  async function confirmaBorra(motivo) {
    const { que, id } = borra;
    if (que === 'cuenta') { await api('cobranzaEliminarCuenta', TOKEN, id); setBorra(null); recarga(''); }
    else if (que === 'pago') { await api('cobranzaAnularPago', TOKEN, id, motivo); setBorra(null); recarga(elegidoRef.current); }
    else { await api('cobranzaQuitarFactura', TOKEN, id, motivo); setBorra(null); pideFacturas(elegidoRef.current); }
  }
  function ventanaBorra() {
    const { que, id } = borra, cierra = () => setBorra(null);
    if (que === 'cuenta') {
      return (
        <ModalBorrar titulo={'¿Eliminar la cuenta ' + id + '?'} boton="Eliminar cuenta" onConfirmar={confirmaBorra} onCerrar={cierra}>
          {c && <b>{c.cliente}</b>}{c && c.concepto ? ' · ' + c.concepto : ''}
          {c && c.nPagos ? <div className="ojo">Tiene {c.nPagos} pago(s) registrado(s) que también se borrarán.</div> : null}
          {c && c.nRep ? <div>Sus {c.nRep} reporte(s) quedan libres para cobrarse en otra cuenta.</div> : null}
          <div>Esta acción no se puede deshacer.</div>
        </ModalBorrar>
      );
    }
    if (que === 'pago') {
      const G = fData && fData.grupos && fData.grupos[id];
      return (
        <ModalBorrar titulo="¿Anular este pago?" boton="Anular pago" motivo={{ etiqueta: '¿Por qué se anula? (queda registrado)' }} onConfirmar={confirmaBorra} onCerrar={cierra}>
          {G && G.n > 1
            ? <div className="ojo">Este pago se repartió entre {G.n} cuentas ({G.cuentas.join(', ')}). Al anularlo se anulan los pagos de todas esas cuentas.</div>
            : 'El saldo de la cuenta vuelve a subir.'}
        </ModalBorrar>
      );
    }
    return (
      <ModalBorrar titulo="¿Quitar esta factura?" boton="Quitar factura" motivo={{ etiqueta: '¿Por qué se quita? (queda registrado)' }} onConfirmar={confirmaBorra} onCerrar={cierra}>
        Los pagos ligados a ella quedan sin factura.
      </ModalBorrar>
    );
  }

  /* ── Lista ── */
  const pasaFiltro = (x) => {
    if (CB_MON && (x.moneda || 'MXN') !== CB_MON) return false;
    const f = FILTROS.find((d) => d[0] === FILTRO);
    return f ? f[2](x) : true;
  };
  const visibles = () => {
    const qq = q.trim().toLowerCase();
    return ord.aplica(LISTA, COL_LISTA).filter((x) => pasaFiltro(x) && (!qq || (x.cliente + ' ' + x.concepto + ' ' + x.id + ' ' + x.idProyecto + ' ' + x.ref).toLowerCase().indexOf(qq) >= 0));
  };

  function vistaLista() {
    const k = KPIS || {};
    const cifras = [
      ['Por cobrar', '$' + n2(k.porCobrarMXN || 0), '', (k.conSaldo || 0) + ' cuenta(s) con saldo' + ((k.porCobrarUSD || 0) > 0 ? ' · más US$' + n2(k.porCobrarUSD) : '')],
      ['Anticipos recibidos', '$' + n2(k.anticiposMXN || 0), '', 'en todas las cuentas'],
      ['Abonos del mes', '$' + n2(k.abonosMesMXN || 0), 'bien', 'pesos (USD al tipo de cambio de cada pago)'],
      ['Cuentas', String(LISTA.length), '', LISTA.filter((x) => x.etapa === 'Liquidada').length + ' liquidada(s)'],
    ];
    const v = visibles();
    return (
      <>
        <div className="cifras">
          {cifras.map((x) => <div className="cifra" key={x[0]}><div className="k">{x[0]}</div><div className={'v ' + x[2]}>{x[1]}</div><div className="p">{x[3]}</div></div>)}
        </div>
        <div className="tarjeta gLista">
          <div className="buscador">
            <span className="lupa">⌕</span>
            <input id="q" type="text" autoComplete="off" placeholder="Buscar cliente, proyecto o servicio…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="filtros">
            {FILTROS.map((d) => (
              <button key={d[0]} type="button" className="filtro" aria-pressed={FILTRO === d[0]} onClick={() => setFILTRO(d[0])}>
                {d[1]}<span className="n">{LISTA.filter(d[2]).length}</span></button>
            ))}
            <span className="cbSep" />
            {['MXN', 'USD'].map((m) => (
              <button key={m} type="button" className={'filtro cbMon ' + m.toLowerCase() + (CB_MON === m ? ' on' : '')} aria-pressed={CB_MON === m}
                onClick={() => setCB_MON(CB_MON === m ? '' : m)}>{m}<span className="n">{LISTA.filter((x) => (x.moneda || 'MXN') === m).length}</span></button>
            ))}
          </div>
          <div className="listaCat">
            {!v.length ? (
              <div className="vacio"><b>{LISTA.length ? 'Sin resultados' : 'Todavía no hay cuentas'}</b>
                {LISTA.length ? 'Cambia el filtro o la búsqueda.' : 'Aparecen solas cuando un proyecto pasa a Cerrado, o agrega un servicio (único o mensual) con “Nuevo servicio”.'}</div>
            ) : (
              <table className="cbTabla"><thead><tr><Th o={ord} k="cuenta">Cuenta</Th><Th o={ord} k="cliente">Cliente</Th><Th o={ord} k="concepto" className="ocM">Concepto</Th><Th o={ord} k="mon" className="ocM">Mon.</Th>
                <Th o={ord} k="total" className="n ocM">Total</Th><Th o={ord} k="pagado" className="n ocM">Pagado</Th><Th o={ord} k="avance" className="ocM">Avance</Th><Th o={ord} k="saldo" className="n">Saldo</Th><Th o={ord} k="estado">Estado</Th></tr></thead>
                <tbody>
                  {v.map((x) => {
                    const usd = x.moneda === 'USD';
                    const esPol = /^POL/i.test(String(x.id || '')) || /poliza/i.test(String(x.tipo || '')) || !!x.idPoliza;
                    const cls = x.tipo === 'proyecto' ? 'pry' : (esPol ? 'pol' : 'cob');
                    const fol = folioDe(x);
                    return (
                      <tr className="f" key={x.id} onClick={() => { elige(x.id); window.scrollTo(0, 0); }}>
                        <td className={'fol ' + cls}>{fol}{x.tipo === 'proyecto' && x.idProyecto && x.id !== x.idProyecto ? <small>{x.id}</small> : null}</td>
                        <td>{x.cliente || ''}{x.historico ? <BadgeHistorico /> : null}</td>
                        <td className="con ocM" title={x.concepto || ''}>{x.concepto || ''}</td>
                        <td className="ocM"><span className={'cbMonL ' + (usd ? 'usd' : 'mxn')}>{usd ? 'USD' : 'MXN'}</span></td>
                        <td className="n ocM">{x.sinMonto ? '—' : fmtMon(x.total, x.moneda)}</td>
                        <td className="n ocM">{x.sinMonto ? '—' : fmtMon(x.pagado, x.moneda)}</td>
                        <td className="ocM"><div className="bar"><i style={{ width: pct(x) + '%' }} /></div></td>
                        <td className="n sal" style={!x.sinMonto && x.saldo <= 0.005 ? { color: 'var(--verde)' } : undefined}>{x.sinMonto ? '—' : fmtMon(x.saldo, x.moneda)}</td>
                        <td>{x.sinMonto ? <span className="pill ojo">Sin monto</span> : pillEtapa(x.etapa)}</td>
                      </tr>
                    );
                  })}
                </tbody></table>
            )}
          </div>
        </div>
      </>
    );
  }

  /* ── Registrar pago (factura, USD por tipo de cambio, finiquito y reparto) ── */
  const fData = FACT.data && c && FACT.id === c.id ? FACT.data : null;
  const docElegido = fData && P.doc ? fData.docs.find((x) => String(x.id) === String(P.doc)) || null : null;
  const rpDisponible = !!(c && fData && c.moneda !== 'USD' && docElegido && docElegido.cubre && docElegido.cubre.length >= 2);
  const rpFilas = rpDisponible ? docElegido.cubre.map((x) => ({ id: x.id, txt: x.cotizacion || x.concepto || '', saldo: Math.max(0, r2(x.saldo)) })) : [];
  const rpOn = !!(rpDisponible && P.rp && P.rp.doc === docElegido.id && P.rp.on);

  /* proporcional al saldo; nunca más que el saldo de cada cuenta */
  function reparte(totTxt, tipo, filas) {
    let tot = r2(parseFloat(totTxt) || 0), montoTxt = totTxt;
    if (tipo === 'Finiquito') { tot = 0; filas.forEach((f) => { tot = r2(tot + f.saldo); }); montoTxt = tot.toFixed(2); }
    let sumaS = 0; filas.forEach((f) => { sumaS += f.saldo; });
    let resta = tot;
    const m = filas.map(() => 0);
    if (sumaS > 0) filas.forEach((f, i) => { const p = Math.min(f.saldo, resta, r2(tot * f.saldo / sumaS)); m[i] = r2(p); resta = r2(resta - m[i]); });
    filas.forEach((f, i) => { if (resta > 0.004) { const x = Math.min(resta, r2(f.saldo - m[i])); if (x > 0) { m[i] = r2(m[i] + x); resta = r2(resta - x); } } });
    return { montoTxt, montos: m.map((x) => x.toFixed(2)) };
  }
  function cambiaTipo(tipo) {
    if (!c) return;
    let monto = P.monto;
    if (tipo === 'Finiquito' && c.moneda !== 'USD') monto = Number(c.saldo).toFixed(2);
    let rp = P.rp;
    if (rpOn) { const x = reparte(monto, tipo, rpFilas); monto = x.montoTxt; rp = { ...rp, montos: x.montos }; }
    setP({ ...P, tipo, monto, rp });
  }
  function cambiaMonto(v) {
    let rp = P.rp;
    if (rpOn && P.tipo !== 'Finiquito') rp = { ...rp, montos: reparte(v, P.tipo, rpFilas).montos };
    setP({ ...P, monto: v, rp });
  }
  function eligeDoc(v) {
    let monto = P.monto;
    const d = fData && v ? fData.docs.find((x) => String(x.id) === String(v)) : null;
    if (d) { let m = d.falta; if (c.moneda !== 'USD' && m > c.saldo) m = c.saldo; monto = Number(m).toFixed(2); }
    setP({ ...P, doc: v, monto, rp: d ? { doc: d.id, on: false, montos: (d.cubre || []).map(() => '0.00') } : null });
  }
  function rpToggle(on) {
    let rp = { ...P.rp, on }, monto = P.monto;
    if (on) { const x = reparte(P.monto, P.tipo, rpFilas); monto = x.montoTxt; rp.montos = x.montos; }
    setP({ ...P, monto, rp });
  }
  async function guardaPago() {
    if (!c) return undefined;
    setP((x) => ({ ...x, err: '' }));
    if (rpOn) {
      const tot = r2(parseFloat(P.monto) || 0);
      const s = r2(P.rp.montos.reduce((a, x) => a + (parseFloat(x) || 0), 0));
      if (!(tot > 0)) return setP((x) => ({ ...x, err: 'Captura el monto recibido.' }));
      if (Math.abs(s - tot) >= 0.005) return setP((x) => ({ ...x, err: 'Lo repartido ($' + n2(s) + ') debe ser igual al monto recibido ($' + n2(tot) + ').' }));
      const reparto = []; rpFilas.forEach((f, i) => { const m = r2(parseFloat(P.rp.montos[i]) || 0); if (m > 0) reparto.push({ id: f.id, monto: m }); });
      setP((x) => ({ ...x, guardando: true }));
      try {
        await api('cobranzaRegistrarPagoRepartido', TOKEN, { idDocumento: P.doc, tipo: P.tipo, fecha: P.fecha, comentario: P.com, reparto });
        recarga(c.id);
      } catch (e) { setP((x) => ({ ...x, guardando: false, err: msg(e) })); }
      return undefined;
    }
    const d = { tipo: P.tipo, fecha: P.fecha, comentario: P.com, tc: c.moneda === 'USD' ? P.tc : 0, idDocumento: fData ? P.doc : '' };
    if (c.moneda === 'USD') d.montoMxn = P.monto; else d.monto = P.monto;
    setP((x) => ({ ...x, guardando: true }));
    try { await api('cobranzaRegistrarPago', TOKEN, c.id, d); recarga(c.id); }
    catch (e) { setP((x) => ({ ...x, guardando: false, err: msg(e) })); }
    return undefined;
  }
  const anulaPago = (id) => setBorra({ que: 'pago', id });

  /* ── Reportes de la cuenta ── */
  const accion = (fn, ...args) => api(fn, TOKEN, ...args).then(refresca).catch((e) => { alerta(e); refresca(); });
  function filaRep(r) {
    return (
      <div className="repFila" key={r.folio}><div className="d">
        <div className="l1"><b>{r.folio}</b> · {fechaCorta(r.fecha)} <span className={'pill pillT ' + (r.cobrable ? 'info' : 'naranja')}>{r.tipo || '—'}</span></div>
        <span className="sub">{r.tecnico}{r.descripcion ? ' · ' + r.descripcion : ''}</span>
        <BloqueMat ms={r.materiales} />
        <div className="mt dc"><label>Descripción en el estado de cuenta</label>
          <CampoCambio type="text" maxLength={56} className="dcIn" mayus valor={r.descCorta || ''} onCambio={(v) => accion('cobranzaDescCorta', elegidoRef.current, r.folio, v)} /></div>
        <div className="mt">{r.cobrable
          ? <><label>Monto sin IVA</label><CampoCambio type="number" inputMode="decimal" step="0.01" min="0" placeholder="0.00" valor={r.monto > 0 ? String(r.monto) : ''} onCambio={(v) => accion('cobranzaMontoReporte', elegidoRef.current, r.folio, v)} /></>
          : (r.proyecto ? <BloqueCot r={r} /> : <label>Reporte de proyecto · sin costo (ya hay cotización)</label>)}</div>
      </div>
      <button className="x2" type="button" title="Desvincular reporte" aria-label="Desvincular reporte" onClick={() => accion('cobranzaDesvincularReporte', elegidoRef.current, r.folio)}>✕</button></div>
    );
  }
  function panelRep() {
    const ots = DET.ots || [], sueltos = DET.sueltos || [];
    return (
      <div className="tarjeta secRep cbPan">
        <div className="secTit"><span className="paso">1</span><b>Reportes de la cuenta</b>
          <button className="btnMini" type="button" onClick={() => abrePick(c)}>+ Vincular reportes</button></div>
        {!ots.length && !sueltos.length && <div className="nota" style={{ padding: '4px 18px 16px' }}>Trae los reportes de {c.cliente} que aún no se han cobrado ni están en otro estado de cuenta.</div>}
        {c.sinMontoRep > 0 && c.nRep > 0 && <div className="avisoOjo">{c.sinMontoRep} reporte(s) de servicio sin monto: captúralo para que se cobre.</div>}
        {sueltos.map(filaRep)}
        {ots.map((o) => (o.reportes || []).map(filaRep))}
        <div className="sumaRep"><span>Subtotal sin IVA</span><span>{money(c.montoBase, c.moneda)}</span></div>
      </div>
    );
  }

  const filtradosPick = (p) => {
    const qq = sinAcentos(p.q.trim());
    return p.datos.filter((x) => !qq || sinAcentos(x.cliente).indexOf(qq) >= 0 || sinAcentos(x.folio || x.id).indexOf(qq) >= 0 || sinAcentos(x.descripcion).indexOf(qq) >= 0);
  };
  async function vinculaSel() {
    const p = PICK; if (!p) return;
    const items = Object.keys(p.sel).map((f) => ({ folio: f, monto: p.sel[f].monto }));
    if (!items.length) return;
    setPICK({ ...p, vinculando: true });
    try { await api('cobranzaVincularReportes', TOKEN, p.cuenta, items, ''); setPICK(null); refresca(); }
    catch (e) { setPICK((x) => (x ? { ...x, vinculando: false } : x)); alerta(e); }
  }
  function ventanaPick() {
    const p = PICK;
    const nSel = Object.keys(p.sel).length;
    let lista;
    if (p.cargando) lista = <div className="pickVacio">Cargando…</div>;
    else {
      const todos = filtradosPick(p), tot = todos.length, m = todos.slice(0, 60);
      if (!tot) lista = <div className="pickVacio">No hay reportes pendientes de cobro para este cliente.</div>;
      else lista = <>{m.map((x) => {
        const s = p.sel[x.folio];
        return (
          <div className="pickFila" key={x.folio}>
            <input className="ck" type="checkbox" checked={!!s} aria-label={'Elegir ' + x.folio}
              onChange={(e) => { const sel = { ...p.sel }; if (e.target.checked) sel[x.folio] = { monto: (s && s.monto) || '' }; else delete sel[x.folio]; setPICK({ ...p, sel }); }} />
            <div className="d"><b>{x.folio}</b> · {fechaCorta(x.fecha)} <span className={'pill pillT ' + (x.cobrable ? 'info' : 'naranja')} style={{ marginLeft: 4 }}>{x.tipo || '—'}</span>
              <span className="sub">{x.cliente || 'Sin cliente'}{x.tecnico ? ' · ' + x.tecnico : ''}{x.descripcion ? ' · ' + x.descripcion : ''}</span>
              <BloqueMat ms={x.materiales} />{x.proyecto ? <BloqueCot r={x} enPick /> : null}</div>
            <div className="ac">{x.cobrable
              ? <input type="number" inputMode="decimal" step="0.01" min="0" placeholder="Monto" aria-label="Monto sin IVA" value={s && s.monto ? s.monto : ''}
                  onChange={(e) => setPICK({ ...p, sel: { ...p.sel, [x.folio]: { monto: e.target.value } } })} />
              : <span className="pill naranja">Sin costo</span>}</div>
          </div>
        );
      })}{tot > 60 && <div className="pickVacio">{tot - 60} más: sigue escribiendo para acotar.</div>}</>;
    }
    const marcaTodos = (on) => {
      const sel = { ...p.sel };
      filtradosPick(p).slice(0, 60).forEach((x) => { if (on) sel[x.folio] = sel[x.folio] || { monto: '' }; else delete sel[x.folio]; });
      setPICK({ ...p, todos: on, sel });
    };
    return (
      <div className="telon pick" onClick={(e) => { if (e.target === e.currentTarget) setPICK(null); }}>
        <div className="dialogo pickDialogo" role="dialog" aria-modal="true" aria-labelledby="pickTitulo">
          <h2 id="pickTitulo">Vincular reportes a {p.cuenta}</h2>
          <div className="campos">
            <div className="campo"><label htmlFor="pickQ">Filtrar por nombre de cliente</label>
              <input id="pickQ" type="text" autoComplete="off" placeholder="Escribe el nombre del cliente…" value={p.q} onChange={(e) => setPICK({ ...p, q: e.target.value })} />
              <div className="pista">Reportes de {p.cliente} que no están cobrados ni en otro estado de cuenta. Los ligados a un proyecto no llevan costo; una instalación sin proyecto sí.</div></div>
            <div className="pickBarra">
              <label><input type="checkbox" checked={p.todos} onChange={(e) => marcaTodos(e.target.checked)} /> Seleccionar todos los visibles</label>
              <label><input type="checkbox" checked={p.otros} onChange={(e) => cargaPick({ ...p, otros: e.target.checked })} /> Incluir reportes de otros clientes</label>
            </div>
            <div className="pickLista">{lista}</div>
          </div>
          <div className="pieDialogo"><button className="btn sec" type="button" onClick={() => setPICK(null)}>Cerrar</button>
            <button className="btn pri" type="button" disabled={!nSel || p.vinculando} onClick={vinculaSel}>Vincular seleccionados{nSel ? ' (' + nSel + ')' : ''}</button></div>
        </div>
      </div>
    );
  }

  /* ── Facturas de la cuenta ── */
  function abreSubir() {
    if (!c) return;
    setSUB({ cuenta: c.id, usd: c.moneda === 'USD', xml: '', xmlRs: '', pdf: '', lectura: null, err: '', info: null, sel: {}, monto: {}, guardando: false, rsErr: '' });
  }
  async function subXml(fl) {
    const s0 = { ...subRef.current, xml: '', xmlRs: '', lectura: null, err: '', info: null, sel: {}, monto: {}, rsErr: '' };
    setSUB(s0);
    if (!fl) return;
    const x = await leeB64(fl);
    setSUB((s) => (s ? { ...s, xml: x, xmlRs: x } : s));
    api('cobranzaLeerFactura', TOKEN, { xmlB64: x })
      .then((r) => setSUB((s) => (s && s.xmlRs === x ? { ...s, lectura: r, err: r.duplicada || '', xml: r.duplicada ? '' : x } : s)))
      .catch((e) => setSUB((s) => (s && s.xmlRs === x ? { ...s, xml: '', err: msg(e) } : s)));
    if (!s0.usd) {
      api('cobranzaFacturaCandidatas', TOKEN, s0.cuenta, { xmlB64: x })
        .then((r) => setSUB((s) => (s && s.xmlRs === x ? { ...s, info: r } : s)))
        .catch(() => { /* sin reparto */ });
    }
  }
  async function subPdf(fl) {
    setSUB((s) => (s ? { ...s, pdf: '' } : s));
    if (!fl) return;
    const x = await leeB64(fl);
    setSUB((s) => (s ? { ...s, pdf: x } : s));
  }
  const rsExtras = (S) => (S.info && S.info.cuentas ? S.info.cuentas.filter((x) => S.sel[x.id]) : []);
  /* propone el saldo de cada cuenta hasta cubrir el total de la factura (el resto a la cuenta actual) */
  function rsMarca(id, on) {
    const S = { ...SUB, sel: { ...SUB.sel, [id]: !!on } }, I = S.info;
    let resta = r2(I.total); const monto = {};
    const orden = [I.actual].concat(rsExtras(S));
    orden.forEach((x, i) => { const m = i === orden.length - 1 ? resta : Math.min(r2(x.saldo), resta); monto[x.id] = Math.max(0, r2(m)).toFixed(2); resta = r2(resta - Number(monto[x.id])); });
    setSUB({ ...S, monto });
  }
  async function guardaFactura() {
    const S = SUB; if (!S) return undefined;
    const I = S.info, ex = I && !I.aviso ? rsExtras(S) : [];
    if (I && ex.length) {
      if (!S.xmlRs || !S.pdf) return setSUB({ ...S, rsErr: 'Elige el XML y el PDF de la factura.' });
      const ids = [I.actual].concat(ex).map((x) => x.id);
      const s = r2(ids.reduce((a, id) => a + (parseFloat(S.monto[id]) || 0), 0));
      if (Math.abs(s - r2(I.total)) >= 0.005) return setSUB({ ...S, rsErr: 'Lo repartido ($' + n2(s) + ') debe ser igual al total de la factura ($' + n2(I.total) + ').' });
      const reparto = ids.map((id) => ({ id, monto: r2(parseFloat(S.monto[id]) || 0) }));
      if (reparto.some((x) => !(x.monto > 0))) return setSUB({ ...S, rsErr: 'Cada cuenta marcada debe llevar un monto mayor a cero.' });
      setSUB({ ...S, guardando: true, rsErr: '' });
      try { await api('cobranzaSubirFactura', TOKEN, S.cuenta, { xmlB64: S.xmlRs, pdfB64: S.pdf, reparto }); setSUB(null); recarga(S.cuenta); }
      catch (e) { setSUB((x) => (x ? { ...x, guardando: false, rsErr: msg(e) } : x)); }
      return undefined;
    }
    setSUB({ ...S, guardando: true, err: '' });
    try { await api('cobranzaSubirFactura', TOKEN, S.cuenta, { xmlB64: S.xml, pdfB64: S.pdf }); setSUB(null); pideFacturas(S.cuenta); }
    catch (e) { setSUB((x) => (x ? { ...x, guardando: false, err: msg(e) } : x)); }
    return undefined;
  }
  const quitaFactura = (id) => setBorra({ que: 'factura', id });
  function ventanaSubir() {
    const S = SUB, L = S.lectura, I = S.info, ex = rsExtras(S);
    const rsSuma = I && !I.aviso ? r2([I.actual].concat(ex).reduce((a, x) => a + (parseFloat(S.monto[x.id]) || 0), 0)) : 0;
    const rsOk = I && Math.abs(rsSuma - r2(I.total)) < 0.005;
    const campoM = (id) => <input type="number" step="0.01" min="0" value={S.monto[id] != null ? S.monto[id] : '0.00'} onChange={(e) => setSUB({ ...S, monto: { ...S.monto, [id]: e.target.value } })} />;
    return (
      <div className="fcFondo"><div className="fcPanel">
        <h3>Subir factura · {S.cuenta}</h3>
        <label className="fcL" htmlFor="fcXml">XML DE LA FACTURA</label><input type="file" id="fcXml" accept=".xml,text/xml" onChange={(e) => subXml(e.target.files[0])} />
        <label className="fcL" htmlFor="fcPdf">PDF DE LA FACTURA</label><input type="file" id="fcPdf" accept=".pdf,application/pdf" onChange={(e) => subPdf(e.target.files[0])} />
        {L && <div className="fcDatos"><b>{(L.serie ? L.serie + '-' : '') + (L.folio || '')}</b> · {fechaCorta(L.fecha)}<br />
          Subtotal {money(L.subtotal)} · IVA {money(L.iva)} · <b>Total {money(L.total)}</b> {L.moneda}<br />
          <span style={{ opacity: 0.7 }}>RFC receptor {L.rfc}<br />UUID {L.uuid}</span></div>}
        {I && (I.aviso ? <div className="fcDatos" style={{ marginTop: 10 }}>{I.aviso}</div> : I.cuentas && I.cuentas.length ? <div>
          <div className="rsCab">ESTA FACTURA CUBRE (otras cuentas abiertas del mismo cliente)</div>
          <div className="rsFila"><input type="checkbox" checked disabled /><div><b>{I.actual.id}</b> · {I.actual.cotizacion || I.actual.concepto}<small>Cuenta actual · saldo ${n2(I.actual.saldo)}</small></div>
            <div>{ex.length ? campoM(I.actual.id) : null}</div></div>
          {I.cuentas.map((x) => (
            <div className="rsFila" key={x.id}><input type="checkbox" checked={!!S.sel[x.id]} onChange={(e) => rsMarca(x.id, e.target.checked)} />
              <div><b>{x.id}</b> · {x.cotizacion || x.concepto}<small>saldo ${n2(x.saldo)}</small></div>
              <div>{S.sel[x.id] ? campoM(x.id) : null}</div></div>
          ))}
          {ex.length > 0 && <div className={'rsTot ' + (rsOk ? 'ok' : 'mal')}><span>Repartido</span><span>${n2(rsSuma)} de ${n2(I.total)}{rsOk ? ' ✓' : ''}</span></div>}
          {S.rsErr && <div className="fcErr">{S.rsErr}</div>}
        </div> : null)}
        {S.err && <div className="fcErr">{S.err}</div>}
        <div className="fcAcc"><button className="btn sec" type="button" onClick={cierraSub}>Cancelar</button>
          <button className="btn pri" type="button" disabled={!(S.xml && S.pdf) || S.guardando} onClick={guardaFactura}>Guardar factura</button></div>
      </div></div>
    );
  }

  /* ── Formularios: nuevo servicio y editar cuenta ── */
  function abreServicio() {
    setFORMA(conIni({ modo: 'nuevo', cliQ: '', cli: '', act: 0, verLista: false, con: '', mon: 'MXN', iva: '16', err: '', guardando: false }));
    setTimeout(() => { const i = document.getElementById('fCliQ'); if (i) i.focus(); }, 50);
  }
  function abreEditar() {
    if (!c) return;
    setFORMA(conIni({ modo: 'editar', id: c.id, tipo: c.tipo, hayPagos: DET.pagos.length > 0, con: c.concepto, base: String(c.montoBase), iva: String(c.ivaPct), adic: String(c.adicionales),
      mon: c.moneda, notas: c.notas, err: '', guardando: false }));
  }
  function eligeCliente(F, x) { setFORMA({ ...F, cli: x.id, cliQ: x.nombre, verLista: false }); }
  async function guardaForma() {
    const F = FORMA; if (!F) return undefined;
    if (F.modo === 'nuevo') {
      if (!F.cli) return setFORMA({ ...F, err: 'Elige un cliente de la lista.' });
      setFORMA({ ...F, guardando: true, err: '' });
      try {
        const r = await api('cobranzaNuevaCuenta', TOKEN, { idCliente: F.cli, concepto: F.con, moneda: F.mon, ivaPct: F.iva });
        setFORMA(null); AUTOPICK.current = r.id; recarga(r.id);
      } catch (e) { setFORMA((x) => (x ? { ...x, guardando: false, err: msg(e) } : x)); }
      return undefined;
    }
    setFORMA({ ...F, guardando: true, err: '' });
    try {
      await api('cobranzaGuardarCuenta', TOKEN, F.id, { concepto: F.tipo === 'proyecto' ? '' : F.con, montoBase: F.tipo === 'servicio' ? F.base : '', ivaPct: F.tipo === 'proyecto' ? '' : F.iva,
        adicionales: F.adic, moneda: F.hayPagos ? (c || {}).moneda : F.mon, notas: F.notas });
      setFORMA(null); recarga(F.id);
    } catch (e) { setFORMA((x) => (x ? { ...x, guardando: false, err: msg(e) } : x)); }
    return undefined;
  }
  function ventanaForma() {
    const F = FORMA;
    const set = (k) => (e) => setFORMA({ ...F, [k]: e.target.value });
    const setM = (k) => (e) => setFORMA({ ...F, [k]: up(e) });
    let campos;
    if (F.modo === 'nuevo') {
      const q2 = sinAcentos(F.cliQ.trim());
      const m = q2 ? CLIENTES.filter((x) => sinAcentos(x.nombre).indexOf(q2) >= 0) : null;
      const vis = m ? m.slice(0, 8) : [];
      const abiertas = F.cli ? LISTA.filter((x) => x.tipo === 'mensual' && x.idCliente === F.cli && x.etapa !== 'Liquidada') : [];
      const teclas = (e) => {
        if (!F.verLista || !vis.length) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); setFORMA({ ...F, act: (F.act + 1) % vis.length }); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setFORMA({ ...F, act: (F.act - 1 + vis.length) % vis.length }); }
        else if (e.key === 'Enter') { e.preventDefault(); eligeCliente(F, vis[F.act] || vis[0]); }
      };
      campos = (
        <>
          <div className="campo"><label htmlFor="fCliQ">Cliente</label>
            <input id="fCliQ" type="text" autoComplete="off" placeholder="Empieza a escribir el nombre del cliente…" className={F.cli ? 'elegidoOk' : undefined}
              value={F.cliQ} onKeyDown={teclas} onChange={(e) => setFORMA({ ...F, cliQ: e.target.value, cli: '', act: 0, verLista: !!e.target.value.trim() })} />
            {F.verLista && m && (
              <div className="listaSel">
                {!m.length ? <div className="sin">Ningún cliente coincide. Si es nuevo, primero dalo de alta en Clientes.</div> : <>
                  {vis.map((x, i) => {
                    const n = x.nombre, k = sinAcentos(n).indexOf(q2);
                    return (
                      <button type="button" key={x.id} className={i === F.act ? 'act' : undefined} onClick={() => eligeCliente(F, x)}>
                        <span>{k < 0 ? n : <>{n.slice(0, k)}<b>{n.slice(k, k + q2.length)}</b>{n.slice(k + q2.length)}</>}</span><small>{x.id}</small></button>
                    );
                  })}
                  {m.length > 8 && <div className="sin">{m.length - 8} coincidencia(s) más: sigue escribiendo para acotar.</div>}</>}
              </div>
            )}</div>
          {abiertas.length > 0 && (
            <div className="avisoOjo" style={{ margin: 0 }}>Este cliente ya tiene cuenta(s) abierta(s). Puedes seguir acumulando reportes en ella en vez de crear otra:
              {abiertas.map((x) => <span key={x.id}><br /><a href="#" style={{ color: 'inherit', fontWeight: 800 }} onClick={(e) => { e.preventDefault(); setFORMA(null); elige(x.id); }}>{x.id} · {x.concepto}</a></span>)}</div>
          )}
          <div className="campo"><label htmlFor="fCon">Nombre de la cuenta (opcional)</label>
            <input id="fCon" type="text" value={F.con} onChange={setM('con')} placeholder={'Ej. Servicios de ' + MESES_ES[new Date().getMonth()] + ' ' + new Date().getFullYear()} /></div>
          <div className="dosCampos"><div className="campo"><label htmlFor="fMon">Moneda</label><select id="fMon" value={F.mon} onChange={set('mon')}><option>MXN</option><option>USD</option></select></div>
            <div className="campo"><label htmlFor="fIva">IVA %</label><input id="fIva" type="number" step="0.01" min="0" max="100" value={F.iva} onChange={set('iva')} /></div></div>
          <div className="pista">Después eliges los reportes del técnico que se le cobran (uno o varios) y capturas el monto de cada uno. La cuenta se puede ir acumulando con más reportes mientras siga abierta. El sistema calcula el IVA.</div>
        </>
      );
    } else {
      const cc = c || {};
      campos = (
        <>
          {F.tipo === 'servicio' && <>
            <div className="campo"><label htmlFor="fCon">Servicio</label><input id="fCon" type="text" value={F.con} onChange={setM('con')} /></div>
            <div className="dosCampos"><div className="campo"><label htmlFor="fBase">Monto sin IVA</label><input id="fBase" type="number" step="0.01" min="0" value={F.base} onChange={set('base')} /></div>
              <div className="campo"><label htmlFor="fIva">IVA %</label><input id="fIva" type="number" step="0.01" min="0" max="100" value={F.iva} onChange={set('iva')} /></div></div></>}
          {F.tipo === 'mensual' && <>
            <div className="campo"><label htmlFor="fCon">Nombre de la cuenta</label><input id="fCon" type="text" value={F.con} onChange={setM('con')} /></div>
            <div className="campo"><label htmlFor="fIva">IVA %</label><input id="fIva" type="number" step="0.01" min="0" max="100" value={F.iva} onChange={set('iva')} /></div>
            <div className="pista">El monto sale de los reportes vinculados a la cuenta.</div></>}
          {F.tipo === 'proyecto' && <div className="pista">El presupuesto de un proyecto sale de sus cotizaciones autorizadas{cc.cotizacion ? ' (' + cc.cotizacion + ')' : ''}.</div>}
          <div className="campo"><label htmlFor="fAdic">Adicionales (sin IVA)</label><input id="fAdic" type="number" step="0.01" min="0" value={F.adic} onChange={set('adic')} /></div>
          <div className="campo"><label htmlFor="fMon">Moneda{F.hayPagos ? ' (ya hay pagos, no se puede cambiar)' : ''}</label>
            <select id="fMon" value={F.mon} disabled={F.hayPagos} onChange={set('mon')}><option>MXN</option><option>USD</option></select></div>
          <div className="campo"><label htmlFor="fNotas">Notas del proyecto (una por renglón, máx. 4)</label><textarea id="fNotas" value={F.notas} onChange={setM('notas')} /></div>
          <div className="pista">{cc.leyendaIva}</div>
        </>
      );
    }
    return (
      <div className="telon" onClick={(e) => { if (e.target === e.currentTarget) cierraForma(); }}>
        <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="tituloForma">
          <h2 id="tituloForma">{F.modo === 'nuevo' ? 'Nuevo servicio por cobrar' : 'Editar cuenta ' + F.id}</h2>
          {F.err && <div className="errorForma" style={{ marginTop: 14 }}>{F.err}</div>}
          <div className="campos">{campos}</div>
          <div className="pieDialogo">
            <button className="btn sec" type="button" onClick={cierraForma}>Cancelar</button>
            <button className="btn pri" type="button" disabled={F.guardando} onClick={guardaForma}>Guardar</button>
          </div>
        </div>
      </div>
    );
  }
  const eliminaCuenta = () => { if (c) setBorra({ que: 'cuenta', id: c.id }); };

  /* ── Estado de cuenta ── */
  async function descarga(formato) {
    if (!c) return;
    setDescargando(true);
    try {
      const r = await api('cobranzaEstadoCuenta', TOKEN, c.id, formato, formato === 'pdf' && c.tipo === 'mensual' && ANEXAR);
      if (r.faltan && r.faltan.length) avisa('No se pudieron anexar estos reportes: ' + r.faltan.join(', ') + '. El resto sí va incluido.', true);
      const a = document.createElement('a'); a.href = r.url; a.download = ''; document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { alerta(e); }
    setDescargando(false);
  }
  function serviciosHoja() {
    if (c.tipo !== 'mensual') return null;
    let rs = (DET.sueltos || []).slice();
    (DET.ots || []).forEach((o) => { rs = rs.concat(o.reportes); });
    if (!rs.length) return null;
    rs.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.folio).localeCompare(String(b.folio)));
    const g = { gridTemplateColumns: '16px 58px 62px minmax(0,1fr) 70px' };
    const FIVA = 1 + (c.ivaPct == null ? 16 : Number(c.ivaPct)) / 100;   /* elaborado-iva-v1: montos CON IVA */
    let sum = 0;
    const filas = rs.map((r, i) => {
      let mp = r.cobrable ? (r.monto || 0) : (r.cot && r.cot.suma && r.cot.monto > 0 ? r.cot.monto : null);
      if (mp != null) { mp = Math.round(mp * FIVA * 100) / 100; sum += mp; }
      return <div className="cols r" style={g} key={r.folio}><span>{i + 1}</span><span>{fechaCorta(r.fecha)}</span><span>{r.folio}</span><span>{r.descCorta || r.descripcion || r.tipo}</span>
        <span className="n">{mp != null ? '$' + n2(mp) : (r.cot ? 'INCLUIDO' : 'SIN COSTO')}</span></div>;
    });
    return <>
      <div className="band">SERVICIOS REALIZADOS</div>
      <div className="cols h" style={g}><span>#</span><span>FECHA</span><span>REPORTE</span><span>DESCRIPCIÓN</span><span className="n">MONTO C/IVA</span></div>
      {filas}
      <div className="cols t" style={g}><span style={{ gridColumn: '1/5' }}>SUBTOTAL CON IVA</span><span className="n">${n2(sum)}</span></div>
    </>;
  }
  function panelPrev() {
    if (!c) return <div className="tarjeta gPrev cbPan"><div className="sinElegir"><span className="ic">▤</span>Aquí verás el estado de cuenta, con el formato de Orange.</div></div>;
    const mon = c.moneda, usd = mon === 'USD', pagos = DET.pagos;
    const nFilas = Math.max(5, pagos.length);
    let sUsd = 0, sMxn = 0;
    const filas = [];
    for (let i = 0; i < nFilas; i++) {
      const p = pagos[i];
      if (p) { sMxn += p.montoMxn; if (usd) sUsd += p.monto; }
      filas.push(<div className="cols r" key={i}><span>{i + 1}</span><span>{p ? fechaCorta(p.fecha) : ''}</span><span className="n">{p && usd ? '$' + n2(p.monto) : ''}</span>
        <span>{p ? String(p.tipo).toUpperCase() : ''}</span><span className="n">{p ? '$' + n2(p.montoMxn) : ''}</span><span>{p ? p.comentario : ''}</span></div>);
    }
    const notas = (c.tipo === 'mensual' ? ['Reportes: ' + c.nRep + (c.montoCotPry > 0 ? ' · Cotizaciones de proyecto: $' + n2(c.montoCotPry) : '') + ' · Subtotal sin IVA: $' + n2(c.montoBase)] : [])
      .concat(String(c.notas || '').split('\n')).filter(Boolean);
    return (
      <div className="tarjeta gPrev cbPan">
        <div className="barraDesc"><div className="t">Estado de cuenta</div>
          <button className="btn sec" type="button" disabled={descargando} onClick={() => descarga('xlsx')}>⇩ Excel</button>
          <button className="btn pri" type="button" disabled={descargando} onClick={() => descarga('pdf')}>⇩ PDF</button></div>
        {c.tipo === 'mensual' && c.nRep > 0 && <label className="anexar"><input type="checkbox" checked={ANEXAR} onChange={(e) => setANEXAR(e.target.checked)} /> Anexar los {c.nRep} reporte(s) al PDF</label>}
        <div className="fondoHoja"><div className="hoja">
          <div className="tit"><img className="logoImg" alt="Orange Domotics" src={logoEC} /><div>ESTADO DE CUENTA</div></div>
          <div className="fec">Actualizado: {fechaLarga()}</div>
          <div className="fec">Elaborado por: {String((YO && YO.nombre) || '').toUpperCase()}</div>
          <div className="dat"><b>CLIENTE:</b><span>{c.cliente}</span><b>PROYECTO:</b><span>{c.concepto}</span>
            <b>COTIZACION:</b><span>{c.cotizacion || c.ref || ''}</span><b>PRESUPUESTO:</b><span>${n2(c.presupuesto)}</span>
            <b>ADICIONALES:</b><span>${n2(c.adicionalesIva)}</span><b>MONEDA:</b><span>{mon}</span></div>
          {serviciosHoja()}
          <div className="band">RESUMEN DE PAGOS</div>
          <div className="cols h"><span>#</span><span>FECHA</span><span>MONTO USD</span><span>TIPO</span><span>MONTO MXN</span><span>COMENTARIOS</span></div>
          {filas}
          <div className="cols t"><span style={{ gridColumn: '1/3' }}>TOTAL PAGADO</span><span className="n">${n2(sUsd)}</span><span /><span className="n">${n2(sMxn)}</span><span /></div>
          <div className="ley">{c.leyendaIva}</div>
          {[0, 1, 2, 3].map((j) => <div className="nl" key={j}>{notas[j] || ''}</div>)}
          <div className="band">PAGO PENDIENTE / FINIQUITO</div>
          <div className="dat"><b>MONEDA</b><span>{usd ? 'USD · DÓLARES AMERICANOS' : 'MXN · MONEDA NACIONAL'}, YA INCLUYE IVA</span>
            <b>TOTAL</b><span>${n2(c.total)}</span><b>PAGADO</b><span>${n2(c.pagado)}</span>
            <b className="saldoF">SALDO A PAGAR:</b><span className="saldoF">${n2(c.saldo)}</span></div>
        </div></div>
      </div>
    );
  }

  function panelPago(usd) {
    const abiertas = fData ? fData.docs.filter((d) => d.estado !== 'Pagada') : [];
    const mxn = parseFloat(P.monto), tc = parseFloat(P.tc);
    let txtUsd = 'Captura el monto en pesos y el tipo de cambio: aquí verás los USD que se descuentan.';
    if (mxn > 0 && tc > 0) { const u = Math.round(mxn / tc * 100) / 100; txtUsd = 'Descuenta USD ' + n2(u) + ' · saldo después: USD ' + n2(Math.max(0, Math.round((c.saldo - u) * 100) / 100)); }
    let rpBox = null, btnTxt = 'Guardar pago';
    if (rpDisponible) {
      const montos = P.rp && P.rp.doc === docElegido.id ? P.rp.montos : rpFilas.map(() => '0.00');
      const tot = r2(parseFloat(P.monto) || 0), s = r2(montos.reduce((a, x) => a + (parseFloat(x) || 0), 0));
      const ok = tot > 0 && Math.abs(s - tot) < 0.005;
      if (rpOn) { const n = montos.filter((x) => (parseFloat(x) || 0) > 0).length; btnTxt = 'Registrar pago en ' + n + ' cuenta' + (n === 1 ? '' : 's'); }
      rpBox = (
        <div className="rpBox"><label className="rpTg"><input type="checkbox" checked={rpOn} onChange={(e) => rpToggle(e.target.checked)} /> Repartir este pago entre las cuentas de la factura</label>
          {rpOn && <div>
            <div className="rpHead"><span>CUENTA</span><span>SALDO</span><span>SE APLICA</span></div>
            {rpFilas.map((f, i) => (
              <div className="rpFila" key={f.id}><div><b>{f.id}</b>{f.id === c.id && <small style={{ display: 'inline' }}> (esta cuenta)</small>}<small>{f.txt}</small></div>
                <div style={{ textAlign: 'right' }}>${n2(f.saldo)}</div>
                <input type="number" step="0.01" min="0" value={montos[i]} disabled={f.saldo <= 0.005}
                  onChange={(e) => { const m = montos.slice(); m[i] = e.target.value; setP({ ...P, rp: { ...P.rp, montos: m } }); }} /></div>
            ))}
            <div className={'rsTot ' + (ok ? 'ok' : 'mal')}><span>Repartido</span><span>${n2(s)} de ${n2(tot)}{ok ? ' ✓' : ''}</span></div>
          </div>}
        </div>
      );
    }
    return (
      <div className="tarjeta secPago cbPan">
        <div className="secTit"><span className="paso">2</span><b>Registrar pago</b><span className="secSub">Anticipo o abono</span></div>
        <div className="formaPago">
          <div className="seg2" role="radiogroup" aria-label="Tipo de pago">
            {['Anticipo', 'Abono', 'Finiquito'].map((t) => <label key={t}><input type="radio" name="tipoPago" value={t} checked={P.tipo === t} onChange={() => cambiaTipo(t)} /><span>{t}</span></label>)}
          </div>
          <div className="campo"><label htmlFor="pMonto">{usd ? 'Monto pagado (MXN)' : 'Monto (' + c.moneda + ')'}</label>
            <input id="pMonto" type="number" inputMode="decimal" step="0.01" min="0" placeholder="0.00" value={P.monto} onChange={(e) => cambiaMonto(e.target.value)} />
            {usd && <div className="fcUsd">{txtUsd}</div>}</div>
          <div className="fila2"><div className="campo"><label htmlFor="pFecha">Fecha</label><input id="pFecha" type="date" value={P.fecha} onChange={(e) => setP({ ...P, fecha: e.target.value })} /></div>
            {usd ? <div className="campo"><label htmlFor="pTc">Tipo de cambio (MXN por USD)</label><input id="pTc" type="number" inputMode="decimal" step="0.0001" min="0" placeholder="MXN por USD" value={P.tc} onChange={(e) => setP({ ...P, tc: e.target.value })} /></div>
              : <div className="campo"><label>Moneda</label><input value="MXN" disabled /></div>}</div>
          {fData && <div className="campo"><label htmlFor="pDoc">Factura que cubre <span style={{ fontWeight: 500, opacity: 0.7 }}>(opcional)</span></label>
            <select id="pDoc" value={P.doc} onChange={(e) => eligeDoc(e.target.value)}><option value="">Sin factura / efectivo</option>
              {abiertas.map((d) => <option key={d.id} value={d.id}>{d.etiqueta + ' · ' + money(d.total, d.moneda === 'USD' ? 'USD' : 'MXN') + ' · ' + d.estado}</option>)}</select></div>}
          {rpBox}
          <div className="campo"><label htmlFor="pCom">Comentarios</label><input id="pCom" type="text" maxLength={120} placeholder="Ej. transferencia, depósito…" value={P.com} onChange={(e) => setP({ ...P, com: up(e) })} /></div>
          {P.err && <div className="errorForma" style={{ margin: 0 }}>{P.err}</div>}
          <button className="btn pri" type="button" disabled={P.guardando} onClick={guardaPago}>{btnTxt}</button>
        </div>
      </div>
    );
  }

  /* ── Detalle con cifras y pestañas ── */
  const liquidada = !!(c && c.saldo <= 0.005 && c.total > 0);
  const conForma = !!(c && !c.sinMonto && !liquidada && !(c.tipo === 'proyecto' && !c.sinFactura));
  function vistaDetalle() {
    const sf = !!(c && c.tipo === 'proyecto' && c.sinFactura);
    const hay = { cuenta: 1, edo: 1 };
    if (c) {
      if (c.tipo === 'mensual') hay.rep = 1;
      if (conForma) hay.pago = 1;
      if (DET.pagos.length) hay.pagos = 1;
      if (fData) hay.fact = 1;
    }
    const tab = hay[TAB] ? TAB : PRIORIDAD_TAB.find((k) => hay[k]) || 'cuenta';
    const nPagos = (DET && DET.pagos && DET.pagos.length) || 0;
    const mon = c ? c.moneda : 'MXN', usd = mon === 'USD';

    let res = null;
    if (c) {
      res = [
        ['Total de la cuenta', c.sinMonto ? '—' : fmtMon(c.total, mon), '', (usd ? 'Dólares (USD)' : 'Pesos (MXN)') + ' · IVA incluido'],
        ['Pagado', c.sinMonto ? '—' : fmtMon(c.pagado, mon), 'bien', nPagos + (nPagos === 1 ? ' pago' : ' pagos')],
        ['Saldo', c.sinMonto ? '—' : fmtMon(c.saldo, mon), liquidada ? 'bien' : '', c.total > 0 ? Math.max(0, Math.round(c.saldo * 100 / c.total)) + '% por cobrar' : ''],
        ['Estado', c.sinMonto ? <span className="pill ojo">Sin monto</span> : pillEtapa(c.etapa), '', c.tipo === 'proyecto' ? 'Proyecto ' + (c.idProyecto || '') : (c.tipo === 'mensual' ? 'Servicio por reportes' : 'Servicio')],
      ];
    }

    /* Cabecera de la cuenta (pestaña Saldo y datos) */
    let cab;
    if (!c) cab = <div className="tarjeta cbPan"><div className="sinElegir">Cargando…</div></div>;
    else {
      let nota = null;
      if (c.sinMonto && c.tipo === 'mensual') nota = <div className="nota" style={{ padding: '14px 18px' }}>Todavía no hay monto: vincula los reportes del cliente y captura el monto de cada reporte de servicio. Ya con monto podrás registrar pagos.</div>;
      else if (c.sinMonto) nota = <div className="nota" style={{ padding: '14px 18px' }}>Esta cuenta todavía no tiene monto a cobrar: el proyecto no tiene cotizaciones autorizadas. Captura los adicionales con “Editar cuenta” o autoriza su cotización.</div>;
      else if (liquidada) nota = <div className="nota" style={{ padding: '14px 18px', color: 'var(--verde)', fontWeight: 600 }}>Cuenta liquidada. Ya puedes descargar el estado de cuenta final.</div>;
      else if (c.tipo === 'proyecto' && !c.sinFactura) nota = <div className="nota" style={{ padding: '14px 18px' }}>El pago de este proyecto lo indica <b>Administración</b> en Proyectos › Administrativo (botón “Estado de pago” de la factura). Aquí das seguimiento al saldo por cobrar.</div>;
      cab = (
        <div className="tarjeta cbPan">
          <div className="cab2">
            <button type="button" className="btn pri btnPrevEC" onClick={() => pon('edo')}>▤ Previsualizar estado de cuenta</button>
            <div className="k">{c.tipo === 'mensual' ? 'Servicio por reportes · ' + c.id : c.tipo === 'servicio' ? 'Servicio · ' + c.id : 'Proyecto ' + c.idProyecto + ' · ' + c.id}
              {sf && <> <span className="pill info sfPill" style={{ marginLeft: 6, verticalAlign: 'middle' }}>Sin factura · efectivo</span></>}
              {c.historico ? <BadgeHistorico /> : null}</div>
            <div className="n">{c.cliente}</div>
            <div style={{ fontSize: 12.5, color: 'var(--texto-2)', marginTop: 2 }}>{c.concepto}</div>
          </div>
          {nota}
        </div>
      );
    }

    let panel = null;
    if (tab === 'cuenta') {
      panel = <>{cab}{c && (
        <div className="tarjeta cbPan">
          <div style={{ padding: '16px 18px 6px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>Saldo de la cuenta</div>
            <div className="saldoFila"><span>{c.tipo === 'mensual' ? 'Servicios (' + c.nRep + ' reporte' + (c.nRep === 1 ? '' : 's') + ')' : 'Presupuesto' + (c.cotizacion ? ' (' + c.cotizacion + ')' : '')}</span><span>{money(c.presupuesto, mon)}</span></div>
            <div className="saldoFila"><span>Adicionales</span><span>{money(c.adicionalesIva, mon)}</span></div>
            <div className="saldoFila"><span><b>Total a cobrar</b></span><span><b>{money(c.total, mon)}</b></span></div>
            {DET.pagos.map((p) => <div className="saldoFila" key={p.id}><span>{p.tipo} · {fechaCorta(p.fecha)}</span><span>− {money(p.monto, mon)}</span></div>)}
            <div className="barra"><i style={{ width: pct(c) + '%' }} /></div>
            <div className="saldoTot"><span>SALDO A PAGAR</span><span>{money(c.saldo, mon)}</span></div>
          </div>
          <div className="nota" style={{ marginTop: 10 }}>{c.leyendaIva}</div>
          <div className="accionesFicha"><button className="btn sec" type="button" onClick={abreEditar}>Editar cuenta</button>
            {PUEDE_ELIMINAR && c.tipo !== 'proyecto' && <button className="btn sec" type="button" style={{ color: 'var(--rojo)' }} onClick={eliminaCuenta}>Eliminar cuenta</button>}</div>
        </div>
      )}</>;
    } else if (tab === 'rep') panel = panelRep();
    else if (tab === 'pago') panel = panelPago(usd);
    else if (tab === 'pagos') {
      panel = (
        <div className="tarjeta cbPan"><div className="subtitulo" style={{ borderTop: 'none' }}>Pagos registrados</div>
          {DET.pagos.map((p, i) => {
            const conX = c.tipo !== 'proyecto' || PUEDE_ELIMINAR;
            const fc = conX && fData && fData.pagos && fData.pagos[p.id] !== undefined ? ' · ' + (fData.pagos[p.id] ? 'Factura ' + fData.pagos[p.id] : 'Sin factura') : '';
            return (
              <div className="pagoItem" key={p.id}><div className={'n ' + (p.tipo === 'Anticipo' ? 'ant' : 'abo')}>{i + 1}</div>
                <div className="d"><b>{p.tipo}</b><span>{fechaCorta(p.fecha)}{p.comentario ? ' · ' + p.comentario : ''}
                  {p.registro ? ' · Dio de alta: ' + p.registro + (p.fechaAlta ? ' · ' + fechaCorta(p.fechaAlta) + ' ' + String(p.fechaAlta).slice(11, 16) : '') : ''}
                  {usd ? ' · T.C. ' + Number(p.tc).toFixed(4) : ''}{fc}</span></div>
                <div className="m">{money(p.monto, mon)}</div>
                {conX && <button className="x" type="button" title="Anular pago" aria-label="Anular pago" onClick={() => anulaPago(p.id)}>✕</button>}</div>
            );
          })}
        </div>
      );
    } else if (tab === 'fact') {
      const D = fData, tk = encodeURIComponent(TOKEN);
      panel = (
        <div className="tarjeta fcCard cbPan">
          <div className="fcCab"><b>Facturas</b>{!sf && <button className="btn sec" type="button" onClick={abreSubir}>+ Subir</button>}</div>
          {!D.docs.length && <div className="fcVacio">Aún no hay facturas. Si el cliente paga sin factura, registra el pago sin elegir una.</div>}
          {D.docs.map((d) => (
            <div className="fcDoc" key={d.id}><div className="l1"><b>{d.etiqueta}</b><span className={'pill ' + (d.estado === 'Pagada' ? 'ok' : d.estado === 'Parcial' ? 'info' : 'mal')}>{d.estado.toUpperCase()}</span></div>
              <div className="s">{fechaCorta(d.fecha)} · Total {money(d.total, d.moneda === 'USD' ? 'USD' : 'MXN')}{d.origen === 'proyecto' ? ' · del proyecto ' + d.idProyecto : ''}</div>
              {d.cubre && <div className="s">Cubre {d.cubre.length} cuentas:{d.cubre.map((x) => <span key={x.id}><br />{x.id} · {money(x.monto)}</span>)}</div>}
              <div className="s">Cobrado {money(d.cobrado)}{d.falta > 0.005 ? ' · Falta ' + money(d.falta) : ''}</div>
              <div className="s">
                {d.pdf && <a href={'/descargar/factura-cobranza/' + d.id + '/pdf?t=' + tk} target="_blank" rel="noopener noreferrer">PDF</a>}
                {d.pdf && d.xml ? ' · ' : ''}
                {d.xml && <a href={'/descargar/factura-cobranza/' + d.id + '/xml?t=' + tk} target="_blank" rel="noopener noreferrer">XML</a>}
                {D.puedeQuitar && d.origen === 'cuenta' && <> · <button className="fcLink" type="button" style={{ color: 'var(--rojo)' }} onClick={() => quitaFactura(d.id)}>Quitar</button></>}
              </div></div>
          ))}
          {(D.docs.length > 0 || D.resumen.sinFactura > 0) && <div className="fcResumen">Facturado {money(D.resumen.facturado)} · Cobrado {money(D.resumen.cobrado)}
            {D.resumen.sinFactura > 0 && <><br />Pagos sin factura (efectivo): {money(D.resumen.sinFactura)}</>}</div>}
        </div>
      );
    } else if (tab === 'edo') panel = panelPrev();

    return (
      <>
        {res && <div className="cbRes">{res.map((x, i) => (
          <div className="cifra" key={x[0]}><div className="k">{x[0]}</div><div className={'v ' + x[2]} style={i === 3 ? { fontSize: 15, marginTop: 6 } : undefined}>{x[1]}</div><div className="p">{x[3]}</div></div>
        ))}</div>}
        <div className="cbTabs" role="tablist">
          {ORDEN_TAB.filter((k) => hay[k]).map((k) => (
            <button key={k} type="button" role="tab" className={k === tab ? 'on' : undefined} onClick={() => pon(k === PRIORIDAD_TAB.find((x) => hay[x]) ? '' : k)}>{NOMBRES_TAB[k]}{k === 'pagos' && nPagos ? <i>{nPagos}</i> : null}</button>
          ))}
        </div>
        {panel}
      </>
    );
  }

  /* ═══════════════════ pantalla ═══════════════════ */
  const conSaldo = LISTA.filter((x) => x.saldo > 0.005).length;
  const enDetalle = !!ELEGIDO;

  return (
    <div className="cobr">
      <header className="cabecera">
        <BotonMenu />
        {enDetalle && <button className="cbVolver" type="button" title="Ver todas las cuentas" onClick={vuelveLista}><svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6" /></svg><span className="rotulo">Cobranza</span></button>}
        <div>
          <div className="titulo">{enDetalle && c ? c.id + ' · ' + (c.cliente || '') : 'Cobranza'}</div>
          <div className="bajada">{enDetalle && c ? c.concepto || '' : listo ? conSaldo + ' cuenta(s) con saldo por cobrar' : 'Cargando…'}</div>
        </div>
        <div className="acciones">
          <button className="btn sec" type="button" onClick={actualiza}>↻<span className="rotulo"> Actualizar</span></button>
          {!enDetalle && <button className="btn pri" type="button" onClick={abreServicio}>+<span className="rotulo"> Nuevo servicio</span></button>}
          {enDetalle && <button className="btn sec cbSoloDet" type="button" onClick={() => pon('edo')}><IcoEdo /><span className="rotulo">Estado de cuenta</span></button>}
          {enDetalle && conForma && <button className="btn pri cbSoloDet" type="button" onClick={() => pon('pago')}><IcoMas /><span className="rotulo">Registrar pago</span></button>}
        </div>
      </header>

      <main className="lienzo">
        {listo && (enDetalle ? vistaDetalle() : vistaLista())}
      </main>

      {FORMA && ventanaForma()}
      {PICK && ventanaPick()}
      {SUB && ventanaSubir()}
      {borra && ventanaBorra()}
      {pregunta && (
        <div className="telon preg" onClick={(e) => { if (e.target === e.currentTarget) responde(null); }}>
          <div className="dialogo" role="dialog" aria-modal="true" style={{ maxWidth: 460 }}>
            <h2>{pregunta.titulo}</h2>
            <div className="texto">{pregunta.texto}</div>
            {pregunta.campo && <div className="campos" style={{ paddingTop: 0 }}><div className="campo"><label htmlFor="pregValor">Motivo</label>
              <input id="pregValor" type="text" autoFocus maxLength={160} value={pregunta.valor} onChange={(e) => setPregunta({ ...pregunta, valor: up(e) })}
                onKeyDown={(e) => { if (e.key === 'Enter') responde(pregunta.valor); }} /></div></div>}
            <div className="pieDialogo">
              <button className="btn sec" type="button" onClick={() => responde(null)}>Cancelar</button>
              <button className="btn pri" type="button" autoFocus={!pregunta.campo} style={pregunta.peligro ? { background: 'var(--rojo-fuerte)', boxShadow: 'none' } : undefined}
                onClick={() => responde(pregunta.campo ? pregunta.valor : true)}>{pregunta.okTxt || 'Aceptar'}</button>
            </div>
          </div>
        </div>
      )}

      {(capa || errorCarga) && (
        <div className="capa"><div className="caja">
          {errorCarga ? <>
            <p style={{ fontWeight: 800, color: 'var(--texto)' }}>No se pudo cargar</p><p>{errorCarga}</p>
            <button className="btn sec" type="button" onClick={() => window.location.reload()}>Reintentar</button>
          </> : <><div className="giro" /><p>{capa}</p></>}
        </div></div>
      )}
      {sinAcceso && (
        <div className="capa"><div className="caja">
          <p style={{ fontWeight: 800, color: 'var(--texto)' }}>Sin acceso</p><p>No tienes acceso a Cobranza.</p>
          <button className="btn pri" type="button" onClick={() => navigate('/')}>Volver al tablero</button>
        </div></div>
      )}
      {expirada && (
        <div className="capa"><div className="caja">
          <p style={{ fontWeight: 800, color: 'var(--texto)' }}>Tu sesión terminó</p><p>Inicia sesión de nuevo para continuar.</p>
          <button className="btn pri" type="button" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
        </div></div>
      )}
      {toast && <div className={'cobToast' + (toast.mal ? ' mal' : '')} role="alert" onClick={() => setToast(null)}>{toast.contenido}</div>}
    </div>
  );
}
