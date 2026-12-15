/* ═══════════ Catálogos (React): Clientes, Proveedores y Personal ═══════════
   Copia fiel de public/clientes.html, public/proveedores.html y public/personal.html. En producción las tres
   pantallas salen del mismo molde (armar-catalogos.py) y lo único distinto es CFG; aquí igual: este componente
   es el molde y Clientes.jsx, Proveedores.jsx y Personal.jsx solo le pasan su CFG (copiado tal cual).
   Parches de producción incluidos:
   - aplicar-clientes-duplicados: aviso mientras escribes el nombre y, si el servidor responde "Ya existe el
     cliente…", se pregunta si es otro cliente (confirmarDuplicado) — aquí dentro de la misma ventana.
   - clientes-direccion-inline-v1: "+ Agregar" dirección abre una tarjeta debajo de la lista (sin ventanas);
     al elegir otro cliente se cierra.
   - permisos-v2-v1 (Personal): perfil obligatorio en el alta, pastilla de perfil, panel de permisos en la ficha
     (perfil + módulos Sin acceso/Ver/Editar + especiales, guardarPermisos). Solo el administrador lo ve; sus
     propios permisos se ven pero no se cambian.
   - permisos-fase2-v1 (Personal): botón "Candado de permisos" arriba de la lista (solo el administrador), con
     su panel (permisosCandadoEstado / permisosCandadoModo) y "Ajustar permisos" que abre la ficha.
   Las llamadas al servidor son EXACTAMENTE las de producción (getDatosX, crearX, actualizarX, usoDeX, eliminarX,
   crearDireccion, eliminarDireccion, cambiarEstatusPersonal, permisosCatalogo, guardarPermisos,
   permisosCandadoEstado, permisosCandadoModo) con los mismos argumentos.
   Diferencias a propósito: sin botón de tema (lo maneja el menú de la SPA). Los alert/confirm de producción
   (no se puede borrar, ¿borrar?, ¿desactivar?, ¿quitar dirección?, ¿crear el cliente repetido?, errores) se
   resuelven dentro de la pantalla: en un recuadro de la ficha, en la fila de la dirección o en la ventana del
   formulario. Lo que se escribe entra en MAYÚSCULAS como en producción (gas-shim mayusculas-todo: no aplica a
   teléfono, correo, usuario, contraseña ni al buscador). */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from '../api';
import './Catalogos.css';
import { BotonMenu } from '../shell';

/* String.prototype.sa() de predictivo.js: minúsculas sin acentos */
const sa = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const emsg = (e) => (e && e.message ? e.message : String(e));
/* gas-shim mayusculas-todo: input type=text y textarea, salvo ids/autocomplete de correo, usuario, contraseña… */
const SALTA = /correo|mail|url|token|pass|contras|usuario|user|login|^usr$|^entrada$|input$|q$|search|busqueda/i;
function vaEnMayusculas(id, tipo) {
  if (tipo && tipo !== 'text' && tipo !== 'textarea') return false;
  return !SALTA.test(id) && !/correo|mail|url|user|pass|search/i.test(id);
}
function up(e) {
  const t = e.target, v = t.value, u = v.toUpperCase();
  if (u !== v) { const s = t.selectionStart, en = t.selectionEnd; t.value = u; try { t.setSelectionRange(s, en); } catch { /* sin selección */ } }
  return u;
}
/* aplicar-clientes-duplicados: el mismo normalizador que el servidor */
const nn = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\./g, '')
  .replace(/[^A-Z0-9]+/g, ' ').trim().replace(/( (SAPI DE CV|SA DE CV|S DE RL DE CV|S DE RL|SAS|SA|AC|SC|SRL))+$/, '').replace(/ /g, '');

/* facturacion-f1: revisión rápida de datos fiscales antes de mandar (devuelve [campo, mensaje] o null) */
function fiscalMal(d) {
  const rfc = String(d.rfc || '').toUpperCase().replace(/[\s-]/g, '');
  if (rfc && !/^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/.test(rfc)) return ['rfc', 'El RFC no tiene formato válido (12 caracteres persona moral, 13 persona física).'];
  if (d.cp_fiscal && !/^\d{5}$/.test(d.cp_fiscal)) return ['cp_fiscal', 'El código postal fiscal debe tener 5 dígitos.'];
  if (d.correo_facturacion && !/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(d.correo_facturacion)) return ['correo_facturacion', 'El correo de facturación no es válido.'];
  return null;
}

const activo = (r) => (r.estatus || 'Activo') === 'Activo';
const PERM_NIV = ['Sin acceso', 'Ver', 'Editar'];

/* ── Candado: formatos (copiados de producción) ── */
function candFecha(f) { const m = String(f || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (m[3] + '/' + m[2] + '/' + m[1]) : String(f || ''); }
function candCorta(f) { const m = String(f || '').match(/^\d{4}-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/); return m ? (m[2] + '/' + m[1] + ' ' + m[3]) : String(f || ''); }
function candHace(desde, hoy) {
  const a = Date.parse(String(desde || '') + 'T12:00:00Z'), b = Date.parse(String(hoy || '') + 'T12:00:00Z');
  if (isNaN(a) || isNaN(b)) return '';
  const n = Math.round((b - a) / 86400000);
  if (n <= 0) return ' (hoy)';
  return ' (hace ' + n + (n === 1 ? ' día)' : ' días)');
}
const candDiasTxt = (d) => (d === 1 ? 'hoy' : (d === 0 ? 'todo' : '7 días'));

export default function Catalogo({ CFG }) {
  const TOKEN = getToken();
  const navigate = useNavigate();
  const esPersonal = CFG.ruta === 'personal';

  const [LISTA, setLista] = useState([]);
  const [DIRS, setDirs] = useState({});
  const [FILTRO, setFiltro] = useState('todos');
  const [ELEGIDO, setElegido] = useState('');
  const elegidoRef = useRef('');
  const [q, setQ] = useState('');
  const [YO, setYo] = useState(null);
  const [cargado, setCargado] = useState(false);
  /* facturacion-f1: catálogos del SAT y si puede editar datos fiscales (vienen con getDatosClientes) */
  const [FISCAL, setFiscal] = useState(null);

  const [capa, setCapa] = useState('Cargando…');
  const [falla, setFalla] = useState('');
  const [expirada, setExpirada] = useState(false);

  /* Formulario (telón): null = cerrado */
  const [forma, setForma] = useState(null);
  const primeroRef = useRef(null);
  /* Recuadro de la ficha que sustituye alert/confirm: { tipo:'bloqueo'|'borrar'|'estatus'|'error', ... } */
  const [fichaMsg, setFichaMsg] = useState(null);
  const [quitaDir, setQuitaDir] = useState('');   /* dirección que pide confirmación para quitarse */
  /* clientes-direccion-inline-v1 */
  const [dirNueva, setDirNueva] = useState(null);   /* { cli, etiqueta, texto, error, guardando } */
  const dirTextoRef = useRef(null), dirNuevaRef = useRef(null), fichaRef = useRef(null);

  /* permisos-v2-v1 */
  const [PERM_CAT, setPermCat] = useState(null);
  const [PERM_CAT_ERR, setPermCatErr] = useState('');
  const [PERM, setPerm] = useState({ id: '', est: null, orig: '', sinAsignar: false, err: '', guardando: false, vivo: false });
  /* permisos-fase2-v1 */
  const [CAND, setCand] = useState({ abierto: false, datos: null, cargando: false, err: '', quiere: null, cambiando: false, filtro: { idPersonal: '', dias: 7 } });

  const envRef = useRef(null), wrapRef = useRef(null);
  const reg = (id, L) => (L || LISTA).filter((r) => r.id === id)[0] || null;

  /* ── Carga ── */
  const cargar = useCallback(() => {
    setFalla(''); setCapa('Cargando…');
    api(CFG.ruta === 'clientes' ? 'getDatosClientes' : CFG.ruta === 'proveedores' ? 'getDatosProveedores' : 'getDatosPersonal', TOKEN)
      .then((d) => {
        const L = (d && d[CFG.coleccion]) || [];
        setLista(L);
        setDirs((d && d.direcciones) || {});
        setFiscal((d && d.fiscal) || null);
        if (!(elegidoRef.current && reg(elegidoRef.current, L))) { elegidoRef.current = ''; setElegido(''); }
        setFichaMsg(null); setQuitaDir('');
        setPerm((p) => ({ ...p, vivo: false }));
        setCargado(true);
        setCapa('');
      }, (e) => { setCapa(''); setFalla(emsg(e)); });
  }, [TOKEN, CFG]);   // eslint-disable-line react-hooks/exhaustive-deps

  function permCargaCatalogo() {
    api('permisosCatalogo', TOKEN).then((c) => {
      const ok = (c && c.modulos && c.especiales && c.perfiles) ? c : null;
      setPermCat(ok);
      setPermCatErr(ok ? '' : 'El servidor no devolvió el catálogo de permisos.');
      setPerm((p) => ({ ...p, id: '' }));
    }, (e) => { setPermCatErr(emsg(e)); });
  }

  useEffect(() => {
    if (!TOKEN) { setCapa(''); setExpirada(true); return; }
    api('getSesion', TOKEN).then((res) => {
      if (!res || res.error || !res.usuario) { setCapa(''); setExpirada(true); return; }
      setYo(res.usuario);
      if (esPersonal) permCargaCatalogo();
      cargar();
    }, () => { setCapa(''); setExpirada(true); });
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  /* El degradado del borde derecho solo aparece si de verdad hay algo más a la derecha (avisaDesliz). */
  useEffect(() => {
    const e = envRef.current, w = wrapRef.current; if (!e || !w) return undefined;
    const hay = () => e.classList.toggle('hayMas', w.scrollWidth - w.clientWidth - w.scrollLeft > 4);
    w.addEventListener('scroll', hay); window.addEventListener('resize', hay); hay();
    return () => { w.removeEventListener('scroll', hay); window.removeEventListener('resize', hay); };
  });

  /* ── Filtros ── */
  function defsFiltro() {
    const d = [['todos', 'Todos', LISTA.length]];
    if (esPersonal) {
      d.push(['activos', 'Activos', LISTA.filter(activo).length]);
      d.push(['inactivos', 'Inactivos', LISTA.filter((r) => !activo(r)).length]);
      d.push(['admins', 'Administradores', LISTA.filter((r) => r.nivel === 'Administrador total').length]);
      d.push(['tecnicos', 'Técnicos', LISTA.filter((r) => r.rol === 'Técnico').length]);
    } else {
      /* Los tipos salen de los datos, no de una lista fija: si mañana
         aparece un tipo nuevo en la base, el filtro aparece solo. */
      const vistos = {};
      LISTA.forEach((r) => { if (r.tipo) vistos[r.tipo] = (vistos[r.tipo] || 0) + 1; });
      Object.keys(vistos).sort().forEach((t) => { d.push(['tipo:' + t, t, vistos[t]]); });
      d.push(['sinTelefono', 'Sin teléfono', LISTA.filter((r) => !r.telefono).length]);
    }
    return d;
  }
  function pasaFiltro(r) {
    if (FILTRO === 'todos') return true;
    if (FILTRO === 'activos') return activo(r);
    if (FILTRO === 'inactivos') return !activo(r);
    if (FILTRO === 'admins') return r.nivel === 'Administrador total';
    if (FILTRO === 'tecnicos') return r.rol === 'Técnico';
    if (FILTRO === 'sinTelefono') return !r.telefono;
    if (FILTRO.indexOf('tipo:') === 0) return r.tipo === FILTRO.slice(5);
    return true;
  }
  function visibles() {
    const qq = sa(q).trim();
    return LISTA.filter((r) => {
      if (!pasaFiltro(r)) return false;
      if (!qq) return true;
      return sa([r.id, r.nombre, r.tipo, r.rol, r.nivel, r.usuario, r.contacto, r.telefono, r.correo, r.rfc, r.razon_social]
        .filter(Boolean).join(' ')).indexOf(qq) >= 0;
    });
  }

  /* ── Elegir ── (clientes-direccion-inline-v1: al elegir otro cliente la tarjeta se cierra) */
  function elegir(id) {
    if (dirNueva && id !== dirNueva.cli) cierraDireccion();
    elegidoRef.current = id; setElegido(id);
    setFichaMsg(null); setQuitaDir('');
    setPerm((p) => ({ ...p, vivo: false }));
  }

  /* ═══ permisos-v2-v1 ═══ */
  const permEsAdmin = () => !!(YO && YO.nivel === 'Administrador total' && YO.accesos && YO.accesos.personal);
  const permNombres = () => (PERM_CAT ? Object.keys(PERM_CAT.perfiles || {}) : []);
  function permCopia(p) {
    const m = {}, e = [];
    PERM_CAT.modulos.forEach((x) => {
      const v = (p && p.m) ? Number(p.m[x.clave]) : 0;
      m[x.clave] = (v === 1 || v === 2) ? v : 0;
    });
    PERM_CAT.especiales.forEach((x) => { if (p && p.e && p.e.indexOf(x.clave) >= 0) e.push(x.clave); });
    return { m, e };
  }
  const permClave = (est) => JSON.stringify(est.m) + '|' + est.e.slice().sort().join(',');
  function permIgual(nombre, est) {
    const p = PERM_CAT.perfiles[nombre]; if (!p) return false;
    const ok = PERM_CAT.modulos.every((x) => Number(p.m[x.clave]) === est.m[x.clave]);
    return ok && p.e.slice().sort().join(',') === est.e.slice().sort().join(',');
  }
  const permCalcula = (est) => permNombres().filter((n) => permIgual(n, est))[0] || 'Personalizado';
  function permInicial(r) {
    const est = permCopia(r.permisos || null);
    return { id: r.id, est, orig: permClave(est), sinAsignar: !r.permisos, err: '', guardando: false, vivo: false };
  }
  const permHay = (P) => !!(P.est && permClave(P.est) !== P.orig);
  /* El panel inicia el estado de la persona elegida (permInicia de producción) */
  const rSel = ELEGIDO ? reg(ELEGIDO) : null;
  const panelVisible = esPersonal && permEsAdmin() && !!rSel;
  const panelListo = panelVisible && !PERM_CAT_ERR && !!PERM_CAT;
  const PM = panelListo && PERM.id !== rSel.id ? permInicial(rSel) : PERM;
  useEffect(() => { if (panelListo && PERM.id !== rSel.id) setPerm(permInicial(rSel)); });
  /* perfil que se muestra: el de la tabla que se está editando (en cuanto se toca), o el guardado */
  function permActual(r) {
    if (PERM_CAT && PM.est && PM.id === r.id && PM.vivo) return (PM.sinAsignar && !permHay(PM)) ? '' : permCalcula(PM.est);
    return r.perfil || '';
  }
  const permPon = (cambio) => setPerm((p) => ({ ...(p.id === rSel.id ? p : permInicial(rSel)), ...cambio, err: '', vivo: true }));
  function permAplica(n) {
    const p = PERM_CAT.perfiles[n]; if (!p || PM.guardando) return;
    permPon({ est: permCopia(p) });
  }
  function permNivel(clave, n) {
    if (PM.guardando) return;
    permPon({ est: { m: { ...PM.est.m, [clave]: n }, e: PM.est.e.slice() } });
  }
  function permEsp(clave, on) {
    if (PM.guardando) return;
    const e = PM.est.e.slice(), k = e.indexOf(clave);
    if (on && k < 0) e.push(clave);
    if (!on && k >= 0) e.splice(k, 1);
    permPon({ est: { m: { ...PM.est.m }, e } });
  }
  function permDeshacer() {
    if (PM.guardando) return;
    setPerm({ ...permInicial(rSel), vivo: true });
  }
  function permGuardar() {
    const r = rSel; if (!r || PM.guardando || !permHay(PM)) return;
    const id = r.id;
    const envio = { perfil: permCalcula(PM.est), m: PM.est.m, e: PM.est.e.slice() };
    setPerm({ ...PM, guardando: true, err: '', vivo: true });
    api('guardarPermisos', TOKEN, id, envio).then((res) => {
      setLista((L) => L.map((x) => {
        if (x.id !== id) return x;
        const y = { ...x };
        if (res && res.persona) Object.keys(res.persona).forEach((k) => { y[k] = res.persona[k]; });
        if (res && res.permisos) { y.permisos = res.permisos; y.perfil = res.permisos.perfil || ''; }
        return y;
      }));
      setPerm((p) => (p.id === id ? { ...p, id: '', guardando: false, vivo: false } : p));   /* se vuelve a leer de lo guardado */
    }, (e) => {
      setPerm((p) => (p.id !== id ? p : { ...p, guardando: false, err: emsg(e), vivo: true }));
    });
  }

  /* ═══ permisos-fase2-v1: candado ═══ */
  function candCarga(filtro) {
    const f = filtro || CAND.filtro;
    setCand((c) => ({ ...c, cargando: true, err: '', filtro: f }));
    api('permisosCandadoEstado', TOKEN, { idPersonal: f.idPersonal, dias: f.dias }).then(
      (r) => setCand((c) => ({ ...c, cargando: false, datos: r || null })),
      (e) => setCand((c) => ({ ...c, cargando: false, err: emsg(e) })));
  }
  function candAlterna() {
    const ab = !CAND.abierto;
    setCand((c) => ({ ...c, abierto: ab }));
    if (ab) candCarga();
  }
  function candCambia() {
    if (CAND.quiere === null || CAND.cambiando) return;
    setCand((c) => ({ ...c, cambiando: true, err: '' }));
    api('permisosCandadoModo', TOKEN, CAND.quiere ? 'bloqueo' : 'registro').then(() => {
      setCand((c) => ({ ...c, cambiando: false, quiere: null }));
      candCarga();
    }, (e) => setCand((c) => ({ ...c, cambiando: false, err: emsg(e) })));
  }
  /* "Ajustar permisos": abre la ficha de esa persona con la misma función que usa la lista (elegir). */
  function candAjusta(id) {
    if (!reg(id)) { setCand((c) => ({ ...c, err: 'No encontré a esa persona en la lista. Pulsa Actualizar.' })); return; }
    setFiltro('todos'); setQ('');
    elegir(id);
    setTimeout(() => { const f = fichaRef.current; if (f && f.scrollIntoView) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 0);
  }

  /* ── Formulario ── */
  function abreForma(id) {
    const EDITANDO = id ? reg(id) : null;
    /* permisos-v2-v1: el perfil solo va en el alta */
    const CAMPOS = CFG.campos.filter((c) => !(c.soloAlta && EDITANDO));
    const val = {};
    CAMPOS.forEach((c) => {
      let v = c.k === 'contrasena' ? '' : (EDITANDO ? (EDITANDO[c.k] == null ? '' : String(EDITANDO[c.k])) : (c.def || ''));
      /* una select con un valor que no está en sus opciones se queda en blanco (como en producción) */
      if (c.opciones && c.k !== 'perfil' && c.opciones.indexOf(v) < 0) v = '';
      val[c.k] = v;
    });
    setForma({ EDITANDO, CAMPOS, val, error: '', dup: '', guardando: false });
    document.body.style.overflow = 'hidden';
  }
  function cierraForma() {
    setForma(null);
    document.body.style.overflow = '';
  }
  useEffect(() => {
    if (forma && primeroRef.current && !forma._enfocado) { primeroRef.current.focus(); forma._enfocado = true; }
  });
  const ponVal = (k, v) => setForma((f) => (f ? { ...f, val: { ...f.val, [k]: v } } : f));
  const errorForma = (m) => setForma((f) => (f ? { ...f, error: m, dup: '', guardando: false } : f));

  /* Opciones de perfil del alta: de permisosCatalogo; si aún no llega, "Cargando perfiles…" (deshabilitada).
     Cuando llega con el formulario abierto, se llena ahí mismo con el perfil por omisión. */
  const nomsPerfil = permNombres();
  useEffect(() => {
    if (!forma || forma.EDITANDO || !esPersonal || !nomsPerfil.length) return;
    const c = CFG.campos.filter((x) => x.k === 'perfil')[0];
    if (forma.val.perfil && nomsPerfil.indexOf(forma.val.perfil) >= 0) return;
    ponVal('perfil', (c && c.def && nomsPerfil.indexOf(c.def) >= 0) ? c.def : nomsPerfil[0]);
  });

  function guardar(confirmarDuplicado) {
    const f = forma; if (!f) return;
    const EDITANDO = f.EDITANDO;
    /* permisos-v2-v1: el alta no se envía sin perfil */
    if (!EDITANDO && esPersonal && !(f.val.perfil && nomsPerfil.indexOf(f.val.perfil) >= 0)) {
      errorForma('Elige el perfil de permisos. Si no aparece la lista, recarga la página con Ctrl+F5.'); return;
    }
    const d = {};
    for (let i = 0; i < f.CAMPOS.length; i++) {
      const c = f.CAMPOS[i];
      const v = String(f.val[c.k] == null ? '' : f.val[c.k]).trim();
      if (c.req && !v) { errorForma(c.et + ' es obligatorio.'); const el = document.getElementById('f-' + c.k); if (el) el.focus(); return; }
      if (c.fiscal && !(FISCAL && FISCAL.puedeEditar)) continue;   /* facturacion-f1: sin permiso no se mandan */
      d[c.k] = v;
    }
    /* facturacion-f1: revisión rápida (el servidor revisa todo de nuevo) */
    const malFiscal = fiscalMal(d);
    if (malFiscal) { errorForma(malFiscal[1]); const el = document.getElementById('f-' + malFiscal[0]); if (el) el.focus(); return; }
    if (!EDITANDO && esPersonal && !d.contrasena) { errorForma('La contraseña es obligatoria para dar de alta.'); return; }
    /* Al editar sin escribir contraseña no se manda el campo: mandarlo vacío
       haría que el servidor la reescribiera en blanco. */
    if (EDITANDO && !d.contrasena) delete d.contrasena;
    if (confirmarDuplicado === true) d.confirmarDuplicado = true;

    setForma({ ...f, guardando: true, error: '', dup: '' });
    const fn = (EDITANDO ? 'actualizar' : 'crear') + { clientes: 'Cliente', proveedores: 'Proveedor', personal: 'Personal' }[CFG.ruta];
    const p = EDITANDO ? api(fn, TOKEN, EDITANDO.id, d) : api(fn, TOKEN, d);
    p.then(() => { cierraForma(); cargar(); }, (e) => {
      const m = emsg(e);
      /* aplicar-clientes-duplicados: en producción era un confirm(); aquí se pregunta dentro de la ventana */
      if (CFG.ruta === 'clientes' && confirmarDuplicado !== true && /^Ya existe el cliente/.test(m)) {
        setForma((x) => (x ? { ...x, guardando: false, error: '', dup: m } : x));
        return;
      }
      errorForma(m);
    });
  }

  /* Escape cierra el formulario (y la tarjeta de dirección si el formulario no está abierto). */
  useEffect(() => {
    const k = (e) => {
      if (e.key !== 'Escape') return;
      if (forma) cierraForma();
      else if (dirNueva) cierraDireccion();
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  });
  useEffect(() => () => { document.body.style.overflow = ''; }, []);

  /* ── Borrar ──
     Se pregunta primero al servidor en cuántos lugares se usa. Confirmar a
     ciegas y que truene después es peor que avisar antes con el número. */
  const sufijo = { clientes: 'Cliente', proveedores: 'Proveedor', personal: 'Personal' }[CFG.ruta];
  function pideBorrar(id) {
    const r = reg(id); if (!r) return;
    setFichaMsg(null); setQuitaDir('');
    api('usoDe' + sufijo, TOKEN, id).then((uso) => {
      if (elegidoRef.current !== id) return;
      if (uso && uso.length) {
        const det = uso.map((u) => u.cuantos + ' ' + u.que).join(', ');
        setFichaMsg({ tipo: 'bloqueo', texto: 'No se puede borrar a ' + r.nombre + ': tiene ' + det + '.',
          texto2: esPersonal ? 'Desactívalo en vez de borrarlo — así su nombre sigue apareciendo en lo que ya hizo.'
            : 'Borrarlo dejaría esos registros sin dueño.' });
        return;
      }
      setFichaMsg({ tipo: 'borrar', id, texto: '¿Borrar a ' + r.nombre + '? Esto no se puede deshacer.' });
    }, (e) => setFichaMsg({ tipo: 'error', texto: emsg(e) }));
  }
  function confirmaBorrar(id) {
    setFichaMsg((m) => (m ? { ...m, trabajando: true } : m));
    api('eliminar' + sufijo, TOKEN, id).then(() => { elegidoRef.current = ''; setElegido(''); setFichaMsg(null); cargar(); },
      (e) => setFichaMsg({ tipo: 'error', texto: emsg(e) }));
  }
  function cambiaEstatus(id, estatus) {
    const r = reg(id); if (!r) return;
    if (estatus !== 'Activo') {
      setFichaMsg({ tipo: 'estatus', id, texto: '¿Desactivar a ' + r.nombre + '?',
        texto2: 'No podrá entrar al sistema y se le cerrará la sesión que tenga abierta.' });
      return;
    }
    hazEstatus(id, estatus);
  }
  function hazEstatus(id, estatus) {
    setFichaMsg((m) => (m ? { ...m, trabajando: true } : m));
    api('cambiarEstatusPersonal', TOKEN, id, estatus).then(() => { setFichaMsg(null); cargar(); },
      (e) => setFichaMsg({ tipo: 'error', texto: emsg(e) }));
  }

  /* ── Direcciones (solo clientes) · clientes-direccion-inline-v1 ── */
  function nuevaDireccion() {
    if (!ELEGIDO) return;
    setDirNueva({ cli: ELEGIDO, etiqueta: 'Obra', texto: '', error: '', guardando: false, abre: Date.now() });
  }
  function cierraDireccion() { setDirNueva(null); }
  useEffect(() => {
    if (dirNueva && dirNueva.abre && dirNuevaRef.current) {
      dirNuevaRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      if (dirTextoRef.current) dirTextoRef.current.focus();
      setDirNueva((d) => (d ? { ...d, abre: 0 } : d));
    }
  }, [dirNueva]);
  function guardaDireccion() {
    const d = dirNueva; if (!d) return;
    const etiqueta = String(d.etiqueta).trim(), direccion = String(d.texto).trim();
    if (!direccion) { setDirNueva({ ...d, error: 'La dirección es obligatoria.' }); if (dirTextoRef.current) dirTextoRef.current.focus(); return; }
    if (!d.cli) { setDirNueva({ ...d, error: 'Elige primero un cliente.' }); return; }
    setDirNueva({ ...d, guardando: true });
    api('crearDireccion', TOKEN, { idCliente: d.cli, etiqueta, direccion }).then(() => { cierraDireccion(); cargar(); },
      (e) => setDirNueva((x) => (x ? { ...x, guardando: false, error: emsg(e) } : x)));
  }
  function borraDireccion(id) {
    setQuitaDir('');
    api('eliminarDireccion', TOKEN, id).then(() => cargar(), (e) => setFichaMsg({ tipo: 'error', texto: emsg(e) }));
  }

  /* ── Exportar lo que se está viendo ── */
  function exportar() {
    const arr = visibles();
    const llaves = ['id'].concat(CFG.campos.filter((c) => c.k !== 'contrasena').map((c) => c.k));
    if (CFG.ruta === 'personal') llaves.push('estatus');
    const cel = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    /* El BOM va porque sin él Excel en Windows abre los acentos como ├í. */
    const csv = '﻿' + [llaves.map(cel).join(',')].concat(
      arr.map((r) => llaves.map((k) => cel(r[k])).join(','))).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = CFG.ruta + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  }

  /* ══════════════ Pintado ══════════════ */
  const arr = visibles();
  const bajada = !cargado ? 'Cargando…' : (arr.length === LISTA.length ? LISTA.length + ' registro(s)' : arr.length + ' de ' + LISTA.length);

  /* facturacion-f1: datos fiscales en la ficha */
  function etCatalogo(cat, v) {
    const L = (FISCAL && FISCAL[cat]) || [];
    const x = L.filter((o) => o.c === v)[0];
    return x ? (x.c + ' · ' + x.t) : v;
  }
  function fichaFiscal(r) {
    const cs = CFG.campos.filter((c) => c.fiscal);
    if (!cs.length) return null;
    const listos = r.rfc && r.razon_social && r.regimen_fiscal && r.cp_fiscal;
    const alguno = cs.some((c) => c.k !== 'uso_cfdi' && r[c.k]);   /* uso_cfdi trae G03 por omisión */
    return (<>
      <div className="subtitulo">Datos fiscales
        {listos ? <span className="pill ok" style={{ textTransform: 'none', letterSpacing: 0 }}>listos para facturar</span>
          : alguno ? <span className="pill ojo" style={{ textTransform: 'none', letterSpacing: 0 }}>incompletos</span> : null}</div>
      {alguno ? (<dl className="desglose" style={{ borderTop: 0, paddingTop: 0 }}>
        {cs.map((c) => {
          const v = r[c.k];
          let dd;
          if (!v) dd = <dd className="apagado">sin capturar</dd>;
          else if (c.catalogo) dd = <dd>{etCatalogo(c.catalogo, v)}</dd>;
          else if (c.tipo === 'email') dd = <dd><a href={'mailto:' + v}>{v}</a></dd>;
          else dd = <dd>{v}</dd>;
          return <Fragment key={c.k}><dt>{c.et}</dt>{dd}</Fragment>;
        })}
      </dl>) : (<div style={{ padding: '0 18px 14px', fontSize: 12.5, color: 'var(--texto-3)' }}>
        Sin datos fiscales. Captúralos con «Editar» para poder facturarle.</div>)}
    </>);
  }

  function ficha() {
    const r = rSel;
    if (!r) {
      return (<div className="sinElegir"><span className="ic">◧</span>Elige {CFG.articulo} {CFG.singular} de la lista para ver su ficha.</div>);
    }
    const pillPerfil = permActual(r);
    const ds = DIRS[r.id] || [];
    return (<>
      <div className="fichaTop"><div className="nom">{r.nombre || '—'}</div>
        <div className="meta">{r.id}</div>
        <div className="etiquetas">
          {esPersonal ? <>
            {activo(r) ? <span className="pill ok">activo</span> : <span className="pill gris">inactivo</span>}
            <span id="permPill" className={'pill ' + (pillPerfil === 'Administrador' ? 'ojo' : 'info')} style={pillPerfil ? undefined : { display: 'none' }}>{pillPerfil}</span>
            {YO && YO.id === r.id && <span className="pill info">eres tú</span>}
          </> : r.tipo ? <span className="pill info">{r.tipo}</span> : null}
        </div>
      </div>

      <dl className="desglose">
        {CFG.campos.filter((c) => !c.fiscal && !(c.k === 'nombre' || c.k === 'tipo' || c.k === 'contrasena' || c.k === 'notas')).map((c) => {
          const v = r[c.k];
          let dd;
          if (c.k === 'telefono' && v) dd = <dd><a href={'tel:' + String(v).replace(/[^0-9+]/g, '')}>{v}</a></dd>;
          else if (c.k === 'correo' && v) dd = <dd><a href={'mailto:' + v}>{v}</a></dd>;
          else dd = v ? <dd>{v}</dd> : <dd className="apagado">sin capturar</dd>;
          return <Fragment key={c.k}><dt>{c.et}</dt>{dd}</Fragment>;
        })}
      </dl>

      {r.notas ? <>
        <div className="subtitulo">Notas</div>
        <div style={{ padding: '0 18px 14px', fontSize: 12.5, lineHeight: 1.6, color: 'var(--texto-2)', whiteSpace: 'pre-wrap' }}>{r.notas}</div>
      </> : null}

      {fichaFiscal(r)}

      {CFG.direcciones && <>
        <div className="subtitulo">Direcciones · {ds.length}
          <button type="button" className="btnMini" onClick={nuevaDireccion}>+ Agregar</button></div>
        {ds.length ? ds.map((d) => (
          <div className="dir" key={d.id}><div className="d"><b>{d.etiqueta || 'Otra'}</b><span>{d.direccion || ''}</span></div>
            {quitaDir === d.id
              ? <div className="quita">¿Quitar?
                <button type="button" className="btn peligro" onClick={() => borraDireccion(d.id)}>Sí, quitar</button>
                <button type="button" className="btn sec" onClick={() => setQuitaDir('')}>No</button></div>
              : <button type="button" className="x" title="Quitar dirección" onClick={() => setQuitaDir(d.id)}>✕</button>}
          </div>))
          : <div style={{ padding: '10px 18px 14px', fontSize: 12.5, color: 'var(--texto-3)' }}>
            Sin direcciones capturadas. Las que agregues aquí aparecen en el selector de Reportes.</div>}
      </>}

      {permPanel(r)}

      <div className="accionesFicha">
        <button type="button" className="btn pri" onClick={() => abreForma(r.id)}>Editar</button>
        {esPersonal && (activo(r)
          ? <button type="button" className="btn sec" onClick={() => cambiaEstatus(r.id, 'Inactivo')}>Desactivar</button>
          : <button type="button" className="btn sec" onClick={() => cambiaEstatus(r.id, 'Activo')}>Activar</button>)}
        <button type="button" className="btn peligro" onClick={() => pideBorrar(r.id)}>Borrar</button>
      </div>
      {mensajeFicha()}
    </>);
  }

  function mensajeFicha() {
    const m = fichaMsg; if (!m) return null;
    if (m.tipo === 'error') {
      return (<div className="confirmaFicha mal" role="alert">{m.texto}
        <div className="acc"><button type="button" className="btn sec" onClick={() => setFichaMsg(null)}>Cerrar</button></div></div>);
    }
    if (m.tipo === 'bloqueo') {
      return (<div className="confirmaFicha" role="alert"><b>{m.texto}</b><div>{m.texto2}</div>
        <div className="acc"><button type="button" className="btn sec" onClick={() => setFichaMsg(null)}>Entendido</button></div></div>);
    }
    const borrar = m.tipo === 'borrar';
    return (<div className="confirmaFicha">
      <b>{m.texto}</b>{m.texto2 && <div>{m.texto2}</div>}
      <div className="acc">
        <button type="button" className={'btn ' + (borrar ? 'peligro' : 'pri')} disabled={!!m.trabajando}
          onClick={() => (borrar ? confirmaBorrar(m.id) : hazEstatus(m.id, 'Inactivo'))}>
          {m.trabajando ? (borrar ? 'Borrando…' : 'Guardando…') : (borrar ? 'Sí, borrar' : 'Sí, desactivar')}</button>
        <button type="button" className="btn sec" disabled={!!m.trabajando} onClick={() => setFichaMsg(null)}>Cancelar</button>
      </div></div>);
  }

  /* permisos-v2-v1: perfil + módulos + especiales (solo el administrador lo ve) */
  function permPanel(r) {
    if (!esPersonal || !permEsAdmin()) return null;
    let h;
    if (PERM_CAT_ERR) h = <><div className="subtitulo">Permisos</div><div className="errorForma permError">No se pudo cargar el catálogo de permisos: {PERM_CAT_ERR}</div></>;
    else if (!PERM_CAT) h = <><div className="subtitulo">Permisos</div><div className="ayuda">Cargando permisos…</div></>;
    else {
      const propia = !!(YO && YO.id === r.id);
      const est = PM.est, hay = !propia && permHay(PM);
      const actual = (PM.sinAsignar && !hay) ? '' : permCalcula(est);
      let grupo = null;
      const filas = [];
      PERM_CAT.modulos.forEach((x) => {
        if (x.grupo !== grupo) { grupo = x.grupo; filas.push(<tr className="grupo" key={'g' + grupo}><td colSpan={2}>{grupo}</td></tr>); }
        const v = est.m[x.clave];
        filas.push(<tr key={x.clave}><td><div className="mod"><span className="ic">{x.icono}</span><div>{x.nombre}
          {x.ayuda ? <small>{x.ayuda}</small> : null}</div></div></td>
          <td style={{ textAlign: 'right' }}><div className="seg">{[0, 1, 2].map((n) => (
            <button key={n} type="button" className={'n' + n + (v === n ? ' on' : '')} disabled={propia}
              onClick={propia ? undefined : () => permNivel(x.clave, n)}>{PERM_NIV[n]}</button>))}</div></td></tr>);
      });
      const dis = !(hay && !PM.guardando);
      h = <>
        <div className="subtitulo">Perfil</div>
        {propia && <div className="aviso ojo">🔒 Son tus propios permisos: se muestran pero no se pueden cambiar desde tu cuenta. Así nadie se da permisos a sí mismo ni se deja fuera por error.</div>}
        <div className="perfiles">{permNombres().concat(['Personalizado']).map((n) => (
          <button key={n} type="button" className={'perfil' + (n === actual ? ' on' : '') + (n === 'Personalizado' ? ' pers' : '')}
            disabled={n === 'Personalizado' || propia} onClick={() => permAplica(n)}>{n}</button>))}</div>
        {PM.sinAsignar && !hay && <div className="aviso info">Sin permisos asignados. Elige un perfil para empezar.</div>}
        {!propia && <div className="ayuda">Al elegir un perfil se llena la tabla. Después puedes ajustar módulo por módulo y el perfil pasa a <b>Personalizado</b>.</div>}

        <div className="subtitulo">Acceso por módulo</div>
        <div className="ayuda">En esta fase, Ver y Editar abren el módulo; la diferencia entre ver y modificar se aplica en la siguiente fase.</div>
        <table className="mods"><tbody>{filas}</tbody></table>

        <div className="subtitulo">Permisos especiales</div>
        <div className="ayuda">Se guardan desde ya. El sistema los hará respetar en la siguiente fase; mientras tanto, autorizar solicitudes, quitar facturas y eliminar cuentas solo las hace quien tenga «Administrar usuarios».</div>
        <div className="esp">{PERM_CAT.especiales.map((x) => (
          <label key={x.clave}><input type="checkbox" checked={est.e.indexOf(x.clave) >= 0} disabled={propia}
            onChange={propia ? undefined : (e) => permEsp(x.clave, e.target.checked)} /><div><b>{x.nombre}</b><span>{x.ayuda}</span></div></label>))}</div>

        {!propia && <>
          {PM.err && <div className="errorForma permError">{PM.err}</div>}
          {hay && <div className="aviso info">Hay cambios sin guardar. Al guardar, {String(r.nombre || '').trim().split(/\s+/)[0]} los tendrá en su siguiente clic (no necesita volver a entrar).</div>}
          <div className="permAcciones">
            <button type="button" className="btn pri" onClick={permGuardar} disabled={dis}>{PM.guardando ? 'Guardando…' : 'Guardar permisos'}</button>
            <button type="button" className="btn sec" onClick={permDeshacer} disabled={dis}>Deshacer cambios</button>
          </div>
        </>}
      </>;
    }
    return <div className="permPanel" id="permPanel">{h}</div>;
  }

  /* permisos-fase2-v1: panel del candado */
  function candPanel() {
    if (!CAND.abierto) return null;
    const d = CAND.datos;
    if (!d) {
      return (<div className="tarjeta candPanel">{CAND.err
        ? <><div className="subtitulo" style={{ borderTop: 'none' }}>Candado de permisos</div><div className="errorForma">{CAND.err}</div></>
        : <div className="candCarga">Cargando…</div>}</div>);
    }
    const act = d.modo === 'bloqueo';
    const qq = CAND.quiere;
    const c = d.cifras || {};
    const filas = d.filas || [];
    const sp = (d.sinPantalla || []).filter((x) => x.falta === 'sin_mapa');
    const sv = (d.sinPantalla || []).filter((x) => x.falta === 'sin_v2');
    const veces = (x) => x.veces + (Number(x.veces) === 1 ? ' vez' : ' veces');
    return (<div className="tarjeta candPanel">
      <div className="cab"><div><div className="t">Candado de permisos{' '}
        {act ? <span className="pill ok">Candado activo</span> : <span className="pill ojo">Modo registro</span>}</div>
        <div className="m">{act
          ? <>Activo desde el <b>{candFecha(d.desde)}</b>. Quien no tenga permiso ve un mensaje de error. La lista de abajo ahora muestra lo que <b>sí se bloqueó</b>.</>
          : <>Desde el <b>{candFecha(d.desde)}</b>{candHace(d.desde, d.hoy)}. Nadie se queda bloqueado: el servidor solo anota lo que habría bloqueado con los permisos de cada persona. Revisa la lista y ajusta los permisos antes de activar el candado.</>}
        </div></div>
        <div className="der">{act
          ? <button type="button" className="btn sec" onClick={() => setCand((x) => ({ ...x, quiere: false, err: '' }))}>Volver a modo registro</button>
          : <button type="button" className="btn pri" onClick={() => setCand((x) => ({ ...x, quiere: true, err: '' }))}>Activar candado</button>}</div>
      </div>
      <div className={'confirma' + (qq !== null ? ' on' : '')}>
        <b>{qq ? '¿Activar el candado?' : '¿Volver a modo registro?'}</b>
        <div>{qq ? 'A partir de ahora, quien no tenga permiso verá un mensaje de error en lugar de hacer la acción. Tú, como administrador, sigues pudiendo todo. Puedes volver a modo registro en cualquier momento.'
          : 'El servidor dejará de bloquear y solo anotará lo que habría bloqueado.'}</div>
        <div className="acc"><button type="button" className="btn pri chico" onClick={candCambia} disabled={CAND.cambiando}>
          {CAND.cambiando ? 'Guardando…' : (qq ? 'Sí, activar' : 'Sí, volver a registro')}</button>
          <button type="button" className="btn sec chico" onClick={() => setCand((x) => ({ ...x, quiere: null }))} disabled={CAND.cambiando}>Cancelar</button></div>
      </div>
      {CAND.err && <div className="errorForma">{CAND.err}</div>}

      <div className="cifras">
        <div className="cifra"><b>{c.veces || 0}</b><span>{act ? 'veces que se bloqueó' : 'veces que se habría bloqueado'} ({candDiasTxt(d.dias)})</span></div>
        <div className="cifra"><b>{c.personas || 0}</b><span>personas afectadas</span></div>
        <div className="cifra"><b>{c.acciones || 0}</b><span>acciones distintas</span></div>
        <div className="cifra"><b>{c.sinPantalla || 0}</b><span>funciones sin pantalla usadas</span></div>
      </div>

      <div className="subtitulo">{act ? 'Lo que se bloqueó' : 'Lo que se habría bloqueado'}</div>
      <div className="filtros">
        <select id="candPersona" value={CAND.filtro.idPersonal} onChange={(e) => candCarga({ ...CAND.filtro, idPersonal: e.target.value })}>
          <option value="">Todas las personas</option>
          {(d.personas || []).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
        </select>
        <select id="candDias" value={CAND.filtro.dias} onChange={(e) => candCarga({ ...CAND.filtro, dias: Number(e.target.value) })}>
          {[[7, 'Últimos 7 días'], [1, 'Hoy'], [0, 'Todo']].map((o) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}
        </select>
      </div>

      <div className="envoltura"><table className="reg"><thead><tr><th>Persona</th><th>Qué intentó</th><th>Pantalla</th><th>Le falta</th><th style={{ textAlign: 'right' }}>Veces</th><th>Última vez</th><th></th></tr></thead><tbody>
        {!filas.length
          ? <tr><td colSpan={7}><div className="vacio"><b>{act ? 'No se bloqueó nada' : 'Nada se habría bloqueado'}</b>en este periodo.</div></td></tr>
          : filas.map((r, i) => {
            const pill = r.tipoFalta === 'Especial' ? <><span className="pill ojo">Especial</span> </> : (r.tipoFalta === 'Editar' ? <><span className="pill ok">Editar</span> </> : (r.tipoFalta === 'Ver' ? <><span className="pill info">Ver</span> </> : null));
            const pant = r.pantalla || (r.descarga ? 'Liga directa' : '—');
            return (<tr key={i}><td><b>{r.nombre}</b>{r.perfil ? <small>{r.perfil}</small> : null}</td>
              <td>{r.descripcion}<small>{r.fn}</small></td>
              <td>{pant}</td>
              <td>{pill}{r.tipoFalta ? r.detalleFalta : r.falta}{r.otrosFalta ? <> <small>{r.otrosFalta}</small></> : null}</td>
              <td className="num">{r.veces}</td>
              <td>{candCorta(r.ultima)}</td>
              <td><button type="button" className="btn sec chico" onClick={() => candAjusta(r.idPersonal)}>Ajustar permisos</button></td></tr>);
          })}
      </tbody></table></div>
      <div className="aviso info">Si algo de esta lista <b>sí debe poder hacerlo</b>, usa &quot;Ajustar permisos&quot;: se abre su ficha y le das el nivel o el especial que le falta. Si <b>no debe hacerlo</b>, déjalo así: con el candado activo ya no podrá.</div>

      <div className="subtitulo">Funciones que no usa ninguna pantalla</div>
      <div className="aviso ojo">Solo piden sesión, sin revisar módulo. Se anotan para saber si alguien las usa:{' '}
        {sp.length ? sp.map((x, i) => <span key={i}>{i > 0 && ' · '}<b>{x.fn}</b> ({x.nombre}, {veces(x)})</span>) : 'nadie las usó en este periodo.'}</div>
      {sv.length > 0 && <div className="aviso ojo">Sin permisos del modelo nuevo (no se les revisa nada):{' '}
        {sv.map((x, i) => <span key={i}>{i > 0 && ' · '}<b>{x.nombre}</b> · {x.fn} ({veces(x)})</span>)}</div>}
    </div>);
  }

  /* ── Formulario: campos (los marcados "par" se acomodan de dos en dos) ── */
  function camposForma() {
    const f = forma, out = [];
    let grupo = null;
    f.CAMPOS.forEach((c, i) => {
      const sig = f.CAMPOS[i + 1];
      if (c.par && !grupo && sig && sig.par) grupo = [];
      const tipo = (c.opciones || c.catalogo) ? 'select' : c.largo ? 'textarea' : (c.tipo || 'text');
      const id = 'f-' + c.k;
      const mayus = vaEnMayusculas(id, tipo);
      const v = f.val[c.k] == null ? '' : f.val[c.k];
      /* facturacion-f1: los datos fiscales quedan de solo lectura si no tiene Editar en Clientes ni en Facturación */
      const soloLee = c.fiscal && !(FISCAL && FISCAL.puedeEditar);
      const cambia = (e) => ponVal(c.k, c.numerico ? e.target.value.replace(/\D/g, '').slice(0, c.max || 99) : mayus ? up(e) : e.target.value);
      if (c.seccion) {
        out.push(<div className="subtitulo" key={'sec' + c.k} style={{ padding: '14px 0 2px', margin: '6px 0 0' }}>{c.seccion}</div>);
        if (soloLee) out.push(<div className="pista" key={'secp' + c.k}>Solo lectura: para cambiarlos necesitas Editar en Clientes o en Facturación.</div>);
      }
      let control;
      if (c.catalogo) {
        let L = (FISCAL && FISCAL[c.catalogo]) || [];
        /* el régimen se filtra por el tipo de persona del RFC (12 = moral, 13 = física) */
        const rfc = String(f.val.rfc || '').trim();
        if (c.catalogo === 'regimenes' && /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/.test(rfc) && rfc !== 'XAXX010101000' && rfc !== 'XEXX010101000') {
          const moral = rfc.length === 12;
          L = L.filter((o) => (moral ? o.m : o.f) || o.c === v);
        }
        control = (<select id={id} ref={i === 0 ? primeroRef : undefined} value={v} onChange={cambia} disabled={soloLee || !FISCAL}>
          <option value="">{FISCAL ? '— Sin capturar —' : 'Cargando catálogo…'}</option>
          {v && !L.some((o) => o.c === v) && <option value={v}>{v}</option>}
          {L.map((o) => <option key={o.c} value={o.c}>{o.c + ' · ' + o.t}</option>)}
        </select>);
      } else if (c.opciones) {
        if (c.k === 'perfil') {
          control = (<select id={id} ref={i === 0 ? primeroRef : undefined} value={nomsPerfil.length ? v : ''} onChange={cambia} disabled={!nomsPerfil.length}>
            {nomsPerfil.length ? nomsPerfil.map((o) => <option key={o} value={o}>{o}</option>)
              : <option value="" disabled>Cargando perfiles…</option>}
          </select>);
        } else {
          control = (<select id={id} ref={i === 0 ? primeroRef : undefined} value={v} onChange={cambia}>
            {v === '' && <option value="" hidden />}
            {c.opciones.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>);
        }
      } else if (c.largo) {
        control = <textarea id={id} ref={i === 0 ? primeroRef : undefined} value={v} onChange={cambia} />;
      } else {
        control = <input id={id} ref={i === 0 ? primeroRef : undefined} type={c.tipo || 'text'} value={v} onChange={cambia}
          autoComplete={c.tipo === 'password' ? 'new-password' : c.fiscal ? 'off' : undefined} maxLength={c.max || undefined}
          inputMode={c.numerico ? 'numeric' : undefined} readOnly={soloLee || undefined} />;
      }
      let dup = null;
      /* aplicar-clientes-duplicados: aviso mientras escribes */
      if (CFG.ruta === 'clientes' && c.k === 'nombre') {
        const n = nn(v);
        const ya = n ? LISTA.filter((r) => (!f.EDITANDO || r.id !== f.EDITANDO.id) && nn(r.nombre) === n)[0] : null;
        dup = ya ? (<div id="avisoDup" style={{ display: 'block', marginTop: 6, padding: '8px 10px', borderRadius: 8, background: '#fff4e5', border: '1px solid #f0a53a', color: '#8a4b00', fontSize: 13 }}>
          ⚠ Ya existe un cliente con ese nombre: {ya.nombre} ({ya.id}){ya.contacto ? ' · ' + ya.contacto : ''}. Revisa la lista antes de crearlo otra vez.</div>) : null;
      }
      const campo = (<div className="campo" key={c.k}>
        <label htmlFor={id}>{c.et}{c.req ? ' *' : ''}</label>
        {control}
        {c.pista && <div className="pista">{c.pista}</div>}
        {dup}
      </div>);
      if (grupo) grupo.push(campo); else out.push(campo);
      if (grupo && (!sig || !sig.par || !c.par)) { out.push(<div className="dosCampos" key={'par' + i}>{grupo}</div>); grupo = null; }
    });
    if (grupo) out.push(<div className="dosCampos" key="parFin">{grupo}</div>);
    return out;
  }

  const verCand = esPersonal && cargado && permEsAdmin();
  const conDir = !!dirNueva;

  return (
    <div className="cat">
      <div className="principal">
        <header className="cabecera">
          <BotonMenu />
          <div>
            <div className="titulo">{CFG.titulo}</div>
            <div className="bajada">{bajada}</div>
          </div>
          <div className="acciones">
            <button type="button" className="btn sec" onClick={cargar}>↻<span className="rotulo"> Actualizar</span></button>
            <button type="button" className="btn sec" onClick={exportar}>⇩<span className="rotulo"> Exportar</span></button>
            <button type="button" className="btn pri" onClick={() => abreForma(null)}>+<span className="rotulo"> {CFG.nuevo}</span></button>
          </div>
        </header>

        <main className="lienzo">
          {esPersonal && (/* permisos-fase2-v1 */
            <div id="candZona" className="candZona" style={verCand ? undefined : { display: 'none' }}>
              {verCand && <><div className="candBarra"><button type="button" className="btn sec" id="candBtn" onClick={candAlterna}>Candado de permisos</button></div>
                <div id="candPanel">{candPanel()}</div></>}
            </div>)}
          <div className={'conFicha' + (conDir ? ' conDir' : '')}>
            <div className="tarjeta" style={{ marginBottom: 0 }}>
              <div className="buscador">
                <span className="lupa">⌕</span>
                <input id="q" type="text" autoComplete="off" placeholder={CFG.buscar} value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <div className="filtros" id="filtros">
                {cargado && defsFiltro().map((d) => (
                  <button key={d[0]} type="button" className="filtro" data-f={d[0]} aria-pressed={FILTRO === d[0]}
                    onClick={() => setFiltro(d[0])}>{d[1]}<span className="n">{d[2]}</span></button>))}
              </div>
              <div className="listaCat conDesliz" id="envoltura" ref={envRef}>
                <div className="tablaWrap" ref={wrapRef}>
                  <table>
                    <thead><tr>{CFG.columnas.map((c) => <th key={c.clave} className={c.clase}>{c.et}</th>)}</tr></thead>
                    <tbody id="filas">
                      {!cargado ? null : !arr.length
                        ? <tr><td colSpan={CFG.columnas.length}><div className="vacio"><b>Nada coincide</b>Prueba con otra palabra o quita el filtro.</div></td></tr>
                        : arr.map((r) => {
                          const apagado = esPersonal && !activo(r);
                          return (<tr key={r.id} className={'clic' + (apagado ? ' apagadoFila' : '') + (r.id === ELEGIDO ? ' elegido' : '')}
                            data-id={r.id} onClick={() => elegir(r.id)}>
                            {CFG.columnas.map((c) => (c.principal
                              ? <td key={c.clave} className={c.clase}><div className="nombreCat">{r[c.clave] || '—'}
                                {apagado && <> <span className="pill gris">inactivo</span></>}</div>
                                <div className="idCat">{r.id}</div></td>
                              : <td key={c.clave} className={c.clase}>{r[c.clave] || '—'}</td>))}
                          </tr>);
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="tarjeta ficha" id="ficha" ref={fichaRef} style={{ marginBottom: 0 }}>{ficha()}</div>

            {dirNueva && (/* clientes-direccion-inline-v1 */
              <div className="tarjeta" id="dirNueva" ref={dirNuevaRef} style={{ marginBottom: 0 }}>
                <div className="cabDir" id="dirCli">{(reg(dirNueva.cli) || {}).nombre || ''}</div><h2>Nueva dirección</h2>
                {dirNueva.error && <div className="errorForma" id="errorDir" style={{ marginTop: 12 }}>{dirNueva.error}</div>}
                <div className="campos"><div className="dosCol">
                  <div className="campo"><label htmlFor="dirEtiqueta">Etiqueta</label>
                    <input id="dirEtiqueta" type="text" maxLength={40} autoComplete="off" value={dirNueva.etiqueta}
                      onChange={(e) => { const v = up(e); setDirNueva((d) => ({ ...d, etiqueta: v })); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (dirTextoRef.current) dirTextoRef.current.focus(); } }} />
                    <div className="pista">Casa, Oficina, Obra…</div></div>
                  <div className="campo"><label htmlFor="dirTexto">Dirección completa</label>
                    <input id="dirTexto" ref={dirTextoRef} type="text" autoComplete="off" value={dirNueva.texto}
                      onChange={(e) => { const v = up(e); setDirNueva((d) => ({ ...d, texto: v })); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); guardaDireccion(); } }} /></div>
                </div></div>
                <div className="pieDir"><button className="btn sec" type="button" onClick={cierraDireccion}>Cancelar</button>
                  <button className="btn pri" type="button" id="btnDir" disabled={dirNueva.guardando} onClick={guardaDireccion}>Guardar dirección</button></div>
              </div>)}
          </div>
        </main>
      </div>

      {forma && (
        <div className="telon" id="telon" onClick={(e) => { if (e.target === e.currentTarget) cierraForma(); }}>
          <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="tituloForma">
            <h2 id="tituloForma">{forma.EDITANDO ? ('Editar ' + CFG.singular + ' · ' + forma.EDITANDO.id) : CFG.nuevo}</h2>
            {forma.error && <div className="errorForma" id="errorForma">{forma.error}</div>}
            {forma.dup && (/* aplicar-clientes-duplicados: antes confirm() del navegador */
              <div className="errorForma" id="errorForma">{forma.dup}
                <div style={{ marginTop: 6 }}><b>¿Crearlo de todos modos?</b></div>
                <div className="acc">
                  <button type="button" className="btn pri" onClick={() => guardar(true)}>Sí, es otro cliente</button>
                  <button type="button" className="btn sec" onClick={() => errorForma(forma.dup)}>Revisar la lista</button>
                </div></div>)}
            <div className="campos" id="campos">{camposForma()}</div>
            <div className="pieDialogo">
              <button type="button" className="btn sec" onClick={cierraForma}>Cancelar</button>
              <button type="button" className="btn pri" id="btnGuardar" disabled={forma.guardando} onClick={() => guardar()}>Guardar</button>
            </div>
          </div>
        </div>
      )}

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
    </div>
  );
}
