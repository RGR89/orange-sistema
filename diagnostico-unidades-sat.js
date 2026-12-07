/* diagnostico-unidades-sat.js — SOLO LEE (no cambia nada). Muestra cómo está hoy la unidad y la clave SAT en el sistema.
 * node diagnostico-unidades-sat.js [carpeta-del-servidor] */
const path = require('path');
const base = path.resolve(process.argv[2] || '.');
const d = new (require(path.join(base, 'node_modules', 'better-sqlite3')))(path.join(base, 'datos.db'), { readonly: true });
const t = (titulo, filas) => { console.log('\n== ' + titulo); filas.length ? console.table(filas) : console.log('(nada)'); };
t('Lista de unidades de Almacén', d.prepare('SELECT nombre FROM unidades ORDER BY nombre').all());
t('Unidad escrita en PRODUCTOS (cuántos productos usan cada una)', d.prepare("SELECT COALESCE(NULLIF(unidad,''),'(vacía)') unidad, COUNT(*) productos FROM materiales GROUP BY 1 ORDER BY 2 DESC").all());
t('Unidad escrita en PARTIDAS de cotización', d.prepare("SELECT COALESCE(NULLIF(unidad,''),'(vacía)') unidad, COUNT(*) partidas FROM cotizacion_partidas GROUP BY 1 ORDER BY 2 DESC").all());
t('Unidad usada en movimientos de almacén (si existe la columna)', (() => { try { return d.prepare("SELECT COALESCE(NULLIF(unidad,''),'(vacía)') unidad, COUNT(*) renglones FROM movimientos GROUP BY 1 ORDER BY 2 DESC").all(); } catch (e) { return []; } })());
const sinSat = d.prepare("SELECT COUNT(*) c FROM materiales WHERE COALESCE(es_servicio,0)=0 AND COALESCE(clave_sat,'')=''").get().c;
const tot = d.prepare("SELECT COUNT(*) c FROM materiales WHERE COALESCE(es_servicio,0)=0").get().c;
console.log('\n== Clave SAT en materiales: ' + sinSat + ' de ' + tot + ' no tienen clave SAT');
t('Claves SAT con formato raro (no son 8 dígitos)', d.prepare("SELECT id, substr(nombre,1,40) nombre, clave_sat FROM materiales WHERE COALESCE(clave_sat,'')<>'' AND clave_sat NOT GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'").all());
t('Productos con clave SAT distinta a la de sus partidas de cotización', d.prepare(`SELECT m.id, substr(m.nombre,1,35) nombre, m.clave_sat catalogo, p.clave_sat cotizacion, p.id_cotizacion cot
  FROM materiales m JOIN cotizacion_partidas p ON p.id_material=m.id
  WHERE COALESCE(p.clave_sat,'')<>'' AND COALESCE(m.clave_sat,'')<>'' AND p.clave_sat<>m.clave_sat LIMIT 20`).all());
