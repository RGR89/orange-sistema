// Cuenta lo que hay en reportes, para saber contra qué datos migrar.
// Solo LEE: abre la base en modo readonly, no escribe nada.
//   node /root/orange-local/contar-reportes.js
const path = require('path');
const dir = '/root/orange-local';
const D = require(path.join(dir, 'node_modules', 'better-sqlite3'));
const d = new D(path.join(dir, 'datos.db'), { readonly: true });

const cuenta = (t) => {
  const existe = d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  return existe ? d.prepare('SELECT COUNT(*) c FROM "' + t + '"').get().c : '(no existe)';
};

console.log('reportes           :', cuenta('reportes'));
console.log('reporte_materiales :', cuenta('reporte_materiales'));
console.log('direcciones        :', cuenta('direcciones'));
console.log('personal           :', cuenta('personal'));

console.log('\ncolumnas de reportes:');
console.log('  ' + d.prepare('PRAGMA table_info(reportes)').all().map(c => c.name).join(', '));

const n = d.prepare('SELECT COUNT(*) c FROM reportes').get().c;
if (n) {
  console.log('\nlos 3 más recientes:');
  console.log(d.prepare('SELECT * FROM reportes ORDER BY rowid DESC LIMIT 3').all());
  console.log('\ntipos de trabajo usados:');
  console.log(d.prepare('SELECT tipo_trabajo, COUNT(*) n FROM reportes GROUP BY tipo_trabajo').all());
  console.log('\nestatus usados:');
  console.log(d.prepare('SELECT estatus, COUNT(*) n FROM reportes GROUP BY estatus').all());
  console.log('\n¿cuántos traen PDF?',
    d.prepare("SELECT COUNT(*) c FROM reportes WHERE COALESCE(url_pdf,'')<>''").get().c);
} else {
  console.log('\nNo hay reportes capturados todavía.');
}
d.close();
