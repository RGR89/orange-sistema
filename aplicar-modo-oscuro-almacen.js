/* Modo oscuro en las pantallas de captura de código de Almacén.
 * Causa: varias superficies tenían #fff fijo (hoja del producto con su campo "Código QR/barras",
 * pantalla de éxito, velo de "cargando", avisos) y el diálogo "¿Cuál es este código?" trae el blanco
 * escrito en el HTML. Solución: que usen las variables de color del tema (claro y oscuro).
 * Edita IN SITU, es idempotente y aborta sin escribir si un ancla no aparece una sola vez.
 *   node aplicar-modo-oscuro-almacen.js [carpeta-del-servidor]
 */
const fs = require('fs'), path = require('path');
const ruta = path.join(path.resolve(process.argv[2] || '.'), 'public/almacen.html');

const ANCLA_CSS = "  .btn:disabled{background:#d5d8dc;color:#767c85}\n";
const BLOQUE_CSS =
"  /* Superficies que faltaban en modo oscuro: hoja de producto/catálogo, pantalla de éxito, velo, avisos */\n" +
"  .sheet,.done{background:var(--sup);color:var(--texto)}\n" +
"  .done h2{color:var(--texto)}\n" +
"  .check{background:var(--sup-2)}\n" +
"  .overlay{background:color-mix(in srgb,var(--sup) 88%,transparent)}\n" +
"  .cta{background:linear-gradient(to top,var(--sup) 70%,transparent)}\n" +
"  .editbar,.prodinfo{background:var(--naranja-suave);border-color:var(--linea);color:var(--texto)}\n" +
"  .editbar{color:var(--naranja-d)}\n" +
"  .codebox button{background:var(--contraste)}\n";

const INI = "function mostrarListaVincular(", FIN = "function vincularCodigo(";
const REEMPLAZOS_MODAL = [
  ["background:#fff;border-radius:14px", "background:var(--sup);color:var(--texto);border-radius:14px"],
  ["#e6e9ed", "var(--linea)"],
  ["background:#f4f6f8;cursor:pointer;font-family:inherit;font-weight:600", "background:var(--sup-2);color:var(--texto);cursor:pointer;font-family:inherit;font-weight:600"],
  ["background:none;cursor:pointer;font-family:inherit;font-size:13px", "background:none;color:var(--texto);cursor:pointer;font-family:inherit;font-size:13px"],
  ["background:none;cursor:pointer;font-family:inherit\"", "background:none;color:var(--texto);cursor:pointer;font-family:inherit\""],
  ["color:#8b929c", "color:var(--texto-3)"]
];

if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
let t = fs.readFileSync(ruta, 'utf8');
const crlf = t.includes('\r\n'); if (crlf) t = t.replace(/\r\n/g, '\n');
const orig = t; let hubo = false;
const cuenta = (s, x) => s.split(x).length - 1;

// 1) CSS
if (!t.includes(BLOQUE_CSS)) {
  const c = cuenta(t, ANCLA_CSS);
  if (c !== 1) { console.error(`ABORTO: ancla CSS aparece ${c} veces (debe ser 1).`); process.exit(1); }
  t = t.replace(ANCLA_CSS, () => ANCLA_CSS + BLOQUE_CSS); hubo = true;
}
// 2) diálogo de vincular código (estilos en línea)
const i = t.indexOf(INI), j = t.indexOf(FIN);
if (i < 0 || j < i || cuenta(t, INI) !== 1) { console.error('ABORTO: no encuentro mostrarListaVincular una sola vez.'); process.exit(1); }
let fn = t.slice(i, j);
for (const [v, n] of REEMPLAZOS_MODAL) {
  if (fn.includes(n) && !fn.includes(v)) continue;           // ya aplicado
  if (!fn.includes(v)) { console.error('ABORTO: en el diálogo no aparece: ' + v); process.exit(1); }
  fn = fn.split(v).join(n); hubo = true;
}
t = t.slice(0, i) + fn + t.slice(j);

if (!hubo) { console.log('sin cambios (ya aplicado)'); process.exit(0); }
fs.copyFileSync(ruta, ruta + '.backup-oscuro-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12));
fs.writeFileSync(ruta, crlf ? t.replace(/\n/g, '\r\n') : t);
console.log('parchado: ' + ruta);
