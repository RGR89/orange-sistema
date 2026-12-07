/* aplicar-permisos-cierre.js  (marca: permisos-cierre-v1)
   — va DESPUÉS de: permisos-fase2 (marca permisos-fase2-v1). Exige permisos-fase2-v1.
   QUÉ HACE (a petición de Rodolfo, 20/11/2026):
     1) server.js: cierra las 11 funciones del servidor que ninguna pantalla llama y que el candado de la Fase 2 dejaba
        sin revisar (solo las anotaba como "sin_mapa"): guardarCotizacion, agregarBloque, getConfiguracion,
        getHistorialCostos, contarMargen, stockActual, getConsulta, eventosCliente, sustitucionesProyecto,
        cobranzaVincularReporte y actualizarAccesos. Ahora piden Ver (leer) o Editar (escribir) en el módulo que les toca.
        Solo se revisa cuando la pantalla (o quien llame a /api) pide ESA función; las llamadas internas entre funciones
        del servidor no cambian. El modo (registro o bloqueo) es el mismo del Candado.
     2) public/gas-shim.js: cuando el servidor responde "No tienes permiso…", ya no sale la ventanita vieja del navegador
        (alert) en ninguna pantalla; queda solo el aviso rojo flotante. Las pantallas siguen limpiando su estado
        (botones, cargando…). Los demás alert() de las pantallas no cambian.
   Toca: server.js y public/gas-shim.js (respaldos *.backup-permisos-cierre-<sello>). Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-permisos-cierre.js --simular
                                 node aplicar-permisos-cierre.js ; pm2 restart orange   (luego Ctrl+F5)
   Reversa: copiar los dos *.backup-permisos-cierre-<sello> sobre los originales y pm2 restart orange. */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'permisos-cierre-v1', TAG = 'permisos-cierre';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js'), SHIM = path.join(DIR, 'public', 'gas-shim.js');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
for (const f of [SRV, SHIM]) if (!fs.existsSync(f)) fallo('No encuentro ' + f + '.');
let srv = fs.readFileSync(SRV, 'utf8'), shim = fs.readFileSync(SHIM, 'utf8');

/* ── idempotencia: todos marcados = nada que hacer; mezcla = estados distintos ── */
const marcados = [srv, shim].map(t => t.includes(MARCA));
if (marcados.every(Boolean)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.some(Boolean)) fallo('Los archivos no están en el mismo estado (server.js ' + (marcados[0] ? 'sí' : 'no') + ', gas-shim.js ' + (marcados[1] ? 'sí' : 'no') + ' tienen ' + MARCA + ').');

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) { const n = veces(t, s); if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.'); }

/* ── requisitos ── */
if (!srv.includes('permisos-fase2-v1')) fallo('server.js no trae permisos-fase2-v1. Aplica antes aplicar-permisos-fase2.js.');
if (!shim.includes('permisos-fase2-v1')) fallo('gas-shim.js no trae permisos-fase2-v1. Aplica antes aplicar-permisos-fase2.js.');
['const PERM_FN = {', 'const PERM_FN_FUERA = ', 'const PERM_DESC = {', 'function _permRevisa(fn, token)', 'app.listen(PORT,'].forEach(s => unico(srv, s, s));

/* ── código que se inserta (sin comillas invertidas ni signo de dólar con llave) ── */
const SRV_BLOQUE = String.raw`/* permisos-cierre-v1: las 11 funciones que ninguna pantalla llama también pasan por el candado de la Fase 2.
   Mismo mecanismo que las demás: solo se revisa la función que pidió /api, una vez, y el modo (registro o bloqueo) es el del Candado. */
(function () {
  const extra = {
    guardarCotizacion: { m: ['cotizacion'], a: 'editar' },
    agregarBloque: { m: ['cotizacion'], a: 'editar' },
    getConfiguracion: { m: ['cotizacion'], a: 'ver' },
    getHistorialCostos: { m: ['almacen', 'inventario', 'cotizacion'], a: 'ver' },
    contarMargen: { m: ['almacen', 'inventario'], a: 'ver' },
    stockActual: { m: ['almacen', 'inventario', 'cotizacion', 'proyectos'], a: 'ver' },
    getConsulta: { m: ['consultas'], a: 'ver' },
    eventosCliente: { m: ['calendario', 'clientes'], a: 'ver' },
    sustitucionesProyecto: { m: ['proyectos'], a: 'ver' },
    cobranzaVincularReporte: { m: ['cobranza', 'polizas'], a: 'editar' },
    actualizarAccesos: { m: ['personal'], a: 'editar' }
  };
  Object.keys(extra).forEach(fn => {
    const base = api[fn];
    if (typeof base !== 'function') { console.error('[permisos-cierre] no existe api.' + fn + ': queda sin candado.'); return; }
    if (Object.prototype.hasOwnProperty.call(PERM_FN, fn) || PERM_FN_FUERA.has(fn)) return;
    PERM_FN[fn] = extra[fn];
    api[fn] = function () { _permRevisa(fn, arguments[0]); return base.apply(this, arguments); };
  });
})();
/* /permisos-cierre-v1 */
`;

const SHIM_BLOQUE = String.raw`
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
`;

/* ── aplicar en memoria (reemplazo por FUNCIÓN para que $& y $1 del código no se interpreten) ── */
const A_LISTEN = 'app.listen(PORT,';
srv = srv.replace(A_LISTEN, () => SRV_BLOQUE + '\n' + A_LISTEN);
shim = shim.replace(/\s*$/, '') + '\n' + SHIM_BLOQUE;

/* ── revisar lo que quedó ── */
if (veces(srv, '/* /permisos-cierre-v1 */') !== 1 || veces(shim, '/* /permisos-cierre-v1 */') !== 1) fallo('los archivos no quedaron como esperaba.');
if (srv.indexOf('/* /permisos-cierre-v1 */') > srv.indexOf(A_LISTEN)) fallo('el bloque del servidor no quedó antes de app.listen.');
if (srv.indexOf('/* permisos-cierre-v1:') < srv.indexOf('function _permRevisa(fn, token)')) fallo('el bloque del servidor quedó antes de _permRevisa.');

/* ── sintaxis antes de escribir ── */
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }
try { new vm.Script(shim, { filename: 'gas-shim.js' }); } catch (e) { fallo('gas-shim.js quedaría con error de sintaxis: ' + e.message + '.'); }

/* ── escribir (o simular) ── */
const cambios = [[SRV, srv], [SHIM, shim]];
if (SIM) {
  console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificarían ' + cambios.map(c => path.basename(c[0])).join(', ') + '. No escribí nada.');
  process.exit(0);
}
cambios.forEach(([f, t]) => { fs.copyFileSync(f, f + '.backup-' + TAG + '-' + sello); fs.writeFileSync(f, t); console.log('✓ ' + path.basename(f) + ' (respaldo .backup-' + TAG + '-' + sello + ')'); });
console.log('Listo. Reinicia Orange: pm2 restart orange y recarga las pantallas con Ctrl+F5.');
console.log('Las 11 funciones sin pantalla ya pasan por el Candado; los avisos de permiso salen solo como aviso rojo.');
