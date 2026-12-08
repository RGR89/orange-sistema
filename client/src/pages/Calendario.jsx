import { useEffect, useState } from 'react';
import { api, getToken } from '../api';

const VACIO = {
  titulo: '',
  tipo: 'Servicio',
  idCliente: '',
  idTecnico: '',
  fechaInicio: '',
  fechaFin: '',
  todoDia: false,
  descripcion: '',
  estatus: 'Agendado',
};

function hoyStr() {
  return new Date().toISOString().slice(0, 10);
}

export default function Calendario() {
  const [eventos, setEventos] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [tecnicos, setTecnicos] = useState([]);
  const [rango, setRango] = useState({ inicio: '2020-01-01', fin: '2030-12-31' });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const [editId, setEditId] = useState(null); // null | 'nuevo' | id numerico
  const [form, setForm] = useState(VACIO);
  const [guardando, setGuardando] = useState(false);

  async function cargarCatalogos() {
    try {
      const [cRes, pRes] = await Promise.all([
        api('getDatosClientes', getToken()).catch(() => ({ clientes: [] })),
        api('getDatosPersonal', getToken()).catch(() => ({ personal: [] })),
      ]);
      setClientes(cRes.clientes || []);
      setTecnicos(pRes.personal || []);
    } catch {}
  }

  async function cargarEventos() {
    setCargando(true);
    setError('');
    try {
      const r = await api('eventosCalendario', getToken(), rango.inicio, rango.fin);
      setEventos(Array.isArray(r) ? r : []);
    } catch (e) {
      setError(e.message || 'No se pudo cargar el calendario.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargarCatalogos(); }, []);
  useEffect(() => { cargarEventos(); }, [rango.inicio, rango.fin]);

  function abrirNuevo() {
    setEditId('nuevo');
    setForm({ ...VACIO, fechaInicio: hoyStr(), fechaFin: hoyStr() });
  }

  function abrirEditar(ev) {
    setEditId(ev.id);
    setForm({
      titulo: ev.titulo || '',
      tipo: ev.tipo || 'Servicio',
      idCliente: ev.idCliente || '',
      idTecnico: ev.idTecnico || '',
      fechaInicio: ev.fechaInicio || '',
      fechaFin: ev.fechaFin || ev.fechaInicio || '',
      todoDia: !!ev.todoDia,
      descripcion: ev.descripcion || '',
      estatus: ev.estatus || 'Agendado',
    });
  }

  async function guardar(e) {
    e.preventDefault();
    if (!form.titulo.trim() || !form.fechaInicio) {
      setError('El evento necesita título y fecha de inicio.');
      return;
    }
    setGuardando(true);
    setError('');
    try {
      if (editId === 'nuevo') {
        await api('crearEvento', getToken(), { ...form, titulo: form.titulo.trim().toUpperCase() });
      } else {
        await api('actualizarEvento', getToken(), editId, { ...form, titulo: form.titulo.trim().toUpperCase() });
      }
      setEditId(null);
      await cargarEventos();
    } catch (err) {
      setError(err.message || 'No se pudo guardar el evento.');
    } finally {
      setGuardando(false);
    }
  }

  async function eliminar(ev) {
    if (!window.confirm(`¿Eliminar el evento «${ev.titulo}»?`)) return;
    setError('');
    try {
      await api('eliminarEvento', getToken(), ev.id);
      if (editId === ev.id) setEditId(null);
      await cargarEventos();
    } catch (err) {
      setError(err.message || 'No se pudo eliminar.');
    }
  }

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1200 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Calendario</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>{eventos.length} eventos en el rango</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={cargarEventos}>Actualizar</button>
          <button type="button" className="btn btn-primario" onClick={abrirNuevo}>+ Nuevo evento</button>
        </div>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}

      <div className="card" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', padding: 14 }}>
        <label style={{ fontSize: 12.5, fontWeight: 600 }}>
          Desde
          <input className="input" type="date" value={rango.inicio} onChange={(e) => setRango({ ...rango, inicio: e.target.value })} />
        </label>
        <label style={{ fontSize: 12.5, fontWeight: 600 }}>
          Hasta
          <input className="input" type="date" value={rango.fin} onChange={(e) => setRango({ ...rango, fin: e.target.value })} />
        </label>
      </div>

      {editId && (
        <form onSubmit={guardar} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>{editId === 'nuevo' ? 'Nuevo evento' : `Editar evento #${editId}`}</h3>
            <button type="button" className="btn" onClick={() => setEditId(null)}>Cerrar</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Título *
              <input className="input" value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Tipo
              <input className="input" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Cliente
              <select className="input" value={form.idCliente} onChange={(e) => setForm({ ...form, idCliente: e.target.value })}>
                <option value="">— Sin cliente —</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Técnico(s)
              <select className="input" value={form.idTecnico} onChange={(e) => setForm({ ...form, idTecnico: e.target.value })}>
                <option value="">— Sin asignar —</option>
                {tecnicos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Fecha inicio *
              <input className="input" type="datetime-local" value={form.fechaInicio} onChange={(e) => setForm({ ...form, fechaInicio: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Fecha fin
              <input className="input" type="datetime-local" value={form.fechaFin} onChange={(e) => setForm({ ...form, fechaFin: e.target.value })} />
            </label>
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Estatus
              <select className="input" value={form.estatus} onChange={(e) => setForm({ ...form, estatus: e.target.value })}>
                <option value="Agendado">Agendado</option>
                <option value="En proceso">En proceso</option>
                <option value="Realizado">Realizado</option>
                <option value="Cancelado">Cancelado</option>
              </select>
            </label>
          </div>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Descripción
            <textarea className="input" rows={2} value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} />
          </label>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar evento'}
            </button>
            <button type="button" className="btn" onClick={() => setEditId(null)}>Cancelar</button>
          </div>
        </form>
      )}

      <div className="card">
        {cargando ? (
          <div style={{ color: 'var(--texto-2)' }}>Cargando eventos…</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                  <th style={{ padding: 8 }}>Inicio</th>
                  <th style={{ padding: 8 }}>Evento</th>
                  <th style={{ padding: 8 }}>Cliente</th>
                  <th style={{ padding: 8 }}>Técnico</th>
                  <th style={{ padding: 8 }}>Estatus</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {eventos.map((ev) => (
                  <tr key={ev.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                    <td style={{ padding: 8, whiteSpace: 'nowrap', color: 'var(--texto-2)' }}>{ev.fechaInicio}</td>
                    <td style={{ padding: 8 }}>
                      <div style={{ fontWeight: 600 }}>{ev.titulo}</div>
                      {ev.descripcion && <div style={{ fontSize: 11.5, color: 'var(--texto-3)' }}>{ev.descripcion}</div>}
                    </td>
                    <td style={{ padding: 8 }}>{ev.cliente}</td>
                    <td style={{ padding: 8 }}>{ev.tecnicoNombre}</td>
                    <td style={{ padding: 8, fontWeight: 600 }}>{ev.estatus}</td>
                    <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12, marginRight: 5 }} onClick={() => abrirEditar(ev)}>
                        Editar
                      </button>
                      <button type="button" className="btn btn-peligro" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => eliminar(ev)}>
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