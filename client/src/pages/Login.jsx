import { useState } from 'react';
import { api, setToken } from '../api';

export default function Login({ onLogin }) {
  const [usuario, setUsuario] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  async function enviar(e) {
    e.preventDefault();
    if (!usuario.trim() || !contrasena) {
      setError('Escribe tu usuario y contraseña.');
      return;
    }
    setCargando(true);
    setError('');
    try {
      const r = await api('iniciarSesion', usuario.trim(), contrasena);
      if (r && r.ok && r.token) {
        setToken(r.token);
        const ses = await api('getSesion', r.token);
        if (ses && ses.usuario) {
          onLogin(ses.usuario);
          return;
        }
      }
      setError((r && (r.error || r.mensaje)) || 'Usuario o contraseña incorrectos.');
    } catch (err) {
      setError(err.message || 'No se pudo iniciar sesión.');
    } finally {
      setCargando(false);
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <form onSubmit={enviar} className="card" style={{ width: '100%', maxWidth: 380, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <div style={{ fontWeight: 800, color: 'var(--naranja)', fontSize: 18 }}>Orange Domotics</div>
          <div style={{ color: 'var(--texto-2)', fontSize: 13 }}>Inicia sesión para continuar</div>
        </div>

        {error && (
          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--peligro-suave)', border: '1px solid rgba(220,38,38,.35)', color: 'var(--peligro)', fontSize: 13 }}>
            {error}
          </div>
        )}

        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
          Usuario
          <input
            className="input"
            type="text"
            autoComplete="username"
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
            disabled={cargando}
            autoFocus
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
          Contraseña
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={contrasena}
            onChange={(e) => setContrasena(e.target.value)}
            disabled={cargando}
          />
        </label>

        <button type="submit" className="btn btn-primario" disabled={cargando} style={{ marginTop: 4 }}>
          {cargando ? 'Entrando…' : 'Entrar'}
        </button>

        <a href="/" style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--texto-2)', textDecoration: 'none' }}>
          Ir al sistema actual ↗
        </a>
      </form>
    </div>
  );
}
