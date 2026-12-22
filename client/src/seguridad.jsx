/* ═══════════ Anti-accidentes — eliminar-seguro-v1 ═══════════
   - <ModalBorrar/>: ventana para eliminaciones críticas. El botón rojo se habilita hasta escribir BORRAR (da igual
     mayúsculas o minúsculas). También para administradores.
   - <MenuMas/>: menú «⋯» de los renglones, para que Eliminar no quede pegado a Duplicar. Se dibuja fuera de la tabla
     (portal) para que el scroll de la lista no lo corte. */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCapa } from './navegacion';
import './Seguridad.css';

const PALABRA = 'BORRAR';

/* motivo: { etiqueta, obligatorio } · onConfirmar(motivo) puede regresar una promesa; si falla, el error se ve aquí */
export function ModalBorrar({ titulo, children, boton = 'Eliminar', motivo, onConfirmar, onCerrar }) {
  const [txt, setTxt] = useState('');
  const [mot, setMot] = useState('');
  const [err, setErr] = useState('');
  const [enviando, setEnviando] = useState(false);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  const id = useId();
  const listo = txt.trim().toUpperCase() === PALABRA && !(motivo && motivo.obligatorio && !mot.trim());
  const cierra = () => { if (!enviando) onCerrar(); };
  useCapa('borrar', true, { nivel: 9, cerrar: cierra });   /* «Atrás» cierra esta ventana, no la pantalla */
  async function confirma() {
    if (!listo || enviando) return;
    setEnviando(true); setErr('');
    try { await onConfirmar(mot.trim()); } catch (e) { if (vivo.current) setErr((e && e.message) || String(e || 'Error')); }
    if (vivo.current) setEnviando(false);
  }
  return createPortal(
    <div className="odSeg" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) cierra(); }}>
      <form className="caja" role="alertdialog" aria-modal="true" aria-labelledby={id + 't'}
        onSubmit={(e) => { e.preventDefault(); confirma(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); cierra(); } }}>
        <h3 id={id + 't'}>{titulo}</h3>
        <div className="detalle">{children}</div>
        {motivo && (
          <>
            <label htmlFor={id + 'm'}>{motivo.etiqueta}</label>
            <textarea id={id + 'm'} rows={2} value={mot} disabled={enviando} onChange={(e) => setMot(e.target.value.toUpperCase())} />
          </>
        )}
        <label htmlFor={id + 'b'}>Para confirmar, escribe <b className="palabra">{PALABRA}</b></label>
        <input id={id + 'b'} type="text" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder={PALABRA}
          value={txt} disabled={enviando} onChange={(e) => setTxt(e.target.value)} />
        {err && <div className="err" role="alert">{err}</div>}
        <div className="botones">
          <button type="button" className="b sec" disabled={enviando} onClick={cierra}>Cancelar</button>
          <button type="submit" className="b mal" disabled={!listo || enviando}>{enviando ? 'Un momento…' : boton}</button>
        </div>
      </form>
    </div>, document.body);
}

/* opciones: [{ t: texto, ic: ícono opcional, mal: true = rojo, on: función }] (las vacías se ignoran) */
export function MenuMas({ opciones, titulo = 'Más acciones' }) {
  const ops = opciones.filter(Boolean);
  const [pos, setPos] = useState(null);
  const btn = useRef(null), caja = useRef(null);
  const cierra = (foco) => { setPos(null); if (foco && btn.current) btn.current.focus(); };
  function abre(e) {
    e.stopPropagation();
    if (pos) { cierra(); return; }
    const r = btn.current.getBoundingClientRect();
    setPos({ der: Math.max(8, document.documentElement.clientWidth - r.right), arr: r.bottom + 4, btnArr: r.top });
  }
  /* si no cabe hacia abajo, se abre hacia arriba */
  useLayoutEffect(() => {
    if (!pos || !caja.current) return;
    const al = caja.current.offsetHeight;
    if (pos.arr + al > window.innerHeight - 8 && pos.btnArr - al - 4 > 8) caja.current.style.top = (pos.btnArr - al - 4) + 'px';
    const b = caja.current.querySelector('button'); if (b) b.focus({ preventScroll: true });
  }, [pos]);
  useEffect(() => {
    if (!pos) return undefined;
    const fuera = (e) => { if (!(caja.current && caja.current.contains(e.target)) && !(btn.current && btn.current.contains(e.target))) setPos(null); };
    const mueve = () => setPos(null);
    document.addEventListener('pointerdown', fuera); window.addEventListener('scroll', mueve, true); window.addEventListener('resize', mueve);
    return () => { document.removeEventListener('pointerdown', fuera); window.removeEventListener('scroll', mueve, true); window.removeEventListener('resize', mueve); };
  }, [pos]);
  function tecla(e) {
    if (e.key === 'Escape') { e.stopPropagation(); cierra(true); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const bs = Array.from(caja.current.querySelectorAll('button')), i = bs.indexOf(document.activeElement);
    bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length].focus();
  }
  if (!ops.length) return null;
  return (
    <>
      <button ref={btn} type="button" className="odMas" title={titulo} aria-label={titulo} aria-haspopup="menu" aria-expanded={!!pos} onClick={abre}>⋯</button>
      {pos && createPortal(
        <div ref={caja} className="odMasMenu" role="menu" style={{ top: pos.arr, right: pos.der }} onClick={(e) => e.stopPropagation()} onKeyDown={tecla}>
          {ops.map((o) => (
            <button key={o.t} type="button" role="menuitem" className={o.mal ? 'mal' : ''} onClick={() => { cierra(); o.on(); }}>{o.ic}{o.t}</button>
          ))}
        </div>, document.body)}
    </>
  );
}
