/* BÚSQUEDA PREDICTIVA en todo el sistema.
 *   · public/predictivo.js: convierte las listas desplegables largas en un cuadro con autocompletado
 *     (la <select> original sigue guardando el valor, el código de cada pantalla no cambia).
 *   · Fuerza el autocompletado en: Almacén (responsable, proyecto, cliente, proveedor, y los selectores
 *     de cada renglón), Reportes (técnico, dirección, proyecto), Calendario (cliente, técnico).
 *   · Los buscadores de texto (Clientes, Proveedores, Personal, Proyectos, Consultas, Inventario, Almacén,
 *     Reportes) ahora ignoran los acentos: "camara" encuentra "Cámara".
 * Edita IN SITU, es idempotente y, si un fragmento no se encuentra, NO escribe nada.
 *
 *   node aplicar-predictivo.js [carpeta-del-servidor]   (por defecto: .)
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');
const PREDICTIVO_JS = "/* ═══════════ Búsqueda predictiva · Orange Domotics ═══════════\n * Convierte las listas desplegables LARGAS en un cuadro con autocompletado:\n * al escribir van apareciendo las coincidencias (sin importar acentos ni\n * mayúsculas). La <select> original NO se quita: se oculta y sigue siendo la\n * que guarda el valor, así que el código de cada pantalla (select.value,\n * onchange, selectedIndex…) funciona igual que antes.\n *\n *   · Se activa sola en listas con 8 opciones o más.\n *   · <select data-pred>    → se activa siempre, aunque tenga pocas opciones.\n *   · <select data-nopred>  → nunca.\n * También agrega String.prototype.sa(): minúsculas SIN acentos, para que los\n * filtros de texto de cada pantalla encuentren \"Camara\" al escribir \"cámara\". */\n(function () {\n  if (window.__predictivo) return; window.__predictivo = true;\n  var MIN = 8, MAX = 8;\n  if (!String.prototype.sa) {\n    Object.defineProperty(String.prototype, 'sa', { value: function () {\n      return this.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();\n    }, configurable: true });\n  }\n  var norm = function (t) { return String(t == null ? '' : t).sa(); };\n  var esc = function (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;'); };\n\n  var css = document.createElement('style');\n  css.textContent =\n    '.pred-src{position:absolute!important;opacity:0!important;pointer-events:none!important;width:1px!important;height:1px!important;margin:0!important;padding:0!important;border:0!important;overflow:hidden!important;clip:rect(0,0,0,0)!important}' +\n    '.pred-wrap{position:relative;display:block;width:100%}' +\n    '.pred-in{width:100%;box-sizing:border-box;text-overflow:ellipsis}' +\n    '.pred-in.pred-ok{border-color:var(--verde,#16a34a)!important}' +\n    '.pred-lista{position:fixed;z-index:100000;max-height:260px;overflow-y:auto;background:var(--sup,#fff);color:var(--texto,#16191c);' +\n    'border:1px solid var(--linea,#e6e9ed);border-radius:10px;box-shadow:0 12px 32px rgba(16,19,22,.18);font-family:inherit}' +\n    '.pred-lista[hidden]{display:none}' +\n    '.pred-lista button{display:block;width:100%;text-align:left;font-family:inherit;font-size:13.5px;color:inherit;background:none;border:none;' +\n    'border-bottom:1px solid var(--linea,#e6e9ed);padding:9px 12px;cursor:pointer;line-height:1.35}' +\n    '.pred-lista button:last-child{border-bottom:none}' +\n    '.pred-lista button:hover,.pred-lista button.act{background:var(--naranja-suave,#FFF6EC)}' +\n    '.pred-lista b{color:var(--naranja-d,#E0710B);font-weight:800}' +\n    '.pred-lista .sin{padding:10px 12px;font-size:12.5px;color:var(--texto-3,#8b929c)}';\n  document.head.appendChild(css);\n\n  var lista = document.createElement('div'); lista.className = 'pred-lista'; lista.hidden = true;\n  document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(lista); });\n  if (document.body) document.body.appendChild(lista);\n  var activo = null;                                   // combo que tiene la lista abierta\n  function cierra() { lista.hidden = true; lista.innerHTML = ''; activo = null; }\n  window.addEventListener('resize', cierra);\n  window.addEventListener('scroll', function (e) { if (activo && !lista.contains(e.target)) cierra(); }, true);\n\n  var dValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');\n  var dIdx = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');\n\n  function mejora(sel) {\n    if (sel.__pred || sel.multiple || sel.hasAttribute('data-nopred')) return;\n    if (!sel.hasAttribute('data-pred') && sel.options.length < MIN) return;\n    sel.__pred = true;\n    var wrap = document.createElement('span'); wrap.className = 'pred-wrap';\n    var inp = document.createElement('input');\n    inp.type = 'text'; inp.className = 'pred-in'; inp.autocomplete = 'off'; inp.spellcheck = false;\n    inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list');\n    var cs = getComputedStyle(sel);\n    ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'borderTopWidth', 'borderTopStyle', 'borderTopColor',\n     'borderRadius', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'height', 'minHeight', 'marginTop', 'marginBottom']\n      .forEach(function (p) { try { if (cs[p]) inp.style[p] = cs[p]; } catch (e) {} });\n    inp.style.borderStyle = cs.borderTopStyle === 'none' ? 'solid' : cs.borderTopStyle;\n    inp.style.borderWidth = cs.borderTopWidth === '0px' ? '1px' : cs.borderTopWidth;\n    inp.style.marginTop = '0'; inp.style.marginBottom = '0';\n    if (cs.marginBottom && cs.marginBottom !== '0px') wrap.style.marginBottom = cs.marginBottom;\n    sel.parentNode.insertBefore(wrap, sel);\n    wrap.appendChild(inp); wrap.appendChild(sel);\n    sel.classList.add('pred-src'); sel.tabIndex = -1;\n\n    var primera = sel.options[0] && sel.options[0].value === '' ? sel.options[0].text : '';\n    inp.placeholder = primera || 'Escribe para buscar…';\n    function texto() { var o = sel.options[sel.selectedIndex]; return o && o.value !== '' ? o.text : ''; }\n    function sync() {\n      inp.value = texto(); inp.classList.toggle('pred-ok', !!inp.value);\n      inp.disabled = sel.disabled;\n      var p0 = sel.options[0] && sel.options[0].value === '' ? sel.options[0].text : '';\n      inp.placeholder = p0 || 'Escribe para buscar…';\n      wrap.style.display = getComputedStyle(sel).display === 'none' ? 'none' : '';\n    }\n    Object.defineProperty(sel, 'value', { configurable: true, get: function () { return dValue.get.call(sel); },\n      set: function (v) { dValue.set.call(sel, v); sync(); } });\n    Object.defineProperty(sel, 'selectedIndex', { configurable: true, get: function () { return dIdx.get.call(sel); },\n      set: function (v) { dIdx.set.call(sel, v); sync(); } });\n    sel.focus = function () { inp.focus(); };\n    sel.addEventListener('change', sync);\n    new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'style', 'class', 'hidden'] });\n\n    function elige(o) {\n      var cambio = dValue.get.call(sel) !== o.value;\n      dValue.set.call(sel, o.value); sync(); cierra();\n      if (cambio) sel.dispatchEvent(new Event('change', { bubbles: true }));\n    }\n    function pinta() {\n      var txt = inp.value.trim(), q = norm(txt);\n      if (!q) { cierra(); return; }\n      var m = [].filter.call(sel.options, function (o) { return o.value !== '' && !o.disabled && norm(o.text).indexOf(q) >= 0; });\n      var tot = m.length; m = m.slice(0, MAX);\n      activo = inp; lista.hidden = false;\n      var r = inp.getBoundingClientRect();\n      lista.style.left = r.left + 'px'; lista.style.width = Math.max(r.width, 200) + 'px';\n      var abajo = window.innerHeight - r.bottom, alto = Math.min(260, 40 + 38 * Math.max(1, m.length));\n      if (abajo < alto && r.top > abajo) { lista.style.top = ''; lista.style.bottom = (window.innerHeight - r.top + 4) + 'px'; }\n      else { lista.style.bottom = ''; lista.style.top = (r.bottom + 4) + 'px'; }\n      if (!tot) { lista.innerHTML = '<div class=\"sin\">Sin coincidencias</div>'; return; }\n      lista.innerHTML = m.map(function (o, i) {\n        var t = o.text, k = norm(t).indexOf(q);\n        var rot = k < 0 ? esc(t) : esc(t.slice(0, k)) + '<b>' + esc(t.slice(k, k + q.length)) + '</b>' + esc(t.slice(k + q.length));\n        return '<button type=\"button\" class=\"' + (i === 0 ? 'act' : '') + '\" data-i=\"' + o.index + '\">' + rot + '</button>';\n      }).join('') + (tot > MAX ? '<div class=\"sin\">' + (tot - MAX) + ' más: sigue escribiendo para acotar.</div>' : '');\n    }\n    lista.addEventListener('mousedown', function (e) {\n      if (activo !== inp) return;\n      var b = e.target.closest && e.target.closest('button'); if (!b) return;\n      e.preventDefault(); elige(sel.options[+b.dataset.i]);\n    });\n    inp.addEventListener('input', pinta);\n    inp.addEventListener('focus', function () { inp.select(); });\n    inp.addEventListener('keydown', function (e) {\n      if (e.key === 'Escape') { sync(); cierra(); return; }\n      if (lista.hidden || activo !== inp) return;\n      var bs = [].slice.call(lista.querySelectorAll('button')); if (!bs.length) return;\n      var i = bs.findIndex(function (b) { return b.classList.contains('act'); });\n      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {\n        e.preventDefault(); if (i >= 0) bs[i].classList.remove('act');\n        i = (i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length;\n        bs[i].classList.add('act'); bs[i].scrollIntoView({ block: 'nearest' });\n      } else if (e.key === 'Enter') { e.preventDefault(); elige(sel.options[+(bs[i >= 0 ? i : 0].dataset.i)]); }\n    });\n    inp.addEventListener('blur', function () {\n      cierra();\n      if (!inp.value.trim()) {                     // borró el texto → vuelve a \"sin selección\" si esa opción existe\n        var vacia = [].filter.call(sel.options, function (o) { return o.value === ''; })[0];\n        if (vacia && dValue.get.call(sel) !== '') { dValue.set.call(sel, ''); sync(); sel.dispatchEvent(new Event('change', { bubbles: true })); return; }\n      }\n      sync();                                       // lo escrito sin elegir se descarta\n    });\n    sync();\n  }\n\n  var pendiente = false;\n  function barre(raiz) {\n    (raiz || document).querySelectorAll('select').forEach(mejora);\n  }\n  function programa() {\n    if (pendiente) return; pendiente = true;\n    requestAnimationFrame(function () { pendiente = false; barre(); });\n  }\n  function inicia() {\n    barre();\n    new MutationObserver(programa).observe(document.documentElement, { childList: true, subtree: true });\n  }\n  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicia); else inicia();\n})();\n";

const sa = s => s.replace(/\.toLowerCase\(\)/g, '.sa()');
const TAG = '<script src="/predictivo.js"></script>\n';
const CAMBIOS = {
  'public/almacen.html': [
    ['<select id="usr"></select>', '<select id="usr" data-pred></select>'],
    ['<select id="proyecto"></select>', '<select id="proyecto" data-pred></select>'],
    ['<select id="cli"></select>', '<select id="cli" data-pred></select>'],
    ['<select id="prov"></select>', '<select id="prov" data-pred></select>'],
    ["'<select onchange=\"setL(' + i + ',\\'idProveedor\\'", "'<select data-pred onchange=\"setL(' + i + ',\\'idProveedor\\'"],
    ["<td data-rot=\"Cliente\"><select onchange=\"setL(' + i + ',\\'idCliente\\'", "<td data-rot=\"Cliente\"><select data-pred onchange=\"setL(' + i + ',\\'idCliente\\'"],
    ...[ "var term = this.value.trim().toLowerCase();",
         "return (m.nombre||'').toLowerCase().indexOf(term)>=0 || (m.codigo||'').toLowerCase().indexOf(term)>=0;",
         ["return (x.nombre||'').toLowerCase().indexOf(termino.toLowerCase()) >= 0;", 2],
         ":'').toLowerCase().trim();", "p.nombre.toLowerCase().indexOf(q)>=0" ].map(x => Array.isArray(x) ? [x[0], sa(x[0]), x[1]] : [x, sa(x)])
  ],
  'public/calendario.html': [
    ['<select id="evCliente">', '<select id="evCliente" data-pred>'],
    ['<select id="evTecnico">', '<select id="evTecnico" data-pred>']
  ],
  'public/reportes.html': [
    ['<select id="tec"></select>', '<select id="tec" data-pred></select>'],
    ['<select id="dirSel" onchange="onDir()" style="margin-bottom:7px">', '<select id="dirSel" data-pred onchange="onDir()" style="margin-bottom:7px">'],
    ['<select id="proyecto" onchange="onProyecto()">', '<select id="proyecto" data-pred onchange="onProyecto()">'],
    ...[ "q = q.toLowerCase().trim();",
         "busq:(c.nombre||'').toLowerCase() + ' ' + (c.tipo||'').toLowerCase() }",
         ["busq:(m.nombre||'').toLowerCase() + ' ' + (m.codigo||'').toLowerCase() });", 2] ].map(x => Array.isArray(x) ? [x[0], sa(x[0]), x[1]] : [x, sa(x)])
  ],
  ...Object.fromEntries(['clientes', 'proveedores', 'personal'].map(p => ['public/' + p + '.html', [
    "var q = $('q').value.toLowerCase().trim();", ".filter(Boolean).join(' ').toLowerCase().indexOf(q) >= 0;"].map(x => [x, sa(x)])])),
  'public/proyectos.html': ["var q = $('q').value.toLowerCase().trim();",
    "[p.id, p.nombre, p.cliente, p.responsable, p.estatus].join(' ').toLowerCase().indexOf(q) >= 0;"].map(x => [x, sa(x)]),
  'public/consultas.html': ["var s = S(), q = $('q').value.toLowerCase().trim();", "return s.texto(r).toLowerCase().indexOf(q) >= 0;"].map(x => [x, sa(x)]),
  'public/inventario.html': ["var q = $('q').value.toLowerCase().trim();", "(m.nombre || '').toLowerCase().indexOf(q) >= 0 ||",
    "String(m.codigo || '').toLowerCase().indexOf(q) >= 0 ||", "(m.categoria || '').toLowerCase().indexOf(q) >= 0;"].map(x => [x, sa(x), 2])
};
/* consultas.html: el arreglo anterior de .map devolvió pares planos; normalizamos */
for (const k of Object.keys(CAMBIOS)) {
  if (CAMBIOS[k].length && !Array.isArray(CAMBIOS[k][0])) CAMBIOS[k] = [CAMBIOS[k]];
}
const PAGINAS_SCRIPT = Object.keys(CAMBIOS);

const cuenta = (t, s) => t.split(s).length - 1;
const plan = [];
for (const rel of PAGINAS_SCRIPT) {
  const ruta = path.join(base, rel);
  if (!fs.existsSync(ruta)) { console.error('FALTA el archivo ' + ruta); process.exit(1); }
  let t = fs.readFileSync(ruta, 'utf8'), hubo = false;
  const crlf = t.includes('\r\n'); if (crlf) t = t.replace(/\r\n/g, '\n');
  for (const [viejo, nuevo, esperado] of CAMBIOS[rel]) {
    const n = cuenta(t, viejo), quiero = esperado || 1;
    if (n === 0 && cuenta(t, nuevo) >= 1) continue;                 // ya aplicado
    if (n !== quiero) { console.error(`ABORTO: en ${rel} el fragmento aparece ${n} veces (debe ser ${quiero}):\n${viejo}`); process.exit(1); }
    t = t.split(viejo).join(nuevo); hubo = true;
  }
  if (!t.includes('/predictivo.js')) {
    if (cuenta(t, '</head>') !== 1) { console.error('ABORTO: no encuentro </head> (una sola vez) en ' + rel); process.exit(1); }
    t = t.replace('</head>', () => TAG + '</head>'); hubo = true;
  }
  plan.push([ruta, crlf ? t.replace(/\n/g, '\r\n') : t, hubo]);
}
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
for (const [ruta, texto, hubo] of plan) {
  if (!hubo) { console.log('sin cambios (ya aplicado): ' + ruta); continue; }
  fs.copyFileSync(ruta, ruta + '.backup-predictivo-' + sello);
  fs.writeFileSync(ruta, texto);
  console.log('parchado: ' + ruta);
}
const rutaJs = path.join(base, 'public/predictivo.js');
if (fs.existsSync(rutaJs) && fs.readFileSync(rutaJs, 'utf8') === PREDICTIVO_JS) console.log('sin cambios (ya aplicado): ' + rutaJs);
else { if (fs.existsSync(rutaJs)) fs.copyFileSync(rutaJs, rutaJs + '.backup-predictivo-' + sello); fs.writeFileSync(rutaJs, PREDICTIVO_JS); console.log('escrito:  ' + rutaJs); }
