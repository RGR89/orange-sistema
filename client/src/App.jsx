/* Concha de la SPA: inicio de sesión + menú lateral, fieles a producción (public/login.html, la barra lateral de
   las pantallas public/*.html y los parches de gas-shim.js). Estilos aislados en Shell.css y pages/Login.css.
   - Módulos sin acceso: desaparecen del menú (y el título de sección que se queda vacío). menu-oculto-v1.
   - Computadora: menú en íconos que se abre al pasar el ratón (menu-auto-v2). Celular (≤860 px): cajón con ☰ y velo.
   - El ☰ va en la cabecera de cada pantalla (BotonMenu de ./shell). El 🌙/☀️ va SOLO aquí, en el pie del menú (tema-menu-v1).
   - menu-fijo-v1: el botón 📌 del pie deja el menú siempre abierto en computadora (localStorage od_menu_fijo).
   - ux-navegacion-v1: router con createBrowserRouter (permite avisar de cambios sin guardar); ver navegacion.jsx.
   - Usuario monitor (accesos.calendario === 'solo'): solo el Calendario a pantalla completa, sin menú. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createBrowserRouter, RouterProvider, Outlet, NavLink, Navigate, useLocation } from 'react-router-dom';
import { api, getToken, setToken } from './api';
import { ShellCtx } from './shell';
import { BASE, GuardiaCambios, iniciaNavegacion, puedeSalir, useCapa, vaSinPreguntar } from './navegacion';
import { MARCA_SVG } from './marca';
import './Shell.css';
import Login from './pages/Login';
import Tablero from './pages/Tablero';
import Clientes from './pages/Clientes';
import Proveedores from './pages/Proveedores';
import Personal from './pages/Personal';
import Avisos from './pages/Avisos';
import Almacen from './pages/Almacen';
import Inventario from './pages/Inventario';
import Calendario from './pages/Calendario';
import Consultas from './pages/Consultas';
import Polizas from './pages/Polizas';
import Cobranza from './pages/Cobranza';
import Reportes from './pages/Reportes';
import Proyectos from './pages/Proyectos';
import Cotizaciones from './pages/Cotizaciones';
import Levantamientos from './pages/Levantamientos';

const ES_PRUEBAS = location.hostname === '192.168.88.81';

/* Menú de producción: secciones, orden, íconos y nombres tal cual. [permiso, ruta, ícono, texto, título de la pestaña] */
const MENU = [
  ['Principal', [
    ['tablero', '/', '🎛️', 'Tablero', 'Tablero'],
    ['calendario', '/calendario', '📅', 'Calendario', 'Calendario'],
    ['cotizacion', '/cotizaciones', '🧾', 'Cotizaciones', 'Cotización'],
    ['proyectos', '/proyectos', '🏗️', 'Proyectos', 'Proyectos'],
  ]],
  ['Operaciones', [
    ['levantamientos', '/levantamientos', '📐', 'Levantamientos', 'Levantamientos'],   /* levantamientos-v1 */
    ['almacen', '/almacen', '📦', 'Almacén', 'Almacén'],
    ['inventario', '/inventario', '📊', 'Inventario', 'Inventario'],
    ['reportes', '/reportes', '📝', 'Reportes de servicio', 'Reportes de servicio'],
    ['consultas', '/consultas', '📋', 'Consultas', 'Consultas'],
    ['cobranza', '/cobranza', '💰', 'Cobranza', 'Cobranza'],
    ['polizas', '/polizas', '🛡️', 'Pólizas', 'Pólizas'],
  ]],
  ['Catálogos', [
    ['clientes', '/clientes', '👥', 'Clientes', 'Clientes'],
    ['proveedores', '/proveedores', '🚚', 'Proveedores', 'Proveedores'],
    ['personal', '/personal', '🪪', 'Personal', 'Personal'],
    ['avisos', '/avisos', '🔔', 'Avisos', 'Avisos'],
  ]],
];

function temaInicial() {
  try {
    const t = localStorage.getItem('od_tema');
    if (t === 'claro' || t === 'oscuro') return t;
  } catch { /* sin localStorage */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro';
}

/* Título de la pestaña como producción ("Orange Domotics — Clientes"), con [PRUEBAS] en el servidor de pruebas */
function ponTitulo(t) {
  document.title = (ES_PRUEBAS ? '[PRUEBAS] ' : '') + 'Orange Domotics' + (t ? ' — ' + t : '');
}

function FranjaPruebas() {
  if (!ES_PRUEBAS) return null;
  return (
    <>
      <div className="odPruebasFranja" />
      <div className="odPruebasEtq" title="Estás en el servidor de pruebas (192.168.88.81). Lo que hagas aquí no afecta a producción.">AMBIENTE DE PRUEBAS</div>
    </>
  );
}

function menuFijo() {
  try { return localStorage.getItem('od_menu_fijo') === '1'; } catch { return false; }
}

function Concha({ usuario, salir, tema, cambiaTema, children }) {
  const acc = usuario.accesos || {};
  const loc = useLocation();
  const [fijo, setFijo] = useState(menuFijo);   /* menu-fijo-v1 */
  const [plegado, setPlegado] = useState(!fijo);
  const [abierto, setAbierto] = useState(false);
  const plegadoRef = useRef(!fijo);
  const tAbre = useRef(null);
  const tCierra = useRef(null);

  useEffect(() => { plegadoRef.current = plegado; }, [plegado]);

  useCapa('menu', abierto, { nivel: 8, cerrar: () => setAbierto(false) });   /* «Atrás» en el celular cierra el cajón */
  /* El cajón se cierra al cambiar de pantalla */
  useEffect(() => { setAbierto(false); }, [loc.pathname, loc.search]);
  useEffect(() => {
    document.body.style.overflow = abierto ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [abierto]);

  useEffect(() => {
    let t = '';
    MENU.forEach(([, items]) => items.forEach(([, ruta, , , tit]) => {
      if (ruta === '/' ? loc.pathname === '/' : loc.pathname.startsWith(ruta)) t = tit;
    }));
    ponTitulo(t);
  }, [loc.pathname]);

  useEffect(() => () => { clearTimeout(tAbre.current); clearTimeout(tCierra.current); }, []);

  const escritorio = () => (window.matchMedia ? window.matchMedia('(min-width:901px)').matches : true);
  const reacomoda = () => setTimeout(() => { try { window.dispatchEvent(new Event('resize')); } catch { /* nada */ } }, 230);
  function cambiaFijo() {
    const n = !fijo;
    clearTimeout(tAbre.current); clearTimeout(tCierra.current);
    setFijo(n);
    try { localStorage.setItem('od_menu_fijo', n ? '1' : '0'); } catch { /* sin localStorage */ }
    if (n && plegado) { setPlegado(false); reacomoda(); }   /* al soltarlo se pliega cuando el ratón sale */
  }
  function alEntrar() {
    if (fijo) return;
    clearTimeout(tCierra.current);
    tAbre.current = setTimeout(() => {
      if (escritorio() && plegadoRef.current) { setPlegado(false); reacomoda(); }
    }, 150);
  }
  function alSalir() {
    if (fijo) return;
    clearTimeout(tAbre.current);
    tCierra.current = setTimeout(() => {
      if (!plegadoRef.current) { setPlegado(true); reacomoda(); }
    }, 400);
  }

  const inicial = (usuario.nombre || '?').trim().charAt(0).toUpperCase();
  const abrirMenu = useCallback(() => setAbierto(true), []);
  const ctx = useMemo(() => ({ abrirMenu }), [abrirMenu]);
  const oscuro = tema === 'oscuro';

  return (
    <div className={'odApp' + (plegado ? ' latPleg' : '')}>
      <div className={'odVelo' + (abierto ? ' ver' : '')} onClick={() => setAbierto(false)} />
      <aside className={'odLat' + (abierto ? ' abierta' : '')} onMouseEnter={alEntrar} onMouseLeave={alSalir}>
        <div className="marca" dangerouslySetInnerHTML={{ __html: MARCA_SVG }} />
        {MENU.map(([seccion, items]) => {
          const vis = items.filter(([k]) => acc[k]);
          if (!vis.length) return null;
          return [
            <div className="seccion" key={'s-' + seccion}>{seccion}</div>,
            ...vis.map(([k, ruta, ic, texto]) => (
              <NavLink key={k} to={ruta} end={ruta === '/'} replace={abierto} title={texto} onClick={() => setAbierto(false)}
                className={({ isActive }) => 'nav' + (isActive ? ' on' : '')}>
                <span className="ic">{ic}</span>{texto}
              </NavLink>
            )),
          ];
        })}
        <div className="pie">
          <div className="quien">
            <div className="avatar">{inicial}</div>
            <div style={{ minWidth: 0 }}>
              <div className="n">{usuario.nombre || '—'}</div>
              <div className="r">{usuario.rol || ''}</div>
            </div>
          </div>
          <div className="pieBot">
            <button type="button" className={'tema fijar' + (fijo ? ' on' : '')} onClick={cambiaFijo} aria-pressed={fijo}
              title={fijo ? 'Menú fijo: clic para que se oculte solo' : 'Dejar el menú fijo en pantalla'} aria-label="Dejar el menú fijo en pantalla">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l-1 6 3.5 3.5V15h-11v-2.5L10 9z" /><path d="M12 15v6" /></svg></button>
            <button type="button" className="tema" onClick={cambiaTema} title={oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label={oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}>{oscuro ? '☀️' : '🌙'}</button>
            <button type="button" className="salir" onClick={salir}>Cerrar sesión</button>
          </div>
        </div>
      </aside>
      <ShellCtx.Provider value={ctx}>
        <div className="odPrincipal">{children}</div>
      </ShellCtx.Provider>
    </div>
  );
}

const SesionCtx = createContext(null);

/* Lo que envuelve a todas las pantallas: menú lateral, o solo el Calendario para el usuario monitor */
function Raiz() {
  const { usuario, salir, tema, cambiaTema, ponTema } = useContext(SesionCtx);
  const loc = useLocation();
  /* Usuario monitor: solo el Calendario, sin menú (en producción gas-shim lo manda a ?p=calendario) */
  if ((usuario.accesos || {}).calendario === 'solo') {
    return (
      <>
        <FranjaPruebas />
        <ShellCtx.Provider value={{ abrirMenu: () => {} }}>
          {loc.pathname === '/calendario' ? <Calendario monitor onSalir={salir} onTema={ponTema} /> : <Navigate to="/calendario" replace />}
        </ShellCtx.Provider>
      </>
    );
  }
  return (
    <>
      <FranjaPruebas />
      <Concha usuario={usuario} salir={salir} tema={tema} cambiaTema={cambiaTema}><Outlet /></Concha>
      <GuardiaCambios />
    </>
  );
}

const router = createBrowserRouter([{
  element: <Raiz />,
  children: [
    { path: '/', element: <Tablero /> },
    { path: '/cotizaciones', element: <Cotizaciones /> },
    { path: '/calendario', element: <Calendario /> },
    { path: '/reportes', element: <Reportes /> },
    { path: '/proyectos', element: <Proyectos /> },
    { path: '/levantamientos', element: <Levantamientos /> },
    { path: '/almacen', element: <Almacen /> },
    { path: '/inventario', element: <Inventario /> },
    { path: '/consultas', element: <Consultas /> },
    { path: '/polizas', element: <Polizas /> },
    { path: '/cobranza', element: <Cobranza /> },
    { path: '/clientes', element: <Clientes /> },
    { path: '/proveedores', element: <Proveedores /> },
    { path: '/personal', element: <Personal /> },
    { path: '/avisos', element: <Avisos /> },
    { path: '*', element: <Navigate to="/" replace /> },
  ],
}], { basename: BASE });
iniciaNavegacion(router);

export default function App() {
  const [estado, setEstado] = useState({ cargando: true, usuario: null });
  const [tema, setTema] = useState(temaInicial);

  /* Como producción: el tema se guarda solo cuando la persona lo cambia; si no, sigue al sistema */
  useEffect(() => { document.documentElement.setAttribute('data-tema', tema); }, [tema]);
  const cambiaTema = useCallback(() => {
    setTema((t) => {
      const nuevo = t === 'oscuro' ? 'claro' : 'oscuro';
      try { localStorage.setItem('od_tema', nuevo); } catch { /* sin localStorage */ }
      return nuevo;
    });
  }, []);
  const ponTema = useCallback((t) => {
    if (t !== 'claro' && t !== 'oscuro') return;
    try { localStorage.setItem('od_tema', t); } catch { /* sin localStorage */ }
    setTema(t);
  }, []);

  useEffect(() => {
    const tok = getToken();
    if (!tok) { setEstado({ cargando: false, usuario: null }); return; }
    setToken(tok);
    api('getSesion', tok)
      .then((r) => {
        if (r && r.usuario) setEstado({ cargando: false, usuario: r.usuario });
        else { setToken(''); setEstado({ cargando: false, usuario: null }); }
      })
      .catch(() => setEstado({ cargando: false, usuario: null }));
  }, []);

  useEffect(() => { if (!estado.cargando && !estado.usuario) ponTitulo(''); }, [estado]);

  /* Cerrar sesión: como producción, se avisa al servidor y se vuelve al inicio de sesión (y luego a /app/) */
  const salir = useCallback(async () => {
    if (!(await puedeSalir())) return;   /* cambios sin guardar */
    const tok = getToken();
    try { if (tok) await api('cerrarSesion', tok); } catch { /* igual se sale */ }
    setToken('');
    setEstado({ cargando: false, usuario: null });
    try { await vaSinPreguntar('/'); } catch { /* sin historial */ }
  }, []);

  if (estado.cargando) {
    return <><FranjaPruebas /><div className="odCarga"><div className="giro" /><p>Cargando…</p></div></>;
  }

  if (!estado.usuario) {
    return <><FranjaPruebas /><Login onLogin={(u) => setEstado({ cargando: false, usuario: u })} /></>;
  }

  return (
    <SesionCtx.Provider value={{ usuario: estado.usuario, salir, tema, cambiaTema, ponTema }}>
      <RouterProvider router={router} />
    </SesionCtx.Provider>
  );
}
