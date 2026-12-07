/* aplicar-orden-entrada-columnas.js  (marca: orden-entrada-columnas-v1)
   QUÉ HACE (pedido de Rodolfo, 30/11/2026; maqueta OE-0291 aprobada, horizontal):
   El PDF de la ORDEN DE ENTRADA ahora va horizontal y su tabla trae:
       MARCA · MODELO · DESCRIPCIÓN · CANT. · UNIDAD · COSTO UNIT. · IMPORTE   + TOTAL de la orden
   · Marca y modelo: de la cotización donde se cotizó ese material (primero la del mismo proyecto); si no hay, "—".
   · Costo unit.: el costo con que se registró la entrada; Importe = cantidad × costo.
   Lo que NO cambia: órdenes de salida, devoluciones, datos, permisos, el resto del sistema.
   Toca: pdf-orden.js (respaldo pdf-orden.js.backup-orden-entrada-columnas-<sello>).
   Uso (en /root/orange-local):  node aplicar-orden-entrada-columnas.js --simular
                                 node aplicar-orden-entrada-columnas.js && pm2 restart orange
         Opcional, rehacer con el formato nuevo los PDF de entradas que ya existen:
                                 node aplicar-orden-entrada-columnas.js --regenerar
   Reversa: copiar el respaldo sobre pdf-orden.js y pm2 restart orange. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular'), REGEN = process.argv.includes('--regenerar');
const MARCA = 'orden-entrada-columnas-v1', TAG = 'orden-entrada-columnas';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const PDF = path.join(DIR, 'pdf-orden.js');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(PDF)) fallo('No encuentro ' + PDF + '.');
let s = fs.readFileSync(PDF, 'utf8');

function regenerar() {
  let Database; try { Database = require(path.join(DIR, 'node_modules', 'better-sqlite3')); } catch (e) { fallo('No encuentro better-sqlite3 en ' + DIR + '/node_modules.'); }
  const dbf = ['datos.db', 'orange.db', 'data.db'].map(f => path.join(DIR, f)).find(f => fs.existsSync(f));
  if (!dbf) fallo('No encuentro la base de datos (datos.db) en ' + DIR + '.');
  const db = new Database(dbf, { readonly: true });
  delete require.cache[require.resolve(PDF)];
  const { generarPdfOrden } = require(PDF);
  const dirPdf = path.join(DIR, 'pdfs'); if (!fs.existsSync(dirPdf)) fs.mkdirSync(dirPdf, { recursive: true });
  const ords = db.prepare("SELECT DISTINCT id_orden FROM entradas WHERE COALESCE(id_orden,'')<>'' AND COALESCE(tipo_entrada,'') NOT LIKE 'Devoluci%'").all();
  let n = 0, f = 0;
  ords.forEach(o => { try { generarPdfOrden(db, 'entradas', o.id_orden, path.join(dirPdf, o.id_orden + '.pdf')); n++; } catch (e) { f++; } });
  console.log('Regenerando ' + n + ' PDF de entradas' + (f ? ' (' + f + ' con error, se dejaron como estaban)' : '') + '. Termina en unos segundos.');
}
if (REGEN) {
  if (!s.includes(MARCA)) fallo('Primero aplica el parche (sin --regenerar).');
  regenerar(); return;
}
if (s.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
function uno(buscar, poner, nombre) {
  const n = s.split(buscar).length - 1;
  if (n !== 1) fallo('pdf-orden.js: "' + nombre + '" aparece ' + n + ' veces (esperaba 1).');
  s = s.replace(buscar, () => poner);
}
uno('const doc = new PDFDocument({ size:"LETTER", margin:54 });',
  'const doc = new PDFDocument({ size:"LETTER", margin:54, layout: (esE && !esDev) ? "landscape" : "portrait" });   /* orden-entrada-columnas-v1: la entrada va horizontal para que quepan las 7 columnas */', 'new PDFDocument');
const INI = '  const cCant = R - 150, cUni = R - 70;';
const FIN = '     .text(String(Math.round(totalPiezas*100)/100), cCant, y+2, {width:70,align:"right"});\n';
const a = s.split(INI).length - 1, b = s.split(FIN).length - 1;
if (a !== 1 || b !== 1) fallo('pdf-orden.js: la tabla de materiales no es la esperada (' + a + '/' + b + ').');
const i0 = s.indexOf(INI), i1 = s.indexOf(FIN) + FIN.length;
if (i1 <= i0) fallo('pdf-orden.js: la tabla de materiales no es la esperada (orden).');
const BLOQUE = "  if (esE && !esDev) {   /* orden-entrada-columnas-v1: Marca · Modelo · Descripción · Cantidad · Unidad · Costo unitario · Importe */\n    const marcaModelo = (m) => {\n      let r = null;\n      try {\n        if (m.id_material && m.id_proyecto) r = db.prepare(\"SELECT marca, modelo FROM cotizacion_partidas WHERE id_material=? AND id_cotizacion IN (SELECT id FROM cotizaciones WHERE id_proyecto=?) AND (COALESCE(marca,'')<>'' OR COALESCE(modelo,'')<>'') ORDER BY id DESC LIMIT 1\").get(m.id_material, m.id_proyecto);\n        if (!r && m.id_material) r = db.prepare(\"SELECT marca, modelo FROM cotizacion_partidas WHERE id_material=? AND (COALESCE(marca,'')<>'' OR COALESCE(modelo,'')<>'') ORDER BY id DESC LIMIT 1\").get(m.id_material);\n      } catch (e) { r = null; }\n      return { marca: (r && r.marca) || \"\", modelo: (r && r.modelo) || \"\" };\n    };\n    const dinero = (v) => \"$\" + Number(v || 0).toLocaleString(\"es-MX\", { minimumFractionDigits: 2, maximumFractionDigits: 2 });\n    /* columnas (de izquierda a derecha) */\n    const wMar = 72, wMod = 92, wCan = 44, wUni = 62, wCos = 70, wImp = 78, gap = 8;\n    const xMar = X, xMod = xMar + wMar + gap, xDes = xMod + wMod + gap;\n    const xImp = R - wImp, xCos = xImp - gap - wCos, xUni = xCos - gap - wUni, xCan = xUni - gap - wCan;\n    const wDes = xCan - gap - xDes;\n    const encabezado = () => {\n      doc.font(\"Helvetica-Bold\").fontSize(7.5).fillColor(GRIS);\n      doc.text(\"MARCA\", xMar, y, { width: wMar }); doc.text(\"MODELO\", xMod, y, { width: wMod }); doc.text(\"DESCRIPCIÓN\", xDes, y, { width: wDes });\n      doc.text(\"CANT.\", xCan, y, { width: wCan, align: \"right\" }); doc.text(\"UNIDAD\", xUni, y, { width: wUni, align: \"right\" });\n      doc.text(\"COSTO UNIT.\", xCos, y, { width: wCos, align: \"right\" }); doc.text(\"IMPORTE\", xImp, y, { width: wImp, align: \"right\" });\n      y += 12;\n      doc.moveTo(X, y).lineTo(R, y).lineWidth(0.7).strokeColor(LINEA).stroke();\n      y += 7;\n    };\n    encabezado();\n    let totalPiezas = 0, total = 0;\n    for (const m of filas) {\n      const mm = marcaModelo(m);\n      const cant = Number(m.cantidad || 0), cu = Number(m.costo || 0), imp = cant * cu;\n      doc.font(\"Helvetica\").fontSize(8.5).fillColor(NEGRO);\n      const h = Math.max(\n        doc.heightOfString(m.descripcion || \"-\", { width: wDes }),\n        doc.heightOfString(mm.marca || \"-\", { width: wMar }),\n        doc.heightOfString(mm.modelo || \"-\", { width: wMod }),\n        doc.heightOfString(m.unidad || \"\", { width: wUni }));\n      if (y + h > doc.page.height - 80) { doc.addPage(); y = 60; encabezado(); doc.font(\"Helvetica\").fontSize(8.5).fillColor(NEGRO); }\n      doc.font(\"Helvetica-Bold\").text(mm.marca || \"—\", xMar, y, { width: wMar });\n      doc.font(\"Helvetica\").text(mm.modelo || \"—\", xMod, y, { width: wMod });\n      doc.text(m.descripcion || \"-\", xDes, y, { width: wDes });\n      doc.text(String(m.cantidad == null ? \"\" : m.cantidad), xCan, y, { width: wCan, align: \"right\" });\n      doc.text(m.unidad || \"\", xUni, y, { width: wUni, align: \"right\" });\n      doc.text(cu ? dinero(cu) : \"—\", xCos, y, { width: wCos, align: \"right\" });\n      doc.text(cu ? dinero(imp) : \"—\", xImp, y, { width: wImp, align: \"right\" });\n      totalPiezas += cant; total += imp;\n      y += Math.max(h, 11) + 8;\n      doc.moveTo(X, y - 4).lineTo(R, y - 4).lineWidth(0.4).strokeColor(LINEA).stroke();\n    }\n    if (y > doc.page.height - 95) { doc.addPage(); y = 60; }\n    doc.font(\"Helvetica-Bold\").fontSize(9).fillColor(NEGRO)\n       .text(filas.length + \" renglón(es)\", X, y + 2)\n       .text(String(Math.round(totalPiezas * 100) / 100), xCan, y + 2, { width: wCan, align: \"right\" });\n    doc.text(\"TOTAL\", xCos - 20, y + 2, { width: wCos + 20, align: \"right\" });\n    doc.fillColor(NARANJA).text(dinero(total), xImp - 10, y + 2, { width: wImp + 10, align: \"right\" });\n  } else {\n";
s = s.slice(0, i0) + BLOQUE + s.slice(i0, i1) + '  }   /* /orden-entrada-columnas-v1 */\n' + s.slice(i1);
try { new vm.Script(require('module').wrap(s), { filename: 'pdf-orden.js' }); } catch (e) { fallo('pdf-orden.js quedaría con error de sintaxis (' + e.message + ').'); }
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificaría pdf-orden.js. No escribí nada.'); process.exit(0); }
fs.copyFileSync(PDF, PDF + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(PDF, s);
console.log('✓ pdf-orden.js (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo. Ahora: pm2 restart orange   (opcional: node aplicar-orden-entrada-columnas.js --regenerar)');
