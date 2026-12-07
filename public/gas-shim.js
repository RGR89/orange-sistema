/**********************************************************************
 * ORANGE DOMOTICS LOCAL — Adaptador google.script.run → fetch
 * Permite reaprovechar las pantallas hechas para Apps Script.
 * Cada google.script.run.withSuccessHandler(a).withFailureHandler(b).fn(args)
 * se traduce en un POST /api/fn con los argumentos.
 **********************************************************************/
(function () {
  function nuevoRunner() {
    var succ = null, fail = null;
    var handler = {
      get: function (target, prop) {
        if (prop === 'withSuccessHandler') return function (f) { succ = f; return proxy; };
        if (prop === 'withFailureHandler') return function (f) { fail = f; return proxy; };
        // cualquier otro nombre = una función del servidor
        return function () {
          var args = Array.prototype.slice.call(arguments);
          fetch('/api/' + String(prop), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(args)
          }).then(function (r) { return r.json(); })
            .then(function (res) {
              if (res && res.__error) { try { if (window.__odPermAviso && /^No tienes permiso/.test(String(res.__error))) window.__odPermAviso(String(res.__error)); } catch (x) {} if (fail) fail(new Error(res.__error)); }
              else { try { if (res && typeof res.url === 'string' && window.__odLigaConToken) res.url = window.__odLigaConToken(res.url); } catch (x) {} if (succ) succ(res); }
            }).catch(function (e) { if (fail) fail(e); });
        };
      }
    };
    var proxy = new Proxy({}, handler);
    return proxy;
  }
  window.google = window.google || {};
  window.google.script = window.google.script || {};
  Object.defineProperty(window.google.script, 'run', { get: nuevoRunner });
})();

/* aplicar-calendario-monitor */
(function(){ var f = window.fetch; if (!f) return; window.fetch = function(u){ var p = f.apply(this, arguments); try { if (String(u).indexOf('/api/getSesion') >= 0) { p.then(function(r){ r.clone().json().then(function(j){ if (j && j.usuario && j.usuario.accesos && j.usuario.accesos.calendario === 'solo' && new URLSearchParams(location.search).get('p') !== 'calendario') location.replace('/?p=calendario'); }).catch(function(){}); }).catch(function(){}); } } catch (e) {} return p; }; })();

/* mayusculas-todo-v1: todo lo que se escribe o pega entra en MAYÚSCULAS (salvo contraseñas, usuario, correos, URLs, búsquedas y escaneo) */
(function(){
  var SALTA = /correo|mail|url|token|pass|contras|usuario|user|login|^usr$|^entrada$|input$|q$|search|busqueda/i;
  function aplica(t){
    if (!t || t.readOnly || t.disabled || (t.hasAttribute && t.hasAttribute('data-minusculas'))) return false;
    if (t.tagName === 'TEXTAREA') { /* ok */ }
    else if (t.tagName === 'INPUT') { var ty = String(t.getAttribute('type') || 'text').toLowerCase(); if (ty !== 'text') return false; }
    else return false;
    var clave = (t.id || '') + ' ' + (t.name || '') + ' ' + (t.getAttribute('autocomplete') || '');
    return !SALTA.test(t.id || '') && !/correo|mail|url|user|pass|search/i.test(clave);
  }
  document.addEventListener('input', function(e){
    var t = e.target;
    if (e.isComposing || !aplica(t)) return;
    var v = t.value, u = v.toUpperCase();
    if (v === u) return;
    var s = t.selectionStart, en = t.selectionEnd;
    t.value = u;
    try { t.setSelectionRange(s, en); } catch (x) {}
  }, true);
})();

/* permisos-fase2-v1: (1) aviso flotante propio cuando el servidor responde "No tienes permiso…" (además del manejo de
   error de cada pantalla; sin ventanitas del navegador). (2) Las ligas de descarga (/descargar/*, /pdfs/*) salen con la
   sesión (?t=), para que el candado de descargas no tenga que rebotarlas: clic en ligas, window.open y el campo url
   de las respuestas del servidor. Las de factura ya traen su ?t= y no se tocan. */
(function(){
  var caja = null, reloj = null;
  function cierra(){ clearTimeout(reloj); if (caja) { caja.style.display = 'none'; caja.innerHTML = ''; } }
  function muestra(msg){
    try {
      if (!document.body) return;
      if (!caja) {
        caja = document.createElement('div');
        caja.id = 'odPermAviso';
        caja.setAttribute('role', 'alert');
        caja.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483000;max-width:420px;max-width:min(420px,calc(100vw - 32px));' +
          'background:var(--sup,#ffffff);border-radius:10px;box-shadow:var(--s3,0 12px 32px rgba(16,19,22,.10));font-family:Poppins,system-ui,sans-serif';
        document.body.appendChild(caja);
      }
      caja.innerHTML = '';
      var d = document.createElement('div');
      d.style.cssText = 'display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:10px;background:rgba(220,38,38,.07);' +
        'border:1px solid rgba(220,38,38,.3);color:#991b1b;font-size:12.5px;line-height:1.45';
      var t = document.createElement('div'); t.style.flex = '1'; t.textContent = String(msg || '');
      var x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', 'Cerrar'); x.textContent = '×';
      x.style.cssText = 'border:none;background:none;color:inherit;font-size:18px;line-height:1;cursor:pointer;padding:0 2px;font-family:inherit';
      x.onclick = cierra;
      d.appendChild(t); d.appendChild(x); caja.appendChild(d);
      caja.style.display = '';
      clearTimeout(reloj); reloj = setTimeout(cierra, 6000);
    } catch (e) {}
  }
  window.__odPermAviso = muestra;

  function conToken(u){
    try {
      if (typeof u !== 'string' || !u) return u;
      var tok = ''; try { tok = localStorage.getItem('od_token') || ''; } catch (e) {}
      if (!tok) return u;
      var a = new URL(u, location.href);
      if (a.origin !== location.origin) return u;
      if (!/^\/(descargar|pdfs)\//.test(a.pathname)) return u;
      if (/^\/descargar\/(factura|factura-cobranza)\//.test(a.pathname)) return u;
      if (a.searchParams.has('t')) return u;
      a.searchParams.set('t', tok);
      return /^[a-z]+:/i.test(u) ? a.href : (a.pathname + a.search + a.hash);
    } catch (e) { return u; }
  }
  window.__odLigaConToken = conToken;

  function alClic(e){
    try {
      var el = e.target; if (el && el.nodeType !== 1) el = el.parentNode;
      var a = (el && el.closest) ? el.closest('a[href]') : null;
      if (!a) return;
      var h = a.getAttribute('href'), n = conToken(h);
      if (n !== h) a.setAttribute('href', n);
    } catch (x) {}
  }
  document.addEventListener('click', alClic, true);
  document.addEventListener('auxclick', alClic, true);

  var abre = window.open;
  if (typeof abre === 'function') {
    window.open = function(){
      var args = Array.prototype.slice.call(arguments);
      if (typeof args[0] === 'string') args[0] = conToken(args[0]);
      return abre.apply(window, args);
    };
  }
})();

/* menu-oculto-v1: (1) los módulos sin acceso desaparecen del menú lateral (y los títulos de sección que se quedan vacíos).
   (2) window.__odSinTablero(usuario): lo llama tablero.html; si la persona no tiene Tablero la lleva a su primer módulo
   permitido, o muestra una tarjeta (sin ventanitas del navegador) si no tiene ninguno. */
(function(){
  var ORDEN = ['tablero','calendario','cotizacion','proyectos','almacen','inventario','reportes','consultas','cobranza','polizas','clientes','proveedores','personal','avisos'];
  function listo(fn){ if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn); else fn(); }
  function oculta(acc){
    try {
      var bs = document.querySelectorAll('.nav[data-ruta]');
      for (var i = 0; i < bs.length; i++) {
        var k = bs[i].getAttribute('data-ruta');
        if (ORDEN.indexOf(k) < 0) continue;
        if (!(acc && acc[k])) bs[i].style.display = 'none';
      }
      var ss = document.querySelectorAll('.seccion');
      for (var j = 0; j < ss.length; j++) {
        var n = ss[j].nextElementSibling, hay = false;
        while (n && !(n.classList && n.classList.contains('seccion'))) {
          if (n.classList && n.classList.contains('nav') && n.style.display !== 'none') hay = true;
          n = n.nextElementSibling;
        }
        ss[j].style.display = hay ? '' : 'none';
      }
    } catch (e) {}
  }
  var f = window.fetch;
  if (f) {
    window.fetch = function(u){
      var p = f.apply(this, arguments);
      try {
        if (String(u).indexOf('/api/getSesion') >= 0) {
          p.then(function(r){
            r.clone().json().then(function(jn){
              if (jn && jn.usuario && jn.usuario.accesos) listo(function(){ oculta(jn.usuario.accesos); });
            }).catch(function(){});
          }).catch(function(){});
        }
      } catch (e) {}
      return p;
    };
  }
  function tarjeta(){
    try {
      if (document.getElementById('odSinModulos')) return;
      var d = document.createElement('div');
      d.id = 'odSinModulos';
      d.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483600;display:flex;align-items:center;justify-content:center;padding:22px;background:var(--fondo,#0f1219);font-family:Poppins,system-ui,sans-serif';
      var c = document.createElement('div');
      c.style.cssText = 'max-width:460px;width:100%;text-align:center;padding:26px 22px;border-radius:14px;background:var(--sup,#171b24);border:1px solid var(--linea,#2a303c);color:var(--texto,#f2f4f7)';
      var t = document.createElement('div'); t.textContent = 'Tu cuenta no tiene módulos asignados';
      t.style.cssText = 'font-weight:800;font-size:16px;margin-bottom:8px';
      var m = document.createElement('div'); m.textContent = 'Pídele a Dirección que te habilite los permisos que necesitas.';
      m.style.cssText = 'font-size:13px;line-height:1.5;color:var(--texto-2,#a3abb8);margin-bottom:16px';
      var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Cerrar sesión';
      b.style.cssText = 'border:none;cursor:pointer;font-family:inherit;font-weight:700;font-size:13px;padding:10px 16px;border-radius:9px;background:var(--naranja,#F98419);color:#fff';
      b.onclick = function(){
        var tok = ''; try { tok = localStorage.getItem('od_token') || ''; } catch (e) {}
        function fuera(){ try { localStorage.removeItem('od_token'); } catch (e) {} location.href = '/'; }
        try { if (tok && window.google && google.script && google.script.run) { google.script.run.withSuccessHandler(fuera).withFailureHandler(fuera).cerrarSesion(tok); return; } } catch (e) {}
        fuera();
      };
      c.appendChild(t); c.appendChild(m); c.appendChild(b); d.appendChild(c); document.body.appendChild(d);
    } catch (e) {}
  }
  window.__odSinTablero = function(u){
    try {
      var acc = (u && u.accesos) || {};
      if (acc.tablero !== false || acc.calendario === 'solo') return false;
      for (var i = 1; i < ORDEN.length; i++) {
        if (acc[ORDEN[i]]) { location.replace('/?p=' + ORDEN[i]); return true; }
      }
      tarjeta();
      return true;
    } catch (e) { return false; }
  };
})();
/* /menu-oculto-v1 */

/* permisos-cierre-v1: sin la ventanita vieja del navegador cuando el servidor responde "No tienes permiso…".
   El aviso rojo flotante (permisos-fase2-v1) ya lo muestra; la pantalla sigue limpiando su estado como siempre.
   Los demás alert() no se tocan. */
(function(){
  var viejo = window.alert;
  if (typeof viejo !== 'function') return;
  window.alert = function(m){
    try { if (/No tienes permiso para|p[ií]deselo a /i.test(String(m))) return; } catch (e) {}
    return viejo.apply(window, arguments);
  };
})();
/* /permisos-cierre-v1 */

/* descargas-sesion-v1: la sesión también va en una cookie para que las descargas y las pestañas nuevas la lleven solas.
   Es la misma sesión de siempre (od_token); si no hay sesión, la cookie se borra. */
(function(){
  try {
    var t = ''; try { t = localStorage.getItem('od_token') || ''; } catch (e) {}
    var seg = location.protocol === 'https:' ? '; Secure' : '';
    if (t) document.cookie = 'od_token=' + encodeURIComponent(t) + '; path=/; SameSite=Lax' + seg;
    else document.cookie = 'od_token=; path=/; max-age=0; SameSite=Lax' + seg;
  } catch (e) {}
})();
/* /descargas-sesion-v1 */

/* menu-plegable-v1: el menú de la izquierda se puede plegar a solo íconos (computadora).
   En celular (≤900 px) el menú sigue como siempre (se abre con ☰).
   menu-auto-v2 (01/12/2026, pedido de Rodolfo): el menú SIEMPRE está en íconos y, al poner el ratón sobre él,
   se expande normal (a su ancho completo); al quitar el ratón se vuelve a plegar. Ya no hay botón. */
(function(){
  var raiz = document.documentElement;
  raiz.classList.add('latPleg');
  try { localStorage.removeItem('od_menu_plegado'); } catch (e) {}
  var css = [
    '@media (min-width:901px){',
    '  .lateral{transition:width .2s ease,padding .2s ease}',
    '  html.latPleg .lateral{width:70px;padding:20px 11px;overflow-x:hidden}',
    '  html.latPleg .lateral .marca{width:34px;height:34px;flex-shrink:0;overflow:hidden;padding:0;margin:0 auto 18px}',
    '  html.latPleg .lateral .seccion{font-size:0;height:1px;padding:0;margin:10px 6px;background:var(--linea)}',
    '  html.latPleg .lateral .nav{font-size:0;justify-content:center;padding:9px 0;gap:0}',
    '  html.latPleg .lateral .nav .ic{font-size:17px;width:auto}',
    '  html.latPleg .lateral .nav:hover{transform:none}',
    '  html.latPleg .lateral .quien{padding:6px;justify-content:center;background:none}',
    '  html.latPleg .lateral .quien > :not(.avatar){display:none}',
    '  html.latPleg .lateral .salir{font-size:0;padding:7px 0}',
    '  html.latPleg .lateral .salir::before{content:"\\23FB";font-size:14px}',
    '}',
    '.latBtn{display:none !important}'
  ].join('\n');
  function escritorio(){ return window.matchMedia ? window.matchMedia('(min-width:901px)').matches : true; }
  function reacomoda(){ setTimeout(function(){ try { window.dispatchEvent(new Event('resize')); } catch (e) {} }, 230); }
  function arma(){
    try {
      var lat = document.querySelector('.lateral');
      if (!lat || document.getElementById('odLatCss')) return;
      var st = document.createElement('style'); st.id = 'odLatCss'; st.textContent = css; document.head.appendChild(st);
      var navs = lat.querySelectorAll('.nav');
      for (var i = 0; i < navs.length; i++) { var t = (navs[i].textContent || '').trim(); if (t && !navs[i].getAttribute('title')) navs[i].setAttribute('title', t); }
      var tAbre = null, tCierra = null;
      lat.addEventListener('mouseenter', function(){
        clearTimeout(tCierra);
        tAbre = setTimeout(function(){ if (escritorio() && raiz.classList.contains('latPleg')) { raiz.classList.remove('latPleg'); reacomoda(); } }, 150);
      });
      lat.addEventListener('mouseleave', function(){
        clearTimeout(tAbre);
        tCierra = setTimeout(function(){ if (!raiz.classList.contains('latPleg')) { raiz.classList.add('latPleg'); reacomoda(); } }, 400);
      });
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arma); else arma();
})();
/* /menu-plegable-v1 */


/* barras-scroll-v1: barras de desplazamiento delgadas, grises y redondeadas en todo el sistema (sin flechas).
   Sirve igual en modo claro y oscuro (gris semitransparente). */
(function(){
  try {
    if (document.getElementById('odScrollCss')) return;
    var css = [
      '::-webkit-scrollbar{width:8px;height:8px}',
      '::-webkit-scrollbar-track{background:transparent}',
      '::-webkit-scrollbar-thumb{background-color:rgba(128,138,150,.42);border-radius:99px;border:2px solid transparent;background-clip:padding-box}',
      '::-webkit-scrollbar-thumb:hover{background-color:rgba(128,138,150,.72)}',
      '::-webkit-scrollbar-thumb:active{background-color:rgba(128,138,150,.9)}',
      '::-webkit-scrollbar-button{display:none;width:0;height:0}',
      '::-webkit-scrollbar-corner{background:transparent}',
      '@supports (-moz-appearance:none){ *{scrollbar-width:thin;scrollbar-color:rgba(128,138,150,.5) transparent} }'
    ].join('\n');
    var st = document.createElement('style'); st.id = 'odScrollCss'; st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}
})();
/* /barras-scroll-v1 */

/* rapidos-v1 (a): avisos dentro de la página en lugar de la ventanita alert() del navegador, en todas las pantallas.
   No detiene la pantalla: el aviso sale arriba a la derecha y se cierra solo (o con ×). Rojo si es un problema,
   verde si algo salió bien, gris si es informativo. Los "No tienes permiso…" los sigue mostrando el aviso de permisos. */
(function(){
  var cont = null;
  function caja(){
    if (cont && document.body && document.body.contains(cont)) return cont;
    cont = document.createElement('div'); cont.id = 'odAvisos';
    cont.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483100;display:flex;flex-direction:column;gap:8px;max-width:min(440px,calc(100vw - 32px));pointer-events:none';
    document.body.appendChild(cont); return cont;
  }
  function tipo(m){
    if (/(error|no se pudo|falt|inv[aá]lid|no hay|no existe|no encontr|no puede|no se puede|selecciona|escribe|captura|agrega al menos|debe|primero|ya existe|duplicad)/i.test(m)) return 'mal';
    if (/(listo|guardad|correcto|actualizad|registrad|enviad|cread|eliminad|copiad|✓)/i.test(m)) return 'ok';
    return 'info';
  }
  var COL = {
    mal: 'background:#fef2f2;border:1px solid rgba(220,38,38,.35);color:#991b1b',
    ok: 'background:#f0fdf4;border:1px solid rgba(22,163,74,.35);color:#166534',
    info: 'background:#ffffff;border:1px solid #e6e9ed;color:#16191c'
  };
  function muestra(msg){
    try {
      if (!document.body) return false;
      var m = String(msg == null ? '' : msg);
      var d = document.createElement('div');
      d.setAttribute('role', 'alert');
      d.style.cssText = 'pointer-events:auto;display:flex;gap:10px;align-items:flex-start;padding:11px 13px;border-radius:10px;font-family:Poppins,system-ui,sans-serif;font-size:12.5px;line-height:1.45;box-shadow:0 12px 32px rgba(16,19,22,.16);white-space:pre-line;opacity:0;transform:translateY(-6px);transition:opacity .18s,transform .18s;' + COL[tipo(m)];
      var t = document.createElement('div'); t.style.flex = '1'; t.textContent = m;
      var x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Cerrar');
      x.style.cssText = 'border:none;background:none;color:inherit;font-size:18px;line-height:1;cursor:pointer;padding:0 2px;font-family:inherit';
      function quita(){ d.style.opacity = '0'; setTimeout(function(){ if (d.parentNode) d.parentNode.removeChild(d); }, 200); }
      x.onclick = quita;
      d.appendChild(t); d.appendChild(x); caja().appendChild(d);
      requestAnimationFrame(function(){ d.style.opacity = '1'; d.style.transform = 'none'; });
      setTimeout(quita, Math.min(15000, 5000 + m.length * 45));
      return true;
    } catch (e) { return false; }
  }
  window.__odAviso = muestra;
  var viejo = window.alert;
  window.alert = function(m){
    try { if (/No tienes permiso para|p[ií]deselo a /i.test(String(m))) return; } catch (e) {}
    if (!muestra(m) && typeof viejo === 'function') return viejo.apply(window, arguments);
  };
})();

/* rapidos-v1 (b): en el servidor de PRUEBAS (192.168.88.81) se ve una franja y una etiqueta para no confundirlo con producción. */
(function(){
  try {
    if (location.hostname !== '192.168.88.81') return;
    if (!/^\[PRUEBAS\]/.test(document.title)) document.title = '[PRUEBAS] ' + document.title;
    function arma(){
      if (document.getElementById('odPruebas')) return;
      var f = document.createElement('div'); f.id = 'odPruebas';
      f.style.cssText = 'position:fixed;top:0;left:0;right:0;height:5px;z-index:2147483000;pointer-events:none;background:repeating-linear-gradient(45deg,#f59e0b 0 12px,#1b1e1e 12px 24px)';
      var e = document.createElement('div');
      e.textContent = 'AMBIENTE DE PRUEBAS';
      e.title = 'Estás en el servidor de pruebas (192.168.88.81). Lo que hagas aquí no afecta a producción.';
      e.style.cssText = 'position:fixed;bottom:14px;left:50%;transform:translateX(-50%);z-index:2147483000;background:#f59e0b;color:#1b1e1e;font-family:Poppins,system-ui,sans-serif;font-size:11px;font-weight:800;letter-spacing:.08em;padding:5px 14px;border-radius:999px;box-shadow:0 6px 18px rgba(0,0,0,.25);pointer-events:none';
      document.body.appendChild(f); document.body.appendChild(e);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arma); else arma();
  } catch (e) {}
})();
/* /rapidos-v1 */
