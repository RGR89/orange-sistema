/* Cotizaciones — copia en React de public/cotizacion.html tal como está en producción,
   con todos sus parches: barra de la cabecera, pestañas Resumen / Condiciones / Notas,
   lista en página completa, moneda MXN/USD, autorizada en solo lectura con solicitud
   de edición, proyecto nuevo o adicional al autorizar, Enviar, Imprimir, Catálogo de
   conceptos y carpeta del proyecto en el NAS.
   Diferencia a propósito: no usa alert/confirm/prompt del navegador. Los avisos salen
   en un recuadro de la misma pantalla y las preguntas en una ventana dentro de ella. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from '../api';
import './Cotizaciones.css';
import { BotonMenu } from '../shell';
import { Th, useOrden } from '../orden';   /* orden-columnas-v1 */
import { ajustaHistorial, puedeSalir, quitaFiltroUrl, useCapa, useFiltroUrl, useSinGuardar } from '../navegacion';   /* ux-navegacion-v1 */
import { MenuMas, ModalBorrar } from '../seguridad';   /* eliminar-seguro-v1 */
import VistaFinanciera from './VistaFinanciera';   /* cotizacion-financiera-v1 */

/* ── utilidades (mismas reglas que cotizacion.html) ── */
const round = (n) => Math.round(n * 100) / 100;
const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const DOLARES = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'USD' });
const UNI_ALIAS = { PZA: 'PIEZA', PZ: 'PIEZA', PZAS: 'PIEZA', PIEZAS: 'PIEZA', SERV: 'SERVICIO', SERVICIOS: 'SERVICIO', MTS: 'METRO LINEAL', MT: 'METRO LINEAL', M: 'METRO LINEAL', METRO: 'METRO LINEAL', METROS: 'METRO LINEAL', LOTES: 'LOTE', BOBINAS: 'BOBINA', CAJAS: 'CAJA', JUEGOS: 'JUEGO', ROLLOS: 'ROLLO', BOLSAS: 'BOLSA' };
function normUni(u) { const k = String(u || '').trim().replace(/\.$/, '').toUpperCase(); return UNI_ALIAS[k] || k; }
function pctDe(p) { return p.precio > 0 ? Math.round(((p.precio - p.costo) / p.precio) * 1000) / 10 : ''; }
function esServ(p) { if (p.manual) return p.tipoNuevo !== 'material'; return !p.idMaterial || !!p.esServicio; }
function esUSDde(cond) { return /usd/i.test(String((cond || {}).codigoMoneda || '')); }
function fechaMx(s) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(s || ''); }
function fechaC(f) { const m = String(f || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : String(f || ''); }
function conParam(url, extra) { return url + (String(url).indexOf('?') >= 0 ? '&' : '?') + extra; }
function msgDe(e) { return e && e.message ? e.message : String(e); }
/* Lo que se escribe o pega entra en MAYÚSCULAS, como en producción (gas-shim mayusculas-todo + pegar-mayusculas).
   Se cambia el valor del campo antes de guardarlo en el estado para que el cursor no brinque al final. */
function up(e) {
  const t = e.target, v = t.value, u = v.toUpperCase();
  if (u !== v) { const s = t.selectionStart, en = t.selectionEnd; t.value = u; try { t.setSelectionRange(s, en); } catch { /* campo sin selección */ } }
  return u;
}

let _llave = 0;
const llave = () => `k${++_llave}`;
const conLlaves = (bloques) => (bloques || []).map((b) => ({ ...b, _k: b._k || llave(), partidas: (b.partidas || []).map((p) => ({ ...p, _k: p._k || llave() })) }));

const COND_CAMPOS = [['condicionPago', 'Condición de pago', 'a'], ['condComerciales', 'Condiciones comerciales', 'a'], ['vigencia', 'Vigencia'], ['tiempoEntrega', 'Tiempo de entrega'],
  ['instalacion', 'Instalación'], ['jornada', 'Jornada'], ['garantia', 'Garantía'], ['entrega', 'Lugar de entrega'],
  ['moneda', 'Moneda'], ['codigoMoneda', 'Código de moneda'], ['notasProyecto', 'Alcance / notas del proyecto', 'a'],
  ['elaboro', 'Elaboró (vacío: quien exporta)'], ['reviso', 'Revisó'], ['correo', 'Correo'], ['puesto', 'Puesto']];

const DRAFT_KEY = 'od_cot_borrador';
const DOC_VACIO = { cotId: null, estatus: null, cliSel: null, cli: '', atencion: '', ciudad: '', desc: '', notas: '', bloques: [], cond: {} };

/* Misma huella que estadoCot() de producción: si cambia, hay cambios sin guardar. */
function huella(d) {
  return JSON.stringify({ c: d.cliSel ? d.cliSel.id : '', n: d.cli || '', a: d.atencion, ci: d.ciudad, d: d.desc, no: d.notas,
    b: d.bloques.map((b) => ({ n: b.nombre, p: b.partidas.map((p) => [p.idMaterial, p.descripcion, p.marca, p.modelo, p.unidad, p.cantidad, p.precio, p.costo, p.claveSat]) })), co: d.cond });
}

/* ── íconos de línea (los mismos símbolos de la barra) ── */
const I = {
  bajar: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  flecha: <path d="M6 9l6 6 6-6" />,
  excel: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M9 13l6 6M15 13l-6 6" /></>,
  pdf: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M9 15h6M9 18h4" /></>,
  refrescar: <path d="M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5" />,
  guardar: <><path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><path d="M7 3v5h8V3M7 21v-7h10v7" /></>,
  copia: <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></>,
  borra: <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />,
  resta: <path d="M3 12a9 9 0 1 0 2.6-6.4M3 4v5h5" />,
  atras: <path d="M15 18l-6-6 6-6" />,
  mas: <path d="M12 5v14M5 12h14" />,
  correo: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>,
  imprimir: <><path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M6 14h12v7H6z" /></>,
  catalogo: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 6h.01M4 12h.01M4 18h.01" /></>,
  carpeta: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  grafica: <><path d="M4 20V10M10 20V4M16 20v-7M21 20H3" /></>,
  carpetaMas: <><path d="M12 11v6M9 14h6" /><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></>,
};
const Ico = ({ n, className = 'ico' }) => <svg className={className} viewBox="0 0 24 24">{I[n]}</svg>;
const Svg = ({ n }) => <svg viewBox="0 0 24 24">{I[n]}</svg>;

/* Campo numérico: mientras tiene el foco conserva lo que se teclea; fuera del foco muestra el valor calculado
   (así lo hacía refresca(): actualiza todo menos el campo donde está el cursor). */
function Num({ value, onVal, ...props }) {
  const [txt, setTxt] = useState(null);
  return (
    <input type="number" {...props}
      value={txt ?? (value === '' || value == null ? '' : String(value))}
      onFocus={(e) => setTxt(e.target.value)}
      onBlur={() => setTxt(null)}
      onChange={(e) => { setTxt(e.target.value); onVal(e.target.value); }} />
  );
}

/* orden-columnas-v1 */
const COL_LISTA = {
  folio: (c) => c.id, cliente: (c) => c.cliente, desc: (c) => c.descripcion, mon: (c) => c.moneda || 'MXN', total: [(c) => c.total || 0, 'num'],
  util: [(c) => c.utilidadPct, 'num'], fecha: [(c) => c.fecha, 'fecha'], estatus: (c) => c.estatus,
};

export default function Cotizaciones() {
  const navigate = useNavigate();   /* levantamientos-v1: liga de vuelta al levantamiento */
  const TOKEN = getToken();

  /* ── sesión y catálogos ── */
  const [usuario, setUsuario] = useState(null);
  /* cotizacion-financiera-v1: botón Vista financiera solo con el permiso "Ver costos y utilidad" (lo decide el servidor) */
  const [puedeFin, setPuedeFin] = useState(false);
  const [vistaFin, setVistaFin] = useState(false);
  const ES_ADMIN = !!(usuario && usuario.accesos && usuario.accesos.personal);
  const adminRef = useRef(false); adminRef.current = ES_ADMIN;
  const [FOLIO, setFOLIO] = useState('COT-…');
  const [CLIENTES, setCLIENTES] = useState([]);
  const [CATALOGO, setCATALOGO] = useState([]);
  const [UNIDADES, setUNIDADES] = useState([]);
  const [COND_DEF, setCOND_DEF] = useState({});
  const [capa, setCapa] = useState('Cargando…');   /* texto de la capa con el giro; '' = oculta */
  const [expirada, setExpirada] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');
  const [toast, setToast] = useState(null);
  const tReloj = useRef(null);
  const avisa = useCallback((contenido, mal) => {
    setToast({ contenido, mal: !!mal }); clearTimeout(tReloj.current);
    tReloj.current = setTimeout(() => setToast(null), 8000);
  }, []);

  /* Pregunta dentro de la pantalla (reemplaza confirm) */
  const [pregunta, setPregunta] = useState(null);
  const confirmar = useCallback((texto, opc = {}) => new Promise((res) => setPregunta({ texto, ...opc, res })), []);
  function responde(v) { const p = pregunta; setPregunta(null); if (p) p.res(v); }
  /* ¿Material o servicio? (catalogo-tipo-v1) */
  const [pideTipo, setPideTipo] = useState(null);

  /* ── documento que se edita ── */
  const [doc, setDoc] = useState(DOC_VACIO);
  const [saved, setSaved] = useState(() => huella(DOC_VACIO));
  const docRef = useRef(doc); docRef.current = doc;
  const hayCambios = huella(doc) !== saved;
  const esUSD = esUSDde(doc.cond);
  const fmt = esUSD ? DOLARES : PESOS;
  const upd = (cambios) => setDoc((d) => ({ ...d, ...cambios }));
  const updBloques = (fn) => setDoc((d) => ({ ...d, bloques: fn(d.bloques) }));

  const [modo, setModo] = useState('lista');      /* 'lista' | 'editor' */
  const [tab, setTab] = useState('res');
  const [qBlk, setQBlk] = useState({});           /* texto del buscador de cada bloque */
  const [nombreBloque, setNombreBloque] = useState('');
  const [renombrando, setRenombrando] = useState(null);   /* { k, txt } */
  const [cliAbierto, setCliAbierto] = useState(false);
  const [menuDesc, setMenuDesc] = useState(false);
  const [generando, setGenerando] = useState({});        /* xlsx / pdf / refpdf / imprimir / catalogo */
  const ocupadoDesc = !!(generando.xlsx || generando.pdf || generando.refpdf);
  const [borrador, setBorrador] = useState(null);        /* borrador que se puede recuperar */

  /* ── estatus / autorizada ── */
  const [edc, setEdc] = useState({ ult: null, bloq: false, err: '' });
  const [edcForm, setEdcForm] = useState(null);          /* { motivo, err, enviando } */
  const [edcMsg, setEdcMsg] = useState('');
  const [estPide, setEstPide] = useState(null);          /* 'Enviada' | 'Rechazada' | 'Autorizada' (cuando ya tiene proyecto) */
  const [aut, setAut] = useState(null);                  /* caja Autorizar: proyecto nuevo o adicional */
  const [estExtra, setEstExtra] = useState(null);
  const edcSeq = useRef(0);
  const COT_BLOQ = !!edc.bloq && doc.estatus === 'Autorizada' && !!doc.cotId;

  /* ── lista ── */
  const [LISTA, setLISTA] = useState([]);
  const [listaCargando, setListaCargando] = useState(false);
  const [listaErr, setListaErr] = useState('');
  const [LF, setLF] = useState({ q: '', est: '', mon: '' });
  const ord = useOrden();
  useFiltroUrl((f) => { if (['Borrador', 'Enviada', 'Autorizada', 'Rechazada'].includes(f)) setLF((x) => ({ ...x, est: f })); });   /* tablero-clic-v1 */
  const [SOLS, setSOLS] = useState([]);
  const [SOLEST, setSOLEST] = useState({});
  const [elim, setElim] = useState(null);                /* { id, info, motivo, err, enviando } */

  /* ── NAS ── */
  const [nas, setNas] = useState(null);
  /* levantamientos-v1: cotización que nace de un levantamiento (?lev=LEV-001). Se liga al guardarla por primera vez. */
  const [levLiga, setLevLiga] = useState(null);
  const levRef = useRef(null); levRef.current = levLiga;

  /* ═══════════ arranque ═══════════ */
  useEffect(() => {
    let vivo = true;
    (async () => {
      let u;
      try {
        const s = await api('getSesion', TOKEN);
        if (!s || s.error || !s.usuario) { if (vivo) { setCapa(''); setExpirada(true); } return; }
        u = s.usuario;
      } catch { if (vivo) { setCapa(''); setExpirada(true); } return; }
      if (!vivo) return;
      setUsuario(u); adminRef.current = !!(u.accesos && u.accesos.personal);
      api('cotFinancieraPuede', TOKEN).then((r) => { if (vivo) setPuedeFin(!!(r && r.puede)); }).catch(() => { /* servidor sin la función: sin botón */ });
      try {
        const res = await api('getDatosCotizacion', TOKEN);
        if (!vivo) return;
        const def = res.condiciones || {};
        setFOLIO(res.folio || 'COT-…'); setCLIENTES(res.clientes || []); setCATALOGO(res.productos || []); setUNIDADES(res.unidades || []);
        setCOND_DEF(def);
        const nuevo = { ...DOC_VACIO, cond: { ...def } };
        setDoc(nuevo); setSaved(huella(nuevo));
        setCapa('');
        const qid = new URLSearchParams(window.location.search).get('id');   /* tablero-acceso-directo-v1 */
        if (qid) {
          abrirCot(qid, { forzar: true, def, desdeUrl: true });
          return;
        }
        const qlev = new URLSearchParams(window.location.search).get('lev');   /* levantamientos-v1 */
        if (qlev) {
          desdeLevantamiento(qlev, def, res.clientes || []);
          return;
        }
        let d = null; try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { /* borrador dañado */ }
        if (d && d.bloques) setBorrador(d);
        abrirLista(!!(u.accesos && u.accesos.personal));
        ajustaHistorial();
      } catch (e) {
        if (vivo) { setErrorCarga('Error: ' + msgDe(e)); }
      }
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── respaldo del borrador en este navegador, cada segundo, y aviso al salir ── */
  const savedRef = useRef(saved); savedRef.current = saved;
  const respalda = useCallback(() => {
    const d = docRef.current;
    if (huella(d) === savedRef.current) return null;
    const vacio = !d.bloques.some((b) => b.partidas.length) && !d.desc.trim() && !d.cli.trim();
    if (vacio) return null;
    const b0 = { ts: Date.now(), cotId: d.cotId, estatus: d.estatus, cliSel: d.cliSel,
      cli: d.cli, atencion: d.atencion, ciudad: d.ciudad, desc: d.desc, notas: d.notas,
      bloques: d.bloques.map((b) => ({ nombre: b.nombre, q: '', partidas: b.partidas.map(({ _k, ...p }) => p) })), cond: d.cond };
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(b0)); } catch { /* sin espacio */ }
    return b0;
  }, []);
  useEffect(() => {
    const t = setInterval(respalda, 1000);
    const antes = (ev) => { respalda(); if (huella(docRef.current) !== savedRef.current) { ev.preventDefault(); ev.returnValue = ''; return ''; } };
    window.addEventListener('beforeunload', antes);
    /* al salir a otro módulo de la SPA también se respalda (en producción eso era recargar la página) */
    return () => { clearInterval(t); window.removeEventListener('beforeunload', antes); respalda(); };
  }, [respalda]);
  function marcaGuardado(d) { setSaved(huella(d)); try { localStorage.removeItem(DRAFT_KEY); } catch { /* nada */ } }

  /* ── ux-navegacion-v1: el editor, sus pestañas y sus ventanas van en el historial; «Atrás» regresa a la lista ── */
  function dejaEditor() {
    const b = respalda();
    if (b || hayCambios) {   /* se sale sin guardar: queda el borrador y la lista ofrece recuperarlo */
      const n = { ...DOC_VACIO, cond: { ...COND_DEF } };
      docRef.current = n; savedRef.current = huella(n);
      setDoc(n); setSaved(huella(n)); aplicaEstatus(null, null);
      if (b) setBorrador(b);
    }
    setLevLiga(null); setVistaFin(false); abrirLista();
  }
  const vuelveLista = async () => { if (await puedeSalir('cot')) dejaEditor(); };
  const enEditor = modo === 'editor';
  useCapa('cot', enEditor && (doc.cotId || 'nueva'), { nivel: 1, url: doc.cotId ? '?id=' + encodeURIComponent(doc.cotId) : '', cerrar: dejaEditor,
    reabrir: (v) => { if (v !== 'nueva') abrirCot(v, { forzar: true }); else if (borrador) recuperaBorrador(); else nuevaCot(); } });
  useCapa('cottab', enEditor && tab !== 'res' && tab, { nivel: 2, cerrar: () => setTab('res'), reabrir: setTab });
  useCapa('cotdlg', enEditor && (vistaFin ? 'fin' : nas ? 'nas' : pideTipo ? 'tipo' : ''), { nivel: 3,
    cerrar: () => { if (vistaFin) setVistaFin(false); else if (nas) { if (!nas.creando) setNas(null); } else setPideTipo(null); } });
  useSinGuardar(enEditor && hayCambios, { capa: 'cot', nota: 'Esta cotización tiene cambios que no se han guardado. Si sales, queda un borrador en este navegador que puedes recuperar desde la lista.' });

  /* ── cerrar menús al dar clic fuera ── */
  useEffect(() => {
    const clic = (e) => {
      if (!e.target.closest || !e.target.closest('.cbDesc')) setMenuDesc(false);
      if (!e.target.closest || (!e.target.closest('.cliBuscar') && !e.target.closest('.cliRes'))) setCliAbierto(false);
    };
    const tecla = (e) => { if (e.key === 'Escape') setMenuDesc(false); };
    document.addEventListener('click', clic); document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('click', clic); document.removeEventListener('keydown', tecla); };
  }, []);

  /* ── encabezado fijo de las tablas (encabezado-fijo-v1) ── */
  const raiz = useRef(null), cabRef = useRef(null);
  useEffect(() => {
    const r = raiz.current; if (!r) return;
    const cab = cabRef.current; if (cab) r.style.setProperty('--altCab', cab.offsetHeight + 'px');
    r.querySelectorAll('.tablaWrap').forEach((w) => {
      const t = w.querySelector('table'); if (!t) return;
      const cabe = t.getBoundingClientRect().width <= w.clientWidth + 1;
      if (cabe !== w.classList.contains('fija')) w.classList.toggle('fija', cabe);
    });
  });
  const [, setAncho] = useState(0);
  useEffect(() => { const f = () => setAncho(window.innerWidth); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);

  /* ═══════════ estatus ═══════════ */
  function consultaEdicion(id, est) {
    const seq = ++edcSeq.current;
    api('estadoEdicionCot', TOKEN, id).then((e) => {
      if (seq !== edcSeq.current || docRef.current.cotId !== id || docRef.current.estatus !== 'Autorizada') return;
      e = e || {};
      if (e.estatus && e.estatus !== 'Autorizada') { aplicaEstatus(e.estatus, id); setDoc((d) => ({ ...d, estatus: e.estatus })); return; }
      setEdc({ ult: e, bloq: !!e.bloqueada, err: '' });
    }).catch((er) => {
      if (seq !== edcSeq.current || docRef.current.cotId !== id) return;
      const ad = adminRef.current;
      setEdc({ ult: { esAdmin: ad, bloqueada: !ad, ultima: null }, bloq: !ad, err: msgDe(er) });
    });
    return est;
  }
  /* Lo que hacía pintaEstatus (con sus envolturas): limpia lo de la tarjeta y, si está autorizada, consulta el permiso. */
  function aplicaEstatus(est, id) {
    setEstPide(null); setAut(null); setEdcForm(null); setEdcMsg('');
    edcSeq.current++;
    if (est === 'Autorizada' && id) {
      const ad = adminRef.current;
      setEdc({ ult: ad ? { esAdmin: true } : null, bloq: !ad, err: '' });
      consultaEdicion(id, est);
    } else {
      setEdc({ ult: null, bloq: false, err: '' });
    }
  }

  async function setEstatus(e, idProyecto) {
    const id = doc.cotId;
    try {
      const r = await api('cambiarEstatusCotizacion', TOKEN, id, e, idProyecto);
      setDoc((d) => ({ ...d, estatus: r.estatus }));
      aplicaEstatus(r.estatus, id);
      return r;
    } catch (er) { avisa(msgDe(er), true); return null; }
  }
  async function pideEstatus(e) {
    setEstExtra(null);
    if (e !== 'Autorizada') { setAut(null); setEstPide(e); return; }
    try {
      const r = await api('proyectosParaAdicional', TOKEN, doc.cotId);
      if (r.yaTiene) { setAut(null); setEstPide('Autorizada'); return; }
      setEstPide(null);
      setAut({ id: doc.cotId, cliente: r.cliente, moneda: r.moneda, proyectos: r.proyectos || [], modo: 'nuevo', sel: (r.proyectos && r.proyectos[0] && r.proyectos[0].id) || '', err: '', enviando: false });
    } catch (er) { avisa(msgDe(er), true); }
  }
  async function confirmaEstatus() {
    const e = estPide; setEstPide(null);
    const r = await setEstatus(e);
    if (r && e === 'Autorizada' && r.estatus === 'Autorizada') setTimeout(() => nasAbrir(doc.cotId), 250);
  }
  async function autConfirma() {
    const esAd = aut.modo === 'adicional', idP = esAd ? aut.sel : '';
    if (esAd && !idP) { setAut({ ...aut, err: 'Elige el proyecto al que se le suma.' }); return; }
    setAut({ ...aut, err: '', enviando: true });
    const id = doc.cotId;
    try {
      const r = await api('cambiarEstatusCotizacion', TOKEN, id, 'Autorizada', esAd ? idP : undefined);
      setDoc((d) => ({ ...d, estatus: r.estatus }));
      aplicaEstatus(r.estatus, id);
      if (esAd) setEstExtra(<>Ligada al proyecto <b>{r.idProyecto || idP}</b> como adicional.</>);
      else if (r.idProyecto) setEstExtra(<>Proyecto <b>{r.idProyecto}</b> creado.</>);
      if (r.estatus === 'Autorizada') setTimeout(() => nasAbrir(id), 250);
    } catch (er) { setAut((a) => a && { ...a, enviando: false, err: msgDe(er) }); }
  }
  async function edcEnvia() {
    const motivo = String(edcForm.motivo || '').trim().toUpperCase();
    if (!motivo) { setEdcForm({ ...edcForm, err: 'Escribe el motivo del cambio.' }); return; }
    const id = doc.cotId; setEdcForm({ ...edcForm, err: '', enviando: true });
    try {
      await api('solicitarEditarCot', TOKEN, id, motivo);
      setEdcForm(null);
      if (docRef.current.cotId === id) consultaEdicion(id, 'Autorizada');
    } catch (e) { setEdcForm((f) => f && { ...f, enviando: false, err: msgDe(e) }); }
  }
  async function restauraCot(id) {
    if (!(await confirmar(`¿Restaurar ${id}? Vuelve a su estatus anterior y aparece otra vez en la lista.`, { si: 'Restaurar' }))) return;
    try {
      const r = await api('restaurarCotizacion', TOKEN, id);
      if (docRef.current.cotId === id) { setDoc((d) => ({ ...d, estatus: r.estatus })); aplicaEstatus(r.estatus, id); }
      if (modo === 'lista') abrirLista();
    } catch (e) { avisa(msgDe(e), true); }
  }

  /* ═══════════ lista ═══════════ */
  function abrirLista(admin) {
    const conCanceladas = admin === undefined ? adminRef.current : admin;
    setModo('lista'); setMenuDesc(false); window.scrollTo(0, 0);
    setListaCargando(true); setListaErr(''); setElim(null);
    api('listarCotizaciones', TOKEN, { incluirCanceladas: conCanceladas })
      .then((arr) => { setLISTA(Array.isArray(arr) ? arr : []); setListaCargando(false); })
      .catch((e) => { setListaErr('No se pudo cargar: ' + msgDe(e)); setListaCargando(false); });
    cargaSol(conCanceladas);
  }
  function cargaSol(admin) {
    if (!admin) { setSOLS([]); return; }
    const una = (fn) => api(fn, TOKEN).then((a) => (Array.isArray(a) ? a : [])).catch(() => []);
    Promise.all([una('solicitudesEditarCot'), una('solicitudesEliminarCot')]).then(([ed, el]) => {
      setSOLS(ed.map((s) => ({ ...s, tipo: 'editar' })).concat(el.map((s) => ({ ...s, tipo: 'eliminar' }))));
      setSOLEST({});
    });
  }
  async function solSi(i) {
    const s = SOLS[i], st = SOLEST[i];
    if (!s || !st || !st.pide || st.enviando) return;
    setSOLEST((x) => ({ ...x, [i]: { ...st, enviando: true } }));
    try {
      const r = await api(s.tipo === 'editar' ? 'resolverEditarCot' : 'resolverEliminarCot', TOKEN, s.id, !!st.ap);
      if (r && r.aviso) { setSOLEST((x) => ({ ...x, [i]: { aviso: String(r.aviso) } })); return; }
      abrirLista();
    } catch (e) { setSOLEST((x) => ({ ...x, [i]: { err: msgDe(e) } })); }
  }

  const listaFiltrada = useMemo(() => {
    const toks = String(LF.q || '').toUpperCase().split(/\s+/).filter(Boolean);
    return ord.aplica(LISTA, COL_LISTA).filter((c) => {
      if (LF.est ? c.estatus !== LF.est : c.estatus === 'Cancelada') return false;
      if (LF.mon && (c.moneda || 'MXN') !== LF.mon) return false;
      const t = `${c.id} ${c.cliente || ''} ${c.descripcion || ''}`.toUpperCase();
      return toks.every((k) => t.indexOf(k) >= 0);
    });
  }, [LISTA, LF, ord]);

  async function eliminaCot(id) {
    try {
      const i = await api('infoCancelarCot', TOKEN, id);
      setElim({ id, info: i, motivo: '', err: '', enviando: false });
    } catch (e) { avisa(msgDe(e), true); }
  }
  /* eliminar-seguro-v1: el administrador confirma escribiendo BORRAR; si falla, el error sale en esa misma ventana */
  async function elimAdmin(motivo) {
    const { id } = elim;
    await api('eliminarCotizacion', TOKEN, id, motivo);
    setElim(null); avisa(`${id} se canceló. Se puede restaurar desde el filtro «Cancelada».`); abrirLista();
  }
  async function solElimina(i) {
    const s = SOLS[i];
    const r = await api('resolverEliminarCot', TOKEN, s.id, true);
    if (r && r.aviso) avisa(String(r.aviso));
    abrirLista();
  }
  async function elimEnvia() {
    const { id, info } = elim;
    const motivo = String(elim.motivo || '').trim();
    if (!info.esAdmin && !motivo) { setElim({ ...elim, err: 'Escribe el motivo para enviar la solicitud.' }); return; }
    setElim({ ...elim, err: '', enviando: true });
    try {
      const r = await api('eliminarCotizacion', TOKEN, id, motivo);
      if (r && r.solicitada) { avisa(r.yaExistia ? `Ya había una solicitud pendiente para ${id}.` : 'Solicitud enviada al administrador.'); abrirLista(); return; }
      if (docRef.current.cotId === id) { const n = { ...DOC_VACIO, cond: { ...COND_DEF } }; setDoc(n); marcaGuardado(n); aplicaEstatus(null, null); }
      abrirLista();
    } catch (e) { setElim((x) => x && { ...x, enviando: false, err: msgDe(e) }); }
  }

  async function duplicaCot(id) {
    if (hayCambios && !(await confirmar(`Hay cambios sin guardar. ¿Descartarlos y duplicar ${id}?`, { si: 'Descartar y duplicar' }))) return;
    try {
      const r = await api('duplicarCotizacion', TOKEN, id);
      abrirCot(r.id, { forzar: true });
    } catch (e) { avisa(msgDe(e), true); }
  }

  /* ═══════════ editor ═══════════ */
  async function nuevaCot() {
    if (hayCambios && !(await confirmar('Hay cambios sin guardar. ¿Descartarlos y empezar una cotización nueva?', { si: 'Descartar' }))) return;
    setLevLiga(null);
    const n = { ...DOC_VACIO, cond: { ...COND_DEF } };
    setDoc(n); marcaGuardado(n); setQBlk({}); aplicaEstatus(null, null); setEstExtra(null); setBorrador(null);
    setModo('editor'); setTab('res'); window.scrollTo(0, 0);
  }
  async function abrirCot(id, opc = {}) {
    if (!opc.forzar && hayCambios && !(await confirmar(`Hay cambios sin guardar. ¿Descartarlos y abrir ${id}?`, { si: 'Descartar y abrir' }))) return;
    setCapa(`Abriendo ${id}…`);
    if (!opc.lev) setLevLiga(null);
    try {
      const r = await api('getCotizacion', TOKEN, id);
      const def = opc.def || COND_DEF;
      let cg = {}; try { cg = r.condiciones ? JSON.parse(r.condiciones) : {}; } catch { /* condiciones dañadas */ }
      const n = {
        cotId: r.id, estatus: r.estatus || null, cliSel: { id: r.id_cliente, nombre: r.cliente }, cli: r.cliente || '',
        atencion: r.atencion || '', ciudad: r.ciudad || '', desc: r.descripcion || '', notas: r.notas || '',
        cond: { ...def, ...cg },
        bloques: conLlaves((r.bloques || []).map((b) => ({ nombre: b.nombre, partidas: (b.partidas || []).map((p) => ({
          id: p.id || '', idMaterial: p.idMaterial || '', marca: p.marca || '', modelo: p.modelo || '', descripcion: p.descripcion || '',
          unidad: normUni(p.unidad) || 'PIEZA', claveSat: p.claveSat || '', cantidad: p.cantidad || 0,
          precio: p.precio || 0, costo: p.costo || 0, manual: !p.idMaterial, esServicio: !!p.esServicio, tipoNuevo: p.idMaterial ? '' : 'servicio',
        })) }))),
      };
      setDoc(n); marcaGuardado(n); setQBlk({}); setEstExtra(null); setBorrador(null);
      aplicaEstatus(n.estatus, n.cotId);
      setModo('editor'); setTab('res'); setCapa(''); window.scrollTo(0, 0);
    } catch (e) { setCapa(''); avisa(msgDe(e), true); if (opc.desdeUrl) abrirLista(); ajustaHistorial(); }
  }
  /* levantamientos-v1: llena una cotización nueva con cliente, atención, ciudad y obra del levantamiento.
     Si el levantamiento ya tiene cotización, abre esa. */
  async function desdeLevantamiento(idLev, def, clientes) {
    setCapa(`Abriendo ${idLev}…`);
    try {
      const r = await api('levParaCotizacion', TOKEN, idLev);
      if (r.cotizacionId) { setCapa(''); setLevLiga({ id: r.id }); abrirCot(r.cotizacionId, { forzar: true, def, lev: true, desdeUrl: true }); return; }
      const cat = r.idCliente ? (clientes || []).find((c) => c.id === r.idCliente) : null;
      const n = { ...DOC_VACIO, cond: { ...(def || COND_DEF) },
        cliSel: r.idCliente ? { id: r.idCliente, nombre: (cat && cat.nombre) || r.cliente } : null, cli: (cat && cat.nombre) || r.cliente || '',
        atencion: r.atencion || '', ciudad: r.ciudad || '', desc: r.descripcion || '' };
      setDoc(n); setSaved(huella({ ...DOC_VACIO, cond: { ...(def || COND_DEF) } })); setQBlk({}); aplicaEstatus(null, null); setEstExtra(null); setBorrador(null);
      setLevLiga({ id: r.id });
      setModo('editor'); setTab('res'); setCapa(''); window.scrollTo(0, 0);
    } catch (e) { setCapa(''); avisa(msgDe(e), true); abrirLista(adminRef.current); ajustaHistorial(); }
  }
  function recuperaBorrador() {
    const d = borrador; if (!d) return;
    const n = { cotId: d.cotId || null, estatus: d.estatus || null, cliSel: d.cliSel || null, cli: d.cli || '', atencion: d.atencion || '',
      ciudad: d.ciudad || '', desc: d.desc || '', notas: d.notas || '', bloques: conLlaves(d.bloques || []), cond: { ...COND_DEF, ...(d.cond || {}) } };
    setDoc(n); setQBlk({}); setBorrador(null); aplicaEstatus(n.estatus, n.cotId); setEstExtra(null);
    setModo('editor'); setTab('res'); window.scrollTo(0, 0);
  }
  function descartaBorrador() { try { localStorage.removeItem(DRAFT_KEY); } catch { /* nada */ } setBorrador(null); }

  /* ── cliente ── */
  const cliMatches = useMemo(() => {
    const q = (doc.cli || '').toUpperCase().trim(); if (!q) return [];
    return CLIENTES.filter((c) => String(c.nombre || '').toUpperCase().indexOf(q) >= 0).slice(0, 8);
  }, [doc.cli, CLIENTES]);

  /* ── moneda ── */
  function cbMoneda(v) {
    if (COT_BLOQ || (esUSD ? 'USD' : 'MXN') === v) return;
    setDoc((d) => {
      const c = { ...d.cond, moneda: v === 'USD' ? 'DÓLARES AMERICANOS' : 'MONEDA NACIONAL', codigoMoneda: v === 'USD' ? 'USD' : 'MXN' };
      if (v !== 'USD') delete c.tipoCambio;
      return { ...d, cond: c };
    });
  }

  /* ── bloques y partidas ── */
  function addBloque() {
    const n = (nombreBloque || '').trim();
    if (!n) { document.getElementById('cotzNombreBloque')?.focus(); return; }
    updBloques((bs) => [...bs, { _k: llave(), nombre: n.toUpperCase(), partidas: [] }]);
    setNombreBloque('');
  }
  const movb = (bi, dir) => updBloques((bs) => { const k = bi + dir; if (k < 0 || k >= bs.length) return bs; const a = [...bs]; [a[bi], a[k]] = [a[k], a[bi]]; return a; });
  const delblk = (bi) => updBloques((bs) => bs.filter((_, i) => i !== bi));
  const partidas = (bi, fn) => updBloques((bs) => bs.map((b, i) => (i === bi ? { ...b, partidas: fn(b.partidas) } : b)));
  const setP = (bi, pi, cambios) => partidas(bi, (ps) => ps.map((p, j) => (j === pi ? { ...p, ...cambios } : p)));
  const movp = (bi, pi, dir) => partidas(bi, (ps) => { const k = pi + dir; if (k < 0 || k >= ps.length) return ps; const a = [...ps]; [a[pi], a[k]] = [a[k], a[pi]]; return a; });
  const delp = (bi, pi) => partidas(bi, (ps) => ps.filter((_, j) => j !== pi));
  const updNum = (bi, pi, k, v) => setP(bi, pi, { [k]: Math.max(0, +v || 0) });
  const updPct = (bi, pi, v) => partidas(bi, (ps) => ps.map((p, j) => { if (j !== pi) return p; const m = +v || 0; return m < 100 ? { ...p, precio: round(p.costo / (1 - m / 100)) } : p; }));

  function addp(bi, k, prod) {
    partidas(bi, (ps) => [...ps, { _k: llave(), idMaterial: prod.id || '', marca: prod.marca, modelo: prod.modelo, descripcion: prod.descripcion,
      unidad: normUni(prod.unidad), claveSat: prod.claveSat, cantidad: 1, precio: esUSD ? 0 : prod.precioVenta, costo: esUSD ? 0 : prod.costo, esServicio: !!prod.esServicio }]);
    setQBlk((q) => ({ ...q, [k]: '' }));
  }
  function addManual(bi, k) {
    const q = (qBlk[k] || '').trim();
    setPideTipo({ fin: (t) => {
      partidas(bi, (ps) => [...ps, { _k: llave(), marca: '', modelo: '', descripcion: q || 'Partida nueva', unidad: t === 'servicio' ? 'SERVICIO' : 'PIEZA',
        claveSat: '', cantidad: 1, precio: 0, costo: 0, manual: true, tipoNuevo: t, esServicio: t === 'servicio' }]);
      setQBlk((x) => ({ ...x, [k]: '' }));
    } });
  }
  function cambiaTipo(bi, pi, t) {
    partidas(bi, (ps) => ps.map((p, j) => {
      if (j !== pi) return p;
      const n = { ...p, tipoNuevo: t, esServicio: t === 'servicio' };
      if (t === 'servicio' && (!n.unidad || normUni(n.unidad) === 'PIEZA')) n.unidad = 'SERVICIO';
      if (t === 'material' && normUni(n.unidad) === 'SERVICIO') n.unidad = 'PIEZA';
      return n;
    }));
  }
  function finRenombre(bi, guardar) {
    const r = renombrando; if (!r) return;
    setRenombrando(null);
    if (!guardar) return;
    const n = (r.txt || '').trim().replace(/\s+/g, ' ').toUpperCase();
    const ant = doc.bloques[bi] && doc.bloques[bi].nombre;
    if (!n || n === ant) return;
    if (doc.bloques.some((b, i) => i !== bi && String(b.nombre).toUpperCase() === n)) { avisa(`Ya hay un bloque llamado ${n}. Usa otro nombre.`, true); return; }
    updBloques((bs) => bs.map((b, i) => (i === bi ? { ...b, nombre: n } : b)));
  }

  /* Da de alta la partida en el catálogo y la amarra a su id de material (crearProducto también registra el costo). */
  async function guardarEnCatalogo(bi, pi) {
    const p = doc.bloques[bi].partidas[pi];
    const nombre = (p.descripcion || '').trim();
    if (!nombre) { avisa('Escribe la descripción antes de guardarlo en el catálogo.', true); return; }
    const satC = String(p.claveSat || '').replace(/[​-‍⁠﻿\s]/g, '');
    if (p.tipoNuevo !== 'servicio' && !/^\d{8}$/.test(satC)) { avisa('Para guardarlo en el catálogo, la clave SAT es obligatoria (8 dígitos).', true); return; }
    if (!p.unidad) { avisa('Elige la unidad.', true); return; }
    const tcC = esUSD ? (Number(doc.cond.tipoCambio) || 0) : 1;   /* moneda-catalogo-v1 */
    if (esUSD && !(tcC > 0)) { avisa('Captura primero el tipo de cambio estimado: el catálogo está en pesos y el costo se convierte con él.', true); return; }
    if (!(p.costo > 0) && !(await confirmar('Este producto va con costo 0. Se puede guardar, pero la utilidad y el comparativo de compras van a salir mal hasta que le pongas costo.\n\n¿Guardarlo de todos modos?', { si: 'Guardar así' }))) return;
    const uni = normUni(p.unidad), k = p._k;
    setCapa('Guardando en el catálogo…');
    try {
      const r = await api('crearProducto', TOKEN, {
        nombre, codigo: '', categoria: '', unidad: uni || 'PIEZA', stockMin: 0, notas: 'Alta desde cotización ' + (doc.cotId || FOLIO),
        costo: round(p.costo * tcC), precioVenta: round(p.precio * tcC), claveSat: satC || '', esServicio: p.tipoNuevo === 'servicio',
        marca: p.marca || '', modelo: p.modelo || '',
      });
      setCapa('');
      if (!r || !r.id) { avisa('No se pudo dar de alta.', true); return; }
      updBloques((bs) => bs.map((b) => ({ ...b, partidas: b.partidas.map((x) => (x._k === k ? { ...x, idMaterial: r.id, esServicio: x.tipoNuevo === 'servicio', manual: false, unidad: uni, claveSat: satC } : x)) })));
      setCATALOGO((c) => [...c, { id: r.id, marca: p.marca, modelo: p.modelo, descripcion: p.descripcion, unidad: uni, claveSat: satC,
        precioVenta: round(p.precio * tcC), costo: round(p.costo * tcC), esServicio: p.tipoNuevo === 'servicio' }]);
    } catch (e) { setCapa(''); avisa('No se pudo dar de alta: ' + msgDe(e), true); }
  }

  /* ── totales ── */
  const tot = useMemo(() => {
    let sub = 0; const m = { v: 0, c: 0 }, s = { v: 0, c: 0 }; let hay = false;
    doc.bloques.forEach((b) => b.partidas.forEach((p) => {
      hay = true; sub += p.cantidad * p.precio;
      const t = esServ(p) ? s : m; t.v += (p.cantidad || 0) * (p.precio || 0); t.c += (p.cantidad || 0) * (p.costo || 0);
    }));
    return { sub, iva: sub * 0.16, m, s, hay };
  }, [doc.bloques]);

  /* ═══════════ guardar ═══════════ */
  async function guardar(generar, despues) {
    if (COT_BLOQ) {
      setEdcMsg(`La cotización ${doc.cotId || ''} está AUTORIZADA y no se puede modificar. Usa "Solicitar edición" para pedir autorización al administrador.`);
      setTab('res'); return null;
    }
    const d = docRef.current;
    const nombre = d.cliSel ? d.cliSel.nombre : (d.cli || '').trim();
    if (!nombre) { avisa('Selecciona o escribe un cliente.', true); return null; }
    if (!d.desc.trim()) { avisa('Escribe la descripción del servicio.', true); return null; }
    if (esUSDde(d.cond) && !(Number(d.cond.tipoCambio) > 0)) { avisa('Captura el tipo de cambio estimado de la cotización en dólares.', true); return null; }
    if (!d.bloques.length) { avisa('Agrega al menos un bloque con partidas.', true); return null; }
    let sinCat = 0; d.bloques.forEach((b) => b.partidas.forEach((p) => { if (p.manual && p.tipoNuevo === 'material') sinCat++; }));
    if (sinCat && !(await confirmar(`Hay ${sinCat} material(es) que no están en el catálogo. Se guardarán, pero se tratarán como mano de obra: no entrarán al almacén ni al comparativo de compras.\n\n¿Guardar así?`, { si: 'Guardar así' }))) return null;

    const datos = {
      id: d.cotId, idCliente: d.cliSel ? d.cliSel.id : '', cliente: nombre, clienteNuevo: !d.cliSel,
      atencion: d.atencion, ciudad: d.ciudad, correo: '', descripcion: d.desc.trim(), notas: d.notas, generar: !!generar,
      condiciones: Object.keys(d.cond).length ? d.cond : undefined,
      idLevantamiento: (!d.cotId && levRef.current) ? levRef.current.id : undefined,   /* levantamientos-v1 */
      bloques: d.bloques.map((b) => ({ nombre: b.nombre, partidas: b.partidas.map((p) => ({ idMaterial: p.idMaterial || '', marca: p.marca, modelo: p.modelo,
        descripcion: p.descripcion, unidad: normUni(p.unidad), cantidad: p.cantidad, precio: p.precio, costo: p.costo, claveSat: p.claveSat })) })),
    };
    setCapa('Guardando…');
    try {
      const r = await api('crearCotizacion', TOKEN, datos);
      setCapa(`${r.id || r.folio} guardada${r.idLevantamiento ? ' y ligada a ' + r.idLevantamiento : ''}`);
      const n = { ...docRef.current, cotId: r.id || null, estatus: r.estatus || null };
      setDoc(n); docRef.current = n; marcaGuardado(n); aplicaEstatus(n.estatus, n.cotId);
      if (typeof despues === 'function') { try { despues(r); } catch (e) { console.error(e); } }
      setTimeout(() => setCapa(''), 800);
      return r;
    } catch (e) { setCapa(''); avisa('Error: ' + msgDe(e), true); return null; }
  }

  /* ── descargas ── */
  async function descargarExcel(formato, cual) {
    formato = formato === 'pdf' ? 'pdf' : 'xlsx'; cual = cual || formato;
    const id = docRef.current.cotId;
    if (!id) { avisa(`Guarda la cotización antes de generar el ${formato === 'pdf' ? 'PDF' : 'Excel'}.`, true); return; }
    setGenerando((g) => ({ ...g, [cual]: true }));
    try {
      const r = await api('exportarCotizacion', TOKEN, id, formato);
      window.location.href = conParam(r.url, 'v=' + Date.now());
    } catch (e) { avisa('No se pudo generar: ' + msgDe(e), true); }
    setGenerando((g) => ({ ...g, [cual]: false }));
  }
  function refrescarPdf() {
    if (!doc.cotId || hayCambios) guardar(false, () => setTimeout(() => descargarExcel('pdf', 'refpdf'), 900));
    else descargarExcel('pdf', 'refpdf');
  }
  /* Enviar = guardar si hace falta + abrir el correo predeterminado + bajar el PDF (cotizacion-enviar-v1) */
  function enviarCot() {
    const est = doc.estatus, esBorrador = !est || est === 'Borrador';
    if (!doc.cotId || esBorrador || hayCambios) guardar(esBorrador, (r) => abreCorreo(r && (r.id || r.folio)));
    else abreCorreo(doc.cotId);
  }
  function abreCorreo(id) {
    const d = docRef.current; id = id || d.cotId; if (!id) return;
    let cli = null; try { if (d.cliSel && d.cliSel.id) cli = CLIENTES.find((c) => c.id === d.cliSel.id) || null; } catch { /* nada */ }
    const para = String((cli && cli.correo) || '').replace(/\s+/g, '').toLowerCase();
    const saludo = String(d.atencion || (d.cliSel ? d.cliSel.nombre : '') || '').trim();
    const desc = String(d.desc || '').trim(), nl = '\r\n', yo = String((usuario && usuario.nombre) || '').trim();
    const cuerpo = `Estimado(a) ${saludo}:${nl}${nl}Le hacemos llegar la cotización ${id}${desc ? ' correspondiente a: ' + desc : ''}.${nl}` +
      `Encontrará el detalle en el archivo PDF adjunto. Quedamos atentos a sus comentarios.${nl}${nl}Saludos cordiales,${nl}${yo ? yo + nl : ''}Orange Domotics`;
    const asunto = `Cotización ${id}${desc ? ' — ' + desc : ''} — Orange Domotics`;
    const a = document.createElement('a');
    a.href = 'mailto:' + encodeURIComponent(para).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(asunto) + '&body=' + encodeURIComponent(cuerpo);
    a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => descargarExcel('pdf'), 1500);
  }
  /* Imprimir: arma el PDF y abre la ventana de impresión del documento (cotizacion-imprimir-v1) */
  async function imprimePdf(id) {
    setGenerando((g) => ({ ...g, imprimir: true }));
    try {
      const r = await api('exportarCotizacion', TOKEN, id, 'pdf');
      const url = conParam(r.url, 'ver=1&v=' + Date.now());
      document.getElementById('cotImpFrame')?.remove();
      const f = document.createElement('iframe'); f.id = 'cotImpFrame';
      f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
      let listo = false;
      f.onload = () => {
        if (listo) return; listo = true;
        setTimeout(() => {
          try { f.contentWindow.focus(); f.contentWindow.print(); } catch { window.open(url, '_blank'); }
          setGenerando((g) => ({ ...g, imprimir: false }));
        }, 400);
      };
      f.src = url; document.body.appendChild(f);
      setTimeout(() => { if (!listo) { listo = true; window.open(url, '_blank'); setGenerando((g) => ({ ...g, imprimir: false })); } }, 15000);
    } catch (e) { setGenerando((g) => ({ ...g, imprimir: false })); avisa('No se pudo preparar el PDF para imprimir: ' + msgDe(e), true); }
  }
  function imprimirCot() {
    if (!doc.cotId || hayCambios) guardar(false, (r) => imprimePdf((r && r.id) || docRef.current.cotId));
    else imprimePdf(doc.cotId);
  }
  /* Catálogo de conceptos: Excel sin precios (cotizacion-catalogo-v1) */
  async function bajaCatalogo(id) {
    setGenerando((g) => ({ ...g, catalogo: true }));
    try {
      const r = await api('exportarCatalogo', TOKEN, id);
      window.location.href = conParam(r.url, 'v=' + Date.now());
    } catch (e) { avisa('No se pudo generar el catálogo: ' + msgDe(e), true); }
    setGenerando((g) => ({ ...g, catalogo: false }));
  }
  function catalogoCot() {
    if (!doc.cotId || hayCambios) guardar(false, (r) => bajaCatalogo((r && r.id) || docRef.current.cotId));
    else bajaCatalogo(doc.cotId);
  }

  /* ── condiciones ── */
  async function condPred(guardarComo) {
    if (!guardarComo) { upd({ cond: { ...COND_DEF } }); return; }
    if (!(await confirmar('¿Usar estas condiciones como las predeterminadas para las cotizaciones NUEVAS?', { si: 'Usar como predeterminadas' }))) return;
    try {
      const r = await api('setConfiguracion', TOKEN, doc.cond);
      setCOND_DEF(r || doc.cond);
      avisa('Listo: las cotizaciones nuevas empezarán con estas condiciones.');
    } catch (e) { avisa(msgDe(e), true); }
  }

  /* ═══════════ NAS: carpeta del proyecto al autorizar ═══════════ */
  function resumenCreada(r) {
    return <>Carpeta del proyecto creada en el NAS:<br /><b>{r.carpeta}</b>
      {r.copiadas && r.copiadas.length ? <><br />Cotización guardada: {r.copiadas.join(', ')}</> : null}
      {r.fallas && r.fallas.length ? <><br /><span style={{ color: 'var(--ambar)' }}>No se pudo guardar: {r.fallas.join(' · ')}</span></> : null}</>;
  }
  async function nasAbrir(ref) {
    try {
      const r = await api('nasPreparar', TOKEN, ref);
      if (r.estado === 'elegir') {
        const lista = (r.opciones || []).slice();
        setNas({ ref, r, lista, sel: lista[0] ? lista[0].nombre : '__nuevo', nuevo: r.nombreNuevo || '', nom: r.descripcion || '', bus: '', prev: null, err: '', creando: false });
        return;
      }
      if (r.estado === 'sinNas') avisa(<>El NAS no está disponible ahora. La carpeta del proyecto {r.proyecto} se puede crear después desde el proyecto.</>);
      else if (r.estado === 'creada') avisa(resumenCreada(r));
      else if (r.estado === 'yaTiene' && r.copiadas && r.copiadas.length) avisa('Guardada en la carpeta del proyecto: ' + r.copiadas.join(', '));
    } catch (e) { avisa('Carpeta del NAS: ' + msgDe(e)); }
  }
  const nasElegido = nas ? (nas.sel === '__nuevo' ? (nas.nuevo || '').trim() : nas.sel) : '';
  useEffect(() => {
    if (!nas) return undefined;
    const cli = nasElegido, nom = (nas.nom || '').trim().toUpperCase();
    if (!cli) { setNas((x) => x && { ...x, prev: { vacio: true } }); return undefined; }
    const t = setTimeout(() => {
      api('nasDestino', TOKEN, cli)
        .then((d) => setNas((x) => x && { ...x, prev: { d, nom } }))
        .catch((e) => setNas((x) => x && { ...x, prev: { err: msgDe(e) } }));
    }, 180);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nas && nas.ref, nasElegido, nas && nas.nom]);
  function nasEligeBusqueda(n) {
    setNas((x) => {
      const lista = x.lista.some((o) => o.nombre === n) ? x.lista : [...x.lista, { nombre: n, parecido: null, tieneProyectos: false, ultimo: 0 }];
      return { ...x, lista, sel: n, bus: '' };
    });
    api('nasDestino', TOKEN, n).then((d) => setNas((x) => x && { ...x, lista: x.lista.map((o) => (o.nombre === n ? { ...o, tieneProyectos: d.tieneProyectos, ultimo: parseInt(d.consecutivo, 10) - 1 } : o)) })).catch(() => {});
  }
  async function nasCrear() {
    const cli = nasElegido, nom = (nas.nom || '').trim();
    if (!cli) { setNas({ ...nas, err: 'Elige la carpeta del cliente o escribe el nombre de la nueva.' }); return; }
    if (!nom) { setNas({ ...nas, err: 'Escribe el nombre de la carpeta del proyecto.' }); return; }
    setNas({ ...nas, err: '', creando: true });
    try {
      const x = await api('nasCrearCarpeta', TOKEN, nas.ref, cli, nom);
      setNas(null); avisa(resumenCreada(x));
    } catch (e) { setNas((y) => y && { ...y, creando: false, err: msgDe(e) }); }
  }
  useEffect(() => {
    if (!nas) return undefined;
    const k = (e) => { if (e.key === 'Escape') setNas(null); };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, [nas]);

  /* ═══════════ pintar ═══════════ */
  const folioTxt = doc.cotId || FOLIO;
  const bajadaEditor = `${folioTxt} ${doc.cliSel ? doc.cliSel.nombre : (doc.cli || '')} ${doc.desc || ''}`.toUpperCase().trim();
  const bajada = modo === 'lista'
    ? (listaCargando ? 'Cargando…' : `${listaFiltrada.length}${listaFiltrada.length === 1 ? ' cotización' : ' cotizaciones'}`)
    : bajadaEditor;
  const tcVal = doc.cond.tipoCambio;

  function utilTxt(b) {
    let v = 0, c = 0; b.partidas.forEach((p) => { v += p.cantidad * p.precio; c += p.cantidad * p.costo; });
    const u = v - c, pct = v > 0 ? Math.round((u / v) * 1000) / 10 : null;
    return <>Costo <b>{fmt.format(round(c))}</b> · Utilidad <b style={{ color: u < 0 ? 'var(--rojo)' : 'var(--verde)' }}>{fmt.format(round(u))}{pct == null ? '' : ` (${pct}%)`}</b></>;
  }
  function filaTipo(nom, color, t) {
    const u = t.v - t.c, pct = t.v > 0 ? ` (${Math.round((u / t.v) * 1000) / 10}%)` : '';
    return (
      <div style={{ marginTop: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700 }}>
          <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 3, background: color, marginRight: 6 }} />{nom}</span>
          <span>Venta {fmt.format(round(t.v))}</span>
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--texto-2)', marginLeft: 15 }}>
          Costo {fmt.format(round(t.c))} · Utilidad <b style={{ color: u < 0 ? 'var(--rojo)' : 'var(--verde)' }}>{fmt.format(round(u))}{pct}</b>
        </div>
      </div>
    );
  }
  function notaUSD() {
    if (!esUSD) return null;
    const tc = Number(doc.cond.tipoCambio) || 0; let v = 0, c = 0;
    doc.bloques.forEach((b) => b.partidas.forEach((p) => { v += (p.cantidad || 0) * (p.precio || 0); c += (p.cantidad || 0) * (p.costo || 0); }));
    if (!(tc > 0)) return <div style={{ fontSize: 11.5, color: 'var(--rojo)', margin: '6px 0' }}>Captura el tipo de cambio estimado para ver la utilidad en pesos.</div>;
    return <div style={{ fontSize: 11.5, color: 'var(--texto-2)', margin: '6px 0' }}>Cotización en dólares, tipo de cambio estimado {tc}: venta ≈ <b>{PESOS.format(round(v * tc))}</b> · utilidad ≈ <b>{PESOS.format(round((v - c) * tc))}</b> (en pesos, sin IVA). La compra real se hace en pesos.</div>;
  }

  const CH = { fontSize: 11, color: 'var(--texto-3)', marginTop: 8 };
  const pAut = <span className="pill ok">Autorizada</span>;
  const pBloq = <> <span className="pill info">🔒 Solo lectura</span></>;
  function estatusAutorizada() {
    const e = edc.ult;
    const btnSol = <div style={{ marginTop: 10 }}><button className="btn sec mini" type="button" onClick={() => setEdcForm({ motivo: '', err: '', enviando: false })}>Solicitar edición</button></div>;
    if (edcForm) {
      return (
        <>{pAut}{pBloq}
          <div style={{ marginTop: 10 }}>
            <label>Motivo del cambio</label>
            <textarea autoFocus value={edcForm.motivo} onChange={(ev) => setEdcForm({ ...edcForm, motivo: up(ev) })} />
            {edcForm.err && <div style={{ fontSize: 11.5, color: 'var(--rojo)', marginTop: 6 }}>{edcForm.err}</div>}
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <button className="btn pri mini" type="button" disabled={edcForm.enviando} onClick={edcEnvia}>Enviar solicitud</button>
              <button className="btn sec mini" type="button" disabled={edcForm.enviando} onClick={() => setEdcForm(null)}>Cancelar</button>
            </div>
          </div>
        </>
      );
    }
    let h;
    if (!e) h = <>{pAut}{pBloq}</>;
    else if (e.esAdmin) h = <>{pAut}<div style={CH}>Autorizada. Como administrador puedes editarla; al guardar se avisa por Slack con el total anterior y el nuevo, y queda registrado.</div></>;
    else {
      const u = e.ultima;
      if (u && u.estatus === 'Pendiente') h = <>{pAut} <span className="pill ojo">Edición pendiente</span><div style={CH}>Pediste editarla el {fechaMx(u.fecha)}: “{u.motivo}”. Cuando el administrador responda, lo verás aquí al abrir la cotización.</div></>;
      else if (u && u.estatus === 'Autorizada') h = <>{pAut} <span className="pill ok">✏️ Edición autorizada</span><div style={CH}>{u.resueltaPor || 'El administrador'} autorizó un cambio. Puedes editar y <b>guardar una vez</b>; al guardar se vuelve a bloquear. El proyecto y la cobranza toman los cambios.</div></>;
      else if (u && u.estatus === 'Rechazada') h = <>{pAut}{pBloq}<div style={{ ...CH, color: 'var(--rojo)' }}>El administrador rechazó tu solicitud de edición del {fechaMx(u.fecha)}.</div>{btnSol}</>;
      else h = <>{pAut}{pBloq}<div style={CH}>Está autorizada; no se puede modificar. Si necesitas cambiarla, pide autorización al administrador.</div>{btnSol}</>;
    }
    return <>{h}{edc.err && <div style={{ fontSize: 11, color: 'var(--rojo)', marginTop: 6 }}>No pude consultar el permiso de edición: {edc.err}</div>}</>;
  }
  function tarjetaEstatus() {
    const est = doc.estatus;
    if (!doc.cotId || !est) {
      return <><span className="pill ojo">Sin guardar</span><div style={{ fontSize: 11, color: 'var(--texto-3)', marginTop: 7 }}>Guarda la cotización para poder cambiar su estatus.</div></>;
    }
    if (est === 'Cancelada') {
      return <><span className="pill mal">Cancelada</span>
        <div style={CH}>Está cancelada y no aparece en la lista normal.{ES_ADMIN ? '' : ' Solo un administrador puede restaurarla.'}</div>
        {ES_ADMIN && <div style={{ marginTop: 9 }}><button className="btn sec mini" type="button" onClick={() => restauraCot(doc.cotId)}>Restaurar</button></div>}</>;
    }
    if (est === 'Autorizada') {
      return <div>{estatusAutorizada()}
        {edcMsg && <div style={{ fontSize: 11, color: 'var(--rojo)', marginTop: 8 }}>{edcMsg}</div>}
        {estExtra && <div style={{ fontSize: 11.5, color: 'var(--texto-2)', marginTop: 6 }}>{estExtra}</div>}</div>;
    }
    const clase = est === 'Rechazada' ? 'mal' : 'info';
    return (
      <>
        <span className={`pill ${clase}`}>{est}</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 9 }}>
          {['Enviada', 'Autorizada', 'Rechazada'].filter((x) => x !== est).map((x) => (
            <button key={x} className="btn sec mini" type="button" onClick={() => pideEstatus(x)}>{x}</button>
          ))}
        </div>
        <div style={{ fontSize: 11, color: 'var(--texto-3)', marginTop: 8 }}>Al autorizarla nace su proyecto.</div>
        {estPide && (
          <div className="autBox">
            <div className="tt">¿Marcar {doc.cotId} como {estPide}?{estPide === 'Autorizada' ? ' Se creará su proyecto.' : ''}</div>
            <div className="pie">
              <button className="btn pri mini" type="button" onClick={confirmaEstatus}>Sí, marcar {estPide}</button>
              <button className="btn sec mini" type="button" onClick={() => setEstPide(null)}>Cancelar</button>
            </div>
          </div>
        )}
        {aut && (
          <div className="autBox">
            <div className="tt">Autorizar {aut.id}{aut.cliente ? ` · ${aut.cliente}` : ''}</div>
            <label className="op"><input type="radio" name="autModo" checked={aut.modo === 'nuevo'} onChange={() => setAut({ ...aut, modo: 'nuevo' })} />
              <span><b>Proyecto nuevo</b><small>Nace su propio proyecto y su cuenta de cobranza.</small></span></label>
            <label className={`op${aut.proyectos.length ? '' : ' off'}`}><input type="radio" name="autModo" disabled={!aut.proyectos.length} checked={aut.modo === 'adicional'} onChange={() => setAut({ ...aut, modo: 'adicional' })} />
              <span><b>Adicional de un proyecto existente</b>
                <small>{aut.proyectos.length ? `Solo proyectos abiertos de este cliente (${aut.proyectos.length}).` : `Este cliente no tiene proyectos abiertos en ${aut.moneda || 'MXN'}.`}</small></span></label>
            {aut.proyectos.length > 0 && (
              <select disabled={aut.modo !== 'adicional'} value={aut.sel} onChange={(e) => setAut({ ...aut, sel: e.target.value })}>
                {aut.proyectos.map((p) => <option key={p.id} value={p.id}>{p.id} · {p.nombre}{/cierre/i.test(p.estatus) ? ' (en cierre)' : ''}</option>)}
              </select>
            )}
            <div className="err">{aut.err}</div>
            <div className="pie">
              <button className="btn pri mini" type="button" disabled={aut.enviando} onClick={autConfirma}>{aut.modo === 'adicional' ? 'Autorizar como adicional' : 'Autorizar y crear proyecto'}</button>
              <button className="btn sec mini" type="button" onClick={() => setAut(null)}>Cancelar</button>
            </div>
          </div>
        )}
        {estExtra && <div style={{ fontSize: 11.5, color: 'var(--texto-2)', marginTop: 6 }}>{estExtra}</div>}
      </>
    );
  }

  function selUni(bi, pi, p) {
    const cur = String(p.unidad || '').trim().toUpperCase(), want = UNI_ALIAS[cur] || cur;
    const hit = UNIDADES.some((u) => String(u.nombre).toUpperCase() === want);
    const valor = hit ? (UNIDADES.find((u) => String(u.nombre).toUpperCase() === want) || {}).nombre : (p.unidad || '');
    return (
      <select className="txt" title="Unidad (con su clave SAT)" style={{ flex: '0 0 136px' }} disabled={COT_BLOQ}
        value={valor} onChange={(e) => setP(bi, pi, { unidad: e.target.value })}>
        <option value="">Unidad…</option>
        {cur && !hit && <option value={p.unidad}>{p.unidad}</option>}
        {UNIDADES.map((u) => <option key={u.nombre} value={u.nombre}>{u.nombre}{u.claveSat ? ` · ${u.claveSat}` : ''}</option>)}
      </select>
    );
  }

  function filaPartida(b, bi, p, pi) {
    const n = b.partidas.length, ro = COT_BLOQ;
    const celdas = (
      <>
        <td className="num"><Num min="0" step="any" value={p.cantidad} style={{ width: 64 }} readOnly={ro} onVal={(v) => updNum(bi, pi, 'cantidad', v)} /></td>
        <td className="num"><Num className="inpV" min="0" step="0.01" value={p.precio} style={{ width: 82 }} readOnly={ro} onVal={(v) => updNum(bi, pi, 'precio', v)} /></td>
        <td className="num"><Num className="inpC" min="0" step="0.01" value={p.costo} style={{ width: 82 }} readOnly={ro} onVal={(v) => updNum(bi, pi, 'costo', v)} /></td>
        <td className="num"><Num className="inpP" step="0.1" max="99.9" value={pctDe(p)} style={{ width: 58 }} readOnly={ro} title="% de margen de ganancia (sobre la venta)" onVal={(v) => updPct(bi, pi, v)} /></td>
        <td className="num imp">{fmt.format(round(p.cantidad * p.precio))}</td>
        <td><div className="acc">
          <button className="mv" type="button" title="Subir" disabled={ro || pi === 0} onClick={() => movp(bi, pi, -1)}>▲</button>
          <button className="mv" type="button" title="Bajar" disabled={ro || pi === n - 1} onClick={() => movp(bi, pi, 1)}>▼</button>
          <button className="xbtn" type="button" title="Quitar" disabled={ro} onClick={() => delp(bi, pi)}>×</button>
        </div></td>
      </>
    );
    if (p.manual) {
      const srv = p.tipoNuevo === 'servicio';
      return (
        <tr key={p._k} className="pitem manual"><td>
          <input className="txt" type="text" value={p.descripcion || ''} placeholder="Descripción del material" readOnly={ro} onChange={(e) => setP(bi, pi, { descripcion: up(e) })} />
          <div style={{ display: 'flex', gap: 5, marginTop: 5, flexWrap: 'wrap' }}>
            <input className="txt" type="text" value={p.marca || ''} placeholder="Marca" readOnly={ro} onChange={(e) => setP(bi, pi, { marca: up(e) })} style={{ flex: '1 1 110px', minWidth: 96 }} />
            <input className="txt" type="text" value={p.modelo || ''} placeholder="Modelo" readOnly={ro} onChange={(e) => setP(bi, pi, { modelo: up(e) })} style={{ flex: '1 1 110px', minWidth: 96 }} />
            {selUni(bi, pi, p)}
            <input className="txt" type="text" value={p.claveSat || ''} placeholder="Clave SAT" readOnly={ro} onChange={(e) => setP(bi, pi, { claveSat: up(e) })} style={{ flex: '0 0 108px' }} />
          </div>
          <div className="avisoManual">
            <span style={{ display: 'inline-flex', gap: 4 }}>
              <button className={`btn mini ${srv ? 'sec' : 'pri'}`} type="button" disabled={ro} onClick={() => cambiaTipo(bi, pi, 'material')}>Material</button>
              <button className={`btn mini ${srv ? 'pri' : 'sec'}`} type="button" disabled={ro} onClick={() => cambiaTipo(bi, pi, 'servicio')}>Servicio</button>
            </span>
            <span>{srv ? <>Cuenta como <b>mano de obra</b>: no entra al almacén ni al comparativo de compras.</> : '⚠️ Material fuera del catálogo: guárdalo para que entre al almacén y al comparativo de compras.'}</span>
            <button className="btn verde mini" type="button" disabled={ro} style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }} onClick={() => guardarEnCatalogo(bi, pi)}>＋ Guardar en catálogo como {srv ? 'servicio' : 'material'}</button>
          </div>
        </td>{celdas}</tr>
      );
    }
    const servicio = !p.idMaterial || !!p.esServicio;
    return (
      <tr key={p._k} className="pitem"><td>
        <div className="pdesc">{p.descripcion}</div>
        <div className="psub">{servicio
          ? <><span className="pill info">servicio</span> se ejecuta, no se compra</>
          : `${[p.marca, p.modelo].filter(Boolean).join(' · ')} · ${p.unidad || ''} · SAT ${p.claveSat || '—'}`}</div>
      </td>{celdas}</tr>
    );
  }

  function bloque(b, bi) {
    const sub = b.partidas.reduce((s, p) => s + p.cantidad * p.precio, 0);
    const q = qBlk[b._k] || '';
    let res = null;
    if (q) {
      const Q = q.toUpperCase();
      const ms = CATALOGO.filter((p) => `${p.marca} ${p.modelo} ${p.descripcion}`.toUpperCase().indexOf(Q) >= 0).slice(0, 7);
      res = (
        <div className="res">
          {ms.length ? ms.map((p, i) => (
            <div key={p.id || i} onClick={() => addp(bi, b._k, p)}>
              {p.esServicio && <><span className="pill info">servicio</span> </>}<b>{p.marca}</b> {p.modelo} — {p.descripcion} · <span style={{ color: 'var(--texto-3)' }}>{fmt.format(p.precioVenta || 0)}</span>
            </div>
          )) : <div style={{ color: 'var(--texto-3)' }}>Sin coincidencias en el catálogo</div>}
          <div className="nuevo" onClick={() => addManual(bi, b._k)}>＋ Agregar «{q}» como partida nueva</div>
        </div>
      );
    }
    const ren = renombrando && renombrando.k === b._k;
    return (
      <div className="blk" key={b._k}>
        <div className="bcab">
          <span className="bn" title="Clic para cambiar el nombre del bloque" onClick={() => { if (!ren && !COT_BLOQ) setRenombrando({ k: b._k, txt: b.nombre }); }}>
            ◆ {ren ? (
              <input type="text" autoFocus maxLength={60} value={renombrando.txt}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setRenombrando({ k: b._k, txt: up(e) })}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); finRenombre(bi, true); } else if (e.key === 'Escape') { e.preventDefault(); finRenombre(bi, false); } }}
                onBlur={() => finRenombre(bi, true)} />
            ) : b.nombre}
          </span>
          <span className="mvb">
            <button className="mv" type="button" title="Subir bloque" disabled={COT_BLOQ || bi === 0} onClick={() => movb(bi, -1)}>▲</button>
            <button className="mv" type="button" title="Bajar bloque" disabled={COT_BLOQ || bi === doc.bloques.length - 1} onClick={() => movb(bi, 1)}>▼</button>
          </span>
          <button className="xbtn" type="button" style={{ fontSize: 11.5, fontWeight: 600 }} disabled={COT_BLOQ} onClick={() => delblk(bi)}>quitar bloque</button>
          <span className="butil">{utilTxt(b)}</span>
          <span className="bsub">Subtotal <b className="subval">{fmt.format(round(sub))}</b></span>
        </div>
        {b.partidas.length ? (
          <div className="tablaWrap"><table>
            <thead><tr><th>Descripción</th><th className="num">Cant</th><th className="num">Venta</th><th className="num">Costo</th><th className="num">%</th><th className="num">Importe</th><th></th></tr></thead>
            <tbody>{b.partidas.map((p, pi) => filaPartida(b, bi, p, pi))}</tbody>
          </table></div>
        ) : <div className="vacio">Sin partidas. Búscalas abajo.</div>}
        <div className="buscador">
          <input className="buscaProd" type="text" placeholder="Buscar producto por marca, modelo o descripción…" value={q} readOnly={COT_BLOQ}
            onChange={(e) => { const v = up(e); setQBlk((x) => ({ ...x, [b._k]: v })); }} />
          {res}
        </div>
      </div>
    );
  }

  function panelLista() {
    const ests = ['', 'Borrador', 'Enviada', 'Autorizada', 'Rechazada'].concat(ES_ADMIN ? ['Cancelada'] : []);
    const dinero = (c) => { const t = Number(c.total) || 0; return c.moneda === 'USD' ? 'US$' + t.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : PESOS.format(t); };
    return (
      <section className="cpLista">
        {borrador && (
          <div className="borrador">
            <span style={{ flex: 1, minWidth: 220 }}>Hay una cotización sin guardar de <b>{new Date(borrador.ts).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</b>{borrador.desc ? <> («{borrador.desc}»)</> : ''}. ¿Quieres recuperarla?</span>
            <button className="btn pri mini" type="button" onClick={recuperaBorrador}>Recuperar</button>
            <button className="btn sec mini" type="button" onClick={descartaBorrador}>Descartar</button>
          </div>
        )}
        <div className="cpCaja">
          <div className="cpFiltros">
            <input className="lq" type="text" autoComplete="off" placeholder="Buscar por folio, cliente o descripción…" value={LF.q} onChange={(e) => setLF({ ...LF, q: e.target.value })} />
            <div className="chipsL">
              {ests.map((e) => {
                const n = LISTA.filter((c) => (e ? c.estatus === e : c.estatus !== 'Cancelada')).length;
                return <button key={e || 'todas'} type="button" className={LF.est === e ? 'on' : ''} onClick={() => { setLF({ ...LF, est: e }); quitaFiltroUrl(); }}>{e || 'Todas'}<i>{n}</i></button>;
              })}
              <span className="sepL" />
              {['MXN', 'USD'].map((m) => {
                const n = LISTA.filter((c) => c.estatus !== 'Cancelada' && (c.moneda || 'MXN') === m).length;
                return <button key={m} type="button" className={`monC ${m.toLowerCase()}${LF.mon === m ? ' on' : ''}`} onClick={() => setLF({ ...LF, mon: LF.mon === m ? '' : m })}>{m}<i>{n}</i></button>;
              })}
            </div>
          </div>
          {ES_ADMIN && SOLS.length > 0 && (
            <div className="lSol">
              <div style={{ margin: '0 18px 8px', padding: '10px 12px', borderRadius: 10, background: 'rgba(180,72,63,.08)', border: '1px solid rgba(180,72,63,.25)' }}>
                <b style={{ color: 'var(--rojo)', fontSize: 12.5 }}>{SOLS.length}{SOLS.length === 1 ? ' solicitud pendiente' : ' solicitudes pendientes'}</b>
                {SOLS.map((s, i) => {
                  const st = SOLEST[i] || {};
                  return (
                    <div key={s.tipo + s.id} style={{ marginTop: 8, fontSize: 12.5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <div style={{ flex: 1, minWidth: 220 }}>
                        {s.tipo === 'editar' ? <span className="pill info">Editar</span> : <span className="pill mal">Eliminar</span>}{' '}
                        <b>{s.cotizacion}</b> · {s.cliente} · {PESOS.format(s.total || 0)}{s.estatusCot === 'Autorizada' && <> · <b style={{ color: 'var(--rojo)' }}>AUTORIZADA</b></>}
                        <div style={{ color: 'var(--texto-3)', fontSize: 11.5 }}>{s.solicita} · {fechaMx(s.fecha)} — “{s.motivo}”</div>
                      </div>
                      {st.aviso ? (
                        <><span style={{ fontSize: 12, fontWeight: 600 }}>{st.aviso}</span><button className="btn sec mini" type="button" onClick={() => abrirLista()}>Entendido</button></>
                      ) : st.pide && st.ap && s.tipo === 'eliminar' ? (
                        <ModalBorrar titulo={`¿Autorizar la eliminación de ${s.cotizacion}?`} boton="Sí, autorizar y cancelarla" onConfirmar={() => solElimina(i)}
                          onCerrar={() => setSOLEST((x) => ({ ...x, [i]: {} }))}>
                          {s.cliente} · {PESOS.format(s.total || 0)}. La cotización se cancela: sale de la lista, pero se puede restaurar.
                          {s.estatusCot === 'Autorizada' && <div className="ojo">⚠ Está AUTORIZADA.</div>}
                        </ModalBorrar>
                      ) : st.pide ? (
                        <>
                          <span style={{ fontSize: 12, fontWeight: 600 }}>{st.ap ? '¿Autorizar la edición?' : '¿Rechazar la solicitud?'}</span>
                          {st.ap
                            ? <button className="btn verde mini" type="button" disabled={st.enviando} onClick={() => solSi(i)}>Sí, autorizar</button>
                            : <button className="btn sec mini" type="button" style={{ color: 'var(--rojo)' }} disabled={st.enviando} onClick={() => solSi(i)}>Sí, rechazar</button>}
                          <button className="btn sec mini" type="button" disabled={st.enviando} onClick={() => setSOLEST((x) => ({ ...x, [i]: {} }))}>No</button>
                        </>
                      ) : (
                        <>
                          <button className="btn sec mini" type="button" onClick={() => setSOLEST((x) => ({ ...x, [i]: { pide: true, ap: true } }))}>Autorizar</button>
                          <button className="btn sec mini" type="button" onClick={() => setSOLEST((x) => ({ ...x, [i]: { pide: true, ap: false } }))}>Rechazar</button>
                        </>
                      )}
                      {st.err && <div style={{ flexBasis: '100%', fontSize: 11.5, color: 'var(--rojo)' }}>{st.err}</div>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <div className="lcuerpo">
            {listaErr ? <div className="vacio">{listaErr}</div>
              : listaCargando && !LISTA.length ? <div className="vacio">Cargando…</div>
              : !listaFiltrada.length ? <div className="vacio">{LISTA.length ? 'Nada coincide con la búsqueda.' : 'Todavía no hay cotizaciones guardadas.'}</div>
              : (
                <table className="cpTabla">
                  <thead><tr><Th o={ord} k="folio">Folio</Th><Th o={ord} k="cliente">Cliente</Th><Th o={ord} k="desc" className="cpOcM">Descripción</Th><Th o={ord} k="mon" className="cpOcC">Mon.</Th><Th o={ord} k="total" className="n">Total</Th><Th o={ord} k="util" className="n cpOcM">Utilidad</Th><Th o={ord} k="fecha" className="cpOcM">Fecha</Th><Th o={ord} k="estatus">Estatus</Th><th></th></tr></thead>
                  <tbody>
                    {listaFiltrada.map((c) => {
                      const clase = c.estatus === 'Autorizada' ? 'ok' : ((c.estatus === 'Rechazada' || c.estatus === 'Cancelada') ? 'mal' : 'info');
                      const usd = c.moneda === 'USD';
                      const filas = [
                        <tr key={c.id} className="f" onClick={() => abrirCot(c.id)}>
                          <td><b>{c.id}</b></td>
                          <td>{c.cliente || ''}</td>
                          <td className="cpDesc cpOcM" title={c.descripcion || ''}>{c.descripcion || ''}</td>
                          <td className="cpOcC"><span className={`monL ${usd ? 'usd' : 'mxn'}`}>{usd ? 'USD' : 'MXN'}</span></td>
                          <td className="n">{dinero(c)}</td>
                          <td className="n cpOcM">{c.utilidadPct == null ? '' : <b style={{ color: c.utilidadPct < 0 ? 'var(--rojo)' : 'var(--verde)' }}>{c.utilidadPct}%</b>}</td>
                          <td className="cpFecha cpOcM">{fechaC(c.fecha)}</td>
                          <td><span className={`pill ${clase}`}>{c.estatus || ''}</span></td>
                          <td className="cpAcc">
                            <MenuMas titulo={`Acciones de ${c.id}`} opciones={[
                              { t: 'Duplicar', ic: <Svg n="copia" />, on: () => duplicaCot(c.id) },
                              c.estatus === 'Cancelada'
                                ? ES_ADMIN && { t: 'Restaurar', ic: <Svg n="resta" />, on: () => restauraCot(c.id) }
                                : { t: ES_ADMIN ? 'Eliminar…' : 'Solicitar eliminación…', ic: <Svg n="borra" />, mal: true, on: () => eliminaCot(c.id) },
                            ]} />
                          </td>
                        </tr>,
                      ];
                      if (elim && elim.id === c.id && !(elim.info && elim.info.esAdmin)) filas.push(filaEliminar(c.id));
                      return filas;
                    })}
                  </tbody>
                </table>
              )}
          </div>
        </div>
      </section>
    );
  }
  /* Eliminar = cancelar (admin, escribiendo BORRAR) o pedir autorización (los demás, en el renglón) (cot-eliminar-autorizacion-v1) */
  function avisoAutorizada(i) {
    if (i.estatus !== 'Autorizada') return null;
    return (
        <div className="ojo" style={{ marginTop: 6, color: 'var(--rojo)', fontWeight: 600 }}>
          ⚠ Esta cotización está AUTORIZADA{i.idProyecto ? ` y ligada al proyecto ${i.idProyecto}${i.proyecto ? ` (${i.proyecto})` : ''}` : ''}.
          {i.idProyecto && <div style={{ fontWeight: 400, color: 'var(--texto-2)' }}>El proyecto NO se borra: conserva {i.reportes} reporte(s), {i.entradas} entrada(s) y {i.salidas} salida(s) de almacén{i.cuentas ? ` y ${i.cuentas} cuenta(s) de cobranza` : ''}.{i.otrasAutorizadas ? '' : ' Sin esta cotización el proyecto se queda sin meta cotizada.'}</div>}
        </div>
    );
  }
  function filaEliminar(id) {
    return (
      <tr key={id + '-elim'} className="cpElim"><td colSpan={9}>
        <div style={{ fontSize: 12.5 }}>
          <b>Solicitar eliminación</b>{' '}
          No tienes permiso para eliminar cotizaciones. Se enviará una solicitud al administrador y la cotización seguirá visible hasta que la autorice.
          {avisoAutorizada(elim.info || {})}
          <label style={{ marginTop: 10 }}>Motivo</label>
          <textarea autoFocus rows={2} value={elim.motivo} onChange={(e) => setElim({ ...elim, motivo: up(e) })} style={{ minHeight: 50 }} />
          {elim.err && <div style={{ fontSize: 11.5, color: 'var(--rojo)', marginTop: 6 }}>{elim.err}</div>}
          <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
            <button className="btn sec mini" type="button" style={{ color: 'var(--rojo)' }} disabled={elim.enviando} onClick={elimEnvia}>Enviar solicitud</button>
            <button className="btn sec mini" type="button" disabled={elim.enviando} onClick={() => setElim(null)}>No</button>
          </div>
        </div>
      </td></tr>
    );
  }

  function panelEditor() {
    return (
      <>
        {levLiga && (
          <div className="avisoManual" style={{ marginBottom: 14 }}>
            <span>📐 {doc.cotId ? <>Ligada al levantamiento <b>{levLiga.id}</b>.</> : <>Viene del levantamiento <b>{levLiga.id}</b>: al guardarla queda ligada y el levantamiento pasa a Cotizado. Al autorizarla, el proyecto usa la carpeta del levantamiento en el NAS.</>}</span>
            <button className="btn sec" type="button" style={{ marginLeft: 'auto', padding: '5px 10px', fontSize: 12 }} onClick={() => navigate('/levantamientos?id=' + encodeURIComponent(levLiga.id))}>Ver levantamiento</button>
          </div>
        )}
        <div className="tarjeta">
          <h2>Cliente y proyecto</h2>
          <div className="sub">Folio <b>{folioTxt}</b>{hayCambios && <span className="sinGuardar">● Sin guardar</span>}</div>
          <div className="cuerpo">
            <div className="campos cbCampos">
              <div className="cbAncho"><label>Descripción del servicio o proyecto</label>
                <input type="text" placeholder="—" value={doc.desc} readOnly={COT_BLOQ} onChange={(e) => upd({ desc: up(e) })} /></div>
              <div className="campo">
                <label>Cliente</label>
                <input className="cliBuscar" type="text" placeholder="Escribe para buscar…" autoComplete="off" value={doc.cli} readOnly={COT_BLOQ}
                  onChange={(e) => { upd({ cli: up(e), cliSel: null }); setCliAbierto(!!e.target.value.trim()); }} />
                {cliAbierto && !COT_BLOQ && (doc.cli || '').trim() && (
                  <div className="cliRes">
                    {cliMatches.length ? cliMatches.map((c) => (
                      <div key={c.id} onClick={() => { upd({ cliSel: c, cli: c.nombre, atencion: c.atencion || '' }); setCliAbierto(false); }}>{c.nombre}</div>
                    )) : <div style={{ color: 'var(--texto-3)' }}>Sin coincidencias — se dará de alta como cliente nuevo</div>}
                  </div>
                )}
              </div>
              <div><label>Atención</label><input type="text" placeholder="—" value={doc.atencion} readOnly={COT_BLOQ} onChange={(e) => upd({ atencion: up(e) })} /></div>
              <div><label>Ciudad</label><input type="text" placeholder="—" value={doc.ciudad} readOnly={COT_BLOQ} onChange={(e) => upd({ ciudad: up(e) })} /></div>
              <div className="cbAncho cbMonFila">
                <div><label>Moneda</label>
                  <div className="cbMon">
                    <button type="button" className={`mxn${!esUSD ? ' on' : ''}`} disabled={COT_BLOQ} onClick={() => cbMoneda('MXN')}>MXN</button>
                    <button type="button" className={`usd${esUSD ? ' on' : ''}`} disabled={COT_BLOQ} onClick={() => cbMoneda('USD')}>USD</button>
                  </div></div>
                {esUSD && (
                  <div className="tcWrap"><label>Tipo de cambio estimado</label>
                    <Num min="0" step="0.0001" placeholder="Ej. 17.50" readOnly={COT_BLOQ} value={tcVal || ''}
                      onVal={(v) => setDoc((d) => ({ ...d, cond: { ...d.cond, tipoCambio: Number(v) > 0 ? Number(v) : 0 } }))} /></div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="tarjeta cpTarjeta">
          <div className="cpTabs" role="tablist">
            <button type="button" className={`cpTab${tab === 'res' ? ' on' : ''}`} role="tab" onClick={() => setTab('res')}>Resumen</button>
            <button type="button" className={`cpTab${tab === 'cond' ? ' on' : ''}`} role="tab" onClick={() => setTab('cond')}>Condiciones comerciales</button>
            <button type="button" className={`cpTab${tab === 'notas' ? ' on' : ''}`} role="tab" onClick={() => setTab('notas')}>Notas{String(doc.notas || '').trim() && <span className="cpPunto" />}</button>
          </div>
          {tab === 'res' && (
            <div className="cpPanel"><div className="cpResumen">
              <div className="cpTot">
                <div className="tot"><span className="g">Subtotal</span><span>{fmt.format(round(tot.sub))}</span></div>
                <div className="tot"><span className="g">IVA 16%</span><span>{fmt.format(round(tot.iva))}</span></div>
                <div className="tot grande"><span>Total</span><span>{fmt.format(round(tot.sub + tot.iva))}</span></div>
                {tot.hay && (
                  <div style={{ borderTop: '1px solid var(--linea)', marginTop: 9, paddingTop: 8 }}>
                    <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--texto-3)' }}>Utilidad por tipo</div>
                    {notaUSD()}
                    {filaTipo('Materiales', 'var(--naranja)', tot.m)}
                    {filaTipo('Mano de obra', 'var(--azul)', tot.s)}
                  </div>
                )}
              </div>
              <div><div className="cpTit">Estatus</div><div>{tarjetaEstatus()}</div></div>
              <div><div className="cpTit">Acciones</div>
                <div>
                  <button className="btn pri btnAcc" type="button" disabled={COT_BLOQ} title="Abre tu correo con la cotización y descarga el PDF para adjuntarlo" onClick={enviarCot}><Svg n="correo" />Enviar</button>
                  <button className="btn sec btnAcc" type="button" disabled={!!generando.imprimir} title="Guarda si hace falta y manda el PDF de la cotización a la impresora" onClick={imprimirCot}><Svg n="imprimir" />{generando.imprimir ? 'Preparando…' : 'Imprimir'}</button>
                  <button className="btn sec btnAcc" type="button" disabled={!!generando.catalogo} title="Excel sin precios: marca, modelo, descripción y cantidad (para el técnico o para cotizar equipo)" onClick={catalogoCot}><Svg n="catalogo" />{generando.catalogo ? 'Generando…' : 'Catálogo de conceptos'}</button>
                </div>
              </div>
            </div></div>
          )}
          {tab === 'cond' && (
            <div className="cpPanel">
              <div className="cpCondSub">Solo de esta cotización · salen en el Excel y el PDF</div>
              <div>
                {COND_CAMPOS.map(([k, lbl, t]) => (
                  <div className="condCampo" key={k}><label>{lbl}</label>
                    {t === 'a'
                      ? <textarea rows={4} value={doc.cond[k] == null ? '' : doc.cond[k]} readOnly={COT_BLOQ} onChange={(e) => { const v = up(e); setDoc((d) => ({ ...d, cond: { ...d.cond, [k]: v } })); }} />
                      : <input type="text" value={doc.cond[k] == null ? '' : doc.cond[k]} readOnly={COT_BLOQ} onChange={(e) => { const v = up(e); setDoc((d) => ({ ...d, cond: { ...d.cond, [k]: v } })); }} />}
                  </div>
                ))}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                  <button className="btn sec mini" type="button" disabled={COT_BLOQ} onClick={() => condPred(false)}>Restablecer</button>
                  <button className="btn sec mini" type="button" onClick={() => condPred(true)}>Usar como predeterminadas</button>
                </div>
              </div>
            </div>
          )}
          {tab === 'notas' && (
            <div className="cpPanel cpNotas">
              <textarea autoFocus rows={3} placeholder="El equipo se entrega configurado y probado…" value={doc.notas} readOnly={COT_BLOQ} onChange={(e) => upd({ notas: up(e) })} />
            </div>
          )}
        </div>

        <div className="conRail">
          <div style={{ display: 'flex', gap: 8, marginBottom: 13 }}>
            <input id="cotzNombreBloque" type="text" placeholder="Nombre del bloque (CCTV, REDES, MANO DE OBRA…)" style={{ flex: 1 }} value={nombreBloque} readOnly={COT_BLOQ}
              onChange={(e) => setNombreBloque(up(e))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addBloque(); } }} />
            <button className="btn sec" type="button" style={{ whiteSpace: 'nowrap' }} disabled={COT_BLOQ} onClick={addBloque}>+ Bloque</button>
          </div>
          <div className="bloques">{doc.bloques.map((b, bi) => bloque(b, bi))}</div>
          {!doc.bloques.length && <p className="vacio">Agrega un bloque y busca productos por marca, modelo o descripción.</p>}
        </div>
      </>
    );
  }

  function dialogoNas() {
    const r = nas.r, SUBS = ['01 COTIZACION', '02 REPORTES', '03 COMPRAS', '04 SALIDAS', '05 FACTURAS'];
    const sinAc = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
    const qb = (nas.bus || '').trim().toUpperCase();
    const resB = qb.length < 2 ? null : (r.todas || []).filter((n) => sinAc(n).indexOf(sinAc(qb)) >= 0).slice(0, 12);
    const pv = nas.prev;
    return (
      <div className="nasCapa"><div className="dlg" role="dialog" aria-modal="true">
        <div className="cab"><div className="ico"><Ico n="carpeta" className="nasSvg" /></div><div><h3>Carpeta del proyecto en el NAS</h3>
          <div className="sub">{r.cotizaciones && r.cotizaciones.length ? `${r.cotizaciones.join(', ')} autorizada · ` : ''}proyecto <b>{r.proyecto}</b> · cliente <b>{r.cliente || '—'}</b></div></div></div>
        <div className="cuerpo">
          <div className="lbl">¿Cuál es la carpeta de este cliente?</div>
          <div>
            {nas.lista.length ? nas.lista.map((o) => (
              <div key={o.nombre} className={`op${nas.sel === o.nombre ? ' sel' : ''}`} onClick={() => setNas({ ...nas, sel: o.nombre })}>
                <span className="rad" /><div><b>{o.nombre}</b>
                  {o.tieneProyectos ? <span className="chip ok">CUENTAS y PROYECTOS</span> : <span className="chip gr">proyectos sueltos{o.ultimo ? ` · último ${o.ultimo}` : ''}</span>}
                  <div className="det">{o.parecido != null ? 'Se parece al nombre del cliente' : 'Elegida de la búsqueda'}</div></div>
              </div>
            )) : <div className="det" style={{ marginBottom: 7, fontSize: 12, color: 'var(--texto-3)' }}>No encontré una carpeta parecida. Búscala o crea una nueva.</div>}
          </div>
          <input className="txt busq" type="text" autoComplete="off" placeholder="Buscar otra carpeta de cliente…" value={nas.bus} onChange={(e) => setNas({ ...nas, bus: e.target.value })} />
          <div className="resB">
            {resB && (resB.length ? resB.map((n) => (
              <div key={n} className="op" onClick={() => nasEligeBusqueda(n)}><span className="rad" /><div><b>{n}</b></div></div>
            )) : <div style={{ fontSize: 12, color: 'var(--texto-3)', marginBottom: 7 }}>Sin resultados.</div>)}
          </div>
          <div className={`op${nas.sel === '__nuevo' ? ' sel' : ''}`} onClick={(ev) => { setNas({ ...nas, sel: '__nuevo' }); if (ev.target.tagName !== 'INPUT') document.getElementById('nasNuevo')?.focus(); }}>
            <span className="rad" /><div style={{ flex: 1 }}><b>Es cliente nuevo: crear su carpeta</b>
              <input className="txt" id="nasNuevo" type="text" data-minusculas="1" value={nas.nuevo} onChange={(e) => setNas({ ...nas, nuevo: e.target.value })} style={{ marginTop: 6 }} /></div>
          </div>
          <div className="lbl">Nombre de la carpeta del proyecto</div>
          <input className="txt" type="text" value={nas.nom} onChange={(e) => setNas({ ...nas, nom: up(e) })} />
          <div className="lbl">Se va a crear</div>
          <div className="ruta">
            {!pv || pv.vacio ? <span className="s">Elige la carpeta del cliente…</span>
              : pv.err ? <span className="s">{pv.err}</span>
              : <>{pv.d.rutaWin || ''}\<br /><span className="n">{pv.d.consecutivo}. {pv.nom || '…'}</span>\<br />
                {SUBS.map((s, i) => <span key={s}><span className="s">{'  '}{i === SUBS.length - 1 ? '└ ' : '├ '}{s}</span>{i === 0 && r.cotizaciones && r.cotizaciones.length ? `  ← ${r.cotizaciones.join(', ')} (PDF y Excel)` : ''}{i < SUBS.length - 1 && <br />}</span>)}
                {!pv.d.existe && <><br /><span className="s">(carpeta de cliente nueva)</span></>}</>}
          </div>
          <div className="err">{nas.err}</div>
        </div>
        <div className="pie">
          <button className="nasBtn" type="button" onClick={() => { const p = r.proyecto; setNas(null); avisa(`Sin carpeta por ahora. Puedes crearla después desde el proyecto ${p}.`); }}>Ahora no</button>
          <button className="nasBtn pri" type="button" disabled={nas.creando} onClick={nasCrear}><Svg n="carpetaMas" />{nas.creando ? 'Creando…' : 'Crear carpeta'}</button>
        </div>
      </div></div>
    );
  }

  return (
    <div ref={raiz} className={`cotz${COT_BLOQ && modo === 'editor' ? ' edc-bloq' : ''}`}>
      <header className="cabecera" ref={cabRef}>
        <BotonMenu />
        {modo === 'editor' && (
          <button className="cpVolver" type="button" title="Ver todas las cotizaciones" onClick={vuelveLista}><Svg n="atras" /><span className="rotulo">Cotizaciones</span></button>
        )}
        <div style={{ minWidth: 0 }}>
          <div className="titulo">{modo === 'lista' ? 'Cotizaciones' : 'Cotización'}</div>
          <div className="bajada">{bajada || 'Selecciona cliente y descripción'}</div>
        </div>
        <div className="acciones">
          {modo === 'lista' ? (
            <button className="btn pri cpNuevaL" type="button" onClick={nuevaCot}><Svg n="mas" /><span className="rotulo">Nueva cotización</span></button>
          ) : (
            <>
              {puedeFin && doc.cotId && (
                <button className="btn sec cpFin" type="button" title="Resumen financiero interno (costo, utilidad, anticipo y especialidades) para revisar entre socios" onClick={() => { setMenuDesc(false); setVistaFin(true); }}>
                  <Ico n="grafica" /><span className="rotulo"> Vista financiera</span>
                </button>
              )}
              <div className="cbDesc">
                <button className={`btn sec btnDesc${menuDesc ? ' abierto' : ''}`} type="button" title="Descargar" disabled={ocupadoDesc}
                  onClick={(e) => { e.stopPropagation(); setMenuDesc((v) => !v); }}>
                  <Ico n="bajar" /><span className="rotulo">{ocupadoDesc ? ' Generando…' : ' Descargar'}</span><Ico n="flecha" className="ico fl" />
                </button>
                {menuDesc && (
                  <div className="cbMenu">
                    <button className="cbIt" type="button" disabled={!!generando.xlsx} onClick={() => { setMenuDesc(false); descargarExcel('xlsx'); }}><Ico n="excel" />{generando.xlsx ? 'Generando…' : <>Excel<small>.xlsx</small></>}</button>
                    <button className="cbIt" type="button" disabled={!!generando.pdf} onClick={() => { setMenuDesc(false); descargarExcel('pdf'); }}><Ico n="pdf" />{generando.pdf ? 'Generando…' : <>PDF<small>.pdf</small></>}</button>
                    <hr />
                    <button className="cbIt" type="button" disabled={!!generando.refpdf} title="Guarda, regenera el PDF y lo baja con la versión más nueva" onClick={() => { setMenuDesc(false); refrescarPdf(); }}><Ico n="refrescar" />{generando.refpdf ? 'Generando…' : 'Volver a generar PDF'}</button>
                  </div>
                )}
              </div>
              <button className="btn pri" type="button" disabled={COT_BLOQ} onClick={() => guardar(false)}><Ico n="guardar" /><span className="rotulo">Guardar</span></button>
            </>
          )}
        </div>
      </header>

      <main className="lienzo">
        {modo === 'lista' ? panelLista() : panelEditor()}
      </main>

      {(capa || errorCarga) && (
        <div className="capa"><div className="caja">{!errorCarga && <div className="giro" />}<p>{errorCarga || capa}</p></div></div>
      )}
      {expirada && (
        <div className="capa"><div className="caja">
          <p style={{ fontWeight: 800, color: 'var(--texto)' }}>Tu sesión terminó</p><p>Inicia sesión de nuevo.</p>
          <button className="btn pri" type="button" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
        </div></div>
      )}
      {pideTipo && (
        <div className="modalIn" onClick={(e) => { if (e.target === e.currentTarget) setPideTipo(null); }}>
          <div className="mcaja">
            <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 4 }}>¿Qué es esta partida?</div>
            <div style={{ color: 'var(--texto-2)', fontSize: 12.5, marginBottom: 14 }}>Se usa para separar la utilidad y para que la mano de obra no llegue al almacén.</div>
            <button className="btn sec" type="button" style={{ display: 'block', width: '100%', textAlign: 'left', marginBottom: 8, padding: '12px 14px' }} onClick={() => { const f = pideTipo.fin; setPideTipo(null); f('material'); }}>📦 Material<br /><span style={{ fontWeight: 500, fontSize: 11.5, opacity: 0.9 }}>Se compra y se almacena. Entra al comparativo de compras.</span></button>
            <button className="btn sec" type="button" style={{ display: 'block', width: '100%', textAlign: 'left', marginBottom: 10, padding: '12px 14px' }} onClick={() => { const f = pideTipo.fin; setPideTipo(null); f('servicio'); }}>🛠️ Servicio / mano de obra<br /><span style={{ fontWeight: 500, fontSize: 11.5, color: 'var(--texto-2)' }}>Se ejecuta, no se compra. No aparece en Almacén.</span></button>
            <button className="btn sec" type="button" style={{ width: '100%' }} onClick={() => setPideTipo(null)}>Cancelar</button>
          </div>
        </div>
      )}
      {pregunta && (
        <div className="modalIn" onClick={(e) => { if (e.target === e.currentTarget) responde(false); }}>
          <div className="mcaja">
            <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'pre-line', marginBottom: 14 }}>{pregunta.texto}</div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn sec" type="button" onClick={() => responde(false)}>Cancelar</button>
              <button className="btn pri" type="button" autoFocus onClick={() => responde(true)}>{pregunta.si || 'Aceptar'}</button>
            </div>
          </div>
        </div>
      )}
      {nas && dialogoNas()}
      {elim && elim.info && elim.info.esAdmin && (
        <ModalBorrar titulo={`¿Eliminar la cotización ${elim.id}?`} boton="Eliminar cotización" motivo={{ etiqueta: 'Motivo (opcional)' }}
          onConfirmar={elimAdmin} onCerrar={() => setElim(null)}>
          Pasa a Cancelada y deja de aparecer en la lista. Queda guardada y un administrador la puede restaurar.
          {avisoAutorizada(elim.info)}
        </ModalBorrar>
      )}
      {vistaFin && puedeFin && doc.cotId && <VistaFinanciera id={doc.cotId} sinGuardar={hayCambios} onCerrar={() => setVistaFin(false)} />}
      {toast && <div className={`nasToast${toast.mal ? ' mal' : ''}`} onClick={() => setToast(null)}>{toast.contenido}</div>}
    </div>
  );
}
