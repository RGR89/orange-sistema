import { useEffect, useMemo, useState } from 'react';
import { api, getToken } from '../api';

const fmtMXN = (n) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(Number(n) || 0);

const PARTIDA_VACIA = {
  tipo: 'material',
  idMaterial: '',
  marca: '',
  modelo: '',
  descripcion: '',
  unidad: 'PIEZA',
  cantidad: 1,
  precio: 0,
  costo: 0,
  claveSat: '',
};

export default function Cotizaciones() {
  const [lista, setLista] = useState([]);
  const [catalogos, setCatalogos] = useState({ productos: [], clientes: [], bloques: [], condiciones: {}, estatus: [] });
  const [estatusFiltro, setEstatusFiltro] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  // Editor / detalle
  const [cotActual, setCotActual] = useState(null); // null = cerrado, objeto = nueva o cargada
  const [nuevoBloque, setNuevoBloque] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [exportando, setExportando] = useState('');

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const [cots, cats] = await Promise.all([
        api('listarCotizaciones', getToken(), estatusFiltro ? { estatus: estatusFiltro } : {}),
        api('getDatosCotizacion', getToken()),
      ]);
      setLista(Array.isArray(cots) ? cots : []);
      setCatalogos(cats || {});
    } catch (e) {
      setError(e.message || 'No se pudieron cargar las cotizaciones.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, [estatusFiltro]);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return lista;
    return lista.filter((c) =>
      `${c.id} ${c.cliente || ''} ${c.descripcion || ''} ${c.estatus || ''}`.toLowerCase().includes(q)
    );
  }, [lista, busqueda]);

  function abrirNueva() {
    const bloqueBase = catalogos.bloques?.[0] || 'GENERAL';
    setCotActual({
      id: '',
      fecha: new Date().toISOString().slice(0, 10),
      id_cliente: '',
      cliente: '',
      ciudad: '',
      atencion: '',
      descripcion: '',
      iva_pct: 16,
      estatus: 'Borrador',
      condiciones: catalogos.condiciones || {},
      bloques: [{ nombre: bloqueBase, partidas: [{ ...PARTIDA_VACIA }] }],
    });
    setMensaje('');
    setError('');
  }

  async function abrirCotizacion(id) {
    setError('');
    setMensaje('');
    try {
      const c = await api('getCotizacion', getToken(), id);
      setCotActual({
        ...c,
        bloques: c.bloques?.length ? c.bloques : [{ nombre: 'GENERAL', partidas: [{ ...PARTIDA_VACIA }] }],
      });
    } catch (e) {
      setError(e.message || 'No se pudo abrir la cotización.');
    }
  }

  function agregarBloqueLocal() {
    const nombre = (nuevoBloque || '').trim().toUpperCase();
    if (!nombre || !cotActual) return;
    setCotActual((prev) => ({
      ...prev,
      bloques: [...(prev.bloques || []), { nombre, partidas: [{ ...PARTIDA_VACIA }] }],
    }));
    setNuevoBloque('');
  }

  function agregarPartida(bIdx) {
    setCotActual((prev) => ({
      ...prev,
      bloques: prev.bloques.map((b, i) =>
        i === bIdx ? { ...b, partidas: [...(b.partidas || []), { ...PARTIDA_VACIA }] } : b
      ),
    }));
  }

  function quitarPartida(bIdx, pIdx) {
    setCotActual((prev) => ({
      ...prev,
      bloques: prev.bloques.map((b, i) => {
        if (i !== bIdx) return b;
        const next = (b.partidas || []).filter((_, j) => j !== pIdx);
        return { ...b, partidas: next.length ? next : [{ ...PARTIDA_VACIA }] };
      }),
    }));
  }

  function setPartida(bIdx, pIdx, campo, valor) {
    setCotActual((prev) => ({
      ...prev,
      bloques: prev.bloques.map((b, i) => {
        if (i !== bIdx) return b;
        return {
          ...b,
          partidas: b.partidas.map((p, j) => {
            if (j !== pIdx) return p;
            const next = { ...p, [campo]: valor };
            if (campo === 'idMaterial') {
              const prod = (catalogos.productos || []).find((x) => x.id === valor);
              if (prod) {
                next.tipo = prod.esServicio ? 'servicio' : 'material';
                next.marca = prod.marca || '';
                next.modelo = prod.modelo || '';
                next.descripcion = prod.descripcion || '';
                next.unidad = prod.unidad || 'PIEZA';
                next.precio = prod.precioVenta ?? 0;
                next.costo = prod.costo ?? 0;
                next.claveSat = prod.claveSat || '';
              }
            }
            return next;
          }),
        };
      }),
    }));
  }

  async function guardar(e) {
    e.preventDefault();
    if (!cotActual) return;
    setGuardando(true);
    setError('');
    setMensaje('');
    try {
      const payload = {
        id: cotActual.id || undefined,
        fecha: cotActual.fecha,
        idCliente: cotActual.id_cliente || '',
        cliente: cotActual.cliente || '',
        ciudad: cotActual.ciudad || '',
        atencion: cotActual.atencion || '',
        descripcion: cotActual.descripcion || '',
        ivaPct: Number(cotActual.iva_pct ?? 16),
        estatus: cotActual.estatus || 'Borrador',
        condiciones: cotActual.condiciones,
        bloques: cotActual.bloques,
      };
      const r = await api('guardarCotizacion', getToken(), payload);
      setMensaje(`Cotización ${r.id || cotActual.id} guardada.`);
      await cargar();
      if (r?.id) await abrirCotizacion(r.id);
    } catch (err) {
      setError(err.message || 'No se pudo guardar la cotización.');
    } finally {
      setGuardando(false);
    }
  }

  async function exportar(formato) {
    if (!cotActual?.id) return;
    setExportando(formato);
    setError('');
    try {
      const r = await api('exportarCotizacion', getToken(), cotActual.id, formato);
      const url = r?.url || r?.urlArchivo || '';
      if (url) {
        setMensaje(`Archivo ${formato.toUpperCase()} listo: ${url}`);
        window.open(url, '_blank', 'noreferrer');
      } else {
        setMensaje(`Exportación ${formato.toUpperCase()} completada.`);
      }
    } catch (err) {
      setError(err.message || `Error al exportar ${formato}.`);
    } finally {
      setExportando('');
    }
  }

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1350 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Cotizaciones</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>
            {lista.length} cotizaciones · Siguiente folio: <strong>{catalogos.folio || 'COT-…'}</strong>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select className="input" style={{ width: 165 }} value={estatusFiltro} onChange={(e) => setEstatusFiltro(e.target.value)}>
            <option value="">Todos los estatus</option>
            {(catalogos.estatus || ['Borrador', 'Enviada', 'Autorizada', 'Rechazada']).map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
          <button type="button" className="btn" onClick={cargar}>Actualizar</button>
          <button type="button" className="btn btn-primario" onClick={abrirNueva}>+ Nueva cotización</button>
        </div>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}
      {mensaje && <div className="card" style={{ borderColor: 'var(--naranja)', padding: 12 }}>{mensaje}</div>}

      {cotActual && (
        <form onSubmit={guardar} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>
              {cotActual.id ? `Cotización ${cotActual.id}` : `Nueva cotización (${catalogos.folio || ''})`}
            </h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {cotActual.id && (
                <>
                  <button type="button" className="btn" disabled={!!exportando} onClick={() => exportar('pdf')}>
                    {exportando === 'pdf' ? 'PDF…' : 'Exportar PDF'}
                  </button>
                  <button type="button" className="btn" disabled={!!exportando} onClick={() => exportar('excel')}>
                    {exportando === 'excel' ? 'Excel…' : 'Exportar Excel'}
                  </button>
                </>
              )}
              <button type="button" className="btn" onClick={() => setCotActual(null)}>Cerrar</button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Cliente *
              <select
                className="input"
                value={cotActual.id_cliente || ''}
                onChange={(e) => {
                  const cli = (catalogos.clientes || []).find((c) => c.id === e.target.value);
                  setCotActual((prev) => ({
                    ...prev,
                    id_cliente: e.target.value,
                    cliente: cli?.nombre || prev.cliente,
                    atencion: cli?.atencion || prev.atencion,
                  }));
                }}
              >
                <option value="">— Seleccionar —</option>
                {(catalogos.clientes || []).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>

            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Atención
              <input className="input" value={cotActual.atencion || ''} onChange={(e) => setCotActual({ ...cotActual, atencion: e.target.value })} />
            </label>

            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Estatus
              <select className="input" value={cotActual.estatus || 'Borrador'} onChange={(e) => setCotActual({ ...cotActual, estatus: e.target.value })}>
                {(catalogos.estatus || ['Borrador', 'Enviada', 'Autorizada', 'Rechazada']).map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </label>

            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              IVA %
              <input className="input" type="number" step="any" value={cotActual.iva_pct ?? 16} onChange={(e) => setCotActual({ ...cotActual, iva_pct: e.target.value })} />
            </label>
          </div>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Descripción general
            <input className="input" value={cotActual.descripcion || ''} onChange={(e) => setCotActual({ ...cotActual, descripcion: e.target.value })} />
          </label>

          {/* Bloques y partidas */}
          {(cotActual.bloques || []).map((b, bIdx) => (
            <div key={bIdx} style={{ border: '1px solid var(--linea)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Bloque: {b.nombre}</strong>
                <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => agregarPartida(bIdx)}>
                  + Partida
                </button>
              </div>

              {(b.partidas || []).map((p, pIdx) => (
                <div key={pIdx} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', borderBottom: '1px solid var(--linea)', paddingBottom: 8 }}>
                  <select
                    className="input"
                    style={{ flex: '2 1 220px' }}
                    value={p.idMaterial || ''}
                    onChange={(e) => setPartida(bIdx, pIdx, 'idMaterial', e.target.value)}
                  >
                    <option value="">— Concepto / Catálogo —</option>
                    {(catalogos.productos || []).map((pr) => (
                      <option key={pr.id} value={pr.id}>{pr.descripcion}</option>
                    ))}
                  </select>

                  <input
                    className="input"
                    style={{ flex: '3 1 240px' }}
                    placeholder="Descripción"
                    value={p.descripcion || ''}
                    onChange={(e) => setPartida(bIdx, pIdx, 'descripcion', e.target.value)}
                  />

                  <input
                    className="input"
                    type="number"
                    step="any"
                    style={{ width: 95 }}
                    placeholder="Cant."
                    value={p.cantidad ?? 1}
                    onChange={(e) => setPartida(bIdx, pIdx, 'cantidad', e.target.value)}
                  />

                  <input
                    className="input"
                    type="number"
                    step="any"
                    style={{ width: 115 }}
                    placeholder="Precio"
                    value={p.precio ?? 0}
                    onChange={(e) => setPartida(bIdx, pIdx, 'precio', e.target.value)}
                  />

                  <input
                    className="input"
                    type="number"
                    step="any"
                    style={{ width: 115 }}
                    placeholder="Costo"
                    value={p.costo ?? 0}
                    onChange={(e) => setPartida(bIdx, pIdx, 'costo', e.target.value)}
                  />

                  <button type="button" className="btn btn-peligro" style={{ padding: '6px 9px' }} onClick={() => quitarPartida(bIdx, pIdx)}>
                    ✕
                  </button>
                </div>
              ))}
            </div>
          ))}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              className="input"
              style={{ maxWidth: 220 }}
              placeholder="Nuevo bloque (ej. CCTV)"
              value={nuevoBloque}
              onChange={(e) => setNuevoBloque(e.target.value)}
            />
            <button type="button" className="btn" onClick={agregarBloqueLocal}>+ Agregar bloque</button>
            <button type="submit" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar cotización'}
            </button>
          </div>
        </form>
      )}

      <input
        className="input"
        placeholder="Buscar por folio, cliente, descripción o estatus…"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
      />

      <div className="card">
        {cargando ? (
          <div style={{ color: 'var(--texto-2)' }}>Cargando cotizaciones…</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                  <th style={{ padding: 8 }}>Folio</th>
                  <th style={{ padding: 8 }}>Fecha</th>
                  <th style={{ padding: 8 }}>Cliente</th>
                  <th style={{ padding: 8 }}>Descripción</th>
                  <th style={{ padding: 8 }}>Estatus</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Total</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Acción</th>
                </tr>
              </thead>
              <tbody>
                {filtradas.map((c) => (
                  <tr key={c.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                    <td style={{ padding: 8, fontWeight: 600, whiteSpace: 'nowrap' }}>{c.id}</td>
                    <td style={{ padding: 8, whiteSpace: 'nowrap', color: 'var(--texto-2)' }}>{c.fecha}</td>
                    <td style={{ padding: 8, fontWeight: 600 }}>{c.cliente}</td>
                    <td style={{ padding: 8, color: 'var(--texto-2)' }}>{c.descripcion}</td>
                    <td style={{ padding: 8 }}>{c.estatus}</td>
                    <td style={{ padding: 8, textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{fmtMXN(c.total)}</td>
                    <td style={{ padding: 8, textAlign: 'right' }}>
                      <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => abrirCotizacion(c.id)}>
                        Abrir
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}