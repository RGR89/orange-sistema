/* aplicar-reporte-filas-pie.js  (marca: reporte-filas-pie-v1)
   PDF del reporte de trabajo:
   1) Materiales: la fila toma la altura de la línea más alta (descripción o unidad), así "METRO LINEAL" en dos
      renglones ya no se pega a la línea divisoria; además más aire arriba y abajo en todas las filas.
   2) Pie de página en TODAS las hojas con "Hoja X de N".
   Solo toca pdf-reporte.js (respaldo *.backup-filaspie-<sello>).
   Uso (en /root/orange-local):  node aplicar-reporte-filas-pie.js --simular
                                 node aplicar-reporte-filas-pie.js  &&  pm2 restart orange */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'reporte-filas-pie-v1';
const F = path.join(__dirname, 'pdf-reporte.js');
if (!fs.existsSync(F)) { console.error('No encuentro ' + F); process.exit(1); }
let s = fs.readFileSync(F, 'utf8');
if (s.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }

function reemplaza(txt, desde, hasta, nombre) {
  const n = txt.split(desde).length - 1;
  if (n !== 1) { console.error('ABORTO: ' + nombre + ' — encontré ' + n + ' coincidencias (esperaba 1). No escribí nada. Mándame tu pdf-reporte.js.'); process.exit(1); }
  return txt.replace(desde, () => hasta);
}

/* 1) páginas en memoria para poder numerarlas al final */
s = reemplazaX(s, 'new PDFDocument({ size:"LETTER", margin:54 })', 'new PDFDocument({ size:"LETTER", margin:54, bufferPages:true })', 'creación del documento');
function reemplazaX(a, b, c, d) { return reemplaza(a, b, c, d); }

/* 2) filas de materiales */
const FILA_VIEJA =
`      const h = doc.heightOfString(m.descripcion||"-", { width: W-165 });
      if(y + h > doc.page.height - 70){ doc.addPage(); y = 60; }
      doc.text(m.descripcion||"-", X, y, { width: W-165 });
      doc.text(String(m.cantidad==null?"":m.cantidad), cCant, y, {width:70,align:"right"});
      doc.text(m.unidad||"", cUni, y, {width:60,align:"right"});
      y += Math.max(h,12) + 9;
      doc.moveTo(X,y-4).lineTo(R,y-4).lineWidth(0.4).strokeColor(LINEA).stroke();`;
const FILA_NUEVA =
`      /* ${MARCA}: la fila mide lo que mida su celda más alta (descripción o unidad) + aire arriba y abajo */
      const hD = doc.heightOfString(m.descripcion||"-", { width: W-165 });
      const hU = doc.heightOfString(m.unidad||"", { width: 60 });
      const h = Math.max(hD, hU, 12);
      if(y + h + 16 > doc.page.height - 70){ doc.addPage(); y = 60; }
      y += 4;
      doc.text(m.descripcion||"-", X, y, { width: W-165 });
      doc.text(String(m.cantidad==null?"":m.cantidad), cCant, y, {width:70,align:"right"});
      doc.text(m.unidad||"", cUni, y, {width:60,align:"right"});
      y += h + 8;
      doc.moveTo(X,y).lineTo(R,y).lineWidth(0.4).strokeColor(LINEA).stroke();
      y += 4;`;
s = reemplaza(s, FILA_VIEJA, FILA_NUEVA, 'fila de materiales');

/* 3) pie con número de hoja en todas las hojas */
const i0 = s.indexOf('  /* Pie */');
const i1 = s.indexOf('  doc.end();');
if (i0 < 0 || i1 < i0 || s.indexOf('  /* Pie */', i0 + 1) >= 0 || s.split('  doc.end();').length !== 2) { console.error('ABORTO: no ubico el bloque del pie. No escribí nada. Mándame tu pdf-reporte.js.'); process.exit(1); }
const PIE =
`  /* Pie — ${MARCA}: en cada hoja, con "Hoja X de N" */
  { const rango = doc.bufferedPageRange(), total = rango.count;
    for (let i = 0; i < total; i++) {
      doc.switchToPage(rango.start + i);
      const _mb = doc.page.margins.bottom; doc.page.margins.bottom = 0;
      doc.font("Helvetica").fontSize(8).fillColor(GRIS)
         .text("Orange Domotics  •  Documento generado automáticamente  •  " + folio, X, doc.page.height - 40, { width:W, align:"center", lineBreak:false });
      doc.font("Helvetica-Bold").fontSize(8).fillColor(GRIS)
         .text("Hoja " + (i + 1) + " de " + total, X, doc.page.height - 40, { width:W, align:"right", lineBreak:false });
      doc.page.margins.bottom = _mb;
    }
  }

`;
s = s.slice(0, i0) + PIE + s.slice(i1);

try { new vm.Script(Module.wrap(s), { filename: 'pdf-reporte.js' }); } catch (e) { console.error('ABORTO: pdf-reporte.js no compila: ' + e.message); process.exit(1); }
if (SIM) { console.log('SIMULACIÓN OK: 3 cambios (bufferPages, filas de materiales, pie con número de hoja). No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
fs.copyFileSync(F, F + '.backup-filaspie-' + sello);
fs.writeFileSync(F, s);
console.log('LISTO. Respaldo: pdf-reporte.js.backup-filaspie-' + sello + '\nAhora: pm2 restart orange');
