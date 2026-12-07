/* Arregla los íconos de la barra lateral de Almacén.
 * Causa: una regla heredada del catálogo (".ic", pensada para los botones ✏️/🗑️) también
 * le pegaba a los <span class="ic"> del menú, y los dibujaba en cajitas blancas de 32px.
 * Solución: limitar esa regla a los botones (button.ic). Edita IN SITU, es idempotente y
 * aborta sin escribir si un fragmento no se encuentra una sola vez.
 *   node aplicar-iconos-almacen.js [carpeta-del-servidor]
 */
const fs = require('fs'), path = require('path');
const ruta = path.join(path.resolve(process.argv[2] || '.'), 'public/almacen.html');
const PARES = [
  ["  .ic{width:32px;height:32px;", "  button.ic{width:32px;height:32px;"],
  ["}.ic.del{color:var(--red)", "}button.ic.del{color:var(--red)"],
  ["  .catbtn,.addcard,.ic{background:var(--sup)", "  .catbtn,.addcard,button.ic{background:var(--sup)"]
];
if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
let t = fs.readFileSync(ruta, 'utf8'), hubo = false;
const crlf = t.includes('\r\n'); if (crlf) t = t.replace(/\r\n/g, '\n');
for (const [v, n] of PARES) {
  if (t.includes(n)) continue;
  const c = t.split(v).length - 1;
  if (c !== 1) { console.error(`ABORTO: el fragmento aparece ${c} veces (debe ser 1):\n${v}`); process.exit(1); }
  t = t.replace(v, () => n); hubo = true;
}
if (!hubo) { console.log('sin cambios (ya aplicado)'); process.exit(0); }
fs.copyFileSync(ruta, ruta + '.backup-iconos-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12));
fs.writeFileSync(ruta, crlf ? t.replace(/\n/g, '\r\n') : t);
console.log('parchado: ' + ruta);
