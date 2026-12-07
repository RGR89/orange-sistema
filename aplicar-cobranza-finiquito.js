/* aplicar-cobranza-finiquito.js  (marca: cobranza-finiquito-v1)
   Cobranza: además de Anticipo y Abono, el pago puede ser "Finiquito" (el pago que liquida el saldo; también sirve
   para un pago del 100% en una cuenta sin pagos).
   - Al elegir Finiquito, el monto se llena solo con el saldo pendiente.
   - El servidor exige que ambos cubran el saldo completo (si no, usa Abono).
   - "Abonos del mes" del tablero cuenta todo pago que no sea Anticipo.
   - El estado de cuenta (Excel/PDF) imprime el tipo tal cual: FINIQUITO / PAGO TOTAL.
   Uso (en /root/orange-local):  node aplicar-cobranza-finiquito.js --simular
                                 node aplicar-cobranza-finiquito.js  &&  pm2 restart orange   (luego Ctrl+F5) */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'cobranza-finiquito-v1';
const SRV = path.join(__dirname, 'server.js'), HTM = path.join(__dirname, 'public', 'cobranza.html');
for (const f of [SRV, HTM]) if (!fs.existsSync(f)) { console.error('No encuentro ' + f); process.exit(1); }
let srv = fs.readFileSync(SRV, 'utf8'), htm = fs.readFileSync(HTM, 'utf8');
if (srv.includes(MARCA) && htm.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
const veces = (t, s) => t.split(s).length - 1;
function reemplaza(t, de, a, etiqueta) {
  const n = veces(t, de);
  if (n !== 1) { console.error('ABORTO: "' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). No escribí nada.'); process.exit(1); }
  return t.replace(de, () => a);
}

/* ---- server.js ---- */
srv = reemplaza(srv,
  "  const tipo = d.tipo === 'Anticipo' ? 'Anticipo' : (d.tipo === 'Abono' ? 'Abono' : '');\n  if (!tipo) throw new Error('Elige si es Anticipo o Abono.');\n",
  "  /* " + MARCA + " */\n  const tipo = ({ 'Anticipo': 'Anticipo', 'Abono': 'Abono', 'Finiquito': 'Finiquito', 'Pago total': 'Pago total' })[d.tipo] || '';\n  if (!tipo) throw new Error('Elige el tipo de pago: Anticipo, Abono, Finiquito o Pago total.');\n",
  'tipo de pago en cobranzaRegistrarPago');
srv = reemplaza(srv,
  "  let tc = 0, mxn = monto;\n  if (cal.moneda === 'USD') {",
  "  if ((tipo === 'Finiquito' || tipo === 'Pago total') && monto < cal.saldo - 0.005)\n    throw new Error('Un ' + tipo.toLowerCase() + ' debe liquidar el saldo completo (' + cal.saldo.toFixed(2) + '). Si es un pago parcial, regístralo como Abono.');\n" +
  "  if (tipo === 'Pago total' && cal.nPagos > 0) throw new Error('El pago total es para una cuenta sin pagos. Esta ya tiene pagos: usa Finiquito.');\n" +
  "  let tc = 0, mxn = monto;\n  if (cal.moneda === 'USD') {",
  'inicio de tc/mxn en cobranzaRegistrarPago');
srv = reemplaza(srv,
  "if (p.tipo === 'Abono' && String(p.fecha).slice(0, 7) === mes)",
  "if (p.tipo !== 'Anticipo' && String(p.fecha).slice(0, 7) === mes)",
  'abonos del mes');

/* ---- public/cobranza.html ---- */
htm = reemplaza(htm,
  `'<div class="seg2" role="radiogroup" aria-label="Tipo de pago">' +`,
  `'<div class="seg2" role="radiogroup" aria-label="Tipo de pago" onchange="autoMontoPago()">' + /* ${MARCA} */`,
  'contenedor de tipo de pago');
htm = reemplaza(htm,
  `'<label><input type="radio" name="tipoPago" value="Abono"' + (c.nPagos > 0 ? ' checked' : '') + '><span>Abono</span></label></div>' +`,
  `'<label><input type="radio" name="tipoPago" value="Abono"' + (c.nPagos > 0 ? ' checked' : '') + '><span>Abono</span></label>' +
        '<label><input type="radio" name="tipoPago" value="Finiquito"><span>Finiquito</span></label></div>' +`,
  'radio Abono');
htm = reemplaza(htm,
  'function guardaPago(){',
  `/* ${MARCA}: Finiquito y Pago total llenan el monto con el saldo pendiente. */
function autoMontoPago(){
  var c = cuentaDe(); if (!c) return;
  var t = document.querySelector('input[name="tipoPago"]:checked');
  if (t && (t.value === 'Finiquito' || t.value === 'Pago total')) $('pMonto').value = Number(c.saldo).toFixed(2);
}
function guardaPago(){`,
  'guardaPago');

/* ---- validación de sintaxis ---- */
try { new vm.Script(srv, { filename: 'server.js' }); } catch (e) { console.error('ABORTO: server.js no compila: ' + e.message); process.exit(1); }
const sc = [...htm.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
try { new vm.Script(sc, { filename: 'cobranza.html<script>' }); } catch (e) { console.error('ABORTO: el script de cobranza.html no compila: ' + e.message); process.exit(1); }

if (SIM) { console.log('SIMULACIÓN OK: server.js (3 cambios) y public/cobranza.html (3 cambios). No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
fs.copyFileSync(SRV, SRV + '.backup-finiquito-' + sello);
fs.copyFileSync(HTM, HTM + '.backup-finiquito-' + sello);
fs.writeFileSync(SRV, srv); fs.writeFileSync(HTM, htm);
console.log('LISTO. Respaldos: *.backup-finiquito-' + sello + '\nAhora: pm2 restart orange  y Ctrl+F5 en el navegador.');
