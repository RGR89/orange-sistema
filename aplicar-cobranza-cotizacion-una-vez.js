/* aplicar-cobranza-cotizacion-una-vez.js  (marca: cotizacion-una-vez-v1)
   Problema: la cotización autorizada de un proyecto se sumaba COMPLETA en cada cuenta de cobranza
   que tuviera un reporte de ese proyecto (COB-008 y COB-032 cobraban las dos COT-0006).
   Arreglo: la cotización de un proyecto se suma UNA sola vez, en la cuenta más antigua que lo trae.
   Las cuentas posteriores solo cobran los montos de sus propios reportes.
   Uso (en /root/orange-local):  node aplicar-cobranza-cotizacion-una-vez.js --simular
                                 node aplicar-cobranza-cotizacion-una-vez.js   &&  pm2 restart orange */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'cotizacion-una-vez-v1';
const F = path.join(__dirname, 'server.js');
if (!fs.existsSync(F)) { console.error('No encuentro server.js en ' + __dirname); process.exit(1); }
let s = fs.readFileSync(F, 'utf8');
if (s.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }

const ANCLA = /(function proyectosDeCuenta\(idCuenta\) \{[\s\S]*?filas\.forEach\([^\n]*\n)(\s*)return primero;[^\n]*\n/;
const m = s.match(ANCLA);
if (!m) { console.error('ABORTO: no encontré la función proyectosDeCuenta como la esperaba. No escribí nada.'); process.exit(1); }
if (s.split('function proyectosDeCuenta(').length !== 2) { console.error('ABORTO: proyectosDeCuenta aparece más de una vez. No escribí nada.'); process.exit(1); }

const NUEVO = m[1] + m[2] + '/* ' + MARCA + ': la cotización de un proyecto se cobra en UNA sola cuenta: la más antigua que trae un reporte de ese proyecto. */\n' +
  m[2] + 'Object.keys(primero).forEach(idP => {\n' +
  m[2] + "  const dueno = db.prepare(`SELECT c.id FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio JOIN cobranza c ON c.id=x.id_cobranza\n" +
  m[2] + "                            WHERE r.id_proyecto=? GROUP BY c.id ORDER BY c.fecha_alta, c.id LIMIT 1`).get(idP);\n" +
  m[2] + '  if (dueno && dueno.id !== idCuenta) delete primero[idP];\n' +
  m[2] + '});\n' +
  m[2] + 'return primero;   // { idProyecto: folioDelPrimerReporte }\n';
const out = s.replace(ANCLA, () => NUEVO);
try { new vm.Script(out, { filename: 'server.js' }); } catch (e) { console.error('ABORTO: el resultado no compila: ' + e.message); process.exit(1); }
if (SIM) { console.log('SIMULACIÓN OK: se modificaría proyectosDeCuenta() (1 cambio). No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
fs.copyFileSync(F, F + '.backup-cotuna-' + sello);
fs.writeFileSync(F, out);
console.log('LISTO. Respaldo: server.js.backup-cotuna-' + sello + '\nAhora: pm2 restart orange');
