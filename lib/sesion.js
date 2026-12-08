/* lib/sesion.js — validación de sesión: validarSesion() y exigir()
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. */
const { db } = require('../db');

/* ===================== SESIÓN ===================== */
function validarSesion(token) {
  if (!token) return null;
  const s = db.prepare('SELECT id_personal, expira FROM sesiones WHERE token=?').get(token);
  if (!s || s.expira < Date.now()) return null;
  const r = db.prepare('SELECT * FROM personal WHERE id=?').get(s.id_personal);
  if (!r) return null;
  const esAdmin = r.nivel === 'Administrador total';
  const almacen = r.acceso_almacen === 'Sí';
  /* Si tiene accesos_json personalizados, usarlos; si no, usar los defaults por nivel */
  let accesos;
  if (r.accesos_json) {
    try { accesos = JSON.parse(r.accesos_json); } catch(e) {}
  }
  if (!accesos) {
    /* Defaults por nivel (retrocompatibilidad) */
    accesos = {
      tablero: true,
      reportes: (r.rol === 'Técnico' || esAdmin),
      almacen: (almacen || esAdmin),
      inventario: (almacen || esAdmin),
      clientes: esAdmin,
      personal: esAdmin,
      consultas: (esAdmin || almacen),
      cotizacion: esAdmin,
      proyectos: esAdmin,
      proveedores: esAdmin,
      cobranza: esAdmin,
      calendario: true
    };
  }
  /* Cobranza es módulo nuevo: el administrador total lo tiene aunque sus accesos guardados sean anteriores. */
  if (esAdmin && accesos.cobranza === undefined) accesos.cobranza = true;
  /* Monitor de calendario ("SOLO"): solo ve el calendario, nada más. */
  if (accesos.calendario === 'solo') accesos = { tablero: true, calendario: 'solo' };
  return { id: r.id, nombre: r.nombre, rol: r.rol, nivel: r.nivel, accesos };
}
function exigir(token) { const u = validarSesion(token); if (!u) throw new Error('Sesión no válida. Inicia sesión de nuevo.'); return u; }

module.exports = { validarSesion, exigir };
