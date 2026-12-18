/* ═══════════ Calendario (React) ═══════════
   Copia fiel de public/calendario.html con sus parches:
   - FullCalendar 6.1.15 (la misma versión que producción carga del CDN; aquí viene del paquete npm
     "fullcalendar", que trae los mismos plugins: interacción, mes, semana, lista). locale 'es', semana
     de lunes a domingo, vistas Mes / Semana / Lista, arrastrar y estirar eventos para reprogramarlos.
   - calendario-cliente-v1: el evento muestra "· cliente" junto al título.
   - calendario-varios-tecnicos-v1: técnicos con casillas (varios por evento); la lista deja fuera a los
     inactivos y al usuario monitor.
   - calendario-monitor (acceso SOLO = perfil Monitor): pantalla completa sin menú, solo lectura, botón
     "Pantalla completa", clic en un día o evento amplía el día, se actualiza solo cada 2 minutos.
   - calendario-monitor-tema: el monitor tiene su propio botón de claro/oscuro y "Salir".
   - Cliente con búsqueda predictiva (data-pred → predictivo.js).
   Las llamadas al servidor son EXACTAMENTE las de producción: getSesion, getDatosClientes, getDatosPersonal,
   eventosCalendario, crearEvento, actualizarEvento, eliminarEvento (cerrarSesion en "Salir" del monitor).
   Los permisos por rol los aplica el servidor (candado: ver = eventosCalendario; editar = crear/cambiar/
   borrar); igual que producción, la pantalla no esconde "+ Nuevo evento" a quien solo tiene Ver: el
   servidor rechaza el cambio y sale el aviso rojo.
   Diferencias a propósito: sin alert ni confirm (avisos flotantes como rapidos-v1 / permisos-fase2-v1 y
   la pregunta de eliminar dentro de la misma ventana), sin botón de tema en la cabecera (salvo el monitor,
   que no tiene menú). Producción no tiene filtros por técnico/tipo/estatus ni ligas a proyectos, reportes,
   pólizas o cobranza desde un evento: no se inventaron.
   Props (las pasa App.jsx): monitor (bool, además se detecta con accesos.calendario === 'solo'),
   onSalir() para cerrar sesión desde el monitor y onTema(tema) opcional para cambiar el tema. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar } from 'fullcalendar';
import { api, getToken, setToken } from '../api';
import { BotonMenu } from '../shell';
import { ajustaHistorial, puedeSalir, useCapa, useSinGuardar } from '../navegacion';   /* ux-navegacion-v1 */
import './Calendario.css';

const COLORES = {
  'Instalación': '#F98419',
  'Mantenimiento': '#7AC6DD',
  'Visita técnica': '#16a34a',
  'Servicio': '#7c3aed',
  'Garantía': '#d97706',
};
const TIPOS = ['Instalación', 'Mantenimiento', 'Visita técnica', 'Servicio', 'Garantía'];
const ESTATUS = ['Agendado', 'En curso', 'Terminado', 'Cancelado'];

const msg = (e) => (e && e.message ? e.message : String(e || 'Error'));
function esc(s) { return String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function isoLocal() {
  const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}
function hh(d) { return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
const p2 = (n) => String(n).padStart(2, '0');
/* mayusculas-todo-v1: lo que se escribe entra en MAYÚSCULAS (título y notas) */
const may = (v) => String(v || '').toUpperCase();
const temaOscuro = () => {
  const t = document.documentElement.getAttribute('data-tema') || '';
  return t === 'oscuro' || (!t && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
};

/* ═══════ Avisos flotantes (sin la ventanita del navegador) ═══════
   rapidos-v1 (a): arriba a la derecha, se cierran solos o con ×; rojo si es un problema, verde si salió bien,
   gris si es informativo. permisos-fase2-v1: "No tienes permiso…" sale en su caja roja propia (6 s). */
function tipoAviso(m) {
  if (/(error|no se pudo|falt|inv[aá]lid|no hay|no existe|no encontr|no puede|no se puede|selecciona|escribe|captura|agrega al menos|debe|primero|ya existe|duplicad)/i.test(m)) return 'mal';
  if (/(listo|guardad|correcto|actualizad|registrad|enviad|cread|eliminad|copiad|✓)/i.test(m)) return 'ok';
  return 'info';
}

/* ═══════ Búsqueda predictiva (predictivo.js) ═══════
   Igual que en Almacén: la <select> guarda el valor y queda oculta; encima va un cuadro que copia su estilo
   y, al escribir, muestra hasta 8 coincidencias sin importar acentos. La flecha de la derecha abre la lista. */
const sa = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const PortalCtx = createContext(null);
const MAX_PRED = 8;
const PROPS_COPIA = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'borderTopWidth', 'borderTopStyle', 'borderTopColor',
  'borderRadius', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'height', 'minHeight', 'marginTop', 'marginBottom'];
function Pred({ opciones, value, onChange, ph, id }) {
  const portal = useContext(PortalCtx);
  const selRef = useRef(null), inRef = useRef(null), listaRef = useRef(null);
  const elegida = opciones.find((o) => o.v === value);
  const textoSel = value !== '' && elegida ? elegida.t : '';
  const [txt, setTxt] = useState(textoSel);
  const [lista, setLista] = useState(null);   /* { todo, act, pos } */
  const [estilo, setEstilo] = useState({});
  useEffect(() => { if (!lista) setTxt(textoSel); }, [textoSel]);   // eslint-disable-line react-hooks/exhaustive-deps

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
      <input ref={inRef} type="text" className={'pred-in' + (ok ? ' pred-ok' : '')} autoComplete="off" spellCheck={false}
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
      <select ref={selRef} id={id} className="pred-src" tabIndex={-1} value={value} onChange={() => {}} aria-hidden="true">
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

const FORM_VACIO = { titulo: '', tipo: 'Instalación', estatus: 'Agendado', inicio: '', fin: '', idCliente: '', tecs: [], notas: '' };

export default function Calendario({ monitor: monitorProp = false, onSalir, onTema }) {
  const TOKEN = getToken();
  const [MONITOR, setMonitor] = useState(!!monitorProp);   /* acceso SOLO: pantalla completa, sin edición */
  const [listo, setListo] = useState(false);                /* sesión y catálogos cargados: ya se puede dibujar */
  const [CLIENTES, setClientes] = useState([]);
  const [PERSONAL, setPersonal] = useState([]);
  const [capa, setCapa] = useState(true);
  const [expirada, setExpirada] = useState(false);
  const [osc, setOsc] = useState(temaOscuro);

  const [EV_ID, setEvId] = useState(null);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(FORM_VACIO);
  const [pregBorrar, setPregBorrar] = useState(false);   /* "¿Eliminar este evento?" dentro de la ventana */
  const [dia, setDia] = useState(null);                  /* día ampliado (monitor) */
  const [avisos, setAvisos] = useState([]);
  const [permAviso, setPermAviso] = useState(null);

  const [portal, setPortal] = useState(null);
  const calEl = useRef(null), CAL = useRef(null), tituloRef = useRef(null);
  const h = useRef({});   /* funciones actuales para los callbacks de FullCalendar */

  /* ── Avisos ── */
  const permReloj = useRef(null);
  const quitaAviso = useCallback((id) => {
    setAvisos((a) => a.map((x) => (x.id === id ? { ...x, ver: false } : x)));
    setTimeout(() => setAvisos((a) => a.filter((x) => x.id !== id)), 200);
  }, []);
  const aviso = useCallback((m0) => {
    const m = String(m0 == null ? '' : m0);
    if (/No tienes permiso para|p[ií]deselo a /i.test(m)) {
      setPermAviso(m); clearTimeout(permReloj.current);
      permReloj.current = setTimeout(() => setPermAviso(null), 6000);
      return;
    }
    const id = Date.now() + Math.random();
    setAvisos((a) => [...a, { id, m, k: tipoAviso(m), ver: false }]);
    requestAnimationFrame(() => requestAnimationFrame(() => setAvisos((a) => a.map((x) => (x.id === id ? { ...x, ver: true } : x)))));
    setTimeout(() => quitaAviso(id), Math.min(15000, 5000 + m.length * 45));
  }, [quitaAviso]);
  useEffect(() => () => clearTimeout(permReloj.current), []);

  /* ── Sesión (igual que producción: el monitor no carga catálogos) ── */
  useEffect(() => {
    if (!TOKEN) { setCapa(false); setExpirada(true); return; }
    api('getSesion', TOKEN).then((res) => {
      if (!res || res.error || !res.usuario) { setCapa(false); setExpirada(true); return; }
      const u = res.usuario;
      const mon = !!monitorProp || !!(u.accesos && u.accesos.calendario === 'solo');
      setMonitor(mon);
      if (mon) { setCapa(false); setListo(true); return; }
      api('getDatosClientes', TOKEN).then((d) => {
        setClientes((d && d.clientes) ? d.clientes : []);
        api('getDatosPersonal', TOKEN).then((d2) => {
          setPersonal((d2 && d2.personal) ? d2.personal : []);
          setCapa(false); setListo(true);
        }, (e) => { setCapa(false); aviso(msg(e)); });
      }, (e) => { setCapa(false); aviso(msg(e)); });
    }, () => { setCapa(false); setExpirada(true); });
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Monitor: botón de tema y Salir (calendario-monitor-tema) ── */
  useEffect(() => {
    const mo = new MutationObserver(() => setOsc(temaOscuro()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
    return () => mo.disconnect();
  }, []);
  function cambiaTema() {
    const n = temaOscuro() ? 'claro' : 'oscuro';
    if (typeof onTema === 'function') { onTema(n); return; }
    document.documentElement.setAttribute('data-tema', n);
    try { localStorage.setItem('od_tema', n); } catch { /* sin almacenamiento */ }
  }
  function salir() {
    if (typeof onSalir === 'function') { onSalir(); return; }
    const fin = () => { setToken(''); window.location.href = '/app/'; };
    api('cerrarSesion', TOKEN).then(fin, fin);
  }

  /* ── Monitor: día ampliado, solo lectura ── */
  function pantallaCompleta() {
    try { const d = document.documentElement; if (document.fullscreenElement) { document.exitFullscreen(); } else if (d.requestFullscreen) { d.requestFullscreen(); } } catch { /* sin pantalla completa */ }
  }
  function verDia(fecha) {
    let d0 = new Date(fecha); d0 = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate());
    const d1 = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 1);
    const evs = CAL.current.getEvents().filter((e) => { const s = e.start, f = e.end || e.start; return s < d1 && (f > d0 || (+f === +s && s >= d0)); })
      .sort((a, b) => a.start - b.start);
    const tt = d0.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    setDia({
      tit: tt.charAt(0).toUpperCase() + tt.slice(1),
      cnt: evs.length + (evs.length === 1 ? ' actividad' : ' actividades'),
      evs: evs.map((e) => {
        const p = e.extendedProps || {}, f = e.end || e.start;
        return {
          id: e.id, c: COLORES[p.tipo] || '#888', t: p.tecnicoNombre || p.tecnicos || '', title: e.title,
          hr: e.allDay ? 'Todo el día' : hh(e.start) + (+f !== +e.start ? ' – ' + hh(f) : ''),
          tipo: p.tipo || '', estatus: p.estatus || '', cliente: p.cliente || '', descripcion: p.descripcion || '',
        };
      }),
    });
  }
  function cierraDia() { setDia(null); }
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') cierraDia(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);

  /* ── Ventana de evento ── */
  const [formIni, setFormIni] = useState('');   /* como se abrió, para saber si hay cambios */
  const abreCon = (f) => { setFormIni(JSON.stringify(f)); setForm(f); };
  function abrirNuevo(fecha) {
    setEvId(null); setPregBorrar(false);
    const ahora = fecha ? (fecha.length === 10 ? fecha + 'T08:00' : fecha) : isoLocal();
    /* Fin = inicio + 1 hora */
    const dtFin = new Date(ahora.length >= 16 ? ahora : ahora + 'T08:00'); dtFin.setHours(dtFin.getHours() + 1);
    const finStr = dtFin.getFullYear() + '-' + p2(dtFin.getMonth() + 1) + '-' + p2(dtFin.getDate()) + 'T' + p2(dtFin.getHours()) + ':' + p2(dtFin.getMinutes());
    abreCon({ ...FORM_VACIO, inicio: ahora.slice(0, 16), fin: finStr });
    setModal(true);
    setTimeout(() => { if (tituloRef.current) tituloRef.current.focus(); }, 50);
  }
  function abrirEditar(ev) {
    const p = ev.extendedProps;
    setEvId(parseInt(ev.id, 10)); setPregBorrar(false);
    abreCon({
      titulo: ev.title, tipo: p.tipo || 'Servicio', estatus: p.estatus || 'Agendado', notas: p.descripcion || '',
      idCliente: p.idCliente || '', tecs: String(p.idTecnico || '').split(',').map((x) => x.trim()),
      inicio: (ev.startStr || '').slice(0, 16), fin: (ev.endStr || ev.startStr || '').slice(0, 16),
    });
    setModal(true);
  }
  function cerrarModal() { setModal(false); setPregBorrar(false); }
  /* ── ux-navegacion-v1 ── */
  useCapa('ev', modal && (EV_ID || 'nuevo'), { nivel: 3, cerrar: cerrarModal });
  useCapa('dia', !!dia, { nivel: 3, cerrar: cierraDia });
  useEffect(() => { ajustaHistorial(); }, []);
  useSinGuardar(modal && JSON.stringify(form) !== formIni, { capa: 'ev', nota: 'Los datos del evento que capturaste no se han guardado.' });
  const cancelaModal = async () => { if (await puedeSalir('ev')) cerrarModal(); };
  const campo = (k) => (e) => { const v = e.target.value; setForm((f) => ({ ...f, [k]: v })); };
  function tocaTec(id, on) { setForm((f) => ({ ...f, tecs: on ? [...f.tecs.filter((x) => x !== id), id] : f.tecs.filter((x) => x !== id) })); }

  function guardarEvento() {
    const titulo = (form.titulo || '').trim();
    if (!titulo) { if (tituloRef.current) tituloRef.current.focus(); return; }
    /* los técnicos van en el orden de la lista, como querySelectorAll('#evTecnico input:checked') */
    const tecsOrden = tecnicos.map((p) => p.id).filter((id) => form.tecs.includes(id));
    const datos = {
      titulo, tipo: form.tipo, estatus: form.estatus,
      fechaInicio: form.inicio || isoLocal(),
      fechaFin: form.fin || form.inicio || isoLocal(),
      idCliente: form.idCliente, idTecnico: tecsOrden.join(','),
      descripcion: form.notas,
    };
    setCapa(true);
    const ok = () => { cerrarModal(); CAL.current.refetchEvents(); setCapa(false); };
    const mal = (e) => { setCapa(false); aviso(msg(e)); };
    if (EV_ID) api('actualizarEvento', TOKEN, EV_ID, datos).then(ok, mal);
    else api('crearEvento', TOKEN, datos).then(ok, mal);
  }
  function eliminarEvento() {
    if (!EV_ID) return;
    setPregBorrar(false); setCapa(true);
    api('eliminarEvento', TOKEN, EV_ID).then(
      () => { cerrarModal(); CAL.current.refetchEvents(); setCapa(false); },
      (e) => { setCapa(false); aviso(msg(e)); });
  }

  useEffect(() => { h.current = { abrirNuevo, abrirEditar, verDia, pantallaCompleta, aviso }; });

  /* ── FullCalendar (mismas opciones que producción) ── */
  useEffect(() => {
    if (!listo || !calEl.current) return undefined;
    const M = MONITOR;
    const cal = new Calendar(calEl.current, {
      locale: 'es',
      initialView: 'dayGridMonth',
      headerToolbar: {
        left: 'prev,next today',
        center: 'title',
        right: (M ? 'pantalla ' : '') + 'dayGridMonth,timeGridWeek,listWeek',
      },
      customButtons: { pantalla: { text: '⛶ Pantalla completa', click: () => h.current.pantallaCompleta() } },
      buttonText: { today: 'Hoy', month: 'Mes', week: 'Semana', list: 'Lista' },
      height: M ? '100%' : 'auto',
      dayMaxEvents: M ? true : false,
      eventDisplay: M ? 'block' : 'auto',
      moreLinkText: (n) => '+' + n + ' más',
      moreLinkClick: (a) => { if (M) { h.current.verDia(a.date); return 'none'; } return 'popover'; },
      eventContent: (a) => {
        if (!M) {
          const q = a.event.extendedProps || {}; /* calendario-cliente-v1 */
          return { html: (a.timeText && a.view.type.indexOf('list') < 0 ? '<b>' + esc(a.timeText) + '</b> ' : '') + esc(a.event.title) + (q.cliente ? ' <span class="evCli">· ' + esc(q.cliente) + '</span>' : '') };
        }
        const p = a.event.extendedProps || {}, t = p.tecnicoNombre || p.tecnicos || '';
        return { html: '<div class="evM">' + (a.timeText ? '<b>' + esc(a.timeText) + '</b> ' : '') + esc(a.event.title) + (p.cliente ? ' <span class="evCli">· ' + esc(p.cliente) + '</span>' : '') + (t ? ' · <span class="tec">' + esc(t) + '</span>' : '') + '</div>' };
      },
      editable: !M,
      selectable: !M,
      firstDay: 1,
      nowIndicator: true,
      eventTimeFormat: { hour: '2-digit', minute: '2-digit', meridiem: false },

      events: (info, ok, err) => {
        api('eventosCalendario', TOKEN, info.startStr, info.endStr).then((evs) => {
          ok((evs || []).map((e) => ({
            id: String(e.id), title: e.titulo,
            start: e.fechaInicio, end: e.fechaFin,
            color: COLORES[e.tipo] || '#888',
            extendedProps: e,
          })));
        }, err);
      },

      dateClick: (info) => { if (M) { h.current.verDia(info.date); return; } h.current.abrirNuevo(info.dateStr); },
      eventClick: (info) => { if (M) { h.current.verDia(info.event.start); return; } h.current.abrirEditar(info.event); },

      eventDrop: (info) => {
        const ev = info.event;
        api('actualizarEvento', TOKEN, parseInt(ev.id, 10), { fechaInicio: ev.startStr, fechaFin: ev.endStr || ev.startStr })
          .then(() => {}, (e) => { info.revert(); h.current.aviso(msg(e)); });
      },
      eventResize: (info) => {
        const ev = info.event;
        api('actualizarEvento', TOKEN, parseInt(ev.id, 10), { fechaFin: ev.endStr })
          .then(() => {}, (e) => { info.revert(); h.current.aviso(msg(e)); });
      },
    });
    cal.render();
    CAL.current = cal;
    const reloj = M ? setInterval(() => cal.refetchEvents(), 120000) : null;   /* el monitor se actualiza solo */
    return () => { if (reloj) clearInterval(reloj); cal.destroy(); CAL.current = null; };
  }, [listo, MONITOR]);   // eslint-disable-line react-hooks/exhaustive-deps

  const tecnicos = PERSONAL.filter((p) => p.estatus === 'Activo' && String(p.accesosJson || '').indexOf('"solo"') < 0);
  const opcCli = CLIENTES.map((c) => ({ v: c.id, t: c.nombre }));

  return (
    <PortalCtx.Provider value={portal}>
      <div className={'cal' + (MONITOR ? ' monitor' : '')}>
        <div className="principal">
          <header className="cabecera">
            <BotonMenu />
            <div className="cabCal" style={{ flex: 1, border: 'none', padding: '0 0 0 12px' }}>
              <span className="titulo">📅 Calendario</span>
              <div className="leyendaCal">
                {TIPOS.map((t) => <div key={t} className="leyCal"><div className="leyDot" style={{ background: COLORES[t] }} />{t}</div>)}
              </div>
            </div>
            <button type="button" className="btn pri" onClick={() => abrirNuevo()}>+ Nuevo evento</button>
            {/* Solo en modo Monitor (ahí no hay menú lateral); fuera de él el tema se cambia desde el menú */}
            {MONITOR && <button type="button" className="btn sec" id="btnTemaMon" onClick={cambiaTema} title="Cambiar entre claro y oscuro">{osc ? '☀️' : '🌙'}</button>}
            {MONITOR && <button type="button" className="btn sec" id="btnSalirMon" onClick={salir}>Salir</button>}
          </header>

          <main className="lienzo" style={{ padding: 20 }}>
            <div id="cal" ref={calEl} />
          </main>
        </div>

        {/* Día ampliado (monitor, solo lectura) */}
        {dia && (
          <div className="ovCal" id="ovDia" onClick={(e) => { if (e.target === e.currentTarget) cierraDia(); }}>
            <div className="modalDia">
              <div className="hdr"><h3 id="diaTit">{dia.tit}</h3><span className="cnt" id="diaCnt">{dia.cnt}</span><button type="button" className="btn sec" onClick={cierraDia}>✕ Cerrar</button></div>
              <div className="cuerpo" id="diaLista">
                {dia.evs.length ? dia.evs.map((e) => (
                  <div key={e.id} className="diaEv" style={{ '--c': e.c }}>
                    <div className="hr">{e.hr}</div>
                    <div>
                      <div className="tt"><span className="tipo">{e.tipo}</span>{e.title} <span className="est">{e.estatus}</span></div>
                      <div className="meta">
                        {e.t ? <span>Técnico: <b>{e.t}</b></span> : <span>Técnico: <b>sin asignar</b></span>}
                        {e.cliente && <span>Cliente: <b>{e.cliente}</b></span>}
                      </div>
                      {e.descripcion && <div className="nota">{e.descripcion}</div>}
                    </div>
                  </div>
                )) : <div className="diaVacio">No hay nada programado este día.</div>}
              </div>
            </div>
          </div>
        )}

        {/* Ventana crear/editar evento */}
        <div className={'ovCal' + (modal ? '' : ' oculta')} id="ovEvento">
          <div className="modalCal">
            <div className="mhdrCal">
              <h3 id="mTitulo">{EV_ID ? 'Editar evento' : 'Nuevo evento'}</h3>
              <button type="button" className="btn sec" onClick={cancelaModal} style={{ padding: '5px 10px', fontSize: 13 }}>✕</button>
            </div>
            <div className="mbdyCal">
              <div className="campoCal">
                <label htmlFor="evTitulo">Título</label>
                <input id="evTitulo" ref={tituloRef} type="text" placeholder="Ej: Instalación CCTV Condocasa" value={form.titulo}
                  onChange={(e) => { const v = may(e.target.value); setForm((f) => ({ ...f, titulo: v })); }} />
              </div>
              <div className="fila2Cal">
                <div className="campoCal">
                  <label htmlFor="evTipo">Tipo</label>
                  <select id="evTipo" value={form.tipo} onChange={campo('tipo')}>{TIPOS.map((t) => <option key={t}>{t}</option>)}</select>
                </div>
                <div className="campoCal">
                  <label htmlFor="evEstatus">Estatus</label>
                  <select id="evEstatus" value={form.estatus} onChange={campo('estatus')}>{ESTATUS.map((t) => <option key={t}>{t}</option>)}</select>
                </div>
              </div>
              <div className="fila2Cal">
                <div className="campoCal">
                  <label htmlFor="evInicio">Fecha inicio</label>
                  <input id="evInicio" type="datetime-local" value={form.inicio} onChange={campo('inicio')} />
                </div>
                <div className="campoCal">
                  <label htmlFor="evFin">Fecha fin</label>
                  <input id="evFin" type="datetime-local" value={form.fin} onChange={campo('fin')} />
                </div>
              </div>
              <div className="campoCal">
                <label htmlFor="evCliente">Cliente</label>
                <Pred id="evCliente" opciones={opcCli} value={form.idCliente} ph="— Sin cliente —" onChange={(v) => setForm((f) => ({ ...f, idCliente: v }))} />
              </div>
              <div className="campoCal">
                <label>Técnico(s)</label>
                <div id="evTecnico" className="tecChecks">
                  {tecnicos.map((p) => {
                    const on = form.tecs.includes(p.id);
                    return (
                      <label key={p.id} className={'tecChk' + (on ? ' on' : '')}>
                        <input type="checkbox" value={p.id} checked={on} onChange={(e) => tocaTec(p.id, e.target.checked)} /> {p.nombre}
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="campoCal">
                <label htmlFor="evNotas">Notas</label>
                <textarea id="evNotas" placeholder="Dirección, observaciones, equipo necesario…" value={form.notas}
                  onChange={(e) => { const v = may(e.target.value); setForm((f) => ({ ...f, notas: v })); }} />
              </div>
            </div>
            {pregBorrar ? (
              <div className="mftrCal confirmaCal" role="alert">
                <span className="preg">¿Eliminar este evento?</span>
                <button type="button" className="btn sec" onClick={() => setPregBorrar(false)}>Cancelar</button>
                <button type="button" className="btn pri borraCal" onClick={eliminarEvento}>🗑 Sí, eliminar</button>
              </div>
            ) : (
              <div className="mftrCal">
                <button type="button" className="btn sec" id="btnEliminar" onClick={() => setPregBorrar(true)}
                  style={{ display: EV_ID ? undefined : 'none', color: 'var(--rojo)', marginRight: 'auto' }}>🗑 Eliminar</button>
                <button type="button" className="btn sec" onClick={cancelaModal}>Cancelar</button>
                <button type="button" className="btn pri" onClick={guardarEvento}>Guardar</button>
              </div>
            )}
          </div>
        </div>

        {(capa || expirada) && (
          <div className="capa" id="capa">
            {expirada ? <>
              <p style={{ fontWeight: 800, color: 'var(--texto)' }}>Tu sesión terminó</p>
              <p>Inicia sesión de nuevo para continuar.</p>
              <button type="button" className="btn pri" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
            </> : <><div className="giro" /><p>Cargando…</p></>}
          </div>
        )}

        {/* Avisos flotantes (rapidos-v1 y permisos-fase2-v1) */}
        {permAviso && (
          <div className="odPermAviso" role="alert">
            <div><div style={{ flex: 1 }}>{permAviso}</div><button type="button" aria-label="Cerrar" onClick={() => setPermAviso(null)}>×</button></div>
          </div>
        )}
        {avisos.length > 0 && (
          <div className="odAvisos">
            {avisos.map((a) => (
              <div key={a.id} role="alert" className={'odAviso ' + a.k + (a.ver ? ' ver' : '')}>
                <div style={{ flex: 1 }}>{a.m}</div>
                <button type="button" aria-label="Cerrar" onClick={() => quitaAviso(a.id)}>×</button>
              </div>
            ))}
          </div>
        )}
        <div ref={setPortal} />
      </div>
    </PortalCtx.Provider>
  );
}
