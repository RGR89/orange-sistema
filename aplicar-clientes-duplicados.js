/* aplicar-clientes-duplicados.js
 * Avisa cuando un cliente ya existe:
 *   · Mientras escribes el nombre en "Nuevo cliente" aparece un aviso naranja con el cliente que ya existe.
 *   · Al guardar, el servidor lo detecta (ignora mayúsculas, acentos, puntos y "S.A. de C.V.") y pregunta si de verdad quieres crearlo otra vez.
 *   · Lo mismo si editas un cliente y le pones el nombre de otro.
 *   · En el cotizador, si escribes un cliente "nuevo" que ya existe, usa el existente en vez de duplicarlo.
 * Toca: server.js, public/clientes.html.   Uso: node aplicar-clientes-duplicados.js [carpeta-del-servidor]
 * Idempotente. Si un fragmento no aparece exactamente una vez, ABORTA sin escribir nada y los lista todos. Respaldo .backup-clidup-<sello>.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const cuenta = (t, s) => t.split(s).length - 1;
const MARCA = 'aplicar-clientes-duplicados';

const HELPER = `/* ${MARCA}: ¿ya existe un cliente con ese nombre? (sin importar mayúsculas, acentos, puntos ni S.A. de C.V.) */
function normCliente(s) {
  let t = String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toUpperCase().replace(/\\./g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
  t = t.replace(/( (SAPI DE CV|SA DE CV|S DE RL DE CV|S DE RL|SAS|SA|AC|SC|SRL))+$/, '').trim();
  return t.replace(/ /g, '');
}
function clienteIgual(nombre, exceptoId) {
  const n = normCliente(nombre); if (!n) return null;
  return db.prepare('SELECT id,nombre,contacto,telefono FROM clientes').all().find(c => c.id !== exceptoId && normCliente(c.nombre) === n) || null;
}
function avisaDuplicado(c) {
  return new Error('Ya existe el cliente «' + c.nombre + '» (' + c.id + ')' + (c.contacto ? ', contacto ' + c.contacto : '') + '. Búscalo en la lista en vez de crearlo otra vez.');
}
`;

const SRV = [
  ['api.crearCliente = (token, d) => {\n  exigir(token);',
   HELPER + 'api.crearCliente = (token, d) => {\n  exigir(token);\n  if (!d.confirmarDuplicado) { const igual = clienteIgual(d.nombre); if (igual) throw avisaDuplicado(igual); }'],
  ['api.actualizarCliente = (token, id, d) => {\n  exigir(token);',
   'api.actualizarCliente = (token, id, d) => {\n  exigir(token);\n  if (!d.confirmarDuplicado) { const igual = clienteIgual(d.nombre, id); if (igual) throw avisaDuplicado(igual); }'],
  ["const nuevo = api.crearCliente(token, { nombre: d.cliente, tipo: 'Comercial', contacto: d.atencion || '' });",
   "const nuevo = clienteIgual(d.cliente) || api.crearCliente(token, { nombre: d.cliente, tipo: 'Comercial', contacto: d.atencion || '' });"]
];

const HTML = [
  [`  var mal = function(e){
    $('btnGuardar').disabled = false;
    errorForma(e && e.message ? e.message : String(e));
  };`,
   `  var mal = function(e){
    $('btnGuardar').disabled = false;
    var m = e && e.message ? e.message : String(e);
    if (CFG.ruta === 'clientes' && /^Ya existe el cliente/.test(m)) {
      if (confirm(m + '\\n\\n¿Crearlo de todos modos?\\n(Aceptar = sí, es otro cliente · Cancelar = revisar la lista)')) {
        d.confirmarDuplicado = true;
        $('btnGuardar').disabled = true;
        var otra = google.script.run.withSuccessHandler(bien).withFailureHandler(function(x){ $('btnGuardar').disabled = false; errorForma(x && x.message ? x.message : String(x)); });
        if (EDITANDO) otra.actualizarCliente(TOKEN, EDITANDO.id, d); else otra.crearCliente(TOKEN, d);
        return;
      }
      errorForma(m); return;
    }
    errorForma(m);
  };`],
  ["  var primero = $('f-' + CFG.campos[0].k); if (primero) primero.focus();",
   `  var primero = $('f-' + CFG.campos[0].k); if (primero) primero.focus();
  /* ${MARCA}: aviso mientras escribes */
  if (CFG.ruta === 'clientes' && $('f-nombre')) {
    var nn = function(s){ return String(s||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toUpperCase().replace(/\\./g,'').replace(/[^A-Z0-9]+/g,' ').trim().replace(/( (SAPI DE CV|SA DE CV|S DE RL DE CV|S DE RL|SAS|SA|AC|SC|SRL))+$/,'').replace(/ /g,''); };
    var av = document.createElement('div');
    av.id = 'avisoDup'; av.style.cssText = 'display:none;margin-top:6px;padding:8px 10px;border-radius:8px;background:#fff4e5;border:1px solid #f0a53a;color:#8a4b00;font-size:13px';
    $('f-nombre').parentNode.appendChild(av);
    var revisa = function(){
      var n = nn($('f-nombre').value), ya = null;
      if (n) ya = (LISTA || []).filter(function(r){ return (!EDITANDO || r.id !== EDITANDO.id) && nn(r.nombre) === n; })[0];
      if (ya) { av.textContent = '⚠ Ya existe un cliente con ese nombre: ' + ya.nombre + ' (' + ya.id + ')' + (ya.contacto ? ' · ' + ya.contacto : '') + '. Revisa la lista antes de crearlo otra vez.'; av.style.display = 'block'; }
      else av.style.display = 'none';
    };
    $('f-nombre').addEventListener('input', revisa);
    revisa();
  }`]
];
const CAMBIOS = { 'server.js': SRV, 'public/clientes.html': HTML };
const nuevos = {}, errores = [];
for (const rel of Object.keys(CAMBIOS)) {
  const ruta = path.join(base, rel);
  if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
  let t = fs.readFileSync(ruta, 'utf8');
  if (t.includes(MARCA)) { nuevos[rel] = null; continue; }
  let malo = false;
  for (const [a, b] of CAMBIOS[rel]) {
    const n = cuenta(t, a);
    if (n !== 1) { errores.push('en ' + rel + ' el fragmento aparece ' + n + ' veces (debe ser 1):\n    ' + a.slice(0, 150).replace(/\n/g, '\n    ')); malo = true; continue; }
    t = t.replace(a, () => b);
  }
  if (malo) continue;
  if (rel !== 'server.js') t = t.replace('</body>', `<!-- ${MARCA} -->\n</body>`);
  try {
    const src = rel.endsWith('.js') ? t : [...t.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(x => x[1]).join('\n;\n');
    new vm.Script(src, { filename: rel });
  } catch (e) { errores.push('sintaxis en ' + rel + ': ' + e.message); continue; }
  nuevos[rel] = t;
}
if (errores.length) { console.error('ABORTO (no se escribió nada):\n- ' + errores.join('\n- ')); process.exit(1); }
let hubo = false;
for (const rel of Object.keys(nuevos)) {
  if (nuevos[rel] === null) { console.log('Ya aplicado: ' + rel); continue; }
  const ruta = path.join(base, rel);
  fs.copyFileSync(ruta, ruta + '.backup-clidup-' + sello);
  fs.writeFileSync(ruta, nuevos[rel]); hubo = true;
  console.log('OK ' + rel + '  (respaldo .backup-clidup-' + sello + ')');
}
console.log(hubo ? 'Listo. Reinicia: pm2 restart orange' : 'Nada que hacer.');
