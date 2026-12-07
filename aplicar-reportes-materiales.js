/* Reportes (técnico), cambios acumulados sobre public/reportes.html:
 *  1) Al quedar el proyecto elegido AUTOMÁTICAMENTE se cargan sus materiales (antes solo al cambiarlo a mano).
 *  2) "Falta por instalar": lista completa con scroll y buscador (si hay más de 8); lo que el técnico ya agregó se
 *     descuenta (desaparece si ya está completo, o queda lo que falta); si quita material, regresa.
 *  3) Aviso si genera un reporte de proyecto con material pendiente sin haber agregado ninguno.
 *  Solo cambia public/reportes.html (con respaldo). Es seguro correrlo otra vez.
 *  Uso:  node aplicar-reportes-proyecto.js [carpeta-del-servidor] */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'reportes.html');
let s = fs.readFileSync(f, 'utf8');
const NUEVO = "/* Lo que falta por instalar. Lo que el t\u00e9cnico ya agreg\u00f3 al reporte se DESCUENTA de aqu\u00ed: si agrega todas\n   las piezas el rengl\u00f3n desaparece; si agrega algunas, queda lo que falta. Si quita material, regresa. */\nvar PEND_NOMBRE = '', PEND_Q = '', PEND_QTY = {};\nfunction cantEnReporte(id){ var t = 0; mats.forEach(function(x){ if (x.idMaterial === id) t += Number(x.cantidad) || 0; }); return t; }\nfunction restante(m){ return Math.max(0, Math.round((m.pendiente - cantEnReporte(m.id)) * 100) / 100); }\nfunction pintaPendientes(nombreProyecto){\n  PEND_NOMBRE = nombreProyecto || 'el proyecto'; PEND_Q = ''; PEND_QTY = {};\n  var c = $('pendientes');\n  var total = PENDIENTES.filter(function(m){ return m.pendiente > 0; }).length;\n  if (!total) { c.style.display = 'none'; c.innerHTML = ''; return; }\n  c.innerHTML = '<div class=\"pend\"><div class=\"t\" id=\"pendTitulo\"></div>' +\n    (total > 8 ? '<input type=\"text\" id=\"pendQ\" class=\"pendQ\" placeholder=\"Buscar en lo pendiente\u2026\" autocomplete=\"off\" oninput=\"PEND_Q=this.value;pintaPendLista()\">' : '') +\n    '<div class=\"pendScroll\" id=\"pendLista\"></div></div>';\n  pintaPendLista();\n}\nfunction pintaPendLista(){\n  var l = $('pendLista'); if (!l) return;\n  var c = $('pendientes');\n  var todos = PENDIENTES.filter(function(m){ return restante(m) > 0; });\n  if (!todos.length) { c.style.display = 'none'; return; }\n  c.style.display = '';\n  var q = PEND_Q.trim().toLowerCase();\n  var vis = q ? todos.filter(function(m){ return ((m.nombre || '') + ' ' + (m.codigo || '')).toLowerCase().indexOf(q) >= 0; }) : todos;\n  $('pendTitulo').textContent = 'Falta por instalar en ' + PEND_NOMBRE + ' (' + todos.length + ')';\n  l.innerHTML = vis.length ? vis.map(function(m){\n    var r = restante(m), ya = cantEnReporte(m.id), v = PEND_QTY[m.id];\n    if (!(v > 0 && v <= r)) v = r;\n    return '<div class=\"pendItem\"><span class=\"n\" title=\"' + esc(m.nombre) + '\">' + esc(m.nombre) + '</span>' +\n      '<span class=\"c\">' + r + ' ' + esc(m.unidad) + (ya > 0 ? ' \u00b7 <b>' + ya + ' agregada' + (ya === 1 ? '' : 's') + '</b>' : '') + '</span>' +\n      '<input class=\"pendCant\" type=\"number\" inputmode=\"decimal\" min=\"0\" step=\"any\" value=\"' + v + '\" aria-label=\"Cantidad a agregar\" oninput=\"PEND_QTY[\\'' + esc(m.id) + '\\']=parseFloat(this.value)\">' +\n      '<button type=\"button\" class=\"btn azul mini\" onclick=\"agregaPendiente(\\'' + esc(m.id) + '\\')\">\uff0b</button></div>';\n  }).join('') : '<div style=\"font-size:12px;color:var(--texto-2);padding:8px 0\">Nada con ese nombre.</div>';\n}\nfunction agregaPendiente(id){\n  var m = PENDIENTES.filter(function(x){ return x.id === id; })[0]; if (!m) return;\n  var r = restante(m); if (r <= 0) return;\n  var q = PEND_QTY[id];\n  if (!(q > 0)) q = r;\n  q = Math.min(q, r);\n  delete PEND_QTY[id];\n  var ya = mats.filter(function(x){ return x.idMaterial === id; })[0];\n  if (ya) ya.cantidad = Math.round((ya.cantidad + q) * 100) / 100;\n  else mats.push({ idMaterial:m.id, nombre:m.nombre, cantidad:q, unidad:m.unidad });\n  render();\n}\n";
const INI = 'function pintaPendientes(nombreProyecto){', FIN = 'function toastErr(e)';
const fallos = [], pasos = [];
const unico = (a, n) => { const k = s.split(a).length - 1; if (k !== n) fallos.push('(' + k + ' veces) ' + a.slice(0, 90)); return k === n; };
const cambia = (a, b) => { if (unico(a, 1)) s = s.replace(a, () => b); };

/* 1) proyecto preseleccionado */
if (!s.includes('onProyecto(true)')) {
  cambia("function onProyecto(){\n", "function onProyecto(auto){\n");
  cambia("    if (!d) return;\n    /* El cliente se pone solo.", "    if (!d) return;\n    if (!auto) {\n    /* El cliente se pone solo.");
  cambia("    PENDIENTES = d.materiales || [];\n    llenaMateriales();\n    pintaPendientes(d.nombre);",
         "    }\n    PENDIENTES = d.materiales || [];\n    llenaMateriales();\n    pintaPendientes(d.nombre);");
  cambia("    sp.value = ULTIMA.id_proyecto;\n}\nfunction onDir()",
         "    sp.value = ULTIMA.id_proyecto;\n  /* Si el proyecto quedó puesto solo, también se traen sus materiales. */\n  onProyecto(true);\n}\nfunction onDir()");
  pasos.push('proyecto preseleccionado');
}
/* 2) lista de pendientes */
if (!s.includes('PEND_QTY')) {
  const i = s.indexOf(INI), j = s.indexOf(FIN);
  if (i < 0 || j < i) fallos.push('no encontré el bloque de pintaPendientes/agregaPendiente');
  else { s = s.slice(0, i) + NUEVO + s.slice(j); pasos.push('lista de pendientes'); }
}
if (!s.includes('function pintaPendLista') || !s.includes('pintaPendLista();\n  var c = $(\'matlist\')')) {
  cambia("function render(){\n  var c = $('matlist');", "function render(){\n  if (typeof pintaPendLista === 'function') pintaPendLista();\n  var c = $('matlist');");
}
if (!s.includes('.pendCant')) {
  const cant = "  .pendCant{width:62px;flex:none;font-family:inherit;font-size:13px;text-align:right;padding:5px 6px;border:1px solid rgba(249,132,25,.35);border-radius:8px;background:#fff;color:inherit}\n  .pendItem .c b{color:var(--naranja-d)}\n";
  const scroll = "  .pendScroll{max-height:300px;overflow-y:auto;padding-right:4px;margin-top:4px}\n  .pendQ{width:100%;margin:6px 0 2px;font-family:inherit;font-size:13px;padding:7px 10px;border:1px solid rgba(249,132,25,.35);border-radius:8px;background:#fff;color:inherit}\n";
  cambia("  .pendItem .c{", cant + (s.includes('.pendScroll') ? '' : scroll) + "  .pendItem .c{");
}
/* 3) aviso */
if (!s.includes('sin materiales?')) {
  cambia("  var b = $('gen'); b.disabled = true; b.textContent = 'Generando…';",
    "  if (datos.idProyecto && !datos.materiales.length && PENDIENTES.some(function(m){ return m.pendiente > 0; }) &&\n      !confirm('Este reporte es de un proyecto con material pendiente y no agregaste ningún material.\\n\\n¿Generarlo sin materiales?')) return;\n  var b = $('gen'); b.disabled = true; b.textContent = 'Generando…';");
  pasos.push('aviso sin materiales');
}
if (fallos.length) { console.error('NO APLICADO. No encontré estos fragmentos:\n - ' + fallos.join('\n - ')); process.exit(1); }
if (!pasos.length) { console.log('sin cambios (ya aplicado)'); process.exit(0); }
const copia = f + '.backup-reppry-' + new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, copia);
fs.writeFileSync(f, s);
console.log('escrito:', f, '\nrespaldo:', copia, '\ncambios:', pasos.join(', '));
