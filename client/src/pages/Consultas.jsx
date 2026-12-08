import { useEffect, useMemo, useState } from 'react';
import { api, getToken } from '../api';

const fmtMXN = (n) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(Number(n) || 0);

export default function Consultas() {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('reportes'); // 'reportes' | 'entradas' | 'salidas'
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const [detalle, setDetalle] = useState(null); // { kind: 'reporte' | 'orden', payload }
  const [cargandoDet, setCargandoDet] = useState(false);

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const r = await api('consultasResumen', getToken());
      setData(r);
    } catch (e) {
      setError(e.message || 'No se pudo cargar Consultas.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  async function verReporte(folio) {
    setCargandoDet(true);
    try {
      const r = await api('detalleReporte', getToken(), folio);
      setDetalle({ kind: 'reporte', payload: r });
    } catch (e) {
      setError(e.message);
    } finally {
      setCargandoDet(false);
    }
  }

  async function verOrden(tipo, idOrden) {
    setCargandoDet(true);
    try {
      const r = await api('detalleOrden', getToken(), tipo, idOrden);
      setDetalle({ kind: 'orden', payload: r });
    } catch (e) {
      setError(e.message);
    } finally {
      setCargandoDet(false);
    }
  }

  const filas = useMemo(() => {
    if (!data) return [];
    const lista = data[tab] || [];
    const q = busqueda.trim().toLowerCase();
    if (!q) return lista;
    return lista.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
  }, [data, tab, busqueda]);

  if (cargando) return <div style={{ padding: 24, color: 'var(--texto-2)' }}>Cargando consultas…</div>;

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1250 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Consultas</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>
            {(data?.reportes?.length || 0)} reportes · {(data?.entradas?.length || 0)} entradas · {(data?.salidas?.length || 0)} salidas
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className={`btn${tab === 'reportes' ? ' btn-primario' : ''}`} onClick={() => { setTab('reportes'); setDetalle(null); }}>
            Reportes
          </button>
          <button type="button" className={`btn${tab === 'entradas' ? ' btn-primario' : ''}`} onClick={() => { setTab('entradas'); setDetalle(null); }}>
            Entradas (OE)
          </button>
          <button type="button" className={`btn${tab === 'salidas' ? ' btn-primario' : ''}`} onClick={() => { setTab('salidas'); setDetalle(null); }}>
            Salidas (OS)
          </button>
          <button type="button" className="btn" onClick={cargar}>Actualizar</button>
        </div>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}

      <input
        className="input"
        placeholder="Buscar por folio, cliente, técnico, proveedor o proyecto…"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
      />

      <div style={{ display: 'grid', gridTemplateColumns: detalle ? '1.25fr 1fr' : '1fr', gap: 16, alignItems: 'start' }}>
        <div className="card">
          <div style={{ overflowX: 'auto' }}>
            {tab === 'reportes' ? (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                    <th style={{ padding: 8 }}>Folio</th>
                    <th style={{ padding: 8 }}>Fecha</th>
                    <th style={{ padding: 8 }}>Cliente</th>
                    <th style={{ padding: 8 }}>Técnico</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((r) => (
                    <tr key={r.folio} style={{ borderBottom: '1px solid var(--linea)' }}>
                      <td style={{ padding: 8, fontWeight: 600, whiteSpace: 'nowrap' }}>{r.folio}</td>
                      <td style={{ padding: 8, whiteSpace: 'nowrap', color: 'var(--texto-2)' }}>{r.fecha}</td>
                      <td style={{ padding: 8 }}>{r.cliente}</td>
                      <td style={{ padding: 8 }}>{r.tecnico}</td>
                      <td style={{ padding: 8, textAlign: 'right' }}>
                        <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => verReporte(r.folio)}>
                          Ver
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                    <th style={{ padding: 8 }}>Orden</th>
                    <th style={{ padding: 8 }}>Fecha</th>
                    <th style={{ padding: 8 }}>{tab === 'entradas' ? 'Proveedor' : 'Cliente'}</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>Piezas</th>
                    <th style={{ padding: 8 }}>Estado</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((o) => (
                    <tr key={o.orden} style={{ borderBottom: '1px solid var(--linea)' }}>
                      <td style={{ padding: 8, fontWeight: 600, whiteSpace: 'nowrap' }}>{o.orden}</td>
                      <td style={{ padding: 8, whiteSpace: 'nowrap', color: 'var(--texto-2)' }}>{o.fecha}</td>
                      <td style={{ padding: 8 }}>{o.contraparte}</td>
                      <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>{o.piezas} ({o.renglones})</td>
                      <td style={{ padding: 8, color: o.anulada ? 'var(--peligro)' : 'var(--texto-2)', fontWeight: o.anulada ? 700 : 400 }}>
                        {o.anulada ? 'Anulada' : 'Activa'}
                      </td>
                      <td style={{ padding: 8, textAlign: 'right' }}>
                        <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => verOrden(tab, o.orden)}>
                          Ver
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {detalle && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>
                {detalle.kind === 'reporte' ? `Reporte ${detalle.payload?.folio || ''}` : `Orden ${detalle.payload?.orden || ''}`}
              </h3>
              <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setDetalle(null)}>Cerrar</button>
            </div>

            {cargandoDet ? (
              <div style={{ color: 'var(--texto-2)' }}>Cargando detalle…</div>
            ) : detalle.kind === 'reporte' ? (
              <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div><strong>Cliente:</strong> {detalle.payload?.cliente}</div>
                <div><strong>Técnico:</strong> {detalle.payload?.tecnico} · <strong>Fecha:</strong> {detalle.payload?.fecha}</div>
                {detalle.payload?.trabajo && <div><strong>Trabajo:</strong> {detalle.payload.trabajo}</div>}
                {detalle.payload?.materiales?.length > 0 && (
                  <div>
                    <strong>Materiales:</strong>
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                      {detalle.payload.materiales.map((m, i) => (
                        <li key={i}>{m.descripcion || m.idMaterial} — {m.cantidad} {m.unidad}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div><strong>{detalle.payload?.etiquetaContraparte}:</strong> {detalle.payload?.contraparte}</div>
                <div><strong>Fecha:</strong> {detalle.payload?.fecha} · <strong>Registró:</strong> {detalle.payload?.registro}</div>
                {detalle.payload?.total != null && <div><strong>Total:</strong> {fmtMXN(detalle.payload.total)}</div>}
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                      <th style={{ padding: 6 }}>Material</th>
                      <th style={{ padding: 6, textAlign: 'right' }}>Cant.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detalle.payload?.renglones || []).map((r, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid var(--linea)' }}>
                        <td style={{ padding: 6 }}>{r.material}</td>
                        <td style={{ padding: 6, textAlign: 'right', whiteSpace: 'nowrap' }}>{r.cantidad} {r.unidad}</td>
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