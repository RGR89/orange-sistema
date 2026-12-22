/* ═══════════ Sembrado en plano PDF (levantamientos-sembrado-v1) ═══════════
   Visor interactivo a pantalla completa sobre un PDF de la subcarpeta Levantamiento del NAS, hecho para iPad (dedo y
   Apple Pencil) y escritorio (ratón, rueda y teclado).
   - PDF.js dibuja la página en <canvas>: la hoja completa a resolución limitada y, al hacer zoom, un segundo lienzo
     solo con lo visible a la resolución exacta (nítido sin pasarse de memoria en el iPad).
   - Encima va una capa SVG con viewBox = tamaño de la página: equipos y trazos se guardan en coordenadas 0 a 1 de la
     página, así nunca se mueven con el zoom ni con el tamaño de la pantalla.
   - Modos: Mover / Zoom, Sembrar equipo y Trazar rutas (canalización translúcida o ranura punteada; continuo o por puntos).
     Dos dedos siempre mueven y hacen zoom. Si se detecta el Apple Pencil, el dedo solo mueve y el lápiz siembra/traza.
   - Equipos auto-numerados por tipo (CAM-01, NOD-01…), mover, rotar (asa o deslizador), nota técnica, eliminar,
     deshacer/rehacer, capas por disciplina y resumen en vivo.
   - Guardado automático en el servidor (levSembradoGuardar) con control de versión; exporta el PDF sembrado con hoja de
     Simbología y Resumen (exportar.js, pdf-lib, se carga solo al exportar) para descargar o guardar en el NAS.
   proyectos-planos-v1: con la prop `fuente` el mismo visor sirve para otros planos (Proyectos › Planos): fuente trae cómo
   leer/guardar la capa, subir el PDF exportado y las fotos. Con fuente.anotar suma las anotaciones de recorrido: pines con
   nota y fotos de obra, marcas rápidas (círculo, flecha, texto, tachado, resaltado), filtros Pines/Marcas/Equipos y, para no
   mover nada por accidente en el iPad, un elemento solo se arrastra si ya estaba seleccionado (el primer toque lo selecciona).
   Sin fuente (Levantamientos) todo sigue igual que antes. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken } from '../api';
import { abrirPdf, MAX_PX_HOJA } from './pdf';
import { DISCIPLINAS, EQUIPOS, EQ, TRAZOS, COLORES_CANAL, colorDe, tamBase, unidadTrazo, etiquetaDe, siguienteNum, renumerar, rutaCono, capaDe, docVacio, nuevoId } from './catalogo';
import { MARCAS, MARCA, COLORES_MARCA, COLOR_RESALTADO, COLOR_PIN, etiquetaPin, siguientePin, RUTA_PIN, PIN_CABEZA, puntaFlecha, reduceFoto } from './anotaciones';
import './Sembrado.css';
import { useCapa } from '../navegacion';   /* ux-navegacion-v1 */

const msg = (e) => (e && e.message ? e.message : String(e || 'Error'));
const lim = (v, a, b) => Math.min(b, Math.max(a, v));
const S_MIN = 0.4, S_MAX = 32;
const CAPAS_TODAS = () => Object.fromEntries([...DISCIPLINAS.map((d) => [d.clave, true]), ['trazos', true], ['pines', true], ['marcas', true]]);
const CAPAS_EQUIPOS = [...DISCIPLINAS.map((d) => d.clave), 'trazos'];
/* proyectos-planos-v1: el documento siempre trae pines y marcas (Levantamientos los ignora al guardar) */
const normaDoc = (datos, nPag) => {
  const d = datos ? { ...docVacio(), ...datos } : docVacio();
  const ok = (x) => x && (!nPag || x.pag <= nPag);
  d.equipos = (d.equipos || []).filter(ok); d.trazos = (d.trazos || []).filter(ok);
  d.pines = (d.pines || []).filter(ok).map((p) => ({ ...p, fotos: Array.isArray(p.fotos) ? p.fotos : [] }));
  d.marcas = (d.marcas || []).filter(ok);
  return d;
};
const esCampo = (t) => !!(t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]'));

/* Douglas-Peucker: quita puntos de más de un trazo a mano alzada (tol en unidades de página) */
function simplifica(pts, tol) {
  if (pts.length < 3) return pts;
  const d2 = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0; t = lim(t, 0, 1);
    const x = a[0] + t * dx - p[0], y = a[1] + t * dy - p[1]; return x * x + y * y;
  };
  const marca = new Uint8Array(pts.length); marca[0] = marca[pts.length - 1] = 1;
  const pila = [[0, pts.length - 1]];
  while (pila.length) {
    const [i, j] = pila.pop(); let max = 0, k = -1;
    for (let m = i + 1; m < j; m++) { const d = d2(pts[m], pts[i], pts[j]); if (d > max) { max = d; k = m; } }
    if (k >= 0 && max > tol * tol) { marca[k] = 1; pila.push([i, k], [k, j]); }
  }
  return pts.filter((_, i) => marca[i]);
}
function mitadPolilinea(pts) {
  let total = 0; const seg = [];
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); total += d; }
  let r = total / 2;
  for (let i = 1; i < pts.length; i++) {
    if (r <= seg[i - 1] || i === pts.length - 1) { const f = seg[i - 1] ? Math.min(1, r / seg[i - 1]) : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]; }
    r -= seg[i - 1];
  }
  return pts[0];
}
export function nombreSembrado(nombre) {
  const base = String(nombre || 'PLANO').replace(/\.pdf$/i, '');
  return (/SEMBRADO$/i.test(base) ? base.replace(/[\s_-]*SEMBRADO$/i, '') + ' RE-SEMBRADO' : base + ' SEMBRADO') + '.pdf';
}

/* Ícono de la paleta / resumen (mismos trazos que el plano) */
export function Icono({ tipo, tam = 22 }) {
  const d = EQ[tipo]; if (!d) return null;
  return (
    <svg className="svIco" viewBox="-12 -12 24 24" width={tam} height={tam} aria-hidden="true">
      <circle r="10.5" fill={colorDe(tipo)} stroke="#fff" strokeWidth="1.3" />
      <path d={d.g} fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
const Ico = ({ d }) => <svg className="svI" viewBox="0 0 24 24" aria-hidden="true">{d}</svg>;
const I = {
  cerrar: <path d="M6 6l12 12M18 6L6 18" />,
  mano: <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-5.5a1.5 1.5 0 0 1 3 0V12m0-3.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-5-2.7L4.6 14.6a1.6 1.6 0 0 1 2.6-1.8L8 14" />,
  pin: <><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></>,
  lapiz: <path d="M4 20l4-1L19 8l-3-3L5 16l-1 4zM14 7l3 3" />,
  deshacer: <path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  rehacer: <path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />,
  menos: <path d="M5 12h14" />,
  mas: <path d="M12 5v14M5 12h14" />,
  ajustar: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  guardar: <><path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><path d="M7 3v5h8V3M7 21v-7h10v7" /></>,
  bajar: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  nas: <><rect x="3" y="4" width="18" height="7" rx="1.5" /><rect x="3" y="13" width="18" height="7" rx="1.5" /><path d="M7 7.5h.01M7 16.5h.01" /></>,
  panel: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></>,
  borra: <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />,
  rotI: <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5" />,
  rotD: <path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5" />,
  ojo: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  ojoNo: <path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 0 0 4.4-1M9.9 9.9a3 3 0 0 0 4.2 4.2" />,
  flecha: <path d="M9 6l6 6-6 6" />,
  globo: <><path d="M12 22s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z" /><path d="M9.5 10h5M12 7.5v5" /></>,
  marcador: <><path d="M15 4l5 5-9 9H6v-5l9-9z" /><path d="M4 21h16" /></>,
  camara: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  hecho: <path d="M5 12l5 5L20 7" />,
};

export default function Sembrado({ lev, archivo, urlPdf, urlDescarga, puedeEditar: puedeProp = true, modoInicial = 'mover', onCerrar, onArchivos, fuente }) {
  const TOKEN = getToken();
  /* proyectos-planos-v1: de dónde se lee y a dónde se guarda. Sin fuente = el levantamiento (como siempre). */
  const fuenteRef = useRef(null);
  fuenteRef.current = fuente || {
    leer: () => api('levSembradoLeer', TOKEN, lev.id, archivo.nombre),
    guardar: (d, v, f) => api('levSembradoGuardar', TOKEN, lev.id, archivo.nombre, d, v, f),
    titulo: archivo.nombre, sub: lev.id + (lev.obra ? ' · ' + lev.obra : ''),
    meta: { idLev: lev.id, obra: lev.obra, cliente: lev.cliente, archivo: archivo.nombre },
    nombreExport: nombreSembrado(archivo.nombre), textoExport: 'PDF sembrado', textoNas: 'Guardar PDF sembrado en el NAS',
    subirNas: async (blob, nombre) => {
      const r = await fetch('/subir/levantamiento/' + encodeURIComponent(lev.id), {
        method: 'POST', body: blob,
        headers: { 'X-Od-Token': TOKEN, 'X-Nombre': encodeURIComponent(nombre), 'X-Reemplazar': '1', 'Content-Type': 'application/octet-stream' },
      });
      let j = {}; try { j = await r.json(); } catch { /* respuesta rara */ }
      if (!r.ok || !j.ok) throw new Error(j.__error || 'Error ' + r.status);
      onArchivos && onArchivos(j.archivos);
      return j.nombre;
    },
  };
  const FU = fuenteRef.current;
  const ANOTA = !!FU.anotar;
  /* ── estado ── */
  const [carga, setCarga] = useState({ estado: 'cargando', texto: 'Abriendo el plano…' });
  const [numPag, setNumPag] = useState(0);
  const [pag, setPag] = useState(1);
  const [dims, setDims] = useState(null);           /* { W, H } de la página a escala 1 */
  const [doc, setDocSt] = useState(docVacio);
  const [puede, setPuede] = useState(false);
  const [guardado, setGuardado] = useState('listo'); /* listo | pendiente | guardando | error | conflicto */
  const [ultimo, setUltimo] = useState('');
  const [conflicto, setConflicto] = useState(null);
  const [modo, setModoSt] = useState(modoInicial);
  const [tipoSel, setTipoSel] = useState('cam_bala');
  const [trazo, setTrazo] = useState({ tipo: 'canal', color: TRAZOS.canal.color, grosor: 3, forma: 'continuo' });
  const [sel, setSel] = useState(null);             /* { k:'e'|'t', id } */
  const [capas, setCapas] = useState(CAPAS_TODAS);
  const [tab, setTab] = useState(fuente && fuente.anotar ? 'recorrido' : 'paleta');
  const [herr, setHerr] = useState({ tipo: 'circulo', color: COLORES_MARCA[0] });   /* proyectos-planos-v1: marca rápida elegida */
  const [borrMc, setBorrMc] = useState(null);       /* marca que se está dibujando */
  const [fotoVer, setFotoVer] = useState(null);     /* foto abierta en grande */
  const [subiendo, setSubiendo] = useState(0);      /* fotos subiendo */
  const [panel, setPanel] = useState(true);
  const [abiertas, setAbiertas] = useState(() => new Set(DISCIPLINAS.map((d) => d.clave).concat('trazos')));
  const [borrador, setBorrador] = useState(null);   /* puntos del trazo en curso (normalizados) */
  const [escala, setEscala] = useState(1);          /* px de pantalla por unidad de página (para asas y grosores) */
  const [zoomPct, setZoomPct] = useState(100);
  const [lapiz, setLapiz] = useState(false);
  const [exportando, setExportando] = useState('');
  const [menuExp, setMenuExp] = useState(false);
  const [toast, setToast] = useState(null);
  const [salir, setSalir] = useState(false);
  const [undoN, setUndoN] = useState({ a: 0, d: 0 });

  /* ── refs ── */
  const vistaRef = useRef(null), hojaRef = useRef(null), lienzoRef = useRef(null), detalleRef = useRef(null);
  const pdfRef = useRef(null), paginaRef = useRef(null), tareaBase = useRef(null), tareaDet = useRef(null), baseK = useRef(1);
  const view = useRef({ z0: 1, s: 1, tx: 0, ty: 0 });
  const dimsRef = useRef(null); dimsRef.current = dims;
  const docRef = useRef(doc);
  const hist = useRef({ atras: [], adelante: [] });
  const versionRef = useRef(0), sucio = useRef(false), guardando = useRef(false), tGuardar = useRef(null), puedeRef = useRef(false);
  const punteros = useRef(new Map()), gesto = useRef(null), pinch = useRef(null), esperaSoltar = useRef(false);
  const lapizRef = useRef(false), espacio = useRef(false), tAsentar = useRef(null), rafMov = useRef(0), movPend = useRef(null);
  const ultimoTap = useRef({ t: 0, x: 0, y: 0 });
  const edicion = useRef(false), centroPend = useRef(null), tToast = useRef(null), vivo = useRef(true);
  const estado = useRef({}); estado.current = { modo, tipoSel, trazo, sel, pag, capas, borrador, herr };

  const avisa = useCallback((contenido, mal) => {
    clearTimeout(tToast.current); setToast({ contenido, mal: !!mal });
    tToast.current = setTimeout(() => setToast(null), mal ? 7000 : 3500);
  }, []);
  const setModo = (m) => { setModoSt(m); setBorrador(null); setBorrMc(null); if (m === 'trazar') setSel(null); };

  /* ═══════ documento, historial y guardado ═══════ */
  const ponDoc = (d) => { docRef.current = d; setDocSt(d); };
  const cuentaUndo = () => setUndoN({ a: hist.current.atras.length, d: hist.current.adelante.length });
  const guardaHist = () => { const h = hist.current; h.atras.push(docRef.current); if (h.atras.length > 150) h.atras.shift(); h.adelante = []; cuentaUndo(); };
  /* Inicio de una edición continua (arrastre, deslizador, nota): un solo paso de deshacer por edición */
  const empiezaEdicion = () => { if (!edicion.current) { edicion.current = true; guardaHist(); } };
  const terminaEdicion = () => { edicion.current = false; };

  const guardar = useCallback(async (forzar) => {
    if (!puedeRef.current) return;
    clearTimeout(tGuardar.current);
    if (guardando.current) { sucio.current = true; return; }
    guardando.current = true; sucio.current = false; setGuardado('guardando');
    try {
      const r = await fuenteRef.current.guardar(docRef.current, versionRef.current, !!forzar);
      if (!vivo.current) return;
      if (r && r.conflicto) { sucio.current = true; setConflicto(r); setGuardado('conflicto'); return; }
      if (r && r.datos) aplicaSellos(r.datos);
      versionRef.current = r.version; setUltimo(r.actualizado || ''); setConflicto(null);
      setGuardado(sucio.current ? 'pendiente' : 'listo');
    } catch (e) {
      sucio.current = true; if (vivo.current) { setGuardado('error'); avisa('No se guardó el sembrado: ' + msg(e), true); }
    } finally {
      guardando.current = false;
      if (vivo.current && sucio.current && !conflictoRef.current) { clearTimeout(tGuardar.current); tGuardar.current = setTimeout(() => guardar(), 2500); }
    }
  }, [avisa]); // eslint-disable-line react-hooks/exhaustive-deps
  const conflictoRef = useRef(null); conflictoRef.current = conflicto;
  const marcaSucio = useCallback(() => {
    if (!puedeRef.current) return;
    sucio.current = true; setGuardado((g) => (g === 'conflicto' ? g : 'pendiente'));
    clearTimeout(tGuardar.current);
    if (!conflictoRef.current) tGuardar.current = setTimeout(() => guardar(), 1500);
  }, [guardar]);
  const cambia = useCallback((fn, conHist = true) => {
    if (!puedeRef.current) return;
    if (conHist) guardaHist();
    ponDoc(fn(docRef.current)); marcaSucio();
  }, [marcaSucio]);
  const cambiaEquipo = (id, o, conHist) => cambia((d) => ({ ...d, equipos: d.equipos.map((e) => (e.id === id ? { ...e, ...o } : e)) }), conHist);
  const cambiaTrazo = (id, o, conHist) => cambia((d) => ({ ...d, trazos: d.trazos.map((t) => (t.id === id ? { ...t, ...o } : t)) }), conHist);
  const cambiaPin = (id, o, conHist) => cambia((d) => ({ ...d, pines: d.pines.map((p) => (p.id === id ? { ...p, ...(typeof o === 'function' ? o(p) : o) } : p)) }), conHist);
  const cambiaMarca = (id, o, conHist) => cambia((d) => ({ ...d, marcas: d.marcas.map((m) => (m.id === id ? { ...m, ...o } : m)) }), conHist);
  /* El servidor sella quién y cuándo puso cada pin/marca: se copian esos datos sin pisar lo que se editó mientras guardaba. */
  function aplicaSellos(srv) {
    const sp = {}, sm = {};
    (srv.pines || []).forEach((p) => { sp[p.id] = p; }); (srv.marcas || []).forEach((m) => { sm[m.id] = m; });
    const d = docRef.current;
    let cambio = false;
    const pines = (d.pines || []).map((p) => { const x = sp[p.id]; if (x && (x.por !== p.por || x.fecha !== p.fecha)) { cambio = true; return { ...p, por: x.por, fecha: x.fecha }; } return p; });
    const marcas = (d.marcas || []).map((m) => { const x = sm[m.id]; if (x && (x.por !== m.por || x.fecha !== m.fecha)) { cambio = true; return { ...m, por: x.por, fecha: x.fecha }; } return m; });
    if (cambio) ponDoc({ ...d, pines, marcas });
  }
  function deshacer() {
    const h = hist.current; if (!h.atras.length || !puedeRef.current) return;
    h.adelante.push(docRef.current); ponDoc(h.atras.pop()); cuentaUndo(); marcaSucio(); validaSel();
  }
  function rehacer() {
    const h = hist.current; if (!h.adelante.length || !puedeRef.current) return;
    h.atras.push(docRef.current); ponDoc(h.adelante.pop()); cuentaUndo(); marcaSucio(); validaSel();
  }
  function validaSel() {
    setSel((s) => { if (!s) return s; const d = docRef.current; const lista = s.k === 'e' ? d.equipos : s.k === 't' ? d.trazos : s.k === 'p' ? d.pines : d.marcas; return (lista || []).some((x) => x.id === s.id) ? s : null; });
  }
  function eliminarSel() {
    const s = estado.current.sel; if (!s || !puedeRef.current) return;
    const campo = { e: 'equipos', t: 'trazos', p: 'pines', m: 'marcas' }[s.k];
    cambia((d) => ({ ...d, [campo]: d[campo].filter((x) => x.id !== s.id) }));
    setSel(null);
  }

  /* ═══════ carga ═══════ */
  useEffect(() => {
    vivo.current = true;
    const tarea = abrirPdf(urlPdf);
    (async () => {
      try {
        const [pdf, sem] = await Promise.all([tarea.promise, fuenteRef.current.leer()]);
        if (!vivo.current) return;
        pdfRef.current = pdf;
        ponDoc(normaDoc(sem && sem.datos, pdf.numPages));
        versionRef.current = sem ? sem.version || 0 : 0;
        setUltimo(sem && sem.actualizado ? sem.actualizado + (sem.quien ? ' · ' + sem.quien : '') : '');
        const p = !!(sem && sem.puedeEditar) && puedeProp !== false;
        puedeRef.current = p; setPuede(p);
        if (!p) setModoSt('mover');
        setNumPag(pdf.numPages);
        setCarga({ estado: 'listo' });
      } catch (e) {
        if (vivo.current) setCarga({ estado: 'error', texto: /password/i.test(msg(e)) ? 'El PDF está protegido con contraseña.' : 'No se pudo abrir el plano: ' + msg(e) });
      }
    })();
    const prevOver = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => {
      vivo.current = false; document.body.style.overflow = prevOver;
      clearTimeout(tGuardar.current); clearTimeout(tAsentar.current); clearTimeout(tToast.current);
      try { tareaBase.current && tareaBase.current.cancel(); tareaDet.current && tareaDet.current.cancel(); } catch { /* nada */ }
      try { tarea.destroy(); } catch { /* nada */ }
    };
  }, [urlPdf, TOKEN, lev && lev.id, archivo && archivo.nombre, puedeProp]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ═══════ vista: zoom, paneo y lienzos ═══════ */
  const aplica = useCallback(() => {
    const h = hojaRef.current, vi = vistaRef.current, D = dimsRef.current; if (!h || !vi || !D) return;
    const v = view.current, cw = vi.clientWidth, ch = vi.clientHeight, w = D.W * v.z0 * v.s, hh = D.H * v.z0 * v.s, m = 60;
    v.tx = lim(v.tx, Math.min(m - w, (cw - w) / 2), Math.max(cw - m, (cw - w) / 2));
    v.ty = lim(v.ty, Math.min(m - hh, (ch - hh) / 2), Math.max(ch - m, (ch - hh) / 2));
    h.style.transform = `translate(${v.tx}px, ${v.ty}px) scale(${v.s})`;
    clearTimeout(tAsentar.current);
    tAsentar.current = setTimeout(asienta, 160);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function asienta() {
    const v = view.current;
    setEscala(v.z0 * v.s); setZoomPct(Math.round(v.s * 100));
    dibujaDetalle();
  }
  function ajusta(conservaCentro) {
    const vi = vistaRef.current, h = hojaRef.current, D = dimsRef.current; if (!vi || !h || !D) return;
    const cw = vi.clientWidth, ch = vi.clientHeight; if (!cw || !ch) return;
    const v = view.current;
    let centro = null;
    if (conservaCentro && v.z0) centro = [((cw / 2 - v.tx) / (v.s * v.z0)), ((ch / 2 - v.ty) / (v.s * v.z0))];
    const z0 = Math.min(cw / D.W, ch / D.H) * 0.94;
    v.z0 = z0;
    h.style.width = D.W * z0 + 'px'; h.style.height = D.H * z0 + 'px';
    if (centro) { v.tx = cw / 2 - centro[0] * z0 * v.s; v.ty = ch / 2 - centro[1] * z0 * v.s; }
    else { v.s = 1; v.tx = (cw - D.W * z0) / 2; v.ty = (ch - D.H * z0) / 2; }
    aplica();
  }
  function centraEn(nx, ny, s) {
    const vi = vistaRef.current, D = dimsRef.current; if (!vi || !D) return;
    const v = view.current; if (s) v.s = lim(s, S_MIN, S_MAX);
    v.tx = vi.clientWidth / 2 - nx * D.W * v.z0 * v.s; v.ty = vi.clientHeight / 2 - ny * D.H * v.z0 * v.s; aplica();
  }
  function zoomEn(f, cx, cy) {
    const vi = vistaRef.current; if (!vi) return;
    const v = view.current, r = vi.getBoundingClientRect();
    const px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
    const s2 = lim(v.s * f, S_MIN, S_MAX), k = s2 / v.s;
    v.tx = px - (px - v.tx) * k; v.ty = py - (py - v.ty) * k; v.s = s2; aplica();
  }

  /* hoja completa a resolución limitada */
  async function dibujaBase() {
    const pg = paginaRef.current, D = dimsRef.current, cv = lienzoRef.current; if (!pg || !D || !cv) return;
    const dpr = window.devicePixelRatio || 1;
    const k = Math.min(view.current.z0 * dpr * 1.6, Math.sqrt(MAX_PX_HOJA / (D.W * D.H)));
    baseK.current = k;
    try { tareaBase.current && tareaBase.current.cancel(); } catch { /* nada */ }
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.floor(D.W * k)); off.height = Math.max(1, Math.floor(D.H * k));
    const ctx = off.getContext('2d');
    const t = pg.render({ canvasContext: ctx, canvas: off, viewport: pg.getViewport({ scale: k }), background: '#ffffff' });
    tareaBase.current = t;
    try {
      await t.promise;
      if (!vivo.current || paginaRef.current !== pg) return;
      cv.width = off.width; cv.height = off.height; cv.getContext('2d').drawImage(off, 0, 0);
      off.width = off.height = 0;
      dibujaDetalle();
    } catch (e) { if (!/cancel/i.test(msg(e)) && !(e && e.name === 'RenderingCancelledException')) console.error('[sembrado] página:', e); }
  }
  /* detalle: solo lo visible, a la resolución exacta del zoom */
  async function dibujaDetalle() {
    const pg = paginaRef.current, D = dimsRef.current, dc = detalleRef.current, vi = vistaRef.current; if (!pg || !D || !dc || !vi) return;
    const v = view.current, dpr = window.devicePixelRatio || 1, ef = v.z0 * v.s * dpr;
    try { tareaDet.current && tareaDet.current.cancel(); } catch { /* nada */ }
    if (ef <= baseK.current * 1.08) { dc.style.display = 'none'; return; }
    const W = D.W * v.z0, H = D.H * v.z0, cw = vi.clientWidth, ch = vi.clientHeight;
    const x0 = lim(-v.tx / v.s, 0, W), y0 = lim(-v.ty / v.s, 0, H), x1 = lim((cw - v.tx) / v.s, 0, W), y1 = lim((ch - v.ty) / v.s, 0, H);
    if (x1 - x0 < 2 || y1 - y0 < 2) { dc.style.display = 'none'; return; }
    let k = v.s * dpr; const area = (x1 - x0) * (y1 - y0) * k * k;
    if (area > 9000000) k *= Math.sqrt(9000000 / area);
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round((x1 - x0) * k)); off.height = Math.max(1, Math.round((y1 - y0) * k));
    const vp = pg.getViewport({ scale: v.z0 * k, offsetX: -x0 * k, offsetY: -y0 * k });
    const t = pg.render({ canvasContext: off.getContext('2d'), canvas: off, viewport: vp, background: '#ffffff' });
    tareaDet.current = t;
    try {
      await t.promise;
      if (!vivo.current || paginaRef.current !== pg) return;
      dc.width = off.width; dc.height = off.height; dc.getContext('2d').drawImage(off, 0, 0);
      off.width = off.height = 0;
      Object.assign(dc.style, { display: 'block', left: x0 + 'px', top: y0 + 'px', width: (x1 - x0) + 'px', height: (y1 - y0) + 'px' });
    } catch (e) { if (!(e && e.name === 'RenderingCancelledException') && !/cancel/i.test(msg(e))) console.error('[sembrado] detalle:', e); }
  }

  /* cambio de página */
  useEffect(() => {
    if (carga.estado !== 'listo' || !pdfRef.current) return undefined;
    let ok = true;
    (async () => {
      try {
        const pg = await pdfRef.current.getPage(pag);
        if (!ok) return;
        paginaRef.current = pg;
        const vp = pg.getViewport({ scale: 1 });
        const D = { W: vp.width, H: vp.height };
        dimsRef.current = D; setDims(D);
        if (detalleRef.current) detalleRef.current.style.display = 'none';
        ajusta(false);
        if (centroPend.current) { const c = centroPend.current; centroPend.current = null; centraEn(c[0], c[1], Math.max(view.current.s, 2.5)); }
        asienta();
        dibujaBase();
      } catch (e) { avisa('No se pudo mostrar la página ' + pag + ': ' + msg(e), true); }
    })();
    return () => { ok = false; };
  }, [pag, carga.estado]); // eslint-disable-line react-hooks/exhaustive-deps

  /* tamaño de la pantalla (girar el iPad, abrir/cerrar el panel) */
  useEffect(() => {
    const vi = vistaRef.current; if (!vi || typeof ResizeObserver === 'undefined') return undefined;
    let t = 0;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { if (!dimsRef.current) return; const k0 = view.current.z0; ajusta(true); if (Math.abs(view.current.z0 - k0) / k0 > 0.2) dibujaBase(); }, 60); });
    ro.observe(vi);
    return () => { clearTimeout(t); ro.disconnect(); };
  }, [carga.estado]); // eslint-disable-line react-hooks/exhaustive-deps

  /* rueda (zoom donde está el ratón) y gestos de Safari (que no amplíe la página entera) */
  useEffect(() => {
    const vi = vistaRef.current; if (!vi) return undefined;
    const rueda = (e) => {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomEn(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX, e.clientY);
    };
    const evita = (e) => e.preventDefault();
    vi.addEventListener('wheel', rueda, { passive: false });
    vi.addEventListener('gesturestart', evita); vi.addEventListener('gesturechange', evita);
    return () => { vi.removeEventListener('wheel', rueda); vi.removeEventListener('gesturestart', evita); vi.removeEventListener('gesturechange', evita); };
  }, [carga.estado]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ═══════ punteros: dedo, Apple Pencil y ratón ═══════ */
  const norm = (cx, cy) => { const r = hojaRef.current.getBoundingClientRect(); return [lim((cx - r.left) / r.width, 0, 1), lim((cy - r.top) / r.height, 0, 1)]; };
  const enHoja = (cx, cy) => { const r = hojaRef.current.getBoundingClientRect(); return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom; };
  const pxPorUnidad = () => view.current.z0 * view.current.s;

  function iniciaPinch() {
    const [a, b] = [...punteros.current.values()];
    const g = gesto.current;
    if (g && g.tipo === 'dibuja') setBorrador(null);
    if (g && g.tipo === 'mcDib') setBorrMc(null);
    gesto.current = null; terminaEdicion();
    const v = view.current, r = vistaRef.current.getBoundingClientRect();
    pinch.current = { d0: Math.hypot(b.x - a.x, b.y - a.y) || 1, m0: [(a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top], s0: v.s, tx0: v.tx, ty0: v.ty };
  }
  function onDown(e) {
    if (carga.estado !== 'listo' || !hojaRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    /* los botones flotantes (páginas, Terminar trazo) no son el plano: sin esto la captura del puntero se come su clic */
    if (e.target.closest && e.target.closest('button, a, input, .svFlota, .svPaginas')) return;
    try { vistaRef.current.setPointerCapture(e.pointerId); } catch { /* nada */ }
    punteros.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === 'pen' && !lapizRef.current) { lapizRef.current = true; setLapiz(true); }
    setMenuExp(false);
    if (punteros.current.size === 2) { iniciaPinch(); return; }
    if (punteros.current.size > 2 || esperaSoltar.current) return;
    const st = estado.current, v = view.current, t = e.target;
    const base = { x0: e.clientX, y0: e.clientY, tx0: v.tx, ty0: v.ty, movido: false, tol: e.pointerType === 'mouse' ? 4 : 9, pt: e.pointerType };
    const ed = puedeRef.current;
    const dedoSolo = lapizRef.current && e.pointerType === 'touch';   /* con Apple Pencil el dedo solo mueve */
    const asa = t.closest && t.closest('[data-asa]'), vert = t.closest && t.closest('[data-vert]');
    const eqEl = t.closest && t.closest('[data-eq]'), trEl = t.closest && t.closest('[data-tr]');
    if (e.button === 1 || espacio.current) { gesto.current = { ...base, tipo: 'pan' }; return; }
    if (ed && !dedoSolo && asa && st.sel && st.sel.k === 'e') { gesto.current = { ...base, tipo: 'rotar', id: st.sel.id }; empiezaEdicion(); return; }
    if (ed && !dedoSolo && vert && st.sel && st.sel.k === 't') { gesto.current = { ...base, tipo: 'vert', id: st.sel.id, idx: Number(vert.getAttribute('data-vert')) }; empiezaEdicion(); return; }
    /* proyectos-planos-v1: pines y marcas. Solo se arrastran si ya estaban seleccionados (el primer toque selecciona). */
    const pinEl = t.closest && t.closest('[data-pin]'), mcEl = t.closest && t.closest('[data-mc]');
    if (st.modo !== 'trazar' && (pinEl || mcEl)) {
      const id = (pinEl || mcEl).getAttribute(pinEl ? 'data-pin' : 'data-mc'), k = pinEl ? 'p' : 'm';
      const yaSel = !!(st.sel && st.sel.k === k && st.sel.id === id);
      setSel({ k, id }); if (pinEl) setPanel(true);
      if (!ed || dedoSolo || !yaSel) { gesto.current = { ...base, tipo: 'pan' }; return; }
      const p = norm(e.clientX, e.clientY);
      if (pinEl) { const it = docRef.current.pines.find((x) => x.id === id); gesto.current = { ...base, tipo: 'pin', id, off: it ? [it.x - p[0], it.y - p[1]] : [0, 0] }; }
      else { const it = docRef.current.marcas.find((x) => x.id === id); gesto.current = { ...base, tipo: 'mc', id, p0: p, pts0: it ? it.pts : [] }; }
      return;
    }
    if (st.modo !== 'trazar' && (eqEl || trEl)) {
      const id = (eqEl || trEl).getAttribute(eqEl ? 'data-eq' : 'data-tr');
      const yaSel = !!(st.sel && st.sel.k === (eqEl ? 'e' : 't') && st.sel.id === id);
      setSel({ k: eqEl ? 'e' : 't', id });
      if (!ed || dedoSolo || (ANOTA && !yaSel)) { gesto.current = { ...base, tipo: 'pan' }; return; }
      const p = norm(e.clientX, e.clientY);
      if (eqEl) { const it = docRef.current.equipos.find((x) => x.id === id); gesto.current = { ...base, tipo: 'eq', id, off: it ? [it.x - p[0], it.y - p[1]] : [0, 0] }; }
      else { const it = docRef.current.trazos.find((x) => x.id === id); gesto.current = { ...base, tipo: 'tr', id, p0: p, pts0: it ? it.pts : [] }; }
      return;
    }
    if (!ed || dedoSolo || st.modo === 'mover') { gesto.current = { ...base, tipo: 'pan', deselecciona: true }; return; }
    if (st.modo === 'sembrar') { gesto.current = { ...base, tipo: 'sembrar' }; return; }
    if (st.modo === 'pin') { gesto.current = { ...base, tipo: 'pinNuevo' }; return; }
    if (st.modo === 'marca') {
      if (st.herr.tipo === 'texto') { gesto.current = { ...base, tipo: 'textoNuevo' }; return; }
      if (enHoja(e.clientX, e.clientY)) { const p = norm(e.clientX, e.clientY); gesto.current = { ...base, tipo: 'mcDib', p0: p }; setBorrMc({ tipo: st.herr.tipo, color: st.herr.color, pts: [p, p] }); return; }
      gesto.current = { ...base, tipo: 'pan' }; return;
    }
    if (st.modo === 'trazar') {
      if (st.trazo.forma === 'continuo' && enHoja(e.clientX, e.clientY)) { const p = norm(e.clientX, e.clientY); gesto.current = { ...base, tipo: 'dibuja', pts: [p] }; setBorrador([p]); return; }
      gesto.current = { ...base, tipo: 'punto' };
    }
  }
  function onMove(e) {
    if (!punteros.current.has(e.pointerId)) return;
    punteros.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && punteros.current.size >= 2) {
      const [a, b] = [...punteros.current.values()], P = pinch.current, v = view.current, r = vistaRef.current.getBoundingClientRect();
      const s2 = lim(P.s0 * Math.hypot(b.x - a.x, b.y - a.y) / P.d0, S_MIN, S_MAX);
      const m = [(a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top];
      const L = [(P.m0[0] - P.tx0) / P.s0, (P.m0[1] - P.ty0) / P.s0];
      v.s = s2; v.tx = m[0] - L[0] * s2; v.ty = m[1] - L[1] * s2; aplica();
      return;
    }
    const g = gesto.current; if (!g) return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.movido && Math.hypot(dx, dy) < g.tol && g.tipo !== 'dibuja' && g.tipo !== 'rotar' && g.tipo !== 'vert' && g.tipo !== 'mcDib') return;
    if (!g.movido) {
      g.movido = true;
      if (g.tipo === 'sembrar' || g.tipo === 'punto' || g.tipo === 'pinNuevo' || g.tipo === 'textoNuevo') g.tipo = 'pan';
      if (g.tipo === 'eq' || g.tipo === 'tr' || g.tipo === 'pin' || g.tipo === 'mc') empiezaEdicion();
    }
    movPend.current = { x: e.clientX, y: e.clientY };
    if (!rafMov.current) rafMov.current = requestAnimationFrame(aplicaMov);
  }
  function aplicaMov() {
    rafMov.current = 0;
    const g = gesto.current, m = movPend.current; if (!g || !m) return;
    const v = view.current;
    if (g.tipo === 'pan') { v.tx = g.tx0 + (m.x - g.x0); v.ty = g.ty0 + (m.y - g.y0); aplica(); return; }
    const p = norm(m.x, m.y);
    if (g.tipo === 'eq') cambiaEquipo(g.id, { x: lim(p[0] + g.off[0], 0, 1), y: lim(p[1] + g.off[1], 0, 1) }, false);
    else if (g.tipo === 'tr') {
      const ddx = p[0] - g.p0[0], ddy = p[1] - g.p0[1];
      cambiaTrazo(g.id, { pts: g.pts0.map((q) => [lim(q[0] + ddx, 0, 1), lim(q[1] + ddy, 0, 1)]) }, false);
    } else if (g.tipo === 'vert') {
      const it = docRef.current.trazos.find((x) => x.id === g.id); if (!it) return;
      cambiaTrazo(g.id, { pts: it.pts.map((q, i) => (i === g.idx ? p : q)) }, false);
    } else if (g.tipo === 'rotar') {
      const it = docRef.current.equipos.find((x) => x.id === g.id); if (!it) return;
      const r = hojaRef.current.getBoundingClientRect();
      let a = Math.atan2(m.y - (r.top + it.y * r.height), m.x - (r.left + it.x * r.width)) * 180 / Math.PI;
      a = Math.round(a / 5) * 5; if (a > 180) a -= 360;
      cambiaEquipo(g.id, { rot: a }, false);
    } else if (g.tipo === 'pin') {
      cambiaPin(g.id, { x: lim(p[0] + g.off[0], 0, 1), y: lim(p[1] + g.off[1], 0, 1) }, false);
    } else if (g.tipo === 'mc') {
      const ddx = p[0] - g.p0[0], ddy = p[1] - g.p0[1];
      cambiaMarca(g.id, { pts: g.pts0.map((q) => [lim(q[0] + ddx, 0, 1), lim(q[1] + ddy, 0, 1)]) }, false);
    } else if (g.tipo === 'mcDib') {
      setBorrMc((b) => (b ? { ...b, pts: [g.p0, p] } : b));
    } else if (g.tipo === 'dibuja') {
      const u = g.pts[g.pts.length - 1], D = dimsRef.current, k = pxPorUnidad();
      if (Math.hypot((p[0] - u[0]) * D.W * k, (p[1] - u[1]) * D.H * k) >= 2.5) { g.pts.push(p); setBorrador(g.pts.slice()); }
    }
  }
  function onUp(e) {
    const habia = punteros.current.has(e.pointerId);
    punteros.current.delete(e.pointerId);
    try { vistaRef.current.releasePointerCapture(e.pointerId); } catch { /* nada */ }
    if (!habia) return;
    if (pinch.current) {
      if (punteros.current.size < 2) { pinch.current = null; esperaSoltar.current = punteros.current.size > 0; }
      return;
    }
    if (punteros.current.size === 0) esperaSoltar.current = false;
    if (rafMov.current) { cancelAnimationFrame(rafMov.current); rafMov.current = 0; aplicaMov(); }
    const g = gesto.current; gesto.current = null;
    terminaEdicion();
    if (!g || e.type === 'pointercancel') { if (g && g.tipo === 'dibuja') setBorrador(null); if (g && g.tipo === 'mcDib') setBorrMc(null); return; }
    const st = estado.current;
    if (g.tipo === 'pan' && !g.movido && g.deselecciona) setSel(null);
    if (g.tipo === 'sembrar' && !g.movido && enHoja(e.clientX, e.clientY)) {
      const p = norm(e.clientX, e.clientY), def = EQ[st.tipoSel]; if (!def) return;
      const nuevo = { id: nuevoId(), tipo: def.clave, pag: st.pag, x: p[0], y: p[1], rot: 0, num: siguienteNum(docRef.current, def.pre, false), nota: '' };
      cambia((d) => ({ ...d, equipos: [...d.equipos, nuevo] }));
      if (capas[def.disc] === false) setCapas((c) => ({ ...c, [def.disc]: true }));
      setSel({ k: 'e', id: nuevo.id });
    }
    if (g.tipo === 'pinNuevo' && !g.movido && enHoja(e.clientX, e.clientY)) {
      const p = norm(e.clientX, e.clientY);
      const nuevo = { id: nuevoId(), pag: st.pag, x: p[0], y: p[1], num: siguientePin(docRef.current), nota: '', fotos: [] };
      cambia((d) => ({ ...d, pines: [...(d.pines || []), nuevo] }));
      if (capas.pines === false) setCapas((c) => ({ ...c, pines: true }));
      setSel({ k: 'p', id: nuevo.id }); setPanel(true);
    }
    if (g.tipo === 'textoNuevo' && !g.movido && enHoja(e.clientX, e.clientY)) {
      const p = norm(e.clientX, e.clientY);
      const nuevo = { id: nuevoId(), tipo: 'texto', pag: st.pag, color: st.herr.color, grosor: 2.5, pts: [p], texto: 'TEXTO' };
      cambia((d) => ({ ...d, marcas: [...(d.marcas || []), nuevo] }));
      if (capas.marcas === false) setCapas((c) => ({ ...c, marcas: true }));
      setSel({ k: 'm', id: nuevo.id }); setPanel(true);
    }
    if (g.tipo === 'mcDib') {
      const D = dimsRef.current, k = pxPorUnidad(), p0 = g.p0, p1 = norm(e.clientX, e.clientY);
      setBorrMc(null);
      if (Math.hypot((p1[0] - p0[0]) * D.W * k, (p1[1] - p0[1]) * D.H * k) > 10) {
        const nuevo = { id: nuevoId(), tipo: st.herr.tipo, pag: st.pag, color: st.herr.tipo === 'resaltado' ? COLOR_RESALTADO : st.herr.color, grosor: 2.5, pts: [p0, p1], texto: '' };
        cambia((d) => ({ ...d, marcas: [...(d.marcas || []), nuevo] }));
        if (capas.marcas === false) setCapas((c) => ({ ...c, marcas: true }));
      }
    }
    if (g.tipo === 'dibuja') {
      const D = dimsRef.current, k = pxPorUnidad();
      const pts = simplifica(g.pts.map((q) => [q[0] * D.W, q[1] * D.H]), 1.2 / k).map((q) => [q[0] / D.W, q[1] / D.H]);
      let largo = 0; for (let i = 1; i < pts.length; i++) largo += Math.hypot((pts[i][0] - pts[i - 1][0]) * D.W, (pts[i][1] - pts[i - 1][1]) * D.H) * k;
      setBorrador(null);
      if (pts.length >= 2 && largo > 12) terminaTrazo(pts);
    }
    if (g.tipo === 'punto' && !g.movido && enHoja(e.clientX, e.clientY)) {
      const p = norm(e.clientX, e.clientY), ahora = Date.now(), u = ultimoTap.current;
      const doble = ahora - u.t < 380 && Math.hypot(e.clientX - u.x, e.clientY - u.y) < 24;
      ultimoTap.current = { t: ahora, x: e.clientX, y: e.clientY };
      if (doble) { terminaPuntos(); return; }
      setBorrador((b) => [...(b || []), p]);
    }
  }
  function terminaTrazo(pts) {
    const st = estado.current, tipo = st.trazo.tipo;
    const t = { id: nuevoId(), tipo, pag: st.pag, pts, grosor: st.trazo.grosor, color: tipo === 'canal' ? st.trazo.color : TRAZOS.ranura.color, nota: '', num: siguienteNum(docRef.current, TRAZOS[tipo].pre, true) };
    cambia((d) => ({ ...d, trazos: [...d.trazos, t] }));
    if (capas.trazos === false) setCapas((c) => ({ ...c, trazos: true }));
    return t;
  }
  function terminaPuntos() {
    const b = estado.current.borrador;
    setBorrador(null);
    if (b && b.length >= 2) { const t = terminaTrazo(b); avisa(<><b>{etiquetaDe(t, true)}</b> agregado. Tócalo en modo Mover para editarlo.</>); }
  }

  /* ═══════ teclado ═══════ */
  useEffect(() => {
    const abajo = (e) => {
      if (esCampo(e.target)) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key;
      if (mod && (k === 'z' || k === 'Z')) { e.preventDefault(); if (e.shiftKey) rehacer(); else deshacer(); return; }
      if (mod && (k === 'y' || k === 'Y')) { e.preventDefault(); rehacer(); return; }
      if (mod && (k === 's' || k === 'S')) { e.preventDefault(); guardar(); return; }
      if (mod) return;
      if (k === ' ') { espacio.current = true; e.preventDefault(); return; }
      if (k === 'Escape') { if (estado.current.borrador) setBorrador(null); else if (estado.current.sel) setSel(null); else setMenuExp(false); return; }
      if (k === 'Enter' && estado.current.borrador) { terminaPuntos(); return; }
      if ((k === 'Delete' || k === 'Backspace') && estado.current.sel) { e.preventDefault(); eliminarSel(); return; }
      if (k === '1') setModo('mover');
      else if (k === '2' && puedeRef.current) setModo('sembrar');
      else if (k === '3' && puedeRef.current) setModo('trazar');
      else if (k === '4' && puedeRef.current && ANOTA) setModo('pin');
      else if (k === '5' && puedeRef.current && ANOTA) setModo('marca');
      else if (k === '+' || k === '=') zoomEn(1.25);
      else if (k === '-') zoomEn(0.8);
      else if (k === '0') ajusta(false);
      else if ((k === '[' || k === ']') && estado.current.sel && estado.current.sel.k === 'e') {
        const it = docRef.current.equipos.find((x) => x.id === estado.current.sel.id);
        if (it) { let a = (it.rot || 0) + (k === ']' ? 15 : -15); if (a > 180) a -= 360; if (a <= -180) a += 360; cambiaEquipo(it.id, { rot: a }); }
      } else if (k === 'PageDown' || k === 'PageUp') {
        setPag((p) => lim(p + (k === 'PageDown' ? 1 : -1), 1, pdfRef.current ? pdfRef.current.numPages : 1));
      }
    };
    const arriba = (e) => { if (e.key === ' ') espacio.current = false; };
    const sale = (e) => { if (sucio.current && puedeRef.current) { e.preventDefault(); e.returnValue = ''; } };
    document.addEventListener('keydown', abajo); document.addEventListener('keyup', arriba); window.addEventListener('beforeunload', sale);
    return () => { document.removeEventListener('keydown', abajo); document.removeEventListener('keyup', arriba); window.removeEventListener('beforeunload', sale); };
  });

  /* ═══════ acciones de la barra ═══════ */
  async function cerrar(forzar) {
    if (!forzar && puedeRef.current && (sucio.current || guardando.current)) {
      await guardar();
      let n = 0; while (guardando.current && n++ < 60) await new Promise((r) => setTimeout(r, 100));
      if (sucio.current) { setSalir(true); return; }
    }
    onCerrar && onCerrar(versionRef.current);
  }
  useCapa('plano', true, { nivel: 4, cerrar: () => cerrar() });   /* «Atrás» guarda y cierra el plano, igual que su botón */
  async function recargarServidor() {
    try {
      const r = await fuenteRef.current.leer();
      const d = normaDoc(r && r.datos, pdfRef.current ? pdfRef.current.numPages : 0);
      hist.current = { atras: [], adelante: [] }; cuentaUndo();
      sucio.current = false; ponDoc(d); versionRef.current = r.version || 0; setConflicto(null); setGuardado('listo'); setSel(null);
      setUltimo(r.actualizado ? r.actualizado + (r.quien ? ' · ' + r.quien : '') : '');
      avisa('Se cargó la versión guardada en el servidor.');
    } catch (e) { avisa(msg(e), true); }
  }
  async function exportar(destino) {
    if (exportando) return;
    setMenuExp(false); setExportando(destino);
    try {
      if (puedeRef.current && (sucio.current || guardando.current)) await guardar();
      const { exportarPdf } = await import('./exportar');
      const bytes = await pdfRef.current.getData();
      const hoy = new Date();
      const fecha = hoy.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + hoy.toTimeString().slice(0, 5);
      const F = fuenteRef.current;
      const out = await exportarPdf({ bytes, pdf: pdfRef.current, doc: docRef.current, capas, meta: { ...F.meta, fecha }, leerFoto: F.leerFoto });
      const nombre = F.nombreExport;
      const blob = new Blob([out], { type: 'application/pdf' });
      if (destino === 'descargar') {
        const u = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = u; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 60000);
        avisa(<>{F.textoExport} listo: <b>{nombre}</b></>);
      } else {
        const final = await F.subirNas(blob, nombre);
        avisa(<>Guardado en el NAS como <b>{final}</b></>);
      }
    } catch (e) { avisa('No se pudo exportar: ' + msg(e), true); }
    finally { if (vivo.current) setExportando(''); }
  }
  function irA(it, esT, k) {
    k = k || (esT ? 't' : 'e');
    setSel({ k, id: it.id });
    const c = k === 't' ? mitadPolilinea(it.pts) : k === 'm' ? it.pts[0] : [it.x, it.y];
    const capa = k === 'p' ? 'pines' : k === 'm' ? 'marcas' : capaDe(it, esT);
    if (capas[capa] === false) setCapas((x) => ({ ...x, [capa]: true }));
    if (it.pag !== pag) { centroPend.current = c; setPag(it.pag); } else centraEn(c[0], c[1], Math.max(view.current.s, 2.5));
    if (window.innerWidth < 900) setPanel(false);
  }

  /* ═══════ derivados ═══════ */
  const visible = (it, esT) => capas[capaDe(it, esT)] !== false;
  const cuenta = useMemo(() => { const c = {}; doc.equipos.forEach((e) => { c[e.tipo] = (c[e.tipo] || 0) + 1; }); return c; }, [doc.equipos]);
  const cuentaDisc = useMemo(() => { const c = {}; doc.equipos.forEach((e) => { const d = EQ[e.tipo] ? EQ[e.tipo].disc : ''; c[d] = (c[d] || 0) + 1; }); return c; }, [doc.equipos]);
  const cuentaTr = useMemo(() => ({ canal: doc.trazos.filter((t) => t.tipo !== 'ranura').length, ranura: doc.trazos.filter((t) => t.tipo === 'ranura').length }), [doc.trazos]);
  const notas = useMemo(() => [
    ...doc.equipos.filter((e) => e.nota).map((e) => ({ it: e, esT: false })),
    ...doc.trazos.filter((t) => t.nota).map((t) => ({ it: t, esT: true })),
  ], [doc]);
  const selEq = sel && sel.k === 'e' ? doc.equipos.find((e) => e.id === sel.id) : null;
  const selTr = sel && sel.k === 't' ? doc.trazos.find((t) => t.id === sel.id) : null;
  const selPin = sel && sel.k === 'p' ? (doc.pines || []).find((p) => p.id === sel.id) : null;
  const selMc = sel && sel.k === 'm' ? (doc.marcas || []).find((m) => m.id === sel.id) : null;
  const verPines = capas.pines !== false, verMarcas = capas.marcas !== false, verEquipos = CAPAS_EQUIPOS.some((k) => capas[k] !== false);
  const filtra = (k) => {
    if (k === 'equipos') { const on = !verEquipos; setCapas((c) => ({ ...c, ...Object.fromEntries(CAPAS_EQUIPOS.map((x) => [x, on])) })); if (!on && sel && (sel.k === 'e' || sel.k === 't')) setSel(null); return; }
    setCapas((c) => ({ ...c, [k]: c[k] === false })); if (capas[k] !== false && sel && sel.k === (k === 'pines' ? 'p' : 'm')) setSel(null);
  };
  const D = dims;
  const tam = D ? tamBase(D.W, D.H) * (doc.tamIcono || 1) : 10;
  const u = D ? unidadTrazo(D.W, D.H) : 1;
  const px = (n) => n / (escala || 1);     /* n px de pantalla en unidades de página */

  /* ═══════ pantalla ═══════ */
  const GUARD = { listo: ['ok', ultimo ? 'Guardado' : 'Sin cambios'], pendiente: ['pend', 'Cambios sin guardar'], guardando: ['pend', 'Guardando…'], error: ['mal', 'Error al guardar'], conflicto: ['mal', 'Conflicto'] };
  const pista = !puede ? (ANOTA ? 'Solo consulta: puedes ver, filtrar y exportar el plano, pero no cambiarlo.' : 'Solo consulta: tu permiso no permite sembrar en este plano.')
    : modo === 'mover' ? (ANOTA ? 'Arrastra para moverte, pellizca para zoom. Toca algo para seleccionarlo; ya seleccionado, arrástralo para moverlo.' : 'Arrastra para moverte, pellizca o usa la rueda para zoom. Toca un equipo o trazo para editarlo.')
      : modo === 'pin' ? <>Toca el plano para poner un <b>pin</b> con nota y fotos{lapiz ? ' · el dedo mueve' : ''}</>
      : modo === 'marca' ? <><b>{MARCA[herr.tipo].nombre}</b>: {MARCA[herr.tipo].ayuda.toLowerCase()}{lapiz ? ' · el dedo mueve' : ' · dos dedos mueven'}</>
      : modo === 'sembrar' ? <>Toca el plano para colocar <b>{EQ[tipoSel] ? EQ[tipoSel].nombre : ''}</b>{lapiz ? ' con el lápiz · el dedo mueve' : ''}</>
        : trazo.forma === 'continuo' ? <>Traza {trazo.tipo === 'ranura' ? 'la ranura' : 'la canalización'} arrastrando{lapiz ? ' con el lápiz · el dedo mueve' : ' · dos dedos mueven'}</>
          : <>Toca punto por punto · doble toque o «Terminar» para cerrar</>;

  return (
    <div className={'sv' + (ANOTA ? ' svAnota' : '')} role="dialog" aria-modal="true" aria-label={(ANOTA ? 'Plano: ' : 'Sembrado en plano: ') + FU.titulo}>
      <header className="svBarra">
        <button type="button" className="svBtn" onClick={() => cerrar(false)} title="Cerrar el plano" aria-label="Cerrar"><Ico d={I.cerrar} /></button>
        <div className="svTit">
          <div className="n" title={FU.titulo}>{FU.titulo}</div>
          <div className="s">{FU.sub}</div>
        </div>
        <div className="svModos" role="radiogroup" aria-label="Modo">
          <button type="button" role="radio" aria-checked={modo === 'mover'} className={modo === 'mover' ? 'on' : ''} onClick={() => setModo('mover')} title="Mover / Zoom (1)"><Ico d={I.mano} /><span>Mover</span></button>
          <button type="button" role="radio" aria-checked={modo === 'sembrar'} className={modo === 'sembrar' ? 'on' : ''} disabled={!puede} onClick={() => { setModo('sembrar'); setTab('paleta'); }} title="Sembrar equipo (2)"><Ico d={I.pin} /><span>Sembrar</span></button>
          <button type="button" role="radio" aria-checked={modo === 'trazar'} className={modo === 'trazar' ? 'on' : ''} disabled={!puede} onClick={() => { setModo('trazar'); setTab('paleta'); }} title="Trazar rutas (3)"><Ico d={I.lapiz} /><span>Trazar</span></button>
          {ANOTA && <button type="button" role="radio" aria-checked={modo === 'pin'} className={modo === 'pin' ? 'on' : ''} disabled={!puede} onClick={() => { setModo('pin'); setTab('recorrido'); }} title="Pin con nota y fotos (4)"><Ico d={I.globo} /><span>Pin</span></button>}
          {ANOTA && <button type="button" role="radio" aria-checked={modo === 'marca'} className={modo === 'marca' ? 'on' : ''} disabled={!puede} onClick={() => { setModo('marca'); setTab('recorrido'); }} title="Marcas rápidas (5)"><Ico d={I.marcador} /><span>Marcar</span></button>}
        </div>
        {ANOTA && (
          <div className="svFiltros" role="group" aria-label="Mostrar u ocultar">
            {[['pines', 'Pines', verPines, (doc.pines || []).length], ['marcas', 'Marcas', verMarcas, (doc.marcas || []).length], ['equipos', 'Equipos', verEquipos, doc.equipos.length + doc.trazos.length]].map(([k, t, on, n]) => (
              <button key={k} type="button" className={'svFiltro' + (on ? ' on' : '')} aria-pressed={on} onClick={() => filtra(k)} title={(on ? 'Ocultar ' : 'Mostrar ') + t.toLowerCase()}>
                <Ico d={k === 'pines' ? I.globo : k === 'marcas' ? I.marcador : I.pin} /><span>{t}</span><i>{n}</i>
              </button>
            ))}
          </div>
        )}
        <div className="svGrupo">
          <button type="button" className="svBtn" onClick={deshacer} disabled={!puede || !undoN.a} title="Deshacer (Ctrl+Z)" aria-label="Deshacer"><Ico d={I.deshacer} /></button>
          <button type="button" className="svBtn" onClick={rehacer} disabled={!puede || !undoN.d} title="Rehacer (Ctrl+Y)" aria-label="Rehacer"><Ico d={I.rehacer} /></button>
        </div>
        <div className="svGrupo svZoom">
          <button type="button" className="svBtn" onClick={() => zoomEn(0.8)} aria-label="Alejar" title="Alejar (−)"><Ico d={I.menos} /></button>
          <button type="button" className="svPct" onClick={() => ajusta(false)} title="Ajustar a la pantalla (0)">{zoomPct}%</button>
          <button type="button" className="svBtn" onClick={() => zoomEn(1.25)} aria-label="Acercar" title="Acercar (+)"><Ico d={I.mas} /></button>
        </div>
        <div className="svDer">
          {puede && (
            <button type="button" className={'svEstado ' + GUARD[guardado][0]} onClick={() => guardar()} title={ultimo ? 'Último guardado: ' + ultimo + ' · clic para guardar ahora (Ctrl+S)' : 'Guardar ahora (Ctrl+S)'}>
              {guardado === 'listo' ? <Ico d={I.hecho} /> : <Ico d={I.guardar} />}<span>{GUARD[guardado][1]}</span>
            </button>
          )}
          <div className="svMenuCaja">
            <button type="button" className="svBtn pri" onClick={() => setMenuExp((m) => !m)} disabled={!!exportando || carga.estado !== 'listo'} aria-expanded={menuExp}>
              <Ico d={I.bajar} /><span className="rot">{exportando ? 'Generando…' : 'Exportar'}</span>
            </button>
            {menuExp && (
              <div className="svMenu" role="menu">
                <button type="button" role="menuitem" onClick={() => exportar('descargar')}><Ico d={I.bajar} />Descargar {FU.textoExport}</button>
                {puede && FU.subirNas && <button type="button" role="menuitem" onClick={() => exportar('nas')}><Ico d={I.nas} />{FU.textoNas}</button>}
                <a role="menuitem" href={urlDescarga} download><Ico d={I.bajar} />Descargar PDF original</a>
                <div className="nota">{ANOTA ? 'Se exporta lo visible (pines, marcas y equipos), con la hoja de anotaciones y fotos y la de Simbología al final. El PDF original no cambia.' : 'Se exportan las capas visibles, con la hoja de Simbología y Resumen al final.'}</div>
              </div>
            )}
          </div>
          <button type="button" className={'svBtn' + (panel ? ' on' : '')} onClick={() => setPanel((p) => !p)} title="Paleta, capas y resumen" aria-label="Panel"><Ico d={I.panel} /></button>
        </div>
      </header>

      {conflicto && (
        <div className="svConflicto">
          <span><b>Otra persona guardó este sembrado</b>{conflicto.quien ? ' (' + conflicto.quien + (conflicto.actualizado ? ', ' + conflicto.actualizado : '') + ')' : ''} mientras lo editabas. Tus cambios aún no se guardan.</span>
          <button type="button" className="svBtn txt" onClick={recargarServidor}>Cargar lo guardado</button>
          <button type="button" className="svBtn txt pri" onClick={() => { setConflicto(null); conflictoRef.current = null; guardar(true); }}>Conservar lo mío</button>
        </div>
      )}

      <div className={'svCuerpo' + (panel ? ' conPanel' : '')}>
        <div className={'svVista m-' + modo + (lapiz ? ' lapiz' : '')} ref={vistaRef}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onContextMenu={(e) => e.preventDefault()}>
          <div className="svHoja" ref={hojaRef}>
            <canvas ref={lienzoRef} className="svLienzo" />
            <canvas ref={detalleRef} className="svDetalle" />
            {D && (
              <svg className={'svCapa' + (modo === 'trazar' ? ' trazando' : '')} viewBox={`0 0 ${D.W} ${D.H}`} preserveAspectRatio="none">
                {doc.trazos.filter((t) => t.pag === pag && visible(t, true)).map((t) => {
                  const pts = t.pts.map((q) => (q[0] * D.W).toFixed(2) + ',' + (q[1] * D.H).toFixed(2)).join(' ');
                  const g = t.grosor || 2, esSel = selTr && selTr.id === t.id;
                  const col = t.color || (t.tipo === 'ranura' ? TRAZOS.ranura.color : TRAZOS.canal.color);
                  return (
                    <g key={t.id} data-tr={t.id} className={'tr' + (esSel ? ' sel' : '')}>
                      {esSel && <polyline points={pts} fill="none" stroke="#F98419" strokeOpacity=".55" strokeWidth={g * u * (t.tipo === 'ranura' ? 1 : 2.2) + px(6)} strokeLinecap="round" strokeLinejoin="round" />}
                      {t.tipo === 'ranura' ? (
                        <>
                          <polyline points={pts} fill="none" stroke="#fff" strokeOpacity=".9" strokeWidth={g * u + u * 1.6} strokeLinecap="round" strokeLinejoin="round" />
                          <polyline points={pts} fill="none" stroke={col} strokeWidth={g * u} strokeDasharray={`${g * u * 2.4} ${g * u * 1.4}`} strokeLinejoin="round" />
                        </>
                      ) : <polyline points={pts} fill="none" stroke={col} strokeOpacity=".38" strokeWidth={g * u * 2.2} strokeLinecap="round" strokeLinejoin="round" />}
                      <polyline className="hit" points={pts} fill="none" stroke="transparent" strokeWidth={Math.max(g * u * 2.2, px(22))} strokeLinecap="round" strokeLinejoin="round" />
                    </g>
                  );
                })}
                {doc.equipos.filter((e) => e.pag === pag && visible(e, false) && EQ[e.tipo] && EQ[e.tipo].cono).map((e) => (
                  <path key={'c' + e.id} className="cono" d={rutaCono(EQ[e.tipo].cono, 24 * 3.2)} transform={`translate(${e.x * D.W} ${e.y * D.H}) rotate(${e.rot || 0}) scale(${tam / 24})`}
                    fill={colorDe(e.tipo)} fillOpacity=".14" stroke={colorDe(e.tipo)} strokeOpacity=".45" strokeWidth={0.8 * 24 / tam} />
                ))}
                {doc.equipos.filter((e) => e.pag === pag && visible(e, false)).map((e) => {
                  const def = EQ[e.tipo]; if (!def) return null;
                  const esSel = selEq && selEq.id === e.id, col = colorDe(e.tipo), tt = tam * 0.4, lab = etiquetaDe(e, false), lw = lab.length * tt * 0.64 + tt * 0.7;
                  return (
                    <g key={e.id} data-eq={e.id} className={'eq' + (esSel ? ' sel' : '')} transform={`translate(${e.x * D.W} ${e.y * D.H})`}>
                      {esSel && <circle r={tam * 0.62} fill="none" stroke="#F98419" strokeWidth={px(2.5)} strokeDasharray={`${px(5)} ${px(3)}`} />}
                      <g transform={`rotate(${e.rot || 0}) scale(${tam / 24})`}>
                        <circle r="10.5" fill={col} stroke="#fff" strokeWidth="1.3" />
                        <path d={def.g} fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </g>
                      <g transform={`translate(0 ${tam * 0.62 + tt * 0.7})`}>
                        <rect x={-lw / 2} y={-tt * 0.68} width={lw} height={tt * 1.35} rx={tt * 0.2} fill="#fff" fillOpacity=".92" stroke={col} strokeWidth={tt * 0.09} />
                        <text y={tt * 0.36} textAnchor="middle" fontSize={tt} fontWeight="700" fill="#16191c" fontFamily="Helvetica, Arial, sans-serif">{lab}</text>
                      </g>
                      {e.nota && <circle cx={tam * 0.42} cy={-tam * 0.42} r={tam * 0.14} fill="#F98419" stroke="#fff" strokeWidth={tam * 0.04} />}
                    </g>
                  );
                })}
                {doc.trazos.filter((t) => t.pag === pag && visible(t, true)).map((t) => {
                  const [mx, my] = mitadPolilinea(t.pts.map((q) => [q[0] * D.W, q[1] * D.H]));
                  const tt = tam * 0.36, lab = etiquetaDe(t, true) + (t.nota ? ' · ' + t.nota : ''), lw = Math.min(lab.length, 60) * tt * 0.62 + tt * 0.7;
                  const col = t.color || (t.tipo === 'ranura' ? TRAZOS.ranura.color : TRAZOS.canal.color);
                  return (
                    <g key={'l' + t.id} className="lab" transform={`translate(${mx} ${my})`} data-tr={t.id}>
                      <rect x={-lw / 2} y={-tt * 0.68} width={lw} height={tt * 1.35} rx={tt * 0.2} fill="#fff" fillOpacity=".92" stroke={col} strokeWidth={tt * 0.09} />
                      <text y={tt * 0.36} textAnchor="middle" fontSize={tt} fontWeight="700" fill="#16191c" fontFamily="Helvetica, Arial, sans-serif">{lab.length > 60 ? lab.slice(0, 59) + '…' : lab}</text>
                    </g>
                  );
                })}
                {verMarcas && (doc.marcas || []).filter((m) => m.pag === pag).map((m) => dibujaMarca(m, selMc && selMc.id === m.id))}
                {borrMc && dibujaMarca({ ...borrMc, id: '_b', color: borrMc.tipo === 'resaltado' ? COLOR_RESALTADO : borrMc.color, grosor: 2.5 }, false, true)}
                {verPines && (doc.pines || []).filter((p) => p.pag === pag).map((p) => {
                  const esSel = selPin && selPin.id === p.id, k = Math.max(tam * 1.15, px(34)) / 24;   /* nunca menor a ~34 px en pantalla (dedo) */
                  return (
                    <g key={p.id} data-pin={p.id} className={'pin' + (esSel ? ' sel' : '')} transform={`translate(${p.x * D.W} ${p.y * D.H}) scale(${k})`}>
                      {esSel && <circle cy={PIN_CABEZA} r="12.5" fill="none" stroke="#F98419" strokeWidth={px(2.5) / k} strokeDasharray={`${px(5) / k} ${px(3) / k}`} />}
                      <path d={RUTA_PIN} fill={COLOR_PIN} stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
                      <text y={PIN_CABEZA + 3.2} textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff" fontFamily="Helvetica, Arial, sans-serif">{p.num}</text>
                      {(p.fotos || []).length > 0 && <g transform="translate(7.5 -22)"><circle r="4.6" fill="#2563eb" stroke="#fff" strokeWidth="1" /><text y="2.1" textAnchor="middle" fontSize="5.6" fontWeight="800" fill="#fff" fontFamily="Helvetica, Arial, sans-serif">{p.fotos.length}</text></g>}
                      {p.nota && !(p.fotos || []).length && <circle cx="7" cy="-21" r="3" fill="#fff" stroke={COLOR_PIN} strokeWidth="1.2" />}
                    </g>
                  );
                })}
                {selEq && selEq.pag === pag && puede && modo !== 'trazar' && (() => {
                  const a = (selEq.rot || 0) * Math.PI / 180, r = tam * 0.62 + px(26);
                  const cx = selEq.x * D.W, cy = selEq.y * D.H, hx = cx + Math.cos(a) * r, hy = cy + Math.sin(a) * r;
                  return (
                    <g className="asa">
                      <line x1={cx} y1={cy} x2={hx} y2={hy} stroke="#F98419" strokeWidth={px(2)} />
                      <circle data-asa="1" cx={hx} cy={hy} r={px(11)} fill="#fff" stroke="#F98419" strokeWidth={px(2.5)} />
                      <circle cx={hx} cy={hy} r={px(3.5)} fill="#F98419" pointerEvents="none" />
                    </g>
                  );
                })()}
                {selTr && selTr.pag === pag && puede && modo !== 'trazar' && selTr.pts.map((q, i) => (
                  <circle key={i} data-vert={i} className="vert" cx={q[0] * D.W} cy={q[1] * D.H} r={px(9)} fill="#fff" stroke="#F98419" strokeWidth={px(2.5)} />
                ))}
                {borrador && borrador.length > 0 && (
                  <g className="borrador">
                    <polyline points={borrador.map((q) => q[0] * D.W + ',' + q[1] * D.H).join(' ')} fill="none"
                      stroke={trazo.tipo === 'ranura' ? TRAZOS.ranura.color : trazo.color} strokeOpacity={trazo.tipo === 'ranura' ? 1 : 0.45}
                      strokeWidth={trazo.tipo === 'ranura' ? trazo.grosor * u : trazo.grosor * u * 2.2}
                      strokeDasharray={trazo.tipo === 'ranura' ? `${trazo.grosor * u * 2.4} ${trazo.grosor * u * 1.4}` : undefined} strokeLinecap="round" strokeLinejoin="round" />
                    {trazo.forma === 'puntos' && borrador.map((q, i) => <circle key={i} cx={q[0] * D.W} cy={q[1] * D.H} r={px(5)} fill="#F98419" stroke="#fff" strokeWidth={px(1.5)} />)}
                  </g>
                )}
              </svg>
            )}
          </div>

          {carga.estado !== 'listo' && (
            <div className="svCarga">{carga.estado === 'cargando' ? <><div className="svGiro" />{carga.texto}</> : <><b>No se pudo abrir el plano</b>{carga.texto}<button type="button" className="svBtn txt" onClick={() => cerrar(true)}>Cerrar</button></>}</div>
          )}
          {carga.estado === 'listo' && <div className="svPista">{pista}</div>}
          {borrador && trazo.forma === 'puntos' && (
            <div className="svFlota">
              <span>{borrador.length} punto{borrador.length === 1 ? '' : 's'}</span>
              <button type="button" className="svBtn txt pri" disabled={borrador.length < 2} onClick={terminaPuntos}><Ico d={I.hecho} />Terminar trazo</button>
              <button type="button" className="svBtn txt" onClick={() => setBorrador(null)}>Cancelar</button>
            </div>
          )}
          {numPag > 1 && !(borrador && trazo.forma === 'puntos') && (
            <div className="svPaginas">
              <button type="button" className="svBtn" disabled={pag <= 1} onClick={() => setPag((p) => p - 1)} aria-label="Página anterior"><Ico d={<path d="M15 6l-6 6 6 6" />} /></button>
              <span>Pág. {pag} de {numPag}</span>
              <button type="button" className="svBtn" disabled={pag >= numPag} onClick={() => setPag((p) => p + 1)} aria-label="Página siguiente"><Ico d={I.flecha} /></button>
            </div>
          )}
        </div>

        {panel && (
          <aside className="svPanel">
            <div className="svTabs" role="tablist">
              {(ANOTA ? [['recorrido', 'Recorrido'], ['paleta', 'Sembrado'], ['capas', 'Capas'], ['resumen', 'Resumen']] : [['paleta', 'Paleta'], ['capas', 'Capas'], ['resumen', 'Resumen']]).map(([k, t]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                  {t}{k === 'resumen' && doc.equipos.length ? <i>{doc.equipos.length}</i> : null}{k === 'recorrido' && (doc.pines || []).length ? <i>{doc.pines.length}</i> : null}
                </button>
              ))}
            </div>
            <div className="svPanelCuerpo">
              {(selEq || selTr) && Propiedades()}
              {selPin && PropPin()}
              {selMc && PropMarca()}
              {tab === 'recorrido' && ANOTA && Recorrido()}
              {tab === 'paleta' && Paleta()}
              {tab === 'capas' && Capas()}
              {tab === 'resumen' && Resumen()}
            </div>
          </aside>
        )}
      </div>

      {salir && (
        <div className="svVelo">
          <div className="svVentana" role="alertdialog" aria-modal="true">
            <p><b>El sembrado tiene cambios que no se pudieron guardar.</b><br />Si sales ahora se pierden.</p>
            <div className="pie">
              <button type="button" className="svBtn txt" onClick={() => setSalir(false)}>Seguir aquí</button>
              <button type="button" className="svBtn txt peligro" onClick={() => { setSalir(false); sucio.current = false; onCerrar && onCerrar(versionRef.current); }}>Salir sin guardar</button>
            </div>
          </div>
        </div>
      )}
      {fotoVer && (
        <div className="svVelo svFotoVer" onClick={() => setFotoVer(null)} role="dialog" aria-modal="true" aria-label="Foto">
          <img src={fotoVer} alt="Foto de obra" />
          <button type="button" className="svBtn" onClick={() => setFotoVer(null)} aria-label="Cerrar foto"><Ico d={I.cerrar} /></button>
        </div>
      )}
      {toast && <div className={'svToast' + (toast.mal ? ' mal' : '')} onClick={() => setToast(null)} role="status">{toast.contenido}</div>}
    </div>
  );

  /* ═══════ piezas del panel ═══════ */
  function Propiedades() {
    const esT = !!selTr, it = selEq || selTr;
    const def = esT ? TRAZOS[it.tipo === 'ranura' ? 'ranura' : 'canal'] : EQ[it.tipo];
    const col = esT ? (it.color || def.color) : colorDe(it.tipo);
    const pon = (o) => (esT ? cambiaTrazo(it.id, o, false) : cambiaEquipo(it.id, o, false));
    return (
      <div className="svProp" style={{ '--c': col }}>
        <div className="cab">
          {esT ? <span className={'muestra ' + (it.tipo === 'ranura' ? 'ranura' : 'canal')} style={{ '--c': col }} /> : <Icono tipo={it.tipo} tam={30} />}
          <div className="crece"><b>{etiquetaDe(it, esT)}</b><span>{def.nombre}{it.pag !== pag ? ' · pág. ' + it.pag : ''}</span></div>
          <button type="button" className="svBtn" onClick={() => setSel(null)} aria-label="Cerrar propiedades"><Ico d={I.cerrar} /></button>
        </div>
        {!esT && (
          <div className="fila">
            <label htmlFor="svRot">Rotación</label>
            <button type="button" className="svBtn" disabled={!puede} onClick={() => { let a = (it.rot || 0) - 15; if (a <= -180) a += 360; cambiaEquipo(it.id, { rot: a }); }} aria-label="Girar a la izquierda"><Ico d={I.rotI} /></button>
            <input id="svRot" type="range" min="-180" max="180" step="5" value={it.rot || 0} disabled={!puede}
              onPointerDown={empiezaEdicion} onKeyDown={empiezaEdicion} onPointerUp={terminaEdicion} onBlur={terminaEdicion} onChange={(e) => pon({ rot: Number(e.target.value) })} />
            <button type="button" className="svBtn" disabled={!puede} onClick={() => { let a = (it.rot || 0) + 15; if (a > 180) a -= 360; cambiaEquipo(it.id, { rot: a }); }} aria-label="Girar a la derecha"><Ico d={I.rotD} /></button>
            <span className="val">{it.rot || 0}°</span>
          </div>
        )}
        {esT && (
          <>
            <div className="fila">
              <label>Tipo</label>
              <div className="seg">
                {['canal', 'ranura'].map((k) => (
                  <button key={k} type="button" disabled={!puede} className={(it.tipo === 'ranura' ? 'ranura' : 'canal') === k ? 'on' : ''}
                    onClick={() => cambiaTrazo(it.id, { tipo: k, color: k === 'ranura' ? TRAZOS.ranura.color : (it.tipo === 'ranura' ? TRAZOS.canal.color : it.color), num: siguienteNum(docRef.current, TRAZOS[k].pre, true) })}>
                    {k === 'canal' ? 'Canalización' : 'Ranura'}
                  </button>
                ))}
              </div>
            </div>
            {it.tipo !== 'ranura' && (
              <div className="fila"><label>Color</label>
                <div className="colores">{COLORES_CANAL.map((c) => <button key={c} type="button" disabled={!puede} className={c === it.color ? 'on' : ''} style={{ background: c }} onClick={() => cambiaTrazo(it.id, { color: c })} aria-label={'Color ' + c} />)}</div>
              </div>
            )}
            <div className="fila"><label htmlFor="svGr">Grosor</label>
              <input id="svGr" type="range" min="1" max="10" step="0.5" value={it.grosor || 2} disabled={!puede}
                onPointerDown={empiezaEdicion} onKeyDown={empiezaEdicion} onPointerUp={terminaEdicion} onBlur={terminaEdicion} onChange={(e) => pon({ grosor: Number(e.target.value) })} />
              <span className="val">{it.grosor || 2}</span>
            </div>
          </>
        )}
        <div className="fila col">
          <label htmlFor="svNota">Nota técnica</label>
          <textarea id="svNota" rows={2} maxLength={500} value={it.nota || ''} disabled={!puede}
            placeholder={esT ? (it.tipo === 'ranura' ? 'Ej. ranura 3 m en muro de block' : 'Ej. tubo conduit 3/4" por plafón') : 'Ej. altura 4 m, cubrir acceso principal'}
            onFocus={empiezaEdicion} onBlur={terminaEdicion} onChange={(e) => pon({ nota: e.target.value.toUpperCase() })} />
        </div>
        {puede && (
          <div className="acc">
            <span className="tip">{esT ? 'Arrastra el trazo para moverlo o sus puntos para ajustarlo.' : 'Arrástralo para moverlo; gira con el asa naranja.'}</span>
            <button type="button" className="svBtn txt peligro" onClick={eliminarSel}><Ico d={I.borra} />Eliminar</button>
          </div>
        )}
      </div>
    );
  }

  /* ═══════ anotaciones de recorrido (proyectos-planos-v1) ═══════ */
  function dibujaMarca(m, esSel, borr) {
    const W = D.W, H = D.H, P = (m.pts || []).map((q) => [q[0] * W, q[1] * H]);
    if (!P.length) return null;
    const g = (m.grosor || 2.5) * u * 1.25, col = m.color || '#dc2626', hit = Math.max(g * 3, px(22));
    const comun = { 'data-mc': borr ? undefined : m.id, className: 'mc' + (esSel ? ' sel' : '') + (borr ? ' borrador' : ''), key: m.id };
    if (m.tipo === 'texto') {
      const tt = tam * 0.55, t = m.texto || '', lw = Math.max(2, Math.min(t.length, 80)) * tt * 0.62 + tt * 0.8;
      return (
        <g {...comun} transform={`translate(${P[0][0]} ${P[0][1]})`}>
          <rect x={-tt * 0.4} y={-tt * 1.05} width={lw} height={tt * 1.45} rx={tt * 0.2} fill="#fff" fillOpacity=".9" stroke={esSel ? '#F98419' : col} strokeWidth={esSel ? px(2.5) : tt * 0.08} strokeDasharray={esSel ? `${px(5)} ${px(3)}` : undefined} />
          <text x="0" y="0" fontSize={tt} fontWeight="800" fill={col} fontFamily="Helvetica, Arial, sans-serif">{t.length > 80 ? t.slice(0, 79) + '…' : t}</text>
        </g>
      );
    }
    if (P.length < 2) return null;
    const [a, b] = P;
    const resalta = esSel ? <polyline points={P.map((q) => q.join(',')).join(' ')} fill="none" stroke="#F98419" strokeOpacity=".5" strokeWidth={g + px(6)} strokeLinecap="round" /> : null;
    if (m.tipo === 'circulo') {
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2;
      return (
        <g {...comun}>
          {esSel && <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="#F98419" strokeOpacity=".5" strokeWidth={g + px(6)} />}
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke={col} strokeWidth={g} />
          <ellipse className="hit" cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="transparent" strokeWidth={hit} />
        </g>
      );
    }
    if (m.tipo === 'flecha') {
      const largo = Math.max(g * 4.5, Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.35, tam * 0.9));
      const pf = puntaFlecha(a, b, largo);
      return (
        <g {...comun}>
          {resalta}
          <line x1={a[0]} y1={a[1]} x2={(pf[1][0] + pf[2][0]) / 2} y2={(pf[1][1] + pf[2][1]) / 2} stroke={col} strokeWidth={g} strokeLinecap="round" />
          <polygon points={pf.map((q) => q.join(',')).join(' ')} fill={col} stroke={col} strokeWidth={g * 0.4} strokeLinejoin="round" />
          <line className="hit" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="transparent" strokeWidth={hit} strokeLinecap="round" />
        </g>
      );
    }
    const res = m.tipo === 'resaltado';
    return (
      <g {...comun}>
        {resalta}
        <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={res ? (m.color || COLOR_RESALTADO) : col} strokeOpacity={res ? 0.42 : 1} strokeWidth={res ? g * 4.5 : g * 1.2} strokeLinecap={res ? 'butt' : 'round'} />
        <line className="hit" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="transparent" strokeWidth={Math.max(hit, res ? g * 4.5 : 0)} strokeLinecap="round" />
      </g>
    );
  }

  async function subeFotos(idPin, files) {
    const F = fuenteRef.current; if (!F.subirFoto || !files || !files.length) return;
    const lista = [...files].slice(0, 12);
    setSubiendo((n) => n + lista.length);
    for (const f of lista) {
      try {
        const blob = await reduceFoto(f);
        const r = await F.subirFoto(blob);
        if (!vivo.current) return;
        cambiaPin(idPin, (p) => ({ fotos: [...(p.fotos || []), r.foto] }));
      } catch (e) { if (vivo.current) avisa('No se subió una foto: ' + msg(e), true); }
      finally { if (vivo.current) setSubiendo((n) => Math.max(0, n - 1)); }
    }
    if (vivo.current) guardar();
  }

  function PropPin() {
    const it = selPin;
    return (
      <div className="svProp svPropPin" style={{ '--c': COLOR_PIN }}>
        <div className="cab">
          <span className="svPinIco">{it.num}</span>
          <div className="crece"><b>{etiquetaPin(it)} · Pin de recorrido</b><span>{it.por ? it.por + (it.fecha ? ' · ' + it.fecha : '') : 'Sin guardar aún'}{it.pag !== pag ? ' · pág. ' + it.pag : ''}</span></div>
          <button type="button" className="svBtn" onClick={() => setSel(null)} aria-label="Cerrar propiedades"><Ico d={I.cerrar} /></button>
        </div>
        <div className="fila col">
          <label htmlFor="svPinNota">Nota</label>
          <textarea id="svPinNota" rows={3} maxLength={2000} value={it.nota || ''} disabled={!puede} placeholder="Ej. el cliente pide mover el contacto 50 cm a la izquierda"
            onFocus={empiezaEdicion} onBlur={terminaEdicion} onChange={(e) => cambiaPin(it.id, { nota: e.target.value.toUpperCase() }, false)} />
        </div>
        <div className="fila col">
          <label>Fotos de obra {it.fotos && it.fotos.length ? '(' + it.fotos.length + ')' : ''}</label>
          <div className="svFotos">
            {(it.fotos || []).map((f) => (
              <div key={f} className="svFoto">
                <button type="button" className="ver" onClick={() => setFotoVer(fuenteRef.current.urlFoto(f))} aria-label="Ver foto"><img src={fuenteRef.current.urlFoto(f)} alt="" loading="lazy" /></button>
                {puede && <button type="button" className="quita" onClick={() => cambiaPin(it.id, (p) => ({ fotos: (p.fotos || []).filter((x) => x !== f) }))} aria-label="Quitar foto del pin"><Ico d={I.cerrar} /></button>}
              </div>
            ))}
            {puede && fuenteRef.current.subirFoto && (
              <label className="svFotoMas" title="Tomar foto o elegir de la galería">
                <input type="file" accept="image/*" multiple onChange={(e) => { const fs = e.target.files; subeFotos(it.id, fs); e.target.value = ''; }} />
                <Ico d={I.camara} /><span>{subiendo ? 'Subiendo ' + subiendo + '…' : 'Agregar'}</span>
              </label>
            )}
            {!puede && !(it.fotos || []).length && <span className="tip">Sin fotos.</span>}
          </div>
        </div>
        {puede && (
          <div className="acc">
            <span className="tip">Ya seleccionado, arrástralo para moverlo.</span>
            <button type="button" className="svBtn txt peligro" onClick={eliminarSel}><Ico d={I.borra} />Eliminar</button>
          </div>
        )}
      </div>
    );
  }

  function PropMarca() {
    const it = selMc, def = MARCA[it.tipo] || MARCAS[0];
    return (
      <div className="svProp" style={{ '--c': it.color || '#dc2626' }}>
        <div className="cab">
          <span className="svMcMuestra" style={{ '--c': it.color }} data-t={it.tipo} />
          <div className="crece"><b>{def.nombre}</b><span>{it.por ? it.por + (it.fecha ? ' · ' + it.fecha : '') : 'Sin guardar aún'}{it.pag !== pag ? ' · pág. ' + it.pag : ''}</span></div>
          <button type="button" className="svBtn" onClick={() => setSel(null)} aria-label="Cerrar propiedades"><Ico d={I.cerrar} /></button>
        </div>
        {it.tipo === 'texto' && (
          <div className="fila col">
            <label htmlFor="svMcTxt">Texto</label>
            <textarea id="svMcTxt" rows={2} maxLength={300} value={it.texto || ''} disabled={!puede}
              onFocus={empiezaEdicion} onBlur={terminaEdicion} onChange={(e) => cambiaMarca(it.id, { texto: e.target.value.toUpperCase() }, false)} />
          </div>
        )}
        {it.tipo !== 'resaltado' && (
          <div className="fila"><label>Color</label>
            <div className="colores">{COLORES_MARCA.map((c) => <button key={c} type="button" disabled={!puede} className={c === it.color ? 'on' : ''} style={{ background: c }} onClick={() => cambiaMarca(it.id, { color: c })} aria-label={'Color ' + c} />)}</div>
          </div>
        )}
        {puede && (
          <div className="acc">
            <span className="tip">Ya seleccionada, arrástrala para moverla.</span>
            <button type="button" className="svBtn txt peligro" onClick={eliminarSel}><Ico d={I.borra} />Borrar</button>
          </div>
        )}
      </div>
    );
  }

  function Recorrido() {
    const pines = [...(doc.pines || [])].sort((a, b) => a.pag - b.pag || a.num - b.num);
    return (
      <div className="svRecorrido">
        {!puede && <div className="svAviso">Solo consulta: puedes ver pines, fotos y marcas y exportar el plano.</div>}
        <div className="svHerr">
          <button type="button" disabled={!puede} className={'eqBtn' + (modo === 'pin' ? ' on' : '')} onClick={() => setModo('pin')}>
            <span className="svPinIco ch">P</span><span className="nom">Pin con nota y fotos</span>{pines.length ? <i>{pines.length}</i> : null}
          </button>
          <div className="svHerrMarcas">
            {MARCAS.map((m) => (
              <button key={m.clave} type="button" disabled={!puede} className={'svHerrBtn' + (modo === 'marca' && herr.tipo === m.clave ? ' on' : '')}
                onClick={() => { setHerr((h) => ({ ...h, tipo: m.clave })); setModo('marca'); setSel(null); }} title={m.ayuda}>
                <span className="svMcMuestra" style={{ '--c': m.clave === 'resaltado' ? COLOR_RESALTADO : herr.color }} data-t={m.clave} /><span>{m.nombre}</span>
              </button>
            ))}
          </div>
          {modo === 'marca' && herr.tipo !== 'resaltado' && (
            <div className="fila"><label>Color</label>
              <div className="colores">{COLORES_MARCA.map((c) => <button key={c} type="button" className={c === herr.color ? 'on' : ''} style={{ background: c }} onClick={() => setHerr((h) => ({ ...h, color: c }))} aria-label={'Color ' + c} />)}</div>
            </div>
          )}
          {puede && <p className="tip">Deshacer: botón ↶ arriba (Ctrl+Z). Para borrar, toca la marca o el pin y luego Borrar.</p>}
        </div>
        <div className="rCab">Pines del recorrido<i>{pines.length}</i></div>
        {!pines.length && <p className="tip">Aún no hay pines. Elige «Pin» y toca el plano donde el cliente pide algo.</p>}
        {pines.map((p) => (
          <button key={p.id} type="button" className={'svPinFila' + (selPin && selPin.id === p.id ? ' on' : '')} onClick={() => irA(p, false, 'p')}>
            <span className="svPinIco">{p.num}</span>
            <span className="txt"><b>{p.nota || 'Sin nota'}</b><em>{[p.por, p.fecha, numPag > 1 ? 'pág. ' + p.pag : ''].filter(Boolean).join(' · ')}</em></span>
            {(p.fotos || []).length > 0 && <span className="nf"><Ico d={I.camara} />{p.fotos.length}</span>}
          </button>
        ))}
      </div>
    );
  }

  function Paleta() {
    const abre = (k) => setAbiertas((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
    return (
      <div className="svPaleta">
        {!puede && <div className="svAviso">Solo consulta: puedes ver el sembrado y exportarlo, pero no cambiarlo.</div>}
        {DISCIPLINAS.map((d) => (
          <section key={d.clave} className="disc" style={{ '--c': d.color }}>
            <button type="button" className="discCab" onClick={() => abre(d.clave)} aria-expanded={abiertas.has(d.clave)}>
              <span className="punto" />{d.nombre}{cuentaDisc[d.clave] ? <i>{cuentaDisc[d.clave]}</i> : null}<span className={'chev' + (abiertas.has(d.clave) ? ' ab' : '')}><Ico d={I.flecha} /></span>
            </button>
            {abiertas.has(d.clave) && (
              <div className="eqs">
                {EQUIPOS.filter((e) => e.disc === d.clave).map((e) => (
                  <button key={e.clave} type="button" disabled={!puede} className={'eqBtn' + (modo === 'sembrar' && tipoSel === e.clave ? ' on' : '')}
                    onClick={() => { setTipoSel(e.clave); setModo('sembrar'); setSel(null); }} title={e.nombre + ' (' + e.pre + ')'}>
                    <Icono tipo={e.clave} tam={26} /><span className="nom">{e.nombre}</span>{cuenta[e.clave] ? <i>{cuenta[e.clave]}</i> : null}
                  </button>
                ))}
              </div>
            )}
          </section>
        ))}
        <section className="disc" style={{ '--c': '#78350f' }}>
          <button type="button" className="discCab" onClick={() => abre('trazos')} aria-expanded={abiertas.has('trazos')}>
            <span className="punto" />Trazos{doc.trazos.length ? <i>{doc.trazos.length}</i> : null}<span className={'chev' + (abiertas.has('trazos') ? ' ab' : '')}><Ico d={I.flecha} /></span>
          </button>
          {abiertas.has('trazos') && (
            <div className="trz">
              {['canal', 'ranura'].map((k) => (
                <button key={k} type="button" disabled={!puede} className={'eqBtn' + (modo === 'trazar' && trazo.tipo === k ? ' on' : '')}
                  onClick={() => { setTrazo((t) => ({ ...t, tipo: k })); setModo('trazar'); }}>
                  <span className={'muestra ' + k} style={{ '--c': k === 'canal' ? trazo.color : TRAZOS.ranura.color }} /><span className="nom">{TRAZOS[k].nombre}</span>{cuentaTr[k] ? <i>{cuentaTr[k]}</i> : null}
                </button>
              ))}
              {modo === 'trazar' && (
                <div className="svOpc">
                  <div className="fila"><label>Forma</label>
                    <div className="seg">
                      <button type="button" className={trazo.forma === 'continuo' ? 'on' : ''} onClick={() => { setTrazo((t) => ({ ...t, forma: 'continuo' })); setBorrador(null); }}>Continuo</button>
                      <button type="button" className={trazo.forma === 'puntos' ? 'on' : ''} onClick={() => { setTrazo((t) => ({ ...t, forma: 'puntos' })); setBorrador(null); }}>Por puntos</button>
                    </div>
                  </div>
                  {trazo.tipo === 'canal' && (
                    <div className="fila"><label>Color</label>
                      <div className="colores">{COLORES_CANAL.map((c) => <button key={c} type="button" className={c === trazo.color ? 'on' : ''} style={{ background: c }} onClick={() => setTrazo((t) => ({ ...t, color: c }))} aria-label={'Color ' + c} />)}</div>
                    </div>
                  )}
                  <div className="fila"><label htmlFor="svGrN">Grosor</label>
                    <input id="svGrN" type="range" min="1" max="10" step="0.5" value={trazo.grosor} onChange={(e) => setTrazo((t) => ({ ...t, grosor: Number(e.target.value) }))} />
                    <span className="val">{trazo.grosor}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    );
  }

  function Capas() {
    const todas = [...(ANOTA ? [{ clave: 'pines', nombre: 'Pines de recorrido', color: COLOR_PIN }, { clave: 'marcas', nombre: 'Marcas rápidas', color: '#dc2626' }] : []),
      ...DISCIPLINAS, { clave: 'trazos', nombre: 'Trazos (canalización y ranuras)', color: '#78350f' }];
    const n = (k) => (k === 'trazos' ? doc.trazos.length : k === 'pines' ? (doc.pines || []).length : k === 'marcas' ? (doc.marcas || []).length : cuentaDisc[k] || 0);
    return (
      <div className="svCapas">
        <div className="acc2">
          <button type="button" className="svBtn txt" onClick={() => setCapas(CAPAS_TODAS())}>Mostrar todo</button>
          <button type="button" className="svBtn txt" onClick={() => { setCapas(Object.fromEntries(todas.map((d) => [d.clave, false]))); setSel(null); }}>Ocultar todo</button>
        </div>
        {todas.map((d) => {
          const on = capas[d.clave] !== false;
          return (
            <button key={d.clave} type="button" className={'svCapaBtn' + (on ? ' on' : '')} style={{ '--c': d.color }} aria-pressed={on}
              onClick={() => { setCapas((c) => ({ ...c, [d.clave]: !on })); if (on) setSel(null); }}>
              <span className="punto" /><span className="nom">{d.nombre}</span><i>{n(d.clave)}</i><Ico d={on ? I.ojo : I.ojoNo} />
            </button>
          );
        })}
        <div className="fila tam">
          <label htmlFor="svTam">Tamaño de símbolos</label>
          <input id="svTam" type="range" min="0.4" max="3" step="0.1" value={doc.tamIcono || 1} disabled={!puede}
            onPointerDown={empiezaEdicion} onKeyDown={empiezaEdicion} onPointerUp={terminaEdicion} onBlur={terminaEdicion}
            onChange={(e) => cambia((d) => ({ ...d, tamIcono: Number(e.target.value) }), false)} />
          <span className="val">{Math.round((doc.tamIcono || 1) * 100)}%</span>
        </div>
        <p className="tip">Las capas ocultas tampoco salen en el PDF exportado.</p>
      </div>
    );
  }

  function Resumen() {
    return (
      <div className="svResumen">
        <div className="totales">
          <div><b>{doc.equipos.length}</b><span>equipos</span></div>
          <div><b>{cuentaTr.canal}</b><span>canalizaciones</span></div>
          <div><b>{cuentaTr.ranura}</b><span>ranuras</span></div>
        </div>
        {!doc.equipos.length && !doc.trazos.length && <p className="tip">Aún no hay nada sembrado. Elige un equipo en la Paleta y toca el plano.</p>}
        {DISCIPLINAS.filter((d) => cuentaDisc[d.clave]).map((d) => (
          <section key={d.clave} className="rDisc" style={{ '--c': d.color }}>
            <div className="rCab"><span className="punto" />{d.nombre}<i>{cuentaDisc[d.clave]}</i></div>
            {EQUIPOS.filter((e) => e.disc === d.clave && cuenta[e.clave]).map((e) => (
              <div key={e.clave} className="rFila"><Icono tipo={e.clave} tam={20} /><span className="nom">{e.nombre}</span><span className="pre">{e.pre}</span><b>{cuenta[e.clave]}</b></div>
            ))}
          </section>
        ))}
        {!!doc.trazos.length && (
          <section className="rDisc" style={{ '--c': '#78350f' }}>
            <div className="rCab"><span className="punto" />Trazos<i>{doc.trazos.length}</i></div>
            {['canal', 'ranura'].filter((k) => cuentaTr[k]).map((k) => (
              <div key={k} className="rFila"><span className={'muestra ' + k} style={{ '--c': TRAZOS[k].color }} /><span className="nom">{TRAZOS[k].nombre}</span><span className="pre">{TRAZOS[k].pre}</span><b>{cuentaTr[k]}</b></div>
            ))}
          </section>
        )}
        {!!notas.length && (
          <section className="rNotas">
            <div className="rCab">Notas técnicas y de obra civil</div>
            {notas.map(({ it, esT }) => (
              <button key={it.id} type="button" className="rNota" onClick={() => irA(it, esT)}>
                <b style={{ color: esT ? (it.color || TRAZOS[it.tipo === 'ranura' ? 'ranura' : 'canal'].color) : colorDe(it.tipo) }}>{etiquetaDe(it, esT)}</b>
                <span>{it.nota}</span>{numPag > 1 && <em>pág. {it.pag}</em>}
              </button>
            ))}
          </section>
        )}
        {puede && (doc.equipos.length > 1 || doc.trazos.length > 1) && (
          <button type="button" className="svBtn txt" onClick={() => { cambia((d) => renumerar(d)); avisa('Numeración corrida otra vez por tipo (de arriba a abajo).'); }}>Renumerar consecutivos</button>
        )}
      </div>
    );
  }
}
