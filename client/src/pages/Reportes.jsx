/* ═══════════ Reportes (React) ═══════════
   Copia fiel de public/reportes.html con todos sus parches: captura del reporte de servicio del técnico
   (el técnico teclea lo menos posible: técnico de la sesión, cliente/dirección/proyecto de su última
   visita, fecha de hoy), el proyecto manda (trae cliente, direcciones y materiales), "Falta por instalar"
   con lo agregado descontado y SIN botón "Agregar todo" (reportes-proyecto / reportes-materiales),
   material por escáner o buscador, fotos reducidas a 1280 px, dictado por voz con IA, horas trabajadas,
   fecha de instalación (fecha-instalacion), aviso de material adicional y de existencia en negativo,
   búsqueda predictiva en técnico / direcciones / proyecto (predictivo.js) y MAYÚSCULAS al escribir
   (gas-shim mayusculas-todo). El objeto que se manda a crearReporte es EXACTAMENTE el de producción.
   El PDF (logo y filas de pie) lo arma el servidor (pdf-reporte.js); el envío a la carpeta del NAS
   (02 REPORTES) se hace desde Proyectos, y la lista, ver y eliminar con autorización viven en Consultas
   y en Proyectos › Visitas, igual que en producción: reportes.html solo captura.
   Diferencias a propósito: sin alert/confirm (avisos y preguntas dentro de la pantalla), sin botón de
   tema (lo maneja el menú de la SPA), el lector de la cámara carga su librería al usarse, y
   /app/reportes acepta ?proyecto=PRY-NNN para llegar con el proyecto (y su cliente) ya puestos. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, getToken, setToken, urlConToken } from '../api';
import './Reportes.css';
import { BotonMenu } from '../shell';
import { ajustaHistorial, useCapa, useSinGuardar } from '../navegacion';   /* ux-navegacion-v1 */

/* String.prototype.sa() de predictivo.js: minúsculas sin acentos */
const sa = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const msg = (e) => (e && e.message ? e.message : String(e || 'Error'));
/* Lo que se escribe entra en MAYÚSCULAS, como en producción (gas-shim mayusculas-todo). */
function up(e) {
  const t = e.target, v = t.value, u = v.toUpperCase();
  if (u !== v) { const s = t.selectionStart, en = t.selectionEnd; t.value = u; try { t.setSelectionRange(s, en); } catch { /* sin selección */ } }
  return u;
}
function hoyLocal() { const d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function minutos(t) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim()); return m ? (+m[1]) * 60 + (+m[2]) : null; }
function horasTexto(min) { const h = Math.floor(min / 60), m = min % 60; return h ? (h + ' h' + (m ? ' ' + m + ' min' : '')) : (m + ' min'); }

/* ═══════ Búsqueda predictiva (predictivo.js) ═══════
   La <select> sigue guardando el valor y queda oculta; encima va un cuadro que copia su estilo y, al
   escribir, muestra hasta 8 coincidencias sin importar acentos. La flecha de la derecha abre la lista
   completa. En Reportes las tres listas llevan data-pred. */
const PortalCtx = createContext(null);
const MAX_PRED = 8;
const PROPS_COPIA = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'borderTopWidth', 'borderTopStyle', 'borderTopColor',
  'borderRadius', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'height', 'minHeight', 'marginTop', 'marginBottom'];
function Pred({ opciones, value, onChange, ph, id, style }) {
  const portal = useContext(PortalCtx);
  const selRef = useRef(null), inRef = useRef(null), listaRef = useRef(null);
  const elegida = opciones.find((o) => o.v === value);
  const textoSel = value !== '' && elegida ? elegida.t : '';
  const [txt, setTxt] = useState(textoSel);
  const [lista, setLista] = useState(null);   /* { todo, act, pos } */
  const [estilo, setEstilo] = useState({});
  const [margen, setMargen] = useState(undefined);
  useEffect(() => { if (!lista) setTxt(textoSel); }, [textoSel]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* Copia el estilo que tendría la <select> en su lugar (como predictivo.js), y otra vez al cambiar el tema */
  useLayoutEffect(() => {
    function copia() {
      const sel = selRef.current; if (!sel) return;
      sel.style.transition = 'none';
      sel.classList.remove('pred-src');
      const cs = getComputedStyle(sel), st = {};
      PROPS_COPIA.forEach((p) => { if (cs[p]) st[p] = cs[p]; });
      st.borderStyle = cs.borderTopStyle === 'none' ? 'solid' : cs.borderTopStyle;
      st.borderWidth = cs.borderTopWidth === '0px' ? '1px' : cs.borderTopWidth;
      st.marginTop = '0'; st.marginBottom = '0';
      setMargen(cs.marginBottom && cs.marginBottom !== '0px' ? cs.marginBottom : undefined);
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
    <span className="pred-wrap" style={{ marginBottom: margen }}>
      <input ref={inRef} id={id} type="text" className={'pred-in' + (ok ? ' pred-ok' : '')} autoComplete="off" spellCheck={false}
        role="combobox" aria-autocomplete="list" placeholder={ph || 'Escribe para buscar…'} style={estilo} value={txt}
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
          if (!txt.trim() && value !== '') { setTxt(''); onChange(''); return; }
          setTxt(textoSel);
        }} />
      <select ref={selRef} className="pred-src" tabIndex={-1} value={value} onChange={() => {}} aria-hidden="true" style={style}>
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

/* ═══════ Buscador select de producción (initBusq): cliente y material ═══════
   Al enfocarlo muestra la lista completa (con grupos), al escribir filtra sin acentos; flechas, Enter
   y Escape como en producción. Escribir borra la selección hasta que se elija una opción. */
function Busq({ id, items, texto, onTexto, onElige, ph, refIn }) {
  const [abierta, setAbierta] = useState(false);
  const [idx, setIdx] = useState(-1);
  const [q, setQ] = useState('');
  const cajaRef = useRef(null), listaRef = useRef(null), propio = useRef(null);
  const inRef = refIn || propio;
  useEffect(() => {
    const fuera = (e) => { if (cajaRef.current && !cajaRef.current.contains(e.target)) setAbierta(false); };
    document.addEventListener('click', fuera);
    return () => document.removeEventListener('click', fuera);
  }, []);
  const filas = []; let hay = false;
  const qq = sa(q).trim();
  items.forEach((it) => {
    if (it.tipo === 'grupo') { filas.push({ grupo: it.label }); return; }
    if (qq && it.busq.indexOf(qq) === -1) return;
    hay = true; filas.push(it);
  });
  const ops = filas.filter((x) => !x.grupo);
  function marcar(i) {
    setIdx(i);
    setTimeout(() => { const o = listaRef.current && listaRef.current.querySelectorAll('.op')[i]; if (o) o.scrollIntoView({ block: 'nearest' }); }, 0);
  }
  function elige(it) { setAbierta(false); setIdx(-1); onElige(it); }
  return (
    <div className="busq" ref={cajaRef}>
      <input ref={inRef} id={id} type="text" placeholder={ph} autoComplete="off" value={texto}
        onFocus={() => { setQ(''); setAbierta(true); }}
        onChange={(e) => { onTexto(e.target.value); setIdx(-1); setQ(e.target.value); setAbierta(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); marcar(Math.min(idx + 1, ops.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); marcar(Math.max(idx - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); if (idx >= 0 && ops[idx]) elige(ops[idx]); }
          else if (e.key === 'Escape') { setAbierta(false); e.currentTarget.blur(); }
        }} />
      <span className="flecha">▼</span>
      <div ref={listaRef} className={'busq-lista' + (abierta ? ' ver' : '')}>
        {abierta && <>
          {filas.map((it, i) => it.grupo
            ? <div className="grp" key={'g' + i}>{it.grupo}</div>
            : <div className={'op' + (ops.indexOf(it) === idx ? ' act' : '')} key={'o' + i} onClick={() => elige(it)}>
                {it.nombre}{it.detalle ? <div className="det">{it.detalle}</div> : null}</div>)}
          {!hay && <div className="nada">Sin resultados</div>}
        </>}
      </div>
    </div>
  );
}

/* Lector de la cámara (html5-qrcode, la misma versión que carga producción) */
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

/* Foto → JPEG de máximo 1280 px al 70 %, como addFoto() de producción */
function reduceFoto(f) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const max = 1280; let w = img.width, h = img.height;
      if (w > h && w > max) { h = Math.round(h * max / w); w = max; } else if (h > max) { w = Math.round(w * max / h); h = max; }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      const data = c.toDataURL('image/jpeg', 0.7);
      URL.revokeObjectURL(img.src);
      res({ nombre: f.name || 'foto.jpg', mime: 'image/jpeg', base64: data.split(',')[1], data });
    };
    img.onerror = () => res(null);
    img.src = URL.createObjectURL(f);
  });
}

let _fotoId = 0;

export default function Reportes() {
  const TOKEN = getToken();
  const navigate = useNavigate();
  const location = useLocation();
  const [portal, setPortal] = useState(null);
  const [, setVer] = useState(0);
  const render = useCallback(() => setVer((v) => v + 1), []);

  /* Estado de la pantalla: las mismas variables que producción, en un objeto que no cambia de
     identidad; cada cambio vuelve a pintar con render(), como hacía la pantalla original. */
  const [s] = useState(() => ({
      folio: 'REP-…', tecnicos: [], CLIENTES: {}, LISTA_CLIENTES: [], CATALOGO: {}, DIRECCIONES: {}, PROYECTOS: [], YO: null, ULTIMA: null,
      PENDIENTES: [], pendNombre: '', pendQ: '', pendQty: {},
      mats: [], fotos: [], work: { inst: false, serv: false },
      tec: '', tecFijo: false, cli: '', cliTxt: '', dirs: [], dirSel: '', dir: '', proyOps: [], proyecto: '',
      hIni: '', hFin: '', fInst: '', desc: '', sbAuto: 'Lo que se pudo, ya viene llenado',
      matItems: [], mat: '', matTxt: '', qty: '1',
      hint: '🎙️ Toca el micrófono y habla; el texto se escribe solo.', grabando: false, micOff: false,
      vozEstado: '', vozVivo: '', vozSoporte: true, vozError: '',
      generando: false,
  }));

  /* ── capas, avisos y preguntas (en lugar de alert/confirm) ── */
  const [capa, setCapa] = useState('Cargando…');
  const [expirada, setExpirada] = useState(false);
  const [sinAcceso, setSinAcceso] = useState(false);
  const [done, setDone] = useState(null);
  const [cam, setCam] = useState(false);
  const [aviso, setAviso] = useState(null);
  const tAviso = useRef(null);
  const avisa = useCallback((texto, mal = true) => {
    setAviso({ texto, mal }); clearTimeout(tAviso.current);
    tAviso.current = setTimeout(() => setAviso(null), 8000);
  }, []);
  const [pregunta, setPregunta] = useState(null);
  const preguntar = useCallback((opc) => new Promise((res) => setPregunta({ ...opc, res })), []);
  function responde(v) { const p = pregunta; setPregunta(null); if (p) p.res(v); }

  /* ── ux-navegacion-v1: aviso de cambios sin guardar. Lo que la pantalla llena sola (técnico, cliente de la última
     visita, proyecto) es el punto de partida (s.base) y no cuenta como cambio. ── */
  const huella = () => JSON.stringify([s.tec, s.cli, s.proyecto, s.dir.trim(), s.work, s.fInst, s.desc.trim(), s.hIni, s.hFin, s.mats, s.fotos.length]);
  useSinGuardar(!done && !sinAcceso && !expirada && s.base != null && (huella() !== s.base || !!s.vozEstado),
    { nota: 'Este reporte todavía no se genera: si sales se pierde lo capturado, incluidas fotos y dictado.' });
  useCapa('repfin', !!done, { nivel: 3, cerrar: () => otro() });
  useCapa('repcam', cam, { nivel: 3, cerrar: () => cerrarCamReporte() });
  useCapa('reppreg', !!pregunta, { nivel: 4, cerrar: () => responde(false) });

  const matInRef = useRef(null);
  const scanner = useRef(null);
  const reqProy = useRef(0);
  /* ultimoAudio = { blob, mime, borradorTexto }: se conserva hasta que el servidor responde bien */
  const voz = useRef({ mediaRec: null, chunks: [], stream: null, timer: null, seg: 0,
    rec: null, recActivo: false, recReinicios: 0, previas: '', ultimoAudio: null });
  const pedido = useRef(null);

  /* ═══════ Sesión y carga ═══════ */
  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    pedido.current = { proyecto: sp.get('proyecto') || '' };
    let vivo = true;
    if (!TOKEN) { setCapa(''); setExpirada(true); return undefined; }
    (async () => {
      try {
        const r = await api('getSesion', TOKEN);
        if (!vivo) return;
        if (!r || r.error || !r.usuario) { setCapa(''); setExpirada(true); return; }
        if (!(r.usuario.accesos && r.usuario.accesos.reportes)) { setCapa(''); setSinAcceso(true); return; }
        cargar();
      } catch { if (vivo) { setCapa(''); setExpirada(true); } }
    })();
    return () => {
      vivo = false;
      const sc = scanner.current; scanner.current = null; if (sc) { try { sc.stop().catch(() => {}); } catch { /* nada */ } }
      const v = voz.current; clearInterval(v.timer);
      detieneVivo(v);
      if (v.mediaRec && v.mediaRec.state === 'recording') { v.mediaRec.onstop = null; try { v.mediaRec.stop(); } catch { /* ya detenido */ } }
      if (v.stream) v.stream.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function cargar() {
    setCapa('Cargando…');
    try {
      const d = await api('getDatosIniciales', TOKEN);
      pintarDatos(d);
    } catch (e) { setCapa(''); avisa('No se pudo cargar: ' + msg(e)); }
  }

  function pintarDatos(d) {
    s.folio = d.folio;
    s.tecnicos = d.tecnicos || [];
    s.tec = '';                                    // llenarSelect('tec') deja la lista sin elegir
    s.CLIENTES = {}; (d.clientes || []).forEach((c) => { s.CLIENTES[c.id] = c; });
    s.LISTA_CLIENTES = d.clientes || [];
    s.CATALOGO = {}; (d.materiales || []).forEach((m) => { s.CATALOGO[m.id] = m; });
    s.DIRECCIONES = d.direcciones || {};
    llenaMateriales();
    s.PROYECTOS = d.proyectos || [];
    s.YO = d.yo || null; s.ULTIMA = d.ultima || null;
    const puestos = [];

    /* 1) El técnico sale de la sesión: si quien entró es técnico, el campo desaparece. */
    s.tecFijo = false;
    if (s.YO && s.YO.esTecnico) { s.tecFijo = true; s.tec = s.YO.id; puestos.push('técnico'); }

    /* 3) De la última visita se propone el cliente: lo más común es volver al mismo sitio. */
    const U = s.ULTIMA;
    if (U && U.id_cliente && s.CLIENTES[U.id_cliente]) {
      s.cli = U.id_cliente; s.cliTxt = s.CLIENTES[U.id_cliente].nombre;
      puestos.push('cliente de tu última visita');
      onCliente();
      if (U.direccion) s.dir = U.direccion;
      if (U.tipo_trabajo) {
        s.work = { inst: /Instalaci/.test(U.tipo_trabajo) || U.tipo_trabajo === 'Ambos',
                   serv: /Servicio/.test(U.tipo_trabajo) || U.tipo_trabajo === 'Ambos' };
      }
    } else {
      onCliente();
    }
    s.sbAuto = puestos.length ? 'Ya se llenó solo: ' + puestos.join(', ') + '. Todo se puede corregir.' : 'Llena los datos de la visita.';
    if (!s.fInst) s.fInst = hoyLocal();
    s.base = huella(); ajustaHistorial();
    setCapa('');
    render();

    /* ?proyecto=PRY-NNN: se llega con el proyecto (y su cliente) puestos, como si se eligiera a mano */
    const p = pedido.current; pedido.current = null;
    if (p && p.proyecto) {
      const pr = s.PROYECTOS.find((x) => x.id === p.proyecto);
      if (pr) {
        if (pr.id_cliente && s.CLIENTES[pr.id_cliente]) { s.cli = pr.id_cliente; s.cliTxt = s.CLIENTES[pr.id_cliente].nombre; }
        onCliente(true);
        s.proyecto = pr.id; s.base = huella(); onProyecto(false).then(() => { s.base = huella(); render(); });
      } else avisa('El proyecto ' + p.proyecto + ' no está abierto: no aparece en la lista.');
      navigate('/reportes', { replace: true });
    }
  }

  /* ═══════ Cliente: arrastra dirección y proyecto ═══════ */
  function pintaDirecciones(id) {
    const dirs = s.DIRECCIONES[id] || [];
    s.dirs = dirs; s.dirSel = '';
    return dirs;
  }
  function onCliente(sinProyecto) {
    const id = s.cli;
    const dirs = pintaDirecciones(id);
    if (dirs.length === 1) { s.dirSel = dirs[0].direccion; s.dir = dirs[0].direccion; }
    else if (!s.ULTIMA || id !== s.ULTIMA.id_cliente) { s.dir = ''; }
    /* Proyectos del cliente. Con uno solo abierto, se preselecciona. */
    const suyos = s.PROYECTOS.filter((p) => !id || p.id_cliente === id);
    s.proyOps = suyos; s.proyecto = '';
    if (suyos.length === 1) s.proyecto = suyos[0].id;
    else if (s.ULTIMA && s.ULTIMA.id_proyecto && suyos.some((p) => p.id === s.ULTIMA.id_proyecto)) s.proyecto = s.ULTIMA.id_proyecto;
    render();
    /* Si el proyecto quedó puesto solo, también se traen sus materiales. */
    if (!sinProyecto) onProyecto(true);
  }
  function onDir(v) { s.dirSel = v; if (v) s.dir = v; render(); }

  /* ═══════ El proyecto manda ═══════
     Al elegirlo se traen su cliente, las direcciones de ese cliente y sus materiales. */
  async function onProyecto(auto) {
    const id = s.proyecto;
    const n = ++reqProy.current;
    if (!id) { s.PENDIENTES = []; llenaMateriales(); render(); return; }
    let d;
    try { d = await api('datosDeProyecto', TOKEN, id); } catch (e) { console.error(e); return; }
    if (n !== reqProy.current || !d) return;
    if (!auto) {
      /* El cliente se pone solo, sin volver a tocar el proyecto: ya lo eligió él. */
      if (d.idCliente && s.CLIENTES[d.idCliente]) {
        s.cli = d.idCliente; s.cliTxt = s.CLIENTES[d.idCliente].nombre;
        pintaDirecciones(d.idCliente);
      }
      /* Dirección: primero la del proyecto; si no, la única guardada del cliente. */
      if (d.direccionProyecto) { s.dir = d.direccionProyecto; s.dirSel = ''; }
      else if ((d.direcciones || []).length === 1) { s.dir = d.direcciones[0].direccion; s.dirSel = d.direcciones[0].direccion; }
    }
    s.PENDIENTES = d.materiales || [];
    llenaMateriales();
    /* pintaPendientes */
    s.pendNombre = d.nombre || 'el proyecto'; s.pendQ = ''; s.pendQty = {};
    render();
  }

  /* La lista de material se acorta a los del proyecto; el catálogo completo sigue abajo. */
  function llenaMateriales() {
    const arr = [], yaPuestos = {};
    if (s.PENDIENTES.length) {
      arr.push({ tipo: 'grupo', label: 'De este proyecto' });
      s.PENDIENTES.forEach((m) => {
        yaPuestos[m.id] = true;
        const det = m.pendiente > 0 ? 'faltan ' + m.pendiente + ' ' + (m.unidad || '') : 'completo';
        arr.push({ id: m.id, nombre: m.nombre, detalle: det, busq: sa(m.nombre || '') + ' ' + sa(m.codigo || '') });
      });
    }
    arr.push({ tipo: 'grupo', label: s.PENDIENTES.length ? 'Todo el catálogo' : 'Catálogo' });
    Object.keys(s.CATALOGO).forEach((id) => {
      if (yaPuestos[id]) return;
      const m = s.CATALOGO[id];
      arr.push({ id, nombre: m.nombre, detalle: m.codigo ? 'Código: ' + m.codigo : '', busq: sa(m.nombre || '') + ' ' + sa(m.codigo || '') });
    });
    s.matItems = arr; s.mat = ''; s.matTxt = '';
  }

  /* ═══════ Falta por instalar ═══════
     Lo que el técnico ya agregó al reporte se DESCUENTA de aquí: si agrega todas las piezas el renglón
     desaparece; si agrega algunas, queda lo que falta. Si quita material, regresa. Sin "Agregar todo". */
  function cantEnReporte(id) { let t = 0; s.mats.forEach((x) => { if (x.idMaterial === id) t += Number(x.cantidad) || 0; }); return t; }
  function restante(m) { return Math.max(0, Math.round((m.pendiente - cantEnReporte(m.id)) * 100) / 100); }
  /* cada render() de producción volvía a pintar la lista: la cantidad tecleada se conserva si sigue siendo válida */
  function normalizaPend() {
    Object.keys(s.pendQty).forEach((id) => {
      const m = s.PENDIENTES.find((x) => x.id === id), v = parseFloat(s.pendQty[id]);
      if (!m || !(v > 0 && v <= restante(m))) delete s.pendQty[id];
    });
  }
  function agregaPendiente(id) {
    const m = s.PENDIENTES.find((x) => x.id === id); if (!m) return;
    const r = restante(m); if (r <= 0) return;
    let q = parseFloat(s.pendQty[id]);
    if (!(q > 0)) q = r;
    q = Math.min(q, r);
    delete s.pendQty[id];
    const ya = s.mats.find((x) => x.idMaterial === id);
    if (ya) ya.cantidad = Math.round((ya.cantidad + q) * 100) / 100;
    else s.mats.push({ idMaterial: m.id, nombre: m.nombre, cantidad: q, unidad: m.unidad });
    normalizaPend(); render();
  }

  /* ═══════ Tipo de trabajo ═══════ */
  function toggleChip(k) { s.work = { ...s.work, [k]: !s.work[k] }; render(); }
  function tipoTrabajo() {
    if (s.work.inst && s.work.serv) return 'Ambos';
    if (s.work.inst) return 'Instalación';
    if (s.work.serv) return 'Servicio';
    return '';
  }

  /* ═══════ Materiales ═══════ */
  function addMat() {
    const id = s.mat, q = parseInt(s.qty, 10);
    if (!id) { if (matInRef.current) matInRef.current.focus(); return; }
    if (!q || q < 1) { avisa('Cantidad inválida.'); return; }
    const m = s.CATALOGO[id] || {};
    const ya = s.mats.find((x) => x.idMaterial === id);
    if (ya) ya.cantidad += q;
    else s.mats.push({ idMaterial: id, nombre: m.nombre || id, cantidad: q, unidad: m.unidad || '' });
    s.mat = ''; s.matTxt = ''; s.qty = '1';
    normalizaPend(); render();
  }
  function rmMat(i) { s.mats.splice(i, 1); normalizaPend(); render(); }

  /* ═══════ Cámara / escáner ═══════ */
  async function escanearMaterialReporte() {
    setCam(true);
    try { await cargaLector(); } catch { avisa('El lector no cargó.'); return; }
    try {
      const sc = new window.Html5Qrcode('repReader');
      scanner.current = sc;
      await sc.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 240 } }, onScanReporte, () => {});
    } catch (e) { avisa('No se pudo abrir la cámara: ' + msg(e)); }
  }
  function cerrarCamReporte() {
    setCam(false);
    const sc = scanner.current; scanner.current = null;
    if (sc) { try { sc.stop().then(() => sc.clear()).catch(() => {}); } catch { /* ya estaba detenido */ } }
  }
  async function onScanReporte(text) {
    cerrarCamReporte();
    try {
      const m = await api('buscarMaterialPorCodigo', TOKEN, text);
      if (!m) { avisa('El código ' + text + ' no está en el catálogo de productos.'); return; }
      s.mats.push({ idMaterial: m.id, nombre: m.nombre, cantidad: 1, unidad: m.unidad });
      normalizaPend(); render();
    } catch (e) { avisa('Error: ' + msg(e)); }
  }

  /* ═══════ Fotos ═══════ */
  function addFoto(input) {
    const files = Array.prototype.slice.call(input.files || []); input.value = '';
    files.forEach((f) => {
      reduceFoto(f).then((x) => { if (!x) return; x.key = ++_fotoId; s.fotos.push(x); render(); });
    });
  }
  function quitarFoto(i) { s.fotos.splice(i, 1); render(); }

  /* ═══════ Dictado por voz (ia-voz-contexto-v1) ═══════
     MediaRecorder graba el audio (lo que manda). En paralelo, si el navegador lo tiene, SpeechRecognition
     pinta un borrador en vivo en gris y cursiva debajo de "Qué se hizo". Al detener, el audio + borrador +
     contexto de la visita van a /ia/transcribir-reporte (Gemini, con Groq de respaldo). Si falla la red o la
     IA, el audio se queda en memoria y aparece "Reintentar": el técnico no tiene que volver a hablar. */
  function textoVivo(v) { return (v.previas + ' ' + (v.sesion || '')).replace(/\s+/g, ' ').trim(); }
  function iniciaVivo(v) {
    v.previas = ''; v.sesion = ''; v.recReinicios = 0; v.rec = null; v.recActivo = false;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { s.vozSoporte = false; return; }
    try {
      const rec = new SR();
      rec.lang = 'es-MX'; rec.continuous = true; rec.interimResults = true;
      rec.onresult = (e) => {
        /* Se arma con TODOS los resultados de esta sesión (finales + el que va en curso) */
        let t = '';
        for (let i = 0; i < e.results.length; i++) t += ' ' + e.results[i][0].transcript;
        v.sesion = t;
        if (v.recActivo) { s.vozVivo = textoVivo(v); render(); }
      };
      rec.onerror = (e) => {
        const err = e && e.error;
        if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'audio-capture' || err === 'language-not-supported') {
          v.recActivo = false; if (!s.vozVivo) { s.vozSoporte = false; render(); }
        }
      };
      /* Chrome corta el reconocimiento tras silencios: si se sigue grabando, se reanuda */
      rec.onend = () => {
        v.previas = textoVivo(v); v.sesion = '';
        if (v.recActivo && v.mediaRec && v.mediaRec.state === 'recording' && v.recReinicios < 40) {
          v.recReinicios++;
          try { rec.start(); } catch { v.recActivo = false; }
        }
      };
      v.rec = rec; v.recActivo = true;
      rec.start();
    } catch { v.rec = null; v.recActivo = false; s.vozSoporte = false; }
  }
  function detieneVivo(v) {
    v.recActivo = false;
    if (v.rec) { try { v.rec.stop(); } catch { /* ya detenido */ } }
  }

  async function toggleVoz() {
    const v = voz.current;
    if (v.mediaRec && v.mediaRec.state === 'recording') {
      clearInterval(v.timer); detieneVivo(v);
      try { v.mediaRec.requestData(); } catch { /* no hace falta */ }
      v.mediaRec.stop();
      return;
    }
    if (v.ultimoAudio && !(await preguntar({ titulo: 'Dictado sin procesar', texto: 'Hay un dictado que todavía no se pudo procesar.\n\n¿Descartarlo y grabar uno nuevo?', okTxt: 'Grabar uno nuevo' }))) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { s.hint = '⚠️ Tu navegador no soporta grabación de audio.'; render(); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); }
    catch (e) { s.hint = '⚠️ No se pudo acceder al micrófono: ' + msg(e); render(); return; }
    v.ultimoAudio = null;
    v.stream = stream; v.chunks = []; v.seg = 0;
    const tipos = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
    let mime = '';
    for (let t = 0; t < tipos.length; t++) { try { if (window.MediaRecorder.isTypeSupported(tipos[t])) { mime = tipos[t]; break; } } catch { /* sigue */ } }
    try { v.mediaRec = mime ? new window.MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 24000 }) : new window.MediaRecorder(stream, { audioBitsPerSecond: 24000 }); }
    catch { v.mediaRec = new window.MediaRecorder(stream); }
    if (!mime) mime = v.mediaRec.mimeType || 'audio/mp4';
    const mr = v.mediaRec;
    mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) v.chunks.push(e.data); };
    mr.onstart = () => {
      s.grabando = true; s.vozEstado = 'grabando'; s.vozVivo = ''; s.vozError = ''; s.vozSoporte = true;
      s.hint = '🔴 Grabando 0:00 — toca ⏹ para detener.'; render();
      v.timer = setInterval(() => {
        v.seg++;
        const m = Math.floor(v.seg / 60), sec = v.seg % 60;
        s.hint = '🔴 Grabando ' + m + ':' + (sec < 10 ? '0' : '') + sec + ' — toca ⏹ para detener.'; render();
      }, 1000);
      try { iniciaVivo(v); } catch { s.vozSoporte = false; }
      render();
    };
    mr.onstop = () => {
      s.grabando = false; clearInterval(v.timer); detieneVivo(v);
      if (v.stream) v.stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(v.chunks, { type: mime });
      s.vozEstado = 'procesando'; s.micOff = true; s.hint = '🧠 Estructurando reporte técnico con IA…'; render();
      /* un respiro para que llegue el último resultado del reconocimiento en vivo */
      setTimeout(() => {
        const borradorTexto = textoVivo(v);
        if (!blob.size && !borradorTexto) {
          s.vozEstado = ''; s.micOff = false; s.vozVivo = ''; s.hint = '⚠️ No se grabó audio. Toca el micrófono e intenta otra vez.'; render(); return;
        }
        s.vozVivo = borradorTexto;
        v.ultimoAudio = { blob, mime, borradorTexto };
        enviarVoz();
      }, 350);
    };
    mr.start(1000);
  }

  /* Contexto de la visita para la IA: cliente, proyecto, tipo de trabajo, hasta 15 materiales y lo ya escrito */
  function contextoVoz() {
    const pr = s.proyOps.find((p) => p.id === s.proyecto) || s.PROYECTOS.find((p) => p.id === s.proyecto);
    const materiales = [];
    const pon = (n) => { n = String(n || '').trim(); if (n && materiales.length < 15 && materiales.indexOf(n) < 0) materiales.push(n); };
    s.mats.forEach((m) => pon(m.nombre));
    s.PENDIENTES.filter((m) => restante(m) > 0).forEach((m) => pon(m.nombre));
    s.PENDIENTES.forEach((m) => pon(m.nombre));
    return {
      cliente: s.cliTxt || (s.CLIENTES[s.cli] || {}).nombre || '',
      proyecto: pr ? pr.nombre || pr.id : '',
      tipoTrabajo: tipoTrabajo(),
      materiales,
      descripcionActual: s.desc.trim(),
    };
  }
  function blobB64(blob) {
    return new Promise((res, rej) => {
      const reader = new FileReader();
      reader.onload = () => res(String(reader.result).split(',')[1] || '');
      reader.onerror = () => rej(reader.error || new Error('No se pudo leer el audio.'));
      reader.readAsDataURL(blob);
    });
  }
  function falloVoz(texto) {
    s.vozEstado = 'error'; s.vozError = texto; s.micOff = false;
    s.hint = '💾 Tu audio sigue guardado en esta pantalla: toca Reintentar cuando tengas señal.'; render();
  }
  async function enviarVoz() {
    const v = voz.current, ua = v.ultimoAudio;
    if (!ua) return;
    s.vozEstado = 'procesando'; s.vozError = ''; s.micOff = true; s.vozVivo = ua.borradorTexto || '';
    s.hint = '🧠 Estructurando reporte técnico con IA…'; render();
    let r, txt;
    try {
      const audio = ua.blob.size ? await blobB64(ua.blob) : '';
      const opts = { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Od-Token': getToken() },
        body: JSON.stringify({ audio, mime: ua.mime, borradorTexto: ua.borradorTexto || '', contexto: contextoVoz() }) };
      if (window.AbortSignal && AbortSignal.timeout) opts.signal = AbortSignal.timeout(150000);
      r = await fetch('/ia/transcribir-reporte', opts);
      txt = await r.text();
    } catch (e) {
      falloVoz(e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'La IA tardó demasiado en responder.' : 'Sin conexión con el servidor.');
      return;
    }
    if (v.ultimoAudio !== ua) return;          /* mientras tanto se descartó o se grabó otro */
    let res = null;
    try { res = JSON.parse(txt); } catch { res = null; }
    if (!r.ok || !res || res.error) {
      falloVoz(res && res.error ? res.error
        : 'El servidor respondió ' + r.status + (r.status === 413 ? ' (el audio es muy grande).' : r.status >= 500 ? ' (sin conexión con la IA).' : '.'));
      return;
    }
    const nuevo = String(res.descripcion || '').trim();
    if (!nuevo) { falloVoz('La IA no encontró trabajos nuevos en el dictado.'); return; }
    s.desc = (s.desc.trim() ? s.desc.trim() + '\n' : '') + nuevo;
    v.ultimoAudio = null;
    s.vozEstado = ''; s.vozVivo = ''; s.vozError = ''; s.micOff = false;
    s.hint = res.motor === 'sin-redactar' ? '⚠️ La IA no pudo redactar: se pegó tu dictado tal cual. Revísalo antes de guardar.'
      : '✅ Listo. Revisa el texto antes de guardar.';
    render();
  }
  function descartarVoz() {
    voz.current.ultimoAudio = null;
    s.vozEstado = ''; s.vozVivo = ''; s.vozError = ''; s.micOff = false;
    s.hint = '🎙️ Toca el micrófono y habla; el texto se escribe solo.'; render();
  }

  /* ═══════ Generar ═══════ */
  async function generar() {
    const datos = {
      idTecnico: s.tec,
      idCliente: s.cli,
      direccion: s.dir.trim(),
      tipoTrabajo: tipoTrabajo(),
      descripcion: s.desc.trim(),
      idProyecto: s.proyecto,
      horaInicio: s.hIni,
      horaFin: s.hFin,
      fechaInstalacion: s.fInst,
      materiales: s.mats.map((m) => ({ idMaterial: m.idMaterial, cantidad: m.cantidad, unidad: m.unidad })),
      fotos: s.fotos.map((f) => ({ nombre: f.nombre, mime: f.mime, base64: f.base64 })),
    };
    if (!datos.idTecnico || !datos.idCliente || !datos.direccion || !datos.tipoTrabajo) {
      avisa('Faltan: ' + [!datos.idTecnico ? 'técnico' : '', !datos.idCliente ? 'cliente' : '',
        !datos.direccion ? 'dirección' : '', !datos.tipoTrabajo ? 'tipo de trabajo' : ''].filter(Boolean).join(', ') + '.');
      return;
    }
    if (datos.idProyecto && !datos.materiales.length && s.PENDIENTES.some((m) => m.pendiente > 0) &&
        !(await preguntar({ titulo: 'Reporte sin materiales', texto: 'Este reporte es de un proyecto con material pendiente y no agregaste ningún material.\n\n¿Generarlo sin materiales?', okTxt: 'Generar sin materiales' }))) return;
    s.generando = true;
    setCapa(s.fotos.length ? 'Guardando reporte y ' + s.fotos.length + ' foto(s)…' : 'Guardando reporte…');
    let res;
    try { res = await api('crearReporte', TOKEN, datos); }
    catch (e) { setCapa(''); s.generando = false; render(); avisa('No se pudo generar: ' + msg(e)); return; }
    finally { voz.current.ultimoAudio = null; }   /* no retener el audio del dictado entre reportes (también si falló) */
    setCapa(''); s.generando = false;
    /* Si se mandaron fotos y no entraron todas, se dice. */
    const partes = [];
    if (res.fotosEnviadas) {
      partes.push(res.fotos === res.fotosEnviadas ? res.fotos + ' foto(s) guardadas' : '⚠️ solo ' + res.fotos + ' de ' + res.fotosEnviadas + ' fotos se pudieron guardar');
    }
    if (s.mats.length) partes.push(s.mats.length + ' material(es)');
    setDone({ folio: res.folio, sub: partes.join(' · '), adicionales: res.adicionales || [], negativos: res.negativos || [],
      url: res.urlPdf && res.urlPdf !== '#' ? urlConToken(res.urlPdf) : '' });
  }
  function otro() {
    setDone(null);
    s.mats = []; s.fotos = []; s.work = { inst: false, serv: false };
    s.desc = ''; s.hIni = ''; s.hFin = ''; s.fInst = hoyLocal(); s.base = null;   /* se vuelve a fijar al cargar */
    render();
    cargar();
  }

  /* ═══════ Pintado ═══════ */
  const sbFotos = s.fotos.length ? s.fotos.length + ' foto(s) · se guardan junto al reporte' : 'Se guardan junto al reporte';
  const sbMat = s.PENDIENTES.length ? 'Los de este proyecto salen primero, con lo que falta por instalar' : 'Escanéalo o búscalo por nombre';
  const a = minutos(s.hIni), b = minutos(s.hFin);
  const reloj = a != null && b != null ? { min: b >= a ? b - a : (24 * 60 - a) + b, cruza: b < a } : null;
  const totalPend = s.PENDIENTES.filter((m) => m.pendiente > 0).length;
  const todosPend = s.PENDIENTES.filter((m) => restante(m) > 0);
  const qPend = s.pendQ.trim().toLowerCase();
  const visPend = qPend ? todosPend.filter((m) => ((m.nombre || '') + ' ' + (m.codigo || '')).toLowerCase().indexOf(qPend) >= 0) : todosPend;
  const cliItems = s.LISTA_CLIENTES.map((c) => ({ id: c.id, nombre: c.nombre, detalle: c.tipo || '', busq: sa(c.nombre || '') + ' ' + sa(c.tipo || '') }));

  return (
    <PortalCtx.Provider value={portal}>
      <div className="rep">
        <div className="principal">
          <header className="cabecera">
            <BotonMenu />
            <div><div className="titulo">Reportes de servicio</div><div className="bajada"><b>{s.folio}</b> · nuevo</div></div>
            <div className="acciones">
              <button className="btn pri" type="button" disabled={s.generando} onClick={generar}>{s.generando ? 'Generando…' : 'Generar reporte'}</button>
            </div>
          </header>

          <main className="lienzo">
            <div className="cols">
              <div>
                <div className="tarjeta">
                  <h2>Datos de la visita</h2>
                  <div className="sb">{s.sbAuto}</div>
                  <div className="cuerpo">
                    {!s.tecFijo
                      ? <div><label>Técnico</label>
                          <Pred id="tec" ph="Selecciona el técnico…" value={s.tec} onChange={(v) => { s.tec = v; render(); }}
                            opciones={s.tecnicos.map((t) => ({ v: t.id, t: t.nombre }))} /></div>
                      : <div><label>Técnico</label>
                          <div className="fijo"><span>{s.YO ? s.YO.nombre : '—'}</span><span className="et">de tu sesión</span></div></div>}

                    <div style={{ marginTop: 11 }}><label>Cliente</label>
                      <Busq id="cliInput" ph="Buscar cliente…" items={cliItems} texto={s.cliTxt}
                        onTexto={(t) => { s.cliTxt = t; s.cli = ''; render(); }}
                        onElige={(it) => { s.cli = it.id; s.cliTxt = it.nombre; onCliente(); }} />
                    </div>

                    <div style={{ marginTop: 11 }}><label>Dirección</label>
                      {s.dirs.length > 0 && (
                        <Pred id="dirSel" style={{ marginBottom: 7 }} ph="Direcciones guardadas…" value={s.dirSel} onChange={onDir}
                          opciones={s.dirs.map((d) => ({ v: d.direccion, t: (d.etiqueta ? d.etiqueta + ' · ' : '') + d.direccion }))} />)}
                      <input id="dir" type="text" placeholder="Calle, número, colonia…" value={s.dir} onChange={(e) => { s.dir = up(e); render(); }} />
                    </div>

                    <div className="campos" style={{ marginTop: 11 }}>
                      <div><label>Proyecto</label>
                        <Pred id="proyecto" ph="Sin proyecto" value={s.proyecto} onChange={(v) => { s.proyecto = v; render(); onProyecto(false); }}
                          opciones={s.proyOps.map((p) => ({ v: p.id, t: p.nombre }))} /></div>
                      <div><label>Hora de entrada</label><input id="hIni" type="time" value={s.hIni} onChange={(e) => { s.hIni = e.target.value; render(); }} /></div>
                      <div><label>Hora de salida</label><input id="hFin" type="time" value={s.hFin} onChange={(e) => { s.hFin = e.target.value; render(); }} /></div>
                      <div><label>Fecha de instalación</label><input id="fInst" type="date" value={s.fInst} onChange={(e) => { s.fInst = e.target.value; render(); }} /></div>
                    </div>
                    {reloj && <div className="reloj">⏱ Trabajo de <b>{horasTexto(reloj.min)}</b>{reloj.cruza && <> <span style={{ color: 'var(--ambar)' }}>· cruza la medianoche</span></>}</div>}

                    <div style={{ marginTop: 13 }}><label>Tipo de trabajo</label>
                      <div className="chips">
                        <button type="button" className={'chip' + (s.work.inst ? ' on' : '')} onClick={() => toggleChip('inst')}>Instalación</button>
                        <button type="button" className={'chip' + (s.work.serv ? ' on' : '')} onClick={() => toggleChip('serv')}>Servicio</button>
                      </div></div>
                  </div>
                </div>

                <div className="tarjeta">
                  <h2>Qué se hizo</h2><div className="sb">Puedes dictarlo en vez de escribirlo</div>
                  <div className="cuerpo">
                    <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
                      <textarea id="desc" placeholder="Describe el trabajo realizado…" value={s.desc} onChange={(e) => { s.desc = up(e); render(); }} />
                      <button type="button" className={'mic' + (s.grabando ? ' rec' : '')} disabled={s.micOff} onClick={toggleVoz}>{s.grabando ? '⏹' : '🎤'}</button>
                    </div>
                    {s.vozEstado && (
                      <div className={'vozVivo' + (s.vozEstado === 'error' ? ' mal' : '')} aria-live="polite">
                        <div className="vvEt">
                          {s.vozEstado === 'grabando' && <><span className="punto" />Dictado en vivo (borrador)…</>}
                          {s.vozEstado === 'procesando' && <><span className="miniSpin" />🧠 Estructurando reporte técnico con IA…</>}
                          {s.vozEstado === 'error' && <>Dictado sin procesar · el audio sigue guardado</>}
                        </div>
                        <div className="vvTxt">{s.vozVivo || (s.vozEstado === 'grabando'
                          ? (s.vozSoporte ? 'Escuchando…' : 'Grabando audio… al detener, la IA redactará el reporte.')
                          : 'Audio grabado (este navegador no muestra vista previa).')}</div>
                        {s.vozEstado === 'error' && (
                          <div className="vvAcc">
                            <span className="vvErr">⚠️ {s.vozError}</span>
                            <button type="button" className="btn pri mini" onClick={enviarVoz}>Reintentar</button>
                            <button type="button" className="btn sec mini" onClick={descartarVoz}>Descartar</button>
                          </div>)}
                      </div>)}
                    <div className="hint">{s.hint}</div>
                  </div>
                </div>
              </div>

              <div>
                <div className="tarjeta">
                  <h2>Material utilizado</h2><div className="sb">{sbMat}</div>
                  <div className="cuerpo">
                    {todosPend.length > 0 && (
                      <div style={{ marginBottom: 11 }}>
                        <div className="pend"><div className="t">Falta por instalar en {s.pendNombre} ({todosPend.length})</div>
                          {totalPend > 8 && <input type="text" id="pendQ" className="pendQ" placeholder="Buscar en lo pendiente…" autoComplete="off"
                            value={s.pendQ} onChange={(e) => { s.pendQ = e.target.value; render(); }} />}
                          <div className="pendScroll">
                            {visPend.length ? visPend.map((m) => {
                              const r = restante(m), ya = cantEnReporte(m.id);
                              const raw = s.pendQty[m.id];
                              return (
                                <div className="pendItem" key={m.id}><span className="n" title={m.nombre}>{m.nombre}</span>
                                  <span className="c">{r} {m.unidad}{ya > 0 && <> · <b>{ya} agregada{ya === 1 ? '' : 's'}</b></>}</span>
                                  <input className="pendCant" type="number" inputMode="decimal" min="0" step="any" aria-label="Cantidad a agregar"
                                    value={raw != null ? raw : String(r)} onChange={(e) => { s.pendQty[m.id] = e.target.value; render(); }} />
                                  <button type="button" className="btn azul mini" onClick={() => agregaPendiente(m.id)}>＋</button></div>
                              );
                            }) : <div style={{ fontSize: 12, color: 'var(--texto-2)', padding: '8px 0' }}>Nada con ese nombre.</div>}
                          </div></div>
                      </div>)}
                    <div style={{ display: 'flex', gap: 8, marginBottom: 11, alignItems: 'flex-start' }}>
                      <button type="button" className="btn sec" onClick={escanearMaterialReporte} title="Escanear código" style={{ marginTop: 1 }}>📷</button>
                      <div style={{ flex: 1 }}>
                        <Busq id="matInput" ph="Buscar material…" refIn={matInRef} items={s.matItems} texto={s.matTxt}
                          onTexto={(t) => { s.matTxt = t; s.mat = ''; render(); }}
                          onElige={(it) => { s.mat = it.id; s.matTxt = it.nombre; render(); }} />
                      </div>
                      <input id="qty" type="number" min="1" value={s.qty} onChange={(e) => { s.qty = e.target.value; render(); }} style={{ width: 74, marginTop: 1 }} />
                      <button type="button" className="btn azul" onClick={addMat} style={{ marginTop: 1 }}>＋</button>
                    </div>
                    {!s.mats.length
                      ? <div className="vacio">Todavía no agregas material.</div>
                      : <table><thead><tr><th>Material</th><th className="num">Cantidad</th><th></th></tr></thead><tbody>
                          {s.mats.map((m, i) => (
                            <tr key={i}><td>{m.nombre}</td><td className="num">{m.cantidad} {m.unidad}</td>
                              <td><button type="button" className="xb" onClick={() => rmMat(i)}>×</button></td></tr>))}
                        </tbody></table>}
                  </div>
                </div>

                <div className="tarjeta">
                  <h2>Evidencia fotográfica</h2>
                  <div className="sb">{sbFotos}</div>
                  <div className="cuerpo">
                    <div style={{ display: 'flex', gap: 9, marginBottom: 9 }}>
                      <label className="addFoto" style={{ flexShrink: 0 }}>📷<small>Cámara</small>
                        <input type="file" accept="image/*" capture="environment" onChange={(e) => addFoto(e.target)} /></label>
                      <label className="addFoto" style={{ flexShrink: 0 }}>🖼️<small>Galería</small>
                        <input type="file" accept="image/*" multiple onChange={(e) => addFoto(e.target)} /></label>
                    </div>
                    <div className="fotos">
                      {s.fotos.map((f, i) => (
                        <div className="fotoCaja" key={f.key}><img className="thumb" src={f.data} alt="" />
                          <button type="button" className="quitar" onClick={() => quitarFoto(i)}>×</button></div>))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </main>
        </div>

        <div className={'cam' + (cam ? ' show' : '')}><h3>Apunta al código del material</h3><div id="repReader" style={{ width: 'min(320px,86vw)' }} />
          <button className="xc" type="button" onClick={cerrarCamReporte}>Cancelar</button></div>

        {(capa || expirada || sinAcceso) && (
          <div className="capa"><div className="caja">
            {expirada ? <>
              <p style={{ fontWeight: 800 }}>Tu sesión terminó</p><p style={{ color: 'var(--texto-2)', fontSize: 13 }}>Inicia sesión de nuevo.</p>
              <button className="btn pri" type="button" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
            </> : sinAcceso ? <>
              <p style={{ fontWeight: 800 }}>Sin acceso</p><p style={{ color: 'var(--texto-2)', fontSize: 13 }}>No tienes acceso a Reportes de servicio.</p>
              <button className="btn pri" type="button" onClick={() => navigate('/')}>Volver al tablero</button>
            </> : <><div className="spin" /><p>{capa}</p></>}
          </div></div>
        )}

        {done && (
          <div className="capa"><div className="caja">
            <div className="check">✓</div>
            <p style={{ fontWeight: 800, fontSize: 16 }}>Reporte generado</p>
            <p style={{ fontSize: 22, fontWeight: 800, color: 'var(--naranja-d)' }}>{done.folio}</p>
            <p style={{ color: 'var(--texto-2)', fontSize: 13 }}>{done.sub}</p>
            <div style={{ width: '100%' }}>
              {done.adicionales.length > 0 && (
                <div className="aviso adic"><b>Material adicional</b>
                  {done.adicionales.map((x, i) => <div key={i}>{x.material} · {x.cantidad} {x.unidad}</div>)}
                  <div className="peq">Va más allá de lo cotizado. Queda marcado aparte para que se pueda cobrar o justificar.</div></div>)}
              {done.negativos.length > 0 && (
                <div className="aviso neg"><b>Existencia en negativo</b>
                  {done.negativos.map((x, i) => <div key={i}>{x.material} · queda en {x.existencia}</div>)}
                  <div className="peq">Se instaló más de lo que entró al almacén. Probablemente falta capturar una entrada.</div></div>)}
            </div>
            {done.url && <a className="btn sec" href={done.url} target="_blank" rel="noreferrer">⬇ Descargar PDF</a>}
            <button className="btn pri" type="button" onClick={otro}>Capturar otro</button>
          </div></div>
        )}

        {pregunta && (
          <div className="capa preg" onClick={(e) => { if (e.target === e.currentTarget) responde(false); }}>
            <div className="caja pregCaja" role="dialog" aria-modal="true">
              <div className="pt">{pregunta.titulo}</div>
              <div className="px">{pregunta.texto}</div>
              <div className="pb">
                <button type="button" className="btn sec" onClick={() => responde(false)}>Cancelar</button>
                <button type="button" className="btn pri" autoFocus onKeyDown={(e) => { if (e.key === 'Escape') responde(false); }}
                  onClick={() => responde(true)}>{pregunta.okTxt || 'Aceptar'}</button>
              </div>
            </div>
          </div>
        )}

        {aviso && <div className={'repAviso' + (aviso.mal ? ' mal' : '')} role="alert" onClick={() => setAviso(null)}>{aviso.texto}</div>}
        <div ref={setPortal} />
      </div>
    </PortalCtx.Provider>
  );
}
