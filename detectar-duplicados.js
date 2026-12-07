/**
 * ORANGE DOMOTICS — Detectar y limpiar duplicados de materiales
 * 
 * Ejecutar PRIMERO solo para ver: node detectar-duplicados.js
 * Ejecutar para limpiar:          node detectar-duplicados.js --limpiar
 */
const {db} = require('./db.js');

const limpiar = process.argv.includes('--limpiar');

console.log('=== DETECCIÓN DE MATERIALES DUPLICADOS ===\n');

// Buscar materiales con nombre muy similar (ignorando mayúsculas/espacios extra)
const todos = db.prepare('SELECT id, nombre, codigo, categoria FROM materiales ORDER BY nombre').all();

const grupos = new Map();
todos.forEach(m => {
  // Normalizar: quitar espacios extra, mayúsculas, caracteres especiales
  const clave = (m.nombre || '').toLowerCase().trim()
    .replace(/\s+/g, ' ')
    .replace(/[\/\-\.]/g, ' ')
    .split(' ').sort().join(' ');
  if (!grupos.has(clave)) grupos.set(clave, []);
  grupos.get(clave).push(m);
});

let totalDups = 0;
const eliminar = []; // IDs a eliminar (los sin código, los más nuevos)

grupos.forEach((lista, clave) => {
  if (lista.length < 2) return;
  totalDups++;
  console.log('DUPLICADO #' + totalDups + ':');
  lista.forEach(m => {
    const usoEnt = db.prepare('SELECT COUNT(*) c FROM entradas WHERE id_material=?').get(m.id).c;
    const usoSal = db.prepare('SELECT COUNT(*) c FROM salidas WHERE id_material=?').get(m.id).c;
    const usoCot = db.prepare("SELECT COUNT(*) c FROM cotizacion_partidas WHERE id_material=?").get(m.id).c;
    const usoRep = db.prepare('SELECT COUNT(*) c FROM reporte_materiales WHERE id_material=?').get(m.id).c;
    const usos = usoEnt + usoSal + usoCot + usoRep;
    console.log('  ' + m.id + ' | código: «' + (m.codigo||'vacío') + '» | usos: ' + usos +
      ' (ent:'+usoEnt+' sal:'+usoSal+' cot:'+usoCot+' rep:'+usoRep+') | ' + m.nombre);
    m._usos = usos;
  });
  // El "ganador" es el que tiene más usos; si empatan, el que tiene código
  lista.sort((a, b) => b._usos - a._usos || (b.codigo ? 1 : 0) - (a.codigo ? 1 : 0));
  const ganador = lista[0];
  const perdedores = lista.slice(1);
  console.log('  → CONSERVAR: ' + ganador.id + ' | ' + ganador.nombre);
  perdedores.forEach(p => {
    if (p._usos === 0) {
      console.log('  → ELIMINAR (sin uso): ' + p.id);
      eliminar.push({ id: p.id, ganadorId: ganador.id });
    } else {
      console.log('  → REASIGNAR usos a ' + ganador.id + ' y luego ELIMINAR: ' + p.id);
      eliminar.push({ id: p.id, ganadorId: ganador.id, reasignar: true });
    }
  });
  console.log('');
});

if (!totalDups) {
  console.log('✅ No se encontraron duplicados por nombre.\n');
  process.exit(0);
}

console.log('Total de grupos duplicados: ' + totalDups);
console.log('Materiales a eliminar: ' + eliminar.length);

if (!limpiar) {
  console.log('\n⚠️  Para limpiarlos, ejecuta:\n   node detectar-duplicados.js --limpiar\n');
  process.exit(0);
}

// LIMPIAR
console.log('\n=== LIMPIANDO... ===');
const tx = db.transaction(() => {
  eliminar.forEach(({ id, ganadorId, reasignar }) => {
    if (reasignar) {
      // Reasignar todos los usos al ganador
      db.prepare('UPDATE entradas SET id_material=? WHERE id_material=?').run(ganadorId, id);
      db.prepare('UPDATE salidas SET id_material=? WHERE id_material=?').run(ganadorId, id);
      db.prepare('UPDATE cotizacion_partidas SET id_material=? WHERE id_material=?').run(ganadorId, id);
      db.prepare('UPDATE reporte_materiales SET id_material=? WHERE id_material=?').run(ganadorId, id);
      console.log('  Usos de ' + id + ' → reasignados a ' + ganadorId);
    }
    db.prepare('DELETE FROM materiales WHERE id=?').run(id);
    console.log('  Eliminado: ' + id);
  });
});
tx();
console.log('\n✅ Limpieza completada. Eliminados: ' + eliminar.length + ' duplicados.');
