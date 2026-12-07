/* aplicar-usuarios-solo-admin.js  (marca: usuarios-solo-admin-v1)  — Fase 0 de Permisos. Va DESPUÉS de todos los parches previos
   (se inserta antes de app.listen; probado sobre el vivo del 18/11/2026, ya con polizas-e2b-v1).
   QUÉ HACE (en español, para Rodolfo):
     1) Solo un ADMINISTRADOR puede dar de alta, editar, activar/desactivar y borrar usuarios, cambiar
        contraseñas ajenas y cambiar permisos. Hasta hoy cualquier usuario con sesión podía hacerlo llamando
        al servidor (la pantalla solo escondía el panel de accesos).
        Administrador = nivel "Administrador total" Y casilla "Personal" activa (hoy: rodolfo y andre;
        a andre lo ajusta la migración de la Fase 1, decisión de Rodolfo 18/11).
     2) Nadie puede cambiar SUS PROPIOS permisos (ni el administrador: así no se deja fuera por error).
        Antes bastaba tener rol "Administrativo" para darse a sí mismo el permiso de Personal.
     3) Cada quien puede seguir cambiando SU PROPIA contraseña (establecerContrasena con su usuario).
     4) Si el administrador le cambia la contraseña a otra persona, se cierran las sesiones abiertas de esa
        persona (antes seguía entrando hasta 6 horas con la contraseña vieja).
   NO cambia pantallas, ni la forma de las respuestas, ni quién puede LEER la lista de personal
   (Calendario y Personal la siguen usando). Eso es Fase 1/2.
   Toca: server.js (respaldo *.backup-usuarios-solo-admin-<sello>). Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-usuarios-solo-admin.js --simular
                                 node aplicar-usuarios-solo-admin.js ; pm2 restart orange
   Reversa: copiar server.js.backup-usuarios-solo-admin-<sello> sobre server.js y pm2 restart orange. */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'usuarios-solo-admin-v1', TAG = 'usuarios-solo-admin';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(SRV)) fallo('No encuentro ' + SRV + '.');
let srv = fs.readFileSync(SRV, 'utf8');

if (srv.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) {
  const n = veces(t, s);
  if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.');
}

/* Las funciones que se envuelven deben existir UNA vez (si otro parche ya las redefinió, hay que revisarlo antes). */
['api.establecerContrasena = (token, usuario, contrasena) => {',
 'api.crearPersonal = (token, d) => {',
 'api.actualizarPersonal = (token, id, d) => {',
 'api.cambiarEstatusPersonal = (token, id, estatus) => {',
 'api.eliminarPersonal = (token, id) => {',
 'api.actualizarAccesos = (token, idPersonal, accesos) => {',
 "function exigir(token) {"].forEach(s => unico(srv, s, s));
['api.establecerContrasena =', 'api.crearPersonal =', 'api.actualizarPersonal =', 'api.cambiarEstatusPersonal =',
 'api.eliminarPersonal =', 'api.actualizarAccesos ='].forEach(s => unico(srv, s, s + ' (asignaciones)'));

const SRV_SNIPPET = String.raw`/* ═══ usuarios-solo-admin-v1: Fase 0 de Permisos (18/11/2026) ═══
   Solo el administrador gestiona usuarios, contraseñas ajenas y permisos; nadie cambia sus propios permisos.
   Administrador = nivel 'Administrador total' Y accesos.personal. */
function _usrEsAdmin(u) { return !!(u && u.nivel === 'Administrador total' && u.accesos && u.accesos.personal); }
function _usrExigeAdmin(token, que) {
  const u = exigir(token);
  if (!_usrEsAdmin(u)) throw new Error('Solo el administrador puede ' + que + '.');
  return u;
}
const _usrBaseCrear = api.crearPersonal;
api.crearPersonal = (token, ...a) => { _usrExigeAdmin(token, 'dar de alta usuarios'); return _usrBaseCrear(token, ...a); };
const _usrBaseActualizar = api.actualizarPersonal;
api.actualizarPersonal = (token, id, d, ...a) => {
  const u = _usrExigeAdmin(token, 'editar usuarios');
  const r = _usrBaseActualizar(token, id, d, ...a);
  /* contraseña cambiada a OTRA persona: se cierran sus sesiones abiertas */
  try { if (d && d.contrasena && id && id !== u.id) db.prepare('DELETE FROM sesiones WHERE id_personal=?').run(id); } catch (e) { console.error('[usuarios-solo-admin]', e.message); }
  return r;
};
const _usrBaseEstatus = api.cambiarEstatusPersonal;
api.cambiarEstatusPersonal = (token, ...a) => { _usrExigeAdmin(token, 'activar o desactivar usuarios'); return _usrBaseEstatus(token, ...a); };
const _usrBaseEliminar = api.eliminarPersonal;
api.eliminarPersonal = (token, ...a) => { _usrExigeAdmin(token, 'borrar usuarios'); return _usrBaseEliminar(token, ...a); };
const _usrBaseAccesos = api.actualizarAccesos;
api.actualizarAccesos = (token, idPersonal, ...a) => {
  const u = _usrExigeAdmin(token, 'cambiar los accesos');
  if (idPersonal && idPersonal === u.id) throw new Error('No puedes cambiar tus propios accesos (así nadie se da permisos a sí mismo ni se deja fuera por error).');
  return _usrBaseAccesos(token, idPersonal, ...a);
};
const _usrBaseContra = api.establecerContrasena;
api.establecerContrasena = (token, usuario, ...a) => {
  const u = exigir(token);
  const yo = db.prepare('SELECT usuario FROM personal WHERE id=?').get(u.id) || {};
  const propia = String(usuario || '').toLowerCase() === String(yo.usuario || '').toLowerCase() && !!yo.usuario;
  if (!propia && !_usrEsAdmin(u)) throw new Error('Solo el administrador puede cambiar la contraseña de otra persona.');
  const r = _usrBaseContra(token, usuario, ...a);
  if (!propia) {
    try {
      const p = db.prepare('SELECT id FROM personal WHERE lower(usuario)=lower(?)').get(String(usuario));
      if (p) db.prepare('DELETE FROM sesiones WHERE id_personal=?').run(p.id);
    } catch (e) { console.error('[usuarios-solo-admin]', e.message); }
  }
  return r;
};
`;

const ANC_SRV = 'app.listen(PORT,';
unico(srv, ANC_SRV, 'app.listen(PORT,');

srv = srv.replace(ANC_SRV, () => SRV_SNIPPET + '\n' + ANC_SRV);

try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }

if (SIM) { console.log('SIMULACRO (' + MARCA + '): todas las anclas coinciden y la sintaxis queda bien. Se modificaría server.js (+' + SRV_SNIPPET.split('\n').length + ' líneas antes de app.listen). No escribí nada.'); process.exit(0); }
fs.copyFileSync(SRV, SRV + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(SRV, srv);
console.log('✓ server.js (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('Listo (' + MARCA + '). Reinicia Orange: pm2 restart orange. No cambia pantallas (no hace falta Ctrl+F5).');
