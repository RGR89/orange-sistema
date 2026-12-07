/* aplicar-compras-pendientes.js — Proyectos › pestaña Compras: bloque "Pendientes por comprar" (alternativa A).
 * Solo cambia public/proyectos.html (pantalla). NO toca el servidor ni la base de datos: usa lo que ya devuelve comparativoCompras
 * (cantCotizada, cantComprada, cantPendiente, pendiente, sustitutos, pendienteComprar), así que el total coincide con "Pendiente de comprar" de abajo.
 * Muestra: 3 tarjetas (monto pendiente · materiales con faltante · avance de compras) y una tabla Solo pendientes / Todos, con barra de avance
 * y etiqueta Sin comprar / Parcial / Completo. La mano de obra no aparece (no se compra).
 *   node aplicar-compras-pendientes.js [carpeta-del-servidor]      (sin pm2 restart; Ctrl+F5)
 * Respaldo: public/proyectos.html.backup-pendcompras-<sello>.  Aborta SIN escribir y lista todo lo que no coincida. Idempotente.
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'proyectos.html');
if (!fs.existsSync(f)) { console.error('FALTA ' + f); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
const MARCA = 'pendientes-compras-v1';
if (s.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }

const A_CSS = '.btnMini:hover{border-color:var(--naranja,#F58220);color:var(--naranja,#F58220)}';
const A_HDR = "var h = '<div class=\"tarjeta\"><h3 class=\"tituloTarj\">Comparativo cotizado vs comprado</h3>';";
const A_FN = '/* ── Desglose de órdenes de entrada por material ── */';

const CSS = '\n  /* ' + MARCA + ' */\n' +
  '  .pcBarra{height:8px;border-radius:5px;background:var(--linea);overflow:hidden;min-width:70px}\n' +
  '  .pcBarra > i{display:block;height:100%;border-radius:5px;background:var(--naranja)}\n' +
  '  .pcBarra.ok > i{background:var(--verde)}\n' +
  '  .pcFila{display:flex;align-items:center;gap:8px}\n' +
  '  .pcSub{font-size:11.5px;color:var(--texto-3);margin-top:2px}\n' +
  '  .pcCab{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}\n' +
  '  .pcCab .filtros{border-bottom:0;padding:0}\n' +
  '  .pcTarj .tituloTarj{padding-bottom:0}\n';

const FN = [
"/* " + MARCA + " — Pendientes por comprar (alternativa A) */",
"var CMP_VER = 'pend';",
"function cmpVer(v){ CMP_VER = v; if (DATOS_CMP) pintaCompras(DATOS_CMP); }",
"function bloquePendientesCmp(d){",
"  var cot = ((d && d.filas) || []).filter(function(r){ return r.cantCotizada > 0; });",
"  if (!cot.length) return '';",
"  var cantP = function(r){ return r.cantPendiente != null ? r.cantPendiente : Math.max(0, (r.cantCotizada || 0) - (r.cantComprada || 0)); };",
"  var montoP = function(r){ return r.pendiente != null ? r.pendiente : cantP(r) * (r.costoCotizado || 0); };",
"  var pend = cot.filter(function(r){ return cantP(r) > 0; }).sort(function(a, b){ return montoP(b) - montoP(a); });",
"  var totPend = d.pendienteComprar != null ? d.pendienteComprar : pend.reduce(function(a, r){ return a + montoP(r); }, 0);",
"  var totCot = cot.reduce(function(a, r){ return a + (r.importeCotizado != null ? r.importeCotizado : (r.cantCotizada || 0) * (r.costoCotizado || 0)); }, 0);",
"  var avance = totCot > 0 ? Math.max(0, Math.min(100, Math.round((1 - totPend / totCot) * 100))) : 0;",
"  var h = '<div class=\"kpis\">';",
"  h += '<div class=\"kpi\"><div class=\"et\">Pendiente por comprar</div><div class=\"nu\" style=\"color:' + (totPend > 0 ? 'var(--ambar)' : 'var(--verde)') + '\">' + pesos.format(totPend) + '</div><div class=\"pie\">valuado al costo cotizado</div></div>';",
"  h += '<div class=\"kpi\"><div class=\"et\">Materiales con faltante</div><div class=\"nu\">' + pend.length + ' <span style=\"font-size:14px;font-weight:500;color:var(--texto-3)\">de ' + cot.length + '</span></div><div class=\"pie\">cotizados en este proyecto</div></div>';",
"  h += '<div class=\"kpi\"><div class=\"et\">Avance de compras</div><div class=\"pcFila\" style=\"margin-top:10px\"><div class=\"pcBarra' + (avance >= 100 ? ' ok' : '') + '\" style=\"flex-grow:1\"><i style=\"width:' + avance + '%\"></i></div><div class=\"nu\" style=\"margin-top:0;font-size:20px\">' + avance + '%</div></div></div>';",
"  h += '</div>';",
"  var lista = CMP_VER === 'todos' ? pend.concat(cot.filter(function(r){ return cantP(r) <= 0; })) : pend;",
"  h += '<div class=\"tarjeta pcTarj\"><div class=\"pcCab\" style=\"padding:14px 18px 12px\"><h3 class=\"tituloTarj\" style=\"padding:0;margin:0\">Pendientes por comprar</h3>' +",
"       '<div class=\"filtros\"><button type=\"button\" class=\"filtro\" aria-pressed=\"' + (CMP_VER !== 'todos') + '\" onclick=\"cmpVer(\\'pend\\')\">Solo pendientes<span class=\"n\">' + pend.length + '</span></button>' +",
"       '<button type=\"button\" class=\"filtro\" aria-pressed=\"' + (CMP_VER === 'todos') + '\" onclick=\"cmpVer(\\'todos\\')\">Todos<span class=\"n\">' + cot.length + '</span></button></div></div>';",
"  if (!lista.length) {",
"    h += '<div class=\"sinDatos\" style=\"padding:26px 20px\"><span class=\"pill ok\">Todo lo cotizado ya se compró</span></div></div>';",
"    return h;",
"  }",
"  h += '<div class=\"scrollx\"><table style=\"min-width:640px\"><thead><tr><th>Material</th><th class=\"num\">Cotiz.</th><th class=\"num\">Comprado</th><th class=\"num\">Pendiente</th><th>Avance</th><th class=\"num\">Monto pend.</th></tr></thead><tbody>';",
"  lista.forEach(function(r){",
"    var cp = cantP(r), comp = r.cantComprada || 0;",
"    var pct = r.cantCotizada > 0 ? Math.max(0, Math.min(100, Math.round((r.cantCotizada - cp) * 100 / r.cantCotizada))) : 0;",
"    var chip = cp <= 0 ? '<span class=\"pill ok\">Completo</span>' : (comp <= 0 ? '<span class=\"pill mal\">Sin comprar</span>' : '<span class=\"pill ojo\">Parcial</span>');",
"    var sub = (r.sustitutos && r.sustitutos.length) ? '<div class=\"pcSub\">cubierto por: ' + r.sustitutos.map(function(x){ return esc(x.nombre); }).join(', ') + '</div>' : '';",
"    h += '<tr><td>' + esc(r.descripcion) + (r.unidad ? '<div class=\"pcSub\">' + esc(r.unidad) + '</div>' : '') + sub + '</td>' +",
"         '<td class=\"num\">' + r.cantCotizada + '</td><td class=\"num\">' + (comp || '—') + '</td>' +",
"         '<td class=\"num\"><b>' + (cp > 0 ? cp : '—') + '</b></td>' +",
"         '<td><div class=\"pcFila\"><div class=\"pcBarra' + (cp <= 0 ? ' ok' : '') + '\" style=\"flex-grow:1\"><i style=\"width:' + pct + '%\"></i></div>' + chip + '</div></td>' +",
"         '<td class=\"num\"><b>' + (cp > 0 ? pesos.format(montoP(r)) : '—') + '</b></td></tr>';",
"  });",
"  h += '</tbody></table></div><div class=\"notaPie\">Pendiente = cotizado menos lo ya comprado para este proyecto. La mano de obra no se compra, por eso no aparece aquí.</div></div>';",
"  return h;",
"}",
""].join('\n');

const errores = [];
const cuenta = (t) => s.split(t).length - 1;
[['CSS (.btnMini:hover)', A_CSS], ['encabezado del comparativo en pintaCompras', A_HDR], ['marca de "Desglose de órdenes de entrada"', A_FN]].forEach(([n, t]) => {
  const c = cuenta(t); if (c !== 1) errores.push(n + ': aparece ' + c + ' veces (debe ser 1)');
});
['function pintaCompras(', 'var pesos =', 'function esc('].forEach(t => { if (!s.includes(t)) errores.push('no encuentro "' + t + '" en proyectos.html'); });
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }

const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-pendcompras-' + sello);
s = s.replace(A_CSS, () => A_CSS + CSS)
     .replace(A_HDR, () => "var h = bloquePendientesCmp(d) + '<div class=\"tarjeta\"><h3 class=\"tituloTarj\">Comparativo cotizado vs comprado</h3>';")
     .replace(A_FN, () => FN + A_FN);
fs.writeFileSync(f, s);
console.log('APLICADO en public/proyectos.html. Respaldo: proyectos.html.backup-pendcompras-' + sello + '\nRecarga con Ctrl+F5 (no hace falta pm2 restart).');
