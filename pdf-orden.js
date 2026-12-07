/**********************************************************************
 * ORANGE DOMOTICS — Generador de PDF de órdenes de almacén
 * Mismo formato que el reporte (barra naranja, marca, tabla de materiales).
 *   generarPdfOrden(db, tipo, idOrden, rutaSalida)
 *     tipo: 'entradas' | 'salidas'
 *   Requiere:  npm install pdfkit
 **********************************************************************/
const PDFDocument = require("pdfkit");
const fs = require("fs");

const NARANJA = "#F58220";
const NEGRO   = "#222222";
const GRIS    = "#8a8f94";
const LINEA   = "#e2e2e2";
const ROJO    = "#c0392b";

function nombre(db, tabla, id){ if(!id) return ""; try{ const r=db.prepare("SELECT nombre FROM "+tabla+" WHERE id=?").get(id); return r?r.nombre:id; }catch(e){ return id; } }
function nombrePersonal(db, id){
  if(!id) return "";
  const r = db.prepare("SELECT nombre FROM personal WHERE id=? OR usuario=?").get(id, id);
  return r ? r.nombre : id;
}

function generarPdfOrden(db, tipo, idOrden, rutaSalida){
  const esDev = (tipo === 'devolucion' || tipo === 'devolución');
  const esE = esDev || (tipo === 'entradas' || tipo === 'entrada');
  const tabla = esE ? 'entradas' : 'salidas';
  const filas = db.prepare("SELECT * FROM "+tabla+" WHERE id_orden=? ORDER BY id").all(idOrden);
  if(!filas.length) throw new Error("No existe la orden " + idOrden);
  const p = filas[0];
  const anulada = filas.every(f => Number(f.anulada||0) === 1);

  const contraNom = esDev ? nombre(db, 'clientes', p.id_cliente)
                    : (esE ? nombre(db, 'proveedores', p.id_proveedor)
                           : nombre(db, 'clientes', p.id_cliente));
  const contraEtq = esDev ? "Cliente" : (esE ? "Proveedor" : "Cliente");

  const doc = new PDFDocument({ size:"LETTER", margin:54, layout: (esE && !esDev) ? "landscape" : "portrait" });   /* orden-entrada-columnas-v1: la entrada va horizontal para que quepan las 7 columnas */
  const stream = fs.createWriteStream(rutaSalida);
  doc.pipe(stream);

  const X = 54;
  const R = doc.page.width - 54;
  const W = R - X;

  /* Barra naranja lateral */
  doc.rect(30, 42, 6, doc.page.height - 84).fill(NARANJA);

  /* Encabezado */
  doc.fillColor(NARANJA).font("Helvetica-Bold").fontSize(24).text("Orange Domotics", X, 54);
  doc.fillColor(GRIS).font("Helvetica").fontSize(8)
     .text(esDev ? "DEVOLUCIÓN A ALMACÉN" : (esE ? "ORDEN DE ENTRADA" : "ORDEN DE SALIDA"), R-220, 56, { width:220, align:"right", characterSpacing:1 });
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(16).text(idOrden, R-220, 66, { width:220, align:"right" });

  let y = 104;
  const colL = X, colR = X + W/2;
  function dato(x, etiqueta, valor){
    doc.font("Helvetica-Bold").fontSize(8).fillColor(GRIS).text(etiqueta.toUpperCase()+":", x, y+1);
    const off = doc.widthOfString(etiqueta.toUpperCase()+":  ");
    doc.font("Helvetica").fontSize(10).fillColor(NEGRO).text(valor||"-", x+off, y, { width: W/2 - off });
  }
  function filaDatos(e1,v1,e2,v2){
    doc.font("Helvetica").fontSize(10);
    const off1 = doc.widthOfString(e1.toUpperCase()+":  ");
    const h1 = doc.heightOfString(v1||"-", { width: W/2 - off1 - 10 });
    const off2 = e2 ? doc.widthOfString(e2.toUpperCase()+":  ") : 0;
    const h2 = e2 ? doc.heightOfString(v2||"-", { width: W/2 - off2 }) : 0;
    dato(colL, e1, v1);
    if(e2) dato(colR, e2, v2);
    y += Math.max(h1,h2,12) + 12;
  }
  filaDatos("Folio", idOrden, "Fecha", p.fecha);
  filaDatos(contraEtq, contraNom, "Registró", nombrePersonal(db, p.registro));

  if(anulada){
    doc.font("Helvetica-Bold").fontSize(11).fillColor(ROJO).text("● ORDEN ANULADA", X, y);
    y += 20;
  }

  /* Sección materiales */
  y += 6;
  doc.font("Helvetica-Bold").fontSize(9).fillColor(NARANJA).text("MATERIALES", X, y, { characterSpacing:0.5 });
  y += 14;
  doc.moveTo(X, y).lineTo(R, y).lineWidth(0.8).strokeColor(NARANJA).stroke();
  y += 10;

  if (esE && !esDev) {   /* orden-entrada-columnas-v1: Marca · Modelo · Descripción · Cantidad · Unidad · Costo unitario · Importe */
    const marcaModelo = (m) => {
      let r = null;
      try {
        if (m.id_material && m.id_proyecto) r = db.prepare("SELECT marca, modelo FROM cotizacion_partidas WHERE id_material=? AND id_cotizacion IN (SELECT id FROM cotizaciones WHERE id_proyecto=?) AND (COALESCE(marca,'')<>'' OR COALESCE(modelo,'')<>'') ORDER BY id DESC LIMIT 1").get(m.id_material, m.id_proyecto);
        if (!r && m.id_material) r = db.prepare("SELECT marca, modelo FROM cotizacion_partidas WHERE id_material=? AND (COALESCE(marca,'')<>'' OR COALESCE(modelo,'')<>'') ORDER BY id DESC LIMIT 1").get(m.id_material);
      } catch (e) { r = null; }
      return { marca: (r && r.marca) || "", modelo: (r && r.modelo) || "" };
    };
    const dinero = (v) => "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    /* columnas (de izquierda a derecha) */
    const wMar = 72, wMod = 92, wCan = 44, wUni = 62, wCos = 70, wImp = 78, gap = 8;
    const xMar = X, xMod = xMar + wMar + gap, xDes = xMod + wMod + gap;
    const xImp = R - wImp, xCos = xImp - gap - wCos, xUni = xCos - gap - wUni, xCan = xUni - gap - wCan;
    const wDes = xCan - gap - xDes;
    const encabezado = () => {
      doc.font("Helvetica-Bold").fontSize(7.5).fillColor(GRIS);
      doc.text("MARCA", xMar, y, { width: wMar }); doc.text("MODELO", xMod, y, { width: wMod }); doc.text("DESCRIPCIÓN", xDes, y, { width: wDes });
      doc.text("CANT.", xCan, y, { width: wCan, align: "right" }); doc.text("UNIDAD", xUni, y, { width: wUni, align: "right" });
      doc.text("COSTO UNIT.", xCos, y, { width: wCos, align: "right" }); doc.text("IMPORTE", xImp, y, { width: wImp, align: "right" });
      y += 12;
      doc.moveTo(X, y).lineTo(R, y).lineWidth(0.7).strokeColor(LINEA).stroke();
      y += 7;
    };
    encabezado();
    let totalPiezas = 0, total = 0;
    for (const m of filas) {
      const mm = marcaModelo(m);
      const cant = Number(m.cantidad || 0), cu = Number(m.costo || 0), imp = cant * cu;
      doc.font("Helvetica").fontSize(8.5).fillColor(NEGRO);
      const h = Math.max(
        doc.heightOfString(m.descripcion || "-", { width: wDes }),
        doc.heightOfString(mm.marca || "-", { width: wMar }),
        doc.heightOfString(mm.modelo || "-", { width: wMod }),
        doc.heightOfString(m.unidad || "", { width: wUni }));
      if (y + h > doc.page.height - 80) { doc.addPage(); y = 60; encabezado(); doc.font("Helvetica").fontSize(8.5).fillColor(NEGRO); }
      doc.font("Helvetica-Bold").text(mm.marca || "—", xMar, y, { width: wMar });
      doc.font("Helvetica").text(mm.modelo || "—", xMod, y, { width: wMod });
      doc.text(m.descripcion || "-", xDes, y, { width: wDes });
      doc.text(String(m.cantidad == null ? "" : m.cantidad), xCan, y, { width: wCan, align: "right" });
      doc.text(m.unidad || "", xUni, y, { width: wUni, align: "right" });
      doc.text(cu ? dinero(cu) : "—", xCos, y, { width: wCos, align: "right" });
      doc.text(cu ? dinero(imp) : "—", xImp, y, { width: wImp, align: "right" });
      totalPiezas += cant; total += imp;
      y += Math.max(h, 11) + 8;
      doc.moveTo(X, y - 4).lineTo(R, y - 4).lineWidth(0.4).strokeColor(LINEA).stroke();
    }
    if (y > doc.page.height - 95) { doc.addPage(); y = 60; }
    doc.font("Helvetica-Bold").fontSize(9).fillColor(NEGRO)
       .text(filas.length + " renglón(es)", X, y + 2)
       .text(String(Math.round(totalPiezas * 100) / 100), xCan, y + 2, { width: wCan, align: "right" });
    doc.text("TOTAL", xCos - 20, y + 2, { width: wCos + 20, align: "right" });
    doc.fillColor(NARANJA).text(dinero(total), xImp - 10, y + 2, { width: wImp + 10, align: "right" });
  } else {
  const cCant = R - 150, cUni = R - 70;
  doc.font("Helvetica-Bold").fontSize(8).fillColor(GRIS);
  doc.text("DESCRIPCIÓN", X, y); doc.text("CANTIDAD", cCant, y, {width:70,align:"right"}); doc.text("UNIDAD", cUni, y, {width:60,align:"right"});
  y += 13;
  doc.moveTo(X,y).lineTo(R,y).lineWidth(0.7).strokeColor(LINEA).stroke();
  y += 8;
  let totalPiezas = 0;
  for(const m of filas){
    doc.font("Helvetica").fontSize(9).fillColor(NEGRO);
    const h = doc.heightOfString(m.descripcion||"-", { width: W-165 });
    if(y + h > doc.page.height - 80){ doc.addPage(); y = 60; }
    doc.text(m.descripcion||"-", X, y, { width: W-165 });
    doc.text(String(m.cantidad==null?"":m.cantidad), cCant, y, {width:70,align:"right"});
    doc.text(m.unidad||"", cUni, y, {width:60,align:"right"});
    totalPiezas += Number(m.cantidad||0);
    y += Math.max(h,12) + 9;
    doc.moveTo(X,y-4).lineTo(R,y-4).lineWidth(0.4).strokeColor(LINEA).stroke();
  }
  /* Total (con salto si no cabe, para que nunca quede cortado) */
  if (y > doc.page.height - 95) { doc.addPage(); y = 60; }
  doc.font("Helvetica-Bold").fontSize(9).fillColor(NEGRO)
     .text(filas.length + " renglón(es)", X, y+2)
     .text(String(Math.round(totalPiezas*100)/100), cCant, y+2, {width:70,align:"right"});
  }   /* /orden-entrada-columnas-v1 */

  /* Pie */
  { /* pie sin provocar página en blanco: margen inferior temporal en 0 */
    const _mb = doc.page.margins.bottom; doc.page.margins.bottom = 0;
    doc.font("Helvetica").fontSize(8).fillColor(GRIS)
       .text("Orange Domotics  •  Documento generado automáticamente  •  " + idOrden, X, doc.page.height - 40, { width:W, align:"center", lineBreak:false });
    doc.page.margins.bottom = _mb;
  }

  doc.end();
  return rutaSalida;
}

module.exports = { generarPdfOrden };
