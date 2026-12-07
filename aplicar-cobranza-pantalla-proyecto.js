/* aplicar-cobranza-pantalla-proyecto.js  (marca: cobranza-pantalla-proyecto-v1)  — solo public/cobranza.html
   Va junto con aplicar-cobranza-desde-factura.js (ya aplicado). Ajusta la pantalla de Cobranza a esas reglas:
   1) En una cuenta de PROYECTO ya no aparece el formulario "Registrar pago": en su lugar dice que el pago lo indica
      Administración en Proyectos › Administrativo (Estado de pago). Las cuentas de servicio por reportes quedan igual.
   2) "Pagos registrados" muestra quién dio de alta cada pago y cuándo (fecha y hora).
   3) El botón ✕ de anular pago no sale en cuentas de proyecto salvo para el administrador.
   4) Reportes de proyecto en una cuenta por reportes: si el proyecto tiene su propia cuenta, la tarjeta dice
      "Este proyecto se cobra en su propia cuenta (COB-xxx). Aquí no se suma su cotización" (ya no "Suma $..." ni "en undefined").
   Respaldo: cobranza.html.backup-cobpant-<sello>. Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-cobranza-pantalla-proyecto.js --simular
                                 node aplicar-cobranza-pantalla-proyecto.js     (luego Ctrl+F5; no requiere reiniciar) */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular'), MARCA = 'cobranza-pantalla-proyecto-v1';
const HTM = path.join(__dirname, 'public', 'cobranza.html');
if (!fs.existsSync(HTM)) { console.error('No encuentro ' + HTM); process.exit(1); }
let htm = fs.readFileSync(HTM, 'utf8');
if (htm.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
const veces = (t, s) => t.split(s).length - 1;
function cambia(t, a, b, et) { const n = veces(t, a); if (n !== 1) { console.error('ABORTO: "' + et + '" aparece ' + n + ' veces (esperaba 1). Tu cobranza.html es distinto al que conozco. No escribí nada.'); process.exit(1); } return t.replace(a, () => b); }

/* 1) sin formulario de pago en cuentas de proyecto */
htm = cambia(htm, "  } else {\n    formaHtml = '<div class=\"formaPago\">' +",
  "  } else if (c.tipo === 'proyecto') {   /* " + MARCA + " */\n" +
  "    h += '<div class=\"nota\" style=\"padding:14px 18px\">El pago de este proyecto lo indica <b>Administración</b> en Proyectos › Administrativo (botón “Estado de pago” de la factura). Aquí das seguimiento al saldo por cobrar.</div>';\n" +
  "  } else {\n    formaHtml = '<div class=\"formaPago\">' +", 'formulario de pago');
/* 2) quién dio de alta y cuándo */
htm = cambia(htm, "'<div class=\"d\"><b>' + esc(p.tipo) + '</b><span>' + fechaCorta(p.fecha) + (p.comentario ? ' · ' + esc(p.comentario) : '') +",
  "'<div class=\"d\"><b>' + esc(p.tipo) + '</b><span>' + fechaCorta(p.fecha) + (p.comentario ? ' · ' + esc(p.comentario) : '') +\n" +
  "        (p.registro ? ' · Dio de alta: ' + esc(p.registro) + (p.fechaAlta ? ' · ' + fechaCorta(p.fechaAlta) + ' ' + esc(String(p.fechaAlta).slice(11, 16)) : '') : '') +", 'pagos registrados');
/* 3) anular pago en cuentas de proyecto solo el administrador */
htm = cambia(htm, "'<button class=\"x\" title=\"Anular pago\" aria-label=\"Anular pago\" onclick=\"anulaPago(\\'' + esc(p.id) + '\\')\">✕</button></div>';",
  "(c.tipo !== 'proyecto' || PUEDE_ELIMINAR ? '<button class=\"x\" title=\"Anular pago\" aria-label=\"Anular pago\" onclick=\"anulaPago(\\'' + esc(p.id) + '\\')\">✕</button>' : '') + '</div>';", 'botón anular');
/* 4) tarjeta del reporte de proyecto */
htm = cambia(htm, "  if (enPick) h += '<div class=\"nota2\">' + (aut.length ? ",
  "  if (enPick && p.cuenta) h += '<div class=\"nota2 ojo\">Este proyecto se cobra en su propia cuenta (' + esc(p.cuenta) + '): su cotización no se suma aquí.</div>';\n  else if (enPick) h += '<div class=\"nota2\">' + (aut.length ? ", 'nota al vincular');
htm = cambia(htm, "  else if (r.cot) h += '<div class=\"nota2\">Ya incluida arriba",
  "  else if (r.cot && !r.cot.incluidaEn && p.cuenta) h += '<div class=\"nota2\">Este proyecto se cobra en su propia cuenta (' + esc(p.cuenta) + '). Aquí no se suma su cotización.</div>';\n  else if (r.cot) h += '<div class=\"nota2\">Ya incluida arriba", 'nota en la cuenta');
htm = cambia(htm, "  if (p.cuenta && (enPick || (r.cot && r.cot.suma)))", "  if (p.cuenta && !enPick && r.cot && r.cot.suma)", 'aviso doble');
const k = htm.lastIndexOf('</body>'); if (k < 0) { console.error('ABORTO: no encuentro </body>.'); process.exit(1); }
htm = htm.slice(0, k) + '<!-- ' + MARCA + ' -->\n' + htm.slice(k);
for (const m of htm.matchAll(/<script>([\s\S]*?)<\/script>/g)) { try { new vm.Script(m[1]); } catch (e) { console.error('ABORTO: error de sintaxis en un script de cobranza.html: ' + e.message); process.exit(1); } }
if (SIM) { console.log('SIMULACIÓN correcta: se modificaría public/cobranza.html. No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
fs.copyFileSync(HTM, HTM + '.backup-cobpant-' + sello); fs.writeFileSync(HTM, htm, 'utf8');
console.log('Listo (' + MARCA + '). Respaldo cobranza.html.backup-cobpant-' + sello + '. Ahora: Ctrl+F5 en el navegador.');
