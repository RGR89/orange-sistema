/* diagnostico-pagadas.js — SOLO LECTURA. Uso (en /root/orange-local): node diagnostico-pagadas.js
   Lista cada factura de proyecto con sus pagos vivos: quién los registró, cuándo y desde dónde. */
const path = require('path'); const Database = require(path.join(__dirname, 'node_modules', 'better-sqlite3'));
const db = new Database(path.join(__dirname, 'datos.db'), { readonly: true });
const docs = db.prepare("SELECT id,serie,folio,id_proyecto,id_cotizacion,total,moneda FROM documentos WHERE COALESCE(eliminado,0)=0 AND id_proyecto IS NOT NULL AND id_proyecto<>'' ORDER BY id_proyecto,id").all();
for (const d of docs) {
  const pg = db.prepare("SELECT p.id,p.id_cobranza,p.tipo,p.fecha,p.monto,p.comentario,p.registro,p.fecha_alta FROM cobranza_pagos p WHERE p.id_documento=? AND COALESCE(p.anulado,0)=0 ORDER BY p.rowid").all(d.id);
  const sum = pg.reduce((a, p) => a + (p.monto || 0), 0);
  const est = sum <= 0.005 ? 'Pendiente' : (d.total - sum <= 1 ? 'PAGADA' : 'Parcial');
  console.log(`${d.id_proyecto} · ${d.serie}-${d.folio} · ${d.id_cotizacion} · total ${d.total} → ${est}${pg.length ? '' : '  (sin pagos)'}`);
  pg.forEach(p => console.log(`     ${p.id} · ${p.id_cobranza} · ${p.tipo} · ${p.monto} · pago ${p.fecha} · registró: ${p.registro} · ${p.fecha_alta} · ${p.comentario ? p.comentario : 'desde Cobranza (sin comentario)'}`));
}
