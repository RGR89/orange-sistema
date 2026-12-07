/* aplicar-permisos-fase1.js  (marca: permisos-v2-v1)  — Fase 1 de Permisos.
   Va DESPUÉS de: aplicar-cotizacion-autorizada-bloqueo.js (cot-editar-autorizada-v1) y
                  aplicar-usuarios-solo-admin.js (usuarios-solo-admin-v1, Fase 0; OBLIGATORIO: usa _usrExigeAdmin).
   Base: vivo del 18/11/2026 (_vivo\2026-11-18_1722) con esos dos parches encima.
   QUÉ HACE (en español, para Rodolfo):
     1) Modelo nuevo de permisos: columna personal.permisos_v2 = {perfil, m:{14 módulos: 0 Sin acceso / 1 Ver / 2 Editar},
        e:[permisos especiales]}. Perfiles = los de la maqueta aprobada (Administrador, Administración, Cobranza, Ventas,
        Almacén, Técnico, Monitor).
     2) Compatibilidad: cada vez que se guardan permisos (y en la migración) se DERIVAN y guardan también accesos_json y
        nivel, así todo el código viejo (validarSesion, Cobranza, Cotización…) sigue funcionando igual.
        accesos.personal = "administrar usuarios"; nivel = 'Administrador total' solo con ese permiso, si no 'Usuario'.
        Los especiales autorizar/facturas/cuentas/cerrar/costos se GUARDAN, pero el servidor los hará valer en la Fase 2.
     3) Migración automática al arrancar (una vez por persona, en transacción): cada quien conserva lo que tenía, con los
        ajustes explícitos de PERM_MIGRACION (rodolfo único administrador; andre, sara y carol sin administrar usuarios…).
        Si quedara sin ningún administrador activo, NO escribe nada y lo dice en el registro de pm2.
     4) Pantalla Personal: el panel viejo de 12 casillas se cambia por perfil + tabla de módulos + permisos especiales
        (botones "Guardar permisos" / "Deshacer cambios"); tu propia ficha se ve pero no se cambia (aviso 🔒).
        En el alta se elige "Perfil de permisos"; desaparecen Nivel y Acceso a almacén; "Rol" pasa a llamarse "Puesto".
     5) Menú de las 14 pantallas: Inventario, Proveedores, Pólizas y Avisos usan su propio permiso
        (antes: almacén, almacén, cobranza y personal). Inicio igual. Pólizas y Avisos (pantalla y servidor) usan su permiso
        nuevo y, si alguien no lo tiene definido, la regla vieja.
   Toca: server.js, public/inicio.html y public/{almacen,avisos,calendario,clientes,cobranza,consultas,cotizacion,
         inventario,personal,polizas,proveedores,proyectos,reportes,tablero}.html  (respaldos *.backup-permisos-fase1-<sello>).
   Aborta sin escribir si algo no coincide (anclas exactas, 1 vez cada una).
   Uso (en /root/orange-local):  node aplicar-permisos-fase1.js --simular
                                 node aplicar-permisos-fase1.js ; node --check server.js ; pm2 restart orange   (luego Ctrl+F5)
   Reversa: copiar los *.backup-permisos-fase1-<sello> sobre los originales y pm2 restart orange.
            OJO: la BD queda MIGRADA (permisos_v2, accesos_json y nivel nuevos; la columna permisos_v2 no estorba).
            Con los respaldos restaurados y la BD ya migrada NO cambies permisos con el panel viejo de Personal.
            Si se hizo, ANTES de volver a aplicar este parche pon permisos_v2 = NULL a esas personas
            (UPDATE personal SET permisos_v2=NULL WHERE id IN (...)) para que se vuelvan a migrar desde su accesos_json.
            Para volver EXACTAMENTE a los permisos de antes, restaurar también datos.db del snapshot del contenedor. */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module'), crypto = require('crypto');
const SIM = process.argv.includes('--simular');
const MARCA = 'permisos-v2-v1', TAG = 'permisos-fase1';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js');
const NAV = ['almacen', 'avisos', 'calendario', 'clientes', 'cobranza', 'consultas', 'cotizacion', 'inventario',
             'personal', 'polizas', 'proveedores', 'proyectos', 'reportes', 'tablero'];
const PAGINAS = NAV.concat(['inicio']);
const HTM = {}; PAGINAS.forEach(p => { HTM[p] = path.join(DIR, 'public', p + '.html'); });
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
for (const f of [SRV].concat(PAGINAS.map(p => HTM[p]))) if (!fs.existsSync(f)) fallo('No encuentro ' + f + '.');
let srv = fs.readFileSync(SRV, 'utf8');
const htm = {}; PAGINAS.forEach(p => { htm[p] = fs.readFileSync(HTM[p], 'utf8'); });

/* ── idempotencia: todos marcados = nada que hacer; mezcla = estados distintos ── */
const estado = [['server.js', srv]].concat(PAGINAS.map(p => [p + '.html', htm[p]])).map(([n, t]) => [n, t.includes(MARCA)]);
if (estado.every(x => x[1])) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (estado.some(x => x[1])) fallo('Los archivos no están en el mismo estado: con ' + MARCA + ' = ' + estado.filter(x => x[1]).map(x => x[0]).join(', ') +
  '; sin ella = ' + estado.filter(x => !x[1]).map(x => x[0]).join(', ') + '.');

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) {
  const n = veces(t, s);
  if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.');
}
/* reemplazo exacto de un fragmento que aparece 1 vez (por función: $& y $1 no se interpretan) */
function cambia(t, viejo, nuevo, etiqueta) { unico(t, viejo, etiqueta); return t.replace(viejo, () => nuevo); }
const sha1 = s => crypto.createHash('sha1').update(s, 'utf8').digest('hex');
/* reemplaza el bloque [inicio, fin) solo si su contenido es EXACTAMENTE el conocido (huella sha1 del vivo 18/11) */
function cambiaBloque(t, inicio, fin, huella, nuevo, etiqueta) {
  unico(t, inicio, etiqueta + ' (inicio)'); unico(t, fin, etiqueta + ' (fin)');
  const i = t.indexOf(inicio), j = t.indexOf(fin);
  if (j <= i) fallo('El bloque "' + etiqueta + '" no está en el orden esperado.');
  const viejo = t.slice(i, j);
  if (sha1(viejo) !== huella) fallo('El bloque "' + etiqueta + '" no es el que conozco (alguien lo cambió).');
  return t.slice(0, i) + nuevo + t.slice(j);
}

/* ── requisitos en server.js ── */
if (!srv.includes('usuarios-solo-admin-v1')) fallo('server.js no trae usuarios-solo-admin-v1 (Fase 0). Aplica primero aplicar-usuarios-solo-admin.js.');
['function _usrExigeAdmin(token, que) {', 'function _usrEsAdmin(u) {', 'function personaPub(r) {', 'function cuentaAdmins(exceptoId) {',
 'function exigeOtroAdmin(id, motivo) {', 'function validarSesion(token) {', 'function exigir(token) {',
 'api.getDatosPersonal = (token) => {', 'api.crearPersonal = (token, d) => {', 'api.actualizarPersonal = (token, id, d) => {',
 'api.actualizarAccesos = (token, idPersonal, accesos) => {',
 "function _pzExigirVer(token) { const u = exigir(token); if (!(u.accesos && (u.accesos.cobranza || u.accesos.personal))) throw new Error('No tienes acceso a Pólizas.'); return u; }",
 "function _avAdmin(token) { const u = exigir(token); if (!(u.accesos && u.accesos.personal)) throw new Error('Solo el administrador maneja los avisos.'); return u; }"
].forEach(s => unico(srv, s, s.length > 70 ? s.slice(0, 70) + '…' : s));
['_pzExigirVer =', '_avAdmin =', 'permisos_v2', 'api.permisosCatalogo', 'api.guardarPermisos', 'PERM_PERFILES'].forEach(s => {
  if (srv.includes(s)) fallo('server.js ya contiene "' + s + '" (¿otro parche de permisos?). Revisa antes de seguir.');
});

/* ══════════════════════════ server.js: bloque antes de app.listen ══════════════════════════
   OJO: dentro de String.raw NO hay comillas invertidas ni "${". */
const SRV_SNIPPET = String.raw`/* ═══ permisos-v2-v1: Fase 1 de Permisos (aplicar-permisos-fase1.js) ═══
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
  { clave: 'tablero', nombre: 'Tablero', icono: '▦', ayuda: 'En esta fase siempre se muestra', grupo: 'Principal' },
  { clave: 'calendario', nombre: 'Calendario', icono: '📅', ayuda: 'En esta fase siempre se muestra (salvo el perfil Monitor)', grupo: 'Principal' },
  { clave: 'cotizacion', nombre: 'Cotizaciones', icono: '🧾', ayuda: '', grupo: 'Operación' },
  { clave: 'proyectos', nombre: 'Proyectos', icono: '🏗️', ayuda: 'Incluye la pestaña Administrativo (facturas)', grupo: 'Operación' },
  { clave: 'reportes', nombre: 'Reportes', icono: '📝', ayuda: 'Reportes de técnico', grupo: 'Operación' },
  { clave: 'almacen', nombre: 'Almacén', icono: '📦', ayuda: 'Entradas, salidas y órdenes', grupo: 'Operación' },
  { clave: 'inventario', nombre: 'Inventario', icono: '📊', ayuda: '', grupo: 'Operación' },
  { clave: 'consultas', nombre: 'Consultas', icono: '📋', ayuda: '', grupo: 'Operación' },
  { clave: 'cobranza', nombre: 'Cobranza', icono: '💰', ayuda: 'Cuentas, pagos y estado de cuenta', grupo: 'Dinero' },
  { clave: 'polizas', nombre: 'Pólizas', icono: '🛡️', ayuda: 'Antes usaba el permiso de Cobranza', grupo: 'Dinero' },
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
  { clave: 'usuarios', nombre: 'Administrar usuarios', ayuda: 'Alta, baja, contraseñas y permisos de otros' }
];
/* 2 = Editar, 1 = Ver, 0 = Sin acceso  (copia exacta de la maqueta aprobada el 18/11/2026) */
const PERM_PERFILES = {
  'Administrador': { m: { tablero: 2, calendario: 2, cotizacion: 2, proyectos: 2, reportes: 2, almacen: 2, inventario: 2, consultas: 2, cobranza: 2, polizas: 2, clientes: 2, proveedores: 2, personal: 2, avisos: 2 }, e: ['autorizar', 'facturas', 'cuentas', 'cerrar', 'costos', 'usuarios'] },
  'Administración': { m: { tablero: 2, calendario: 2, cotizacion: 2, proyectos: 2, reportes: 2, almacen: 1, inventario: 1, consultas: 2, cobranza: 2, polizas: 2, clientes: 2, proveedores: 2, personal: 0, avisos: 0 }, e: ['cerrar', 'costos'] },
  'Cobranza': { m: { tablero: 2, calendario: 1, cotizacion: 1, proyectos: 1, reportes: 1, almacen: 0, inventario: 0, consultas: 1, cobranza: 2, polizas: 2, clientes: 1, proveedores: 0, personal: 0, avisos: 0 }, e: [] },
  'Ventas': { m: { tablero: 2, calendario: 2, cotizacion: 2, proyectos: 1, reportes: 0, almacen: 0, inventario: 1, consultas: 1, cobranza: 0, polizas: 0, clientes: 2, proveedores: 0, personal: 0, avisos: 0 }, e: ['costos'] },
  'Almacén': { m: { tablero: 2, calendario: 1, cotizacion: 0, proyectos: 1, reportes: 0, almacen: 2, inventario: 2, consultas: 1, cobranza: 0, polizas: 0, clientes: 0, proveedores: 2, personal: 0, avisos: 0 }, e: ['costos'] },
  'Técnico': { m: { tablero: 1, calendario: 1, cotizacion: 0, proyectos: 0, reportes: 2, almacen: 0, inventario: 0, consultas: 0, cobranza: 0, polizas: 0, clientes: 0, proveedores: 0, personal: 0, avisos: 0 }, e: [] },
  'Monitor': { m: { tablero: 0, calendario: 1, cotizacion: 0, proyectos: 0, reportes: 0, almacen: 0, inventario: 0, consultas: 0, cobranza: 0, polizas: 0, clientes: 0, proveedores: 0, personal: 0, avisos: 0 }, e: [] }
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
    acc.tablero = true;      /* el tablero siempre abre, como antes */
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
_pzExigirVer = function (token) {
  const u = exigir(token), a = u.accesos || {};
  const ok = a.polizas !== undefined ? !!a.polizas : !!(a.cobranza || a.personal);
  if (!ok) throw new Error('No tienes acceso a Pólizas.');
  return u;
};
_avAdmin = function (token) {
  const u = exigir(token), a = u.accesos || {};
  const ok = a.avisos !== undefined ? !!a.avisos : !!a.personal;
  if (!ok) throw new Error('Solo el administrador maneja los avisos.');
  return u;
};
/* ═══ fin permisos-v2-v1 ═══ */
`;

/* ══════════════════════════ personal.html ══════════════════════════ */
const CSS_PERSONAL = String.raw`<style>
  /* permisos-v2-v1: panel de permisos (estilos de la maqueta aprobada, con las variables del sistema) */
  .permPanel .perfiles{display:flex;flex-wrap:wrap;gap:6px;padding:4px 18px 12px}
  .permPanel .perfil{border:1px solid var(--linea);background:var(--sup);border-radius:999px;padding:6px 12px;font-family:inherit;font-size:12px;font-weight:600;color:var(--texto-2);cursor:pointer}
  .permPanel .perfil.on{background:var(--naranja-suave);border-color:var(--naranja);color:var(--naranja-d);font-weight:700}
  .permPanel .perfil.pers{border-style:dashed}
  .permPanel .perfil:disabled{cursor:default}
  .permPanel .ayuda{font-size:11.5px;color:var(--texto-3);padding:0 18px 10px}
  .permPanel table.mods{width:calc(100% - 36px);margin:0 18px 8px;border-collapse:collapse;font-size:13px}
  .permPanel table.mods td{padding:7px 4px;border-bottom:1px solid var(--linea);vertical-align:middle}
  .permPanel table.mods tr:hover{background:none}
  .permPanel table.mods tr.grupo td{font-size:10px;font-weight:700;color:var(--texto-3);text-transform:uppercase;letter-spacing:.08em;padding-top:12px;border-bottom:none}
  .permPanel .mod{display:flex;align-items:center;gap:8px}
  .permPanel .mod .ic{width:20px;text-align:center}
  .permPanel .mod small{display:block;font-size:11px;color:var(--texto-3);line-height:1.3}
  .permPanel .seg{display:inline-flex;border:1px solid var(--linea);border-radius:8px;overflow:hidden;background:var(--sup-2)}
  .permPanel .seg button{border:none;background:none;font-family:inherit;font-size:11.5px;font-weight:600;padding:5px 11px;color:var(--texto-2);cursor:pointer;border-right:1px solid var(--linea);white-space:nowrap}
  .permPanel .seg button:last-child{border-right:none}
  .permPanel .seg button:disabled{cursor:default}
  .permPanel .seg button.on.n0{background:var(--sup);color:var(--texto-3);box-shadow:inset 0 0 0 1px var(--linea)}
  .permPanel .seg button.on.n1{background:rgba(79,168,196,.16);color:#2b7d99}
  .permPanel .seg button.on.n2{background:rgba(22,163,74,.13);color:var(--verde)}
  .permPanel .esp{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:8px;padding:4px 18px 14px}
  .permPanel .esp label{display:flex;gap:9px;align-items:flex-start;border:1px solid var(--linea);background:var(--sup-2);border-radius:9px;padding:9px 11px;cursor:pointer;font-size:12.5px}
  .permPanel .esp label b{display:block;font-size:12.5px}
  .permPanel .esp label span{font-size:11px;color:var(--texto-3)}
  .permPanel .esp input{margin-top:3px;accent-color:var(--naranja)}
  .permPanel .aviso{display:block;margin:0 18px 12px;padding:10px 12px;border-radius:10px;font-size:12px}
  .permPanel .aviso.ojo{background:rgba(217,119,6,.10);border:1px solid rgba(217,119,6,.3);color:#8a4d06}
  .permPanel .aviso.info{background:rgba(79,168,196,.10);border:1px solid rgba(79,168,196,.3);color:#25657c}
  .permPanel .errorForma.permError{margin:0 18px 12px}
  .permPanel .permAcciones{padding:0 18px 14px;display:flex;gap:8px;flex-wrap:wrap}
  .permPanel .btn:disabled{opacity:.5;cursor:not-allowed;box-shadow:none;transform:none}
  html[data-tema="oscuro"] .permPanel .seg button.on.n1{color:#7cc9e3}
  html[data-tema="oscuro"] .permPanel .aviso.ojo{color:var(--ambar)}
  html[data-tema="oscuro"] .permPanel .aviso.info{color:#7cc9e3}
  @media (prefers-color-scheme: dark){
    html:not([data-tema="claro"]) .permPanel .seg button.on.n1{color:#7cc9e3}
    html:not([data-tema="claro"]) .permPanel .aviso.ojo{color:var(--ambar)}
    html:not([data-tema="claro"]) .permPanel .aviso.info{color:#7cc9e3}
  }
</style>
`;

const JS_PERSONAL = String.raw`<script>
/* ═══ permisos-v2-v1: panel de permisos de la ficha de Personal (Fase 1) ═══
   Perfil + tabla de módulos (Sin acceso / Ver / Editar) + permisos especiales. Se guarda con botón (guardarPermisos).
   La propia ficha se ve pero no se cambia. El catálogo (módulos, especiales, perfiles) lo da el servidor (permisosCatalogo). */
var PERM_CAT = null, PERM_CAT_ERR = '';
var PERM = { id: '', est: null, orig: '', sinAsignar: false, err: '', guardando: false };
var PERM_NIV = ['Sin acceso', 'Ver', 'Editar'];

function permEsAdmin(){ return !!(YO && YO.nivel === 'Administrador total' && YO.accesos && YO.accesos.personal); }
function permNombres(){ return PERM_CAT ? Object.keys(PERM_CAT.perfiles || {}) : []; }

function permCargaCatalogo(){
  google.script.run
    .withSuccessHandler(function(c){
      PERM_CAT = (c && c.modulos && c.especiales && c.perfiles) ? c : null;
      PERM_CAT_ERR = PERM_CAT ? '' : 'El servidor no devolvió el catálogo de permisos.';
      CFG.campos.forEach(function(x){ if (x.k === 'perfil') x.opciones = permNombres().slice(); });
      permOpcionesPerfil(true);
      PERM.id = '';
      if (ELEGIDO && reg(ELEGIDO)) elegir(ELEGIDO);
    })
    .withFailureHandler(function(e){
      PERM_CAT_ERR = (e && e.message) ? e.message : String(e);
      if (ELEGIDO && reg(ELEGIDO)) elegir(ELEGIDO);
    })
    .permisosCatalogo(TOKEN);
}

/* Alta: si el catálogo aún no llegó, el select de perfil dice "Cargando perfiles…" (deshabilitada);
   cuando llega con el formulario abierto, se llena ahí mismo. */
function permOpcionesPerfil(llego){
  var el = $('f-perfil'); if (!el || EDITANDO) return;
  var n = permNombres();
  if (!n.length) { if (!el.options.length) el.innerHTML = '<option value="" disabled selected>Cargando perfiles…</option>'; return; }
  if (llego && !el.value) {
    el.innerHTML = n.map(function(x){ return '<option value="' + esc(x) + '">' + esc(x) + '</option>'; }).join('');
    var c = CFG.campos.filter(function(x){ return x.k === 'perfil'; })[0];
    el.value = (c && c.def && n.indexOf(c.def) >= 0) ? c.def : n[0];
  }
}
var _permAbreBase = abreForma;
abreForma = function(id){ _permAbreBase(id); permOpcionesPerfil(false); };
/* el alta no se envía sin perfil (error en línea, como los demás del formulario) */
var _permGuardarBase = guardar;
guardar = function(){
  if (!EDITANDO && esPersonal()) {
    var el = $('f-perfil');
    if (!el || !el.value) { errorForma('Elige el perfil de permisos. Si no aparece la lista, recarga la página con Ctrl+F5.'); return; }
  }
  return _permGuardarBase();
};

function permCopia(p){
  var m = {}, e = [];
  PERM_CAT.modulos.forEach(function(x){
    var v = (p && p.m) ? Number(p.m[x.clave]) : 0;
    m[x.clave] = (v === 1 || v === 2) ? v : 0;
  });
  PERM_CAT.especiales.forEach(function(x){ if (p && p.e && p.e.indexOf(x.clave) >= 0) e.push(x.clave); });
  return { m: m, e: e };
}
function permClave(est){ return JSON.stringify(est.m) + '|' + est.e.slice().sort().join(','); }
function permIgual(nombre, est){
  var p = PERM_CAT.perfiles[nombre]; if (!p) return false;
  var ok = PERM_CAT.modulos.every(function(x){ return Number(p.m[x.clave]) === est.m[x.clave]; });
  return ok && p.e.slice().sort().join(',') === est.e.slice().sort().join(',');
}
function permCalcula(est){ return permNombres().filter(function(n){ return permIgual(n, est); })[0] || 'Personalizado'; }
function permInicia(r){
  PERM = { id: r.id, est: permCopia(r.permisos || null), orig: '', sinAsignar: !r.permisos, err: '', guardando: false };
  PERM.orig = permClave(PERM.est);
}
function permHay(){ return !!(PERM.est && permClave(PERM.est) !== PERM.orig); }
/* perfil que se muestra: el de la tabla que se está editando, o el guardado */
function permActual(r){
  if (PERM_CAT && PERM.est && PERM.id === r.id) return (PERM.sinAsignar && !permHay()) ? '' : permCalcula(PERM.est);
  return r.perfil || '';
}
function permPill(r){
  var n = permActual(r);
  return '<span id="permPill" class="pill ' + (n === 'Administrador' ? 'ojo' : 'info') + '"' + (n ? '' : ' style="display:none"') + '>' + esc(n) + '</span>';
}
function permPintaPill(n){
  var el = $('permPill'); if (!el) return;
  el.textContent = n || '';
  el.className = 'pill ' + (n === 'Administrador' ? 'ojo' : 'info');
  el.style.display = n ? '' : 'none';
}

function permPanel(r){
  if (!esPersonal() || !permEsAdmin()) return '';
  return '<div class="permPanel" id="permPanel">' + permInterior(r) + '</div>';
}
function permInterior(r){
  if (PERM_CAT_ERR) return '<div class="subtitulo">Permisos</div><div class="errorForma permError">No se pudo cargar el catálogo de permisos: ' + esc(PERM_CAT_ERR) + '</div>';
  if (!PERM_CAT) return '<div class="subtitulo">Permisos</div><div class="ayuda">Cargando permisos…</div>';
  if (PERM.id !== r.id) permInicia(r);
  var propia = !!(YO && YO.id === r.id);
  var est = PERM.est, hay = !propia && permHay();
  var actual = (PERM.sinAsignar && !hay) ? '' : permCalcula(est);
  var h = '<div class="subtitulo">Perfil</div>';
  if (propia) h += '<div class="aviso ojo">🔒 Son tus propios permisos: se muestran pero no se pueden cambiar desde tu cuenta. Así nadie se da permisos a sí mismo ni se deja fuera por error.</div>';
  h += '<div class="perfiles">' + permNombres().concat(['Personalizado']).map(function(n, i){
    var on = n === actual ? ' on' : '', pe = n === 'Personalizado' ? ' pers' : '';
    var act = (n === 'Personalizado' || propia) ? ' disabled' : ' onclick="permAplica(' + i + ')"';
    return '<button type="button" class="perfil' + on + pe + '"' + act + '>' + esc(n) + '</button>';
  }).join('') + '</div>';
  if (PERM.sinAsignar && !hay) h += '<div class="aviso info">Sin permisos asignados. Elige un perfil para empezar.</div>';
  if (!propia) h += '<div class="ayuda">Al elegir un perfil se llena la tabla. Después puedes ajustar módulo por módulo y el perfil pasa a <b>Personalizado</b>.</div>';

  h += '<div class="subtitulo">Acceso por módulo</div>' +
       '<div class="ayuda">En esta fase, Ver y Editar abren el módulo; la diferencia entre ver y modificar se aplica en la siguiente fase.</div>' +
       '<table class="mods">';
  var grupo = null;
  PERM_CAT.modulos.forEach(function(x, i){
    if (x.grupo !== grupo) { grupo = x.grupo; h += '<tr class="grupo"><td colspan="2">' + esc(grupo) + '</td></tr>'; }
    var v = est.m[x.clave];
    h += '<tr><td><div class="mod"><span class="ic">' + esc(x.icono) + '</span><div>' + esc(x.nombre) +
         (x.ayuda ? '<small>' + esc(x.ayuda) + '</small>' : '') + '</div></div></td>' +
         '<td style="text-align:right"><div class="seg">' + [0, 1, 2].map(function(n){
           return '<button type="button" class="n' + n + (v === n ? ' on' : '') + '"' +
                  (propia ? ' disabled' : ' onclick="permPon(' + i + ',' + n + ')"') + '>' + PERM_NIV[n] + '</button>';
         }).join('') + '</div></td></tr>';
  });
  h += '</table>';

  h += '<div class="subtitulo">Permisos especiales</div>' +
       '<div class="ayuda">Se guardan desde ya. El sistema los hará respetar en la siguiente fase; mientras tanto, autorizar solicitudes, quitar facturas y eliminar cuentas solo las hace quien tenga «Administrar usuarios».</div>' +
       '<div class="esp">';
  PERM_CAT.especiales.forEach(function(x, i){
    h += '<label><input type="checkbox"' + (est.e.indexOf(x.clave) >= 0 ? ' checked' : '') +
         (propia ? ' disabled' : ' onchange="permEsp(' + i + ',this.checked)"') + '><div><b>' + esc(x.nombre) + '</b><span>' + esc(x.ayuda) + '</span></div></label>';
  });
  h += '</div>';
  if (propia) return h;

  if (PERM.err) h += '<div class="errorForma permError">' + esc(PERM.err) + '</div>';
  if (hay) h += '<div class="aviso info">Hay cambios sin guardar. Al guardar, ' + esc(String(r.nombre || '').trim().split(/\s+/)[0]) +
                ' los tendrá en su siguiente clic (no necesita volver a entrar).</div>';
  var dis = (hay && !PERM.guardando) ? '' : ' disabled';
  h += '<div class="permAcciones">' +
       '<button type="button" class="btn pri" onclick="permGuardar()"' + dis + '>' + (PERM.guardando ? 'Guardando…' : 'Guardar permisos') + '</button>' +
       '<button type="button" class="btn sec" onclick="permDeshacer()"' + dis + '>Deshacer cambios</button></div>';
  return h;
}
function permRepinta(){
  var r = reg(PERM.id), el = $('permPanel');
  if (!r || !el || ELEGIDO !== r.id) return;
  el.innerHTML = permInterior(r);
  permPintaPill(permActual(r));
}
function permAplica(i){
  var n = permNombres()[i], p = n ? PERM_CAT.perfiles[n] : null;
  if (!p || PERM.guardando) return;
  PERM.est = permCopia(p); PERM.err = ''; permRepinta();
}
function permPon(i, n){
  var x = PERM_CAT.modulos[i]; if (!x || PERM.guardando) return;
  PERM.est.m[x.clave] = n; PERM.err = ''; permRepinta();
}
function permEsp(i, on){
  var x = PERM_CAT.especiales[i]; if (!x || PERM.guardando) return;
  var k = PERM.est.e.indexOf(x.clave);
  if (on && k < 0) PERM.est.e.push(x.clave);
  if (!on && k >= 0) PERM.est.e.splice(k, 1);
  PERM.err = ''; permRepinta();
}
function permDeshacer(){
  var r = reg(PERM.id); if (!r || PERM.guardando) return;
  permInicia(r); permRepinta();
}
function permGuardar(){
  var r = reg(PERM.id); if (!r || PERM.guardando || !permHay()) return;
  var id = r.id;
  var envio = { perfil: permCalcula(PERM.est), m: PERM.est.m, e: PERM.est.e.slice() };
  PERM.guardando = true; PERM.err = ''; permRepinta();
  google.script.run
    .withSuccessHandler(function(res){
      var x = reg(id);
      if (x && res && res.persona) { for (var k in res.persona) if (Object.prototype.hasOwnProperty.call(res.persona, k)) x[k] = res.persona[k]; }
      if (x && res && res.permisos) { x.permisos = res.permisos; x.perfil = res.permisos.perfil || ''; }
      if (PERM.id === id) PERM.id = '';   /* se vuelve a leer de lo guardado */
      pintaFiltros();
      if (ELEGIDO === id) elegir(id); else render();
    })
    .withFailureHandler(function(e){
      if (PERM.id !== id) return;
      PERM.guardando = false; PERM.err = (e && e.message) ? e.message : String(e); permRepinta();
    })
    .guardarPermisos(TOKEN, id, envio);
}
</script>
`;

/* ── anclas de server.js ── */
const ANC_SRV = 'app.listen(PORT,';
unico(srv, ANC_SRV, 'app.listen(PORT,');
srv = srv.replace(ANC_SRV, () => SRV_SNIPPET + '\n' + ANC_SRV);

/* ── menú de las 14 pantallas: solo el fragmento data-ruta/data-permiso ── */
const MENU = [
  ['data-ruta="inventario" data-permiso="almacen"', 'data-ruta="inventario" data-permiso="inventario"'],
  ['data-ruta="proveedores" data-permiso="almacen"', 'data-ruta="proveedores" data-permiso="proveedores"'],
  ['data-ruta="polizas" data-permiso="cobranza"', 'data-ruta="polizas" data-permiso="polizas"'],
  ['data-ruta="avisos" data-permiso="personal"', 'data-ruta="avisos" data-permiso="avisos"']
];
const MARCA_HTML = '<!-- ' + MARCA + ': el menú usa los permisos propios de Inventario, Proveedores, Pólizas y Avisos -->\n';
const anclas = [];   /* para el resumen */
function cambiaH(p, viejo, nuevo, etiqueta) { htm[p] = cambia(htm[p], viejo, nuevo, p + '.html: ' + etiqueta); anclas.push(p + '.html · ' + etiqueta); }
NAV.forEach(p => { MENU.forEach(([a, b]) => cambiaH(p, a, b, a)); });

/* ── inicio.html: tarjetas de Inventario y Proveedores ── */
cambiaH('inicio', "{key:'almacen',  ruta:'inventario',", "{key:'inventario',ruta:'inventario',", "{key:'almacen',  ruta:'inventario',");
cambiaH('inicio', "{key:'almacen',  ruta:'proveedores',", "{key:'proveedores',ruta:'proveedores',", "{key:'almacen',  ruta:'proveedores',");

/* ── guardas de las pantallas Pólizas y Avisos (permiso propio; si no existe, la regla vieja) ── */
cambiaH('polizas', 'if(!(u.accesos && (u.accesos.cobranza||u.accesos.personal))){',
  'if(!(u.accesos && (u.accesos.polizas !== undefined ? u.accesos.polizas : (u.accesos.cobranza||u.accesos.personal)))){', 'guarda de Pólizas');
cambiaH('avisos', 'if(!(u.accesos && u.accesos.personal)){ capa(false);',
  'if(!(u.accesos && (u.accesos.avisos !== undefined ? u.accesos.avisos : u.accesos.personal))){ capa(false);', 'guarda de Avisos');

/* ── personal.html ── */
/* formulario (CFG en una línea JSON): Rol -> Puesto; fuera Nivel y Acceso a almacén; entra Perfil (solo en el alta) */
cambiaH('personal', '{"k": "rol", "et": "Rol", "opciones"', '{"k": "rol", "et": "Puesto", "opciones"', 'CFG campo rol');
cambiaH('personal', '{"k": "nivel", "et": "Nivel de acceso", "opciones": ["Solo reportes", "Almacén", "Administrador total"], "par": true}, ', '', 'CFG campo nivel');
cambiaH('personal', ', {"k": "accesoAlmacen", "et": "Acceso a almacén", "opciones": ["No", "Sí"]}',
  ', {"k": "perfil", "et": "Perfil de permisos", "opciones": [], "par": true, "soloAlta": true, "def": "Técnico"}', 'CFG campo accesoAlmacen');
cambiaH('personal', '{"et": "Rol", "clave": "rol", "clase": "ocultaChico"}', '{"et": "Puesto", "clave": "rol", "clase": "ocultaChico"}', 'CFG columna Rol');
cambiaH('personal', '{"et": "Nivel", "clave": "nivel", "clase": "ocultaMini"}', '{"et": "Perfil", "clave": "perfil", "clase": "ocultaMini"}', 'CFG columna Nivel');
cambiaH('personal', '<th class="ocultaChico">Rol</th><th class="ocultaMini">Nivel</th>', '<th class="ocultaChico">Puesto</th><th class="ocultaMini">Perfil</th>', 'encabezado de la tabla');
/* abreForma: los campos "soloAlta" no salen al editar; el select de perfil arranca en su valor por omisión */
cambiaH('personal', "  var h = '', abierto = false;\n  CFG.campos.forEach(function(c, i){",
  "  var h = '', abierto = false;\n  var CAMPOS = CFG.campos.filter(function(c){ return !(c.soloAlta && EDITANDO); }); /* permisos-v2-v1 */\n  CAMPOS.forEach(function(c, i){", 'abreForma: recorrido de campos');
cambiaH('personal', '    var sig = CFG.campos[i + 1];', '    var sig = CAMPOS[i + 1];', 'abreForma: campo siguiente');
cambiaH('personal', "    el.value = EDITANDO ? (EDITANDO[c.k] == null ? '' : EDITANDO[c.k]) : '';",
  "    el.value = EDITANDO ? (EDITANDO[c.k] == null ? '' : EDITANDO[c.k]) : (c.def || '');", 'abreForma: valor inicial');
/* cabecera de la ficha: pill del perfil en lugar de "administrador" (nivel) y "almacén" (acceso a almacén) */
cambiaH('personal', "    if (r.nivel === 'Administrador total') h += '<span class=\"pill info\">administrador</span>';\n    if (r.accesoAlmacen === 'Sí') h += '<span class=\"pill ojo\">almacén</span>';\n",
  "    h += permPill(r); /* permisos-v2-v1 */\n", 'pills de la ficha');
/* panel viejo de 12 casillas -> panel nuevo */
htm.personal = cambiaBloque(htm.personal,
  '  /* Panel de accesos por módulo (solo personal, solo admin puede ver/editar) */\n',
  "  h += '<div class=\"accionesFicha\">' +",
  'c8429c01b0af57906669fe6e60384e8b8faaa287',
  '  h += permPanel(r); /* permisos-v2-v1: perfil + módulos + especiales (solo el administrador lo ve) */\n\n',
  'personal.html: panel viejo de accesos');
anclas.push('personal.html · panel viejo de accesos (bloque con huella)');
/* cambiaSolo / cambiaAcceso ya no se usan (traían alert y llamaban a actualizarAccesos) */
htm.personal = cambiaBloque(htm.personal,
  '/* SOLO = monitor del calendario: deja marcado únicamente Calendario (y el tablero fijo). */\n',
  'function fichaVacia(){',
  'c8c9be7f1fb386da95662c15f351eb1c59c3f479',
  '/* permisos-v2-v1: se quitaron cambiaSolo y cambiaAcceso (el panel nuevo guarda con guardarPermisos). */\n\n',
  'personal.html: cambiaSolo/cambiaAcceso');
anclas.push('personal.html · cambiaSolo/cambiaAcceso (bloque con huella)');
/* arranque: pedir el catálogo de permisos una vez */
cambiaH('personal', "      cargar();\n    })\n    .withFailureHandler(function(){ expirada(); })\n    .getSesion(TOKEN);",
  "      permCargaCatalogo(); /* permisos-v2-v1 */\n      cargar();\n    })\n    .withFailureHandler(function(){ expirada(); })\n    .getSesion(TOKEN);", 'arranca: cargar()');
cambiaH('personal', '</head>', CSS_PERSONAL + '</head>', '</head>');
cambiaH('personal', '</body>', JS_PERSONAL + '</body>', '</body>');

/* ── marca en las demás pantallas ── */
PAGINAS.filter(p => p !== 'personal').forEach(p => cambiaH(p, '</body>', MARCA_HTML + '</body>', '</body>'));

/* ── comprobaciones finales en memoria ── */
if (/data-permiso="almacen"><span class="ic">[^<]*<\/span>(Inventario|Proveedores)</.test(Object.values(htm).join('\n'))) fallo('Quedó un botón de Inventario/Proveedores con permiso de almacén.');
if (htm.personal.includes('actualizarAccesos(') || htm.personal.includes('cambiaAcceso(') || htm.personal.includes('cambiaSolo(')) fallo('personal.html todavía llama al panel viejo.');
[['server.js', srv]].concat(PAGINAS.map(p => [p + '.html', htm[p]])).forEach(([n, t]) => { if (!t.includes(MARCA)) fallo(n + ' quedaría sin la marca ' + MARCA + '.'); });

/* ── sintaxis antes de escribir ── */
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }
PAGINAS.forEach(p => {
  [...htm[p].matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=["'](?!text\/javascript)[^"']+["'])[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
    try { new vm.Script(m[1], { filename: p + '.html#script' + i }); } catch (e) { fallo('un <script> de ' + p + '.html quedaría con error de sintaxis: ' + e.message + '.'); }
  });
});

/* ── escribir (o simular) ── */
const cambios = [[SRV, srv]].concat(PAGINAS.map(p => [HTM[p], htm[p]]));
if (SIM) {
  console.log('SIMULACRO (' + MARCA + '): todas las anclas coinciden (' + (anclas.length + 1) + ' reemplazos exactos) y la sintaxis queda bien.');
  console.log('  server.js: +' + SRV_SNIPPET.split('\n').length + ' líneas antes de app.listen.');
  console.log('  Se modificarían: ' + cambios.map(c => path.basename(c[0])).join(', ') + '.');
  console.log('No escribí nada.');
  process.exit(0);
}
/* primero todos los respaldos, luego todas las escrituras */
cambios.forEach(([f]) => fs.copyFileSync(f, f + '.backup-' + TAG + '-' + sello));
cambios.forEach(([f, t]) => { fs.writeFileSync(f, t); console.log('✓ ' + path.relative(DIR, f) + ' (respaldo .backup-' + TAG + '-' + sello + ')'); });
console.log('Listo (' + MARCA + '). Reinicia Orange: pm2 restart orange (la migración corre al arrancar; revisa pm2 logs orange --lines 30)');
console.log('y recarga TODAS las pantallas con Ctrl+F5.');
