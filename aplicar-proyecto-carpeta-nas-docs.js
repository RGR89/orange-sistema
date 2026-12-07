/* aplicar-proyecto-carpeta-nas-docs.js  (marca: proyecto-carpeta-nas-docs-v1)
   QUÉ HACE (pedido de Rodolfo, 30/11/2026) — carpeta del proyecto en el NAS, 2a parte:
   · 03 COMPRAS  ← el PDF de cada orden de entrada del proyecto   (OE-0295 PROVEEDOR.pdf)
   · 04 SALIDAS  ← el PDF de cada orden de salida del proyecto    (OS-0171.pdf)
   · 05 FACTURAS ← PDF y XML de cada factura subida al proyecto   (OD-617 Factura de pago total.pdf / .xml)
     Se copian solos cada 5 minutos, al abrir la tarjeta del proyecto y al crear su carpeta
     (los proyectos que ya existían reciben todo lo anterior al crearles la carpeta).
     Si una orden se anula, su PDF se actualiza en el NAS. No se borra nada del NAS.
   · Al preguntar la carpeta del cliente ya NO sugiere las que empiezan con "00" (00 Archivos Varios…);
     se pueden seguir eligiendo con el buscador.
   Toca: server.js (respaldo server.js.backup-proyecto-carpeta-nas-docs-<sello>).
   Exige proyecto-carpeta-nas-v1 y proyecto-carpeta-nas-permisos-v1.
   Uso (en /root/orange-local):  node aplicar-proyecto-carpeta-nas-docs.js --simular
                                 node aplicar-proyecto-carpeta-nas-docs.js && pm2 restart orange
   Reversa: copiar el respaldo sobre server.js y pm2 restart orange (lo ya copiado al NAS se queda). */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'proyecto-carpeta-nas-docs-v1', TAG = 'proyecto-carpeta-nas-docs';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(SRV)) fallo('No encuentro ' + SRV + '.');
let srv = fs.readFileSync(SRV, 'utf8');
if (srv.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (!srv.includes('proyecto-carpeta-nas-v1')) fallo('Falta proyecto-carpeta-nas-v1. Aplícalo primero.');
if (!srv.includes('proyecto-carpeta-nas-permisos-v1')) fallo('Falta proyecto-carpeta-nas-permisos-v1. Aplícalo primero.');
['generarPdfOrden', 'DIR_PDF', 'DIR_FACT'].forEach(x => { if (!srv.includes(x)) fallo('server.js no trae ' + x + '.'); });
function uno(buscar, poner, nombre) {
  const n = srv.split(buscar).length - 1;
  if (n !== 1) fallo('server.js: "' + nombre + '" aparece ' + n + ' veces (esperaba 1).');
  srv = srv.replace(buscar, () => poner);
}
const DOCS = "/* ═══ proyecto-carpeta-nas-docs-v1: compras, salidas y facturas a su subcarpeta del NAS (30/11/2026) ═══\n   Para cada proyecto con carpeta en el NAS, copia lo que falte (o lo que cambió, p. ej. al anularse):\n     03 COMPRAS  ← PDF de cada orden de entrada del proyecto (OE-xxxx PROVEEDOR.pdf)\n     04 SALIDAS  ← PDF de cada orden de salida del proyecto (OS-xxxx.pdf)\n     05 FACTURAS ← PDF y XML de cada factura subida al proyecto (OD-617 Factura de pago total.pdf/.xml)\n   Cuándo: cada 5 minutos, al abrir la tarjeta \"Carpeta en el NAS\" del proyecto y al crear la carpeta\n   (así los proyectos que ya existían reciben todo lo anterior). No borra nada del NAS. */\nfunction _nasDocCopia(src, dir, clave, nombre) {\n  try {\n    if (!fs.existsSync(src)) return 0;\n    const st = fs.statSync(src);\n    if (Date.now() - st.mtimeMs < 15000) return 0;          /* el PDF se sigue escribiendo: en la siguiente vuelta */\n    if (!fs.existsSync(dir)) { fs.mkdirSync(dir, { recursive: true }); _nasPermiso(dir, true); }\n    const K = clave.toUpperCase();\n    const ya = fs.readdirSync(dir).find(n => { const N = n.toUpperCase(); return N === K || N.startsWith(K + ' ') || N.startsWith(K + '.'); });\n    const ext = path.extname(src).toLowerCase();\n    const dest = ya && path.extname(ya).toLowerCase() === ext ? path.join(dir, ya) : path.join(dir, _nasLimpio(nombre, 120) + ext);\n    if (fs.existsSync(dest) && fs.statSync(dest).size === st.size) return 0;\n    fs.copyFileSync(src, dest); _nasPermiso(dest, false);\n    return 1;\n  } catch (e) { console.error('[carpeta-nas] copia', clave, e.message); return 0; }\n}\nfunction _nasSincroniza(p) {\n  if (!p || !p.carpeta_nas || !_nasMontado()) return 0;\n  const raiz = path.join(NAS_BASE, p.carpeta_nas);\n  if (!fs.existsSync(raiz)) return 0;\n  let n = 0;\n  /* Compras */\n  const ent = db.prepare(\"SELECT id_orden, MAX(id_proveedor) AS prov, MIN(COALESCE(anulada,0)) AS anu FROM entradas WHERE id_proyecto=? AND COALESCE(id_orden,'')<>'' AND COALESCE(tipo_entrada,'') NOT LIKE 'Devoluci%' GROUP BY id_orden\").all(p.id);\n  for (const o of ent) {\n    const src = path.join(DIR_PDF, o.id_orden + '.pdf');\n    if (!fs.existsSync(src)) { try { generarPdfOrden(db, 'entradas', o.id_orden, src); } catch (e) {} continue; }\n    let prov = ''; try { const r = o.prov && db.prepare('SELECT nombre FROM proveedores WHERE id=?').get(o.prov); prov = r ? r.nombre : ''; } catch (e) {}\n    n += _nasDocCopia(src, path.join(raiz, '03 COMPRAS'), o.id_orden, o.id_orden + (prov ? ' ' + String(prov).toUpperCase() : ''));\n  }\n  /* Salidas */\n  const sal = db.prepare(\"SELECT id_orden FROM salidas WHERE id_proyecto=? AND COALESCE(id_orden,'')<>'' GROUP BY id_orden\").all(p.id);\n  for (const o of sal) {\n    const src = path.join(DIR_PDF, o.id_orden + '.pdf');\n    if (!fs.existsSync(src)) { try { generarPdfOrden(db, 'salidas', o.id_orden, src); } catch (e) {} continue; }\n    n += _nasDocCopia(src, path.join(raiz, '04 SALIDAS'), o.id_orden, o.id_orden);\n  }\n  /* Facturas */\n  const fac = db.prepare('SELECT * FROM documentos WHERE id_proyecto=? AND COALESCE(eliminado,0)=0').all(p.id);\n  for (const f of fac) {\n    const folio = ((f.serie ? f.serie + '-' : '') + (f.folio || '')).trim() || String(f.uuid || f.id).slice(0, 8);\n    const nombre = folio + ' ' + (f.tipo || 'Factura');\n    for (const arch of [f.archivo_pdf, f.archivo_xml]) {\n      if (!arch) continue;\n      const cands = [path.join(DIR_FACT, String(f.id_proyecto || '').replace(/[^\\w.-]/g, '_'), arch)];\n      if (f.id_cobranza) cands.push(path.join(DIR_FACT, String(f.id_cobranza).replace(/[^\\w.-]/g, '_'), arch));\n      const src = cands.find(c => fs.existsSync(c));\n      if (src) n += _nasDocCopia(src, path.join(raiz, '05 FACTURAS'), folio, nombre);\n    }\n  }\n  if (n) console.log('[carpeta-nas]', p.id, ': ' + n + ' archivo(s) copiados al NAS');\n  return n;\n}\nfunction _nasBarrido() {\n  try {\n    if (!_nasMontado()) return;\n    const ps = db.prepare(\"SELECT * FROM proyectos WHERE COALESCE(carpeta_nas,'')<>'' AND COALESCE(estatus,'') <> 'Archivado'\").all();\n    ps.forEach(p => { try { _nasSincroniza(p); } catch (e) { console.error('[carpeta-nas] barrido', p.id, e.message); } });\n  } catch (e) { console.error('[carpeta-nas] barrido:', e.message); }\n}\nsetTimeout(_nasBarrido, 60 * 1000);\nsetInterval(_nasBarrido, 5 * 60 * 1000);\n/* /proyecto-carpeta-nas-docs-v1 */\n";
uno('/* /proyecto-carpeta-nas-v1 */\n', '/* /proyecto-carpeta-nas-v1 */\n' + DOCS, 'fin de proyecto-carpeta-nas-v1');
uno('}).filter(o => o.sc >= 0.34).sort(', "}).filter(o => o.sc >= 0.34 && !/^00(\\s|\\.|-|_|$)/.test(o.nombre)).sort(", 'filtro de sugerencias');
uno("  if (!p) throw new Error('No encontré el proyecto ' + idProyecto);\n  return _nasEstado(p);\n",
  "  if (!p) throw new Error('No encontré el proyecto ' + idProyecto);\n  try { _nasSincroniza(p); } catch (e) { console.error('[carpeta-nas]', e.message); }   /* proyecto-carpeta-nas-docs-v1 */\n  return _nasEstado(p);\n", 'nasEstadoProyecto');
uno('  const cop = _nasCopiaCots(token, rel, cots);\n',
  "  const cop = _nasCopiaCots(token, rel, cots);\n  try { _nasSincroniza(db.prepare('SELECT * FROM proyectos WHERE id=?').get(p.id)); } catch (e) { console.error('[carpeta-nas]', e.message); }   /* proyecto-carpeta-nas-docs-v1 */\n", 'copia al crear');
try { new vm.Script(require('module').wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis (' + e.message + ').'); }
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificaría server.js. No escribí nada.'); process.exit(0); }
fs.copyFileSync(SRV, SRV + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(SRV, srv);
console.log('✓ server.js (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo. Ahora: pm2 restart orange');
