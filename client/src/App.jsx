import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { api, getToken, setToken } from './api';

const ES_PRUEBAS = location.hostname === '192.168.88.81';

function Inicio({ usuario }) {
  return (
    <div style={{ padding: 24 }}>
      <h2 style={{ marginTop: 0 }}>Bienvenido, {usuario.nombre}</h2>
      <p style={{ color: '#64748b' }}>
        Base SPA (Fase 4.0) conectada al backend de Orange Domotics.
      </p>
      <a href="/?p=tablero" style={{ color: '#F98419', fontWeight: 600 }}>
        ← Volver al sistema actual
      </a>
    </div>
  );
}

export default function App() {
  const [estado, setEstado] = useState({ cargando: true, usuario: null, error: '' });

  useEffect(() => {
    const tok = getToken();
    if (!tok) {
      setEstado({ cargando: false, usuario: null, error: '' });
      return;
    }
    setToken(tok); // sincroniza cookie od_token
    api('getSesion', tok)
      .then((r) => {
        if (r && r.usuario) setEstado({ cargando: false, usuario: r.usuario, error: '' });
        else { setToken(''); setEstado({ cargando: false, usuario: null, error: '' }); }
      })
      .catch((e) => setEstado({ cargando: false, usuario: null, error: e.message }));
  }, []);

  async function salir() {
    const tok = getToken();
    try { if (tok) await api('cerrarSesion', tok); } catch {}
    setToken('');
    location.href = '/';
  }

  if (estado.cargando) return <div style={{ padding: 24, fontFamily: 'system-ui' }}>Cargando sesión…</div>;

  if (!estado.usuario) {
    return (
      <div style={{ padding: 32, fontFamily: 'system-ui', maxWidth: 420, margin: '40px auto' }}>
        <h2>Sesión no iniciada</h2>
        {estado.error && <p style={{ color: '#b91c1c' }}>{estado.error}</p>}
        <p>Inicia sesión primero en el sistema actual para entrar a <code>/app</code>.</p>
        <a href="/" style={{ display: 'inline-block', padding: '10px 16px', background: '#F98419', color: '#fff', borderRadius: 8, textDecoration: 'none', fontWeight: 600 }}>
          Ir al Login
        </a>
      </div>
    );
  }

  return (
    <BrowserRouter basename="/app">
      {ES_PRUEBAS && (
        <div style={{ background: '#f59e0b', color: '#1b1e1e', textAlign: 'center', fontSize: 11, fontWeight: 800, padding: 4 }}>
          AMBIENTE DE PRUEBAS (192.168.88.81)
        </div>
      )}
      <div style={{ display: 'flex', minHeight: '100vh', fontFamily: 'system-ui, sans-serif' }}>
        <aside style={{ width: 220, background: '#111827', color: '#f9fafb', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontWeight: 800, color: '#F98419', fontSize: 16 }}>Orange Domotics</div>
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
            <Link to="/" style={{ color: '#e5e7eb', textDecoration: 'none' }}>Inicio</Link>
            <a href="/?p=tablero" style={{ color: '#9ca3af', textDecoration: 'none', fontSize: 13 }}>Sistema actual ↗</a>
          </nav>
          <div style={{ fontSize: 12, color: '#9ca3af' }}>{estado.usuario.nombre}</div>
          <button onClick={salir} style={{ padding: '8px 12px', borderRadius: 6, border: 'none', background: '#374151', color: '#fff', cursor: 'pointer' }}>
            Cerrar sesión
          </button>
        </aside>
        <main style={{ flex: 1, background: '#f8fafc' }}>
          <Routes>
            <Route path="/" element={<Inicio usuario={estado.usuario} />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
