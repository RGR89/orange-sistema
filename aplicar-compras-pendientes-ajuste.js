/* aplicar-compras-pendientes-ajuste.js — dos arreglos sobre public/proyectos.html (requiere aplicar-compras-pendientes.js ya aplicado):
 *  1) La barra de pestañas (Resumen · Materiales · Visitas · Compras · Cotizaciones) se quedaba pegada a 71 px del borde aunque en el expediente
 *     la cabecera de arriba está oculta: al bajar dejaba un hueco y "se movía". Ahora se pega arriba (top:0) cuando esa cabecera está oculta.
 *  2) El título "Comparativo cotizado vs comprado" quedaba pegado al borde: ahora lleva el mismo espacio que "Pendientes por comprar".
 *   node aplicar-compras-pendientes-ajuste.js [carpeta-del-servidor]      (sin pm2 restart; Ctrl+F5)
 * Respaldo: public/proyectos.html.backup-pendajuste-<sello>.  Aborta SIN escribir y lista todo lo que no coincida. Idempotente.
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');
const f = path.join(base, 'public', 'proyectos.html');
if (!fs.existsSync(f)) { console.error('FALTA ' + f); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
const MARCA = 'pendientes-compras-ajuste-v1';
if (s.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }

const A_CSS = '  .pcTarj .tituloTarj{padding-bottom:0}\n';
const A_H3 = '<div class="tarjeta"><h3 class="tituloTarj">Comparativo cotizado vs comprado</h3>';
const CSS = '  /* ' + MARCA + ' */\n' +
  '  #cabLista[style*="none"] ~ .pestanas{top:0}\n';

const errores = [];
const cuenta = (t) => s.split(t).length - 1;
if (!s.includes('pendientes-compras-v1')) errores.push('falta aplicar primero aplicar-compras-pendientes.js (no encuentro su marca pendientes-compras-v1)');
[['CSS de "Pendientes por comprar"', A_CSS], ['título del comparativo', A_H3]].forEach(([n, t]) => {
  const c = cuenta(t); if (c !== 1) errores.push(n + ': aparece ' + c + ' veces (debe ser 1)');
});
if (!s.includes('id="cabLista"')) errores.push('no encuentro id="cabLista"');
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }

const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(f, f + '.backup-pendajuste-' + sello);
s = s.replace(A_CSS, () => A_CSS + CSS)
     .replace(A_H3, () => '<div class="tarjeta"><h3 class="tituloTarj" style="padding:14px 18px 12px;margin:0">Comparativo cotizado vs comprado</h3>');
fs.writeFileSync(f, s);
console.log('APLICADO en public/proyectos.html. Respaldo: proyectos.html.backup-pendajuste-' + sello + '\nRecarga con Ctrl+F5 (no hace falta pm2 restart).');
