/* aplicar-tablero-acceso-directo.js — Tablero: al hacer clic en un proyecto o en una cotización se abre ESE proyecto / ESA cotización (acceso directo),
 * ya no la página principal del módulo.
 *  · Proyecto del tablero  -> Proyectos con su expediente abierto.
 *  · Cotización del tablero -> Cotizador con esa cotización cargada (sin preguntar por borradores pendientes).
 * node aplicar-tablero-acceso-directo.js [--simular] [carpeta]    luego: Ctrl+F5 (solo cambia HTML)
 * Toca public/tablero.html, public/proyectos.html y public/cotizacion.html (respaldos *.backup-accdirecto-<sello>). Aborta sin cambios si algo no coincide. Idempotente. */
const fs=require('fs'),path=require('path'),vm=require('vm');
const a=process.argv.slice(2),SIM=a.includes('--simular'),base=path.resolve(a.filter(x=>!x.startsWith('--'))[0]||'.');
const MARCA='tablero-acceso-directo-v1',err=[],cambios=[];
function leer(rel){const f=path.join(base,rel);if(!fs.existsSync(f)){err.push('FALTA '+f);return null;}return{f,rel,s:fs.readFileSync(f,'utf8')};}
function rep(o,v,n,et){const c=o.s.split(v).length-1;if(c!==1){err.push(o.rel+': "'+et+'" aparece '+c+' veces (debe ser 1)');return;}o.s=o.s.replace(v,()=>n);}
function sintaxis(o){if(err.length)return;const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(o.s))){i++;try{new vm.Script(m[1]);}catch(e){err.push(o.rel+' script #'+i+': '+e.message);}}}
const tb=leer('public/tablero.html');
if(tb&&!tb.s.includes(MARCA)){
  rep(tb,`h += '<tr class="clic" onclick="ir(\\'proyectos\\')">' +`,`h += '<tr class="clic" onclick="ir(\\'proyectos&id=' + encodeURIComponent(p.id) + '\\')" title="Abrir el proyecto">' + /* ${MARCA} */`,'fila de proyecto');
  rep(tb,`h += '<tr class="clic" onclick="ir(\\'cotizacion\\')">' +`,`h += '<tr class="clic" onclick="ir(\\'cotizacion&id=' + encodeURIComponent(c.id) + '\\')" title="Abrir la cotización">' +`,'fila de cotización');
  sintaxis(tb);cambios.push(tb);
}
const pr=leer('public/proyectos.html');
if(pr&&!pr.s.includes(MARCA)){
  rep(pr,"    filtrosLista(); pintaLista();\n    $('capa').classList.add('oculta');",
`    filtrosLista(); pintaLista();
    $('capa').classList.add('oculta');
    /* ${MARCA}: ?id=PRY-… abre directo el expediente */
    var _pid = new URLSearchParams(location.search).get('id');
    if (_pid) { try { history.replaceState(null, '', '/?p=proyectos'); } catch (e) {} abrirProyecto(_pid); }`,'carga de la lista');
  sintaxis(pr);cambios.push(pr);
}
const ct=leer('public/cotizacion.html');
if(ct&&!ct.s.includes(MARCA)){
  rep(ct,"function ofreceBorrador(){\n  var d = null;","function ofreceBorrador(){\n  if (window.__SIN_BORRADOR) return; /* "+MARCA+" */\n  var d = null;",'ofreceBorrador');
  rep(ct,"    COND_DEF = res.condiciones || {}; COND = Object.assign({}, COND_DEF);\n    listo();",
`    COND_DEF = res.condiciones || {}; COND = Object.assign({}, COND_DEF);
    var _qid = new URLSearchParams(location.search).get('id'); /* ${MARCA}: ?id=COT-… abre esa cotización */
    if (_qid) window.__SIN_BORRADOR = true;
    listo();
    if (_qid) { try { history.replaceState(null, '', '/?p=cotizacion'); } catch (e) {} abrirCot(_qid); }`,'init de cotización');
  sintaxis(ct);cambios.push(ct);
}
if(err.length){console.error('ABORTO (no se escribió nada):\n - '+err.join('\n - '));process.exit(1);}
if(!cambios.length){console.log('Ya estaba aplicado.');process.exit(0);}
if(SIM){console.log('SIMULACIÓN OK. Se modificarían: '+cambios.map(x=>path.basename(x.f)).join(', ')+'. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
cambios.forEach(x=>{fs.copyFileSync(x.f,x.f+'.backup-accdirecto-'+sello);fs.writeFileSync(x.f,x.s);});
console.log('APLICADO en '+cambios.map(x=>path.basename(x.f)).join(', ')+'. Respaldos: *.backup-accdirecto-'+sello+'\nSolo cambió HTML: Ctrl+F5 en el navegador.');
