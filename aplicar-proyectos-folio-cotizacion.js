/* aplicar-proyectos-folio-cotizacion.js — Proyectos: junto al folio del proyecto se muestran TODAS sus cotizaciones (COT-…).
 *   · Lista de proyectos: columna "Folio / Cotización" (PRY-… y abajo sus COT-…). La búsqueda también encuentra por folio de cotización.
 *   · Expediente (detalle): encabezado "PRY-… / COT-…, COT-… · Nombre".
 * No cuenta las cotizaciones Canceladas.
 *   node aplicar-proyectos-folio-cotizacion.js [--simular] [carpeta-del-servidor]     y luego: pm2 restart orange  +  Ctrl+F5
 * Toca server.js y public/proyectos.html (respaldos *.backup-pryfolio-<sello>). Revisa antes de escribir; aborta sin cambiar nada si algo no coincide. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const args = process.argv.slice(2);
const SIM = args.includes('--simular');
const base = path.resolve(args.filter(a => !a.startsWith('--'))[0] || '.');
const MARCA = 'proyecto-folio-cot-v1';
const errores = [], cambios = [];
function leer(rel) { const f = path.join(base, rel); if (!fs.existsSync(f)) { errores.push('FALTA ' + f); return null; } return { f, rel, s: fs.readFileSync(f, 'utf8') }; }
function rep(a, viejo, nuevo, et) {
  const n = a.s.split(viejo).length - 1;
  if (n !== 1) { errores.push(a.rel + ': "' + et + '" aparece ' + n + ' veces (debe ser 1)'); return; }
  a.s = a.s.replace(viejo, () => nuevo);
}
const sv = leer('server.js');
if (sv && !sv.s.includes(MARCA)) {
  rep(sv, "    return { ...p, meta: m, comprado: c,\n             desfase: redondea(c.importe - m.costoMaterial), sinCosto: c.sinCosto };",
          "    /* " + MARCA + ": folios de TODAS las cotizaciones ligadas al proyecto (menos las canceladas) */\n    const cotFolios = db.prepare(\"SELECT id FROM cotizaciones WHERE id_proyecto=? AND COALESCE(estatus,'')<>'Cancelada' ORDER BY id\").all(p.id).map(r => r.id);\n    return { ...p, cotFolios, meta: m, comprado: c,\n             desfase: redondea(c.importe - m.costoMaterial), sinCosto: c.sinCosto };", 'listarProyectos');
  if (!errores.length) { try { new vm.Script(Module.wrap(sv.s)); } catch (e) { errores.push('server.js quedaría con error de sintaxis: ' + e.message); } }
  cambios.push(sv);
}
const ht = leer('public/proyectos.html');
if (ht && !ht.s.includes(MARCA)) {
  rep(ht, "return [p.id, p.nombre, p.cliente, p.responsable, p.estatus].join(' ').sa().indexOf(q) >= 0;",
          "return [p.id, (p.cotFolios || []).join(' '), p.nombre, p.cliente, p.responsable, p.estatus].join(' ').sa().indexOf(q) >= 0;   /* " + MARCA + " */", 'búsqueda');
  rep(ht, "<tr><th>Folio</th><th>Proyecto</th>", "<tr><th>Folio / Cotización</th><th>Proyecto</th>", 'encabezado Folio');
  rep(ht, "'<td><span class=\"folio\">' + esc(p.id) + '</span></td>' +\n      '<td>' + esc(p.nombre)",
          "'<td><span class=\"folio\">' + esc(p.id) + '</span>' + ((p.cotFolios || []).length ? '<div class=\"sub2\">' + esc(p.cotFolios.join(', ')) + '</div>' : '') + '</td>' +\n      '<td>' + esc(p.nombre)", 'celda de folio');
  rep(ht, "$('expNom').textContent = PROY.id + ' · ' + (PROY.nombre || '—');",
          "var _cots = (PROY.cotizaciones || []).filter(function(c){ return c.estatus !== 'Cancelada'; }).map(function(c){ return c.id; });\n  $('expNom').textContent = PROY.id + (_cots.length ? ' / ' + _cots.join(', ') : '') + ' · ' + (PROY.nombre || '—');", 'encabezado del expediente');
  if (!errores.length) {
    const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
    while ((m = re.exec(ht.s))) { i++; try { new vm.Script(m[1]); } catch (e) { errores.push('proyectos.html: script #' + i + ' con error: ' + e.message); } }
  }
  cambios.push(ht);
}
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }
if (!cambios.length) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
if (SIM) { console.log('SIMULACIÓN OK: se modificarían ' + cambios.map(a => path.basename(a.f)).join(', ') + '. No se escribió nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
cambios.forEach(a => { fs.copyFileSync(a.f, a.f + '.backup-pryfolio-' + sello); fs.writeFileSync(a.f, a.s); });
console.log('APLICADO en ' + cambios.map(a => path.basename(a.f)).join(', ') + '. Respaldos: *.backup-pryfolio-' + sello + '\nAhora: pm2 restart orange   y en el navegador Ctrl+F5.');
