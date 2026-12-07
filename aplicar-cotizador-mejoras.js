/* aplicar-cotizador-mejoras.js
 * Cotizador:
 *   · Una cotización Autorizada se puede seguir editando (conserva su estatus; el proyecto y la cobranza toman los cambios).
 *   · Utilidad y costo por bloque en el encabezado de cada bloque.
 *   · Condiciones comerciales editables POR COTIZACIÓN (se congelan al guardar; opción "usar como predeterminadas").
 *   · Exportar también en PDF (convierte el mismo Excel con LibreOffice).
 *   · Cotizaciones guardadas: búsqueda al escribir + filtro por estatus.
 *   · El IVA sigue fijo en 16% (no se muestra como editable).
 * Uso:  node aplicar-cotizador-mejoras.js [carpeta-del-servidor]
 * Idempotente. Si un fragmento no aparece exactamente una vez, ABORTA sin escribir nada y los lista todos. Respaldo .backup-cotmej-<sello>.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const cuenta = (t, s) => t.split(s).length - 1;
const CAMBIOS = { 'server.js': [
 [
  "      if (prev.estatus === 'Autorizada') throw new Error('La cotización ' + id + ' ya está autorizada. Duplícala en vez de editarla.');\n",
  ""
 ],
 [
  "iva_pct=?,notas=?,estatus=? WHERE id=?`)",
  "iva_pct=?,notas=?,estatus=?,condiciones=COALESCE(?,condiciones) WHERE id=?`)"
 ],
 [
  "t.utilidad, ivaPct, d.notas || '', d.estatus || prev.estatus, id);",
  "t.utilidad, ivaPct, d.notas || '', prev.estatus === 'Autorizada' ? 'Autorizada' : (d.estatus || prev.estatus), d.condiciones ? condicionesJSON : null, id);"
 ],
 [
  "    bloques: db.prepare('SELECT nombre FROM bloques ORDER BY nombre').all().map(r => r.nombre),\n    estatus: ESTATUS_COT",
  "    bloques: db.prepare('SELECT nombre FROM bloques ORDER BY nombre').all().map(r => r.nombre),\n    condiciones: condicionesActuales(),\n    estatus: ESTATUS_COT"
 ],
 [
  "FROM cotizaciones WHERE 1=1`;\n  const args = [];\n  if (filtro && filtro.estatus) { sql += ' AND estatus=?'; args.push(filtro.estatus); }\n  if (filtro && filtro.idCliente) { sql += ' AND id_cliente=?'; args.push(filtro.idCliente); }\n  sql += ' ORDER BY id DESC LIMIT 200';",
  "FROM cotizaciones WHERE 1=1`;\n  const args = [];\n  if (filtro && filtro.estatus) { sql += ' AND estatus=?'; args.push(filtro.estatus); }\n  if (filtro && filtro.idCliente) { sql += ' AND id_cliente=?'; args.push(filtro.idCliente); }\n  sql += ' ORDER BY id DESC LIMIT 1000';"
 ],
 [
  "api.exportarCotizacion = (token, id) => {",
  "api.exportarCotizacion = (token, id, formato) => {"
 ],
 [
  "  return { id: c.id, url: '/descargar/cotizacion/' + encodeURIComponent(c.id) + '.xlsx' };\n};",
  "  if (formato === 'pdf') {\n    /* PDF: se convierte el mismo Excel con LibreOffice, así sale idéntico a la plantilla. */\n    const pdf = path.join(DIR_COT, c.id + '.pdf');\n    try {\n      if (fs.existsSync(pdf)) fs.unlinkSync(pdf);\n      execFileSync('soffice', ['-env:UserInstallation=file://' + path.join(DIR_COT, '.lo'), '--headless', '--convert-to', 'pdf', '--outdir', DIR_COT, salida],\n                   { encoding: 'utf8', timeout: 120000 });\n      if (!fs.existsSync(pdf)) throw new Error('LibreOffice no generó el PDF');\n    } catch (e) {\n      throw new Error('No se pudo generar el PDF (¿está instalado LibreOffice?): ' + String(e.stderr || e.message).slice(0, 300));\n    }\n    return { id: c.id, url: '/descargar/cotizacion/' + encodeURIComponent(c.id) + '.pdf' };\n  }\n  return { id: c.id, url: '/descargar/cotizacion/' + encodeURIComponent(c.id) + '.xlsx' };\n};"
 ]
], 'public/cotizacion.html': [
 [
  "  .cotItem:hover{background:var(--sup-2)}\n",
  "  .cotItem:hover{background:var(--sup-2)}\n  #capaLista .caja{display:flex;flex-direction:column;max-height:calc(100vh - 72px)}\n  #lcuerpo{overflow-y:auto;flex:1;min-height:80px}\n  .lfiltros{padding:10px 18px;border-bottom:1px solid var(--linea);display:grid;gap:9px}\n  .lfiltros input{width:100%;box-sizing:border-box;padding:9px 12px;border:1.5px solid var(--linea);border-radius:9px;font-family:inherit;font-size:13px;background:var(--sup);color:var(--texto);outline:none}\n  .lfiltros input:focus{border-color:var(--naranja)}\n  .chipsL{display:flex;gap:6px;flex-wrap:wrap}\n  .chipsL button{font-family:inherit;font-size:11.5px;font-weight:700;padding:5px 11px;border-radius:99px;border:1px solid var(--linea);background:var(--sup);color:var(--texto-2);cursor:pointer}\n  .chipsL button.on{background:var(--texto);color:var(--sup);border-color:var(--texto)}\n  .chipsL button i{font-style:normal;opacity:.65;margin-left:4px}\n  .bcab .butil{margin-left:auto;font-size:11.5px;color:var(--texto-2);font-weight:600;white-space:nowrap}\n  .bcab .butil b{font-weight:800}\n  .bcab .butil + .bsub{margin-left:14px}\n  .condCampo{margin-bottom:9px}\n  .condCampo label{display:block;font-size:11px;font-weight:700;color:var(--texto-2);margin-bottom:3px}\n  .condCampo input,.condCampo textarea{width:100%;box-sizing:border-box;padding:7px 10px;border:1.5px solid var(--linea);border-radius:8px;font-family:inherit;font-size:12.5px;background:var(--sup);color:var(--texto);outline:none;resize:vertical}\n  .condCampo input:focus,.condCampo textarea:focus{border-color:var(--naranja)}\n"
 ],
 [
  "<button class=\"btn sec\" id=\"btnExcel\" onclick=\"descargarExcel()\">⬇<span class=\"rotulo\"> Excel</span></button>",
  "<button class=\"btn sec\" id=\"btnExcel\" onclick=\"descargarExcel('xlsx')\">⬇<span class=\"rotulo\"> Excel</span></button>\n        <button class=\"btn sec\" id=\"btnPdf\" onclick=\"descargarExcel('pdf')\">⬇<span class=\"rotulo\"> PDF</span></button>"
 ],
 [
  "        '<span class=\"bsub\">Subtotal <b class=\"subval\">'+fmt.format(round(sub))+'</b></span></div>' +",
  "        '<span class=\"butil\">'+utilTxt(b)+'</span>' +\n        '<span class=\"bsub\">Subtotal <b class=\"subval\">'+fmt.format(round(sub))+'</b></span></div>' +"
 ],
 [
  "    var sv = blk.querySelector('.subval'); if (sv) sv.textContent = fmt.format(round(s));",
  "    var sv = blk.querySelector('.subval'); if (sv) sv.textContent = fmt.format(round(s));\n    var bu = blk.querySelector('.butil'); if (bu) bu.innerHTML = utilTxt(bloques[bi]);"
 ],
 [
  "function render(){\n",
  "/* Costo y utilidad de un bloque (se ve en su encabezado). */\nfunction utilTxt(b){\n  var v = 0, c = 0;\n  b.partidas.forEach(function(p){ v += p.cantidad*p.precio; c += p.cantidad*p.costo; });\n  var u = v - c, pct = v > 0 ? Math.round(u/v*1000)/10 : null;\n  return 'Costo <b>'+fmt.format(round(c))+'</b> · Utilidad <b style=\"color:'+(u<0?'var(--rojo)':'var(--verde)')+'\">'+fmt.format(round(u))+(pct==null?'':' ('+pct+'%)')+'</b>';\n}\nfunction render(){\n"
 ],
 [
  "Al autorizarla se congela y nace el proyecto.",
  "Al autorizarla nace su proyecto."
 ],
 [
  "Congelada. Duplícala si necesitas cambiarla.",
  "Autorizada. Si la editas, el proyecto y la cobranza toman los cambios al guardar."
 ],
 [
  "(e==='Autorizada' ? ' Ya no se podrá editar.' : '')",
  "(e==='Autorizada' ? ' Se creará su proyecto.' : '')"
 ],
 [
  "          <div class=\"tarjeta\">\n            <h2>Notas</h2>",
  "          <div class=\"tarjeta\">\n            <h2>Condiciones comerciales</h2>\n            <div class=\"sub\">Solo de esta cotización · salen en el Excel y el PDF</div>\n            <div class=\"cuerpo\">\n              <details id=\"condDet\"><summary style=\"cursor:pointer;font-size:12.5px;font-weight:700;color:var(--naranja-d)\">Ver / editar</summary>\n                <div id=\"condForma\" style=\"margin-top:10px\"></div></details>\n              <div style=\"display:flex;gap:8px;flex-wrap:wrap;margin-top:10px\">\n                <button class=\"btn sec mini\" onclick=\"condPred(false)\">Restablecer</button>\n                <button class=\"btn sec mini\" onclick=\"condPred(true)\">Usar como predeterminadas</button>\n              </div>\n            </div>\n          </div>\n\n          <div class=\"tarjeta\">\n            <h2>Notas</h2>"
 ],
 [
  "    FOLIO = res.folio || FOLIO; CLIENTES = res.clientes || []; CATALOGO = res.productos || [];\n    listo();",
  "    FOLIO = res.folio || FOLIO; CLIENTES = res.clientes || []; CATALOGO = res.productos || [];\n    COND_DEF = res.condiciones || {}; COND = Object.assign({}, COND_DEF);\n    listo();"
 ],
 [
  "function listo(){ $('folio').textContent = FOLIO; titulo(); render();",
  "function listo(){ $('folio').textContent = FOLIO; titulo(); pintaCond(); render();"
 ],
 [
  "function init(){\n",
  "/* ── Condiciones comerciales de ESTA cotización (se congelan al guardar) ── */\nvar COND_DEF = {}, COND = {};\nvar COND_CAMPOS = [['condComerciales','Condiciones comerciales','a'],['vigencia','Vigencia'],['tiempoEntrega','Tiempo de entrega'],\n  ['instalacion','Instalación'],['jornada','Jornada'],['garantia','Garantía'],['entrega','Lugar de entrega'],\n  ['moneda','Moneda'],['codigoMoneda','Código de moneda'],['notasProyecto','Alcance / notas del proyecto','a'],\n  ['elaboro','Elaboró (vacío: quien exporta)'],['reviso','Revisó'],['correo','Correo'],['puesto','Puesto']];\nfunction pintaCond(){\n  var h = '';\n  COND_CAMPOS.forEach(function(c){\n    var v = COND[c[0]] == null ? '' : COND[c[0]];\n    h += '<div class=\"condCampo\"><label>'+esc(c[1])+'</label>' + (c[2]==='a'\n      ? '<textarea rows=\"4\" data-k=\"'+c[0]+'\" oninput=\"condSet(this)\">'+esc(v)+'</textarea>'\n      : '<input type=\"text\" data-k=\"'+c[0]+'\" value=\"'+esc(v)+'\" oninput=\"condSet(this)\">') + '</div>';\n  });\n  var f = $('condForma'); if (f) f.innerHTML = h;\n}\nfunction condSet(el){ COND[el.getAttribute('data-k')] = el.value; }\nfunction condPred(guardarComo){\n  if (!guardarComo) { COND = Object.assign({}, COND_DEF); pintaCond(); return; }\n  if (!confirm('¿Usar estas condiciones como las predeterminadas para las cotizaciones NUEVAS?')) return;\n  google.script.run.withSuccessHandler(function(r){ COND_DEF = r || COND; alert('Listo: las cotizaciones nuevas empezarán con estas condiciones.'); })\n    .withFailureHandler(function(e){ alert(e.message); }).setConfiguracion(TOKEN, COND);\n}\nfunction init(){\n"
 ],
 [
  "    generar: !!generar,\n",
  "    generar: !!generar,\n    condiciones: Object.keys(COND).length ? COND : undefined,\n"
 ],
 [
  "$('folio').textContent = FOLIO; pintaEstatus(null); titulo(); render();\n}",
  "$('folio').textContent = FOLIO; COND = Object.assign({}, COND_DEF); pintaCond(); pintaEstatus(null); titulo(); render();\n}"
 ],
 [
  "    titulo(); pintaEstatus(r.estatus); render(); ov.classList.add('hide');",
  "    var cg = {}; try { cg = r.condiciones ? JSON.parse(r.condiciones) : {}; } catch(e) {}\n    COND = Object.assign({}, COND_DEF, cg); pintaCond();\n    titulo(); pintaEstatus(r.estatus); render(); ov.classList.add('hide');"
 ],
 [
  "function descargarExcel(){\n  if (!COT_ID) { alert('Guarda la cotización antes de generar el Excel.'); return; }\n  var b = $('btnExcel'); b.disabled = true; var antes = b.innerHTML; b.textContent = 'Generando…';\n  google.script.run.withSuccessHandler(function(r){\n    b.disabled = false; b.innerHTML = antes; window.location.href = r.url;\n  }).withFailureHandler(function(e){\n    b.disabled = false; b.innerHTML = antes; alert('No se pudo generar: ' + e.message);\n  }).exportarCotizacion(TOKEN, COT_ID);\n}",
  "function descargarExcel(formato){\n  formato = formato === 'pdf' ? 'pdf' : 'xlsx';\n  if (!COT_ID) { alert('Guarda la cotización antes de generar el ' + (formato==='pdf'?'PDF':'Excel') + '.'); return; }\n  var b = $(formato==='pdf' ? 'btnPdf' : 'btnExcel'); b.disabled = true; var antes = b.innerHTML; b.textContent = 'Generando…';\n  google.script.run.withSuccessHandler(function(r){\n    b.disabled = false; b.innerHTML = antes; window.location.href = r.url;\n  }).withFailureHandler(function(e){\n    b.disabled = false; b.innerHTML = antes; alert('No se pudo generar: ' + e.message);\n  }).exportarCotizacion(TOKEN, COT_ID, formato);\n}\n"
 ],
 [
  "function abrirLista(){\n  google.script.run.withSuccessHandler(function(arr){\n    var h = '<div id=\"capaLista\" onclick=\"cerrarLista(event)\"><div class=\"caja\" onclick=\"event.stopPropagation()\">' +\n      '<div class=\"cab\"><b>Cotizaciones guardadas</b>' +\n      '<button class=\"btn sec mini\" style=\"margin-left:auto\" onclick=\"nuevaCot()\">＋ Nueva</button>' +\n      '<button class=\"btn sec mini\" onclick=\"cerrarLista()\">Cerrar</button></div>';\n    if (!arr.length) {\n      h += '<div class=\"vacio\">Todavía no hay cotizaciones guardadas.</div>';\n    } else {\n      h += arr.map(function(c){\n        var clase = c.estatus==='Autorizada' ? 'ok' : (c.estatus==='Rechazada' ? 'mal' : 'info');\n        return '<div class=\"cotItem\" onclick=\"abrirCot(\\''+esc(c.id)+'\\')\">' +\n          '<div style=\"display:flex;gap:9px;align-items:center\">' +\n            '<b style=\"font-size:13px\">'+esc(c.id)+'</b>' +\n            '<span style=\"font-size:12.5px\">'+esc(c.cliente||'')+'</span>' +\n            '<span class=\"pill '+clase+'\" style=\"margin-left:auto\">'+esc(c.estatus||'')+'</span></div>' +\n          '<div style=\"font-size:11.5px;color:var(--texto-3);margin-top:2px\">'+esc(c.descripcion||'')+'</div>' +\n          '<div style=\"font-size:12.5px;margin-top:3px\">'+fmt.format(c.total||0) +\n            (c.utilidadPct==null ? '' : ' · <b style=\"color:'+(c.utilidadPct<0?'var(--rojo)':'var(--verde)')+'\">'+c.utilidadPct+'%</b>') +\n          '</div></div>';\n      }).join('');\n    }\n    h += '</div></div>';\n    document.body.insertAdjacentHTML('beforeend', h);\n  }).withFailureHandler(function(e){ alert(e.message); }).listarCotizaciones(TOKEN, {});\n}",
  "var LISTA = [], LF = { q: '', est: '' };\nfunction abrirLista(){\n  google.script.run.withSuccessHandler(function(arr){\n    LISTA = arr || []; LF = { q: '', est: '' };\n    var h = '<div id=\"capaLista\" onclick=\"cerrarLista(event)\"><div class=\"caja\" onclick=\"event.stopPropagation()\">' +\n      '<div class=\"cab\"><b>Cotizaciones guardadas</b><span id=\"lCnt\" style=\"font-size:12px;color:var(--texto-3)\"></span>' +\n      '<button class=\"btn sec mini\" style=\"margin-left:auto\" onclick=\"nuevaCot()\">＋ Nueva</button>' +\n      '<button class=\"btn sec mini\" onclick=\"cerrarLista()\">Cerrar</button></div>' +\n      '<div class=\"lfiltros\"><input id=\"lq\" type=\"text\" autocomplete=\"off\" placeholder=\"Buscar por folio, cliente o descripción…\" oninput=\"LF.q=this.value;pintaLista()\">' +\n      '<div class=\"chipsL\" id=\"lChips\"></div></div><div id=\"lcuerpo\"></div></div></div>';\n    document.body.insertAdjacentHTML('beforeend', h);\n    pintaLista(); var q = $('lq'); if (q) q.focus();\n  }).withFailureHandler(function(e){ alert(e.message); }).listarCotizaciones(TOKEN, {});\n}\nfunction pintaLista(){\n  var ests = ['', 'Borrador', 'Enviada', 'Autorizada', 'Rechazada'];\n  $('lChips').innerHTML = ests.map(function(e){\n    var n = LISTA.filter(function(c){ return !e || c.estatus === e; }).length;\n    return '<button class=\"'+(LF.est===e?'on':'')+'\" onclick=\"LF.est=\\''+e+'\\';pintaLista()\">'+(e||'Todas')+'<i>'+n+'</i></button>';\n  }).join('');\n  var toks = String(LF.q||'').toUpperCase().split(/\\s+/).filter(Boolean);\n  var arr = LISTA.filter(function(c){\n    if (LF.est && c.estatus !== LF.est) return false;\n    var t = (c.id+' '+(c.cliente||'')+' '+(c.descripcion||'')).toUpperCase();\n    return toks.every(function(k){ return t.indexOf(k) >= 0; });\n  });\n  $('lCnt').textContent = arr.length + (arr.length === 1 ? ' resultado' : ' resultados');\n  $('lcuerpo').innerHTML = !arr.length ? '<div class=\"vacio\">' + (LISTA.length ? 'Nada coincide con la búsqueda.' : 'Todavía no hay cotizaciones guardadas.') + '</div>' :\n    arr.map(function(c){\n      var clase = c.estatus==='Autorizada' ? 'ok' : (c.estatus==='Rechazada' ? 'mal' : 'info');\n      return '<div class=\"cotItem\" onclick=\"abrirCot(\\''+esc(c.id)+'\\')\">' +\n        '<div style=\"display:flex;gap:9px;align-items:center\">' +\n          '<b style=\"font-size:13px\">'+esc(c.id)+'</b>' +\n          '<span style=\"font-size:12.5px\">'+esc(c.cliente||'')+'</span>' +\n          '<span class=\"pill '+clase+'\" style=\"margin-left:auto\">'+esc(c.estatus||'')+'</span></div>' +\n        '<div style=\"font-size:11.5px;color:var(--texto-3);margin-top:2px\">'+esc(c.descripcion||'')+'</div>' +\n        '<div style=\"font-size:12.5px;margin-top:3px\">'+fmt.format(c.total||0) +\n          (c.utilidadPct==null ? '' : ' · <b style=\"color:'+(c.utilidadPct<0?'var(--rojo)':'var(--verde)')+'\">'+c.utilidadPct+'%</b>') +\n          (c.fecha ? ' · <span style=\"color:var(--texto-3)\">'+esc(c.fecha)+'</span>' : '') +\n        '</div></div>';\n    }).join('');\n}"
 ]
] };
const nuevos = {}, errores = [];
for (const rel of Object.keys(CAMBIOS)) {
  const ruta = path.join(base, rel);
  if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
  let t = fs.readFileSync(ruta, 'utf8');
  if (t.includes('aplicar-cotizador-mejoras')) { nuevos[rel] = null; continue; }
  let malo = false;
  for (const [a, b] of CAMBIOS[rel]) {
    const n = cuenta(t, a);
    if (n !== 1) { errores.push('en ' + rel + ' el fragmento aparece ' + n + ' veces (debe ser 1):\n    ' + a.slice(0, 150).replace(/\n/g, '\n    ')); malo = true; continue; }
    t = t.replace(a, () => b);
  }
  if (malo) continue;
  if (rel === 'server.js') t = t.replace('api.exportarCotizacion =', '/* aplicar-cotizador-mejoras */\napi.exportarCotizacion =');
  else t = t.replace('</body>', '<!-- aplicar-cotizador-mejoras -->\n</body>');
  try {
    const src = rel.endsWith('.js') ? t : [...t.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(x => x[1]).join('\n;\n');
    new vm.Script(src, { filename: rel });
  } catch (e) { errores.push('sintaxis en ' + rel + ': ' + e.message); continue; }
  nuevos[rel] = t;
}
if (errores.length) { console.error('ABORTO (no se escribió nada):\n- ' + errores.join('\n- ')); process.exit(1); }
for (const rel of Object.keys(nuevos)) {
  const ruta = path.join(base, rel);
  if (nuevos[rel] === null) { console.log('sin cambios (ya aplicado): ' + rel); continue; }
  fs.copyFileSync(ruta, ruta + '.backup-cotmej-' + sello);
  fs.writeFileSync(ruta, nuevos[rel], 'utf8');
  console.log('cambios: ' + rel + '   (respaldo .backup-cotmej-' + sello + ')');
}
console.log('\nListo. Reinicia: pm2 restart orange');
console.log('Para el PDF el servidor necesita LibreOffice (el mismo del estado de cuenta): which soffice');
