/* Arregla la barra de escaneo de Almacén (blanca, con el texto de ayuda invisible).
 * Causa: una regla heredada "input[type=text]" (fondo blanco, texto oscuro, bordes grandes) tiene la
 * misma fuerza que ".escaner input" y, por venir después en el archivo, la pisa.
 * Solución: reglas con más especificidad para esa barra. Edita IN SITU, es idempotente y
 * aborta sin escribir si el ancla no aparece una sola vez.
 *   node aplicar-barra-escaneo.js [carpeta-del-servidor]
 */
const fs = require('fs'), path = require('path');
const ruta = path.join(path.resolve(process.argv[2] || '.'), 'public/almacen.html');
const ANCLA = "  .escaner .pista{font-size:11px;color:rgba(255,255,255,.6);flex-shrink:0}\n";
const BLOQUE =
"  /* La barra de escaneo manda sobre la regla heredada input[type=text] */\n" +
"  .escaner input[type=text]{background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);" +
"color:#fff;font-size:14.5px;padding:10px 12px;border-radius:8px}\n" +
"  .escaner input[type=text]:focus{border-color:var(--naranja);background:rgba(255,255,255,.18)}\n";
if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
let t = fs.readFileSync(ruta, 'utf8');
const crlf = t.includes('\r\n'); if (crlf) t = t.replace(/\r\n/g, '\n');
if (t.includes(BLOQUE)) { console.log('sin cambios (ya aplicado)'); process.exit(0); }
const c = t.split(ANCLA).length - 1;
if (c !== 1) { console.error(`ABORTO: el ancla aparece ${c} veces (debe ser 1).`); process.exit(1); }
t = t.replace(ANCLA, () => ANCLA + BLOQUE);
fs.copyFileSync(ruta, ruta + '.backup-escaner-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12));
fs.writeFileSync(ruta, crlf ? t.replace(/\n/g, '\r\n') : t);
console.log('parchado: ' + ruta);
