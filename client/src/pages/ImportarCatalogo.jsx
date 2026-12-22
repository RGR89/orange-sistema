/* ═══════════ Importar Excel (carga masiva) — importar-catalogo-v1 ═══════════
   Ventana del Catálogo de Almacén para subir listas de precios .xlsx / .csv (SYSCOM se reconoce solo;
   para otros proveedores se eligen las columnas a mano).
   1) archivo  2) columnas + proveedor, moneda, unidad y qué actualizar  3) vista previa de 10 filas con la
   descripción ya limpia (sin el modelo) y conteo de Nuevos / A actualizar / Omitidos-Errores  4) confirmar.
   El servidor (materialesPrevisualizarImport / materialesImportarMasivo) hace todo el análisis: la pantalla
   solo manda el archivo y las opciones, así lo que se ve en la vista previa es exactamente lo que se guarda. */
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useCapa } from '../navegacion';   /* ux-navegacion-v1 */

const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const fmtUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const msg = (e) => (e && e.message ? e.message : String(e || 'Error'));
const CAMPOS = [
  { k: 'modelo', t: 'Modelo', req: true },
  { k: 'marca', t: 'Marca', req: true },
  { k: 'descripcion', t: 'Descripción', req: true },
  { k: 'costo', t: 'Costo / Su precio', req: true },
  { k: 'claveSat', t: 'Clave SAT (Código fiscal)', req: false },
  { k: 'unidad', t: 'Unidad', req: false },
  { k: 'categoria', t: 'Categoría', req: false },
];
const MAX_BYTES = 10 * 1024 * 1024;   /* el servidor acepta 15 MB de JSON; en base64 el archivo crece un tercio */
const ACCION = { nuevo: 'Nuevo', actualizar: 'Actualizar', omitido: 'Omitido', error: 'Error' };

function leerBase64(file) {
  return new Promise((ok, mal) => {
    const fr = new FileReader();
    fr.onload = () => { const s = String(fr.result || ''); ok(s.slice(s.indexOf(',') + 1)); };
    fr.onerror = () => mal(new Error('No pude leer el archivo.'));
    fr.readAsDataURL(file);
  });
}
function letra(i) { let s = ''; i++; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }

export default function ImportarCatalogo({ token, unidades, proveedores, onCerrar, onImportado }) {
  const [archivo, setArchivo] = useState(null);         /* { nombre, base64, bytes } */
  const [op, setOp] = useState(null);                   /* opciones que se mandan al servidor */
  const [prev, setPrev] = useState(null);               /* respuesta de la vista previa */
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [fase, setFase] = useState('config');           /* config | importando | listo */
  const [resumen, setResumen] = useState(null);
  const [verErrores, setVerErrores] = useState(false);
  const [seg, setSeg] = useState(0);
  const pide = useRef(0);
  useCapa('imp', true, { nivel: 5, cerrar: () => { if (fase !== 'importando') onCerrar(); } });
  const inputRef = useRef(null);

  /* vista previa: al elegir archivo (op = null → el servidor detecta todo) y cada vez que cambian las opciones */
  async function previsualizar(arch, opciones) {
    const n = ++pide.current;
    setCargando(true); setError('');
    try {
      const r = await api('materialesPrevisualizarImport', token, { nombre: arch.nombre, base64: arch.base64 }, opciones || {});
      if (n !== pide.current) return;
      setPrev(r);
      if (opciones && !opciones.mapeo) setOp((o) => ({ ...o, mapeo: r.mapeo }));   /* cambió el renglón de encabezados: columnas detectadas de nuevo */
      if (!opciones) {
        setOp({
          mapeo: r.mapeo, filaEncabezado: r.filaEncabezado, proveedor: r.proveedor, moneda: r.moneda,
          tipoCambio: r.moneda === 'USD' && r.tipoCambio ? String(r.tipoCambio) : '', unidad: r.unidad, marcaFija: '',
          actualizarExistentes: true, actualizarDescripcion: false, modoPrecio: 'costo', margenPct: '',
        });
      }
    } catch (e) { if (n === pide.current) { setError(msg(e)); if (!opciones) setPrev(null); } }
    if (n === pide.current) setCargando(false);
  }
  useEffect(() => {
    if (!archivo || !op) return undefined;
    const t = setTimeout(() => previsualizar(archivo, op), 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [op]);
  useEffect(() => {
    if (fase !== 'importando') return undefined;
    const t0 = Date.now(); const iv = setInterval(() => setSeg(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(iv);
  }, [fase]);

  async function elegir(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    setError(''); setPrev(null); setOp(null); setResumen(null); setFase('config');
    if (!/\.(xlsx|xlsm|csv|txt)$/i.test(f.name)) { setError(/\.xls$/i.test(f.name) ? 'El formato .xls (Excel 97-2003) no se puede leer. Ábrelo en Excel y guárdalo como .xlsx o .csv.' : 'El archivo debe ser .xlsx o .csv.'); return; }
    if (f.size > MAX_BYTES) { setError('El archivo pesa ' + (f.size / 1048576).toFixed(1) + ' MB; el máximo es 10 MB. Guárdalo como .csv o pártelo en varios.'); return; }
    try {
      const a = { nombre: f.name, base64: await leerBase64(f), bytes: f.size };
      setArchivo(a);
      previsualizar(a, null);
    } catch (er) { setError(msg(er)); }
  }
  const cambia = (k) => (e) => { const v = e && e.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e; setOp((o) => ({ ...o, [k]: v })); };
  const cambiaMapeo = (k) => (e) => { const v = Number(e.target.value); setOp((o) => ({ ...o, mapeo: { ...(o.mapeo || (prev && prev.mapeo) || {}), [k]: v } })); };

  async function confirmar() {
    if (!archivo || !op || !prev) return;
    setFase('importando'); setSeg(0); setError('');
    try {
      const r = await api('materialesImportarMasivo', token, { nombre: archivo.nombre, base64: archivo.base64 }, op);
      setResumen(r); setFase('listo');
      if (onImportado) onImportado(r.productos || null);
    } catch (e) { setError(msg(e)); setFase('config'); }
  }

  const c = prev ? prev.cuenta : null;
  const aImportar = c ? c.nuevos + c.actualizar : 0;
  const faltas = prev ? prev.faltas : [];
  const usd = op && op.moneda === 'USD';
  const listos = !!(prev && op && !cargando && !faltas.length && aImportar > 0);
  const opsCol = prev ? [{ v: -1, t: '— No viene en el archivo —' }].concat(prev.columnas.map((col) => ({ v: col.i, t: letra(col.i) + ' · ' + col.nombre + (col.ejemplo ? '  (ej. ' + col.ejemplo + ')' : '') }))) : [];
  const unis = (unidades && unidades.length ? unidades : ['PIEZA']);

  return (
    <div className="ovVinc impx" onClick={(e) => { if (e.target === e.currentTarget && fase !== 'importando') onCerrar(); }}>
      <div className="ovVincCard impxCard" role="dialog" aria-modal="true" aria-label="Importar Excel">
        <div className="impxHd">
          <div><b>Importar Excel</b><span className="impxSub">Carga masiva de listas de precios (.xlsx / .csv)</span></div>
          <button className="x" type="button" disabled={fase === 'importando'} onClick={onCerrar}>✕</button>
        </div>

        <div className="impxBody">
          {fase === 'listo' && resumen ? (
            <div className="impxFin">
              <div className="check">✓</div>
              <h3>Importación terminada</h3>
              <div className="impxCifras">
                <div className="cifra nuevo"><b>{resumen.nuevos}</b>Nuevos</div>
                <div className="cifra act"><b>{resumen.actualizados}</b>Actualizados</div>
                <div className="cifra omi"><b>{resumen.omitidos + resumen.errores}</b>Omitidos / errores</div>
              </div>
              {resumen.nuevos > 0 && <p className="impxNota">Folios nuevos: <b>{resumen.primerId}</b>{resumen.ultimoId !== resumen.primerId && <> a <b>{resumen.ultimoId}</b></>}</p>}
              {resumen.detalleErrores && resumen.detalleErrores.length > 0 && (
                <details className="impxErrs"><summary>Ver renglones omitidos ({resumen.detalleErrores.length}{resumen.omitidos + resumen.errores > resumen.detalleErrores.length ? ' de ' + (resumen.omitidos + resumen.errores) : ''})</summary>
                  <ul>{resumen.detalleErrores.map((x) => <li key={x.fila}><b>Fila {x.fila}</b>{x.modelo ? ' · ' + x.modelo : ''}: {x.motivo}</li>)}</ul>
                </details>)}
            </div>
          ) : (<>
            <section className="impxPaso">
              <div className="impxN">1</div>
              <div className="impxCont">
                <label className="impxTit">Archivo</label>
                <div className="impxArch">
                  <input ref={inputRef} type="file" accept=".xlsx,.xlsm,.csv,.txt" onChange={elegir} disabled={fase === 'importando'} />
                  {archivo && <span className="impxArchInfo">{archivo.nombre} · {(archivo.bytes / 1024).toFixed(0)} KB{prev && prev.hoja ? ' · hoja «' + prev.hoja + '»' : ''}</span>}
                  {prev && <span className={'impxFormato' + (prev.formato === 'SYSCOM' ? ' sys' : '')}>{prev.formato === 'SYSCOM' ? 'Formato SYSCOM detectado' : 'Otro proveedor: revisa las columnas'}</span>}
                </div>
              </div>
            </section>

            {prev && op && (
              <section className="impxPaso">
                <div className="impxN">2</div>
                <div className="impxCont">
                  <label className="impxTit">Columnas y opciones</label>
                  <div className="impxGrid">
                    {CAMPOS.map((f) => (
                      <div className="field" key={f.k}>
                        <label>{f.t}{!f.req && <span className="opt"> · opcional</span>}</label>
                        <select value={(op.mapeo || prev.mapeo)[f.k]} onChange={cambiaMapeo(f.k)}>
                          {opsCol.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}
                        </select>
                      </div>
                    ))}
                    <div className="field">
                      <label>Renglón de encabezados</label>
                      <input type="number" min="1" value={Number(op.filaEncabezado) + 1} onChange={(e) => { const v = Math.max(1, Number(e.target.value) || 1) - 1; setOp((o) => ({ ...o, filaEncabezado: v, mapeo: undefined })); }} />
                    </div>
                  </div>
                  <div className="impxGrid">
                    <div className="field"><label>Proveedor</label>
                      <input type="text" list="impxProv" placeholder="Ej. SYSCOM" value={op.proveedor} onChange={cambia('proveedor')} />
                      <datalist id="impxProv">{(proveedores || []).map((p) => <option key={p} value={p} />)}</datalist>
                    </div>
                    <div className="field"><label>Moneda de la lista</label>
                      <select value={op.moneda} onChange={cambia('moneda')}><option value="USD">USD (dólares)</option><option value="MXN">MXN (pesos)</option></select>
                    </div>
                    {usd && <div className="field"><label>Tipo de cambio <span className="opt">· el catálogo está en pesos</span></label>
                      <input type="text" inputMode="decimal" placeholder="Ej. 18.25" value={op.tipoCambio} onChange={cambia('tipoCambio')} />
                    </div>}
                    <div className="field"><label>Unidad por defecto <span className="opt">· nuevos</span></label>
                      <select value={op.unidad} onChange={cambia('unidad')}>{unis.map((u) => <option key={u} value={u}>{u}</option>)}</select>
                    </div>
                    {(op.mapeo || prev.mapeo).marca < 0 && <div className="field"><label>Marca fija <span className="opt">· si el archivo no trae marca</span></label>
                      <input type="text" placeholder="Ej. UBIQUITI" value={op.marcaFija} onChange={cambia('marcaFija')} />
                    </div>}
                  </div>
                  <div className="impxChecks">
                    <label className="mChk"><input type="checkbox" checked={op.actualizarExistentes} onChange={cambia('actualizarExistentes')} />Actualizar los productos que ya existen (misma marca y modelo)</label>
                    <label className={'mChk' + (op.actualizarExistentes ? '' : ' off')}><input type="checkbox" disabled={!op.actualizarExistentes} checked={op.actualizarDescripcion} onChange={cambia('actualizarDescripcion')} />También reemplazar su descripción por la del archivo</label>
                    <div className="impxPrecio">
                      <label className="mChk"><input type="radio" name="impxPrecio" checked={op.modoPrecio === 'costo'} onChange={() => setOp((o) => ({ ...o, modoPrecio: 'costo' }))} />Solo actualizar el costo</label>
                      <label className="mChk"><input type="radio" name="impxPrecio" checked={op.modoPrecio === 'margen'} onChange={() => setOp((o) => ({ ...o, modoPrecio: 'margen' }))} />Recalcular el precio con utilidad de</label>
                      <input className="impxPct" type="text" inputMode="decimal" placeholder="35" disabled={op.modoPrecio !== 'margen'} value={op.margenPct} onChange={cambia('margenPct')} /><span>%</span>
                    </div>
                    {op.modoPrecio === 'margen' && <div className="impxNota">Se escribe ese % de utilidad en cada producto importado y su precio pasa a calcularse del costo (se quita el precio de lista fijo que tuviera).</div>}
                  </div>
                </div>
              </section>
            )}

            {prev && (
              <section className="impxPaso">
                <div className="impxN">3</div>
                <div className="impxCont">
                  <label className="impxTit">Vista previa {cargando && <span className="impxMini">actualizando…</span>}</label>
                  <div className="impxCifras">
                    <div className="cifra nuevo"><b>{c.nuevos}</b>Nuevos</div>
                    <div className="cifra act"><b>{c.actualizar}</b>A actualizar</div>
                    <div className="cifra omi"><b>{c.omitidos + c.errores}</b>Omitidos / errores</div>
                    <div className="cifra tot"><b>{c.total}</b>Renglones</div>
                  </div>
                  {faltas.length > 0 && <div className="impxFaltas">{faltas.map((f) => <div key={f}>⚠️ {f}</div>)}</div>}
                  <div className="impxTabla">
                    <table>
                      <thead><tr><th>Fila</th><th>Acción</th><th>Marca</th><th>Modelo</th><th>Descripción (ya sin el modelo)</th><th className="num">Costo archivo</th><th className="num">Costo MXN</th><th>Clave SAT</th></tr></thead>
                      <tbody>
                        {prev.muestra.map((x) => (
                          <tr key={x.fila} className={'acc-' + x.accion}>
                            <td>{x.fila}</td>
                            <td><span className={'impxTag ' + x.accion}>{ACCION[x.accion] || x.accion}</span>{x.id && <div className="impxMini">{x.id}</div>}</td>
                            <td>{x.marca}</td>
                            <td className="mono">{x.modelo}</td>
                            <td>
                              <div>{x.descripcion}</div>
                              {x.descripcionOriginal && x.descripcionOriginal.toUpperCase() !== x.descripcion && <div className="impxOrig">{x.descripcionOriginal}</div>}
                              {x.cambios && <div className="impxMini">Cambia: {x.cambios.join(', ')}{x.accion === 'actualizar' && !op?.actualizarDescripcion && x.descripcionActual ? ' · se queda «' + x.descripcionActual + '»' : ''}</div>}
                              {x.motivo && <div className={'impxMotivo ' + x.accion}>{x.motivo}</div>}
                            </td>
                            <td className="num">{x.costoArchivo == null ? '—' : (usd ? fmtUsd.format(x.costoArchivo) : fmt.format(x.costoArchivo))}</td>
                            <td className="num">{x.costo == null ? '—' : fmt.format(x.costo)}{x.costoAnterior != null && x.costoAnterior !== x.costo && <div className="impxMini">antes {fmt.format(x.costoAnterior)}</div>}</td>
                            <td className="mono">{x.claveSat || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {prev.errores && prev.errores.length > 0 && (
                    <div className="impxErrs">
                      <button type="button" className="impxLink" onClick={() => setVerErrores((v) => !v)}>{verErrores ? 'Ocultar' : 'Ver'} todos los omitidos / errores ({c.omitidos + c.errores})</button>
                      {verErrores && <ul>{prev.errores.map((x) => <li key={x.fila}><b>Fila {x.fila}</b>{x.modelo ? ' · ' + x.modelo : ''}: {x.motivo}</li>)}{c.omitidos + c.errores > prev.errores.length && <li>… y {c.omitidos + c.errores - prev.errores.length} más</li>}</ul>}
                    </div>
                  )}
                </div>
              </section>
            )}
          </>)}
          {error && <div className="impxError" role="alert">{error}</div>}
        </div>

        <div className="impxPie">
          {fase === 'listo' ? (
            <button type="button" className="btn2 pri" onClick={onCerrar}>Cerrar</button>
          ) : fase === 'importando' ? (
            <div className="impxProg"><div className="spin" /><span>Importando {aImportar} producto{aImportar === 1 ? '' : 's'}… {seg > 0 ? seg + ' s' : ''}</span><div className="impxBarra"><i /></div></div>
          ) : (<>
            <button type="button" className="vincBtn" onClick={onCerrar}>Cancelar</button>
            <button type="button" className="btn2 pri" disabled={!listos} onClick={confirmar}>
              {prev ? 'Confirmar importación' + (aImportar ? ' (' + c.nuevos + ' nuevos, ' + c.actualizar + ' a actualizar)' : '') : 'Confirmar importación'}
            </button>
          </>)}
        </div>
      </div>
    </div>
  );
}
