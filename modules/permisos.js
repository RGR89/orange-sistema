/* modules/permisos.js — usuarios solo admin (Fase 0) y permisos v2 por módulo/perfil (Fase 1)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db } = require('../db');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api, personaPub, exigeOtroAdmin } = ctx;
  Object.assign(ctx, { _usrEsAdmin, _usrExigeAdmin, _permDeriva, _permLee });   /* funciones (declaradas abajo) */

  /* ═══ usuarios-solo-admin-v1: Fase 0 de Permisos (18/11/2026) ═══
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

  /* ═══ permisos-v2-v1: Fase 1 de Permisos (aplicar-permisos-fase1.js) ═══
     Fuente de verdad: personal.permisos_v2 = {perfil, m:{módulo: 0 Sin acceso | 1 Ver | 2 Editar}, e:[especiales]}.
     Compatibilidad: al guardar (y al migrar) se DERIVAN y guardan accesos_json y nivel, para que validarSesion y el
     código viejo sigan iguales. accesos.personal = 'administrar usuarios' (en el servidor significa administrador).
     Los especiales autorizar/facturas/cuentas/cerrar/costos se guardan; el servidor los hará valer en la Fase 2. */

  /* Ajustes explícitos de la migración (aprobada por Rodolfo el …).
     Solo se aplican si el id Y el usuario coinciden (sin importar mayúsculas) y solo a quien aún no tiene permisos_v2.
     perfil = copia exacta del perfil · base = parte del perfil y sobreescribe con m / e · sin perfil ni base = parte de lo que ya tenía. */
  const PERM_MIGRACION = {
    'USR-001': { usuario: 'rodolfo', perfil: 'Administrador' },
    'USR-009': { usuario: 'andre', m: { tablero: 2, calendario: 2, cotizacion: 2, proyectos: 2, reportes: 2, almacen: 2, inventario: 2, consultas: 2, cobranza: 2, polizas: 2, clientes: 2, proveedores: 2, personal: 0, avisos: 0 }, e: ['cerrar', 'costos'] },
    'USR-008': { usuario: 'sara', base: 'Administración', m: { almacen: 2, inventario: 2 }, e: ['cerrar', 'costos'] },
    'USR-007': { usuario: 'carol', base: 'Administración', m: { almacen: 2, inventario: 2 }, e: ['cerrar', 'costos'] },
    'USR-010': { usuario: 'sebastian', perfil: 'Almacén' },
    'USR-005': { usuario: 'daniel', perfil: 'Técnico' },
    'USR-006': { usuario: 'beto', perfil: 'Técnico' },
    'USR-011': { usuario: 'jesus', perfil: 'Técnico' },
    'USR-014': { usuario: 'calendario', perfil: 'Monitor' }
  };

  try { db.exec('ALTER TABLE personal ADD COLUMN permisos_v2 TEXT'); } catch (e) { /* ya existe */ }

  const PERM_MODULOS = [
    { clave: 'tablero', nombre: 'Tablero', icono: '▦', ayuda: 'Pantalla de inicio. Si queda en Sin acceso, entra directo a su primer módulo', grupo: 'Principal' },
    { clave: 'calendario', nombre: 'Calendario', icono: '📅', ayuda: 'Sin acceso lo quita del menú (el perfil Monitor solo ve su calendario)', grupo: 'Principal' },
    { clave: 'levantamientos', nombre: 'Levantamientos', icono: '📐', ayuda: 'Prospectos y visitas de obra con su carpeta en el NAS. Con Ver, quien está asignado sube archivos y anota en la bitácora', grupo: 'Operación' },   /* levantamientos-v1 */
    { clave: 'cotizacion', nombre: 'Cotizaciones', icono: '🧾', ayuda: '', grupo: 'Operación' },
    { clave: 'proyectos', nombre: 'Proyectos', icono: '🏗️', ayuda: 'Incluye la pestaña Administrativo (facturas)', grupo: 'Operación' },
    { clave: 'reportes', nombre: 'Reportes', icono: '📝', ayuda: 'Reportes de técnico', grupo: 'Operación' },
    { clave: 'almacen', nombre: 'Almacén', icono: '📦', ayuda: 'Entradas, salidas y órdenes', grupo: 'Operación' },
    { clave: 'inventario', nombre: 'Inventario', icono: '📊', ayuda: '', grupo: 'Operación' },
    { clave: 'consultas', nombre: 'Consultas', icono: '📋', ayuda: '', grupo: 'Operación' },
    { clave: 'cobranza', nombre: 'Cobranza', icono: '💰', ayuda: 'Cuentas, pagos y estado de cuenta', grupo: 'Dinero' },
    { clave: 'polizas', nombre: 'Pólizas', icono: '🛡️', ayuda: 'Antes usaba el permiso de Cobranza', grupo: 'Dinero' },
    { clave: 'facturacion', nombre: 'Facturación', icono: '🧮', ayuda: 'Emitir CFDI 4.0 (Facturapi), complementos de pago y datos fiscales de clientes. Cancelar pide además el permiso especial', grupo: 'Dinero' },   /* facturacion-f1 */
    { clave: 'clientes', nombre: 'Clientes', icono: '👥', ayuda: '', grupo: 'Catálogos' },
    { clave: 'proveedores', nombre: 'Proveedores', icono: '🚚', ayuda: 'Antes usaba el permiso de Almacén', grupo: 'Catálogos' },
    { clave: 'personal', nombre: 'Personal', icono: '🪪', ayuda: 'En esta fase solo entra quien tiene «Administrar usuarios»', grupo: 'Sistema' },
    { clave: 'avisos', nombre: 'Avisos', icono: '🔔', ayuda: 'Canales de Slack', grupo: 'Sistema' }
  ];
  const PERM_ESPECIALES = [
    { clave: 'autorizar', nombre: 'Autorizar solicitudes', ayuda: 'Eliminar/editar cotizaciones, anular reportes y órdenes' },
    { clave: 'facturas', nombre: 'Quitar facturas', ayuda: 'En Proyectos y en Cobranza' },
    { clave: 'cuentas', nombre: 'Eliminar cuentas de Cobranza', ayuda: 'Las de proyecto nunca se eliminan' },
    { clave: 'cerrar', nombre: 'Cerrar proyectos', ayuda: 'Botón "Cerrar proyecto"' },
    { clave: 'costos', nombre: 'Ver costos y utilidad', ayuda: 'Costo, margen y utilidad en cotizaciones, almacén y proyectos' },
    { clave: 'cancelarCfdi', nombre: 'Cancelar CFDI', ayuda: 'Cancelar facturas y complementos de pago ante el SAT (no tiene vuelta atrás)' },   /* facturacion-f1 */
    { clave: 'usuarios', nombre: 'Administrar usuarios', ayuda: 'Alta, baja, contraseñas y permisos de otros' }
  ];
  /* 2 = Editar, 1 = Ver, 0 = Sin acceso  (copia exacta de la maqueta aprobada el 18/11/2026) */
  const PERM_PERFILES = {
    'Administrador': { m: { tablero: 2, calendario: 2, levantamientos: 2, cotizacion: 2, proyectos: 2, reportes: 2, almacen: 2, inventario: 2, consultas: 2, cobranza: 2, polizas: 2, facturacion: 2, clientes: 2, proveedores: 2, personal: 2, avisos: 2 }, e: ['autorizar', 'facturas', 'cuentas', 'cerrar', 'costos', 'cancelarCfdi', 'usuarios'] },
    'Administración': { m: { tablero: 2, calendario: 2, levantamientos: 2, cotizacion: 2, proyectos: 2, reportes: 2, almacen: 1, inventario: 1, consultas: 2, cobranza: 2, polizas: 2, facturacion: 0, clientes: 2, proveedores: 2, personal: 0, avisos: 0 }, e: ['cerrar', 'costos'] },
    'Cobranza': { m: { tablero: 2, calendario: 1, levantamientos: 1, cotizacion: 1, proyectos: 1, reportes: 1, almacen: 0, inventario: 0, consultas: 1, cobranza: 2, polizas: 2, facturacion: 0, clientes: 1, proveedores: 0, personal: 0, avisos: 0 }, e: [] },
    'Ventas': { m: { tablero: 2, calendario: 2, levantamientos: 2, cotizacion: 2, proyectos: 1, reportes: 0, almacen: 0, inventario: 1, consultas: 1, cobranza: 0, polizas: 0, facturacion: 0, clientes: 2, proveedores: 0, personal: 0, avisos: 0 }, e: ['costos'] },
    'Almacén': { m: { tablero: 2, calendario: 1, levantamientos: 0, cotizacion: 0, proyectos: 1, reportes: 0, almacen: 2, inventario: 2, consultas: 1, cobranza: 0, polizas: 0, facturacion: 0, clientes: 0, proveedores: 2, personal: 0, avisos: 0 }, e: ['costos'] },
    'Técnico': { m: { tablero: 1, calendario: 1, levantamientos: 1, cotizacion: 0, proyectos: 0, reportes: 2, almacen: 0, inventario: 0, consultas: 0, cobranza: 0, polizas: 0, facturacion: 0, clientes: 0, proveedores: 0, personal: 0, avisos: 0 }, e: [] },
    /* facturacion-f1: perfil nuevo (decisión de Rodolfo 14/12/2026). Cancelar CFDI no va incluido: se da aparte. */
    'Facturación': { m: { tablero: 2, calendario: 0, levantamientos: 0, cotizacion: 0, proyectos: 1, reportes: 0, almacen: 0, inventario: 0, consultas: 0, cobranza: 2, polizas: 0, facturacion: 2, clientes: 2, proveedores: 0, personal: 0, avisos: 0 }, e: [] },
    'Monitor': { m: { tablero: 0, calendario: 1, levantamientos: 0, cotizacion: 0, proyectos: 0, reportes: 0, almacen: 0, inventario: 0, consultas: 0, cobranza: 0, polizas: 0, facturacion: 0, clientes: 0, proveedores: 0, personal: 0, avisos: 0 }, e: [] }
  };
  /* las 12 claves de accesos que existían antes de la Fase 1 */
  const PERM_LEGADO = ['tablero', 'cotizacion', 'proyectos', 'almacen', 'inventario', 'reportes', 'consultas', 'clientes', 'proveedores', 'personal', 'calendario', 'cobranza'];
  const PERM_CLAVES = PERM_MODULOS.map(x => x.clave);
  const PERM_ESP_CLAVES = PERM_ESPECIALES.map(x => x.clave);

  /* ¿existe ese perfil? (propio del objeto: "constructor", "__proto__"… no cuentan) */
  function _permHayPerfil(nombre) { return typeof nombre === 'string' && Object.prototype.hasOwnProperty.call(PERM_PERFILES, nombre); }
  function _permCopiaPerfil(nombre) {
    if (!_permHayPerfil(nombre)) throw new Error('El perfil "' + nombre + '" no existe.');
    const q = PERM_PERFILES[nombre]; return { perfil: nombre, m: Object.assign({}, q.m), e: q.e.slice() }; }
  function _permPerfilDe(m, e) {
    const n = Object.keys(PERM_PERFILES).find(nom => {
      const q = PERM_PERFILES[nom];
      return PERM_CLAVES.every(k => q.m[k] === m[k]) && q.e.length === e.length && q.e.every(k => e.includes(k));
    });
    return n || 'Personalizado';
  }
  /* lista blanca: solo {perfil, m, e}; los 14 módulos con 0/1/2; especiales conocidos. Devuelve la forma normalizada. */
  function _permValida(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('Permisos inválidos: se esperaba {perfil, m, e}.');
    Object.keys(p).forEach(k => { if (!['perfil', 'm', 'e'].includes(k)) throw new Error('Permisos inválidos: clave desconocida "' + k + '".'); });
    if (p.perfil != null && typeof p.perfil !== 'string') throw new Error('Permisos inválidos: el perfil debe ser texto.');
    const m0 = p.m;
    if (!m0 || typeof m0 !== 'object' || Array.isArray(m0)) throw new Error('Permisos inválidos: falta la tabla de módulos.');
    Object.keys(m0).forEach(k => { if (!PERM_CLAVES.includes(k)) throw new Error('Permisos inválidos: módulo desconocido "' + k + '".'); });
    const m = {};
    PERM_MODULOS.forEach(x => {
      const v = m0[x.clave];
      if (v === undefined) throw new Error('Permisos inválidos: falta el módulo ' + x.nombre + '.');
      const n = ((typeof v === 'number' || typeof v === 'string') && String(v).trim() !== '') ? Number(v) : NaN;
      if (![0, 1, 2].includes(n)) throw new Error('Permisos inválidos: ' + x.nombre + ' solo acepta 0 (Sin acceso), 1 (Ver) o 2 (Editar).');
      m[x.clave] = n;
    });
    const e0 = p.e == null ? [] : p.e;
    if (!Array.isArray(e0)) throw new Error('Permisos inválidos: los permisos especiales deben ser una lista.');
    e0.forEach(k => { if (typeof k !== 'string' || !PERM_ESP_CLAVES.includes(k)) throw new Error('Permisos inválidos: permiso especial desconocido "' + k + '".'); });
    const e = PERM_ESP_CLAVES.filter(k => e0.includes(k));
    return { perfil: _permPerfilDe(m, e), m, e };
  }
  /* lo que entiende el código viejo: accesos_json y nivel */
  function _permDeriva(v) {
    const admin = v.e.includes('usuarios');
    let acc;
    if (v.perfil === 'Monitor') acc = { tablero: true, calendario: 'solo' };
    else {
      acc = { tablero: true };
      PERM_CLAVES.forEach(k => { acc[k] = v.m[k] >= 1; });
      acc.tablero = v.m.tablero >= 1;      /* menu-oculto-v1: el menú ya respeta el permiso Tablero */
      acc.personal = admin;    /* en el servidor accesos.personal = administrador */
    }
    return { accesos: acc, nivel: admin ? 'Administrador total' : 'Usuario' };
  }
  /* conAlmacen: también acceso_almacen (Responsable en Almacén) = Editar en Almacén. La migración NO lo toca. */
  function _permEscribe(id, p, conAlmacen) {
    const v = _permValida(p), d = _permDeriva(v);
    const info = conAlmacen
      ? db.prepare('UPDATE personal SET permisos_v2=?, accesos_json=?, nivel=?, acceso_almacen=? WHERE id=?').run(JSON.stringify(v), JSON.stringify(d.accesos), d.nivel, v.m.almacen >= 2 ? 'Sí' : 'No', id)
      : db.prepare('UPDATE personal SET permisos_v2=?, accesos_json=?, nivel=? WHERE id=?').run(JSON.stringify(v), JSON.stringify(d.accesos), d.nivel, id);
    if (!info.changes) throw new Error('No se encontró a la persona ' + id + '.');
    return v;
  }
  function _permLee(txt) { if (!txt) return null; try { const o = JSON.parse(txt); return (o && typeof o === 'object' && o.m) ? o : null; } catch (e) { return null; } }
  function _permPub(r) { const q = _permLee(r.permisos_v2); return Object.assign(personaPub(r), { permisos: q, perfil: q ? (q.perfil || '') : '' }); }
  /* accesos efectivos VIEJOS (misma lógica que validarSesion) */
  function _permLegado(r) {
    const esAdmin = r.nivel === 'Administrador total';
    const almacen = r.acceso_almacen === 'Sí';
    let accesos;
    if (r.accesos_json) { try { accesos = JSON.parse(r.accesos_json); } catch (e) {} }
    if (!accesos || typeof accesos !== 'object') {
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
    if (esAdmin && accesos.cobranza === undefined) accesos.cobranza = true;
    if (accesos.calendario === 'solo') accesos = { tablero: true, calendario: 'solo' };
    return accesos;
  }
  /* regla general de migración: cada quien conserva lo que tenía */
  function _permDesdeLegado(r) {
    const acc = _permLegado(r);
    if (acc.calendario === 'solo') return _permCopiaPerfil('Monitor');
    const m = {};
    PERM_CLAVES.forEach(k => { m[k] = 0; });
    PERM_LEGADO.forEach(k => { m[k] = acc[k] ? 2 : 0; });
    m.polizas = acc.cobranza ? 2 : 0;
    m.inventario = (acc.almacen || acc.inventario) ? 2 : 0;
    m.proveedores = (acc.almacen || acc.proveedores) ? 2 : 0;
    const admin = r.nivel === 'Administrador total' && !!acc.personal;
    m.personal = admin ? 2 : 0;
    m.avisos = admin ? 2 : 0;
    m.levantamientos = admin ? 2 : (acc.cotizacion ? 2 : 0);   /* levantamientos-v1: va con Cotizaciones */
    m.facturacion = admin ? 2 : 0;   /* facturacion-f1: solo el administrador hasta que se asigne */
    const e = admin ? PERM_ESP_CLAVES.slice() : [].concat(acc.proyectos ? ['cerrar'] : [], (acc.cotizacion || acc.almacen) ? ['costos'] : []);
    return { m, e };
  }
  function _permAjusteMigracion(r, base) {
    const o = Object.prototype.hasOwnProperty.call(PERM_MIGRACION, r.id) ? PERM_MIGRACION[r.id] : null;
    if (!o) return base;
    if (String(o.usuario || '').toLowerCase() !== String(r.usuario || '').toLowerCase()) {
      console.error('[permisos-fase1] ' + r.id + ': su usuario no coincide con PERM_MIGRACION; se migra por la regla general.');
      return base;
    }
    if (o.perfil) {
      if (!_permHayPerfil(o.perfil)) throw new Error('PERM_MIGRACION ' + r.id + ': perfil desconocido "' + o.perfil + '".');
      return _permCopiaPerfil(o.perfil);
    }
    let p;
    if (o.base) {
      if (!_permHayPerfil(o.base)) throw new Error('PERM_MIGRACION ' + r.id + ': perfil base desconocido "' + o.base + '".');
      p = _permCopiaPerfil(o.base);
    } else p = { m: Object.assign({}, base.m), e: base.e.slice() };
    if (o.m) Object.assign(p.m, o.m);
    if (o.e) p.e = o.e.slice();
    return p;
  }
  /* Migración: al arrancar, solo personas con permisos_v2 NULL, todo en una transacción. */
  (function _permMigrar() {
    try {
      const filas = db.prepare('SELECT * FROM personal WHERE permisos_v2 IS NULL ORDER BY id').all();
      if (!filas.length) return;
      const bitacora = [];
      const tx = db.transaction(() => {
        filas.forEach(r => {
          const p = _permAjusteMigracion(r, _permDesdeLegado(r));
          const v = _permEscribe(r.id, { m: p.m, e: p.e });
          const d = _permDeriva(v);
          bitacora.push(r.id + ' ' + (r.usuario || '-') + ': perfil ' + v.perfil + ' · nivel ' + (r.nivel || '-') + ' -> ' + d.nivel);
        });
        const admins = db.prepare("SELECT permisos_v2 FROM personal WHERE COALESCE(estatus,'Activo')='Activo' AND permisos_v2 IS NOT NULL").all()
          .filter(x => { const q = _permLee(x.permisos_v2); return q && Array.isArray(q.e) && q.e.includes('usuarios'); }).length;
        if (!admins) throw new Error('__PERM_SIN_ADMIN__');
      });
      try { tx(); } catch (e) {
        if (e && e.message === '__PERM_SIN_ADMIN__') { console.error('[permisos-fase1] migración cancelada: quedaría sin administrador'); return; }
        throw e;
      }
      console.log('[permisos-fase1] migré ' + filas.length + ' persona(s) al modelo nuevo de permisos:');
      bitacora.forEach(l => console.log('[permisos-fase1]   ' + l));
    } catch (e) { console.error('[permisos-fase1] migración cancelada (no se cambió nada):', e.message); }
  })();

  /* levantamientos-v1: a quien ya tiene permisos_v2 sin la clave "levantamientos" se le agrega una sola vez:
     con perfil conocido, el valor de su perfil (así sigue siendo ese perfil); Personalizado, lo mismo que tiene en
     Cotizaciones (Ver o Editar) y, si no tiene Cotizaciones pero sí captura reportes (técnico), Ver. Todo o nada. */
  (function _permAgregaLevantamientos() {
    try {
      const filas = db.prepare('SELECT id, permisos_v2 FROM personal WHERE permisos_v2 IS NOT NULL ORDER BY id').all();
      const bit = [];
      db.transaction(() => {
        filas.forEach(r => {
          const q = _permLee(r.permisos_v2);
          if (!q || !q.m || q.m.levantamientos !== undefined) return;
          let v;
          if (q.perfil && q.perfil !== 'Personalizado' && _permHayPerfil(q.perfil)) v = PERM_PERFILES[q.perfil].m.levantamientos;
          else { const c = Number(q.m.cotizacion) || 0; v = c >= 1 ? c : ((Number(q.m.reportes) || 0) >= 2 ? 1 : 0); }
          if (Array.isArray(q.e) && q.e.includes('usuarios')) v = 2;
          const extra = q.m.facturacion === undefined ? _permFacturacionDe(q) : {};   /* facturacion-f1: si también le falta, va junto */
          const n = _permEscribe(r.id, { m: Object.assign({}, q.m, { levantamientos: v }, extra.m || {}), e: extra.e || (Array.isArray(q.e) ? q.e : []) });
          bit.push(r.id + ': ' + ['Sin acceso', 'Ver', 'Editar'][v] + ' (perfil ' + n.perfil + ')');
        });
      })();
      if (bit.length) console.log('[levantamientos] permiso agregado a ' + bit.length + ' persona(s): ' + bit.join(' · '));
    } catch (e) { console.error('[levantamientos] no pude agregar el permiso (no se cambió nada):', e.message); }
  })();

  /* facturacion-f1: a quien ya tiene permisos_v2 sin la clave "facturacion" se le agrega una sola vez. Perfil conocido:
     el valor de su perfil (Administrador = Editar y además Cancelar CFDI, así sigue siendo "Administrador");
     Personalizado: Sin acceso, salvo quien administra usuarios (Editar). Todo o nada. */
  function _permFacturacionDe(q) {
    const e = Array.isArray(q.e) ? q.e.slice() : [];
    let v = 0;
    if (q.perfil && q.perfil !== 'Personalizado' && _permHayPerfil(q.perfil)) {
      v = PERM_PERFILES[q.perfil].m.facturacion;
      if (PERM_PERFILES[q.perfil].e.includes('cancelarCfdi') && !e.includes('cancelarCfdi')) e.push('cancelarCfdi');
    }
    if (e.includes('usuarios')) v = 2;
    return { m: { facturacion: v }, e };
  }
  (function _permAgregaFacturacion() {
    try {
      const filas = db.prepare('SELECT id, permisos_v2 FROM personal WHERE permisos_v2 IS NOT NULL ORDER BY id').all();
      const bit = [];
      db.transaction(() => {
        filas.forEach(r => {
          const q = _permLee(r.permisos_v2);
          if (!q || !q.m || q.m.facturacion !== undefined) return;
          const x = _permFacturacionDe(q);
          const n = _permEscribe(r.id, { m: Object.assign({}, q.m, x.m), e: x.e });
          bit.push(r.id + ': ' + ['Sin acceso', 'Ver', 'Editar'][x.m.facturacion] + (x.e.includes('cancelarCfdi') ? ' + Cancelar CFDI' : '') + ' (perfil ' + n.perfil + ')');
        });
      })();
      if (bit.length) console.log('[facturacion] permiso agregado a ' + bit.length + ' persona(s): ' + bit.join(' · '));
    } catch (e) { console.error('[facturacion] no pude agregar el permiso (no se cambió nada):', e.message); }
  })();

  /* Catálogo para la pantalla (módulos, especiales y perfiles). */
  api.permisosCatalogo = (token) => {
    exigir(token);
    return { modulos: PERM_MODULOS.map(x => Object.assign({}, x)), especiales: PERM_ESPECIALES.map(x => Object.assign({}, x)), perfiles: JSON.parse(JSON.stringify(PERM_PERFILES)) };
  };
  /* Guardar permisos de OTRA persona (solo administrador). */
  api.guardarPermisos = (token, idPersonal, p) => {
    const u = _usrExigeAdmin(token, 'cambiar permisos');
    if (!idPersonal) throw new Error('Falta el ID de la persona.');
    if (idPersonal === u.id) throw new Error('No puedes cambiar tus propios accesos (así nadie se da permisos a sí mismo ni se deja fuera por error).');
    const r = db.prepare('SELECT id FROM personal WHERE id=?').get(idPersonal);
    if (!r) throw new Error('Usuario no encontrado.');
    const v = _permValida(p);
    if (!v.e.includes('usuarios')) exigeOtroAdmin(idPersonal, 'Quitarle el permiso de administrar usuarios');
    const guardado = db.transaction(() => _permEscribe(idPersonal, v, true))();
    return { ok: true, permisos: guardado, persona: _permPub(db.prepare('SELECT * FROM personal WHERE id=?').get(idPersonal)) };
  };
  /* Lista de personal: se agregan permisos y perfil (no se quita nada). */
  const _permBaseDatos = api.getDatosPersonal;
  api.getDatosPersonal = (token, ...a) => {
    const r = _permBaseDatos(token, ...a);
    try {
      const mapa = {};
      db.prepare('SELECT id, permisos_v2 FROM personal').all().forEach(x => { mapa[x.id] = _permLee(x.permisos_v2); });
      ((r && r.personal) || []).forEach(p => { const q = mapa[p.id] || null; p.permisos = q; p.perfil = q ? (q.perfil || '') : ''; });
    } catch (e) { console.error('[permisos-fase1]', e.message); }
    return r;
  };
  /* Alta: el formulario manda "perfil" (ya no nivel ni acceso a almacén). El perfil es obligatorio. */
  const _permBaseCrear = api.crearPersonal;
  api.crearPersonal = (token, d, ...a) => {
    _usrExigeAdmin(token, 'dar de alta usuarios');
    const nombre = (d && d.perfil != null) ? String(d.perfil).trim() : '';
    if (!nombre) throw new Error('Elige el perfil de permisos. Si no aparece la lista, recarga la página con Ctrl+F5.');
    if (!_permHayPerfil(nombre)) throw new Error('El perfil "' + nombre + '" no existe.');
    const d2 = Object.assign({}, d || {});
    delete d2.perfil;
    d2.nivel = d2.nivel || 'Usuario';
    d2.accesoAlmacen = d2.accesoAlmacen || 'No';
    let r, v;
    db.transaction(() => {
      r = _permBaseCrear(token, d2, ...a);
      v = _permEscribe(r.id, _permCopiaPerfil(nombre), true);
    })();
    try {
      if (r && r.persona) { r.persona.nivel = _permDeriva(v).nivel; r.persona.accesoAlmacen = v.m.almacen >= 2 ? 'Sí' : 'No'; r.persona.permisos = v; r.persona.perfil = v.perfil; }
    } catch (e) { console.error('[permisos-fase1]', e.message); }
    return r;
  };
  /* Edición de datos: si no vienen nivel / acceso a almacén se conservan los de la BD; a quien ya tiene permisos_v2
     no se le cambia el nivel por esta vía (los permisos se cambian en la ficha). */
  const _permBaseActualizar = api.actualizarPersonal;
  api.actualizarPersonal = (token, id, d, ...a) => {
    if (d && typeof d === 'object') {
      const cur = db.prepare('SELECT nivel, acceso_almacen, permisos_v2 FROM personal WHERE id=?').get(id);
      d = Object.assign({}, d);
      delete d.perfil;
      if (cur) {
        if (d.nivel === undefined || (cur.permisos_v2 && d.nivel !== cur.nivel)) d.nivel = cur.nivel;
        if (d.accesoAlmacen === undefined) d.accesoAlmacen = cur.acceso_almacen;
      }
    }
    const r = _permBaseActualizar(token, id, d, ...a);
    try {
      if (r && r.persona) { const q = _permLee((db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(id) || {}).permisos_v2); r.persona.permisos = q; r.persona.perfil = q ? (q.perfil || '') : ''; }
    } catch (e) { console.error('[permisos-fase1]', e.message); }
    return r;
  };
  /* El panel viejo de 12 casillas (actualizarAccesos) ya no debe pisar a quien tiene permisos nuevos:
     accesos_json se quedaría distinto de permisos_v2. (Una pantalla Personal vieja en caché lo llamaría.) */
  const _permBaseAccesos = api.actualizarAccesos;
  api.actualizarAccesos = (token, idPersonal, ...a) => {
    _usrExigeAdmin(token, 'cambiar los accesos');
    const r = db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(idPersonal);
    if (r && r.permisos_v2) throw new Error('Los permisos ahora se cambian con el panel nuevo de Personal. Recarga la página con Ctrl+F5.');
    return _permBaseAccesos(token, idPersonal, ...a);
  };
  /* Respaldo del menú: a quien todavía NO tiene permisos_v2 (p. ej. si la migración se canceló) se le deja el menú
     como era antes: Pólizas y Avisos se rellenan si faltan; Inventario y Proveedores abren con Almacén (antes su botón
     pedía 'almacen'), aunque la clave ya exista en false. Solo agrega true, nunca quita.
     A quien tiene permisos_v2 o es monitor no se le toca nada. */
  const _permBaseSesion = api.getSesion;
  api.getSesion = (token, ...a) => {
    const r = _permBaseSesion(token, ...a);
    try {
      const u = r && r.usuario, acc = u && u.accesos;
      if (acc && typeof acc === 'object' && acc.calendario !== 'solo') {
        const f = db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(u.id);
        if (f && !f.permisos_v2) {
          if (acc.polizas === undefined) acc.polizas = !!(acc.cobranza || acc.personal);
          if (acc.avisos === undefined) acc.avisos = !!acc.personal;
          acc.inventario = !!(acc.inventario || acc.almacen);
          acc.proveedores = !!(acc.proveedores || acc.almacen);
        }
      }
    } catch (e) { console.error('[permisos-fase1]', e.message); }
    return r;
  };
  /* Pólizas y Avisos con permiso propio; si la clave no existe en accesos, la regla vieja. Mismos mensajes. */
  ctx._pzExigirVer = function (token) {
    const u = exigir(token), a = u.accesos || {};
    const ok = a.polizas !== undefined ? !!a.polizas : !!(a.cobranza || a.personal);
    if (!ok) throw new Error('No tienes acceso a Pólizas.');
    return u;
  };
  ctx._avAdmin = function (token) {
    const u = exigir(token), a = u.accesos || {};
    const ok = a.avisos !== undefined ? !!a.avisos : !!a.personal;
    if (!ok) throw new Error('Solo el administrador maneja los avisos.');
    return u;
  };
  /* ═══ fin permisos-v2-v1 ═══ */

  Object.assign(ctx, { PERM_MODULOS, PERM_ESPECIALES, PERM_CLAVES });
};
