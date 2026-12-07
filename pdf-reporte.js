/**********************************************************************
 * ORANGE DOMOTICS — Generador de PDF de reportes de trabajo
 * Reproduce el formato oficial (barra naranja, wordmark, viñetas,
 * tabla de materiales). Ligero: usa pdfkit, sin navegador headless.
 *   generarPdfReporte(db, folio, rutaSalida)
 *   Requiere:  npm install pdfkit
 **********************************************************************/
const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");

const NARANJA = "#F58220";
const NEGRO   = "#222222";
const GRIS    = "#8a8f94";
const LINEA   = "#e2e2e2";

function nombrePersonal(db,id){ if(!id) return ""; const r=db.prepare("SELECT nombre FROM personal WHERE id=?").get(id); return r?r.nombre:id; }
function nombreCliente(db,id){ if(!id) return ""; const r=db.prepare("SELECT nombre FROM clientes WHERE id=?").get(id); return r?r.nombre:id; }

/* reporte-logo-v1: logotipo oficial de Orange en vector */
const _LOGO_ORANGE = {"x0":130.32,"y0":133.33,"w":1739.37,"h":433.34,"paths":[["#f98419","M270.73,159.27c80,0,140.41,61.5,140.41,137.69s-60.41,137.15-140.41,137.15-140.41-60.95-140.41-137.15,60.41-137.69,140.41-137.69ZM270.73,368.8c41.36,0,69.66-32.11,69.66-71.84s-28.3-72.38-69.66-72.38-69.66,32.65-69.66,72.38,28.3,71.84,69.66,71.84Z"],["#7ac6dd","M393.9,158.85c-12.82,6.13-22.43,17.4-26.56,30.81-4.7-6.04-7.94-13.35-9.1-21.48-1.85-12.94,1.93-25.38,9.48-34.85,11.74,4.43,21.36,13.6,26.18,25.52Z"],["#7ac6dd","M447.68,172.07c-4.14,17.75-18.78,32-37.91,34.74-7.86,1.13-15.54.17-22.48-2.44-5.96-2.25-11.37-5.72-15.89-10.15,3.08-13.19,11.95-24.45,24.15-30.49,4.22-2.09,8.84-3.55,13.75-4.26,14.61-2.09,28.59,3,38.38,12.59Z"],["#f98419","M620.67,227.3c-4.9-1.63-15.24-2.72-25.58-2.72-31.02,0-55.51,22.31-64.22,38.1v165.99h-70.75V164.72h68.03v26.67c15.78-19.59,44.63-32.11,76.74-32.11,10.34,0,16.33,1.09,23.95,2.18l-8.16,65.85Z"],["#f98419","M917.28,428.67h-68.03v-21.22c-21.77,18.5-46.8,26.67-73.47,26.67-39.19,0-76.19-17.42-99.6-44.63-20.68-23.95-33.74-56.6-33.74-92.52,0-77.82,57.69-137.69,129.53-137.69,29.93,0,56.6,9.8,77.28,26.67v-21.23h68.03v263.95ZM846.53,257.24c-14.69-19.59-38.1-32.65-65.31-32.65-41.36,0-68.03,34.29-68.03,72.38,0,41.36,29.93,71.84,69.66,71.84,26.67,0,50.07-13.06,63.67-32.65v-78.91Z"],["#f98419","M988.03,428.67V164.72h68.03v21.23c20.14-16.33,45.17-26.67,74.56-26.67,36.46,0,69.66,16.33,91.43,42.45,17.42,20.68,27.21,47.35,27.21,92.52v134.42h-70.75v-139.87c0-26.12-5.99-39.73-15.78-49.53-9.25-9.25-23.4-14.69-39.73-14.69-29.93,0-54.42,19.05-64.22,32.65v171.43h-70.75Z"],["#f98419","M1567.64,413.98c0,47.35-8.16,75.65-23.95,97.96-23.95,33.2-66.4,52.79-117.01,52.79s-100.68-23.95-126.81-54.42l44.63-46.26c14.15,15.24,38.64,38.1,82.18,38.1,22.86,0,41.91-7.07,53.88-21.22,10.88-11.97,16.33-28.3,16.33-62.04v-8.71c-21.22,16.33-44.08,23.95-70.75,23.95-39.19,0-76.74-17.42-100.14-44.63-20.68-23.95-33.2-56.6-33.2-92.52,0-77.82,57.69-137.69,129.53-137.69,29.93,0,56.6,9.8,77.28,26.67v-21.23h68.03v249.26ZM1496.89,257.24c-14.69-19.59-38.1-32.65-65.31-32.65-41.36,0-68.03,34.29-68.03,72.38,0,41.36,29.93,71.84,69.66,71.84,26.67,0,50.07-13.06,63.67-32.65v-78.91Z"],["#f98419","M1863.15,386.76c-25.58,30.48-67.48,47.35-108.3,47.35-78.91,0-138.23-54.42-138.23-137.15,0-73.47,50.07-137.69,128.44-137.69,72.93,0,124.63,61.5,124.63,134.97,0,7.07-.54,14.15-1.63,20.14h-182.86c3.81,37.01,33.74,62.59,71.29,62.59,29.93,0,53.88-16.87,66.4-30.48l40.27,40.27ZM1797.3,262.68c-2.18-23.4-23.4-46.26-52.25-46.26s-53.34,22.31-56.6,46.26h108.85Z"],["#f98419","M170.26,472.31c14.75,0,24.45,3.19,32.03,8.77,11.43,8.51,18.47,22.32,18.47,37.74s-7.04,29.24-18.47,37.74c-7.57,5.58-17.28,8.77-32.03,8.77h-29.24v-93.02h29.24ZM196.05,498.63c-5.18-6.51-12.76-10.36-23.79-10.36h-13.29v61.13h13.29c11.03,0,18.61-3.85,23.79-10.37,4.25-5.31,6.78-12.49,6.78-20.2s-2.52-14.89-6.78-20.2Z"],["#f98419","M341.7,470.98c28.71,0,48.51,21.4,48.51,47.84s-19.8,47.84-48.51,47.84-48.5-21.4-48.5-47.84,19.8-47.84,48.5-47.84ZM341.7,550.72c17.54,0,30.57-14.35,30.57-31.89s-13.02-31.9-30.57-31.9-30.56,14.35-30.56,31.9,13.02,31.89,30.56,31.89Z"],["#f98419","M511.14,528l33.89-55.68h12.62v93.02h-17.94v-51.83l-22.33,36.55h-12.49l-22.33-36.55v51.83h-17.94v-93.02h12.62l33.89,55.68Z"],["#f98419","M680.58,470.98c28.71,0,48.51,21.4,48.51,47.84s-19.8,47.84-48.51,47.84-48.5-21.4-48.5-47.84,19.8-47.84,48.5-47.84ZM680.58,550.72c17.54,0,30.57-14.35,30.57-31.89s-13.02-31.9-30.57-31.9-30.56,14.35-30.56,31.9,13.02,31.89,30.56,31.89Z"],["#f98419","M861.32,472.31v15.95h-24.59v77.08h-17.94v-77.08h-24.59v-15.95h67.11Z"],["#f98419","M935.07,472.31h17.94v93.02h-17.94v-93.02Z"],["#f98419","M1045.38,518.83c0,18.07,13.82,31.89,31.76,31.89,12.09,0,20.86-5.85,26.31-12.89l12.36,11.03c-8.24,10.5-22.06,17.81-39.07,17.81-28.97,0-49.3-21.13-49.3-47.84s20.07-47.84,49.04-47.84c13.82,0,25.65,5.18,34.02,13.29l-11.56,12.23c-5.58-5.58-13.42-9.57-22.59-9.57-17.67,0-30.96,14.22-30.96,31.9Z"],["#f98419","M1193.29,540.49c5.32,5.85,13.42,10.23,21.93,10.23,7.97,0,13.55-4.92,13.55-11.7,0-11.96-17.28-13.42-29.77-20.73-7.31-4.25-13.16-10.63-13.16-21.13,0-16.61,15.28-26.18,30.7-26.18,9.43,0,18.21,2.26,26.98,8.77l-9.3,13.29c-3.72-3.45-9.97-6.11-16.08-6.11-6.78,0-14.35,2.92-14.35,10.1,0,15.02,42.92,10.36,42.92,41.73,0,16.48-14.75,27.91-31.49,27.91-12.49,0-24.05-5.18-33.62-13.95l11.69-12.23Z"]]};
function dibujaLogoOrange(doc, x, y, alto){
  const L = _LOGO_ORANGE, k = alto / L.h;
  doc.save(); doc.translate(x, y); doc.scale(k); doc.translate(-L.x0, -L.y0);
  for (const p of L.paths) doc.path(p[1]).fill(p[0], "even-odd");
  doc.restore();
}

function generarPdfReporte(db, folio, rutaSalida){
  const rep = db.prepare("SELECT * FROM reportes WHERE folio=?").get(folio);
  if(!rep) throw new Error("No existe el reporte " + folio);
  const mats = db.prepare("SELECT descripcion,cantidad,unidad FROM reporte_materiales WHERE folio=? ORDER BY id").all(folio);

  const doc = new PDFDocument({ size:"LETTER", margin:54, bufferPages:true });
  const stream = fs.createWriteStream(rutaSalida);
  doc.pipe(stream);

  const X = 54;                       // margen izquierdo del contenido
  const R = doc.page.width - 54;      // borde derecho
  const W = R - X;                    // ancho útil

  /* Barra naranja lateral (todo el alto) */
  doc.rect(30, 42, 6, doc.page.height - 84).fill(NARANJA);

  /* Encabezado */
  /* reporte-logo-v1 */ dibujaLogoOrange(doc, X, 48, 40);
  doc.fillColor(GRIS).font("Helvetica").fontSize(8).text("REPORTE DE TRABAJO", R-200, 56, { width:200, align:"right", characterSpacing:1 });
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(16).text(folio, R-200, 66, { width:200, align:"right" });

  /* Datos (etiqueta: valor, en línea, dos columnas) */
  let y = 104;
  const colL = X, colR = X + W/2;
  function dato(x, etiqueta, valor, ancho){
    const gap = doc.widthOfString(etiqueta+": ", {font:"Helvetica-Bold", size:8}) ;
    doc.font("Helvetica-Bold").fontSize(8).fillColor(GRIS).text(etiqueta.toUpperCase()+":", x, y+1, { continued:false });
    const off = doc.widthOfString(etiqueta.toUpperCase()+":  ");
    doc.font("Helvetica-Bold").fontSize(10).fillColor(NEGRO).text(valor||"-", x+off, y, { width: (ancho||W/2-off)-off });
  }
  function filaDatos(e1,v1,e2,v2){
    doc.font("Helvetica-Bold").fontSize(10);
    const off1 = doc.widthOfString(e1.toUpperCase()+":  ");
    const off2 = e2? doc.widthOfString(e2.toUpperCase()+":  "):0;
    const h1 = doc.heightOfString(v1||"-", { width: W/2 - off1 - 10 });
    const h2 = e2? doc.heightOfString(v2||"-", { width: W/2 - off2 }):0;
    dato(colL, e1, v1);
    if(e2) dato(colR, e2, v2);
    y += Math.max(h1,h2,12) + 12;
  }
  filaDatos("Cliente", nombreCliente(db,rep.id_cliente), "Fecha", rep.fecha);
  filaDatos("Dirección", rep.direccion, "Técnico", nombrePersonal(db,rep.id_tecnico));
  filaDatos("Tipo de trabajo", rep.tipo_trabajo, rep.fecha_instalacion ? "Fecha instalación" : null, rep.fecha_instalacion);

  /* Encabezado de sección con línea */
  function seccion(titulo){
    y += 6;
    doc.font("Helvetica-Bold").fontSize(9).fillColor(NARANJA).text(titulo.toUpperCase(), X, y, { characterSpacing:0.5 });
    y += 14;
    doc.moveTo(X, y).lineTo(R, y).lineWidth(0.8).strokeColor(NARANJA).stroke();
    y += 10;
  }

  /* Descripción como viñetas (cada línea = un punto) */
  seccion("Descripción del trabajo");
  const lineas = String(rep.descripcion||"").split(/\r?\n/).map(s=>s.replace(/^\s*[-•]\s*/,"").trim()).filter(Boolean);
  const yIni = y;
  doc.font("Helvetica").fontSize(9.5).fillColor(NEGRO);
  const bx = X + 14;                 // sangría para el texto de la viñeta
  for(const ln of lineas){
    const h = doc.heightOfString(ln, { width: W-20 });
    if(y + h > doc.page.height - 80){ doc.addPage(); y = 60; }
    doc.circle(X+6, y+5, 1.6).fill(NARANJA);
    doc.fillColor(NEGRO).font("Helvetica").fontSize(9.5).text(ln, bx, y, { width: W-20 });
    y += h + 6;
  }
  /* barrita naranja a la izquierda del bloque de viñetas */
  doc.rect(X-2, yIni-2, 2.5, (y-yIni)).fill(NARANJA);
  y += 8;

  /* Materiales */
  if(mats.length){
    if(y > doc.page.height - 130){ doc.addPage(); y = 60; }
    seccion("Materiales utilizados");
    const cCant = R - 150, cUni = R - 70;
    doc.font("Helvetica-Bold").fontSize(8).fillColor(GRIS);
    doc.text("DESCRIPCIÓN", X, y); doc.text("CANTIDAD", cCant, y, {width:70,align:"right"}); doc.text("UNIDAD", cUni, y, {width:60,align:"right"});
    y += 13;
    doc.moveTo(X,y).lineTo(R,y).lineWidth(0.7).strokeColor(LINEA).stroke();
    y += 8;
    for(const m of mats){
      doc.font("Helvetica").fontSize(9).fillColor(NEGRO);
      /* reporte-filas-pie-v1: la fila mide lo que mida su celda más alta (descripción o unidad) + aire arriba y abajo */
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
      y += 4;
    }
  }

  /* Fotografías del reporte */
  try {
    const fLink = String(rep.link_fotos || '').trim();
    let fotoPaths = [];
    if (fLink) {
      try { const arr = JSON.parse(fLink); if (Array.isArray(arr)) fotoPaths = arr; } catch(e) {}
    }
    /* Las rutas vienen como /fotos/REP-####/archivo.jpg
       El archivo físico está en DIR_FOTOS que es __dirname/fotos */
    const DIR_FOTOS = path.join(path.dirname(rutaSalida), '..', 'fotos');
    const rutasValidas = fotoPaths.map(p => {
      /* Convertir /fotos/REP-0001/1.jpg → /root/.../fotos/REP-0001/1.jpg */
      const rel = String(p).replace(/^\/fotos\//, '');
      return path.join(DIR_FOTOS, rel);
    }).filter(r => { try { return fs.existsSync(r); } catch(e) { return false; } });

    if (rutasValidas.length) {
      if (y > doc.page.height - 150) { doc.addPage(); y = 60; }
      seccion('Fotografías');
      const cols = 2;
      const gap = 10;
      const imgW = (W - gap) / cols;
      const imgH = imgW * 0.65;
      let col = 0;
      for (const ruta of rutasValidas) {
        if (y + imgH > doc.page.height - 80) { doc.addPage(); y = 60; col = 0; }
        const xImg = X + col * (imgW + gap);
        try {
          doc.image(ruta, xImg, y, { width: imgW, height: imgH, fit: [imgW, imgH], align: 'center', valign: 'center' });
        } catch(e) { /* foto corrupta, omitir */ }
        col++;
        if (col >= cols) { col = 0; y += imgH + gap; }
      }
      if (col > 0) y += imgH + gap;
    }
  } catch(e) { /* fotos no críticas */ }

  /* Pie — reporte-filas-pie-v1: en cada hoja, con "Hoja X de N" */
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

  doc.end();
  return rutaSalida;
}
module.exports = { generarPdfReporte };
