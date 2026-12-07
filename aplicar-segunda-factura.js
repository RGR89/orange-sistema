/* aplicar-segunda-factura.js  (marca: segunda-factura-v1)   — va DESPUÉS de aplicar-cobranza-desde-factura.js
   1) Una cotización admite varias facturas (anticipo + finiquito, etc.) mientras lo facturado sume menos del 100%.
      En Proyectos › Administrativo sale "Facturado 70% · falta 30%", una barra de avance y la opción "Finiquito (lo que falta)",
      que calcula el monto esperado. También queda "Otro porcentaje".
   2) Tope en el servidor: no se guarda una factura que haga pasar la suma del 100% de la cotización (margen de $1 por redondeo).
   3) Al llegar al 100% se cierra la subida: sale "Facturada al 100%" y ya no hay formulario. Un adicional autorizado es otra cotización
      del proyecto: aparece como pendiente y se factura aparte. Si el administrador quita una factura, se reabre la subida.
   4) Aviso de cierre del proyecto: el requisito "factura registrada" exige tener facturado el 100% de cada cotización autorizada.
   5) La factura de finiquito queda con tipo "Factura de finiquito". Su pago se indica en "Estado de pago" y entra a la misma cuenta
      de Cobranza, que se liquida al llegar a saldo cero.
   Toca server.js y public/proyectos.html (respaldos *.backup-sf-<sello>). Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-segunda-factura.js --simular
                                 node aplicar-segunda-factura.js ; pm2 restart orange   (luego Ctrl+F5) */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'segunda-factura-v1', PREV = 'cobranza-desde-factura-v1';
const SRV = path.join(__dirname, 'server.js'), HTM = path.join(__dirname, 'public', 'proyectos.html');
for (const f of [SRV, HTM]) if (!fs.existsSync(f)) { console.error('No encuentro ' + f); process.exit(1); }
let srv = fs.readFileSync(SRV, 'utf8'), htm = fs.readFileSync(HTM, 'utf8');
if (!srv.includes(PREV) || !htm.includes(PREV)) { console.error('ABORTO: primero hay que aplicar aplicar-cobranza-desde-factura.js (' + PREV + '). No escribí nada.'); process.exit(1); }
const marcados = [srv, htm].map(t => t.includes(MARCA));
if (marcados.every(Boolean)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.some(Boolean)) { console.error('ABORTO: los archivos no están en el mismo estado. No escribí nada.'); process.exit(1); }
const veces = (t, s) => t.split(s).length - 1;
function cambia(t, a, b, et) { const n = veces(t, a); if (n !== 1) { console.error('ABORTO: "' + et + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco. No escribí nada.'); process.exit(1); } return t.replace(a, () => b); }
const SRV_SNIPPET = "/* segunda-factura-v1: una cotización admite varias facturas hasta sumar el 100%; al llegar al 100% se cierra la subida */\nfunction _factInfo(idCot) {\n  const c = db.prepare('SELECT total FROM cotizaciones WHERE id=?').get(idCot) || {};\n  const total = Number(c.total) || 0;\n  const fact = db.prepare('SELECT COALESCE(SUM(total),0) s, COUNT(*) n FROM documentos WHERE id_cotizacion=? AND COALESCE(eliminado,0)=0').get(idCot);\n  const facturado = Math.round((fact.s || 0) * 100) / 100;\n  const restante = Math.max(0, Math.round((total - facturado) * 100) / 100);\n  return { total, facturado, restante, n: fact.n || 0, cerrada: fact.n > 0 && restante <= 1,\n           pctFact: total > 0 ? Math.round(facturado * 10000 / total) / 100 : 0, pctResta: total > 0 ? Math.round(restante * 10000 / total) / 100 : 0 };\n}\nconst _adminBaseSF = api.adminProyecto;\napi.adminProyecto = (token, idProyecto) => {\n  const r = _adminBaseSF(token, idProyecto);\n  r.cotizaciones = r.cotizaciones.map(c => {\n    const f = _factInfo(c.id);\n    return { ...c, facturado: f.facturado, restante: f.restante, pctFact: f.pctFact, pctResta: f.pctResta, cerrada: f.cerrada, nFacturas: f.n, pendiente: !f.cerrada };\n  });\n  return r;\n};\n";
const CLI_SNIPPET = '<script>\n' + "/* segunda-factura-v1 */\n(function(){\n  var _pinta = window.pintaAdmin;\n  var fm = function(n){ return admFmt(n); };\n  function barra(p, txt){\n    return '<div id=\"admBarra\" style=\"margin:14px 0 4px\"><div style=\"height:10px;background:var(--linea);border-radius:6px;overflow:hidden\"><div style=\"width:' + Math.min(100, p) + '%;height:100%;background:var(--naranja)\"></div></div><div class=\"meta\" style=\"margin-top:6px\">' + txt + '</div></div>';\n  }\n  window.admTipo = function(){\n    var s = $('admTipo'); if (!s) return;\n    var t = s.value; ADM_F.tipo = t; $('admPctWrap').style.display = t === 'otro' ? '' : 'none';\n    var c = admSel(), p, monto;\n    if (t === 'resto') { p = c.pctResta; monto = c.restante; }\n    else { p = t === 'total' ? 100 : t === 'otro' ? (parseFloat($('admPct').value) || 0) : 70; monto = (c.total || 0) * p / 100; }\n    ADM_F.pct = p;\n    $('admEspEt').textContent = t === 'resto' ? 'FALTA POR FACTURAR · ' + p + '%' : (t === 'anticipo' ? 'ANTICIPO ESPERADO' : 'ESPERADO') + ' · ' + p + '%';\n    $('admEsp').textContent = fm(monto);\n    if (ADM_F.xmlB64 && p > 0) admLee();\n  };\n  window.pintaAdmin = function(){\n    var r = _pinta.apply(this, arguments);\n    try { if (window.cierreRefresca) window.cierreRefresca(); } catch (e) { /* sin checklist */ }\n    try {\n      var c = admSel(); if (!c || !(c.facturado > 0)) return r;\n      var sec = $('secAdministrativo'), left = sec.querySelector('.tarjeta'); if (!left) return r;\n      var pill = left.querySelector('.pill');\n      var txt = 'Facturado ' + fm(c.facturado) + ' de ' + fm(c.total) + ' (' + c.pctFact + '%)';\n      var sel = $('admCot');\n      if (sel) for (var i = 0; i < sel.options.length; i++) {\n        var k = ADM.cotizaciones.filter(function(x){ return x.id === sel.options[i].value; })[0];\n        if (k) sel.options[i].textContent = k.id + (k.cerrada ? ' · facturada 100%' : k.facturado > 0 ? ' · facturado ' + k.pctFact + '%' : ' · pendiente');\n      }\n      var ref = left.children[1];\n      if (c.cerrada) {\n        if (pill) { pill.className = 'pill ok'; pill.textContent = 'Facturada al 100%'; }\n        if (ref) ref.insertAdjacentHTML('afterend', barra(100, txt));\n        var av = left.querySelector('.admAviso.ok');\n        if (av) av.innerHTML = '<b>Esta cotización ya está facturada al 100%.</b> Ya no se pueden subir más facturas. Si hay trabajo extra, agrégalo como adicional (cotización nueva) y se factura aparte.';\n        return r;\n      }\n      if (pill) { pill.className = 'pill ojo'; pill.textContent = 'Facturado ' + c.pctFact + '% · falta ' + c.pctResta + '%'; }\n      if (ref) ref.insertAdjacentHTML('afterend', barra(c.pctFact, txt + ' · Falta ' + fm(c.restante) + ' (' + c.pctResta + '%)'));\n      var tp = $('admTipo');\n      if (tp) {\n        tp.innerHTML = '<option value=\"resto\">Finiquito (lo que falta · ' + c.pctResta + '%)</option><option value=\"otro\">Otro porcentaje</option>';\n        tp.value = 'resto'; admTipo();\n      }\n    } catch (e) { /* si algo falla, queda la pantalla de siempre */ }\n    return r;\n  };\n})();\n" + '</script>\n';

/* ── servidor ── */
srv = cambia(srv, "  const pct = _pctDe(d);\n  const { cot, anticipo } = _anticipoDe(d.idCotizacion, pct);",
  "  let pct = _pctDe(d);\n  let { cot, anticipo } = _anticipoDe(d.idCotizacion, pct);\n" +
  "  const resto = d.tipo === 'resto';   /* " + MARCA + ": finiquito = lo que falta por facturar */\n" +
  "  if (resto) {\n    const fi = _factInfo(d.idCotizacion);\n    if (fi.restante <= 1) throw new Error('La cotización ' + cot.id + ' ya está facturada al 100%.');\n" +
  "    anticipo = fi.restante; pct = fi.pctResta;\n  }", 'cálculo del finiquito');
srv = cambia(srv, "  return { x, cot, anticipo, pct, avisos, dup };",
  "  if (!dup && (!x.moneda || !cot.moneda || x.moneda === cot.moneda)) {   /* " + MARCA + ": tope del 100% */\n" +
  "    const fi = _factInfo(cot.id);\n" +
  "    if (fi.total > 0 && fi.facturado + x.total > fi.total + 1) throw new Error('Esta factura (\$' + x.total.toFixed(2) + ') rebasa el 100% de ' + cot.id + ': ya se facturó \$' + fi.facturado.toFixed(2) + ' de \$' + fi.total.toFixed(2) + ' y faltan \$' + fi.restante.toFixed(2) + '.');\n  }\n" +
  "  return { x, cot, anticipo, pct, avisos, dup, resto };", 'resultado de _checaFactura');
srv = cambia(srv, "_tipoDoc(r.pct)", "(r.resto ? 'Factura de finiquito' : _tipoDoc(r.pct))", 'tipo de documento');
srv = cambia(srv, "  const sinFact = aut.filter(c => !docs.some(d => d.id_cotizacion === c.id));",
  "  const sinFact = aut.filter(c => !_factInfo(c.id).cerrada);   /* " + MARCA + ": se exige el 100% facturado */", 'requisito de factura');
srv = cambia(srv, "'Falta factura de ' + sinFact.map(c => c.id).join(', ')",
  "'Falta facturar ' + sinFact.map(c => { const f = _factInfo(c.id); return c.id + (f.n ? ' (resta ' + f.pctResta + '%)' : ''); }).join(', ')", 'texto de factura');
srv = cambia(srv, '/* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════', SRV_SNIPPET + '\n/* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════', 'ancla de inserción');

/* ── pantalla ── */
htm = cambia(htm, '  var _me = window.mostrarExpediente;', '  window.cierreRefresca = refrescaChk;   /* ' + MARCA + ': la pantalla de Administrativo refresca los requisitos */\n  var _me = window.mostrarExpediente;', 'checklist de cierre');
{ const k0 = htm.lastIndexOf('</body>'); htm = htm.slice(0, k0) + CLI_SNIPPET + htm.slice(k0); }
{ const k = htm.lastIndexOf('</body>'); htm = htm.slice(0, k) + '<!-- ' + MARCA + ' -->\n' + htm.slice(k); }

/* ── verificación de sintaxis ── */
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { console.error('ABORTO: server.js quedaría con error de sintaxis: ' + e.message); process.exit(1); }
for (const m of htm.matchAll(/<script>([\s\S]*?)<\/script>/g)) { try { new vm.Script(m[1]); } catch (e) { console.error('ABORTO: error de sintaxis en un script de proyectos.html: ' + e.message); process.exit(1); } }

if (SIM) { console.log('SIMULACIÓN correcta: se modificarían server.js y public/proyectos.html. No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
for (const [f, t] of [[SRV, srv], [HTM, htm]]) { fs.copyFileSync(f, f + '.backup-sf-' + sello); fs.writeFileSync(f, t, 'utf8'); }
console.log('Listo (' + MARCA + '). Respaldos *.backup-sf-' + sello + '. Ahora: pm2 restart orange  y Ctrl+F5.');
