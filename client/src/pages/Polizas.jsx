import { useEffect, useState } from 'react';
import { api, getToken } from '../api';

const fmtMXN = (n) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(Number(n) || 0);

const VACIO = {
  idCliente: '',
  concepto: 'PÓLIZA DE MANTENIMIENTO',
  importe: '',
  ivaPct: 16,
  inicio: new Date().toISOString().slice(0, 10),
  cadaMeses: 1,
  primeraFactura: new Date().toISOString().slice(0, 10),
  fRegla: { t: 'dia', dia: 1 },
  pRegla: { t: 'dia', dia: 15, mes: 0 },
  cubre: { off: 0, n: 1 },
  anticipacion: 5,
  area: '',
  notas: '',
};

export default function Polizas() {
  const [polizas, setPolizas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [esAdmin, setEsAdmin] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  const [editId, setEditId] = useState(null); // null | 'nuevo' | id poliza
  const [form, setForm] = useState(VACIO);
  const [guardando, setGuardando] = useState(false);

  const [detalle, setDetalle] = useState(null);

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const [pRes, cRes] = await Promise.all([
        api('polizaListar', getToken()),
        api('getDatosClientes', getToken()).catch(() => ({ clientes: [] })),
      ]);
      setPolizas(pRes.polizas || []);
      setEsAdmin(!!pRes.esAdmin);
      setClientes(cRes.clientes || []);
    } catch (e) {
      setError(e.message || 'No se pudieron cargar las pólizas.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  function abrirNueva() {
    setDetalle(null);
    setEditId('nuevo');
    setForm(VACIO);
  }

  async function abrirDetalle(id) {
    setError('');
    try {
      const d = await api('polizaDetalle', getToken(), id);
      setDetalle(d);
    } catch (e) {
      setError(e.message);
    }
  }

  async function guardar(e) {
    e.preventDefault();
    setGuardando(true);
    setError('');
    setMensaje('');
    try {
      const payload = {
        ...form,
        id: editId !== 'nuevo' ? editId : undefined,
        importe: Number(form.importe),
        ivaPct: Number(form.ivaPct),
        cadaMeses: Number(form.cadaMeses),
        anticipacion: Number(form.anticipacion),
      };
      const r = await api('polizaGuardar', getToken(), payload);
      setMensaje(`Póliza ${r.id} guardada.`);
      setEditId(null);
      await cargar();
    } catch (err) {
      setError(err.message || 'No se pudo guardar la póliza.');
    } finally {
      setGuardando(false);
    }
  }

  async function cambiarEstatus(id, estatus) {
    setError('');
    try {
      await api('polizaEstatus', getToken(), id, estatus);
      await cargar();
      if (detalle?.id === id) await abrirDetalle(id);
    } catch (err) {
      setError(err.message);
    }
  }

  if (cargando) return <div style={{ padding: 24, color: 'var(--texto-2)' }}>Cargando pólizas…</div>;

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1250 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Pólizas</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{polizas.length} registradas</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={cargar}>Actualizar</button>
          {esAdmin && (
            <button type="button" className="btn btn-primario" onClick={abrirNueva}>+ Nueva póliza</button>
          )}
        </div>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}
      {mensaje && <div className="card" style={{ borderColor: 'var(--naranja)', padding: 12 }}>{mensaje}</div>}

      {editId && (
        <form onSubmit={guardar} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>{editId === 'nuevo' ? 'Nueva póliza' : `Editar ${editId}`}</h3>
            <button type="button" className="btn" onClick={() => setEditId(null)}>Cerrar</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            {editId === 'nuevo' && (
              <label style={{ fontSize: 12.5, fontWeight: 600 }}>
                Cliente *
                <select className="input" value={form.idCliente} onChange={(e) => setForm({ ...form, idCliente: e.target.value })}>
                  <option value="">— Seleccionar —</option>
                  {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </label>
            )}
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Concepto
              <input className="input" value={form.concepto} onChange={(e) => setForm({ ...form, concepto: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Importe (IVA incl.) *
              <input className="input" type="number" step="any" value={form.importe} onChange={(e) => setForm({ ...form, importe: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              IVA %
              <input className="input" type="number" step="any" value={form.ivaPct} onChange={(e) => setForm({ ...form, ivaPct: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Inicio póliza *
              <input className="input" type="date" value={form.inicio} onChange={(e) => setForm({ ...form, inicio: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Cada cuántos meses
              <select className="input" value={form.cadaMeses} onChange={(e) => setForm({ ...form, cadaMeses: Number(e.target.value) })}>
                <option value={1}>Mensual (1)</option>
                <option value={2}>Bimestral (2)</option>
                <option value={3}>Trimestral (3)</option>
                <option value={4}>Cuatrimestral (4)</option>
                <option value={6}>Semestral (6)</option>
                <option value={12}>Anual (12)</option>
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Primera factura *
              <input className="input" type="date" value={form.primeraFactura} onChange={(e) => setForm({ ...form, primeraFactura: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Día factura (1-31)
              <input
                className="input"
                type="number"
                min={1}
                max={31}
                value={form.fRegla?.dia ?? 1}
                onChange={(e) => setForm({ ...form, fRegla: { t: 'dia', dia: Number(e.target.value) } })}
              />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Día pago (1-31)
              <input
                className="input"
                type="number"
                min={1}
                max={31}
                value={form.pRegla?.dia ?? 15}
                onChange={(e) => setForm({ ...form, pRegla: { t: 'dia', dia: Number(e.target.value), mes: 0 } })}
              />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Meses que cubre
              <input
                className="input"
                type="number"
                min={1}
                max={12}
                value={form.cubre?.n ?? 1}
                onChange={(e) => setForm({ ...form, cubre: { ...(form.cubre || { off: 0 }), n: Number(e.target.value) } })}
              />
            </label>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar póliza'}
            </button>
            <button type="button" className="btn" onClick={() => setEditId(null)}>Cancelar</button>
          </div>
        </form>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: detalle ? '1.3fr 1fr' : '1fr', gap: 16, alignItems: 'start' }}>
        <div className="card">
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                  <th style={{ padding: 8 }}>ID</th>
                  <th style={{ padding: 8 }}>Cliente</th>
                  <th style={{ padding: 8 }}>Concepto</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Importe</th>
                  <th style={{ padding: 8 }}>Estatus</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {polizas.map((p) => (
                  <tr key={p.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                    <td style={{ padding: 8, fontWeight: 600, whiteSpace: 'nowrap' }}>{p.id}</td>
                    <td style={{ padding: 8, fontWeight: 600 }}>{p.cliente}</td>
                    <td style={{ padding: 8, color: 'var(--texto-2)' }}>{p.concepto}</td>
                    <td style={{ padding: 8, textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{fmtMXN(p.importe)}</td>
                    <td style={{ padding: 8 }}>{p.estatus}</td>
                    <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12, marginRight: 5 }} onClick={() => abrirDetalle(p.id)}>
                        Detalle
                      </button>
                      {esAdmin && p.estatus === 'Activa' && (
                        <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => cambiarEstatus(p.id, 'Pausada')}>
                          Pausar
                        </button>
                      )}
                      {esAdmin && p.estatus === 'Pausada' && (
                        <button type="button" className="btn btn-primario" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => cambiarEstatus(p.id, 'Activa')}>
                          Activar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {detalle && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>{detalle.id} — {detalle.cliente}</h3>
              <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setDetalle(null)}>Cerrar</button>
            </div>
            <div style={{ fontSize: 13 }}>
              <div><strong>Concepto:</strong> {detalle.concepto}</div>
              <div><strong>Importe:</strong> {fmtMXN(detalle.importe)} · <strong>Estatus:</strong> {detalle.estatus}</div>
            </div>
            {(detalle.ocurrencias || []).length > 0 && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                      <th style={{ padding: 6 }}>Periodo</th>
                      <th style={{ padding: 6 }}>Factura</th>
                      <th style={{ padding: 6 }}>Pago esp.</th>
                      <th style={{ padding: 6 }}>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detalle.ocurrencias.map((o) => (
                      <tr key={o.clave} style={{ borderBottom: '1px solid var(--linea)' }}>
                        <td style={{ padding: 6 }}>{o.periodo || o.clave}</td>
                        <td style={{ padding: 6, whiteSpace: 'nowrap' }}>{o.fFactura}</td>
                        <td style={{ padding: 6, whiteSpace: 'nowrap' }}>{o.fPago}</td>
                        <td style={{ padding: 6 }}>{o.estado || (o.facturada ? 'Facturada' : 'Pendiente')}</td>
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