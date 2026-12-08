import { useEffect, useState } from 'react';
import { api, getToken } from '../api';

const fmtMXN = (n) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(Number(n) || 0);

const fmtUSD = (n) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(n) || 0);

function Kpi({ titulo, valor, sub, acento }) {
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ fontSize: 12, color: 'var(--texto-2)', fontWeight: 600 }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: acento || 'var(--texto)' }}>{valor}</div>
      {sub && <div style={{ fontSize: 12, color: 'var(--texto-3)' }}>{sub}</div>}
    </div>
  );
}

export default function Tablero({ usuario }) {
  const [data, setData] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const r = await api('getTablero', getToken());
      setData(r);
    } catch (e) {
      setError(e.message || 'No se pudo cargar el tablero.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  if (cargando) return <div style={{ padding: 24, color: 'var(--texto-2)' }}>Cargando tablero…</div>;

  if (error) {
    return (
      <div style={{ padding: 24 }}>
        <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)' }}>
          {error}
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={cargar}>Reintentar</button>
          </div>
        </div>
      </div>
    );
  }

  const { puede, cotizaciones, proyectos, almacen, recientes } = data || {};
  const sinModulos = !puede?.precios && !puede?.proyectos && !puede?.almacen;

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1200 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Tablero</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>Hola, {usuario.nombre}</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={cargar}>Actualizar</button>
          <a href="/?p=tablero" className="btn btn-primario">Ver tablero actual ↗</a>
        </div>
      </div>

      {sinModulos && (
        <div className="card" style={{ color: 'var(--texto-2)' }}>
          Tu cuenta no tiene módulos de resumen habilitados en el tablero.
        </div>
      )}

      {/* KPIs principales */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
        {cotizaciones && (
          <>
            <Kpi
              titulo="Venta autorizada"
              valor={fmtMXN(cotizaciones.ventaAutorizada)}
              sub={`${cotizaciones.autorizadas} autorizadas${cotizaciones.autorizadasUSD ? ` · ${cotizaciones.autorizadasUSD} en USD (${fmtUSD(cotizaciones.ventaAutorizadaUSD)})` : ''}`}
              acento="var(--naranja)"
            />
            <Kpi
              titulo="Utilidad autorizada"
              valor={fmtMXN(cotizaciones.utilidadAutorizada)}
              sub={cotizaciones.utilidadPct != null ? `Margen promedio: ${cotizaciones.utilidadPct}%` : 'Sin ventas autorizadas'}
            />
          </>
        )}

        {proyectos && (
          <>
            <Kpi
              titulo="Proyectos abiertos"
              valor={`${proyectos.abiertos} / ${proyectos.total}`}
              sub={`Pendiente por comprar: ${fmtMXN(proyectos.pendienteComprar)}`}
            />
            <Kpi
              titulo="Impacto en compras"
              valor={fmtMXN(proyectos.impactoPrecio)}
              sub={proyectos.renglonesSinCosto ? `${proyectos.renglonesSinCosto} renglones sin costo` : 'Sin renglones pendientes de costo'}
              acento={proyectos.impactoPrecio > 0 ? 'var(--peligro)' : undefined}
            />
          </>
        )}

        {almacen && (
          <Kpi
            titulo="Almacén"
            valor={`${almacen.materiales} materiales`}
            sub={
              almacen.valorInventario != null
                ? `Valor: ${fmtMXN(almacen.valorInventario)} · ${almacen.bajoMinimo.length} bajo mínimo`
                : `${almacen.bajoMinimo.length} bajo mínimo`
            }
          />
        )}
      </div>

      {/* Tablas de detalle */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
        {recientes?.cotizaciones?.length > 0 && (
          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Últimas cotizaciones</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                    <th style={{ padding: '6px 8px' }}>Folio</th>
                    <th style={{ padding: '6px 8px' }}>Cliente</th>
                    <th style={{ padding: '6px 8px' }}>Estatus</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {recientes.cotizaciones.map((c) => (
                    <tr key={c.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                      <td style={{ padding: '7px 8px', fontWeight: 600 }}>{c.id}</td>
                      <td style={{ padding: '7px 8px' }}>{c.cliente}</td>
                      <td style={{ padding: '7px 8px', color: 'var(--texto-2)' }}>{c.estatus}</td>
                      <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 600 }}>{fmtMXN(c.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {almacen?.bajoMinimo?.length > 0 && (
          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Materiales bajo mínimo ({almacen.bajoMinimo.length})</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                    <th style={{ padding: '6px 8px' }}>Material</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>Stock</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>Mínimo</th>
                  </tr>
                </thead>
                <tbody>
                  {almacen.bajoMinimo.slice(0, 8).map((m) => (
                    <tr key={m.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                      <td style={{ padding: '7px 8px' }}>{m.nombre}</td>
                      <td style={{ padding: '7px 8px', textAlign: 'right', color: 'var(--peligro)', fontWeight: 700 }}>{m.stock} {m.unidad}</td>
                      <td style={{ padding: '7px 8px', textAlign: 'right', color: 'var(--texto-2)' }}>{m.minimo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {recientes?.movimientos?.length > 0 && (
          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Últimos movimientos de almacén</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                    <th style={{ padding: '6px 8px' }}>Fecha</th>
                    <th style={{ padding: '6px 8px' }}>Tipo</th>
                    <th style={{ padding: '6px 8px' }}>Descripción</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>Cant.</th>
                  </tr>
                </thead>
                <tbody>
                  {recientes.movimientos.map((m, i) => (
                    <tr key={`${m.tipo}-${m.id}-${i}`} style={{ borderBottom: '1px solid var(--linea)' }}>
                      <td style={{ padding: '7px 8px', color: 'var(--texto-2)', whiteSpace: 'nowrap' }}>{m.fecha}</td>
                      <td style={{ padding: '7px 8px', fontWeight: 600 }}>{m.tipo}</td>
                      <td style={{ padding: '7px 8px' }}>{m.descripcion}</td>
                      <td style={{ padding: '7px 8px', textAlign: 'right' }}>{m.cantidad} {m.unidad}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
