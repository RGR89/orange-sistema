/* aplicar-cotizacion-condicion-pago.js
 * Agrega al cotizador el campo "Condición de pago" (en la tarjeta de condiciones comerciales de CADA cotización).
 * Lo que escribas sale en el PDF/Excel en NEGRITAS y MAYÚSCULAS a la derecha de "COND. COMERCIALES", arriba del párrafo legal
 * (requiere el generador v5: aplicar-cotizacion-formato-pdf-v5.js). Con "Usar como predeterminadas" se queda para las cotizaciones nuevas.
 * Solo toca public/cotizacion.html (el servidor ya guarda cualquier condición). Respaldo .backup-condpago-<sello>.
 * Uso: node aplicar-cotizacion-condicion-pago.js [carpeta-del-servidor]      (no hace falta reiniciar pm2; recarga la página con Ctrl+F5)
 * Idempotente. Si el fragmento no aparece exactamente una vez, ABORTA sin escribir.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'cotizacion.html');
if (!fs.existsSync(f)) { console.error('FALTA ' + f); process.exit(1); }
let t = fs.readFileSync(f, 'utf8');
if (t.includes("['condicionPago'")) { console.log('Ya aplicado: cotizacion.html'); process.exit(0); }
const A = "var COND_CAMPOS = [['condComerciales',";
const n = t.split(A).length - 1;
if (n !== 1) { console.error('ABORTO (no se escribió nada): en cotizacion.html el fragmento aparece ' + n + ' veces (debe ser 1):\n    ' + A); process.exit(1); }
const nuevo = t.replace(A, () => "var COND_CAMPOS = [['condicionPago','Condición de pago (sale en negritas arriba de las condiciones comerciales)'],['condComerciales',");
for (const m of nuevo.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
  try { new vm.Script(m[1]); } catch (e) { console.error('ABORTO: sintaxis en cotizacion.html: ' + e.message); process.exit(1); }
}
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-condpago-' + sello);
fs.writeFileSync(f, nuevo);
console.log('OK cotizacion.html (respaldo .backup-condpago-' + sello + '). Recarga la página con Ctrl+F5.');
