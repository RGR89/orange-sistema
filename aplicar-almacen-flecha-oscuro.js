/* aplicar-almacen-flecha-oscuro.js — Almacén: la flecha de los desplegables (Categoría, Unidad, etc.) se ve en tema oscuro.
 * Hoy la flecha es gris oscuro fijo (#666) y sobre el fondo oscuro no se distingue. Este parche la pone gris claro SOLO en tema oscuro
 * (tema "oscuro" elegido, o tema automático con el sistema en oscuro). Tema claro y flecha naranja al enfocar no cambian.
 *   node aplicar-almacen-flecha-oscuro.js [carpeta-del-servidor]      (solo HTML: Ctrl+F5; no hace falta reiniciar pm2)
 * Respaldo: public/almacen.html.backup-flechaosc-<sello>. Aborta sin escribir si algo no coincide. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'almacen.html');
if (!fs.existsSync(f)) { console.error('ABORTO (no se escribió nada):\n - FALTA ' + f); process.exit(1); }
let H = fs.readFileSync(f, 'utf8');
const MARCA = 'flecha-selects-oscuro-v1';
if (H.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
const errores = [];
const cuenta = (t, x) => t.split(x).length - 1;
if (cuenta(H, '</body>') !== 1) errores.push('"</body>" aparece ' + cuenta(H, '</body>') + ' veces (debe ser 1)');
if (cuenta(H, '/* flecha-selects-v2 */') !== 1) errores.push('falta la regla base "flecha-selects-v2" (' + cuenta(H, '/* flecha-selects-v2 */') + ' veces, debe ser 1); esta pantalla no es la esperada');
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }
const flecha = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='9' viewBox='0 0 14 9'%3E%3Cpath d='M1.5 1.5l5.5 5.5 5.5-5.5' fill='none' stroke='%23b9c2cf' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")";
const bloque =
'<style>/* ' + MARCA + ' */\n' +
'html[data-tema="oscuro"] body select:not(#_f1):not(:focus){background-image:' + flecha + '!important}\n' +
'@media (prefers-color-scheme: dark){html:not([data-tema="claro"]) body select:not(#_f1):not(:focus){background-image:' + flecha + '!important}}\n' +
'</style>\n';
const H2 = H.replace('</body>', bloque + '</body>');
const re = /<style[^>]*>([\s\S]*?)<\/style>/g; let m, abre = 0;
while ((m = re.exec(H2))) { if ((m[1].match(/{/g) || []).length !== (m[1].match(/}/g) || []).length) abre++; }
if (abre) { console.error('ABORTO (no se escribió nada):\n - llaves de CSS desbalanceadas en ' + abre + ' bloque(s) <style>'); process.exit(1); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-flechaosc-' + sello);
fs.writeFileSync(f, H2);
console.log('APLICADO. Respaldo: public/almacen.html.backup-flechaosc-' + sello + '\nAhora Ctrl+F5 en el navegador (no hace falta pm2 restart).');
