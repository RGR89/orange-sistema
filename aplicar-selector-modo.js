/* Arregla el selector Entrada / Salida / Devolución de Almacén.
 * Causa: reglas heredadas ".seg" (del encabezado viejo) pisan las nuevas, y la regla
 * ".contexto > div" estira y aprieta el selector, así que "Devolución" se parte en dos líneas.
 * Solución: un bloque de estilos propio y más específico. Edita IN SITU, es idempotente y
 * aborta sin escribir si el ancla no aparece una sola vez.
 *   node aplicar-selector-modo.js [carpeta-del-servidor]
 */
const fs = require('fs'), path = require('path');
const ruta = path.join(path.resolve(process.argv[2] || '.'), 'public/almacen.html');
const ANCLA = "  .seg button.on-sal{background:var(--blue-d);color:#fff;box-shadow:0 4px 12px rgba(79,168,196,.32)}\n";
const BLOQUE =
"  /* Selector de modo de la orden: manda este bloque sobre las reglas .seg heredadas */\n" +
"  .contexto .seg{display:inline-flex;flex:0 0 auto;min-width:max-content;margin-top:0;padding:3px;" +
"background:var(--sup-2);border:1px solid var(--linea);border-radius:10px}\n" +
"  .contexto .seg button{flex:0 0 auto;white-space:nowrap;font-size:12.5px;padding:8px 14px;border-radius:8px;" +
"background:none;color:var(--texto-2);box-shadow:none}\n" +
"  .contexto .seg button.on-ent{background:var(--naranja);color:#fff}\n" +
"  .contexto .seg button.on-sal{background:var(--azul-d);color:#fff}\n" +
"  .contexto .seg button.on-dev{background:var(--verde);color:#fff}\n" +
"  @media (max-width:760px){ .contexto .seg{display:flex;flex:1 1 100%;min-width:0} .contexto .seg button{flex:1;padding:8px 4px} }\n";
if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
let t = fs.readFileSync(ruta, 'utf8');
const crlf = t.includes('\r\n'); if (crlf) t = t.replace(/\r\n/g, '\n');
if (t.includes(BLOQUE)) { console.log('sin cambios (ya aplicado)'); process.exit(0); }
const c = t.split(ANCLA).length - 1;
if (c !== 1) { console.error(`ABORTO: el ancla aparece ${c} veces (debe ser 1).`); process.exit(1); }
t = t.replace(ANCLA, () => ANCLA + BLOQUE);
fs.copyFileSync(ruta, ruta + '.backup-selector-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12));
fs.writeFileSync(ruta, crlf ? t.replace(/\n/g, '\r\n') : t);
console.log('parchado: ' + ruta);
