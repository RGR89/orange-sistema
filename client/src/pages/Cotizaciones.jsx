import { useEffect, useMemo, useState } from 'react';
import { api, getToken } from '../api';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fmtMoney = (n, moneda = 'MXN') =>
  new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: moneda === 'USD' ? 'USD' : 'MXN',
    maximumFractionDigits: 2,
  }).format(Number(n) || 0);

function pctDe(p) {
  const precio = Number(p.precio) || 0;
  const costo = Number(p.costo) || 0;
  return precio > 0 ? Math.round(((precio - costo) / precio) * 1000) / 10 : '';
}

function esServ(p) {
  if (p.manual) return p.tipoNuevo !== 'material';
  return !p.idMaterial || !!p.esServicio;
}

const CAMPOS_COND = [
  ['vigencia', 'Vigencia'],
  ['tiempoEntrega', 'Tiempo de entrega'],
  ['condicionPago', 'Condiciones de pago'],
  ['garantia', 'Garantía'],
  ['elaboro', 'Elaboró'],
  ['notasProyecto', 'Notas del proyecto'],
];

export default function Cotizaciones() {
  const [catalogos, setCatalogos] = useState({
    folio: 'COT-…',
    productos: [],
    unidades: [],
    clientes: [],
    bloques: [],
    condiciones: {},
    estatus: ['Borrador', 'Enviada', 'Autorizada', 'Rechazada'],
  });
  const [lista, setLista] = useState([]);
  const [modalLista, setModalLista] = useState(false);
  const [filtroLista, setFiltroLista] = useState('');
  const [estatusLista, setEstatusLista] = useState('');

  // Estado de la cotización activa
  const [cotId, setCotId] = useState(null);
  const [folio, setFolio] = useState('COT-…');
  const [estatus, setEstatus] = useState(null);
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10));
  const [desc, setDesc] = useState('');
  const [cliSel, setCliSel] = useState(null);
  const [cliTexto, setCliTexto] = useState('');
  const [cliOpen, setCliOpen] = useState(false);
  const [atencion, setAtencion] = useState('');
  const [ciudad, setCiudad] = useState('');
  const [notas, setNotas] = useState('');
  const [cond, setCond] = useState({});
  const [bloques, setBloques] = useState([]);
  const [nombreBloque, setNombreBloque] = useState('');
  const [editandoBloque, setEditandoBloque] = useState(null);
  const [nombreEditBlk, setNombreEditBlk] = useState('');
  const [busqProd, setBusqProd] = useState({});

  const [sinGuardar, setSinGuardar] = useState(false);
  const [ocupado, setOcupado] = useState('');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  const esUSD = /usd/i.test(String(cond?.codigoMoneda || ''));
  const moneda = esUSD ? 'USD' : 'MXN';
  const tc = Number(cond?.tipoCambio) || 0;

  async function cargarInicial() {
    setOcupado('Cargando…');
    setError('');
    try {
      const datos = await api('getDatosCotizacion', getToken());
      setCatalogos(datos || {});
      setFolio(datos?.folio || 'COT-…');
      setCond({ ...(datos?.condiciones || {}) });
    } catch (e) {
      setError(e.message || 'No se pudieron cargar los datos de cotización.');
    } finally {
      setOcupado('');
    }
  }

  useEffect(() => {
    cargarInicial();
  }, []);

  async function abrirGuardadas() {
    setModalLista(true);
    try {
      const r = await api('listarCotizaciones', getToken(), estatusLista ? { estatus: estatusLista } : {});
      setLista(Array.isArray(r) ? r : []);
    } catch (e) {
      setError(e.message || 'No se pudo cargar la lista de cotizaciones.');
    }
  }

  useEffect(() => {
    if (modalLista) abrirGuardadas();
  }, [estatusLista]);

  function nuevaCot() {
    if (sinGuardar && !window.confirm('Hay cambios sin guardar. ¿Crear una cotización nueva?')) return;
    setCotId(null);
    setFolio(catalogos.folio || 'COT-…');
    setEstatus(null);
    setFecha(new Date().toISOString().slice(0, 10));
    setDesc('');
    setCliSel(null);
    setCliTexto('');
    setAtencion('');
    setCiudad('');
    setNotas('');
    setCond({ ...(catalogos.condiciones || {}) });
    setBloques([]);
    setSinGuardar(false);
    setAviso('');
    setError('');
  }

  async function abrirCot(id) {
    setOcupado(`Abriendo ${id}…`);
    setError('');
    setAviso('');
    try {
      const c = await api('getCotizacion', getToken(), id);
      let condParsed = { ...(catalogos.condiciones || {}) };
      if (c.condiciones) {
        try { condParsed = { ...condParsed, ...JSON.parse(c.condiciones) }; } catch {}
      }
      if (c.moneda === 'USD') condParsed.codigoMoneda = 'USD';
      if (c.tipo_cambio) condParsed.tipoCambio = c.tipo_cambio;

      setCotId(c.id);
      setFolio(c.id);
      setEstatus(c.estatus || 'Borrador');
      setFecha(c.fecha || new Date().toISOString().slice(0, 10));
      setDesc(c.descripcion || '');
      const cli = (catalogos.clientes || []).find((x) => x.id === c.id_cliente) || null;
      setCliSel(cli);
      setCliTexto(c.cliente || cli?.nombre || '');
      setAtencion(c.atencion || '');
      setCiudad(c.ciudad || '');
      setNotas(c.notas || '');
      setCond(condParsed);
      setBloques(
        (c.bloques || []).map((b) => ({
          nombre: b.nombre || 'GENERAL',
          partidas: (b.partidas || []).map((p) => ({
            ...p,
            manual: !p.idMaterial,
            tipoNuevo: p.tipo === 'material' ? 'material' : 'servicio',
            cantidad: Number(p.cantidad) || 0,
            precio: Number(p.precio) || 0,
            costo: Number(p.costo) || 0,
          })),
        }))
      );
      setSinGuardar(false);
      setModalLista(false);
    } catch (e) {
      setError(e.message || 'No se pudo abrir la cotización.');
    } finally {
      setOcupado('');
    }
  }

  // Buscador predictivo de clientes
  const clientesFiltrados = useMemo(() => {
    const q = cliTexto.trim().toLowerCase();
    if (!q) return [];
    return (catalogos.clientes || [])
      .filter((c) => `${c.nombre} ${c.atencion || ''}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [cliTexto, catalogos.clientes]);

  // Bloques
  function addBloque() {
    const n = (nombreBloque || '').trim().replace(/\s+/g, ' ').toUpperCase();
    if (!n) return;
    if (bloques.some((b) => b.nombre.toUpperCase() === n)) {
      window.alert(`Ya hay un bloque llamado ${n}.`);
      return;
    }
    setBloques((prev) => [...prev, { nombre: n, partidas: [] }]);
    setNombreBloque('');
    setSinGuardar(true);
  }

  function movBloque(bi, dir) {
    const k = bi + dir;
    if (k < 0 || k >= bloques.length) return;
    setBloques((prev) => {
      const next = [...prev];
      [next[bi], next[k]] = [next[k], next[bi]];
      return next;
    });
    setSinGuardar(true);
  }

  function delBloque(bi) {
    setBloques((prev) => prev.filter((_, i) => i !== bi));
    setSinGuardar(true);
  }

  function guardarNombreBloque(bi) {
    const n = (nombreEditBlk || '').trim().replace(/\s+/g, ' ').toUpperCase();
    if (n && !bloques.some((b, i) => i !== bi && b.nombre.toUpperCase() === n)) {
      setBloques((prev) => prev.map((b, i) => (i === bi ? { ...b, nombre: n } : b)));
      setSinGuardar(true);
    }
    setEditandoBloque(null);
  }

  // Partidas
  function addProducto(bi, prod) {
    const nueva = {
      tipo: prod.esServicio ? 'servicio' : 'material',
      idMaterial: prod.id,
      esServicio: !!prod.esServicio,
      manual: false,
      marca: prod.marca || '',
      modelo: prod.modelo || '',
      descripcion: prod.descripcion || '',
      unidad: prod.unidad || 'PIEZA',
      cantidad: 1,
      precio: Number(prod.precioVenta) || 0,
      costo: Number(prod.costo) || 0,
      claveSat: prod.claveSat || '',
    };
    setBloques((prev) => prev.map((b, i) => (i === bi ? { ...b, partidas: [...b.partidas, nueva] } : b)));
    setBusqProd((prev) => ({ ...prev, [bi]: '' }));
    setSinGuardar(true);
  }

  function addManual(bi, tipoNuevo = 'servicio') {
    const nueva = {
      tipo: tipoNuevo,
      tipoNuevo,
      idMaterial: '',
      esServicio: tipoNuevo !== 'material',
      manual: true,
      marca: '',
      modelo: '',
      descripcion: '',
      unidad: tipoNuevo === 'servicio' ? 'SERVICIO' : 'PIEZA',
      cantidad: 1,
      precio: 0,
      costo: 0,
      claveSat: '',
    };
    setBloques((prev) => prev.map((b, i) => (i === bi ? { ...b, partidas: [...b.partidas, nueva] } : b)));
    setBusqProd((prev) => ({ ...prev, [bi]: '' }));
    setSinGuardar(true);
  }

  function updPartida(bi, pi, campo, val) {
    setBloques((prev) =>
      prev.map((b, i) => {
        if (i !== bi) return b;
        return {
          ...b,
          partidas: b.partidas.map((p, j) => {
            if (j !== pi) return p;
            if (campo === 'pct') {
              const m = Number(val) || 0;
              if (m < 100) {
                return { ...p, precio: round2((Number(p.costo) || 0) / (1 - m / 100)) };
              }
              return p;
            }
            if (campo === 'cantidad' || campo === 'precio' || campo === 'costo') {
              return { ...p, [campo]: Math.max(0, Number(val) || 0) };
            }
            if (campo === 'tipoNuevo') {
              return { ...p, tipoNuevo: val, tipo: val, esServicio: val !== 'material' };
            }
            return { ...p, [campo]: val };
          }),
        };
      })
    );
    setSinGuardar(true);
  }

  function movPartida(bi, pi, dir) {
    setBloques((prev) =>
      prev.map((b, i) => {
        if (i !== bi) return b;
        const k = pi + dir;
        if (k < 0 || k >= b.partidas.length) return b;
        const arr = [...b.partidas];
        [arr[pi], arr[k]] = [arr[k], arr[pi]];
        return { ...b, partidas: arr };
      })
    );
    setSinGuardar(true);
  }

  function delPartida(bi, pi) {
    setBloques((prev) =>
      prev.map((b, i) => (i === bi ? { ...b, partidas: b.partidas.filter((_, j) => j !== pi) } : b))
    );
    setSinGuardar(true);
  }

  // Totales y utilidad por tipo
  const resumen = useMemo(() => {
    let sub = 0, cost = 0;
    const mat = { v: 0, c: 0 };
    const srv = { v: 0, c: 0 };
    bloques.forEach((b) =>
      b.partidas.forEach((p) => {
        const v = (Number(p.cantidad) || 0) * (Number(p.precio) || 0);
        const c = (Number(p.cantidad) || 0) * (Number(p.costo) || 0);
        sub += v;
        cost += c;
        const tgt = esServ(p) ? srv : mat;
        tgt.v += v;
        tgt.c += c;
      })
    );
    const iva = round2(sub * 0.16);
    return {
      sub: round2(sub),
      iva,
      tot: round2(sub + iva),
      cost: round2(cost),
      util: round2(sub - cost),
      mat: { ...mat, u: round2(mat.v - mat.c) },
      srv: { ...srv, u: round2(srv.v - srv.c) },
    };
  }, [bloques]);

  // Guardar
  async function guardar(generar = false) {
    const nombreCli = cliSel ? cliSel.nombre : cliTexto.trim();
    if (!nombreCli) { window.alert('Selecciona o escribe un cliente.'); return; }
    if (!desc.trim()) { window.alert('Escribe la descripción del servicio.'); return; }
    if (esUSD && !(tc > 0)) { window.alert('Captura el tipo de cambio estimado de la cotización en dólares.'); return; }
    if (!bloques.some((b) => b.partidas.length > 0)) { window.alert('Agrega al menos un bloque con partidas.'); return; }

    const sinCat = bloques.reduce(
      (acc, b) => acc + b.partidas.filter((p) => p.manual && p.tipoNuevo === 'material').length,
      0
    );
    if (
      sinCat > 0 &&
      !window.confirm(
        `Hay ${sinCat} material(es) que no están en el catálogo. Se guardarán, pero se tratarán como mano de obra. ¿Guardar así?`
      )
    ) {
      return;
    }

    setOcupado('Guardando…');
    setError('');
    setAviso('');
    try {
      const datos = {
        id: cotId || undefined,
        fecha,
        idCliente: cliSel ? cliSel.id : '',
        cliente: nombreCli,
        clienteNuevo: !cliSel,
        atencion,
        ciudad,
        correo: '',
        descripcion: desc.trim(),
        notas,
        generar: !!generar,
        condiciones: Object.keys(cond).length ? cond : undefined,
        bloques: bloques.map((b) => ({
          nombre: b.nombre,
          partidas: b.partidas.map((p) => ({
            tipo: p.tipo || (esServ(p) ? 'servicio' : 'material'),
            idMaterial: p.idMaterial || '',
            marca: p.marca || '',
            modelo: p.modelo || '',
            descripcion: p.descripcion || '',
            unidad: p.unidad || 'PIEZA',
            cantidad: Number(p.cantidad) || 0,
            precio: Number(p.precio) || 0,
            costo: Number(p.costo) || 0,
            claveSat: p.claveSat || '',
          })),
        })),
      };
      const r = await api('crearCotizacion', getToken(), datos);
      setCotId(r.id || r.folio);
      setFolio(r.id || r.folio);
      setEstatus(r.estatus || 'Borrador');
      setSinGuardar(false);
      setAviso(`${r.id || r.folio} guardada.`);
    } catch (e) {
      setError(e.message || 'Error al guardar la cotización.');
    } finally {
      setOcupado('');
    }
  }

  async function cambiarEstatus(nuevoEst) {
    if (!cotId) return;
    if (!window.confirm(`¿Marcar ${cotId} como ${nuevoEst}?${nuevoEst === 'Autorizada' ? ' Se creará su proyecto.' : ''}`)) return;
    setOcupado('Actualizando estatus…');
    setError('');
    try {
      const r = await api('cambiarEstatusCotizacion', getToken(), cotId, nuevoEst);
      setEstatus(r.estatus);
      setAviso(`Estatus actualizado a ${r.estatus}${r.idProyecto ? ` (Proyecto ${r.idProyecto})` : ''}.`);
    } catch (e) {
      setError(e.message || 'No se pudo cambiar el estatus.');
    } finally {
      setOcupado('');
    }
  }

  async function duplicar(idOrigen) {
    setOcupado('Duplicando…');
    setError('');
    try {
      const r = await api('duplicarCotizacion', getToken(), idOrigen);
      if (r?.id) await abrirCot(r.id);
      setAviso(`Cotización duplicada como ${r.id}.`);
    } catch (e) {
      setError(e.message || 'No se pudo duplicar.');
    } finally {
      setOcupado('');
    }
  }

  async function descargar(tipo) {
    if (!cotId) { window.alert('Guarda la cotización antes de generar el archivo.'); return; }
    setOcupado(`Generando ${tipo.toUpperCase()}…`);
    setError('');
    try {
      const r =
        tipo === 'catalogo'
          ? await api('exportarCatalogo', getToken(), cotId)
          : await api('exportarCotizacion', getToken(), cotId, tipo);
      if (r?.url) window.open(`${r.url}?v=${Date.now()}`, '_blank', 'noreferrer');
    } catch (e) {
      setError(e.message || `No se pudo generar ${tipo}.`);
    } finally {
      setOcupado('');
    }
  }

  async function guardarCondPred() {
    try {
      const r = await api('setConfiguracion', getToken(), cond);
      setCatalogos((prev) => ({ ...prev, condiciones: r || cond }));
      setAviso('Condiciones guardadas como predeterminadas.');
    } catch (e) {
      setError(e.message || 'No se pudieron guardar las condiciones predeterminadas.');
    }
  }

  const listaFiltrada = useMemo(() => {
    const q = filtroLista.trim().toLowerCase();
    if (!q) return lista;
    return lista.filter((c) => `${c.id} ${c.cliente} ${c.descripcion} ${c.estatus}`.toLowerCase().includes(q));
  }, [lista, filtroLista]);

  const subtitulo = `${folio} ${(cliSel?.nombre || cliTexto || '').trim()} ${desc.trim()}`.trim().toUpperCase();

  return (
    <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1440 }}>
      {/* Cabecera */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, borderBottom: '1px solid var(--linea)', paddingBottom: 12 }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Cotización</h2>
          <div style={{ fontSize: 12, color: 'var(--texto-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {subtitulo || 'Selecciona cliente y descripción'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={abrirGuardadas}>Guardadas</button>
          <button type="button" className="btn" onClick={nuevaCot}>+ Nueva</button>
          <button type="button" className="btn" disabled={!cotId || !!ocupado} onClick={() => descargar('xlsx')}>Excel</button>
          <button type="button" className="btn" disabled={!cotId || !!ocupado} onClick={() => descargar('pdf')}>PDF</button>
          <button type="button" className="btn" disabled={!cotId || !!ocupado} onClick={() => descargar('catalogo')}>Catálogo</button>
          <button type="button" className="btn btn-primario" disabled={!!ocupado} onClick={() => guardar(false)}>
            {ocupado || 'Guardar'}
          </button>
        </div>
      </div>

      {error && <div className="card" style={{ borderColor: 'var(--peligro)', color: 'var(--peligro)', padding: 12 }}>{error}</div>}
      {aviso && <div className="card" style={{ borderColor: 'var(--naranja)', padding: 12 }}>{aviso}</div>}

      {/* Cliente y proyecto */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <strong style={{ fontSize: 14 }}>Cliente y proyecto</strong>
          <span style={{ fontSize: 12, color: 'var(--texto-2)' }}>Folio <b>{folio}</b></span>
          {sinGuardar && <span style={{ fontSize: 11.5, color: 'var(--naranja)', fontWeight: 700 }}>● Sin guardar</span>}
        </div>

        <label style={{ fontSize: 11.5, fontWeight: 700 }}>
          DESCRIPCIÓN DEL SERVICIO O PROYECTO
          <input className="input" value={desc} onChange={(e) => { setDesc(e.target.value); setSinGuardar(true); }} placeholder="—" />
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
          <div style={{ position: 'relative' }}>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>
              CLIENTE
              <input
                className="input"
                value={cliTexto}
                placeholder="Escribe para buscar…"
                onFocus={() => setCliOpen(true)}
                onBlur={() => setTimeout(() => setCliOpen(false), 180)}
                onChange={(e) => {
                  setCliTexto(e.target.value);
                  setCliSel(null);
                  setCliOpen(true);
                  setSinGuardar(true);
                }}
              />
            </label>
            {cliOpen && clientesFiltrados.length > 0 && (
              <div style={{ position: 'absolute', left: 0, right: 0, top: '100%', background: 'var(--sup)', border: '1px solid var(--linea)', borderRadius: 8, zIndex: 30, maxHeight: 220, overflowY: 'auto' }}>
                {clientesFiltrados.map((c) => (
                  <div
                    key={c.id}
                    style={{ padding: '8px 10px', cursor: 'pointer', fontSize: 12.5, borderBottom: '1px solid var(--linea)' }}
                    onMouseDown={() => {
                      setCliSel(c);
                      setCliTexto(c.nombre);
                      if (c.atencion) setAtencion(c.atencion);
                      setCliOpen(false);
                      setSinGuardar(true);
                    }}
                  >
                    <strong>{c.nombre}</strong>
                    {c.atencion && <div style={{ fontSize: 11, color: 'var(--texto-2)' }}>{c.atencion}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>

          <label style={{ fontSize: 11.5, fontWeight: 700 }}>
            ATENCIÓN
            <input className="input" value={atencion} onChange={(e) => { setAtencion(e.target.value); setSinGuardar(true); }} placeholder="—" />
          </label>

          <label style={{ fontSize: 11.5, fontWeight: 700 }}>
            CIUDAD
            <input className="input" value={ciudad} onChange={(e) => { setCiudad(e.target.value); setSinGuardar(true); }} placeholder="—" />
          </label>
        </div>

        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'end' }}>
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>MONEDA</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {['MXN', 'USD'].map((m) => (
                <button
                  key={m}
                  type="button"
                  className={moneda === m ? 'btn btn-primario' : 'btn'}
                  style={{ padding: '6px 14px', fontSize: 12 }}
                  onClick={() => {
                    setCond((prev) => ({ ...prev, codigoMoneda: m, tipoCambio: m === 'USD' ? (prev.tipoCambio || '') : 1 }));
                    setSinGuardar(true);
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {esUSD && (
            <label style={{ fontSize: 11.5, fontWeight: 700, width: 200 }}>
              TIPO DE CAMBIO ESTIMADO
              <input
                className="input"
                type="number"
                step="0.0001"
                placeholder="Ej. 17.50"
                value={cond.tipoCambio || ''}
                onChange={(e) => {
                  setCond((prev) => ({ ...prev, tipoCambio: e.target.value }));
                  setSinGuardar(true);
                }}
              />
            </label>
          )}
        </div>
      </div>

      {/* Acomodo A: Bloques a la izquierda + Rail fijo a la derecha */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 310px', gap: 16, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Nombre del bloque (CCTV, REDES, MANO DE OBRA…)"
              value={nombreBloque}
              onChange={(e) => setNombreBloque(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addBloque(); } }}
            />
            <button type="button" className="btn" onClick={addBloque}>+ Bloque</button>
          </div>

          {bloques.length === 0 && (
            <div className="card" style={{ color: 'var(--texto-2)', textAlign: 'center', padding: 28 }}>
              Agrega un bloque y busca productos por marca, modelo o descripción.
            </div>
          )}

          {bloques.map((b, bi) => {
            const subBlk = round2(b.partidas.reduce((s, p) => s + (Number(p.cantidad) || 0) * (Number(p.precio) || 0), 0));
            const qProd = (busqProd[bi] || '').trim().toLowerCase();
            const prodsMatch = qProd
              ? (catalogos.productos || [])
                  .filter((pr) => `${pr.marca} ${pr.modelo} ${pr.descripcion}`.toLowerCase().includes(qProd))
                  .slice(0, 10)
              : [];

            return (
              <div key={bi} className="card" style={{ padding: 0, overflow: 'visible' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--linea)', background: 'var(--sup-2)' }}>
                  {editandoBloque === bi ? (
                    <input
                      className="input"
                      style={{ width: 220, padding: '3px 8px', textTransform: 'uppercase', fontWeight: 700 }}
                      autoFocus
                      value={nombreEditBlk}
                      onChange={(e) => setNombreEditBlk(e.target.value)}
                      onBlur={() => guardarNombreBloque(bi)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') guardarNombreBloque(bi);
                        if (e.key === 'Escape') setEditandoBloque(null);
                      }}
                    />
                  ) : (
                    <strong
                      style={{ cursor: 'text', fontSize: 13 }}
                      title="Clic para renombrar bloque"
                      onClick={() => { setEditandoBloque(bi); setNombreEditBlk(b.nombre); }}
                    >
                      ◆ {b.nombre}
                    </strong>
                  )}
                  <span style={{ marginLeft: 'auto', fontSize: 12.5, color: 'var(--texto-2)' }}>
                    Subtotal: <strong style={{ color: 'var(--texto)' }}>{fmtMoney(subBlk, moneda)}</strong>
                  </span>
                  <button type="button" className="btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={bi === 0} onClick={() => movBloque(bi, -1)}>▲</button>
                  <button type="button" className="btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={bi === bloques.length - 1} onClick={() => movBloque(bi, 1)}>▼</button>
                  <button type="button" className="btn btn-peligro" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => delBloque(bi)}>×</button>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)', textAlign: 'left', fontSize: 11 }}>
                        <th style={{ padding: '7px 8px', minWidth: 230 }}>Descripción</th>
                        <th style={{ padding: '7px 6px', width: 95 }}>Unidad</th>
                        <th style={{ padding: '7px 6px', width: 72, textAlign: 'right' }}>Cant.</th>
                        <th style={{ padding: '7px 6px', width: 92, textAlign: 'right' }}>Costo</th>
                        <th style={{ padding: '7px 6px', width: 72, textAlign: 'right' }}>Margen %</th>
                        <th style={{ padding: '7px 6px', width: 98, textAlign: 'right' }}>P. Venta</th>
                        <th style={{ padding: '7px 8px', width: 100, textAlign: 'right' }}>Importe</th>
                        <th style={{ padding: '7px 6px', width: 74 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {b.partidas.map((p, pi) => (
                        <tr
                          key={pi}
                          style={{
                            borderBottom: '1px solid var(--linea)',
                            borderLeft: p.manual ? '3px solid var(--naranja)' : undefined,
                          }}
                        >
                          <td style={{ padding: '6px 8px' }}>
                            <input
                              className="input"
                              style={{ padding: '5px 7px', fontSize: 12.5 }}
                              value={p.descripcion}
                              placeholder="Descripción de la partida…"
                              onChange={(e) => updPartida(bi, pi, 'descripcion', e.target.value)}
                            />
                            <div style={{ display: 'flex', gap: 6, marginTop: 4, alignItems: 'center', fontSize: 11, color: 'var(--texto-2)' }}>
                              {(p.marca || p.modelo) && <span>{[p.marca, p.modelo].filter(Boolean).join(' · ')}</span>}
                              {p.manual && (
                                <select
                                  className="input"
                                  style={{ width: 'auto', padding: '2px 6px', fontSize: 11 }}
                                  value={p.tipoNuevo || 'servicio'}
                                  onChange={(e) => updPartida(bi, pi, 'tipoNuevo', e.target.value)}
                                >
                                  <option value="servicio">Mano de obra</option>
                                  <option value="material">Material (sin catálogo)</option>
                                </select>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '6px 6px' }}>
                            <input
                              className="input"
                              style={{ padding: '5px 6px', fontSize: 12 }}
                              value={p.unidad}
                              onChange={(e) => updPartida(bi, pi, 'unidad', e.target.value.toUpperCase())}
                            />
                          </td>
                          <td style={{ padding: '6px 6px' }}>
                            <input
                              className="input"
                              type="number"
                              step="any"
                              style={{ padding: '5px 6px', textAlign: 'right', fontSize: 12 }}
                              value={p.cantidad}
                              onChange={(e) => updPartida(bi, pi, 'cantidad', e.target.value)}
                            />
                          </td>
                          <td style={{ padding: '6px 6px' }}>
                            <input
                              className="input"
                              type="number"
                              step="any"
                              style={{ padding: '5px 6px', textAlign: 'right', fontSize: 12 }}
                              value={p.costo}
                              onChange={(e) => updPartida(bi, pi, 'costo', e.target.value)}
                            />
                          </td>
                          <td style={{ padding: '6px 6px' }}>
                            <input
                              className="input"
                              type="number"
                              step="0.1"
                              style={{ padding: '5px 6px', textAlign: 'right', fontSize: 12 }}
                              value={pctDe(p)}
                              onChange={(e) => updPartida(bi, pi, 'pct', e.target.value)}
                            />
                          </td>
                          <td style={{ padding: '6px 6px' }}>
                            <input
                              className="input"
                              type="number"
                              step="any"
                              style={{ padding: '5px 6px', textAlign: 'right', fontSize: 12 }}
                              value={p.precio}
                              onChange={(e) => updPartida(bi, pi, 'precio', e.target.value)}
                            />
                          </td>
                          <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>
                            {fmtMoney(round2((Number(p.cantidad) || 0) * (Number(p.precio) || 0)), moneda)}
                          </td>
                          <td style={{ padding: '6px 6px', whiteSpace: 'nowrap' }}>
                            <button type="button" className="btn" style={{ padding: '2px 5px', fontSize: 10 }} disabled={pi === 0} onClick={() => movPartida(bi, pi, -1)}>▲</button>
                            <button type="button" className="btn" style={{ padding: '2px 5px', fontSize: 10, marginLeft: 2 }} disabled={pi === b.partidas.length - 1} onClick={() => movPartida(bi, pi, 1)}>▼</button>
                            <button type="button" className="btn btn-peligro" style={{ padding: '2px 6px', fontSize: 10, marginLeft: 2 }} onClick={() => delPartida(bi, pi)}>×</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Buscador de productos del bloque */}
                <div style={{ padding: '10px 12px', borderTop: '1px solid var(--linea)', position: 'relative', display: 'flex', gap: 8 }}>
                  <input
                    className="input"
                    style={{ flex: 1 }}
                    placeholder="Buscar producto por marca, modelo o descripción…"
                    value={busqProd[bi] || ''}
                    onChange={(e) => setBusqProd((prev) => ({ ...prev, [bi]: e.target.value }))}
                  />
                  <button type="button" className="btn" onClick={() => addManual(bi, 'servicio')}>+ Manual</button>

                  {prodsMatch.length > 0 && (
                    <div style={{ position: 'absolute', left: 12, right: 12, top: 'calc(100% - 4px)', background: 'var(--sup)', border: '1px solid var(--linea)', borderRadius: 8, zIndex: 40, maxHeight: 240, overflowY: 'auto' }}>
                      {prodsMatch.map((pr) => (
                        <div
                          key={pr.id}
                          style={{ padding: '8px 10px', cursor: 'pointer', fontSize: 12.5, borderBottom: '1px solid var(--linea)' }}
                          onClick={() => addProducto(bi, pr)}
                        >
                          <div style={{ fontWeight: 600 }}>{pr.descripcion}</div>
                          <div style={{ fontSize: 11, color: 'var(--texto-2)' }}>
                            {[pr.marca, pr.modelo].filter(Boolean).join(' · ')} · Venta {fmtMoney(pr.precioVenta, moneda)} · Costo {fmtMoney(pr.costo, moneda)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Panel derecho fijo (.rail) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, position: 'sticky', top: 16 }}>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <strong style={{ fontSize: 14, marginBottom: 4 }}>Totales</strong>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
              <span style={{ color: 'var(--texto-2)' }}>Subtotal</span>
              <span>{fmtMoney(resumen.sub, moneda)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
              <span style={{ color: 'var(--texto-2)' }}>IVA 16%</span>
              <span>{fmtMoney(resumen.iva, moneda)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 17, fontWeight: 800, borderTop: '1px solid var(--linea)', paddingTop: 6 }}>
              <span>Total</span>
              <span>{fmtMoney(resumen.tot, moneda)}</span>
            </div>

            {bloques.some((b) => b.partidas.length > 0) && (
              <div style={{ borderTop: '1px solid var(--linea)', marginTop: 8, paddingTop: 8, fontSize: 12 }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', color: 'var(--texto-2)', marginBottom: 6 }}>
                  Utilidad por tipo
                </div>
                {esUSD && (
                  <div style={{ fontSize: 11, color: tc > 0 ? 'var(--texto-2)' : 'var(--peligro)', marginBottom: 6 }}>
                    {tc > 0
                      ? `TC ${tc}: venta ≈ ${fmtMoney(round2(resumen.sub * tc), 'MXN')} · utilidad ≈ ${fmtMoney(round2(resumen.util * tc), 'MXN')}`
                      : 'Captura el tipo de cambio estimado para ver la utilidad en pesos.'}
                  </div>
                )}
                {[
                  ['Materiales', '#F98419', resumen.mat],
                  ['Mano de obra', '#4FA8C4', resumen.srv],
                ].map(([nom, color, t]) => {
                  const pct = t.v > 0 ? ` (${Math.round((t.u / t.v) * 1000) / 10}%)` : '';
                  return (
                    <div key={nom} style={{ marginBottom: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                        <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: color, marginRight: 6 }} />{nom}</span>
                        <span>{fmtMoney(t.v, moneda)}</span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--texto-2)', marginLeft: 14 }}>
                        Costo {fmtMoney(t.c, moneda)} · Util. <strong style={{ color: t.u < 0 ? 'var(--peligro)' : '#16a34a' }}>{fmtMoney(t.u, moneda)}{pct}</strong>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 14 }}>Estatus</strong>
            {!cotId ? (
              <div style={{ fontSize: 12, color: 'var(--texto-2)' }}>Guarda la cotización para cambiar su estatus.</div>
            ) : (
              <>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{estatus}</div>
                {estatus !== 'Autorizada' && estatus !== 'Cancelada' && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {['Enviada', 'Autorizada', 'Rechazada']
                      .filter((st) => st !== estatus)
                      .map((st) => (
                        <button key={st} type="button" className="btn" style={{ padding: '4px 9px', fontSize: 11.5 }} onClick={() => cambiarEstatus(st)}>
                          {st}
                        </button>
                      ))}
                  </div>
                )}
                <button type="button" className="btn" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => duplicar(cotId)}>
                  Duplicar cotización
                </button>
              </>
            )}
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 14 }}>Condiciones comerciales</strong>
            <details>
              <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 700, color: 'var(--naranja)' }}>Ver / editar</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                {CAMPOS_COND.map(([k, lbl]) => (
                  <label key={k} style={{ fontSize: 11, fontWeight: 700 }}>
                    {lbl}
                    <input
                      className="input"
                      style={{ padding: '6px 8px', fontSize: 12 }}
                      value={cond[k] || ''}
                      onChange={(e) => { setCond((prev) => ({ ...prev, [k]: e.target.value })); setSinGuardar(true); }}
                    />
                  </label>
                ))}
              </div>
            </details>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => { setCond({ ...(catalogos.condiciones || {}) }); setSinGuardar(true); }}>
                Restablecer
              </button>
              <button type="button" className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={guardarCondPred}>
                Usar como predeterminadas
              </button>
            </div>
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 14 }}>Notas</strong>
            <textarea
              className="input"
              rows={3}
              placeholder="El equipo se entrega configurado y probado…"
              value={notas}
              onChange={(e) => { setNotas(e.target.value); setSinGuardar(true); }}
            />
            <button type="button" className="btn btn-primario" disabled={!!ocupado} onClick={() => guardar(true)}>
              Guardar y enviar
            </button>
          </div>
        </div>
      </div>

      {/* Modal de cotizaciones guardadas */}
      {modalLista && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setModalLista(false)}
        >
          <div
            className="card"
            style={{ width: '100%', maxWidth: 960, maxHeight: '85vh', display: 'flex', flexDirection: 'column', gap: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 16 }}>Cotizaciones guardadas ({listaFiltrada.length})</strong>
              <button type="button" className="btn" onClick={() => setModalLista(false)}>Cerrar</button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Buscar por folio, cliente o descripción…"
                value={filtroLista}
                onChange={(e) => setFiltroLista(e.target.value)}
              />
              <select className="input" style={{ width: 170 }} value={estatusLista} onChange={(e) => setEstatusLista(e.target.value)}>
                <option value="">Todos los estatus</option>
                {(catalogos.estatus || []).map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--linea)', color: 'var(--texto-2)' }}>
                    <th style={{ padding: 7 }}>Folio</th>
                    <th style={{ padding: 7 }}>Fecha</th>
                    <th style={{ padding: 7 }}>Cliente</th>
                    <th style={{ padding: 7 }}>Descripción</th>
                    <th style={{ padding: 7 }}>Estatus</th>
                    <th style={{ padding: 7, textAlign: 'right' }}>Total</th>
                    <th style={{ padding: 7, textAlign: 'right' }}>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {listaFiltrada.map((c) => (
                    <tr key={c.id} style={{ borderBottom: '1px solid var(--linea)' }}>
                      <td style={{ padding: 7, fontWeight: 700, whiteSpace: 'nowrap' }}>{c.id}</td>
                      <td style={{ padding: 7, whiteSpace: 'nowrap' }}>{c.fecha}</td>
                      <td style={{ padding: 7, fontWeight: 600 }}>{c.cliente}</td>
                      <td style={{ padding: 7, color: 'var(--texto-2)' }}>{c.descripcion}</td>
                      <td style={{ padding: 7 }}>{c.estatus}</td>
                      <td style={{ padding: 7, textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtMoney(c.total, 'MXN')}</td>
                      <td style={{ padding: 7, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button type="button" className="btn" style={{ padding: '3px 8px', fontSize: 11.5 }} onClick={() => abrirCot(c.id)}>Abrir</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}