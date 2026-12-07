/* diagnostico-cobranza.js — SOLO LECTURA. No modifica nada.
   Uso:  node diagnostico-cobranza.js COB-06
   Muestra: la cuenta, cómo se calcula su total, los pagos (vigentes y anulados),
   los reportes ligados y los reportes que el sistema ofrecería para una cuenta nueva del mismo cliente. */
const path = require('path');
const Database = require('better-sqlite3');
const db = new Database(path.join(__dirname, 'datos.db'), { readonly: true });
const id = (process.argv[2] || 'COB-06').toUpperCase();
const q = (s, ...p) => { try { return db.prepare(s).all(...p); } catch (e) { return [{ error: e.message }]; } };
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

const c = q('SELECT * FROM cobranza WHERE id=?', id)[0];
if (!c || c.error) { console.log('No encuentro la cuenta ' + id); process.exit(1); }
console.log('\n=== CUENTA ===');
console.log(c);

console.log('\n=== PAGOS (todos, con anulados) ===');
const pagos = q('SELECT id,tipo,fecha,monto,tc,monto_mxn,anulado,motivo_anulacion,registro FROM cobranza_pagos WHERE id_cobranza=? ORDER BY fecha,id', id);
console.table(pagos);
const vig = pagos.filter(p => !p.anulado);
console.log('Pagos vigentes: ' + vig.length + '  suma = ' + r2(vig.reduce((s, p) => s + p.monto, 0)));

console.log('\n=== REPORTES LIGADOS A LA CUENTA ===');
const reps = q(`SELECT x.folio, x.monto, r.fecha, r.tipo_trabajo, r.id_proyecto, r.eliminado
                FROM cobranza_reportes x LEFT JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? ORDER BY r.fecha, x.folio`, id);
console.table(reps);
console.log('Suma de montos de reportes (sin IVA) = ' + r2(reps.reduce((s, x) => s + (Number(x.monto) || 0), 0)));

console.log('\n=== PROYECTOS ENLAZADOS (cotizaciones autorizadas que se SUMAN) ===');
const pry = [...new Set(reps.map(x => x.id_proyecto).filter(Boolean))];
if (c.id_proyecto) pry.push(c.id_proyecto);
pry.forEach(p => console.table(q(`SELECT id, id_proyecto, estatus, subtotal, moneda FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'`, p)));

const iva = c.iva_pct == null ? 16 : Number(c.iva_pct);
console.log('\nIVA %: ' + iva + '   adicionales: ' + c.adicionales + '   moneda: ' + c.moneda + '   tipo: ' + c.tipo);

console.log('\n=== REPORTES LIBRES DEL MISMO CLIENTE (lo que ofrecería una cuenta nueva) ===');
const libres = q(`SELECT r.folio, r.fecha, r.tipo_trabajo, r.id_proyecto
                  FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente
                  WHERE r.folio NOT IN (SELECT folio FROM cobranza_reportes) AND COALESCE(r.eliminado,0)=0
                    AND (r.id_cliente=? OR (cl.nombre IS NOT NULL AND LOWER(TRIM(cl.nombre))=LOWER(TRIM(?))))
                  ORDER BY r.fecha DESC`, c.id_cliente || '', c.cliente || '');
console.table(libres);

console.log('\n=== OTRAS CUENTAS DEL MISMO CLIENTE ===');
console.table(q('SELECT id,tipo,concepto,periodo,moneda,fecha_alta FROM cobranza WHERE (id_cliente=? AND id_cliente<>\'\') OR LOWER(TRIM(cliente))=LOWER(TRIM(?)) ORDER BY id', c.id_cliente || '', c.cliente || ''));
