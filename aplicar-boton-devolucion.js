/* Restituye el botón DEVOLUCIÓN en la pantalla de Almacén. El servidor YA tiene el
 * backend (api.registrarDevolucion); lo que faltaba era el botón en public/almacen.html.
 * Edita IN SITU, es idempotente y, si un fragmento no se encuentra o aparece más de
 * una vez, NO escribe nada.
 *
 *   node aplicar-boton-devolucion.js [carpeta-del-servidor]   (por defecto: .)
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');

const CAMBIOS = {
  'public/almacen.html': [
    ["  .seg button.on-sal{background:var(--azul-d);color:#fff}\n",
     "  .seg button.on-sal{background:var(--azul-d);color:#fff}\n  .seg button.on-dev{background:var(--verde);color:#fff}\n"],
    ['          <button id="mSal" onclick="setModo(\'salida\')">&#11014; Salida</button>\n',
     '          <button id="mSal" onclick="setModo(\'salida\')">&#11014; Salida</button>\n          <button id="mDev" onclick="setModo(\'devolucion\')">&#8617; Devoluci&oacute;n</button>\n'],
    ["  $('mSal').className = (m === 'salida') ? 'on-sal' : '';\n",
     "  $('mSal').className = (m === 'salida') ? 'on-sal' : '';\n  $('mDev').className = (m === 'devolucion') ? 'on-dev' : '';\n"],
    ["  $('thTercero').textContent = (m === 'entrada') ? 'Proveedor' : 'Proyecto del renglón';",
     "  $('thTercero').textContent = (m === 'entrada') ? 'Proveedor' : (m === 'devolucion' ? 'Motivo (opcional)' : 'Proyecto del renglón');"],
    ["  b.className = 'btn2 ' + (m === 'entrada' ? 'pri' : 'sal');\n  b.textContent = (m === 'entrada') ? 'Registrar orden de entrada' : 'Registrar orden de salida';\n  $('bajada').textContent = (m === 'entrada') ? 'Nueva orden de entrada' : 'Nueva orden de salida';",
     "  b.className = 'btn2 ' + (m === 'entrada' ? 'pri' : (m === 'devolucion' ? 'verde' : 'sal'));\n  b.textContent = (m === 'entrada') ? 'Registrar orden de entrada' : (m === 'devolucion' ? 'Registrar devolución' : 'Registrar orden de salida');\n  $('bajada').textContent = (m === 'entrada') ? 'Nueva orden de entrada' : (m === 'devolucion' ? 'Devolución al almacén (lo que sobró de una obra)' : 'Nueva orden de salida');"],
    ["      : '<input type=\"text\" value=\"' + esc(l.proyecto) + '\" placeholder=\"opcional\" onchange=\"setL(' + i + ',\\'proyecto\\',this.value)\">';",
     "      : (modo === 'devolucion'\n          ? '<input type=\"text\" value=\"' + esc(l.notas || '') + '\" placeholder=\"motivo\" onchange=\"setL(' + i + ',\\'notas\\',this.value)\">'\n          : '<input type=\"text\" value=\"' + esc(l.proyecto) + '\" placeholder=\"opcional\" onchange=\"setL(' + i + ',\\'proyecto\\',this.value)\">');"],
    ["      else o.proyecto = l.proyecto || '';\n      return o;",
     "      else if (modo === 'devolucion') o.notas = l.notas || '';\n      else o.proyecto = l.proyecto || '';\n      return o;"],
    ["  var fn = (modo === 'entrada') ? 'registrarOrdenEntrada' : 'registrarOrdenSalida';",
     "  var fn = (modo === 'entrada') ? 'registrarOrdenEntrada' : (modo === 'devolucion' ? 'registrarDevolucion' : 'registrarOrdenSalida');"],
    ["  $('doneTtl').textContent = (modo === 'entrada') ? 'Orden de entrada registrada' : 'Orden de salida registrada';",
     "  $('doneTtl').textContent = (modo === 'entrada') ? 'Orden de entrada registrada' : (modo === 'devolucion' ? 'Devolución registrada' : 'Orden de salida registrada');"]
  ]
};

const cuenta = (t, s) => t.split(s).length - 1;
const plan = [];
for (const [rel, pares] of Object.entries(CAMBIOS)) {
  const ruta = path.join(base, rel);
  if (!fs.existsSync(ruta)) { console.error('FALTA el archivo ' + ruta); process.exit(1); }
  let t = fs.readFileSync(ruta, 'utf8'), huboCambio = false;
  const crlf = t.includes('\r\n');
  if (crlf) t = t.replace(/\r\n/g, '\n');
  for (const [viejo, nuevo] of pares) {
    if (t.includes(nuevo)) continue;                       // ya aplicado
    const n = cuenta(t, viejo);
    if (n !== 1) { console.error(`ABORTO: en ${rel} el fragmento aparece ${n} veces (debe ser 1):\n${viejo}`); process.exit(1); }
    t = t.replace(viejo, () => nuevo); huboCambio = true;
  }
  plan.push([ruta, crlf ? t.replace(/\n/g, '\r\n') : t, huboCambio]);
}
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
for (const [ruta, texto, hubo] of plan) {
  if (!hubo) { console.log('sin cambios (ya aplicado): ' + ruta); continue; }
  fs.copyFileSync(ruta, ruta + '.backup-botondev-' + sello);
  fs.writeFileSync(ruta, texto);
  console.log('parchado: ' + ruta);
}
