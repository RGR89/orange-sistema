/* modules/personal.js — personal (usuarios) y accesos por módulo
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const bcrypt = require('bcryptjs');
const { db, siguienteId } = require('../db');
const { hoy } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api, usoDe } = ctx;
  Object.assign(ctx, { personaPub, exigeOtroAdmin });   /* funciones (declaradas abajo) */

  /* ===================== PERSONAL ===================== */
  function personaPub(r) { return { id: r.id, nombre: r.nombre, rol: r.rol, nivel: r.nivel, usuario: r.usuario, telefono: r.telefono, accesoAlmacen: r.acceso_almacen, estatus: r.estatus || 'Activo', accesosJson: r.accesos_json || '' }; }
  api.getDatosPersonal = (token) => {
    exigir(token);
    const personal = db.prepare('SELECT * FROM personal ORDER BY rowid DESC').all().map(personaPub);
    return { url: '', personal };
  };
  /* Dos personas con el mismo usuario rompen el login en silencio: la consulta
   * es lower(usuario)=lower(?) y .get() se queda con la primera que encuentre,
   * así que una de las dos nunca podría entrar y nadie sabría por qué. */
  function usuarioLibre(usuario, exceptoId) {
    const u = String(usuario || '').trim();
    if (!u) return;
    const r = db.prepare('SELECT id,nombre FROM personal WHERE lower(usuario)=lower(?)').get(u);
    if (r && r.id !== exceptoId) {
      throw new Error('El usuario "' + u + '" ya lo tiene ' + r.nombre + '. Los usuarios no se pueden repetir.');
    }
  }

  /* Nadie puede quitarse a sí mismo la última llave. Si se desactiva, se borra
   * o se degrada al único administrador activo, el sistema queda sin quien
   * pueda volver a entrar a Personal para arreglarlo. */
  function cuentaAdmins(exceptoId) {
    return db.prepare(`SELECT COUNT(*) c FROM personal
                     WHERE nivel='Administrador total' AND COALESCE(estatus,'Activo')='Activo'
                       AND id<>?`).get(exceptoId || '').c;
  }
  function exigeOtroAdmin(id, motivo) {
    const r = db.prepare('SELECT nivel,estatus FROM personal WHERE id=?').get(id);
    if (!r) return;
    const esAdminActivo = r.nivel === 'Administrador total' && (r.estatus || 'Activo') === 'Activo';
    if (esAdminActivo && cuentaAdmins(id) === 0) {
      throw new Error('Es el único administrador activo. ' + motivo +
        ' dejaría al sistema sin nadie que pueda administrar. Nombra a otro administrador primero.');
    }
  }

  api.crearPersonal = (token, d) => {
    exigir(token);
    if (!d.contrasena) throw new Error('La contraseña es obligatoria para dar de alta.');
    usuarioLibre(d.usuario, null);
    const id = siguienteId('usuario');
    db.prepare('INSERT INTO personal(id,nombre,rol,nivel,usuario,telefono,acceso_almacen,estatus,fecha_alta,contrasena) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(id, d.nombre, d.rol, d.nivel, d.usuario || '', d.telefono || '', d.accesoAlmacen || 'No', 'Activo', hoy(), bcrypt.hashSync(String(d.contrasena), 10));
    return { id, persona: { id, nombre: d.nombre, rol: d.rol, nivel: d.nivel, usuario: d.usuario || '', telefono: d.telefono || '', accesoAlmacen: d.accesoAlmacen || 'No', estatus: 'Activo' } };
  };
  api.actualizarPersonal = (token, id, d) => {
    exigir(token);
    usuarioLibre(d.usuario, id);
    if (d.nivel !== 'Administrador total') exigeOtroAdmin(id, 'Quitarle el nivel de administrador');
    db.prepare('UPDATE personal SET nombre=?,rol=?,nivel=?,usuario=?,telefono=?,acceso_almacen=? WHERE id=?')
      .run(d.nombre, d.rol, d.nivel, d.usuario || '', d.telefono || '', d.accesoAlmacen || 'No', id);
    if (d.contrasena) db.prepare('UPDATE personal SET contrasena=? WHERE id=?').run(bcrypt.hashSync(String(d.contrasena), 10), id);
    const r = db.prepare('SELECT * FROM personal WHERE id=?').get(id);
    return { id, persona: personaPub(r) };
  };
  api.cambiarEstatusPersonal = (token, id, estatus) => {
    exigir(token);
    if (estatus !== 'Activo') exigeOtroAdmin(id, 'Desactivarlo');
    db.prepare('UPDATE personal SET estatus=? WHERE id=?').run(estatus, id);
    /* Si se desactiva a alguien, sus sesiones abiertas se cierran. Si no,
       seguiría trabajando hasta seis horas después de habérsele quitado el
       acceso, que es justo lo que uno quiere evitar al desactivarlo. */
    if (estatus !== 'Activo') db.prepare('DELETE FROM sesiones WHERE id_personal=?').run(id);
    return { id, estatus };
  };

  api.usoDePersonal = (token, id) => {
    exigir(token);
    return usoDe([
      ['reporte(s) como técnico', 'reportes', 'id_tecnico', id],
      ['entrada(s) registrada(s)', 'entradas', 'registro', id],
      ['salida(s) registrada(s)', 'salidas', 'registro', id],
      ['cotización(es) creada(s)', 'cotizaciones', 'creado_por', id]
    ]);
  };
  api.eliminarPersonal = (token, id) => {
    const u = exigir(token);
    if (u.id === id) throw new Error('No puedes borrar tu propia cuenta.');
    exigeOtroAdmin(id, 'Borrarlo');
    const uso = api.usoDePersonal(token, id);
    if (uso.length) {
      throw new Error('No se puede borrar a esta persona: tiene ' +
        uso.map(x => x.cuantos + ' ' + x.que).join(', ') +
        '. Desactívala en vez de borrarla — así su nombre sigue apareciendo en lo que ya hizo.');
    }
    db.prepare('DELETE FROM personal WHERE id=?').run(id);
    db.prepare('DELETE FROM sesiones WHERE id_personal=?').run(id);
    return { id, eliminado: true };
  };

  /* Actualizar accesos por módulo de un usuario (solo admin) */
  api.actualizarAccesos = (token, idPersonal, accesos) => {
    const u = exigir(token);
    if (u.nivel !== 'Administrador total' && u.rol !== 'Administrativo')
      throw new Error('Solo el administrador puede cambiar los accesos.');
    if (!idPersonal) throw new Error('Falta el ID del personal.');
    const p = db.prepare('SELECT id FROM personal WHERE id=?').get(idPersonal);
    if (!p) throw new Error('Usuario no encontrado.');
    /* tablero siempre activo */
    accesos = Object.assign({}, accesos, { tablero: true });
    db.prepare('UPDATE personal SET accesos_json=? WHERE id=?')
      .run(JSON.stringify(accesos), idPersonal);
    return { ok: true };
  };
};
