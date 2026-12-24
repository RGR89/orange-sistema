/* ═══════════ Pólizas (React) ═══════════
   Copia fiel de public/polizas.html con todos sus parches: lista con avisos (toca facturar, factura atrasada,
   pago vencido y reporte mensual pendiente), detalle con condiciones y calendario de cobros (registrar factura
   con XML+PDF, omitir / quitar omisión, pausar / reanudar / terminar), reportes del cliente cubiertos por
   póliza (polizas-e2a-v1), reporte mensual con su captura, borrador, PDF/Excel, marcar enviado y logotipo del
   cliente (polizas-e2b-v1 + polizas-rm-estilo-v1), y alta/edición con el calendario de reglas de factura y
   pago. Las llamadas al servidor son EXACTAMENTE las de producción.
   Diferencias a propósito: sin alert/confirm/prompt (avisos y preguntas dentro de la pantalla), sin botón de
   tema (lo maneja el menú de la SPA) y los botones que iban a /?p=cobranza abren /app/cobranza (con
   ?cuenta=COB-NNN cuando el cobro ya tiene cuenta). */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, setToken, urlConToken } from '../api';
import './Polizas.css';
import { BotonMenu } from '../shell';
import { Th, useOrden } from '../orden';   /* orden-columnas-v1 */
import { ajustaHistorial, capaGuardada, puedeSalir, useCapa, useSinGuardar } from '../navegacion';   /* ux-navegacion-v1 */

const pesosC = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const emsg = (e) => (e && e.message ? e.message : String(e || 'Error'));
/* Lo que se escribe entra en MAYÚSCULAS, como en producción (gas-shim mayusculas-todo-v1). */
function up(e) {
  const t = e.target, v = t.value, u = v.toUpperCase();
  if (u !== v) { const s = t.selectionStart, en = t.selectionEnd; t.value = u; try { t.setSelectionRange(s, en); } catch { /* sin selección */ } }
  return u;
}

const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIA3 = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'], DIAN = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const ORD = ['primer', 'segundo', 'tercer', 'cuarto', 'quinto'];
function P(s) { const a = String(s).split('-'); return { y: +a[0], m: +a[1] - 1, d: +a[2] }; }
function U(s) { const p = P(s); return new Date(Date.UTC(p.y, p.m, p.d)); }
function iso(dt) { return dt.toISOString().slice(0, 10); }
function fmt(s, conAnio) { if (!s) return '—'; const d = U(s); return DIA3[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MES[d.getUTCMonth()].slice(0, 3) + (conAnio === false ? '' : ' ' + d.getUTCFullYear()); }
function fmtL(s) { if (!s) return '—'; const d = U(s); return d.getUTCDate() + ' ' + MES[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); }

function PillEstado({ e }) {
  const k = { Programada: 'gris', 'Toca facturar': 'ojo', 'Factura atrasada': 'mal', 'Por cobrar': 'info', Vencida: 'mal', Pagada: 'ok', Omitida: 'gris', 'En pausa': 'gris' }[e] || 'gris';
  return <span className={'pill ' + k}>{e}</span>;
}
function porPeriodo(p) { return p.cadaMeses === 1 ? 'al mes' : p.cadaMeses === 3 ? 'por trimestre' : p.cadaMeses === 2 ? 'cada 2 meses' : p.cadaMeses === 4 ? 'cada 4 meses' : p.cadaMeses === 6 ? 'por semestre' : 'al año'; }

/* polizas-e2a-v1 */
function pzRepNomMes(k, conAnio) { k = String(k || ''); let m = MES[(+k.slice(5, 7)) - 1] || k; m = m.charAt(0).toUpperCase() + m.slice(1); return conAnio ? m + ' ' + k.slice(0, 4) : m; }
function pzRepFecha(f) { return /^\d{4}-\d{2}-\d{2}/.test(String(f || '')) ? fmt(String(f).slice(0, 10)) : (f || '—'); }
/* polizas-e2b-v1 */
function PzRMPill({ est }) {
  const m = { 'En curso': 'gris', 'Toca enviar': 'ojo', Atrasado: 'mal', 'PDF listo': 'info', Enviado: 'ok' };
  return <span className={'pill ' + (m[est] || 'gris')}>{est}</span>;
}
const EST_RM = ['COMPLETADO', 'PENDIENTE', 'PROGRAMADO', 'EN PROCESO', 'EN SEGUIMIENTO'];

/* ── Calendario de alta/edición: mismas funciones de producción sobre el objeto F ── */
function nthDe(s) {
  const p = P(s), dt = U(s), w = dt.getUTCDay(), last = new Date(Date.UTC(p.y, p.m + 1, 0)).getUTCDate(), rest = last - p.d;
  return { dow: w, n: Math.ceil(p.d / 7), ultimo: rest < 7, penultimo: rest >= 7 && rest < 14, dia: p.d, finde: (w === 0 || w === 6) };
}
function mesesDif(a, b) { const A = P(a), B = P(b); return (B.y - A.y) * 12 + (B.m - A.m); }
function opciones(F, tipo) {
  const s = tipo === 'f' ? F.fecha : F.pago; if (!s) return [];
  const x = nthDe(s), dn = DIAN[x.dow], out = [];
  let off = 0;
  if (tipo === 'p') { off = F.fecha ? mesesDif(F.fecha, F.pago) : 0; if (off < 0 || off > 3) return []; }
  const r = (o, txt) => { if (tipo === 'p') o.mes = off; out.push({ r: o, txt }); };
  const suf = tipo === 'p' ? (off === 0 ? ' del mes de la factura' : off === 1 ? ' del mes siguiente a la factura' : ' de ' + off + ' meses después') : ' del mes';
  if (!x.finde) {
    if (x.ultimo) r({ t: 'dow', dow: x.dow, n: -1 }, 'El último ' + dn + suf);
    if (x.penultimo) r({ t: 'dow', dow: x.dow, n: -2 }, 'El penúltimo ' + dn + suf);
    if (x.n <= 5) r({ t: 'dow', dow: x.dow, n: x.n }, 'El ' + ORD[x.n - 1] + ' ' + dn + suf);
  }
  r({ t: 'dia', dia: x.dia }, tipo === 'f' ? 'El día ' + x.dia + ' (a más tardar; si cae en fin de semana, el día hábil anterior)' : 'A más tardar el día ' + x.dia + suf);
  return out;
}
function selRegla(F, tipo) {
  const ops = opciones(F, tipo), cur = tipo === 'f' ? F.fSel : F.pSel;
  let i = 0;
  if (!cur && F.cadaMeses >= 3) { for (let j = 0; j < ops.length; j++) { if (ops[j].r.t === 'dia') { i = j; break; } } }
  for (let k = 0; k < ops.length; k++) { if (JSON.stringify(ops[k].r) === cur) { i = k; break; } }
  return { ops, i };
}
function reglasActuales(F) {
  const a = selRegla(F, 'f'), b = selRegla(F, 'p');
  if (!a.ops.length || !b.ops.length) return null;
  return { fRegla: a.ops[a.i].r, pRegla: b.ops[b.i].r };
}
function payloadF(F) {
  const r = reglasActuales(F); if (!r) return null;
  return { id: F.id || undefined, idCliente: F.idCliente, concepto: F.concepto, importe: F.importe, ivaPct: F.ivaPct, inicio: F.inicio, cadaMeses: F.cadaMeses, anticipacion: F.anticipacion, notas: F.notas, area: F.area,
    cubre: F.cubre, primeraFactura: F.fecha, fRegla: r.fRegla, pRegla: r.pRegla };
}
function fechaPrimera(d) { return d.primeraFFactura || d.primeraFactura; }

/* Caja de texto que crece con lo escrito (polizas-rm-estilo-v1: crece()) */
function Crece({ value, onChange, rows = 1, placeholder }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const t = ref.current; if (!t) return;
    t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px';
  }, [value]);
  return <textarea ref={ref} className="rmIn" rows={rows} placeholder={placeholder} value={value} onChange={onChange} />;
}

/* Iconos de la barra del reporte mensual (polizas-rm-estilo-v1) */
const IC = {
  guardar: <><path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><path d="M7 3v5h8V3M7 21v-7h10v7" /></>,
  bajar: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  flecha: <path d="M6 9l6 6 6-6" />,
  pdf: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M9 15h6M9 18h4" /></>,
  excel: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M9 13l6 6M15 13l-6 6" /></>,
  enviar: <path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" />,
  ok: <path d="M20 6L9 17l-5-5" />,
  generar: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M12 18v-6M9 15l3 3 3-3" /></>,
};
const Ic = ({ n, c }) => <svg className={'rmIco' + (c ? ' ' + c : '')} viewBox="0 0 24 24">{IC[n]}</svg>;

function leeDataUrl(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
}

/* llave estable para los renglones de TI (no viaja al servidor) */
const LLAVES = new WeakMap();
let _llave = 0;
function llave(o) { if (!LLAVES.has(o)) LLAVES.set(o, 'ti' + (++_llave)); return LLAVES.get(o); }

/* lo que la persona captura en el alta o edición (sin el mes que se está viendo ni el modo del calendario) */
const huellaF = (F) => JSON.stringify([F.idCliente, F.concepto, String(F.importe ?? ''), String(F.ivaPct ?? ''), F.inicio, F.cadaMeses, String(F.anticipacion ?? ''), F.notas || '', F.area || '', F.fecha, F.pago, F.cubre]);

/* orden-columnas-v1 */
const estadoDe = (p) => (p.estatus !== 'Activa' ? p.estatus : (p.proxima ? p.proxima.estado : (p.cobro ? p.cobro.estado : '—')));
const COL_LISTA = {
  cliente: (p) => p.cliente, importe: [(p) => p.importe, 'num'], proxima: [(p) => p.proxima && p.proxima.fFactura, 'fecha'], estado: estadoDe,
  mensual: (p) => (p.reporteMensualPendiente ? p.reporteMensualPendiente.estatus : (p.reporteMensual ? 'Al día' : 'No lleva')),
};

export default function Polizas() {
  const TOKEN = getToken();
  const navigate = useNavigate();
  const [, setVer] = useState(0);
  const render = useCallback(() => setVer((v) => v + 1), []);

  /* Estado de la pantalla: las mismas variables que producción, en un objeto que no cambia de identidad. */
  const ord = useOrden();
  const [st] = useState(() => ({
    LISTA: [], ES_ADMIN: false, HOY: '', DET: null, cargada: false, sinAcceso: false,
    v: 'lista',                 /* lista | det | form | rm */
    cab: null,                  /* encabezado en el alta/edición: { nom, meta } (null = el de la póliza abierta) */
    PZREP: null, pzRepEst: '', PZREP_SEQ: 0,   /* pzRepEst: '' | 'cargando' | mensaje de error */
    RM: null, rmMenu: false,
    F: null, CLIENTES: [], prev: null, fErr: '',
  }));

  const [capaTxt, setCapaTxt] = useState('Cargando pólizas…');
  const capa = useCallback((on, t) => setCapaTxt(on ? (t || 'Cargando…') : ''), []);
  const [expirada, setExpirada] = useState(false);

  /* ── avisos en página (sin ventanas del navegador) ── */
  const [aviso, setAviso] = useState(null);
  const tAviso = useRef(null);
  const avisa = useCallback((t, k) => {
    setAviso({ t, k: k || 'ok' }); clearTimeout(tAviso.current);
    tAviso.current = setTimeout(() => setAviso(null), 6000);
  }, []);
  /* llama(): el manejador de error por omisión de producción quita la capa y avisa */
  const llama = useCallback((fn, args, ok, bad) => {
    api(fn, ...args).then(ok, bad || ((e) => { capa(false); avisa(emsg(e), 'mal'); }));
  }, [capa, avisa]);

  /* ventana dentro de la pantalla (en producción modal()): { tipo: 'estatus'|'omitir'|'marcarMes'|'logo'|'factura', ... } */
  const [modal, setModal] = useState(null);
  const cierraModal = () => setModal(null);
  const enFactura = (f) => setModal((m) => (m && m.tipo === 'factura' ? f(m) : m));

  const tPrev = useRef(null);

  function vista(v) { st.v = v; st.rmMenu = false; render(); window.scrollTo(0, 0); }

  /* ── ux-navegacion-v1: póliza, reporte mensual, formulario y ventanas en el historial ── */
  const enAlta = st.v === 'form' && !!st.F && !st.F.id;
  useCapa('pol', enAlta ? 'nueva' : st.v !== 'lista' && st.DET ? st.DET.id : '', { nivel: 1, cerrar: () => { vista('lista'); cargarLista(); },
    reabrir: (id) => (id === 'nueva' ? abrirForm(null) : abrir(id)) });
  useCapa('polv', st.v === 'rm' ? 'rm' : st.v === 'form' && !enAlta ? 'form' : '', { nivel: 2, cerrar: () => { st.cab = null; vista('det'); abrir(st.DET.id); } });
  useCapa('polm', !!modal, { nivel: 4, cerrar: cierraModal });
  useSinGuardar(st.v === 'form' && !!st.F && huellaF(st.F) !== st.Fini, { capa: enAlta ? 'pol' : 'polv', nota: 'Los datos de la póliza que capturaste no se han guardado.' });
  useSinGuardar(st.v === 'rm' && !!st.RM && JSON.stringify(pzRMPayload()) !== st.RMini, { capa: 'polv', nota: 'El reporte mensual tiene cambios sin guardar.' });
  const siPuede = (f) => async () => { if (await puedeSalir()) f(); };

  /* ═════════ Lista ═════════ */
  function cargarLista(luego) {
    capa(true, 'Cargando pólizas…');
    llama('polizaListar', [TOKEN], (r) => {
      capa(false);
      st.LISTA = r.polizas || []; st.ES_ADMIN = !!r.esAdmin; st.HOY = r.hoy; st.cargada = true;
      vista('lista');
      if (luego) abrir(luego); else ajustaHistorial();
    });
  }
  const volverLista = () => cargarLista();
  const irCobranza = (cuenta) => navigate(cuenta ? '/cobranza?cuenta=' + encodeURIComponent(cuenta) : '/cobranza');

  /* ═════════ Detalle ═════════ */
  function abrir(id) {
    capa(true, 'Abriendo póliza…');
    llama('polizaDetalle', [TOKEN, id], (d) => {
      capa(false); st.DET = d; st.cab = null; st.PZREP = null; vista('det');
      pzRepCarga('');
    });
  }

  /* ── polizas-e2a-v1: reportes del cliente (cubierto por póliza) ── */
  function pzRepCarga(mes) {
    if (!st.DET) return;
    const id = st.DET.id, n = ++st.PZREP_SEQ;
    st.pzRepEst = 'cargando'; render();
    llama('polizaReportes', [TOKEN, id, mes || ''], (r) => {
      if (n !== st.PZREP_SEQ || !st.DET || st.DET.id !== id) return;
      st.PZREP = r; st.pzRepEst = ''; render();
    }, (e) => {
      if (n !== st.PZREP_SEQ || !st.DET || st.DET.id !== id) return;
      st.pzRepEst = emsg(e) || ' '; render();
    });
  }
  function pzRepMarca(x, on) {
    if (!st.PZREP || !st.DET) return;
    const antes = x.cubierto; x.cubierto = !!on; render();
    capa(true, 'Guardando…');
    llama('polizaMarcarReporte', [TOKEN, st.DET.id, x.folio, !!on], () => { capa(false); pzRepCarga(st.PZREP.mes); },
      (e) => { capa(false); avisa(emsg(e), 'mal'); x.cubierto = antes; render(); });
  }
  function pzRepMesOk() {
    cierraModal();
    if (!st.PZREP || !st.DET) return;
    capa(true, 'Guardando…');
    llama('polizaMarcarMes', [TOKEN, st.DET.id, st.PZREP.mes], (r) => { capa(false); avisa(r.n + ' reporte(s) marcados.', 'ok'); pzRepCarga(st.PZREP.mes); },
      (e) => { capa(false); avisa(emsg(e), 'mal'); render(); });
  }
  function pzRepNacen(on) {
    if (!st.DET) return;
    const R = st.PZREP, antes = R ? R.nacenCubiertos : false;
    if (R) { R.nacenCubiertos = !!on; render(); }
    capa(true, 'Guardando…');
    llama('polizaReportesNacen', [TOKEN, st.DET.id, !!on], () => {
      capa(false); if (st.PZREP) st.PZREP.nacenCubiertos = !!on;
      avisa(on ? 'Los reportes nuevos de este cliente nacerán cubiertos por la póliza.' : 'Los reportes nuevos ya no nacen cubiertos.', 'ok');
    }, (e) => { capa(false); avisa(emsg(e), 'mal'); if (R) { R.nacenCubiertos = antes; render(); } });
  }

  /* ── polizas-e2b-v1: reporte mensual ── */
  function pzRMAbrir(mes) {
    if (!st.DET) return;
    capa(true, 'Abriendo reporte mensual…');
    llama('polizaReporteMensualDetalle', [TOKEN, st.DET.id, mes || ''], (r) => { capa(false); st.RM = r; st.RMini = JSON.stringify(pzRMPayload()); vista('rm'); },
      (e) => { capa(false); avisa(emsg(e), 'mal'); });
  }
  const pzRMVolver = () => abrir(st.DET.id);
  function pzRMPayload() {
    const RM = st.RM;
    return { resumen: RM.resumen || '', items: RM.items.map((x) => ({ folio: x.folio, incluir: !!x.incluir, seccion: x.seccion, texto: x.texto, estatus: x.estatus })),
      ti: RM.ti.filter((x) => String(x.descripcion || '').trim()) };
  }
  function pzRMGuardar(generar) {
    if (!st.RM || !st.DET) return;
    st.rmMenu = false;
    capa(true, generar ? 'Generando…' : 'Guardando…');
    const fn = generar ? 'polizaReporteMensualGenerar' : 'polizaReporteMensualGuardar';
    llama(fn, [TOKEN, st.DET.id, st.RM.mes, pzRMPayload()], (r) => {
      capa(false);
      if (r.faltaLogo) { setModal({ tipo: 'logo', idCliente: r.idCliente, file: null }); return; }
      avisa(generar ? 'Reporte generado.' : 'Borrador guardado.', 'ok');
      pzRMAbrir(st.RM.mes);
    }, (e) => { capa(false); avisa(emsg(e), 'mal'); });
  }
  function pzRMMarcarEnviado() {
    if (!st.RM || !st.DET) return;
    capa(true, 'Guardando…');
    llama('polizaReporteMensualMarcarEnviado', [TOKEN, st.DET.id, st.RM.mes], () => { capa(false); avisa('Reporte marcado como enviado.', 'ok'); pzRMAbrir(st.RM.mes); },
      (e) => { capa(false); avisa(emsg(e), 'mal'); });
  }
  function pzRMLogoGuardar(idCliente, f) {
    if (!f) { avisa('Elige una imagen.', 'mal'); return; }
    leeDataUrl(f).then((dataUrl) => {
      cierraModal(); capa(true, 'Guardando logotipo…');
      llama('clienteLogoGuardar', [TOKEN, idCliente, dataUrl], () => { capa(false); pzRMGuardar(true); }, (e) => { capa(false); avisa(emsg(e), 'mal'); });
    });
  }
  /* menú Descargar: se cierra con clic fuera o Escape */
  useEffect(() => {
    if (!st.rmMenu) return undefined;
    const fuera = (e) => { if (!e.target.closest || !e.target.closest('.rmDesc')) { st.rmMenu = false; render(); } };
    const esc = (e) => { if (e.key === 'Escape') { st.rmMenu = false; render(); } };
    document.addEventListener('click', fuera); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', fuera); document.removeEventListener('keydown', esc); };
  });

  /* ── estatus, omitir ── */
  function confirmaEstatus(est) {
    cierraModal(); capa(true, 'Guardando…');
    llama('polizaEstatus', [TOKEN, st.DET.id, est], () => abrir(st.DET.id));
  }
  function confirmaOmitir(clave, m) {
    cierraModal(); capa(true, 'Guardando…');
    llama('polizaOmitir', [TOKEN, st.DET.id, clave, m, false], () => abrir(st.DET.id));
  }
  function quitaOmision(clave) {
    capa(true, 'Guardando…');
    llama('polizaOmitir', [TOKEN, st.DET.id, clave, '', true], () => abrir(st.DET.id));
  }

  /* ── Registrar factura del periodo ── */
  function facturar(clave) {
    const o = st.DET.ocurrencias.filter((x) => x.clave === clave)[0];
    setModal({ tipo: 'factura', clave, o, xml: '', pdf: '', info: null, err: '', guardando: false });
  }
  function facXml(f) {
    enFactura((m) => ({ ...m, xml: '', err: '' }));
    if (!f) return;
    leeDataUrl(f).then((u) => {
      const b = u.split(',')[1] || '';
      enFactura((m) => ({ ...m, xml: b }));
      api('polizaLeerFactura', TOKEN, { id: st.DET.id, xmlB64: b }).then(
        (x) => enFactura((m) => (m.xml === b ? { ...m, info: x, err: '' } : m)),
        (e) => enFactura((m) => (m.xml === b ? { ...m, xml: '', err: emsg(e) } : m)),
      );
    });
  }
  function facPdf(f) {
    enFactura((m) => ({ ...m, pdf: '' }));
    if (!f) return;
    leeDataUrl(f).then((u) => enFactura((m) => ({ ...m, pdf: u.split(',')[1] || '' })));
  }
  function guardaFactura() {
    const m = modal;
    setModal({ ...m, guardando: true });
    api('polizaFacturar', TOKEN, { id: st.DET.id, clave: m.clave, xmlB64: m.xml, pdfB64: m.pdf }).then((r) => {
      cierraModal(); avisa('Factura registrada. Cuenta ' + r.idCuenta + ' creada en Cobranza; pago esperado el ' + fmt(r.venceEl) + '.', 'ok'); abrir(st.DET.id);
    }, (e) => { cierraModal(); avisa(emsg(e), 'mal'); });
  }

  /* ═════════ Alta / edición con calendario ═════════ */
  function abrirForm(d) {
    capa(true, 'Preparando…');
    llama('getDatosClientes', [TOKEN], (r) => {
      capa(false); st.CLIENTES = (r && r.clientes) || [];
      const hoy = st.HOY || new Date().toISOString().slice(0, 10);
      if (d) {
        st.F = { id: d.id, idCliente: d.idCliente, cliente: d.cliente, concepto: d.concepto, importe: d.importe, ivaPct: d.ivaPct, inicio: d.inicio, cadaMeses: d.cadaMeses, anticipacion: d.anticipacion, notas: d.notas || '', area: d.area || '',
          cubre: d.cubre, fecha: d.primeraFactura, pago: d.primeraPago || '', modo: 'f', mesVista: (d.primeraFactura || hoy).slice(0, 7), bloq: !!d.conCuentas,
          fSel: JSON.stringify(d.fRegla), pSel: JSON.stringify(d.pRegla) };
        st.F.fecha = fechaPrimera(d);
      } else {
        st.F = { id: '', idCliente: '', cliente: '', concepto: 'PÓLIZA DE MANTENIMIENTO', importe: '', ivaPct: 16, inicio: hoy.slice(0, 4) + '-01-01', cadaMeses: 1, anticipacion: 5, notas: '', area: '',
          cubre: { off: 0, n: 1 }, fecha: '', pago: '', modo: 'f', mesVista: hoy.slice(0, 7), bloq: false, fSel: '', pSel: '' };
      }
      st.fErr = ''; st.prev = null; st.Fini = huellaF(st.F);
      st.cab = { nom: d ? 'Editar póliza · ' + d.cliente : 'Nueva póliza', meta: d ? d.id : 'Elige cliente, importe y marca en el calendario cuándo se factura y cuándo se paga.' };
      vista('form'); prev();
    });
  }
  /* prev(): vuelve a pintar las opciones y pide la vista previa de los próximos cobros */
  function prev() {
    render();
    clearTimeout(tPrev.current);
    tPrev.current = setTimeout(() => {
      const F = st.F; if (!F) return;
      const d = payloadF(F);
      if (!d) { st.prev = null; render(); return; }
      api('polizaFechas', TOKEN, Object.assign({ max: 6 }, d)).then(
        (r) => { if (st.F !== F) return; st.prev = { ocs: r.ocurrencias || [] }; render(); },
        (e) => { if (st.F !== F) return; st.prev = { err: emsg(e) }; render(); },
      );
    }, 150);
  }
  function cambiaCada(v) {
    const F = st.F; F.cadaMeses = +v;
    if (F.cubre.n === 1 || [1, 2, 3, 4, 6, 12].indexOf(F.cubre.n) >= 0) F.cubre = { ...F.cubre, n: +v };
    prev();
  }
  function modo(m) { st.F.modo = m; render(); }
  function mesNav(k) { const F = st.F, p = P(F.mesVista + '-01'), dt = new Date(Date.UTC(p.y, p.m + k, 1)); F.mesVista = iso(dt).slice(0, 7); render(); }
  function tocaDia(s) {
    const F = st.F;
    if (F.modo === 'f') { F.fecha = s; F.fSel = ''; if (F.pago && mesesDif(F.fecha, F.pago) < 0) { F.pago = ''; F.pSel = ''; } F.modo = 'p'; }
    else { if (F.fecha && s < F.fecha) { avisa('El pago no puede ser antes de la factura.', 'ojo'); return; } F.pago = s; F.pSel = ''; }
    prev();
  }
  function eligeRegla(t, i) { const x = selRegla(st.F, t); if (t === 'f') st.F.fSel = JSON.stringify(x.ops[i].r); else st.F.pSel = JSON.stringify(x.ops[i].r); prev(); }
  function guardaForm() {
    const F = st.F, d = payloadF(F);
    if (!F.id && !F.idCliente) { st.fErr = 'Elige el cliente.'; render(); return; }
    if (!(Number(F.importe) > 0)) { st.fErr = 'Captura el importe (IVA incluido).'; render(); return; }
    if (!d) { st.fErr = 'Marca en el calendario el día de la factura y el del pago, y elige cómo se repiten.'; render(); return; }
    capa(true, 'Guardando…');
    llama('polizaGuardar', [TOKEN, d], (r) => { avisa('Póliza guardada.', 'ok'); abrir(r.id); }, (e) => { capa(false); st.fErr = emsg(e); render(); });
  }

  /* ── Sesión ── */
  useEffect(() => {
    if (!TOKEN) { capa(false); setExpirada(true); return undefined; }
    api('getSesion', TOKEN).then((res) => {
      if (!res || res.error || !res.usuario) { capa(false); setExpirada(true); return; }
      const u = res.usuario;
      if (!(u.accesos && (u.accesos.polizas !== undefined ? u.accesos.polizas : (u.accesos.cobranza || u.accesos.personal)))) {
        capa(false); st.sinAcceso = true; render(); return;
      }
      const id = capaGuardada('pol');   /* al recargar o volver de otro módulo, regresa a la póliza abierta */
      cargarLista(id && id !== 'nueva' ? id : '');
    }, () => { capa(false); setExpirada(true); });
    return () => { clearTimeout(tAviso.current); clearTimeout(tPrev.current); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  /* ═════════ Pintado ═════════ */
  function pintaLista() {
    const L = st.LISTA;
    if (st.sinAcceso) return <div className="tarjeta" id="tarLista" style={{ marginBottom: 0 }}><div className="vacio"><b>Sin acceso</b>No tienes acceso a Pólizas.</div></div>;
    if (!st.cargada) return <div className="tarjeta" id="tarLista" style={{ marginBottom: 0 }} />;
    const act = L.filter((p) => p.estatus === 'Activa');
    const mens = act.reduce((s, p) => s + p.importe / p.cadaMeses, 0);
    const av = [];
    L.forEach((p) => {
      if (p.proxima && (p.proxima.estado === 'Toca facturar' || p.proxima.estado === 'Factura atrasada')) {
        const at = p.proxima.estado === 'Factura atrasada';
        av.push(<div key={'f' + p.id} className={'pzAv' + (at ? ' mal' : '')}><span>{at ? '⚠️' : '🔔'}</span><span><b>{at ? 'Factura atrasada' : 'Toca facturar'}</b> · {p.cliente} · {p.proxima.periodo} · a más tardar {fmt(p.proxima.fFactura)}</span><span className="crece" /><button type="button" className="btn pri" onClick={() => abrir(p.id)}>Ver póliza</button></div>);
      }
      if (p.cobro && p.cobro.estado === 'Vencida') {
        av.push(<div key={'c' + p.id} className="pzAv mal"><span>⏰</span><span><b>Pago vencido</b> · {p.cliente} · {p.cobro.periodo} · debía pagar el {fmt(p.cobro.fPago)}</span><span className="crece" /><button type="button" className="btn sec" onClick={() => irCobranza(p.cobro.idCuenta)}>Ir a Cobranza</button></div>);
      }
      if (p.reporteMensualPendiente) {
        const rp = p.reporteMensualPendiente, atr = rp.estatus === 'Atrasado';
        av.push(<div key={'r' + p.id} className={'pzAv' + (atr ? ' mal' : '')}><span>{atr ? '⚠️' : '📝'}</span><span><b>{atr ? 'Reporte mensual atrasado' : 'Toca enviar el reporte mensual'}</b> · {p.cliente} · {rp.mesTexto} · {atr ? 'debía enviarse el ' : 'a más tardar '}{fmt(rp.limite)}</span><span className="crece" /><button type="button" className="btn pri" onClick={() => abrir(p.id)}>Ver póliza</button></div>);
      }
    });
    return (<>
      <div id="avisos">{av}</div>
      <div className="tarjeta" id="tarLista" style={{ marginBottom: 0 }}>
        <div className="pzKpi"><div>Pólizas activas<b>{act.length}</b></div><div>Equivale a<b>{pesosC.format(mens)} <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--texto-2)' }}>al mes · IVA incluido</span></b></div></div>
        {!L.length
          ? <div className="vacio"><b>Aún no hay pólizas</b>{st.ES_ADMIN ? 'Toca “Nueva póliza” para dar de alta la primera.' : 'El administrador da de alta las pólizas.'}</div>
          : <div className="tablaWrap"><table><thead><tr><Th o={ord} k="cliente">Cliente</Th><Th o={ord} k="importe">Importe</Th><th>Calendario</th><Th o={ord} k="proxima">Próxima factura</Th><Th o={ord} k="estado">Estado</Th><Th o={ord} k="mensual">Reporte mensual</Th></tr></thead><tbody>
            {ord.aplica(L, COL_LISTA).map((p) => {
              const x = p.proxima, est = estadoDe(p);
              return (<tr key={p.id} className="pzFila" onClick={() => abrir(p.id)}>
                <td><b>{p.cliente}</b><div className="pzSub">{p.id} · {p.concepto}</div></td>
                <td><b>{pesosC.format(p.importe)}</b><div className="pzSub">{porPeriodo(p)} · IVA incl.</div></td>
                <td>Factura: {p.fTxt}<div className="pzSub">Paga: {p.pTxt} · cubre {p.cTxt}</div></td>
                <td>{x ? <>{fmt(x.fFactura)}<div className="pzSub">{x.periodo}</div></> : '—'}</td>
                <td><PillEstado e={est} /></td>
                <td>{p.reporteMensualPendiente ? <><PillEstado e={p.reporteMensualPendiente.estatus} /><div className="pzSub">{p.reporteMensualPendiente.mesTexto}</div></> : (p.reporteMensual ? <span className="pzSub">Al día</span> : <span className="pzSub">No lleva</span>)}</td>
              </tr>);
            })}
          </tbody></table></div>}
      </div>
    </>);
  }

  function pintaRep() {
    const tit = <h3 className="tituloTarj">Reportes del cliente</h3>;
    if (st.pzRepEst === 'cargando' || (!st.PZREP && !st.pzRepEst)) return <>{tit}<div className="vacio">Cargando reportes…</div></>;
    if (st.pzRepEst) return <>{tit}<div className="vacio">{st.pzRepEst}</div></>;
    const R = st.PZREP, rec = R.recientes || [], L = R.reportes || [];
    const S = R.resumen || {}, nC = +S.cubiertos || 0, nA = +S.aparte || 0, nP = +S.proyecto || 0;
    const marcables = L.some((x) => x.puede && !x.cubierto);
    return (<>
      {tit}
      <div style={{ padding: '0 18px 8px', fontSize: 12, color: 'var(--texto-2)' }}>Solo oficina. El técnico no ve ni toca esta casilla. Un reporte cubierto por póliza no aparece en Cobranza para cobrarse.</div>
      {R.esAdmin && <label style={{ fontSize: 12.5, color: 'var(--texto-2)', padding: '0 18px 10px', display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
        <input type="checkbox" className="pzChk" checked={!!R.nacenCubiertos} onChange={(e) => pzRepNacen(e.target.checked)} />Los reportes nuevos de este cliente nacen cubiertos por la póliza</label>}
      {(rec.length > 0 || R.hayAnteriores) && <div className="pzModo" style={{ paddingBottom: 10 }}>
        {rec.map((k) => <button key={k} type="button" className={R.mes === k ? 'on' : undefined} onClick={() => pzRepCarga(k)}>{pzRepNomMes(k, String(k).slice(0, 4) !== String(rec[0]).slice(0, 4))}</button>)}
        {R.hayAnteriores && <button type="button" className={R.mes === 'anteriores' ? 'on' : undefined} onClick={() => pzRepCarga('anteriores')}>Anteriores</button>}
      </div>}
      {!L.length
        ? <div className="vacio"><b>Sin reportes</b>Este cliente no tiene reportes en este periodo.</div>
        : <div className="tablaWrap"><table><thead><tr><th>Fecha</th><th>Folio</th><th>Técnico</th><th>Tipo</th><th>Qué se hizo</th><th style={{ textAlign: 'center' }}>Cubierto por póliza</th><th /></tr></thead><tbody>
          {L.map((x) => (<tr key={x.folio}><td className="fecha">{pzRepFecha(x.fecha)}</td><td><b>{x.folio}</b></td><td>{x.tecnico}</td><td>{x.tipo}</td><td>{x.descripcion}</td>
            <td style={{ textAlign: 'center' }}>{x.idProyecto ? '—' : <input type="checkbox" className="pzChk" checked={!!x.cubierto} disabled={!x.puede} onChange={(e) => pzRepMarca(x, e.target.checked)} />}</td>
            <td><span className="pzSub">{x.motivo}</span></td></tr>))}
        </tbody></table></div>}
      <div style={{ padding: '12px 18px 16px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><span className="pzSub" style={{ flex: 1 }}>
        {nC} cubiertos por póliza · {nA} se cobra{nA === 1 ? '' : 'n'} aparte · {nP} de proyecto</span>
        {/^\d{4}-\d{2}$/.test(String(R.mes || '')) && marcables && <button type="button" className="btnMini" onClick={() => setModal({ tipo: 'marcarMes' })}>Marcar todos los del mes</button>}
      </div>
    </>);
  }

  function pintaDet() {
    const d = st.DET; if (!d) return null;
    let primeraProg = true;
    return (<>
      <div className="tarjeta"><h3 className="tituloTarj">Condiciones</h3><div className="pzGrid">
        <div className="pzDato"><small>Importe {porPeriodo(d)}</small><b>{pesosC.format(d.importe)}</b><span>Base {pesosC.format(d.base)} + IVA {pesosC.format(d.iva)}</span></div>
        <div className="pzDato"><small>Se factura</small><b>{d.fTxt}</b><span>Aviso {d.anticipacion} días hábiles antes</span></div>
        <div className="pzDato"><small>El cliente paga</small><b>{d.pTxt}</b><span>Cubre {d.cTxt}</span></div>
        <div className="pzDato"><small>Vigencia</small><b>Desde {fmtL(d.inicio)}</b><span>Renueva el {fmtL(d.renueva)} · sigue corriendo mientras el cliente pague</span></div>
        {d.reporteMensual && <div className="pzDato"><small>Área del reporte mensual</small><b>{d.area || '—'}</b><span>Se cambia desde &quot;Editar&quot; · es propia de esta póliza</span></div>}
      </div>{d.notas ? <div style={{ padding: '0 18px 16px', fontSize: 12.5, color: 'var(--texto-2)' }}>{d.notas}</div> : null}</div>

      <div className="tarjeta" style={{ marginTop: 16 }}><h3 className="tituloTarj">Calendario de cobros</h3>
        {d.ocurrencias.map((o) => {
          const okEst = ['Toca facturar', 'Factura atrasada'].indexOf(o.estado) >= 0 || (o.estado === 'Programada' && primeraProg);
          if (o.estado === 'Programada') primeraProg = false;
          const puede = d.puedeFacturar && !o.idCuenta && okEst && d.estatus === 'Activa';
          return (<div key={o.clave} className={'pzOc' + (o.estado === 'Toca facturar' || o.estado === 'Factura atrasada' ? ' hoy' : '')}><div className="per">{o.clave}</div>
            <div className="mes"><div className="per" style={{ textTransform: 'capitalize' }}>{String(o.periodo).toLowerCase()}</div><div className="fech">{o.fFactura ? 'Factura ' + fmt(o.fFactura) + ' · ' : ''}Paga {fmt(o.fPago)}{o.idCuenta ? ' · ' + o.idCuenta + (o.saldo > 0.005 ? ' · saldo ' + pesosC.format(o.saldo) : '') : ''}</div></div>
            <div className="acc"><PillEstado e={o.estado} />
              {puede && <button type="button" className={'btn ' + (o.estado === 'Programada' ? 'sec' : 'pri')} onClick={() => facturar(o.clave)}>Registrar factura</button>}
              {o.idCuenta && <button type="button" className="btn sec" onClick={() => irCobranza(o.idCuenta)}>Ver en Cobranza</button>}
              {d.esAdmin && !o.idCuenta && o.estado !== 'Omitida' && !o.fueraCalendario && <button type="button" className="btnMini" onClick={() => setModal({ tipo: 'omitir', clave: o.clave, motivo: '' })}>Omitir</button>}
              {d.esAdmin && o.estado === 'Omitida' && <button type="button" className="btnMini" onClick={() => quitaOmision(o.clave)}>Quitar omisión</button>}
            </div></div>);
        })}
      </div>

      {d.reporteMensual && <div className="tarjeta" style={{ marginTop: 16 }}><h3 className="tituloTarj">Reporte mensual</h3>
        <div className="sub" style={{ padding: '0 18px 12px', fontSize: 12, color: 'var(--texto-2)' }}>Lo que se hizo en el mes. Se envía al cliente la primera semana del mes siguiente, sin importar cuándo se factura.</div>
        {(d.reporteMensualRecientes || []).map((m) => (
          <div key={m.mes} className={'pzOc' + (m.estatus === 'Toca enviar' || m.estatus === 'Atrasado' ? ' hoy' : '')}><div className="per">{m.mes}</div>
            <div className="mes"><div className="per" style={{ textTransform: 'capitalize' }}>{pzRepNomMes(m.mes, true).toLowerCase()}</div><div className="fech">{m.detalle || ''}</div></div>
            <div className="acc"><PzRMPill est={m.estatus} />
              {m.estatus === 'Enviado' ? <button type="button" className="btn sec" onClick={() => pzRMAbrir(m.mes)}>Ver</button>
                : m.estatus === 'PDF listo' ? <button type="button" className="btn pri" onClick={() => pzRMAbrir(m.mes)}>Ver / enviar</button>
                  : m.estatus === 'En curso' ? <button type="button" className="btn sec" onClick={() => pzRMAbrir(m.mes)}>Ir capturando</button>
                    : <button type="button" className="btn pri" onClick={() => pzRMAbrir(m.mes)}>Elaborar reporte</button>}
            </div></div>))}
      </div>}

      <div className="tarjeta" style={{ marginTop: 16 }} id="pzRepTar">{pintaRep()}</div>
    </>);
  }

  function pintaRM() {
    const r = st.RM; if (!r) return null;
    const listo = !!r.fechaGenerado;
    const nIn = r.items.filter((x) => x.incluir).length;
    const cierraMenu = () => { st.rmMenu = false; render(); };
    const selEst = (val, cambia) => {
      const v = EST_RM.indexOf(val) >= 0 ? val : EST_RM[0];
      return (<select className="rmIn" data-est={v} value={v} onChange={(e) => { cambia(e.target.value); render(); }}>
        {EST_RM.map((o) => <option key={o}>{o}</option>)}
      </select>);
    };
    return (<>
      <div className="expCab" style={{ display: 'flex' }}><button type="button" className="btn sec" onClick={siPuede(pzRMVolver)}>←<span className="rotulo"> Póliza</span></button>
        <div><div className="nom">{r.cliente} · Reporte mensual</div><div className="meta">{r.mesTexto} · <PzRMPill est={r.estatus} /></div></div><div className="crece" />
        <div className="rmAcc">
          <button type="button" className="btn sec bfant" onClick={() => pzRMGuardar(false)} title="Guarda lo capturado sin generar el PDF"><Ic n="guardar" /><span className="rotulo">Guardar borrador</span></button>
          {listo && <div className="rmDesc"><button type="button" className={'btn sec' + (st.rmMenu ? ' abierto' : '')} onClick={(e) => { e.stopPropagation(); st.rmMenu = !st.rmMenu; render(); }}><Ic n="bajar" /><span className="rotulo">Descargar</span><Ic n="flecha" c="fl" /></button>
            <div className={'rmMenu' + (st.rmMenu ? ' ver' : '')}><a className="rmIt" href={urlConToken(r.urlPdf)} target="_blank" rel="noreferrer" onClick={cierraMenu}><Ic n="pdf" />PDF<small>.pdf</small></a>
              <a className="rmIt" href={urlConToken(r.urlXlsx)} target="_blank" rel="noreferrer" onClick={cierraMenu}><Ic n="excel" />Excel<small>.xlsx</small></a></div></div>}
          {listo && (r.enviado ? <span className="rmEnv" title={'Enviado por ' + (r.enviadoPor || '')}><Ic n="ok" />Enviado</span>
            : <button type="button" className="btn sec" onClick={pzRMMarcarEnviado} title="Ya se le mandó al cliente"><Ic n="enviar" /><span className="rotulo">Marcar como enviado</span></button>)}
          <button type="button" className="btn pri" onClick={() => pzRMGuardar(true)}><Ic n="generar" /><span className="rotulo">Terminar y generar PDF</span></button>
        </div></div>
      <main className="lienzo">
        <div className="tarjeta"><h3 className="tituloTarj">Reportes de técnicos{r.items.length ? <span className="rmCuenta">{'· ' + nIn + ' de ' + r.items.length + ' van en el reporte'}</span> : null}</h3>
          <div className="sub" style={{ padding: '0 18px 12px', fontSize: 12, color: 'var(--texto-2)' }}>Salen los reportes del mes cubiertos por póliza. Quita la palomita al que no deba ir. La sección es el título bajo el que sale en el reporte.</div>
          {!r.items.length
            ? <div className="vacio"><b>Sin reportes cubiertos por póliza en este mes</b></div>
            : <div className="tablaWrap"><table><thead><tr><th style={{ textAlign: 'center', width: 70 }}>Va en el reporte</th><th style={{ width: 90 }}>Fecha / Folio</th><th style={{ width: 170 }}>Sección</th><th>Texto para el cliente</th><th style={{ width: 170 }}>Estado</th></tr></thead><tbody>
              {r.items.map((x) => (<tr key={x.folio} className={x.incluir ? undefined : 'rmFuera'}>
                <td style={{ textAlign: 'center' }}><input type="checkbox" className="rmIn" checked={!!x.incluir} onChange={(e) => { x.incluir = e.target.checked; render(); }} /></td>
                <td className="fecha">{fmt(x.fecha)}<div className="pzSub"><b>{x.folio}</b></div></td>
                <td><input className="rmIn" type="text" value={x.seccion || ''} style={{ width: 150 }} placeholder="(general)" onChange={(e) => { x.seccion = up(e); render(); }} /></td>
                <td><Crece value={x.texto || ''} onChange={(e) => { x.texto = up(e); render(); }} /></td>
                <td>{selEst(x.estatus, (v) => { x.estatus = v; })}</td></tr>))}
            </tbody></table></div>}
        </div>
        <div className="tarjeta" style={{ marginTop: 16 }}><h3 className="tituloTarj">Administración de TI</h3>
          <div className="sub" style={{ padding: '0 18px 12px', fontSize: 12, color: 'var(--texto-2)' }}>Lo que hace la oficina y no tiene reporte de técnico: altas de usuarios, respaldos, licencias, monitoreo, soporte remoto…</div>
          <div className="tablaWrap"><table><thead><tr><th style={{ width: 170 }}>Fecha</th><th style={{ width: 170 }}>Sección</th><th>Actividad</th><th style={{ width: 170 }}>Estado</th><th /></tr></thead><tbody>
            {r.ti.map((x, i) => (<tr key={llave(x)}>
              <td><input className="rmIn" type="date" value={x.fecha || ''} style={{ width: 150 }} onChange={(e) => { x.fecha = e.target.value; render(); }} /></td>
              <td><input className="rmIn" type="text" value={x.seccion || ''} placeholder="(general)" style={{ width: 150 }} onChange={(e) => { x.seccion = up(e); render(); }} /></td>
              <td><Crece value={x.descripcion || ''} placeholder="Describe la actividad" onChange={(e) => { x.descripcion = up(e); render(); }} /></td>
              <td>{selEst(x.estatus, (v) => { x.estatus = v; })}</td>
              <td style={{ textAlign: 'right' }}><button type="button" className="btnMini" onClick={() => { r.ti.splice(i, 1); render(); }}>Quitar</button></td></tr>))}
          </tbody></table></div>
          <div className="rmAgregar"><button type="button" className="btn sec" onClick={() => { r.ti.push({ fecha: '', seccion: '', descripcion: '', estatus: 'COMPLETADO' }); render(); }}>＋ Agregar actividad</button></div>
        </div>
        <div className="tarjeta" style={{ marginTop: 16 }}><h3 className="tituloTarj">Resumen ejecutivo / notas</h3>
          <div style={{ padding: '0 18px 16px' }}><Crece rows={3} value={r.resumen || ''} placeholder="Opcional. Sale en el recuadro del final del reporte." onChange={(e) => { r.resumen = up(e); render(); }} />
            {r.elaboradoPor ? <div className="pzSub" style={{ marginTop: 8 }}>Elaborado por: {r.elaboradoPor}{r.enviado ? ' · Enviado por ' + r.enviadoPor + ' el ' + fmt(r.enviadoFecha) : ''}</div> : null}
          </div></div>
      </main>
    </>);
  }

  function pintaCal(F) {
    const p = P(F.mesVista + '-01'), ini = new Date(Date.UTC(p.y, p.m, 1)), nd = new Date(Date.UTC(p.y, p.m + 1, 0)).getUTCDate(), off = (ini.getUTCDay() + 6) % 7;
    const out = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((x) => <div key={x} className="dn">{x}</div>);
    for (let i = 0; i < off; i++) out.push(<button key={'v' + i} type="button" className="vac" tabIndex={-1} />);
    for (let d = 1; d <= nd; d++) {
      const s = F.mesVista + '-' + (d < 10 ? '0' : '') + d, w = new Date(Date.UTC(p.y, p.m, d)).getUTCDay();
      out.push(<button key={s} type="button" className={s === F.fecha ? 'f' : s === F.pago ? 'p' : (w === 0 || w === 6 ? 'fin' : '')} onClick={() => tocaDia(s)}>{d}</button>);
    }
    return <div className="pzCal"><div className="pzCalCab"><button type="button" className="btn sec" onClick={() => mesNav(-1)}>‹</button><b id="calTit">{MES[p.m] + ' ' + p.y}</b><button type="button" className="btn sec" onClick={() => mesNav(1)}>›</button></div><div className="pzCalG" id="calG">{out}</div></div>;
  }
  function pintaOpc(F, t) {
    const x = selRegla(F, t), id = t === 'f' ? 'opF' : 'opP';
    if (x.ops.length) {
      return (<div className="pzOpc" id={id}><div className="tt">{t === 'f' ? 'Cómo se repite la factura' : 'Cómo se repite el pago'}</div>
        {x.ops.map((o, i) => <label key={i}><input type="radio" name={'r' + t} checked={i === x.i} onChange={() => eligeRegla(t, i)} /><span>{o.txt}</span></label>)}</div>);
    }
    if (t === 'p' && F.pago) return <div className="pzOpc" id={id}><div className="admAviso ojo">El pago debe caer en el mismo mes de la factura o hasta 3 meses después.</div></div>;
    return <div className="pzOpc" id={id} />;
  }
  function pintaForm() {
    const F = st.F; if (!F) return null;
    const cad = [[1, 'Cada mes'], [2, 'Cada 2 meses'], [3, 'Cada 3 meses (trimestral)'], [4, 'Cada 4 meses'], [6, 'Cada 6 meses (semestral)'], [12, 'Cada año']];
    const t = Number(F.importe) || 0; let ivaP = Number(F.ivaPct); if (isNaN(ivaP)) ivaP = 16;
    const base = t / (1 + ivaP / 100);
    const d = payloadF(F);
    const nota = { fontSize: 12, color: 'var(--texto-2)' };
    return (<>
      <div className="tarjeta pzForm"><h3 className="tituloTarj">Datos de la póliza</h3>
        <div className="editRow"><label>Cliente</label>{F.id ? <input type="text" value={F.cliente} disabled />
          : <select id="fCli" value={F.idCliente} onChange={(e) => { F.idCliente = e.target.value; prev(); }}><option value="">— Elige cliente —</option>{st.CLIENTES.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>}</div>
        <div className="editRow"><label>Concepto</label><input type="text" id="fCon" value={F.concepto} style={{ flex: 1, minWidth: 220 }} onChange={(e) => { F.concepto = up(e); render(); }} /></div>
        <div className="editRow"><label>Importe (IVA incluido)</label><input type="number" id="fImp" step="0.01" min="0" value={F.importe} onChange={(e) => { F.importe = e.target.value; render(); }} /><span id="fDes" style={nota}>{t > 0 ? 'Base ' + pesosC.format(base) + ' + IVA ' + pesosC.format(t - base) : ''}</span></div>
        <div className="editRow"><label>IVA %</label><input type="number" id="fIva" step="0.01" min="0" max="100" value={F.ivaPct} style={{ maxWidth: 90 }} onChange={(e) => { F.ivaPct = e.target.value; render(); }} /></div>
        <div className="editRow"><label>Inicio de la póliza</label><input type="date" id="fIni" value={F.inicio} onChange={(e) => { F.inicio = e.target.value; render(); }} /><span style={nota}>Es anual y se renueva sola mientras el cliente pague.</span></div>
        <div className="editRow"><label>Se factura</label><select id="fCad" value={F.cadaMeses} onChange={(e) => cambiaCada(e.target.value)} disabled={F.bloq}>{cad.map((c) => <option key={c[0]} value={c[0]}>{c[1]}</option>)}</select></div>
        <div className="editRow"><label>Cada factura cubre</label><select id="fOff" style={{ maxWidth: 'none' }} value={F.cubre.off ? 1 : 0} onChange={(e) => { F.cubre = { ...F.cubre, off: +e.target.value }; prev(); }}><option value="0">desde el mes de la factura</option><option value="1">desde el mes siguiente</option></select>
          <select id="fN" value={F.cubre.n} onChange={(e) => { F.cubre = { ...F.cubre, n: +e.target.value }; prev(); }}>{[1, 2, 3, 4, 6, 12].map((n) => <option key={n} value={n}>{n + (n === 1 ? ' mes' : ' meses')}</option>)}</select></div>
        <div className="editRow"><label>Aviso “Toca facturar”</label><input type="number" id="fAnt" min="0" max="30" value={F.anticipacion} style={{ maxWidth: 80 }} onChange={(e) => { F.anticipacion = e.target.value; prev(); }} /><span style={nota}>días hábiles (lunes a viernes) antes de la factura</span></div>
        <div className="editRow"><label>Notas</label><input type="text" id="fNot" value={F.notas} style={{ flex: 1, minWidth: 220 }} onChange={(e) => { F.notas = up(e); render(); }} /></div>
        <div className="editRow"><label>Área del reporte mensual</label><input type="text" id="fArea" value={F.area || ''} style={{ flex: 1, minWidth: 220 }} placeholder="Ej. SISTEMAS / TI" onChange={(e) => { F.area = up(e); render(); }} /></div>
      </div>

      <div className="tarjeta pzForm" style={{ marginTop: 16 }}><h3 className="tituloTarj">Calendario</h3>
        <div className="pzModo"><button type="button" id="mF" className={F.modo === 'f' ? 'on' : ''} onClick={() => modo('f')}>① Día de la factura</button><button type="button" id="mP" className={F.modo === 'p' ? 'on' : ''} onClick={() => modo('p')}>② Día del pago</button></div>
        <div style={{ fontSize: 13, padding: '10px 18px 0' }}><b>Factura:</b> {F.fecha ? fmt(F.fecha) : 'sin marcar'} &nbsp;·&nbsp; <b>Pago:</b> {F.pago ? fmt(F.pago) : 'sin marcar'}</div>
        <div style={{ fontSize: 12, color: 'var(--texto-2)', padding: '6px 18px 8px' }}>{F.bloq ? <>Esta póliza ya tiene cobros: el mes de arranque no se mueve, pero puedes cambiar la regla de los siguientes.<br /></> : null}Toca en el calendario el día de la <b>{F.modo === 'f' ? 'factura' : 'pago'}</b> de un periodo cualquiera; abajo eliges cómo se repite.</div>
        {pintaCal(F)}
        <div className="pzLey"><span><i style={{ background: 'var(--naranja)' }} />Factura</span><span><i style={{ background: '#7AC6DD' }} />Pago</span></div>
        {pintaOpc(F, 'f')}{pintaOpc(F, 'p')}
      </div>

      <div className="tarjeta" style={{ marginTop: 16 }}><h3 className="tituloTarj">Así quedarían los próximos cobros</h3><div id="prev">
        {!d || !st.prev ? <div className="vacio" style={{ padding: 14 }}>Marca en el calendario el día de la factura y el del pago.</div>
          : st.prev.err ? <div className="admAviso mal" style={{ margin: '0 18px 16px' }}>{st.prev.err}</div>
            : <div className="pzPrev" style={{ margin: '0 18px 16px' }}><div><span>Factura</span><span>Pago</span><span>Cubre</span></div>
              {st.prev.ocs.map((o, i) => <div key={i}><span>{fmt(o.fFactura)}</span><span>{fmt(o.fPago)}</span><span style={{ textTransform: 'capitalize' }}>{String(o.periodo).toLowerCase()}</span></div>)}</div>}
      </div></div>
      <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}><button type="button" className="btn pri" onClick={guardaForm}>Guardar póliza</button><button type="button" className="btn sec" onClick={siPuede(() => (F.id ? abrir(F.id) : volverLista()))}>Cancelar</button></div>
      <div id="fErr">{st.fErr ? <div className="admAviso mal">{st.fErr}</div> : null}</div>
    </>);
  }

  /* encabezado del expediente: en el detalle (y en el reporte mensual, que lo deja como estaba) es el de la póliza */
  function pintaExpCab() {
    const d = st.DET;
    if (st.cab || !d) return <><div><div className="nom" id="expNom">{st.cab ? st.cab.nom : '—'}</div><div className="meta" id="expMeta">{st.cab ? st.cab.meta : '—'}</div></div><div className="crece" /><span id="expBtns" /></>;
    return (<>
      <div><div className="nom" id="expNom">{d.cliente}</div><div className="meta" id="expMeta">{d.id} · {d.concepto} · <span className={'pill ' + (d.estatus === 'Activa' ? 'ok' : d.estatus === 'Pausada' ? 'ojo' : 'gris')}>{d.estatus}</span></div></div>
      <div className="crece" />
      <span id="expBtns">{d.esAdmin && <>
        <button type="button" className="btn sec" onClick={() => abrirForm(st.DET)}>✏️<span className="rotulo"> Editar</span></button>{' '}
        {d.estatus === 'Activa' && <><button type="button" className="btn sec" onClick={() => setModal({ tipo: 'estatus', est: 'Pausada' })}>⏸<span className="rotulo"> Pausar</span></button>{' '}</>}
        {d.estatus === 'Pausada' && <><button type="button" className="btn sec" onClick={() => setModal({ tipo: 'estatus', est: 'Activa' })}>▶<span className="rotulo"> Reanudar</span></button>{' '}</>}
        {d.estatus !== 'Terminada' && <button type="button" className="btn sec" onClick={() => setModal({ tipo: 'estatus', est: 'Terminada' })}>⏹<span className="rotulo"> Terminar</span></button>}
      </>}</span>
    </>);
  }

  function pintaModal() {
    const m = modal; if (!m) return null;
    let caja = null;
    if (m.tipo === 'estatus') {
      const t = { Pausada: 'Pausar la póliza', Activa: 'Reanudar la póliza', Terminada: 'Terminar la póliza' }[m.est];
      const tx = m.est === 'Terminada' ? 'Ya no se avisará para facturar. Las cuentas que ya existen en Cobranza se quedan como están.' : m.est === 'Pausada' ? 'Mientras esté en pausa no se avisa para facturar.' : 'Se vuelve a avisar para facturar.';
      caja = <><h3>{t}</h3><p>{tx}</p><div className="fila"><button type="button" className="btn sec" onClick={cierraModal}>Cancelar</button><button type="button" className="btn pri" autoFocus onClick={() => confirmaEstatus(m.est)}>Sí, continuar</button></div></>;
    } else if (m.tipo === 'omitir') {
      caja = <><h3>Omitir {m.clave}</h3><p>Este periodo no se facturará (por ejemplo, un mes sin servicio). Quedará marcado como omitido.</p><label className="l" htmlFor="omMotivo">Motivo (opcional)</label>
        <input type="text" id="omMotivo" autoFocus placeholder="Ej. mes sin servicio" value={m.motivo} onChange={(e) => { const v = up(e); setModal((x) => ({ ...x, motivo: v })); }} />
        <div className="fila"><button type="button" className="btn sec" onClick={cierraModal}>Cancelar</button><button type="button" className="btn pri" onClick={() => confirmaOmitir(m.clave, m.motivo)}>Omitir periodo</button></div></>;
    } else if (m.tipo === 'marcarMes') {
      caja = <><h3>Marcar todos los del mes</h3><p>Se marcarán como cubiertos por póliza todos los reportes de <b>{pzRepNomMes(st.PZREP && st.PZREP.mes, true)}</b> que no son de proyecto ni están en una cuenta de Cobranza.</p>
        <div className="fila"><button type="button" className="btn sec" onClick={cierraModal}>Cancelar</button><button type="button" className="btn pri" autoFocus onClick={pzRepMesOk}>Sí, marcar</button></div></>;
    } else if (m.tipo === 'logo') {
      caja = <><h3>Falta el logotipo del cliente</h3><p>Es necesario para generar el reporte; se guarda una sola vez y no se vuelve a pedir.</p>
        <label className="l" htmlFor="rmLogoArch">Imagen del logotipo (PNG o JPG)</label><input type="file" id="rmLogoArch" accept="image/png,image/jpeg" onChange={(e) => { const f = e.target.files && e.target.files[0]; setModal((x) => ({ ...x, file: f || null })); }} />
        <div className="fila"><button type="button" className="btn sec" onClick={cierraModal}>Cancelar</button><button type="button" className="btn pri" onClick={() => pzRMLogoGuardar(m.idCliente, m.file)}>Guardar y generar PDF</button></div></>;
    } else if (m.tipo === 'factura') {
      const d = st.DET, o = m.o, x = m.info;
      const ok = !!(m.xml && m.pdf && x && !x.duplicada);
      caja = <><h3>Registrar factura</h3><p>{d.cliente} · cubre <b>{String(o.periodo).toLowerCase()}</b>. Al guardarla nace la cuenta en Cobranza por {pesosC.format(d.importe)} y se espera el pago el {fmt(o.fPago)}.</p>
        <label className="l" htmlFor="fcXml">Factura XML</label><input type="file" id="fcXml" accept=".xml,text/xml" onChange={(e) => facXml(e.target.files && e.target.files[0])} />
        <label className="l" htmlFor="fcPdf">Factura PDF</label><input type="file" id="fcPdf" accept=".pdf,application/pdf" onChange={(e) => facPdf(e.target.files && e.target.files[0])} />
        <div id="fcInfo">{m.err ? <div className="admAviso mal">{m.err}</div>
          : (m.xml && x ? <div className={'admAviso ' + (x.duplicada ? 'mal' : (x.coincide ? 'ok' : 'ojo'))}>Factura {(x.serie || '') + (x.folio ? '-' + x.folio : '')} · total {pesosC.format(x.total)}{x.duplicada ? ' · ' + x.duplicada : (x.coincide ? ' · coincide con la póliza' : ' · la póliza es de ' + pesosC.format(x.importe) + '. Se guardará la cuenta con el importe de la póliza.')}</div> : null)}</div>
        <div className="fila"><button type="button" className="btn sec" onClick={cierraModal}>Cancelar</button><button type="button" className="btn pri" id="fcOk" disabled={!ok || m.guardando} onClick={guardaFactura}>{m.guardando ? 'Guardando…' : 'Guardar factura'}</button></div></>;
    }
    return (
      <div className="modalFondo" id="modal" onMouseDown={(e) => { if (e.target === e.currentTarget) cierraModal(); }} onKeyDown={(e) => { if (e.key === 'Escape') cierraModal(); }}>
        <div className="modalCaja" id="modalCaja" role="dialog" aria-modal="true">{caja}</div>
      </div>);
  }

  const v = st.v;
  const act = st.LISTA.filter((p) => p.estatus === 'Activa').length, tocan = st.LISTA.filter((p) => p.aviso).length;
  const bajada = st.cargada ? act + ' activa' + (act === 1 ? '' : 's') + (tocan ? ' · ' + tocan + ' con aviso' : '') : 'Cargando…';

  return (
    <div className="pol">
      <div className="principal">
        {v === 'lista' ? (
          <header className="cabecera" id="cabLista">
            <BotonMenu />
            <div><div className="titulo">Pólizas</div><div className="bajada" id="bajada">{bajada}</div></div>
            <div className="acciones">
              <button type="button" className="btn sec" onClick={cargarLista}>↻<span className="rotulo"> Actualizar</span></button>
              {st.ES_ADMIN && <button type="button" className="btn pri" id="btnNueva" onClick={() => abrirForm(null)}>＋<span className="rotulo"> Nueva póliza</span></button>}
            </div>
          </header>
        ) : (
          <div id="expCab" className="expCab">
            <button type="button" className="btn sec" onClick={siPuede(volverLista)}>←<span className="rotulo"> Todas</span></button>
            {pintaExpCab()}
          </div>
        )}
        <main className="lienzo">
          {v === 'lista' && <div id="vistaLista">{pintaLista()}</div>}
          {v === 'det' && <div id="vistaDet">{pintaDet()}</div>}
          {v === 'form' && <div id="vistaForm">{pintaForm()}</div>}
          {v === 'rm' && <div id="vistaRM">{pintaRM()}</div>}
        </main>
      </div>

      {pintaModal()}

      {(capaTxt || expirada) && (
        <div className="capa" id="capa">
          {expirada ? <>
            <p style={{ fontWeight: 800, color: 'var(--texto)' }}>Tu sesión terminó</p>
            <p>Inicia sesión de nuevo para continuar.</p>
            <button type="button" className="btn pri" onClick={() => { setToken(''); window.location.href = '/app/'; }}>Iniciar sesión</button>
          </> : <><div className="giro" /><p id="capaTxt">{capaTxt}</p></>}
        </div>
      )}

      {aviso && <div className="avisoFlot" id="avisoFlot" role="alert" onClick={() => setAviso(null)}><div className={'admAviso ' + aviso.k}>{aviso.t}</div></div>}
    </div>
  );
}
