/* ═══════════ Navegación de la SPA — ux-navegacion-v1 ═══════════
   Sincroniza las vistas internas de cada módulo (detalle, pestañas, ventanas) con el historial del navegador, para que
   «Atrás» (o deslizar en el celular) regrese a la vista anterior DENTRO del módulo, y avisa si hay cambios sin guardar.

   Cómo funciona: cada vista interna abierta es una "capa". Las capas abiertas se guardan en location.state.capas, una
   entrada del historial por capa. La pantalla solo declara qué tiene abierto:

     useCapa('cot', cotId, { nivel: 1, url: '?id=' + cotId, cerrar: volverLista, reabrir: abrirCot });

   - valor vacío (null/''/false) = capa cerrada.  - Atrás llama a cerrar().  - Adelante llama a reabrir(valor), si hay.
   - Si la pantalla cierra la capa con su propio botón, el historial se regresa solo (no quedan entradas muertas).
   - nivel ordena las capas: 1 detalle · 2 pestaña · 3 ventana o formulario · 4 ventana sobre ventana.

     useSinGuardar(hayCambios, { capa: 'cot' });      avisa al salir del módulo, al cerrar esa capa y al recargar
     if (!(await puedeSalir('cot'))) return;          para los botones Volver / Cancelar / ✕ de la propia pantalla */
import { useEffect, useRef, useState } from 'react';
import { useBlocker, useLocation } from 'react-router-dom';
import './Seguridad.css';

export const BASE = '/app';
let R = null;                      /* el router (App.jsx lo entrega con iniciaNavegacion) */
let turno = 0;
const capas = new Map();           /* id → { tipo, clave, nivel, orden, ruta, opc } abiertas en pantalla */
const tipos = new Map();           /* tipo → opc ref de las pantallas montadas, abiertas o no (para «Adelante») */
const sucios = new Map();          /* id → { capa, nota } con cambios sin guardar */
let propio = false;                /* el cambio de historial lo está haciendo este archivo */
let trabajando = false, otraVez = false, reloj = null;
let espera = null;                 /* { clave, hasta }: capa que se está reabriendo con «Adelante» */
let llego = null;                  /* resuelve cuando el navegador terminó un history.go propio */

const ruta = (loc) => { const p = loc.pathname; return p.startsWith(BASE) ? (p.slice(BASE.length) || '/') : p; };
const capasDe = (loc) => (loc && loc.state && Array.isArray(loc.state.capas) ? loc.state.capas : []);
const tipoDe = (clave) => clave.slice(0, clave.indexOf(':'));
const valorDe = (clave) => clave.slice(clave.indexOf(':') + 1);
const abiertas = () => Array.from(capas.values()).filter((c) => c.ruta === ruta(R.state.location)).sort((a, b) => a.nivel - b.nivel || a.orden - b.orden);
function comun(a, b) { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; }

export function iniciaNavegacion(router) {
  R = router;
  let antes = router.state.location;
  router.subscribe((s) => {
    if (s.location === antes) return;
    const previa = antes; antes = s.location;
    if (llego) { const f = llego; llego = null; f(); }
    if (propio) return;
    if (ruta(previa) !== ruta(s.location)) { espera = null; return; }   /* otro módulo: la pantalla nueva abre lo suyo */
    externo(s.location);
  });
}

/* El usuario se movió por el historial (Atrás / Adelante) o volvió a tocar el módulo en el menú */
function externo(loc) {
  const L = capasDe(loc), D = abiertas(), n = comun(L, D.map((c) => c.clave));
  const sobra = L[n], cambia = sobra && D[n] && tipoDe(sobra) === D[n].tipo;
  const re = sobra && tipos.get(tipoDe(sobra));
  const puede = re && re.current.reabrir;
  D.slice(n + (cambia && puede ? 1 : 0)).reverse().forEach((c) => { if (c.opc.current.cerrar) c.opc.current.cerrar(); });
  if (puede) { espera = { clave: sobra, hasta: Date.now() + 15000 }; re.current.reabrir(valorDe(sobra)); }
  programa(80);
}

function programa(ms = 0) {
  const aqui = ruta(R.state.location);
  clearTimeout(reloj);
  reloj = setTimeout(() => { if (ruta(R.state.location) === aqui) concilia(); }, ms);   /* si ya cambió de módulo, no toca nada */
}
/* Para la pantalla: ya terminó de cargar (o no se pudo abrir lo pedido); el historial se ajusta a lo que se ve */
export function ajustaHistorial() { espera = null; programa(60); }

const regresa = (n) => new Promise((res) => {
  const t = setTimeout(() => { llego = null; res(false); }, 900);
  llego = () => { clearTimeout(t); res(true); };
  window.history.go(-n);
});

/* Deja el historial igual a lo que está abierto en pantalla */
async function concilia() {
  if (!R) return;
  if (trabajando) { otraVez = true; return; }
  trabajando = true;
  try {
    for (let i = 0; i < 12; i++) {
      const loc = R.state.location, L = capasDe(loc), A = abiertas(), D = A.map((c) => c.clave), n = comun(L, D);
      if (n === L.length && n === D.length) break;
      if (espera) {
        if (D.includes(espera.clave) || Date.now() > espera.hasta) espera = null;
        else if (L[n] === espera.clave && !D[n]) break;
        else espera = null;
      }
      propio = true;
      const aqui = ruta(loc);
      const limpio = { ...(loc.state || {}) }; delete limpio.capas;
      const ve = (k, replace, search) => R.navigate({ pathname: aqui, search }, { replace, state: { ...limpio, capas: D.slice(0, k) } });
      const busca = (c, otra) => (c.opc.current.url != null ? c.opc.current.url : otra);
      if (n === L.length) {
        if (!n && loc.search) await ve(0, true, '');          /* debajo del detalle queda la lista limpia */
        await ve(n + 1, false, busca(A[n], n ? loc.search : ''));
      } else if (n === L.length - 1 && D.length > n) {
        await ve(n + 1, true, busca(A[n], loc.search));       /* misma capa con otro valor (otra pestaña, folio nuevo) */
      } else if (!(await regresa(Math.max(1, L.length - Math.max(n, Math.min(D.length, L.length - 1)))))) {
        await ve(n, true, n ? loc.search : '');
      }
      propio = false;
    }
  } finally {
    propio = false; trabajando = false;
    if (otraVez) { otraVez = false; programa(); }
  }
}

/* Para cerrar sesión: va a una ruta sin preguntar y sin dejar capas */
export async function vaSinPreguntar(a) {
  propio = true;
  try { await R.navigate(a, { replace: true, state: null }); } finally { propio = false; }
}

export function useCapa(tipo, valor, opc) {
  const ref = useRef(opc);
  useEffect(() => { ref.current = opc; });
  const clave = valor || valor === 0 ? tipo + ':' + (valor === true ? '1' : valor) : '';
  const nivel = opc.nivel || 3;
  useEffect(() => { tipos.set(tipo, ref); return () => { if (tipos.get(tipo) === ref) tipos.delete(tipo); }; }, [tipo]);
  useEffect(() => {
    if (!clave || !R) return undefined;
    const id = ++turno;
    capas.set(id, { tipo, clave, nivel, orden: id, ruta: ruta(R.state.location), opc: ref });
    programa();
    return () => {
      const c = capas.get(id); capas.delete(id);
      if (c.ruta === ruta(R.state.location)) programa();   /* se cerró aquí mismo, no por cambiar de módulo */
    };
  }, [tipo, clave, nivel]);
}

/* Valor con que se quedó una capa en el historial (para reabrir la pestaña al recargar o al volver de otro módulo) */
export function capaGuardada(tipo) {
  const c = R && capasDe(R.state.location).find((x) => tipoDe(x) === tipo);
  return c ? valorDe(c) : '';
}

/* ═══════════ Filtro pedido desde otra pantalla — tablero-clic-v1 ═══════════
   /app/proyectos?filtro=abierto abre la lista ya filtrada. También acepta una lista exacta de registros en
   state.lista = { t: 'Falta por comprar', ids: [...] }. Al elegir otro filtro a mano se llama a quitaFiltroUrl(), para que
   al recargar no regrese el anterior. */
export function useFiltroUrl(pon) {
  const f = new URLSearchParams(useLocation().search).get('filtro') || '';
  const ref = useRef(pon);
  useEffect(() => { ref.current = pon; });
  useEffect(() => { if (f) ref.current(f); }, [f]);
}
export async function quitaFiltroUrl() {
  const loc = R.state.location, q = new URLSearchParams(loc.search), st = { ...(loc.state || {}) };
  if (!q.has('filtro') && !st.lista) return;
  q.delete('filtro'); delete st.lista;
  const s = q.toString();
  propio = true;
  try { await R.navigate({ pathname: ruta(loc), search: s ? '?' + s : '' }, { replace: true, state: st }); } finally { propio = false; }
}

/* ═══════════ Cambios sin guardar ═══════════ */
export function useSinGuardar(hay, { capa = '', nota = '' } = {}) {
  useEffect(() => {
    if (!hay) return undefined;
    const id = ++turno;
    sucios.set(id, { capa, nota });
    return () => { sucios.delete(id); };
  }, [hay, capa, nota]);
}
let pideAviso = null;
/* ¿Se puede cerrar? Sin cambios: sí. Con cambios: pregunta. capa vacía = todo el módulo. */
export function puedeSalir(capa = '') {
  const s = Array.from(sucios.values()).filter((x) => !capa || x.capa === capa);
  if (!s.length || !pideAviso) return Promise.resolve(true);
  return new Promise((res) => pideAviso({ nota: s[0].nota, res }));
}

function pierde(actual, siguiente) {
  if (propio || !sucios.size) return [];
  const todos = Array.from(sucios.values());
  if (ruta(actual) !== ruta(siguiente)) return todos;
  const L = capasDe(siguiente), D = abiertas(), n = comun(L, D.map((c) => c.clave));
  const cierra = D.slice(n).map((c) => c.tipo);
  return todos.filter((x) => x.capa && cierra.includes(x.capa));
}

/* Va una sola vez, dentro del router: pregunta antes de salir del módulo, de dar Atrás o de recargar */
export function GuardiaCambios() {
  const [aviso, setAviso] = useState(null);
  const bloqueo = useBlocker(({ currentLocation, nextLocation }) => pierde(currentLocation, nextLocation).length > 0);
  useEffect(() => {
    pideAviso = setAviso;
    const antes = (e) => { if (!sucios.size) return undefined; e.preventDefault(); e.returnValue = ''; return ''; };
    window.addEventListener('beforeunload', antes);
    return () => { pideAviso = null; window.removeEventListener('beforeunload', antes); };
  }, []);
  const bloqueado = bloqueo.state === 'blocked';
  if (!bloqueado && !aviso) return null;
  const nota = bloqueado ? (Array.from(sucios.values())[0] || {}).nota : aviso.nota;
  const responde = (sale) => {
    if (bloqueado) { if (sale) bloqueo.proceed(); else bloqueo.reset(); return; }
    setAviso(null); aviso.res(sale);
  };
  return (
    <div className="odSeg" onClick={(e) => { if (e.target === e.currentTarget) responde(false); }}>
      <div className="caja" role="alertdialog" aria-modal="true" aria-labelledby="odSegSale" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); responde(false); } }}>
        <h3 id="odSegSale">Tienes cambios sin guardar, ¿seguro que quieres salir?</h3>
        <p>{nota || 'Si sales ahora, lo que escribiste se pierde.'}</p>
        <div className="botones">
          <button type="button" className="b sec" onClick={() => responde(true)}>Salir sin guardar</button>
          <button type="button" className="b pri" autoFocus onClick={() => responde(false)}>Seguir editando</button>
        </div>
      </div>
    </div>
  );
}
