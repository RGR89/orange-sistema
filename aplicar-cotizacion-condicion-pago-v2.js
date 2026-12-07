/* aplicar-cotizacion-condicion-pago-v2.js
 * Campo "Condición de pago" del cotizador, ahora PREDETERMINADO para las cotizaciones nuevas (puedes cambiarlo a mano en cada una).
 *   · Etiqueta limpia: "Condición de pago" (se quita el texto entre paréntesis) y caja de texto de varias líneas.
 *   · Predeterminada: se guarda en la configuración (la que usan las cotizaciones NUEVAS). Texto, en este orden:
 *       1) el que pongas:  node aplicar-cotizacion-condicion-pago-v2.js . "70% ANTICIPO; RESTANTE AL FINALIZAR TRABAJOS"
 *       2) si no pones, el de tu cotización más reciente que ya lo tenga (p. ej. la que acabas de probar).
 *     Si ya hay una predeterminada guardada, NO se cambia (usa el 1) para reemplazarla, o el botón de predeterminadas del cotizador).
 *   · Cambiarlo en una cotización NO cambia la predeterminada, salvo que uses "Usar como predeterminadas".
 * Para que SALGA EN EL PDF/EXCEL necesita el generador v5 (aplicar-cotizacion-formato-pdf-v5.js); este parche avisa si no lo tienes.
 * Toca: public/cotizacion.html y la tabla configuracion de datos.db (respaldo datos.db.backup-condpago-<sello> y cotizacion.html.backup-condpago2-<sello>).
 * Uso: node aplicar-cotizacion-condicion-pago-v2.js [carpeta-del-servidor] ["texto predeterminado"]      (sin pm2 restart; recarga con Ctrl+F5)
 * Idempotente. Si el fragmento no aparece como se espera, ABORTA sin escribir.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const textoArg = (process.argv[3] || '').trim();
const f = path.join(base, 'public', 'cotizacion.html');
const dbf = path.join(base, 'datos.db');
for (const r of [f, dbf]) if (!fs.existsSync(r)) { console.error('FALTA ' + r); process.exit(1); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);

/* 1) Pantalla */
let t = fs.readFileSync(f, 'utf8');
const LARGA = "['condicionPago','Condición de pago (sale en negritas arriba de las condiciones comerciales)'],";
const CORTA = "['condicionPago','Condición de pago','a'],";
const A = "var COND_CAMPOS = [['condComerciales',";
let nuevo = null;
if (t.includes(CORTA)) console.log('Ya aplicado: cotizacion.html');
else if (t.includes(LARGA)) nuevo = t.replace(LARGA, () => CORTA);
else {
  const n = t.split(A).length - 1;
  if (n !== 1) { console.error('ABORTO (no se escribió nada): en cotizacion.html el fragmento aparece ' + n + ' veces (debe ser 1):\n    ' + A); process.exit(1); }
  nuevo = t.replace(A, () => "var COND_CAMPOS = " + "[" + CORTA + "['condComerciales',");
}
if (nuevo) {
  for (const m of nuevo.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { new vm.Script(m[1]); } catch (e) { console.error('ABORTO: sintaxis en cotizacion.html: ' + e.message); process.exit(1); }
  }
}

/* 2) Predeterminada en la configuración */
let Database;
try { Database = require(path.join(base, 'node_modules', 'better-sqlite3')); } catch (e) { Database = require('better-sqlite3'); }
const db = new Database(dbf);
let texto = textoArg, origen = 'el que escribiste';
const actual = db.prepare("SELECT valor FROM configuracion WHERE clave='condicionPago'").get();
if (actual && String(actual.valor).trim() && !textoArg) {
  texto = ''; console.log('Ya hay una condición de pago predeterminada guardada: "' + actual.valor + '" (no se cambia).');
} else if (!texto) {
  origen = 'tu cotización más reciente que lo tiene';
  for (const r of db.prepare('SELECT id, condiciones FROM cotizaciones ORDER BY rowid DESC').all()) {
    try { const c = JSON.parse(r.condiciones || '{}'); if (c.condicionPago && String(c.condicionPago).trim()) { texto = String(c.condicionPago).trim(); origen += ' (' + r.id + ')'; break; } } catch (e) {}
  }
  if (!texto) console.log('AVISO: no encontré ninguna cotización con condición de pago. Escribe la predeterminada así:\n   node aplicar-cotizacion-condicion-pago-v2.js . "TU TEXTO"');
}
if (texto) {
  const resp = path.join(base, 'datos.db.backup-condpago-' + sello);
  db.exec("VACUUM INTO '" + resp.replace(/'/g, "''") + "'");
  db.prepare("INSERT INTO configuracion(clave,valor) VALUES('condicionPago',?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").run(texto);
  console.log('Predeterminada guardada (' + origen + '): "' + texto + '"  [respaldo ' + path.basename(resp) + ']');
}
db.close();

if (nuevo) {
  fs.copyFileSync(f, f + '.backup-condpago2-' + sello);
  fs.writeFileSync(f, nuevo);
  console.log('OK cotizacion.html (respaldo .backup-condpago2-' + sello + ').');
}
const g = path.join(base, 'generar-cotizacion.py');
if (!fs.existsSync(g) || !fs.readFileSync(g, 'utf8').includes('CONDICION_PAGO_EXTRA'))
  console.error('\nAVISO: tu generar-cotizacion.py NO tiene el v5, por eso la condición de pago no saldría en el PDF.\n   Aplica: node aplicar-cotizacion-formato-pdf-v5.js && pm2 restart orange');
else console.log('Generador v5 detectado: la condición de pago saldrá en el PDF/Excel.');
console.log('Recarga el cotizador con Ctrl+F5.');
