import { useEffect, useState } from 'react';
import { api, getToken } from '../api';

export default function Avisos() {
  const [estado, setEstado] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  const [tokenSlack, setTokenSlack] = useState('');
  const [apiBase, setApiBase] = useState('');
  const [canalPrueba, setCanalPrueba] = useState('');

  const [nuevoGrupo, setNuevoGrupo] = useState({ nombre: '', canal: '' });

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const r = await api('avisosEstado', getToken());
      setEstado(r);
      setTokenSlack(r.conexion?.token || '');
      setApiBase(r.conexion?.apiBase || '');
    } catch (e) {
      setError(e.message || 'No se pudo cargar Avisos.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  async function guardarConexion(e) {
    e.preventDefault();
    setError('');
    setMensaje('');
    try {
      await api('avisosGuardarConexion', getToken(), { token: tokenSlack, apiBase });
      setMensaje('Conexión de Slack guardada.');
      await cargar();
    } catch (err) {
      setError(err.message || 'Error al guardar conexión.');
    }
  }

  async function enviarPrueba() {
    setError('');
    setMensaje('');
    try {
      await api('avisosPrueba', getToken(), canalPrueba);
      setMensaje(`Prueba encolada hacia ${canalPrueba}. Actualiza en unos segundos para ver el resultado.`);
      setTimeout(cargar, 2000);
    } catch (err) {
      setError(err.message || 'No se pudo enviar la prueba.');
    }
  }

  async function crearGrupo(e) {
    e.preventDefault();
    setError('');
    try {
      await api('avisosGuardarGrupo', getToken(), nuevoGrupo);
      setNuevoGrupo({ nombre: '', canal: '' });
      await cargar();
    } catch (err) {
      setError(err.message || 'No se pudo crear el grupo.');
    }
  }

  async function toggleGrupo(g) {
    try {
      await api('avisosActivarGrupo', getToken(), g.id, !g.activo);
      await cargar();
    } catch (err) {
      setError(err.message);
    }
  }

  async function eliminarGrupo(g) {
    if (!window.confirm(`¿Eliminar el grupo ${g.nombre}?`)) return;
    try {
      await api('avisosEliminarGrupo', getToken(), g.id);
      await cargar();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleTipo(idGrupo, tipo, on) {
    try {
      await api('avisosMarcarTipo', getToken(), idGrupo, tipo, on);
      await cargar();
    } catch (err) {
      setError(err.message);
    }
  }

  async function reintentar(idEvento) {
    try {
      await api('avisosReintentar', getToken(), idEvento);
      setMensaje('Reintento encolado.');
      setTimeout(cargar, 1500);
    } catch (err) {
      setError(err.message);
    }
  }

  if (cargando) return <div style={{ padding: 24, color: 'var(--texto-2)' }}>Cargando avisos…</div>;

  const { tipos = [], grupos = [], envios = [], conexion = {} } = estado || {};

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1200 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Avisos (Slack)</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>
            Estado: <strong>{conexion.listo ? 'Conectado' : 'Sin configurar'}</strong>
          </div>
        </div>
        <button type="button" className="btn" onClick={cargar}>Actualizar</button>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}
      {mensaje && <div className="card" style={{ borderColor: 'var(--naranja)', padding: 12 }}>{mensaje}</div>}

      <form onSubmit={guardarConexion} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>Conexión de Slack</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Token del bot (xoxb-…)
            <input className="input" value={tokenSlack} onChange={(e) => setTokenSlack(e.target.value)} />
          </label>
          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            API Base (opcional)
            <input className="input" value={apiBase} onChange={(e) => setApiBase(e.target.value)} placeholder="https://slack.com/api" />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="submit" className="btn btn-primario">Guardar conexión</button>
          <input
            className="input"
            style={{ maxWidth: 220 }}
            placeholder="Canal prueba (ej. #avisos)"
            value={canalPrueba}
            onChange={(e) => setCanalPrueba(e.target.value)}
          />
          <button type="button" className="btn" onClick={enviarPrueba}>Enviar prueba</button>
        </div>
      </form>

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>Grupos y canales ({grupos.length})</h3>
        <form onSubmit={crearGrupo} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ flex: '1 1 200px' }}
            placeholder="Nombre del grupo (ej. VENTAS)"
            value={nuevoGrupo.nombre}
            onChange={(e) => setNuevoGrupo({ ...nuevoGrupo, nombre: e.target.value })}
          />
          <input
            className="input"
            style={{ flex: '1 1 200px' }}
            placeholder="Canal Slack (ej. #ventas)"
            value={nuevoGrupo.canal}
            onChange={(e) => setNuevoGrupo({ ...nuevoGrupo, canal: e.target.value })}
          />
          <button type="submit" className="btn btn-primario">+ Crear grupo</button>
        </form>

        {grupos.map((g) => (
          <div key={g.id} style={{ border: '1px solid var(--linea)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong>{g.nombre}</strong>{' '}
                <span style={{ color: 'var(--texto-2)', fontSize: 13 }}>#{g.canal || 'sin canal'}</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => toggleGrupo(g)}>
                  {g.activo ? 'Desactivar' : 'Activar'}
                </button>
                <button type="button" className="btn btn-peligro" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => eliminarGrupo(g)}>
                  Eliminar
                </button>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 6 }}>
              {tipos.map((t) => {
                const marcado = (g.tipos || []).includes(t.k);
                return (
                  <label key={t.k} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                    <input type="checkbox" checked={marcado} onChange={(e) => toggleTipo(g.id, t.k, e.target.checked)} />
                    {t.nombre || t.etiqueta || t.k}
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Últimos envíos ({envios.length})</h3>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                <th style={{ padding: 8 }}>Fecha</th>
                <th style={{ padding: 8 }}>Grupo / Canal</th>
                <th style={{ padding: 8 }}>Tipo</th>
                <th style={{ padding: 8 }}>Estado</th>
                <th style={{ padding: 8, textAlign: 'right' }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {envios.map((e) => (
                <tr key={e.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                  <td style={{ padding: 8, whiteSpace: 'nowrap', color: 'var(--texto-2)' }}>{e.fecha}</td>
                  <td style={{ padding: 8 }}>{e.grupo} {e.canal ? `(${e.canal})` : ''}</td>
                  <td style={{ padding: 8 }}>{e.tipo}</td>
                  <td style={{ padding: 8 }}>
                    <strong>{e.estado}</strong>
                    {e.errores?.length > 0 && (
                      <div style={{ fontSize: 11.5, color: 'var(--peligro)' }}>{e.errores[0].error}</div>
                    )}
                  </td>
                  <td style={{ padding: 8, textAlign: 'right' }}>
                    {e.fallos > 0 && (
                      <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => reintentar(e.id)}>
                        Reintentar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}