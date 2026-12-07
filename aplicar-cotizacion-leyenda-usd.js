/* aplicar-cotizacion-leyenda-usd.js  (marca: cotizacion-leyenda-usd-v1)
   — va DESPUÉS de: cotizacion-moneda-v2 (generar-cotizacion.py ya sabe si la cotización es en USD).
   QUÉ HACE (pedido de Rodolfo, 25/11/2026):
     En la última hoja de la cotización, el recuadro junto a los totales dice "M O N E D A   N A C I O N A L" aunque la
     cotización sea en dólares. Con este parche, si la cotización es en USD ese texto pasa a
     "D O L A R E S   A M E R I C A N O S". Las cotizaciones en pesos quedan igual.
   Toca: generar-cotizacion.py (respaldo generar-cotizacion.py.backup-cotizacion-leyenda-usd-<sello>).
   No cambia la plantilla, server.js ni las pantallas. Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-cotizacion-leyenda-usd.js --simular
                                 node aplicar-cotizacion-leyenda-usd.js
   (no hace falta reiniciar PM2: el .py se ejecuta cada vez que se genera una cotización; luego "Refrescar PDF")
   Reversa: copiar el *.backup-cotizacion-leyenda-usd-<sello> sobre generar-cotizacion.py. */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const SIM = process.argv.includes('--simular');
const MARCA = 'cotizacion-leyenda-usd-v1', TAG = 'cotizacion-leyenda-usd';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const PY = path.join(DIR, 'generar-cotizacion.py');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };

if (!fs.existsSync(PY)) fallo('No encuentro ' + PY + '.');
let py = fs.readFileSync(PY, 'utf8');
if (py.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (!py.includes('cotizacion-moneda-v2')) fallo('generar-cotizacion.py no trae cotizacion-moneda-v2: no es la versión esperada.');

const ANCLA = "    if USD:\n        for _k in (0, 1, 3, 5):\n            ws[f'H{totales + _k}'].number_format = FORMATO_PESOS\n";
const n = py.split(ANCLA).length - 1;
if (n !== 1) fallo('el bloque "if USD: … number_format = FORMATO_PESOS" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.');

const NUEVO = ANCLA +
"        # cotizacion-leyenda-usd-v1: la leyenda del recuadro de totales dice la moneda de la cotización\n" +
"        for _fila in range(totales, totales + 7):\n" +
"            for _col in 'ABCDEFG':\n" +
"                _c = ws[f'{_col}{_fila}']\n" +
"                _v = _c.value\n" +
"                if isinstance(_v, str) and 'NACIONAL' in _v.upper().replace(' ', ''):\n" +
"                    try:\n" +
"                        _c.value = 'D O L A R E S   A M E R I C A N O S'\n" +
"                    except Exception:\n" +
"                        pass\n";
py = py.replace(ANCLA, () => NUEVO);

/* sintaxis de Python antes de escribir (con el python3 del servidor) */
const tmp = path.join(os.tmpdir(), 'chk-leyenda-usd-' + process.pid + '.py');
fs.writeFileSync(tmp, py);
try { cp.execFileSync('python3', ['-m', 'py_compile', tmp], { stdio: 'pipe' }); }
catch (e) { try { fs.unlinkSync(tmp); } catch (x) {} fallo('generar-cotizacion.py quedaría con error de sintaxis: ' + String(e.stderr || e.message).trim() + '.'); }
try { fs.unlinkSync(tmp); } catch (x) {}

if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificaría generar-cotizacion.py. No escribí nada.'); process.exit(0); }
fs.copyFileSync(PY, PY + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(PY, py);
console.log('✓ generar-cotizacion.py (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo. No hace falta reiniciar. Abre la cotización en dólares y pulsa "Refrescar PDF".');
