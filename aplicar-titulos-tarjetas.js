/* aplicar-titulos-tarjetas.js — Proyectos: los títulos de las tarjetas (Resumen económico, Estado de la obra, Notas, Avance por material,
 * Visitas y horas, Comparativo cotizado vs comprado, Cotizaciones del proyecto, Editar proyecto) quedaban pegados al borde de la tarjeta porque la clase
 * .tituloTarj no tenía estilo. Una sola regla de CSS les da el mismo espacio (14 px arriba, 18 px a los lados) que ya tienen las tablas y los textos.
 * Solo cambia public/proyectos.html. Independiente de los otros parches. Idempotente.
 *   node aplicar-titulos-tarjetas.js [carpeta-del-servidor]      (sin pm2 restart; Ctrl+F5)
 * Respaldo: public/proyectos.html.backup-titulos-<sello>.  Aborta SIN escribir si no encuentra el punto de inserción.
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'proyectos.html');
if (!fs.existsSync(f)) { console.error('FALTA ' + f); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
const MARCA = 'titulos-tarjetas-v1';
if (s.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
const ANCLA = '  .tarjeta > .sub{font-size:12px;color:var(--texto-2);padding:2px 18px 14px}\n';
const c = s.split(ANCLA).length - 1;
if (c !== 1) { console.error('ABORTO (no se escribió nada): el punto de inserción (.tarjeta > .sub) aparece ' + c + ' veces (debe ser 1)'); process.exit(1); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-titulos-' + sello);
s = s.replace(ANCLA, () => ANCLA + '  /* ' + MARCA + ' */\n  .tarjeta > .tituloTarj{padding:14px 18px 12px;margin:0}\n');
fs.writeFileSync(f, s);
console.log('APLICADO en public/proyectos.html. Respaldo: proyectos.html.backup-titulos-' + sello + '\nRecarga con Ctrl+F5 (no hace falta pm2 restart).');
