/* ═══════════ Columnas ordenables — orden-columnas-v1 ═══════════
   Un clic en el encabezado ordena ascendente (▲), el segundo descendente (▼) y el tercero regresa al orden de siempre.
   Al abrir la pantalla no hay columna elegida: se ve el orden que manda el servidor.

     const ord = useOrden();
     const filas = ord.aplica(lista, { folio: (r) => r.id, fecha: [(r) => r.fecha, 'fecha'], total: [(r) => r.total, 'num'] });
     <Th o={ord} k="fecha" className="ocultaChico">Fecha</Th>

   Tipos: texto (sin acentos ni mayúsculas, y «COT-9» antes que «COT-10»), 'num' y 'fecha'.
   Los vacíos quedan siempre al final; los empates conservan el orden de siempre. */
import { useCallback, useMemo, useState } from 'react';
import './Orden.css';

const TEXTO = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

function aNumero(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}
/* AAAA-MM-DD o DD/MM/AAAA, con hora opcional → número que crece con el tiempo */
function aFecha(v) {
  const s = String(v == null ? '' : v).trim();
  let a, m, d;
  let p = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (p) [, a, m, d] = p;
  else {
    p = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s);
    if (!p) return null;
    [, d, m, a] = p; if (a.length === 2) a = '20' + a;
  }
  const h = /[T ](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s) || [];
  return Date.UTC(+a, +m - 1, +d, +(h[1] || 0), +(h[2] || 0), +(h[3] || 0));
}
const aTexto = (v) => { const s = String(v == null ? '' : v).trim(); return s && s !== '—' ? s : null; };

export function ordenaLista(lista, columnas, k, dir) {
  const def = k && columnas[k];
  if (!def) return lista;
  const [lee, tipo] = Array.isArray(def) ? def : [def, 'texto'];
  const pasa = tipo === 'num' ? aNumero : tipo === 'fecha' ? aFecha : aTexto;
  const compara = tipo === 'num' || tipo === 'fecha' ? (a, b) => a - b : TEXTO.compare;
  return lista.map((r) => ({ r, v: pasa(lee(r)) }))
    .sort((a, b) => (a.v === null || b.v === null ? (a.v === null) - (b.v === null) : dir * compara(a.v, b.v)))
    .map((x) => x.r);
}

export function useOrden() {
  const [{ k, dir }, set] = useState({ k: '', dir: 1 });
  const toca = useCallback((c) => set((o) => (o.k !== c ? { k: c, dir: 1 } : o.dir === 1 ? { k: c, dir: -1 } : { k: '', dir: 1 })), []);
  const limpia = useCallback(() => set({ k: '', dir: 1 }), []);
  return useMemo(() => ({ k, dir, toca, limpia, aplica: (lista, columnas) => ordenaLista(lista, columnas, k, dir) }), [k, dir, toca, limpia]);
}

/* «Comprado contra cotizado»: porcentaje comprado; lo comprado sin cotizar va después de cualquier porcentaje */
export function avanceDe(cotizado, comprado) {
  const c = Number(cotizado) || 0, r = Number(comprado) || 0;
  return c > 0 ? r / c : r > 0 ? 1e9 + r : null;
}

const sigue = (o, k) => (o.k !== k ? 'Ordenar' : o.dir === 1 ? 'Ordenar al revés' : 'Volver al orden normal');
/* sin ordenar se ven las dos flechas tenues (así se nota que la columna se puede ordenar); ordenada, solo la que aplica */
const Flecha = ({ o, k }) => (o.k === k
  ? <span className="odFl on" aria-hidden="true">{o.dir === -1 ? '▼' : '▲'}</span>
  : <span className="odFl" aria-hidden="true"><i>▲</i><i>▼</i></span>);

export function Th({ o, k, children, ...resto }) {
  const on = o.k === k;
  return (
    <th {...resto} aria-sort={on ? (o.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={'odOrd' + (on ? ' on' : '')} onClick={() => o.toca(k)} title={sigue(o, k)}>{children}<Flecha o={o} k={k} /></button>
    </th>
  );
}

/* Para listas sin tabla (Catálogo de productos): los mismos botones en una fila */
export function BarraOrden({ o, columnas }) {
  return (
    <div className="odBarraOrd" role="group" aria-label="Ordenar por">
      <span>Ordenar:</span>
      {columnas.map(([k, t]) => (
        <button key={k} type="button" className={'odOrd' + (o.k === k ? ' on' : '')} aria-pressed={o.k === k} onClick={() => o.toca(k)} title={sigue(o, k)}>{t}<Flecha o={o} k={k} /></button>
      ))}
    </div>
  );
}
