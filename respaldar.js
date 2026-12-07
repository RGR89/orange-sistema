#!/usr/bin/env node
/**********************************************************************
 * ORANGE DOMOTICS — Respaldo de datos.db
 * --------------------------------------------------------------------
 * Por qué no es un simple `cp`: la base corre en modo WAL, así que los
 * cambios recientes viven en datos.db-wal y NO en datos.db. Copiar el
 * archivo con el servidor encendido puede darte un respaldo incompleto
 * o corrupto. Aquí se usa el respaldo EN LÍNEA de SQLite, que es seguro
 * aunque el sistema esté en uso.
 *
 * Cada respaldo se VERIFICA antes de darse por bueno: se abre, se le
 * corre integrity_check y se comparan los conteos contra la base viva.
 * Un respaldo que nunca se probó no es un respaldo.
 *
 * USO:
 *   node respaldar.js              → respalda, verifica, comprime y rota
 *   node respaldar.js --verificar  → solo revisa el último respaldo
 *
 * CRON (diario a las 2 am):
 *   0 2 * * * cd /root/orange-local && /usr/bin/node respaldar.js >> respaldos/respaldo.log 2>&1
 **********************************************************************/
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Database = require('better-sqlite3');

const DIR = __dirname;
const ORIGEN = path.join(DIR, 'datos.db');
const DESTINO = path.join(DIR, 'respaldos');
const RETENER = 30;                 // cuántos respaldos conservar
const TABLAS = ['clientes', 'proveedores', 'personal', 'materiales', 'entradas',
  'salidas', 'reportes', 'reporte_materiales', 'direcciones'];

const ahora = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const log = m => console.log(`[${ahora()}] ${m}`);

// Abrir una BD en WAL crea archivos -wal y -shm al lado. Hay que barrerlos
// o se van acumulando en la carpeta de respaldos.
function limpiarSidecars(ruta) {
  ['-wal', '-shm'].forEach(s => { const f = ruta + s; if (fs.existsSync(f)) fs.unlinkSync(f); });
}

function conteos(rutaDb, soloLectura = true) {
  const d = new Database(rutaDb, { readonly: soloLectura, fileMustExist: true });
  const out = {};
  for (const t of TABLAS) {
    const existe = d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
    out[t] = existe ? d.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c : null;
  }
  const integridad = d.pragma('integrity_check', { simple: true });
  d.close();
  limpiarSidecars(rutaDb);
  return { out, integridad };
}

function listarRespaldos() {
  if (!fs.existsSync(DESTINO)) return [];
  return fs.readdirSync(DESTINO)
    .filter(f => /^datos-.*\.db\.gz$/.test(f))
    .sort()
    .map(f => path.join(DESTINO, f));
}

/* ── Solo verificar el último ─────────────────────────────────────── */
function verificarUltimo() {
  const lista = listarRespaldos();
  if (!lista.length) { log('✖ No hay respaldos que verificar.'); process.exit(1); }
  const ultimo = lista[lista.length - 1];
  const tmp = path.join(DESTINO, '.verificando.db');
  fs.writeFileSync(tmp, zlib.gunzipSync(fs.readFileSync(ultimo)));
  try {
    const { out, integridad } = conteos(tmp);
    log(`Respaldo: ${path.basename(ultimo)}`);
    log(`integrity_check: ${integridad}`);
    for (const [t, n] of Object.entries(out)) log(`  ${t.padEnd(20)} ${n === null ? '(no existe)' : n}`);
    if (integridad !== 'ok') process.exit(1);
    log('✔ El respaldo abre y está íntegro.');
  } finally { limpiarSidecars(tmp); fs.existsSync(tmp) && fs.unlinkSync(tmp); }
}

/* ── Respaldar ────────────────────────────────────────────────────── */
async function respaldar() {
  if (!fs.existsSync(ORIGEN)) { log(`✖ No encuentro ${ORIGEN}`); process.exit(1); }
  if (!fs.existsSync(DESTINO)) fs.mkdirSync(DESTINO, { recursive: true });

  const sello = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const crudo = path.join(DESTINO, `datos-${sello}.db`);
  const comprimido = crudo + '.gz';

  if (fs.existsSync(comprimido)) { log(`Ya existe ${path.basename(comprimido)}, no hago nada.`); return; }

  // 1) respaldo en línea (seguro con el servidor encendido)
  const viva = new Database(ORIGEN, { readonly: true, fileMustExist: true });
  await viva.backup(crudo);
  const esperado = {};
  for (const t of TABLAS) {
    const existe = viva.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
    esperado[t] = existe ? viva.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c : null;
  }
  viva.close();
  log(`Respaldo creado: ${path.basename(crudo)} (${(fs.statSync(crudo).size / 1024).toFixed(0)} KB)`);

  // 2) verificar ANTES de comprimir
  const { out, integridad } = conteos(crudo);
  if (integridad !== 'ok') {
    log(`✖ integrity_check falló: ${integridad}. Dejo el archivo para revisarlo y NO lo rotó.`);
    process.exit(1);
  }
  const difs = TABLAS.filter(t => esperado[t] !== out[t]);
  if (difs.length) {
    // Puede pasar si alguien grabó justo durante el respaldo: se avisa, no se falla.
    log(`⚠ Conteos distintos en: ${difs.map(t => `${t} (viva ${esperado[t]} vs respaldo ${out[t]})`).join(', ')}`);
  }
  log(`Verificado: integridad ok, ${Object.entries(out).map(([t, n]) => `${t}=${n}`).join(' ')}`);

  // 3) comprimir y borrar el crudo
  fs.writeFileSync(comprimido, zlib.gzipSync(fs.readFileSync(crudo), { level: 9 }));
  fs.unlinkSync(crudo);
  limpiarSidecars(crudo);
  log(`Comprimido: ${path.basename(comprimido)} (${(fs.statSync(comprimido).size / 1024).toFixed(0)} KB)`);

  // 4) rotar
  const lista = listarRespaldos();
  const sobran = lista.slice(0, Math.max(0, lista.length - RETENER));
  sobran.forEach(f => { fs.unlinkSync(f); log(`Rotado (borrado): ${path.basename(f)}`); });
  log(`✔ Listo. ${Math.min(lista.length, RETENER)} respaldos en ${DESTINO}`);
}

if (process.argv.includes('--verificar')) verificarUltimo();
else respaldar().catch(e => { log('✖ ERROR: ' + e.message); process.exit(1); });
