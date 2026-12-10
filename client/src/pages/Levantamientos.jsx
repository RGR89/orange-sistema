/* ═══════════ Levantamientos (React) — levantamientos-v1 ═══════════
   Módulo nuevo: prospectos y visitas de obra, con su carpeta en el NAS.
   - Lista a la izquierda (buscador sin acentos, filtros por estatus con conteo y por persona) y ficha a la derecha;
     en celular, una u otra con botón para volver. ?id=LEV-001 abre la ficha.
   - Ficha: datos generales, estatus y responsable en un clic, notas técnicas, requerimientos, bitácora y el gestor de la
     subcarpeta Levantamiento del NAS: subir (arrastrar o botón, varios a la vez), galería con vista ampliada, visor de PDF
     dentro de la app y descarga directa de DWG/DXF y lo demás.
   - "Generar cotización" abre /app/cotizaciones?lev=LEV-001 (el cotizador lo llena y lo liga al guardar); si ya tiene,
     liga directa a /app/cotizaciones?id=COT-XXXX.
   - Sin alert/confirm/prompt: avisos en recuadro y preguntas en ventana dentro de la pantalla.
   Servidor: modules/levantamientos.js (api lev*, POST /subir/levantamiento/:id, GET /descargar/levantamiento/:id/:archivo). */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, urlConToken } from '../api';
import './Levantamientos.css';
import { BotonMenu, BotonTema } from '../shell';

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
const esOtro = (a) => !['imagen', 'pdf', 'plano'].includes(a.tipo);
const FORM_VACIO = { idCliente: '', cliente: '', obra: '', direccion: '', ciudad: '', contacto: '', telefono: '', correo: '', asignadoA: '', fechaVisita: '', horaVisita: '', requerimientos: '', notas: '' };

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
  const [pestArch, setPestArch] = useState('todo');
  const [subidas, setSubidas] = useState([]);
  const [encima, setEncima] = useState(false);
  const [borrar, setBorrar] = useState('');       /* nombre del archivo a confirmar */
  const [nota, setNota] = useState('');
  const [nasElegir, setNasElegir] = useState(null); /* opciones de carpeta del cliente */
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

  const ponUrl = (id) => {
    try { window.history.replaceState(null, '', window.location.pathname + (id ? '?id=' + encodeURIComponent(id) : '')); } catch { /* sin historial */ }
  };
  const abrir = useCallback(async (id, opc = {}) => {
    setSel(id); ponUrl(id); setBorrar(''); setNota(''); setNasElegir(null);
    if (!opc.mismo) { setF(null); setPestArch('todo'); }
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
        if (qid) abrir(qid.toUpperCase());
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
  const lista = useMemo(() => base.filter((l) => !fEst || l.estatus === fEst), [base, fEst]);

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
    setForm({ modo: 'alta', d: { ...FORM_VACIO }, err: '', guardando: false });
  }
  function editar() {
    const l = F.lev;
    setForm({ modo: 'editar', err: '', guardando: false, d: { idCliente: l.idCliente, cliente: l.cliente, obra: l.obra, direccion: l.direccion, ciudad: l.ciudad,
      contacto: l.contacto, telefono: l.telefono, correo: l.correo, asignadoA: l.asignadoA, fechaVisita: l.fechaVisita, horaVisita: l.horaVisita,
      requerimientos: l.requerimientos, notas: l.notas } });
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
        setSel(r.lev.id); ponUrl(r.lev.id); setF(r); alDetalle(r); setPestArch('todo');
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
    if (a.tipo === 'pdf') { setVisor({ lista: [a], i: 0, pdf: true }); return; }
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

  /* ═══════════ pantalla ═══════════ */
  const puedeEditar = !!(D && D.nivel >= 2);
  const conFicha = !!sel;

  return (
    <div className="lev">
      <header className="cabecera">
        <BotonMenu />
        <div style={{ minWidth: 0 }}>
          <div className="titulo">Levantamientos</div>
          <div className="bajada">Prospectos y visitas de obra · planos, fotos y PDFs en la carpeta del NAS</div>
        </div>
        <div className="acciones">
          <BotonTema />
          {puedeEditar && <button type="button" className="btn pri" onClick={nuevo} title="Nuevo levantamiento" aria-label="Nuevo levantamiento">＋<span className="rotulo"> Nuevo levantamiento</span></button>}
        </div>
      </header>

      <main className="lienzo">
        {errCarga && <div className="tarjeta"><div className="vacio"><span className="ic">🔒</span><b>No se pudo abrir Levantamientos</b>{errCarga}</div></div>}
        {D && (
          <div className={'maestro' + (conFicha ? ' conFicha' : '')}>
            {/* ── Lista ── */}
            <div className="colLista">
              <div className="tarjeta">
                <div className="buscador">
                  <span className="lupa">🔍</span>
                  <input type="search" placeholder="Buscar folio, obra, cliente, contacto…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
                </div>
                <div className="filtros" role="group" aria-label="Estatus">
                  <button type="button" className="filtro" aria-pressed={!fEst} onClick={() => setFEst('')}>Todos<span className="n">{base.length}</span></button>
                  {D.estatus.map((e) => (
                    <button type="button" key={e} className="filtro" aria-pressed={fEst === e} onClick={() => setFEst(fEst === e ? '' : e)}>{e}<span className="n">{conteo[e] || 0}</span></button>
                  ))}
                </div>
                <div className="filaSel">
                  <label htmlFor="levPer">Persona</label>
                  <select id="levPer" value={fPer} onChange={(e) => setFPer(e.target.value)}>
                    <option value="">Todos los responsables y vendedores</option>
                    <option value="__mios">Míos (asignados o dados de alta por mí)</option>
                    <option value="__sin">Sin responsable asignado</option>
                    {personasFiltro.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                  </select>
                </div>
                <div className="items">
                  {!lista.length && (
                    <div className="vacio"><span className="ic">📐</span>
                      {LEVS.length ? <><b>Sin resultados</b>Prueba con otra búsqueda o quita los filtros.</> : <><b>Aún no hay levantamientos</b>{puedeEditar ? 'Da de alta el primero con «Nuevo levantamiento».' : 'Cuando te asignen uno aparecerá aquí.'}</>}
                    </div>
                  )}
                  {lista.map((l) => (
                    <button type="button" key={l.id} className={'item' + (sel === l.id ? ' sel' : '')} onClick={() => abrir(l.id)}>
                      <div className="l1"><span className="folio">{l.id}</span><span className="crece" /><Estatus e={l.estatus} /></div>
                      <div className="obra">{l.obra}</div>
                      <div className="cli">{l.cliente}{l.esProspecto && <> · <span className="pill pros">Prospecto</span></>}</div>
                      <div className="l3">
                        <span>👤 {l.asignadoNombre || 'Sin responsable'}</span>
                        {l.fechaVisita && <span>📅 {dia(l.fechaVisita)}{l.horaVisita ? ' ' + l.horaVisita : ''}</span>}
                        {l.cotizacionId && <span>🧾 {l.cotizacionId}</span>}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* ── Ficha ── */}
            <div className="colFicha">
              {!sel && (
                <div className="tarjeta"><div className="vacio" style={{ padding: '60px 20px' }}><span className="ic">👈</span><b>Elige un levantamiento</b>Su ficha, archivos del NAS y bitácora aparecen aquí.</div></div>
              )}
              {sel && !F && (
                <div className="tarjeta"><div className="vacio" style={{ padding: '60px 20px' }}>{fichaCargando ? <><div className="giro" style={{ margin: '0 auto 10px' }} />Abriendo {sel}…</> : <><b>No se pudo abrir {sel}</b></>}</div></div>
              )}
              {F && F.lev.id === sel && Ficha()}
            </div>
          </div>
        )}
      </main>

      {form && <FormLev form={form} setForm={setForm} D={D} guardar={guardarForm} />}
      {pregunta && (
        <div className="levVelo arriba" onClick={(e) => { if (e.target === e.currentTarget) setPregunta(null); }}>
          <div className="ventana chica" role="dialog" aria-modal="true">
            <div className="vCab"><h3>Confirmar</h3></div>
            <div className="vCuerpo" style={{ fontSize: 13.5 }}>{pregunta.texto}</div>
            <div className="vPie">
              <button type="button" className="btn" onClick={() => setPregunta(null)}>Cancelar</button>
              <button type="button" className={'btn ' + (pregunta.peligro ? 'peligro lleno' : 'pri')} onClick={() => { const a = pregunta.accion; setPregunta(null); a(); }}>{pregunta.si || 'Aceptar'}</button>
            </div>
          </div>
        </div>
      )}
      {visor && Visor()}
      {toast && <div className={'levToast' + (toast.mal ? ' mal' : '')} onClick={() => setToast(null)} role="status">{toast.contenido}</div>}
      {capa && <div className="capa"><div className="caja"><div className="giro" /><p>{capa}</p></div></div>}
    </div>
  );

  /* ═══════════ piezas (funciones internas: ven el estado del componente) ═══════════ */
  function Ficha() {
    const l = F.lev, P = F.puede || {};
    const nas = F.nas || {};
    const pasos = D.estatus;
    return (
      <>
        <section className="tarjeta">
          <div className="fichaCab">
            <button type="button" className="btn chico soloChico" onClick={() => { setSel(null); setF(null); ponUrl(''); }}>← Lista</button>
            <div className="crece">
              <div className="meta"><span className="folio">{l.id}</span><Estatus e={l.estatus} />{l.esProspecto && <span className="pill pros">Prospecto</span>}</div>
              <div className="nom">{l.obra}</div>
              <div className="meta">{l.cliente}{l.idCliente ? ' · ' + l.idCliente : ''}</div>
            </div>
            <div className="acc">
              {P.editar && <button type="button" className="btn" onClick={editar}>✎<span className="rotulo"> Editar datos</span></button>}
              {l.cotizacionId
                ? (D.puedeCotizar ? <button type="button" className="btn pri" onClick={generarCotizacion}>🧾 Abrir {l.cotizacionId}</button> : <span className="pill ok">{l.cotizacionId}</span>)
                : P.cotizar && <button type="button" className="btn pri" onClick={generarCotizacion} title="Abre el cotizador con los datos de este levantamiento">🧾 Generar cotización</button>}
            </div>
          </div>
          {(F.cotizacion || F.proyecto) && (
            <div className="ligaCot">
              {F.cotizacion && <span>🧾 Cotización <b>{F.cotizacion.id}</b> · <span className={'pill ' + (F.cotizacion.estatus === 'Autorizada' ? 'ok' : 'gris')}>{F.cotizacion.estatus}</span></span>}
              {F.proyecto && <span>🏗️ Proyecto <b>{F.proyecto.id}</b> · {F.proyecto.estatus}</span>}
              <span className="crece" />
              {F.cotizacion && D.puedeCotizar && <button type="button" className="btn chico" onClick={() => navigate('/cotizaciones?id=' + encodeURIComponent(F.cotizacion.id))}>Ver cotización</button>}
              {F.proyecto && <button type="button" className="btn chico" onClick={() => navigate('/proyectos?id=' + encodeURIComponent(F.proyecto.id))}>Ver proyecto</button>}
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

        <section className="tarjeta">
          <div className="tarjCab"><h2>🗂️ Archivos del levantamiento</h2><span className="crece" />
            {nas.existe && <button type="button" className="btnIc" title="Volver a leer la carpeta" onClick={() => abrir(l.id, { mismo: true })}>⟳</button>}
          </div>
          <div className="sub">Planos, fotos, PDFs y DWG en la subcarpeta <b>{nas.sub || 'Levantamiento'}</b> del NAS.</div>
          {!nas.montado && <div className="aviso mal">⚠️ <div>El NAS no está disponible en este momento. Los archivos se verán cuando vuelva.</div></div>}
          {nas.montado && !l.rutaNas && !nasElegir && (
            <div className="aviso">🗂️ <div style={{ flex: 1 }}>Este levantamiento aún no tiene carpeta en el NAS.{P.editar ? ' Elige la carpeta del cliente para crearla.' : ' Pide a Ventas que la cree.'}
              {P.editar && <div style={{ marginTop: 8 }}><button type="button" className="btn pri chico" onClick={abrirElegir}>Crear carpeta en el NAS</button></div>}</div></div>
          )}
          {nas.montado && l.rutaNas && !nas.existe && <div className="aviso mal">⚠️ <div>No encuentro la carpeta <b>{l.rutaNas}</b> en el NAS (¿la movieron o renombraron?).</div></div>}
          {nasElegir && ElegirCarpeta()}
          {F.errorNas && <div className="aviso mal">⚠️ <div>{F.errorNas}</div></div>}
          {nas.existe && (
            <>
              <div className="ruta"><span>{nas.rutaWin}\{nas.sub}</span><button type="button" className="btnIc" title="Copiar ruta" onClick={() => copiaRuta(nas.rutaWin + '\\' + nas.sub)}>⧉</button></div>
              {P.subir && (
                <div className={'zona' + (encima ? ' encima' : '')} role="button" tabIndex={0}
                  onClick={() => inputArch.current && inputArch.current.click()}
                  onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && inputArch.current) { e.preventDefault(); inputArch.current.click(); } }}
                  onDragOver={(e) => { e.preventDefault(); setEncima(true); }} onDragLeave={() => setEncima(false)}
                  onDrop={(e) => { e.preventDefault(); setEncima(false); subir(e.dataTransfer.files); }}>
                  <span className="ic">⬆️</span><b>Arrastra aquí fotos, PDFs, planos DWG/DXF o Excel</b><br />o toca para elegirlos (varios a la vez)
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

        <section className="tarjeta">
          <div className="tarjCab"><h2>📝 Bitácora del levantamiento</h2></div>
          {P.anotar && (
            <div className="anotar">
              <textarea placeholder="Anota lo que se vio en campo, acuerdos con el cliente, pendientes…" value={nota} onChange={(e) => setNota(up(e))}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) anota(); }} />
              <button type="button" className="btn pri" disabled={!nota.trim()} onClick={anota}>Anotar</button>
            </div>
          )}
          <ul className="bitacora">
            {!F.bitacora.length && <li className="ayuda">Sin movimientos.</li>}
            {F.bitacora.map((b) => (
              <li key={b.id}>
                <span className={'pt' + (b.tipo === 'nota' ? ' nota' : '')}>{ICONO_BIT[b.tipo] || '•'}</span>
                <div><div className="tx">{b.texto}</div><div className="qn">{b.quien || '—'} · {diaHora(b.fecha)}</div></div>
              </li>
            ))}
          </ul>
        </section>
      </>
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
          <button type="button" className="btn chico" onClick={() => setBorrar('')}>Cancelar</button>
          <button type="button" className="btn chico peligro lleno" onClick={() => borraArchivo(a.nombre)}>Borrar</button>
        </li>
      );
    }
    const ver = a.tipo === 'pdf' || (a.tipo === 'imagen' && a.enLinea);
    return (
      <li className="archivo" key={a.nombre}>
        <span className={'ext ' + a.tipo} title={a.tipo === 'plano' ? 'Plano (se descarga para abrirlo en AutoCAD)' : a.tipo}>{a.ext || '?'}</span>
        <div className="info">
          <div className="nom">{ver ? <button type="button" onClick={() => abrirArchivo(a)}>{a.nombre}</button> : a.nombre}</div>
          <div className="det">{tam(a.tamano)}<span className="ocultaMini"> · {fechaMs(a.fechaMs)}</span>{a.tipo === 'plano' ? ' · plano' : ''}</div>
        </div>
        <div className="ops">
          {ver && <button type="button" className="btnIc" title={a.tipo === 'pdf' ? 'Ver PDF' : 'Ver foto'} onClick={() => abrirArchivo(a)}>👁</button>}
          <a className="btnIc" href={urlBajar(a)} title="Descargar" download>⬇</a>
          {P.borrar && <button type="button" className="btnIc rojo" title="Borrar del NAS" onClick={() => setBorrar(a.nombre)}>🗑</button>}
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
          <button type="button" className="btn" onClick={() => setNasElegir(null)}>Después</button>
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
          <a className="btn chico" href={urlVer(a)} target="_blank" rel="noreferrer">Abrir aparte</a>
          <a className="btn chico" href={urlBajar(a)} download>⬇<span className="rotulo"> Descargar</span></a>
          {F && F.puede && F.puede.borrar && <button type="button" className="btn chico" title="Borrar del NAS" onClick={() => setPregunta({ texto: `¿Borrar ${a.nombre} de la carpeta del NAS? No se puede deshacer.`, si: 'Borrar', peligro: true, accion: () => { setVisor(null); borraArchivo(a.nombre); } })}>🗑</button>}
          <button type="button" className="btn chico" onClick={() => setVisor(null)}>✕<span className="rotulo"> Cerrar</span></button>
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

/* Formulario de alta / edición: componente aparte para que escribir no redibuje la ficha. */
function FormLev({ form, setForm, D, guardar }) {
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
    <div className="levVelo" onMouseDown={(e) => { if (e.target === e.currentTarget && !form.guardando) setForm(null); }}>
      <div className="ventana" role="dialog" aria-modal="true" aria-labelledby="levFormT">
        <div className="vCab"><h3 id="levFormT">{alta ? 'Nuevo levantamiento' : 'Editar ' + (d.obra || 'levantamiento')}</h3>
          <button type="button" className="btnIc" aria-label="Cerrar" onClick={() => setForm(null)}>✕</button></div>
        <div className="vCuerpo">
          {form.err && <div className="err">{form.err}</div>}
          <div className="rejilla">
            <div className="campo ancho predic">
              <label htmlFor="levCli">Cliente o prospecto *</label>
              <input id="levCli" type="text" autoComplete="off" value={d.cliente} placeholder="Busca en el catálogo o escribe el nombre del prospecto"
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
            <div className="campo ancho"><label htmlFor="levObra">Proyecto / obra *</label>
              <input id="levObra" type="text" value={d.obra} placeholder="Ej. CCTV Y CONTROL DE ACCESO CASA LOMAS" onChange={(e) => pon({ obra: up(e) })} />
              {alta && <span className="ayuda">Así se llamará la carpeta de la obra en el NAS (con su consecutivo).</span>}</div>
            <div className="campo ancho"><label htmlFor="levDir">Dirección / ubicación</label>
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
            <div className="campo ancho"><label htmlFor="levReq">Requerimientos</label>
              <textarea id="levReq" value={d.requerimientos} placeholder="Qué pide el cliente: sistemas, cantidades, alcances…" onChange={(e) => pon({ requerimientos: up(e) })} /></div>
            <div className="campo ancho"><label htmlFor="levNot">Notas técnicas</label>
              <textarea id="levNot" value={d.notas} placeholder="Canalizaciones, alturas, energía, rack, red existente…" onChange={(e) => pon({ notas: up(e) })} /></div>
          </div>
        </div>
        <div className="vPie">
          <button type="button" className="btn" onClick={() => setForm(null)} disabled={form.guardando}>Cancelar</button>
          <button type="button" className="btn pri" onClick={guardar} disabled={form.guardando}>{form.guardando ? 'Guardando…' : alta ? 'Dar de alta y crear carpeta' : 'Guardar cambios'}</button>
        </div>
      </div>
    </div>
  );
}
