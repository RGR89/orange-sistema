/* modules/proyecto-excluir-tablero.js — proyecto-excluir-tablero-v1
   Marca un proyecto como histórico/heredado (proyectos.excluir_tablero = 1) para que el Tablero principal
   no lo sume en KPIs, totales, gráficas ni conteos (el filtro vive en modules/tablero.js). En Proyectos,
   Administrativo, Cobranza, Almacén y Planos el proyecto sigue igual: solo se pinta un badge.

   - La columna la agrega db.js (COLUMNAS_ESPERADAS, migración idempotente al arrancar); aquí se repite
     con un ALTER protegido por si alguien carga el módulo con una base que no pasó por migrar().
   - Se guarda con api.actualizarProyecto(token, id, { ..., excluirTablero: true|false }). Si el campo no
     viene (archivar, desarchivar, versiones viejas de la pantalla) el valor guardado no se toca.
   - Guardia propia: cambiar el valor pide permiso de EDITAR en Proyectos (permisos_v2.m.proyectos = 2,
     o administrador), aunque el candado esté en modo registro. Se carga antes de 'permisos-candado',
     así que además queda envuelto por el candado normal de actualizarProyecto (proyectos/editar). */
const { db } = require('../db');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api } = ctx;

  /* ───────── migración idempotente ───────── */
  try {
    const cols = db.prepare('PRAGMA table_info(proyectos)').all().map(c => c.name);
    if (!cols.includes('excluir_tablero')) db.exec('ALTER TABLE proyectos ADD COLUMN excluir_tablero INTEGER DEFAULT 0');
  } catch (e) { console.error('[excluir-tablero] columna:', e.message); }

  /* ───────── permisos (guardia propia, igual que Planos) ───────── */
  function _permV2(u) {
    try { const r = db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(u.id); const q = r && r.permisos_v2 ? JSON.parse(r.permisos_v2) : null; return q && q.m ? q : null; }
    catch (e) { return null; }
  }
  function _esAdmin(u) { return !!(u && u.nivel === 'Administrador total' && u.accesos && u.accesos.personal); }
  /* 0 Sin acceso · 1 Ver · 2 Editar. Sin permisos_v2 (respaldo): con acceso a Proyectos = Editar. */
  function _nivel(u) {
    if (_esAdmin(u)) return 2;
    const q = _permV2(u);
    if (q) { if (Array.isArray(q.e) && q.e.includes('usuarios')) return 2; const n = Number(q.m.proyectos); return n === 1 || n === 2 ? n : 0; }
    return u && u.accesos && u.accesos.proyectos ? 2 : 0;
  }

  /* Acepta true/false, 1/0 y '1'/'0'; cualquier otra cosa = no viene. */
  function _valor(v) {
    if (v === true || v === 1 || v === '1') return 1;
    if (v === false || v === 0 || v === '0') return 0;
    return null;
  }

  const _base = api.actualizarProyecto;
  api.actualizarProyecto = (token, id, d) => {
    const nuevo = _valor(d && d.excluirTablero);
    if (nuevo === null) return _base(token, id, d);
    const u = exigir(token);
    const act = db.prepare('SELECT COALESCE(excluir_tablero,0) v FROM proyectos WHERE id=?').get(String(id == null ? '' : id));
    if (!act) throw new Error('No encontré el proyecto ' + id);
    if (act.v !== nuevo && _nivel(u) < 2)
      throw new Error('Para marcar o desmarcar un proyecto como histórico necesitas permiso de Editar en Proyectos.');
    const r = _base(token, id, d);   /* valida y guarda el resto primero: si falla, el valor no cambia */
    if (act.v !== nuevo) {
      db.prepare('UPDATE proyectos SET excluir_tablero=? WHERE id=?').run(nuevo, String(id));
      if (r && typeof r === 'object') r.excluir_tablero = nuevo;
    }
    return r;
  };
};
