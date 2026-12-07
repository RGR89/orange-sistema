/* ═══════════ Búsqueda predictiva · Orange Domotics ═══════════
 * Convierte las listas desplegables LARGAS en un cuadro con autocompletado:
 * al escribir van apareciendo las coincidencias (sin importar acentos ni
 * mayúsculas). La <select> original NO se quita: se oculta y sigue siendo la
 * que guarda el valor, así que el código de cada pantalla (select.value,
 * onchange, selectedIndex…) funciona igual que antes.
 *
 *   · Se activa sola en listas con 8 opciones o más.
 *   · <select data-pred>    → se activa siempre, aunque tenga pocas opciones.
 *   · <select data-nopred>  → nunca.
 * También agrega String.prototype.sa(): minúsculas SIN acentos, para que los
 * filtros de texto de cada pantalla encuentren "Camara" al escribir "cámara". */
(function () {
  if (window.__predictivo) return; window.__predictivo = true;
  var MIN = 8, MAX = 8;
  if (!String.prototype.sa) {
    Object.defineProperty(String.prototype, 'sa', { value: function () {
      return this.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    }, configurable: true });
  }
  var norm = function (t) { return String(t == null ? '' : t).sa(); };
  var esc = function (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };

  var css = document.createElement('style');
  css.textContent =
    '.pred-src{position:absolute!important;opacity:0!important;pointer-events:none!important;width:1px!important;height:1px!important;margin:0!important;padding:0!important;border:0!important;overflow:hidden!important;clip:rect(0,0,0,0)!important}' +
    '.pred-wrap{position:relative;display:block;width:100%}' +
    '.pred-in{width:100%;box-sizing:border-box;text-overflow:ellipsis}' +
    '/* predictivo-flecha-v1 */' +
    'html body input.pred-in{background-image:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'14\' height=\'9\' viewBox=\'0 0 14 9\'%3E%3Cpath d=\'M1.5 1.5l5.5 5.5 5.5-5.5\' fill=\'none\' stroke=\'%23666\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E")!important;background-repeat:no-repeat!important;background-position:right 14px center!important;background-size:14px 9px!important;padding-right:38px!important}' +
    'html[data-tema="oscuro"] body input.pred-in{background-image:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'14\' height=\'9\' viewBox=\'0 0 14 9\'%3E%3Cpath d=\'M1.5 1.5l5.5 5.5 5.5-5.5\' fill=\'none\' stroke=\'%23b9c2cf\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E")!important}' +
    '@media (prefers-color-scheme: dark){html:not([data-tema="claro"]) body input.pred-in{background-image:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'14\' height=\'9\' viewBox=\'0 0 14 9\'%3E%3Cpath d=\'M1.5 1.5l5.5 5.5 5.5-5.5\' fill=\'none\' stroke=\'%23b9c2cf\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E")!important}}' +
    '.pred-in.pred-ok{border-color:var(--verde,#16a34a)!important}' +
    '.pred-lista{position:fixed;z-index:100000;max-height:260px;overflow-y:auto;background:var(--sup,#fff);color:var(--texto,#16191c);' +
    'border:1px solid var(--linea,#e6e9ed);border-radius:10px;box-shadow:0 12px 32px rgba(16,19,22,.18);font-family:inherit}' +
    '.pred-lista[hidden]{display:none}' +
    '.pred-lista button{display:block;width:100%;text-align:left;font-family:inherit;font-size:13.5px;color:inherit;background:none;border:none;' +
    'border-bottom:1px solid var(--linea,#e6e9ed);padding:9px 12px;cursor:pointer;line-height:1.35}' +
    '.pred-lista button:last-child{border-bottom:none}' +
    '.pred-lista button:hover,.pred-lista button.act{background:var(--naranja-suave,#FFF6EC)}' +
    '.pred-lista b{color:var(--naranja-d,#E0710B);font-weight:800}' +
    '.pred-lista .sin{padding:10px 12px;font-size:12.5px;color:var(--texto-3,#8b929c)}';
  document.head.appendChild(css);

  var lista = document.createElement('div'); lista.className = 'pred-lista'; lista.hidden = true;
  document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(lista); });
  if (document.body) document.body.appendChild(lista);
  var activo = null;                                   // combo que tiene la lista abierta
  function cierra() { lista.hidden = true; lista.innerHTML = ''; activo = null; }
  window.addEventListener('resize', cierra);
  window.addEventListener('scroll', function (e) { if (activo && !lista.contains(e.target)) cierra(); }, true);

  var dValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  var dIdx = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');

  function mejora(sel) {
    if (sel.__pred || sel.multiple || sel.hasAttribute('data-nopred')) return;
    if (!sel.hasAttribute('data-pred') && sel.options.length < MIN) return;
    sel.__pred = true;
    var wrap = document.createElement('span'); wrap.className = 'pred-wrap';
    var inp = document.createElement('input');
    inp.type = 'text'; inp.className = 'pred-in'; inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list');
    var cs = getComputedStyle(sel);
    ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'borderTopWidth', 'borderTopStyle', 'borderTopColor',
     'borderRadius', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'height', 'minHeight', 'marginTop', 'marginBottom']
      .forEach(function (p) { try { if (cs[p]) inp.style[p] = cs[p]; } catch (e) {} });
    inp.style.borderStyle = cs.borderTopStyle === 'none' ? 'solid' : cs.borderTopStyle;
    inp.style.borderWidth = cs.borderTopWidth === '0px' ? '1px' : cs.borderTopWidth;
    inp.style.marginTop = '0'; inp.style.marginBottom = '0';
    if (cs.marginBottom && cs.marginBottom !== '0px') wrap.style.marginBottom = cs.marginBottom;
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(inp); wrap.appendChild(sel);
    sel.classList.add('pred-src'); sel.tabIndex = -1;

    var primera = sel.options[0] && sel.options[0].value === '' ? sel.options[0].text : '';
    inp.placeholder = primera || 'Escribe para buscar…';
    function texto() { var o = sel.options[sel.selectedIndex]; return o && o.value !== '' ? o.text : ''; }
    function sync() {
      inp.value = texto(); inp.classList.toggle('pred-ok', !!inp.value);
      inp.disabled = sel.disabled;
      var p0 = sel.options[0] && sel.options[0].value === '' ? sel.options[0].text : '';
      inp.placeholder = p0 || 'Escribe para buscar…';
      wrap.style.display = getComputedStyle(sel).display === 'none' ? 'none' : '';
    }
    Object.defineProperty(sel, 'value', { configurable: true, get: function () { return dValue.get.call(sel); },
      set: function (v) { dValue.set.call(sel, v); sync(); } });
    Object.defineProperty(sel, 'selectedIndex', { configurable: true, get: function () { return dIdx.get.call(sel); },
      set: function (v) { dIdx.set.call(sel, v); sync(); } });
    sel.focus = function () { inp.focus(); };
    sel.addEventListener('change', sync);
    new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'style', 'class', 'hidden'] });

    function elige(o) {
      var cambio = dValue.get.call(sel) !== o.value;
      dValue.set.call(sel, o.value); sync(); cierra();
      if (cambio) sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function pinta(todo) {   /* predictivo-abrir-lista-v1 */
      todo = todo === true;
      var txt = inp.value.trim(), q = todo ? '' : norm(txt);
      if (!q && !todo) { cierra(); return; }
      var m = [].filter.call(sel.options, function (o) { return o.value !== '' && !o.disabled && norm(o.text).indexOf(q) >= 0; });
      var tot = m.length; if (!todo) m = m.slice(0, MAX);
      activo = inp; lista.hidden = false;
      var r = inp.getBoundingClientRect();
      lista.style.left = r.left + 'px'; lista.style.width = Math.max(r.width, 200) + 'px';
      var abajo = window.innerHeight - r.bottom, alto = Math.min(260, 40 + 38 * Math.max(1, m.length));
      if (abajo < alto && r.top > abajo) { lista.style.top = ''; lista.style.bottom = (window.innerHeight - r.top + 4) + 'px'; }
      else { lista.style.bottom = ''; lista.style.top = (r.bottom + 4) + 'px'; }
      if (!tot) { lista.innerHTML = '<div class="sin">Sin coincidencias</div>'; return; }
      lista.innerHTML = m.map(function (o, i) {
        var t = o.text, k = norm(t).indexOf(q);
        var rot = (k < 0 || !q) ? esc(t) : esc(t.slice(0, k)) + '<b>' + esc(t.slice(k, k + q.length)) + '</b>' + esc(t.slice(k + q.length));
        return '<button type="button" class="' + ((todo && dValue.get.call(sel) !== '' ? o.value === dValue.get.call(sel) : i === 0) ? 'act' : '') + '" data-i="' + o.index + '">' + rot + '</button>';
      }).join('') + (tot > MAX ? '<div class="sin">' + (tot - MAX) + ' más: sigue escribiendo para acotar.</div>' : '');
      var ya = lista.querySelector('button.act'); if (ya && todo) ya.scrollIntoView({ block: 'nearest' });
    }
    lista.addEventListener('mousedown', function (e) {
      if (activo !== inp) return;
      var b = e.target.closest && e.target.closest('button'); if (!b) return;
      e.preventDefault(); elige(sel.options[+b.dataset.i]);
    });
    inp.addEventListener('input', function () { pinta(); });
    inp.addEventListener('mousedown', function (e) {
      if (inp.disabled) return;
      var r = inp.getBoundingClientRect(); if (e.clientX < r.right - 44) return;
      e.preventDefault(); if (document.activeElement !== inp) inp.focus();
      if (!lista.hidden && activo === inp) cierra(); else pinta(true);
    });
    inp.addEventListener('mousemove', function (e) { var r = inp.getBoundingClientRect(); inp.style.cursor = (e.clientX >= r.right - 44 && !inp.disabled) ? 'pointer' : ''; });
    inp.addEventListener('focus', function () { inp.select(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { sync(); cierra(); return; }
      if (lista.hidden || activo !== inp) return;
      var bs = [].slice.call(lista.querySelectorAll('button')); if (!bs.length) return;
      var i = bs.findIndex(function (b) { return b.classList.contains('act'); });
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); if (i >= 0) bs[i].classList.remove('act');
        i = (i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length;
        bs[i].classList.add('act'); bs[i].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') { e.preventDefault(); elige(sel.options[+(bs[i >= 0 ? i : 0].dataset.i)]); }
    });
    inp.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown' && !inp.disabled && (lista.hidden || activo !== inp)) { e.preventDefault(); pinta(true); } });
    inp.addEventListener('blur', function () {
      cierra();
      if (!inp.value.trim()) {                     // borró el texto → vuelve a "sin selección" si esa opción existe
        var vacia = [].filter.call(sel.options, function (o) { return o.value === ''; })[0];
        if (vacia && dValue.get.call(sel) !== '') { dValue.set.call(sel, ''); sync(); sel.dispatchEvent(new Event('change', { bubbles: true })); return; }
      }
      sync();                                       // lo escrito sin elegir se descarta
    });
    sync();
  }

  var pendiente = false;
  function barre(raiz) {
    (raiz || document).querySelectorAll('select').forEach(mejora);
  }
  function programa() {
    if (pendiente) return; pendiente = true;
    requestAnimationFrame(function () { pendiente = false; barre(); });
  }
  function inicia() {
    barre();
    new MutationObserver(programa).observe(document.documentElement, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicia); else inicia();
})();
