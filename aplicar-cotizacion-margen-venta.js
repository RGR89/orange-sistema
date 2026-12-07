/* aplicar-cotizacion-margen-venta.js  (marca: cotizacion-margen-venta-v1)  — independiente, no depende de otros parches de cotización conocidos
   QUÉ HACE (en español, para Rodolfo):
     1) La casilla "%" de cada partida de cotización dejaba de calcular el precio de venta como
        "incremento sobre el costo" (markup: precio = costo × (1 + %)) y pasa a calcularlo como
        "margen de ganancia sobre la venta" (precio = costo ÷ (1 − %)). Así, el % que escribes en
        la partida queda IGUAL al % de "Utilidad" que ya mostraba el encabezado de cada bloque y
        los totales de la cotización (que siempre fueron utilidad ÷ venta, no utilidad ÷ costo).
        Ejemplo con tus números: costo $423.40, escribes 40% → antes salía venta $592.76 (utilidad
        28.6% de la venta); ahora sale venta $705.67 (utilidad $282.27, 40.0% de la venta — coincide).
     2) Si escribes 100% o más, no se recalcula el precio (dividir entre cero o negativo no tiene
        sentido); se queda con el precio que ya tenía hasta que captures un % válido.
     3) NO cambia nada más: no toca cómo se guarda la cotización, el PDF impreso (no muestra costo
        ni utilidad), el catálogo (Almacén sigue usando "% Utilidad" como markup, igual que hoy), ni
        ninguna cotización ya guardada (el % nunca se guarda; siempre se recalcula de precio/costo,
        así que una cotización vieja va a MOSTRAR un % distinto al pintarla, aunque sus montos en
        pesos no cambian nada).
   Toca: public/cotizacion.html (respaldo *.backup-cotizacion-margen-venta-<sello>). Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-cotizacion-margen-venta.js --simular
                                 node aplicar-cotizacion-margen-venta.js    (luego solo Ctrl+F5)
   Reversa: copiar el *.backup-cotizacion-margen-venta-<sello> sobre public/cotizacion.html. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'cotizacion-margen-venta-v1', TAG = 'cotizacion-margen-venta';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const HTM = path.join(DIR, 'public', 'cotizacion.html');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(HTM)) fallo('No encuentro ' + HTM + '.');
let htm = fs.readFileSync(HTM, 'utf8');

/* ── idempotencia ── */
if (htm.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) {
  const n = veces(t, s);
  if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.');
}

/* ── anclas: cada una debe aparecer EXACTAMENTE 1 vez ── */
const ANC_PROSA = '   % sobre costo, refresco sin re-render para no robar el foco). Lo nuevo:';
const ANC_INPUT = "        '<td class=\"num\"><input class=\"inpP\" type=\"number\" step=\"0.1\" value=\"'+pctDe(p)+'\" style=\"width:58px\" title=\"% sobre el costo\" oninput=\"updPct('+bi+','+pi+',this.value)\"></td>' +";
const ANC_PCTDE = "/* % de incremento sobre el costo */\nfunction pctDe(p){ return p.costo > 0 ? Math.round(((p.precio-p.costo)/p.costo)*1000)/10 : ''; }";
const ANC_UPDPCT = "function updPct(bi,pi,v){ var p = bloques[bi].partidas[pi]; p.precio = round(p.costo*(1+(+v||0)/100)); refresca(bi,pi,'pct'); }";
unico(htm, ANC_PROSA, 'comentario % sobre costo');
unico(htm, ANC_INPUT, 'input .inpP');
unico(htm, ANC_PCTDE, 'función pctDe');
unico(htm, ANC_UPDPCT, 'función updPct');

/* ── reemplazo exacto (por función, para que $& no se interprete) ── */
htm = htm.replace(ANC_PROSA, () =>
  '   % de margen de ganancia sobre la venta, refresco sin re-render para no robar el foco). Lo nuevo:');
htm = htm.replace(ANC_INPUT, () =>
  "        '<td class=\"num\"><input class=\"inpP\" type=\"number\" step=\"0.1\" max=\"99.9\" value=\"'+pctDe(p)+'\" style=\"width:58px\" title=\"% de margen de ganancia (sobre la venta)\" oninput=\"updPct('+bi+','+pi+',this.value)\"></td>' +");
htm = htm.replace(ANC_PCTDE, () =>
  '/* ' + MARCA + ': % de margen de ganancia sobre la venta (utilidad ÷ precio), ya no sobre el costo */\n' +
  "function pctDe(p){ return p.precio > 0 ? Math.round(((p.precio-p.costo)/p.precio)*1000)/10 : ''; }");
htm = htm.replace(ANC_UPDPCT, () =>
  "function updPct(bi,pi,v){ var p = bloques[bi].partidas[pi], m = +v||0; if (m < 100) p.precio = round(p.costo/(1-m/100)); refresca(bi,pi,'pct'); }");

/* ── sintaxis antes de escribir (cada <script> inline) ── */
[...htm.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=["'](?!text\/javascript)[^"']+["'])[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  try { new vm.Script(m[1], { filename: 'cotizacion.html#script' + i }); } catch (e) { fallo('un <script> de cotizacion.html quedaría con error de sintaxis: ' + e.message + '.'); }
});

/* ── escribir (o simular) ── */
if (SIM) { console.log('SIMULACRO (' + MARCA + '): las 4 anclas coinciden y la sintaxis es válida; se modificaría cotizacion.html. No escribí nada.'); process.exit(0); }
fs.copyFileSync(HTM, HTM + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(HTM, htm);
console.log('✓ cotizacion.html (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo (' + MARCA + '). Solo falta Ctrl+F5 en el navegador (no toca server.js, no hace falta pm2 restart).');
