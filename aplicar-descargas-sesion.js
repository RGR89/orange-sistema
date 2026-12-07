/* aplicar-descargas-sesion.js  (marca: descargas-sesion-v1)
   — va DESPUÉS de: permisos-fase2 (marca permisos-fase2-v1). Exige permisos-fase2-v1.
   QUÉ HACE (falla reportada por Rodolfo el 20/11/2026: al descargar, se bajó la página "Documento del sistema" en lugar
   del archivo, y su botón "Iniciar sesión" abría el disco C:\):
     1) La sesión también viaja en una cookie (od_token, misma sesión que ya usa el sistema). Así las descargas, las
        pestañas nuevas y las ligas de Slack abiertas en el mismo navegador ya no dependen de que la liga traiga ?t=.
        gas-shim.js la pone en cada pantalla y la quita al cerrar sesión. La API no cambia: sigue pidiendo el token.
     2) Si de verdad no hay sesión, el servidor responde 401 (antes 200). El navegador ya no guarda la página de aviso
        como si fuera el PDF o el Excel; la descarga sale como fallida. Si se abre la liga en el navegador, la página de
        aviso se ve igual que antes.
     3) Los botones "Iniciar sesión" e "Ir al sistema" de esa página llevan la dirección completa del servidor, para que
        nunca abran una carpeta de la computadora.
   Toca: server.js y public/gas-shim.js (respaldos *.backup-descargas-sesion-<sello>). Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-descargas-sesion.js --simular
                                 node aplicar-descargas-sesion.js ; pm2 restart orange   (luego Ctrl+F5)
   Reversa: copiar los dos *.backup-descargas-sesion-<sello> sobre los originales y pm2 restart orange. */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'descargas-sesion-v1', TAG = 'descargas-sesion';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js'), SHIM = path.join(DIR, 'public', 'gas-shim.js');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
for (const f of [SRV, SHIM]) if (!fs.existsSync(f)) fallo('No encuentro ' + f + '.');
let srv = fs.readFileSync(SRV, 'utf8'), shim = fs.readFileSync(SHIM, 'utf8');

const marcados = [srv, shim].map(t => t.includes(MARCA));
if (marcados.every(Boolean)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.some(Boolean)) fallo('Los archivos no están en el mismo estado (server.js ' + (marcados[0] ? 'sí' : 'no') + ', gas-shim.js ' + (marcados[1] ? 'sí' : 'no') + ' tienen ' + MARCA + ').');

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) { const n = veces(t, s); if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.'); }

if (!srv.includes('permisos-fase2-v1')) fallo('server.js no trae permisos-fase2-v1. Aplica antes aplicar-permisos-fase2.js.');
if (!shim.includes('permisos-fase2-v1')) fallo('gas-shim.js no trae permisos-fase2-v1. Aplica antes aplicar-permisos-fase2.js.');
if (/function _ds(Cookie|Base|Absoluta)\(/.test(srv)) fallo('server.js ya trae funciones _dsCookie/_dsBase/_dsAbsoluta sin la marca.');

const A_SES = "    const u = t ? validarSesion(t) : null;\n    if (!u) return res.status(200).set('Cache-Control', 'no-store').type('html').send(_permPaginaDoc('sesion', ''));";
const A_PER = "if (fallo) return res.status(403).set('Cache-Control', 'no-store').type('html').send(_permPaginaDoc('permiso', fallo));";
const A_LISTEN = 'app.listen(PORT,';
unico(srv, A_SES, 'middleware de descargas: sin sesión');
unico(srv, A_PER, 'middleware de descargas: sin permiso');
unico(srv, A_LISTEN, A_LISTEN);

const SRV_BLOQUE = String.raw`/* descargas-sesion-v1: ayudas del candado de descargas. La sesión también llega en la cookie od_token (la pone gas-shim.js);
   la página de aviso lleva la dirección completa del servidor en sus botones. */
function _dsCookie(req, nombre) {
  try {
    const partes = String((req && req.headers && req.headers.cookie) || '').split(';');
    for (let i = 0; i < partes.length; i++) {
      const p = partes[i], k = p.indexOf('=');
      if (k < 0) continue;
      if (p.slice(0, k).trim() === nombre) return decodeURIComponent(p.slice(k + 1).trim());
    }
  } catch (e) { /* cookie rara: como si no hubiera */ }
  return '';
}
function _dsBase(req) {
  try {
    const host = String((req && req.get && req.get('host')) || '');
    if (!/^[A-Za-z0-9.\-:\[\]]+$/.test(host)) return '';
    let proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim().toLowerCase();
    if (proto !== 'http' && proto !== 'https') proto = req.protocol === 'https' ? 'https' : 'http';
    return proto + '://' + host;
  } catch (e) { return ''; }
}
function _dsAbsoluta(req, html) {
  const b = _dsBase(req);
  if (!b) return html;
  return String(html).split('href="/?p=inicio"').join('href="' + b + '/?p=inicio"').split('href="/"').join('href="' + b + '/"');
}
/* /descargas-sesion-v1 */
`;

const SHIM_BLOQUE = String.raw`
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
`;

srv = srv.replace(A_SES, () => "    if (!t) t = _dsCookie(req, 'od_token');   /* descargas-sesion-v1: también por cookie */\n    const u = t ? validarSesion(t) : null;\n    if (!u) return res.status(401).set('Cache-Control', 'no-store').type('html').send(_dsAbsoluta(req, _permPaginaDoc('sesion', '')));");
srv = srv.replace(A_PER, () => "if (fallo) return res.status(403).set('Cache-Control', 'no-store').type('html').send(_dsAbsoluta(req, _permPaginaDoc('permiso', fallo)));");
srv = srv.replace(A_LISTEN, () => SRV_BLOQUE + '\n' + A_LISTEN);
shim = shim.replace(/\s*$/, '') + '\n' + SHIM_BLOQUE;

if (veces(srv, MARCA) < 3 || veces(srv, '_dsAbsoluta(req, _permPaginaDoc(') !== 2 || veces(shim, '/* /descargas-sesion-v1 */') !== 1) fallo('los archivos no quedaron como esperaba.');
if (srv.indexOf('/* /descargas-sesion-v1 */') > srv.indexOf(A_LISTEN)) fallo('el bloque del servidor no quedó antes de app.listen.');

try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }
try { new vm.Script(shim, { filename: 'gas-shim.js' }); } catch (e) { fallo('gas-shim.js quedaría con error de sintaxis: ' + e.message + '.'); }

const cambios = [[SRV, srv], [SHIM, shim]];
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificarían ' + cambios.map(c => path.basename(c[0])).join(', ') + '. No escribí nada.'); process.exit(0); }
cambios.forEach(([f, t]) => { fs.copyFileSync(f, f + '.backup-' + TAG + '-' + sello); fs.writeFileSync(f, t); console.log('✓ ' + path.basename(f) + ' (respaldo .backup-' + TAG + '-' + sello + ')'); });
console.log('Listo. Reinicia Orange: pm2 restart orange y recarga las pantallas con Ctrl+F5.');
console.log('Las descargas ya llevan la sesión por cookie; sin sesión ya no se baja la página de aviso como archivo.');
