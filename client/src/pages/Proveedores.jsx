import { useEffect, useMemo, useState } from 'react';
import { api, getToken } from '../api';

const VACIO = { nombre: '', tipo: 'Material', contacto: '', telefono: '', correo: '', direccion: '', notas: '' };

export default function Proveedores() {
  const [proveedores, setProveedores] = useState([]);
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const [editandoId, setEditandoId] = useState(null);
  const [form, setForm] = useState(VACIO);
  const [guardando, setGuardando] = useState(false);
  const [errForm, setErrForm] = useState('');

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const r = await api('getDatosProveedores', getToken());
      setProveedores(r.proveedores || []);
    } catch (e) {
      setError(e.message || 'No se pudieron cargar los proveedores.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return proveedores;
    return proveedores.filter((p) =>
      `${p.id} ${p.nombre} ${p.contacto} ${p.telefono} ${p.correo} ${p.tipo}`.toLowerCase().includes(q)
    );
  }, [proveedores, busqueda]);

  function abrirNuevo() {
    setEditandoId('nuevo');
    setForm(VACIO);
    setErrForm('');
  }

  function abrirEditar(p) {
    setEditandoId(p.id);
    setForm({
      nombre: p.nombre || '',
      tipo: p.tipo || 'Material',
      contacto: p.contacto || '',
      telefono: p.telefono || '',
      correo: p.correo || '',
      direccion: p.direccion || '',
      notas: p.notas || '',
    });
    setErrForm('');
  }

  async function guardar() {
    if (!form.nombre.trim()) {
      setErrForm('El nombre es obligatorio.');
      return;
    }
    setGuardando(true);
    setErrForm('');
    const payload = {
      ...form,
      nombre: form.nombre.trim().toUpperCase(),
      contacto: form.contacto.trim().toUpperCase(),
      direccion: form.direccion.trim().toUpperCase(),
      notas: form.notas.trim().toUpperCase(),
    };
    try {
      if (editandoId === 'nuevo') {
        await api('crearProveedor', getToken(), payload);
      } else {
        await api('actualizarProveedor', getToken(), editandoId, payload);
      }
      setEditandoId(null);
      await cargar();
    } catch (e) {
      setErrForm(e.message || 'Error al guardar.');
    } finally {
      setGuardando(false);
    }
  }

  async function eliminar(p) {
    if (!window.confirm(`¿Eliminar al proveedor ${p.nombre} (${p.id})?`)) return;
    setError('');
    try {
      await api('eliminarProveedor', getToken(), p.id);
      if (editandoId === p.id) setEditandoId(null);
      await cargar();
    } catch (e) {
      setError(e.message || 'No se pudo eliminar.');
    }
  }

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1200 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Proveedores</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{proveedores.length} registrados</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={cargar}>Actualizar</button>
          <button type="button" className="btn btn-primario" onClick={abrirNuevo}>+ Nuevo proveedor</button>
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
              {editandoId === 'nuevo' ? 'Nuevo proveedor' : `Editar proveedor (${editandoId})`}
            </h3>
            <button type="button" className="btn" onClick={() => setEditandoId(null)}>Cerrar</button>
          </div>

          {errForm && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--peligro-suave)', color: 'var(--peligro)', fontSize: 13 }}>
              {errForm}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Nombre *
              <input className="input" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Tipo
              <input className="input" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })} />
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
              Dirección
              <input className="input" value={form.direccion} onChange={(e) => setForm({ ...form, direccion: e.target.value })} />
            </label>
          </div>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Notas
            <textarea className="input" rows={2} value={form.notas} onChange={(e) => setForm({ ...form, notas: e.target.value })} />
          </label>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-primario" onClick={guardar} disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar proveedor'}
            </button>
            <button type="button" className="btn" onClick={() => setEditandoId(null)}>Cancelar</button>
          </div>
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
          <div style={{ color: 'var(--texto-2)' }}>Cargando proveedores…</div>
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
                {filtrados.map((p) => (
                  <tr key={p.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                    <td style={{ padding: '8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{p.id}</td>
                    <td style={{ padding: '8px', fontWeight: 600 }}>{p.nombre}</td>
                    <td style={{ padding: '8px', color: 'var(--texto-2)' }}>{p.tipo}</td>
                    <td style={{ padding: '8px' }}>{p.contacto}</td>
                    <td style={{ padding: '8px', whiteSpace: 'nowrap' }}>{p.telefono}</td>
                    <td style={{ padding: '8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: 12, marginRight: 6 }} onClick={() => abrirEditar(p)}>
                        Editar
                      </button>
                      <button type="button" className="btn btn-peligro" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => eliminar(p)}>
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
