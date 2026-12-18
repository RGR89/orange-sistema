/* Proyectos › Planos (proyectos-planos-v1, 15/12/2026)
   Planos PDF del proyecto por área y revisión (Rev. 1, Rev. 2…; Vigente / Obsoleto). Subir varios PDF a la vez, abrir
   cada uno en el visor de recorrido (Sembrado con anotaciones: pines con nota y fotos, marcas rápidas y equipos), ver si
   ya se copió a "06 PLANOS" del NAS y reintentar si quedó pendiente. El PDF original nunca se modifica: las anotaciones
   son una capa aparte por revisión y el PDF anotado se arma al exportar.
   Permisos: Ver en Proyectos = consultar, abrir y exportar. Editar = subir, cambiar estatus, anotar y sembrar. */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, getToken, urlConToken } from '../api';
import './ProyectoPlanos.css';
import { useCapa, useSinGuardar } from '../navegacion';   /* ux-navegacion-v1 */

const Sembrado = lazy(() => import('../sembrado/Sembrado'));   /* PDF.js y pdf-lib se bajan solo al abrir un plano */

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function cuando(f) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(String(f || ''));
  return m ? (+m[3]) + ' ' + MES[(+m[2]) - 1] + ' ' + m[1].slice(2) + (m[4] ? ' · ' + m[4] : '') : String(f || '');
}
const tamTxt = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const msgDe = (e) => (e && e.message ? e.message : String(e || 'Error'));
const areaDeNombre = (n) => String(n || '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\s*\b(rev(\.|isi[oó]n)?\s*\d+|v\d+)\b\s*$/i, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 80);

/* Subida con avance (fetch no da progreso de subida) */
function subirXhr(url, archivo, encabezados, onAvance) {
  return new Promise((ok, mal) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    Object.entries(encabezados).forEach(([k, v]) => x.setRequestHeader(k, v));
    x.upload.onprogress = (e) => { if (e.lengthComputable) onAvance(e.loaded / e.total); };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { /* nada */ } if (x.status >= 200 && x.status < 300 && j.ok) ok(j); else mal(new Error(j.__error || 'Error ' + x.status)); };
    x.onerror = () => mal(new Error('Se cortó la conexión al subir.'));
    x.send(archivo);
  });
}

export default function ProyectoPlanos({ proy }) {
  const TOKEN = getToken();
  const [dat, setDat] = useState(null);           /* respuesta de planosListar */
  const [error, setError] = useState('');
  const [verObs, setVerObs] = useState(false);
  const [abierto, setAbierto] = useState(null);   /* plano abierto en el visor */
  const [subida, setSubida] = useState(null);     /* { filas:[{file, area, estado, avance, error}], obsoleta, enviando } */
  const [toast, setToast] = useState(null);
  const [ocupado, setOcupado] = useState('');
  const tToast = useRef(0), vivo = useRef(true), inpRef = useRef(null);

  const avisa = useCallback((contenido, mal) => {
    clearTimeout(tToast.current); setToast({ contenido, mal: !!mal });
    tToast.current = setTimeout(() => setToast(null), mal ? 7000 : 3500);
  }, []);
  const cargar = useCallback(async () => {
    try { const r = await api('planosListar', TOKEN, proy.id); if (vivo.current) { setDat(r); setError(''); } }
    catch (e) { if (vivo.current) setError(msgDe(e)); }
  }, [TOKEN, proy.id]);
  useEffect(() => { vivo.current = true; setDat(null); cargar(); return () => { vivo.current = false; clearTimeout(tToast.current); }; }, [cargar]);

  useCapa('plsub', !!subida, { nivel: 3, cerrar: () => { if (!subida.enviando) setSubida(null); } });
  useSinGuardar(!!subida && subida.enviando, { nota: 'Todavía se están subiendo planos.' });

  const puede = !!(dat && dat.puede && dat.puede.editar);
  const planos = useMemo(() => (dat ? dat.planos : []), [dat]);
  const areas = useMemo(() => {
    const m = new Map();
    planos.forEach((p) => { if (!m.has(p.area)) m.set(p.area, []); m.get(p.area).push(p); });
    return [...m.entries()].map(([area, lista]) => ({ area, lista: lista.sort((a, b) => b.revision - a.revision), vigentes: lista.filter((p) => p.estatus === 'Vigente').length }))
      .sort((a, b) => (b.vigentes > 0) - (a.vigentes > 0) || a.area.localeCompare(b.area, 'es'));
  }, [planos]);
  const nObs = planos.filter((p) => p.estatus === 'Obsoleto').length;
  const revSig = (area) => { const a = String(area || '').trim().toUpperCase().replace(/\s+/g, ' '); return planos.filter((p) => p.area === a).reduce((m, p) => Math.max(m, p.revision), 0) + 1; };

  /* ── subida ── */
  function eligeArchivos(files) {
    const pdfs = [...(files || [])].filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    const malos = (files ? files.length : 0) - pdfs.length;
    if (malos) avisa(malos === 1 ? 'Un archivo no es PDF y se omitió.' : malos + ' archivos no son PDF y se omitieron.', true);
    if (!pdfs.length) return;
    const unaArea = areas.length === 1 ? areas[0].area : '';
    setSubida((s) => ({ obsoleta: s ? s.obsoleta : true, enviando: false,
      filas: [...(s ? s.filas : []), ...pdfs.map((f) => ({ id: Math.random().toString(36).slice(2), file: f, area: areaDeNombre(f.name) || unaArea, estado: 'listo', avance: 0, error: '' }))] }));
  }
  const ponFila = (id, o) => setSubida((s) => (s ? { ...s, filas: s.filas.map((f) => (f.id === id ? { ...f, ...o } : f)) } : s));
  async function enviar() {
    const s = subida; if (!s || s.enviando) return;
    const pend = s.filas.filter((f) => f.estado !== 'hecho');
    const sinArea = pend.find((f) => !String(f.area || '').trim());
    if (sinArea) { avisa('Escribe el nombre o área de cada plano (ej. PLANTA BAJA).', true); return; }
    const max = (dat && dat.maxMb) || 150;
    const grande = pend.find((f) => f.file.size > max * 1048576);
    if (grande) { avisa(grande.file.name + ' pasa de ' + max + ' MB.', true); return; }
    setSubida({ ...s, enviando: true });
    let hechos = 0, ultimo = null;
    for (const f of pend) {
      ponFila(f.id, { estado: 'subiendo', avance: 0, error: '' });
      try {
        const j = await subirXhr('/subir/plano/' + encodeURIComponent(proy.id), f.file, {
          'X-Od-Token': TOKEN, 'X-Nombre': encodeURIComponent(f.file.name), 'X-Area': encodeURIComponent(f.area.trim()),
          'X-Obsoleta-Anterior': s.obsoleta ? '1' : '0', 'Content-Type': 'application/pdf',
        }, (a) => ponFila(f.id, { avance: a }));
        hechos++; ultimo = j;
        ponFila(f.id, { estado: 'hecho', avance: 1, rev: j.revision, nas: j.nasCopia });
        if (vivo.current) setDat((d) => ({ ...(d || {}), ...j }));
      } catch (e) { ponFila(f.id, { estado: 'error', error: msgDe(e) }); }
    }
    if (!vivo.current) return;
    setSubida((x) => (x ? { ...x, enviando: false } : x));
    if (hechos) {
      const pend2 = ultimo && ultimo.nasCopia !== 'ok';
      avisa(hechos === 1 ? 'Plano guardado' + (pend2 ? '. La copia al NAS quedó pendiente.' : ' y copiado a 06 PLANOS.') : hechos + ' planos guardados.', pend2);
      setSubida((x) => (x && x.filas.every((f) => f.estado === 'hecho') ? null : x));
    }
  }

  async function estatus(p, e) {
    setOcupado('e' + p.id);
    try { const r = await api('planoEstatus', TOKEN, p.id, e); setDat(r); avisa(p.area + ' Rev. ' + p.revision + ' → ' + e); }
    catch (x) { avisa(msgDe(x), true); }
    setOcupado('');
  }
  async function reintentar(p) {
    setOcupado('n' + p.id);
    try {
      const r = await api('planoReintentarNas', TOKEN, p.id); setDat(r);
      const q = r.planos.find((x) => x.id === p.id);
      if (q && q.nas.estado === 'ok') avisa('Copiado a 06 PLANOS como ' + q.nas.nombre); else avisa('No se pudo copiar: ' + ((q && q.nas.error) || 'sin detalle'), true);
    } catch (x) { avisa(msgDe(x), true); }
    setOcupado('');
  }

  /* fuente del visor para un plano: capa por revisión, fotos y PDF anotado */
  function fuenteDe(p) {
    const urlFoto = (f) => urlConToken('/descargar/plano-foto/' + p.id + '/' + encodeURIComponent(f));
    const sube = async (ruta, blob, tipo) => {
      const r = await fetch(ruta, { method: 'POST', body: blob, headers: { 'X-Od-Token': TOKEN, 'Content-Type': tipo } });
      let j = {}; try { j = await r.json(); } catch { /* nada */ }
      if (!r.ok || !j.ok) throw new Error(j.__error || 'Error ' + r.status);
      return j;
    };
    const nom = p.area + ' REV ' + p.revision;
    return {
      anotar: true, clave: 'plano-' + p.id,
      leer: () => api('planoCapasLeer', TOKEN, p.id),
      guardar: (d, v, f) => api('planoCapasGuardar', TOKEN, p.id, d, v, f),
      titulo: p.area + ' · Rev. ' + p.revision + (p.estatus === 'Obsoleto' ? ' (obsoleto)' : ''),
      sub: proy.id + (proy.nombre ? ' · ' + proy.nombre : ''),
      meta: { ref: proy.id, obra: proy.nombre, cliente: proy.cliente, archivo: nom + (p.estatus === 'Obsoleto' ? ' (OBSOLETO)' : '') },
      nombreExport: nom + ' ANOTADO.pdf', textoExport: 'PDF con anotaciones', textoNas: 'Guardar en el NAS (06 PLANOS)',
      subirNas: async (blob) => (await sube('/subir/plano-exportado/' + p.id, blob, 'application/pdf')).nombre,
      subirFoto: (blob) => sube('/subir/plano-foto/' + p.id, blob, blob.type || 'image/jpeg'),
      urlFoto,
      leerFoto: async (f) => { const r = await fetch(urlFoto(f)); if (!r.ok) throw new Error('foto'); return r.arrayBuffer(); },
    };
  }

  /* ── pantalla ── */
  const nas = dat && dat.nas;
  return (
    <div className="ppl">
      <div className="tarjeta pplCab">
        <div className="pplTit">
          <div className="tituloTarj">Planos del proyecto</div>
          <div className="pplSub">
            {!dat ? 'Cargando…' : planos.length ? planos.length + ' archivo' + (planos.length !== 1 ? 's' : '') + ' · ' + areas.length + ' área' + (areas.length !== 1 ? 's' : '') : 'Aún no hay planos'}
            {nas && (nas.carpeta && nas.existe ? <span className="pplNas ok" title={nas.rutaWin || ''}>Copia automática a 06 PLANOS del NAS</span>
              : <span className="pplNas ojo" title="El plano se guarda en el sistema; la copia al NAS se hace sola cuando esté disponible.">{!nas.montado ? 'NAS no disponible: se guarda en el sistema y se copia después' : 'El proyecto aún no tiene carpeta en el NAS: se copiará al crearla'}</span>)}
          </div>
        </div>
        <div className="pplAcc">
          {nObs > 0 && <button type="button" className={'btn sec' + (verObs ? ' on' : '')} aria-pressed={verObs} onClick={() => setVerObs((v) => !v)}>{verObs ? 'Ocultar obsoletos' : 'Ver obsoletos (' + nObs + ')'}</button>}
          {puede && <button type="button" className="btn pri" onClick={() => inpRef.current && inpRef.current.click()}>＋ Subir planos</button>}
          <input ref={inpRef} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => { eligeArchivos(e.target.files); e.target.value = ''; }} />
        </div>
      </div>

      {error && <div className="tarjeta pplError">No se pudieron cargar los planos: {error} <button type="button" className="btn sec" onClick={cargar}>Reintentar</button></div>}

      {dat && !planos.length && !error && (
        <div className="tarjeta pplVacio"
          onDragOver={(e) => { if (puede) e.preventDefault(); }} onDrop={(e) => { if (!puede) return; e.preventDefault(); eligeArchivos(e.dataTransfer.files); }}>
          <div className="ico" aria-hidden="true">📐</div>
          <b>Sube los planos PDF de la obra</b>
          <p>Uno por área (Planta Baja, Azotea…). Cada vez que subas uno de la misma área se guarda como nueva revisión y el anterior queda como obsoleto. En el recorrido podrás poner pines con fotos, marcar cambios y sembrar equipos sin tocar el PDF original.</p>
          {puede ? <button type="button" className="btn pri" onClick={() => inpRef.current && inpRef.current.click()}>＋ Elegir PDF</button> : <p className="pplNota">Tu permiso en Proyectos es de consulta.</p>}
        </div>
      )}

      {areas.map(({ area, lista, vigentes }) => {
        const vis = lista.filter((p) => verObs || p.estatus === 'Vigente');
        if (!vis.length) return null;
        return (
          <section key={area} className="tarjeta pplArea">
            <div className="pplAreaCab">
              <span className="pplAreaNom">{area}</span>
              <span className="pplAreaMeta">{lista.length} revisi{lista.length === 1 ? 'ón' : 'ones'}{!vigentes ? ' · sin vigente' : ''}</span>
            </div>
            {vis.map((p) => {
              const c = p.capas, obs = p.estatus === 'Obsoleto';
              return (
                <div key={p.id} className={'pplFila' + (obs ? ' obs' : '')}>
                  <button type="button" className="pplAbre" onClick={() => setAbierto(p)} title="Abrir el plano para el recorrido">
                    <span className="pplHoja" aria-hidden="true"><span>PDF</span></span>
                    <span className="pplDatos">
                      <span className="l1"><b>Rev. {p.revision}</b><span className={'pill ' + (obs ? 'gris' : 'ok')}>{p.estatus}</span></span>
                      <span className="l2">{cuando(p.fecha)}{p.subidoPor ? ' · ' + p.subidoPor : ''} · {tamTxt(p.tamano)}</span>
                      {(c.pines || c.marcas || c.equipos || c.trazos) ? (
                        <span className="l3">
                          {c.pines ? <span className="chip pin">📍 {c.pines} pin{c.pines !== 1 ? 'es' : ''}</span> : null}
                          {c.marcas ? <span className="chip">✏️ {c.marcas} marca{c.marcas !== 1 ? 's' : ''}</span> : null}
                          {c.equipos ? <span className="chip">🔌 {c.equipos} equipo{c.equipos !== 1 ? 's' : ''}</span> : null}
                          {c.trazos ? <span className="chip">〰 {c.trazos} trazo{c.trazos !== 1 ? 's' : ''}</span> : null}
                          {c.actualizado ? <span className="quien">últ. cambio {cuando(c.actualizado)}{c.quien ? ' · ' + c.quien : ''}</span> : null}
                        </span>
                      ) : null}
                    </span>
                  </button>
                  <div className="pplLado">
                    {p.nas.estado === 'ok'
                      ? <span className="pplNasChip ok" title={'06 PLANOS/' + p.nas.nombre}>✓ En NAS</span>
                      : <span className={'pplNasChip ' + (p.nas.estado === 'error' ? 'mal' : 'ojo')} title={p.nas.error}>{p.nas.estado === 'error' ? '⚠ Error NAS' : '⏳ NAS pendiente'}</span>}
                    <div className="pplBtns">
                      <button type="button" className="btn pri" onClick={() => setAbierto(p)}>Abrir</button>
                      <a className="btn sec" href={urlConToken(p.urlDescarga)} download title="Descargar el PDF original">⬇<span className="rotulo"> Original</span></a>
                      {puede && p.nas.estado !== 'ok' && <button type="button" className="btn sec" disabled={!!ocupado} onClick={() => reintentar(p)} title={p.nas.error}>{ocupado === 'n' + p.id ? 'Copiando…' : 'Reintentar NAS'}</button>}
                      {puede && <button type="button" className="btn sec" disabled={!!ocupado} onClick={() => estatus(p, obs ? 'Vigente' : 'Obsoleto')}>{ocupado === 'e' + p.id ? '…' : obs ? 'Marcar vigente' : 'Marcar obsoleto'}</button>}
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}

      {subida && (
        <div className="ovVinc" onClick={(e) => { if (e.target === e.currentTarget && !subida.enviando) setSubida(null); }}>
          <div className="ovVincCard pplSubida" role="dialog" aria-modal="true" aria-label="Subir planos">
            <h3>Subir planos PDF</h3>
            <p className="pplNota">Escribe el área de cada plano. Si el área ya existe, el PDF entra como la siguiente revisión.</p>
            <datalist id="pplAreas">{areas.map((a) => <option key={a.area} value={a.area} />)}</datalist>
            <div className="pplSubFilas">
              {subida.filas.map((f) => {
                const rev = revSig(f.area), nueva = rev === 1;
                return (
                  <div key={f.id} className={'pplSubFila ' + f.estado}>
                    <div className="arch"><b title={f.file.name}>{f.file.name}</b><span>{tamTxt(f.file.size)}</span></div>
                    <div className="campo">
                      <input type="text" list="pplAreas" value={f.area} placeholder="ÁREA (ej. PLANTA BAJA)" disabled={f.estado === 'hecho' || subida.enviando}
                        onChange={(e) => ponFila(f.id, { area: e.target.value.toUpperCase() })} aria-label={'Área de ' + f.file.name} />
                      <span className={'rev' + (nueva ? ' nueva' : '')}>{f.estado === 'hecho' ? 'Rev. ' + f.rev + ' ✓' : f.area.trim() ? (nueva ? 'Área nueva · Rev. 1' : 'Rev. ' + rev) : ''}</span>
                    </div>
                    {f.estado === 'subiendo' && <div className="barra"><span style={{ width: Math.round(f.avance * 100) + '%' }} /></div>}
                    {f.estado === 'error' && <div className="err">{f.error}</div>}
                    {f.estado === 'hecho' && f.nas !== 'ok' && <div className="ojo">Guardado. La copia al NAS quedó pendiente.</div>}
                    {f.estado !== 'hecho' && !subida.enviando && <button type="button" className="quita" onClick={() => setSubida((s) => { const filas = s.filas.filter((x) => x.id !== f.id); return filas.length ? { ...s, filas } : null; })} aria-label="Quitar">✕</button>}
                  </div>
                );
              })}
            </div>
            <label className="pplChk"><input type="checkbox" checked={subida.obsoleta} disabled={subida.enviando} onChange={(e) => setSubida((s) => ({ ...s, obsoleta: e.target.checked }))} /> Marcar como <b>obsoleta</b> la revisión anterior de la misma área</label>
            <div className="pie">
              <button type="button" className="btn sec" disabled={subida.enviando} onClick={() => inpRef.current && inpRef.current.click()}>＋ Más PDF</button>
              <div className="crece" />
              <button type="button" className="btn sec" disabled={subida.enviando} onClick={() => setSubida(null)}>Cancelar</button>
              <button type="button" className="btn pri" disabled={subida.enviando || !subida.filas.some((f) => f.estado !== 'hecho')} onClick={enviar}>{subida.enviando ? 'Subiendo…' : 'Subir ' + subida.filas.filter((f) => f.estado !== 'hecho').length}</button>
            </div>
          </div>
        </div>
      )}

      {abierto && createPortal(
        <Suspense fallback={<div className="pplCargaVisor"><div className="giro" />Abriendo el visor…</div>}>
          <Sembrado key={abierto.id} lev={{ id: proy.id, obra: proy.nombre, cliente: proy.cliente }} archivo={{ nombre: abierto.area + ' REV ' + abierto.revision }}
            urlPdf={urlConToken(abierto.url)} urlDescarga={urlConToken(abierto.urlDescarga)} puedeEditar={puede} modoInicial="mover"
            fuente={fuenteDe(abierto)} onCerrar={() => { setAbierto(null); cargar(); }} />
        </Suspense>, document.body)}

      {toast && <div id="nasToast" className={toast.mal ? 'mal' : undefined} onClick={() => setToast(null)}>{toast.contenido}</div>}
    </div>
  );
}
