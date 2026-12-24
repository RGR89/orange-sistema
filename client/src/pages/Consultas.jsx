/* ═══════════ Consultas (React) ═══════════
   Copia fiel de public/consultas.html con todos sus parches: cuatro pestañas (Reportes de servicio,
   Órdenes de entrada, Órdenes de salida y Cotizaciones / Proyectos — consultas-cotizaciones-v1), las
   órdenes AGRUPADAS por folio, buscador sin acentos (String.prototype.sa de predictivo.js), filtros con
   conteo, ficha a la derecha, exportar a CSV lo que se está viendo, descarga del PDF de la orden y del
   Excel SAT de la cotización (consultas-excel-sat-v1, solo con permiso de precios), anulación de órdenes
   (el admin anula; almacén pide anular y el admin autoriza o rechaza) y eliminación de reportes
   (reportes-eliminar-v1: el admin elimina y restaura; quien no es admin pide eliminar con motivo),
   con el botón 🛎️ Solicitudes para el admin. Las llamadas al servidor son EXACTAMENTE las de producción.
   Diferencias a propósito: sin alert/confirm/prompt (avisos y preguntas dentro de la pantalla) y sin
   botón de tema (lo maneja el menú de la SPA). En producción Consultas no tiene botones que abran otras
   pantallas, así que no hay ligas a /app/... que cambiar. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, setToken, urlConToken } from '../api';
import './Consultas.css';
import { BotonMenu } from '../shell';
import { Th, useOrden } from '../orden';   /* orden-columnas-v1 */
import { ajustaHistorial, capaGuardada, useCapa } from '../navegacion';   /* ux-navegacion-v1 */
import { ModalBorrar } from '../seguridad';   /* eliminar-seguro-v1 */
import EtiquetasEntrada from './EtiquetasEntrada';   /* etiquetas-entradas-v1 */

/* String.prototype.sa() de predictivo.js: minúsculas sin acentos */
const sa = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const msg = (e) => (e && e.message ? e.message : String(e || 'Error'));
const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
/* cotizacion-moneda-v2 */
function fm(v, m) { return m === 'USD' ? new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'USD' }).format(v) : pesos.format(v); }
/* Lo que se escribe entra en MAYÚSCULAS, como en producción (gas-shim mayusculas-todo; el buscador no). */
function up(e) {
  const t = e.target, v = t.value, u = v.toUpperCase();
  if (u !== v) { const s = t.selectionStart, en = t.selectionEnd; t.value = u; try { t.setSelectionRange(s, en); } catch { /* sin selección */ } }
  return u;
}

/* Los minutos se guardan como minutos y se enseñan como h:mm. */
function horas(min) {
  if (min == null) return '';
  const h = Math.floor(min / 60), m = min % 60;
  return h + ':' + (m < 10 ? '0' : '') + m;
}
function dia(f) {
  const s = String(f || '').slice(0, 10);
  const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!p) return s;
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return (+p[3]) + ' ' + MES[(+p[2]) - 1] + ' ' + p[1].slice(2);
}

const PILL_ROJA = { background: 'rgba(180,72,63,.12)', color: 'var(--rojo)' };
const EST_COT = { Autorizada: 'ok', Enviada: 'info', Borrador: 'gris', Rechazada: 'mal', Cancelada: 'mal' };
const PillCot = ({ e }) => <span className={'pill ' + (EST_COT[e] || 'gris')}>{e || '—'}</span>;

/* ── Definición de cada sección: columnas, filtros y cómo se busca (igual que SECCIONES de producción) ── */
function secciones(D, st, o) {
  const S = {
    reportes: {
      lista: () => (st.FILTRO === 'eliminados' ? D.reportesEl : D.reportes),
      buscar: 'Buscar por folio, cliente, técnico o proyecto…',
      columnas: () => (<tr><Th o={o} k="folio">Folio</Th><Th o={o} k="fecha" className="ocultaChico">Fecha</Th><Th o={o} k="cliente">Cliente</Th>
        <Th o={o} k="tecnico" className="ocultaMini">Técnico</Th><Th o={o} k="tipo" className="ocultaMini">Tipo</Th>
        <Th o={o} k="horas" className="num">Horas</Th><Th o={o} k="mat" className="num ocultaChico">Mat.</Th></tr>),
      fila: (r) => (<>
        <td><span className="folio">{r.folio}</span>
          {r.conAdicional && <>{' '}<span className="pill ojo">adicional</span></>}
          {!r.tienePdf && <>{' '}<span className="pill gris">sin PDF</span></>}
          {!!r.fotos && <>{' '}<span className="pill info">{r.fotos} foto(s)</span></>}
          {st.FILTRO === 'eliminados' && <>{' '}<span className="pill" style={PILL_ROJA}>ELIMINADO</span></>}
          <div className="sub2">{r.proyecto || r.estatus || ''}</div></td>
        <td className="fecha ocultaChico">{dia(r.fecha)}</td>
        <td>{r.cliente}</td>
        <td className="ocultaMini">{r.tecnico}</td>
        <td className="ocultaMini">{r.tipo}</td>
        <td className="num">{r.minutos != null ? horas(r.minutos) : '—'}</td>
        <td className="num ocultaChico">{r.materiales || '—'}</td>
      </>),
      orden: { folio: (r) => r.folio, fecha: [(r) => r.fecha, 'fecha'], cliente: (r) => r.cliente, tecnico: (r) => r.tecnico, tipo: (r) => r.tipo, horas: [(r) => r.minutos, 'num'], mat: [(r) => r.materiales || null, 'num'] },
      clave: (r) => r.folio,
      texto: (r) => [r.folio, r.cliente, r.tecnico, r.tipo, r.proyecto].join(' '),
      filtros: () => {
        const a = D.reportes;   /* los conteos son siempre de los reportes vigentes */
        return [
          ['todos', 'Todos', a.length],
          ['instalacion', 'Instalación', a.filter((r) => /instal/i.test(r.tipo)).length],
          ['servicio', 'Servicio', a.filter((r) => /servic/i.test(r.tipo)).length],
          ['adicional', 'Con adicional', a.filter((r) => r.conAdicional).length],
          ['conHoras', 'Con horas', a.filter((r) => r.minutos != null).length],
          ['sinPdf', 'Sin PDF', a.filter((r) => !r.tienePdf).length],
        ].concat(st.ES_ADMIN ? [['eliminados', 'Eliminados', D.reportesEl.length]] : []);
      },
      pasa: (r, f) => {
        if (f === 'eliminados') return true;
        if (f === 'instalacion') return /instal/i.test(r.tipo);
        if (f === 'servicio') return /servic/i.test(r.tipo);
        if (f === 'adicional') return !!r.conAdicional;
        if (f === 'conHoras') return r.minutos != null;
        if (f === 'sinPdf') return !r.tienePdf;
        return true;
      },
      csv: (a) => [['Folio', 'Fecha', 'Cliente', 'Tecnico', 'Tipo', 'Proyecto', 'Minutos', 'Materiales', 'PDF', 'Fotos']]
        .concat(a.map((r) => [r.folio, r.fecha, r.cliente, r.tecnico, r.tipo, r.proyecto,
          r.minutos == null ? '' : r.minutos, r.materiales, r.tienePdf ? 'si' : 'no', r.fotos])),
    },

    entradas: {
      lista: () => D.entradas,
      buscar: 'Buscar por orden, proveedor o quien registró…',
      columnas: () => (<tr><Th o={o} k="orden">Orden</Th><Th o={o} k="fecha" className="ocultaChico">Fecha</Th><Th o={o} k="cliente">Proveedor</Th>
        <Th o={o} k="rengl" className="num">Rengl.</Th><Th o={o} k="piezas" className="num ocultaMini">Piezas</Th>
        <Th o={o} k="registro" className="ocultaChico">Registró</Th></tr>),
      fila: (o) => (<>
        <td><span className="folio">{o.orden}</span>
          {o.sinCosto > 0 && <>{' '}<span className="pill ojo">{o.sinCosto} sin costo</span></>}
          {o.anulada && <>{' '}<span className="pill" style={PILL_ROJA}>ANULADA</span></>}</td>
        <td className="fecha ocultaChico">{dia(o.fecha)}</td>
        <td>{o.contraparte || '—'}</td>
        <td className="num">{o.renglones}</td>
        <td className="num ocultaMini">{o.piezas}</td>
        <td className="ocultaChico">{o.registro}</td>
      </>),
      orden: { orden: (o) => o.orden, fecha: [(o) => o.fecha, 'fecha'], cliente: (o) => o.contraparte, rengl: [(o) => o.renglones, 'num'], piezas: [(o) => o.piezas, 'num'], registro: (o) => o.registro },
      clave: (o) => o.orden,
      texto: (o) => [o.orden, o.contraparte, o.registro].join(' '),
      filtros: (a) => {
        const f = [['todos', 'Todas', a.length]];
        /* El filtro de costo solo aparece si el usuario puede ver costos. */
        if (st.VE_PRECIOS) f.push(['sinCosto', 'Sin costo', a.filter((o) => o.sinCosto > 0).length]);
        f.push(['varias', 'De 2 o más renglones', a.filter((o) => o.renglones > 1).length]);
        return f;
      },
      pasa: (o, f) => {
        if (f === 'sinCosto') return o.sinCosto > 0;
        if (f === 'varias') return o.renglones > 1;
        return true;
      },
      csv: (a) => [['Orden', 'Fecha', 'Proveedor', 'Renglones', 'Piezas', 'SinCosto', 'Registro']]
        .concat(a.map((o) => [o.orden, o.fecha, o.contraparte, o.renglones, o.piezas, o.sinCosto == null ? '' : o.sinCosto, o.registro])),
    },

    salidas: {
      lista: () => D.salidas,
      buscar: 'Buscar por orden, cliente, proyecto o quien registró…',
      columnas: () => (<tr><Th o={o} k="orden">Orden</Th><Th o={o} k="fecha" className="ocultaChico">Fecha</Th><Th o={o} k="cliente">Cliente</Th>
        <Th o={o} k="proyecto" className="ocultaMini">Proyecto</Th><Th o={o} k="rengl" className="num">Rengl.</Th>
        <Th o={o} k="piezas" className="num ocultaMini">Piezas</Th></tr>),
      fila: (o) => (<>
        <td><span className="folio">{o.orden}</span>{o.anulada && <>{' '}<span className="pill" style={PILL_ROJA}>ANULADA</span></>}</td>
        <td className="fecha ocultaChico">{dia(o.fecha)}</td>
        <td>{o.contraparte || '—'}</td>
        <td className="ocultaMini">{o.proyecto || '—'}</td>
        <td className="num">{o.renglones}</td>
        <td className="num ocultaMini">{o.piezas}</td>
      </>),
      orden: { orden: (o) => o.orden, fecha: [(o) => o.fecha, 'fecha'], cliente: (o) => o.contraparte, rengl: [(o) => o.renglones, 'num'], piezas: [(o) => o.piezas, 'num'], proyecto: (o) => o.proyecto },
      clave: (o) => o.orden,
      texto: (o) => [o.orden, o.contraparte, o.proyecto, o.registro].join(' '),
      filtros: (a) => [
        ['todos', 'Todas', a.length],
        ['conProyecto', 'Ligadas a proyecto', a.filter((o) => !!o.proyecto).length],
        ['sinProyecto', 'Sin proyecto', a.filter((o) => !o.proyecto).length],
      ],
      pasa: (o, f) => {
        if (f === 'conProyecto') return !!o.proyecto;
        if (f === 'sinProyecto') return !o.proyecto;
        return true;
      },
      csv: (a) => [['Orden', 'Fecha', 'Cliente', 'Proyecto', 'Renglones', 'Piezas', 'Registro']]
        .concat(a.map((o) => [o.orden, o.fecha, o.contraparte, o.proyecto, o.renglones, o.piezas, o.registro])),
    },

    /* consultas-cotizaciones-v1: sección Cotizaciones / Proyectos */
    cotizaciones: {
      lista: () => D.cot,
      buscar: 'Buscar por folio, cliente, descripción o proyecto…',
      columnas: () => (<tr><Th o={o} k="folio">Cotización</Th><Th o={o} k="fecha" className="ocultaChico">Fecha</Th><Th o={o} k="cliente">Cliente</Th><Th o={o} k="desc" className="ocultaMini">Descripción</Th>
        <Th o={o} k="proyecto" className="ocultaMini">Proyecto</Th>{st.COT_PRECIOS && <Th o={o} k="total" className="num ocultaChico">Total</Th>}</tr>),
      fila: (c) => (<>
        <td><span className="folio">{c.id}</span>{' '}<PillCot e={c.estatus} /></td>
        <td className="fecha ocultaChico">{dia(c.fecha)}</td>
        <td>{c.cliente || '—'}</td>
        <td className="ocultaMini">{c.descripcion || '—'}</td>
        <td className="ocultaMini">{c.idProyecto ? <><span className="folio">{c.idProyecto}</span><div className="sub2">{c.proyecto}</div></> : '—'}</td>
        {st.COT_PRECIOS && <td className="num ocultaChico">{c.total != null ? fm(c.total, c.moneda) : ''}</td>}
      </>),
      orden: { folio: (c) => c.id, fecha: [(c) => c.fecha, 'fecha'], cliente: (c) => c.cliente, desc: (c) => c.descripcion, proyecto: (c) => c.idProyecto, total: [(c) => c.total, 'num'] },
      clave: (c) => c.id,
      texto: (c) => [c.id, c.cliente, c.descripcion, c.idProyecto, c.proyecto, c.estatus].join(' '),
      filtros: (a) => {
        const n = (f) => a.filter((c) => S.cotizaciones.pasa(c, f)).length;
        return [['todos', 'Todas', n('todos')], ['Autorizada', 'Autorizadas', n('Autorizada')], ['Enviada', 'Enviadas', n('Enviada')],
          ['Borrador', 'Borrador', n('Borrador')], ['conProyecto', 'Con proyecto', n('conProyecto')], ['Cancelada', 'Canceladas', n('Cancelada')]];
      },
      pasa: (c, f) => {
        if (f === 'todos') return c.estatus !== 'Cancelada';
        if (f === 'conProyecto') return !!c.idProyecto && c.estatus !== 'Cancelada';
        return c.estatus === f;
      },
      csv: (a) => [['Cotizacion', 'Fecha', 'Cliente', 'Descripcion', 'Estatus', 'Proyecto', 'Nombre proyecto'].concat(st.COT_PRECIOS ? ['Total'] : [])]
        .concat(a.map((c) => [c.id, c.fecha, c.cliente, c.descripcion, c.estatus, c.idProyecto, c.proyecto].concat(st.COT_PRECIOS ? [c.total == null ? '' : c.total] : []))),
    },
  };
  return S;
}

export default function Consultas() {
  const TOKEN = getToken();
  const navigate = useNavigate();
  const [, setVer] = useState(0);
  const render = useCallback(() => setVer((v) => v + 1), []);

  /* Estado de la pantalla: las mismas variables que producción, en un objeto que no cambia de identidad. */
  const [st] = useState(() => ({
    D: { reportes: [], reportesEl: [], entradas: [], salidas: [], cot: [] },
    COT_PRECIOS: false, VE_PRECIOS: false, SEC: 'reportes', FILTRO: 'todos', ELEGIDO: '',
    ES_ADMIN: false, SOLIC_PEND: 0, ORDEN_ACT: null, REP_ACT: null,
    q: '', nCot: '0', cargado: false,
    ficha: { k: 'vacia' },   /* vacia | cargando | error | reporte | orden | cot */
    satGenerando: false,
  }));

  const [capa, setCapa] = useState('Cargando consultas…');
  const [falla, setFalla] = useState('');
  const [expirada, setExpirada] = useState(false);
  const [solic, setSolic] = useState(null);   /* lista de solicitudes pendientes (admin) */
  const [aviso, setAviso] = useState(null);
  const [etqOrden, setEtqOrden] = useState(null);   /* etiquetas-entradas-v1 */
  const tAviso = useRef(null);
  const avisa = useCallback((texto, mal = true) => {
    setAviso({ texto, mal }); clearTimeout(tAviso.current);
    tAviso.current = setTimeout(() => setAviso(null), 8000);
  }, []);
  const srvErr = useCallback((e) => avisa(msg(e)), [avisa]);
  /* Preguntas (en producción confirm() y prompt()): { titulo, texto, okTxt, peligro, motivo: {etiqueta, obligatorio, falta} } */
  const [pregunta, setPregunta] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [motivoErr, setMotivoErr] = useState('');
  const preguntar = useCallback((opc) => new Promise((res) => { setMotivo(''); setMotivoErr(''); setPregunta({ ...opc, res }); }), []);
  function responde(ok) {
    const p = pregunta; if (!p) return;
    if (ok && p.motivo && p.motivo.obligatorio && !motivo.trim()) { setMotivoErr(p.motivo.falta || 'Escribe el motivo.'); return; }
    setPregunta(null);
    p.res(ok ? (p.motivo ? { motivo } : true) : null);
  }

  const ord = useOrden();
  const envRef = useRef(null), wrapRef = useRef(null);

  const S = secciones(st.D, st, ord);
  const sec = () => S[st.SEC];

  /* ── Lista ── */
  function visibles() {
    const s = sec(), q = sa(st.q).trim();
    return ord.aplica(s.lista(), s.orden).filter((r) => {
      if (!s.pasa(r, st.FILTRO)) return false;
      if (!q) return true;
      return sa(s.texto(r)).indexOf(q) >= 0;
    });
  }

  /* ── Ficha ── */
  function elegir(id) {
    st.ELEGIDO = id;
    st.ficha = { k: 'cargando' };
    render();
    const mal = (e) => { if (st.ELEGIDO !== id) return; st.ficha = { k: 'error', texto: msg(e) }; render(); };
    if (st.SEC === 'reportes') {
      api('detalleReporte', TOKEN, id).then((r) => {
        if (!r || r.folio !== st.ELEGIDO) return;   /* llegó tarde: ya eligieron otro */
        st.REP_ACT = r; st.ficha = { k: 'reporte', r }; render();
      }, mal);
    } else if (st.SEC === 'cotizaciones') {
      api('detalleCotizacionConsulta', TOKEN, id).then((r) => {
        if (!r || r.id !== st.ELEGIDO) return;
        st.ficha = { k: 'cot', r }; render();
      }, mal);
    } else {
      api('detalleOrden', TOKEN, st.SEC, id).then((o) => {
        if (!o || o.orden !== st.ELEGIDO) return;
        st.ORDEN_ACT = o; st.ficha = { k: 'orden', o }; render();
      }, mal);
    }
  }

  /* ── Pestañas ── */
  function verSeccion(s) {
    st.SEC = s; st.FILTRO = 'todos'; st.ELEGIDO = ''; ord.limpia();
    st.q = '';
    st.ficha = { k: 'vacia' };
    render();
  }

  /* ── ux-navegacion-v1: sección, ficha y ventanas en el historial ── */
  const [borra, setBorra] = useState(null);   /* eliminar-seguro-v1: { titulo, texto, boton, conMotivo, on(motivo) } */
  useCapa('consec', st.SEC !== 'reportes' && st.SEC, { nivel: 1, cerrar: () => verSeccion('reportes'), reabrir: (s) => verSeccion(s) });
  useCapa('conel', st.ELEGIDO, { nivel: 2, cerrar: () => { st.ELEGIDO = ''; st.ficha = { k: 'vacia' }; render(); }, reabrir: (id) => elegir(id) });
  useCapa('consol', !!solic, { nivel: 3, cerrar: () => setSolic(null) });
  useCapa('conpreg', !!pregunta, { nivel: 4, cerrar: () => responde(false) });

  /* ── Carga ── */
  function cargaCot() {
    api('consultasCotizaciones', TOKEN).then((r) => {
      st.D.cot = (r && r.cotizaciones) || []; st.COT_PRECIOS = !!(r && r.vePrecios);
      st.nCot = String(st.D.cot.filter((c) => c.estatus !== 'Cancelada').length);
      render();
    }, () => { st.nCot = '—'; render(); });
  }
  function pinta(d) {
    st.D = { reportes: d.reportes || [], reportesEl: d.reportesEliminados || [], entradas: d.entradas || [], salidas: d.salidas || [], cot: st.D.cot || [] };
    st.VE_PRECIOS = !!d.vePrecios;
    st.ES_ADMIN = !!d.esAdmin; st.SOLIC_PEND = d.solicitudesPendientes || 0;
    st.cargado = true;
    cargaCot();
    if (!st.restaurado) {   /* al recargar o volver de otro módulo, regresa a lo que estaba abierto */
      st.restaurado = true;
      const s0 = capaGuardada('consec') || 'reportes', e0 = capaGuardada('conel');
      verSeccion(S[s0] ? s0 : 'reportes');
      if (e0) elegir(e0); else ajustaHistorial();
    } else verSeccion(st.SEC);
    setCapa('');
  }
  function cargar() {
    setFalla(''); setCapa('Cargando consultas…');
    api('consultasResumen', TOKEN).then(pinta, (e) => { setCapa(''); setFalla(msg(e)); });
  }

  useEffect(() => {
    if (!TOKEN) { setCapa(''); setExpirada(true); return undefined; }
    api('getSesion', TOKEN).then((res) => {
      if (!res || res.error || !res.usuario) { setCapa(''); setExpirada(true); return; }
      cargar();
    }, () => { setCapa(''); setExpirada(true); });
    return () => clearTimeout(tAviso.current);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  /* El degradado del borde derecho avisa que la tabla sigue (avisaDesliz) */
  useEffect(() => {
    const e = envRef.current, w = wrapRef.current; if (!e || !w) return undefined;
    const hay = () => e.classList.toggle('hayMas', w.scrollWidth - w.clientWidth - w.scrollLeft > 4);
    w.addEventListener('scroll', hay); window.addEventListener('resize', hay); hay();
    return () => { w.removeEventListener('scroll', hay); window.removeEventListener('resize', hay); };
  });

  /* ── Exportar lo que se está viendo ── */
  function exportar() {
    const filas = sec().csv(visibles());
    const cel = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    /* El BOM va porque sin él Excel en Windows abre los acentos como ├í. */
    const csv = '﻿' + filas.map((f) => f.map(cel).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'consultas-' + st.SEC + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  }

  /* consultas-excel-sat-v1 */
  function bajaSat(id) {
    st.satGenerando = true; render();
    api('excelCotizacionConsulta', TOKEN, id).then((r) => { st.satGenerando = false; render(); window.location.href = r.url; },
      (e) => { st.satGenerando = false; render(); avisa('No se pudo generar: ' + msg(e)); });
  }

  /* ── Acciones de anulación ── */
  function recargarYReabrir(orden) {
    const reabrir = orden || st.ELEGIDO;
    const s = st.SEC;
    api('consultasResumen', TOKEN).then((d) => {
      pinta(d);
      if (reabrir && s !== 'reportes') { st.SEC = s; st.ELEGIDO = reabrir; verSeccion(s); elegir(reabrir); }
    }, () => cargar());
  }
  function anularActual() {
    const o = st.ORDEN_ACT; if (!o) return;
    setBorra({ titulo: '¿Anular la orden ' + o.orden + '?', texto: 'Sus materiales dejarán de contar en el inventario.', boton: 'Anular orden',
      conMotivo: 'Motivo de la anulación (opcional)', on: (motivo2) => api('anularOrden', TOKEN, o.tipo, o.orden, motivo2 || '').then((x) => {
      setBorra(null);
      if (x.negativos && x.negativos.length) {
        avisa('Orden anulada. Aviso: ' + x.negativos.length + ' material(es) quedaron en negativo:\n' +
          x.negativos.map((n) => '· ' + n.nombre + ' (' + n.stock + ')').join('\n'), false);
      }
      recargarYReabrir(o.orden);
    }) });
  }
  async function solicitarActual() {
    const o = st.ORDEN_ACT; if (!o) return;
    const r = await preguntar({ titulo: 'Solicitar anulación de ' + o.orden, texto: '¿Por qué quieres anular la orden ' + o.orden + '? Se enviará al administrador.',
      okTxt: 'Enviar solicitud', motivo: { etiqueta: 'Motivo' } });
    if (!r) return;
    api('anularOrden', TOKEN, o.tipo, o.orden, r.motivo || '').then((x) => {
      avisa(x.yaExistia ? 'Ya había una solicitud pendiente para esta orden.' : 'Solicitud enviada. Un administrador la revisará.', false);
      recargarYReabrir(o.orden);
    }, srvErr);
  }
  async function resolver(idSolicitud, aprobar) {
    const hecho = (r) => { setSolic(null); recargarYReabrir(r.orden || (st.ORDEN_ACT ? st.ORDEN_ACT.orden : '')); };
    if (aprobar) {
      setBorra({ titulo: '¿Autorizar la anulación?', texto: 'Los materiales dejarán de contar en el inventario.', boton: 'Autorizar anulación',
        on: () => api('resolverAnulacion', TOKEN, idSolicitud, true).then((r) => { setBorra(null); hecho(r); }) });
      return;
    }
    const ok = await preguntar({ titulo: '¿Rechazar esta solicitud de anulación?', texto: '', okTxt: 'Rechazar' });
    if (!ok) return;
    api('resolverAnulacion', TOKEN, idSolicitud, false).then(hecho, srvErr);
  }

  /* ── Eliminar reportes (reportes-eliminar-v1) ── */
  function recargaRep(folio) {
    api('consultasResumen', TOKEN).then((d) => {
      pinta(d); verSeccion('reportes');
      if (folio) { st.ELEGIDO = folio; elegir(folio); }
    }, () => cargar());
  }
  function eliminarRepActual() {
    const r = st.REP_ACT; if (!r) return;
    setBorra({ titulo: '¿Eliminar el reporte ' + r.folio + '?', texto: 'Dejará de contar en proyectos y materiales. No se borra: podrás restaurarlo.', boton: 'Eliminar reporte',
      conMotivo: 'Motivo de la eliminación (opcional)', on: (motivo2) => api('eliminarReporte', TOKEN, r.folio, motivo2).then(() => { setBorra(null); recargaRep(r.folio); }) });
  }
  async function solicitarRepActual() {
    const r = st.REP_ACT; if (!r) return;
    const x = await preguntar({ titulo: 'Solicitar eliminación de ' + r.folio, texto: '¿Por qué quieres eliminar el reporte ' + r.folio + '? Se enviará al administrador.',
      okTxt: 'Enviar solicitud', motivo: { etiqueta: 'Motivo', obligatorio: true, falta: 'Escribe el motivo para pedir la eliminación.' } });
    if (!x) return;
    api('eliminarReporte', TOKEN, r.folio, x.motivo).then((y) => {
      avisa(y && y.yaExistia ? 'Ya había una solicitud pendiente para este reporte.' : 'Solicitud enviada. Un administrador la revisará.', false);
      recargaRep(r.folio);
    }, srvErr);
  }
  async function restaurarRepActual() {
    const r = st.REP_ACT; if (!r) return;
    const ok = await preguntar({ titulo: '¿Restaurar el reporte ' + r.folio + '?', texto: 'Volverá a contar en proyectos y materiales.', okTxt: 'Restaurar' });
    if (!ok) return;
    api('restaurarReporte', TOKEN, r.folio).then(() => recargaRep(r.folio), srvErr);
  }
  async function resolverRep(idSolicitud, aprobar) {
    const hecho = (x) => { setSolic(null); recargaRep((x && x.folio) || (st.REP_ACT ? st.REP_ACT.folio : '')); };
    if (aprobar) {
      setBorra({ titulo: '¿Autorizar la eliminación del reporte?', texto: 'Dejará de contar en proyectos y materiales (podrás restaurarlo).', boton: 'Autorizar eliminación',
        on: () => api('resolverAnulacion', TOKEN, idSolicitud, true).then((x) => { setBorra(null); hecho(x); }) });
      return;
    }
    const ok = await preguntar({ titulo: '¿Rechazar esta solicitud de eliminación?', texto: '', okTxt: 'Rechazar' });
    if (!ok) return;
    api('resolverAnulacion', TOKEN, idSolicitud, false).then(hecho, srvErr);
  }

  /* ── Solicitudes pendientes (admin) ── */
  function verSolicitudes() {
    api('solicitudesAnulacion', TOKEN).then((l) => setSolic(l || []), srvErr);
  }

  /* ═══════ Fichas ═══════ */
  function fichaReporte(r) {
    const sp = r.solicitudPendiente;
    return (<>
      <div className="fichaTop">
        <div className="nom">{r.folio} · {r.tipo || 'Servicio'}</div>
        <div className="meta">{dia(r.fecha)} · {r.cliente}{r.proyecto ? <><br />{r.proyecto}</> : null}</div>
        {r.minutos != null && <>
          <div className="gran">{r.horaInicio} <small>→ {r.horaFin}</small></div>
          <div className="meta">{horas(r.minutos)} en sitio</div>
        </>}
        <div className="etiquetas">
          {r.urlPdf ? <span className="pill ok">con PDF</span> : <span className="pill gris">sin PDF</span>}
          {r.estatus ? <span className="pill info">{r.estatus}</span> : null}
        </div>
      </div>
      <dl className="desglose">
        <dt>Técnico</dt><dd>{r.tecnico}</dd>
        {r.fechaInstalacion ? <><dt>Fecha de instalación</dt><dd>{dia(r.fechaInstalacion)}</dd></> : null}
        <dt>Dirección</dt>{r.direccion ? <dd>{r.direccion}</dd> : <dd className="apagado">sin capturar</dd>}
        <dt>Fotos</dt>{r.fotos.length ? <dd>{r.fotos.length}</dd> : <dd className="apagado">ninguna</dd>}
      </dl>
      {r.materiales.length ? <>
        <div className="subtitulo">Material usado · {r.materiales.length}</div>
        <div className="listaReng">
          {r.materiales.map((m, i) => (
            <div className="reng" key={i}><div className="d"><b>{m.material}</b><span>{m.id}</span>{' '}
              {m.adicional > 0 ? <span className="pill ojo">adicional {m.adicional}</span> : null}</div>
              <div className="q">{m.cantidad}<em>{m.unidad}</em></div></div>))}
        </div>
      </> : <>
        <div className="subtitulo">Material usado</div>
        <div className="parrafo" style={{ borderTop: 'none', color: 'var(--texto-3)' }}>Sin material capturado.</div>
      </>}
      {r.descripcion ? <><div className="subtitulo">Descripción del trabajo</div>
        <div className="parrafo" style={{ borderTop: 'none' }}>{r.descripcion}</div></> : null}
      {r.fotos.length ? <><div className="subtitulo">Fotos</div><div className="fotos">
        {r.fotos.map((f, i) => <a key={i} href={urlConToken(f)} target="_blank" rel="noopener noreferrer">
          <img src={urlConToken(f)} alt={'Foto del reporte ' + r.folio} loading="lazy" /></a>)}
      </div></> : (r.ligaFotosVieja ? <div className="accionesFicha">
        <a className="btn sec" href={r.ligaFotosVieja} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', display: 'inline-block' }}>Fotos en Drive</a></div> : null)}
      {r.urlPdf ? <div className="accionesFicha">
        <a className="btn pri" href={urlConToken(r.urlPdf)} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', display: 'inline-block' }}>Abrir PDF</a></div> : null}
      {r.eliminado ? <>
        <div className="subtitulo">Eliminación</div>
        <div className="parrafo" style={{ borderTop: 'none', color: 'var(--rojo)' }}><b>Reporte eliminado</b>
          {r.eliminadoPor ? ' · solicitó ' + r.eliminadoPor : ''}{r.eliminadoFecha ? ' · ' + dia(r.eliminadoFecha) : ''}
          {r.motivoEliminacion ? <><br />Motivo: {r.motivoEliminacion}</> : null}
          <br /><span style={{ color: 'var(--texto-3)' }}>No cuenta en proyectos ni en materiales. El PDF y las fotos se conservan.</span></div>
        {r.esAdmin ? <div className="accionesFicha"><button type="button" className="btn sec" onClick={restaurarRepActual}>Restaurar reporte</button></div> : null}
      </> : sp ? <>
        <div className="subtitulo">Solicitud de eliminación</div>
        <div className="parrafo" style={{ borderTop: 'none' }}>Solicitada por <b>{sp.quien}</b>
          {sp.fecha ? ' · ' + dia(sp.fecha) : ''}{sp.motivo ? <><br />Motivo: {sp.motivo}</> : null}</div>
        {r.esAdmin ? <div className="accionesFicha">
          <button type="button" className="btn pri" onClick={() => resolverRep(sp.id, true)}>Autorizar eliminación</button>
          <button type="button" className="btn sec" onClick={() => resolverRep(sp.id, false)}>Rechazar</button></div> : null}
      </> : r.puedeEliminar ? <div className="accionesFicha">
        {r.esAdmin
          ? <button type="button" className="btn sec" style={{ color: 'var(--rojo)' }} onClick={eliminarRepActual}>Eliminar reporte</button>
          : <button type="button" className="btn sec" onClick={solicitarRepActual}>Solicitar eliminación</button>}
      </div> : null}
    </>);
  }

  function fichaOrden(o) {
    const sp = o.solicitudPendiente;
    return (<>
      <div className="fichaTop">
        <div className="nom">{o.orden}</div>
        <div className="meta">{dia(o.fecha)} · {o.contraparte || '—'}</div>
        <div className="gran">{o.renglones.length} <small>renglón(es)</small></div>
        {o.anulada ? <div className="etiquetas"><span className="pill" style={PILL_ROJA}>ANULADA</span></div>
          : (sp ? <div className="etiquetas"><span className="pill" style={{ background: 'rgba(150,110,50,.13)', color: 'var(--ambar)' }}>Anulación solicitada</span></div> : null)}
      </div>
      <div className="accionesFicha"><a className="btn sec" href={urlConToken('/descargar/orden/' + o.tipo + '/' + encodeURIComponent(o.orden))} target="_blank" rel="noopener noreferrer">⬇ Descargar PDF</a>
        {o.tipo === 'entradas' && <button type="button" className="btn sec" onClick={() => setEtqOrden(o.orden)}>🖨 Imprimir etiquetas</button>}</div>
      <dl className="desglose">
        <dt>{o.etiquetaContraparte}</dt><dd>{o.contraparte || '—'}</dd>
        <dt>Registró</dt><dd>{o.registro || '—'}</dd>
        {o.proyecto ? <><dt>Proyecto</dt><dd>{o.proyecto}</dd></> : null}
        {o.total != null ? <><dt>Total</dt><dd>{pesos.format(o.total)}</dd></> : null}
      </dl>
      <div className="subtitulo">Materiales</div>
      <div className="listaReng">
        {o.renglones.map((m, i) => (
          <div className="reng" key={i}><div className="d"><b>{m.material}</b><span>{m.id}</span>{' '}
            {(m.costo != null && m.costo > 0) ? <span>{pesos.format(m.costo)} c/u</span> : (m.costo === 0 ? <span className="pill ojo">sin costo</span> : null)}</div>
            <div className="q">{m.cantidad}<em>{m.unidad}</em></div></div>))}
      </div>
      {o.notas ? <><div className="subtitulo">Notas</div><div className="parrafo" style={{ borderTop: 'none' }}>{o.notas}</div></> : null}
      {o.anulada ? <>
        <div className="subtitulo">Anulación</div>
        <div className="parrafo" style={{ borderTop: 'none', color: 'var(--rojo)' }}><b>Orden anulada</b>
          {o.anuladaPor ? ' por ' + o.anuladaPor : ''}{o.anuladaFecha ? ' · ' + dia(o.anuladaFecha) : ''}
          {o.motivoAnulacion ? <><br />Motivo: {o.motivoAnulacion}</> : null}</div>
      </> : sp ? <>
        <div className="subtitulo">Solicitud de anulación</div>
        <div className="parrafo" style={{ borderTop: 'none' }}>Solicitada por <b>{sp.quien}</b>
          {sp.fecha ? ' · ' + dia(sp.fecha) : ''}{sp.motivo ? <><br />Motivo: {sp.motivo}</> : null}</div>
        {o.esAdmin ? <div className="accionesFicha">
          <button type="button" className="btn pri" onClick={() => resolver(sp.id, true)}>Autorizar anulación</button>
          <button type="button" className="btn sec" onClick={() => resolver(sp.id, false)}>Rechazar</button></div> : null}
      </> : o.puedeAnular ? <div className="accionesFicha">
        {o.esAdmin
          ? <button type="button" className="btn sec" onClick={anularActual}>Anular orden</button>
          : <button type="button" className="btn sec" onClick={solicitarActual}>Solicitar anulación</button>}
      </div> : null}
    </>);
  }

  function fichaCot(r) {
    const p = r.proyecto;
    return (<>
      <div className="fichaTop"><div className="nom">{r.id}</div>
        <div className="meta">{dia(r.fecha)} · {r.cliente || '—'}</div>
        {r.total != null ? <div className="gran">{fm(r.total, r.moneda)} <small>total con IVA</small></div> : null}
        <div className="etiquetas"><PillCot e={r.estatus} /></div></div>
      <dl className="desglose">
        <dt>Descripción</dt><dd>{r.descripcion || '—'}</dd>
        {r.atencion ? <><dt>Atención</dt><dd>{r.atencion}</dd></> : null}
        {r.ciudad ? <><dt>Ciudad</dt><dd>{r.ciudad}</dd></> : null}
      </dl>
      {p ? <>
        <div className="subtitulo">Proyecto</div>
        <dl className="desglose">
          <dt>Folio</dt><dd><span className="folio">{p.id}</span> {p.nombre}</dd>
          <dt>Estatus</dt><dd>{p.estatus || '—'}</dd>
          {p.responsable ? <><dt>Responsable</dt><dd>{p.responsable}</dd></> : null}
          {p.fechaInicio ? <><dt>Inicio</dt><dd>{dia(p.fechaInicio)}{p.fechaFin ? ' → ' + dia(p.fechaFin) : ''}</dd></> : null}
          <dt>Cotizaciones</dt><dd>{p.cotizaciones.map((c, i) => <span key={c.id}>{i ? ', ' : ''}<span className="folio">{c.id}</span></span>)}</dd>
          <dt>Reportes de servicio</dt><dd>{p.reportes}{p.minutos != null ? ' · ' + horas(p.minutos) + ' h' : ''}</dd>
        </dl>
      </> : <>
        <div className="subtitulo">Proyecto</div>
        <div className="parrafo" style={{ borderTop: 'none' }}>Esta cotización todavía no tiene proyecto (se crea al autorizarla).</div>
      </>}
      {/* consultas-sin-partidas-v1 · consultas-excel-sat-v1 */}
      {r.vePrecios ? <div className="accionesFicha"><button type="button" className="btn sec" disabled={st.satGenerando} onClick={() => bajaSat(r.id)}>
        {st.satGenerando ? 'Generando…' : '⬇ Descargar Excel'}</button></div> : null}
    </>);
  }

  function ficha() {
    const f = st.ficha;
    if (f.k === 'cargando') return <div className="sinElegir">Cargando…</div>;
    if (f.k === 'error') return <div className="sinElegir"><span className="ic">⚠️</span>{f.texto}</div>;
    if (f.k === 'reporte') return fichaReporte(f.r);
    if (f.k === 'orden') return fichaOrden(f.o);
    if (f.k === 'cot') return fichaCot(f.r);
    const q = st.SEC === 'reportes' ? 'un reporte' : (st.SEC === 'cotizaciones' ? 'una cotización' : 'una orden');
    return <div className="sinElegir"><span className="ic">◧</span>Elige {q} de la lista para ver el detalle.</div>;
  }

  /* ═══════ Pantalla ═══════ */
  const s = sec();
  const arr = st.cargado ? visibles() : [];
  const total = s.lista().length;
  const nombre = st.SEC === 'reportes' ? 'reportes' : (st.SEC === 'cotizaciones' ? 'cotizaciones' : 'órdenes');
  const bajada = !st.cargado ? 'Cargando…' : (arr.length === total ? total + ' ' + nombre : arr.length + ' de ' + total + ' ' + nombre);
  const PESTANAS = [
    ['reportes', 'Reportes de servicio', st.D.reportes.length],
    ['entradas', 'Órdenes de entrada', st.D.entradas.length],
    ['salidas', 'Órdenes de salida', st.D.salidas.length],
    ['cotizaciones', 'Cotizaciones / Proyectos', st.nCot],
  ];

  return (
    <div className="cons">
      <div className="principal">
        <header className="cabecera">
          <BotonMenu />
          <div>
            <div className="titulo">Consultas</div>
            <div className="bajada">{bajada}</div>
          </div>
          <div className="acciones">
            <button type="button" className="btn sec" onClick={cargar}>↻<span className="rotulo"> Actualizar</span></button>
            {st.ES_ADMIN && st.SOLIC_PEND > 0 &&
              <button type="button" className="btn sec" title={st.SOLIC_PEND + ' solicitud(es) pendiente(s)'} onClick={verSolicitudes}>🛎️<span className="rotulo"> Solicitudes ({st.SOLIC_PEND})</span></button>}
            <button type="button" className="btn sec" onClick={exportar}>⇩<span className="rotulo"> Exportar</span></button>
          </div>
        </header>

        <div className="pestanas" role="tablist">
          {PESTANAS.map(([k, t, n]) => (
            <button key={k} type="button" className="pestana" role="tab" aria-selected={st.SEC === k} onClick={() => verSeccion(k)}>
              {t}<span className="n">{n}</span></button>))}
        </div>

        <main className="lienzo">
          <div className="conFicha">
            <div className="tarjeta" style={{ marginBottom: 0 }}>
              <div className="buscador">
                <span className="lupa">⌕</span>
                <input id="q" type="text" autoComplete="off" placeholder={s.buscar} value={st.q}
                  onChange={(e) => { st.q = e.target.value; render(); }} />
              </div>
              <div className="filtros">
                {s.filtros(s.lista()).map((d) => (
                  <button key={d[0]} type="button" className="filtro" aria-pressed={st.FILTRO === d[0]}
                    onClick={() => { st.FILTRO = d[0]; render(); }}>{d[1]}<span className="n">{d[2]}</span></button>))}
              </div>
              <div className="listaDoc conDesliz" ref={envRef}>
                <div className="tablaWrap" ref={wrapRef}>
                  <table>
                    <thead>{s.columnas()}</thead>
                    <tbody>
                      {!arr.length
                        ? <tr><td colSpan={7}><div className="vacio"><b>Nada coincide</b>Prueba con otra palabra o quita el filtro.</div></td></tr>
                        : arr.map((r) => {
                          const id = s.clave(r);
                          return <tr key={id} className={'clic' + (id === st.ELEGIDO ? ' elegido' : '')} data-id={id} onClick={() => elegir(id)}>{s.fila(r)}</tr>;
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="tarjeta ficha" style={{ marginBottom: 0 }}>{ficha()}</div>
          </div>
        </main>
      </div>

      {(capa || falla || expirada) && (
        <div className="capa">
          {expirada ? <>
            <p style={{ fontWeight: 800, color: 'var(--texto)' }}>Tu sesión terminó</p>
            <p>Inicia sesión de nuevo para continuar.</p>
            <button type="button" className="btn pri" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
          </> : falla ? <>
            <p style={{ fontWeight: 800, color: 'var(--texto)' }}>No se pudo cargar</p>
            <p>{falla}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn sec" onClick={cargar}>Reintentar</button>
              {/sin acceso|no tienes acceso|no tienes permiso/i.test(falla) && <button type="button" className="btn pri" onClick={() => navigate('/')}>Volver al tablero</button>}
            </div>
          </> : <><div className="giro" /><p>{capa}</p></>}
        </div>
      )}

      {solic && (
        <div className="ovSolic" onClick={(e) => { if (e.target === e.currentTarget) setSolic(null); }}>
          <div className="caja">
            <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--linea)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <b style={{ fontSize: 15 }}>Solicitudes de anulación y eliminación</b>
              <button type="button" className="btn sec" onClick={() => setSolic(null)}>Cerrar</button>
            </div>
            <div style={{ padding: '12px 18px' }}>
              {!solic.length ? <p style={{ color: 'var(--texto-3)' }}>No hay solicitudes pendientes.</p>
                : solic.map((x) => {
                  const fn = x.tipo === 'reportes' ? resolverRep : resolver;
                  return (
                    <div key={x.id} style={{ border: '1px solid var(--linea)', borderRadius: 10, padding: 12, marginBottom: 10 }}>
                      <div><b>{x.orden}</b> · {x.tipo === 'reportes' ? 'Reporte' : (x.tipo === 'entradas' ? 'Entrada' : 'Salida')}
                        {' · '}{x.renglones}{x.tipo === 'reportes' ? ' material(es)' : ' renglón(es)'}</div>
                      <div style={{ fontSize: 12, color: 'var(--texto-3)', margin: '4px 0' }}>Solicitó {x.solicita}
                        {x.fecha ? ' · ' + dia(x.fecha) : ''}{x.motivo ? <><br />Motivo: {x.motivo}</> : null}</div>
                      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                        <button type="button" className="btn pri" onClick={() => fn(x.id, true)}>Autorizar</button>
                        <button type="button" className="btn sec" onClick={() => fn(x.id, false)}>Rechazar</button>
                      </div>
                    </div>);
                })}
            </div>
          </div>
        </div>
      )}

      {pregunta && (
        <div className="preg" onClick={(e) => { if (e.target === e.currentTarget) responde(false); }}>
          <div className="pregCaja" role="dialog" aria-modal="true" onKeyDown={(e) => { if (e.key === 'Escape') responde(false); }}>
            <div className="pt">{pregunta.titulo}</div>
            {pregunta.texto ? <div className="px">{pregunta.texto}</div> : null}
            {pregunta.motivo ? <div>
              <label htmlFor="consMotivo">{pregunta.motivo.etiqueta}</label>
              <textarea id="consMotivo" autoFocus value={motivo} onChange={(e) => { setMotivo(up(e)); setMotivoErr(''); }} />
              {motivoErr ? <div className="err">{motivoErr}</div> : null}
            </div> : null}
            <div className="pb">
              <button type="button" className="btn sec" onClick={() => responde(false)}>Cancelar</button>
              <button type="button" className={'btn ' + (pregunta.peligro ? 'peligro' : 'pri')} autoFocus={!pregunta.motivo}
                onClick={() => responde(true)}>{pregunta.okTxt || 'Aceptar'}</button>
            </div>
          </div>
        </div>
      )}

      {aviso && <div className={'consAviso' + (aviso.mal ? ' mal' : '')} role="alert" onClick={() => setAviso(null)}>{aviso.texto}</div>}
      {borra && <ModalBorrar titulo={borra.titulo} boton={borra.boton} motivo={borra.conMotivo ? { etiqueta: borra.conMotivo } : undefined}
        onConfirmar={borra.on} onCerrar={() => setBorra(null)}>{borra.texto}</ModalBorrar>}
      {etqOrden && <EtiquetasEntrada token={TOKEN} orden={etqOrden} onCerrar={() => setEtqOrden(null)} />}
    </div>
  );
}
