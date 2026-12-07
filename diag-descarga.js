/* diag-descarga.js — no cambia nada (solo una petición de prueba). Diagnóstico de la descarga del estado de cuenta (20/11/2026).
   Uso (en /root/orange-local):  node diag-descarga.js ESTADO-DE-CUENTA-COB-064-con-reportes.pdf rodolfo
   1) Muestra lo que el candado anotó hoy sobre descargas (quién, qué faltó).
   2) Con la sesión más reciente de ese usuario (el segundo dato) pide el archivo al servidor local con ?t=, con cookie
      y sin nada, e imprime el código de respuesta. No imprime la sesión. */
const path = require('path'), http = require('http');
const Database = require(path.join(__dirname, 'node_modules', 'better-sqlite3'));
const db = new Database(path.join(__dirname, 'datos.db'), { readonly: true });
const archivo = process.argv[2] || 'ESTADO-DE-CUENTA-COB-064-con-reportes.pdf';
const ruta = '/descargar/estado-cuenta/' + encodeURIComponent(archivo);
const quien = String(process.argv[3] || '').toLowerCase();
const PORT = process.env.PORT || 3000;

console.log('--- candado: descargas anotadas (últimas 10)');
try {
  db.prepare("SELECT fecha, usuario, fn, falta, modo, veces, ultima FROM permisos_registro WHERE fn LIKE '/%' ORDER BY ultima DESC LIMIT 10").all()
    .forEach(r => console.log(r.ultima, r.usuario, r.fn, '| falta:', r.falta, '| modo:', r.modo, '| veces:', r.veces));
} catch (e) { console.log('no pude leer permisos_registro:', e.message); }

const pide = (url, cookie) => new Promise(res => {
  const req = http.get({ host: '127.0.0.1', port: PORT, path: url, headers: cookie ? { Cookie: cookie } : {} }, r => { r.resume(); res(r.statusCode + ' ' + (r.headers['content-type'] || '')); });
  req.on('error', e => res('error ' + e.message));
});
(async () => {
  console.log('--- pruebas contra el servidor local, archivo: ' + archivo);
  console.log('sin sesión           :', await pide(ruta));
  const f = db.prepare("SELECT s.token, p.usuario FROM sesiones s JOIN personal p ON p.id = s.id_personal WHERE s.expira > ? AND (? = '' OR lower(p.usuario) = ?) ORDER BY s.rowid DESC LIMIT 1").get(Date.now(), quien, quien);
  if (!f) { console.log('no hay sesión vigente' + (quien ? ' de ' + quien : '')); return; }
  console.log((f.usuario + ' con ?t=').padEnd(21), ':', await pide(ruta + '?t=' + encodeURIComponent(f.token)));
  console.log((f.usuario + ' con cookie').padEnd(21), ':', await pide(ruta, 'od_token=' + encodeURIComponent(f.token)));
})();
