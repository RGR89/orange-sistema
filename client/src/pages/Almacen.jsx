/* ═══════════ Almacén (React) ═══════════
   Copia fiel de public/almacen.html con todos sus parches: rejilla de captura con la barra de
   escaneo como entrada principal (barra-escaneo, barra-clara), modos Entrada / Salida / Devolución
   (devolucion, boton-devolucion, selector-modo), columnas de la orden de entrada
   (orden-entrada-columnas), búsqueda por nombre, marca, modelo o código (almacen-buscar-modelo-v1),
   vincular un código de barras desconocido a un material existente (almacen-vincular-codigo-v1),
   catálogo de productos con alta/edición, utilidad en bloque, marca/modelo y tipo
   (catalogo-marca-modelo-v1, catalogo-tipo-v1, categorias-filtro-v2, unidades-homogeneas-v1),
   búsqueda predictiva en las listas (predictivo.js) y modo oscuro (modo-oscuro-almacen, flecha-selects).
   El objeto que se manda al servidor es EXACTAMENTE el de producción.
   Diferencias a propósito: sin alert/confirm/prompt (avisos y preguntas dentro de la pantalla), sin
   botón de tema (lo maneja el menú de la SPA), la pantalla de "orden registrada" ofrece el PDF que
   el servidor ya genera, el lector de cámara carga su librería (en producción no se cargaba) y
   /app/almacen acepta ?proyecto=PRY-NNN, ?modo=salida|devolucion|entrada y ?catalogo=1. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, getToken, setToken, urlConToken } from '../api';
import './Almacen.css';
import { BotonMenu } from '../shell';
import { BarraOrden, useOrden } from '../orden';   /* orden-columnas-v1 */
import { ajustaHistorial, puedeSalir, useCapa, useSinGuardar } from '../navegacion';   /* ux-navegacion-v1 */
import { MenuMas, ModalBorrar } from '../seguridad';   /* eliminar-seguro-v1 */
import BadgeHistorico from './BadgeHistorico';   /* proyecto-excluir-tablero-v1 */
import ImportarCatalogo from './ImportarCatalogo';   /* importar-catalogo-v1 */
import './ImportarCatalogo.css';
import EtiquetasEntrada from './EtiquetasEntrada';   /* etiquetas-entradas-v1 */

const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
/* String.prototype.sa() de predictivo.js: minúsculas sin acentos */
const sa = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const msg = (e) => (e && e.message ? e.message : String(e || 'Error'));
function txtMat(m) { return sa((m.nombre || '') + ' ' + (m.marca || '') + ' ' + (m.modelo || '') + ' ' + (m.codigo || '') + ' ' + (m.id || '')); }
function etiq(m) { const mm = [m.marca, m.modelo].filter(Boolean).join(' '); return (m.codigo || m.id) + (mm ? ' · ' + mm : ''); }
function money(n) { return '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
/* Lee un campo numérico: vacío devuelve null, no cero. Un margen sin capturar no es lo mismo que 0%. */
function numTxt(t) { const v = String(t == null ? '' : t).replace(/[^0-9.-]/g, ''); if (v === '') return null; const n = parseFloat(v); return isNaN(n) ? null : n; }
const MODOS = ['entrada', 'salida', 'devolucion'];
const PF_VACIO = { nombre: '', codigo: '', marca: '', modelo: '', cat: '', uni: '', min: '0', sat: '', costo: '', margen: '', precio: '', serv: '', notas: '' };

/* ═══════ Búsqueda predictiva (predictivo.js) ═══════
   Igual que en producción: la <select> sigue guardando el valor y queda oculta; encima va un cuadro
   que copia su estilo y, al escribir, muestra hasta 8 coincidencias sin importar acentos. La flecha
   de la derecha abre la lista completa. Se activa con pred (data-pred) o con 8 opciones o más. */
const PortalCtx = createContext(null);
const MAX_PRED = 8;
const PROPS_COPIA = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'borderTopWidth', 'borderTopStyle', 'borderTopColor',
  'borderRadius', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'height', 'minHeight', 'marginTop', 'marginBottom'];
function Sel({ opciones, value, onChange, ph, pred, className, title, id }) {
  const usaPred = pred || (opciones.length + (ph != null ? 1 : 0)) >= MAX_PRED;
  if (!usaPred) {
    return (
      <select id={id} className={className} title={title} value={value} onChange={(e) => onChange(e.target.value)}>
        {ph != null && <option value="">{ph}</option>}
        {opciones.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}
      </select>
    );
  }
  return <Pred opciones={opciones} value={value} onChange={onChange} ph={ph} className={className} title={title} id={id} />;
}
function Pred({ opciones, value, onChange, ph, className, title, id }) {
  const portal = useContext(PortalCtx);
  const selRef = useRef(null), inRef = useRef(null), listaRef = useRef(null);
  const elegida = opciones.find((o) => o.v === value);
  const textoSel = value !== '' && elegida ? elegida.t : '';
  const [txt, setTxt] = useState(textoSel);
  const [lista, setLista] = useState(null);   /* { todo, act, q, pos } */
  const [estilo, setEstilo] = useState({});
  useEffect(() => { if (!lista) setTxt(textoSel); }, [textoSel]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* Copia el estilo que tendría la <select> en su lugar (como predictivo.js), y otra vez al cambiar el tema */
  useLayoutEffect(() => {
    function copia() {
      const sel = selRef.current; if (!sel) return;
      sel.style.transition = 'none';                 // sin transición: se lee el estilo final, no el de arranque
      sel.classList.remove('pred-src');
      const cs = getComputedStyle(sel), st = {};
      PROPS_COPIA.forEach((p) => { if (cs[p]) st[p] = cs[p]; });
      st.borderStyle = cs.borderTopStyle === 'none' ? 'solid' : cs.borderTopStyle;
      st.borderWidth = cs.borderTopWidth === '0px' ? '1px' : cs.borderTopWidth;
      st.marginTop = '0'; st.marginBottom = '0';
      sel.classList.add('pred-src');
      sel.style.transition = '';
      setEstilo(st);
    }
    copia();
    const mo = new MutationObserver(copia);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
    return () => mo.disconnect();
  }, []);

  function cierra() { setLista(null); }
  function posicion(n) {
    const r = inRef.current.getBoundingClientRect();
    const pos = { left: r.left, width: Math.max(r.width, 200) };
    const abajo = window.innerHeight - r.bottom, alto = Math.min(260, 40 + 38 * Math.max(1, n));
    if (abajo < alto && r.top > abajo) pos.bottom = window.innerHeight - r.top + 4; else pos.top = r.bottom + 4;
    return pos;
  }
  function filtra(t, todo) {
    const q = todo ? '' : sa(String(t).trim());
    const m = opciones.filter((o) => o.v !== '' && sa(o.t).indexOf(q) >= 0);
    return { q, tot: m.length, vis: todo ? m : m.slice(0, MAX_PRED) };
  }
  function pinta(t, todo) {
    const q = todo ? '' : sa(String(t).trim());
    if (!q && !todo) { cierra(); return; }
    const f = filtra(t, todo);
    const act = (todo && value !== '') ? f.vis.findIndex((o) => o.v === value) : 0;
    setLista({ todo, act, pos: posicion(f.vis.length) });
  }
  function elige(o) {
    if (!o) return;
    setTxt(o.t); cierra();
    if (o.v !== value) onChange(o.v);
  }
  useEffect(() => {
    if (!lista) return undefined;
    const fuera = (e) => { if (listaRef.current && listaRef.current.contains(e.target)) return; cierra(); };
    window.addEventListener('resize', cierra);
    window.addEventListener('scroll', fuera, true);
    return () => { window.removeEventListener('resize', cierra); window.removeEventListener('scroll', fuera, true); };
  }, [lista]);
  useEffect(() => {
    if (lista && lista.todo && listaRef.current) { const b = listaRef.current.querySelector('button.act'); if (b) b.scrollIntoView({ block: 'nearest' }); }
  }, [lista]);

  const f = lista ? filtra(lista.todo ? '' : txt, lista.todo) : null;
  const ok = !!textoSel && txt === textoSel;
  return (
    <span className="pred-wrap">
      <input ref={inRef} id={id} type="text" className={'pred-in' + (ok ? ' pred-ok' : '')} autoComplete="off" spellCheck={false}
        role="combobox" aria-autocomplete="list" title={title} placeholder={ph || 'Escribe para buscar…'} style={estilo} value={txt}
        onChange={(e) => { setTxt(e.target.value); pinta(e.target.value, false); }}
        onFocus={(e) => e.target.select()}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.cursor = e.clientX >= r.right - 44 ? 'pointer' : ''; }}
        onMouseDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.right - 44) return;
          e.preventDefault(); if (document.activeElement !== e.currentTarget) e.currentTarget.focus();
          if (lista) cierra(); else pinta('', true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { setTxt(textoSel); cierra(); return; }
          if (!lista) { if (e.key === 'ArrowDown') { e.preventDefault(); pinta('', true); } return; }
          const vis = f.vis; if (!vis.length) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const base = lista.act < 0 ? (e.key === 'ArrowDown' ? -1 : 0) : lista.act;
            const i = (base + (e.key === 'ArrowDown' ? 1 : -1) + vis.length) % vis.length;
            setLista({ ...lista, act: i });
            setTimeout(() => { const b = listaRef.current && listaRef.current.querySelectorAll('button')[i]; if (b) b.scrollIntoView({ block: 'nearest' }); }, 0);
          } else if (e.key === 'Enter') { e.preventDefault(); elige(vis[lista.act >= 0 ? lista.act : 0]); }
        }}
        onBlur={() => {
          cierra();
          if (!txt.trim() && value !== '') { setTxt(''); onChange(''); return; }   // borró el texto: vuelve a "sin selección"
          setTxt(textoSel);                                                         // lo escrito sin elegir se descarta
        }} />
      <select ref={selRef} className={(className ? className + ' ' : '') + 'pred-src'} tabIndex={-1} value={value} onChange={() => {}} aria-hidden="true">
        {ph != null && <option value="">{ph}</option>}
        {opciones.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}
      </select>
      {lista && portal && createPortal(
        <div ref={listaRef} className="pred-lista" style={{ left: lista.pos.left, width: lista.pos.width, top: lista.pos.top, bottom: lista.pos.bottom }}
          onMouseDown={(e) => {
            const b = e.target.closest && e.target.closest('button'); e.preventDefault(); if (!b) return;
            elige(f.vis[+b.dataset.i]);
          }}>
          {!f.tot ? <div className="sin">Sin coincidencias</div> : <>
            {f.vis.map((o, i) => {
              const k = f.q ? sa(o.t).indexOf(f.q) : -1;
              return (
                <button key={o.v} type="button" data-i={i} className={i === lista.act ? 'act' : undefined}>
                  {k < 0 ? o.t : <>{o.t.slice(0, k)}<b>{o.t.slice(k, k + f.q.length)}</b>{o.t.slice(k + f.q.length)}</>}
                </button>
              );
            })}
            {!lista.todo && f.tot > MAX_PRED && <div className="sin">{f.tot - MAX_PRED} más: sigue escribiendo para acotar.</div>}
          </>}
        </div>, portal)}
    </span>
  );
}

/* Lector de la cámara: la misma librería que usa Reportes */
let _lector = null;
function cargaLector() {
  if (window.Html5Qrcode) return Promise.resolve();
  if (_lector) return _lector;
  _lector = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
    s.onload = () => res(); s.onerror = () => { _lector = null; rej(new Error('El lector no cargó.')); };
    document.head.appendChild(s);
  });
  return _lector;
}

/* orden-columnas-v1 · tablero-clic-v1 (la misma regla de bajo mínimo que Inventario y el Tablero) */
const COL_PROD = { nombre: (p) => p.nombre, marca: (p) => p.marca, categoria: (p) => p.categoria, utilidad: [(p) => p.margenPct, 'num'], precio: [(p) => p.precio || null, 'num'] };
const esBajoMin = (p) => !p.esServicio && p.stockMin > 0 && p.stock < p.stockMin;

export default function Almacen() {
  const TOKEN = getToken();
  const navigate = useNavigate();
  const location = useLocation();
  const [portal, setPortal] = useState(null);

  /* ── sesión y carga ── */
  const [capa, setCapa] = useState('Cargando…');
  const [errorCarga, setErrorCarga] = useState('');
  const [expirada, setExpirada] = useState(false);
  const [sinAcceso, setSinAcceso] = useState(false);
  const [listo, setListo] = useState(false);
  const [overlay, setOverlay] = useState(false);

  /* ── avisos (en lugar de alert/confirm/prompt) ── */
  const [toastTxt, setToastTxt] = useState('');
  const [toastVer, setToastVer] = useState(false);
  const tToast = useRef(null);
  const toast = useCallback((m) => {
    setToastTxt(m); setToastVer(true); clearTimeout(tToast.current);
    tToast.current = setTimeout(() => setToastVer(false), 2400);
  }, []);
  const [aviso, setAviso] = useState(null);
  const tAviso = useRef(null);
  const avisa = useCallback((texto, mal = true) => {
    setAviso({ texto, mal }); clearTimeout(tAviso.current);
    tAviso.current = setTimeout(() => setAviso(null), 8000);
  }, []);
  const [pregunta, setPregunta] = useState(null);
  const preguntar = useCallback((opc) => new Promise((res) => {
    const valores = {}; (opc.campos || []).forEach((c) => { valores[c.k] = ''; });
    setPregunta({ ...opc, valores, res });
  }), []);
  function responde(v) { const p = pregunta; setPregunta(null); if (p) p.res(v); }

  /* ── datos ── */
  const [USU, setUSU] = useState([]);
  const [CLI, setCLI] = useState([]);
  const [PROV, setPROV] = useState([]);
  const [PROY, setPROY] = useState([]);
  const [MATL, setMATLs] = useState([]);
  const matRef = useRef([]);
  const setMATL = (a) => { matRef.current = a; setMATLs(a); };

  /* ── orden ── */
  const [modo, setModoS] = useState('entrada');
  const modoRef = useRef('entrada');
  const [lineas, setLineasS] = useState([]);
  const linRef = useRef([]);
  const setLineas = (a) => { linRef.current = a; setLineasS(a); };
  const [ver, setVer] = useState(0);           // cada render() de producción vuelve a pintar la rejilla
  const render = () => setVer((v) => v + 1);
  const [recien, setRecien] = useState('');
  const [usr, setUsr] = useState('');
  const [proyecto, setProyecto] = useState('');
  const [cli, setCli] = useState('');
  const [prov, setProv] = useState('');
  const cliRef = useRef(''), provRef = useRef('');
  cliRef.current = cli; provRef.current = prov;
  const [entrada, setEntrada] = useState('');
  const entradaRef = useRef(null);
  const enfoca = () => setTimeout(() => { if (entradaRef.current) entradaRef.current.focus(); }, 0);
  const [guardando, setGuardando] = useState(false);
  const [done, setDone] = useState(null);

  /* ── vincular código, cámara ── */
  const [vinc, setVinc] = useState(null);
  const [cam, setCam] = useState(false);
  const scanner = useRef(null);
  const scanTarget = useRef('movimiento');

  /* ── catálogo, producto, margen ── */
  const prodLoaded = useRef(false);
  const [PRODL, setPRODL] = useState([]);
  const prodRef = useRef([]);
  const setProd = (a) => { prodRef.current = a; setPRODL(a); };
  const [CATS, setCATS] = useState([]);
  const [UNIS, setUNIS] = useState([]);
  const [catOpen, setCatOpen] = useState(false);
  const [pq, setPq] = useState('');
  const [ptipo, setPtipo] = useState('0');
  const [pcat, setPcat] = useState('');
  const [pfOpen, setPfOpen] = useState(false);
  const [pf, setPf] = useState(PF_VACIO);
  const [pEditId, setPEditId] = useState(null);
  const [pfBusy, setPfBusy] = useState(false);
  const formFromScan = useRef(false);
  const [pMin, setPMin] = useState(false);   /* tablero-clic-v1: solo los que están bajo mínimo */
  const ord = useOrden();
  const [mOpen, setMOpen] = useState(false);
  const [mf, setMf] = useState({ cat: '', pct: '', solo: true, concosto: false });
  const [mBusy, setMBusy] = useState(false);
  const [impOpen, setImpOpen] = useState(false);   /* importar-catalogo-v1 */
  const [etqOrden, setEtqOrden] = useState(null);   /* etiquetas-entradas-v1: null = cerrada · '' = pide folio · 'OE-…' = esa orden */

  const [borra, setBorra] = useState(null);   /* producto por borrar (eliminar-seguro-v1) */

  /* ── ux-navegacion-v1: hojas y ventanas en el historial; aviso de cambios sin guardar ── */
  const [pfIni, setPfIni] = useState('');
  useCapa('almcat', catOpen, { nivel: 3, cerrar: () => setCatOpen(false) });
  useCapa('almmar', mOpen, { nivel: 4, cerrar: () => setMOpen(false) });
  useCapa('almpf', pfOpen, { nivel: 4, cerrar: () => cerrarForm() });
  useCapa('almvinc', !!vinc, { nivel: 3, cerrar: () => setVinc(null) });
  useCapa('almcam', cam, { nivel: 6, cerrar: () => cerrarEscaner() });
  useCapa('almpreg', !!pregunta, { nivel: 7, cerrar: () => responde(null) });
  useCapa('almfin', !!done, { nivel: 2, cerrar: () => otra() });
  useSinGuardar(lineas.length > 0 && !done, { nota: 'La orden tiene ' + lineas.length + ' renglón(es) que todavía no se registran.' });
  useSinGuardar(pfOpen && JSON.stringify(pf) !== pfIni, { capa: 'almpf', nota: 'Los datos del producto que capturaste no se han guardado.' });
  const cancelaForm = async () => { if (await puedeSalir('almpf')) cerrarForm(); };

  /* ═══════ Arranque ═══════ */
  const pedido = useRef(null);
  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    pedido.current = { proyecto: sp.get('proyecto') || '', modo: sp.get('modo') || '', catalogo: sp.get('catalogo') === '1', bajoMin: sp.get('filtro') === 'bajoMin' };
    let vivo = true;
    if (!TOKEN) { setCapa(''); setExpirada(true); return undefined; }
    (async () => {
      try {
        const s = await api('getSesion', TOKEN);
        if (!vivo) return;
        if (!s || s.error || !s.usuario) { setCapa(''); setExpirada(true); return; }
        if (!(s.usuario.accesos && s.usuario.accesos.almacen)) { setCapa(''); setSinAcceso(true); return; }
        cargar();
      } catch { if (vivo) { setCapa(''); setExpirada(true); } }
    })();
    return () => { vivo = false; const s = scanner.current; scanner.current = null; if (s) { try { s.stop().catch(() => {}); } catch { /* nada */ } } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function cargar() {
    try {
      const d = await api('getDatosAlmacen', TOKEN);
      setUSU(d.usuarios || []); setCLI(d.clientes || []); setPROV(d.proveedores || []); setPROY(d.proyectos || []);
      setMATL(d.materiales || []);
      setCapa(''); setListo(true); enfoca();
      const p = pedido.current; pedido.current = null;
      if (p && (p.proyecto || p.modo || p.catalogo)) {
        if (MODOS.indexOf(p.modo) >= 0) aplicaModo(p.modo);
        if (p.proyecto && (d.proyectos || []).some((x) => x.id === p.proyecto)) setProyecto(p.proyecto);
        else if (p.proyecto) avisa('El proyecto ' + p.proyecto + ' no está abierto ni en proceso: no aparece en la lista.');
        if (p.catalogo) { setPMin(p.bajoMin); abrirCatalogo(); }
        navigate('/almacen', { replace: true });
      } else ajustaHistorial();
    } catch (e) { setCapa(''); setErrorCarga(msg(e)); }
  }

  /* ═══════ Modo ═══════ */
  function aplicaModo(m) {
    modoRef.current = m; setModoS(m);
    setLineas([]); setRecien(''); render(); enfoca();
  }
  async function setModo(m) {
    if (linRef.current.length && !(await preguntar({ titulo: 'Cambiar de modo', texto: 'Cambiar de modo vacía la orden. ¿Continuar?', okTxt: 'Continuar' }))) return;
    aplicaModo(m);
  }

  /* ═══════ Entrada por escáner o teclado ═══════ */
  function resolver(texto) {
    const ML = matRef.current;
    /* 1) por nombre exacto, que es lo que ofrece la lista de sugerencias */
    const porNombre = ML.find((m) => (m.nombre || '').toUpperCase() === texto.toUpperCase());
    if (porNombre) { agrega(porNombre); return; }
    /* 2) por código en el catálogo ya cargado */
    const porCodigo = ML.find((m) => m.codigo && String(m.codigo) === texto);
    if (porCodigo) { agrega(porCodigo); return; }
    /* 3) por coincidencia parcial única en nombre, marca, modelo, código o folio */
    const parciales = ML.filter((m) => txtMat(m).indexOf(sa(texto)) >= 0);
    if (parciales.length === 1) { agrega(parciales[0]); return; }
    if (parciales.length > 1) { toast(parciales.length + ' materiales coinciden — sé más específico'); return; }
    /* 4) al servidor, por si el código existe y no venía en la carga */
    api('buscarMaterialPorCodigo', TOKEN, texto).then((m) => aplicarMaterial(m, texto)).catch(() => aplicarMaterial(null, texto));
  }
  async function aplicarMaterial(m, codigo) {
    if (!m) {
      /* El código no existe: antes de crear un duplicado se busca el material para vincularle el código */
      const sinCod = matRef.current.filter((x) => !x.codigo);
      if (sinCod.length) abrirVincular(codigo);
      else if (await preguntar({ titulo: 'Código nuevo', texto: '«' + codigo + '» no está en el catálogo.\n¿Darlo de alta como producto nuevo?', okTxt: 'Darlo de alta' })) nuevoProducto(codigo);
      else enfoca();
      return;
    }
    if (!matRef.current.some((x) => x.id === m.id)) setMATL(matRef.current.concat([m]));
    agrega(m);
  }
  function agrega(m) {
    /* Si el material ya está en la orden se suma la cantidad: escanear dos veces la misma caja es normal. */
    const L = linRef.current.slice();
    const k = L.findIndex((l) => l.idMaterial === m.id);
    if (k >= 0) { L[k] = { ...L[k], cantidad: L[k].cantidad + 1 }; toast(m.nombre + ' → ' + L[k].cantidad); setRecien(''); }
    else {
      L.push({
        idMaterial: m.id, nombre: m.nombre, codigo: m.codigo || '',
        cantidad: 1, unidad: m.unidad || '',
        idCliente: cliRef.current || '', idProveedor: provRef.current || '',
        costo: (m.costo != null && m.costo !== '') ? Number(m.costo) : null,
        proyecto: '', notas: '',
      });
      setRecien(m.id);
    }
    setLineas(L); setEntrada(''); render(); enfoca();
  }

  /* ═══════ Vincular código (almacen-vincular-codigo-v1) ═══════ */
  function abrirVincular(codigo) {
    setVinc({ codigo, q: '' });
    setTimeout(() => { const i = document.getElementById('vincQ'); if (i) i.focus(); }, 50);
  }
  function cierraVinc() { setVinc(null); enfoca(); }
  useEffect(() => {
    if (!vinc || pregunta) return undefined;
    const tecla = (e) => { if (e.key === 'Escape') { setVinc(null); enfoca(); } };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [vinc, pregunta]);
  async function eligeVinc(m) {
    const codigo = vinc.codigo;
    if (m.codigo && !(await preguntar({ titulo: 'Reemplazar código', texto: '«' + m.nombre + '» ya tiene el código ' + m.codigo + '.\n¿Reemplazarlo por ' + codigo + '?', okTxt: 'Reemplazar' }))) return;
    setVinc(null);
    vincularCodigo(codigo, m.id);
  }
  async function vincularCodigo(codigo, idMaterial) {
    try {
      const r = await api('asignarCodigoMaterial', TOKEN, idMaterial, codigo);
      if (!r || !r.ok) { avisa('No se pudo vincular el código.'); return; }
      const m0 = matRef.current.find((x) => x.id === idMaterial);
      if (m0) {
        const m = { ...m0, codigo };
        setMATL(matRef.current.map((x) => (x.id === idMaterial ? m : x)));
        agrega(m);
      } else {
        api('buscarMaterialPorCodigo', TOKEN, codigo).then((m2) => { if (m2) { setMATL(matRef.current.concat([m2])); agrega(m2); } }).catch(() => {});
      }
      toast('✅ Código vinculado a: ' + (r.nombre || idMaterial));
    } catch (e) { avisa('Error al vincular: ' + msg(e)); enfoca(); }
  }

  /* ═══════ Rejilla ═══════ */
  function setL(i, campo, v) {
    const L = linRef.current.slice(); const l = { ...L[i] };
    if (campo === 'cantidad') l.cantidad = Math.max(1, parseInt(v, 10) || 1);
    else if (campo === 'costo') l.costo = (String(v).trim() === '') ? null : Math.max(0, parseFloat(v) || 0);
    else l[campo] = v;
    L[i] = l; setLineas(L);
  }
  function quita(i) { const L = linRef.current.slice(); L.splice(i, 1); setLineas(L); setRecien(''); render(); enfoca(); }
  async function vaciar() {
    if (!linRef.current.length) return;
    if (!(await preguntar({ titulo: 'Vaciar la orden', texto: '¿Vaciar la orden? Se quitan los ' + linRef.current.length + ' renglones.', okTxt: 'Vaciar', peligro: true }))) return;
    setLineas([]); setRecien(''); render(); enfoca();
  }

  /* ═══════ Registrar ═══════ */
  async function registrar() {
    const L = linRef.current, md = modoRef.current;
    if (!L.length) { avisa('Agrega al menos un material.'); return; }
    if (!usr) { avisa('Selecciona el responsable.'); const i = document.getElementById('almUsr'); if (i) i.focus(); return; }
    const faltaCli = L.filter((l) => !l.idCliente).length;
    if (faltaCli) { avisa(faltaCli + ' renglón(es) sin cliente. Selecciónalo en la columna Cliente, o elige uno por omisión antes de capturar.'); return; }
    if (md === 'entrada') {
      const faltaProv = L.filter((l) => !l.idProveedor).length;
      if (faltaProv) { avisa(faltaProv + ' renglón(es) sin proveedor.'); return; }
      const sinCosto = L.filter((l) => l.costo == null || l.costo === 0).length;
      if (sinCosto && !(await preguntar({ titulo: 'Renglones sin costo', texto: sinCosto + ' renglón(es) van sin costo.\n\nSin costo, el comparativo del proyecto queda incompleto y el sobrecosto sale corto.\n\n¿Registrar de todos modos?', okTxt: 'Registrar' }))) return;
    }
    const orden = {
      registro: usr,
      idProyecto: proyecto,
      lineas: L.map((l) => {
        const o = { idMaterial: l.idMaterial, cantidad: l.cantidad, unidad: l.unidad, idCliente: l.idCliente };
        if (md === 'entrada') { o.idProveedor = l.idProveedor; o.costo = l.costo; }
        else if (md === 'devolucion') o.notas = l.notas || '';
        else o.proyecto = l.proyecto || '';
        return o;
      }),
    };
    setGuardando(true); setOverlay(true);
    const fn = (md === 'entrada') ? 'registrarOrdenEntrada' : (md === 'devolucion' ? 'registrarDevolucion' : 'registrarOrdenSalida');
    try {
      const r = await api(fn, TOKEN, orden);
      setGuardando(false); setOverlay(false);
      setDone({
        ttl: (md === 'entrada') ? 'Orden de entrada registrada' : (md === 'devolucion' ? 'Devolución registrada' : 'Orden de salida registrada'),
        id: r.idOrden, sub: r.renglones + ' material(es) registrados.', url: r.urlPdf ? urlConToken(r.urlPdf) : '',
        etiquetas: md === 'entrada',   /* etiquetas-entradas-v1 */
      });
    } catch (e) {
      setGuardando(false); setOverlay(false);
      avisa('No se pudo registrar: ' + msg(e));
    }
  }
  function otra() { setDone(null); setLineas([]); setRecien(''); render(); enfoca(); }

  /* ═══════ Cámara ═══════ */
  function escanearMovimiento() { scanTarget.current = 'movimiento'; abrirEscaner(); }
  function escanearProducto() { scanTarget.current = 'producto'; abrirEscaner(); }
  async function abrirEscaner() {
    setCam(true);
    try { await cargaLector(); } catch { avisa('El lector no cargó.'); return; }
    try {
      const s = new window.Html5Qrcode('reader');
      scanner.current = s;
      await s.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 240 } }, onScan, () => {});
    } catch (e) { avisa('No se pudo abrir la cámara: ' + msg(e)); }
  }
  function cerrarEscaner() {
    setCam(false);
    const s = scanner.current; scanner.current = null;
    if (s) { try { s.stop().then(() => s.clear()).catch(() => {}); } catch { /* nada */ } }
  }
  function onScan(text) {
    cerrarEscaner();
    if (scanTarget.current === 'producto') { setPf((p) => ({ ...p, codigo: text })); return; }
    api('buscarMaterialPorCodigo', TOKEN, text).then((m) => aplicarMaterial(m, text)).catch(() => aplicarMaterial(null, text));
  }

  /* ═══════ Catálogo de productos ═══════ */
  async function ensureProd() {
    if (prodLoaded.current) return true;
    setOverlay(true);
    try {
      const d = await api('getDatosProductos', TOKEN);
      setProd(d.productos || []); setCATS(d.categorias || []); setUNIS(d.unidades || []);
      prodLoaded.current = true; setOverlay(false);
      return true;
    } catch (e) { setOverlay(false); avisa(msg(e)); return false; }
  }
  async function abrirCatalogo() { if (await ensureProd()) setCatOpen(true); }
  function cerrarCatalogo() { setCatOpen(false); }

  function etiquetaMargen(p) {
    if (p.margenPct === null || p.margenPct === undefined) return <span className="tag" style={{ background: '#eee', color: '#888' }}>sin utilidad</span>;
    const neg = p.margenPct < 0;
    return <span className="tag" style={{ background: neg ? 'rgba(180,72,63,.12)' : '#e8f0d9', color: neg ? 'var(--rojo)' : '#3B6D11' }}>{p.margenPct}%</span>;
  }
  function opcionesCat() {
    const cu = {};
    PRODL.forEach((p) => { const c = p.categoria || '(sin categoría)'; cu[c] = (cu[c] || 0) + 1; });
    return Object.keys(cu).sort((a, b) => a.localeCompare(b, 'es')).map((c) => ({ v: c, t: c + ' (' + cu[c] + ')' }));
  }
  function listaProd(fcat) {
    /* Selector de categoría (con conteo) y luego el filtro original: texto y tipo */
    let arr = PRODL;
    if (fcat) arr = arr.filter((p) => (p.categoria || '(sin categoría)') === fcat);
    const q = sa(pq).trim();
    return ord.aplica(arr, COL_PROD).filter((p) => {
      if (pMin && !esBajoMin(p)) return false;
      if (ptipo === '0' && p.esServicio) return false;
      if (ptipo === '1' && !p.esServicio) return false;
      return !q || sa(p.nombre).indexOf(q) >= 0 || String(p.codigo).indexOf(q) >= 0 || sa((p.marca || '') + ' ' + (p.modelo || '')).indexOf(q) >= 0;
    });
  }
  function borrarProd(id) {
    const p = prodRef.current.find((x) => x.id === id); if (p) setBorra(p);
  }
  async function confirmaBorra() {
    await api('eliminarProducto', TOKEN, borra.id);
    setProd(prodRef.current.filter((x) => x.id !== borra.id)); setBorra(null); toast('Producto borrado');
  }

  /* ── Utilidad en bloque ── */
  async function abrirMargen() {
    if (!(await ensureProd())) return;
    setMf({ cat: '', pct: '', solo: true, concosto: false }); setMOpen(true);
  }
  function cuentaLocal(f, lista) {
    return (lista || prodRef.current).filter((p) => {
      if (f.cat && p.categoria !== f.cat) return false;
      if (f.solo && !(p.margenPct === null || p.margenPct === undefined)) return false;
      if (f.concosto && !(p.costo > 0)) return false;
      return true;
    }).length;
  }
  async function aplicarMargen() {
    const pct = numTxt(mf.pct);
    if (pct === null) { avisa('Escribe el porcentaje de utilidad.'); return; }
    const n = cuentaLocal(mf); if (!n) { avisa('Ningún producto cumple con ese filtro.'); return; }
    if (!(await preguntar({ titulo: 'Aplicar utilidad', texto: '¿Poner ' + pct + '% de utilidad a ' + n + ' producto' + (n === 1 ? '' : 's') + '?', okTxt: 'Aplicar' }))) return;
    setMBusy(true);
    try {
      const r = await api('aplicarMargen', TOKEN, { categoria: mf.cat, soloSinUtilidad: mf.solo, soloConCosto: mf.concosto, margenPct: mf.pct });
      setMBusy(false);
      setProd(r.productos || prodRef.current); setMOpen(false); toast('Utilidad aplicada a ' + r.actualizados + ' productos');
    } catch (e) { setMBusy(false); avisa('No se pudo aplicar: ' + msg(e)); }
  }

  /* ── Alta / edición ── */
  async function nuevoProducto(codigoPrefill) {
    if (!(await ensureProd())) return;
    setPEditId(null);
    formFromScan.current = false;
    const f = { ...PF_VACIO };
    if (codigoPrefill) { f.codigo = codigoPrefill; formFromScan.current = true; }
    setPf(f); setPfIni(JSON.stringify(f)); setPfOpen(true);
  }
  function editarProd(id) {
    const p = prodRef.current.find((x) => x.id === id); if (!p) return;
    setPEditId(id);
    const f = ({
      nombre: p.nombre || '', codigo: p.codigo || '', min: String(p.stockMin == null ? '' : p.stockMin), cat: p.categoria || '', uni: p.unidad || '', notas: p.notas || '',
      costo: p.costo ? String(p.costo) : '', precio: p.precioVenta ? String(p.precioVenta) : '',
      margen: (p.margenPct === null || p.margenPct === undefined) ? '' : String(p.margenPct),
      sat: p.claveSat || '', marca: p.marca || '', modelo: p.modelo || '', serv: p.esServicio ? '1' : '0',
    });
    setPf(f); setPfIni(JSON.stringify(f)); setPfOpen(true);
  }
  function cerrarForm() { setPfOpen(false); formFromScan.current = false; }
  /* Categoría / unidad nueva: se pide dentro de la pantalla */
  async function nuevoEnLista(tipo) {
    const campos = [{ k: 'n', label: 'Nueva ' + tipo }];
    if (tipo === 'unidad') campos.push({ k: 'k', label: 'Clave SAT de la unidad', ph: 'Ej. H87 pieza, E48 servicio, LM metro, XBX caja' });
    const v = await preguntar({ titulo: tipo === 'unidad' ? 'Agregar unidad' : 'Agregar categoría', campos, okTxt: 'Agregar' });
    if (!v) return;
    const n = String(v.n || '').trim(); if (!n) return;
    let k = '';
    if (tipo === 'unidad') { k = String(v.k || '').trim(); if (!k) return; }
    try {
      const r = await api(tipo === 'categoria' ? 'agregarCategoria' : 'agregarUnidad', TOKEN, n, k);
      const val = (typeof r === 'string' && r) ? r : n;
      if (tipo === 'categoria') { setCATS((c) => (c.indexOf(val) < 0 ? c.concat([val]) : c)); setPf((p) => ({ ...p, cat: val })); }
      else { setUNIS((u) => (u.indexOf(val) < 0 ? u.concat([val]) : u)); setPf((p) => ({ ...p, uni: val })); }
    } catch (e) { avisa('Error: ' + msg(e)); }
  }
  function calcPrecio() {
    const c = numTxt(pf.costo), m = numTxt(pf.margen), pv = numTxt(pf.precio);
    if (pv !== null && pv > 0) {
      if (c !== null && c > 0) {
        const mg = (pv - c) * 100 / c;
        return <>Precio de lista {money(pv)} · utilidad real <b style={{ color: mg < 0 ? 'var(--rojo)' : '#3B6D11' }}>{mg.toFixed(1)}%</b>{mg < 0 && <><br /><span style={{ color: 'var(--rojo)' }}>Lo estás vendiendo por debajo del costo.</span></>}</>;
      }
      return 'Precio de lista ' + money(pv) + ' · falta el costo para saber la utilidad';
    }
    if (c !== null && c > 0 && m !== null) return <>Precio calculado <b>{money(c * (1 + m / 100))}</b> · utilidad {m}%</>;
    if (c !== null && c > 0) return 'Captura la utilidad y el precio se calcula solo.';
    return '';
  }
  async function guardarProducto() {
    const nombre = pf.nombre.trim(); if (!nombre) { avisa('Escribe la descripción.'); return; }
    if (pf.serv === '') { avisa('Indica si es Material o Servicio.'); return; }
    /* unidades-homogeneas-v1 */
    const esS = pf.serv === '1';
    if (!esS && (!pf.uni || pf.uni === '__new__')) { avisa('Elige la unidad.'); return; }
    const sat = pf.sat.replace(/[​-‍⁠﻿\s]/g, '');
    if (!esS && !/^\d{8}$/.test(sat)) { avisa('La clave SAT es obligatoria en materiales (8 dígitos).'); return; }
    if (esS && sat && !/^\d{8}$/.test(sat)) { avisa('La clave SAT debe tener 8 dígitos.'); return; }
    setPf((p) => ({ ...p, sat }));
    const d = {
      nombre, codigo: pf.codigo.trim(), categoria: pf.cat, unidad: pf.uni, stockMin: parseInt(pf.min, 10) || 0, notas: pf.notas.trim(),
      costo: pf.costo, precioVenta: pf.precio, margenPct: pf.margen, claveSat: sat.trim(), marca: pf.marca.trim(), modelo: pf.modelo.trim(), esServicio: esS,
    };
    if (d.categoria === '__new__' || d.unidad === '__new__') { avisa('Termina de agregar la categoría/unidad.'); return; }
    setPfBusy(true);
    try {
      if (pEditId) okPEdit(await api('actualizarProducto', TOKEN, pEditId, d));
      else okPNew(await api('crearProducto', TOKEN, d));
    } catch (e) { setPfBusy(false); avisa('No se pudo guardar: ' + msg(e)); }
  }
  function okPNew(r) {
    setPfBusy(false);
    const p = r.producto;
    setProd([p].concat(prodRef.current));
    if (p.esServicio) { cerrarForm(); toast('Servicio agregado al catálogo: ' + p.id); return; }
    const m = { id: p.id, codigo: p.codigo, nombre: p.nombre, categoria: p.categoria, unidad: p.unidad, costo: p.costo, marca: p.marca, modelo: p.modelo };
    if (!matRef.current.some((x) => x.id === p.id)) setMATL(matRef.current.concat([m]));
    if (formFromScan.current) {
      /* Venía de escanear un código que no existía: se da de alta y entra directo a la orden */
      cerrarForm(); cerrarCatalogo(); agrega(m);
      toast('Producto creado y agregado a la orden');
    } else { cerrarForm(); toast('Producto agregado: ' + p.id); }
  }
  function okPEdit(r) {
    setPfBusy(false);
    const p = r.producto;
    setProd(prodRef.current.map((x) => (x.id === r.id ? p : x)));
    const j = matRef.current.findIndex((x) => x.id === p.id);
    if (j >= 0) {
      const M = matRef.current.slice();
      if (p.esServicio) M.splice(j, 1);
      else M[j] = { id: p.id, codigo: p.codigo, nombre: p.nombre, categoria: p.categoria, unidad: p.unidad, costo: p.costo, marca: p.marca, modelo: p.modelo };
      setMATL(M);
    }
    cerrarForm(); toast('Producto actualizado: ' + r.id);
  }

  /* ═══════ Pintado ═══════ */
  const esEnt = modo === 'entrada';
  const termSug = sa(entrada.trim());
  const sugerencias = termSug ? MATL.filter((m) => txtMat(m).indexOf(termSug) >= 0) : MATL;
  const opUsu = USU.map((o) => ({ v: o.id, t: o.nombre }));
  const opCli = CLI.map((o) => ({ v: o.id, t: o.nombre }));
  const opProv = PROV.map((o) => ({ v: o.id, t: o.nombre }));
  const opProy = PROY.map((p) => ({ v: p.id, t: p.nombre || p.id }));
  const total = lineas.reduce((s, l) => s + (l.costo || 0) * l.cantidad, 0);
  const piezas = lineas.reduce((s, l) => s + l.cantidad, 0);

  function filaRej(l, i) {
    const imp = (l.costo || 0) * l.cantidad;
    return (
      <tr key={ver + '-' + i} className={l.idMaterial === recien ? 'recien' : undefined}>
        <td data-rot="Código"><span className="cod">{l.codigo || l.idMaterial}</span></td>
        <td data-rot="Material" className="celMat"><div className="mat">{l.nombre}</div></td>
        <td data-rot="Cantidad"><input className="n" type="number" min="1" step="1" defaultValue={l.cantidad} onInput={(e) => setL(i, 'cantidad', e.target.value)} /></td>
        <td data-rot="Unidad"><input type="text" defaultValue={l.unidad} onChange={(e) => setL(i, 'unidad', e.target.value)} /></td>
        {esEnt && <td data-rot="Costo unitario"><input className="n" type="number" min="0" step="0.01" defaultValue={l.costo == null ? '' : l.costo} placeholder="0.00" onInput={(e) => setL(i, 'costo', e.target.value)} /></td>}
        <td data-rot={esEnt ? 'Proveedor' : 'Proyecto'}>
          {esEnt
            ? <Sel pred opciones={opProv} value={l.idProveedor} ph="Selecciona…" onChange={(v) => setL(i, 'idProveedor', v)} />
            : (modo === 'devolucion'
              ? <input type="text" defaultValue={l.notas || ''} placeholder="motivo" onChange={(e) => setL(i, 'notas', e.target.value)} />
              : <input type="text" defaultValue={l.proyecto} placeholder="opcional" onChange={(e) => setL(i, 'proyecto', e.target.value)} />)}
        </td>
        <td data-rot="Cliente"><Sel pred opciones={opCli} value={l.idCliente} ph="Selecciona…" onChange={(v) => setL(i, 'idCliente', v)} /></td>
        {esEnt && <td data-rot="Importe" className="imp">{l.costo ? fmt.format(imp) : '—'}</td>}
        <td className="celX"><button className="xb" type="button" onClick={() => quita(i)} title="Quitar">×</button></td>
      </tr>
    );
  }

  function ventanaVinc() {
    const codigo = vinc.codigo;
    const q = sa(vinc.q.trim());
    let lista = matRef.current.slice();
    if (q) { const ts = q.split(/\s+/); lista = lista.filter((m) => { const t = txtMat(m); return ts.every((x) => t.indexOf(x) >= 0); }); }
    lista.sort((x, y) => (x.codigo ? 1 : 0) - (y.codigo ? 1 : 0) || (x.nombre || '').localeCompare(y.nombre || '', 'es'));
    const tot = lista.length; lista = lista.slice(0, 40);
    return (
      <div className="ovVinc">
        <div className="ovVincCard">
          <div style={{ padding: '16px 18px 10px' }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>¿Cuál es «{codigo}»?</div>
            <div style={{ color: 'var(--texto-3)', fontSize: 12, marginTop: 3 }}>Ese código no está en el catálogo. Busca el producto por nombre, marca o modelo (lo que dice la caja) y elígelo para asignarle este código.</div>
            <input id="vincQ" className="vincQ" type="text" autoComplete="off" placeholder="Nombre, marca o modelo…" value={vinc.q} onChange={(e) => setVinc({ ...vinc, q: e.target.value })} />
          </div>
          <div className="vincLista">
            {!lista.length
              ? <div style={{ padding: 18, color: 'var(--texto-3)', textAlign: 'center' }}>Sin coincidencias. Prueba con otra palabra o el modelo; si de verdad no existe, usa «Es nuevo».</div>
              : lista.map((m) => {
                const mm = [m.marca, m.modelo].filter(Boolean).join(' · ');
                return (
                  <button key={m.id} type="button" className="vincItem" onClick={() => eligeVinc(m)}>
                    <b>{m.nombre}</b>
                    {mm && <><br /><span style={{ color: 'var(--texto-2)', fontSize: 12 }}>{mm}</span></>}
                    <br /><span style={{ color: 'var(--texto-3)', fontSize: 11 }}>{m.id} · {m.codigo ? 'Código actual: ' + m.codigo : <span style={{ color: 'var(--verde)', fontWeight: 700 }}>Sin código aún</span>}</span>
                  </button>
                );
              })}
          </div>
          <div style={{ padding: '12px 18px', display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ color: 'var(--texto-3)', fontSize: 12 }}>{tot + (tot === 1 ? ' coincidencia' : ' coincidencias') + (tot > 40 ? ' (se muestran 40, afina la búsqueda)' : '')}</span>
            <span style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="vincBtn" onClick={() => { setVinc(null); nuevoProducto(codigo); }}>➕ Es nuevo</button>
              <button type="button" className="vincBtn" onClick={cierraVinc}>Cancelar</button>
            </span>
          </div>
        </div>
      </div>
    );
  }

  const opCatsFiltro = opcionesCat();
  const pcatVal = opCatsFiltro.some((o) => o.v === pcat) ? pcat : '';
  const nBajo = catOpen ? PRODL.filter(esBajoMin).length : 0;
  const prods = catOpen ? listaProd(pcatVal) : [];
  const opCats = CATS.map((c) => ({ v: c, t: c })).concat([{ v: '__new__', t: '➕ Agregar nueva…' }]);
  const opUnis = UNIS.map((c) => ({ v: c, t: c })).concat([{ v: '__new__', t: '➕ Agregar nueva…' }]);
  /* si la categoría/unidad del producto no está en la lista, se queda sin elegir (como el select de producción) */
  const pfCat = CATS.indexOf(pf.cat) >= 0 ? pf.cat : '';
  const pfUni = UNIS.indexOf(pf.uni) >= 0 ? pf.uni : '';
  const nPrev = mOpen ? cuentaLocal(mf, PRODL) : 0;
  const pctPrev = numTxt(mf.pct);
  const setP = (k) => (e) => { const v = e.target.value; setPf((p) => ({ ...p, [k]: v })); };

  return (
    <PortalCtx.Provider value={portal}>
      <div className="alm">
        <div className="principal">
          <header className="cabecera">
            <BotonMenu />
            <div><div className="titulo">Almacén</div><div className="bajada">{esEnt ? 'Nueva orden de entrada' : (modo === 'devolucion' ? 'Devolución al almacén (lo que sobró de una obra)' : 'Nueva orden de salida')}</div></div>
            <div className="acciones">
              <button className="btn2 sec" type="button" onClick={escanearMovimiento}>📷<span className="rotulo"> Escanear</span></button>
              <button className="btn2 sec" type="button" onClick={abrirCatalogo}>🏷️<span className="rotulo"> Productos</span></button>
              <button className="btn2 sec" type="button" onClick={() => setEtqOrden('')} title="Imprimir o reimprimir etiquetas de una orden de entrada">🖨<span className="rotulo"> Etiquetas</span></button>
            </div>
          </header>

          <main className="lienzo">
            <div className="escaner">
              <span className="lupa">🔍</span>
              <input ref={entradaRef} id="entrada" type="text" autoComplete="off" list={listo ? 'almSugerencias' : undefined}
                placeholder="Escanea el código o escribe el nombre del material, y presiona Enter…" value={entrada}
                onChange={(e) => setEntrada(e.target.value)}
                onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const v = e.currentTarget.value.trim(); if (!v) return; resolver(v); }} />
              <span className="pista">el cursor vuelve aquí después de cada renglón</span>
            </div>
            <datalist id="almSugerencias">
              {sugerencias.map((m) => <option key={m.id} value={m.nombre}>{etiq(m)}</option>)}
            </datalist>

            <div className="contexto">
              <div className="seg">
                <button type="button" className={modo === 'entrada' ? 'on-ent' : ''} onClick={() => setModo('entrada')}>⬇ Entrada</button>
                <button type="button" className={modo === 'salida' ? 'on-sal' : ''} onClick={() => setModo('salida')}>⬆ Salida</button>
                <button type="button" className={modo === 'devolucion' ? 'on-dev' : ''} onClick={() => setModo('devolucion')}>↩ Devolución</button>
              </div>
              <div><label htmlFor="almUsr">Responsable</label><Sel pred id="almUsr" opciones={opUsu} value={usr} ph="Selecciona tu usuario…" onChange={setUsr} /></div>
              <div><label>Proyecto{PROY.some((p) => p.id === proyecto && Number(p.excluir_tablero)) ? <BadgeHistorico /> : null}</label><Sel pred opciones={opProy} value={proyecto} ph="Sin proyecto" onChange={setProyecto} /></div>
              <div><label>Cliente por omisión</label><Sel pred opciones={opCli} value={cli} ph="Selecciona el cliente…" onChange={setCli} /></div>
              {esEnt && <div><label>Proveedor por omisión</label><Sel pred opciones={opProv} value={prov} ph="Selecciona el proveedor…" onChange={setProv} /></div>}
            </div>

            <div className="caja">
              <div className="rejWrap"><table className="rej">
                <thead><tr>
                  <th style={{ width: 118 }}>Código</th>
                  <th>Material</th>
                  <th style={{ width: 78 }} className="n">Cant</th>
                  <th style={{ width: 84 }}>Unidad</th>
                  {esEnt && <th style={{ width: 104 }} className="n">Costo unit.</th>}
                  <th style={{ width: 150 }}>{esEnt ? 'Proveedor' : (modo === 'devolucion' ? 'Motivo (opcional)' : 'Proyecto del renglón')}</th>
                  <th style={{ width: 140 }}>Cliente</th>
                  {esEnt && <th style={{ width: 104 }} className="n">Importe</th>}
                  <th style={{ width: 34 }} />
                </tr></thead>
                <tbody>{lineas.map(filaRej)}</tbody>
              </table></div>
              {!lineas.length && (
                <div className="sinFilas">
                  <b>La orden está vacía</b>
                  Escanea un código o escribe un nombre arriba y presiona <span className="atajo">Enter</span>.
                </div>
              )}
            </div>
          </main>

          <div className="pieFijo">
            <div className="cif">Renglones<b>{lineas.length}</b></div>
            <div className="cif">{esEnt ? 'Total de la orden' : 'Piezas'}<b>{esEnt ? fmt.format(total) : piezas}</b></div>
            <div className="der">
              <button className="btn2 sec" type="button" onClick={vaciar}>Vaciar</button>
              <button className={'btn2 ' + (esEnt ? 'pri' : (modo === 'devolucion' ? 'verde' : 'sal'))} type="button" disabled={guardando} onClick={registrar}>
                {guardando ? 'Guardando…' : (esEnt ? 'Registrar orden de entrada' : (modo === 'devolucion' ? 'Registrar devolución' : 'Registrar orden de salida'))}
              </button>
            </div>
          </div>
        </div>

        <div id="overlay" className={overlay ? undefined : 'hide'}><div className="spin" /></div>

        <div className={'cam' + (cam ? ' show' : '')}><h3>Apunta al código</h3><div id="reader" /><button className="x" type="button" onClick={cerrarEscaner}>Cancelar</button></div>

        <div className={'sheet' + (catOpen ? ' show' : '')}>
          <div className="shd"><span className="t">Catálogo</span><div style={{ display: 'flex', gap: 8 }}>
            <button className="add" type="button" onClick={() => setImpOpen(true)} title="Carga masiva de listas de precios (.xlsx / .csv)">Importar Excel</button>
            <button className="add" type="button" onClick={abrirMargen}>% Utilidad</button>
            <button className="add" type="button" onClick={() => nuevoProducto()}>＋ Nuevo</button>
            <button className="x" type="button" onClick={cerrarCatalogo}>✕</button>
          </div></div>
          <div className="scroll">
            <div className="field"><input type="text" placeholder="🔍 Buscar producto…" value={pq} onChange={(e) => setPq(e.target.value)} /></div>
            <div className="field"><Sel title="Filtrar por tipo" opciones={[{ v: '0', t: 'Materiales' }, { v: '1', t: 'Servicios / mano de obra' }, { v: '', t: 'Todos' }]} value={ptipo} onChange={setPtipo} /></div>
            <div className="field"><Sel title="Filtrar por categoría" opciones={opCatsFiltro} value={pcatVal} ph={'Todas las categorías (' + PRODL.length + ')'} onChange={setPcat} /></div>
            {nBajo > 0 && <button type="button" className={'pMin' + (pMin ? ' on' : '')} aria-pressed={pMin} onClick={() => setPMin(!pMin)}>Bajo mínimo <b>{nBajo}</b></button>}
            <BarraOrden o={ord} columnas={[['nombre', 'Descripción'], ['marca', 'Marca'], ['categoria', 'Categoría'], ['utilidad', 'Utilidad'], ['precio', 'Precio']]} />
            <div className="count">{prods.length + (prods.length === 1 ? ' producto' : ' productos')}</div>
            <div>
              {!prods.length ? <div className="empty">Sin productos.</div> : prods.map((p) => (
                <div className="pd" key={p.id}>
                  <div className="info">
                    <div className="nm">{p.nombre}</div>
                    <div className="sub">{[p.marca, p.modelo, p.codigo].filter(Boolean).join(' · ')}</div>
                    {p.esServicio && <span className="tag" style={{ background: '#dff0f6', color: '#1f6f8b' }}>servicio</span>}
                    <span className="tag">{p.categoria || '—'}</span>{etiquetaMargen(p)}
                  </div>
                  <div className="acts">
                    <button className="ic" type="button" onClick={() => editarProd(p.id)}>✏️</button>
                    <MenuMas titulo={'Más acciones de ' + p.nombre} opciones={[{ t: 'Borrar producto…', mal: true, on: () => borrarProd(p.id) }]} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className={'sheet form' + (pfOpen ? ' show' : '')}>
          <div className="shd"><span className="t">{pEditId ? 'Editar producto' : 'Nuevo producto'}</span><button className="x" type="button" onClick={cancelaForm}>✕</button></div>
          <div className="scroll">
            {pEditId && <div className="editbar">Editando {pEditId}</div>}
            <div className="field"><label>Descripción del producto</label><input type="text" placeholder="Ej. Cámara domo 4MP" value={pf.nombre} onChange={setP('nombre')} /></div>
            <div className="field"><label>Código QR/barras</label><div className="codebox"><input type="text" placeholder="Escanea o escribe" value={pf.codigo} onChange={setP('codigo')} /><button type="button" onClick={escanearProducto}>▣</button></div></div>
            <div className="row2">
              <div className="field"><label>Marca</label><input type="text" placeholder="Ej. HIKVISION" value={pf.marca} onChange={setP('marca')} /></div>
              <div className="field"><label>Modelo</label><input type="text" placeholder="Ej. DS-7632NXI-K2" value={pf.modelo} onChange={setP('modelo')} /></div>
            </div>
            <div className="row2">
              <div className="field"><label>Categoría</label><Sel opciones={opCats} value={pfCat} ph="Selecciona…" onChange={(v) => { if (v === '__new__') nuevoEnLista('categoria'); else setPf((p) => ({ ...p, cat: v })); }} /></div>
              <div className="field"><label>Unidad</label><Sel opciones={opUnis} value={pfUni} ph="Selecciona…" onChange={(v) => { if (v === '__new__') nuevoEnLista('unidad'); else setPf((p) => ({ ...p, uni: v })); }} /></div>
            </div>
            <div className="row2">
              <div className="field"><label>Stock mínimo</label><input type="text" inputMode="numeric" value={pf.min} onChange={setP('min')} /></div>
              <div className="field"><label>Clave SAT <span className="opt">· obligatoria en materiales</span></label><input type="text" inputMode="numeric" placeholder="Ej. 26121609" value={pf.sat} onChange={setP('sat')} /></div>
            </div>
            <div className="row2">
              <div className="field"><label>Costo</label><input type="text" inputMode="decimal" placeholder="0.00" value={pf.costo} onChange={setP('costo')} /></div>
              <div className="field"><label>Utilidad %</label><input type="text" inputMode="decimal" placeholder="Ej. 35" value={pf.margen} onChange={setP('margen')} /></div>
            </div>
            <div className="field"><label>Precio de venta <span className="opt">· si lo dejas vacío se calcula</span></label><input type="text" inputMode="decimal" placeholder="0.00" value={pf.precio} onChange={setP('precio')} /></div>
            <div className="pCalc">{calcPrecio()}</div>
            <div className="field"><label>Tipo <span className="opt">· obligatorio</span></label>
              <Sel opciones={[{ v: '0', t: 'Material (se compra y se almacena)' }, { v: '1', t: 'Servicio / mano de obra (no se almacena)' }]} value={pf.serv} ph="Elige: ¿es material o servicio?" onChange={(v) => setPf((p) => ({ ...p, serv: v }))} />
            </div>
            <div className="field"><label>Notas <span className="opt">· opcional</span></label><textarea value={pf.notas} onChange={setP('notas')} /></div>
          </div>
          <div className="formfoot"><button className="btn ent" type="button" disabled={pfBusy} onClick={guardarProducto}>{pfBusy ? 'Guardando…' : (pEditId ? 'Actualizar producto' : 'Guardar producto')}</button></div>
        </div>

        <div className={'sheet form' + (mOpen ? ' show' : '')}>
          <div className="shd"><span className="t">Aplicar utilidad</span><button className="x" type="button" onClick={() => setMOpen(false)}>✕</button></div>
          <div className="scroll">
            <div className="mIntro">Escribe el porcentaje en cada producto que elijas. Después puedes editarlos uno por uno como siempre.</div>
            <div className="field"><label>Categoría</label><Sel opciones={CATS.map((c) => ({ v: c, t: c }))} value={mf.cat} ph="Todas las categorías" onChange={(v) => setMf((f) => ({ ...f, cat: v }))} /></div>
            <div className="field"><label>Utilidad %</label><input type="text" inputMode="decimal" placeholder="Ej. 40" value={mf.pct} onChange={(e) => { const v = e.target.value; setMf((f) => ({ ...f, pct: v })); }} /></div>
            <label className="mChk" style={{ margin: '6px 2px' }}><input type="checkbox" checked={mf.solo} onChange={(e) => { const v = e.target.checked; setMf((f) => ({ ...f, solo: v })); }} />Solo los que no tienen utilidad</label>
            <label className="mChk" style={{ margin: '6px 2px 14px' }}><input type="checkbox" checked={mf.concosto} onChange={(e) => { const v = e.target.checked; setMf((f) => ({ ...f, concosto: v })); }} />Solo los que ya tienen costo</label>
            <div className="mPrevia">
              {!nPrev ? 'Ningún producto cumple con ese filtro.' : <>
                Se le va a poner <b>{pctPrev === null ? '—' : pctPrev + '%'}</b> de utilidad a <b>{nPrev}</b> producto{nPrev === 1 ? '' : 's'}.
                {!mf.solo && <><br /><span style={{ color: 'var(--rojo)' }}>Vas a sobrescribir la utilidad de los que ya la tenían.</span></>}
              </>}
            </div>
          </div>
          <div className="formfoot"><button className="btn ent" type="button" disabled={mBusy} onClick={aplicarMargen}>{mBusy ? 'Aplicando…' : 'Aplicar'}</button></div>
        </div>

        <div className={'done' + (done ? ' show' : '')}>
          <div className="check">✓</div>
          <h2>{done ? done.ttl : 'Orden registrada'}</h2>
          <p>Folio <span className="big">{done ? done.id : ''}</span></p>
          <p>{done ? done.sub : ''}</p>
          {done && done.etiquetas && <button type="button" className="btn2 pri donePdf" onClick={() => setEtqOrden(done.id)}>🖨 Imprimir etiquetas</button>}
          {done && done.url && <a className="btn2 sec donePdf" href={done.url} target="_blank" rel="noreferrer">📄 Descargar PDF de la orden</a>}
          <button className="again" type="button" onClick={otra}>Registrar otra orden</button>
        </div>
        <div className={'toast' + (toastVer ? ' show' : '')}>{toastTxt}</div>

        {vinc && ventanaVinc()}

        {borra && (
          <ModalBorrar titulo={'¿Borrar el producto ' + borra.id + '?'} boton="Borrar producto" onConfirmar={confirmaBorra} onCerrar={() => setBorra(null)}>
            <b>{borra.nombre}</b><div>Se quita del catálogo. Esto no se puede deshacer.</div>
          </ModalBorrar>)}
        {etqOrden != null && <EtiquetasEntrada token={TOKEN} orden={etqOrden} onCerrar={() => setEtqOrden(null)} />}

        {impOpen && (
          <ImportarCatalogo token={TOKEN} unidades={UNIS}
            proveedores={Array.from(new Set(['SYSCOM'].concat(PRODL.map((p) => p.proveedor).filter(Boolean)))).sort()}
            onCerrar={() => setImpOpen(false)}
            onImportado={(lista) => { if (Array.isArray(lista)) setProd(lista); }} />
        )}

        {pregunta && (
          <div className="ovVinc preg" onClick={(e) => { if (e.target === e.currentTarget) responde(null); }}>
            <div className="ovVincCard" role="dialog" aria-modal="true" style={{ maxWidth: 440 }}>
              <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--linea)', fontWeight: 700, fontSize: 15 }}>{pregunta.titulo}</div>
              {pregunta.texto && <div className="pregTexto">{pregunta.texto}</div>}
              {pregunta.campos && <div style={{ padding: '14px 18px 4px' }}>
                {pregunta.campos.map((c, i) => (
                  <div className="field" key={c.k}><label>{c.label}</label>
                    <input type="text" autoFocus={i === 0} placeholder={c.ph} value={pregunta.valores[c.k]}
                      onChange={(e) => { const v = e.target.value; setPregunta((p) => ({ ...p, valores: { ...p.valores, [c.k]: v } })); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') responde(pregunta.valores); if (e.key === 'Escape') responde(null); }} />
                  </div>
                ))}
              </div>}
              <div style={{ padding: '12px 18px', borderTop: '1px solid var(--linea)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="vincBtn" onClick={() => responde(null)} onKeyDown={(e) => { if (e.key === 'Escape') responde(null); }}>Cancelar</button>
                <button type="button" className={'btn2 ' + (pregunta.peligro ? 'peligro' : 'pri')} autoFocus={!pregunta.campos}
                  onKeyDown={(e) => { if (e.key === 'Escape') responde(null); }}
                  onClick={() => responde(pregunta.campos ? pregunta.valores : true)}>{pregunta.okTxt || 'Aceptar'}</button>
              </div>
            </div>
          </div>
        )}

        {(capa || errorCarga) && (
          <div className="capa"><div className="capaCaja">
            {errorCarga ? <>
              <p style={{ fontWeight: 800, marginBottom: 6 }}>No se pudo cargar</p><p className="t2">{errorCarga}</p>
              <button className="btn2 sec" type="button" onClick={() => window.location.reload()}>Reintentar</button>
            </> : <><div className="spin" /><p className="t2" style={{ marginTop: 12, marginBottom: 0 }}>{capa}</p></>}
          </div></div>
        )}
        {sinAcceso && (
          <div className="capa"><div className="capaCaja">
            <p style={{ fontWeight: 800, marginBottom: 6 }}>Sin acceso</p><p className="t2">No tienes acceso a Almacén.</p>
            <button className="btn2 pri" type="button" onClick={() => navigate('/')}>Volver al tablero</button>
          </div></div>
        )}
        {expirada && (
          <div className="capa"><div className="capaCaja">
            <p style={{ fontWeight: 800, marginBottom: 6 }}>Tu sesión terminó</p><p className="t2">Inicia sesión de nuevo.</p>
            <button className="btn2 pri" type="button" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
          </div></div>
        )}
        {aviso && <div className={'almAviso' + (aviso.mal ? ' mal' : '')} role="alert" onClick={() => setAviso(null)}>{aviso.texto}</div>}
        <div ref={setPortal} />
      </div>
    </PortalCtx.Provider>
  );
}
