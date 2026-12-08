import { useEffect, useMemo, useState } from 'react';
import { api, getToken } from '../api';

const VACIO = {
  nombre: '',
  rol: 'Técnico',
  nivel: 'Técnico',
  usuario: '',
  telefono: '',
  accesoAlmacen: 'No',
  contrasena: '',
};

const MODULOS = [
  { k: 'tablero', nombre: 'Tablero' },
  { k: 'calendario', nombre: 'Calendario' },
  { k: 'cotizacion', nombre: 'Cotizaciones' },
  { k: 'proyectos', nombre: 'Proyectos' },
  { k: 'almacen', nombre: 'Almacén' },
  { k: 'inventario', nombre: 'Inventario' },
  { k: 'reportes', nombre: 'Reportes' },
  { k: 'consultas', nombre: 'Consultas' },
  { k: 'cobranza', nombre: 'Cobranza' },
  { k: 'polizas', nombre: 'Pólizas' },
  { k: 'clientes', nombre: 'Clientes' },
  { k: 'proveedores', nombre: 'Proveedores' },
  { k: 'personal', nombre: 'Personal' },
  { k: 'avisos', nombre: 'Avisos' },
];

function parseAccesos(jsonStr) {
  try {
    const obj = JSON.parse(jsonStr || '{}');
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

export default function Personal() {
  const [lista, setLista] = useState([]);
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const [editandoId, setEditandoId] = useState(null);
  const [form, setForm] = useState(VACIO);
  const [guardando, setGuardando] = useState(false);
  const [errForm, setErrForm] = useState('');

  const [accesosDe, setAccesosDe] = useState(null);
  const [accForm, setAccForm] = useState({});
  const [guardandoAcc, setGuardandoAcc] = useState(false);

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const r = await api('getDatosPersonal', getToken());
      setLista(r.personal || []);
    } catch (e) {
      setError(e.message || 'No se pudo cargar el personal.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return lista;
    return lista.filter((p) =>
      `${p.id} ${p.nombre} ${p.rol} ${p.nivel} ${p.usuario} ${p.estatus}`.toLowerCase().includes(q)
    );
  }, [lista, busqueda]);

  function abrirNuevo() {
    setAccesosDe(null);
    setEditandoId('nuevo');
    setForm(VACIO);
    setErrForm('');
  }

  function abrirEditar(p) {
    setAccesosDe(null);
    setEditandoId(p.id);
    setForm({
      nombre: p.nombre || '',
      rol: p.rol || 'Técnico',
      nivel: p.nivel || 'Técnico',
      usuario: p.usuario || '',
      telefono: p.telefono || '',
      accesoAlmacen: p.accesoAlmacen || 'No',
      contrasena: '',
    });
    setErrForm('');
  }

  function abrirAccesos(p) {
    setEditandoId(null);
    setAccesosDe(p);
    const actual = parseAccesos(p.accesosJson);
    setAccForm({ ...actual, tablero: true });
  }

  async function guardar() {
    if (!form.nombre.trim()) {
      setErrForm('El nombre es obligatorio.');
      return;
    }
    if (editandoId === 'nuevo' && !form.contrasena) {
      setErrForm('La contraseña es obligatoria para dar de alta.');
      return;
    }
    setGuardando(true);
    setErrForm('');
    const payload = {
      ...form,
      nombre: form.nombre.trim().toUpperCase(),
      usuario: form.usuario.trim(),
    };
    try {
      if (editandoId === 'nuevo') {
        await api('crearPersonal', getToken(), payload);
      } else {
        await api('actualizarPersonal', getToken(), editandoId, payload);
      }
      setEditandoId(null);
      await cargar();
    } catch (e) {
      setErrForm(e.message || 'Error al guardar.');
    } finally {
      setGuardando(false);
    }
  }

  async function toggleEstatus(p) {
    const nuevo = p.estatus === 'Activo' ? 'Inactivo' : 'Activo';
    if (!window.confirm(`¿Cambiar a ${p.nombre} a ${nuevo}?`)) return;
    setError('');
    try {
      await api('cambiarEstatusPersonal', getToken(), p.id, nuevo);
      await cargar();
    } catch (e) {
      setError(e.message || 'No se pudo cambiar el estatus.');
    }
  }

  async function eliminar(p) {
    if (!window.confirm(`¿Eliminar a ${p.nombre} (${p.id})?`)) return;
    setError('');
    try {
      await api('eliminarPersonal', getToken(), p.id);
      if (editandoId === p.id) setEditandoId(null);
      await cargar();
    } catch (e) {
      setError(e.message || 'No se pudo eliminar.');
    }
  }

  async function guardarAccesos() {
    if (!accesosDe) return;
    setGuardandoAcc(true);
    setError('');
    try {
      await api('actualizarAccesos', getToken(), accesosDe.id, accForm);
      setAccesosDe(null);
      await cargar();
    } catch (e) {
      setError(e.message || 'No se pudieron guardar los accesos.');
    } finally {
      setGuardandoAcc(false);
    }
  }

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1200 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Personal y Accesos</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{lista.length} usuarios</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={cargar}>Actualizar</button>
          <button type="button" className="btn btn-primario" onClick={abrirNuevo}>+ Nuevo usuario</button>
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
              {editandoId === 'nuevo' ? 'Nuevo usuario' : `Editar usuario (${editandoId})`}
            </h3>
            <button type="button" className="btn" onClick={() => setEditandoId(null)}>Cerrar</button>
          </div>

          {errForm && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--peligro-suave)', color: 'var(--peligro)', fontSize: 13 }}>
              {errForm}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Nombre *
              <input className="input" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Usuario (login)
              <input className="input" value={form.usuario} onChange={(e) => setForm({ ...form, usuario: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Rol
              <input className="input" value={form.rol} onChange={(e) => setForm({ ...form, rol: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Nivel
              <select className="input" value={form.nivel} onChange={(e) => setForm({ ...form, nivel: e.target.value })}>
                <option value="Administrador total">Administrador total</option>
                <option value="Administrativo">Administrativo</option>
                <option value="Ventas">Ventas</option>
                <option value="Almacén">Almacén</option>
                <option value="Técnico">Técnico</option>
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Teléfono
              <input className="input" value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Acceso almacén
              <select className="input" value={form.accesoAlmacen} onChange={(e) => setForm({ ...form, accesoAlmacen: e.target.value })}>
                <option value="No">No</option>
                <option value="Sí">Sí</option>
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Contraseña {editandoId === 'nuevo' ? '*' : '(dejar vacía para no cambiar)'}
              <input
                className="input"
                type="password"
                value={form.contrasena}
                onChange={(e) => setForm({ ...form, contrasena: e.target.value })}
              />
            </label>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-primario" onClick={guardar} disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
            <button type="button" className="btn" onClick={() => setEditandoId(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {accesosDe && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Accesos por módulo — {accesosDe.nombre}</h3>
            <button type="button" className="btn" onClick={() => setAccesosDe(null)}>Cerrar</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10 }}>
            {MODULOS.map((m) => (
              <label key={m.k} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={!!accForm[m.k]}
                  disabled={m.k === 'tablero'}
                  onChange={(e) => setAccForm({ ...accForm, [m.k]: e.target.checked })}
                />
                {m.nombre}
              </label>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-primario" onClick={guardarAccesos} disabled={guardandoAcc}>
              {guardandoAcc ? 'Guardando…' : 'Guardar accesos'}
            </button>
            <button type="button" className="btn" onClick={() => setAccesosDe(null)}>Cancelar</button>
          </div>
        </div>
      )}

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <input
          className="input"
          placeholder="Buscar por nombre, usuario, rol o nivel…"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />

        {cargando ? (
          <div style={{ color: 'var(--texto-2)' }}>Cargando personal…</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                  <th style={{ padding: 8 }}>ID</th>
                  <th style={{ padding: 8 }}>Nombre</th>
                  <th style={{ padding: 8 }}>Usuario</th>
                  <th style={{ padding: 8 }}>Nivel / Rol</th>
                  <th style={{ padding: 8 }}>Estatus</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((p) => (
                  <tr key={p.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                    <td style={{ padding: 8, fontWeight: 600, whiteSpace: 'nowrap' }}>{p.id}</td>
                    <td style={{ padding: 8, fontWeight: 600 }}>{p.nombre}</td>
                    <td style={{ padding: 8 }}>{p.usuario}</td>
                    <td style={{ padding: 8, color: 'var(--texto-2)' }}>{p.nivel} · {p.rol}</td>
                    <td style={{ padding: 8, fontWeight: 600, color: p.estatus === 'Activo' ? 'var(--naranja)' : 'var(--texto-3)' }}>
                      {p.estatus}
                    </td>
                    <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12, marginRight: 5 }} onClick={() => abrirAccesos(p)}>
                        Accesos
                      </button>
                      <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12, marginRight: 5 }} onClick={() => abrirEditar(p)}>
                        Editar
                      </button>
                      <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12, marginRight: 5 }} onClick={() => toggleEstatus(p)}>
                        {p.estatus === 'Activo' ? 'Desactivar' : 'Activar'}
                      </button>
                      <button type="button" className="btn btn-peligro" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => eliminar(p)}>
                        Eliminar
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