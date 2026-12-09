import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom';
import { api, getToken, setToken } from './api';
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

const ES_PRUEBAS = location.hostname === '192.168.88.81';

function temaInicial() {
  try {
    const t = localStorage.getItem('od_tema');
    if (t === 'claro' || t === 'oscuro') return t;
  } catch {}
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro';
}

export default function App() {
  const [estado, setEstado] = useState({ cargando: true, usuario: null });
  const [tema, setTema] = useState(temaInicial);

  useEffect(() => {
    document.documentElement.setAttribute('data-tema', tema);
    try { localStorage.setItem('od_tema', tema); } catch {}
  }, [tema]);

  useEffect(() => {
    const tok = getToken();
    if (!tok) {
      setEstado({ cargando: false, usuario: null });
      return;
    }
    setToken(tok);
    api('getSesion', tok)
      .then((r) => {
        if (r && r.usuario) setEstado({ cargando: false, usuario: r.usuario });
        else { setToken(''); setEstado({ cargando: false, usuario: null }); }
      })
      .catch(() => setEstado({ cargando: false, usuario: null }));
  }, []);

  async function salir() {
    const tok = getToken();
    try { if (tok) await api('cerrarSesion', tok); } catch {}
    setToken('');
    setEstado({ cargando: false, usuario: null });
  }

  if (estado.cargando) return <div style={{ padding: 24 }}>Cargando sesión…</div>;

  if (!estado.usuario) {
    return (
      <>
        {ES_PRUEBAS && (
          <div style={{ background: '#f59e0b', color: '#1b1e1e', textAlign: 'center', fontSize: 11, fontWeight: 800, padding: 4 }}>
            AMBIENTE DE PRUEBAS (192.168.88.81)
          </div>
        )}
        <Login onLogin={(u) => setEstado({ cargando: false, usuario: u })} />
      </>
    );
  }

  const acc = estado.usuario.accesos || {};
  const inicial = (estado.usuario.nombre || 'U').trim().charAt(0).toUpperCase();

  return (
    <BrowserRouter basename="/app">
      {ES_PRUEBAS && (
        <div style={{ background: '#f59e0b', color: '#1b1e1e', textAlign: 'center', fontSize: 11, fontWeight: 800, padding: 4 }}>
          AMBIENTE DE PRUEBAS (192.168.88.81)
        </div>
      )}
      <div className="app-shell">
        <aside className="app-lateral">
          <div style={{ fontWeight: 800, color: 'var(--naranja)', fontSize: 16, padding: '4px 8px' }}>
            Orange Domotics
          </div>
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
            {acc.tablero !== false && <NavLink to="/" end className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Tablero</NavLink>}
            {acc.cotizacion && <NavLink to="/cotizaciones" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Cotizaciones</NavLink>}
            {acc.calendario && <NavLink to="/calendario" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Calendario</NavLink>}
            {acc.reportes && <NavLink to="/reportes" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Reportes</NavLink>}
            {acc.proyectos && <NavLink to="/proyectos" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Proyectos</NavLink>}
            {acc.almacen && <NavLink to="/almacen" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Almacén</NavLink>}
            {acc.inventario && <NavLink to="/inventario" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Inventario</NavLink>}
            {acc.consultas && <NavLink to="/consultas" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Consultas</NavLink>}
            {acc.polizas && <NavLink to="/polizas" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Pólizas</NavLink>}
            {acc.cobranza && <NavLink to="/cobranza" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Cobranza</NavLink>}
            {acc.clientes && <NavLink to="/clientes" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Clientes</NavLink>}
            {acc.proveedores && <NavLink to="/proveedores" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Proveedores</NavLink>}
            {acc.personal && <NavLink to="/personal" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Personal</NavLink>}
            {acc.avisos && <NavLink to="/avisos" className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>Avisos</NavLink>}
            <a href="/?p=tablero" className="app-nav" style={{ marginTop: 8, fontSize: 12.5 }}>Sistema actual ↗</a>
          </nav>

          <button type="button" className="btn" onClick={() => setTema((t) => (t === 'oscuro' ? 'claro' : 'oscuro'))}>
            {tema === 'oscuro' ? '☀ Modo claro' : '☾ Modo oscuro'}
          </button>

          <div className="app-quien">
            <div className="app-avatar">{inicial}</div>
            <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {estado.usuario.nombre}
            </div>
          </div>

          <button type="button" onClick={salir} className="btn btn-peligro">Cerrar sesión</button>
        </aside>

        <main style={{ flex: 1, minWidth: 0 }}>
          <Routes>
            <Route path="/" element={<Tablero />} />
            <Route path="/cotizaciones" element={<Cotizaciones />} />
            <Route path="/calendario" element={<Calendario />} />
            <Route path="/reportes" element={<Reportes />} />
            <Route path="/proyectos" element={<Proyectos />} />
            <Route path="/almacen" element={<Almacen />} />
            <Route path="/inventario" element={<Inventario />} />
            <Route path="/consultas" element={<Consultas />} />
            <Route path="/polizas" element={<Polizas />} />
            <Route path="/cobranza" element={<Cobranza />} />
            <Route path="/clientes" element={<Clientes />} />
            <Route path="/proveedores" element={<Proveedores />} />
            <Route path="/personal" element={<Personal />} />
            <Route path="/avisos" element={<Avisos />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}