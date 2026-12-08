/* modules/sesion.js — iniciar/cerrar sesión, getSesion y contraseña
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { validarSesion, exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api } = ctx;

  api.iniciarSesion = (usuario, contrasena) => {
    const r = db.prepare('SELECT * FROM personal WHERE lower(usuario)=lower(?)').get(String(usuario));
    if (!r) return { ok: false, msg: 'Usuario o contraseña incorrectos.' };
    if (r.estatus === 'Inactivo') return { ok: false, msg: 'Usuario inactivo.' };
    if (!r.contrasena || !bcrypt.compareSync(String(contrasena), r.contrasena)) return { ok: false, msg: 'Usuario o contraseña incorrectos.' };
    const token = crypto.randomUUID();
    db.prepare('INSERT INTO sesiones(token,id_personal,expira) VALUES(?,?,?)').run(token, r.id, Date.now() + 6 * 3600 * 1000);
    return { ok: true, token, url: '', nombre: r.nombre };
  };
  api.getSesion = (token) => { const u = validarSesion(token); return u ? { url: '', usuario: u } : { url: '', error: 'sin_sesion' }; };
  api.cerrarSesion = (token) => { if (token) db.prepare('DELETE FROM sesiones WHERE token=?').run(token); return true; };
  api.establecerContrasena = (token, usuario, contrasena) => {
    exigir(token);
    const info = db.prepare('UPDATE personal SET contrasena=? WHERE lower(usuario)=lower(?)').run(bcrypt.hashSync(String(contrasena), 10), String(usuario));
    if (!info.changes) throw new Error('No se encontró el usuario: ' + usuario);
    return 'Contraseña actualizada para ' + usuario;
  };
};
