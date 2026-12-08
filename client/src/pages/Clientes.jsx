import { useEffect, useMemo, useState } from 'react';
import { api, getToken } from '../api';

const VACIO = { nombre: '', tipo: 'Residencial', contacto: '', telefono: '', correo: '', direccion: '', notas: '' };

export default function Clientes() {
  const [clientes, setClientes] = useState([]);
  const [direcciones, setDirecciones] = useState({});
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  // Formulario cliente
  const [editandoId, setEditandoId] = useState(null); // null = cerrado, 'nuevo' = crear, ID = editar
  const [form, setForm] = useState(VACIO);
  const [guardando, setGuardando] = useState(false);
  const [errForm, setErrForm] = useState('');
  const [duplicado, setDuplicado] = useState(false);

  // Nueva dirección
  const [dirForm, setDirForm] = useState({ etiqueta: '', direccion: '' });
  const [guardandoDir, setGuardandoDir] = useState(false);

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const r = await api('getDatosClientes', getToken());
      setClientes(r.clientes || []);
      setDirecciones(r.direcciones || {});
    } catch (e) {
      setError(e.message || 'No se pudieron cargar los clientes.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return clientes;
    return clientes.filter((c) =>
      `${c.id} ${c.nombre} ${c.contacto} ${c.telefono} ${c.correo} ${c.tipo}`.toLowerCase().includes(q)
    );
  }, [clientes, busqueda]);

  function abrirNuevo() {
    setEditandoId('nuevo');
    setForm(VACIO);
    setErrForm('');
    setDuplicado(false);
  }

  function abrirEditar(c) {
    setEditandoId(c.id);
    setForm({
      nombre: c.nombre || '',
      tipo: c.tipo || 'Residencial',
      contacto: c.contacto || '',
      telefono: c.telefono || '',
      correo: c.correo || '',
      direccion: c.direccion || '',
      notas: c.notas || '',
    });
    setDirForm({ etiqueta: '', direccion: '' });
    setErrForm('');
    setDuplicado(false);
  }

  async function guardar(confirmarDuplicado = false) {
    if (!form.nombre.trim()) {
      setErrForm('El nombre es obligatorio.');
      return;
    }
    setGuardando(true);
    setErrForm('');
    setDuplicado(false);
    const payload = {
      ...form,
      nombre: form.nombre.trim().toUpperCase(),
      contacto: form.contacto.trim().toUpperCase(),
      direccion: form.direccion.trim().toUpperCase(),
      notas: form.notas.trim().toUpperCase(),
      confirmarDuplicado,
    };
    try {
      if (editandoId === 'nuevo') {
        await api('crearCliente', getToken(), payload);
      } else {
        await api('actualizarCliente', getToken(), editandoId, payload);
      }
      setEditandoId(null);
      await cargar();
    } catch (e) {
      const msg = e.message || 'Error al guardar.';
      setErrForm(msg);
      if (/Ya existe el cliente/i.test(msg)) setDuplicado(true);
    } finally {
      setGuardando(false);
    }
  }

  async function eliminar(c) {
    if (!window.confirm(`¿Eliminar al cliente ${c.nombre} (${c.id})?`)) return;
    setError('');
    try {
      await api('eliminarCliente', getToken(), c.id);
      if (editandoId === c.id) setEditandoId(null);
      await cargar();
    } catch (e) {
      setError(e.message || 'No se pudo eliminar.');
    }
  }

  async function agregarDireccion(e) {
    e.preventDefault();
    if (!dirForm.direccion.trim()) return;
    setGuardandoDir(true);
    try {
      await api('crearDireccion', getToken(), {
        idCliente: editandoId,
        etiqueta: dirForm.etiqueta.trim().toUpperCase(),
        direccion: dirForm.direccion.trim().toUpperCase(),
      });
      setDirForm({ etiqueta: '', direccion: '' });
      await cargar();
    } catch (e) {
      setErrForm(e.message || 'No se pudo agregar la dirección.');
    } finally {
      setGuardandoDir(false);
    }
  }

  async function quitarDireccion(idDir) {
    if (!window.confirm('¿Eliminar esta dirección?')) return;
    try {
      await api('eliminarDireccion', getToken(), idDir);
      await cargar();
    } catch (e) {
      setErrForm(e.message || 'No se pudo eliminar la dirección.');
    }
  }

  const dirsActuales = editandoId && editandoId !== 'nuevo' ? (direcciones[editandoId] || []) : [];

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1200 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Clientes</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{clientes.length} registrados</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={cargar}>Actualizar</button>
          <button type="button" className="btn btn-primario" onClick={abrirNuevo}>+ Nuevo cliente</button>
        </div>
      </div>

      {error && (
        <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>
          {error}
        </div>
      )}

      {editandoId && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>
              {editandoId === 'nuevo' ? 'Nuevo cliente' : `Editar cliente (${editandoId})`}
            </h3>
            <button type="button" className="btn" onClick={() => setEditandoId(null)}>Cerrar</button>
          </div>

          {errForm && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--peligro-suave)', color: 'var(--peligro)', fontSize: 13 }}>
              {errForm}
              {duplicado && (
                <div style={{ marginTop: 8 }}>
                  <button type="button" className="btn btn-peligro" onClick={() => guardar(true)} disabled={guardando}>
                    Guardar de todas formas
                  </button>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Nombre *
              <input className="input" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Tipo
              <select className="input" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })}>
                <option value="Residencial">Residencial</option>
                <option value="Comercial">Comercial</option>
                <option value="Industrial">Industrial</option>
                <option value="Otro">Otro</option>
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Contacto
              <input className="input" value={form.contacto} onChange={(e) => setForm({ ...form, contacto: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Teléfono
              <input className="input" value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Correo
              <input className="input" type="email" value={form.correo} onChange={(e) => setForm({ ...form, correo: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Dirección principal
              <input className="input" value={form.direccion} onChange={(e) => setForm({ ...form, direccion: e.target.value })} />
            </label>
          </div>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Notas
            <textarea className="input" rows={2} value={form.notas} onChange={(e) => setForm({ ...form, notas: e.target.value })} />
          </label>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-primario" onClick={() => guardar(false)} disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar cliente'}
            </button>
            <button type="button" className="btn" onClick={() => setEditandoId(null)}>Cancelar</button>
          </div>

          {editandoId !== 'nuevo' && (
            <div style={{ borderTop: '1px solid var(--linea)', paddingTop: 12, marginTop: 4 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>
                Direcciones adicionales ({dirsActuales.length})
              </div>
              {dirsActuales.map((d) => (
                <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--linea)', gap: 8 }}>
                  <div style={{ fontSize: 13 }}>
                    <strong>{d.etiqueta || 'Sucursal'}:</strong> {d.direccion}
                  </div>
                  <button type="button" className="btn btn-peligro" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => quitarDireccion(d.id)}>
                    Quitar
                  </button>
                </div>
              ))}
              <form onSubmit={agregarDireccion} style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ flex: '1 1 160px' }}
                  placeholder="Etiqueta (ej. Bodega, Sucursal)"
                  value={dirForm.etiqueta}
                  onChange={(e) => setDirForm({ ...dirForm, etiqueta: e.target.value })}
                />
                <input
                  className="input"
                  style={{ flex: '2 1 260px' }}
                  placeholder="Dirección completa"
                  value={dirForm.direccion}
                  onChange={(e) => setDirForm({ ...dirForm, direccion: e.target.value })}
                />
                <button type="submit" className="btn" disabled={guardandoDir}>
                  + Agregar dirección
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <input
          className="input"
          placeholder="Buscar por folio, nombre, contacto, teléfono o correo…"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />

        {cargando ? (
          <div style={{ color: 'var(--texto-2)' }}>Cargando clientes…</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                  <th style={{ padding: '8px' }}>ID</th>
                  <th style={{ padding: '8px' }}>Nombre</th>
                  <th style={{ padding: '8px' }}>Tipo</th>
                  <th style={{ padding: '8px' }}>Contacto</th>
                  <th style={{ padding: '8px' }}>Teléfono</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((c) => (
                  <tr key={c.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                    <td style={{ padding: '8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{c.id}</td>
                    <td style={{ padding: '8px', fontWeight: 600 }}>
                      {c.nombre}
                      {(direcciones[c.id]?.length > 0) && (
                        <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--texto-3)' }}>
                          (+{direcciones[c.id].length} dir.)
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '8px', color: 'var(--texto-2)' }}>{c.tipo}</td>
                    <td style={{ padding: '8px' }}>{c.contacto}</td>
                    <td style={{ padding: '8px', whiteSpace: 'nowrap' }}>{c.telefono}</td>
                    <td style={{ padding: '8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: 12, marginRight: 6 }} onClick={() => abrirEditar(c)}>
                        Editar
                      </button>
                      <button type="button" className="btn btn-peligro" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => eliminar(c)}>
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))}
                {filtrados.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ padding: 16, textAlign: 'center', color: 'var(--texto-2)' }}>
                      Sin resultados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
