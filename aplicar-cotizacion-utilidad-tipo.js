/* aplicar-cotizacion-utilidad-tipo.js — Cotizador: la utilidad se separa en MATERIALES y MANO DE OBRA.
 *  A) En "Totales" aparece el cuadro "Utilidad por tipo": venta, costo y utilidad (con %) de materiales y de mano de obra.
 *  C) Una barra muestra de dónde viene la utilidad (material vs mano de obra).
 * Mano de obra = partida sin material del catálogo, o material marcado como Servicio (si ya aplicaste aplicar-catalogo-tipo.js).
 * El % es sobre venta, igual que el resto de esa pantalla. Es solo de uso interno: el Excel y el PDF del cliente no cambian.
 *   node aplicar-cotizacion-utilidad-tipo.js [--simular] [carpeta-del-servidor]     y luego Ctrl+F5 (no hace falta reiniciar Orange)
 * Toca solo public/cotizacion.html (respaldo cotizacion.html.backup-utiltipo-<sello>). Revisa antes de escribir; aborta sin cambiar nada si algo no coincide. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const args = process.argv.slice(2);
const SIM = args.includes('--simular');
const base = path.resolve(args.filter(a => !a.startsWith('--'))[0] || '.');
const MARCA = 'utilidad-por-tipo-v1';
const f = path.join(base, 'public', 'cotizacion.html');
if (!fs.existsSync(f)) { console.error('ABORTO (no se escribió nada):\n - FALTA ' + f); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
const errores = [];
function rep(viejo, nuevo, et) {
  const n = s.split(viejo).length - 1;
  if (n !== 1) { errores.push('"' + et + '" aparece ' + n + ' veces (debe ser 1)'); return; }
  s = s.replace(viejo, () => nuevo);
}
rep('<span class="g">Costo / Utilidad</span><span id="tMar">$0.00</span>\n              </div>',
    '<span class="g">Costo / Utilidad</span><span id="tMar">$0.00</span>\n              </div>\n              <div id="tTipo"></div><!-- ' + MARCA + ' -->', 'bloque Costo / Utilidad');
rep("    (sub ? ' (' + Math.round((sub-cost)/sub*100) + '%)' : '');\n}",
    "    (sub ? ' (' + Math.round((sub-cost)/sub*100) + '%)' : '');\n  pintaTipo();\n}\n" +
`
/* ${MARCA}: utilidad separada en materiales y mano de obra */
function esServ(p){
  if (p.manual) return p.tipoNuevo !== 'material';   /* partida a mano: servicio salvo que se haya dicho que es material */
  return !p.idMaterial || !!p.esServicio;
}
function pintaTipo(){
  var h = $('tTipo'); if (!h) return;
  var m = { v:0, c:0 }, s = { v:0, c:0 }, hay = false;
  bloques.forEach(function(b){ b.partidas.forEach(function(p){
    hay = true; var t = esServ(p) ? s : m;
    t.v += (p.cantidad||0)*(p.precio||0); t.c += (p.cantidad||0)*(p.costo||0);
  }); });
  if (!hay) { h.innerHTML = ''; return; }
  var um = m.v - m.c, us = s.v - s.c, ut = um + us;
  function fila(nom, color, t, u){
    var pct = t.v > 0 ? ' (' + (Math.round(u/t.v*1000)/10) + '%)' : '';
    return '<div style="margin-top:8px"><div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:700">' +
      '<span><span style="display:inline-block;width:9px;height:9px;border-radius:3px;background:'+color+';margin-right:6px"></span>'+nom+'</span><span>Venta '+fmt.format(round(t.v))+'</span></div>' +
      '<div style="font-size:11.5px;color:var(--texto-2);margin-left:15px">Costo '+fmt.format(round(t.c))+' · Utilidad <b style="color:'+(u<0?'var(--rojo)':'var(--verde)')+'">'+fmt.format(round(u))+pct+'</b></div></div>';
  }
  var barra = '';
  if (ut > 0 && um >= 0 && us >= 0) {
    var pm = Math.round(um/ut*1000)/10, ps = Math.round((100-pm)*10)/10;
    barra = '<div style="margin-top:10px;display:flex;height:9px;border-radius:5px;overflow:hidden;background:var(--linea)" title="De dónde viene la utilidad">' +
      '<div style="width:'+pm+'%;background:var(--naranja)"></div><div style="width:'+ps+'%;background:var(--azul)"></div></div>' +
      '<div style="margin-top:4px;font-size:11px;color:var(--texto-3)">De la utilidad: materiales '+pm+'% · mano de obra '+ps+'%</div>';
  }
  h.innerHTML = '<div style="border-top:1px solid var(--linea);margin-top:9px;padding-top:8px">' +
    '<div style="font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--texto-3)">Utilidad por tipo</div>' +
    fila('Materiales', 'var(--naranja)', m, um) + fila('Mano de obra', 'var(--azul)', s, us) + barra + '</div>';
}
`, 'cierre de totales()');
if (!errores.length) {
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
  while ((m = re.exec(s))) { i++; try { new vm.Script(m[1]); } catch (e) { errores.push('el script #' + i + ' quedaría con error: ' + e.message); } }
}
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }
if (SIM) { console.log('SIMULACIÓN OK: se modificaría cotizacion.html. No se escribió nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-utiltipo-' + sello); fs.writeFileSync(f, s);
console.log('APLICADO en cotizacion.html. Respaldo: cotizacion.html.backup-utiltipo-' + sello + '\nAhora, en el navegador: Ctrl+F5 (no hace falta reiniciar Orange).');
