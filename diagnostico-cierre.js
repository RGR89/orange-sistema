/* diagnostico-cierre.js — SOLO LECTURA. Uso (en /root/orange-local): node diagnostico-cierre.js PRY-042 */
const path = require('path'); const Database = require(path.join(__dirname, 'node_modules', 'better-sqlite3'));
const db = new Database(path.join(__dirname, 'datos.db'), { readonly: true });
const id = process.argv[2] || 'PRY-042';
const t = (n, r) => { console.log('\n== ' + n + ' =='); console.log(JSON.stringify(r, null, 1)); };
t('proyecto', db.prepare('SELECT id,nombre,estatus,fecha_fin FROM proyectos WHERE id=?').get(id));
t('cobranza (cuentas del proyecto)', db.prepare('SELECT id,tipo,id_proyecto,moneda,monto_base,iva_pct,adicionales,fecha_alta FROM cobranza WHERE id_proyecto=?').all(id));
t('documentos del proyecto', db.prepare('SELECT id,tipo,id_cotizacion,serie,folio,total,moneda,eliminado,id_cobranza,pago_estado,pago_monto,pago_fecha,pago_tc,pago_trasladado FROM documentos WHERE id_proyecto=?').all(id));
t('pagos de sus cuentas', db.prepare('SELECT p.id,p.id_cobranza,p.tipo,p.fecha,p.monto,p.id_documento,p.anulado,p.comentario FROM cobranza_pagos p WHERE p.id_cobranza IN (SELECT id FROM cobranza WHERE id_proyecto=?)').all(id));
t('cotizaciones del proyecto', db.prepare('SELECT id,estatus,subtotal,iva_pct,total,moneda FROM cotizaciones WHERE id_proyecto=?').all(id));
