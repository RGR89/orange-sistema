/* La barra de escaneo de Almacén sigue el tema: clara en modo claro, oscura en modo oscuro.
 * (Antes era siempre negra.) Usa las variables de color del tema y selectores más específicos,
 * así gana sobre las reglas anteriores sin importar el orden en que se hayan aplicado los parches.
 * Edita IN SITU, es idempotente y aborta sin escribir si el ancla no aparece una sola vez.
 *   node aplicar-barra-clara.js [carpeta-del-servidor]
 */
const fs = require('fs'), path = require('path');
const ruta = path.join(path.resolve(process.argv[2] || '.'), 'public/almacen.html');
const ANCLA = "  .escaner .pista{font-size:11px;color:rgba(255,255,255,.6);flex-shrink:0}\n";
const BLOQUE =
"  /* Barra de escaneo con los colores del tema (clara / oscura) */\n" +
"  main.lienzo .escaner{background:var(--sup);border:1px solid var(--linea);box-shadow:var(--s1)}\n" +
"  main.lienzo .escaner input[type=text]{background:var(--sup-2);border:1px solid var(--linea);color:var(--texto)}\n" +
"  main.lienzo .escaner input[type=text]::placeholder{color:var(--texto-3)}\n" +
"  main.lienzo .escaner input[type=text]:focus{background:var(--sup);border-color:var(--naranja);box-shadow:0 0 0 3px rgba(249,132,25,.22)}\n" +
"  main.lienzo .escaner .pista{color:var(--texto-3)}\n";
if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
let t = fs.readFileSync(ruta, 'utf8');
const crlf = t.includes('\r\n'); if (crlf) t = t.replace(/\r\n/g, '\n');
if (t.includes(BLOQUE)) { console.log('sin cambios (ya aplicado)'); process.exit(0); }
const c = t.split(ANCLA).length - 1;
if (c !== 1) { console.error(`ABORTO: el ancla aparece ${c} veces (debe ser 1).`); process.exit(1); }
t = t.replace(ANCLA, () => ANCLA + BLOQUE);
fs.copyFileSync(ruta, ruta + '.backup-barraclara-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12));
fs.writeFileSync(ruta, crlf ? t.replace(/\n/g, '\r\n') : t);
console.log('parchado: ' + ruta);
