/* aplicar-categorias-filtro.js
 * Selector de CATEGORÍA (lista desplegable con cuántos productos tiene cada una) en las dos listas de productos:
 *   · Inventario (public/inventario.html): junto al buscador; funciona junto con los filtros de siempre y con la búsqueda, y el Excel que exportas respeta la categoría elegida.
 *   · Almacén > Productos (public/almacen.html): debajo del buscador.
 * Solo toca esos dos archivos (pantalla, no datos). Respaldos .backup-catfiltro-<sello>.
 * Uso: node aplicar-categorias-filtro.js [carpeta-del-servidor]      (no hace falta reiniciar pm2; recarga con Ctrl+F5)
 * Idempotente. Si un fragmento no aparece exactamente una vez, ABORTA sin escribir y lista TODOS los que fallaron.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);

const CAMBIOS = {
  'inventario.html': {
    marca: 'llenaCats',
    reemplazos: [
      ['<div class="filtros" id="filtros"></div>',
       '<div style="margin:0 0 8px"><select id="fCat" onchange="render()" title="Filtrar por categoría" style="width:100%;padding:9px 10px;border:1px solid #d9d9d9;border-radius:8px;font:inherit;background:#fff"><option value="">Todas las categorías</option></select></div>\n          <div class="filtros" id="filtros"></div>'],
      ['function pasaFiltro(m){',
       `/* Selector de categoría: se llena solo con las categorías que hay en los materiales (con su conteo). */
function llenaCats(){
  var s = $('fCat'); if (!s) return;
  var cuenta = {};
  MAT.forEach(function(m){ var c = m.categoria || '(sin categoría)'; cuenta[c] = (cuenta[c] || 0) + 1; });
  var ks = Object.keys(cuenta).sort(function(a, b){ return a.localeCompare(b, 'es'); });
  var firma = ks.map(function(c){ return c + '=' + cuenta[c]; }).join('|');
  if (s.getAttribute('data-f') === firma) return;
  var v = s.value;
  s.innerHTML = '<option value="">Todas las categorías (' + MAT.length + ')</option>' +
    ks.map(function(c){ return '<option value="' + esc(c) + '">' + esc(c) + ' (' + cuenta[c] + ')</option>'; }).join('');
  s.value = v; if (s.value !== v) s.value = '';
  s.setAttribute('data-f', firma);
}
function pasaFiltro(m){
  var fc = $('fCat');
  if (fc && fc.value && (m.categoria || '(sin categoría)') !== fc.value) return false;`],
      ['function render(){', 'function render(){\n  llenaCats();']
    ]
  },
  'almacen.html': {
    marca: 'pcat',
    reemplazos: [
      ['<input type="text" id="pq" placeholder="🔍 Buscar producto…" oninput="renderProd()"></div>',
       '<input type="text" id="pq" placeholder="🔍 Buscar producto…" oninput="renderProd()"></div><div class="field"><select id="pcat" onchange="renderProd()" title="Filtrar por categoría"><option value="">Todas las categorías</option></select></div>'],
      [/function renderProd\s*\(\s*\)\s*\{/,
       `/* Selector de categoría (con conteo): filtra PRODL un instante y deja la función original tal cual. */
  function renderProd(){
    var orig=PRODL, sc=document.getElementById('pcat');
    try{
      if(sc){var cu={};orig.forEach(function(p){var c=p.categoria||'(sin categoría)';cu[c]=(cu[c]||0)+1;});
        var ks=Object.keys(cu).sort(function(a,b){return a.localeCompare(b,'es');});
        var fi=ks.map(function(c){return c+'='+cu[c];}).join('|');
        if(sc.getAttribute('data-f')!==fi){var v0=sc.value;
          sc.innerHTML='<option value="">Todas las categorías ('+orig.length+')</option>'+ks.map(function(c){var e=String(c).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');return '<option value="'+e+'">'+e+' ('+cu[c]+')</option>';}).join('');
          sc.value=v0;if(sc.value!==v0)sc.value='';sc.setAttribute('data-f',fi);}
        var fcat=sc.value;
        if(fcat)PRODL=orig.filter(function(p){return (p.categoria||'(sin categoría)')===fcat;});}
      return renderProd0();
    }finally{PRODL=orig;}
  }
  function renderProd0(){`]
    ]
  }
};

const fallas = [], listos = [];
for (const [archivo, cfg] of Object.entries(CAMBIOS)) {
  const f = path.join(base, 'public', archivo);
  if (!fs.existsSync(f)) { fallas.push(archivo + ': no existe ' + f); continue; }
  let t = fs.readFileSync(f, 'utf8');
  if (t.includes(cfg.marca) && (archivo !== 'almacen.html' || t.includes('id="pcat"'))) { console.log('Ya aplicado: ' + archivo); continue; }
  let nuevo = t, ok = true;
  for (const [a, b] of cfg.reemplazos) {
    const n = (a instanceof RegExp) ? (nuevo.match(new RegExp(a.source, 'g')) || []).length : nuevo.split(a).length - 1;
    if (n !== 1) { fallas.push(archivo + ': el fragmento aparece ' + n + ' veces (debe ser 1):\n      ' + String(a instanceof RegExp ? a.source : a).slice(0, 110)); ok = false; }
    else nuevo = nuevo.replace(a, () => b);
  }
  if (!ok) continue;
  for (const m of nuevo.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { new vm.Script(m[1]); } catch (e) { fallas.push(archivo + ': sintaxis tras el cambio: ' + e.message); ok = false; }
  }
  if (ok) listos.push([f, t, nuevo, archivo]);
}
if (fallas.length) { console.error('ABORTO (no se escribió nada):\n  - ' + fallas.join('\n  - ')); process.exit(1); }
for (const [f, orig, nuevo, archivo] of listos) {
  fs.copyFileSync(f, f + '.backup-catfiltro-' + sello);
  fs.writeFileSync(f, nuevo);
  console.log('OK ' + archivo + ' (respaldo .backup-catfiltro-' + sello + ')');
}
console.log('Listo. Recarga con Ctrl+F5.');
