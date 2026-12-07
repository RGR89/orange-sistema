/* simplificar-categorias.js
 * Junta las ~69 categorías de productos en 11 (la tabla de abajo es EDITABLE: cambia el nombre de la derecha o mueve una categoría).
 * Por omisión SOLO SIMULA y muestra cómo quedaría cada categoría nueva, qué categorías viejas se juntan en ella y cuántos productos.
 *   node simplificar-categorias.js [carpeta-del-servidor]                       simula
 *   node simplificar-categorias.js [carpeta-del-servidor] --aplicar             aplica (respaldo datos.db.backup-categorias-<sello>, VACUUM INTO)
 *   ... --clasificar    además propone/aplica categoría a los productos "(sin categoría)" por palabras clave del nombre (solo los que reconoce)
 * Qué hace al aplicar: cambia materiales.categoria al nombre nuevo, deja la lista de categorías (tabla categorias) con las nuevas + las que no
 * estaban en la tabla de abajo (por si ya creaste otras) y borra las que quedaron vacías. No toca precios, existencias ni cotizaciones.
 * Las mayúsculas/acentos no importan para reconocer la categoría vieja ("Cable" = "CABLE" = "Cáble").
 */
const fs = require('fs'), path = require('path');

/* ====== EDITABLE: "CATEGORÍA VIEJA (en mayúsculas, sin acentos)": "CATEGORÍA NUEVA" ====== */
const MAPA = {
  // CCTV
  'CAMARAS': 'CCTV', 'CAMARAS IP': 'CCTV', 'CAMARAS HDCVI': 'CCTV', 'CAMARA SOLAR': 'CCTV', 'ACCESORIOS CCTV': 'CCTV', 'NVR/DVR': 'CCTV',
  'DISCO DURO': 'CCTV', 'MEMORIA MICRO SD': 'CCTV', 'ALMACENIMIENTO': 'CCTV', 'LENTES': 'CCTV',
  // REDES
  'SWITCH': 'REDES', 'SWITCH POE': 'REDES', 'ACCESS POINT': 'REDES', 'ROUTER': 'REDES', 'ANTENAS': 'REDES',
  'ANTENAS / PUNTOS DE ACCESO / REPETIDORES': 'REDES', 'ACCESORIOS REDES': 'REDES', 'FIBRAS OPTICAS': 'REDES',
  // CABLEADO Y CANALIZACIÓN
  'CABLE': 'CABLEADO Y CANALIZACIÓN', 'CANALIZACION': 'CABLEADO Y CANALIZACIÓN', 'JACKS': 'CABLEADO Y CANALIZACIÓN', 'RACK/GABINETE': 'CABLEADO Y CANALIZACIÓN',
  // ENERGÍA
  'ENERGIA': 'ENERGÍA', 'FUENTES DE PODER': 'ENERGÍA',
  // CONTROL DE ACCESO Y ASISTENCIA
  'CONTROL DE ACCESO': 'CONTROL DE ACCESO', 'CONTROL DE ASISTENCIA': 'CONTROL DE ACCESO', 'CERRADURA': 'CONTROL DE ACCESO',
  // ALARMAS Y SEGURIDAD
  'ALARMAS': 'ALARMAS Y SEGURIDAD', 'DETECCION DE INCENDIO': 'ALARMAS Y SEGURIDAD',
  // AUDIO Y VIDEO
  'ACCESORIOS DE AUDIO': 'AUDIO Y VIDEO', 'BOCINAS': 'AUDIO Y VIDEO', 'AMPLIFICADORES': 'AUDIO Y VIDEO', 'MATRICES DE AUDIO': 'AUDIO Y VIDEO',
  'DIVISORES DE VIDEO': 'AUDIO Y VIDEO', 'EXTENDER': 'AUDIO Y VIDEO', 'MONITORES / TELEVISIONES': 'AUDIO Y VIDEO', 'SOPORTE': 'AUDIO Y VIDEO',
  // DOMÓTICA Y AUTOMATIZACIÓN
  'CONTROL 4': 'DOMÓTICA Y AUTOMATIZACIÓN', 'AUTOMATIZACION': 'DOMÓTICA Y AUTOMATIZACIÓN', 'PROCESADORES': 'DOMÓTICA Y AUTOMATIZACIÓN',
  'ACCESORIOS ILUMINACION AUTOMATIZADA': 'DOMÓTICA Y AUTOMATIZACIÓN', 'BOTONERAS / APAGADORES': 'DOMÓTICA Y AUTOMATIZACIÓN',
  'DOMOTICA': 'DOMÓTICA Y AUTOMATIZACIÓN', 'TERMOSTATOS': 'DOMÓTICA Y AUTOMATIZACIÓN',
  // CÓMPUTO Y TELEFONÍA
  'ACCESORIOS PARA PC': 'CÓMPUTO Y TELEFONÍA', 'EQUIPOS DE COMPUTO': 'CÓMPUTO Y TELEFONÍA', 'TELEFONOS': 'CÓMPUTO Y TELEFONÍA',
  'TABLETS / TELEFONOS': 'CÓMPUTO Y TELEFONÍA', 'CARTUCHOS TINTA': 'CÓMPUTO Y TELEFONÍA',
  // CONSTRUCCIÓN Y CONSUMIBLES
  'CONSTRUCCION': 'CONSTRUCCIÓN Y CONSUMIBLES', 'CONSUMIBLE': 'CONSTRUCCIÓN Y CONSUMIBLES', 'CINTA': 'CONSTRUCCIÓN Y CONSUMIBLES',
  'PINTURA': 'CONSTRUCCIÓN Y CONSUMIBLES', 'MANTENIMIENTO': 'CONSTRUCCIÓN Y CONSUMIBLES',
  // GENÉRICO
  'ACCESORIOS': 'ACCESORIOS VARIOS'
};
/* Palabras clave para --clasificar (productos sin categoría). Se revisan en orden; gana la primera que aparezca en el nombre. */
const REGLAS = [
  ['ENERGÍA', /\b(UPS|NO BREAK|FUENTE|BATERIA|REGULADOR|SUPRESOR|INVERSOR|PANEL SOLAR)\b/],
  ['CCTV', /\b(CAMARA|DVR|NVR|XVR|DOMO|BULLET|DISCO DURO|MICRO ?SD)\b/],
  ['REDES', /\b(SWITCH|ROUTER|ACCESS POINT|PUNTO DE ACCESO|ANTENA|TRANSCEPTOR|SFP|PATCH ?CORD)\b/],
  ['CABLEADO Y CANALIZACIÓN', /\b(CABLE|CANALETA|BOBINA|CONECTOR|JACK|TUBO|CONDUIT|RACK|GABINETE)\b/],
  ['CONTROL DE ACCESO', /\b(CERRADURA|LECTOR|ELECTROIMAN|CONTROL DE ACCESO|BOTON DE SALIDA)\b/],
  ['AUDIO Y VIDEO', /\b(BOCINA|AMPLIFICADOR|HDMI|MONITOR|TELEVISION|PANTALLA|PROYECTOR)\b/],
  ['CÓMPUTO Y TELEFONÍA', /\b(TELEFONO|LAPTOP|TABLET|IMPRESORA|TECLADO|MOUSE)\b/]
];
/* Productos sin categoría que las palabras clave no reconocen: se asignan por ID (EDITABLE). Se aplican siempre, sin --clasificar. */
const MANUAL = {
  'MAT-297': 'DOMÓTICA Y AUTOMATIZACIÓN',   // panel táctil Crestron
  'MAT-514': 'DOMÓTICA Y AUTOMATIZACIÓN',   // botonera serie Metro
  'MAT-515': 'DOMÓTICA Y AUTOMATIZACIÓN',   // placa faceplate serie Metro
  'MAT-535': 'DOMÓTICA Y AUTOMATIZACIÓN',   // controlador IR Zigbee
  'MAT-518': 'ENERGÍA',                     // adaptador AC para switches UniFi
  'MAT-528': 'CABLEADO Y CANALIZACIÓN',     // lote de canaletas
  'MAT-612': 'CABLEADO Y CANALIZACIÓN',     // condulet
  'MAT-563': 'CCTV',                        // bala 2MP TurboHD
  'MAT-588': 'CÓMPUTO Y TELEFONÍA',         // licencia Microsoft 365
  'MAT-604': 'CÓMPUTO Y TELEFONÍA',         // ventilador HP
  'MAT-471': 'ACCESORIOS VARIOS',           // llanta
  'MAT-501': 'SERVICIOS Y MANO DE OBRA',    // mano de obra montaje cámaras
  'MAT-513': 'SERVICIOS Y MANO DE OBRA',    // mano de obra enlace
  'MAT-586': 'SERVICIOS Y MANO DE OBRA'     // mano de obra chapa
};
/* ===================================================================================== */

const args = process.argv.slice(2);
const base = path.resolve(args.find(a => !a.startsWith('--')) || '.');
const aplicar = args.includes('--aplicar'), clasificar = args.includes('--clasificar');
const dbf = path.join(base, 'datos.db');
if (!fs.existsSync(dbf)) { console.error('FALTA ' + dbf); process.exit(1); }
let Database;
try { Database = require(path.join(base, 'node_modules', 'better-sqlite3')); } catch (e) { Database = require('better-sqlite3'); }
const db = new Database(dbf);
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const mapaN = {}; for (const [k, v] of Object.entries(MAPA)) mapaN[norm(k)] = v;

const prods = db.prepare('SELECT id,nombre,categoria FROM materiales').all();
const tabla = db.prepare('SELECT nombre FROM categorias').all().map(r => r.nombre);
const cambios = [];                 // {id, de, a, tipo}
for (const p of prods) {
  const cat = String(p.categoria || '').trim();
  if (!cat) {
    if (MANUAL[p.id]) { cambios.push({ id: p.id, nombre: p.nombre, de: '(sin categoría)', a: MANUAL[p.id], tipo: 'manual' }); continue; }
    if (clasificar) { const n = norm(p.nombre); const r = REGLAS.find(([, re]) => re.test(n)); if (r) cambios.push({ id: p.id, nombre: p.nombre, de: '(sin categoría)', a: r[0], tipo: 'palabra clave' }); }
    continue;
  }
  const nuevo = mapaN[norm(cat)];
  if (nuevo && nuevo !== cat) cambios.push({ id: p.id, nombre: p.nombre, de: cat, a: nuevo, tipo: 'mapa' });
}
const finalDe = new Map(prods.map(p => [p.id, String(p.categoria || '').trim()]));
for (const c of cambios) finalDe.set(c.id, c.a);
const conteo = new Map();
for (const v of finalDe.values()) conteo.set(v || '(sin categoría)', (conteo.get(v || '(sin categoría)') || 0) + 1);

console.log('Productos: ' + prods.length + '   Categorías antes: ' + new Set(prods.map(p => p.categoria || '(sin categoría)')).size + '   después: ' + conteo.size + '\n');
const origenes = new Map();
for (const c of cambios) { if (!origenes.has(c.a)) origenes.set(c.a, new Map()); origenes.get(c.a).set(c.de, (origenes.get(c.a).get(c.de) || 0) + 1); }
for (const [cat, n] of [...conteo.entries()].sort((a, b) => b[1] - a[1])) {
  const o = origenes.get(cat);
  console.log(String(n).padStart(4) + '  ' + cat + (o ? '\n        ← ' + [...o.entries()].map(([k, v]) => k + ' (' + v + ')').join(', ') : ''));
}
const sin = prods.filter(p => !String(p.categoria || '').trim() && !cambios.find(c => c.id === p.id));
if (sin.length) {
  console.log('\nSin categoría y SIN cambio (' + sin.length + '): ' + (clasificar ? 'no reconocí palabras clave en:' : 'agrega --clasificar para proponer categoría por palabras clave del nombre'));
  if (clasificar) for (const p of sin) console.log('   ' + p.id + '  ' + String(p.nombre || '').slice(0, 70));
}
const sinMapa = [...new Set(prods.map(p => String(p.categoria || '').trim()).filter(c => c && !mapaN[norm(c)] && !Object.values(MAPA).includes(c)))];
if (sinMapa.length) console.log('\nCategorías que NO están en la tabla (se quedan como están): ' + sinMapa.join(', '));
if (cambios.some(c => c.tipo !== 'mapa')) {
  console.log('\nAsignados por palabra clave o a mano (revisa):');
  for (const c of cambios.filter(c => c.tipo !== 'mapa')) console.log('   ' + c.id + '  ' + String(c.nombre || '').slice(0, 55).padEnd(55) + ' → ' + c.a);
}
if (!aplicar) { console.log('\nSIMULACIÓN: no se escribió nada. Agrega --aplicar para aplicar.'); db.close(); process.exit(0); }

const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const resp = path.join(base, 'datos.db.backup-categorias-' + sello);
db.exec("VACUUM INTO '" + resp.replace(/'/g, "''") + "'");
const up = db.prepare('UPDATE materiales SET categoria=? WHERE id=?');
db.transaction(() => {
  for (const c of cambios) up.run(c.a, c.id);
  const usadas = new Set(db.prepare("SELECT DISTINCT categoria FROM materiales WHERE categoria IS NOT NULL AND TRIM(categoria)<>''").all().map(r => r.categoria));
  db.prepare('DELETE FROM categorias').run();
  const ins = db.prepare('INSERT OR IGNORE INTO categorias(nombre) VALUES(?)');
  for (const c of new Set([...usadas, ...Object.values(MAPA)])) ins.run(c);     // las categorías nuevas quedan disponibles aunque estén vacías
})();
console.log('\nAPLICADO: ' + cambios.length + ' productos reclasificados. Categorías ahora: ' + db.prepare('SELECT COUNT(*) n FROM categorias').get().n + '.  Respaldo: ' + path.basename(resp));
db.close();
