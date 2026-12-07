/* aplicar-cotizacion-sin-modelo.js
 * El MODELO del producto es interno: no debe salir en la cotización que ve el cliente (Excel ni PDF).
 * El Excel/PDF solo escribe la descripción de cada partida. Este parche, al generarlo, quita de esa descripción
 * el modelo de la partida cuando alguien lo dejó escrito dentro del texto (ej. "Cámara bala DS-2CD1023 2MP" -> "Cámara bala 2MP").
 * La columna Modelo de la pantalla del cotizador y del catálogo NO cambia (sigue disponible para uso interno).
 * Toca: generar-cotizacion.py.   Uso: node aplicar-cotizacion-sin-modelo.js [carpeta-del-servidor]
 * Idempotente. Si el fragmento no aparece exactamente una vez, ABORTA sin escribir. Respaldo .backup-sinmodelo-<sello>.
 */
const fs = require('fs'), path = require('path'), cp = require('child_process');
const base = path.resolve(process.argv[2] || '.');
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const ruta = path.join(base, 'generar-cotizacion.py');
if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
let t = fs.readFileSync(ruta, 'utf8');
if (t.includes('aplicar-cotizacion-sin-modelo')) { console.log('Ya aplicado.'); process.exit(0); }
const A = "            ws[f'D{fila}'] = p.get('descripcion', '')";
const n = t.split(A).length - 1;
if (n !== 1) { console.error('ABORTO (no se escribió nada): en generar-cotizacion.py el fragmento aparece ' + n + ' veces (debe ser 1):\n    ' + A); process.exit(1); }
const B = [
"            # aplicar-cotizacion-sin-modelo: el modelo es interno, no sale en el documento del cliente",
"            _d = p.get('descripcion', '') or ''",
"            _m = (p.get('modelo') or '').strip()",
"            if _m:",
"                _re = __import__('re')",
"                _d = _re.sub(r'\\s*[-–—(\\[·|/]*\\s*' + _re.escape(_m) + r'\\s*[)\\]]?', ' ', _d, flags=_re.I)",
"                _d = ' '.join(_d.split()).strip(' -–—·|/,')",
"            ws[f'D{fila}'] = _d"].join('\n');
const nuevo = t.replace(A, () => B);
const tmp = path.join(base, '.chk-sinmodelo.py'); fs.writeFileSync(tmp, nuevo);
const r = cp.spawnSync('python3', ['-m', 'py_compile', tmp], { encoding: 'utf8' });
fs.unlinkSync(tmp); try { fs.unlinkSync(path.join(base, '__pycache__', '.chk-sinmodelo.cpython-' + '')); } catch (e) {}
if (r.status !== 0) { console.error('ABORTO: error de sintaxis en Python\n' + r.stderr); process.exit(1); }
fs.copyFileSync(ruta, ruta + '.backup-sinmodelo-' + sello);
fs.writeFileSync(ruta, nuevo);
console.log('OK generar-cotizacion.py (respaldo .backup-sinmodelo-' + sello + ')\nNo hace falta reiniciar PM2: se usa en la siguiente exportación.');
