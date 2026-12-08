import { useEffect, useMemo, useState } from 'react';
import { api, getToken } from '../api';

const fmtMXN = (n) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(Number(n) || 0);

export default function Cobranza() {
  const [cuentas, setCuentas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  // Nueva cuenta
  const [mostrarNueva, setMostrarNueva] = useState(false);
  const [nueva, setNueva] = useState({ tipo: 'servicio', idCliente: '', concepto: '', montoBase: '', ivaPct: 16, moneda: 'MXN' });

  // Detalle + Pago
  const [detalle, setDetalle] = useState(null);
  const [pago, setPago] = useState({ fecha: new Date().toISOString().slice(0, 10), monto: '', metodo: 'Transferencia', ref: '', notas: '' });

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const [cRes, cliRes] = await Promise.all([
        api('cobranzaListar', getToken()),
        api('getDatosClientes', getToken()).catch(() => ({ clientes: [] })),
      ]);
      const lista = Array.isArray(cRes) ? cRes : (cRes?.cuentas || []);
      setCuentas(lista);
      setClientes(cliRes.clientes || []);
    } catch (e) {
      setError(e.message || 'No se pudo cargar Cobranza.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return cuentas;
    return cuentas.filter((c) => `${c.id} ${c.cliente} ${c.concepto} ${c.estatus || ''}`.toLowerCase().includes(q));
  }, [cuentas, busqueda]);

  async function crearCuenta(e) {
    e.preventDefault();
    setError('');
    setMensaje('');
    try {
      const r = await api('cobranzaNuevaCuenta', getToken(), {
        ...nueva,
        montoBase: Number(nueva.montoBase),
        ivaPct: Number(nueva.ivaPct),
      });
      setMensaje(`Cuenta ${r.id || ''} creada.`);
      setMostrarNueva(false);
      setNueva({ tipo: 'servicio', idCliente: '', concepto: '', montoBase: '', ivaPct: 16, moneda: 'MXN' });
      await cargar();
    } catch (err) {
      setError(err.message);
    }
  }

  async function abrirDetalle(id) {
    setError('');
    try {
      const d = await api('cobranzaDetalle', getToken(), id);
      setDetalle(d);
      setPago({ fecha: new Date().toISOString().slice(0, 10), monto: '', metodo: 'Transferencia', ref: '', notas: '' });
    } catch (err) {
      setError(err.message);
    }
  }

  async function registrarPago(e) {
    e.preventDefault();
    if (!detalle?.id) return;
    setError('');
    setMensaje('');
    try {
      await api('cobranzaRegistrarPago', getToken(), detalle.id, {
        ...pago,
        monto: Number(pago.monto),
      });
      setMensaje('Pago registrado.');
      await cargar();
      await abrirDetalle(detalle.id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function generarEstadoCuenta(idCuenta) {
    setError('');
    setMensaje('');
    try {
      const r = await api('cobranzaEstadoCuenta', getToken(), idCuenta, 'pdf', false);
      const url = r?.url || r?.urlPdf || '';
      setMensaje(url ? `Estado de cuenta listo: ${url}` : 'Estado de cuenta generado.');
      if (url) window.open(url, '_blank', 'noreferrer');
    } catch (err) {
      setError(err.message);
    }
  }

  if (cargando) return <div style={{ padding: 24, color: 'var(--texto-2)' }}>Cargando cobranza…</div>;

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1250 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Cobranza</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{cuentas.length} cuentas</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={cargar}>Actualizar</button>
          <button type="button" className="btn btn-primario" onClick={() => setMostrarNueva((v) => !v)}>+ Nueva cuenta</button>
        </div>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}
      {mensaje && <div className="card" style={{ borderColor: 'var(--naranja)', padding: 12 }}>{mensaje}</div>}

      {mostrarNueva && (
        <form onSubmit={crearCuenta} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Nueva cuenta por cobrar</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Cliente *
              <select className="input" value={nueva.idCliente} onChange={(e) => setNueva({ ...nueva, idCliente: e.target.value })}>
                <option value="">— Seleccionar —</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Concepto *
              <input className="input" value={nueva.concepto} onChange={(e) => setNueva({ ...nueva, concepto: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Monto base *
              <input className="input" type="number" step="any" value={nueva.montoBase} onChange={(e) => setNueva({ ...nueva, montoBase: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              IVA %
              <input className="input" type="number" step="any" value={nueva.ivaPct} onChange={(e) => setNueva({ ...nueva, ivaPct: e.target.value })} />
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-primario">Crear cuenta</button>
            <button type="button" className="btn" onClick={() => setMostrarNueva(false)}>Cancelar</button>
          </div>
        </form>
      )}

      <input
        className="input"
        placeholder="Buscar por folio, cliente o concepto…"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
      />

      <div style={{ display: 'grid', gridTemplateColumns: detalle ? '1.3fr 1fr' : '1fr', gap: 16, alignItems: 'start' }}>
        <div className="card">
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                  <th style={{ padding: 8 }}>Folio</th>
                  <th style={{ padding: 8 }}>Cliente</th>
                  <th style={{ padding: 8 }}>Concepto</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Total</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Saldo</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtradas.map((c) => (
                  <tr key={c.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                    <td style={{ padding: 8, fontWeight: 600, whiteSpace: 'nowrap' }}>{c.id}</td>
                    <td style={{ padding: 8, fontWeight: 600 }}>{c.cliente}</td>
                    <td style={{ padding: 8, color: 'var(--texto-2)' }}>{c.concepto}</td>
                    <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtMXN(c.total)}</td>
                    <td style={{ padding: 8, textAlign: 'right', fontWeight: 700, color: (c.saldo || 0) > 0.01 ? 'var(--naranja)' : 'var(--texto-2)', whiteSpace: 'nowrap' }}>
                      {fmtMXN(c.saldo)}
                    </td>
                    <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12, marginRight: 5 }} onClick={() => abrirDetalle(c.id)}>
                        Ver
                      </button>
                      <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => generarEstadoCuenta(c.id)}>
                        Estado
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {detalle && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>{detalle.id} — {detalle.cliente}</h3>
              <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setDetalle(null)}>Cerrar</button>
            </div>
            <div style={{ fontSize: 13 }}>
              <div><strong>Concepto:</strong> {detalle.concepto}</div>
              <div><strong>Total:</strong> {fmtMXN(detalle.total)} · <strong>Saldo:</strong> {fmtMXN(detalle.saldo)}</div>
            </div>

            <form onSubmit={registrarPago} style={{ borderTop: '1px solid var(--linea)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Registrar pago</strong>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input className="input" type="date" style={{ width: 150 }} value={pago.fecha} onChange={(e) => setPago({ ...pago, fecha: e.target.value })} />
                <input className="input" type="number" step="any" placeholder="Monto" style={{ width: 130 }} value={pago.monto} onChange={(e) => setPago({ ...pago, monto: e.target.value })} />
                <input className="input" placeholder="Referencia" style={{ flex: 1, minWidth: 120 }} value={pago.ref} onChange={(e) => setPago({ ...pago, ref: e.target.value })} />
              </div>
              <button type="submit" className="btn btn-primario">Abonar pago</button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}