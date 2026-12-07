/* aplicar-cotizador-uso-diario.js  (se aplica DESPUÉS de aplicar-cotizador-mejoras.js)
 * Cotizador, uso diario:
 *   · Mover partidas y bloques con ▲▼ (también en cotizaciones Autorizadas).
 *   · Duplicar y Eliminar desde "Guardadas" (Duplicar copia también las condiciones).
 *   · Cantidades con decimales.
 *   · Cambios sin guardar: indicador, aviso al salir/recargar/abrir otra, y respaldo automático en el navegador que se ofrece recuperar.
 * (lo de abajo es de la versión anterior y no aplica a este parche)
 * Cotizador:
 *   · Una cotización Autorizada se puede seguir editando (conserva su estatus; el proyecto y la cobranza toman los cambios).
 *   · Utilidad y costo por bloque en el encabezado de cada bloque.
 *   · Condiciones comerciales editables POR COTIZACIÓN (se congelan al guardar; opción "usar como predeterminadas").
 *   · Exportar también en PDF (convierte el mismo Excel con LibreOffice).
 *   · Cotizaciones guardadas: búsqueda al escribir + filtro por estatus.
 *   · El IVA sigue fijo en 16% (no se muestra como editable).
 * Uso:  node aplicar-cotizador-uso-diario.js [carpeta-del-servidor]
 * Idempotente. Si un fragmento no aparece exactamente una vez, ABORTA sin escribir nada y los lista todos. Respaldo .backup-cotuso-<sello>.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const cuenta = (t, s) => t.split(s).length - 1;
const CAMBIOS = { 'server.js': [
 [
  "notas: original.notas, ivaPct: original.iva_pct, estatus: 'Borrador', bloques: original.bloques",
  "notas: original.notas, ivaPct: original.iva_pct, estatus: 'Borrador', bloques: original.bloques,\n    condiciones: original.condiciones ? JSON.parse(original.condiciones) : undefined"
 ]
], 'public/cotizacion.html': [
 [
  "  .condCampo{margin-bottom:9px}\n",
  "  .condCampo{margin-bottom:9px}\n  .mv{border:1px solid var(--linea);background:var(--sup);color:var(--texto-2);border-radius:6px;font-size:10px;line-height:1;padding:3px 6px;cursor:pointer}\n  .mv:hover{border-color:var(--naranja);color:var(--naranja-d)}\n  .acc{display:flex;gap:4px;align-items:center;justify-content:flex-end}\n  .bcab .mvb{display:inline-flex;gap:3px}\n  #sinGuardar{display:none;margin-left:8px;font-size:10.5px;font-weight:800;color:var(--ambar);background:rgba(217,119,6,.13);padding:2px 8px;border-radius:99px}\n  .cotItem .acciones{display:flex;gap:6px;margin-top:7px}\n"
 ],
 [
  "<div class=\"sub\">Folio <b id=\"folio\">COT-…</b></div>",
  "<div class=\"sub\">Folio <b id=\"folio\">COT-…</b><span id=\"sinGuardar\">● Sin guardar</span></div>"
 ],
 [
  "<input type=\"number\" min=\"0\" step=\"1\" value=\"'+p.cantidad+'\" style=\"width:56px\"",
  "<input type=\"number\" min=\"0\" step=\"any\" value=\"'+p.cantidad+'\" style=\"width:64px\""
 ],
 [
  "function tdAccion(bi, pi, p){\n  if (ESTATUS === 'Autorizada') {\n    if (!p.id) return '<td></td>';\n    return '<td><button class=\"xbtn\" style=\"background:#7AC6DD;color:#fff;font-size:10px;padding:2px 5px\"' +\n      ' onclick=\"solicitarCosto(\\'' + p.id + '\\',' + p.costo + ')\">$</button></td>';\n  }\n  return '<td><button class=\"xbtn\" onclick=\"delp(' + bi + ',' + pi + ')\" title=\"Quitar\">×</button></td>';\n}",
  "function tdAccion(bi, pi, p){\n  var n = bloques[bi].partidas.length;\n  return '<td><div class=\"acc\">' +\n    '<button class=\"mv\" onclick=\"movp(' + bi + ',' + pi + ',-1)\" title=\"Subir\"' + (pi===0?' disabled style=\"opacity:.35;cursor:default\"':'') + '>▲</button>' +\n    '<button class=\"mv\" onclick=\"movp(' + bi + ',' + pi + ',1)\" title=\"Bajar\"' + (pi===n-1?' disabled style=\"opacity:.35;cursor:default\"':'') + '>▼</button>' +\n    '<button class=\"xbtn\" onclick=\"delp(' + bi + ',' + pi + ')\" title=\"Quitar\">×</button></div></td>';\n}\nfunction movp(bi,pi,d){ var a = bloques[bi].partidas, k = pi+d; if (k<0 || k>=a.length) return; var t = a[pi]; a[pi] = a[k]; a[k] = t; render(); }\nfunction movb(bi,d){ var k = bi+d; if (k<0 || k>=bloques.length) return; var t = bloques[bi]; bloques[bi] = bloques[k]; bloques[k] = t; render(); }\n"
 ],
 [
  "'<button class=\"xbtn\" style=\"font-size:11.5px;font-weight:600\" onclick=\"delblk('+bi+')\">quitar bloque</button>' +",
  "'<span class=\"mvb\"><button class=\"mv\" onclick=\"movb('+bi+',-1)\" title=\"Subir bloque\"'+(bi===0?' disabled style=\"opacity:.35;cursor:default\"':'')+'>▲</button>' +\n        '<button class=\"mv\" onclick=\"movb('+bi+',1)\" title=\"Bajar bloque\"'+(bi===bloques.length-1?' disabled style=\"opacity:.35;cursor:default\"':'')+'>▼</button></span>' +\n        '<button class=\"xbtn\" style=\"font-size:11.5px;font-weight:600\" onclick=\"delblk('+bi+')\">quitar bloque</button>' +"
 ],
 [
  "          (c.fecha ? ' · <span style=\"color:var(--texto-3)\">'+esc(c.fecha)+'</span>' : '') +\n        '</div></div>';",
  "          (c.fecha ? ' · <span style=\"color:var(--texto-3)\">'+esc(c.fecha)+'</span>' : '') +\n        '</div><div class=\"acciones\" onclick=\"event.stopPropagation()\">' +\n          '<button class=\"btn sec mini\" onclick=\"duplicaCot(\\''+esc(c.id)+'\\')\">⧉ Duplicar</button>' +\n          (c.estatus === 'Autorizada' ? '' : '<button class=\"btn sec mini\" style=\"color:var(--rojo)\" onclick=\"eliminaCot(\\''+esc(c.id)+'\\')\">Eliminar</button>') +\n        '</div></div>';"
 ],
 [
  "function nuevaCot(){\n  cerrarLista();",
  "function nuevaCot(){\n  if (hayCambios() && !confirm('Hay cambios sin guardar. ¿Descartarlos y empezar una cotización nueva?')) return;\n  cerrarLista();"
 ],
 [
  "COND = Object.assign({}, COND_DEF); pintaCond(); pintaEstatus(null); titulo(); render();\n}",
  "COND = Object.assign({}, COND_DEF); pintaCond(); pintaEstatus(null); titulo(); render(); marcaGuardado();\n}"
 ],
 [
  "function abrirCot(id){\n",
  "function abrirCot(id){\n  if (hayCambios() && !confirm('Hay cambios sin guardar. ¿Descartarlos y abrir ' + id + '?')) return;\n"
 ],
 [
  "titulo(); pintaEstatus(r.estatus); render(); ov.classList.add('hide');",
  "titulo(); pintaEstatus(r.estatus); render(); marcaGuardado(); ov.classList.add('hide');"
 ],
 [
  "    titulo(); pintaEstatus(r.estatus); pintaCostoPend();",
  "    titulo(); pintaEstatus(r.estatus); pintaCostoPend(); marcaGuardado();"
 ],
 [
  "function listo(){ $('folio').textContent = FOLIO; titulo(); pintaCond(); render(); $('overlay').classList.add('hide'); }",
  "function listo(){ $('folio').textContent = FOLIO; titulo(); pintaCond(); render(); $('overlay').classList.add('hide'); SAVED = estadoCot(); ofreceBorrador(); iniciaVigilante(); }\n\n/* ── Cambios sin guardar: aviso, indicador y respaldo en este navegador ── */\nvar SAVED = '', DRAFT_KEY = 'od_cot_borrador';\nfunction estadoCot(){\n  return JSON.stringify({ c: cliSel ? cliSel.id : '', n: ($('cliBuscar').value||''), a: $('atencion').value, ci: $('ciudad').value,\n    d: $('desc').value, no: $('notas').value, b: bloques.map(function(b){ return { n:b.nombre, p:b.partidas.map(function(p){\n      return [p.idMaterial,p.descripcion,p.marca,p.modelo,p.unidad,p.cantidad,p.precio,p.costo,p.claveSat]; }) }; }), co: COND });\n}\nfunction marcaGuardado(){ SAVED = estadoCot(); try { localStorage.removeItem(DRAFT_KEY); } catch(e){} pintaSinGuardar(); }\nfunction hayCambios(){ return estadoCot() !== SAVED; }\nfunction pintaSinGuardar(){ var e = $('sinGuardar'); if (e) e.style.display = hayCambios() ? 'inline-block' : 'none'; }\nfunction iniciaVigilante(){\n  setInterval(function(){\n    pintaSinGuardar();\n    if (!hayCambios()) return;\n    var vacio = !bloques.some(function(b){ return b.partidas.length; }) && !$('desc').value.trim() && !$('cliBuscar').value.trim();\n    if (vacio) return;\n    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ts: Date.now(), cotId: COT_ID, estatus: ESTATUS, cliSel: cliSel,\n      cli: $('cliBuscar').value, atencion: $('atencion').value, ciudad: $('ciudad').value, desc: $('desc').value, notas: $('notas').value,\n      bloques: bloques, cond: COND })); } catch(e){}\n  }, 1000);\n  window.addEventListener('beforeunload', function(ev){ if (hayCambios()) { ev.preventDefault(); ev.returnValue = ''; return ''; } });\n}\nfunction ofreceBorrador(){\n  var d = null; try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch(e){}\n  if (!d || !d.bloques) return;\n  var cuando = new Date(d.ts).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });\n  if (!confirm('Hay una cotización sin guardar de ' + cuando + (d.desc ? ' («' + d.desc + '»)' : '') + '.\\n\\n¿Quieres recuperarla?')) { try { localStorage.removeItem(DRAFT_KEY); } catch(e){} return; }\n  COT_ID = d.cotId || null; cliSel = d.cliSel || null;\n  $('cliBuscar').value = d.cli || ''; $('atencion').value = d.atencion || ''; $('ciudad').value = d.ciudad || ''; $('desc').value = d.desc || ''; $('notas').value = d.notas || '';\n  bloques = d.bloques || []; COND = Object.assign({}, COND_DEF, d.cond || {});\n  $('folio').textContent = COT_ID || FOLIO; pintaCond(); pintaEstatus(d.estatus || null); titulo(); render(); pintaSinGuardar();\n}\nfunction duplicaCot(id){\n  if (hayCambios() && !confirm('Hay cambios sin guardar. ¿Descartarlos y duplicar ' + id + '?')) return;\n  google.script.run.withSuccessHandler(function(r){ SAVED = estadoCot(); cerrarLista(); abrirCot(r.id); })\n    .withFailureHandler(function(e){ alert(e.message); }).duplicarCotizacion(TOKEN, id);\n}\nfunction eliminaCot(id){\n  if (!confirm('¿Eliminar ' + id + '? Esto no se puede deshacer.')) return;\n  google.script.run.withSuccessHandler(function(){\n    if (COT_ID === id) { SAVED = estadoCot(); COT_ID = null; nuevaCot(); }\n    cerrarLista(); abrirLista();\n  }).withFailureHandler(function(e){ alert(e.message); }).eliminarCotizacion(TOKEN, id);\n}"
 ]
] };
const nuevos = {}, errores = [];
for (const rel of Object.keys(CAMBIOS)) {
  const ruta = path.join(base, rel);
  if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
  let t = fs.readFileSync(ruta, 'utf8');
  if (t.includes('aplicar-cotizador-uso-diario')) { nuevos[rel] = null; continue; }
  if (!t.includes('aplicar-cotizador-mejoras')) { errores.push('en ' + rel + ': primero aplica aplicar-cotizador-mejoras.js'); continue; }
  let malo = false;
  for (const [a, b] of CAMBIOS[rel]) {
    const n = cuenta(t, a);
    if (n !== 1) { errores.push('en ' + rel + ' el fragmento aparece ' + n + ' veces (debe ser 1):\n    ' + a.slice(0, 150).replace(/\n/g, '\n    ')); malo = true; continue; }
    t = t.replace(a, () => b);
  }
  if (malo) continue;
  if (rel === 'server.js') t = t.replace('api.exportarCotizacion =', '/* aplicar-cotizador-uso-diario */\napi.exportarCotizacion =');
  else t = t.replace('</body>', '<!-- aplicar-cotizador-uso-diario -->\n</body>');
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
  fs.copyFileSync(ruta, ruta + '.backup-cotuso-' + sello);
  fs.writeFileSync(ruta, nuevos[rel], 'utf8');
  console.log('cambios: ' + rel + '   (respaldo .backup-cotuso-' + sello + ')');
}
console.log('\nListo. Reinicia: pm2 restart orange');
console.log('Para el PDF el servidor necesita LibreOffice (el mismo del estado de cuenta): which soffice');
