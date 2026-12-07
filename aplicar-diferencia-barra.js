/* aplicar-diferencia-barra.js  (marca: diferencia-barra-v1)
   QUÉ HACE (pedido de Rodolfo, 27/11/2026, eligió la opción B de la maqueta):
   La diferencia cotizado contra comprado ya NO usa rojo ni verde.
   - Tablero, tabla "Proyectos · cotizado contra real": la columna "Diferencia" pasa a
     "Comprado contra cotizado" con una barra. La rayita oscura es lo cotizado; se llena en
     azul conforme se compra y lo que pasa de la rayita se ve en naranja. Abajo dice
     "NN% comprado" y, si lo hay, "▲ $X de más" (naranja) o "▼ $X de menos" (azul).
   - Tablero, tarjeta "Sobrecosto / Ahorro en compras": naranja / azul en lugar de rojo / verde.
   - Proyectos: columna "Desfase" de la lista y renglón "Material" del Resumen económico
     con la misma barra (antes un proyecto sin compras salía como "-$955,277" en verde).
   - Proyectos: la tabla del Resumen económico ya cabe completa en su tarjeta (antes la
     columna Diferencia quedaba cortada a la derecha).
   - Proyectos: los montos de diferencia que quedan (Impacto del comparativo de compras,
     Impacto precio, Utilidad) en naranja / azul.
   Lo que NO cambia: cálculos del servidor, filtro "Con sobrecosto", avance de instalación,
   estatus y demás colores.
   Toca: public/tablero.html y public/proyectos.html (respaldos *.backup-diferencia-barra-<sello>).
   Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-diferencia-barra.js --simular
                                 node aplicar-diferencia-barra.js   (no hace falta reiniciar; Ctrl+F5)
   Reversa: copiar cada *.backup-diferencia-barra-<sello> sobre su archivo. */
const fs = require('fs'), path = require('path');
const SIM = process.argv.includes('--simular');
const MARCA = 'diferencia-barra-v1', TAG = 'diferencia-barra';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };

const RUTAS = { tablero: path.join(DIR, 'public', 'tablero.html'), proyectos: path.join(DIR, 'public', 'proyectos.html') };
const src = {};
for (const k in RUTAS) {
  if (!fs.existsSync(RUTAS[k])) fallo('No encuentro ' + RUTAS[k] + '.');
  src[k] = fs.readFileSync(RUTAS[k], 'utf8');
}
const marcados = Object.keys(src).filter(k => src[k].includes(MARCA));
if (marcados.length === 2) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.length === 1) fallo('Solo ' + marcados[0] + '.html trae ' + MARCA + ' (estado mezclado). Restaura el respaldo.');

/* Reemplazo que exige exactamente 1 coincidencia */
function uno(k, buscar, poner, nombre) {
  const re = buscar instanceof RegExp ? new RegExp(buscar.source, buscar.flags.replace('g', '') + 'g') : null;
  const n = re ? (src[k].match(re) || []).length : src[k].split(buscar).length - 1;
  if (n !== 1) fallo(k + '.html: "' + nombre + '" aparece ' + n + ' veces (esperaba 1).');
  src[k] = src[k].replace(re ? new RegExp(buscar.source, buscar.flags.replace('g', '')) : buscar, () => poner);
}

/* ── Lo común: estilos + función de la barra, antes de </head> ── */
const COMUN = String.raw`<style>/* diferencia-barra-v1: cotizado contra comprado sin rojo ni verde */
  .difB{display:inline-flex;flex-direction:column;gap:5px;min-width:150px;vertical-align:middle}
  .difB .br{position:relative;height:8px;border-radius:99px;background:var(--linea,#e5e7eb);width:150px}
  .difB .br i{position:absolute;top:0;bottom:0;left:0;border-radius:99px;background:var(--azul,#4FA8C4)}
  .difB .br i.sb{background:var(--naranja,#F98419);border-radius:0 99px 99px 0}
  .difB .br b{position:absolute;top:-4px;bottom:-4px;width:2px;border-radius:1px;background:var(--texto,#1f2937);left:80%}
  .difB .tx{font-size:11px;color:var(--texto-2,#6b7280);white-space:nowrap;font-weight:600}
  .difB.ch{min-width:96px;align-items:flex-end} .difB.ch .br{width:96px} .difB.ch .tx{white-space:normal;text-align:right;line-height:1.35}
  .difB .tx .mas{color:#E0710B;font-weight:700} .difB .tx .menos{color:#2b7d99;font-weight:700}
  .pill.dmas{background:rgba(249,132,25,.14);color:#E0710B}
  .pill.dmenos{background:rgba(79,168,196,.16);color:#2b7d99}
  .cifra .v.dmas{color:#E0710B} .cifra .v.dmenos{color:#2b7d99}
</style>
<script>/* diferencia-barra-v1 */
function odDifBarra(cot, comp, impacto, chico){
  cot = Number(cot) || 0; comp = Number(comp) || 0;
  var f = new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN',maximumFractionDigits:0});
  var MARCA = 80;   /* la rayita (lo cotizado) va al 80% del ancho; el 20% restante es para lo que excede */
  var azul = 0, nar = 0, txt;
  /* Diferencia a mostrar: la del servidor si viene (impacto de precio); si no, solo el excedente. */
  var dif = (impacto != null) ? Number(impacto) || 0 : (comp > cot ? comp - cot : 0);
  if (cot <= 0) {
    if (comp <= 0) return '<span class="difB' + (chico ? ' ch' : '') + '"><span class="tx">—</span></span>';
    nar = 100;
    txt = '<span class="mas">▲ ' + f.format(comp) + ' sin cotizar</span>';
  } else {
    azul = Math.min(comp, cot) / cot * MARCA;
    if (comp > cot) nar = Math.min((comp - cot) / cot, 0.25) * MARCA;
    var pct = comp / cot * 100;
    var pctTx = (pct > 0 && pct < 1) ? '<1' : String(Math.round(pct));
    if (comp <= 0) txt = 'Sin compras aún';
    else {
      txt = pctTx + '% comprado';
      if (dif >= 1) txt += ' · <span class="mas">▲ ' + f.format(dif) + ' de más</span>';
      else if (dif <= -1) txt += ' · <span class="menos">▼ ' + f.format(-dif) + ' de menos</span>';
      else if (Math.abs(comp - cot) < 1) txt = '100% · exacto';
    }
  }
  var t = 'Cotizado ' + f.format(cot) + ' · Comprado ' + f.format(comp) +
          (dif >= 1 ? ' · Pagamos de más ' + f.format(dif) : dif <= -1 ? ' · Pagamos de menos ' + f.format(-dif) : '');
  var barra = '<span class="br">' +
    (azul > 0 ? '<i style="width:' + azul.toFixed(1) + '%"></i>' : '') +
    (nar > 0 ? '<i class="sb" style="left:' + (cot <= 0 ? 0 : MARCA) + '%;width:' + nar.toFixed(1) + '%' + (cot <= 0 ? ';border-radius:99px' : '') + '"></i>' : '') +
    (cot > 0 ? '<b></b>' : '') + '</span>';
  return '<span class="difB' + (chico ? ' ch' : '') + '" title="' + t + '">' + barra + '<span class="tx">' + txt + '</span></span>';
}
</script>
`;
for (const k in src) {
  const n = src[k].split('</head>').length - 1;
  if (n !== 1) fallo(k + '.html: "</head>" aparece ' + n + ' veces (esperaba 1).');
  src[k] = src[k].replace('</head>', () => COMUN + '</head>');
}

/* ── Tablero ── */
uno('tablero', `'<th class="num">Diferencia</th>`, `'<th style="min-width:160px">Comprado contra cotizado</th>`, 'encabezado Diferencia');
uno('tablero',
  /'<td class="num"><span class="pill ' \+ cls \+ '">' \+ txt \+\s*\(p\.impactoPct == null \? '' : ' · ' \+ \(p\.impactoPct > 0 \? '\+' : ''\) \+ p\.impactoPct \+ '%'\) \+ '<\/span><\/td>' \+/,
  `'<td>' + odDifBarra(p.totalCotizado, p.totalReal, p.impactoPrecio) + '</td>' + /* diferencia-barra-v1 */`,
  'celda Diferencia');
uno('tablero', `imp > 0 ? 'mal' : (imp < 0 ? 'bien' : '')));`, `imp > 0 ? 'dmas' : (imp < 0 ? 'dmenos' : '')));`, 'color de la tarjeta Sobrecosto');

/* ── Proyectos ── */
uno('proyectos', `function colorDesfase(v){ return v > 0 ? 'mal' : v < 0 ? 'ok' : 'gris'; }`,
  `function colorDesfase(v){ return v > 0 ? 'dmas' : v < 0 ? 'dmenos' : 'gris'; }   /* diferencia-barra-v1: sin rojo ni verde */`, 'colorDesfase');
uno('proyectos', `var cls = r.impactoPrecio > 0 ? 'mal' : r.impactoPrecio < 0 ? 'ok' : 'gris';`,
  `var cls = colorDesfase(r.impactoPrecio);`, 'color de Impacto por material');
uno('proyectos', `<th class="num ocultaMini">Desfase</th>`, `<th class="ocultaMini" style="min-width:160px">Comprado contra cotizado</th>`, 'encabezado Desfase');
uno('proyectos',
  /'<td class="num ocultaMini">' \+\s*\(p\.desfase !== 0 \? '<span class="pill ' \+ dCls \+ '">' \+\s*\(p\.desfase > 0 \? '\+' : ''\) \+ pesos\.format\(p\.desfase\) \+ '<\/span>' :\s*'<span class="pill gris">en línea<\/span>'\) \+ '<\/td>';/,
  `'<td class="ocultaMini">' + odDifBarra(p.meta && p.meta.costoMaterial, p.comprado && p.comprado.importe, null) + '</td>';   /* diferencia-barra-v1 */`,
  'celda Desfase de la lista');
uno('proyectos',
  /'<td class="num"><span class="pill ' \+ colorDesfase\(desfase\) \+ '">' \+\s*\(desfase > 0 \? '\+' : ''\) \+ pesos\.format\(desfase\) \+ '<\/span><\/td><\/tr>';/,
  `'<td class="num">' + odDifBarra(m.costoMaterial, c.importe, null, true) + '</td></tr>';   /* diferencia-barra-v1 */`,
  'renglón Material del Resumen económico');

uno('proyectos', `<h3 class="tituloTarj">Resumen económico</h3><div class="scrollx"><table>`,
  `<h3 class="tituloTarj">Resumen económico</h3><div class="scrollx"><table style="min-width:0">`, 'tabla del Resumen económico (que quepa sin recorrer)');

/* ── Revisión de sintaxis de los <script> en línea ── */
const vm = require('vm');
for (const k in src) {
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
  while ((m = re.exec(src[k]))) {
    i++;
    try { new vm.Script(m[1], { filename: k + '.html#script' + i }); }
    catch (e) { fallo(k + '.html: el script ' + i + ' quedaría con error de sintaxis (' + e.message + ').'); }
  }
}

if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificarían tablero.html y proyectos.html. No escribí nada.'); process.exit(0); }
for (const k in src) {
  fs.copyFileSync(RUTAS[k], RUTAS[k] + '.backup-' + TAG + '-' + sello);
  fs.writeFileSync(RUTAS[k], src[k]);
  console.log('✓ ' + k + '.html (respaldo .backup-' + TAG + '-' + sello + ')');
}
console.log('Listo. Recarga Tablero y Proyectos con Ctrl+F5.');
