import { useEffect, useState } from 'react';
import { api, getToken } from '../api';

const MAT_VACIO = { idMaterial: '', cantidad: '', unidad: 'PIEZA' };

function archivoABase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const parts = res.split(',');
      resolve({ mime: file.type || 'image/jpeg', base64: parts[1] || '' });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function Reportes() {
  const [init, setInit] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const [form, setForm] = useState({
    idTecnico: '',
    idCliente: '',
    idProyecto: '',
    direccion: '',
    tipoTrabajo: 'Instalación',
    fechaInstalacion: new Date().toISOString().slice(0, 10),
    horaInicio: '',
    horaFin: '',
    descripcion: '',
    materiales: [{ ...MAT_VACIO }],
    fotos: [],
  });

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const r = await api('getDatosIniciales', getToken());
      setInit(r);
      const u = r.yo || {};
      const ult = r.ultima || {};
      setForm((prev) => ({
        ...prev,
        idTecnico: prev.idTecnico || (u.esTecnico ? u.id : r.tecnicos?.[0]?.id || ''),
        idCliente: prev.idCliente || ult.id_cliente || '',
        idProyecto: prev.idProyecto || ult.id_proyecto || '',
        direccion: prev.direccion || ult.direccion || '',
        tipoTrabajo: prev.tipoTrabajo || ult.tipo_trabajo || 'Instalación',
      }));
    } catch (e) {
      setError(e.message || 'No se pudieron cargar los datos de reportes.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { cargar(); }, []);

  async function onClienteChange(idCliente) {
    const cli = (init?.clientes || []).find((c) => c.id === idCliente);
    const proys = (init?.proyectos || []).filter((p) => p.id_cliente === idCliente);
    setForm((prev) => ({
      ...prev,
      idCliente,
      direccion: cli?.direccion || prev.direccion,
      idProyecto: proys.length === 1 ? proys[0].id : '',
    }));
  }

  async function onProyectoChange(idProyecto) {
    setForm((prev) => ({ ...prev, idProyecto }));
    if (!idProyecto) return;
    try {
      const dp = await api('datosDeProyecto', getToken(), idProyecto);
      if (dp) {
        setForm((prev) => ({
          ...prev,
          idCliente: dp.id_cliente || prev.idCliente,
          direccion: dp.direccion || prev.direccion,
        }));
      }
    } catch {}
  }

  function setMaterial(idx, campo, valor) {
    setForm((prev) => ({
      ...prev,
      materiales: prev.materiales.map((m, i) => {
        if (i !== idx) return m;
        const next = { ...m, [campo]: valor };
        if (campo === 'idMaterial') {
          const mat = (init?.materiales || []).find((x) => x.id === valor);
          if (mat) next.unidad = mat.unidad || 'PIEZA';
        }
        return next;
      }),
    }));
  }

  async function onFotosChange(e) {
    const files = Array.from(e.target.files || []).slice(0, 12);
    const convertidas = [];
    for (const f of files) {
      if (f.size > 4 * 1024 * 1024) continue;
      convertidas.push(await archivoABase64(f));
    }
    setForm((prev) => ({ ...prev, fotos: convertidas }));
  }

  async function enviar(e) {
    e.preventDefault();
    if (!form.idCliente) {
      setError('Selecciona un cliente.');
      return;
    }
    setEnviando(true);
    setError('');
    setResultado(null);
    try {
      const matsLimpias = (form.materiales || [])
        .filter((m) => m.idMaterial && Number(m.cantidad) > 0)
        .map((m) => ({ ...m, cantidad: Number(m.cantidad) }));

      const r = await api('crearReporte', getToken(), {
        ...form,
        descripcion: form.descripcion.trim().toUpperCase(),
        direccion: form.direccion.trim().toUpperCase(),
        materiales: matsLimpias,
      });
      setResultado(r);
      setForm((prev) => ({
        ...prev,
        descripcion: '',
        materiales: [{ ...MAT_VACIO }],
        fotos: [],
      }));
      await cargar();
    } catch (err) {
      setError(err.message || 'No se pudo guardar el reporte.');
    } finally {
      setEnviando(false);
    }
  }

  if (cargando) return <div style={{ padding: 24, color: 'var(--texto-2)' }}>Cargando reportes…</div>;

  const proyectosFiltrados = form.idCliente
    ? (init?.proyectos || []).filter((p) => !p.id_cliente || p.id_cliente === form.idCliente)
    : (init?.proyectos || []);

  const dirsCliente = form.idCliente ? (init?.direcciones?.[form.idCliente] || []) : [];

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1100 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Reporte de servicio</h2>
          <div style={{ fontSize: 13, color: 'var(--texto-2)' }}>Próximo folio: <strong>{init?.folio || 'REP-…'}</strong></div>
        </div>
        <button type="button" className="btn" onClick={cargar}>Actualizar</button>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}

      {resultado && (
        <div className="card" style={{ borderColor: 'var(--naranja)', padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <strong>Reporte {resultado.folio} guardado ({resultado.fotos} foto(s))</strong>
            {resultado.urlPdf && (
              <a href={resultado.urlPdf} target="_blank" rel="noreferrer" className="btn btn-primario">
                Abrir PDF ↗
              </a>
            )}
          </div>
          {resultado.adicionales?.length > 0 && (
            <div style={{ fontSize: 12.5, color: 'var(--texto-2)' }}>
              Marcados como adicionales: {resultado.adicionales.map((a) => `${a.material} (${a.cantidad})`).join(', ')}
            </div>
          )}
          {resultado.negativos?.length > 0 && (
            <div style={{ fontSize: 12.5, color: 'var(--peligro)' }}>
              Stock negativo: {resultado.negativos.map((n) => `${n.material} (${n.existencia})`).join(', ')}
            </div>
          )}
        </div>
      )}

      <form onSubmit={enviar} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
          {!init?.yo?.esTecnico && (
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Técnico
              <select className="input" value={form.idTecnico} onChange={(e) => setForm({ ...form, idTecnico: e.target.value })}>
                <option value="">— Seleccionar —</option>
                {(init?.tecnicos || []).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
            </label>
          )}

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Cliente *
            <select className="input" value={form.idCliente} onChange={(e) => onClienteChange(e.target.value)}>
              <option value="">— Seleccionar —</option>
              {(init?.clientes || []).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Proyecto abierto
            <select className="input" value={form.idProyecto} onChange={(e) => onProyectoChange(e.target.value)}>
              <option value="">— Sin proyecto —</option>
              {proyectosFiltrados.map((p) => <option key={p.id} value={p.id}>{p.id} · {p.nombre}</option>)}
            </select>
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Tipo de trabajo
            <input className="input" value={form.tipoTrabajo} onChange={(e) => setForm({ ...form, tipoTrabajo: e.target.value })} />
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Fecha instalación
            <input className="input" type="date" value={form.fechaInstalacion} onChange={(e) => setForm({ ...form, fechaInstalacion: e.target.value })} />
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Hora entrada
            <input className="input" type="time" value={form.horaInicio} onChange={(e) => setForm({ ...form, horaInicio: e.target.value })} />
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 600 }}>
            Hora salida
            <input className="input" type="time" value={form.horaFin} onChange={(e) => setForm({ ...form, horaFin: e.target.value })} />
          </label>
        </div>

        <label style={{ fontSize: 12.5, fontWeight: 600 }}>
          Dirección
          <input
            className="input"
            list="dirs-cliente-list"
            value={form.direccion}
            onChange={(e) => setForm({ ...form, direccion: e.target.value })}
          />
          {dirsCliente.length > 0 && (
            <datalist id="dirs-cliente-list">
              {dirsCliente.map((d) => <option key={d.id} value={d.direccion} label={d.etiqueta} />)}
            </datalist>
          )}
        </label>

        <label style={{ fontSize: 12.5, fontWeight: 600 }}>
          Descripción del trabajo *
          <textarea
            className="input"
            rows={3}
            value={form.descripcion}
            onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
          />
        </label>

        {/* Materiales instalados */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ fontSize: 13 }}>Materiales utilizados</strong>
          {form.materiales.map((m, idx) => (
            <div key={idx} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                className="input"
                style={{ flex: '3 1 250px' }}
                value={m.idMaterial}
                onChange={(e) => setMaterial(idx, 'idMaterial', e.target.value)}
              >
                <option value="">— Material —</option>
                {(init?.materiales || []).map((x) => (
                  <option key={x.id} value={x.id}>{x.nombre} ({x.unidad})</option>
                ))}
              </select>
              <input
                className="input"
                type="number"
                step="any"
                min="0"
                style={{ width: 110 }}
                placeholder="Cant."
                value={m.cantidad}
                onChange={(e) => setMaterial(idx, 'cantidad', e.target.value)}
              />
              <input
                className="input"
                style={{ width: 120 }}
                placeholder="Unidad"
                value={m.unidad}
                onChange={(e) => setMaterial(idx, 'unidad', e.target.value)}
              />
              <button
                type="button"
                className="btn btn-peligro"
                style={{ padding: '7px 10px' }}
                onClick={() => setForm((prev) => ({
                  ...prev,
                  materiales: prev.materiales.length > 1 ? prev.materiales.filter((_, i) => i !== idx) : prev.materiales,
                }))}
              >
                ✕
              </button>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="btn"
              onClick={() => setForm((prev) => ({ ...prev, materiales: [...prev.materiales, { ...MAT_VACIO }] }))}
            >
              + Agregar material
            </button>
          </div>
        </div>

        <label style={{ fontSize: 12.5, fontWeight: 600 }}>
          Fotos ({form.fotos.length} seleccionadas, máx. 12 · 4 MB c/u)
          <input className="input" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={onFotosChange} />
        </label>

        <div>
          <button type="submit" className="btn btn-primario" disabled={enviando}>
            {enviando ? 'Guardando reporte…' : 'Guardar reporte y generar PDF'}
          </button>
        </div>
      </form>
    </div>
  );
}