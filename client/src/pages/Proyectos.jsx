import { useEffect, useMemo, useState } from 'react';
import { api, getToken } from '../api';

const fmtMXN = (n) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(Number(n) || 0);

export default function Proyectos() {
  const [proyectos, setProyectos] = useState([]);
  const [estatusFiltro, setEstatusFiltro] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  const [detalle, setDetalle] = useState(null);
  const [cargandoDet, setCargandoDet] = useState(false);
  const [form, setForm] = useState({ nombre: '', direccion: '', estatus: 'Abierto', responsable: '', notas: '', fechaFin: '' });
  const [guardando, setGuardando] = useState(false);

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const r = await api('listarProyectos', getToken(), estatusFiltro ? { estatus: estatusFiltro } : {});
      setProyectos(Array.isArray(r) ? r : []);
    } catch (e) {
      setError(e.message || 'No se pudieron cargar los proyectos.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, [estatusFiltro]);

  async function abrirProyecto(id) {
    setCargandoDet(true);
    setError('');
    setMensaje('');
    try {
      const p = await api('getProyecto', getToken(), id);
      setDetalle(p);
      setForm({
        nombre: p.nombre || '',
        direccion: p.direccion || '',
        estatus: p.estatus || 'Abierto',
        responsable: p.responsable || '',
        notas: p.notas || '',
        fechaFin: p.fecha_fin || '',
      });
    } catch (e) {
      setError(e.message || 'No se pudo abrir el proyecto.');
    } finally {
      setCargandoDet(false);
    }
  }

  async function guardarCambios(e) {
    e.preventDefault();
    if (!detalle?.id) return;
    setGuardando(true);
    setError('');
    setMensaje('');
    try {
      const act = await api('actualizarProyecto', getToken(), detalle.id, form);
      setDetalle(act);
      setMensaje(`Proyecto ${detalle.id} actualizado.`);
      await cargar();
    } catch (err) {
      setError(err.message || 'No se pudo actualizar el proyecto.');
    } finally {
      setGuardando(false);
    }
  }

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return proyectos;
    return proyectos.filter((p) =>
      `${p.id} ${p.nombre} ${p.cliente || ''} ${p.estatus || ''} ${(p.cotFolios || []).join(' ')}`.toLowerCase().includes(q)
    );
  }, [proyectos, busqueda]);

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1300 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Proyectos</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{proyectos.length} en vista</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select className="input" style={{ width: 170 }} value={estatusFiltro} onChange={(e) => setEstatusFiltro(e.target.value)}>
            <option value="">Todos los estatus</option>
            <option value="Abierto">Abierto</option>
            <option value="En proceso">En proceso</option>
            <option value="Cerrado">Cerrado</option>
          </select>
          <button type="button" className="btn" onClick={cargar}>Actualizar</button>
        </div>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}
      {mensaje && <div className="card" style={{ borderColor: 'var(--naranja)', padding: 12 }}>{mensaje}</div>}

      <input
        className="input"
        placeholder="Buscar por ID, nombre, cliente, estatus o folio de cotización…"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
      />

      <div style={{ display: 'grid', gridTemplateColumns: detalle ? '1.25fr 1fr' : '1fr', gap: 16, alignItems: 'start' }}>
        <div className="card">
          {cargando ? (
            <div style={{ color: 'var(--texto-2)' }}>Cargando proyectos…</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                    <th style={{ padding: 8 }}>ID</th>
                    <th style={{ padding: 8 }}>Proyecto / Cliente</th>
                    <th style={{ padding: 8 }}>Estatus</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>Meta mat.</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>Comprado</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>Desfase</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>Ver</th>
                  </tr>
                </thead>
                <tbody>
                  {filtrados.map((p) => {
                    const metaMat = p.meta?.costoMaterial ?? 0;
                    const comp = p.comprado?.importe ?? 0;
                    const desfase = p.desfase ?? (comp - metaMat);
                    return (
                      <tr key={p.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                        <td style={{ padding: 8, fontWeight: 600, whiteSpace: 'nowrap' }}>{p.id}</td>
                        <td style={{ padding: 8 }}>
                          <div style={{ fontWeight: 600 }}>{p.nombre}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--texto-3)' }}>
                            {p.cliente || p.id_cliente || ''}
                            {p.cotFolios?.length ? ` · ${p.cotFolios.join(', ')}` : ''}
                          </div>
                        </td>
                        <td style={{ padding: 8 }}>{p.estatus}</td>
                        <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtMXN(metaMat)}</td>
                        <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {fmtMXN(comp)}
                          {p.sinCosto > 0 && <span style={{ fontSize: 11, color: 'var(--peligro)', display: 'block' }}>({p.sinCosto} s/costo)</span>}
                        </td>
                        <td style={{ padding: 8, textAlign: 'right', fontWeight: 700, color: desfase > 0.01 ? 'var(--peligro)' : 'var(--texto-2)', whiteSpace: 'nowrap' }}>
                          {fmtMXN(desfase)}
                        </td>
                        <td style={{ padding: 8, textAlign: 'right' }}>
                          <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => abrirProyecto(p.id)}>
                            Abrir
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

        {detalle && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>{detalle.id} — {detalle.nombre}</h3>
              <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setDetalle(null)}>Cerrar</button>
            </div>

            {cargandoDet ? (
              <div style={{ color: 'var(--texto-2)' }}>Cargando detalle…</div>
            ) : (
              <>
                <div style={{ fontSize: 13, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <div><strong>Venta meta:</strong> {fmtMXN(detalle.meta?.venta)}</div>
                  <div><strong>Utilidad meta:</strong> {fmtMXN(detalle.meta?.utilidad)}</div>
                  <div><strong>Costo mat. meta:</strong> {fmtMXN(detalle.meta?.costoMaterial)}</div>
                  <div><strong>Comprado OE:</strong> {fmtMXN(detalle.comprado?.importe)}</div>
                </div>

                <form onSubmit={guardarCambios} style={{ borderTop: '1px solid var(--linea)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>Editar proyecto</strong>
                  <label style={{ fontSize: 12, fontWeight: 600 }}>
                    Nombre
                    <input className="input" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
                  </label>
                  <label style={{ fontSize: 12, fontWeight: 600 }}>
                    Dirección
                    <input className="input" value={form.direccion} onChange={(e) => setForm({ ...form, direccion: e.target.value })} />
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <label style={{ fontSize: 12, fontWeight: 600 }}>
                      Estatus
                      <select className="input" value={form.estatus} onChange={(e) => setForm({ ...form, estatus: e.target.value })}>
                        <option value="Abierto">Abierto</option>
                        <option value="En proceso">En proceso</option>
                        <option value="Cerrado">Cerrado</option>
                      </select>
                    </label>
                    <label style={{ fontSize: 12, fontWeight: 600 }}>
                      Fecha fin
                      <input className="input" type="date" value={form.fechaFin} onChange={(e) => setForm({ ...form, fechaFin: e.target.value })} />
                    </label>
                  </div>
                  <label style={{ fontSize: 12, fontWeight: 600 }}>
                    Notas
                    <textarea className="input" rows={2} value={form.notas} onChange={(e) => setForm({ ...form, notas: e.target.value })} />
                  </label>
                  <button type="submit" className="btn btn-primario" disabled={guardando}>
                    {guardando ? 'Guardando…' : 'Guardar cambios'}
                  </button>
                </form>

                {(detalle.cotizaciones?.length > 0) && (
                  <div style={{ borderTop: '1px solid var(--linea)', paddingTop: 8, fontSize: 12.5 }}>
                    <strong>Cotizaciones ligadas:</strong> {detalle.cotizaciones.map((c) => `${c.id} (${c.estatus})`).join(', ')}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}