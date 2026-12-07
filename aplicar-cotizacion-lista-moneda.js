/* aplicar-cotizacion-lista-moneda.js  (marca: cotizacion-lista-moneda-v1)
   — va DESPUÉS de: cotizacion-moneda-v2 (columna cotizaciones.moneda) y permisos-fase2 (si está, se respeta).
   QUÉ HACE (maqueta aprobada por Rodolfo el 26/11/2026, con colores USD azul y MXN verde):
     1) Cotizaciones › Guardadas: cada cotización lleva una etiqueta de moneda antes del total:
        USD en azul o MXN en verde. El total de las de dólares sale con US$ (antes salía con $).
     2) Dos filtros nuevos al final de los chips: MXN y USD (un clic filtra; otro clic en el mismo lo quita).
     3) server.js: listarCotizaciones también devuelve la moneda de cada cotización (no cambia nada más de la respuesta).
   Toca: server.js y public/cotizacion.html (respaldos *.backup-cotizacion-lista-moneda-<sello>). Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-cotizacion-lista-moneda.js --simular
                                 node aplicar-cotizacion-lista-moneda.js ; pm2 restart orange   (luego Ctrl+F5)
   Reversa: copiar los dos *.backup-cotizacion-lista-moneda-<sello> sobre los originales y pm2 restart orange. */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'cotizacion-lista-moneda-v1', TAG = 'cotizacion-lista-moneda';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js'), HTM = path.join(DIR, 'public', 'cotizacion.html');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };

for (const f of [SRV, HTM]) if (!fs.existsSync(f)) fallo('No encuentro ' + f + '.');
let srv = fs.readFileSync(SRV, 'utf8'), htm = fs.readFileSync(HTM, 'utf8');
const marcados = [srv, htm].map(t => t.includes(MARCA));
if (marcados.every(Boolean)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.some(Boolean)) fallo('Los archivos no están en el mismo estado (server.js ' + (marcados[0] ? 'sí' : 'no') + ', cotizacion.html ' + (marcados[1] ? 'sí' : 'no') + ' tienen ' + MARCA + ').');

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) { const n = veces(t, s); if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.'); }

if (!srv.includes('cotizacion-moneda-v2')) fallo('server.js no trae cotizacion-moneda-v2 (columna moneda).');
unico(srv, 'api.listarCotizaciones = (token, filtro) => {', 'api.listarCotizaciones');
const A_LISTEN = 'app.listen(PORT,';
unico(srv, A_LISTEN, A_LISTEN);

/* ── anclas de cotizacion.html ── */
const A_CSS = '  .chipsL{display:flex;gap:6px;flex-wrap:wrap}';
const A_LF1 = "var LISTA = [], LF = { q: '', est: '' };";
const A_LF2 = "    LISTA = arr || []; LF = { q: '', est: '' };";
const A_CHIPS = "    return '<button class=\"'+(LF.est===e?'on':'')+'\" onclick=\"LF.est=\\''+e+'\\';pintaLista()\">'+(e||'Todas')+'<i>'+n+'</i></button>';\n  }).join('');";
const A_FILTRO = "    if (LF.est ? c.estatus !== LF.est : c.estatus === 'Cancelada') return false;";
const A_TOTAL = "        '<div style=\"font-size:12.5px;margin-top:3px\">'+fmt.format(c.total||0) +";
unico(htm, A_CSS, 'estilo .chipsL');
unico(htm, A_LF1, 'var LISTA … LF');
unico(htm, A_LF2, 'LISTA = arr … LF');
unico(htm, A_CHIPS, 'chips de estatus de la lista');
unico(htm, A_FILTRO, 'filtro por estatus de la lista');
unico(htm, A_TOTAL, 'total de cada cotización en la lista');

/* ── servidor: la lista también trae la moneda ── */
const SRV_BLOQUE = [
  '/* cotizacion-lista-moneda-v1: la lista de cotizaciones guardadas también trae la moneda (MXN o USD) */',
  '(function () {',
  '  const _baseLista = api.listarCotizaciones;',
  '  api.listarCotizaciones = function () {',
  '    const r = _baseLista.apply(this, arguments);',
  '    try {',
  '      if (Array.isArray(r) && r.length) {',
  "        const m = {}; db.prepare(\"SELECT id, COALESCE(moneda,'MXN') moneda FROM cotizaciones\").all().forEach(x => { m[x.id] = x.moneda === 'USD' ? 'USD' : 'MXN'; });",
  "        r.forEach(c => { if (c && c.moneda == null) c.moneda = m[c.id] || 'MXN'; });",
  '      }',
  "    } catch (e) { console.error('[cotizacion-lista-moneda]', e.message); }",
  '    return r;',
  '  };',
  '})();',
  '/* /cotizacion-lista-moneda-v1 */',
  ''
].join('\n');
srv = srv.replace(A_LISTEN, () => SRV_BLOQUE + '\n' + A_LISTEN);

/* ── pantalla ── */
const CSS = [
  '  /* cotizacion-lista-moneda-v1 */',
  '  .monL{display:inline-block;padding:1px 7px;border-radius:6px;font-size:10px;font-weight:800;letter-spacing:.05em;border:1px solid;vertical-align:1px;margin-right:6px}',
  '  .monL.usd{background:rgba(79,168,196,.14);border-color:rgba(79,168,196,.45);color:#2b7d99}',
  '  .monL.mxn{background:rgba(22,163,74,.10);border-color:rgba(22,163,74,.35);color:var(--verde)}',
  '  @media (prefers-color-scheme: dark){ .monL.usd{color:#7cc9e3} }',
  '  html[data-tema="oscuro"] .monL.usd{color:#7cc9e3}',
  '  html[data-tema="claro"] .monL.usd{color:#2b7d99}',
  '  .chipsL .sepL{width:1px;background:var(--linea);margin:0 4px;align-self:stretch}',
  '  .chipsL button.monC.on.usd{background:#4FA8C4;border-color:#4FA8C4;color:#fff}',
  '  .chipsL button.monC.on.mxn{background:var(--verde);border-color:var(--verde);color:#fff}',
  ''
].join('\n');
htm = htm.replace(A_CSS, () => CSS + A_CSS);
htm = htm.replace(A_LF1, () => "var LISTA = [], LF = { q: '', est: '', mon: '' };   /* cotizacion-lista-moneda-v1: mon = '' | 'MXN' | 'USD' */");
htm = htm.replace(A_LF2, () => "    LISTA = arr || []; LF = { q: '', est: '', mon: '' };");
htm = htm.replace(A_CHIPS, () => A_CHIPS.replace(/;$/, '') +
  " + '<span class=\"sepL\"></span>' + ['MXN', 'USD'].map(function(m){\n" +
  "    var n = LISTA.filter(function(c){ return c.estatus !== 'Cancelada' && (c.moneda || 'MXN') === m; }).length;\n" +
  "    return '<button class=\"monC '+m.toLowerCase()+(LF.mon===m?' on':'')+'\" onclick=\"LF.mon=(LF.mon===\\''+m+'\\'?\\'\\':\\''+m+'\\');pintaLista()\">'+m+'<i>'+n+'</i></button>';\n" +
  "  }).join('');");
htm = htm.replace(A_FILTRO, () => A_FILTRO + "\n    if (LF.mon && (c.moneda || 'MXN') !== LF.mon) return false;");
htm = htm.replace(A_TOTAL, () =>
  "        '<div style=\"font-size:12.5px;margin-top:3px\">' + (c.moneda === 'USD'\n" +
  "          ? '<span class=\"monL usd\">USD</span>US$' + Number(c.total||0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })\n" +
  "          : '<span class=\"monL mxn\">MXN</span>' + fmt.format(c.total||0)) +");

/* ── revisar y sintaxis ── */
if (veces(htm, MARCA) < 2 || veces(srv, '/* /cotizacion-lista-moneda-v1 */') !== 1) fallo('los archivos no quedaron como esperaba.');
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }
let nScripts = 0;
[...htm.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=["'](?!text\/javascript)[^"']+["'])[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  nScripts++;
  try { new vm.Script(m[1], { filename: 'cotizacion.html#script' + i }); } catch (e) { fallo('un <script> de cotizacion.html quedaría con error de sintaxis: ' + e.message + '.'); }
});
if (!nScripts) fallo('no encontré scripts en cotizacion.html.');

const cambios = [[SRV, srv], [HTM, htm]];
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificarían server.js, cotizacion.html. No escribí nada.'); process.exit(0); }
cambios.forEach(([f, t]) => { fs.copyFileSync(f, f + '.backup-' + TAG + '-' + sello); fs.writeFileSync(f, t); console.log('✓ ' + path.basename(f) + ' (respaldo .backup-' + TAG + '-' + sello + ')'); });
console.log('Listo. Reinicia Orange: pm2 restart orange y recarga Cotizaciones con Ctrl+F5.');
