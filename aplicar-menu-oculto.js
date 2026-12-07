/* aplicar-menu-oculto.js  (marca: menu-oculto-v1)
   — va DESPUÉS de: permisos-fase1 (marca permisos-v2-v1). No depende de permisos-fase2, pero se lleva bien con él.
   QUÉ HACE (a petición de Rodolfo, 20/11/2026):
     1) Los módulos a los que la persona no tiene acceso DESAPARECEN del menú lateral (antes se veían apagados).
        Aplica a todas las pantallas, incluidos Tablero y Calendario, y también esconde los títulos de sección
        (Principal, Operaciones, Catálogos…) que se quedan sin botones.
     2) Tablero y Calendario ya se pueden quitar desde Personal. Antes "siempre se mostraban". El servidor ahora
        deriva accesos.tablero del permiso Tablero y, al arrancar, re-calcula accesos_json de quien ya tiene permisos
        nuevos (una sola vez; no toca nivel ni acceso_almacen).
     3) Quien entra y no tiene Tablero ya no ve un error: se le lleva a su primer módulo permitido (Calendario,
        Cotizaciones, Proyectos, Almacén, Inventario, Reportes, Consultas, Cobranza, Pólizas, Clientes, Proveedores,
        Personal, Avisos). Si no tiene NINGÚN módulo, ve una tarjeta con aviso y botón "Cerrar sesión".
        El perfil Monitor sigue yendo a su Calendario como siempre.
     4) Corrige los textos de ayuda de Tablero y Calendario en la ficha de permisos.
   Toca: server.js, public/gas-shim.js y public/tablero.html (respaldos *.backup-menu-oculto-<sello>).
   Aborta sin escribir si algo no coincide (anclas, marcas, estados mezclados, sintaxis).
   Uso (en /root/orange-local):  node aplicar-menu-oculto.js --simular
                                 node aplicar-menu-oculto.js ; pm2 restart orange   (luego Ctrl+F5)
   Reversa: copiar los tres *.backup-menu-oculto-<sello> sobre los originales y pm2 restart orange.
            (accesos_json de cada persona queda con el valor nuevo; se vuelve a calcular solo al guardar permisos.) */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'menu-oculto-v1', TAG = 'menu-oculto';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js'), SHIM = path.join(DIR, 'public', 'gas-shim.js'), TAB = path.join(DIR, 'public', 'tablero.html');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
for (const f of [SRV, SHIM, TAB]) if (!fs.existsSync(f)) fallo('No encuentro ' + f + '.');
let srv = fs.readFileSync(SRV, 'utf8'), shim = fs.readFileSync(SHIM, 'utf8'), tab = fs.readFileSync(TAB, 'utf8');

/* ── idempotencia: todos marcados = nada que hacer; mezcla = estados distintos ── */
const marcados = [srv, shim, tab].map(t => t.includes(MARCA));
if (marcados.every(Boolean)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.some(Boolean)) fallo('Los archivos no están en el mismo estado (server.js ' + (marcados[0] ? 'sí' : 'no') + ', gas-shim.js ' + (marcados[1] ? 'sí' : 'no') + ', tablero.html ' + (marcados[2] ? 'sí' : 'no') + ' tienen ' + MARCA + ').');

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) { const n = veces(t, s); if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.'); }

/* ── requisitos ── */
if (!srv.includes('permisos-v2-v1')) fallo('server.js no trae permisos-v2-v1 (Fase 1). Aplica antes aplicar-permisos-fase1.js.');
if (!shim.includes('mayusculas-todo-v1')) fallo('gas-shim.js no trae mayusculas-todo-v1: no es la versión esperada.');
['function _permDeriva(', 'function _permLee('].forEach(s => unico(srv, s, s));

/* ── código que se inserta (sin comillas invertidas ni signo de dólar con llave) ── */
const SRV_BLOQUE = String.raw`/* menu-oculto-v1: accesos_json se vuelve a calcular UNA vez desde permisos_v2 para que el menú use el permiso Tablero.
   Solo cambia accesos_json cuando el valor calculado es distinto; no toca nivel ni acceso_almacen. */
try {
  const _moFilas = db.prepare('SELECT id, accesos_json, permisos_v2 FROM personal WHERE permisos_v2 IS NOT NULL').all();
  const _moUpd = db.prepare('UPDATE personal SET accesos_json = ? WHERE id = ?');
  let _moN = 0;
  db.transaction(() => {
    _moFilas.forEach(r => {
      const v = _permLee(r.permisos_v2);
      if (!v) return;
      const j = JSON.stringify(_permDeriva(v).accesos);
      if (j !== r.accesos_json) { _moUpd.run(j, r.id); _moN++; }
    });
  })();
  if (_moN) console.log('[menu-oculto] recalculé el menú de ' + _moN + ' persona(s).');
} catch (e) { console.error('[menu-oculto] no pude recalcular accesos:', e.message); }
/* /menu-oculto-v1 */
`;

const SHIM_BLOQUE = String.raw`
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
`;

/* ── anclas: cada una debe aparecer EXACTAMENTE 1 vez ── */
const A_LISTEN = 'app.listen(PORT,';
const A_DERIVA = "    acc.tablero = true;      /* el tablero siempre abre, como antes */";
const A_AYUDA_T = "ayuda: 'En esta fase siempre se muestra', grupo: 'Principal'";
const A_AYUDA_C = "ayuda: 'En esta fase siempre se muestra (salvo el perfil Monitor)', grupo: 'Principal'";
const A_TAB = "      if (u.accesos && u.accesos.cotizacion) $('btnNueva').style.display = '';\n      cargar();";
[A_LISTEN, A_DERIVA, A_AYUDA_T, A_AYUDA_C].forEach(s => unico(srv, s, s.trim().slice(0, 60)));
unico(tab, A_TAB, 'tablero.html: botón Nueva cotización + cargar()');
if (shim.includes('__odSinTablero')) fallo('gas-shim.js ya trae __odSinTablero sin la marca.');

/* ── aplicar en memoria (reemplazo por FUNCIÓN para que $& y $1 del código no se interpreten) ── */
srv = srv.replace(A_DERIVA, () => "    acc.tablero = v.m.tablero >= 1;      /* menu-oculto-v1: el menú ya respeta el permiso Tablero */");
srv = srv.replace(A_AYUDA_T, () => "ayuda: 'Pantalla de inicio. Si queda en Sin acceso, entra directo a su primer módulo', grupo: 'Principal'");
srv = srv.replace(A_AYUDA_C, () => "ayuda: 'Sin acceso lo quita del menú (el perfil Monitor solo ve su calendario)', grupo: 'Principal'");
srv = srv.replace(A_LISTEN, () => SRV_BLOQUE + '\n' + A_LISTEN);
shim = shim.replace(/\s*$/, '') + '\n' + SHIM_BLOQUE;
tab = tab.replace(A_TAB, () => "      if (u.accesos && u.accesos.cotizacion) $('btnNueva').style.display = '';\n      /* menu-oculto-v1: sin Tablero se va al primer módulo permitido */\n      if (window.__odSinTablero && window.__odSinTablero(u)) return;\n      cargar();");

/* ── revisar lo que quedó ── */
if (veces(srv, MARCA) < 3 || veces(srv, '/* /menu-oculto-v1 */') !== 1) fallo('server.js no quedó como esperaba.');
if (veces(shim, '/* /menu-oculto-v1 */') !== 1 || veces(tab, MARCA) !== 1) fallo('gas-shim.js o tablero.html no quedaron como esperaba.');
if (srv.indexOf('/* /menu-oculto-v1 */') > srv.indexOf(A_LISTEN)) fallo('el bloque del servidor no quedó antes de app.listen.');

/* ── sintaxis antes de escribir ── */
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }
try { new vm.Script(shim, { filename: 'gas-shim.js' }); } catch (e) { fallo('gas-shim.js quedaría con error de sintaxis: ' + e.message + '.'); }
let nScripts = 0;
[...tab.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=["'](?!text\/javascript)[^"']+["'])[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  nScripts++;
  try { new vm.Script(m[1], { filename: 'tablero.html#script' + i }); } catch (e) { fallo('un <script> de tablero.html quedaría con error de sintaxis: ' + e.message + '.'); }
});
if (!nScripts) fallo('no encontré scripts en tablero.html.');

/* ── escribir (o simular) ── */
const cambios = [[SRV, srv], [SHIM, shim], [TAB, tab]];
if (SIM) {
  console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificarían ' + cambios.map(c => path.basename(c[0])).join(', ') + '. No escribí nada.');
  process.exit(0);
}
cambios.forEach(([f, t]) => { fs.copyFileSync(f, f + '.backup-' + TAG + '-' + sello); fs.writeFileSync(f, t); console.log('✓ ' + path.basename(f) + ' (respaldo .backup-' + TAG + '-' + sello + ')'); });
console.log('Listo. Reinicia Orange: pm2 restart orange y recarga las pantallas con Ctrl+F5.');
console.log('Quien no tenga acceso a un módulo ya no lo verá en el menú; quien no tenga Tablero entra a su primer módulo.');
