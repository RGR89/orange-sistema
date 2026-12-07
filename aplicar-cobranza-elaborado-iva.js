/* aplicar-cobranza-elaborado-iva.js — Estado de cuenta (vista previa, Excel y PDF):
 *   1) Debajo de "Actualizado" agrega "Elaborado por: <usuario que lo genera>".
 *   2) En SERVICIOS REALIZADOS los montos van CON IVA (usa el IVA % de la cuenta) y el subtotal es "SUBTOTAL CON IVA".
 * Toca: server.js, generar-estado-cuenta.py, public/cobranza.html (respaldos *.backup-elabiva-<sello>).
 *   node aplicar-cobranza-elaborado-iva.js [--simular] [carpeta-del-servidor]   y luego: pm2 restart orange   +  Ctrl+F5
 * Revisa TODO antes de escribir; si algo no coincide aborta sin cambiar nada. Idempotente.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const args = process.argv.slice(2);
const SIM = args.includes('--simular');
const base = path.resolve(args.filter(a => !a.startsWith('--'))[0] || '.');
const MARCA = 'elaborado-iva-v1';
const errores = [];
const cambios = [];   // [archivo, nuevoTexto]

function leer(rel) {
  const f = path.join(base, rel);
  if (!fs.existsSync(f)) { errores.push('FALTA ' + f); return null; }
  return { f, s: fs.readFileSync(f, 'utf8') };
}
function reemplaza(a, viejo, nuevo, etiqueta) {
  const n = a.s.split(viejo).length - 1;
  if (n !== 1) { errores.push(a.f + ': "' + etiqueta + '" aparece ' + n + ' veces (debe ser 1)'); return; }
  a.s = a.s.replace(viejo, () => nuevo);
}

/* ───────── server.js ───────── */
const sv = leer('server.js');
if (sv && !sv.s.includes(MARCA)) {
  reemplaza(sv, "api.cobranzaEstadoCuenta = (token, idCuenta, formato, anexar) => {\n  exigirCobranza(token);",
    "api.cobranzaEstadoCuenta = (token, idCuenta, formato, anexar) => {\n  /* " + MARCA + " */\n  const _uEC = exigirCobranza(token);", 'cabecera de cobranzaEstadoCuenta');
  reemplaza(sv, "presupuesto: cal.presupuesto, adicionales: cal.adicionalesIva, moneda: cal.moneda,",
    "presupuesto: cal.presupuesto, adicionales: cal.adicionalesIva, moneda: cal.moneda,\n    elaboradoPor: (_uEC && _uEC.nombre) || '', ivaPct: cal.ivaPct == null ? 16 : Number(cal.ivaPct),", 'datos del estado de cuenta');
  if (!errores.length) { try { new vm.Script(Module.wrap(sv.s)); } catch (e) { errores.push('server.js quedaría con error de sintaxis: ' + e.message); } }
  cambios.push(sv);
}

/* ───────── generar-estado-cuenta.py ───────── */
const py = leer('generar-estado-cuenta.py');
if (py && !py.s.includes(MARCA)) {
  reemplaza(py, "    servicios = d.get('servicios', [])\n",
    "    servicios = d.get('servicios', [])\n    # " + MARCA + ": los montos de servicios van CON IVA\n    FIVA = 1 + (16 if d.get('ivaPct') is None else float(d['ivaPct'])) / 100\n", 'servicios = d.get');
  reemplaza(py, "'DESCRIPCIÓN', 'MONTO S/IVA']", "'DESCRIPCIÓN', 'MONTO C/IVA']", 'encabezado MONTO S/IVA');
  reemplaza(py, "ws[f'G{r}'] = sv['monto']; ws[f'G{r}'].number_format = fmt_money",
    "ws[f'G{r}'] = round(sv['monto'] * FIVA, 2); ws[f'G{r}'].number_format = fmt_money", 'monto del servicio');
  reemplaza(py, "        ws.merge_cells('D17:F17')\n",
    "        ws.merge_cells('D17:F17')\n        ws['G17'].alignment = Alignment(horizontal='right', vertical='center', shrink_to_fit=True)\n", 'encabezado de servicios');
  reemplaza(py, "ws[f'A{rt}'] = 'SUBTOTAL SIN IVA'", "ws[f'A{rt}'] = 'SUBTOTAL CON IVA'", 'SUBTOTAL SIN IVA');
  reemplaza(py, "    ws['D14'] = d['moneda']\n",
    "    ws['D14'] = d['moneda']\n" +
    "    # Elaborado por: un renglón más del bloque de datos (fila 15), con el mismo formato que MONEDA\n" +
    "    for c in range(1, 17):\n" +
    "        ws.cell(row=15, column=c)._style = copy(ws.cell(row=14, column=c)._style)\n" +
    "    ws.row_dimensions[15].height = ws.row_dimensions[14].height\n" +
    "    ws.merge_cells('D15:G15')\n" +
    "    ws['C15'] = 'ELABORADO POR:'\n" +
    "    ws['D15'] = (d.get('elaboradoPor') or '').upper()\n", 'ws[D14]');
  cambios.push(py);
}

/* ───────── public/cobranza.html ───────── */
const ht = leer('public/cobranza.html');
if (ht && !ht.s.includes(MARCA)) {
  reemplaza(ht, `'<div class="fec">Actualizado: ' + esc(fechaLarga()) + '</div>' +`,
    `'<div class="fec">Actualizado: ' + esc(fechaLarga()) + '</div>' +\n    '<div class="fec">Elaborado por: ' + esc(String((YO && YO.nombre) || '').toUpperCase()) + '</div>' +`, 'línea Actualizado');
  reemplaza(ht, `var g = 'grid-template-columns:16px 58px 62px minmax(0,1fr) 70px', sum = 0;`,
    `var g = 'grid-template-columns:16px 58px 62px minmax(0,1fr) 70px', sum = 0, FIVA = 1 + (c.ivaPct == null ? 16 : Number(c.ivaPct)) / 100;   /* ${MARCA}: montos CON IVA */`, 'rejilla de servicios');
  reemplaza(ht, `<span class="n">MONTO S/IVA</span>`, `<span class="n">MONTO C/IVA</span>`, 'MONTO S/IVA');
  reemplaza(ht, `if (mp != null) sum += mp;`, `if (mp != null) { mp = Math.round(mp * FIVA * 100) / 100; sum += mp; }`, 'suma de servicios');
  reemplaza(ht, `<span style="grid-column:1/5">SUBTOTAL SIN IVA</span>`, `<span style="grid-column:1/5">SUBTOTAL CON IVA</span>`, 'SUBTOTAL SIN IVA');
  if (!errores.length) {
    const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi; let m, i = 0;
    while ((m = re.exec(ht.s))) { i++; try { new vm.Script(m[1]); } catch (e) { errores.push('cobranza.html: el script #' + i + ' quedaría con error: ' + e.message); } }
  }
  cambios.push(ht);
}

if (errores.length) { console.error('ABORTO (no se escribió nada):\n - ' + errores.join('\n - ')); process.exit(1); }
if (!cambios.length) { console.log('Ya estaba aplicado. Nada que hacer.'); process.exit(0); }
if (SIM) { console.log('SIMULACIÓN OK: se modificarían ' + cambios.map(a => path.basename(a.f)).join(', ') + '. No se escribió nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
cambios.forEach(a => { fs.copyFileSync(a.f, a.f + '.backup-elabiva-' + sello); fs.writeFileSync(a.f, a.s); });
console.log('APLICADO en ' + cambios.map(a => path.basename(a.f)).join(', ') + '. Respaldos: *.backup-elabiva-' + sello +
  '\nAhora: pm2 restart orange   y en el navegador Ctrl+F5.');
