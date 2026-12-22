/* ═══════════ Etiquetas de Órdenes de Entrada (etiquetas-entradas-v1) ═══════════
   Ventana para imprimir etiquetas adhesivas de 100 × 50 mm de una orden de entrada:
   partidas con casilla (todas marcadas) y copias por partida, vista previa con el mismo acomodo que imprime
   el servidor, impresión directa (ZPL por la red, puerto 9100) o PDF de respaldo (una página de 100 × 50 mm
   por etiqueta), etiqueta de prueba y datos de la impresora (IP, puerto, dpi, codificación, ajuste).
   Se usa desde Almacén (al registrar una entrada y con el botón 🏷 Etiquetas) y desde Consultas › Entradas.
   Props: token, orden (folio; vacío = pide el folio), onCerrar. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import './EtiquetasEntrada.css';
import { useCapa } from '../navegacion';   /* ux-navegacion-v1 */

const msg = (e) => (e && e.message ? e.message : String(e || 'Error'));

/* Dibujo de la etiqueta en SVG (unidades = mm). El texto de ZPL/PDF se coloca por arriba de la letra;
   en SVG se coloca por la línea base: el PDF la deja en y + 0.66 de la altura (ascendente de Helvetica 0.718 − 0.06). */
export function DibujoEtiqueta({ dibujo, className }) {
  return (
    <svg className={className} viewBox="0 0 100 50" role="img" aria-label="Vista previa de la etiqueta">
      <rect x="0" y="0" width="100" height="50" rx="1.6" fill="#fff" />
      {(dibujo || []).map((e, i) => (e.t === 'linea'
        ? <rect key={i} x={e.x} y={e.y} width={e.w} height={e.grosor} fill="#111" />
        : <text key={i} x={e.centro ? e.x + e.w / 2 : e.x} y={e.y + e.h * 0.66} fontSize={e.h}
            fontFamily="Helvetica, Arial, sans-serif" fontWeight={e.negrita ? 700 : 400}
            textAnchor={e.centro ? 'middle' : 'start'} fill="#111">{e.txt}</text>))}
    </svg>
  );
}

function b64aBlobUrl(b64) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([arr], { type: 'application/pdf' }));
}

export default function EtiquetasEntrada({ token, orden, onCerrar }) {
  const [folio, setFolio] = useState(orden || '');
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [sel, setSel] = useState({});            /* id → { on, copias } */
  const [vista, setVista] = useState('');         /* id de la partida en la vista previa */
  const [ocupado, setOcupado] = useState('');     /* 'zpl' | 'pdf' | 'pzpl' | 'ppdf' | 'cfg' */
  const [aviso, setAviso] = useState(null);       /* { texto, mal } */
  const [pdf, setPdf] = useState(null);           /* { url, nombre, n } */
  const [cfg, setCfg] = useState(null);
  const [verCfg, setVerCfg] = useState(false);
  const [form, setForm] = useState({ ip: '', puerto: '', dpi: '203', codificacion: 'utf8', ajusteX: '', ajusteY: '' });
  const urlRef = useRef('');
  useCapa('etq', true, { nivel: 5, cerrar: () => { if (!ocupado) onCerrar(); } });

  const avisa = useCallback((texto, mal = true) => setAviso({ texto, mal }), []);

  /* El PDF anterior se libera al generar otro y al cerrar */
  const ponPdf = useCallback((p) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = p ? p.url : '';
    setPdf(p);
  }, []);
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !ocupado) onCerrar(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [ocupado, onCerrar]);

  const leeCfg = useCallback(() => api('etqConfig', token).then((c) => {
    setCfg(c);
    setForm({
      ip: c.origen.ip === 'sistema' ? c.ip : '', puerto: c.origen.puerto === 'sistema' ? String(c.puerto) : '',
      dpi: String(c.dpi), codificacion: c.codificacion,
      ajusteX: c.ajusteX ? String(c.ajusteX) : '', ajusteY: c.ajusteY ? String(c.ajusteY) : '',
    });
    return c;
  }), [token]);

  const cargar = useCallback((f) => {
    const fol = String(f || '').trim().toUpperCase();
    if (!fol) { avisa('Escribe el folio de la orden de entrada (ej. OE-0123).'); return; }
    setCargando(true); setAviso(null); ponPdf(null);
    api('etqOrden', token, fol).then((d) => {
      setDatos(d); setFolio(d.orden);
      const s = {}; d.partidas.forEach((p) => { s[p.id] = { on: true, copias: p.copias }; });
      setSel(s); setVista(d.partidas.length ? d.partidas[0].id : '');
      setCargando(false);
    }, (e) => { setCargando(false); setDatos(null); avisa(msg(e)); });
  }, [token, avisa, ponPdf]);

  useEffect(() => {
    leeCfg().catch((e) => avisa(msg(e)));
    if (orden) cargar(orden);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const partidas = datos ? datos.partidas : [];
  const elegidas = partidas.filter((p) => sel[p.id] && sel[p.id].on && Number(sel[p.id].copias) > 0);
  const total = elegidas.reduce((s, p) => s + Math.floor(Number(sel[p.id].copias) || 0), 0);
  const todas = partidas.length > 0 && partidas.every((p) => sel[p.id] && sel[p.id].on);
  const pVista = partidas.find((p) => p.id === vista) || elegidas[0] || partidas[0];
  const hayImpresora = !!(cfg && cfg.ip);
  const maxC = (datos && datos.maxCopias) || 100;

  function marca(id, on) {
    setSel((s) => ({ ...s, [id]: { on, copias: on && !(Number(s[id].copias) > 0) ? 1 : s[id].copias } }));
  }
  function copias(id, v) {
    const t = String(v).replace(/[^0-9]/g, '').slice(0, 3);
    setSel((s) => ({ ...s, [id]: { on: t === '' ? s[id].on : Number(t) > 0, copias: t } }));
  }
  function todasONinguna() {
    const on = !todas;
    setSel((s) => { const n = { ...s }; partidas.forEach((p) => { n[p.id] = { on, copias: on && !(Number(s[p.id].copias) > 0) ? 1 : s[p.id].copias }; }); return n; });
  }

  async function imprimir(salida) {
    if (!datos) return;
    if (!total) { avisa('Marca al menos una partida con 1 copia o más.'); return; }
    const exceso = elegidas.find((p) => Number(sel[p.id].copias) > maxC);
    if (exceso) { avisa('Máximo ' + maxC + ' copias por partida.'); return; }
    if (salida === 'zpl' && !hayImpresora) { avisa('Todavía no hay impresora configurada. Usa "Impresora" para poner su IP, o genera el PDF.'); setVerCfg(true); return; }
    setOcupado(salida); setAviso(null);
    try {
      const r = await api('etqImprimir', token, datos.orden, elegidas.map((p) => ({ id: p.id, copias: Math.floor(Number(sel[p.id].copias)) })), salida);
      if (salida === 'pdf') { ponPdf({ url: b64aBlobUrl(r.base64), nombre: r.nombre, n: r.etiquetas }); avisa('PDF listo: ' + r.etiquetas + ' etiqueta' + (r.etiquetas === 1 ? '' : 's') + ' de 100 × 50 mm.', false); }
      else avisa('Se mandaron ' + r.etiquetas + ' etiqueta' + (r.etiquetas === 1 ? '' : 's') + ' a la impresora (' + r.destino + ').', false);
    } catch (e) { avisa(msg(e)); }
    setOcupado('');
  }

  async function prueba(salida) {
    if (salida === 'zpl' && !hayImpresora) { avisa('Primero guarda la IP de la impresora.'); return; }
    setOcupado(salida === 'pdf' ? 'ppdf' : 'pzpl'); setAviso(null);
    try {
      const r = await api('etqPrueba', token, salida);
      if (salida === 'pdf') { ponPdf({ url: b64aBlobUrl(r.base64), nombre: r.nombre, n: 1 }); avisa('PDF de prueba listo.', false); }
      else avisa('Etiqueta de prueba enviada a ' + r.destino + '. Revisa que el texto quede centrado en la etiqueta y que los acentos salgan bien.', false);
    } catch (e) { avisa(msg(e)); }
    setOcupado('');
  }

  async function guardarCfg() {
    setOcupado('cfg'); setAviso(null);
    try {
      await api('etqGuardarConfig', token, form);
      await leeCfg();
      avisa('Impresora guardada.', false);
    } catch (e) { avisa(msg(e)); }
    setOcupado('');
  }

  const origenTxt = (o) => (o === '.env' ? 'del .env' : (o === 'sistema' ? '' : 'por omisión'));
  const f = (k) => (e) => { const v = e.target.value; setForm((x) => ({ ...x, [k]: v })); };

  return (
    <div className="etqm" onClick={(e) => { if (e.target === e.currentTarget && !ocupado) onCerrar(); }}>
      <div className="etqm-caja" role="dialog" aria-modal="true" aria-labelledby="etqm-tit">
        <div className="etqm-cab">
          <div>
            <div id="etqm-tit" className="etqm-tit">🏷 Imprimir etiquetas{datos ? ' · ' + datos.orden : ''}</div>
            <div className="etqm-sub">Etiqueta adhesiva 100 × 50 mm · {hayImpresora ? 'Impresora ' + cfg.ip + ':' + cfg.puerto + ' · ' + cfg.dpi + ' dpi' : 'sin impresora configurada (puedes generar el PDF)'}</div>
          </div>
          <button type="button" className="etqm-x" onClick={onCerrar} disabled={!!ocupado} aria-label="Cerrar">×</button>
        </div>

        <div className="etqm-cuerpo">
          {!orden && (
            <form className="etqm-buscar" onSubmit={(e) => { e.preventDefault(); cargar(folio); }}>
              <input type="text" value={folio} placeholder="Folio de la orden de entrada (ej. OE-0123)" autoFocus
                onChange={(e) => setFolio(e.target.value)} autoCapitalize="characters" />
              <button type="submit" className="etqm-btn sec" disabled={cargando}>{cargando ? 'Buscando…' : 'Buscar'}</button>
            </form>
          )}

          {cargando && orden && <div className="etqm-vacio">Cargando la orden…</div>}

          {datos && (<>
            {datos.anulada && <div className="etqm-nota mal">Esta orden está ANULADA. Puedes reimprimir, pero revisa que sea la correcta.</div>}
            <div className="etqm-dos">
              <div className="etqm-lista">
                <div className="etqm-lcab">
                  <label className="etqm-chk"><input type="checkbox" checked={todas} onChange={todasONinguna} /> Partidas ({partidas.length})</label>
                  <span>Copias</span>
                </div>
                {partidas.map((p) => {
                  const s = sel[p.id] || { on: false, copias: '' };
                  return (
                    <div key={p.id} className={'etqm-fila' + (s.on ? '' : ' off') + (pVista && pVista.id === p.id ? ' act' : '')} onClick={() => setVista(p.id)}>
                      <input type="checkbox" checked={s.on} onChange={(e) => marca(p.id, e.target.checked)} onClick={(e) => e.stopPropagation()} aria-label={'Imprimir ' + p.etq.marcaModelo} />
                      <div className="etqm-desc">
                        <b>{p.etq.marcaModelo}</b>
                        <span>{p.descripcion}{p.descripcion ? ' · ' : ''}{p.cantidad} {p.unidad}{p.etq.stock ? ' · STOCK' : ''}</span>
                      </div>
                      <input className="etqm-cop" type="text" inputMode="numeric" value={s.copias} onChange={(e) => copias(p.id, e.target.value)}
                        onClick={(e) => e.stopPropagation()} onFocus={() => setVista(p.id)} aria-label="Copias" />
                    </div>
                  );
                })}
              </div>
              <div className="etqm-prev">
                <div className="etqm-ptit">Vista previa{pVista ? '' : ''}</div>
                {pVista && <DibujoEtiqueta className="etqm-svg" dibujo={pVista.dibujo} />}
                <div className="etqm-pnota">Así sale cada etiqueta (la impresora usa su propia letra, un poco más angosta).</div>
                <div className="etqm-total"><b>{total}</b> etiqueta{total === 1 ? '' : 's'} en total</div>
              </div>
            </div>
          </>)}

          {aviso && <div className={'etqm-nota' + (aviso.mal ? ' mal' : ' ok')} role="alert">{aviso.texto}</div>}
          {pdf && <div className="etqm-pdf"><a className="etqm-btn pri" href={pdf.url} target="_blank" rel="noreferrer">📄 Abrir PDF ({pdf.n})</a>
            <a className="etqm-btn sec" href={pdf.url} download={pdf.nombre}>⬇ Descargar</a></div>}

          {verCfg && cfg && (
            <div className="etqm-cfg">
              <div className="etqm-ptit">Impresora de etiquetas</div>
              <div className="etqm-grid">
                <label>IP<input type="text" value={form.ip} placeholder={cfg.origen.ip === '.env' ? cfg.ip + ' (del .env)' : '192.168.88.50'} onChange={f('ip')} disabled={!cfg.puedeConfigurar} /></label>
                <label>Puerto<input type="text" inputMode="numeric" value={form.puerto} placeholder={String(cfg.puerto) + (origenTxt(cfg.origen.puerto) ? ' (' + origenTxt(cfg.origen.puerto) + ')' : '')} onChange={f('puerto')} disabled={!cfg.puedeConfigurar} /></label>
                <label>Resolución<select value={form.dpi} onChange={f('dpi')} disabled={!cfg.puedeConfigurar}><option value="203">203 dpi</option><option value="300">300 dpi</option></select></label>
                <label>Acentos (codificación)<select value={form.codificacion} onChange={f('codificacion')} disabled={!cfg.puedeConfigurar}><option value="utf8">UTF-8 (^CI28)</option><option value="cp1252">Windows-1252 (^CI27)</option></select></label>
                <label>Ajuste horizontal (mm)<input type="text" inputMode="decimal" value={form.ajusteX} placeholder="0" onChange={f('ajusteX')} disabled={!cfg.puedeConfigurar} /></label>
                <label>Ajuste vertical (mm)<input type="text" inputMode="decimal" value={form.ajusteY} placeholder="0" onChange={f('ajusteY')} disabled={!cfg.puedeConfigurar} /></label>
              </div>
              <div className="etqm-pnota">Vacío = lo que diga el .env (ETIQUETAS_IP, ETIQUETAS_PUERTO, ETIQUETAS_DPI). Los ajustes mueven todo el contenido (positivo = a la derecha / hacia abajo).{cfg.puedeConfigurar ? '' : ' Para cambiar estos datos necesitas Editar en Almacén.'}</div>
              <div className="etqm-acc">
                {cfg.puedeConfigurar && <button type="button" className="etqm-btn pri" onClick={guardarCfg} disabled={!!ocupado}>{ocupado === 'cfg' ? 'Guardando…' : 'Guardar'}</button>}
                <button type="button" className="etqm-btn sec" onClick={() => prueba('zpl')} disabled={!!ocupado}>{ocupado === 'pzpl' ? 'Enviando…' : '🖨 Etiqueta de prueba'}</button>
                <button type="button" className="etqm-btn sec" onClick={() => prueba('pdf')} disabled={!!ocupado}>{ocupado === 'ppdf' ? 'Generando…' : '📄 Prueba en PDF'}</button>
              </div>
            </div>
          )}
        </div>

        <div className="etqm-pie">
          <button type="button" className="etqm-btn lig" onClick={() => setVerCfg((v) => !v)} disabled={!cfg}>⚙ Impresora</button>
          <span className="etqm-esp" />
          <button type="button" className="etqm-btn sec" onClick={() => imprimir('pdf')} disabled={!datos || !total || !!ocupado}>{ocupado === 'pdf' ? 'Generando…' : '📄 PDF'}</button>
          <button type="button" className="etqm-btn pri" onClick={() => imprimir('zpl')} disabled={!datos || !total || !!ocupado}>{ocupado === 'zpl' ? 'Enviando…' : '🖨 Imprimir' + (total ? ' (' + total + ')' : '')}</button>
        </div>
      </div>
    </div>
  );
}
