/* aplicar-proyecto-carpeta-nas-permisos.js  (marca: proyecto-carpeta-nas-permisos-v1)
   QUÉ HACE (30/11/2026): lo que el sistema crea en el NAS (carpeta de cliente nueva, carpeta del proyecto,
   sus 5 subcarpetas y los PDF/Excel de la cotización) queda con permiso de lectura y escritura para todos
   los usuarios del NAS (carpetas 777, archivos 666), igual que lo que se crea desde Windows.
   Antes quedaban solo para "admin" y en Windows salía "Se denegó el acceso al archivo".
   Lo que NO cambia: dónde y cómo se crean las carpetas, el diálogo, la tarjeta del proyecto.
   Toca: server.js (respaldo server.js.backup-proyecto-carpeta-nas-permisos-<sello>). Exige proyecto-carpeta-nas-v1.
   Uso (en /root/orange-local):  node aplicar-proyecto-carpeta-nas-permisos.js --simular
                                 node aplicar-proyecto-carpeta-nas-permisos.js && pm2 restart orange
   Reversa: copiar el respaldo sobre server.js y pm2 restart orange. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'proyecto-carpeta-nas-permisos-v1', TAG = 'proyecto-carpeta-nas-permisos';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(SRV)) fallo('No encuentro ' + SRV + '.');
let srv = fs.readFileSync(SRV, 'utf8');
if (srv.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (!srv.includes('proyecto-carpeta-nas-v1')) fallo('Falta proyecto-carpeta-nas-v1. Aplícalo primero.');
function uno(buscar, poner, nombre) {
  const n = srv.split(buscar).length - 1;
  if (n !== 1) fallo('server.js: "' + nombre + '" aparece ' + n + ' veces (esperaba 1).');
  srv = srv.replace(buscar, () => poner);
}
uno('function _nasMontado() {',
  '/* proyecto-carpeta-nas-permisos-v1: lo que crea el sistema queda abierto a todos los usuarios del NAS */\n' +
  'function _nasPermiso(p, esDir) { try { fs.chmodSync(p, esDir ? 0o777 : 0o666); } catch (e) { console.error(\'[carpeta-nas] permiso:\', e.message); } }\n' +
  'function _nasMontado() {', 'function _nasMontado');
uno('  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });\n',
  '  if (!fs.existsSync(dest)) { fs.mkdirSync(dest, { recursive: true }); _nasPermiso(dest, true); }\n', 'mkdir de 01 COTIZACION');
uno('        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dest, nom + ext));\n',
  '        if (fs.existsSync(src)) { fs.copyFileSync(src, path.join(dest, nom + ext)); _nasPermiso(path.join(dest, nom + ext), false); }\n', 'copia de la cotización');
uno('  if (!fs.existsSync(absCli)) fs.mkdirSync(absCli);\n',
  '  if (!fs.existsSync(absCli)) { fs.mkdirSync(absCli); _nasPermiso(absCli, true); }\n', 'mkdir del cliente');
uno('  fs.mkdirSync(abs);\n  NAS_SUBS.forEach(s => fs.mkdirSync(path.join(abs, s), { recursive: true }));\n',
  '  fs.mkdirSync(abs); _nasPermiso(abs, true);\n  NAS_SUBS.forEach(s => { fs.mkdirSync(path.join(abs, s), { recursive: true }); _nasPermiso(path.join(abs, s), true); });\n', 'mkdir del proyecto');
try { new vm.Script(require('module').wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis (' + e.message + ').'); }
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificaría server.js. No escribí nada.'); process.exit(0); }
fs.copyFileSync(SRV, SRV + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(SRV, srv);
console.log('✓ server.js (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo. Ahora: pm2 restart orange');
