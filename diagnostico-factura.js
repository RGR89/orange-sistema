/* diagnostico-factura.js — SOLO LECTURA. Uso (en /root/orange-local): node diagnostico-factura.js OD-612 */
const path = require('path'); const Database = require(path.join(__dirname, 'node_modules', 'better-sqlite3'));
const db = new Database(path.join(__dirname, 'datos.db'), { readonly: true });
const ref = String(process.argv[2] || '').trim(); const m = ref.match(/^(.*?)-?(\d+)$/);
const serie = m ? m[1] : '', folio = m ? m[2] : ref;
const t = (n, r) => { console.log('\n== ' + n + ' =='); console.log(JSON.stringify(r, null, 1)); };
const docs = db.prepare("SELECT id,tipo,id_proyecto,id_cotizacion,id_cobranza,serie,folio,total,moneda,eliminado,pago_estado,pago_monto,pago_fecha,pago_trasladado FROM documentos WHERE folio=? AND (?='' OR serie=?)").all(folio, serie, serie);
t('documento(s)', docs);
for (const d of docs) {
  t('pagos ligados a la factura id ' + d.id + ' (en cualquier cuenta)', db.prepare('SELECT p.id,p.id_cobranza,c.tipo cuenta_tipo,c.concepto,c.id_proyecto,p.tipo,p.fecha,p.monto,p.monto_mxn,p.anulado,p.comentario,p.registro,p.grupo FROM cobranza_pagos p LEFT JOIN cobranza c ON c.id=p.id_cobranza WHERE p.id_documento=? ORDER BY p.rowid').all(d.id));
  t('cuentas ligadas a la factura (factura única)', db.prepare('SELECT * FROM cobranza_factura_cuentas WHERE id_documento=?').all(d.id));
  t('cuenta(s) del proyecto', db.prepare('SELECT id,tipo,id_proyecto,concepto,fecha_alta,notas FROM cobranza WHERE id_proyecto=?').all(d.id_proyecto));
}
