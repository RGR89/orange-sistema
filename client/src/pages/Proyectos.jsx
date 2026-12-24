/* Proyectos — copia en React de public/proyectos.html tal como está en producción, con todos sus
   parches: lista con folios de cotización y franja de listos para cerrar, expediente (Resumen,
   Materiales, Visitas, Compras, Cotizaciones, Planos, Administrativo), pendientes por comprar, diferencia
   en barra, adicionales, cierre de proyectos, segunda factura, sin factura, factura en otra moneda
   y carpeta del proyecto en el NAS (crear, ver y mandar documentos).
   Diferencia a propósito: no usa alert/confirm/prompt del navegador. Los avisos salen en un
   recuadro de la misma pantalla y las preguntas en una ventana dentro de ella. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, getToken, setToken, urlConToken } from '../api';
import './Proyectos.css';
import { BotonMenu } from '../shell';
import { avanceDe, Th, useOrden } from '../orden';   /* orden-columnas-v1 */
import { ajustaHistorial, capaGuardada, puedeSalir, quitaFiltroUrl, useCapa, useFiltroUrl, useSinGuardar } from '../navegacion';   /* ux-navegacion-v1 */
import { ModalBorrar } from '../seguridad';   /* eliminar-seguro-v1 */
import ProyectoPlanos from './ProyectoPlanos';   /* proyectos-planos-v1 */
import BadgeHistorico from './BadgeHistorico';   /* proyecto-excluir-tablero-v1 */

/* ── utilidades (mismas reglas que proyectos.html) ── */
const PESOS0 = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const PESOSC = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const pesos = (n) => PESOS0.format(Number(n) || 0);
const pesosC = (n) => PESOSC.format(Number(n) || 0);
const sa = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function dia(f) {
  const s = String(f || '').slice(0, 10);
  const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!p) return s;
  return (+p[3]) + ' ' + MES[(+p[2]) - 1] + ' ' + p[1].slice(2);
}
function fechaDMA(f) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : String(f || ''); }
function diaDMA(f) { const m = String(f || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
const horasNum = (h) => (h == null ? '—' : Number(h).toFixed(1));
const colorDesfase = (v) => (v > 0 ? 'dmas' : v < 0 ? 'dmenos' : 'gris');   /* diferencia-barra-v1: sin rojo ni verde */
const fmtM = (n, m) => (m === 'USD' ? 'US$' : '$') + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tcTxt = (n) => Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const nomMon = (m) => (m === 'USD' ? 'dólares' : 'pesos');
function hoyMx() { try { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }); } catch { return new Date().toISOString().slice(0, 10); } }
const msgDe = (e) => (e && e.message ? e.message : String(e));
const folioFact = (x) => (x.serie || '') + (x.serie && x.folio ? '-' : '') + (x.folio || 'Factura');
const clsEstCot = (e) => (e === 'Autorizada' ? 'ok' : e === 'Rechazada' ? 'mal' : e === 'Enviada' ? 'info' : 'gris');
/* Lo que se escribe entra en MAYÚSCULAS, como en producción (gas-shim mayusculas-todo). */
function up(e) {
  const t = e.target, v = t.value, u = v.toUpperCase();
  if (u !== v) { const s = t.selectionStart, en = t.selectionEnd; t.value = u; try { t.setSelectionRange(s, en); } catch { /* sin selección */ } }
  return u;
}
function leeB64(file) {
  return new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.readAsDataURL(file); });
}

/* cotizacion-moneda-v2: cotización en dólares → en dólares y su equivalente en pesos */
function Cmon({ c, n }) {
  n = Number(n) || 0;
  if (c.moneda !== 'USD') return pesos(n);
  const tc = Number(c.tipo_cambio) || 1;
  return <>US${new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 }).format(n)}<br /><small style={{ color: 'var(--texto-3)' }}>≈ {pesos(n * tc)} · TC {tc}</small></>;
}

/* diferencia-barra-v1: cotizado contra comprado */
function DifBarra({ cot, comp, impacto, chico }) {
  cot = Number(cot) || 0; comp = Number(comp) || 0;
  const MARCA = 80;
  const cls = 'difB' + (chico ? ' ch' : '');
  let azul = 0, nar = 0, txt;
  const dif = impacto != null ? Number(impacto) || 0 : (comp > cot ? comp - cot : 0);
  if (cot <= 0) {
    if (comp <= 0) return <span className={cls}><span className="tx">—</span></span>;
    nar = 100;
    txt = <span className="mas">▲ {pesos(comp)} sin cotizar</span>;
  } else {
    azul = Math.min(comp, cot) / cot * MARCA;
    if (comp > cot) nar = Math.min((comp - cot) / cot, 0.25) * MARCA;
    const pct = comp / cot * 100;
    const pctTx = (pct > 0 && pct < 1) ? '<1' : String(Math.round(pct));
    if (comp <= 0) txt = 'Sin compras aún';
    else if (dif >= 1) txt = <>{pctTx}% comprado · <span className="mas">▲ {pesos(dif)} de más</span></>;
    else if (dif <= -1) txt = <>{pctTx}% comprado · <span className="menos">▼ {pesos(-dif)} de menos</span></>;
    else if (Math.abs(comp - cot) < 1) txt = '100% · exacto';
    else txt = pctTx + '% comprado';
  }
  const t = 'Cotizado ' + pesos(cot) + ' · Comprado ' + pesos(comp) +
    (dif >= 1 ? ' · Pagamos de más ' + pesos(dif) : dif <= -1 ? ' · Pagamos de menos ' + pesos(-dif) : '');
  return (
    <span className={cls} title={t}>
      <span className="br">
        {azul > 0 && <i style={{ width: azul.toFixed(1) + '%' }} />}
        {nar > 0 && <i className="sb" style={{ left: (cot <= 0 ? 0 : MARCA) + '%', width: nar.toFixed(1) + '%', ...(cot <= 0 ? { borderRadius: 99 } : {}) }} />}
        {cot > 0 && <b />}
      </span>
      <span className="tx">{txt}</span>
    </span>
  );
}

const Fold = () => <svg className="nasFold" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>;
const SUBS_NAS = ['01 COTIZACION', '02 REPORTES', '03 COMPRAS', '04 SALIDAS', '05 FACTURAS'];
const GRUPOS_NAS = ['02 REPORTES', '03 COMPRAS', '04 SALIDAS', '05 FACTURAS'];

/* Formulario de Administrativo: se reinicia cada vez que se pinta (como pintaAdmin) */
function admSelDe(ADM, cot) {
  const c = (ADM && ADM.cotizaciones) || [];
  return c.find((x) => x.id === cot) || c.find((x) => x.pendiente) || c[0];
}
function nuevoAdmF(ADM, cot) {
  const c = admSelDe(ADM, cot);
  if (!c) return { cot: '' };
  const resto = c.facturado > 0 && !c.cerrada;   /* segunda-factura-v1: ya hay facturas → finiquito */
  return { cot: c.id, xmlB64: '', xmlNom: '', pdfB64: '', pdfNom: '', lectura: null, leyendo: false, leerErr: '', tipo: resto ? 'resto' : 'anticipo',
    pctTxt: '50', pct: resto ? c.pctResta : 70, tocado: resto, tc: '', tcMan: false, conf: false, guardando: false, errG: '' };
}

/* orden-columnas-v1 */
const COL_LISTA = {
  folio: (p) => p.id, nombre: (p) => p.nombre, cliente: (p) => p.cliente, venta: [(p) => p.meta && p.meta.venta, 'num'],
  avance: [(p) => avanceDe(p.meta && p.meta.costoMaterial, p.comprado && p.comprado.importe), 'num'], estatus: (p) => p.estatus || 'Abierto',
};

export default function Proyectos() {
  const TOKEN = getToken();
  const navigate = useNavigate();
  const [usuario, setUsuario] = useState(null);
  const acc = (usuario && usuario.accesos) || {};
  const VE_PRECIOS = !!acc.cotizacion;
  const VE_ADM = !!(acc.cobranza || acc.personal);   /* administrativo-facturas-v1 */

  const [capa, setCapa] = useState('Cargando proyectos…');
  const [expirada, setExpirada] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');
  const [toast, setToast] = useState(null);
  const tReloj = useRef(null);
  const avisa = useCallback((contenido, mal) => {
    setToast({ contenido, mal: !!mal }); clearTimeout(tReloj.current);
    tReloj.current = setTimeout(() => setToast(null), 8000);
  }, []);
  const alerta = useCallback((e) => avisa(msgDe(e), true), [avisa]);
  /* Pregunta dentro de la pantalla (reemplaza confirm) */
  const [pregunta, setPregunta] = useState(null);
  const confirmar = useCallback((titulo, texto, opc = {}) => new Promise((res) => setPregunta({ titulo, texto, ...opc, res })), []);
  function responde(v) { const p = pregunta; setPregunta(null); if (p) p.res(v); }

  /* ── lista ── */
  const [vista, setVista] = useState('lista');
  const [LISTA, setLISTA] = useState([]);
  const [listaLista, setListaLista] = useState(false);
  /* tablero-clic-v1: ?filtro=abierto, o la lista exacta de proyectos que suma una tarjeta del Tablero */
  const pedida = useLocation().state?.lista;
  const [deTablero] = useState(() => (pedida && Array.isArray(pedida.ids) ? pedida : null));
  const [FILTRO, setFILTRO] = useState(deTablero ? 'tablero' : 'todos');
  useFiltroUrl(setFILTRO);
  const [q, setQ] = useState('');
  const ord = useOrden();
  const [cierreLista, setCierreLista] = useState(null);   /* cierre-proyectos-v1: null = pedirla */
  const pidiendoCierre = useRef(false);

  /* ── expediente ── */
  const [PROY, setPROY] = useState(null);
  const pidRef = useRef(null);
  const [TAB, setTAB] = useState('resumen');
  const [datMat, setDatMat] = useState(null);
  const [datVis, setDatVis] = useState(null);
  const [datCmp, setDatCmp] = useState(null);
  const [kpiRep, setKpiRep] = useState(null);
  const [estObra, setEstObra] = useState(null);
  const [detOE, setDetOE] = useState({});
  const [cmpVer, setCmpVer] = useState('pend');
  const [editando, setEditando] = useState(false);
  const [ed, setEd] = useState({});
  const [edIni, setEdIni] = useState({});   /* como estaba al abrir la edición, para saber si hay cambios */
  const [cierreEv, setCierreEv] = useState(null);
  /* ventanas */
  const [vinc, setVinc] = useState(null);
  const [adic, setAdic] = useState(null);
  const [cotVer, setCotVer] = useState(null);
  const [xlsCot, setXlsCot] = useState(false);
  const [repVer, setRepVer] = useState(null);
  const [cierreDlg, setCierreDlg] = useState(null);
  const [pagoDlg, setPagoDlg] = useState(null);
  const [tcDlg, setTcDlg] = useState(null);
  const [quitaDlg, setQuitaDlg] = useState(null);
  /* administrativo */
  const [ADM, setADM] = useState(null);
  const [admEst, setAdmEst] = useState('');
  const [admF, setAdmF] = useState({ cot: '' });
  const admFRef = useRef(admF); admFRef.current = admF;
  const leeSeq = useRef(0);
  const [sf, setSf] = useState({ ocupado: false, err: '' });
  /* NAS */
  const [nasEst, setNasEst] = useState(null);
  const [nasPend, setNasPend] = useState(null);
  const [nasCreando, setNasCreando] = useState(false);
  const [nasDlg, setNasDlg] = useState(null);
  const [nasM, setNasM] = useState(null);

  /* ═══════════ lista ═══════════ */
  const abrirProyectoRef = useRef(null);
  const cargarLista = useCallback(async (primera) => {
    setCapa('Cargando proyectos…'); setErrorCarga('');
    try {
      const arr = await api('listarProyectos', TOKEN, {});
      setLISTA(arr || []); setListaLista(true);
      setVista('lista'); setPROY(null); pidRef.current = null; setEditando(false);
      setCapa('');
      if (primera) {   /* tablero-acceso-directo-v1: ?id=PRY-… abre directo el expediente */
        const pid = new URLSearchParams(window.location.search).get('id');
        if (pid) abrirProyectoRef.current(pid, capaGuardada('prytab')); else ajustaHistorial();
      }
    } catch (e) {
      setCapa(''); setErrorCarga(msgDe(e));
    }
  }, [TOKEN]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const s = await api('getSesion', TOKEN);
        if (!vivo) return;
        if (!s || s.error || !s.usuario) { setCapa(''); setExpirada(true); return; }
        setUsuario(s.usuario);
        cargarLista(true);
      } catch { if (vivo) { setCapa(''); setExpirada(true); } }
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* franja "Proyectos listos para cerrar" */
  useEffect(() => {
    if (vista !== 'lista' || !listaLista || cierreLista !== null || pidiendoCierre.current) return;
    pidiendoCierre.current = true;
    api('proyectosPorCerrar', TOKEN).then((a) => { pidiendoCierre.current = false; setCierreLista(a || []); })
      .catch(() => { pidiendoCierre.current = false; setCierreLista([]); });
  }, [vista, listaLista, cierreLista, TOKEN]);

  function pasaFiltro(p) {
    if (FILTRO === 'tablero') return !!deTablero && deTablero.ids.includes(p.id);
    if (FILTRO === 'abierto') return p.estatus === 'Abierto';
    if (FILTRO === 'cierre') return /cierre/i.test(p.estatus);
    if (FILTRO === 'cerrado') return p.estatus === 'Cerrado';
    if (FILTRO === 'archivado') return p.estatus === 'Archivado';
    if (FILTRO === 'sobrecosto') return p.desfase > 0 && p.estatus !== 'Archivado';
    return true;   /* 'Todos' incluye los archivados */
  }

  function volverLista() {
    setPROY(null); pidRef.current = null; setDatMat(null); setDatVis(null); setDatCmp(null);
    setEditando(false); setCierreLista(null); setVista('lista');
  }

  /* ═══════════ expediente ═══════════ */
  const refrescaChk = useCallback((id) => {
    if (!id) return;
    api('cierreProyecto', TOKEN, id).then((ev) => { if (pidRef.current === id) setCierreEv(ev); }).catch(() => {});
  }, [TOKEN]);

  function mostrarExpediente(p, tab) {
    pidRef.current = p.id;
    setPROY(p); setDatMat(null); setDatVis(null); setDatCmp(null); setDetOE({});
    setCierreEv(null); setVista('exp'); setADM(null);
    verTab(tab || 'resumen', p, true);
    refrescaChk(p.id);
  }

  async function abrirProyecto(id, tab) {
    setCapa('Cargando expediente…');
    try {
      const p = await api('getProyecto', TOKEN, id);
      setEditando(false);
      mostrarExpediente(p, tab || 'resumen');
    } catch (e) { alerta(e); ajustaHistorial(); }
    setCapa('');
  }
  abrirProyectoRef.current = abrirProyecto;

  function verTab(tab, p, nuevo) {
    p = p || PROY; if (!p) return;
    setTAB(tab);
    if (tab === 'resumen') cargaResumen(p);
    else if (tab === 'materiales') { if (nuevo || !datMat || datMat.error) cargaMat(p.id); }
    else if (tab === 'visitas') { if (nuevo || !datVis || datVis.error) cargaVis(p.id); }
    else if (tab === 'compras') { if (nuevo || !datCmp || datCmp.error) cargarCompras(p.id); }
    else if (tab === 'administrativo') cargarAdmin(p.id);
  }

  function cargaMat(id) {
    setDatMat(null);
    return api('datosDeProyecto', TOKEN, id).then((d) => { if (pidRef.current === id) setDatMat(d); return d; })
      .catch((e) => { if (pidRef.current === id) setDatMat({ error: msgDe(e) }); return null; });
  }
  function cargaVis(id) {
    setDatVis(null);
    api('trabajoDeProyecto', TOKEN, id).then((t) => { if (pidRef.current === id) setDatVis(t); })
      .catch((e) => { if (pidRef.current === id) setDatVis({ error: msgDe(e) }); });
  }
  function cargarCompras(id) {
    id = id || pidRef.current;
    setDatCmp(null);
    api('comparativoCompras', TOKEN, id).then((d) => { if (pidRef.current === id) setDatCmp(d); })
      .catch((e) => { if (pidRef.current === id) setDatCmp({ error: msgDe(e) }); });
  }

  function cargaResumen(p) {
    const id = p.id;
    setKpiRep(null);
    api('trabajoDeProyecto', TOKEN, id).then((t) => {
      if (pidRef.current !== id) return;
      setDatVis(t); setKpiRep({ v: t.visitas, pie: horasNum(t.horas) + ' horas' });
    }).catch(() => { if (pidRef.current === id) setKpiRep({ v: '?', pie: 'error' }); });
    if (VE_PRECIOS) {
      setEstObra(null);
      api('datosDeProyecto', TOKEN, id).then((d) => { if (pidRef.current !== id) return; setDatMat(d); setEstObra(d); })
        .catch(() => { if (pidRef.current === id) setEstObra({ error: true }); });
    }
    cargaNas(id);
  }

  /* ── NAS: tarjeta en Resumen ── */
  function cargaNas(id) {
    setNasEst(null); setNasPend(null);
    api('nasEstadoProyecto', TOKEN, id).then((s) => {
      if (pidRef.current !== id) return;
      setNasEst(s);
      if (s.montado && s.carpeta && s.existe) {
        api('nasPendientes', TOKEN, id).then((r) => { if (pidRef.current === id) setNasPend(r); }).catch(() => { /* la tarjeta ya lo dice */ });
      }
    }).catch((e) => { if (pidRef.current === id) setNasEst({ error: msgDe(e) }); });
  }
  function nasCopiar(txt) {
    const ok = () => avisa('Ruta copiada. Pégala en el Explorador de Windows.');
    const viejo = () => {
      const a = document.createElement('textarea'); a.value = txt; a.style.cssText = 'position:fixed;left:-9999px'; document.body.appendChild(a); a.select();
      try { document.execCommand('copy'); ok(); } catch { avisa('Copia la ruta a mano: ' + txt); }
      a.remove();
    };
    try { if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(txt).then(ok, viejo); return; } } catch { /* sin portapapeles */ }
    viejo();
  }
  const resumenCreada = (r) => (
    <>Carpeta del proyecto creada en el NAS:<br /><b>{r.carpeta}</b>
      {r.copiadas && r.copiadas.length ? <><br />Cotización guardada: {r.copiadas.join(', ')}</> : null}
      {r.fallas && r.fallas.length ? <><br /><span style={{ color: 'var(--ambar)' }}>No se pudo guardar: {r.fallas.join(' · ')}</span></> : null}</>
  );
  function nasAbrir(ref, alFin) {
    api('nasPreparar', TOKEN, ref).then((r) => {
      if (r.estado === 'elegir') {
        setNasDlg({ ref, r, lista: (r.opciones || []).slice(), sel: r.opciones && r.opciones[0] ? r.opciones[0].nombre : '__nuevo',
          nuevo: r.nombreNuevo || '', nom: r.descripcion || '', bus: '', prev: null, err: '', creando: false, alFin });
        return;
      }
      if (r.estado === 'sinNas') avisa(<>El NAS no está disponible ahora. La carpeta del proyecto {r.proyecto} se puede crear después desde el proyecto.</>);
      else if (r.estado === 'creada') avisa(resumenCreada(r));
      else if (r.estado === 'yaTiene' && r.copiadas && r.copiadas.length) avisa('Guardada en la carpeta del proyecto: ' + r.copiadas.join(', '));
      if (alFin) alFin(r);
    }).catch((e) => { avisa('Carpeta del NAS: ' + msgDe(e)); if (alFin) alFin(null); });
  }
  const nasElegido = (D) => (!D ? null : D.sel === '__nuevo' ? (D.nuevo || '').trim() : D.sel);
  /* vista previa de la ruta (espera 180 ms como producción) */
  const nasCli = nasDlg ? nasElegido(nasDlg) : null;
  useEffect(() => {
    if (!nasDlg) return undefined;
    const cli = nasCli;
    const t = setTimeout(() => {
      if (!cli) { setNasDlg((D) => (D ? { ...D, prev: { vacio: true } } : D)); return; }
      api('nasDestino', TOKEN, cli).then((d) => setNasDlg((D) => (D && nasElegido(D) === cli ? { ...D, prev: { d } } : D)))
        .catch((e) => setNasDlg((D) => (D ? { ...D, prev: { err: msgDe(e) } } : D)));
    }, 180);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nasCli, !!nasDlg]);
  function nasCierra() { setNasDlg(null); }
  function nasEligeBusqueda(n) {
    setNasDlg((D) => {
      const lista = D.lista.some((o) => o.nombre === n) ? D.lista : D.lista.concat([{ nombre: n, parecido: null, tieneProyectos: false, ultimo: 0 }]);
      return { ...D, lista, sel: n, bus: '' };
    });
    api('nasDestino', TOKEN, n).then((d) => setNasDlg((D) => (D ? { ...D, lista: D.lista.map((o) => (o.nombre === n ? { ...o, tieneProyectos: d.tieneProyectos, ultimo: parseInt(d.consecutivo, 10) - 1 } : o)) } : D))).catch(() => {});
  }
  function nasCrear() {
    const D = nasDlg; const cli = nasElegido(D), nom = (D.nom || '').trim();
    if (!cli) { setNasDlg({ ...D, err: 'Elige la carpeta del cliente o escribe el nombre de la nueva.' }); return; }
    if (!nom) { setNasDlg({ ...D, err: 'Escribe el nombre de la carpeta del proyecto.' }); return; }
    setNasDlg({ ...D, err: '', creando: true });
    api('nasCrearCarpeta', TOKEN, D.ref, cli, nom).then((x) => { setNasDlg(null); avisa(resumenCreada(x)); if (D.alFin) D.alFin(x); })
      .catch((e) => setNasDlg((d) => (d ? { ...d, creando: false, err: msgDe(e) } : d)));
  }
  function nasAhoraNo() {
    const D = nasDlg; setNasDlg(null);
    avisa('Sin carpeta por ahora. Puedes crearla después desde el proyecto ' + D.r.proyecto + '.');
    if (D.alFin) D.alFin(null);
  }
  function nasCrearDesdeProyecto() {
    const idP = PROY.id; setNasCreando(true);
    nasAbrir(idP, () => { if (pidRef.current === idP) cargaNas(idP); });
    setTimeout(() => setNasCreando(false), 1500);
  }
  /* Mandar documentos al NAS */
  function nasMAbre() {
    const r = nasPend; const sel = {};
    r.docs.forEach((d) => { if (!d.enNas) sel[d.grupo + '|' + d.clave] = true; });
    setNasM({ idP: PROY.id, r, sel, err: '', enviando: false });
  }
  function nasMManda() {
    const M = nasM; const sel = Object.keys(M.sel).filter((k) => M.sel[k]);
    if (!sel.length) return;
    setNasM({ ...M, enviando: true, err: '' });
    api('nasMandar', TOKEN, M.idP, sel).then((x) => {
      if (x.fallas && x.fallas.length) {
        setNasM((m) => (m ? { ...m, enviando: false, err: (x.hechos.length ? 'Se mandaron ' + x.hechos.length + '. ' : '') + 'No se pudo:\n' + x.fallas.join('\n') } : m));
        if (pidRef.current === M.idP) cargaResumen(PROY);
        return;
      }
      setNasM(null);
      avisa('Listo: ' + x.hechos.length + ' documento' + (x.hechos.length === 1 ? '' : 's') + ' mandado' + (x.hechos.length === 1 ? '' : 's') + ' al NAS.');
      if (pidRef.current === M.idP) cargaResumen(PROY);
    }).catch((e) => setNasM((m) => (m ? { ...m, enviando: false, err: msgDe(e) } : m)));
  }

  /* Escape cierra las ventanas de ver cotización, reporte y NAS */
  useEffect(() => {
    if (!cotVer && !repVer && !nasDlg && !nasM) return undefined;
    const k = (ev) => { if (ev.key !== 'Escape') return; if (nasM) setNasM(null); else if (nasDlg) setNasDlg(null); else if (repVer) setRepVer(null); else if (cotVer) setCotVer(null); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [cotVer, repVer, nasDlg, nasM]);

  /* ── ux-navegacion-v1: expediente, pestaña, edición y ventanas en el historial ── */
  const enExp = vista === 'exp' && !!PROY;
  const dlg = pregunta ? 'pregunta' : nasM ? 'nasm' : nasDlg ? 'nas' : repVer ? 'rep' : cotVer ? 'cot' : vinc ? 'vinc' : adic ? 'adic' : cierreDlg ? 'cierre'
    : pagoDlg ? 'pago' : tcDlg ? 'tc' : '';
  function cierraDlg() {
    if (pregunta) responde(false); else if (nasM) { if (!nasM.enviando) setNasM(null); } else if (nasDlg) { if (!nasDlg.creando) setNasDlg(null); }
    else if (repVer) setRepVer(null); else if (cotVer) setCotVer(null); else if (vinc) setVinc(null); else if (adic) setAdic(null);
    else if (cierreDlg) setCierreDlg(null); else if (pagoDlg) setPagoDlg(null); else if (tcDlg) setTcDlg(null);
  }
  useCapa('pry', enExp && PROY.id, { nivel: 1, url: enExp ? '?id=' + encodeURIComponent(PROY.id) : '', cerrar: volverLista, reabrir: (id) => abrirProyecto(id) });
  useCapa('prytab', enExp && TAB !== 'resumen' && TAB, { nivel: 2, cerrar: () => verTab('resumen'), reabrir: (t) => verTab(t) });
  useCapa('pryed', enExp && editando, { nivel: 3, cerrar: () => setEditando(false) });
  useCapa('prydlg', dlg, { nivel: 4, cerrar: cierraDlg });
  useSinGuardar(enExp && editando && JSON.stringify(ed) !== JSON.stringify(edIni), { capa: 'pryed', nota: 'Los datos del proyecto que cambiaste no se han guardado.' });
  useSinGuardar(enExp && TAB === 'administrativo' && !!(admF.xmlB64 || admF.pdfB64), { capa: 'prytab', nota: 'Elegiste una factura que todavía no se guarda.' });
  const vuelveLista = async () => { if (await puedeSalir()) volverLista(); };
  const cambiaTab = async (t) => { if (t === TAB || await puedeSalir('prytab')) verTab(t); };
  const cierraEditar = async () => { if (!editando || await puedeSalir('pryed')) toggleEditar(); };

  /* ── edición rápida y archivar ── */
  function toggleEditar() {
    if (!editando && PROY) {
      const cerrado = String(PROY.estatus || '').trim().toLowerCase() === 'cerrado';
      const e0 = ({ nombre: PROY.nombre || '', direccion: PROY.direccion || '', responsable: PROY.responsable || '',
        estatus: cerrado ? 'Cerrado' : (PROY.estatus || 'Abierto'), fechaFin: PROY.fecha_fin || '', notas: PROY.notas || '',
        excluirTablero: !!Number(PROY.excluir_tablero) });   /* proyecto-excluir-tablero-v1 */
      setEd(e0); setEdIni(e0);
    }
    setEditando(!editando);
  }
  async function archivarProyecto() {
    if (!PROY) return;
    const archivar = PROY.estatus !== 'Archivado';
    const msg = archivar
      ? '¿Archivar el proyecto ' + PROY.id + '? Se guardará en la carpeta "Archivados" y saldrá de la vista normal.'
      : '¿Desarchivar el proyecto ' + PROY.id + '? Volverá a la vista de proyectos.';
    if (!(await confirmar(archivar ? 'Archivar proyecto' : 'Desarchivar proyecto', msg, { si: archivar ? 'Archivar' : 'Desarchivar' }))) return;
    const d = { nombre: PROY.nombre || '', direccion: PROY.direccion || '', responsable: PROY.responsable || '',
      estatus: archivar ? 'Archivado' : 'Abierto', restaurarEstatus: !archivar,   /* proyecto-sin-factura-v1 */
      fechaFin: PROY.fecha_fin || '', notas: PROY.notas || '' };
    setCapa(archivar ? 'Archivando…' : 'Desarchivando…');
    try { const p = await api('actualizarProyecto', TOKEN, PROY.id, d); mostrarExpediente(p, TAB); } catch (e) { alerta(e); }
    setCapa('');
  }
  async function guardarEdicion() {
    const d = { nombre: ed.nombre.trim(), direccion: ed.direccion.trim(), responsable: ed.responsable.trim(), estatus: ed.estatus, fechaFin: ed.fechaFin, notas: ed.notas.trim(),
      excluirTablero: !!ed.excluirTablero };   /* proyecto-excluir-tablero-v1 */
    if (!d.nombre) { avisa('El nombre no puede quedar vacío.', true); return; }
    setCapa('Guardando…');
    try { const p = await api('actualizarProyecto', TOKEN, PROY.id, d); setEditando(false); mostrarExpediente(p, TAB); } catch (e) { alerta(e); }
    setCapa('');
  }

  /* ── materiales: órdenes de entrada por material ── */
  function toggleMat(idMat) {
    const cur = detOE[idMat] || {};
    const abrir = !cur.abierto;
    setDetOE((o) => ({ ...o, [idMat]: { ...cur, abierto: abrir } }));
    if (abrir && !cur.datos && !cur.err) {
      const id = PROY.id;
      api('entradasDeMaterialEnProyecto', TOKEN, id, idMat).then((d) => setDetOE((o) => ({ ...o, [idMat]: { ...o[idMat], datos: d } })))
        .catch((e) => setDetOE((o) => ({ ...o, [idMat]: { ...o[idMat], err: msgDe(e) } })));
    }
  }

  /* ── vinculación por cambio de modelo ── */
  function abrirVincular(idSust) {
    const pend = ((datCmp && datCmp.filas) || []).filter((x) => x.noComprado);
    if (!pend.length) { avisa('No hay materiales cotizados pendientes de comprar para vincular en este proyecto.'); return; }
    setVinc({ idSust, pend });
  }
  function vincular(idCot, idSust) {
    setVinc(null);
    api('vincularSustituto', TOKEN, PROY.id, idCot, idSust, '').then(() => cargarCompras()).catch((e) => { alerta(e); cargarCompras(); });
  }
  async function desvincular(idSust) {
    if (!(await confirmar('Quitar vinculación', '¿Quitar esta vinculación de modelo?', { si: 'Quitar' }))) return;
    api('quitarSustituto', TOKEN, PROY.id, idSust).then(() => cargarCompras()).catch((e) => { alerta(e); cargarCompras(); });
  }

  /* ── adicionales (proyecto-adicional-compras-v1) ── */
  function adicAbrir(clave, origen) {
    const d = datCmp; let it = null;
    if (origen === 'REP') {
      const x = d.reportesAdicionales[clave];
      if (x) it = { idMaterial: x.idMaterial, nombre: x.nombre, unidad: x.unidad, cantidad: x.cantidad, precio: x.precioSugerido, info: 'Declarado adicional en ' + (x.folios || 'reporte') };
    } else {
      d.filas.forEach((f) => { if (f.idMaterial === clave) it = { idMaterial: f.idMaterial, nombre: f.descripcion, unidad: f.unidad, cantidad: f.cantComprada, precio: f.precioSugerido, info: 'Comprado: ' + f.cantComprada + ' ' + (f.unidad || '') + ' · costo real ' + pesosC(f.costoReal) + ' por unidad' }; });
    }
    if (!it) return;
    it.origen = origen;
    setAdic({ modo: 'form', it, cant: String(it.cantidad), precio: it.precio ? String(it.precio) : '', motivo: '', err: '', enviando: false, cotAbierta: d.cotAdicionalAbierta, mon: d.moneda === 'USD' ? 'USD' : 'MXN' });
  }
  function adicGuarda() {
    const A = adic; const cant = parseFloat(A.cant), precio = parseFloat(A.precio);
    if (!(cant > 0)) { setAdic({ ...A, err: 'Captura la cantidad.' }); return; }
    if (!(precio > 0)) { setAdic({ ...A, err: 'Captura el precio de venta: tú lo confirmas antes de que salga al cliente.' }); return; }
    setAdic({ ...A, err: '', enviando: true });
    api('adicionalAgregar', TOKEN, PROY.id, { idMaterial: A.it.idMaterial, cantidad: cant, precio, motivo: A.motivo, origen: A.it.origen })
      .then((r) => { cargarCompras(); setAdic({ modo: 'ok', r }); })
      .catch((e) => setAdic((a) => (a ? { ...a, enviando: false, err: msgDe(e) } : a)));
  }
  function adicQuitarOk(idMat) {
    setAdic((a) => ({ ...a, enviando: true, err: '' }));
    api('adicionalQuitar', TOKEN, PROY.id, idMat).then(() => { setAdic(null); cargarCompras(); })
      .catch((e) => setAdic((a) => (a ? { ...a, enviando: false, err: msgDe(e) } : a)));
  }

  /* ── ver cotización y reporte aquí mismo ── */
  function verCot(id) {
    setCotVer({ id, c: null, err: '' });
    api('verCotizacionProyecto', TOKEN, id).then((c) => setCotVer((v) => (v && v.id === id ? { ...v, c } : v)))
      .catch((e) => setCotVer((v) => (v && v.id === id ? { ...v, err: 'No se pudo abrir: ' + msgDe(e) } : v)));
  }
  function cotVerExcel(id) {
    setXlsCot(true);
    api('exportarCotizacion', TOKEN, id).then((r) => { setXlsCot(false); window.location.href = r.url; })
      .catch((e) => { setXlsCot(false); avisa('No se pudo generar: ' + msgDe(e), true); });
  }
  function verRep(folio) {
    setRepVer({ folio, r: null, err: '' });
    api('detalleReporte', TOKEN, folio).then((r) => setRepVer((v) => (v && v.folio === folio ? { ...v, r } : v)))
      .catch((e) => setRepVer((v) => (v && v.folio === folio ? { ...v, err: 'No se pudo abrir: ' + msgDe(e) } : v)));
  }

  /* ── cierre de proyectos ── */
  function cierreHaz() {
    const C = cierreDlg; setCierreDlg({ ...C, enviando: true, err: '' });
    api('cerrarProyecto', TOKEN, C.id).then(() => {
      setCierreDlg(null); setCierreLista(null);
      if (C.desde === 'exp') abrirProyecto(C.id); else cargarLista(false);
    }).catch((e) => setCierreDlg((c) => (c ? { ...c, enviando: false, err: msgDe(e) } : c)));
  }
  function cierrePagoAbre(id) {
    const x = ADM.documentos.find((d) => d.id === id); if (!x) return;
    const p = x.pago || {};
    setPagoDlg({ id, total: x.total, usd: x.moneda === 'USD', estado: p.estado || 'Pendiente', et: (x.serie ? x.serie + '-' : '') + (x.folio || 'Factura'),
      monto: p.estado === 'Parcial' ? String(p.monto) : '', fecha: p.fecha || hoyMx(), tc: p.tc ? String(p.tc) : '', err: '', enviando: false });
  }
  function cierrePagoGuarda() {
    const P = pagoDlg;
    const d = { id: P.id, estado: P.estado, monto: P.estado === 'Parcial' ? P.monto : '', fecha: P.estado !== 'Pendiente' ? P.fecha : '', tc: P.estado !== 'Pendiente' && P.usd ? P.tc : '' };
    setPagoDlg({ ...P, enviando: true });
    api('facturaEstadoPago', TOKEN, d).then(() => { setPagoDlg(null); setCierreLista(null); cargarAdmin(); })
      .catch((e) => setPagoDlg((p) => (p ? { ...p, enviando: false, err: msgDe(e) } : p)));
  }

  /* ═══════════ administrativo ═══════════ */
  function cargarAdmin(id) {
    id = id || pidRef.current;
    setAdmEst('cargando');
    api('adminProyecto', TOKEN, id).then((d) => {
      if (pidRef.current !== id) return;
      setADM(d); setAdmEst(''); setAdmF((f) => nuevoAdmF(d, f.cot)); setSf({ ocupado: false, err: '' });
      refrescaChk(id);   /* segunda-factura-v1: Administrativo refresca los requisitos */
    }).catch((e) => { if (pidRef.current === id) setAdmEst(msgDe(e)); });
  }
  function admLee(f) {
    const seq = ++leeSeq.current;
    const tcEnv = f.tcMan && Number(f.tc) > 0 ? Number(f.tc) : '';
    setAdmF({ ...f, leyendo: true, lectura: null, leerErr: '', conf: false });
    api('leerFacturaXml', TOKEN, { xmlB64: f.xmlB64, idCotizacion: f.cot, tipo: f.tipo, pct: f.pct, tc: tcEnv })
      .then((x) => { if (seq === leeSeq.current) setAdmF((g) => ({ ...g, leyendo: false, lectura: x })); })
      .catch((e) => { if (seq === leeSeq.current) setAdmF((g) => ({ ...g, leyendo: false, lectura: null, leerErr: msgDe(e) })); });
  }
  function admTipo(t, pctTxt) {
    const c = admSelDe(ADM, admF.cot);
    const p = t === 'resto' ? c.pctResta : t === 'total' ? 100 : t === 'otro' ? (parseFloat(pctTxt) || 0) : 70;
    const f = { ...admFRef.current, tipo: t, pctTxt, pct: p, tocado: true };
    if (f.xmlB64 && p > 0) admLee(f); else setAdmF(f);
  }
  async function admXml(file) {
    if (!file) return;
    const b = await leeB64(file);
    admLee({ ...admFRef.current, xmlB64: b, xmlNom: file.name, tc: '', tcMan: false });   /* factura-moneda-tc-v1 */
  }
  async function admPdf(file) {
    if (!file) return;
    const b = await leeB64(file);
    setAdmF((f) => ({ ...f, pdfB64: b, pdfNom: file.name }));
  }
  function fmtcTc(v) {
    const n = Number(v);
    const f = { ...admFRef.current };
    if (v === '' || !(n > 0)) { f.tcMan = false; f.tc = ''; } else { f.tcMan = true; f.tc = n; }
    admLee(f);
  }
  function admGuarda() {
    const f = admF, x = f.lectura;
    setAdmF({ ...f, guardando: true, errG: '' });
    api('guardarFacturaAnticipo', TOKEN, { idProyecto: PROY.id, idCotizacion: f.cot, xmlB64: f.xmlB64, pdfB64: f.pdfB64, tipo: f.tipo, pct: f.pct,
      confirmaDiferencia: !!f.conf, tc: x && x.cruzada ? x.tc : '' })
      .then(() => cargarAdmin()).catch((e) => setAdmF((g) => ({ ...g, guardando: false, errG: msgDe(e) })));
  }
  function admBaja(id, tipo) { window.open('/descargar/factura/' + id + '/' + tipo + '?t=' + encodeURIComponent(TOKEN), '_blank'); }
  async function admQuitarOk(motivo) {
    await api('quitarFactura', TOKEN, quitaDlg.id, motivo);
    setQuitaDlg(null); cargarAdmin();
  }
  function sfCambia(marcar) {
    if (sf.ocupado || !PROY) return;
    const id = PROY.id;
    setSf({ ocupado: true, err: '' });
    api('proyectoSinFactura', TOKEN, id, !!marcar).then(() => { setSf({ ocupado: false, err: '' }); if (pidRef.current === id) cargarAdmin(id); })
      .catch((e) => setSf({ ocupado: false, err: msgDe(e) }));
  }
  function fmtcGuarda() {
    const T = tcDlg; setTcDlg({ ...T, enviando: true, err: '' });
    api('cambiarTcFactura', TOKEN, T.x.id, T.tc).then(() => { setTcDlg(null); cargarAdmin(); })
      .catch((e) => setTcDlg((t) => (t ? { ...t, enviando: false, err: msgDe(e) } : t)));
  }

  /* ═══════════════════ pintado ═══════════════════ */
  function vistaLista() {
    const a = LISTA;
    const fArr = [
      ['todos', 'Todos', a.length],
      ['abierto', 'Abiertos', a.filter((p) => p.estatus === 'Abierto').length],
      ['cierre', 'En cierre', a.filter((p) => /cierre/i.test(p.estatus)).length],
      ['cerrado', 'Cerrados', a.filter((p) => p.estatus === 'Cerrado').length],
      ['archivado', 'Archivados', a.filter((p) => p.estatus === 'Archivado').length],
    ];
    if (VE_PRECIOS) fArr.push(['sobrecosto', 'Con sobrecosto', a.filter((p) => p.desfase > 0).length]);
    if (deTablero) fArr.push(['tablero', deTablero.t, a.filter((p) => deTablero.ids.includes(p.id)).length]);
    const qq = sa(q).trim();
    const arr = ord.aplica(LISTA, COL_LISTA).filter((p) => pasaFiltro(p) && (!qq || sa([p.id, (p.cotFolios || []).join(' '), p.nombre, p.cliente, p.responsable, p.estatus].join(' ')).indexOf(qq) >= 0));   /* proyecto-folio-cot-v1 */
    const sinFact = {}; LISTA.forEach((p) => { if (Number(p.sin_factura) === 1) sinFact[p.id] = 1; });
    return (
      <div>
        {cierreLista && cierreLista.length > 0 && (
          <div className="tarjeta cierreAv">
            <h2>🔔 Proyectos listos para cerrar{cierreLista.length > 1 ? ' (' + cierreLista.length + ')' : ''}</h2>
            <div className="sub">Cumplen los 5 requisitos. El cierre es manual.</div>
            {cierreLista.map((p) => (
              <div className="cierreFila" key={p.id}>
                <div className="nom" onClick={() => abrirProyecto(p.id)}><b>{p.id}</b> · {p.nombre || '—'}
                  <small>{p.cliente || ''}{p.cliente ? ' · ' : ''}Material instalado · sin reportes abiertos · cotizaciones resueltas · {sinFact[p.id] ? 'pagado en efectivo' : 'factura pagada'}</small></div>
                <button className="btn pri" type="button" onClick={() => setCierreDlg({ id: p.id, nombre: p.nombre || '', desde: 'lista', err: '', enviando: false })}>Cerrar proyecto</button>
              </div>
            ))}
          </div>
        )}
        <div className="tarjeta" style={{ marginBottom: 0 }}>
          <div className="buscador">
            <span className="lupa">⌕</span>
            <input id="q" type="text" autoComplete="off" placeholder="Buscar por nombre, cliente o folio…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="filtros">
            {fArr.map((d) => (
              <button key={d[0]} type="button" className="filtro" aria-pressed={FILTRO === d[0]} onClick={() => { setFILTRO(d[0]); quitaFiltroUrl(); }}>{d[1]}<span className="n">{d[2]}</span></button>
            ))}
          </div>
          <div className="listaDoc conDesliz">
            <div className="tablaWrap">
              <table>
                <thead><tr><Th o={ord} k="folio">Folio / Cotización</Th><Th o={ord} k="nombre">Proyecto</Th><Th o={ord} k="cliente" className="ocultaChico">Cliente</Th>
                  {VE_PRECIOS && <><Th o={ord} k="venta" className="num ocultaMini">Venta</Th><Th o={ord} k="avance" className="ocultaMini" style={{ minWidth: 160 }}>Comprado contra cotizado</Th></>}
                  <Th o={ord} k="estatus" className="ocultaChico">Estatus</Th></tr></thead>
                <tbody>
                  {!arr.length ? (
                    <tr><td colSpan={7}><div className="sinDatos"><span className="ic">🏗️</span><b>Sin resultados</b></div></td></tr>
                  ) : arr.map((p) => {
                    const est = p.estatus || 'Abierto';
                    const clsEst = est === 'Archivado' ? 'gris' : est === 'Cerrado' ? 'ok' : /cierre/i.test(est) ? 'ojo' : 'info';
                    return (
                      <tr className="clic" key={p.id} onClick={() => abrirProyecto(p.id)}>
                        <td><span className="folio">{p.id}</span>{(p.cotFolios || []).length ? <div className="sub2">{p.cotFolios.join(', ')}</div> : null}</td>
                        <td>{p.nombre}{Number(p.excluir_tablero) ? <BadgeHistorico /> : null}<div className="sub2">{p.responsable || ''}</div></td>
                        <td className="ocultaChico">{p.cliente}</td>
                        {VE_PRECIOS && <>
                          <td className="num ocultaMini">{pesos(p.meta && p.meta.venta)}</td>
                          <td className="ocultaMini"><DifBarra cot={p.meta && p.meta.costoMaterial} comp={p.comprado && p.comprado.importe} impacto={null} /></td>
                        </>}
                        <td className="ocultaChico"><span className={'pill ' + clsEst}>{est}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  function tarjetaNas() {
    const s = nasEst, r = nasPend;
    let cuerpo;
    if (!s) cuerpo = <div className="cuerpoN" style={{ color: 'var(--texto-3)', fontSize: 12 }}>Revisando…</div>;
    else if (s.error) cuerpo = <div className="cuerpoN" style={{ color: 'var(--texto-3)', fontSize: 12 }}>{s.error}</div>;
    else {
      const btnCrear = <button className="nasBtn pri" type="button" disabled={nasCreando} onClick={nasCrearDesdeProyecto}>Crear carpeta</button>;
      let h;
      if (!s.montado) {
        h = <><div className="aviso">⚠ No se pudo revisar: el NAS no respondió. El proyecto no se afecta.</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="nasBtn pri" type="button" onClick={() => cargaNas(PROY.id)}>Reintentar</button></div></>;
      } else if (s.carpeta && s.existe) {
        h = <>
          <div className="path"><code title={s.rutaWin}>{s.rutaWin}</code>
            <button className="nasBtn" type="button" onClick={() => nasCopiar(s.rutaWin)}><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>Copiar ruta</button></div>
          <div className="subs">{(s.subs || []).map((x) => {
            const n = r && r.porGrupo ? r.porGrupo[x.nombre] : 0;
            return <div key={x.nombre}><span><Fold />{x.nombre}</span><small>{x.archivos == null ? '—' : x.archivos ? x.archivos + ' archivo' + (x.archivos === 1 ? '' : 's') : '—'}{n ? <b className="nasPend">{n} por mandar</b> : null}</small></div>;
          })}</div>
          {r && (r.total || r.docs.length) ? (
            <div className="nasDer">{r.total
              ? <button className="nasBtn pri" type="button" onClick={nasMAbre}><svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>Mandar documentos al NAS ({r.total})</button>
              : <span className="nasAlDia">✓ Reportes, compras, salidas y facturas al día en el NAS</span>}</div>
          ) : r ? <div className="nasDer" /> : null}
          <div className="nota">El navegador no puede abrir el Explorador de Windows: “Copiar ruta” y la pegas en el Explorador.</div>
        </>;
      } else if (s.carpeta && !s.existe) {
        h = <><div className="aviso">⚠ No encuentro la carpeta que tenía guardada (¿la movieron o le cambiaron el nombre?):<br />{s.rutaWin}</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>{btnCrear}</div></>;
      } else {
        h = <><div style={{ fontSize: 12.5, color: 'var(--texto-2)', marginBottom: 10 }}>Este proyecto aún no tiene carpeta en el NAS.</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>{btnCrear}</div></>;
      }
      cuerpo = <div className="cuerpoN">{h}</div>;
    }
    return (
      <div id="nasTarj" className="tarjeta" style={{ marginTop: 18 }}>
        <h3 className="tituloTarj" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Fold />Carpeta en el NAS</h3>
        {cuerpo}
      </div>
    );
  }

  function vistaResumen() {
    const m = PROY.meta || {}, c = PROY.comprado || {};
    const est = PROY.estatus || 'Abierto';
    const clsEst = est === 'Cerrado' ? 'ok' : /cierre/i.test(est) ? 'ojo' : 'info';
    const utilReal = (m.venta || 0) - (c.importe || 0) - (m.costoServicio || 0);
    const difUtil = utilReal - (m.utilidad || 0);
    let estado = <div className="sinDatos">Cargando materiales…</div>;
    if (estObra && estObra.error) estado = <div className="sinDatos">Error al cargar materiales.</div>;
    else if (estObra && estObra.materiales) {
      const mats = estObra.materiales;
      const res = (x) => x.instalada + (x.devuelta || 0);
      estado = (
        <div className="scrollx" style={{ padding: 0 }}><table style={{ minWidth: 0 }}><tbody>
          <tr><td>Materiales referenciados</td><td className="num">{mats.length}</td></tr>
          <tr><td>Ya instalados por completo</td><td className="num"><span className="pill ok">{mats.filter((x) => x.cotizada > 0 && res(x) >= x.cotizada).length}</span></td></tr>
          <tr><td>En proceso</td><td className="num"><span className="pill ojo">{mats.filter((x) => res(x) > 0 && res(x) < (x.cotizada || x.comprada)).length}</span></td></tr>
          <tr><td>Sin comprar todavía</td><td className="num"><span className="pill mal">{mats.filter((x) => x.comprada === 0 && x.cotizada > 0).length}</span></td></tr>
          <tr><td>Con material adicional</td><td className="num"><span className="pill ojo">{mats.filter((x) => x.adicional > 0).length}</span></td></tr>
        </tbody></table></div>
      );
    }
    return (
      <div>
        <div className="kpis">
          <div className="kpi"><div className="et">Estatus</div><div className="nu" style={{ fontSize: 18, paddingTop: 4 }}><span className={'pill ' + clsEst} style={{ fontSize: 13 }}>{est}</span></div><div className="pie">desde {dia(PROY.fecha_inicio)}</div></div>
          <div className="kpi"><div className="et">Cotizaciones</div><div className="nu">{m.cotizaciones}</div><div className="pie">autorizada{m.cotizaciones !== 1 ? 's' : ''}</div></div>
          <div className="kpi"><div className="et">Compras</div><div className="nu">{c.renglones || 0}</div><div className="pie">renglones de entrada</div></div>
          <div className="kpi"><div className="et">Reportes de servicio</div><div className="nu">{kpiRep ? kpiRep.v : '…'}</div><div className="pie">{kpiRep ? kpiRep.pie : 'cargando'}</div></div>
        </div>
        {VE_PRECIOS && (
          <div className="dosCol">
            <div className="tarjeta"><h3 className="tituloTarj">Resumen económico</h3><div className="scrollx"><table style={{ minWidth: 0 }}>
              <thead><tr><th>Concepto</th><th className="num">Cotizado</th><th className="num">Real</th><th className="num">Diferencia</th></tr></thead><tbody>
                <tr><td>Material</td><td className="num">{pesos(m.costoMaterial)}</td><td className="num">{pesos(c.importe)}</td><td className="num"><DifBarra cot={m.costoMaterial} comp={c.importe} impacto={null} chico /></td></tr>
                <tr><td>Mano de obra</td><td className="num">{pesos(m.costoServicio || 0)}</td><td className="num">—</td><td className="num"><span className="pill gris">no se compra</span></td></tr>
                <tr><td><b>Venta</b>{m.usdEstimado ? <><br /><small style={{ color: 'var(--texto-3)' }}>incluye dólares a tipo de cambio estimado</small></> : null}</td><td className="num"><b>{pesos(m.venta)}</b></td><td className="num">—</td><td className="num"></td></tr>
                <tr><td><b>Utilidad esperada</b></td><td className="num"><b>{pesos(m.utilidad)}</b></td><td className="num">{pesos(utilReal)}</td>
                  <td className="num"><span className={'pill ' + colorDesfase(-difUtil)}>{(difUtil >= 0 ? '+' : '') + pesos(difUtil)}</span></td></tr>
              </tbody></table></div></div>
            <div className="tarjeta"><h3 className="tituloTarj">Estado de la obra</h3>{estado}</div>
          </div>
        )}
        {PROY.notas ? (
          <div className="tarjeta" style={{ marginTop: 18 }}><h3 className="tituloTarj">Notas</h3>
            <div style={{ padding: '14px 18px', fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{PROY.notas}</div></div>
        ) : null}
        {tarjetaNas()}
      </div>
    );
  }

  function vistaMateriales() {
    const d = datMat;
    if (!d) return <div className="sinDatos">Cargando materiales…</div>;
    if (d.error) return <div className="sinDatos">{d.error}</div>;
    if (!d.materiales || !d.materiales.length) return <div className="sinDatos"><span className="ic">📦</span>Este proyecto no tiene materiales referenciados.</div>;
    const mats = d.materiales;
    return (
      <div className="tarjeta"><h3 className="tituloTarj">Avance por material <span style={{ fontWeight: 400, color: 'var(--texto-3)', fontSize: 12.5 }}>· {mats.length} materiales</span></h3>
        <div className="scrollx"><table><thead><tr><th>Material</th><th className="num">Cotizado</th><th className="num">Comprado</th><th className="num">Instalado</th><th style={{ width: 170 }}>Avance</th><th className="num">Falta</th></tr></thead><tbody>
          {mats.map((m) => {
            const meta = m.cotizada > 0 ? m.cotizada : m.comprada;
            /* Resuelto = lo instalado + lo devuelto al almacén, para que el avance cierre en 100%. */
            const resuelto = (m.instalada || 0) + (m.devuelta || 0);
            const pct = meta > 0 ? Math.min(100, Math.round(resuelto * 100 / meta)) : 0;
            const color = pct >= 100 ? 'var(--verde)' : pct > 0 ? 'var(--naranja)' : 'var(--rojo)';
            let faltaH;
            if (m.comprada === 0 && m.cotizada > 0 && m.devuelta === 0) faltaH = <span className="pill mal">sin comprar</span>;
            else if (m.pendiente <= 0) faltaH = <span className="pill ok">listo</span>;
            else faltaH = String(m.pendiente);
            const abrible = m.comprada > 0;
            const det = detOE[m.id] || {};
            let detH = null;
            if (abrible && det.abierto) {
              let inner;
              if (det.err) inner = <div className="sinDatos" style={{ padding: 10 }}>{det.err}</div>;
              else if (!det.datos) inner = <div className="sinDatos" style={{ padding: 10 }}>Cargando órdenes…</div>;
              else if (!det.datos.ordenes || !det.datos.ordenes.length) inner = <div className="sinDatos" style={{ padding: 10 }}>Sin órdenes de entrada registradas.</div>;
              else inner = (
                <div style={{ padding: '8px 10px' }}><table><thead><tr><th>Orden</th><th className="ocultaChico">Fecha</th><th>Proveedor</th><th className="num">Cantidad</th></tr></thead><tbody>
                  {det.datos.ordenes.map((o) => {
                    const subs = (o.renglones || []).filter((r) => r.esSustituto);
                    return (
                      <tr key={o.orden}>
                        <td><a className="oe" href={urlConToken('/descargar/orden/entradas/' + encodeURIComponent(o.orden))} target="_blank" rel="noopener noreferrer">{o.orden}</a>
                          {subs.length ? <><br /><span className="subst">incluye sustituto: {subs.map((r) => r.material).join(', ')}</span></> : null}</td>
                        <td className="fecha ocultaChico">{dia(o.fecha)}</td>
                        <td>{o.proveedor || '—'}</td>
                        <td className="num">{o.cantidad} {o.unidad || ''}</td>
                      </tr>
                    );
                  })}
                </tbody></table></div>
              );
              detH = <tr key={m.id + '_det'}><td colSpan={6} className="detOE">{inner}</td></tr>;
            }
            return [
              <tr key={m.id} className={abrible ? 'clic' : undefined} onClick={abrible ? () => toggleMat(m.id) : undefined}>
                <td>{abrible && <><span className={'verMas' + (det.abierto ? ' abierto' : '')}>▸</span> </>}{m.nombre}
                  {m.adicional > 0 && <><br /><span className="pill ojo">adicional: {m.adicional}</span></>}
                  {m.devuelta > 0 && <><br /><span className="pill gris">devuelto: {m.devuelta}</span></>}</td>
                <td className="num">{m.cotizada || '—'}</td>
                <td className="num">{m.comprada || '—'}</td>
                <td className="num">{m.instalada}</td>
                <td><div className="barra"><i style={{ width: pct + '%', background: color }} /></div></td>
                <td className="num">{faltaH}</td>
              </tr>,
              detH,
            ];
          })}
        </tbody></table></div></div>
    );
  }

  function vistaVisitas() {
    const t = datVis;
    if (!t) return <div className="sinDatos">Cargando visitas…</div>;
    if (t.error) return <div className="sinDatos">{t.error}</div>;
    if (!t.filas || !t.filas.length) return <div className="sinDatos"><span className="ic">📝</span>No hay reportes de servicio ligados a este proyecto.</div>;
    return (
      <div className="tarjeta"><h3 className="tituloTarj">Visitas y horas <span style={{ fontWeight: 400, color: 'var(--texto-3)', fontSize: 12.5 }}>· {t.visitas} visitas · {horasNum(t.horas)} h</span></h3>
        <div className="scrollx"><table><thead><tr><th>Reporte</th><th className="ocultaChico">Fecha</th><th>Técnico</th><th className="ocultaMini">Tipo</th><th className="ocultaMini">Entrada</th><th className="ocultaMini">Salida</th><th className="num">Horas</th></tr></thead><tbody>
          {t.filas.map((v) => (
            <tr className="clic" key={v.folio} onClick={() => verRep(v.folio)}>
              <td><span className="folio">{v.folio}</span></td>
              <td className="fecha ocultaChico">{dia(v.fecha)}</td>
              <td>{v.tecnico}</td>
              <td className="ocultaMini">{v.tipo || ''}</td>
              <td className="ocultaMini">{v.horaInicio || '—'}</td>
              <td className="ocultaMini">{v.horaFin || '—'}</td>
              <td className="num">{v.horas != null ? Number(v.horas).toFixed(1) : '—'}</td>
            </tr>
          ))}
        </tbody></table></div>
        {t.sinHora > 0 && <div className="notaPie">{t.sinHora} reporte(s) sin hora de entrada/salida. Cuentan como visita, no como tiempo.</div>}
        <div className="notaPie">Las horas de trabajo nunca se convierten a pesos: no existe tarifa por hora en ninguna tabla.</div>
      </div>
    );
  }

  /* pendientes-compras-v1 — Pendientes por comprar (alternativa A) */
  function bloquePendientes(d) {
    const cot = (d.filas || []).filter((r) => r.cantCotizada > 0);
    if (!cot.length) return null;
    const cantP = (r) => (r.cantPendiente != null ? r.cantPendiente : Math.max(0, (r.cantCotizada || 0) - (r.cantComprada || 0)));
    const montoP = (r) => (r.pendiente != null ? r.pendiente : cantP(r) * (r.costoCotizado || 0));
    const pend = cot.filter((r) => cantP(r) > 0).sort((a, b) => montoP(b) - montoP(a));
    const totPend = d.pendienteComprar != null ? d.pendienteComprar : pend.reduce((a, r) => a + montoP(r), 0);
    const totCot = cot.reduce((a, r) => a + (r.importeCotizado != null ? r.importeCotizado : (r.cantCotizada || 0) * (r.costoCotizado || 0)), 0);
    const avance = totCot > 0 ? Math.max(0, Math.min(100, Math.round((1 - totPend / totCot) * 100))) : 0;
    const lista = cmpVer === 'todos' ? pend.concat(cot.filter((r) => cantP(r) <= 0)) : pend;
    return (
      <>
        <div className="kpis">
          <div className="kpi"><div className="et">Pendiente por comprar</div><div className="nu" style={{ color: totPend > 0 ? 'var(--ambar)' : 'var(--verde)' }}>{pesos(totPend)}</div><div className="pie">valuado al costo cotizado</div></div>
          <div className="kpi"><div className="et">Materiales con faltante</div><div className="nu">{pend.length} <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--texto-3)' }}>de {cot.length}</span></div><div className="pie">cotizados en este proyecto</div></div>
          <div className="kpi"><div className="et">Avance de compras</div><div className="pcFila" style={{ marginTop: 10 }}><div className={'pcBarra' + (avance >= 100 ? ' ok' : '')} style={{ flexGrow: 1 }}><i style={{ width: avance + '%' }} /></div><div className="nu" style={{ marginTop: 0, fontSize: 20 }}>{avance}%</div></div></div>
        </div>
        <div className="tarjeta pcTarj">
          <div className="pcCab" style={{ padding: '14px 18px 12px' }}><h3 className="tituloTarj" style={{ padding: 0, margin: 0 }}>Pendientes por comprar</h3>
            <div className="filtros">
              <button type="button" className="filtro" aria-pressed={cmpVer !== 'todos'} onClick={() => setCmpVer('pend')}>Solo pendientes<span className="n">{pend.length}</span></button>
              <button type="button" className="filtro" aria-pressed={cmpVer === 'todos'} onClick={() => setCmpVer('todos')}>Todos<span className="n">{cot.length}</span></button>
            </div></div>
          {!lista.length ? <div className="sinDatos" style={{ padding: '26px 20px' }}><span className="pill ok">Todo lo cotizado ya se compró</span></div> : (
            <>
              <div className="scrollx"><table style={{ minWidth: 640 }}><thead><tr><th>Material</th><th className="num">Cotiz.</th><th className="num">Comprado</th><th className="num">Pendiente</th><th>Avance</th><th className="num">Monto pend.</th></tr></thead><tbody>
                {lista.map((r, i) => {
                  const cp = cantP(r), comp = r.cantComprada || 0;
                  const pct = r.cantCotizada > 0 ? Math.max(0, Math.min(100, Math.round((r.cantCotizada - cp) * 100 / r.cantCotizada))) : 0;
                  const chip = cp <= 0 ? <span className="pill ok">Completo</span> : comp <= 0 ? <span className="pill mal">Sin comprar</span> : <span className="pill ojo">Parcial</span>;
                  return (
                    <tr key={r.idMaterial || i}>
                      <td>{r.descripcion}{r.unidad ? <div className="pcSub">{r.unidad}</div> : null}{r.sustitutos && r.sustitutos.length ? <div className="pcSub">cubierto por: {r.sustitutos.map((x) => x.nombre).join(', ')}</div> : null}</td>
                      <td className="num">{r.cantCotizada}</td><td className="num">{comp || '—'}</td>
                      <td className="num"><b>{cp > 0 ? cp : '—'}</b></td>
                      <td><div className="pcFila"><div className={'pcBarra' + (cp <= 0 ? ' ok' : '')} style={{ flexGrow: 1 }}><i style={{ width: pct + '%' }} /></div>{chip}</div></td>
                      <td className="num"><b>{cp > 0 ? pesos(montoP(r)) : '—'}</b></td>
                    </tr>
                  );
                })}
              </tbody></table></div>
              <div className="notaPie">Pendiente = cotizado menos lo ya comprado para este proyecto. La mano de obra no se compra, por eso no aparece aquí.</div>
            </>
          )}
        </div>
      </>
    );
  }

  function vistaCompras() {
    const d = datCmp;
    if (!d) return <div className="sinDatos">Cargando comparativo…</div>;
    if (d.error) return <div className="sinDatos">{d.error}</div>;
    if (!d.filas || !d.filas.length) return <div className="sinDatos"><span className="ic">🛒</span>Sin materiales cotizados ni comprados para este proyecto.</div>;
    const ra = d.reportesAdicionales || [];
    return (
      <>
        {bloquePendientes(d)}
        <div className="tarjeta"><h3 className="tituloTarj" style={{ padding: '14px 18px 12px', margin: 0 }}>Comparativo cotizado vs comprado</h3>
          <div className="scrollx"><table style={{ minWidth: 700 }}><thead><tr><th>Material</th><th className="num">Cant. Cot.</th><th className="num">Cant. Comp.</th><th className="num">Costo Cot.</th><th className="num">Costo Real</th><th className="num">Impacto</th></tr></thead><tbody>
            {d.filas.map((r, i) => {
              const ad = r.noCotizado && r.adicional ? r.adicional : null;   /* proyecto-adicional-compras-v1 */
              const pills = [];
              if (r.noCotizado) pills.push(ad ? <span key="nc" className="pill info">{'ADICIONAL · ' + ad.cot + ' · ' + String(ad.estatus).toUpperCase()}</span> : <span key="nc" className="pill ojo">no cotizado</span>);
              if (r.noComprado) pills.push(<span key="ncp" className="pill gris">sin comprar</span>);
              if (r.sinCosto > 0) pills.push(<span key="sc" className="pill ojo">{r.sinCosto} sin costo</span>);
              return (
                <tr key={(r.idMaterial || '') + '_' + i}>
                  <td>{r.descripcion}
                    {pills.length ? <><br />{pills.map((p, j) => <span key={j}>{j ? ' ' : ''}{p}</span>)}</> : null}
                    {r.noCotizado && (ad ? <>
                      {ad.motivo ? <div style={{ fontSize: 11.5, color: 'var(--texto-3,#8a8f94)', marginTop: 4 }}>{ad.motivo}</div> : null}
                      {ad.estatus === 'Borrador' ? <a className="linkQuita" onClick={() => setAdic({ modo: 'quitar', idMat: r.idMaterial, err: '', enviando: false })}>quitar de adicionales</a> : null}
                    </> : <>
                      <br /><button type="button" className="btnMini" onClick={() => abrirVincular(r.idMaterial)}>🔗 Vincular a cotizado</button>
                      {r.puedeAdicional ? <> <button type="button" className="btnMini" style={{ borderColor: '#F98419', color: '#c2570c' }} onClick={() => adicAbrir(r.idMaterial, 'OE')}>➕ Adicional</button></> : null}
                    </>)}
                    {r.sustitutos && r.sustitutos.length ? <><br /><span className="pill info">cubierto por: {r.sustitutos.map((s) => s.nombre).join(', ')}</span>
                      {r.sustitutos.map((s) => <span key={s.id}> <a className="linkQuita" onClick={() => desvincular(s.id)}>quitar</a></span>)}</> : null}
                  </td>
                  <td className="num">{r.cantCotizada || '—'}</td>
                  <td className="num">{r.cantComprada || '—'}</td>
                  <td className="num">{pesosC(r.costoCotizado)}</td>
                  <td className="num">{pesosC(r.costoReal)}</td>
                  <td className="num">{ad ? <span className="pill gris">aparte</span> : <span className={'pill ' + colorDesfase(r.impactoPrecio)}>{(r.impactoPrecio > 0 ? '+' : '') + pesos(r.impactoPrecio)}</span>}</td>
                </tr>
              );
            })}
          </tbody></table></div>
          <div className="scrollx" style={{ borderTop: '2px solid var(--linea)' }}><table style={{ minWidth: 0 }}><tbody>
            <tr><td><b>Total cotizado</b></td><td className="num"><b>{pesos(d.totalCotizado)}</b></td></tr>
            <tr><td><b>Total comprado</b></td><td className="num"><b>{pesos(d.totalReal)}</b></td></tr>
            <tr><td><b>Impacto precio</b></td><td className="num"><span className={'pill ' + colorDesfase(d.impactoPrecio)}>{(d.impactoPrecio > 0 ? '+' : '') + pesos(d.impactoPrecio)}</span></td></tr>
            {d.adicionalesAparte > 0 && <tr><td><b>Adicionales (en cotización aparte)</b><div style={{ fontSize: 11.5, color: 'var(--texto-3,#8a8f94)' }}>no cuentan como sobrecosto</div></td><td className="num"><b>{pesos(d.adicionalesAparte)}</b></td></tr>}
            {d.pendienteComprar > 0 && <tr><td>Pendiente de comprar</td><td className="num">{pesos(d.pendienteComprar)}</td></tr>}
            {d.renglonesSinCosto > 0 && <tr><td>Renglones sin costo</td><td className="num"><span className="pill ojo">{d.renglonesSinCosto}</span></td></tr>}
          </tbody></table></div>
          {d.costoServicio > 0 && <div className="notaPie">Mano de obra cotizada: {pesos(d.costoServicio)} (venta: {pesos(d.ventaServicio)}). No se compra, por eso no cuenta en el sobrecosto.</div>}
        </div>
        {ra.length > 0 && (
          <div className="tarjeta" style={{ marginTop: 14 }}><h3 className="tituloTarj" style={{ padding: '14px 18px 4px', margin: 0 }}>Instalado como adicional en reportes</h3>
            <div style={{ padding: '0 18px 10px', fontSize: 12, color: 'var(--texto-3,#8a8f94)' }}>Lo que los técnicos declararon adicional en un reporte de este proyecto. Agrégalo a la cotización de adicionales.</div>
            <div className="scrollx"><table style={{ minWidth: 640 }}><thead><tr><th>Material</th><th>Reporte</th><th className="num">Cantidad</th><th></th></tr></thead><tbody>
              {ra.map((x, ix) => (
                <tr key={ix}><td>{x.nombre}{x.enCatalogo ? null : <><br /><span className="pill ojo">no está en el catálogo</span></>}</td><td>{x.folios || ''}</td><td className="num">{x.cantidad} {x.unidad || ''}</td>
                  <td className="num">{x.enCatalogo
                    ? <button type="button" className="btnMini" style={{ borderColor: '#F98419', color: '#c2570c' }} onClick={() => adicAbrir(ix, 'REP')}>➕ Adicional</button>
                    : <button type="button" className="btnMini" onClick={() => setAdic({ modo: 'alta' })}>Dar de alta en catálogo</button>}</td></tr>
              ))}
            </tbody></table></div></div>
        )}
      </>
    );
  }

  function vistaCotizaciones() {
    const cots = PROY.cotizaciones || [];
    if (!cots.length) return <div className="sinDatos"><span className="ic">🧾</span>Sin cotizaciones ligadas.</div>;
    /* proyecto-adicional-v1: resumen original + adicionales (solo con precios y una sola moneda) */
    const aut = cots.filter((c) => c.estatus === 'Autorizada');
    const nAd = aut.filter((c) => c.es_adicional);
    let resAdic = null;
    if (nAd.length && VE_PRECIOS) {
      const mon = {}; aut.forEach((c) => { mon[c.moneda || 'MXN'] = 1; });
      if (Object.keys(mon).length === 1) {
        const suma = (a) => a.reduce((s, c) => s + (Number(c.subtotal) || 0), 0);
        const o = suma(aut.filter((c) => !c.es_adicional)), a = suma(nAd), ref = aut[0];
        resAdic = (
          <div className="resAdic"><div>Original<b><Cmon c={ref} n={o} /></b></div>
            <div>Adicionales ({nAd.length})<b>+ <Cmon c={ref} n={a} /></b></div>
            <div>Total del proyecto<b><Cmon c={ref} n={o + a} /></b></div></div>
        );
      }
    }
    return (
      <div className="tarjeta"><h3 className="tituloTarj">Cotizaciones del proyecto</h3>
        <div className="scrollx"><table><thead><tr><th>Folio</th><th className="ocultaChico">Fecha</th><th>Descripción</th>
          {VE_PRECIOS && <><th className="num">Venta</th><th className="num">Utilidad</th></>}<th>Estatus</th></tr></thead><tbody>
          {cots.map((c) => (
            <tr className="clic" key={c.id} onClick={() => verCot(c.id)}>
              <td><span className="folio">{c.id}</span>{c.es_adicional ? <span className="pillAdic">ADICIONAL</span> : null}</td>
              <td className="fecha ocultaChico">{dia(c.fecha)}</td>
              <td>{c.descripcion || ''}</td>
              {VE_PRECIOS && <><td className="num"><Cmon c={c} n={c.subtotal} /></td><td className="num"><Cmon c={c} n={c.utilidad} /></td></>}
              <td><span className={'pill ' + clsEstCot(c.estatus)}>{c.estatus}</span></td>
            </tr>
          ))}
        </tbody></table></div>
        {resAdic}
      </div>
    );
  }

  function etiquetaPago(p) {
    if (!p || !p.estado || p.estado === 'Pendiente') return <span className="pill mal">Pendiente</span>;
    if (p.estado === 'Parcial') return <span className="pill ojo">Parcial · {(p.moneda === 'USD' ? 'US$' : '$') + Number(p.monto || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>;
    return <span className="pill ok">Pagada{p.fecha ? ' · ' + dia(p.fecha) : ''}</span>;
  }

  function cajaTc(x, c) {
    const mf = x.monedaFact, mc = x.monedaCot, tot = c ? c.total : 0;
    const pctEq = tot > 0 ? Math.round(x.equiv * 10000 / tot) / 100 : 0;
    return (
      <div className="fmtcCaja"><div className="fmtcTit">Factura en {nomMon(mf)} de una cotización en {nomMon(mc)}</div>
        <div className="meta" style={{ marginTop: 4, lineHeight: 1.5 }}>El XML dice que esta factura es en <b>{mf}</b> y la cotización {admF.cot} está en <b>{mc}</b>. Indica el tipo de cambio con que se facturó, para saber cuánto de la cotización ya se cubrió.</div>
        <div className="fmtcFila"><label className="meta" htmlFor="fmtcTc"><b>Tipo de cambio de la factura</b></label>
          <input id="fmtcTc" key={'tc' + x.tc} className="admCtl" type="number" min="0" step="0.0001" defaultValue={x.tc} style={{ width: 110 }}
            onBlur={(e) => { if (String(e.target.value) !== String(x.tc)) fmtcTc(e.target.value); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }} />
          {x.tcCot > 0 && Math.abs(x.tcCot - x.tc) > 0.00005 ? <button type="button" className="btn sec fmtcBtn" onClick={() => fmtcTc(x.tcCot)}>Usar el de la cotización ({tcTxt(x.tcCot)})</button> : null}
          {admF.tcMan && Math.abs(x.tcSug - x.tc) > 0.00005 ? <button type="button" className="btn sec fmtcBtn" onClick={() => fmtcTc('')}>Volver al calculado ({tcTxt(x.tcSug)})</button> : null}</div>
        <div className="meta" style={{ marginTop: 6 }}>{admF.tcMan ? 'Tipo de cambio capturado.' : 'Lo calculé con el total de la factura y el ' + x.pct + '% esperado de la cotización.'} Si se facturó con otro tipo de cambio (el del DOF de ese día, por ejemplo), cámbialo.</div>
        <div className="fmtcCuenta"><div><small>FACTURA</small><b>{fmtM(x.total, mf)} {mf}</b></div><div className="op">{mc === 'USD' ? '÷ ' : '× '}{tcTxt(x.tc)} =</div>
          <div><small>EQUIVALE A</small><b>{fmtM(x.equiv, mc)}</b></div>
          <div className="ult"><small>DE LA COTIZACIÓN</small><b>{pctEq.toFixed(2)}%</b> de {fmtM(tot, mc)}</div></div>
      </div>
    );
  }

  function vistaAdmin() {
    if (admEst === 'cargando' || !ADM) return <div className="sinDatos">{admEst && admEst !== 'cargando' ? admEst : 'Cargando…'}</div>;
    if (admEst) return <div className="sinDatos">{admEst}</div>;
    const cots = ADM.cotizaciones || [];
    if (!cots.length) return <div className="sinDatos"><span className="ic">🧾</span>Este proyecto no tiene cotizaciones autorizadas.</div>;
    const c = admSelDe(ADM, admF.cot);
    const MON = c.moneda === 'USD' ? 'USD' : 'MXN';
    const admFmt = (n) => fmtM(n, MON);
    const f = admF;
    const S = ADM.sinFactura, sfOn = !!(S && S.activo);
    /* pill */
    let pill = c.pendiente ? <span className="pill ojo">Pendiente</span> : <span className="pill ok">Factura registrada</span>;
    if (c.facturado > 0) pill = c.cerrada ? <span className="pill ok">Facturada al 100%</span> : <span className="pill ojo">Facturado {c.pctFact}% · falta {c.pctResta}%</span>;
    if (sfOn) pill = <span className="pill info">Sin factura · efectivo</span>;
    /* esperado / facturado */
    const docsC = (ADM.documentos || []).filter((x) => x.id_cotizacion === c.id);
    const cruzadaC = docsC.some((x) => String(x.moneda || 'MXN').toUpperCase() !== MON);
    let espEt, espV;
    if (!c.pendiente && docsC.length) {   /* administrativo-pct-real-v1 */
      const suma = docsC.reduce((s, x) => s + (x.total || 0), 0);
      const pctDeTipo = (t) => {
        t = String(t || '').toLowerCase();
        if (t.indexOf('total') >= 0) return 100;
        if (t.indexOf('anticipo') >= 0) return 70;
        const mm = t.match(/\((\d+(?:\.\d+)?)\s*%\)/); if (mm) return parseFloat(mm[1]);
        return c.total > 0 ? Math.round(suma * 10000 / c.total) / 100 : 0;
      };
      const pct = docsC.length === 1 ? pctDeTipo(docsC[0].tipo) : (c.total > 0 ? Math.round(suma * 10000 / c.total) / 100 : 0);
      espEt = 'FACTURADO · ' + pct + '%'; espV = admFmt(suma);
      if (cruzadaC) { espEt = 'FACTURADO · ' + c.pctFact + '%'; espV = admFmt(c.facturado); }   /* factura-moneda-tc-v1 */
    } else if (c.pendiente && f.tocado) {
      espEt = f.tipo === 'resto' ? 'FALTA POR FACTURAR · ' + f.pct + '%' : (f.tipo === 'anticipo' ? 'ANTICIPO ESPERADO' : 'ESPERADO') + ' · ' + f.pct + '%';
      espV = admFmt(f.tipo === 'resto' ? c.restante : (c.total || 0) * f.pct / 100);
    } else { espEt = 'ESPERADO · 70%'; espV = admFmt(c.anticipo); }
    const espMonto = f.tipo === 'resto' ? c.restante : (c.total || 0) * (Number(f.pct) || 0) / 100;
    const espMxn = c.moneda === 'USD' && c.tipo_cambio > 0 && c.pendiente;
    /* restante-real-v1: lo que de verdad falta por cobrar de la cotización = lo que falta por facturar
       + el saldo de las facturas ya emitidas (= total con IVA - pagado). Cada factura se lleva a la moneda
       de la cotización con su equivalente (total_equiv / total), igual que el avance de facturación. */
    const cent = (n) => Math.round((Number(n) || 0) * 100);
    let rrPagC = 0, rrSalC = 0;
    docsC.forEach((d) => {
      const tot = Number(d.total) || 0, mf = String(d.moneda || 'MXN').toUpperCase();
      const k = mf !== MON && d.total_equiv != null && tot > 0 ? Number(d.total_equiv) / tot : 1;
      const totC = cent(tot * k), pagC = Math.min(totC, cent(((d.pago && d.pago.monto) || 0) * k));
      rrPagC += pagC; rrSalC += Math.max(0, totC - pagC);
    });
    const rrPorFactC = Math.max(0, cent(c.restante));
    const rr = { porFact: rrPorFactC / 100, saldo: rrSalC / 100, pagado: rrPagC / 100, resta: (rrPorFactC + rrSalC) / 100 };
    /* aviso cuando ya no está pendiente */
    let etDocs = 'factura de anticipo';
    if (docsC.length) etDocs = docsC.length === 1 ? String(docsC[0].tipo || 'Factura').toLowerCase() : 'facturas (' + docsC.length + ')';
    const relabel = c.facturado > 0;
    const tipos = c.facturado > 0 && !c.cerrada
      ? [['resto', 'Finiquito (lo que falta · ' + c.pctResta + '%)'], ['otro', 'Otro porcentaje']]
      : [['anticipo', 'Anticipo (70%)'], ['total', 'Pago total (100%)'], ['otro', 'Otro porcentaje']];
    const x = f.lectura;
    const listo = !!(x && !x.duplicada && f.pdfB64 && (!x.avisos.length || f.conf)) && !f.guardando;
    const leyUsd = c.moneda === 'USD' ? <span> · <b>Cotización en USD</b>{c.tipo_cambio > 0 ? ' (TC de la cotización ' + tcTxt(c.tipo_cambio) + ')' : ''}</span> : null;
    const txtBarra = 'Facturado ' + admFmt(c.facturado) + ' de ' + admFmt(c.total) + ' (' + c.pctFact + '%)';
    /* sin factura */
    let sfH = null, sfPie = null;
    if (S) {
      const conPagos = sfOn && S.pagosPropia > 0, conPagosDuena = sfOn && S.pagosDuena > 0;
      const bloq = sfOn ? (conPagos || conPagosDuena) : !S.puede;
      let txt;
      if (sfOn) txt = <>{'Marcado' + (S.por ? ' por ' + S.por : '') + (S.fecha ? ' el ' + fechaDMA(S.fecha) : '') + '.'}
        {conPagos ? ' Ya hay pagos registrados en ' + S.cuentaPropia + ': no se puede desmarcar.'
          : conPagosDuena ? ' No se puede quitar la marca: la cotización de este proyecto se cobra en ' + S.cuentaDuena + ' y esa cuenta ya tiene pagos registrados. Si el cliente ahora quiere factura, revisa esa cuenta en Cobranza y anula los pagos que correspondan a este proyecto.' : ''}</>;
      else if (!S.puede) txt = 'No se puede marcar: este proyecto ya tiene facturas registradas.';
      else txt = <>Márcalo si el cliente paga sin factura. Ya no se pedirá factura para cerrar el proyecto: se pedirá que esté <b>pagado al 100%</b>. Se cobra el total con IVA.</>;
      sfH = <>
        <label className={'sinFact' + (sfOn ? ' on' : '')} style={bloq ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}>
          <input type="checkbox" checked={sfOn} disabled={bloq || sf.ocupado} onChange={(e) => sfCambia(e.target.checked)} />
          <div><b>Sin factura (pago en efectivo)</b><small>{txt}</small></div></label>
        {sf.err ? <div className="admAviso mal" style={{ margin: '-4px 0 10px' }}>{sf.err}</div> : null}
      </>;
      if (sfOn) {
        const ce = ADM.cobroEfectivo; let a, idc = '';
        if (ce && ce.modo === 'doble') { idc = ce.idCuenta; a = <div className="admAviso ojo"><b>{ce.mensaje || ''}</b></div>; }
        else if (ce && ce.modo === 'duena') {
          idc = ce.idCuenta;
          a = <div className="admAviso ok"><b>Este proyecto se cobra sin factura.</b> Su cotización se cobra en la cuenta <b>{ce.idCuenta}</b>, junto con lo demás de esa cuenta. Total de la cuenta{Number(ce.ivaPct) > 0 ? ' con IVA' : ' sin IVA'}: <b>{fmtM(ce.total, ce.moneda)}</b> · Pagado: <b>{fmtM(ce.pagado, ce.moneda)}</b> · Falta: <b>{fmtM(ce.saldo, ce.moneda)}</b></div>;
        } else if (ce) {
          idc = ce.idCuenta;
          a = <div className="admAviso ok"><b>Este proyecto se cobra sin factura.</b> Total a cobrar con IVA: <b>{fmtM(ce.total, ce.moneda)}</b> · Pagado: <b>{fmtM(ce.pagado, ce.moneda)}</b> · Falta: <b>{fmtM(ce.saldo, ce.moneda)}</b></div>;
        } else a = <div className="admAviso ojo"><b>Este proyecto se cobra sin factura.</b> Todavía no tiene cuenta en Cobranza: vuelve a abrir esta pestaña en un momento.</div>;
        sfPie = <>{a}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
            <button className="btn pri" type="button" onClick={() => navigate('/cobranza' + (idc ? '?cuenta=' + encodeURIComponent(idc) : ''))}>Registrar pago en Cobranza →</button>
            <span style={{ fontSize: 12, color: 'var(--texto-3)' }}>Para quitar la marca, desmarca la casilla (solo si después sí habrá factura).</span></div></>;
      }
    }
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start' }}>
        <div className="tarjeta" style={{ flex: '3 1 560px', padding: '22px 24px', margin: 0 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}><h3 className="tituloTarj" style={{ padding: 0 }}>Registrar factura</h3>{pill}</div>
          {sfH}
          {cots.length > 1 ? (
            <div style={{ marginTop: 10 }}><label className="meta">Cotización </label>
              <select value={c.id} onChange={(e) => setAdmF(nuevoAdmF(ADM, e.target.value))}>
                {cots.map((k) => <option key={k.id} value={k.id}>{k.id + (relabel ? (k.cerrada ? ' · facturada 100%' : k.facturado > 0 ? ' · facturado ' + k.pctFact + '%' : ' · pendiente') : (k.pendiente ? ' · pendiente' : ' · facturado'))}</option>)}
              </select>{leyUsd}</div>
          ) : <div className="meta" style={{ marginTop: 6 }}>{c.id} · {c.descripcion || ''}{leyUsd}</div>}
          {c.facturado > 0 && !sfOn && (
            <div style={{ margin: '14px 0 4px' }}><div style={{ height: 10, background: 'var(--linea)', borderRadius: 6, overflow: 'hidden' }}><div style={{ width: Math.min(100, c.cerrada ? 100 : c.pctFact) + '%', height: '100%', background: 'var(--naranja)' }} /></div>
              <div className="meta" style={{ marginTop: 6 }}>{c.cerrada ? txtBarra : txtBarra + ' · Falta ' + admFmt(c.restante) + ' (' + c.pctResta + '%)'}</div></div>
          )}
          {!c.pendiente ? (
            <div className="admAviso ok" style={{ marginTop: 14 }}>{c.facturado > 0 && c.cerrada
              ? <><b>Esta cotización ya está facturada al 100%.</b> Ya no se pueden subir más facturas. Si hay trabajo extra, agrégalo como adicional (cotización nueva) y se factura aparte.</>
              : <><b>Esta cotización ya tiene su {etDocs}</b> ({admFmt(c.facturado)}). Puedes consultarla a la derecha.</>}</div>
          ) : !sfOn ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginTop: 14 }}><label className="meta" htmlFor="admTipo"><b>Tipo de factura</b></label>
                <select id="admTipo" className="admCtl" value={f.tipo} onChange={(e) => admTipo(e.target.value, f.pctTxt)}>{tipos.map((t) => <option key={t[0]} value={t[0]}>{t[1]}</option>)}</select>
                {f.tipo === 'otro' && <span><input className="admCtl" type="number" min="1" max="100" step="0.01" value={f.pctTxt} style={{ width: 90 }} onChange={(e) => admTipo('otro', e.target.value)} /> %</span>}</div>
              <div className="admGrid" style={{ marginTop: 14 }}>
                <div className="admBox"><div className="meta"><b>XML (CFDI)</b></div><div style={{ fontSize: 13, margin: '4px 0' }}>{f.xmlNom || 'Falta el XML'}</div>
                  <label className="btn sec admBtnArch" htmlFor="admXml" style={{ cursor: 'pointer', display: 'inline-block' }}>Elegir XML</label>
                  <input type="file" id="admXml" accept=".xml,text/xml" style={{ display: 'none' }} onChange={(e) => { admXml(e.target.files[0]); e.target.value = ''; }} /></div>
                <div className="admBox"><div className="meta"><b>PDF</b></div><div style={{ fontSize: 13, margin: '4px 0' }}>{f.pdfNom || 'Falta el PDF'}</div>
                  <label className="btn sec admBtnArch" htmlFor="admPdf" style={{ cursor: 'pointer', display: 'inline-block' }}>Elegir PDF</label>
                  <input type="file" id="admPdf" accept=".pdf,application/pdf" style={{ display: 'none' }} onChange={(e) => { admPdf(e.target.files[0]); e.target.value = ''; }} /></div>
              </div>
              <div>
                {f.leyendo ? <div className="meta">Leyendo el XML…</div>
                  : f.leerErr ? <div className="admAviso mal">{f.leerErr}</div>
                  : x ? (() => {
                    const mf = x.monedaFact || String(x.moneda || 'MXN').toUpperCase();
                    const dd = (t, v, st) => <div style={st}><small>{t}</small><b>{v}</b></div>;
                    return <>
                      <div className="admDatos"><div style={{ flex: '1 1 100%', borderTop: 'none', background: 'var(--sup-2)' }}><small>DATOS LEÍDOS DEL XML</small></div>
                        {dd('UUID', x.uuid)}{dd('Serie y folio', (x.serie || '') + (x.serie && x.folio ? '-' : '') + (x.folio || '—'))}{dd('Fecha', dia(x.fecha))}{dd('RFC receptor', x.rfc)}
                        {dd('Subtotal', fmtM(x.subtotal, mf))}{dd('IVA', fmtM(x.iva, mf))}{dd('Total', fmtM(x.total, mf))}
                        {dd('Moneda', mf === 'USD' ? 'USD · dólares' : 'MXN · pesos', x.cruzada ? { background: 'rgba(37,99,235,.08)' } : undefined)}</div>
                      {x.cruzada ? cajaTc(x, c) : null}
                      {x.duplicada ? <div className="admAviso mal"><b>UUID repetido:</b> {x.duplicada}. No se puede guardar otra vez.</div>
                        : <div className="admAviso ok"><b>UUID nuevo:</b> no existe otra factura con este folio fiscal.</div>}
                      {x.avisos.length ? <div className="admAviso ojo">{x.avisos.join(' ')}<br /><label><input type="checkbox" checked={!!f.conf} onChange={(e) => setAdmF((g) => ({ ...g, conf: e.target.checked }))} /> Guardar de todos modos</label></div>
                        : <div className="admAviso ok"><b>Total correcto:</b> {(x.cruzada ? 'al tipo de cambio ' + tcTxt(x.tc) + ' equivale al ' : 'coincide con el ') + x.pct + '% de ' + f.cot}.</div>}
                    </>;
                  })()
                  : <div className="admDatos"><div style={{ flex: '1 1 100%', borderTop: 'none' }}><small>DATOS LEÍDOS DEL XML</small><span className="meta">Elige el XML y aquí aparecen UUID, folio, fecha, RFC, subtotal, IVA y total.</span></div></div>}
              </div>
              {f.errG ? <div className="admAviso mal">{f.errG}</div> : null}
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 14 }}>
                <button className="btn sec" type="button" onClick={() => { setAdmF(nuevoAdmF(ADM, c.id)); refrescaChk(PROY.id); }}>Cancelar</button>
                <button className="btn pri" type="button" disabled={!listo} onClick={admGuarda}>Guardar factura</button></div>
            </>
          ) : null}
          {sfPie}
        </div>
        <div style={{ flex: '1 1 280px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!sfOn && (
            <div className="tarjeta" style={{ padding: '18px 20px', margin: 0 }}><div className="meta">{espEt}</div>
              <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{espV}</div><div className="meta">de {admFmt(c.total)} con IVA</div>
              {espMxn ? <div className="meta fmtcEsp">Si se factura en pesos: ≈ <b>{fmtM(espMonto * c.tipo_cambio, 'MXN')} MXN</b> al TC de la cotización ({tcTxt(c.tipo_cambio)})</div> : null}
              <div className={'restReal' + (rr.resta <= 0 ? ' liq' : '')}><div className="meta">RESTANTE POR PAGAR REAL</div>
                <div className="rrCifra">{admFmt(rr.resta)}</div>
                <div className="rrLin">Pagado {admFmt(rr.pagado)} de {admFmt(c.total)} con IVA</div>
                <div className="rrLin">({admFmt(rr.porFact)} por facturar + {admFmt(rr.saldo)} saldo de factura)</div></div></div>
          )}
          <div className="tarjeta" style={{ padding: '18px 20px', margin: 0 }}><div style={{ fontWeight: 700, marginBottom: 8 }}>Ya guardadas</div>
            {!(ADM.documentos || []).length && <div className="meta">Aún no hay facturas guardadas para este proyecto.</div>}
            {(ADM.documentos || []).map((d) => {
              const k = cots.find((z) => z.id === d.id_cotizacion) || {}, mc = k.moneda === 'USD' ? 'USD' : 'MXN', mf = String(d.moneda || 'MXN').toUpperCase();
              const cruz = mf !== mc;
              const pctEq = k.total > 0 && d.total_equiv != null ? Math.round(d.total_equiv * 10000 / k.total) / 100 : null;
              const p = { ...(d.pago || {}), moneda: d.moneda };
              return (
                <div key={d.id} style={{ borderTop: '1px solid var(--linea)', padding: '10px 0', fontSize: 13 }}><b>{folioFact(d)}</b> · {d.id_cotizacion} · {d.tipo}
                  <div className="meta">{dia(d.fecha)} · {fmtM(d.total, mf)}{cruz ? <span className="pill info fmtcPill">{mf}</span> : null}</div>
                  {cruz ? <div className="meta">{d.tc_factura > 0 ? 'TC ' + tcTxt(d.tc_factura) + ' · equivale a ' + fmtM(d.total_equiv, mc) + (pctEq != null ? ' (' + pctEq + '%)' : '') : 'Sin tipo de cambio: captúralo con "Cambiar TC"'}</div> : null}
                  <div className="meta" style={{ fontFamily: 'monospace', fontSize: 10.5, wordBreak: 'break-all' }}>{d.uuid}</div>
                  <div className="cierrePago">{etiquetaPago(p)}{d.pago && d.pago.editable === false ? <span className="meta">Pagos en Cobranza</span> : <button className="btn sec" type="button" onClick={() => cierrePagoAbre(d.id)}>Estado de pago</button>}</div>
                  <div style={{ marginTop: 6, display: 'flex', gap: 6 }}>
                    <button className="btn sec" type="button" onClick={() => admBaja(d.id, 'pdf')}>PDF</button><button className="btn sec" type="button" onClick={() => admBaja(d.id, 'xml')}>XML</button>
                    {ADM.puedeQuitar ? <button className="btn sec" type="button" onClick={() => setQuitaDlg({ id: d.id, et: folioFact(d) })}>Quitar</button> : null}
                    {cruz ? <button className="btn sec" type="button" onClick={() => setTcDlg({ x: d, mc, mf, tc: d.tc_factura ? String(d.tc_factura) : '', err: '', enviando: false })}>Cambiar TC</button> : null}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="tarjeta" style={{ padding: '18px 20px', margin: 0 }}><div style={{ fontWeight: 700, marginBottom: 8 }}>Quién ve esto</div><div className="meta" style={{ lineHeight: 1.5 }}>Administración y Cobranza suben y consultan. Solo el administrador puede quitar una factura, y queda registrado. Los archivos se guardan en el servidor.</div></div>
        </div>
      </div>
    );
  }

  function vistaExp() {
    const cerrado = String(PROY.estatus || '').trim().toLowerCase() === 'cerrado';
    const ev = cierreEv && cierreEv.id === PROY.id && PROY.estatus !== 'Cerrado' && PROY.estatus !== 'Archivado' ? cierreEv : null;
    return (
      <div>
        {ev && (
          <div className="tarjeta cierreChk"><h2>Requisitos para cerrar</h2><div className="sub">{ev.listo ? 'Cumple todo: ya puede cerrarse.' : 'Cuando se cumplan los 5, aparece el aviso para cerrar.'}</div>
            {(ev.req || []).map((r, i) => <div key={i}><span className={r.ok ? 'si' : 'no'}>{r.ok ? '✔' : '✘'}</span> {r.txt}</div>)}
            <div style={{ height: 12 }} />
            {ev.listo && <div className="cierrePie"><button className="btn pri" type="button" onClick={() => setCierreDlg({ id: ev.id, nombre: ev.nombre || '', desde: 'exp', err: '', enviando: false })}>Cerrar proyecto</button></div>}
          </div>
        )}
        {editando && (
          <div className="tarjeta" style={{ marginBottom: 18 }}>
            <h3 className="tituloTarj">Editar proyecto</h3>
            <div className="editRow"><label>Nombre</label><input type="text" value={ed.nombre} onChange={(e) => setEd({ ...ed, nombre: up(e) })} /></div>
            <div className="editRow"><label>Dirección</label><input type="text" value={ed.direccion} onChange={(e) => setEd({ ...ed, direccion: up(e) })} /></div>
            <div className="editRow"><label>Responsable</label><input type="text" value={ed.responsable} onChange={(e) => setEd({ ...ed, responsable: up(e) })} /></div>
            <div className="editRow"><label>Estatus</label>
              <select value={ed.estatus} onChange={(e) => setEd({ ...ed, estatus: e.target.value })}>
                <option>Abierto</option><option>En proceso de cierre</option>{cerrado && <option>Cerrado</option>}<option>Archivado</option>
              </select>
              <div style={{ flexBasis: '100%', paddingLeft: 90, fontSize: 11.5, color: 'var(--texto-3)' }}>Para cerrar el proyecto usa el botón "Cerrar proyecto" cuando cumpla los requisitos.</div>
            </div>
            <div className="editRow"><label>Fecha fin</label><input type="date" value={ed.fechaFin} onChange={(e) => setEd({ ...ed, fechaFin: e.target.value })} /></div>
            <div className="editRow"><label>Notas</label><textarea value={ed.notas} onChange={(e) => setEd({ ...ed, notas: up(e) })} /></div>
            {/* proyecto-excluir-tablero-v1 */}
            <div className="editRow editHist"><label>Tablero</label>
              <label className="chkHist"><input type="checkbox" checked={!!ed.excluirTablero} onChange={(e) => setEd({ ...ed, excluirTablero: e.target.checked })} />
                <span>Histórico / fuera del Tablero</span></label>
              <div className="ayudaHist">No se suma en los KPIs, gráficas ni conteos del Tablero principal. En Proyectos, Administrativo, Cobranza, Almacén y Planos sigue funcionando igual.</div>
            </div>
            <div className="editRow"><label></label>
              <button className="btn pri" type="button" onClick={guardarEdicion}>Guardar</button>
              <button className="btn sec" type="button" onClick={cierraEditar}>Cancelar</button></div>
          </div>
        )}
        {TAB === 'resumen' && vistaResumen()}
        {TAB === 'materiales' && vistaMateriales()}
        {TAB === 'visitas' && vistaVisitas()}
        {TAB === 'compras' && vistaCompras()}
        {TAB === 'cotizaciones' && vistaCotizaciones()}
        {TAB === 'planos' && <ProyectoPlanos key={PROY.id} proy={PROY} />}
        {TAB === 'administrativo' && VE_ADM && vistaAdmin()}
      </div>
    );
  }

  /* ── ventanas ── */

  function ventanas() {
    const inpErr = { color: '#b42318', fontSize: 12.5 };
    return (
      <>
        {vinc && (
          <Ventana onCierra={() => setVinc(null)}>
            <h4>¿Qué material cotizado cubre este modelo?</h4>
            {vinc.pend.map((x) => (
              <button key={x.idMaterial} type="button" className="ovVincItem" onClick={(e) => { e.stopPropagation(); vincular(x.idMaterial, vinc.idSust); }}>
                <b>{x.descripcion}</b><br /><span style={{ color: '#8a8f94', fontSize: 12 }}>Cotizado: {x.cantCotizada || 0} {x.unidad || ''}</span></button>
            ))}
            <div style={{ padding: '12px 18px', textAlign: 'right' }}><button type="button" className="btnMini" onClick={() => setVinc(null)}>Cancelar</button></div>
          </Ventana>
        )}
        {adic && adic.modo === 'alta' && (
          <Ventana onCierra={() => setAdic(null)}>
            <h4>Este material no está en el catálogo</h4>
            <div style={{ padding: '14px 18px', fontSize: 13, lineHeight: 1.5 }}>Para agregarlo a la cotización de adicionales primero hay que darlo de alta en Almacén (catálogo de Productos). Cuando lo des de alta, regresa aquí y pulsa Actualizar.</div>
            <div style={{ padding: '12px 18px', textAlign: 'right' }}><button type="button" className="btnMini" onClick={() => setAdic(null)}>Cerrar</button> <button type="button" className="btnMini naranja" onClick={() => { window.open('/app/almacen?catalogo=1', '_blank'); setAdic(null); }}>Abrir Almacén</button></div>
          </Ventana>
        )}
        {adic && adic.modo === 'form' && (
          <Ventana onCierra={() => setAdic(null)}>
            <h4>Agregar a cotización de adicionales</h4>
            <div style={{ padding: '14px 18px 6px' }}><b>{adic.it.nombre}</b>
              <div style={{ color: 'var(--texto-3,#8a8f94)', fontSize: 12, margin: '3px 0 12px' }}>{adic.it.info}</div>
              <div style={{ display: 'flex', gap: 12 }}>
                <div style={{ flex: 1 }}><label style={{ fontSize: 12, fontWeight: 700 }}>Cantidad</label><input className="adInp" type="number" min="0" step="any" value={adic.cant} onChange={(e) => setAdic({ ...adic, cant: e.target.value })} /></div>
                <div style={{ flex: 1 }}><label style={{ fontSize: 12, fontWeight: 700 }}>Precio de venta (sin IVA, {adic.mon})</label><input className="adInp" type="number" min="0" step="any" value={adic.precio} onChange={(e) => setAdic({ ...adic, precio: e.target.value })} /></div>
              </div>
              <div style={{ fontSize: 12, color: 'var(--texto-3,#8a8f94)', marginTop: 8 }}>{adic.it.precio ? 'Sugerido del catálogo. Confírmalo o corrígelo; también lo puedes ajustar después dentro de la cotización.' : 'Este material no tiene precio en el catálogo: captúralo.'}</div>
              <label style={{ fontSize: 12, fontWeight: 700, display: 'block', marginTop: 12 }}>Motivo (opcional)</label>
              <input className="adInp" style={{ textTransform: 'uppercase' }} placeholder="POR EJEMPLO: EL CLIENTE PIDIÓ UN PUNTO EXTRA" value={adic.motivo} onChange={(e) => setAdic({ ...adic, motivo: up(e) })} />
              <div style={{ background: 'var(--naranja-suave)', border: '1px solid rgba(150,110,50,.26)', borderRadius: 10, padding: '10px 12px', marginTop: 12, fontSize: 12.5, lineHeight: 1.45, color: '#3a2a14' }}>
                {adic.cotAbierta ? <>Se agregará a la cotización de adicionales <b>{adic.cotAbierta}</b> (borrador).</>
                  : <>Se creará una cotización nueva de adicionales (borrador) del mismo cliente, ligada a <b>{PROY.id}</b>. Los siguientes adicionales se irán sumando a ella mientras siga en borrador.</>}</div>
              {adic.err ? <div style={{ ...inpErr, marginTop: 10 }}>{adic.err}</div> : null}
            </div>
            <div style={{ padding: '12px 18px', textAlign: 'right' }}><button type="button" className="btnMini" onClick={() => setAdic(null)}>Cancelar</button> <button type="button" className="btnMini naranja" disabled={adic.enviando} onClick={adicGuarda}>{adic.enviando ? 'Agregando…' : 'Agregar a adicionales'}</button></div>
          </Ventana>
        )}
        {adic && adic.modo === 'ok' && (
          <Ventana onCierra={() => setAdic(null)}>
            <h4>Agregado a {adic.r.idCotizacion} · ADICIONALES</h4>
            <div style={{ padding: '14px 18px 6px' }}><div style={{ fontSize: 13, lineHeight: 1.5 }}>{adic.r.material} × {adic.r.cantidad} quedó en la cotización de adicionales (borrador). Revisa el precio antes de enviarla al cliente.</div>
              <div style={{ fontWeight: 800, marginTop: 14 }}>¿Vas a agregar mano de obra a este adicional?</div></div>
            <div style={{ padding: '12px 18px', textAlign: 'right' }}><button type="button" className="btnMini" onClick={() => setAdic(null)}>No por ahora</button> <button type="button" className="btnMini naranja" onClick={() => { window.open('/app/cotizaciones?id=' + encodeURIComponent(adic.r.idCotizacion), '_blank'); setAdic(null); }}>Sí, abrir la cotización</button></div>
          </Ventana>
        )}
        {adic && adic.modo === 'quitar' && (
          <Ventana onCierra={() => setAdic(null)}>
            <h4>Quitar de adicionales</h4>
            <div style={{ padding: '14px 18px', fontSize: 13, lineHeight: 1.5 }}>El material sale de la cotización de adicionales (sigue en borrador) y vuelve a aparecer como no cotizado.</div>
            {adic.err ? <div style={{ ...inpErr, padding: '0 18px 8px' }}>{adic.err}</div> : null}
            <div style={{ padding: '12px 18px', textAlign: 'right' }}><button type="button" className="btnMini" onClick={() => setAdic(null)}>Cancelar</button> <button type="button" className="btnMini rojo" disabled={adic.enviando} onClick={() => adicQuitarOk(adic.idMat)}>Quitar</button></div>
          </Ventana>
        )}
        {cierreDlg && (
          <Ventana onCierra={() => setCierreDlg(null)}>
            <h4>Cerrar proyecto {cierreDlg.id}</h4>
            <div style={{ padding: '14px 18px', fontSize: 13, lineHeight: 1.5 }}>{cierreDlg.nombre}<br />Se marca como <b>Cerrado</b>. Su cuenta en Cobranza sigue con su saldo y sus pagos.</div>
            <div className="cierreErr">{cierreDlg.err}</div>
            <div className="cierrePie"><button className="btn sec" type="button" onClick={() => setCierreDlg(null)}>Cancelar</button>
              <button className="btn pri" type="button" disabled={cierreDlg.enviando} onClick={cierreHaz}>{cierreDlg.enviando ? 'Cerrando…' : 'Cerrar proyecto'}</button></div>
          </Ventana>
        )}
        {pagoDlg && (
          <Ventana onCierra={() => setPagoDlg(null)}>
            <h4>Estado de pago · {pagoDlg.et}</h4>
            <div style={{ padding: '8px 18px 0', fontSize: 12, color: 'var(--texto-2)' }}>Total {(pagoDlg.usd ? 'US$' : '$') + Number(pagoDlg.total || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}. Se registra como pago en la cuenta de Cobranza del proyecto.</div>
            <div className="cierreOpc">{['Pendiente', 'Parcial', 'Pagada'].map((e) => <button key={e} type="button" className={pagoDlg.estado === e ? 'sel' : ''} onClick={() => setPagoDlg({ ...pagoDlg, estado: e, err: '' })}>{e}</button>)}</div>
            <div>
              {pagoDlg.estado === 'Parcial' && <div className="cierreCampo"><label>Monto pagado</label><input className="admCtl" type="number" min="0" step="0.01" value={pagoDlg.monto} style={{ flex: 1 }} onChange={(e) => setPagoDlg({ ...pagoDlg, monto: e.target.value })} /></div>}
              {pagoDlg.estado !== 'Pendiente' && <div className="cierreCampo"><label>Fecha de pago</label><input className="admCtl" type="date" value={pagoDlg.fecha} style={{ flex: 1 }} onChange={(e) => setPagoDlg({ ...pagoDlg, fecha: e.target.value })} /></div>}
              {pagoDlg.estado !== 'Pendiente' && pagoDlg.usd && <div className="cierreCampo"><label>Tipo de cambio</label><input className="admCtl" type="number" min="0" step="0.0001" value={pagoDlg.tc} style={{ flex: 1 }} onChange={(e) => setPagoDlg({ ...pagoDlg, tc: e.target.value })} /></div>}
            </div>
            <div className="cierreErr">{pagoDlg.err}</div>
            <div className="cierrePie"><button className="btn sec" type="button" onClick={() => setPagoDlg(null)}>Cancelar</button><button className="btn pri" type="button" disabled={pagoDlg.enviando} onClick={cierrePagoGuarda}>Guardar</button></div>
          </Ventana>
        )}
        {tcDlg && (() => {
          const t = Number(tcDlg.tc), x = tcDlg.x;
          return (
            <Ventana onCierra={() => setTcDlg(null)}>
              <h4>Tipo de cambio · {folioFact(x)}</h4>
              <div style={{ padding: '8px 18px 4px', fontSize: 12, color: 'var(--texto-2)' }}>Factura por {fmtM(x.total, tcDlg.mf)} {tcDlg.mf} de {x.id_cotizacion} (cotización en {tcDlg.mc}).</div>
              <div className="cierreCampo"><label>Tipo de cambio</label><input className="admCtl" type="number" min="0" step="0.0001" autoFocus value={tcDlg.tc} style={{ flex: 1 }} onChange={(e) => setTcDlg({ ...tcDlg, tc: e.target.value })} /></div>
              <div className="cierreCampo"><label>Equivale a</label><b>{t > 0 ? fmtM(tcDlg.mc === 'USD' ? x.total / t : x.total * t, tcDlg.mc) : '—'}</b></div>
              <div className="cierreErr">{tcDlg.err}</div>
              <div className="cierrePie"><button className="btn sec" type="button" onClick={() => setTcDlg(null)}>Cancelar</button><button className="btn pri" type="button" disabled={tcDlg.enviando} onClick={fmtcGuarda}>Guardar</button></div>
            </Ventana>
          );
        })()}
        {quitaDlg && (
          <ModalBorrar titulo={'¿Quitar la factura ' + quitaDlg.et + '?'} boton="Quitar factura" motivo={{ etiqueta: '¿Por qué quitas esta factura? (queda en el registro)' }}
            onConfirmar={admQuitarOk} onCerrar={() => setQuitaDlg(null)}>Se quita del expediente del proyecto {PROY ? PROY.id : ''}.</ModalBorrar>
        )}
        {pregunta && (
          <Ventana onCierra={() => responde(false)}>
            <h4>{pregunta.titulo}</h4>
            <div style={{ padding: '14px 18px', fontSize: 13, lineHeight: 1.5, whiteSpace: 'pre-line' }}>{pregunta.texto}</div>
            <div className="cierrePie"><button className="btn sec" type="button" onClick={() => responde(false)}>Cancelar</button><button className="btn pri" type="button" autoFocus onClick={() => responde(true)}>{pregunta.si || 'Aceptar'}</button></div>
          </Ventana>
        )}
        {cotVer && dlgCot()}
        {repVer && dlgRep()}
        {nasDlg && dlgNas()}
        {nasM && dlgNasM()}
      </>
    );
  }

  function dlgCot() {
    const { id, c, err } = cotVer;
    const cierra = () => setCotVer(null);
    let caja;
    if (!c) caja = <div className="cotVerCaja"><div className="cotVerCab"><div className="t"><h4>{id}</h4><div className="s">{err || 'Cargando cotización…'}</div></div></div></div>;
    else {
      const vp = c.vePrecios;
      caja = (
        <div className="cotVerCaja">
          <div className="cotVerCab"><div className="t"><h4>{c.id} <span className={'pill ' + clsEstCot(c.estatus)}>{c.estatus}</span></h4>
            <div className="s">{c.cliente}{c.atencion ? ' · Atención: ' + c.atencion : ''}{c.fecha ? ' · ' + dia(c.fecha) : ''}</div>
            {c.descripcion ? <div className="s">{c.descripcion}</div> : null}</div>
            <div className="ac">
              {vp && <button className="btn" type="button" disabled={xlsCot} onClick={() => cotVerExcel(c.id)}>{xlsCot ? 'Generando…' : '⇩ Excel'}</button>}
              <button className="btn" type="button" onClick={() => navigate('/cotizaciones?id=' + encodeURIComponent(c.id))}>Abrir en el cotizador</button>
              <button className="btn" type="button" onClick={cierra}>Cerrar</button></div></div>
          <div className="cotVerCuerpo">
            {!(c.bloques || []).length && <div className="sinDatos">Esta cotización no tiene partidas.</div>}
            {(c.bloques || []).map((b, i) => (
              <div key={i}><h5>{b.nombre || 'Sin bloque'}</h5><div className="scrollx"><table><thead><tr><th>Descripción</th><th>Unidad</th><th className="num">Cant.</th>{vp && <><th className="num">P. unitario</th><th className="num">Importe</th></>}</tr></thead><tbody>
                {(b.partidas || []).map((p, j) => {
                  const mm = [p.marca, p.modelo].filter(Boolean).join(' ');
                  return <tr key={j}><td>{p.descripcion}{mm ? <div className="sub">{mm}</div> : null}</td><td>{p.unidad}</td><td className="num">{p.cantidad}</td>{vp && <><td className="num">{pesosC(p.precio)}</td><td className="num">{pesosC(p.importe)}</td></>}</tr>;
                })}
              </tbody></table></div></div>
            ))}
            {vp && <div className="cotVerTot"><div><span>Subtotal</span><b>{pesosC(c.subtotal)}</b></div><div><span>IVA{c.ivaPct != null ? ' (' + c.ivaPct + '%)' : ''}</span><b>{pesosC(c.iva)}</b></div>
              <div className="g"><span>Total</span><span>{pesosC(c.total)}</span></div></div>}
          </div>
        </div>
      );
    }
    return <div className="cotVer" onClick={(e) => { if (e.target === e.currentTarget) cierra(); }}>{caja}</div>;
  }

  function dlgRep() {
    const { folio, r, err } = repVer;
    const cierra = () => setRepVer(null);
    let caja;
    if (!r) caja = <div className="repVerCaja"><div className="repVerCab"><div className="t"><h4>{folio}</h4><div className="s">{err || 'Cargando reporte…'}</div></div></div></div>;
    else caja = (
      <div className="repVerCaja">
        <div className="repVerCab"><div className="t"><h4>{r.folio} · {r.tipo || 'Servicio'}</h4>
          <div className="s">{dia(r.fecha)}{r.cliente ? ' · ' + r.cliente : ''}</div>
          {r.proyecto ? <div className="s">{r.proyecto}</div> : null}</div>
          <div className="ac">{r.urlPdf ? <a className="btn" href={urlConToken(r.urlPdf)} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>Abrir PDF</a> : null}
            <button className="btn" type="button" onClick={cierra}>Cerrar</button></div></div>
        <div className="repVerCuerpo">
          <dl><dt>Técnico</dt><dd>{r.tecnico || '—'}</dd>
            {r.horaInicio ? <><dt>Horario</dt><dd>{r.horaInicio} → {r.horaFin || '—'}{r.minutos != null ? ' · ' + Math.floor(r.minutos / 60) + ' h ' + (r.minutos % 60) + ' min' : ''}</dd></> : null}
            {r.fechaInstalacion ? <><dt>Fecha de instalación</dt><dd>{dia(r.fechaInstalacion)}</dd></> : null}
            <dt>Dirección</dt><dd>{r.direccion || '—'}</dd></dl>
          <h5>Descripción del trabajo</h5><div className="desc">{r.descripcion ? r.descripcion : <span style={{ color: 'var(--texto-3)' }}>Sin descripción.</span>}</div>
          <h5>Material usado{(r.materiales || []).length ? ' · ' + r.materiales.length : ''}</h5>
          {!(r.materiales || []).length && <div style={{ color: 'var(--texto-3)', fontSize: 13 }}>Sin material capturado.</div>}
          {(r.materiales || []).map((m, i) => (
            <div className="mat" key={i}><div><b style={{ whiteSpace: 'normal' }}>{m.material}</b><div className="id">{m.id}{m.adicional > 0 ? <> · <span className="pill ojo">adicional {m.adicional}</span></> : null}</div></div><b>{m.cantidad} {m.unidad}</b></div>
          ))}
          {r.fotos && r.fotos.length ? <><h5>Fotos · {r.fotos.length}</h5><div className="repVerFotos">{r.fotos.map((f, i) => <a key={i} href={urlConToken(f)} target="_blank" rel="noopener noreferrer"><img src={urlConToken(f)} alt={'Foto del reporte ' + r.folio} loading="lazy" /></a>)}</div></>
            : r.ligaFotosVieja ? <><h5>Fotos</h5><a className="btn" href={r.ligaFotosVieja} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', display: 'inline-block' }}>Fotos en Drive</a></> : null}
        </div>
      </div>
    );
    return <div className="repVer" onClick={(e) => { if (e.target === e.currentTarget) cierra(); }}>{caja}</div>;
  }

  function dlgNas() {
    const D = nasDlg, r = D.r;
    const qq = (D.bus || '').trim().toUpperCase();
    const sinA = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    const res = qq.length < 2 ? null : (r.todas || []).filter((n) => sinA(n).indexOf(sinA(qq)) >= 0).slice(0, 12);
    const nom = (D.nom || '').trim().toUpperCase();
    let prev;
    if (!D.prev || D.prev.vacio || !nasElegido(D)) prev = <span className="s">Elige la carpeta del cliente…</span>;
    else if (D.prev.err) prev = <span className="s">{D.prev.err}</span>;
    else {
      const d = D.prev.d;
      prev = <>{d.rutaWin || ''}\<br /><span className="n">{d.consecutivo + '. ' + (nom || '…')}</span>\<br />
        {SUBS_NAS.map((s, i) => <span key={s}><span className="s">{'  ' + (i === SUBS_NAS.length - 1 ? '└ ' : '├ ') + s}</span>{i === 0 && r.cotizaciones && r.cotizaciones.length ? '  ← ' + r.cotizaciones.join(', ') + ' (PDF y Excel)' : ''}{i < SUBS_NAS.length - 1 ? <br /> : null}</span>)}
        {d.existe ? null : <><br /><span className="s">(carpeta de cliente nueva)</span></>}</>;
    }
    return (
      <div id="nasCapa"><div className="dlg" role="dialog" aria-modal="true">
        <div className="cab"><div className="ico"><svg className="nasSvg" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg></div>
          <div><h3>Carpeta del proyecto en el NAS</h3>
            <div className="sub">{r.cotizaciones && r.cotizaciones.length ? r.cotizaciones.join(', ') + ' autorizada · ' : ''}proyecto <b>{r.proyecto}</b> · cliente <b>{r.cliente || '—'}</b></div></div></div>
        <div className="cuerpo"><div className="lbl">¿Cuál es la carpeta de este cliente?</div>
          <div>{D.lista.length ? D.lista.map((o) => (
            <div key={o.nombre} className={'op' + (D.sel === o.nombre ? ' sel' : '')} onClick={() => setNasDlg({ ...D, sel: o.nombre })}><span className="rad" /><div><b>{o.nombre}</b>
              {o.tieneProyectos ? <span className="chip ok">CUENTAS y PROYECTOS</span> : <span className="chip gr">proyectos sueltos{o.ultimo ? ' · último ' + o.ultimo : ''}</span>}
              <div className="det">{o.parecido != null ? 'Se parece al nombre del cliente' : 'Elegida de la búsqueda'}</div></div></div>
          )) : <div className="det" style={{ marginBottom: 7, fontSize: 12, color: 'var(--texto-3)' }}>No encontré una carpeta parecida. Búscala o crea una nueva.</div>}</div>
          <input className="txt busq" id="nasBus" type="text" autoComplete="off" placeholder="Buscar otra carpeta de cliente…" value={D.bus} onChange={(e) => setNasDlg({ ...D, bus: up(e) })} />
          <div className="resB">{res && (res.length ? res.map((n) => <div key={n} className="op" onClick={() => nasEligeBusqueda(n)}><span className="rad" /><div><b>{n}</b></div></div>)
            : <div style={{ fontSize: 12, color: 'var(--texto-3)', marginBottom: 7 }}>Sin resultados.</div>)}</div>
          <div className={'op' + (D.sel === '__nuevo' ? ' sel' : '')} onClick={(e) => { setNasDlg({ ...D, sel: '__nuevo' }); if (!e.target.classList.contains('txt')) { const i = document.getElementById('nasNuevo'); if (i) i.focus(); } }}><span className="rad" />
            <div style={{ flex: 1 }}><b>Es cliente nuevo: crear su carpeta</b>
              <input className="txt" id="nasNuevo" type="text" data-minusculas="1" value={D.nuevo} style={{ marginTop: 6 }} onChange={(e) => setNasDlg({ ...D, nuevo: e.target.value })} /></div></div>
          <div className="lbl">Nombre de la carpeta del proyecto</div>
          <input className="txt" id="nasNom" type="text" value={D.nom} onChange={(e) => setNasDlg({ ...D, nom: up(e) })} />
          <div className="lbl">Se va a crear</div><div className="ruta">{prev}</div><div className="err">{D.err}</div></div>
        <div className="pie"><button className="nasBtn" type="button" onClick={nasAhoraNo}>Ahora no</button>
          <button className="nasBtn pri" type="button" disabled={D.creando} onClick={nasCrear}><svg viewBox="0 0 24 24"><path d="M12 11v6M9 14h6" /><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>{D.creando ? 'Creando…' : 'Crear carpeta'}</button></div>
      </div></div>
    );
  }

  function dlgNasM() {
    const M = nasM, r = M.r;
    const n = Object.keys(M.sel).filter((k) => M.sel[k]).length;
    const marcaGrupo = (g, v) => { const sel = { ...M.sel }; r.docs.forEach((d) => { if (d.grupo === g && !d.enNas) sel[g + '|' + d.clave] = v; }); setNasM({ ...M, sel }); };
    return (
      <div id="nasMCapa" onClick={(e) => { if (e.target === e.currentTarget) setNasM(null); }}><div className="dlg" role="dialog" aria-modal="true">
        <div className="cab"><b>Mandar documentos al NAS</b><div>{M.idP} · {String(r.carpeta || '').split('/').pop()}</div></div>
        <div className="cuerpo">
          {GRUPOS_NAS.map((g) => {
            const ds = r.docs.filter((d) => d.grupo === g);
            const pend = ds.filter((d) => !d.enNas).length;
            return (
              <div key={g}>
                <div className="lbl"><span>{g}</span>{pend ? <span><a onClick={() => marcaGrupo(g, true)}>todas</a> · <a onClick={() => marcaGrupo(g, false)}>ninguna</a></span> : null}</div>
                {!ds.length && <div className="vacio">Este proyecto no tiene {g === '02 REPORTES' ? 'reportes técnicos' : g === '03 COMPRAS' ? 'compras' : g === '04 SALIDAS' ? 'salidas' : 'facturas'} en el sistema.</div>}
                {ds.map((d) => {
                  const v = g + '|' + d.clave;
                  return (
                    <label key={v} className={'it' + (d.enNas ? ' ya' : '')}><input type="checkbox" disabled={d.enNas} checked={!d.enNas && !!M.sel[v]} onChange={(e) => setNasM({ ...M, sel: { ...M.sel, [v]: e.target.checked } })} />
                      <span>{d.etiqueta}{d.anulada ? <span className="anu">ANULADA</span> : null}</span><small>{d.enNas ? 'ya está en el NAS' : diaDMA(d.fecha)}</small></label>
                  );
                })}
              </div>
            );
          })}
          <div className="err">{M.err}</div></div>
        <div className="pie"><button className="nasBtn" type="button" onClick={() => setNasM(null)}>Cancelar</button>
          <button className="nasBtn pri" type="button" disabled={!n || M.enviando} onClick={nasMManda}>{M.enviando ? 'Mandando…' : n ? 'Mandar ' + n + ' al NAS' : 'Mandar al NAS'}</button></div>
      </div></div>
    );
  }

  /* ═══════════════════ pantalla ═══════════════════ */
  const total = LISTA.length;
  const nVis = (() => {
    const qq = sa(q).trim();
    return LISTA.filter((p) => pasaFiltro(p) && (!qq || sa([p.id, (p.cotFolios || []).join(' '), p.nombre, p.cliente, p.responsable, p.estatus].join(' ')).indexOf(qq) >= 0)).length;
  })();
  const cotsCab = PROY ? (PROY.cotizaciones || []).filter((c) => c.estatus !== 'Cancelada').map((c) => c.id) : [];
  const arch = PROY && PROY.estatus === 'Archivado';
  const TABS = [['resumen', 'Resumen'], ['materiales', 'Materiales'], ['visitas', 'Visitas'], ['compras', 'Compras'], ['cotizaciones', 'Cotizaciones'], ['planos', 'Planos']];   /* proyectos-planos-v1: Planos antes de Administrativo */
  if (VE_ADM) TABS.push(['administrativo', 'Administrativo']);

  return (
    <div className="proy">
      {vista === 'lista' || !PROY ? (
        <header className="cabecera">
          <BotonMenu />
          <div>
            <div className="titulo">Proyectos</div>
            <div className="bajada">{!listaLista ? 'Cargando…' : nVis === total ? total + ' proyecto' + (total !== 1 ? 's' : '') : nVis + ' de ' + total + ' proyectos'}</div>
          </div>
          <div className="acciones">
            <button className="btn sec" type="button" onClick={() => cargarLista(false)}>↻<span className="rotulo"> Actualizar</span></button>
          </div>
        </header>
      ) : (
        <>
          <div className="expCab">
            <button className="btn sec" type="button" onClick={vuelveLista}>←<span className="rotulo"> Todos</span></button>
            <div>
              <div className="nom">{PROY.id + (cotsCab.length ? ' / ' + cotsCab.join(', ') : '') + ' · ' + (PROY.nombre || '—')}{Number(PROY.excluir_tablero) ? <BadgeHistorico /> : null}</div>
              <div className="meta">{(PROY.cliente || '—') + (PROY.fecha_inicio ? ' · desde ' + dia(PROY.fecha_inicio) : '')}</div>
            </div>
            <div className="crece" />
            <button className="btn sec" type="button" onClick={archivarProyecto}>{arch ? '📤' : '🗄️'}<span className="rotulo">{arch ? ' Desarchivar' : ' Archivar'}</span></button>
            <button className="btn sec" type="button" onClick={cierraEditar}>✏️<span className="rotulo"> Editar</span></button>
          </div>
          <div className="pestanas" role="tablist">
            {TABS.map((t) => <button key={t[0]} type="button" className="pestana" role="tab" aria-selected={TAB === t[0]} onClick={() => cambiaTab(t[0])}>{t[1]}</button>)}
          </div>
        </>
      )}

      <main className="lienzo">
        {vista === 'exp' && PROY ? vistaExp() : listaLista ? vistaLista() : null}
      </main>

      {ventanas()}

      {(capa || errorCarga) && (
        <div className="capa"><div className="caja">
          {errorCarga ? <>
            <p style={{ fontWeight: 800, color: 'var(--texto)' }}>No se pudo cargar</p><p>{errorCarga}</p>
            <button className="btn sec" type="button" onClick={() => window.location.reload()}>Reintentar</button>
          </> : <><div className="giro" /><p>{capa}</p></>}
        </div></div>
      )}
      {expirada && (
        <div className="capa"><div className="caja">
          <p style={{ fontWeight: 800, color: 'var(--texto)' }}>Tu sesión terminó</p><p>Inicia sesión de nuevo para continuar.</p>
          <button className="btn pri" type="button" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
        </div></div>
      )}
      {toast && <div id="nasToast" className={toast.mal ? 'mal' : undefined} onClick={() => setToast(null)}>{toast.contenido}</div>}
    </div>
  );
}

/* Ventana dentro de la pantalla (fuera del componente para que los campos no pierdan el foco al escribir) */
function Ventana({ onCierra, children }) {
  return <div className="ovVinc" onClick={(e) => { if (e.target === e.currentTarget) onCierra(); }}><div className="ovVincCard">{children}</div></div>;
}
