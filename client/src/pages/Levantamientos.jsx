/* ═══════════ Levantamientos (React) — levantamientos-v1 ═══════════
   Módulo nuevo: prospectos y visitas de obra, con su carpeta en el NAS.
   - levantamientos-pantalla-v2: mismo acomodo que Cotizaciones. Lista = tarjeta a ancho completo (buscador sin acentos,
     pastillas de estatus con conteo, responsable/vendedor y tabla); el expediente y el alta ocupan toda la pantalla con
     «← Volver». ?id=LEV-001 abre el expediente. En el renglón: Descartar / Reactivar con confirmación en la tabla
     (el servidor no borra levantamientos).
   - Ficha: datos generales, estatus y responsable en un clic, notas técnicas, requerimientos, bitácora y el gestor de la
     subcarpeta Levantamiento del NAS: subir (arrastrar o botón, varios a la vez), galería con vista ampliada, visor de PDF
     dentro de la app y descarga directa de DWG/DXF y lo demás.
   - "Generar cotización" abre /app/cotizaciones?lev=LEV-001 (el cotizador lo llena y lo liga al guardar); si ya tiene,
     liga directa a /app/cotizaciones?id=COT-XXXX.
   - Sin alert/confirm/prompt: avisos en recuadro y preguntas en ventana dentro de la pantalla.
   - levantamientos-sembrado-v1: los PDF se abren en el visor interactivo «Sembrado en plano» (../sembrado/Sembrado.jsx,
     se carga aparte solo al abrirlo): PDF.js con zoom/paneo, sembrado de equipos, trazos, resumen y PDF sembrado al NAS.
     En la lista de archivos, cada PDF trae «Sembrar» y la marca de cuántos equipos/trazos tiene.
   Servidor: modules/levantamientos.js (api lev*, POST /subir/levantamiento/:id, GET /descargar/levantamiento/:id/:archivo). */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, urlConToken } from '../api';
import './Levantamientos.css';
import { BotonMenu } from '../shell';
import { Th, useOrden } from '../orden';   /* orden-columnas-v1 */
import { ajustaHistorial, puedeSalir, useCapa, useSinGuardar } from '../navegacion';   /* ux-navegacion-v1 */

const Sembrado = lazy(() => import('../sembrado/Sembrado'));   /* levantamientos-sembrado-v1: PDF.js solo se baja al abrir un plano */

const sa = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const msg = (e) => (e && e.message ? e.message : String(e || 'Error'));
/* Lo que se escribe entra en MAYÚSCULAS, como en el resto del sistema (el correo y el buscador no). */
function up(e) {
  const t = e.target, v = t.value, u = v.toUpperCase();
  if (u !== v) { const s = t.selectionStart, en = t.selectionEnd; t.value = u; try { t.setSelectionRange(s, en); } catch { /* sin selección */ } }
  return u;
}
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function dia(f) {
  const p = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f || ''));
  return p ? (+p[3]) + ' ' + MES[(+p[2]) - 1] + ' ' + p[1].slice(2) : String(f || '');
}
function diaHora(f) { const s = String(f || ''); return dia(s) + (s.length > 10 ? ' · ' + s.slice(11, 16) : ''); }
function tam(b) {
  if (!(b >= 0)) return '';
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(b < 10240 ? 1 : 0) + ' KB';
  return (b / 1048576).toFixed(1) + ' MB';
}
const fechaMs = (ms) => { try { const d = new Date(ms); return dia(d.toLocaleDateString('en-CA')) + ' · ' + d.toTimeString().slice(0, 5); } catch { return ''; } };
const PILL = { 'Nuevo': 'nuevo', 'En levantamiento': 'campo', 'En ingeniería': 'inge', 'Cotizado': 'ok', 'Descartado': 'gris' };
const Estatus = ({ e }) => <span className={'pill ' + (PILL[e] || 'gris')}>{e || 'Nuevo'}</span>;
const ICONO_BIT = { alta: '✚', nota: '✎', estatus: '⇄', asignado: '👤', archivo: '📎', nas: '🗂', cotizacion: '🧾', proyecto: '🏗', datos: '✎' };
const PEST_ARCH = [['todo', 'Todo'], ['imagen', 'Fotos'], ['pdf', 'PDF'], ['plano', 'Planos'], ['otro', 'Otros']];
/* Íconos de línea (los mismos trazos que Cotizaciones) */
const I = {
  atras: <path d="M15 18l-6-6 6-6" />,
  mas: <path d="M12 5v14M5 12h14" />,
  borra: <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />,
  resta: <path d="M3 12a9 9 0 1 0 2.6-6.4M3 4v5h5" />,
  guardar: <><path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><path d="M7 3v5h8V3M7 21v-7h10v7" /></>,
  lapiz: <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />,
  doc: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M9 13h6M9 17h4" /></>,
  copia: <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></>,
  refrescar: <path d="M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5" />,
  bajar: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  subir: <path d="M12 16V5M7 10l5-5 5 5M5 20h14" />,
  ojo: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  cerrar: <path d="M6 6l12 12M18 6L6 18" />,
  pin: <><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></>,
};
const Svg = ({ n }) => <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">{I[n]}</svg>;
const esOtro = (a) => !['imagen', 'pdf', 'plano'].includes(a.tipo);
const FORM_VACIO = { idCliente: '', cliente: '', obra: '', direccion: '', ciudad: '', contacto: '', telefono: '', correo: '', asignadoA: '', fechaVisita: '', horaVisita: '', requerimientos: '', notas: '' };

/* orden-columnas-v1: la fecha es la que se ve en el renglón (visita, o alta si no hay visita) */
const COL_LISTA = {
  folio: (l) => l.id, cliente: (l) => l.cliente, obra: (l) => l.obra, resp: (l) => l.asignadoNombre, estatus: (l) => l.estatus, cot: (l) => l.cotizacionId,
  fecha: [(l) => (l.fechaVisita ? l.fechaVisita + (l.horaVisita ? ' ' + l.horaVisita : '') : l.fechaAlta), 'fecha'],
};

export default function Levantamientos() {
  const TOKEN = getToken();
  const navigate = useNavigate();
  const [D, setD] = useState(null);               /* levListar */
  const [errCarga, setErrCarga] = useState('');
  const [capa, setCapa] = useState('Cargando levantamientos…');
  const [toast, setToast] = useState(null);
  const [q, setQ] = useState('');
  const [fEst, setFEst] = useState('');
  const [fPer, setFPer] = useState('');
  const [sel, setSel] = useState(null);           /* id seleccionado */
  const [F, setF] = useState(null);               /* levDetalle */
  const [fichaCargando, setFichaCargando] = useState(false);
  const [form, setForm] = useState(null);         /* { modo:'alta'|'editar', d, err, guardando } */
  const [pregunta, setPregunta] = useState(null); /* { texto, si, peligro, accion } */
  const [visor, setVisor] = useState(null);       /* { lista, i } */
  const [plano, setPlano] = useState(null);       /* { a, modo } PDF abierto en Sembrado en plano */
  const [pestArch, setPestArch] = useState('todo');
  const [subidas, setSubidas] = useState([]);
  const [encima, setEncima] = useState(false);
  const [borrar, setBorrar] = useState('');       /* nombre del archivo a confirmar */
  const [nota, setNota] = useState('');
  const [nasElegir, setNasElegir] = useState(null); /* opciones de carpeta del cliente */
  const [fila, setFila] = useState(null);         /* { id, accion:'descartar'|'reactivar', enviando, err } en la lista */
  const selRef = useRef(null); selRef.current = sel;
  const inputArch = useRef(null);
  const tToast = useRef(null);

  const avisa = useCallback((contenido, mal) => {
    clearTimeout(tToast.current);
    setToast({ contenido, mal: !!mal });
    tToast.current = setTimeout(() => setToast(null), mal ? 7000 : 4000);
  }, []);
  useEffect(() => () => clearTimeout(tToast.current), []);

  const cargarLista = useCallback(async () => {
    const r = await api('levListar', TOKEN);
    setD(r);
    return r;
  }, [TOKEN]);

  const arriba = () => { try { window.scrollTo(0, 0); } catch { /* sin ventana */ } };
  const abrir = useCallback(async (id, opc = {}) => {
    setSel(id); setBorrar(''); setNota(''); setNasElegir(null);
    if (!opc.mismo) { setF(null); setPestArch('todo'); setForm(null); setFila(null); setSubidas([]); arriba(); }
    setFichaCargando(true);
    try {
      const r = await api('levDetalle', TOKEN, id);
      if (selRef.current === id) setF(r);
      return r;
    } catch (e) { avisa(msg(e), true); return null; }
    finally { setFichaCargando(false); }
  }, [TOKEN, avisa]);

  /* arranque */
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        await cargarLista();
        if (!vivo) return;
        setCapa('');
        const qid = new URLSearchParams(window.location.search).get('id');
        if (qid) abrir(qid.toUpperCase()); else ajustaHistorial();
      } catch (e) { if (vivo) { setCapa(''); setErrCarga(msg(e)); } }
    })();
    return () => { vivo = false; };
  }, [cargarLista, abrir]);

  /* ── lista filtrada ── */
  const LEVS = useMemo(() => (D ? D.levantamientos : []), [D]);
  const porPersona = useCallback((l) => {
    if (!fPer) return true;
    if (fPer === '__mios') return l.asignadoA === D.yo.id || l.creadoPor === D.yo.id;
    if (fPer === '__sin') return !l.asignadoA;
    return l.asignadoA === fPer || l.creadoPor === fPer;
  }, [fPer, D]);
  const porTexto = useCallback((l) => {
    const t = sa(q).trim();
    if (!t) return true;
    const h = sa([l.id, l.obra, l.cliente, l.contacto, l.direccion, l.ciudad, l.asignadoNombre, l.creadoPorNombre, l.cotizacionId].join(' '));
    return t.split(/\s+/).every((p) => h.includes(p));
  }, [q]);
  const base = useMemo(() => LEVS.filter((l) => porPersona(l) && porTexto(l)), [LEVS, porPersona, porTexto]);
  const conteo = useMemo(() => { const c = {}; base.forEach((l) => { c[l.estatus] = (c[l.estatus] || 0) + 1; }); return c; }, [base]);
  const ord = useOrden();
  const lista = useMemo(() => ord.aplica(base.filter((l) => !fEst || l.estatus === fEst), COL_LISTA), [base, fEst, ord]);

  const personasFiltro = useMemo(() => {
    if (!D) return [];
    const ids = new Set(); LEVS.forEach((l) => { if (l.asignadoA) ids.add(l.asignadoA); if (l.creadoPor) ids.add(l.creadoPor); });
    return D.personal.filter((p) => ids.has(p.id));
  }, [D, LEVS]);

  /* ── refrescar el renglón de la lista con lo que regresó la ficha ── */
  const alDetalle = useCallback((r) => {
    if (!r || !r.lev) return;
    setF((x) => (x && x.lev.id === r.lev.id ? { ...x, ...r } : (selRef.current === r.lev.id ? r : x)));
    setD((d) => {
      if (!d) return d;
      const ya = d.levantamientos.some((l) => l.id === r.lev.id);
      return { ...d, levantamientos: ya ? d.levantamientos.map((l) => (l.id === r.lev.id ? r.lev : l)) : [r.lev, ...d.levantamientos] };
    });
  }, []);

  /* ── alta y edición ── */
  function nuevo() {
    setSel(null); setF(null); setFila(null); arriba();
    ponForm('alta', { ...FORM_VACIO });
  }
  function volverLista() {
    setSel(null); setF(null); setForm(null); setNasElegir(null); setBorrar(''); setSubidas([]); setNota(''); setVisor(null); setPlano(null); arriba();
  }
  function ponForm(modo2, d) { setForm({ modo: modo2, d, ini: JSON.stringify(d), err: '', guardando: false }); }

  /* ── ux-navegacion-v1: ficha, formulario y ventanas en el historial (el plano se registra solo, en Sembrado) ── */
  const esAlta = !!form && form.modo === 'alta', edita = !!form && form.modo === 'editar';
  useCapa('lev', esAlta ? 'nuevo' : sel, { nivel: 1, url: !esAlta && sel ? '?id=' + encodeURIComponent(sel) : '', cerrar: volverLista,
    reabrir: (v) => (v === 'nuevo' ? nuevo() : abrir(v)) });
  useCapa('leved', edita, { nivel: 3, cerrar: () => setForm(null) });
  useCapa('levver', !!visor, { nivel: 3, cerrar: () => setVisor(null) });
  useCapa('levpreg', !!pregunta, { nivel: 5, cerrar: () => setPregunta(null) });
  useSinGuardar(!!form && JSON.stringify(form.d) !== form.ini, { capa: esAlta ? 'lev' : 'leved', nota: 'Los datos del levantamiento que capturaste no se han guardado.' });
  useSinGuardar(!form && !!sel && !!nota.trim(), { capa: 'lev', nota: 'Escribiste una nota que todavía no se agrega.' });
  const vuelveLista = async () => { if (await puedeSalir()) volverLista(); };
  const cancelaEditar = async () => { if (await puedeSalir('leved')) setForm(null); };
  function editar() {
    const l = F.lev;
    ponForm('editar', { idCliente: l.idCliente, cliente: l.cliente, obra: l.obra, direccion: l.direccion, ciudad: l.ciudad,
      contacto: l.contacto, telefono: l.telefono, correo: l.correo, asignadoA: l.asignadoA, fechaVisita: l.fechaVisita, horaVisita: l.horaVisita,
      requerimientos: l.requerimientos, notas: l.notas });
  }
  async function guardarForm() {
    const f = form; if (!f || f.guardando) return;
    if (!f.d.cliente.trim()) { setForm({ ...f, err: 'Escribe el cliente o el nombre del prospecto.' }); return; }
    if (!f.d.obra.trim()) { setForm({ ...f, err: 'Escribe el nombre del proyecto u obra.' }); return; }
    setForm({ ...f, guardando: true, err: '' });
    try {
      if (f.modo === 'alta') {
        const r = await api('levCrear', TOKEN, f.d);
        setForm(null);
        setSel(r.lev.id); setF(r); alDetalle(r); setPestArch('todo');
        const n = r.nasAlta || {};
        if (n.estado === 'creada') avisa(<><b>{r.lev.id}</b> dado de alta. Carpeta en el NAS: {r.lev.rutaNas}/Levantamiento</>);
        else if (n.estado === 'elegir') { setNasElegir(prepElegir(n)); avisa(<><b>{r.lev.id}</b> dado de alta. Falta elegir la carpeta del cliente en el NAS.</>); }
        else if (n.estado === 'sinNas') avisa(<><b>{r.lev.id}</b> dado de alta. El NAS no está disponible: crea la carpeta después desde la ficha.</>, true);
        else if (n.estado === 'error') avisa(<><b>{r.lev.id}</b> dado de alta, pero no se pudo crear la carpeta: {n.error}</>, true);
        else avisa(<><b>{r.lev.id}</b> dado de alta.</>);
      } else {
        const r = await api('levActualizar', TOKEN, F.lev.id, f.d);
        setForm(null); alDetalle(r); avisa('Cambios guardados.');
      }
    } catch (e) { setForm((x) => (x ? { ...x, guardando: false, err: msg(e) } : x)); }
  }

  /* ── estatus, responsable, bitácora ── */
  async function cambiaEstatus(e) {
    if (!F || e === F.lev.estatus) return;
    const hacer = async () => {
      try { alDetalle(await api('levCambiarEstatus', TOKEN, F.lev.id, e)); avisa('Estatus: ' + e); } catch (x) { avisa(msg(x), true); }
    };
    if (e === 'Descartado') setPregunta({ texto: `¿Marcar ${F.lev.id} como Descartado? Sus archivos se quedan en el NAS y se puede reactivar después.`, si: 'Descartar', peligro: true, accion: hacer });
    else hacer();
  }
  async function asigna(id) {
    try { alDetalle(await api('levAsignar', TOKEN, F.lev.id, id)); avisa(id ? 'Responsable asignado.' : 'Responsable quitado.'); } catch (x) { avisa(msg(x), true); }
  }
  async function anota() {
    const t = nota.trim(); if (!t) return;
    try { alDetalle(await api('levNota', TOKEN, F.lev.id, t)); setNota(''); } catch (x) { avisa(msg(x), true); }
  }

  /* ── carpeta del NAS ── */
  function prepElegir(n) {
    const op = (n.opciones || [])[0];
    return { ...n, sel: n.conocida ? n.conocida : (op ? op.nombre : '__nuevo'), nuevoNom: n.nombreNuevo || '', otra: '', creando: false, err: '' };
  }
  async function abrirElegir() {
    try {
      const n = await api('levNasOpciones', TOKEN, F.lev.id);
      if (n.estado === 'sinNas') { avisa('El NAS no está disponible en este momento.', true); return; }
      setNasElegir(prepElegir(n));
    } catch (x) { avisa(msg(x), true); }
  }
  async function crearCarpeta() {
    const E = nasElegir; if (!E || E.creando) return;
    const cli = E.sel === '__nuevo' ? E.nuevoNom.trim() : E.sel === '__otra' ? E.otra : E.sel;
    if (!cli) { setNasElegir({ ...E, err: 'Elige o escribe la carpeta del cliente.' }); return; }
    setNasElegir({ ...E, creando: true, err: '' });
    try {
      const r = await api('levCrearCarpeta', TOKEN, F.lev.id, cli);
      setNasElegir(null); alDetalle(r);
      avisa(<>Carpeta lista en el NAS: {r.lev.rutaNas}/Levantamiento</>);
    } catch (x) { setNasElegir((e2) => (e2 ? { ...e2, creando: false, err: msg(x) } : e2)); }
  }
  function copiaRuta(t) {
    try { navigator.clipboard.writeText(t).then(() => avisa('Ruta copiada. Pégala en el Explorador de Windows.'), () => avisa(t)); } catch { avisa(t); }
  }

  /* ── archivos ── */
  const archivos = useMemo(() => (F ? F.archivos || [] : []), [F]);
  const cuentaArch = useMemo(() => ({ todo: archivos.length, imagen: archivos.filter((a) => a.tipo === 'imagen').length,
    pdf: archivos.filter((a) => a.tipo === 'pdf').length, plano: archivos.filter((a) => a.tipo === 'plano').length, otro: archivos.filter(esOtro).length }), [archivos]);
  const fotos = useMemo(() => archivos.filter((a) => a.tipo === 'imagen'), [archivos]);
  const visibles = useMemo(() => archivos.filter((a) => pestArch === 'todo' || (pestArch === 'otro' ? esOtro(a) : a.tipo === pestArch)), [archivos, pestArch]);
  const urlVer = (a) => urlConToken(a.url + '?modo=ver');
  const urlBajar = (a) => urlConToken(a.url);

  function subeUno(id, file, idx) {
    return new Promise((res) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/subir/levantamiento/' + encodeURIComponent(id));
      xhr.setRequestHeader('X-Od-Token', TOKEN);
      xhr.setRequestHeader('X-Nombre', encodeURIComponent(file.name));
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) setSubidas((s) => s.map((x, i) => (i === idx ? { ...x, pct: Math.round(ev.loaded * 100 / ev.total) } : x))); };
      xhr.onload = () => {
        let j = {}; try { j = JSON.parse(xhr.responseText || '{}'); } catch { /* respuesta rara */ }
        if (xhr.status === 200 && j.ok) { setSubidas((s) => s.map((x, i) => (i === idx ? { ...x, pct: 100, ok: true, final: j.nombre } : x))); res(j); }
        else { const e = j.__error || ('Error ' + xhr.status); setSubidas((s) => s.map((x, i) => (i === idx ? { ...x, err: e } : x))); res(null); }
      };
      xhr.onerror = () => { setSubidas((s) => s.map((x, i) => (i === idx ? { ...x, err: 'Sin conexión con el servidor.' } : x))); res(null); };
      xhr.send(file);
    });
  }
  async function subir(files) {
    const lista2 = Array.from(files || []).filter((f) => f && f.size >= 0);
    if (!lista2.length || !F) return;
    const id = F.lev.id;
    setSubidas(lista2.map((f) => ({ nombre: f.name, tam: f.size, pct: 0 })));
    let ok = 0, ultimo = null;
    for (let i = 0; i < lista2.length; i++) {
      const r = await subeUno(id, lista2[i], i);
      if (r) { ok++; ultimo = r; }
    }
    if (ultimo && selRef.current === id) setF((x) => (x && x.lev.id === id ? { ...x, archivos: ultimo.archivos } : x));
    if (selRef.current === id) { try { const r = await api('levDetalle', TOKEN, id); alDetalle(r); } catch { /* ya está la lista */ } }
    const malos = lista2.length - ok;
    avisa(malos ? `${ok} de ${lista2.length} archivo(s) subidos. Revisa los que marcan error.` : `${ok} archivo(s) subidos al NAS.`, !!malos);
    if (!malos) setTimeout(() => setSubidas((s) => (s.every((x) => x.ok) ? [] : s)), 2500);
  }
  async function borraArchivo(nombre) {
    try {
      const r = await api('levEliminarArchivo', TOKEN, F.lev.id, nombre);
      setF((x) => (x ? { ...x, archivos: r.archivos } : x)); setBorrar('');
      api('levDetalle', TOKEN, F.lev.id).then(alDetalle).catch(() => {});
      avisa('Archivo borrado del NAS: ' + nombre);
    } catch (x) { avisa(msg(x), true); }
  }
  function abrirArchivo(a) {
    if (a.tipo === 'imagen' && a.enLinea) { setVisor({ lista: fotos.filter((x) => x.enLinea), i: Math.max(0, fotos.filter((x) => x.enLinea).findIndex((x) => x.nombre === a.nombre)) }); return; }
    if (a.tipo === 'pdf') { setPlano({ a, modo: 'mover' }); return; }
    window.location.href = urlBajar(a);
  }
  /* teclado del visor */
  useEffect(() => {
    if (!visor) return undefined;
    const t = (e) => {
      if (e.key === 'Escape') setVisor(null);
      else if (!visor.pdf && e.key === 'ArrowRight') setVisor((v) => (v ? { ...v, i: (v.i + 1) % v.lista.length } : v));
      else if (!visor.pdf && e.key === 'ArrowLeft') setVisor((v) => (v ? { ...v, i: (v.i - 1 + v.lista.length) % v.lista.length } : v));
    };
    document.addEventListener('keydown', t);
    return () => document.removeEventListener('keydown', t);
  }, [visor]);

  /* ── cotización ── */
  function generarCotizacion() {
    if (!F) return;
    if (F.lev.cotizacionId) navigate('/cotizaciones?id=' + encodeURIComponent(F.lev.cotizacionId));
    else navigate('/cotizaciones?lev=' + encodeURIComponent(F.lev.id));
  }

  /* ── lista: descartar / reactivar desde el renglón (confirmación dentro de la tabla) ── */
  async function filaConfirma() {
    const f = fila; if (!f || f.enviando) return;
    setFila({ ...f, enviando: true, err: '' });
    const nuevoEst = f.accion === 'descartar' ? 'Descartado' : 'Nuevo';
    try {
      const r = await api('levCambiarEstatus', TOKEN, f.id, nuevoEst);
      alDetalle(r); setFila(null);
      avisa(<><b>{f.id}</b> {f.accion === 'descartar' ? 'descartado. Sus archivos se quedan en el NAS.' : 'reactivado como Nuevo.'}</>);
    } catch (x) { setFila((y) => (y ? { ...y, enviando: false, err: msg(x) } : y)); }
  }

  /* ═══════════ pantalla ═══════════ */
  const puedeEditar = !!(D && D.nivel >= 2);
  const modo = form && form.modo === 'alta' ? 'alta' : sel ? 'ficha' : 'lista';
  const Fl = F && F.lev && F.lev.id === sel ? F : null;
  const P = (Fl && Fl.puede) || {};
  const nLev = LEVS.length;
  let titulo = 'Levantamientos', bajada = D ? nLev + (nLev === 1 ? ' levantamiento' : ' levantamientos') : 'Prospectos y visitas de obra';
  if (modo === 'alta') { titulo = 'Nuevo levantamiento'; bajada = 'Al darlo de alta se crea su carpeta en el NAS'; }
  else if (modo === 'ficha') { titulo = 'Levantamiento ' + sel; bajada = Fl ? [Fl.lev.obra, Fl.lev.cliente].filter(Boolean).join(' · ') : 'Abriendo…'; }

  return (
    <div className="lev">
      <header className="cabecera">
        <BotonMenu />
        {modo !== 'lista' && (
          <button className="cpVolver" type="button" title="Ver todos los levantamientos" onClick={vuelveLista}><Svg n="atras" /><span className="rotulo">Volver</span></button>
        )}
        <div style={{ minWidth: 0 }}>
          <div className="titulo">{titulo}</div>
          <div className="bajada">{bajada}</div>
        </div>
        <div className="acciones">
          {modo === 'lista' && puedeEditar && (
            <button type="button" className="btn pri" onClick={nuevo} title="Nuevo levantamiento" aria-label="Nuevo levantamiento"><Svg n="mas" /><span className="rotulo">Nuevo levantamiento</span></button>
          )}
          {modo === 'alta' && (
            <button type="button" className="btn pri" onClick={guardarForm} disabled={form.guardando}><Svg n="guardar" /><span className="rotulo">{form.guardando ? 'Guardando…' : 'Dar de alta'}</span></button>
          )}
          {modo === 'ficha' && Fl && !form && (
            <>
              {P.editar && <button type="button" className="btn sec" onClick={editar} title="Editar datos"><Svg n="lapiz" /><span className="rotulo">Editar datos</span></button>}
            </>
          )}
          {modo === 'ficha' && form && (
            <button type="button" className="btn pri" onClick={guardarForm} disabled={form.guardando}><Svg n="guardar" /><span className="rotulo">{form.guardando ? 'Guardando…' : 'Guardar'}</span></button>
          )}
        </div>
      </header>

      <main className="lienzo">
        {errCarga && <div className="tarjeta"><div className="vacio"><span className="ic">🔒</span><b>No se pudo abrir Levantamientos</b>{errCarga}</div></div>}
        {D && modo === 'lista' && PanelLista()}
        {D && modo === 'alta' && <FormLev form={form} setForm={setForm} D={D} guardar={guardarForm} cancelar={vuelveLista} />}
        {D && modo === 'ficha' && (
          form ? <FormLev form={form} setForm={setForm} D={D} guardar={guardarForm} cancelar={cancelaEditar} />
            : Fl ? Ficha()
              : <div className="tarjeta"><div className="vacio" style={{ padding: '60px 20px' }}>{fichaCargando ? <><div className="giro" style={{ margin: '0 auto 10px' }} />Abriendo {sel}…</> : <><b>No se pudo abrir {sel}</b>Regresa a la lista con «Volver».</>}</div></div>
        )}
      </main>

      {pregunta && (
        <div className="levVelo arriba" onClick={(e) => { if (e.target === e.currentTarget) setPregunta(null); }}>
          <div className="ventana chica" role="dialog" aria-modal="true">
            <div className="vCuerpo" style={{ fontSize: 13.5, fontWeight: 600 }}>{pregunta.texto}</div>
            <div className="vPie">
              <button type="button" className="btn sec" onClick={() => setPregunta(null)}>Cancelar</button>
              <button type="button" className={'btn ' + (pregunta.peligro ? 'peligro' : 'pri')} autoFocus onClick={() => { const a = pregunta.accion; setPregunta(null); a(); }}>{pregunta.si || 'Aceptar'}</button>
            </div>
          </div>
        </div>
      )}
      {visor && Visor()}
      {plano && Fl && (
        <Suspense fallback={<div className="capa"><div className="caja"><div className="giro" /><p>Abriendo el plano…</p></div></div>}>
          <Sembrado lev={Fl.lev} archivo={plano.a} urlPdf={urlVer(plano.a)} urlDescarga={urlBajar(plano.a)} puedeEditar={!!P.subir} modoInicial={plano.modo}
            onArchivos={(lista) => { if (Array.isArray(lista)) setF((x) => (x && x.lev.id === Fl.lev.id ? { ...x, archivos: lista } : x)); }}
            onCerrar={() => { const id = Fl.lev.id; setPlano(null); api('levDetalle', TOKEN, id).then((r) => { if (selRef.current === id) alDetalle(r); }).catch(() => {}); }} />
        </Suspense>
      )}
      {toast && <div className={'levToast' + (toast.mal ? ' mal' : '')} onClick={() => setToast(null)} role="status">{toast.contenido}</div>}
      {capa && <div className="capa"><div className="caja"><div className="giro" /><p>{capa}</p></div></div>}
    </div>
  );

  /* ═══════════ piezas (funciones internas: ven el estado del componente) ═══════════ */
  function PanelLista() {
    return (
      <section className="cpLista">
        <div className="cpCaja">
          <div className="cpFiltros">
            <input className="lq" type="text" autoComplete="off" placeholder="Buscar por folio, cliente, obra o contacto…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
            <div className="chipsL" role="group" aria-label="Estatus">
              <button type="button" className={!fEst ? 'on' : ''} onClick={() => setFEst('')}>Todos<i>{base.length}</i></button>
              {D.estatus.map((e) => (
                <button type="button" key={e} className={fEst === e ? 'on' : ''} onClick={() => setFEst(fEst === e ? '' : e)}>{e}<i>{conteo[e] || 0}</i></button>
              ))}
              <span className="sepL" />
              <select className="selPer" value={fPer} onChange={(e) => setFPer(e.target.value)} aria-label="Responsable o vendedor" title="Responsable o vendedor">
                <option value="">Todos los responsables</option>
                <option value="__mios">Míos</option>
                <option value="__sin">Sin responsable</option>
                {personasFiltro.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </div>
          </div>
          <div className="lcuerpo">
            {!lista.length ? (
              <div className="vacio">
                {LEVS.length ? 'Nada coincide con la búsqueda o los filtros.' : (puedeEditar ? 'Todavía no hay levantamientos. Da de alta el primero con «Nuevo levantamiento».' : 'Todavía no hay levantamientos. Cuando te asignen uno aparecerá aquí.')}
              </div>
            ) : (
              <table className="cpTabla">
                <thead><tr><Th o={ord} k="folio">Folio</Th><Th o={ord} k="cliente" className="cpOcC">Cliente</Th><Th o={ord} k="obra">Obra / proyecto</Th><Th o={ord} k="resp" className="cpOcM">Responsable</Th><Th o={ord} k="fecha" className="cpOcM">Fecha</Th><Th o={ord} k="estatus">Estatus</Th><Th o={ord} k="cot" className="cpOcM">Cotización</Th><th></th></tr></thead>
                <tbody>
                  {lista.map((l) => {
                    const filas = [
                      <tr key={l.id} className="f" onClick={() => abrir(l.id)}>
                        <td><b>{l.id}</b></td>
                        <td className="cpCli cpOcC">{l.cliente}{l.esProspecto && <> <span className="pill pros">Prospecto</span></>}</td>
                        <td className="cpObra" title={l.obra}>{l.obra}<div className="soloCel">{l.cliente}{l.esProspecto && <> <span className="pill pros">Prospecto</span></>}</div></td>
                        <td className="cpOcM">{l.asignadoNombre || <span className="tenue">Sin asignar</span>}</td>
                        <td className="cpFecha cpOcM">{l.fechaVisita
                          ? <>{dia(l.fechaVisita)}{l.horaVisita ? ' · ' + l.horaVisita : ''}<div className="tenue chico">visita</div></>
                          : <>{dia(l.fechaAlta)}<div className="tenue chico">alta</div></>}</td>
                        <td><Estatus e={l.estatus} /></td>
                        <td className="cpOcM">{l.cotizacionId
                          ? (D.puedeCotizar
                            ? <button type="button" className="cpCot" title={'Abrir ' + l.cotizacionId} onClick={(e) => { e.stopPropagation(); navigate('/cotizaciones?id=' + encodeURIComponent(l.cotizacionId)); }}><Svg n="doc" />{l.cotizacionId}</button>
                            : <span className="cpCot quieto"><Svg n="doc" />{l.cotizacionId}</span>)
                          : <span className="tenue">—</span>}</td>
                        <td className="cpAcc">
                          {puedeEditar && (l.estatus === 'Descartado'
                            ? <button className="cpIc" type="button" title="Reactivar" aria-label={'Reactivar ' + l.id} onClick={(e) => { e.stopPropagation(); setFila({ id: l.id, accion: 'reactivar' }); }}><Svg n="resta" /></button>
                            : <button className="cpIc rojo" type="button" title="Descartar" aria-label={'Descartar ' + l.id} onClick={(e) => { e.stopPropagation(); setFila({ id: l.id, accion: 'descartar' }); }}><Svg n="borra" /></button>)}
                        </td>
                      </tr>,
                    ];
                    if (fila && fila.id === l.id) {
                      const des = fila.accion === 'descartar';
                      filas.push(
                        <tr key={l.id + '-conf'} className="cpElim"><td colSpan={8}>
                          <div className="cpElimC">
                            <span className="crece"><b>{des ? `¿Descartar ${l.id}?` : `¿Reactivar ${l.id}?`}</b> {des ? 'Pasa a Descartado: deja de contar como pendiente, sus archivos se quedan en el NAS y se puede reactivar después.' : 'Regresa a estatus Nuevo.'}
                              {fila.err && <span className="err"> {fila.err}</span>}</span>
                            <button className={'btn mini ' + (des ? 'peligro' : 'pri')} type="button" disabled={fila.enviando} onClick={filaConfirma}>{des ? 'Sí, descartar' : 'Sí, reactivar'}</button>
                            <button className="btn sec mini" type="button" disabled={fila.enviando} onClick={() => setFila(null)}>No</button>
                          </div>
                        </td></tr>,
                      );
                    }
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

  function Ficha() {
    const l = Fl.lev;
    const nas = Fl.nas || {};
    const pasos = D.estatus;
    return (
      <div className="levExp">
        <section className="tarjeta expGen">
          <div className="expCab">
            <div className="crece">
              <div className="meta"><span className="folio">{l.id}</span><Estatus e={l.estatus} />{l.esProspecto && <span className="pill pros">Prospecto</span>}</div>
              <div className="nom">{l.obra}</div>
              <div className="meta">{l.cliente}{l.idCliente ? ' · ' + l.idCliente : ''}</div>
            </div>
          </div>
          {(Fl.cotizacion || Fl.proyecto) && (
            <div className="ligaCot">
              {Fl.cotizacion && <span>🧾 Cotización <b>{Fl.cotizacion.id}</b> <span className={'pill ' + (Fl.cotizacion.estatus === 'Autorizada' ? 'ok' : 'info')}>{Fl.cotizacion.estatus}</span></span>}
              {Fl.proyecto && <span>🏗️ Proyecto <b>{Fl.proyecto.id}</b> · {Fl.proyecto.estatus}</span>}
              <span className="crece" />
              {Fl.cotizacion && D.puedeCotizar && <button type="button" className="btn sec mini" onClick={() => navigate('/cotizaciones?id=' + encodeURIComponent(Fl.cotizacion.id))}>Ver cotización</button>}
              {Fl.proyecto && <button type="button" className="btn sec mini" onClick={() => navigate('/proyectos?id=' + encodeURIComponent(Fl.proyecto.id))}>Ver proyecto</button>}
            </div>
          )}
          <div className="rapido">
            <div className="campo">
              <span className="etq">Estatus</span>
              <div className="pasos" role="group" aria-label="Estatus">
                {pasos.map((e) => (
                  <button type="button" key={e} className={'paso' + (l.estatus === e ? ' on' : '') + (e === 'Descartado' ? ' descartado' : '')} disabled={!P.editar} onClick={() => cambiaEstatus(e)}>{e}</button>
                ))}
              </div>
            </div>
            <div className="campo">
              <label htmlFor="levAsig">Responsable (ingeniero o técnico)</label>
              {P.editar ? (
                <select id="levAsig" value={l.asignadoA} onChange={(e) => asigna(e.target.value)}>
                  <option value="">Sin asignar</option>
                  {D.personal.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.rol ? ' · ' + p.rol : ''}</option>)}
                </select>
              ) : <div style={{ fontWeight: 600, fontSize: 13.5, padding: '6px 0' }}>{l.asignadoNombre || 'Sin asignar'}</div>}
            </div>
            <div className="campo cotCampo">
              <span className="etq">Cotización</span>
              {l.cotizacionId
                ? (D.puedeCotizar ? <button type="button" className="btn sec" onClick={generarCotizacion}><Svg n="doc" />Abrir {l.cotizacionId}</button> : <div style={{ fontWeight: 700, padding: '6px 0' }}>{l.cotizacionId}</div>)
                : P.cotizar ? <button type="button" className="btn pri" onClick={generarCotizacion}><Svg n="doc" />Generar cotización</button>
                  : <div className="tenue" style={{ padding: '6px 0' }}>Sin cotización</div>}
            </div>
          </div>
          <div className="datos">
            {Dato('Contacto', l.contacto, '', false)}
            {Dato('Teléfono', l.telefono, l.telefono ? 'tel:' + l.telefono.replace(/[^\d+]/g, '') : '', false)}
            {Dato('Correo', l.correo, l.correo ? 'mailto:' + l.correo : '', false)}
            {Dato('Dirección / ubicación', l.direccion, l.direccion ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(l.direccion + (l.ciudad ? ', ' + l.ciudad : '')) : '', true)}
            {Dato('Ciudad', l.ciudad, '', false)}
            {Dato('Visita', l.fechaVisita ? dia(l.fechaVisita) + (l.horaVisita ? ' · ' + l.horaVisita : '') : '', '', false)}
            {Dato('Dado de alta por', l.creadoPorNombre ? l.creadoPorNombre + ' · ' + dia(l.fechaAlta) : '', '', false)}
          </div>
          <div className="textos">
            <div className="campo"><span className="etq">Requerimientos</span><div className={'texto' + (l.requerimientos ? '' : ' nada')}>{l.requerimientos || 'Sin requerimientos capturados.'}</div></div>
            <div className="campo"><span className="etq">Notas técnicas</span><div className={'texto' + (l.notas ? '' : ' nada')}>{l.notas || 'Sin notas técnicas.'}</div></div>
          </div>
        </section>

        <div className="expCols">
          <section className="tarjeta expArch">
            <div className="tarjCab"><h2>🗂️ Archivos del levantamiento</h2><span className="crece" />
              {nas.existe && <button type="button" className="btnIc" title="Volver a leer la carpeta" onClick={() => abrir(l.id, { mismo: true })}><Svg n="refrescar" /></button>}
            </div>
            <div className="sub">Planos, fotos, PDFs y DWG en la subcarpeta <b>{nas.sub || 'Levantamiento'}</b> del NAS.</div>
            {!nas.montado && <div className="aviso mal">⚠️ <div>El NAS no está disponible en este momento. Los archivos se verán cuando vuelva.</div></div>}
            {nas.montado && !l.rutaNas && !nasElegir && (
              <div className="aviso">🗂️ <div style={{ flex: 1 }}>Este levantamiento aún no tiene carpeta en el NAS.{P.editar ? ' Elige la carpeta del cliente para crearla.' : ' Pide a Ventas que la cree.'}
                {P.editar && <div style={{ marginTop: 8 }}><button type="button" className="btn pri mini" onClick={abrirElegir}>Crear carpeta en el NAS</button></div>}</div></div>
            )}
            {nas.montado && l.rutaNas && !nas.existe && <div className="aviso mal">⚠️ <div>No encuentro la carpeta <b>{l.rutaNas}</b> en el NAS (¿la movieron o renombraron?).</div></div>}
            {nasElegir && ElegirCarpeta()}
            {Fl.errorNas && <div className="aviso mal">⚠️ <div>{Fl.errorNas}</div></div>}
            {nas.existe && (
              <>
                <div className="ruta"><span>{nas.rutaWin}\{nas.sub}</span><button type="button" className="btnIc" title="Copiar ruta" onClick={() => copiaRuta(nas.rutaWin + '\\' + nas.sub)}><Svg n="copia" /></button></div>
                {P.subir && (
                  <div className={'zona' + (encima ? ' encima' : '')} role="button" tabIndex={0}
                    onClick={() => inputArch.current && inputArch.current.click()}
                    onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && inputArch.current) { e.preventDefault(); inputArch.current.click(); } }}
                    onDragOver={(e) => { e.preventDefault(); setEncima(true); }} onDragLeave={() => setEncima(false)}
                    onDrop={(e) => { e.preventDefault(); setEncima(false); subir(e.dataTransfer.files); }}>
                    <span className="ic"><Svg n="subir" /></span><b>Arrastra aquí fotos, PDFs, planos DWG/DXF o Excel</b><br />o haz clic para elegirlos (varios a la vez)
                    <input ref={inputArch} type="file" multiple hidden onChange={(e) => { subir(e.target.files); e.target.value = ''; }} />
                  </div>
                )}
                {!!subidas.length && (
                  <div className="subidas">
                    {subidas.map((s, i) => (
                      <div key={i} className={'subida' + (s.err ? ' mal' : '')}>
                        <span className="n" title={s.nombre}>{s.ok ? '✓ ' : s.err ? '✕ ' : ''}{s.final || s.nombre}</span>
                        <span className="ayuda">{s.err || tam(s.tam)}</span>
                        <span className="barra"><i style={{ width: (s.err ? 100 : s.pct) + '%' }} /></span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="pestArch" role="tablist">
                  {PEST_ARCH.map(([k, t]) => <button type="button" role="tab" key={k} className="pestana" aria-selected={pestArch === k} onClick={() => setPestArch(k)}>{t}<span className="n">{cuentaArch[k]}</span></button>)}
                </div>
                {!visibles.length && <div className="vacio">{archivos.length ? 'No hay archivos de este tipo.' : 'La carpeta está vacía.'}</div>}
                {(pestArch === 'imagen' || pestArch === 'todo') && visibles.some((a) => a.tipo === 'imagen') && (
                  <div className="galeria">
                    {visibles.filter((a) => a.tipo === 'imagen').map((a) => (
                      a.enLinea
                        ? <button type="button" key={a.nombre} className="foto" onClick={() => abrirArchivo(a)} title={a.nombre}><img src={urlVer(a)} alt={a.nombre} loading="lazy" /><span className="pie">{a.nombre}</span></button>
                        : <a key={a.nombre} className="foto sinVista" href={urlBajar(a)} title={'Descargar ' + a.nombre}><span className="ext imagen">{a.ext}</span><span className="pie">{a.nombre}</span></a>
                    ))}
                  </div>
                )}
                <ul className="archivos">
                  {(pestArch === 'todo' ? visibles.filter((a) => a.tipo !== 'imagen') : visibles).map((a) => FilaArchivo(a))}
                </ul>
              </>
            )}
          </section>

          <section className="tarjeta expBit">
            <div className="tarjCab"><h2>📝 Bitácora y notas técnicas</h2></div>
            <div className="sub">Lo que se vio en campo, acuerdos y cambios del levantamiento.</div>
            {P.anotar && (
              <div className="anotar">
                <textarea placeholder="Anota lo que se vio en campo, acuerdos con el cliente, pendientes…" value={nota} onChange={(e) => setNota(up(e))}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) anota(); }} />
                <button type="button" className="btn pri" disabled={!nota.trim()} onClick={anota}>Anotar</button>
              </div>
            )}
            <ul className="bitacora">
              {!Fl.bitacora.length && <li className="ayuda">Sin movimientos.</li>}
              {Fl.bitacora.map((b) => (
                <li key={b.id}>
                  <span className={'pt' + (b.tipo === 'nota' ? ' nota' : '')}>{ICONO_BIT[b.tipo] || '•'}</span>
                  <div><div className="tx">{b.texto}</div><div className="qn">{b.quien || '—'} · {diaHora(b.fecha)}</div></div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    );
  }

  function Dato(k, v, href, nueva) {
    return (
      <div className="dato" key={k}><div className="k">{k}</div>
        <div className={'v' + (v ? '' : ' nada')}>{v ? (href ? <a href={href} target={nueva ? '_blank' : undefined} rel={nueva ? 'noreferrer' : undefined}>{v}</a> : v) : '—'}</div>
      </div>
    );
  }

  function FilaArchivo(a) {
    const P = F.puede || {};
    if (borrar === a.nombre) {
      return (
        <li className="confirmaFila" key={a.nombre}><span className="crece">¿Borrar <b>{a.nombre}</b> de la carpeta del NAS? No se puede deshacer.</span>
          <button type="button" className="btn mini peligro" onClick={() => borraArchivo(a.nombre)}>Sí, borrar</button>
          <button type="button" className="btn sec mini" onClick={() => setBorrar('')}>No</button>
        </li>
      );
    }
    const ver = a.tipo === 'pdf' || (a.tipo === 'imagen' && a.enLinea);
    const sem = a.tipo === 'pdf' && F.sembrados ? F.sembrados[a.nombre] : null;
    return (
      <li className="archivo" key={a.nombre}>
        <span className={'ext ' + a.tipo} title={a.tipo === 'plano' ? 'Plano (se descarga para abrirlo en AutoCAD)' : a.tipo}>{a.ext || '?'}</span>
        <div className="info">
          <div className="nom">{ver ? <button type="button" onClick={() => abrirArchivo(a)}>{a.nombre}</button> : a.nombre}</div>
          <div className="det">{tam(a.tamano)}<span className="ocultaMini"> · {fechaMs(a.fechaMs)}</span>{a.tipo === 'plano' ? ' · plano' : ''}
            {sem && (sem.equipos || sem.trazos) ? <span className="semMarca" title={'Sembrado guardado ' + (sem.actualizado || '')}>📍 {sem.equipos} equipo{sem.equipos === 1 ? '' : 's'}{sem.trazos ? ' · ' + sem.trazos + ' trazo' + (sem.trazos === 1 ? '' : 's') : ''}</span> : null}</div>
        </div>
        <div className="ops">
          {a.tipo === 'pdf' && <button type="button" className="btn sec mini semBtn" title="Sembrar equipos y trazos en el plano" onClick={() => setPlano({ a, modo: P.subir ? 'sembrar' : 'mover' })}><Svg n="pin" /><span className="ocultaMini">Sembrar</span></button>}
          {ver && <button type="button" className="btnIc" title={a.tipo === 'pdf' ? 'Ver PDF' : 'Ver foto'} onClick={() => abrirArchivo(a)} aria-label="Ver"><Svg n="ojo" /></button>}
          <a className="btnIc" href={urlBajar(a)} title="Descargar" aria-label="Descargar" download><Svg n="bajar" /></a>
          {P.borrar && <button type="button" className="btnIc rojo" title="Borrar del NAS" aria-label="Borrar" onClick={() => setBorrar(a.nombre)}><Svg n="borra" /></button>}
        </div>
      </li>
    );
  }

  function ElegirCarpeta() {
    const E = nasElegir;
    const pon = (o) => setNasElegir({ ...E, ...o, err: '' });
    return (
      <div>
        <div className="aviso">🗂️ <div><b>¿Cuál es la carpeta de «{E.cliente}» en el NAS?</b><br />Ahí se crea la carpeta de la obra con su consecutivo y adentro <b>Levantamiento</b>. Se recuerda para los siguientes levantamientos y para el proyecto.</div></div>
        <div className="opcs">
          {E.conocida && (
            <label className={'opc' + (E.sel === E.conocida ? ' sel' : '')}><input type="radio" checked={E.sel === E.conocida} onChange={() => pon({ sel: E.conocida })} />
              <span className="crece">{E.conocida}<div className="sub2">Carpeta que ya usa este cliente</div></span></label>
          )}
          {(E.opciones || []).filter((o) => o.nombre !== E.conocida).map((o) => (
            <label key={o.nombre} className={'opc' + (E.sel === o.nombre ? ' sel' : '')}><input type="radio" checked={E.sel === o.nombre} onChange={() => pon({ sel: o.nombre })} />
              <span className="crece">{o.nombre}<div className="sub2">Parecido {o.parecido}% · {o.tieneProyectos ? 'tiene PROYECTOS' : 'sin PROYECTOS'} · siguiente {String((o.ultimo || 0) + 1).padStart(2, '0')}</div></span></label>
          ))}
          <label className={'opc' + (E.sel === '__nuevo' ? ' sel' : '')}><input type="radio" checked={E.sel === '__nuevo'} onChange={() => pon({ sel: '__nuevo' })} />
            <span className="crece">Carpeta nueva para el cliente
              <input type="text" value={E.nuevoNom} onFocus={() => pon({ sel: '__nuevo' })} onChange={(e) => pon({ sel: '__nuevo', nuevoNom: e.target.value })} aria-label="Nombre de la carpeta nueva" /></span></label>
          {!!(E.todas && E.todas.length) && (
            <label className={'opc' + (E.sel === '__otra' ? ' sel' : '')}><input type="radio" checked={E.sel === '__otra'} onChange={() => pon({ sel: '__otra' })} />
              <span className="crece">Otra carpeta que ya existe
                <select value={E.otra} onFocus={() => pon({ sel: '__otra' })} onChange={(e) => pon({ sel: '__otra', otra: e.target.value })} aria-label="Carpeta existente">
                  <option value="">Elige…</option>
                  {E.todas.map((n) => <option key={n} value={n}>{n}</option>)}
                </select></span></label>
          )}
        </div>
        {E.err && <div className="aviso mal">{E.err}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', margin: '0 18px 16px' }}>
          <button type="button" className="btn sec" onClick={() => setNasElegir(null)}>Después</button>
          <button type="button" className="btn pri" disabled={E.creando} onClick={crearCarpeta}>{E.creando ? 'Creando…' : 'Crear carpeta'}</button>
        </div>
      </div>
    );
  }

  function Visor() {
    const a = visor.lista[visor.i]; if (!a) return null;
    const varias = !visor.pdf && visor.lista.length > 1;
    const mueve = (d) => setVisor((v) => ({ ...v, i: (v.i + d + v.lista.length) % v.lista.length }));
    return (
      <div className="visor" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setVisor(null); }}>
        <div className="vBarra">
          <span className="n">{a.nombre}</span>
          {varias && <span className="cuenta">{visor.i + 1} / {visor.lista.length}</span>}
          <a className="btn sec mini" href={urlVer(a)} target="_blank" rel="noreferrer">Abrir aparte</a>
          <a className="btn sec mini" href={urlBajar(a)} download><Svg n="bajar" /><span className="rotulo">Descargar</span></a>
          {F && F.puede && F.puede.borrar && <button type="button" className="btn sec mini" aria-label="Borrar" title="Borrar del NAS" onClick={() => setPregunta({ texto: `¿Borrar ${a.nombre} de la carpeta del NAS? No se puede deshacer.`, si: 'Borrar', peligro: true, accion: () => { setVisor(null); borraArchivo(a.nombre); } })}><Svg n="borra" /></button>}
          <button type="button" className="btn sec mini" onClick={() => setVisor(null)}><Svg n="cerrar" /><span className="rotulo">Cerrar</span></button>
        </div>
        <div className="vCuerpo" onClick={(e) => { if (e.target === e.currentTarget) setVisor(null); }}>
          {visor.pdf ? <iframe title={a.nombre} src={urlVer(a)} /> : <img src={urlVer(a)} alt={a.nombre} />}
          {varias && <button type="button" className="flecha izq" aria-label="Anterior" onClick={() => mueve(-1)}>‹</button>}
          {varias && <button type="button" className="flecha der" aria-label="Siguiente" onClick={() => mueve(1)}>›</button>}
        </div>
      </div>
    );
  }

}

/* Formulario de alta / edición a pantalla completa: componente aparte para que escribir no redibuje la ficha. */
function FormLev({ form, setForm, D, guardar, cancelar }) {
  const [cliQ, setCliQ] = useState(false);
  const [act, setAct] = useState(0);
  const d = form.d;
  const pon = (o) => setForm((f) => ({ ...f, d: { ...f.d, ...o }, err: '' }));
  const coinciden = useMemo(() => {
    const t = sa(d.cliente).trim(); if (!t || d.idCliente) return [];
    return (D.clientes || []).filter((c) => sa(c.nombre).includes(t)).slice(0, 8);
  }, [d.cliente, d.idCliente, D.clientes]);
  function elige(c) {
    pon({ idCliente: c.id, cliente: c.nombre, contacto: d.contacto || c.contacto || '', telefono: d.telefono || c.telefono || '', correo: d.correo || c.correo || '', direccion: d.direccion || c.direccion || '' });
    setCliQ(false);
  }
  const alta = form.modo === 'alta';
  return (
    <section className="tarjeta levForm">
      <h2>{alta ? 'Datos del levantamiento' : 'Editar datos'}</h2>
      <div className="sub">{alta ? 'Cliente del catálogo o prospecto nuevo, la obra y lo que se va a revisar en campo. Al guardar se crea la carpeta de la obra en el NAS.' : 'Los cambios quedan en la bitácora.'}</div>
      <div className="cuerpo">
        {form.err && <div className="err">{form.err}</div>}
        <div className="rejilla">
          <div className="campo c2 predic">
            <label htmlFor="levCli">Cliente o prospecto *</label>
            <input id="levCli" type="text" autoComplete="off" value={d.cliente} placeholder="Busca en el catálogo o escribe el nombre del prospecto" autoFocus={alta}
              onChange={(e) => { pon({ cliente: up(e), idCliente: '' }); setCliQ(true); setAct(0); }}
              onFocus={() => setCliQ(true)} onBlur={() => setTimeout(() => setCliQ(false), 150)}
              onKeyDown={(e) => {
                if (!cliQ || !coinciden.length) return;
                if (e.key === 'ArrowDown') { e.preventDefault(); setAct((a) => Math.min(a + 1, coinciden.length - 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setAct((a) => Math.max(a - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); elige(coinciden[act]); }
              }} />
            {cliQ && !!coinciden.length && (
              <div className="predicRes">
                {coinciden.map((c, i) => <button type="button" key={c.id} className={i === act ? 'act' : ''} onMouseDown={(e) => { e.preventDefault(); elige(c); }}>{c.nombre}<div className="sub2">{c.id}{c.contacto ? ' · ' + c.contacto : ''}</div></button>)}
              </div>
            )}
            <div className="cliElegido">
              {d.idCliente ? <><span className="pill ok">Catálogo</span> {d.idCliente}</> : d.cliente.trim() ? <><span className="pill pros">Prospecto</span> No está en el catálogo: se guarda como prospecto (al cotizar se da de alta como cliente).</> : null}
            </div>
          </div>
          <div className="campo c2"><label htmlFor="levObra">Proyecto / obra *</label>
            <input id="levObra" type="text" value={d.obra} placeholder="Ej. CCTV Y CONTROL DE ACCESO CASA LOMAS" onChange={(e) => pon({ obra: up(e) })} />
            {alta && <span className="ayuda">Así se llamará la carpeta de la obra en el NAS (con su consecutivo).</span>}</div>
          <div className="campo c2"><label htmlFor="levDir">Dirección / ubicación</label>
            <input id="levDir" type="text" value={d.direccion} onChange={(e) => pon({ direccion: up(e) })} /></div>
          <div className="campo"><label htmlFor="levCiu">Ciudad</label><input id="levCiu" type="text" value={d.ciudad} onChange={(e) => pon({ ciudad: up(e) })} /></div>
          <div className="campo"><label htmlFor="levCon">Contacto</label><input id="levCon" type="text" value={d.contacto} onChange={(e) => pon({ contacto: up(e) })} /></div>
          <div className="campo"><label htmlFor="levTel">Teléfono</label><input id="levTel" type="tel" value={d.telefono} onChange={(e) => pon({ telefono: e.target.value })} /></div>
          <div className="campo"><label htmlFor="levCor">Correo</label><input id="levCor" type="email" value={d.correo} onChange={(e) => pon({ correo: e.target.value.trim().toLowerCase() })} /></div>
          {alta && (
            <div className="campo"><label htmlFor="levAsigA">Responsable</label>
              <select id="levAsigA" value={d.asignadoA} onChange={(e) => pon({ asignadoA: e.target.value })}>
                <option value="">Sin asignar</option>
                {D.personal.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.rol ? ' · ' + p.rol : ''}</option>)}
              </select></div>
          )}
          <div className="campo"><label htmlFor="levFec">Fecha de visita</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input id="levFec" type="date" value={d.fechaVisita} onChange={(e) => pon({ fechaVisita: e.target.value })} />
              <input type="time" aria-label="Hora de visita" value={d.horaVisita} onChange={(e) => pon({ horaVisita: e.target.value })} style={{ maxWidth: 120 }} />
            </div></div>
          <div className="campo c2"><label htmlFor="levReq">Requerimientos</label>
            <textarea id="levReq" value={d.requerimientos} placeholder="Qué pide el cliente: sistemas, cantidades, alcances…" onChange={(e) => pon({ requerimientos: up(e) })} /></div>
          <div className="campo c2"><label htmlFor="levNot">Notas técnicas</label>
            <textarea id="levNot" value={d.notas} placeholder="Canalizaciones, alturas, energía, rack, red existente…" onChange={(e) => pon({ notas: up(e) })} /></div>
        </div>
      </div>
      <div className="formPie">
        <button type="button" className="btn sec" onClick={cancelar} disabled={form.guardando}>Cancelar</button>
        <button type="button" className="btn pri" onClick={guardar} disabled={form.guardando}>{form.guardando ? 'Guardando…' : alta ? 'Dar de alta y crear carpeta' : 'Guardar cambios'}</button>
      </div>
    </section>
  );
}
