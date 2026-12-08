import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom';
import { api, getToken, setToken } from './api';
import Login from './pages/Login';
import Tablero from './pages/Tablero';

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
            <NavLink to="/" end className={({ isActive }) => `app-nav${isActive ? ' on' : ''}`}>
              Tablero
            </NavLink>
            <a href="/?p=tablero" className="app-nav">
              Sistema actual ↗
            </a>
          </nav>

          <button
            type="button"
            className="btn"
            onClick={() => setTema((t) => (t === 'oscuro' ? 'claro' : 'oscuro'))}
          >
            {tema === 'oscuro' ? '☀ Modo claro' : '☾ Modo oscuro'}
          </button>

          <div className="app-quien">
            <div className="app-avatar">{inicial}</div>
            <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {estado.usuario.nombre}
            </div>
          </div>

          <button type="button" onClick={salir} className="btn btn-peligro">
            Cerrar sesión
          </button>
        </aside>

        <main style={{ flex: 1, minWidth: 0 }}>
          <Routes>
            <Route path="/" element={<Tablero usuario={estado.usuario} />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
