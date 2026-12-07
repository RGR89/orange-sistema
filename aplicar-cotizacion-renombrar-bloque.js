/* aplicar-cotizacion-renombrar-bloque.js — Cotización: se puede cambiar el nombre de un bloque (CCTV, REDES, MANO DE OBRA…).
 *  - Clic en el nombre del bloque ("◆ CCTV") → se vuelve un campo de texto. Enter o salir del campo = guarda; Esc = cancela.
 *  - Se guarda en MAYÚSCULAS (igual que al crear el bloque). Vacío = conserva el nombre anterior.
 *  - Si ya existe otro bloque con ese nombre, avisa y no lo cambia.
 *  - Solo cambia el nombre: partidas y totales quedan igual. Marca la cotización como "sin guardar" (hay que dar Guardar).
 * Solo cambia public/cotizacion.html (pantalla). No toca el servidor, la base ni el PDF. Idempotente.
 *   node aplicar-cotizacion-renombrar-bloque.js [carpeta-del-servidor]      (sin pm2 restart; Ctrl+F5)
 * Respaldo: public/cotizacion.html.backup-renbloque-<sello>.  Aborta SIN escribir y lista todo lo que no coincida.
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'cotizacion.html');
if (!fs.existsSync(f)) { console.error('FALTA ' + f); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
const MARCA = 'renombrar-bloque-v1';
if (s.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }

const A_CSS = '  .bcab .bn{font-weight:800;font-size:12.5px;letter-spacing:.02em}\n';
const A_SPAN = `'<div class="bcab"><span class="bn">◆ '+esc(b.nombre)+'</span>' +`;
const A_DEL = 'function delblk(bi){ bloques.splice(bi,1); render(); }\n';

const N_CSS = '  /* ' + MARCA + ' */\n' +
  '  .bcab .bn{cursor:text;border-radius:6px;padding:2px 5px;margin:-2px -5px}\n' +
  '  .bcab .bn:hover{background:var(--sup);box-shadow:inset 0 0 0 1px var(--linea)}\n' +
  '  .bcab .bn input{font:inherit;letter-spacing:inherit;text-transform:uppercase;width:210px;max-width:46vw;padding:2px 6px;' +
  'border:1px solid var(--naranja,#f97316);border-radius:6px;background:var(--sup);color:var(--texto);outline:none}\n';
const N_SPAN = `'<div class="bcab"><span class="bn" title="Clic para cambiar el nombre del bloque" onclick="renBlk('+bi+',this)">◆ '+esc(b.nombre)+'</span>' +`;
const N_JS = '/* ' + MARCA + ' */\n' +
  'function renBlk(bi,el){\n' +
  '  if (el.querySelector("input")) return;\n' +
  '  var ant = bloques[bi].nombre, listo = false;\n' +
  '  var inp = document.createElement("input");\n' +
  '  inp.type = "text"; inp.value = ant; inp.maxLength = 60;\n' +
  '  el.textContent = "◆ "; el.appendChild(inp); inp.focus(); inp.select();\n' +
  '  function fin(guardar){\n' +
  '    if (listo) return; listo = true;\n' +
  '    if (guardar) {\n' +
  '      var n = (inp.value || "").trim().replace(/\\s+/g, " ").toUpperCase();\n' +
  '      if (n && n !== ant) {\n' +
  '        var otro = bloques.some(function(b, i){ return i !== bi && String(b.nombre).toUpperCase() === n; });\n' +
  '        if (otro) alert("Ya hay un bloque llamado " + n + ". Usa otro nombre.");\n' +
  '        else bloques[bi].nombre = n;\n' +
  '      }\n' +
  '    }\n' +
  '    render(); try { pintaSinGuardar(); } catch (e) {}\n' +
  '  }\n' +
  '  inp.addEventListener("keydown", function(e){\n' +
  '    if (e.key === "Enter") { e.preventDefault(); fin(true); }\n' +
  '    else if (e.key === "Escape") { e.preventDefault(); fin(false); }\n' +
  '  });\n' +
  '  inp.addEventListener("blur", function(){ fin(true); });\n' +
  '}\n';

const errores = [];
const cuenta = (t) => s.split(t).length - 1;
[['CSS .bcab .bn', A_CSS], ['span del nombre del bloque', A_SPAN], ['función delblk', A_DEL]].forEach(([n, t]) => {
  const c = cuenta(t); if (c !== 1) errores.push(n + ': aparece ' + c + ' veces (debe ser 1)');
});
['function render(', 'function pintaSinGuardar(', 'bloques.push({ nombre:n.toUpperCase()'].forEach(t => { if (!s.includes(t)) errores.push('no encuentro "' + t + '" en cotizacion.html'); });
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }

const nuevo = s.replace(A_CSS, () => A_CSS + N_CSS).replace(A_SPAN, () => N_SPAN).replace(A_DEL, () => A_DEL + N_JS);
/* Revisión de sintaxis: todos los <script> sin src deben compilar. */
const vm = require('vm');
const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g; let m, i = 0;
while ((m = re.exec(nuevo))) { i++; try { new vm.Script(m[1]); } catch (e) { console.error('ABORTO (no se escribió nada): error de sintaxis en <script> #' + i + ': ' + e.message); process.exit(1); } }

const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-renbloque-' + sello);
fs.writeFileSync(f, nuevo);
console.log('APLICADO en public/cotizacion.html. Respaldo: cotizacion.html.backup-renbloque-' + sello + '\nRecarga con Ctrl+F5 (no hace falta pm2 restart).');
