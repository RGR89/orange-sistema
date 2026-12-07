/* Solo LEE datos.db (no escribe nada). Uso:  node revisar-ot.js [carpeta-del-servidor] */
const path = require('path');
const base = path.resolve(process.argv[2] || '.');
const Database = require(path.join(base, 'node_modules', 'better-sqlite3'));
const db = new Database(path.join(base, 'datos.db'), { readonly: true });
const q = (s, ...a) => db.prepare(s).all(...a);
console.log('== OT por estatus/origen');
console.table(q(`SELECT COALESCE(estatus,'(vacío)') estatus, COALESCE(origen,'(vacío)') origen, COUNT(*) n FROM ordenes_trabajo GROUP BY 1,2`));
console.log('OT con folio_reporte:', q(`SELECT COUNT(*) n FROM ordenes_trabajo WHERE COALESCE(folio_reporte,'')<>''`)[0].n,
            ' | sin cliente:', q(`SELECT COUNT(*) n FROM ordenes_trabajo WHERE COALESCE(id_cliente,'')=''`)[0].n);
console.log('== Últimas 8 OT');
console.table(q(`SELECT o.id, o.fecha, o.estatus, o.origen, COALESCE(c.nombre,o.cliente_temporal) cliente, o.folio_reporte, substr(o.descripcion,1,40) descripcion
                 FROM ordenes_trabajo o LEFT JOIN clientes c ON c.id=o.id_cliente ORDER BY o.rowid DESC LIMIT 8`));
console.log('== Clientes con 2+ OT en el mismo mes (top 10)');
console.table(q(`SELECT COALESCE(c.nombre,o.cliente_temporal,'?') cliente, substr(o.fecha,1,7) mes, COUNT(*) ot
                 FROM ordenes_trabajo o LEFT JOIN clientes c ON c.id=o.id_cliente GROUP BY 1,2 HAVING COUNT(*)>=2 ORDER BY ot DESC LIMIT 10`));
console.log('== Reportes: total y últimos 5');
console.log('total:', q('SELECT COUNT(*) n FROM reportes')[0].n);
console.table(q(`SELECT r.folio, r.fecha, COALESCE(c.nombre,'?') cliente, r.tipo_trabajo, r.estatus FROM reportes r LEFT JOIN clientes c ON c.id=r.id_cliente ORDER BY r.rowid DESC LIMIT 5`));
console.log('== ¿Hay OT cuyo folio_reporte existe en reportes?',
  q(`SELECT COUNT(*) n FROM ordenes_trabajo o JOIN reportes r ON r.folio=o.folio_reporte`)[0].n);
