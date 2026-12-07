/* aplicar-predictivo-abrir-lista.js — Desplegables con búsqueda (Categoría, Proveedor, Cliente, Responsable, Proyecto…):
 * al hacer clic en la flecha ▾ (o con la tecla ↓) se abre la lista COMPLETA, con la opción actual resaltada; clic en una opción la elige;
 * otro clic en la flecha la cierra. Escribir para buscar sigue igual que antes. El cursor cambia a "mano" sobre la flecha.
 * Solo cambia public/predictivo.js.   node aplicar-predictivo-abrir-lista.js [carpeta-del-servidor]    (sin pm2 restart; Ctrl+F5)
 * Respaldo: public/predictivo.js.backup-predabrir-<sello>. Aborta sin escribir si algo no coincide. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'predictivo.js');
if (!fs.existsSync(f)) { console.error('ABORTO (no se escribió nada):\n - FALTA ' + f); process.exit(1); }
let J = fs.readFileSync(f, 'utf8');
const MARCA = 'predictivo-abrir-lista-v1';
if (J.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
const cambios = [
 [ "    function pinta() {\n      var txt = inp.value.trim(), q = norm(txt);\n      if (!q) { cierra(); return; }\n",
   "    function pinta(todo) {   /* " + MARCA + " */\n      todo = todo === true;\n      var txt = inp.value.trim(), q = todo ? '' : norm(txt);\n      if (!q && !todo) { cierra(); return; }\n" ],
 [ "var tot = m.length; m = m.slice(0, MAX);", "var tot = m.length; if (!todo) m = m.slice(0, MAX);" ],
 [ "var rot = k < 0 ? esc(t)", "var rot = (k < 0 || !q) ? esc(t)" ],
 [ "'<button type=\"button\" class=\"' + (i === 0 ? 'act' : '') + '\" data-i=\"'",
   "'<button type=\"button\" class=\"' + ((todo && dValue.get.call(sel) !== '' ? o.value === dValue.get.call(sel) : i === 0) ? 'act' : '') + '\" data-i=\"'" ],
 [ "' más: sigue escribiendo para acotar.</div>' : '');\n    }\n",
   "' más: sigue escribiendo para acotar.</div>' : '');\n      var ya = lista.querySelector('button.act'); if (ya && todo) ya.scrollIntoView({ block: 'nearest' });\n    }\n" ],
 [ "    inp.addEventListener('input', pinta);\n",
   "    inp.addEventListener('input', function () { pinta(); });\n" +
   "    inp.addEventListener('mousedown', function (e) {\n" +
   "      if (inp.disabled) return;\n" +
   "      var r = inp.getBoundingClientRect(); if (e.clientX < r.right - 44) return;\n" +
   "      e.preventDefault(); if (document.activeElement !== inp) inp.focus();\n" +
   "      if (!lista.hidden && activo === inp) cierra(); else pinta(true);\n" +
   "    });\n" +
   "    inp.addEventListener('mousemove', function (e) { var r = inp.getBoundingClientRect(); inp.style.cursor = (e.clientX >= r.right - 44 && !inp.disabled) ? 'pointer' : ''; });\n" ],
 [ "    inp.addEventListener('blur', function () {\n      cierra();\n",
   "    inp.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown' && !inp.disabled && (lista.hidden || activo !== inp)) { e.preventDefault(); pinta(true); } });\n" +
   "    inp.addEventListener('blur', function () {\n      cierra();\n" ],
];
const errores = [];
cambios.forEach(([a], i) => { const n = J.split(a).length - 1; if (n !== 1) errores.push('anclaje #' + (i + 1) + ' aparece ' + n + ' veces (debe ser 1): ' + JSON.stringify(a.slice(0, 60))); });
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ') + '\n(predictivo.js no es la versión esperada)'); process.exit(1); }
let J2 = J; cambios.forEach(([a, b]) => { J2 = J2.replace(a, () => b); });
try { new vm.Script(J2); } catch (e) { console.error('ABORTO (no se escribió nada):\n - predictivo.js quedaría con error de sintaxis: ' + e.message); process.exit(1); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-predabrir-' + sello);
fs.writeFileSync(f, J2);
console.log('APLICADO. Respaldo: public/predictivo.js.backup-predabrir-' + sello + '\nAhora Ctrl+F5 en el navegador (no hace falta pm2 restart).');
