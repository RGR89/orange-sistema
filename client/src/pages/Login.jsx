/* Inicio de sesión: copia fiel de public/login.html (diseño, logo, campos, mensajes y comportamiento).
   - Enter en la contraseña entra; el ojo muestra u oculta la contraseña.
   - Si el servidor no contesta en 12 s sale el mismo aviso de producción (enlace abierto desde WhatsApp).
   - Al entrar, como producción (?p=inicio → Tablero), la SPA va a /app/; el Tablero manda a quien no lo
     tiene a su primer módulo permitido. Sin ventanitas del navegador: los errores salen en el recuadro rojo. */
import { useRef, useState } from 'react';
import { api, setToken } from '../api';
import { vaSinPreguntar } from '../navegacion';
import logo from '../assets/login-logo.png';
import './Login.css';

export default function Login({ onLogin }) {
  const [usr, setUsr] = useState('');
  const [pwd, setPwd] = useState('');
  const [ver, setVer] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [err, setErr] = useState('');
  const reloj = useRef(null);

  async function entrar() {
    const u = usr.trim();
    const p = pwd;
    setErr('');
    if (!u || !p) { setErr('Escribe tu usuario y contraseña.'); return; }
    setOcupado(true);
    let resp = false;
    clearTimeout(reloj.current);
    reloj.current = setTimeout(() => {
      if (resp) return;
      setOcupado(false);
      setErr('No se pudo conectar. Si abriste el enlace desde WhatsApp u otra app, ábrelo en Chrome o Safari y vuelve a intentar.');
    }, 12000);
    try {
      const r = await api('iniciarSesion', u, p);
      resp = true;
      if (r && r.ok) {
        setToken(r.token);
        const ses = await api('getSesion', r.token);
        if (ses && ses.usuario) {
          clearTimeout(reloj.current);
          try { await vaSinPreguntar('/'); } catch { /* sin historial */ }   /* ux-navegacion-v1 */
          onLogin(ses.usuario);
          return;
        }
        setToken('');
        setOcupado(false);
        setErr('No se pudo iniciar sesión.');
      } else {
        setOcupado(false);
        setErr((r && r.msg) || 'No se pudo iniciar sesión.');
      }
    } catch (e) {
      resp = true;
      setOcupado(false);
      setErr('Error: ' + (e && e.message ? e.message : e));
    }
  }

  return (
    <div className="odLogin">
      <span className="ring a" /><span className="ring b" /><span className="ring c" />
      <div className="wrap">
        <img className="logo" src={logo} alt="Orange Domotics" />
        <div className="brand">Orange Domotics<span>SISTEMA DE GESTIÓN</span></div>
        <div className="glass">
          <h1>Iniciar sesión</h1>
          <div className="sub">Ingresa con tu usuario y contraseña.</div>
          <div className={'err' + (err ? ' show' : '')} id="err" role={err ? 'alert' : undefined}>{err}</div>
          <div className="field"><label htmlFor="usr">Usuario</label>
            <div className="ibox">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
              <input type="text" id="usr" autoComplete="username" placeholder="tu usuario" value={usr} onChange={(e) => setUsr(e.target.value)} />
            </div>
          </div>
          <div className="field"><label htmlFor="pwd">Contraseña</label>
            <div className="ibox">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
              <input type={ver ? 'text' : 'password'} id="pwd" autoComplete="current-password" placeholder="........" value={pwd}
                onChange={(e) => setPwd(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') entrar(); }} />
              <button className="eye" type="button" onClick={() => setVer((v) => !v)} aria-label="Mostrar u ocultar contraseña"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" /></svg></button>
            </div>
          </div>
          <button className="btn" id="btn" type="button" disabled={ocupado} onClick={entrar}>{ocupado ? 'Verificando…' : 'Entrar'}</button>
        </div>
      </div>
    </div>
  );
}
