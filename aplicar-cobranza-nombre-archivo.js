/* aplicar-cobranza-nombre-archivo.js  (marca: cobranza-nombre-archivo-v1)
   Estado de cuenta (Excel y PDF): el archivo se descarga como
       ESTADO DE CUENTA - COT-17499 - NOMBRE DEL CLIENTE.pdf
   - El folio es el de la(s) cotización(es) autorizada(s) del proyecto de la cuenta (si hay varias: COT-17499, COT-17501).
   - Si la cuenta no tiene cotización (servicio suelto), usa el folio de la cuenta (COB-043) en su lugar.
   Solo cambia el nombre con el que se descarga; los archivos del servidor conservan su nombre interno.
   Toca solo server.js (respaldo server.js.backup-nomec-<sello>).
   Uso (en /root/orange-local):  node aplicar-cobranza-nombre-archivo.js --simular
                                 node aplicar-cobranza-nombre-archivo.js  &&  pm2 restart orange */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'cobranza-nombre-archivo-v1';
const SRV = path.join(__dirname, 'server.js');
if (!fs.existsSync(SRV)) { console.error('No encuentro ' + SRV); process.exit(1); }
let s = fs.readFileSync(SRV, 'utf8');
if (s.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
const ANCLA = "  if (!/\\.(xlsx|pdf)$/.test(f) || !fs.existsSync(f)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');\n  res.download(f);\n";
const n = s.split(ANCLA).length - 1;
if (n !== 1) { console.error('ABORTO: la ruta de descarga del estado de cuenta aparece ' + n + ' veces (esperaba 1). No escribí nada.'); process.exit(1); }
const NUEVO =
"  if (!/\\.(xlsx|pdf)$/.test(f) || !fs.existsSync(f)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');\n" +
"  /* " + MARCA + ": ESTADO DE CUENTA - COT-(folio) - CLIENTE */\n" +
"  let nombreDescarga = path.basename(f);\n" +
"  try {\n" +
"    const m = path.basename(f).match(/^ESTADO-DE-CUENTA-(.+?)(?:-con-reportes)?\\.(xlsx|pdf)$/);\n" +
"    const c = m && db.prepare('SELECT * FROM cobranza WHERE id=?').get(m[1]);\n" +
"    if (c) {\n" +
"      const pr = new Set(); if (c.id_proyecto) pr.add(c.id_proyecto);\n" +
"      db.prepare(\"SELECT DISTINCT r.id_proyecto p FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? AND COALESCE(r.id_proyecto,'')<>''\").all(c.id).forEach(x => pr.add(x.p));\n" +
"      const cots = [];\n" +
"      pr.forEach(p => db.prepare(\"SELECT id FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY id\").all(p).forEach(x => { if (!cots.includes(x.id)) cots.push(x.id); }));\n" +
"      const limpia = t => String(t || '').replace(/[\\\\/:*?\"<>|\\u0000-\\u001f]/g, ' ').replace(/\\s+/g, ' ').trim();\n" +
"      const partes = ['ESTADO DE CUENTA', limpia(cots.length ? cots.join(', ') : c.id), limpia(c.cliente).toUpperCase()].filter(Boolean);\n" +
"      nombreDescarga = partes.join(' - ').slice(0, 150).replace(/[. ]+$/, '') + path.extname(f);\n" +
"    }\n" +
"  } catch (e) { /* si algo falla se baja con el nombre de siempre */ }\n" +
"  res.download(f, nombreDescarga);\n";
const out = s.replace(ANCLA, () => NUEVO);
try { new vm.Script(Module.wrap(out), { filename: 'server.js' }); } catch (e) { console.error('ABORTO: server.js no compila: ' + e.message); process.exit(1); }
if (SIM) { console.log('SIMULACIÓN OK: se cambiaría la ruta /descargar/estado-cuenta (1 cambio). No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
fs.copyFileSync(SRV, SRV + '.backup-nomec-' + sello);
fs.writeFileSync(SRV, out);
console.log('LISTO. Respaldo: server.js.backup-nomec-' + sello + '\nAhora: pm2 restart orange');
