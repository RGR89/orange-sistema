import { useEffect, useMemo, useState } from 'react';
import { api, getToken } from '../api';

const fmtMXN = (n) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(Number(n) || 0);

export default function Inventario() {
  const [materiales, setMateriales] = useState([]);
  const [vePrecios, setVePrecios] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [soloBajo, setSoloBajo] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const [ficha, setFicha] = useState(null);
  const [cargandoFicha, setCargandoFicha] = useState(false);

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const r = await api('getInventario', getToken());
      setMateriales(r.materiales || []);
      setVePrecios(!!r.vePrecios);
    } catch (e) {
      setError(e.message || 'No se pudo cargar el inventario.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  async function verMovimientos(m) {
    setCargandoFicha(true);
    try {
      const r = await api('movimientosDeMaterial', getToken(), m.id);
      setFicha(r);
    } catch (e) {
      setError(e.message);
    } finally {
      setCargandoFicha(false);
    }
  }

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return materiales.filter((m) => {
      if (soloBajo && !(m.stockMin > 0 && m.stock < m.stockMin)) return false;
      if (!q) return true;
      return `${m.id} ${m.nombre} ${m.categoria} ${m.unidad}`.toLowerCase().includes(q);
    });
  }, [materiales, busqueda, soloBajo]);

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1250 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Inventario</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{materiales.length} materiales</div>
        </div>
        <button type="button" className="btn" onClick={cargar}>Actualizar</button>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}

      <div className="card" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', padding: 14 }}>
        <input
          className="input"
          style={{ flex: '1 1 260px' }}
          placeholder="Buscar por ID, nombre o categoría…"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
          <input type="checkbox" checked={soloBajo} onChange={(e) => setSoloBajo(e.target.checked)} />
          Solo bajo mínimo
        </label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: ficha ? '1.35fr 1fr' : '1fr', gap: 16, alignItems: 'start' }}>
        <div className="card">
          {cargando ? (
            <div style={{ color: 'var(--texto-2)' }}>Cargando inventario…</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                    <th style={{ padding: 8 }}>Material</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>Stock</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>Mín.</th>
                    {vePrecios && <th style={{ padding: 8, textAlign: 'right' }}>Costo</th>}
                    <th style={{ padding: 8, textAlign: 'right' }}>Movs.</th>
                  </tr>
                </thead>
                <tbody>
                  {filtrados.map((m) => {
                    const bajo = m.stockMin > 0 && m.stock < m.stockMin;
                    return (
                      <tr key={m.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                        <td style={{ padding: 8 }}>
                          <div style={{ fontWeight: 600 }}>{m.nombre}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--texto-3)' }}>
                            {m.categoria || 'Sin categoría'} · Ent: {m.entradas} / Sal: {m.salidas}
                            {m.sinRespaldo > 0 ? ` · Sin respaldo OS: ${m.sinRespaldo}` : ''}
                          </div>
                        </td>
                        <td style={{ padding: 8, textAlign: 'right', fontWeight: 700, color: bajo ? 'var(--peligro)' : 'var(--texto)', whiteSpace: 'nowrap' }}>
                          {m.stock} {m.unidad}
                        </td>
                        <td style={{ padding: 8, textAlign: 'right', color: 'var(--texto-2)', whiteSpace: 'nowrap' }}>{m.stockMin}</td>
                        {vePrecios && (
                          <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtMXN(m.costo)}</td>
                        )}
                        <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => verMovimientos(m)}>
                            Ver
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {ficha && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15 }}>{ficha.nombre}</h3>
                <div style={{ fontSize: 12, color: 'var(--texto-2)' }}>{ficha.id} · {ficha.unidad}</div>
              </div>
              <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setFicha(null)}>Cerrar</button>
            </div>

            {cargandoFicha ? (
              <div style={{ color: 'var(--texto-2)' }}>Cargando movimientos…</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                      <th style={{ padding: 6 }}>Fecha</th>
                      <th style={{ padding: 6 }}>Tipo</th>
                      <th style={{ padding: 6, textAlign: 'right' }}>Cant.</th>
                      <th style={{ padding: 6 }}>Folio / Ref.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(ficha.movimientos || []).map((mv, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid var(--linea)' }}>
                        <td style={{ padding: 6, whiteSpace: 'nowrap', color: 'var(--texto-2)' }}>{mv.fecha}</td>
                        <td style={{ padding: 6, fontWeight: 600 }}>{mv.clase}</td>
                        <td style={{ padding: 6, textAlign: 'right', whiteSpace: 'nowrap' }}>{mv.cantidad} {mv.unidad}</td>
                        <td style={{ padding: 6 }}>{mv.folio} {mv.contra ? `· ${mv.contra}` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}