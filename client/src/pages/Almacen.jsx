import { useEffect, useState } from 'react';
import { api, getToken } from '../api';

const LINEA_VACIA = { idMaterial: '', cantidad: '', unidad: '', costo: '', idCliente: '', idProveedor: '', proyecto: '', notas: '' };

export default function Almacen() {
  const [datos, setDatos] = useState({ usuarios: [], materiales: [], clientes: [], proveedores: [], proyectos: [] });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');

  // Modo de orden: 'entrada' | 'salida' | 'devolucion'
  const [modo, setModo] = useState('entrada');
  const [registro, setRegistro] = useState('');
  const [idProyecto, setIdProyecto] = useState('');
  const [idContraparte, setIdContraparte] = useState('');
  const [notasOrden, setNotasOrden] = useState('');
  const [lineas, setLineas] = useState([{ ...LINEA_VACIA }]);
  const [enviando, setEnviando] = useState(false);

  // Código de barras rápido
  const [codigoScan, setCodigoScan] = useState('');
  const [matCodigo, setMatCodigo] = useState({ idMaterial: '', codigo: '' });

  // Anular orden / Solicitudes pendientes
  const [anularForm, setAnularForm] = useState({ tipo: 'entradas', idOrden: '', motivo: '' });
  const [solicitudes, setSolicitudes] = useState([]);

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const r = await api('getDatosAlmacen', getToken());
      setDatos({
        usuarios: r.usuarios || [],
        materiales: r.materiales || [],
        clientes: r.clientes || [],
        proveedores: r.proveedores || [],
        proyectos: r.proyectos || [],
      });
      if (!registro && r.usuarios?.[0]?.id) setRegistro(r.usuarios[0].id);
      try {
        const sols = await api('solicitudesAnulacion', getToken());
        setSolicitudes(Array.isArray(sols) ? sols : []);
      } catch {
        setSolicitudes([]);
      }
    } catch (e) {
      setError(e.message || 'No se pudo cargar Almacén.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  function setLinea(idx, campo, valor) {
    setLineas((prev) => prev.map((l, i) => {
      if (i !== idx) return l;
      const next = { ...l, [campo]: valor };
      if (campo === 'idMaterial') {
        const m = datos.materiales.find((x) => x.id === valor);
        if (m) {
          next.unidad = m.unidad || 'PIEZA';
          if (modo === 'entrada' && m.costo != null) next.costo = String(m.costo);
        }
      }
      return next;
    }));
  }

  function agregarLinea() {
    setLineas((prev) => [...prev, { ...LINEA_VACIA }]);
  }

  function quitarLinea(idx) {
    setLineas((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  }

  async function buscarCodigo(e) {
    e.preventDefault();
    if (!codigoScan.trim()) return;
    setError('');
    try {
      const m = await api('buscarMaterialPorCodigo', getToken(), codigoScan.trim());
      if (!m) {
        setError(`No se encontró material con el código «${codigoScan.trim()}».`);
        return;
      }
      setLineas((prev) => {
        const vacioIdx = prev.findIndex((l) => !l.idMaterial);
        const nueva = { ...LINEA_VACIA, idMaterial: m.id, unidad: m.unidad || 'PIEZA', cantidad: '1' };
        if (vacioIdx >= 0) return prev.map((l, i) => (i === vacioIdx ? nueva : l));
        return [...prev, nueva];
      });
      setMensaje(`Agregado: ${m.nombre} (${m.id})`);
      setCodigoScan('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function guardarOrden(e) {
    e.preventDefault();
    setError('');
    setMensaje('');
    setPdfUrl('');
    const limpias = lineas
      .filter((l) => l.idMaterial && Number(l.cantidad) > 0)
      .map((l) => ({
        idMaterial: l.idMaterial,
        cantidad: Number(l.cantidad),
        unidad: l.unidad || 'PIEZA',
        costo: l.costo !== '' ? Number(l.costo) : undefined,
        idCliente: modo !== 'entrada' ? idContraparte : l.idCliente,
        idProveedor: modo === 'entrada' ? idContraparte : '',
        proyecto: l.proyecto || '',
        notas: l.notas || notasOrden,
        idProyecto,
      }));

    if (!limpias.length) {
      setError('Agrega al menos un material con cantidad mayor a 0.');
      return;
    }

    setEnviando(true);
    try {
      const payload = { lineas: limpias, registro, idProyecto, notas: notasOrden };
      let res;
      if (modo === 'entrada') res = await api('registrarOrdenEntrada', getToken(), payload);
      else if (modo === 'salida') res = await api('registrarOrdenSalida', getToken(), payload);
      else res = await api('registrarDevolucion', getToken(), payload);

      setMensaje(`Orden ${res.idOrden} registrada (${res.renglones} renglones).`);
      if (res.urlPdf) setPdfUrl(res.urlPdf);
      setLineas([{ ...LINEA_VACIA }]);
      setNotasOrden('');
      await cargar();
    } catch (err) {
      setError(err.message || 'No se pudo registrar la orden.');
    } finally {
      setEnviando(false);
    }
  }

  async function vincularCodigo(e) {
    e.preventDefault();
    setError('');
    setMensaje('');
    try {
      const r = await api('asignarCodigoMaterial', getToken(), matCodigo.idMaterial, matCodigo.codigo.trim());
      setMensaje(`Código «${r.codigoNuevo}» asignado a ${r.nombre}.`);
      setMatCodigo({ idMaterial: '', codigo: '' });
      await cargar();
    } catch (err) {
      setError(err.message);
    }
  }

  async function enviarAnulacion(e) {
    e.preventDefault();
    if (!anularForm.idOrden.trim()) return;
    setError('');
    setMensaje('');
    try {
      const r = await api('anularOrden', getToken(), anularForm.tipo, anularForm.idOrden.trim().toUpperCase(), anularForm.motivo.trim());
      if (r.solicitada) setMensaje(`Solicitud de anulación ${r.idSolicitud} enviada para autorización.`);
      else setMensaje(`Orden ${anularForm.idOrden.trim().toUpperCase()} anulada (${r.renglones} renglones).`);
      setAnularForm({ ...anularForm, idOrden: '', motivo: '' });
      await cargar();
    } catch (err) {
      setError(err.message);
    }
  }

  async function resolverSolicitud(idSol, aprobar) {
    setError('');
    try {
      await api('resolverAnulacion', getToken(), idSol, aprobar);
      await cargar();
    } catch (err) {
      setError(err.message);
    }
  }

  if (cargando) return <div style={{ padding: 24, color: 'var(--texto-2)' }}>Cargando almacén…</div>;

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1200 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Almacén — Órdenes</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{datos.materiales.length} materiales en catálogo</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className={`btn${modo === 'entrada' ? ' btn-primario' : ''}`} onClick={() => setModo('entrada')}>
            Entrada (OE)
          </button>
          <button type="button" className={`btn${modo === 'salida' ? ' btn-primario' : ''}`} onClick={() => setModo('salida')}>
            Salida (OS)
          </button>
          <button type="button" className={`btn${modo === 'devolucion' ? ' btn-primario' : ''}`} onClick={() => setModo('devolucion')}>
            Devolución (DEV)
          </button>
        </div>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}
      {mensaje && (
        <div className="card" style={{ borderColor: 'var(--naranja)', padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span>{mensaje}</span>
          {pdfUrl && <a href={pdfUrl} target="_blank" rel="noreferrer" className="btn btn-primario">Abrir PDF ↗</a>}
        </div>
      )}

      {/* Búsqueda por código de barras */}
      <form onSubmit={buscarCodigo} className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: 14 }}>
        <strong style={{ fontSize: 13 }}>Código de barras:</strong>
        <input
          className="input"
          style={{ maxWidth: 260 }}
          placeholder="Escanear o escribir código…"
          value={codigoScan}
          onChange={(e) => setCodigoScan(e.target.value)}
        />
        <button type="submit" className="btn">Buscar y agregar</button>
      </form>

      {/* Formulario principal de orden */}
      <form onSubmit={guardarOrden} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>
          {modo === 'entrada' && 'Registrar Orden de Entrada'}
          {modo === 'salida' && 'Registrar Orden de Salida'}
          {modo === 'devolucion' && 'Registrar Devolución'}
        </h3>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Responsable / Quien registra
            <select className="input" value={registro} onChange={(e) => setRegistro(e.target.value)}>
              <option value="">— Seleccionar —</option>
              {datos.usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select>
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            {modo === 'entrada' ? 'Proveedor' : 'Cliente'}
            <select className="input" value={idContraparte} onChange={(e) => setIdContraparte(e.target.value)}>
              <option value="">— Opcional —</option>
              {(modo === 'entrada' ? datos.proveedores : datos.clientes).map((x) => (
                <option key={x.id} value={x.id}>{x.nombre}</option>
              ))}
            </select>
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Proyecto
            <select className="input" value={idProyecto} onChange={(e) => setIdProyecto(e.target.value)}>
              <option value="">— Sin proyecto —</option>
              {datos.proyectos.map((p) => <option key={p.id} value={p.id}>{p.id} · {p.nombre}</option>)}
            </select>
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Notas generales
            <input className="input" value={notasOrden} onChange={(e) => setNotasOrden(e.target.value)} />
          </label>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {lineas.map((l, idx) => (
            <div key={idx} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', borderBottom: '1px solid var(--linea)', paddingBottom: 8 }}>
              <select
                className="input"
                style={{ flex: '3 1 260px' }}
                value={l.idMaterial}
                onChange={(e) => setLinea(idx, 'idMaterial', e.target.value)}
              >
                <option value="">— Material —</option>
                {datos.materiales.map((m) => (
                  <option key={m.id} value={m.id}>{m.nombre} ({m.unidad})</option>
                ))}
              </select>

              <input
                className="input"
                type="number"
                step="any"
                min="0"
                style={{ width: 110 }}
                placeholder="Cantidad"
                value={l.cantidad}
                onChange={(e) => setLinea(idx, 'cantidad', e.target.value)}
              />

              <input
                className="input"
                style={{ width: 120 }}
                placeholder="Unidad"
                value={l.unidad}
                onChange={(e) => setLinea(idx, 'unidad', e.target.value)}
              />

              {modo === 'entrada' && (
                <input
                  className="input"
                  type="number"
                  step="any"
                  style={{ width: 120 }}
                  placeholder="Costo unit."
                  value={l.costo}
                  onChange={(e) => setLinea(idx, 'costo', e.target.value)}
                />
              )}

              <button type="button" className="btn btn-peligro" style={{ padding: '7px 10px' }} onClick={() => quitarLinea(idx)}>
                ✕
              </button>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={agregarLinea}>+ Agregar renglón</button>
          <button type="submit" className="btn btn-primario" disabled={enviando}>
            {enviando ? 'Guardando…' : 'Registrar orden'}
          </button>
        </div>
      </form>

      {/* Vincular código de barras + Anular orden */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <form onSubmit={vincularCodigo} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Asignar código a material</h3>
          <select
            className="input"
            value={matCodigo.idMaterial}
            onChange={(e) => setMatCodigo({ ...matCodigo, idMaterial: e.target.value })}
          >
            <option value="">— Seleccionar material —</option>
            {datos.materiales.map((m) => (
              <option key={m.id} value={m.id}>{m.nombre} {m.codigo ? `[${m.codigo}]` : ''}</option>
            ))}
          </select>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              placeholder="Nuevo código"
              value={matCodigo.codigo}
              onChange={(e) => setMatCodigo({ ...matCodigo, codigo: e.target.value })}
            />
            <button type="submit" className="btn">Vincular</button>
          </div>
        </form>

        <form onSubmit={enviarAnulacion} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Anular orden (OE / OS)</h3>
          <div style={{ display: 'flex', gap: 8 }}>
            <select className="input" style={{ width: 130 }} value={anularForm.tipo} onChange={(e) => setAnularForm({ ...anularForm, tipo: e.target.value })}>
              <option value="entradas">Entrada</option>
              <option value="salidas">Salida</option>
            </select>
            <input
              className="input"
              placeholder="Folio (ej. OE-001)"
              value={anularForm.idOrden}
              onChange={(e) => setAnularForm({ ...anularForm, idOrden: e.target.value })}
            />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              placeholder="Motivo"
              value={anularForm.motivo}
              onChange={(e) => setAnularForm({ ...anularForm, motivo: e.target.value })}
            />
            <button type="submit" className="btn btn-peligro">Anular</button>
          </div>
        </form>
      </div>

      {/* Solicitudes pendientes de anulación (admin) */}
      {solicitudes.length > 0 && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Solicitudes de anulación pendientes ({solicitudes.length})</h3>
          {solicitudes.map((s) => (
            <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--linea)', padding: '8px 0', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13 }}>
                <strong>{s.orden}</strong> ({s.tipo}) · Solicitó: {s.solicita} · {s.motivo || 'Sin motivo'}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-primario" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => resolverSolicitud(s.id, true)}>
                  Autorizar
                </button>
                <button type="button" className="btn btn-peligro" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => resolverSolicitud(s.id, false)}>
                  Rechazar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}