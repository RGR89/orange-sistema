const d = require('better-sqlite3')('datos.db', { readonly: true });
console.table(d.prepare("select id, substr(nombre,1,40) nombre, unidad, clave_sat, es_servicio from materiales order by rowid desc limit 8").all());
console.log('Unidades en la lista de Almacén:', d.prepare('select nombre from unidades').all().map(r => r.nombre).join(', '));
