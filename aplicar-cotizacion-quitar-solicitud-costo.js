/* aplicar-cotizacion-quitar-solicitud-costo.js — Cotizaciones: quita el flujo "solicitud de cambio de costo", que nunca estuvo conectado
 * (ningún botón lo iniciaba; si se hubiera llamado, la pantalla y el servidor no coincidían en los datos y habría fallado).
 *  - server.js:           se quitan api.solicitarCambioCosto, api.solicitudesCostoPendientes y api.resolverCambioCosto.
 *                         La tabla solicitudes_costo se CONSERVA (vacía) para no perder nada; no estorba.
 *  - public/cotizacion.html: se quitan la función solicitarCosto, el panel de "solicitudes pendientes" (Autorizar / Rechazar) y sus llamadas.
 * El costo de las partidas se sigue cambiando directo en la tabla, como hoy. No cambia datos, totales, Excel ni PDF.
 *   node aplicar-cotizacion-quitar-solicitud-costo.js [carpeta-del-servidor]      (luego: pm2 restart orange; Ctrl+F5)
 * Respaldos: server.js.backup-sccosto-<sello> y public/cotizacion.html.backup-sccosto-<sello>.
 * Revisa TODO antes de escribir: si algo no coincide aborta SIN tocar nada y lo lista. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const base = path.resolve(process.argv[2] || '.');
const fS = path.join(base, 'server.js'), fH = path.join(base, 'public', 'cotizacion.html');
const errores = [];
[fS, fH].forEach(f => { if (!fs.existsSync(f)) errores.push('FALTA ' + f); });
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }
let S = fs.readFileSync(fS, 'utf8'), H = fs.readFileSync(fH, 'utf8');
const MARCA = 'solicitudes-costo-quitado-v1';
if (S.includes(MARCA) && H.includes(MARCA)) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
if (S.includes(MARCA) !== H.includes(MARCA)) errores.push('aplicado a medias: la marca ' + MARCA + ' está solo en ' + (S.includes(MARCA) ? 'server.js' : 'cotizacion.html'));

const cuenta = (t, x) => t.split(x).length - 1;
/* ---- server.js ---- */
const S_INI = '/* Solicitar cambio de costo en una partida de cotización */\n';
const S_FIN = '/* Actualizar accesos por módulo de un usuario (solo admin) */\n';
let iniS = S.indexOf(S_INI), finS = S.indexOf(S_FIN);
if (cuenta(S, S_INI) !== 1) errores.push('server.js: inicio del bloque aparece ' + cuenta(S, S_INI) + ' veces (debe ser 1)');
if (cuenta(S, S_FIN) !== 1) errores.push('server.js: fin del bloque aparece ' + cuenta(S, S_FIN) + ' veces (debe ser 1)');
let segS = '';
if (iniS >= 0 && finS > iniS) {
  segS = S.slice(iniS, finS);
  const defs = (segS.match(/^api\.[A-Za-z]+ = /gm) || []).map(x => x.slice(4, -3));
  const esperadas = ['solicitarCambioCosto', 'solicitudesCostoPendientes', 'resolverCambioCosto'];
  if (defs.join(',') !== esperadas.join(',')) errores.push('server.js: el bloque a quitar define [' + defs.join(', ') + '] y se esperaba [' + esperadas.join(', ') + ']');
} else if (iniS >= 0 || finS >= 0) errores.push('server.js: el fin del bloque no viene después del inicio');
/* ---- cotizacion.html ---- */
const reDiv = /^[ \t]*<div id="costoPend"[^\n]*<\/div>\n/m;
const nDiv = (H.match(new RegExp(reDiv.source, 'gm')) || []).length;
if (nDiv !== 1) errores.push('cotizacion.html: el panel <div id="costoPend"> aparece ' + nDiv + ' veces (debe ser 1)');
const H1_INI = 'function solicitarCosto(idPartida, costoActual){', H1_FIN = 'function tdAccion(';
const H2_INI = 'function pintaCostoPend(){', H2_FIN = 'function pintaEstatus(est){';
const H3 = 'pintaCostoPend(); marcaGuardado();';
[H1_INI, H1_FIN, H2_INI, H2_FIN, H3].forEach(x => { const c = cuenta(H, x); if (c !== 1) errores.push('cotizacion.html: "' + x + '" aparece ' + c + ' veces (debe ser 1)'); });
let i1 = H.indexOf(H1_INI), f1 = H.indexOf(H1_FIN), i2 = H.indexOf(H2_INI), f2 = H.indexOf(H2_FIN);
if (i1 >= 0 && f1 > i1) { const g = H.slice(i1, f1); if (cuenta(g, '.solicitarCambioCosto(') !== 1 || /\nfunction /.test(g.slice(10))) errores.push('cotizacion.html: el bloque de solicitarCosto no es el esperado'); }
else if (i1 >= 0 && f1 >= 0) errores.push('cotizacion.html: tdAccion no viene después de solicitarCosto');
if (i2 >= 0 && f2 > i2) { const g = H.slice(i2, f2); if (cuenta(g, '.solicitudesCostoPendientes(') !== 1 || cuenta(g, '.resolverCambioCosto(') !== 1 || (g.match(/^function /gm) || []).length !== 2) errores.push('cotizacion.html: el bloque pintaCostoPend/resolverCosto no es el esperado'); }
else if (i2 >= 0 && f2 >= 0) errores.push('cotizacion.html: pintaEstatus no viene después de pintaCostoPend');
if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }

/* ---- armar ---- */
let S2 = S.slice(0, iniS) + '/* ' + MARCA + ': se quitaron solicitarCambioCosto, solicitudesCostoPendientes y resolverCambioCosto (nunca estuvieron conectados). La tabla solicitudes_costo se conserva. */\n\n' + S.slice(finS);
let H2 = H.replace(reDiv, '');
H2 = H2.slice(0, H2.indexOf(H1_INI)) + H2.slice(H2.indexOf(H1_FIN));
H2 = H2.replace(H3, 'marcaGuardado();');
H2 = H2.slice(0, H2.indexOf(H2_INI)) + '/* ' + MARCA + ' */\n' + H2.slice(H2.indexOf(H2_FIN));
/* ---- comprobar el resultado ---- */
const post = [];
['solicitarCambioCosto', 'solicitudesCostoPendientes', 'resolverCambioCosto'].forEach(n => { if (S2.includes('api.' + n)) post.push('server.js todavía define ' + n); });
['solicitarCosto', 'pintaCostoPend', 'resolverCosto', 'costoPend', 'solicitarCambioCosto', 'resolverCambioCosto', 'solicitudesCostoPendientes'].forEach(n => { if (H2.includes(n)) post.push('cotizacion.html todavía menciona ' + n); });
try { new vm.Script(Module.wrap(S2)); } catch (e) { post.push('server.js quedaría con error de sintaxis: ' + e.message); }
const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g; let m, k = 0;
while ((m = re.exec(H2))) { k++; try { new vm.Script(m[1]); } catch (e) { post.push('cotizacion.html quedaría con error de sintaxis en <script> #' + k + ': ' + e.message); } }
if (post.length) { console.error('ABORTO (no se escribió nada):\n - ' + post.join('\n - ')); process.exit(1); }

const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
fs.copyFileSync(fS, fS + '.backup-sccosto-' + sello);
fs.copyFileSync(fH, fH + '.backup-sccosto-' + sello);
fs.writeFileSync(fS, S2); fs.writeFileSync(fH, H2);
console.log('APLICADO. Respaldos: server.js.backup-sccosto-' + sello + ' y public/cotizacion.html.backup-sccosto-' + sello +
  '\nAhora: pm2 restart orange   (unos segundos de corte) y Ctrl+F5 en el navegador.');
