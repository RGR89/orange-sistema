/* Solo LEE datos.db (no escribe nada). Uso:  node revisar-proyecto.js [carpeta-del-servidor] "texto del nombre del proyecto"
   Ej.:  node revisar-proyecto.js . "AURUM"  */
const path = require('path');
const base = path.resolve(process.argv[2] || '.');
const buscar = String(process.argv[3] || '').trim();
const Database = require(path.join(base, 'node_modules', 'better-sqlite3'));
const db = new Database(path.join(base, 'datos.db'), { readonly: true });
const q = (s, ...a) => db.prepare(s).all(...a);
const pr = q(`SELECT id, nombre, id_cliente, cliente, estatus FROM proyectos WHERE UPPER(nombre) LIKE ?`, '%' + buscar.toUpperCase() + '%');
console.log('== Proyectos que coinciden con "' + buscar + '"'); console.table(pr);
pr.forEach(p => {
  console.log('\n################ ' + p.id + ' · ' + p.nombre);
  console.log('== Cotizaciones LIGADAS a este proyecto (id_proyecto)');
  console.table(q(`SELECT c.id, c.estatus, c.titulo, c.id_proyecto,
      (SELECT COUNT(*) FROM cotizacion_partidas x WHERE x.id_cotizacion=c.id) partidas,
      (SELECT COUNT(*) FROM cotizacion_partidas x WHERE x.id_cotizacion=c.id AND COALESCE(x.id_material,'')<>'') partidas_con_material
      FROM cotizaciones c WHERE c.id_proyecto=?`, p.id));
  console.log('== Cotizaciones del MISMO cliente que NO están ligadas a ningún proyecto');
  console.table(q(`SELECT c.id, c.estatus, c.titulo, COALESCE(c.id_proyecto,'') id_proyecto,
      (SELECT COUNT(*) FROM cotizacion_partidas x WHERE x.id_cotizacion=c.id AND COALESCE(x.id_material,'')<>'') partidas_con_material
      FROM cotizaciones c WHERE (c.id_cliente=? OR UPPER(c.cliente)=UPPER(?)) AND COALESCE(c.id_proyecto,'')<>?`, p.id_cliente || '', p.cliente || '', p.id));
  console.log('== Lo que ve el técnico como "de este proyecto" (misma lógica del servidor)');
  console.table(q(`SELECT cp.id_material, MIN(cp.descripcion) descripcion, SUM(cp.cantidad) cotizado
      FROM cotizacion_partidas cp JOIN cotizaciones c ON c.id=cp.id_cotizacion
      WHERE c.id_proyecto=? AND c.estatus='Autorizada' AND cp.id_material<>'' GROUP BY cp.id_material`, p.id));
  console.log('== Compras (entradas) con este proyecto');
  console.table(q(`SELECT id_material, SUM(cantidad) cantidad, COUNT(*) renglones FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 GROUP BY id_material`, p.id));
  console.log('== Salidas de almacén con este proyecto');
  console.table(q(`SELECT id_material, SUM(cantidad) cantidad, COUNT(*) renglones FROM salidas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 GROUP BY id_material`, p.id));
  console.log('== Reportes del proyecto y sus materiales');
  console.table(q(`SELECT r.folio, r.fecha, (SELECT COUNT(*) FROM reporte_materiales m WHERE m.folio=r.folio) materiales FROM reportes r WHERE r.id_proyecto=?`, p.id));
});
