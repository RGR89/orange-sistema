/* aplicar-proyecto-carpeta-nas-reportes.js  (marca: proyecto-carpeta-nas-reportes-v1)
   QUÉ HACE (pedido de Rodolfo, 30/11/2026):
   · La subcarpeta "02 PROYECTO" ahora se llama "02 REPORTES".
       - Las carpetas nuevas ya nacen con 02 REPORTES.
       - La ruta de la tarjeta se veía al revés (\\192.168.88.69 al final); ahora se ve completa y en orden.
       - En las que ya existen, "02 PROYECTO" se renombra a "02 REPORTES" (con lo que tenga adentro)
         la primera vez que se abre el proyecto o se manda algo. Si ya hay un "02 REPORTES", no se toca nada.
   · "Mandar documentos al NAS" también lista los reportes técnicos del proyecto (REP-0222.pdf …)
     para mandarlos a 02 REPORTES, con palomitas como lo demás. Los reportes eliminados no salen.
   Toca: server.js, public/proyectos.html y public/cotizacion.html (respaldos *.backup-proyecto-carpeta-nas-reportes-<sello>).
   Exige proyecto-carpeta-nas-v1, proyecto-carpeta-nas-permisos-v1 y proyecto-carpeta-nas-mandar-v1.
   Uso (en /root/orange-local):  node aplicar-proyecto-carpeta-nas-reportes.js --simular
                                 node aplicar-proyecto-carpeta-nas-reportes.js && pm2 restart orange   (luego Ctrl+F5)
   Reversa: copiar los respaldos sobre sus archivos y pm2 restart orange
            (las carpetas ya renombradas a 02 REPORTES se quedan así). */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'proyecto-carpeta-nas-reportes-v1', TAG = 'proyecto-carpeta-nas-reportes';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const RUTAS = { srv: path.join(DIR, 'server.js'), pry: path.join(DIR, 'public', 'proyectos.html'), cot: path.join(DIR, 'public', 'cotizacion.html') };
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
const src = {};
for (const k in RUTAS) { if (!fs.existsSync(RUTAS[k])) fallo('No encuentro ' + RUTAS[k] + '.'); src[k] = fs.readFileSync(RUTAS[k], 'utf8'); }
const ya = Object.keys(src).filter(k => src[k].includes(MARCA));
if (ya.length === 3) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (ya.length) fallo('Estado mezclado: solo ' + ya.join(', ') + ' trae ' + MARCA + '. Restaura los respaldos.');
if (!src.srv.includes('proyecto-carpeta-nas-permisos-v1')) fallo('Falta proyecto-carpeta-nas-permisos-v1.');
if (!src.srv.includes('proyecto-carpeta-nas-mandar-v1') || !src.pry.includes('proyecto-carpeta-nas-mandar-v1')) fallo('Falta proyecto-carpeta-nas-mandar-v1. Aplícalo primero.');
if (!src.srv.includes('generarPdfReporte')) fallo('server.js no trae generarPdfReporte.');
function uno(k, buscar, poner, nombre) {
  const n = src[k].split(buscar).length - 1;
  if (n !== 1) fallo(k + ': "' + nombre + '" aparece ' + n + ' veces (esperaba 1).');
  src[k] = src[k].replace(buscar, () => poner);
}
/* ── server.js ── */
uno('srv', "const NAS_SUBS = ['01 COTIZACION', '02 PROYECTO', '03 COMPRAS', '04 SALIDAS', '05 FACTURAS'];",
  "const NAS_SUBS = ['01 COTIZACION', '02 REPORTES', '03 COMPRAS', '04 SALIDAS', '05 FACTURAS'];   /* proyecto-carpeta-nas-reportes-v1: antes 02 PROYECTO */\n" +
  "function _nasMigra02(raiz) {   /* 02 PROYECTO → 02 REPORTES en las carpetas que ya existían */\n" +
  "  try {\n    const vieja = path.join(raiz, '02 PROYECTO'), nueva = path.join(raiz, '02 REPORTES');\n" +
  "    if (fs.existsSync(vieja) && !fs.existsSync(nueva)) { fs.renameSync(vieja, nueva); console.log('[carpeta-nas] 02 PROYECTO → 02 REPORTES en', path.relative(NAS_BASE, raiz)); }\n" +
  "  } catch (e) { console.error('[carpeta-nas] renombrar 02:', e.message); }\n}", 'NAS_SUBS');
uno('srv', "  if (rel && r.montado) {\n    const abs = path.join(NAS_BASE, rel);\n    r.existe = fs.existsSync(abs);\n",
  "  if (rel && r.montado) {\n    const abs = path.join(NAS_BASE, rel);\n    r.existe = fs.existsSync(abs);\n    if (r.existe) _nasMigra02(abs);\n", '_nasEstado');
uno('srv', "  if (!fs.existsSync(raiz)) throw new Error('No encuentro la carpeta del proyecto en el NAS.');\n  return { p, raiz };",
  "  if (!fs.existsSync(raiz)) throw new Error('No encuentro la carpeta del proyecto en el NAS.');\n  _nasMigra02(raiz);\n  return { p, raiz };", '_nasRaizProyecto');
uno('srv', "function _nasDocsProyecto(p) {\n  const out = [];\n",
  "function _nasDocsProyecto(p) {\n  const out = [];\n" +
  "  db.prepare(\"SELECT folio, fecha, tipo_trabajo FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 AND COALESCE(folio,'')<>'' ORDER BY fecha, folio\").all(p.id).forEach(r => {   /* proyecto-carpeta-nas-reportes-v1 */\n" +
  "    out.push({ grupo: '02 REPORTES', clave: r.folio, tipo: 'reporte', etiqueta: r.folio + (r.tipo_trabajo ? ' · ' + r.tipo_trabajo : ''), nombre: r.folio, fecha: r.fecha, anulada: false, archivos: [path.join(DIR_PDF, String(r.folio).replace(/[^A-Za-z0-9-]/g, '') + '.pdf')] });\n" +
  "  });\n", '_nasDocsProyecto');
uno('srv', "    if (!hay && (d.tipo === 'entradas' || d.tipo === 'salidas')) { try { generarPdfOrden(db, d.tipo, d.clave, d.archivos[0]); } catch (e) {} }",
  "    if (!hay && (d.tipo === 'entradas' || d.tipo === 'salidas')) { try { generarPdfOrden(db, d.tipo, d.clave, d.archivos[0]); } catch (e) {} }\n" +
  "    if (!hay && d.tipo === 'reporte') { try { generarPdfReporte(db, d.clave, d.archivos[0]); } catch (e) {} }", 'generar PDF faltante');
try { new vm.Script(require('module').wrap(src.srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis (' + e.message + ').'); }
/* ── pantallas ── */
for (const k of ['pry', 'cot'])
  uno(k, "var SUBS = ['01 COTIZACION', '02 PROYECTO', '03 COMPRAS', '04 SALIDAS', '05 FACTURAS'];",
    "var SUBS = ['01 COTIZACION', '02 REPORTES', '03 COMPRAS', '04 SALIDAS', '05 FACTURAS'];   /* proyecto-carpeta-nas-reportes-v1 */", 'SUBS de la vista previa');
uno('pry', "var GRUPOS = ['03 COMPRAS', '04 SALIDAS', '05 FACTURAS'];", "var GRUPOS = ['02 REPORTES', '03 COMPRAS', '04 SALIDAS', '05 FACTURAS'];", 'GRUPOS');
uno('pry', "(g === '03 COMPRAS' ? 'compras' : g === '04 SALIDAS' ? 'salidas' : 'facturas')",
  "(g === '02 REPORTES' ? 'reportes técnicos' : g === '03 COMPRAS' ? 'compras' : g === '04 SALIDAS' ? 'salidas' : 'facturas')", 'texto sin documentos');
uno('pry', '✓ Compras, salidas y facturas al día en el NAS', '✓ Reportes, compras, salidas y facturas al día en el NAS', 'texto al día');
/* la ruta se veía al revés (\\192.168… al final): se muestra completa y en su orden */
uno('pry', "row.lastElementChild.insertAdjacentHTML('afterend', '<span class=\"nasPend\">' + n + ' por mandar</span>');",
  "row.lastElementChild.insertAdjacentHTML('beforeend', '<b class=\"nasPend\" style=\"display:inline-block\">' + n + ' por mandar</b>');", 'chip por mandar');   /* el chip va junto al conteo, a la derecha */
uno('pry', 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:rtl;text-align:left}', 'white-space:normal;word-break:break-all}', 'estilo de la ruta');
for (const k of ['pry', 'cot']) {
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
  while ((m = re.exec(src[k]))) { i++; try { new vm.Script(m[1], { filename: k + '#script' + i }); } catch (e) { fallo(k + ': el script ' + i + ' quedaría con error de sintaxis (' + e.message + ').'); } }
}
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificarían server.js, proyectos.html y cotizacion.html. No escribí nada.'); process.exit(0); }
for (const k in RUTAS) fs.copyFileSync(RUTAS[k], RUTAS[k] + '.backup-' + TAG + '-' + sello);
for (const k in RUTAS) fs.writeFileSync(RUTAS[k], src[k]);
console.log('✓ server.js, proyectos.html y cotizacion.html (respaldos .backup-' + TAG + '-' + sello + ')');
console.log('Listo. Ahora: pm2 restart orange  y recarga con Ctrl+F5.');
