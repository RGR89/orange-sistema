/**********************************************************************
 * ORANGE DOMOTICS LOCAL — Servidor (Node.js + Express + SQLite)
 * Expone cada función del sistema como POST /api/<funcion>.
 * El adaptador del navegador (gas-shim.js) traduce google.script.run
 * a llamadas fetch a estas rutas, para reaprovechar el frontend.
 **********************************************************************/
const express = require('express');
const fs = require('fs');
/* fase2-storage-v1: todo archivo del sistema (cotizaciones, PDFs, fotos, facturas, NAS…) pasa por lib/storage.js.
   Claves 'área/ruta' (p. ej. 'pdfs/OE-0295.pdf', 'nas/Cliente/01. PROYECTO'); _ruta() da la ruta real en disco
   solo para lo que la necesita (python3, soffice, res.download, express.static, generadores de PDF). */
const storage = require('./lib/storage');
const _ruta = (...tramos) => storage.rutaLocal(storage.clave(...tramos));
/* Clave de un archivo pedido por URL: solo el nombre, nunca '.', '..' ni subcarpetas. null = no válido. */
function _kDescarga(area, archivo) { const n = path.basename(String(archivo || '')); return (!n || n === '.' || n === '..') ? null : storage.clave(area, n); }
const { execFile } = require('child_process');
const { promisify } = require('util');
/* fase2-async-v1: los programas externos (python3, soffice, pdfunite…) corren SIN bloquear el event loop. */
const execFileP = promisify(execFile);
/* fase2-async-v1: una sola fila para generar documentos. Evita que dos conversiones choquen con el mismo perfil
   de LibreOffice (-env:UserInstallation) o con el mismo archivo temporal; antes execFileSync las serializaba
   de hecho. Solo esperan entre sí los documentos: el resto de las peticiones sigue atendiéndose. */
let _colaDocs = Promise.resolve();
function _enColaDocs(trabajo) {
  const r = _colaDocs.then(trabajo);
  _colaDocs = r.catch(() => {});
  return r;
}
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db, seed, nextId, siguienteId, stockDe, totalesDeMovimientos, CONVENCIONES } = require('./db');

seed(); // crea el esquema y el usuario inicial si no existen

/* Carga simple de variables de entorno desde .env (sin dependencias). */
try {
  const rutaEnv = path.join(__dirname, '.env');
  if (fs.existsSync(rutaEnv)) {
    for (const linea of fs.readFileSync(rutaEnv, 'utf8').split(/\r?\n/)) {
      const s = linea.trim();
      if (!s || s.startsWith('#')) continue;
      const i = s.indexOf('=');
      if (i < 0) continue;
      const k = s.slice(0, i).trim();
      let v = s.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (!(k in process.env)) process.env[k] = v;
    }
  }
} catch (e) { console.error('No se pudo leer .env:', e.message); }


/* fecha-mexico-v1: fechas y horas en hora de la Ciudad de México (no en UTC) */
const _hoyMx = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const _ahoraMx = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 16);
const hoy = () => _hoyMx();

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

const api = {};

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

/* ===================== CLIENTES + DIRECCIONES ===================== */
function direccionesMapa() {
  const map = {};
  db.prepare('SELECT * FROM direcciones').all().forEach(d => {
    (map[d.id_cliente] = map[d.id_cliente] || []).push({ id: d.id, etiqueta: d.etiqueta, direccion: d.direccion });
  });
  return map;
}
api.getDatosClientes = (token) => {
  exigir(token);
  const clientes = db.prepare('SELECT * FROM clientes ORDER BY rowid DESC').all()
    .map(c => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, contacto: c.contacto, telefono: c.telefono, correo: c.correo, direccion: c.direccion, notas: c.notas }));
  return { url: '', clientes, direcciones: direccionesMapa() };
};
/* aplicar-clientes-duplicados: ¿ya existe un cliente con ese nombre? (sin importar mayúsculas, acentos, puntos ni S.A. de C.V.) */
function normCliente(s) {
  let t = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\./g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
  t = t.replace(/( (SAPI DE CV|SA DE CV|S DE RL DE CV|S DE RL|SAS|SA|AC|SC|SRL))+$/, '').trim();
  return t.replace(/ /g, '');
}
function clienteIgual(nombre, exceptoId) {
  const n = normCliente(nombre); if (!n) return null;
  return db.prepare('SELECT id,nombre,contacto,telefono FROM clientes').all().find(c => c.id !== exceptoId && normCliente(c.nombre) === n) || null;
}
function avisaDuplicado(c) {
  return new Error('Ya existe el cliente «' + c.nombre + '» (' + c.id + ')' + (c.contacto ? ', contacto ' + c.contacto : '') + '. Búscalo en la lista en vez de crearlo otra vez.');
}
api.crearCliente = (token, d) => {
  exigir(token);
  if (!d.confirmarDuplicado) { const igual = clienteIgual(d.nombre); if (igual) throw avisaDuplicado(igual); }
  const id = siguienteId('cliente');
  db.prepare('INSERT INTO clientes(id,nombre,tipo,contacto,telefono,correo,direccion,fecha_alta,notas) VALUES(?,?,?,?,?,?,?,?,?)').run(id, d.nombre, d.tipo, d.contacto || '', d.telefono || '', d.correo || '', d.direccion || '', hoy(), d.notas || '');
  return { id, cliente: { id, nombre: d.nombre, tipo: d.tipo, contacto: d.contacto || '', telefono: d.telefono || '', correo: d.correo || '', direccion: d.direccion || '' } };
};
api.actualizarCliente = (token, id, d) => {
  exigir(token);
  if (!d.confirmarDuplicado) { const igual = clienteIgual(d.nombre, id); if (igual) throw avisaDuplicado(igual); }
  db.prepare('UPDATE clientes SET nombre=?,tipo=?,contacto=?,telefono=?,correo=?,direccion=?,notas=? WHERE id=?')
    .run(d.nombre, d.tipo, d.contacto || '', d.telefono || '', d.correo || '', d.direccion || '', d.notas || '', id);
  return { id, cliente: { id, nombre: d.nombre, tipo: d.tipo, contacto: d.contacto || '', telefono: d.telefono || '', correo: d.correo || '', direccion: d.direccion || '' } };
};
/* Cuenta en cuántos lugares se usa un registro antes de dejar borrarlo.
 * Antes el DELETE pasaba siempre: borrar CLI-001 dejaba sus cotizaciones,
 * proyectos, reportes y salidas apuntando a un cliente que ya no existe, y
 * esas pantallas empezaban a enseñar el ID pelón en vez del nombre. Un
 * registro con historia no se borra; se deja de usar. */
function usoDe(pares) {
  const uso = [];
  pares.forEach(([etiqueta, tabla, columna, valor]) => {
    try {
      const n = db.prepare(`SELECT COUNT(*) c FROM ${tabla} WHERE ${columna}=?`).get(valor).c;
      if (n > 0) uso.push({ que: etiqueta, cuantos: n });
    } catch (e) { /* tabla que todavía no existe: no estorba */ }
  });
  return uso;
}
function frenaBorrado(uso, quien) {
  if (!uso.length) return;
  throw new Error('No se puede borrar ' + quien + ': tiene ' +
    uso.map(u => u.cuantos + ' ' + u.que).join(', ') +
    '. Borrarlo dejaría esos registros sin dueño.');
}

api.usoDeCliente = (token, id) => {
  exigir(token);
  return usoDe([
    ['cotización(es)', 'cotizaciones', 'id_cliente', id],
    ['proyecto(s)', 'proyectos', 'id_cliente', id],
    ['reporte(s)', 'reportes', 'id_cliente', id],
    ['salida(s) de almacén', 'salidas', 'id_cliente', id],
    ['entrada(s) de almacén', 'entradas', 'id_cliente', id],
    ['dirección(es)', 'direcciones', 'id_cliente', id]
  ]);
};
api.eliminarCliente = (token, id) => {
  exigir(token);
  frenaBorrado(api.usoDeCliente(token, id), 'este cliente');
  db.prepare('DELETE FROM clientes WHERE id=?').run(id);
  return { id, eliminado: true };
};
api.crearDireccion = (token, d) => {
  exigir(token);
  const id = siguienteId('direccion');
  db.prepare('INSERT INTO direcciones(id,id_cliente,etiqueta,direccion,notas,fecha_alta) VALUES(?,?,?,?,?,?)').run(id, d.idCliente, d.etiqueta || '', d.direccion || '', d.notas || '', hoy());
  return { id, direccion: { id, etiqueta: d.etiqueta || '', direccion: d.direccion || '' } };
};
api.eliminarDireccion = (token, id) => { exigir(token); db.prepare('DELETE FROM direcciones WHERE id=?').run(id); return { id, eliminado: true }; };

/* ===================== PROVEEDORES ===================== */
api.getDatosProveedores = (token) => {
  exigir(token);
  const proveedores = db.prepare('SELECT * FROM proveedores ORDER BY rowid DESC').all()
    .map(p => ({ id: p.id, nombre: p.nombre, tipo: p.tipo, contacto: p.contacto, telefono: p.telefono, correo: p.correo, direccion: p.direccion, notas: p.notas }));
  return { url: '', proveedores };
};
api.crearProveedor = (token, d) => {
  exigir(token);
  const id = siguienteId('proveedor');
  db.prepare('INSERT INTO proveedores(id,nombre,tipo,contacto,telefono,correo,direccion,fecha_alta,notas) VALUES(?,?,?,?,?,?,?,?,?)').run(id, d.nombre, d.tipo, d.contacto || '', d.telefono || '', d.correo || '', d.direccion || '', hoy(), d.notas || '');
  return { id, proveedor: { id, nombre: d.nombre, tipo: d.tipo, contacto: d.contacto || '', telefono: d.telefono || '', correo: d.correo || '', direccion: d.direccion || '' } };
};
api.actualizarProveedor = (token, id, d) => {
  exigir(token);
  db.prepare('UPDATE proveedores SET nombre=?,tipo=?,contacto=?,telefono=?,correo=?,direccion=?,notas=? WHERE id=?')
    .run(d.nombre, d.tipo, d.contacto || '', d.telefono || '', d.correo || '', d.direccion || '', d.notas || '', id);
  return { id, proveedor: { id, nombre: d.nombre, tipo: d.tipo, contacto: d.contacto || '', telefono: d.telefono || '', correo: d.correo || '', direccion: d.direccion || '' } };
};
api.usoDeProveedor = (token, id) => {
  exigir(token);
  return usoDe([['entrada(s) de almacén', 'entradas', 'id_proveedor', id]]);
};
api.eliminarProveedor = (token, id) => {
  exigir(token);
  frenaBorrado(api.usoDeProveedor(token, id), 'este proveedor');
  db.prepare('DELETE FROM proveedores WHERE id=?').run(id);
  return { id, eliminado: true };
};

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

/* ===================== PRODUCTOS ===================== */
/* REGLA DE PRECIO (Fase 1): el costo manda.
 *   - Si el producto tiene precio de lista capturado, ESE gana.
 *   - Si no, el precio sale de costo x (1 + margen/100).
 * Así funcionan los dos casos: el producto con precio negociado y el que
 * solo tiene costo de proveedor. */
const redondea = (n, d = 2) => Math.round(Number(n) * Math.pow(10, d)) / Math.pow(10, d);

function margenDe(m) {
  if (m.margen_pct !== null && m.margen_pct !== undefined) return Number(m.margen_pct);
  if (m.costo > 0 && m.precio_venta > 0) return redondea((m.precio_venta - m.costo) * 100 / m.costo, 1);
  return null;
}
function precioDe(m) {
  if (m.precio_venta > 0) return redondea(m.precio_venta);
  const mg = margenDe(m);
  if (m.costo > 0 && mg !== null) return redondea(m.costo * (1 + mg / 100));
  return 0;
}
function mapProducto(m) {
  return {
    id: m.id, codigo: m.codigo, nombre: m.nombre, categoria: m.categoria, unidad: m.unidad,
    stockMin: m.stock_min, stock: m.es_servicio ? 0 : stockDe(m.id), notas: m.notas,
    costo: m.costo || 0, precioVenta: m.precio_venta || 0, claveSat: m.clave_sat || '', marca: m.tipo_almacen || '', modelo: m.id_cliente || '',
    margenPct: margenDe(m), precio: precioDe(m), esServicio: !!m.es_servicio
  };
}

/* Bitácora de costos: se agrega un renglón cada vez que el costo cambia.
 * Nunca se modifica el anterior — sin esto no se puede explicar por qué una
 * cotización de hoy salió distinta a la del mes pasado. */
function registrarCosto(idMaterial, costo, idUsuario, origen) {
  if (!(costo > 0)) return;
  const ult = db.prepare('SELECT costo FROM historial_costos WHERE id_material=? ORDER BY id DESC LIMIT 1').get(idMaterial);
  if (ult && Number(ult.costo) === Number(costo)) return;   // mismo costo, no duplicar
  db.prepare('INSERT INTO historial_costos(id,fecha,id_material,costo,origen,usuario) VALUES(?,?,?,?,?,?)')
    .run(siguienteId('costo'), _ahoraMx(),
         idMaterial, Number(costo), origen || 'Catálogo', idUsuario || '');
}

/* Normaliza lo que llega del formulario. Campo vacío = null, no cero:
 * un margen sin capturar no es lo mismo que un margen de 0%. */
function numOpc(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? null : n;
}

api.getDatosProductos = (token) => {
  exigir(token);
  const productos = db.prepare('SELECT * FROM materiales ORDER BY rowid DESC').all().map(mapProducto);
  return {
    url: '', productos,
    categorias: db.prepare('SELECT nombre FROM categorias').all().map(r => r.nombre),
    unidades: db.prepare('SELECT nombre FROM unidades').all().map(r => r.nombre)
  };
};
/* catalogo-tipo-v1 */
/* unidades-homogeneas-v1: unidad y clave SAT homogéneas */
try { db.exec('ALTER TABLE unidades ADD COLUMN clave_sat TEXT'); } catch (e) { /* ya existe */ }
const _UNIDADES_BASE = [["PIEZA","H87"],["SERVICIO","E48"],["LOTE","XLT"],["BOBINA","XBB"],["METRO LINEAL","LM"],["CAJA","XBX"],["JUEGO","SET"],["ROLLO","XRO"],["BOLSA","XBG"]];
_UNIDADES_BASE.forEach(([n, k]) => {
  db.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)').run(n);
  db.prepare("UPDATE unidades SET clave_sat=? WHERE nombre=? AND COALESCE(clave_sat,'')=''").run(k, n);
});
db.prepare("DELETE FROM unidades WHERE nombre<>upper(nombre) AND upper(nombre) IN (SELECT nombre FROM unidades)").run();
const _ALIAS_UNI = {"PZA":"PIEZA","PZ":"PIEZA","PZAS":"PIEZA","PIEZAS":"PIEZA","SERV":"SERVICIO","SERVICIOS":"SERVICIO","MTS":"METRO LINEAL","MT":"METRO LINEAL","M":"METRO LINEAL","METRO":"METRO LINEAL","METROS":"METRO LINEAL","LOTES":"LOTE","BOBINAS":"BOBINA","CAJAS":"CAJA","JUEGOS":"JUEGO","ROLLOS":"ROLLO","BOLSAS":"BOLSA"};
function _limpiaSat(s) { return String(s == null ? '' : s).replace(/[\u200B-\u200D\u2060\uFEFF\s]/g, ''); }
function _unidadCanon(u) {
  const k = String(u || '').trim().replace(/\.$/, '').toUpperCase(); if (!k) return '';
  const w = _ALIAS_UNI[k] || k;
  const r = db.prepare('SELECT nombre FROM unidades WHERE upper(nombre)=? ORDER BY (nombre=upper(nombre)) DESC').get(w);
  return r ? r.nombre : '';
}
/* unidad y clave SAT de una partida: si está ligada a un producto, MANDA el catálogo */
function _catUS(idMaterial, unidad, claveSat) {
  let uni = _unidadCanon(unidad) || String(unidad || '').trim(), sat = _limpiaSat(claveSat);
  if (idMaterial) {
    const m = db.prepare('SELECT unidad,clave_sat FROM materiales WHERE id=?').get(idMaterial);
    if (m) { const c = _unidadCanon(m.unidad); if (c) uni = c; const s = _limpiaSat(m.clave_sat); if (s) sat = s; }
  }
  return { unidad: uni || 'PIEZA', claveSat: sat };
}
function _validaProducto(d, id) {
  d = Object.assign({}, d || {});
  let serv = d.esServicio;
  if ((serv === undefined || serv === null || serv === '') && id) { const r = db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(id); if (r) serv = !!r.es_servicio; }
  if (serv === undefined || serv === null || serv === '') return d;  /* el tipo lo exige crearProducto */
  serv = (serv === true || serv === 1 || serv === '1' || serv === 'true');
  let uni = _unidadCanon(d.unidad);
  if (!uni && serv) uni = _unidadCanon('SERVICIO');
  if (!uni) throw new Error('Elige la unidad de la lista (ahí está su clave SAT de unidad).');
  const sat = _limpiaSat(d.claveSat);
  if (!serv && !/^\d{8}$/.test(sat)) throw new Error('La clave SAT es obligatoria en materiales (8 dígitos).');
  if (serv && sat && !/^\d{8}$/.test(sat)) throw new Error('La clave SAT debe tener 8 dígitos.');
  d.unidad = uni; d.claveSat = sat; return d;
}
api.crearProducto = (token, d) => {
  d = _validaProducto(d, null);
  const u = exigir(token);
  if (d.esServicio === undefined || d.esServicio === null || d.esServicio === '') throw new Error('Indica si es Material o Servicio.');
  const id = siguienteId('material');
  const costo = numOpc(d.costo), precio = numOpc(d.precioVenta), margen = numOpc(d.margenPct);
  db.prepare(`INSERT INTO materiales(id,codigo,nombre,categoria,unidad,stock_min,notas,
                costo,precio_venta,clave_sat,margen_pct) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, d.codigo || '', d.nombre, d.categoria || '', d.unidad || '',
         Number(d.stockMin) || 0, d.notas || '', costo, precio, d.claveSat || '', margen);
  db.prepare('UPDATE materiales SET es_servicio=? WHERE id=?').run(d.esServicio ? 1 : 0, id);
  /* catalogo-marca-modelo-v1: marca y modelo (en la tabla se llaman tipo_almacen e id_cliente) */
  if (d.marca !== undefined || d.modelo !== undefined) db.prepare('UPDATE materiales SET tipo_almacen=?, id_cliente=? WHERE id=?').run(String(d.marca || '').trim(), String(d.modelo || '').trim(), id);
  registrarCosto(id, costo, u.id, 'Alta de producto');
  return { id, producto: mapProducto(db.prepare('SELECT * FROM materiales WHERE id=?').get(id)) };
};
api.actualizarProducto = (token, id, d) => {
  d = _validaProducto(d, id);
  const u = exigir(token);
  const antes = db.prepare('SELECT costo FROM materiales WHERE id=?').get(id);
  const costo = numOpc(d.costo), precio = numOpc(d.precioVenta), margen = numOpc(d.margenPct);
  db.prepare(`UPDATE materiales SET codigo=?,nombre=?,categoria=?,unidad=?,stock_min=?,notas=?,
                costo=?,precio_venta=?,clave_sat=?,margen_pct=? WHERE id=?`)
    .run(d.codigo || '', d.nombre, d.categoria || '', d.unidad || '', Number(d.stockMin) || 0,
         d.notas || '', costo, precio, d.claveSat || '', margen, id);
  if (d.esServicio !== undefined) db.prepare('UPDATE materiales SET es_servicio=? WHERE id=?').run(d.esServicio ? 1 : 0, id);
  if (d.marca !== undefined || d.modelo !== undefined) db.prepare('UPDATE materiales SET tipo_almacen=?, id_cliente=? WHERE id=?').run(String(d.marca || '').trim(), String(d.modelo || '').trim(), id);
  if (antes && Number(antes.costo || 0) !== Number(costo || 0)) registrarCosto(id, costo, u.id, 'Cambio en catálogo');
  return { id, producto: mapProducto(db.prepare('SELECT * FROM materiales WHERE id=?').get(id)) };
};
/* Utilidad en bloque. No es un margen global escondido: escribe el valor en
 * cada producto, uno por uno, y después cada quien se edita por separado.
 * Por omisión solo toca los que NO tienen utilidad capturada, para no pisar
 * los márgenes reales que ya venían de la hoja. */
function filtroMargen(f) {
  let where = ' WHERE 1=1';
  const args = [];
  if (f && f.categoria) { where += ' AND categoria=?'; args.push(f.categoria); }
  if (f && f.soloSinUtilidad) where += ' AND margen_pct IS NULL';
  if (f && f.soloConCosto) where += ' AND costo > 0';
  return { where, args };
}
api.contarMargen = (token, filtro) => {
  exigir(token);
  const { where, args } = filtroMargen(filtro);
  return db.prepare('SELECT COUNT(*) c FROM materiales' + where).get(...args).c;
};
api.aplicarMargen = (token, filtro) => {
  exigir(token);
  const margen = numOpc(filtro && filtro.margenPct);
  if (margen === null) throw new Error('Captura el porcentaje de utilidad.');
  if (margen < -100) throw new Error('La utilidad no puede ser menor a -100%.');
  const { where, args } = filtroMargen(filtro);
  const r = db.prepare('UPDATE materiales SET margen_pct=?' + where).run(margen, ...args);
  return {
    actualizados: r.changes,
    productos: db.prepare('SELECT * FROM materiales ORDER BY rowid DESC').all().map(mapProducto)
  };
};
api.getHistorialCostos = (token, idMaterial) => {
  exigir(token);
  return db.prepare('SELECT id,fecha,costo,origen,usuario FROM historial_costos WHERE id_material=? ORDER BY id DESC LIMIT 20')
    .all(idMaterial);
};
api.eliminarProducto = (token, id) => { exigir(token); db.prepare('DELETE FROM materiales WHERE id=?').run(id); return { id, eliminado: true }; };
api.agregarCategoria = (token, nombre) => { exigir(token); db.prepare('INSERT OR IGNORE INTO categorias(nombre) VALUES(?)').run(String(nombre).trim()); return String(nombre).trim(); };
api.agregarUnidad = (token, nombre, claveSat) => {
  const u = exigir(token);
  if (!(u.accesos && u.accesos.personal)) throw new Error('Solo el administrador puede dar de alta una unidad nueva (necesita su clave SAT).');
  const n = String(nombre || '').trim().toUpperCase(), k = String(claveSat || '').trim().toUpperCase();
  if (!n) throw new Error('Escribe el nombre de la unidad.');
  if (!/^[A-Z0-9]{2,3}$/.test(k)) throw new Error('La clave SAT de la unidad lleva 2 o 3 caracteres (ej. H87, E48, LM).');
  db.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)').run(n);
  db.prepare("UPDATE unidades SET clave_sat=? WHERE nombre=? AND COALESCE(clave_sat,'')=''").run(k, n);
  return n;
};

/* ===================== COTIZACIONES ===================== */
/* Estructura: cotización → bloques con nombre → partidas.
 * Partida de tipo 'material' viene del catálogo y trae su costo.
 * Partida de tipo 'servicio' es mano de obra: precio y costo capturados
 * a mano. Ese costo es lo que hace que la utilidad sea NETA y no inflada. */
const ESTATUS_COT = ['Borrador', 'Enviada', 'Autorizada', 'Rechazada'];

function totalesDe(bloques) {
  let subtotal = 0, costo = 0;
  (bloques || []).forEach(b => (b.partidas || []).forEach(p => {
    const cant = Number(p.cantidad) || 0;
    subtotal += cant * (Number(p.precio) || 0);
    costo += cant * (Number(p.costo) || 0);
  }));
  return { subtotal: redondea(subtotal), costo: redondea(costo), utilidad: redondea(subtotal - costo) };
}

/* Muestra cuál sería el siguiente folio SIN emitirlo. Emitirlo aquí quemaría
   un número cada vez que alguien abre la pantalla sin guardar nada. */
function siguienteFolioCot() {
  const c = CONVENCIONES.cotizacion;
  let max = 0;
  for (const r of db.prepare('SELECT id FROM cotizaciones').all()) {
    const n = parseInt(String(r.id).replace(c.prefijo, ''), 10);
    if (!isNaN(n) && n > max) max = n;
  }
  const marca = db.prepare("SELECT maximo FROM folios_maximos WHERE concepto='cotizacion'").get();
  if (marca && marca.maximo > max) max = marca.maximo;
  return c.prefijo + String(max + 1).padStart(c.ancho, '0');
}

api.getDatosCotizacion = (token) => {
  exigir(token);
  /* 'productos' usa los nombres de campo que espera la pantalla de cotización
     (marca, modelo, descripcion, precioVenta). 'materiales' queda por si otra
     pantalla lo pide con los nombres del catálogo. */
  const productos = db.prepare('SELECT * FROM materiales ORDER BY nombre').all().map(m => {
    const x = mapProducto(m);
    return { id: x.id, marca: m.tipo_almacen || '', modelo: m.id_cliente || '',
             descripcion: x.nombre, unidad: x.unidad, precioVenta: x.precio,
             costo: x.costo, claveSat: x.claveSat, esServicio: !!x.esServicio };
  });
  return {
    url: '',
    folio: siguienteFolioCot(),
    productos,
    unidades: db.prepare('SELECT nombre, clave_sat claveSat FROM unidades ORDER BY nombre').all(),
    clientes: db.prepare('SELECT id,nombre,contacto atencion,correo,direccion FROM clientes ORDER BY nombre').all(),
    /* marca y modelo salen de las columnas que la hoja traía mal etiquetadas
       como tipo_almacen e id_cliente: en realidad son marca y modelo. */
    materiales: db.prepare('SELECT * FROM materiales ORDER BY nombre').all().map(m => {
      const x = mapProducto(m);
      return { id: x.id, nombre: x.nombre, unidad: x.unidad, costo: x.costo,
               precio: x.precio, claveSat: x.claveSat, margenPct: x.margenPct,
               marca: m.tipo_almacen || '', modelo: m.id_cliente || '' };
    }),
    bloques: db.prepare('SELECT nombre FROM bloques ORDER BY nombre').all().map(r => r.nombre),
    condiciones: condicionesActuales(),
    estatus: ESTATUS_COT
  };
};

api.agregarBloque = (token, nombre) => {
  exigir(token);
  const n = String(nombre || '').trim();
  if (!n) throw new Error('Escribe el nombre del bloque.');
  db.prepare('INSERT OR IGNORE INTO bloques(nombre) VALUES(?)').run(n);
  return n;
};

api.listarCotizaciones = (token, filtro) => {
  const uL = exigir(token); const adminL = !!uL.accesos.personal;
  let sql = `SELECT id,fecha,cliente,descripcion,subtotal,total,costo,utilidad,estatus
             FROM cotizaciones WHERE 1=1`;
  const args = [];
  if (filtro && filtro.estatus) { if (filtro.estatus === 'Cancelada' && !adminL) return []; sql += ' AND estatus=?'; args.push(filtro.estatus); }
  else if (!(filtro && filtro.incluirCanceladas && adminL)) sql += " AND COALESCE(estatus,'')<>'Cancelada'";
  if (filtro && filtro.idCliente) { sql += ' AND id_cliente=?'; args.push(filtro.idCliente); }
  sql += ' ORDER BY id DESC LIMIT 1000';
  return db.prepare(sql).all(...args).map(c => ({
    ...c, utilidadPct: c.subtotal > 0 ? redondea(c.utilidad * 100 / c.subtotal, 1) : null
  }));
};

/* cotizacion-moneda-v2 */
try { db.exec("ALTER TABLE cotizaciones ADD COLUMN moneda TEXT DEFAULT 'MXN'"); } catch (e) { /* ya existe */ }
try { db.exec("ALTER TABLE cotizaciones ADD COLUMN tipo_cambio REAL DEFAULT 1"); } catch (e) { /* ya existe */ }
function _monedaProy(idProyecto) { const r = db.prepare("SELECT moneda FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY id LIMIT 1").get(idProyecto); return (r && r.moneda === 'USD') ? 'USD' : 'MXN'; }
api.getCotizacion = (token, id) => {
  exigir(token);
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(id);
  if (!c) throw new Error('No encontré la cotización ' + id);
  const partidas = db.prepare('SELECT * FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(id);
  const bloques = [];
  partidas.forEach(p => {
    let b = bloques.find(x => x.nombre === p.bloque);
    if (!b) { b = { nombre: p.bloque, partidas: [] }; bloques.push(b); }
    b.partidas.push({
      id: p.id, tipo: p.tipo, idMaterial: p.id_material, marca: p.marca, modelo: p.modelo,
      esServicio: !!(p.id_material && (db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(p.id_material) || {}).es_servicio),
      descripcion: p.descripcion, unidad: _catUS(p.id_material, p.unidad, p.clave_sat).unidad, cantidad: p.cantidad,
      precio: p.precio, costo: p.costo, claveSat: _catUS(p.id_material, p.unidad, p.clave_sat).claveSat
    });
  });
  return { ...c, utilidadPct: c.subtotal > 0 ? redondea(c.utilidad * 100 / c.subtotal, 1) : null, bloques };
};

/* Guarda una cotización nueva o reemplaza las partidas de una existente.
 * Las partidas se reescriben completas: es más simple y más seguro que
 * intentar casar renglón por renglón desde el navegador. */
api.guardarCotizacion = (token, d) => {
  const u = exigir(token);
  const bloques = (d.bloques || []).filter(b => (b.partidas || []).length);
  if (!bloques.length) throw new Error('La cotización no tiene ni una partida.');
  if (!d.cliente && !d.idCliente) throw new Error('Falta el cliente.');
  /* cotizacion-moneda-v2: en dólares el tipo de cambio estimado es obligatorio */
  const _cu = !!(d.condiciones && /usd/i.test(String(d.condiciones.codigoMoneda || '')));
  const _tc = _cu ? Number(d.condiciones.tipoCambio) : 1;
  if (_cu && !(_tc > 0)) throw new Error('Captura el tipo de cambio estimado de la cotización en dólares.');

  const t = totalesDe(bloques);
  const ivaPct = d.ivaPct === undefined || d.ivaPct === null || d.ivaPct === '' ? 16 : Number(d.ivaPct);
  const iva = redondea(t.subtotal * ivaPct / 100);
  /* La pantalla permite escribir un cliente que no existe todavía. */
  if (!d.idCliente && d.clienteNuevo && d.cliente) {
    const nuevo = clienteIgual(d.cliente) || api.crearCliente(token, { nombre: d.cliente, tipo: 'Comercial', contacto: d.atencion || '' });
    d.idCliente = nuevo.id;
  }
  const esNueva = !d.id;
  const id = d.id || siguienteId('cotizacion');
  /* Las condiciones se congelan con la cotización. */
  const condicionesJSON = JSON.stringify(d.condiciones || condicionesActuales());
  const hoyStr = hoy();
  const nomCliente = d.cliente || (db.prepare('SELECT nombre FROM clientes WHERE id=?').get(d.idCliente) || {}).nombre || '';
  const titulo = (id + ' ' + nomCliente + ' ' + (d.descripcion || '')).toUpperCase().trim();

  const guardar = db.transaction(() => {
    if (esNueva) {
      db.prepare(`INSERT INTO cotizaciones(id,fecha,id_cliente,cliente,ciudad,atencion,descripcion,titulo,
                    subtotal,iva,total,costo,utilidad,iva_pct,notas,estatus,creado_por,fecha_alta,condiciones)
                  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, d.fecha || hoyStr, d.idCliente || '', nomCliente, d.ciudad || '', d.atencion || '',
             d.descripcion || '', titulo, t.subtotal, iva, redondea(t.subtotal + iva), t.costo,
             t.utilidad, ivaPct, d.notas || '', d.estatus || 'Borrador', u.id, hoyStr, condicionesJSON);
    } else {
      const prev = db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id);
      if (!prev) throw new Error('No encontré la cotización ' + id);
      db.prepare(`UPDATE cotizaciones SET fecha=?,id_cliente=?,cliente=?,ciudad=?,atencion=?,descripcion=?,
                    titulo=?,subtotal=?,iva=?,total=?,costo=?,utilidad=?,iva_pct=?,notas=?,estatus=?,condiciones=COALESCE(?,condiciones) WHERE id=?`)
        .run(d.fecha || hoyStr, d.idCliente || '', nomCliente, d.ciudad || '', d.atencion || '',
             d.descripcion || '', titulo, t.subtotal, iva, redondea(t.subtotal + iva), t.costo,
             t.utilidad, ivaPct, d.notas || '', prev.estatus === 'Autorizada' ? 'Autorizada' : (d.estatus || prev.estatus), d.condiciones ? condicionesJSON : null, id);
      db.prepare('DELETE FROM cotizacion_partidas WHERE id_cotizacion=?').run(id);
    }

    const ins = db.prepare(`INSERT INTO cotizacion_partidas(id,id_cotizacion,bloque,orden,tipo,id_material,
                              marca,modelo,descripcion,unidad,cantidad,precio,costo,importe,clave_sat)
                            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    let n = 0;
    bloques.forEach(b => {
      db.prepare('INSERT OR IGNORE INTO bloques(nombre) VALUES(?)').run(b.nombre || 'Sin bloque');
      (b.partidas || []).forEach(p => {
        n++;
        const cant = Number(p.cantidad) || 0, precio = Number(p.precio) || 0;
        ins.run(id + '-' + n, id, b.nombre || 'Sin bloque', n, p.tipo || 'material',
                p.idMaterial || '', p.marca || '', p.modelo || '', p.descripcion || '',
                _catUS(p.idMaterial, p.unidad, p.claveSat).unidad, cant, precio, Number(p.costo) || 0,
                redondea(cant * precio), _catUS(p.idMaterial, p.unidad, p.claveSat).claveSat);
        // el costo del día queda en la bitácora, ligado a esta cotización
        if (p.idMaterial && Number(p.costo) > 0) registrarCosto(p.idMaterial, Number(p.costo), u.id, 'Cotización ' + id);
      });
    });
  });
  guardar();
  /* cotizacion-moneda-v2: moneda y tipo de cambio estimado de esta cotización */
  if (d.condiciones) db.prepare('UPDATE cotizaciones SET moneda=?, tipo_cambio=? WHERE id=?').run(_cu ? 'USD' : 'MXN', _tc, id);
  return api.getCotizacion(token, id);
};

/* La pantalla llama crearCotizacion; es la misma operación que guardar.
   d.generar viene del botón "Guardar y enviar". */
api.crearCotizacion = (token, d) => {
  const r = api.guardarCotizacion(token, Object.assign({}, d, { estatus: d && d.generar ? 'Enviada' : (d && d.estatus) || undefined }));
  return Object.assign({ folio: r.id }, r);
};

/* ---- Condiciones comerciales ---- */
function condicionesActuales() {
  const o = {};
  db.prepare('SELECT clave,valor FROM configuracion').all().forEach(r => { o[r.clave] = r.valor; });
  return o;
}
api.getConfiguracion = (token) => { exigir(token); return condicionesActuales(); };
api.setConfiguracion = (token, obj) => {
  exigir(token);
  const ins = db.prepare(`INSERT INTO configuracion(clave,valor) VALUES(?,?)
                          ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor`);
  db.transaction(() => { Object.entries(obj || {}).forEach(([k, v]) => ins.run(k, String(v == null ? '' : v))); })();
  return condicionesActuales();
};

/* ---- Excel sobre la plantilla real ----
 * El generador es Python (openpyxl) porque es lo único que rellena la
 * plantilla conservando logo, imágenes, celdas combinadas y formato de
 * impresión. server.js solo le pasa los datos y le pide el archivo. */
const DIR_COT = storage.rutaLocal('cotizaciones');   /* fase2-storage-v1 */
/* aplicar-cotizador-mejoras */
/* aplicar-cotizador-uso-diario */
api.exportarCotizacion = (token, id, formato) => _enColaDocs(async () => {   /* fase2-async-v1 */
  const u = exigir(token);
  const c = api.getCotizacion(token, id);
  await storage.asegurarCarpeta('cotizaciones');   /* fase2-storage-v1 */

  const plantilla = path.join(__dirname, 'plantilla-cotizacion.xlsx');
  if (!fs.existsSync(plantilla)) throw new Error('Falta plantilla-cotizacion.xlsx en /root/orange-local/');

  const cond = c.condiciones ? JSON.parse(c.condiciones) : condicionesActuales();
  // Si nadie configuró quién elabora, va quien está generando el archivo:
  // el documento no debe salir con el renglón en blanco.
  if (!cond.elaboro) cond.elaboro = u.nombre;
  const datos = {
    id: c.id, fecha: c.fecha, ciudad: c.ciudad, cliente: c.cliente, atencion: c.atencion,
    descripcion: c.descripcion, ivaPct: c.iva_pct, moneda: c.moneda || 'MXN', plantilla,
    condiciones: cond, notasProyecto: cond.notasProyecto, notas: c.notas || '' /* cotizacion-notas-v1 */, bloques: c.bloques
  };
  const kTmp = storage.clave('cotizaciones', '.' + c.id + '.json'), tmp = storage.rutaLocal(kTmp);
  const salida = _ruta('cotizaciones', c.id + '.xlsx');
  await storage.guardarArchivo(kTmp, JSON.stringify(datos), { encoding: 'utf8' });
  try {
    await execFileP('python3', [path.join(__dirname, 'generar-cotizacion.py'), tmp, salida],
                 { encoding: 'utf8', timeout: 60000 });
  } catch (e) {
    throw new Error('No se pudo generar el Excel: ' + String(e.stderr || e.message).slice(0, 400));
  } finally { await storage.eliminarArchivo(kTmp); }

  db.prepare('UPDATE cotizaciones SET ruta_archivo=?, fecha_generado=? WHERE id=?')
    .run(salida, _ahoraMx(), c.id);
  if (formato === 'pdf') {
    /* PDF: se convierte el mismo Excel con LibreOffice, así sale idéntico a la plantilla. */
    const kPdf = storage.clave('cotizaciones', c.id + '.pdf');
    try {
      await storage.eliminarArchivo(kPdf);
      await execFileP('soffice', ['-env:UserInstallation=file://' + path.join(DIR_COT, '.lo'), '--headless', '--convert-to', 'pdf', '--outdir', DIR_COT, salida],
                   { encoding: 'utf8', timeout: 120000 });
      if (!(await storage.existeArchivo(kPdf))) throw new Error('LibreOffice no generó el PDF');
      try { await execFileP('python3', [path.join(__dirname, 'enlace-pdf.py'), storage.rutaLocal(kPdf)], { encoding: 'utf8', timeout: 30000 }); } catch (e) { /* sin enlace, el PDF sirve igual */ }
    } catch (e) {
      throw new Error('No se pudo generar el PDF (¿está instalado LibreOffice?): ' + String(e.stderr || e.message).slice(0, 300));
    }
    return { id: c.id, url: '/descargar/cotizacion/' + encodeURIComponent(c.id) + '.pdf' };
  }
  return { id: c.id, url: '/descargar/cotizacion/' + encodeURIComponent(c.id) + '.xlsx' };
});

/* ═══ proyecto-carpeta-nas-v1: carpeta del proyecto en el NAS (30/11/2026) ═══
   OPERACION del NAS está montada en el contenedor en /mnt/operacion (Proxmox: /mnt/nas-operacion → mp0).
   Reglas de Rodolfo:
     · Cada cliente es una carpeta en "01 Orange Domotics Operaciones".
     · Si el cliente tiene PROYECTOS, el proyecto nuevo va adentro; si no, va suelto en la carpeta del cliente.
     · Nombre: consecutivo del cliente + ". " + descripción  (22. AUTOMATIZACION DE ILUMINACION LAS CALZADAS).
     · Cliente nuevo: se crea su carpeta y adentro "01. DESCRIPCIÓN".
     · Adentro: 01 COTIZACION (PDF y Excel de las cotizaciones autorizadas) · 02 PROYECTO · 03 COMPRAS · 04 SALIDAS · 05 FACTURAS.
     · La 1a vez de cada cliente se pregunta cuál es su carpeta y se guarda en clientes.carpeta_nas.
   Seguridad: si /mnt/operacion no es un montaje real, NO se crea nada (no se llena el disco del servidor). */
/* fase2-storage-v1: el montaje y la base del NAS se definen en lib/storage.js (misma variable OD_NAS_MONTAJE, mismo
   valor por omisión). Aquí todo se maneja con claves 'nas/<ruta relativa>'; carpeta_nas en la BD sigue siendo la ruta relativa. */
const NAS_MONTAJE = storage.NAS_MONTAJE;
const _nasK = rel => storage.clave('nas', rel);
const _nasRel = k => String(k).replace(/^nas(\/|$)/, '');
const NAS_WIN = process.env.OD_NAS_WIN || '\\\\192.168.88.69\\NAS.ORANGE\\OPERACION\\01 Orange Domotics Operaciones';
const NAS_SUBS = ['01 COTIZACION', '02 REPORTES', '03 COMPRAS', '04 SALIDAS', '05 FACTURAS'];   /* proyecto-carpeta-nas-reportes-v1: antes 02 PROYECTO */
function _nasMigra02(kRaiz) {   /* 02 PROYECTO → 02 REPORTES en las carpetas que ya existían */
  try {
    const vieja = storage.clave(kRaiz, '02 PROYECTO'), nueva = storage.clave(kRaiz, '02 REPORTES');
    if (storage.existeArchivoSync(vieja) && !storage.existeArchivoSync(nueva)) { storage.moverSync(vieja, nueva); console.log('[carpeta-nas] 02 PROYECTO → 02 REPORTES en', _nasRel(kRaiz)); }
  } catch (e) { console.error('[carpeta-nas] renombrar 02:', e.message); }
}
(function nasColumnas() {
  for (const t of ['clientes', 'proyectos']) {
    try {
      const cols = db.prepare('PRAGMA table_info(' + t + ')').all().map(c => c.name);
      if (cols.indexOf('carpeta_nas') < 0) db.prepare('ALTER TABLE ' + t + ' ADD COLUMN carpeta_nas TEXT').run();
    } catch (e) { console.error('[carpeta-nas] columna en ' + t + ':', e.message); }
  }
})();
/* proyecto-carpeta-nas-permisos-v1: lo que crea el sistema queda abierto a todos los usuarios del NAS
   (fase2-storage-v1: ahora con { abierta: true } / { abierto: true } en las funciones de storage). */
function _nasMontado() { return storage.nasMontado(); }
function _nasExige() { if (!_nasMontado()) throw new Error('El NAS no está disponible en este momento (no se ve la carpeta de Operaciones). El proyecto no se afecta; intenta de nuevo más tarde.'); }
function _nasLimpio(s, max) {
  let t = String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (max) t = t.slice(0, max).trim();
  return t.replace(/[. ]+$/, '');
}
function _nasNorm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\b(ING|LIC|ARQ|DR|DRA|SR|SRA|SRES|CP|C P|MTRO|MTRA|SA|DE CV|CV|S A|SAPI|SC)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
/* Nombre sugerido para una carpeta de cliente nueva, al estilo de las que ya hay: "ING. DANIEL DOMINGUEZ" → "Daniel Dominguez" */
function _nasTitulo(s) {
  const t = String(s || '').replace(/^\s*((ING|LIC|ARQ|DR|DRA|SR|SRA|C\.?\s?P|MTRO|MTRA)\.?\s+)+/i, '').trim();
  const chicas = ['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'E'];
  return _nasLimpio(t.split(/\s+/).map((w, i) => {
    const W = w.toUpperCase();
    if (i > 0 && chicas.indexOf(W) >= 0) return W.toLowerCase();
    return W.charAt(0) + W.slice(1).toLowerCase();
  }).join(' '), 80);
}
function _nasDirs(kDir) {
  try {
    return storage.listarSync(kDir, { soloCarpetas: true }).filter(n => !/^[@#.~_$]/.test(n));
  } catch (e) { return []; }
}
function _nasDestinoCliente(carpetaCliente) {
  const dir = _nasK(carpetaCliente);
  const subs = _nasDirs(dir);
  const pro = subs.find(n => n.toUpperCase() === 'PROYECTOS');
  const cue = subs.find(n => n.toUpperCase() === 'CUENTAS');
  const dest = pro ? storage.clave(dir, pro) : dir;
  let ultimo = 0;
  _nasDirs(dest).forEach(n => { const m = n.match(/^\s*(\d{1,4})\s*[.\-)]/); if (m) ultimo = Math.max(ultimo, parseInt(m[1], 10)); });
  return { dir, dest, relDest: _nasRel(dest), tieneProyectos: !!pro, tieneCuentas: !!cue, ultimo };
}
function _nasConsec(n) { return n < 10 ? '0' + n : String(n); }
function _nasRutaWin(rel) { return NAS_WIN + (rel ? '\\' + rel.split(path.sep).join('\\') : ''); }
function _nasProyDe(ref) {
  let idP = ref;
  if (/^COT-/i.test(String(ref || ''))) {
    const c = db.prepare('SELECT id_proyecto FROM cotizaciones WHERE id=?').get(ref);
    idP = c && c.id_proyecto;
    if (!idP) throw new Error('La cotización ' + ref + ' no tiene proyecto.');
  }
  const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idP);
  if (!p) throw new Error('No encontré el proyecto ' + idP);
  const cli = p.id_cliente ? db.prepare('SELECT * FROM clientes WHERE id=?').get(p.id_cliente) : null;
  const cots = db.prepare("SELECT id, descripcion, cliente FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY fecha_alta, id").all(p.id);
  return { p, cli, cots };
}
function _nasDescripcion(p, cots) {
  const base = (cots[0] && cots[0].descripcion) || p.nombre || p.id;
  return _nasLimpio(String(base).toUpperCase(), 90) || p.id;
}
/* Guarda en 01 COTIZACION el PDF y el Excel de las cotizaciones autorizadas del proyecto que aún no estén. */
async function _nasCopiaCots(token, rel, cots) {   /* fase2-async-v1 */
  const dest = storage.clave('nas', rel, NAS_SUBS[0]);
  await storage.asegurarCarpeta(dest, { abierta: true });
  const hechos = [], fallas = [];
  for (const c of cots) {
    const yaEsta = (await storage.listar(dest)).some(n => n.toUpperCase().startsWith(c.id.toUpperCase() + ' ') || n.toUpperCase().startsWith(c.id.toUpperCase() + '.'));
    if (yaEsta) continue;
    try {
      await api.exportarCotizacion(token, c.id, 'pdf');      /* genera el Excel y el PDF en cotizaciones/ */
      const nom = _nasLimpio(c.id + ' ' + (c.descripcion || ''), 110);
      for (const ext of ['.pdf', '.xlsx']) {
        const src = storage.clave('cotizaciones', c.id + ext);
        if (await storage.existeArchivo(src)) await storage.copiarArchivo(src, storage.clave(dest, nom + ext), { abierto: true });
      }
      hechos.push(c.id);
    } catch (e) { fallas.push(c.id + ': ' + String(e.message || e).slice(0, 160)); }
  }
  return { hechos, fallas };
}
function _nasEstado(p) {
  const rel = p.carpeta_nas || '';
  const r = { proyecto: p.id, montado: _nasMontado(), carpeta: rel || null, rutaWin: rel ? _nasRutaWin(rel) : null, existe: false, subs: [] };
  if (rel && r.montado) {
    const k = _nasK(rel);
    r.existe = storage.existeArchivoSync(k);
    if (r.existe) _nasMigra02(k);
    if (r.existe) r.subs = NAS_SUBS.map(s => {
      let n = null;
      try { n = storage.listarSync(storage.clave(k, s)).filter(x => !/^[@#.~]/.test(x)).length; } catch (e) { n = null; }
      return { nombre: s, archivos: n };
    });
  }
  return r;
}
async function _nasCrea(token, p, cots, carpetaCliente, nombreProyecto, u) {   /* fase2-async-v1 */
  _nasExige();
  const cliDir = _nasLimpio(carpetaCliente, 80);
  if (!cliDir) throw new Error('Falta el nombre de la carpeta del cliente.');
  const kCli = _nasK(cliDir);
  if (storage.carpetaDe(kCli) !== 'nas') throw new Error('Nombre de carpeta de cliente no válido.');
  if (!(await storage.existeArchivo(kCli))) await storage.crearCarpeta(kCli, { abierta: true });
  const d = _nasDestinoCliente(cliDir);
  const desc = _nasLimpio(String(nombreProyecto || _nasDescripcion(p, cots)).toUpperCase().replace(/^\s*\d{1,4}\s*[.\-)]\s*/, ''), 90);
  if (!desc) throw new Error('Falta el nombre de la carpeta del proyecto.');
  const nombre = _nasConsec(d.ultimo + 1) + '. ' + desc;
  const kProy = storage.clave(d.dest, nombre);
  if (await storage.existeArchivo(kProy)) throw new Error('Ya existe la carpeta "' + nombre + '".');
  await storage.crearCarpeta(kProy, { abierta: true });
  for (const s of NAS_SUBS) await storage.asegurarCarpeta(storage.clave(kProy, s), { abierta: true });
  const rel = _nasRel(kProy);
  db.prepare('UPDATE proyectos SET carpeta_nas=? WHERE id=?').run(rel, p.id);
  if (p.id_cliente) db.prepare('UPDATE clientes SET carpeta_nas=? WHERE id=?').run(cliDir, p.id_cliente);
  const cop = await _nasCopiaCots(token, rel, cots);
  try { console.log('[carpeta-nas]', p.id, '→', rel, 'por', u && u.nombre); } catch (e) {}
  return Object.assign(_nasEstado(db.prepare('SELECT * FROM proyectos WHERE id=?').get(p.id)), { estado: 'creada', copiadas: cop.hechos, fallas: cop.fallas });
}
/* Al autorizar (o desde el proyecto): si ya tiene carpeta, solo guarda las cotizaciones que falten;
   si el cliente ya tiene carpeta conocida, crea la del proyecto sin preguntar; si no, regresa opciones. */
api.nasPreparar = async (token, ref) => {   /* fase2-async-v1 */
  const u = exigir(token);
  const { p, cli, cots } = _nasProyDe(ref);
  if (!_nasMontado()) return { estado: 'sinNas', proyecto: p.id };
  if (p.carpeta_nas && await storage.existeArchivo(_nasK(p.carpeta_nas))) {
    const cop = await _nasCopiaCots(token, p.carpeta_nas, cots);
    return Object.assign(_nasEstado(p), { estado: 'yaTiene', copiadas: cop.hechos, fallas: cop.fallas });
  }
  const nombreCli = (cli && cli.nombre) || p.cliente || '';
  const guardada = cli && cli.carpeta_nas;
  if (guardada && await storage.existeArchivo(_nasK(guardada))) return _nasCrea(token, p, cots, guardada, null, u);
  const todas = _nasDirs('nas');
  const objetivo = _nasNorm(nombreCli), tk = objetivo.split(' ').filter(x => x.length > 1);
  const opciones = todas.map(n => {
    const nn = _nasNorm(n), t2 = nn.split(' ').filter(x => x.length > 1);
    let sc = 0;
    if (nn && nn === objetivo) sc = 1;
    else if (tk.length && t2.length) {
      const comunes = tk.filter(x => t2.indexOf(x) >= 0).length;
      sc = comunes / Math.max(tk.length, t2.length);
      if (comunes && (objetivo.indexOf(nn) >= 0 || nn.indexOf(objetivo) >= 0)) sc = Math.max(sc, 0.8);
    }
    return { nombre: n, sc };
  }).filter(o => o.sc >= 0.34 && !/^00(\s|\.|-|_|$)/.test(o.nombre)).sort((a, b) => b.sc - a.sc).slice(0, 4)
    .map(o => { const d = _nasDestinoCliente(o.nombre); return { nombre: o.nombre, parecido: Math.round(o.sc * 100), tieneProyectos: d.tieneProyectos, ultimo: d.ultimo }; });
  return {
    estado: 'elegir', proyecto: p.id, cotizaciones: cots.map(c => c.id), cliente: nombreCli,
    nombreNuevo: _nasTitulo(nombreCli), descripcion: _nasDescripcion(p, cots), opciones, todas, rutaWinBase: NAS_WIN
  };
};
/* Vista previa del destino para una carpeta de cliente (existente o nueva). */
api.nasDestino = (token, carpetaCliente) => {
  exigir(token); _nasExige();
  const cliDir = _nasLimpio(carpetaCliente, 80);
  if (!cliDir) return { existe: false, consecutivo: '01', relDest: '' };
  const existe = storage.existeArchivoSync(_nasK(cliDir));
  if (!existe) return { existe: false, consecutivo: '01', relDest: cliDir, rutaWin: _nasRutaWin(cliDir) };
  const d = _nasDestinoCliente(cliDir);
  return { existe: true, tieneProyectos: d.tieneProyectos, consecutivo: _nasConsec(d.ultimo + 1), relDest: d.relDest, rutaWin: _nasRutaWin(d.relDest) };
};
api.nasCrearCarpeta = async (token, ref, carpetaCliente, nombreProyecto) => {   /* fase2-async-v1 */
  const u = exigir(token);
  const { p, cots } = _nasProyDe(ref);
  if (p.carpeta_nas && _nasMontado() && await storage.existeArchivo(_nasK(p.carpeta_nas)))
    return Object.assign(_nasEstado(p), { estado: 'yaTiene' });
  return _nasCrea(token, p, cots, carpetaCliente, nombreProyecto, u);
};
api.nasEstadoProyecto = (token, idProyecto) => {
  exigir(token);
  const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
  if (!p) throw new Error('No encontré el proyecto ' + idProyecto);
  return _nasEstado(p);
};
/* /proyecto-carpeta-nas-v1 */
/* ═══ proyecto-carpeta-nas-mandar-v1: mandar compras, salidas y facturas al NAS con botón (opción A, 30/11/2026) ═══
   Nada se copia solo. En Proyectos › Resumen › "Carpeta en el NAS" la tarjeta dice cuántos documentos del
   sistema no están en el NAS y el botón "Mandar documentos al NAS" abre la lista con palomitas:
     03 COMPRAS  ← PDF de cada orden de entrada del proyecto   (OE-0295 PROVEEDOR.pdf)
     04 SALIDAS  ← PDF de cada orden de salida del proyecto    (OS-0171.pdf)
     05 FACTURAS ← PDF y XML de cada factura del proyecto      (OD-617 Factura de pago total.pdf / .xml)
   "Ya está en el NAS" = en esa subcarpeta hay un archivo que empieza con el folio. No borra nada del NAS. */
function _nasYaEsta(kDir, clave, ext) {
  try {
    const K = clave.toUpperCase();
    return storage.listarSync(kDir).find(n => { const N = n.toUpperCase(); return (N.startsWith(K + ' ') || N.startsWith(K + '.')) && (!ext || path.extname(N) === ext.toUpperCase()); }) || null;
  } catch (e) { return null; }
}
function _nasDocsProyecto(p) {
  const out = [];
  db.prepare("SELECT folio, fecha, tipo_trabajo FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 AND COALESCE(folio,'')<>'' ORDER BY fecha, folio").all(p.id).forEach(r => {   /* proyecto-carpeta-nas-reportes-v1 */
    out.push({ grupo: '02 REPORTES', clave: r.folio, tipo: 'reporte', etiqueta: r.folio + (r.tipo_trabajo ? ' · ' + r.tipo_trabajo : ''), nombre: r.folio, fecha: r.fecha, anulada: false, archivos: [storage.clave('pdfs', String(r.folio).replace(/[^A-Za-z0-9-]/g, '') + '.pdf')] });
  });
  const ent = db.prepare("SELECT id_orden, MAX(id_proveedor) AS prov, MIN(fecha) AS fecha, MIN(COALESCE(anulada,0)) AS anu FROM entradas WHERE id_proyecto=? AND COALESCE(id_orden,'')<>'' AND COALESCE(tipo_entrada,'') NOT LIKE 'Devoluci%' GROUP BY id_orden ORDER BY id_orden").all(p.id);
  ent.forEach(o => {
    let prov = ''; try { const r = o.prov && db.prepare('SELECT nombre FROM proveedores WHERE id=?').get(o.prov); prov = r ? r.nombre : ''; } catch (e) {}
    out.push({ grupo: '03 COMPRAS', clave: o.id_orden, tipo: 'entradas', etiqueta: o.id_orden + (prov ? ' · ' + prov : ''), nombre: o.id_orden + (prov ? ' ' + String(prov).toUpperCase() : ''),
      fecha: o.fecha, anulada: !!o.anu, archivos: [storage.clave('pdfs', o.id_orden + '.pdf')] });
  });
  const sal = db.prepare("SELECT id_orden, MIN(fecha) AS fecha, MIN(COALESCE(anulada,0)) AS anu FROM salidas WHERE id_proyecto=? AND COALESCE(id_orden,'')<>'' GROUP BY id_orden ORDER BY id_orden").all(p.id);
  sal.forEach(o => out.push({ grupo: '04 SALIDAS', clave: o.id_orden, tipo: 'salidas', etiqueta: o.id_orden, nombre: o.id_orden, fecha: o.fecha, anulada: !!o.anu, archivos: [storage.clave('pdfs', o.id_orden + '.pdf')] }));
  db.prepare('SELECT * FROM documentos WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 ORDER BY fecha, id').all(p.id).forEach(f => {
    const folio = ((f.serie ? f.serie + '-' : '') + (f.folio || '')).trim() || String(f.uuid || f.id).slice(0, 8);
    const arch = [];
    [f.archivo_pdf, f.archivo_xml].forEach(a => {
      if (!a) return;
      const c = [storage.clave('facturas', String(f.id_proyecto || '').replace(/[^\w.-]/g, '_'), a)];
      if (f.id_cobranza) c.push(storage.clave('facturas', String(f.id_cobranza).replace(/[^\w.-]/g, '_'), a));
      arch.push(c.find(x => storage.existeArchivoSync(x)) || c[0]);
    });
    out.push({ grupo: '05 FACTURAS', clave: folio, tipo: 'factura', etiqueta: folio + ' · ' + (f.tipo || 'Factura') + (arch.length > 1 ? ' (PDF y XML)' : ''), nombre: folio + ' ' + (f.tipo || 'Factura'), fecha: f.fecha, anulada: false, archivos: arch });
  });
  return out;
}
function _nasRaizProyecto(idProyecto) {
  _nasExige();
  const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
  if (!p) throw new Error('No encontré el proyecto ' + idProyecto);
  if (!p.carpeta_nas) throw new Error('El proyecto ' + idProyecto + ' aún no tiene carpeta en el NAS.');
  const raiz = _nasK(p.carpeta_nas);
  if (!storage.existeArchivoSync(raiz)) throw new Error('No encuentro la carpeta del proyecto en el NAS.');
  _nasMigra02(raiz);
  return { p, raiz };
}
api.nasPendientes = (token, idProyecto) => {
  exigir(token);
  const { p, raiz } = _nasRaizProyecto(idProyecto);
  const docs = _nasDocsProyecto(p).map(d => {
    const dir = storage.clave(raiz, d.grupo);
    const ya = d.archivos.every(a => !!_nasYaEsta(dir, d.clave, path.extname(a)));
    const hay = d.archivos.length > 0 && d.archivos.every(a => storage.existeArchivoSync(a));
    if (!hay && (d.tipo === 'entradas' || d.tipo === 'salidas')) { try { generarPdfOrden(db, d.tipo, d.clave, storage.rutaLocal(d.archivos[0])); } catch (e) {} }
    if (!hay && d.tipo === 'reporte') { try { generarPdfReporte(db, d.clave, storage.rutaLocal(d.archivos[0])); } catch (e) {} }   /* lo prepara para cuando le den Mandar */
    return { grupo: d.grupo, clave: d.clave, etiqueta: d.etiqueta, fecha: d.fecha, anulada: d.anulada, enNas: ya };
  });
  const porGrupo = {};
  docs.forEach(d => { if (!d.enNas) porGrupo[d.grupo] = (porGrupo[d.grupo] || 0) + 1; });
  return { proyecto: p.id, carpeta: p.carpeta_nas, docs, porGrupo, total: docs.filter(d => !d.enNas).length };
};
api.nasMandar = (token, idProyecto, claves) => {
  const u = exigir(token);
  const { p, raiz } = _nasRaizProyecto(idProyecto);
  const quiero = new Set((claves || []).map(String));
  const hechos = [], fallas = [];
  _nasDocsProyecto(p).filter(d => quiero.has(d.grupo + '|' + d.clave)).forEach(d => {
    const dir = storage.clave(raiz, d.grupo);
    try {
      storage.asegurarCarpetaSync(dir, { abierta: true });
      let n = 0;
      d.archivos.forEach(src => {
        const inf = storage.infoSync(src);
        if (!inf) throw new Error('no encuentro el archivo en el sistema' + (d.tipo !== 'factura' ? ' (se está generando, intenta de nuevo en unos segundos)' : ''));
        if (Date.now() - inf.modificadoMs < 3000) throw new Error('el PDF se está generando, intenta de nuevo en unos segundos');
        const ext = path.extname(src);
        const ya = _nasYaEsta(dir, d.clave, ext);
        const dest = storage.clave(dir, ya || (_nasLimpio(d.nombre, 120) + ext));
        storage.copiarArchivoSync(src, dest, { abierto: true }); n++;
      });
      if (n) hechos.push(d.clave);
    } catch (e) { fallas.push(d.clave + ': ' + String(e.message || e).slice(0, 140)); }
  });
  if (hechos.length) console.log('[carpeta-nas]', p.id, 'mandados al NAS por', u && u.nombre, ':', hechos.join(', '));
  return Object.assign(_nasEstado(db.prepare('SELECT * FROM proyectos WHERE id=?').get(p.id)), { hechos, fallas });
};
/* /proyecto-carpeta-nas-mandar-v1 */


/* cotizacion-catalogo-v1: Catálogo de conceptos (Excel SIN precios: marca, modelo, descripción, cantidad) */
api.exportarCatalogo = (token, id) => _enColaDocs(async () => {   /* fase2-async-v1 */
  exigir(token);
  const c = api.getCotizacion(token, id);
  await storage.asegurarCarpeta('cotizaciones');   /* fase2-storage-v1 */
  const plantilla = path.join(__dirname, 'plantilla-cotizacion.xlsx');
  if (!fs.existsSync(plantilla)) throw new Error('Falta plantilla-cotizacion.xlsx en /root/orange-local/');
  const bloques = (c.bloques || []).map(b => ({
    nombre: b.nombre,
    partidas: (b.partidas || []).map(p => ({ marca: p.marca, modelo: p.modelo, descripcion: p.descripcion, cantidad: p.cantidad, unidad: p.unidad }))
  }));
  const datos = { id: c.id, fecha: c.fecha, ciudad: c.ciudad, cliente: c.cliente, atencion: c.atencion, descripcion: c.descripcion, plantilla, bloques };
  const kTmp = storage.clave('cotizaciones', '.' + c.id + '-catalogo.json'), tmp = storage.rutaLocal(kTmp);
  const salida = _ruta('cotizaciones', c.id + '-catalogo.xlsx');
  await storage.guardarArchivo(kTmp, JSON.stringify(datos), { encoding: 'utf8' });
  try {
    await execFileP('python3', [path.join(__dirname, 'generar-catalogo.py'), tmp, salida], { encoding: 'utf8', timeout: 60000 });
  } catch (e) {
    throw new Error('No se pudo generar el catálogo: ' + String(e.stderr || e.message).slice(0, 400));
  } finally { await storage.eliminarArchivo(kTmp); }
  return { id: c.id, url: '/descargar/cotizacion/' + encodeURIComponent(c.id + '-catalogo') + '.xlsx' };
});


api.cambiarEstatusCotizacion = (token, id, estatus, idProyecto) => {
  const u = exigir(token);
  if (ESTATUS_COT.indexOf(estatus) < 0) throw new Error('Estatus no válido: ' + estatus);
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(id);
  if (!c) throw new Error('No encontré la cotización ' + id);

  let proyecto = null;
  /* Al autorizar nace el proyecto, salvo que se pida ligarla a uno existente
     (una ampliación de obra: la meta del proyecto se suma). */
  if (estatus === 'Autorizada' && !c.id_proyecto) {
    if (idProyecto) {
      if (!db.prepare('SELECT 1 FROM proyectos WHERE id=?').get(idProyecto))
        throw new Error('No encontré el proyecto ' + idProyecto);
      proyecto = idProyecto;
    } else {
      proyecto = siguienteId('proyecto');
      db.prepare(`INSERT INTO proyectos(id,nombre,id_cliente,cliente,direccion,fecha_inicio,
                    estatus,responsable,notas,fecha_alta,creado_por)
                  VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
        .run(proyecto, c.descripcion || ('Proyecto ' + c.cliente), c.id_cliente, c.cliente,
             c.ciudad || '', hoy(), 'Abierto', u.id, '', hoy(), u.id);
    }
    db.prepare('UPDATE cotizaciones SET id_proyecto=? WHERE id=?').run(proyecto, id);
  }
  db.prepare('UPDATE cotizaciones SET estatus=? WHERE id=?').run(estatus, id);
  return { id, estatus, idProyecto: proyecto || c.id_proyecto || null };
};

/* ===================== PROYECTOS ===================== */
/* La META sale de las cotizaciones AUTORIZADAS ligadas al proyecto. */
function metaDe(idProyecto) {
  const r = db.prepare(`SELECT COALESCE(SUM(subtotal*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) venta, COALESCE(SUM(costo*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) costo,
                               COALESCE(SUM(utilidad*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) utilidad, COUNT(*) cotizaciones
                        FROM cotizaciones c WHERE id_proyecto=? AND estatus='Autorizada'`).get(idProyecto);
  /* El costo de la meta se parte en dos, porque son cosas distintas:
     - MATERIAL: se compra a un proveedor. Contra esto se compara el almacén.
     - MANO DE OBRA: se ejecuta, no se compra. Si se mezcla con lo comprado,
       aparece para siempre como un faltante que nunca se va a llenar.
     El discriminador es id_material: las partidas sin material son servicio. */
  const partes = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN cp.id_material <> '' AND cp.id_material NOT IN (SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1) THEN cp.cantidad*cp.costo*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END) END),0) costoMaterial,
           COALESCE(SUM(CASE WHEN cp.id_material  = '' OR cp.id_material IN (SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1) THEN cp.cantidad*cp.costo*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END) END),0) costoServicio,
           COALESCE(SUM(CASE WHEN cp.id_material  = '' OR cp.id_material IN (SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1) THEN cp.importe*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END) END),0) ventaServicio
    FROM cotizacion_partidas cp JOIN cotizaciones c ON c.id = cp.id_cotizacion
    WHERE c.id_proyecto=? AND c.estatus='Autorizada'`).get(idProyecto);
  r.costoMaterial = redondea(partes.costoMaterial);
  r.costoServicio = redondea(partes.costoServicio);
  r.ventaServicio = redondea(partes.ventaServicio);
  r.usdEstimado = db.prepare("SELECT COUNT(*) n FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' AND moneda='USD'").get(idProyecto).n > 0;   /* cotizacion-moneda-v2 */
  r.utilidadPct = r.venta > 0 ? redondea(r.utilidad * 100 / r.venta, 1) : null;
  return r;
}
/* Lo REAL comprado para el proyecto. Las entradas sin costo capturado se
   cuentan aparte: son las que hacen que el número no sea confiable. */
function compradoDe(idProyecto) {
  const r = db.prepare(`SELECT COALESCE(SUM(cantidad*COALESCE(costo,0)),0) importe,
                               COUNT(*) renglones,
                               SUM(CASE WHEN costo IS NULL OR costo=0 THEN 1 ELSE 0 END) sinCosto
                        FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0`).get(idProyecto);
  return r;
}

api.listarProyectos = (token, filtro) => {
  exigir(token);
  let sql = 'SELECT * FROM proyectos WHERE 1=1';
  const args = [];
  if (filtro && filtro.estatus) { sql += ' AND estatus=?'; args.push(filtro.estatus); }
  sql += ' ORDER BY id DESC LIMIT 200';
  return db.prepare(sql).all(...args).map(p => {
    const m = metaDe(p.id), c = compradoDe(p.id);
    // El desfase se mide SOLO contra el costo de material: la mano de obra
    // no pasa por almacén y compararla contra compras no significa nada.
    /* proyecto-folio-cot-v1: folios de TODAS las cotizaciones ligadas al proyecto (menos las canceladas) */
    const cotFolios = db.prepare("SELECT id FROM cotizaciones WHERE id_proyecto=? AND COALESCE(estatus,'')<>'Cancelada' ORDER BY id").all(p.id).map(r => r.id);
    return { ...p, cotFolios, meta: m, comprado: c,
             desfase: redondea(c.importe - m.costoMaterial), sinCosto: c.sinCosto };
  });
};

/* Vista de solo lectura de una cotización LIGADA a un proyecto (para verla desde el proyecto sin abrir el cotizador).
   Sin permiso de Cotización no se mandan precios, costos ni utilidad: solo lo que se cotizó (cantidades). */
api.verCotizacionProyecto = (token, id) => {
  const u = exigir(token);
  if (!(u.accesos && (u.accesos.proyectos || u.accesos.cotizacion))) throw new Error('No tienes acceso a Proyectos.');
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(String(id || ''));
  if (!c) throw new Error('No encontré la cotización ' + id);
  const vePrecios = !!(u.accesos && u.accesos.cotizacion);
  const bloques = [];
  db.prepare('SELECT * FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(c.id).forEach(p => {
    let b = bloques.find(x => x.nombre === p.bloque);
    if (!b) { b = { nombre: p.bloque || '', partidas: [], subtotal: 0 }; bloques.push(b); }
    const importe = redondea((Number(p.cantidad) || 0) * (Number(p.precio) || 0));
    b.subtotal += importe;
    b.partidas.push({
      tipo: p.tipo, marca: p.marca || '', modelo: p.modelo || '', descripcion: p.descripcion || '',
      unidad: p.unidad || '', cantidad: Number(p.cantidad) || 0,
      precio: vePrecios ? (Number(p.precio) || 0) : null, importe: vePrecios ? importe : null
    });
  });
  bloques.forEach(b => { b.subtotal = vePrecios ? redondea(b.subtotal) : null; });
  const pry = c.id_proyecto ? (db.prepare('SELECT nombre FROM proyectos WHERE id=?').get(c.id_proyecto) || {}) : {};
  return {
    id: c.id, fecha: c.fecha, cliente: c.cliente || '', atencion: c.atencion || '', descripcion: c.descripcion || '',
    estatus: c.estatus || '', idProyecto: c.id_proyecto || '', proyecto: pry.nombre || '', ivaPct: c.iva_pct,
    vePrecios,
    subtotal: vePrecios ? c.subtotal : null, iva: vePrecios ? c.iva : null, total: vePrecios ? c.total : null,
    costo: vePrecios ? c.costo : null, utilidad: vePrecios ? c.utilidad : null,
    bloques
  };
};

api.getProyecto = (token, id) => {
  exigir(token);
  const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(id);
  if (!p) throw new Error('No encontré el proyecto ' + id);
  return {
    ...p,
    meta: metaDe(id), comprado: compradoDe(id),
    cotizaciones: db.prepare(`SELECT id,fecha,descripcion,subtotal,costo,utilidad,estatus,moneda,tipo_cambio
                              FROM cotizaciones WHERE id_proyecto=? ORDER BY id`).all(id),
    entradas: db.prepare(`SELECT id,fecha,id_material,descripcion,cantidad,unidad,costo,id_orden,id_proveedor
                          FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 ORDER BY id`).all(id),
    salidas: db.prepare(`SELECT id,fecha,id_material,descripcion,cantidad,unidad,id_orden
                         FROM salidas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 ORDER BY id`).all(id)
  };
};

api.actualizarProyecto = (token, id, d) => {
  exigir(token);
  db.prepare(`UPDATE proyectos SET nombre=?,direccion=?,estatus=?,responsable=?,notas=?,fecha_fin=?
              WHERE id=?`)
    .run(d.nombre || '', d.direccion || '', d.estatus || 'Abierto', d.responsable || '',
         d.notas || '', d.fechaFin || '', id);
  return api.getProyecto(token, id);
};

/* proyecto-adicional-v1: cotización adicional de un proyecto existente */
try { db.exec('ALTER TABLE cotizaciones ADD COLUMN es_adicional INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
function _mismoClienteAdic(a, b) {
  const na = String(a.cliente || '').trim().toLowerCase(), nb = String(b.cliente || '').trim().toLowerCase();
  return !!((a.id_cliente && a.id_cliente === b.id_cliente) || (na && na === nb));
}
function _monedaProyAdic(idP) {
  const r = db.prepare(`SELECT DISTINCT COALESCE(NULLIF(moneda,''),'MXN') m FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'`).all(idP).map(x => x.m);
  return r;
}
/* Proyectos a los que se le puede ligar esta cotización como adicional. */
api.proyectosParaAdicional = (token, idCot) => {
  exigir(token);
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(idCot);
  if (!c) throw new Error('No encontré la cotización ' + idCot);
  if (c.id_proyecto) return { yaTiene: true, cliente: c.cliente || '', proyectos: [] };
  const mon = c.moneda || 'MXN';
  const ps = db.prepare(`SELECT id,nombre,id_cliente,cliente,estatus FROM proyectos WHERE estatus IN ('Abierto','En proceso de cierre') ORDER BY fecha_inicio DESC, id DESC`).all()
    .filter(p => _mismoClienteAdic(c, p))
    .filter(p => _monedaProyAdic(p.id).every(m => m === mon));
  return { yaTiene: false, cliente: c.cliente || '', moneda: mon, proyectos: ps.map(p => ({ id: p.id, nombre: p.nombre || '', estatus: p.estatus || '' })) };
};
const _cambiarEstatusBase = api.cambiarEstatusCotizacion;
api.cambiarEstatusCotizacion = (token, id, estatus, idProyecto) => {
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(id);
  const aAdicional = !!(c && estatus === 'Autorizada' && !c.id_proyecto && idProyecto);
  if (aAdicional) {
    const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
    if (!p) throw new Error('No encontré el proyecto ' + idProyecto);
    if (['Abierto', 'En proceso de cierre'].indexOf(p.estatus || 'Abierto') < 0)
      throw new Error('El proyecto ' + idProyecto + ' está ' + p.estatus + ': reábrelo antes de ligarle un adicional.');
    if (!_mismoClienteAdic(c, p)) throw new Error('El proyecto ' + idProyecto + ' es de otro cliente.');
    const mon = c.moneda || 'MXN';
    if (!_monedaProyAdic(idProyecto).every(m => m === mon)) throw new Error('El proyecto ' + idProyecto + ' está en otra moneda que esta cotización (' + mon + ').');
  }
  const r = _cambiarEstatusBase(token, id, estatus, idProyecto);
  if (aAdicional) db.prepare('UPDATE cotizaciones SET es_adicional=1 WHERE id=?').run(id);
  return r;
};
const _getProyectoBase = api.getProyecto;
api.getProyecto = (token, id) => {
  const r = _getProyectoBase(token, id);
  if (r && Array.isArray(r.cotizaciones)) {
    const m = {};
    db.prepare('SELECT id, es_adicional FROM cotizaciones WHERE id_proyecto=?').all(id).forEach(x => { m[x.id] = x.es_adicional ? 1 : 0; });
    r.cotizaciones.forEach(c => { c.es_adicional = m[c.id] || 0; });
  }
  return r;
};

/* EL COMPARATIVO: material por material, lo cotizado contra lo comprado. */
api.comparativoCompras = (token, idProyecto) => {
  exigir(token);
  const cotizado = db.prepare(`
    SELECT cp.id_material, MIN(cp.descripcion) descripcion, MIN(cp.unidad) unidad,
           SUM(cp.cantidad) cantidad,
           CASE WHEN SUM(cp.cantidad)>0 THEN SUM(cp.cantidad*cp.costo*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END))/SUM(cp.cantidad) ELSE 0 END costo
    FROM cotizacion_partidas cp
    JOIN cotizaciones c ON c.id = cp.id_cotizacion
    WHERE c.id_proyecto=? AND c.estatus='Autorizada' AND cp.id_material <> '' AND cp.id_material NOT IN (SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1)
    GROUP BY cp.id_material`).all(idProyecto);

  const comprado = db.prepare(`
    SELECT id_material, SUM(cantidad) cantidad,
           CASE WHEN SUM(cantidad)>0 THEN SUM(cantidad*COALESCE(costo,0))/SUM(cantidad) ELSE 0 END costo,
           SUM(CASE WHEN costo IS NULL OR costo=0 THEN 1 ELSE 0 END) sinCosto
    FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 GROUP BY id_material`).all(idProyecto);

  const mapa = new Map();
  cotizado.forEach(c => mapa.set(c.id_material, {
    idMaterial: c.id_material, descripcion: c.descripcion, unidad: c.unidad,
    cantCotizada: c.cantidad, costoCotizado: redondea(c.costo),
    cantComprada: 0, costoReal: 0, sinCosto: 0
  }));
  /* Sustituciones: el modelo comprado (sustituto) se contabiliza como el cotizado */
  const sust = {};
  try {
    db.prepare('SELECT id_sustituto, id_cotizado FROM sustituciones WHERE id_proyecto=?').all(idProyecto)
      .forEach(s => { sust[s.id_sustituto] = s.id_cotizado; });
  } catch(e) {}

  const compAgg = new Map();
  comprado.forEach(k => {
    const idEf = sust[k.id_material] || k.id_material;
    const a = compAgg.get(idEf) || { cantidad: 0, cxc: 0, sinCosto: 0, subs: {} };
    a.cantidad += k.cantidad;
    a.cxc += k.cantidad * k.costo;
    a.sinCosto += k.sinCosto;
    if (sust[k.id_material]) {
      const nm = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(k.id_material) || {}).nombre || k.id_material;
      a.subs[k.id_material] = nm;
    }
    compAgg.set(idEf, a);
  });

  compAgg.forEach((a, idEf) => {
    let r = mapa.get(idEf);
    if (!r) {
      const m = db.prepare('SELECT nombre,unidad FROM materiales WHERE id=?').get(idEf) || {};
      r = { idMaterial: idEf, descripcion: m.nombre || idEf, unidad: m.unidad || '',
            cantCotizada: 0, costoCotizado: 0, cantComprada: 0, costoReal: 0, sinCosto: 0 };
      mapa.set(idEf, r);
    }
    r.cantComprada = a.cantidad;
    r.costoReal = a.cantidad > 0 ? redondea(a.cxc / a.cantidad) : 0;
    r.sinCosto = a.sinCosto;
    const subIds = Object.keys(a.subs);
    if (subIds.length) r.sustitutos = subIds.map(id => ({ id, nombre: a.subs[id] }));
  });

  /* Se separan dos cosas que NO son lo mismo:
     - impactoPrecio: lo que se encareció o abarató lo YA comprado. Es el
       dinero que de verdad se ganó o se perdió.
     - pendiente: lo cotizado que todavía no se compra, valuado al costo
       cotizado. Es compromiso futuro, no ahorro.
     Mezclarlos hace que un material a medio comprar parezca un ahorro. */
  const filas = [...mapa.values()].map(r => {
    r.difUnitario = redondea(r.costoReal - r.costoCotizado);
    r.difPct = r.costoCotizado > 0 ? redondea(r.difUnitario * 100 / r.costoCotizado, 1) : null;
    r.importeCotizado = redondea(r.cantCotizada * r.costoCotizado);
    r.importeReal = redondea(r.cantComprada * r.costoReal);
    r.impactoPrecio = redondea(r.cantComprada * (r.costoReal - r.costoCotizado));
    r.cantPendiente = redondea(Math.max(0, r.cantCotizada - r.cantComprada), 2);
    r.pendiente = redondea(r.cantPendiente * r.costoCotizado);
    r.noCotizado = r.cantCotizada === 0;          // se compró algo que no estaba cotizado
    r.noComprado = r.cantComprada === 0;          // cotizado pero aún sin comprar
    if (r.noCotizado) r.impactoPrecio = r.importeReal;   // no había meta: todo es sobrecosto
    return r;
  }).sort((a, b) => Math.abs(b.impactoPrecio) - Math.abs(a.impactoPrecio));

  const totalCot = filas.reduce((a, r) => a + r.importeCotizado, 0);
  const totalReal = filas.reduce((a, r) => a + r.importeReal, 0);
  const impactoPrecio = filas.reduce((a, r) => a + r.impactoPrecio, 0);
  const pendiente = filas.reduce((a, r) => a + r.pendiente, 0);
  const m = metaDe(idProyecto);
  return {
    filas,
    /* Se informa aparte para que quede claro que NO es un faltante de compra. */
    costoServicio: m.costoServicio, ventaServicio: m.ventaServicio,
    totalCotizado: redondea(totalCot), totalReal: redondea(totalReal),
    impactoPrecio: redondea(impactoPrecio),
    impactoPct: totalCot > 0 ? redondea(impactoPrecio * 100 / totalCot, 1) : null,
    pendienteComprar: redondea(pendiente),
    renglonesSinCosto: filas.reduce((a, r) => a + (r.sinCosto || 0), 0)
  };
};

/* proyecto-adicional-compras-v1: los adicionales comprados/instalados sin cotizar se llevan a una cotización de adicionales */
try { db.exec("ALTER TABLE cotizaciones ADD COLUMN es_adicional INTEGER DEFAULT 0"); } catch (e) { /* ya existe */ }
db.exec(`CREATE TABLE IF NOT EXISTS adicionales_proyecto(
  id INTEGER PRIMARY KEY AUTOINCREMENT, id_proyecto TEXT, id_material TEXT, id_cotizacion TEXT,
  cantidad REAL, origen TEXT, motivo TEXT, fecha TEXT, usuario TEXT, UNIQUE(id_proyecto,id_material))`);
/* Cotización de la que el adicional hereda cliente, moneda y condiciones: la primera autorizada del proyecto. */
function _refCotAdic(idProyecto) {
  return db.prepare("SELECT * FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY COALESCE(es_adicional,0), id LIMIT 1").get(idProyecto);
}
function _tcAdic(ref) { return ref && ref.moneda === 'USD' ? (Number(ref.tipo_cambio) || 1) : 1; }
function _cotAdicAbierta(idProyecto) {
  return db.prepare("SELECT id FROM cotizaciones WHERE id_proyecto=? AND COALESCE(es_adicional,0)=1 AND estatus='Borrador' ORDER BY id DESC LIMIT 1").get(idProyecto);
}
function _dDesdeCotAdic(c, bloques) {
  let cond; try { cond = c.condiciones ? JSON.parse(c.condiciones) : undefined; } catch (e) { cond = undefined; }
  return { id: c.id, fecha: c.fecha, idCliente: c.id_cliente, cliente: c.cliente, ciudad: c.ciudad, atencion: c.atencion,
           descripcion: c.descripcion, ivaPct: c.iva_pct, notas: c.notas, estatus: 'Borrador', condiciones: cond, bloques };
}

api.adicionalAgregar = (token, idProyecto, d) => {
  const u = exigir(token);
  d = d || {};
  const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
  if (!p) throw new Error('No encontré el proyecto ' + idProyecto);
  if (['Abierto', 'En proceso de cierre'].indexOf(p.estatus || 'Abierto') < 0)
    throw new Error('El proyecto está ' + p.estatus + ': reábrelo antes de agregarle adicionales.');
  const m = db.prepare('SELECT * FROM materiales WHERE id=?').get(d.idMaterial);
  if (!m) throw new Error('El material no está en el catálogo. Dalo de alta en Almacén y vuelve a intentarlo.');
  if (m.es_servicio) throw new Error('La mano de obra y los servicios se capturan dentro de la cotización.');
  const cant = Number(d.cantidad), precio = Number(d.precio);
  if (!(cant > 0)) throw new Error('Captura la cantidad del adicional.');
  if (!(precio > 0)) throw new Error('Captura el precio de venta del adicional.');
  const ya = db.prepare(`SELECT a.id_cotizacion, c.estatus FROM adicionales_proyecto a JOIN cotizaciones c ON c.id=a.id_cotizacion
                         WHERE a.id_proyecto=? AND a.id_material=?`).get(idProyecto, m.id);
  if (ya && ['Borrador', 'Enviada', 'Autorizada'].indexOf(ya.estatus) >= 0)
    throw new Error('Este material ya está en la cotización ' + ya.id_cotizacion + ' (' + ya.estatus + ').');
  const ref = _refCotAdic(idProyecto);
  if (!ref) throw new Error('El proyecto no tiene una cotización autorizada de la cual tomar cliente y condiciones.');
  const tc = _tcAdic(ref);
  const ce = db.prepare('SELECT SUM(cantidad*COALESCE(costo,0)) t, SUM(cantidad) c FROM entradas WHERE id_proyecto=? AND id_material=? AND COALESCE(anulada,0)=0').get(idProyecto, m.id);
  const costoMx = ce && ce.c > 0 && ce.t > 0 ? ce.t / ce.c : (Number(m.costo) || 0);
  const partida = { tipo: 'material', idMaterial: m.id, marca: '', modelo: '', descripcion: m.nombre, unidad: m.unidad,
                    cantidad: cant, precio: redondea(precio), costo: redondea(costoMx / tc), claveSat: m.clave_sat || '' };

  const abierta = _cotAdicAbierta(idProyecto);
  let cot;
  if (abierta) {
    const c = api.getCotizacion(token, abierta.id);
    let b = c.bloques.find(x => x.nombre === 'ADICIONALES');
    if (!b) { b = { nombre: 'ADICIONALES', partidas: [] }; c.bloques.push(b); }
    b.partidas.push(partida);
    cot = api.guardarCotizacion(token, _dDesdeCotAdic(c, c.bloques));
  } else {
    let cond; try { cond = ref.condiciones ? JSON.parse(ref.condiciones) : {}; } catch (e) { cond = {}; }
    if (ref.moneda === 'USD') cond = Object.assign({}, cond, { codigoMoneda: 'USD', tipoCambio: tc });
    cot = api.guardarCotizacion(token, {
      idCliente: ref.id_cliente, cliente: ref.cliente, ciudad: ref.ciudad || '', atencion: ref.atencion || '',
      descripcion: ('ADICIONALES · ' + (p.nombre || ref.descripcion || '')).toUpperCase(),
      ivaPct: ref.iva_pct, notas: '', estatus: 'Borrador', condiciones: cond,
      bloques: [{ nombre: 'ADICIONALES', partidas: [partida] }]
    });
    db.prepare('UPDATE cotizaciones SET id_proyecto=?, es_adicional=1 WHERE id=?').run(idProyecto, cot.id);
  }
  db.prepare(`INSERT OR REPLACE INTO adicionales_proyecto(id_proyecto,id_material,id_cotizacion,cantidad,origen,motivo,fecha,usuario)
              VALUES(?,?,?,?,?,?,?,?)`)
    .run(idProyecto, m.id, cot.id, cant, d.origen === 'REP' ? 'REP' : 'OE', String(d.motivo || '').toUpperCase().trim(), hoy(), u.id);
  return { idCotizacion: cot.id, nueva: !abierta, material: m.nombre, cantidad: cant, moneda: ref.moneda === 'USD' ? 'USD' : 'MXN' };
};

api.adicionalQuitar = (token, idProyecto, idMaterial) => {
  exigir(token);
  const k = db.prepare(`SELECT a.id_cotizacion, c.estatus FROM adicionales_proyecto a JOIN cotizaciones c ON c.id=a.id_cotizacion
                        WHERE a.id_proyecto=? AND a.id_material=?`).get(idProyecto, idMaterial);
  if (!k) throw new Error('Ese material no está marcado como adicional.');
  if (k.estatus !== 'Borrador') throw new Error('La cotización ' + k.id_cotizacion + ' ya está ' + k.estatus + '; solo se quita mientras es borrador.');
  const c = api.getCotizacion(token, k.id_cotizacion);
  c.bloques.forEach(b => { b.partidas = b.partidas.filter(x => x.idMaterial !== idMaterial); });
  const bloques = c.bloques.filter(b => b.partidas.length);
  if (!bloques.length) throw new Error('Es la única partida de ' + k.id_cotizacion + '. Si ya no la quieres, cancélala desde Cotizaciones.');
  api.guardarCotizacion(token, _dDesdeCotAdic(c, bloques));
  db.prepare('DELETE FROM adicionales_proyecto WHERE id_proyecto=? AND id_material=?').run(idProyecto, idMaterial);
  return { ok: true };
};

const _comparativoBaseAdic = api.comparativoCompras;
api.comparativoCompras = (token, idProyecto) => {
  const d = _comparativoBaseAdic(token, idProyecto);
  try {
    const ref = _refCotAdic(idProyecto), tc = _tcAdic(ref);
    const marcas = {};
    db.prepare(`SELECT a.id_material, a.id_cotizacion, a.cantidad, a.motivo, c.estatus FROM adicionales_proyecto a
                JOIN cotizaciones c ON c.id=a.id_cotizacion WHERE a.id_proyecto=?`).all(idProyecto).forEach(x => { marcas[x.id_material] = x; });
    let aparte = 0;
    d.filas.forEach(r => {
      const m = db.prepare('SELECT * FROM materiales WHERE id=?').get(r.idMaterial);
      r.precioSugerido = m ? redondea(precioDe(m) / tc) : 0;
      r.puedeAdicional = !!(r.noCotizado && m && !m.es_servicio && ref);
      const k = marcas[r.idMaterial];
      if (k && r.noCotizado && ['Borrador', 'Enviada'].indexOf(k.estatus) >= 0) {
        r.adicional = { cot: k.id_cotizacion, estatus: k.estatus, cantidad: k.cantidad, motivo: k.motivo || '' };
        aparte += r.importeReal; r.impactoPrecio = 0;
      }
    });
    d.impactoPrecio = redondea(d.filas.reduce((a, r) => a + r.impactoPrecio, 0));
    d.impactoPct = d.totalCotizado > 0 ? redondea(d.impactoPrecio * 100 / d.totalCotizado, 1) : null;
    d.adicionalesAparte = redondea(aparte);
    d.moneda = ref && ref.moneda === 'USD' ? 'USD' : 'MXN';
    const ab = _cotAdicAbierta(idProyecto);
    d.cotAdicionalAbierta = ab ? ab.id : '';
    /* Lo que los técnicos declararon adicional en reportes y no tiene compra en este proyecto. */
    d.reportesAdicionales = db.prepare(`
      SELECT rm.id_material idMaterial, MIN(rm.descripcion) descripcion, MIN(rm.unidad) unidad, SUM(rm.adicional) cantidad, GROUP_CONCAT(DISTINCT rm.folio) folios
      FROM reporte_materiales rm JOIN reportes r ON r.folio = rm.folio
      WHERE r.id_proyecto=? AND COALESCE(r.eliminado,0)=0 AND COALESCE(rm.adicional,0)>0
      GROUP BY COALESCE(NULLIF(rm.id_material,''), rm.descripcion)`).all(idProyecto)
      .map(x => {
        const m = x.idMaterial ? db.prepare('SELECT * FROM materiales WHERE id=?').get(x.idMaterial) : null;
        return Object.assign({}, x, { enCatalogo: !!m, esServicio: !!(m && m.es_servicio), precioSugerido: m ? redondea(precioDe(m) / tc) : 0,
                                      nombre: m ? m.nombre : x.descripcion, unidad: m ? m.unidad : x.unidad, cantidad: redondea(x.cantidad, 2) });
      })
      .filter(x => !x.esServicio && !(x.idMaterial && (marcas[x.idMaterial] || d.filas.some(f => f.idMaterial === x.idMaterial && f.noCotizado))));
  } catch (e) { console.error('[adicionales] comparativo:', e.message); }
  return d;
};


api.duplicarCotizacion = (token, id) => {
  const original = api.getCotizacion(token, id);
  return api.guardarCotizacion(token, {
    idCliente: original.id_cliente, cliente: original.cliente, ciudad: original.ciudad,
    atencion: original.atencion, descripcion: (original.descripcion || '') + ' (copia)',
    notas: original.notas, ivaPct: original.iva_pct, estatus: 'Borrador', bloques: original.bloques,
    condiciones: original.condiciones ? JSON.parse(original.condiciones) : undefined
  });
};

/* cot-eliminar-autorizacion-v1: eliminar = cancelar; solo el administrador; los demás piden autorización */
db.exec(`CREATE TABLE IF NOT EXISTS cotizacion_eliminaciones(
  id TEXT PRIMARY KEY, id_cotizacion TEXT, solicita TEXT, fecha TEXT, motivo TEXT, estatus TEXT, estatus_previo TEXT,
  resuelta_por TEXT, resuelta_fecha TEXT, restaurada_por TEXT, restaurada_fecha TEXT)`);
function _idEC() { return 'ELC-' + String(db.prepare("SELECT COALESCE(MAX(CAST(SUBSTR(id,5) AS INTEGER)),0) m FROM cotizacion_eliminaciones").get().m + 1).padStart(4, '0'); }
/* Cancela la cotización (no borra nada) y deja el rastro: quién, cuándo, motivo y su estatus anterior. */
function _cancelarCot(id, quien, motivo, idSolicitud) {
  const c = db.prepare('SELECT id,estatus FROM cotizaciones WHERE id=?').get(id);
  if (!c) throw new Error('No encontré la cotización ' + id + '.');
  if (c.estatus === 'Cancelada') throw new Error('La cotización ' + id + ' ya está cancelada.');
  db.transaction(() => {
    db.prepare("UPDATE cotizaciones SET estatus='Cancelada' WHERE id=?").run(id);
    if (idSolicitud) db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Autorizada', estatus_previo=?, resuelta_por=?, resuelta_fecha=? WHERE id=?").run(c.estatus, quien, hoy(), idSolicitud);
    else db.prepare("INSERT INTO cotizacion_eliminaciones(id,id_cotizacion,solicita,fecha,motivo,estatus,estatus_previo,resuelta_por,resuelta_fecha) VALUES(?,?,?,?,?, 'Autorizada', ?,?,?)")
      .run(_idEC(), id, quien, hoy(), motivo || '', c.estatus, quien, hoy());
    db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id_cotizacion=? AND estatus='Pendiente'").run(quien, hoy(), id);
  })();
}
/* Qué cuelga de la cotización, para avisar antes de cancelar. */
api.infoCancelarCot = (token, id) => {
  const u = exigir(token);
  id = String(id || '');
  const c = db.prepare('SELECT id,estatus,id_proyecto FROM cotizaciones WHERE id=?').get(id);
  if (!c) throw new Error('No encontré la cotización ' + id + '.');
  const r = { id, estatus: c.estatus, esAdmin: !!u.accesos.personal, idProyecto: c.id_proyecto || '', proyecto: '', reportes: 0, entradas: 0, salidas: 0, cuentas: 0, otrasAutorizadas: 0 };
  if (c.id_proyecto) {
    const p = db.prepare('SELECT nombre FROM proyectos WHERE id=?').get(c.id_proyecto); r.proyecto = p ? p.nombre : '';
    r.reportes = db.prepare('SELECT COUNT(*) n FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0').get(c.id_proyecto).n;
    r.entradas = db.prepare('SELECT COUNT(DISTINCT id_orden) n FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0').get(c.id_proyecto).n;
    r.salidas = db.prepare('SELECT COUNT(DISTINCT id_orden) n FROM salidas WHERE id_proyecto=? AND COALESCE(anulada,0)=0').get(c.id_proyecto).n;
    try { r.cuentas = db.prepare('SELECT COUNT(*) n FROM cobranza WHERE id_proyecto=?').get(c.id_proyecto).n; } catch (e) {}
    r.otrasAutorizadas = db.prepare("SELECT COUNT(*) n FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' AND id<>?").get(c.id_proyecto, id).n;
  }
  return r;
};
api.eliminarCotizacion = (token, id, motivo) => {
  const u = exigir(token);
  id = String(id || ''); motivo = String(motivo || '').trim();
  const c = db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id);
  if (!c) throw new Error('No encontré la cotización ' + id + '.');
  if (c.estatus === 'Cancelada') throw new Error('La cotización ' + id + ' ya está cancelada.');
  if (u.accesos.personal) { _cancelarCot(id, u.id, motivo, null); return { id, cancelada: true }; }
  if (!u.accesos.cotizacion) throw new Error('No tienes acceso a Cotizaciones.');
  if (!motivo) throw new Error('Escribe el motivo para pedir la eliminación.');
  const ya = db.prepare("SELECT id FROM cotizacion_eliminaciones WHERE id_cotizacion=? AND estatus='Pendiente'").get(id);
  if (ya) return { id, solicitada: true, yaExistia: true, idSolicitud: ya.id };
  const idS = _idEC();
  db.prepare("INSERT INTO cotizacion_eliminaciones(id,id_cotizacion,solicita,fecha,motivo,estatus) VALUES(?,?,?,?,?, 'Pendiente')").run(idS, id, u.id, hoy(), motivo);
  return { id, solicitada: true, idSolicitud: idS };
};
/* Solicitudes pendientes, solo para el administrador. */
api.solicitudesEliminarCot = (token) => {
  const u = exigir(token);
  if (!u.accesos.personal) throw new Error('Solo un administrador puede ver las solicitudes.');
  const per = nombreMap('personal');
  return db.prepare(`SELECT e.id, e.id_cotizacion, e.solicita, e.fecha, e.motivo, c.cliente, c.total, c.estatus est, c.id_proyecto
                     FROM cotizacion_eliminaciones e LEFT JOIN cotizaciones c ON c.id=e.id_cotizacion
                     WHERE e.estatus='Pendiente' ORDER BY e.rowid DESC`).all()
    .map(s => ({ id: s.id, cotizacion: s.id_cotizacion, cliente: s.cliente || '', total: s.total || 0, estatusCot: s.est || '', idProyecto: s.id_proyecto || '',
                 solicita: per[s.solicita] || s.solicita, fecha: s.fecha, motivo: s.motivo || '' }));
};
api.resolverEliminarCot = (token, idSolicitud, aprobar) => {
  const u = exigir(token);
  if (!u.accesos.personal) throw new Error('Solo un administrador puede resolver solicitudes.');
  const s = db.prepare('SELECT * FROM cotizacion_eliminaciones WHERE id=?').get(String(idSolicitud || ''));
  if (!s) throw new Error('No encontré la solicitud ' + idSolicitud + '.');
  if (s.estatus !== 'Pendiente') throw new Error('Esa solicitud ya fue ' + String(s.estatus).toLowerCase() + '.');
  if (aprobar) {
    try { _cancelarCot(s.id_cotizacion, u.id, s.motivo, s.id); }
    catch (e) {
      db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
      return { ok: true, cerrada: true, aviso: 'La solicitud se cerró sin cancelar: ' + e.message };
    }
    return { ok: true, cancelada: true, id: s.id_cotizacion };
  }
  db.prepare("UPDATE cotizacion_eliminaciones SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
  return { ok: true, rechazada: true, id: s.id_cotizacion };
};
api.restaurarCotizacion = (token, id) => {
  const u = exigir(token);
  if (!u.accesos.personal) throw new Error('Solo un administrador puede restaurar cotizaciones.');
  id = String(id || '');
  const c = db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id);
  if (!c) throw new Error('No encontré la cotización ' + id + '.');
  if (c.estatus !== 'Cancelada') throw new Error('La cotización ' + id + ' no está cancelada.');
  const prev = db.prepare("SELECT id, estatus_previo FROM cotizacion_eliminaciones WHERE id_cotizacion=? AND estatus='Autorizada' AND restaurada_fecha IS NULL ORDER BY rowid DESC LIMIT 1").get(id);
  const nuevo = prev && ['Borrador', 'Enviada', 'Autorizada', 'Rechazada'].indexOf(prev.estatus_previo) >= 0 ? prev.estatus_previo : 'Borrador';
  db.transaction(() => {
    db.prepare('UPDATE cotizaciones SET estatus=? WHERE id=?').run(nuevo, id);
    if (prev) db.prepare('UPDATE cotizacion_eliminaciones SET restaurada_por=?, restaurada_fecha=? WHERE id=?').run(u.id, hoy(), prev.id);
  })();
  return { id, estatus: nuevo };
};

/* ===================== ALMACÉN (órdenes) ===================== */
api.getDatosAlmacen = (token) => {
  exigir(token);
  return {
    url: '',
    usuarios: db.prepare("SELECT id,nombre FROM personal WHERE acceso_almacen='Sí'").all(),
    materiales: db.prepare("SELECT id,codigo,nombre,categoria,unidad,costo,COALESCE(tipo_almacen,'') marca,COALESCE(id_cliente,'') modelo FROM materiales WHERE COALESCE(es_servicio,0)=0").all(), /* almacen-buscar-modelo-v1 */   /* catalogo-tipo-v1: los servicios no van al almacén */
    clientes: db.prepare('SELECT id,nombre FROM clientes').all(),
    proveedores: db.prepare('SELECT id,nombre FROM proveedores').all(),
    proyectos: db.prepare("SELECT id,nombre,cliente FROM proyectos WHERE estatus IN ('Abierto','En proceso') ORDER BY id DESC").all()
  };
};
api.buscarMaterialPorCodigo = (token, codigo) => {
  exigir(token);
  const m = db.prepare('SELECT id,codigo,nombre,categoria,unidad FROM materiales WHERE codigo=?').get(String(codigo));
  return m || null;
};
api.stockActual = (token, idMaterial) => { exigir(token); return stockDe(idMaterial); };
function nextOrden(table, prefix) {
  const rows = db.prepare(`SELECT DISTINCT id_orden FROM ${table}`).all();
  let max = 0; rows.forEach(r => { const n = parseInt(String(r.id_orden).replace(prefix, ''), 10); if (!isNaN(n) && n > max) max = n; });
  return prefix + String(max + 1).padStart(3, '0');
}
api.registrarOrdenEntrada = (token, orden) => {
  exigir(token);
  if (!orden.lineas || !orden.lineas.length) throw new Error('La orden no tiene materiales.');
  const u = exigir(token);
  const idOrden = siguienteId('ordenEntrada');
  const ins = db.prepare(`INSERT INTO entradas(id,fecha,id_material,descripcion,cantidad,unidad,
                            id_orden,id_cliente,id_proveedor,registro,notas,costo,id_proyecto)
                          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const cambios = [];
  const tx = db.transaction(() => {
    orden.lineas.forEach((l, i) => {
      const m = db.prepare('SELECT nombre,costo FROM materiales WHERE id=?').get(l.idMaterial) || {};
      const costo = numOpc(l.costo);
      ins.run(idOrden + '-' + (i + 1), hoy(), l.idMaterial, m.nombre || '', Number(l.cantidad),
              l.unidad, idOrden, l.idCliente || '', l.idProveedor || '', orden.registro || '',
              l.notas || '', costo, orden.idProyecto || l.idProyecto || '');
      /* El costo de la última compra pasa a ser el costo vigente del catálogo,
         y el anterior queda en la bitácora. Así las cotizaciones futuras no
         se arman con precios viejos. */
      if (costo > 0 && Number(m.costo || 0) !== costo) {
        db.prepare('UPDATE materiales SET costo=? WHERE id=?').run(costo, l.idMaterial);
        registrarCosto(l.idMaterial, costo, u.id, 'Compra ' + idOrden);
        cambios.push({ idMaterial: l.idMaterial, nombre: m.nombre, antes: Number(m.costo || 0), ahora: costo });
      }
    });
  });
  tx();
  let urlPdf = '';
  try { generarPdfOrden(db, 'entradas', idOrden, _ruta('pdfs', idOrden + '.pdf')); urlPdf = '/pdfs/' + idOrden + '.pdf'; }
  catch (e) { console.error('[' + idOrden + '] PDF no generado:', e.message); }
  return { idOrden, renglones: orden.lineas.length, cambiosDeCosto: cambios, urlPdf };
};
api.registrarOrdenSalida = (token, orden) => {
  exigir(token);
  if (!orden.lineas || !orden.lineas.length) throw new Error('La orden no tiene materiales.');
  const req = {};
  orden.lineas.forEach(l => { req[l.idMaterial] = (req[l.idMaterial] || 0) + Number(l.cantidad); });
  for (const id in req) {
    const disp = stockDe(id);
    if (req[id] > disp) {
      const nom = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(id) || {}).nombre || id;
      throw new Error('Stock insuficiente de ' + nom + '. Disponible: ' + disp + ', solicitado: ' + req[id]);
    }
  }
  const idOrden = siguienteId('ordenSalida');
  const ins = db.prepare(`INSERT INTO salidas(id,fecha,id_material,descripcion,cantidad,unidad,
                            id_orden,id_cliente,proyecto,registro,notas,id_proyecto)
                          VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`);
  const tx = db.transaction(() => {
    orden.lineas.forEach((l, i) => {
      const desc = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(l.idMaterial) || {}).nombre || '';
      ins.run(idOrden + '-' + (i + 1), hoy(), l.idMaterial, desc, Number(l.cantidad), l.unidad,
              idOrden, l.idCliente || '', l.proyecto || '', orden.registro || '', l.notas || '',
              orden.idProyecto || l.idProyecto || '');
    });
  });
  tx();
  let urlPdf = '';
  try { generarPdfOrden(db, 'salidas', idOrden, _ruta('pdfs', idOrden + '.pdf')); urlPdf = '/pdfs/' + idOrden + '.pdf'; }
  catch (e) { console.error('[' + idOrden + '] PDF no generado:', e.message); }
  return { idOrden, renglones: orden.lineas.length, urlPdf };
};

/* ===================== INVENTARIO =====================
 * Antes esta función mandaba tipoAlmacen, idCliente, clienteNombre y
 * ubicacion siempre en blanco: cuatro columnas que la pantalla dibujaba
 * vacías porque en la base nunca existieron. Se fueron. Lo que queda es lo
 * que sí se puede contestar con los datos de hoy.
 *
 * Los tres totales (entradas, salidas, reportado) viajan junto con cada
 * material para que la ficha de la derecha no tenga que pedir otra vuelta al
 * servidor con cada clic. */
api.getInventario = (token) => {
  const u = exigir(token);
  /* El costo es dinero: solo lo ve quien tiene el módulo de cotización,
     igual que en el tablero. Esconderlo en el navegador no es esconderlo. */
  const vePrecios = !!(u.accesos && u.accesos.cotizacion);
  const tot = totalesDeMovimientos();
  const materiales = db.prepare('SELECT * FROM materiales WHERE COALESCE(es_servicio,0)=0 ORDER BY nombre').all().map(m => {
    const t = tot.get(m.id) || { entradas: 0, salidas: 0, reportado: 0 };
    const esServ = !!m.es_servicio;
    const stock = esServ ? 0 : redondea(t.entradas - t.salidas, 2);
    return {
      id: m.id, esServicio: esServ, codigo: m.codigo || '', nombre: m.nombre,
      categoria: m.categoria || '', unidad: m.unidad || '',
      stockMin: Number(m.stock_min) || 0, stock,
      costo: vePrecios ? (Number(m.costo) || 0) : null,
      entradas: redondea(t.entradas, 2),
      salidas: redondea(t.salidas, 2),
      reportado: redondea(t.reportado, 2),
      /* Sobra reportado contra lo que salió → falta capturar la salida.
         No es un error del técnico: es trabajo pendiente del almacén. */
      sinRespaldo: esServ ? 0 : redondea(Math.max(0, t.reportado - t.salidas), 2)
    };
  });
  return { materiales, vePrecios };
};

/* Los movimientos de UN material, para la ficha de la derecha. Se limita a
 * los últimos 40 porque nadie audita más que eso de un vistazo, y traer 500
 * renglones haría lenta una pantalla que se usa con clics seguidos. */
api.movimientosDeMaterial = (token, idMaterial) => {
  exigir(token);
  const id = String(idMaterial || '');
  if (!id) throw new Error('Falta el material.');
  const mat = db.prepare('SELECT * FROM materiales WHERE id=?').get(id);
  if (!mat) throw new Error('No encontré el material ' + id);
  const per = nombreMap('personal'), cli = nombreMap('clientes'), prov = nombreMap('proveedores');
  const movs = [];

  db.prepare('SELECT * FROM entradas WHERE id_material=? ORDER BY fecha DESC, rowid DESC LIMIT 40').all(id)
    .forEach(r => movs.push({
      clase: 'entrada', fecha: r.fecha, cantidad: r.cantidad, unidad: r.unidad || mat.unidad,
      folio: r.id_orden || '', quien: per[r.registro] || r.registro || '',
      contra: prov[r.id_proveedor] || r.id_proveedor || '', notas: r.notas || ''
    }));

  db.prepare('SELECT * FROM salidas WHERE id_material=? ORDER BY fecha DESC, rowid DESC LIMIT 40').all(id)
    .forEach(r => movs.push({
      clase: 'salida', fecha: r.fecha, cantidad: r.cantidad, unidad: r.unidad || mat.unidad,
      folio: r.id_orden || '', quien: per[r.registro] || r.registro || '',
      contra: cli[r.id_cliente] || r.id_cliente || '', notas: r.proyecto || r.notas || ''
    }));

  /* El reporte NO mueve existencia (ver stockDe en db.js). Se muestra aparte
     y marcado, para que se vea que la pieza la instaló alguien sin que eso
     vuelva a descontar del almacén. */
  try {
    db.prepare(`SELECT rm.*, r.fecha, r.id_tecnico, r.id_cliente
                FROM reporte_materiales rm LEFT JOIN reportes r ON r.folio = rm.folio
                WHERE rm.id_material=? AND COALESCE(r.eliminado,0)=0 ORDER BY r.fecha DESC, rm.rowid DESC LIMIT 40`).all(id)
      .forEach(r => movs.push({
        clase: 'reporte', fecha: r.fecha || '', cantidad: r.cantidad, unidad: r.unidad || mat.unidad,
        folio: r.folio || '', quien: per[r.id_tecnico] || r.id_tecnico || '',
        contra: cli[r.id_cliente] || r.id_cliente || '',
        notas: Number(r.adicional) > 0 ? ('adicional: ' + redondea(r.adicional, 2)) : ''
      }));
  } catch (e) { /* base sin reporte_materiales */ }

  movs.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  return { id, nombre: mat.nombre, unidad: mat.unidad || '', movimientos: movs.slice(0, 40) };
};

/* ===================== REPORTES (técnico) ===================== */
function nextFolio() {
  const rows = db.prepare('SELECT folio FROM reportes').all();
  let max = 0; rows.forEach(r => { const n = parseInt(String(r.folio).replace('REP-', ''), 10); if (!isNaN(n) && n > max) max = n; });
  return 'REP-' + String(max + 1).padStart(4, '0');
}
/* Todo lo que la pantalla de reportes necesita para que el técnico teclee lo
 * menos posible. Cada campo que se manda de más aquí es un campo que él no
 * tiene que llenar con el celular en la mano y el guante puesto. */
api.getDatosIniciales = (token) => {
  const u = exigir(token);
  const clientes = db.prepare('SELECT * FROM clientes ORDER BY nombre').all()
    .map(c => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, contacto: c.contacto, telefono: c.telefono, correo: c.correo, direccion: c.direccion }));

  const tecnicos = db.prepare("SELECT id,nombre FROM personal WHERE rol='Técnico' ORDER BY nombre").all();

  /* Los proyectos llevan su cliente para que la pantalla pueda filtrarlos:
     al elegir el cliente, casi siempre queda un solo proyecto y se preselecciona.
     Solo abiertos: reportar trabajo contra uno cerrado suele ser un dedazo. */
  const proyectos = db.prepare(`SELECT id,nombre,id_cliente FROM proyectos
                                WHERE estatus='Abierto' ORDER BY fecha_inicio DESC`).all();

  /* Última visita de este técnico: de ahí se puede proponer cliente, dirección
     y tipo de trabajo, porque lo más común es volver al mismo sitio. */
  const ultima = db.prepare(`SELECT id_cliente,direccion,tipo_trabajo,id_proyecto
                             FROM reportes WHERE id_tecnico=? AND COALESCE(eliminado,0)=0 ORDER BY rowid DESC LIMIT 1`).get(u.id) || null;

  return {
    url: '', folio: nextFolio(),
    tecnicos, clientes, direcciones: direccionesMapa(), proyectos,
    materiales: db.prepare('SELECT id,codigo,nombre,unidad FROM materiales WHERE COALESCE(es_servicio,0)=0 ORDER BY nombre').all(),
    /* Quién entró: si es técnico, la pantalla lo preselecciona y ese campo
       deja de existir para él. */
    yo: { id: u.id, nombre: u.nombre, rol: u.rol, esTecnico: tecnicos.some(t => t.id === u.id) },
    ultima
  };
};
/* ── Fotos del reporte ──────────────────────────────────────────────
 * La pantalla siempre mandó las fotos en datos.fotos, pero esta función
 * nunca las leía: el técnico las tomaba y se descartaban en silencio.
 * Venía de la migración desde Apps Script, donde se subían a Drive.
 * Ahora se guardan en disco, junto a la base, y en link_fotos queda la
 * lista de rutas en JSON.
 */
const DIR_FOTOS = storage.rutaLocal('fotos');   /* fase2-storage-v1 */
const { generarPdfReporte } = require('./pdf-reporte');
const { generarPdfOrden } = require('./pdf-orden');
const DIR_PDF = storage.rutaLocal('pdfs');   /* fase2-storage-v1 */
storage.asegurarCarpetaSync('pdfs');

/* Agregar columna accesos_json a personal si no existe */
try { db.exec("ALTER TABLE personal ADD COLUMN accesos_json TEXT"); } catch(e) {}

const MAX_FOTOS = 12;
const MAX_BYTES_FOTO = 4 * 1024 * 1024;

function guardarFotos(folio, fotos) {
  if (!Array.isArray(fotos) || !fotos.length) return [];
  const carpeta = storage.clave('fotos', folio);   /* fase2-storage-v1 */
  storage.asegurarCarpetaSync(carpeta);
  const rutas = [];
  fotos.slice(0, MAX_FOTOS).forEach((f, i) => {
    if (!f || !f.base64) return;
    /* Solo imágenes: el campo viene del navegador y no se puede confiar
       en que traiga lo que dice. */
    const mime = String(f.mime || 'image/jpeg');
    if (!/^image\/(jpeg|jpg|png|webp)$/.test(mime)) return;
    const buf = Buffer.from(f.base64, 'base64');
    if (!buf.length || buf.length > MAX_BYTES_FOTO) return;
    const ext = mime === 'image/png' ? 'png' : (mime === 'image/webp' ? 'webp' : 'jpg');
    /* El nombre lo pone el servidor a partir del folio, nunca el que mandó
       el navegador: un nombre con ../ escribiría fuera de la carpeta. */
    const archivo = String(i + 1) + '.' + ext;
    storage.guardarArchivoSync(storage.clave(carpeta, archivo), buf);
    rutas.push('/fotos/' + folio + '/' + archivo);
  });
  return rutas;
}

api.crearReporte = (token, datos) => {
  exigir(token);
  const folio = siguienteId('reporte');

  let rutas = [];
  try {
    rutas = guardarFotos(folio, datos.fotos);
  } catch (e) {
    /* Si el disco falla, el reporte NO se pierde: se guarda sin fotos y se
       avisa. Perder el reporte por una foto sería peor que perder la foto. */
    console.error('[' + folio + '] no se pudieron guardar las fotos:', e.message);
  }

  db.prepare(`INSERT INTO reportes(folio,fecha,id_tecnico,id_cliente,direccion,tipo_trabajo,
                descripcion,estatus,url_pdf,link_fotos,hora_inicio,hora_fin,id_proyecto,fecha_instalacion)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(folio, hoy(), datos.idTecnico, datos.idCliente, datos.direccion, datos.tipoTrabajo,
         datos.descripcion, 'Terminado', '', rutas.length ? JSON.stringify(rutas) : '',
         datos.horaInicio || '', datos.horaFin || '', datos.idProyecto || '',
         /^\d{4}-\d{2}-\d{2}$/.test(String(datos.fechaInstalacion || '')) ? datos.fechaInstalacion : '');

  /* El reparto entre "contra lo cotizado" y "adicional" se decide AQUÍ, no en
     la pantalla: el número de pendiente que vio el técnico se calculó al abrir
     y para cuando guarda ya puede estar viejo — otro técnico pudo reportar el
     mismo material mientras tanto. El servidor es el único que ve el estado
     real en este instante. */
  const ins = db.prepare(`INSERT INTO reporte_materiales(id,folio,id_material,descripcion,cantidad,unidad,adicional)
                          VALUES(?,?,?,?,?,?,?)`);
  const adicionales = [];
  (datos.materiales || []).forEach((m, i) => {
    const desc = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(m.idMaterial) || {}).nombre || '';
    const cant = Number(m.cantidad) || 0;
    let adic = 0;

    if (datos.idProyecto) {
      const meta = pendienteDeMaterial(datos.idProyecto, m.idMaterial);
      adic = redondea(Math.max(0, cant - meta), 2);
      if (adic > 0) adicionales.push({ material: desc || m.idMaterial, cantidad: adic, unidad: m.unidad || '' });
    }
    ins.run('RM-' + folio.replace('REP-', '') + '-' + (i + 1), folio, m.idMaterial, desc, cant, m.unidad, adic);
  });

  /* Existencia negativa: el material reportado se descuenta del inventario
     (stockDe resta reporte_materiales). Si queda en negativo casi siempre es
     una entrada de almacén que nadie capturó. Se avisa al técnico ahí mismo,
     que es cuando alguien puede acordarse de dónde salió. */
  const negativos = [];
  (datos.materiales || []).forEach(m => {
    const s = stockDe(m.idMaterial);
    if (s < 0 && !(db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(m.idMaterial) || {}).es_servicio) {
      const nom = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(m.idMaterial) || {}).nombre || m.idMaterial;
      negativos.push({ material: nom, existencia: redondea(s, 2) });
    }
  });

  /* Genera el PDF del reporte con la marca Orange Domotics. Si algo falla,
     el reporte NO se pierde: queda guardado y el PDF se puede regenerar. */
  let urlPdf = '';
  try {
    generarPdfReporte(db, folio, _ruta('pdfs', folio + '.pdf'));
    urlPdf = '/pdfs/' + folio + '.pdf';
    db.prepare('UPDATE reportes SET url_pdf=? WHERE folio=?').run(urlPdf, folio);
  } catch (e) {
    console.error('[' + folio + '] no se pudo generar el PDF:', e.message);
  }

  return {
    folio, urlPdf,
    fotos: rutas.length, fotosEnviadas: (datos.fotos || []).length,
    adicionales, negativos
  };
};

/* Cuánto falta por instalar de un material en un proyecto, AHORA MISMO.
   Se descuenta solo lo que se reportó contra lo cotizado: lo que ya se marcó
   como adicional no consume la meta, porque nunca estuvo prometido. */
function pendienteDeMaterial(idProyecto, idMaterial) {
  const cot = db.prepare(`
    SELECT COALESCE(SUM(cp.cantidad),0) c
    FROM cotizacion_partidas cp JOIN cotizaciones c2 ON c2.id = cp.id_cotizacion
    WHERE c2.id_proyecto=? AND c2.estatus='Autorizada' AND cp.id_material=?`).get(idProyecto, idMaterial).c;

  /* Sin cotización de por medio, la referencia es lo que se compró para el
     proyecto: instalar lo que se compró no es "adicional". */
  const meta = cot > 0 ? cot : db.prepare(
    'SELECT COALESCE(SUM(cantidad),0) c FROM entradas WHERE id_proyecto=? AND id_material=?')
    .get(idProyecto, idMaterial).c;

  const usada = db.prepare(`
    SELECT COALESCE(SUM(rm.cantidad - COALESCE(rm.adicional,0)),0) c
    FROM reporte_materiales rm JOIN reportes r ON r.folio = rm.folio
    WHERE r.id_proyecto=? AND rm.id_material=? AND COALESCE(r.eliminado,0)=0`).get(idProyecto, idMaterial).c;

  return Math.max(0, meta - usada);
}

/* Minutos entre 'HH:MM' y 'HH:MM'. Devuelve null si falta alguna o no
   se entienden; si la salida es menor que la entrada se asume que cruzó
   la medianoche. */
function minutosTrabajados(ini, fin) {
  const m = t => { const x = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
                   return x ? (+x[1]) * 60 + (+x[2]) : null; };
  const a = m(ini), b = m(fin);
  if (a == null || b == null) return null;
  return b >= a ? b - a : (24 * 60 - a) + b;
}

/* Todo lo que cuelga de un proyecto, para llenar el reporte de un solo golpe:
 * su cliente, las direcciones de ese cliente, y sus materiales.
 *
 * Los materiales salen de tres lados y se informan por separado porque
 * significan cosas distintas:
 *   cotizada  → lo que se prometió instalar
 *   comprada  → lo que ya entró al almacén para este proyecto
 *   usada     → lo que los reportes anteriores ya declararon instalado
 * Con eso el técnico ve qué falta por poner, en vez de buscar a ciegas en
 * todo el catálogo.
 */
api.datosDeProyecto = (token, idProyecto) => {
  exigir(token);
  if (!idProyecto) return null;
  const p = db.prepare('SELECT id,nombre,id_cliente,cliente,direccion FROM proyectos WHERE id=?').get(idProyecto);
  if (!p) return null;

  const cotizado = db.prepare(`
    SELECT cp.id_material, SUM(cp.cantidad) cantidad, MIN(cp.unidad) unidad
    FROM cotizacion_partidas cp JOIN cotizaciones c ON c.id = cp.id_cotizacion
    WHERE c.id_proyecto=? AND c.estatus='Autorizada' AND cp.id_material <> '' AND cp.id_material NOT IN (SELECT id FROM materiales WHERE COALESCE(es_servicio,0)=1)
    GROUP BY cp.id_material`).all(idProyecto);

  const comprado = db.prepare(`SELECT id_material, SUM(cantidad) cantidad
                               FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 GROUP BY id_material`).all(idProyecto);

  /* Se separa lo instalado contra lo cotizado de lo adicional: el adicional
     no consume la meta, porque nunca estuvo prometido. */
  const usado = db.prepare(`
    SELECT rm.id_material,
           SUM(rm.cantidad - COALESCE(rm.adicional,0)) contra,
           SUM(COALESCE(rm.adicional,0)) adicional
    FROM reporte_materiales rm JOIN reportes r ON r.folio = rm.folio
    WHERE r.id_proyecto=? AND COALESCE(r.eliminado,0)=0 GROUP BY rm.id_material`).all(idProyecto);

  const mapa = new Map();
  const meter = (id, campo, cant, unidad) => {
    if (!id) return;
    if (!mapa.has(id)) {
      const m = db.prepare('SELECT nombre,unidad FROM materiales WHERE id=?').get(id) || {};
      mapa.set(id, { id, nombre: m.nombre || id, unidad: unidad || m.unidad || '',
                     cotizada: 0, comprada: 0, usada: 0, adicional: 0 });
    }
    mapa.get(id)[campo] += Number(cant) || 0;
  };
  cotizado.forEach(r => meter(r.id_material, 'cotizada', r.cantidad, r.unidad));
  comprado.forEach(r => meter(r.id_material, 'comprada', r.cantidad));
  usado.forEach(r => { meter(r.id_material, 'usada', r.contra); meter(r.id_material, 'adicional', r.adicional); });

  const materiales = [...mapa.values()].map(m => {
    /* Lo pendiente se mide contra lo cotizado; si se compró de más de algo
       que no se cotizó, la referencia es lo comprado. */
    const meta = m.cotizada > 0 ? m.cotizada : m.comprada;
    /* Falta = Cotizado − Instalado − Devuelto */
    m.pendiente = redondea(Math.max(0, meta - m.usada - (m.devuelta || 0)), 2);
    m.instalada = redondea(m.usada + m.adicional, 2);   // lo que de verdad se puso
    return m;
  }).sort((a, b) => b.pendiente - a.pendiente);

  const dirs = db.prepare('SELECT id,etiqueta,direccion FROM direcciones WHERE id_cliente=?').all(p.id_cliente || '');

  return {
    id: p.id, nombre: p.nombre,
    idCliente: p.id_cliente || '', cliente: p.cliente || '',
    direccionProyecto: p.direccion || '',
    direcciones: dirs,
    materiales
  };
};

/* Trabajo ejecutado en un proyecto: horas y visitas, NO pesos.
   La mano de obra se cotiza a precio alzado y no hay tarifa por hora, así
   que convertir horas a dinero daría un número que parece exacto y no lo es.
   Se informan en su propia unidad, al lado del monto cotizado. */
api.trabajoDeProyecto = (token, idProyecto) => {
  exigir(token);
  const filas = db.prepare(`SELECT folio,fecha,id_tecnico,hora_inicio,hora_fin,tipo_trabajo,descripcion
                            FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 ORDER BY fecha, folio`).all(idProyecto);
  const per = nombreMap('personal');
  let minutos = 0, sinHora = 0;
  const visitas = filas.map(r => {
    const min = minutosTrabajados(r.hora_inicio, r.hora_fin);
    if (min == null) sinHora++; else minutos += min;
    return { folio: r.folio, fecha: r.fecha, tecnico: per[r.id_tecnico] || r.id_tecnico,
             horaInicio: r.hora_inicio, horaFin: r.hora_fin,
             horas: min == null ? null : redondea(min / 60, 2),
             tipo: r.tipo_trabajo, descripcion: r.descripcion };
  });
  return { visitas: visitas.length, horas: redondea(minutos / 60, 2), sinHora, filas: visitas };
};

/* ===================== CONSULTAS =====================
 *
 * Consultas tenía siete tipos y cuatro de ellos —clientes, personal,
 * proveedores e inventario— eran una copia de una pantalla que ya existe.
 * Quedan los tres que no tienen otro dueño:
 *
 *   · reportes de servicio  — reportes.html solo CAPTURA. Hasta ahora no
 *     había ninguna pantalla en todo el sistema que enseñara un reporte
 *     terminado, con sus horas, su material y sus fotos.
 *   · órdenes de entrada    — 512 renglones que solo se ven aquí
 *   · órdenes de salida     — 206 renglones que solo se ven aquí
 *
 * Las órdenes se devuelven AGRUPADAS por folio. Una compra de 27 piezas es
 * un documento, no 27 renglones sueltos: verla partida era justo lo que
 * hacía inservible la tabla anterior.
 */
function nombreMap(table) { const m = {}; db.prepare(`SELECT id,nombre FROM ${table}`).all().forEach(r => m[r.id] = r.nombre); return m; }

/* Lo que necesita la lista de las tres secciones, de un solo viaje. El
 * detalle de cada documento se pide aparte, al hacer clic: traer los 718
 * renglones de una vez para que el 99% no se vea es tráfico regalado. */
api.consultasResumen = (token) => {
  const u = exigir(token);
  if (!u.accesos.consultas) throw new Error('No tienes acceso a Consultas.');
  const vePrecios = !!(u.accesos && u.accesos.cotizacion);
  const per = nombreMap('personal'), cli = nombreMap('clientes'), prov = nombreMap('proveedores');
  const pry = {}; db.prepare('SELECT id,nombre FROM proyectos').all().forEach(p => pry[p.id] = p.nombre);

  /* ── Reportes ── */
  const conMat = {};
  try {
    db.prepare(`SELECT folio, COUNT(*) n, SUM(CASE WHEN COALESCE(adicional,0)>0 THEN 1 ELSE 0 END) adic
                FROM reporte_materiales GROUP BY folio`).all()
      .forEach(r => conMat[r.folio] = { n: r.n, adic: r.adic });
  } catch (e) { /* base vieja */ }

  const todosRep = db.prepare('SELECT * FROM reportes ORDER BY fecha DESC, rowid DESC').all().map(r => {
    const m = conMat[r.folio] || { n: 0, adic: 0 };
    return {
      folio: r.folio, fecha: r.fecha,
      tecnico: per[r.id_tecnico] || r.id_tecnico || '',
      cliente: cli[r.id_cliente] || r.id_cliente || '',
      tipo: r.tipo_trabajo || '', estatus: r.estatus || '',
      proyecto: r.id_proyecto ? (pry[r.id_proyecto] || r.id_proyecto) : '',
      minutos: minutosTrabajados(r.hora_inicio, r.hora_fin),
      materiales: m.n, conAdicional: m.adic > 0,
      tienePdf: !!String(r.url_pdf || ''),
      fotos: contarFotos(r), eliminado: !!r.eliminado
    };
  });
  const reportes = todosRep.filter(r => !r.eliminado);   /* reportes-eliminar-v1 */
  const reportesEliminados = u.accesos.personal ? todosRep.filter(r => r.eliminado) : [];

  /* ── Órdenes ── */
  const agrupa = (tabla) => {
    const esE = tabla === 'entradas';
    const col = esE ? 'id_proveedor' : 'id_cliente';
    const nom = esE ? prov : cli;
    const costo = esE ? 'SUM(CASE WHEN COALESCE(costo,0)=0 THEN 1 ELSE 0 END) sinCosto,' : '';
    return db.prepare(`
      SELECT id_orden, MIN(fecha) fecha, COUNT(*) renglones, SUM(cantidad) piezas,
             ${costo} MAX(${col}) contraparte, MAX(registro) registro, MAX(id_proyecto) id_proyecto,
             MAX(COALESCE(anulada,0)) anulada
      FROM ${tabla} WHERE COALESCE(id_orden,'')<>''
      GROUP BY id_orden ORDER BY fecha DESC, id_orden DESC`).all().map(r => ({
        orden: r.id_orden, fecha: r.fecha, anulada: !!r.anulada,
        renglones: r.renglones, piezas: redondea(r.piezas, 2),
        contraparte: nom[r.contraparte] || r.contraparte || '',
        registro: per[r.registro] || r.registro || '',
        proyecto: r.id_proyecto ? (pry[r.id_proyecto] || r.id_proyecto) : '',
        /* Sin permiso de precios no viaja ni la cuenta de renglones sin costo:
           saber cuántos faltan ya es información de compras. */
        sinCosto: (esE && vePrecios) ? r.sinCosto : null
      }));
  };

  /* Para el admin: cuántas solicitudes de anulación están pendientes. */
  let solicitudesPendientes = 0;
  try {
    if (u.accesos.personal) {
      solicitudesPendientes = db.prepare("SELECT COUNT(*) c FROM solicitudes_anulacion WHERE estatus='Pendiente'").get().c;
    }
  } catch (e) {}

  return { vePrecios, reportes, reportesEliminados, entradas: agrupa('entradas'), salidas: agrupa('salidas'),
           esAdmin: !!u.accesos.personal, solicitudesPendientes };
};

/* Cuántas fotos trae un reporte. link_fotos guarda o una liga vieja de Drive
 * (de la época de Apps Script) o la lista de archivos que ahora se escriben
 * en /fotos. Se distinguen porque la nueva es un JSON. */
function contarFotos(r) {
  const v = String(r.link_fotos || '').trim();
  if (!v) return 0;
  try { const a = JSON.parse(v); return Array.isArray(a) ? a.length : 0; }
  catch (e) { return 0; }   /* liga de Drive: no se puede contar desde aquí */
}

api.detalleReporte = (token, folio) => {
  const u = exigir(token);
  if (!(u.accesos.consultas || u.accesos.proyectos)) throw new Error('No tienes acceso a Consultas ni a Proyectos.');
  const r = db.prepare('SELECT * FROM reportes WHERE folio=?').get(String(folio || ''));
  if (!r) throw new Error('No encontré el reporte ' + folio);
  /* Sin acceso a Consultas, solo los reportes que están ligados a un proyecto. */
  if (!u.accesos.consultas && !r.id_proyecto) throw new Error('No tienes acceso a Consultas.');
  const per = nombreMap('personal'), cli = nombreMap('clientes');
  const pry = db.prepare('SELECT nombre FROM proyectos WHERE id=?').get(r.id_proyecto || '') || null;

  let materiales = [];
  try {
    materiales = db.prepare('SELECT * FROM reporte_materiales WHERE folio=? ORDER BY rowid').all(r.folio)
      .map(m => ({
        material: m.descripcion || m.id_material, id: m.id_material,
        cantidad: redondea(m.cantidad, 2), unidad: m.unidad || '',
        adicional: redondea(Number(m.adicional) || 0, 2)
      }));
  } catch (e) { /* base vieja */ }

  let fotos = [];
  const v = String(r.link_fotos || '').trim();
  if (v) { try { const a = JSON.parse(v); if (Array.isArray(a)) fotos = a; } catch (e) {} }

  return {
    folio: r.folio, fecha: r.fecha,
    tecnico: per[r.id_tecnico] || r.id_tecnico || '',
    cliente: cli[r.id_cliente] || r.id_cliente || '',
    direccion: r.direccion || '', tipo: r.tipo_trabajo || '',
    descripcion: r.descripcion || '', estatus: r.estatus || '',
    horaInicio: r.hora_inicio || '', horaFin: r.hora_fin || '',
    fechaInstalacion: r.fecha_instalacion || '',
    minutos: minutosTrabajados(r.hora_inicio, r.hora_fin),
    proyecto: pry ? pry.nombre : '', idProyecto: r.id_proyecto || '',
    /* La liga de Drive de los reportes viejos se manda tal cual: siguen
       sirviendo aunque el PDF nuevo todavía no exista. */
    urlPdf: r.url_pdf || '', fotos,
    ligaFotosVieja: (v && !fotos.length) ? v : '',
    materiales,
    eliminado: !!r.eliminado, eliminadoPor: per[r.eliminado_por] || r.eliminado_por || '', eliminadoFecha: r.eliminado_fecha || '',
    motivoEliminacion: r.motivo_eliminacion || '', esAdmin: !!u.accesos.personal, puedeEliminar: !!(u.accesos.personal || u.accesos.consultas),
    solicitudPendiente: (() => {
      const sp = db.prepare("SELECT * FROM solicitudes_anulacion WHERE id_orden=? AND tipo='reportes' AND estatus='Pendiente' ORDER BY rowid DESC").get(r.folio);
      return sp ? { id: sp.id, quien: per[sp.solicita] || sp.solicita, fecha: sp.fecha, motivo: sp.motivo || '' } : null;
    })()
  };
};

/* reportes-eliminar-v1: eliminar un reporte = marcarlo ELIMINADO (no se borra nada). Solo el administrador; los demás piden autorización (solicitudes_anulacion, tipo 'reportes'). */
(function () {
  const cols = db.prepare('PRAGMA table_info(reportes)').all().map(c => c.name);
  [['eliminado', 'INTEGER DEFAULT 0'], ['eliminado_por', 'TEXT'], ['eliminado_fecha', 'TEXT'], ['motivo_eliminacion', 'TEXT']]
    .forEach(([n, t]) => { if (!cols.includes(n)) db.exec('ALTER TABLE reportes ADD COLUMN ' + n + ' ' + t); });
})();
function _repLibreDeCobranza(folio) {
  let l = null; try { l = db.prepare('SELECT id_cobranza FROM cobranza_reportes WHERE folio=?').get(folio); } catch (e) { /* sin cobranza */ }
  if (l) throw new Error('El reporte ' + folio + ' está en la cuenta de cobranza ' + l.id_cobranza + '. Quítalo de esa cuenta antes de eliminarlo.');
}
function _eliminarReporte(folio, quien, motivo) {
  _repLibreDeCobranza(folio);
  db.prepare('UPDATE reportes SET eliminado=1, eliminado_por=?, eliminado_fecha=?, motivo_eliminacion=? WHERE folio=?')
    .run(quien, hoy(), String(motivo || '').trim().toUpperCase(), folio);
}
api.eliminarReporte = (token, folio, motivo) => {
  const u = exigir(token); folio = String(folio || ''); motivo = String(motivo || '').trim().toUpperCase();
  const r = db.prepare('SELECT folio, COALESCE(eliminado,0) eliminado FROM reportes WHERE folio=?').get(folio);
  if (!r) throw new Error('No encontré el reporte ' + folio + '.');
  if (r.eliminado) throw new Error('El reporte ' + folio + ' ya está eliminado.');
  if (u.accesos.personal) {
    _eliminarReporte(folio, u.id, motivo);
    db.prepare("UPDATE solicitudes_anulacion SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id_orden=? AND tipo='reportes' AND estatus='Pendiente'").run(u.id, hoy(), folio);
    return { ok: true, eliminado: true, folio };
  }
  if (!u.accesos.consultas) throw new Error('No tienes acceso a Consultas.');
  if (!motivo) throw new Error('Escribe el motivo para pedir la eliminación.');
  _repLibreDeCobranza(folio);
  const yaPend = db.prepare("SELECT id FROM solicitudes_anulacion WHERE id_orden=? AND tipo='reportes' AND estatus='Pendiente'").get(folio);
  if (yaPend) return { ok: true, solicitada: true, yaExistia: true, idSolicitud: yaPend.id, folio };
  const id = siguienteId('solicitud');
  db.prepare("INSERT INTO solicitudes_anulacion(id,tipo,id_orden,solicita,fecha,motivo,estatus) VALUES(?, 'reportes', ?, ?, ?, ?, 'Pendiente')").run(id, folio, u.id, hoy(), motivo);
  return { ok: true, solicitada: true, idSolicitud: id, folio };
};
api.restaurarReporte = (token, folio) => {
  const u = exigir(token);
  if (!u.accesos.personal) throw new Error('Solo un administrador puede restaurar un reporte.');
  folio = String(folio || '');
  const r = db.prepare('SELECT COALESCE(eliminado,0) eliminado FROM reportes WHERE folio=?').get(folio);
  if (!r) throw new Error('No encontré el reporte ' + folio + '.');
  if (!r.eliminado) throw new Error('El reporte ' + folio + ' no está eliminado.');
  db.prepare('UPDATE reportes SET eliminado=0, eliminado_por=NULL, eliminado_fecha=NULL, motivo_eliminacion=NULL WHERE folio=?').run(folio);
  return { ok: true, restaurado: true, folio };
};

/* consultas-cotizaciones-v1: cotizaciones y proyectos para el módulo Consultas */
function _puedeVerCotConsulta(u) { return !!(u && u.accesos && (u.accesos.consultas || u.accesos.cotizacion || u.accesos.proyectos)); }
api.consultasCotizaciones = (token) => {
  const u = exigir(token);
  if (!_puedeVerCotConsulta(u)) throw new Error('No tienes acceso a Consultas.');
  const vePrecios = !!(u.accesos && u.accesos.cotizacion);
  const pry = {}; db.prepare('SELECT id,nombre,estatus FROM proyectos').all().forEach(p => pry[p.id] = p);
  const cotizaciones = db.prepare('SELECT id,fecha,cliente,descripcion,estatus,id_proyecto,total,moneda FROM cotizaciones ORDER BY fecha DESC, id DESC').all().map(c => {
    const p = c.id_proyecto ? (pry[c.id_proyecto] || {}) : {};
    return { id: c.id, fecha: c.fecha, cliente: c.cliente || '', descripcion: c.descripcion || '', estatus: c.estatus || '',
             idProyecto: c.id_proyecto || '', proyecto: p.nombre || '', proyectoEstatus: p.estatus || '',
             total: vePrecios ? (Number(c.total) || 0) : null, moneda: c.moneda || 'MXN' };
  });
  return { vePrecios, cotizaciones };
};
api.detalleCotizacionConsulta = (token, id) => {
  const u = exigir(token);
  if (!_puedeVerCotConsulta(u)) throw new Error('No tienes acceso a Consultas.');
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(String(id || ''));
  if (!c) throw new Error('No encontré la cotización ' + id);
  const vePrecios = !!(u.accesos && u.accesos.cotizacion);
  const bloques = [];
  db.prepare('SELECT * FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(c.id).forEach(p => {
    let b = bloques.find(x => x.nombre === (p.bloque || ''));
    if (!b) { b = { nombre: p.bloque || '', partidas: [], subtotal: 0 }; bloques.push(b); }
    const importe = redondea((Number(p.cantidad) || 0) * (Number(p.precio) || 0));
    b.subtotal += importe;
    const mat = p.id_material ? (db.prepare('SELECT es_servicio FROM materiales WHERE id=?').get(p.id_material) || {}) : {};
    b.partidas.push({
      servicio: !p.id_material || !!mat.es_servicio,
      marca: p.marca || '', modelo: p.modelo || '', descripcion: p.descripcion || '',
      unidad: p.unidad || '', cantidad: Number(p.cantidad) || 0,
      precio: vePrecios ? (Number(p.precio) || 0) : null, importe: vePrecios ? importe : null
    });
  });
  bloques.forEach(b => { b.subtotal = vePrecios ? redondea(b.subtotal) : null; });
  let proyecto = null;
  if (c.id_proyecto) {
    const p = db.prepare('SELECT id,nombre,cliente,estatus,responsable,fecha_inicio,fecha_fin FROM proyectos WHERE id=?').get(c.id_proyecto);
    if (p) {
      const resp = (db.prepare('SELECT nombre FROM personal WHERE id=?').get(p.responsable) || {}).nombre || p.responsable || '';
      let reps = [];
      try { reps = db.prepare('SELECT hora_inicio,hora_fin FROM reportes WHERE id_proyecto=? AND COALESCE(eliminado,0)=0').all(p.id); }
      catch (e) { reps = db.prepare('SELECT hora_inicio,hora_fin FROM reportes WHERE id_proyecto=?').all(p.id); }
      let min = 0, conHoras = 0;
      reps.forEach(r => { const m = minutosTrabajados(r.hora_inicio, r.hora_fin); if (m != null) { min += m; conHoras++; } });
      proyecto = {
        id: p.id, nombre: p.nombre || '', cliente: p.cliente || '', estatus: p.estatus || '', responsable: resp,
        fechaInicio: p.fecha_inicio || '', fechaFin: p.fecha_fin || '',
        cotizaciones: db.prepare("SELECT id,estatus FROM cotizaciones WHERE id_proyecto=? AND COALESCE(estatus,'')<>'Cancelada' ORDER BY id").all(p.id),
        reportes: reps.length, minutos: conHoras ? min : null
      };
    }
  }
  return {
    id: c.id, fecha: c.fecha, cliente: c.cliente || '', atencion: c.atencion || '', ciudad: c.ciudad || '', descripcion: c.descripcion || '',
    estatus: c.estatus || '', moneda: c.moneda || 'MXN', vePrecios, proyecto,
    subtotal: vePrecios ? c.subtotal : null, iva: vePrecios ? c.iva : null, total: vePrecios ? c.total : null,
    bloques
  };
};

/* consultas-excel-sat-v1 */
const DIR_SAT = storage.rutaLocal('cotizaciones-sat');   /* fase2-storage-v1 */
api.excelCotizacionConsulta = (token, id) => _enColaDocs(async () => {   /* fase2-async-v1 */
  const u = exigir(token);
  if (!(u.accesos && u.accesos.cotizacion)) throw new Error('Necesitas el permiso de Cotización para bajar precios.');
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(String(id || ''));
  if (!c) throw new Error('No encontré la cotización ' + id);
  const partidas = db.prepare('SELECT * FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(c.id).map(p => {
    const _cu = _catUS(p.id_material, p.unidad, p.clave_sat);
    const _ku = db.prepare('SELECT clave_sat FROM unidades WHERE nombre=?').get(_cu.unidad);
    return { cantidad: Number(p.cantidad) || 0, claveSat: _cu.claveSat, unidad: _cu.unidad, claveUnidad: String((_ku && _ku.clave_sat) || '').trim(), descripcion: p.descripcion || '', precio: Number(p.precio) || 0 };
  });
  if (!partidas.length) throw new Error('La cotización no tiene partidas.');
  await storage.asegurarCarpeta('cotizaciones-sat');   /* fase2-storage-v1 */
  const kTmp = storage.clave('cotizaciones-sat', c.id + '.json'), tmp = storage.rutaLocal(kTmp), salida = _ruta('cotizaciones-sat', c.id + ' SAT.xlsx');
  await storage.guardarArchivo(kTmp, JSON.stringify({ id: c.id, cliente: c.cliente || '', descripcion: c.descripcion || '', partidas }));
  try { await execFileP('python3', [path.join(__dirname, 'generar-cotizacion-sat.py'), tmp, salida], { encoding: 'utf8', timeout: 60000 }); }
  catch (e) { throw new Error('No se pudo generar el Excel: ' + String(e.stderr || e.message).slice(-300)); }
  finally { try { await storage.eliminarArchivo(kTmp); } catch (e) {} }
  return { url: '/descargar/cotizacion-sat/' + encodeURIComponent(c.id + ' SAT.xlsx') };
});

/* ═══════════ administrativo-facturas-v1: ADMINISTRATIVO (facturas de anticipo) ═══════════ */
const DIR_FACT = storage.rutaLocal('facturas');   /* fase2-storage-v1 */
db.exec(`CREATE TABLE IF NOT EXISTS documentos(
  id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT, id_proyecto TEXT, id_cotizacion TEXT, id_cobranza TEXT,
  uuid TEXT, serie TEXT, folio TEXT, fecha TEXT, subtotal REAL, iva REAL, total REAL, rfc_receptor TEXT, moneda TEXT,
  archivo_xml TEXT, archivo_pdf TEXT, sha_xml TEXT, sha_pdf TEXT, subido_por TEXT, fecha_subida TEXT,
  eliminado INTEGER DEFAULT 0, eliminado_por TEXT, fecha_eliminado TEXT, motivo_eliminado TEXT)`);
function _puedeAdmin(u) { return !!(u && u.accesos && (u.accesos.cobranza || u.accesos.personal)); }
function exigirAdministrativo(token) { const u = exigir(token); if (!_puedeAdmin(u)) throw new Error('No tienes acceso al área administrativa.'); return u; }
function _atrib(tag, nombre) { const m = String(tag || '').match(new RegExp('\\b' + nombre + '="([^"]*)"')); return m ? m[1] : ''; }
function _leerCfdi(xml) {
  xml = String(xml || '');
  const comp = (xml.match(/<(?:\w+:)?Comprobante\b[^>]*>/) || [''])[0];
  if (!comp) throw new Error('Ese XML no parece un CFDI (no encuentro el Comprobante).');
  const rec = (xml.match(/<(?:\w+:)?Receptor\b[^>]*>/) || [''])[0];
  const tim = (xml.match(/<(?:\w+:)?TimbreFiscalDigital\b[^>]*>/) || [''])[0];
  const uuid = _atrib(tim, 'UUID').toUpperCase();
  if (!uuid) throw new Error('El XML no está timbrado (no trae UUID).');
  const subtotal = parseFloat(_atrib(comp, 'SubTotal')) || 0, total = parseFloat(_atrib(comp, 'Total')) || 0;
  const trasl = (xml.match(/<(?:\w+:)?Impuestos\b[^>]*TotalImpuestosTrasladados="([^"]*)"/) || [])[1];
  const iva = trasl != null ? (parseFloat(trasl) || 0) : Math.round((total - subtotal) * 100) / 100;
  return { uuid, serie: _atrib(comp, 'Serie'), folio: _atrib(comp, 'Folio'), fecha: _atrib(comp, 'Fecha').slice(0, 10),
           subtotal, iva, total, rfc: _atrib(rec, 'Rfc'), moneda: _atrib(comp, 'Moneda') || 'MXN' };
}
/* administrativo-tipo-v1 */
function _pctDe(d) {
  if (d && d.tipo === 'total') return 100;
  if (d && d.tipo === 'otro') { const p = parseFloat(d.pct); if (!(p > 0 && p <= 100)) throw new Error('El porcentaje debe ser mayor que 0 y hasta 100.'); return Math.round(p * 100) / 100; }
  return 70;
}
function _tipoDoc(pct) { return pct === 70 ? 'Factura de anticipo' : pct === 100 ? 'Factura de pago total' : 'Factura parcial (' + pct + '%)'; }
function _anticipoDe(idCot, pct) {
  const c = db.prepare('SELECT id,total,id_proyecto,estatus,moneda,tipo_cambio FROM cotizaciones WHERE id=?').get(idCot);
  if (!c) throw new Error('No encuentro la cotización ' + idCot);
  return { cot: c, anticipo: Math.round((c.total || 0) * (pct || 70) ) / 100 };
}
function _checaFactura(d) {
  const x = _leerCfdi(Buffer.from(String(d.xmlB64 || ''), 'base64').toString('utf8'));
  let pct = _pctDe(d);
  let { cot, anticipo } = _anticipoDe(d.idCotizacion, pct);
  const resto = d.tipo === 'resto';   /* segunda-factura-v1: finiquito = lo que falta por facturar */
  if (resto) {
    const fi = _factInfo(d.idCotizacion);
    if (fi.restante <= 1) throw new Error('La cotización ' + cot.id + ' ya está facturada al 100%.');
    anticipo = fi.restante; pct = fi.pctResta;
  }
  const avisos = [];
  /* factura-moneda-tc-v1: factura en otra moneda que su cotización (lo normal: cotización en USD, factura en MXN).
     El tipo de cambio de la factura sale de d.tc; si no viene, se sugiere total de la factura ÷ lo esperado.
     El avance de la cotización se lleva con el EQUIVALENTE en la moneda de la cotización. */
  const mf = String(x.moneda || 'MXN').toUpperCase(), mc = String(cot.moneda || 'MXN').toUpperCase();
  const cruzada = mf !== mc, tcCot = Number(cot.tipo_cambio) || 0;
  let tc = 0, tcSug = 0, equiv = x.total;
  const sm = m => m === 'USD' ? 'US$' : '$';
  if (cruzada) {
    if (mc === 'USD') tcSug = anticipo > 0 ? redondea(x.total / anticipo, 4) : tcCot;
    else tcSug = x.total > 0 ? redondea(anticipo / x.total, 4) : tcCot;
    tc = Number(d.tc) > 0 ? redondea(Number(d.tc), 4) : tcSug;
    if (!(tc > 0)) throw new Error('Captura el tipo de cambio de la factura.');
    equiv = mc === 'USD' ? redondea(x.total / tc) : redondea(x.total * tc);
  }
  if (Math.abs(equiv - anticipo) > 1) avisos.push(cruzada
    ? 'Al tipo de cambio ' + tc + ', la factura (' + sm(mf) + x.total.toFixed(2) + ' ' + mf + ') equivale a ' + sm(mc) + equiv.toFixed(2) + ' y no coincide con el ' + pct + '% de ' + cot.id + ' (' + sm(mc) + anticipo.toFixed(2) + ').'
    : 'El total de la factura ($' + x.total.toFixed(2) + ') no coincide con el ' + pct + '% de ' + cot.id + ' ($' + anticipo.toFixed(2) + ').');
  const dup = db.prepare('SELECT id,id_proyecto,id_cotizacion FROM documentos WHERE uuid=? AND COALESCE(eliminado,0)=0').get(x.uuid);
  if (!dup) {   /* segunda-factura-v1: tope del 100% (factura-moneda-tc-v1: con el equivalente) */
    const fi = _factInfo(cot.id);
    if (fi.total > 0 && fi.facturado + equiv > fi.total + 1) throw new Error('Esta factura (' + sm(mc) + equiv.toFixed(2) + (cruzada ? ' equivalentes' : '') + ') rebasa el 100% de ' + cot.id + ': ya se facturó ' + sm(mc) + fi.facturado.toFixed(2) + ' de ' + sm(mc) + fi.total.toFixed(2) + ' y faltan ' + sm(mc) + fi.restante.toFixed(2) + '.');
  }
  return { x, cot, anticipo, pct, avisos, dup, resto, cruzada, tc, tcSug, tcCot, equiv, monedaFact: mf, monedaCot: mc };
}

api.leerFacturaXml = (token, d) => {
  exigirAdministrativo(token);
  const r = _checaFactura(d);
  return { ...r.x, cruzada: r.cruzada, tc: r.tc, tcSug: r.tcSug, tcCot: r.tcCot, equiv: r.equiv, monedaFact: r.monedaFact, monedaCot: r.monedaCot, anticipo: r.anticipo, pct: r.pct, avisos: r.avisos, duplicada: r.dup ? ('Ya está registrada en ' + (r.dup.id_proyecto || '—') + ' / ' + (r.dup.id_cotizacion || '—')) : '' };
};
api.adminProyecto = (token, idProyecto) => {
  exigirAdministrativo(token);
  const cots = db.prepare("SELECT id,fecha,descripcion,total,moneda,tipo_cambio FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY id").all(idProyecto);
  const docs = db.prepare('SELECT id,tipo,id_cotizacion,uuid,serie,folio,fecha,subtotal,iva,total,rfc_receptor,moneda,tc_factura,total_equiv,archivo_xml,archivo_pdf,subido_por,fecha_subida FROM documentos WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 ORDER BY id').all(idProyecto);
  return { puedeQuitar: !!(exigir(token).accesos || {}).personal,
    cotizaciones: cots.map(c => {
      const ds = docs.filter(x => x.id_cotizacion === c.id);
      return { ...c, anticipo: Math.round((c.total || 0) * 0.7 * 100) / 100, facturado: Math.round(ds.reduce((s, x) => s + (x.total || 0), 0) * 100) / 100, pendiente: ds.length === 0 };
    }), documentos: docs };
};
/* cierre-proyectos-v1: aviso de cierre + estado de pago de las facturas del proyecto */
['pago_estado TEXT', 'pago_monto REAL', 'pago_fecha TEXT', 'pago_tc REAL', 'pago_por TEXT', 'pago_trasladado INTEGER DEFAULT 0']
  .forEach(c => { try { db.exec('ALTER TABLE documentos ADD COLUMN ' + c); } catch (e) { /* ya existe */ } });
const _ESTADOS_PAGO = { pendiente: 'Pendiente', parcial: 'Parcial', pagada: 'Pagada' };
const _OT_FIN = /terminad|cancelad|cerrad|completad|finalizad|realizad|anulad/i;
function _cierreEvalua(token, p) {
  const req = [];
  /* 1. Material cotizado comprado e instalado */
  let falta = [];
  try {
    api.comparativoCompras(token, p.id).filas.forEach(f => { if ((f.cantCotizada || 0) > 0 && (f.cantPendiente || 0) > 0.0001) falta.push(f.descripcion || f.idMaterial); });
  } catch (e) { /* sin comparativo */ }
  let sinInstalar = [];
  try {
    (api.datosDeProyecto(token, p.id) || { materiales: [] }).materiales.forEach(m => { if ((m.cotizada || 0) > 0 && (m.pendiente || 0) > 0.0001) sinInstalar.push(m.nombre); });
  } catch (e) { /* sin datos */ }
  const nMat = new Set(falta.concat(sinInstalar)).size;
  req.push({ k: 'material', ok: nMat === 0,
    txt: nMat === 0 ? 'Material cotizado comprado e instalado' : (falta.length ? falta.length + ' material(es) sin comprar' : '') + (falta.length && sinInstalar.length ? ' · ' : '') + (sinInstalar.length ? sinInstalar.length + ' sin instalar' : '') });
  /* 2. Sin reportes abiertos (órdenes de trabajo del proyecto sin terminar) */
  const abiertos = db.prepare(`SELECT id, estatus FROM ordenes_trabajo WHERE id_proyecto=? AND COALESCE(folio_reporte,'')=''`).all(p.id)
    .filter(o => !_OT_FIN.test(String(o.estatus || '')));
  req.push({ k: 'reportes', ok: abiertos.length === 0, txt: abiertos.length === 0 ? 'Sin reportes abiertos' : (abiertos.length === 1 ? 'Hay 1 reporte abierto' : 'Hay ' + abiertos.length + ' reportes abiertos') });
  /* 3. Cotizaciones autorizadas o rechazadas */
  const cots = db.prepare(`SELECT id, estatus FROM cotizaciones WHERE id_proyecto=?`).all(p.id);
  const sinResolver = cots.filter(c => c.estatus === 'Borrador' || c.estatus === 'Enviada');
  const aut = cots.filter(c => c.estatus === 'Autorizada');
  req.push({ k: 'cotizaciones', ok: sinResolver.length === 0 && aut.length > 0,
    txt: sinResolver.length ? sinResolver.length + ' cotización(es) en ' + [...new Set(sinResolver.map(c => c.estatus.toLowerCase()))].join('/') + ' (' + sinResolver.map(c => c.id).join(', ') + ')'
       : aut.length ? 'Cotizaciones autorizadas o rechazadas' : 'No tiene cotizaciones autorizadas' });
  /* 4. Factura registrada para cada cotización autorizada */
  const docs = db.prepare(`SELECT * FROM documentos WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 ORDER BY id`).all(p.id);
  const sinFact = aut.filter(c => !_factInfo(c.id).cerrada);   /* segunda-factura-v1: se exige el 100% facturado */
  req.push({ k: 'factura', ok: aut.length > 0 && sinFact.length === 0,
    txt: !aut.length ? 'Sin factura (no hay cotización autorizada)' : sinFact.length === 0 ? 'Factura registrada' : 'Falta facturar ' + sinFact.map(c => { const f = _factInfo(c.id); return c.id + (f.n ? ' (resta ' + f.pctResta + '%)' : ''); }).join(', ') });
  /* 5. Facturas pagadas */
  const noPag = docs.filter(d => _estadoPagoDoc(d) !== 'Pagada');
  req.push({ k: 'pago', ok: docs.length > 0 && noPag.length === 0,
    txt: !docs.length ? 'Factura pendiente de pago' : noPag.length === 0 ? 'Factura pagada' : (noPag.length === 1 ? 'Factura ' : noPag.length + ' facturas ') + (noPag.some(d => _estadoPagoDoc(d) === 'Parcial') ? 'con pago parcial' : 'pendiente de pago') });
  return { id: p.id, nombre: p.nombre || '', cliente: p.cliente || '', estatus: p.estatus || '', listo: req.every(r => r.ok), req };
}
api.cierreProyecto = (token, idProyecto) => {
  exigir(token);
  const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
  if (!p) throw new Error('No encuentro ese proyecto.');
  return _cierreEvalua(token, p);
};
api.proyectosPorCerrar = (token) => {
  exigir(token);
  return db.prepare(`SELECT * FROM proyectos WHERE estatus IN ('Abierto','En proceso de cierre') ORDER BY id`).all()
    .map(p => _cierreEvalua(token, p)).filter(r => r.listo)
    .map(r => ({ id: r.id, nombre: r.nombre, cliente: r.cliente, req: r.req }));
};
api.cerrarProyecto = (token, idProyecto) => {
  const u = exigir(token);
  const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(idProyecto);
  if (!p) throw new Error('No encuentro ese proyecto.');
  if (p.estatus === 'Cerrado') throw new Error('El proyecto ya está cerrado.');
  const ev = _cierreEvalua(token, p);
  if (!ev.listo) throw new Error('Todavía no cumple para cerrarse: ' + ev.req.filter(r => !r.ok).map(r => r.txt).join('; ') + '.');
  db.prepare(`UPDATE proyectos SET estatus='Cerrado', fecha_fin=CASE WHEN COALESCE(fecha_fin,'')='' THEN ? ELSE fecha_fin END WHERE id=?`).run(_hoyMx(), idProyecto);
  try { sincronizarCobranza(u); } catch (e) { console.error('cierre: no pude crear la cuenta de Cobranza:', e.message); }
  return { ok: true };
};
/* Estado de pago de una factura del proyecto (antes de que exista la cuenta de Cobranza). */
api.facturaEstadoPago = (token, d) => {
  const u = exigirAdministrativo(token);
  d = d || {};
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(Number(d.id));
  if (!f || !f.id_proyecto) throw new Error('No encuentro esa factura.');
  if (db.prepare('SELECT 1 FROM cobranza WHERE id_proyecto=?').get(f.id_proyecto))
    throw new Error('Este proyecto ya tiene cuenta en Cobranza: registra el pago allá.');
  const est = _ESTADOS_PAGO[String(d.estado || '').toLowerCase()];
  if (!est) throw new Error('Elige el estado de pago: Pendiente, Parcial o Pagada.');
  const total = Number(f.total) || 0;
  if (est === 'Pendiente') {
    db.prepare('UPDATE documentos SET pago_estado=NULL, pago_monto=NULL, pago_fecha=NULL, pago_tc=NULL, pago_por=NULL, pago_trasladado=0 WHERE id=?').run(f.id);
    return { ok: true };
  }
  const fecha = String(d.fecha || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Captura la fecha del pago.');
  let monto = est === 'Pagada' ? total : redondea(d.monto);
  if (!(monto > 0)) throw new Error('El monto pagado debe ser mayor a cero.');
  if (est === 'Parcial' && monto >= total - 0.005) throw new Error('El monto alcanza el total de la factura: márcala como Pagada.');
  if (monto > total + 0.005) throw new Error('El monto es mayor al total de la factura.');
  let tc = 0;
  if (String(f.moneda || 'MXN').toUpperCase() === 'USD') {
    tc = Number(d.tc);
    if (!(tc > 0)) throw new Error('La factura es en USD: captura el tipo de cambio del pago.');
  }
  db.prepare('UPDATE documentos SET pago_estado=?, pago_monto=?, pago_fecha=?, pago_tc=?, pago_por=?, pago_trasladado=0 WHERE id=?')
    .run(est, monto, fecha, tc || null, u.nombre || '', f.id);
  return { ok: true };
};
/* Al crearse la cuenta de Cobranza de un proyecto, los pagos capturados en Proyectos pasan como pagos de la cuenta. */
function _trasladaPagosProy(p, idCuenta) {
  const docs = db.prepare(`SELECT * FROM documentos WHERE id_proyecto=? AND COALESCE(eliminado,0)=0 AND pago_estado IN ('Parcial','Pagada') AND COALESCE(pago_trasladado,0)=0 ORDER BY pago_fecha, id`).all(p.id);
  for (const f of docs) {
    const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta), cal = calcCuenta(c);
    let monto = redondea(f.pago_monto);
    if (cal.saldo > 0.005 && monto > cal.saldo) monto = cal.saldo;     // por diferencia de IVA/redondeo no se rebasa el saldo
    if (!(monto > 0)) continue;
    let tipo;
    if (cal.nPagos === 0) tipo = monto >= cal.total - 0.5 ? 'Pago total' : 'Anticipo';
    else tipo = (cal.saldo - monto) <= 0.5 ? 'Finiquito' : 'Abono';
    const usd = cal.moneda === 'USD', tc = usd ? (Number(f.pago_tc) || 0) : 0, mxn = usd ? redondea(monto * tc) : monto;
    const id = siguienteId('pagoCobro');
    db.prepare(`INSERT INTO cobranza_pagos(id,id_cobranza,tipo,fecha,monto,tc,monto_mxn,comentario,registro,fecha_alta) VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .run(id, idCuenta, tipo, f.pago_fecha || _hoyMx(), monto, tc, mxn, 'Capturado en Proyectos', f.pago_por || 'sistema', _ahoraMx());
    db.prepare('UPDATE cobranza_pagos SET id_documento=? WHERE id=?').run(f.id, id);
    db.prepare('UPDATE documentos SET pago_trasladado=1 WHERE id=?').run(f.id);
  }
}
/* adminProyecto: cada factura trae su estado de pago (de Proyectos o, ya en Cobranza, de sus pagos). */
const _adminBaseCierre = api.adminProyecto;
api.adminProyecto = (token, idProyecto) => {
  const r = _adminBaseCierre(token, idProyecto);
  const cta = db.prepare('SELECT id FROM cobranza WHERE id_proyecto=?').get(idProyecto);
  r.enCobranza = !!cta;
  r.documentos = r.documentos.map(x => {
    const f = db.prepare('SELECT moneda,pago_estado,pago_monto,pago_fecha,pago_tc FROM documentos WHERE id=?').get(x.id) || {};
    let pago;
    if (cta) {
      const cobrado = _cobradoDocCob(db.prepare('SELECT * FROM documentos WHERE id=?').get(x.id)), total = Number(x.total) || 0;
      const ult = db.prepare('SELECT fecha FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0 ORDER BY fecha DESC, id DESC').get(x.id);
      pago = { estado: cobrado <= 0.005 ? 'Pendiente' : (total - cobrado <= 1 ? 'Pagada' : 'Parcial'), monto: cobrado, fecha: ult ? ult.fecha : '', tc: 0, fuente: 'cobranza' };
    } else pago = { estado: f.pago_estado || 'Pendiente', monto: f.pago_monto || 0, fecha: f.pago_fecha || '', tc: f.pago_tc || 0, fuente: 'proyecto' };
    return { ...x, moneda: f.moneda || 'MXN', pago };
  });
  return r;
};

api.guardarFacturaAnticipo = (token, d) => {
  const u = exigirAdministrativo(token);
  const r = _checaFactura(d);
  if (r.dup) throw new Error('Esa factura ya está registrada (UUID repetido): ' + (r.dup.id_proyecto || '—') + ' / ' + (r.dup.id_cotizacion || '—') + '.');
  if (r.cot.id_proyecto !== d.idProyecto) throw new Error('La cotización ' + r.cot.id + ' no pertenece al proyecto ' + d.idProyecto + '.');
  if (r.avisos.length && !d.confirmaDiferencia) throw new Error('Falta confirmar: ' + r.avisos.join(' '));
  const pdf = Buffer.from(String(d.pdfB64 || ''), 'base64'), xml = Buffer.from(String(d.xmlB64 || ''), 'base64');
  if (!pdf.length || pdf.slice(0, 5).toString() !== '%PDF-') throw new Error('El PDF no es válido (elige el PDF de la factura).');
  const dir = storage.clave('facturas', String(d.idProyecto).replace(/[^\w.-]/g, '_'));   /* fase2-storage-v1 */
  storage.asegurarCarpetaSync(dir);
  const stem = [d.idProyecto, r.cot.id, r.pct === 70 ? 'anticipo' : r.pct === 100 ? 'total' : 'parcial', r.x.uuid].join('_').replace(/[^\w.-]/g, '_');
  storage.guardarArchivoSync(storage.clave(dir, stem + '.xml'), xml); storage.guardarArchivoSync(storage.clave(dir, stem + '.pdf'), pdf);
  const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const info = db.prepare(`INSERT INTO documentos(tipo,id_proyecto,id_cotizacion,uuid,serie,folio,fecha,subtotal,iva,total,rfc_receptor,moneda,archivo_xml,archivo_pdf,sha_xml,sha_pdf,subido_por,fecha_subida)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run((r.resto ? 'Factura de finiquito' : _tipoDoc(r.pct)), d.idProyecto, r.cot.id, r.x.uuid, r.x.serie, r.x.folio, r.x.fecha, r.x.subtotal, r.x.iva, r.x.total, r.x.rfc, r.x.moneda,
      stem + '.xml', stem + '.pdf', sha(xml), sha(pdf), u.nombre || '', _ahoraMx());
  if (r.cruzada) db.prepare('UPDATE documentos SET tc_factura=?, total_equiv=? WHERE id=?').run(r.tc, r.equiv, info.lastInsertRowid);   /* factura-moneda-tc-v1 */
  return { ok: true, id: info.lastInsertRowid };
};
['tc_factura REAL', 'total_equiv REAL'].forEach(c => { try { db.exec('ALTER TABLE documentos ADD COLUMN ' + c); } catch (e) { /* ya existe */ } });
/* factura-moneda-tc-v1: cambiar el tipo de cambio de una factura que está en otra moneda que su cotización */
api.cambiarTcFactura = (token, id, tc) => {
  exigirAdministrativo(token);
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(Number(id));
  if (!f || !f.id_cotizacion) throw new Error('No encuentro esa factura.');
  const c = db.prepare('SELECT id,total,moneda FROM cotizaciones WHERE id=?').get(f.id_cotizacion);
  if (!c) throw new Error('No encuentro la cotización ' + f.id_cotizacion + '.');
  const mf = String(f.moneda || 'MXN').toUpperCase(), mc = String(c.moneda || 'MXN').toUpperCase();
  if (mf === mc) throw new Error('Esta factura está en la misma moneda que su cotización: no lleva tipo de cambio.');
  tc = redondea(Number(tc), 4);
  if (!(tc > 0 && tc < 1000)) throw new Error('Captura un tipo de cambio válido.');
  if (db.prepare('SELECT 1 FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0').get(f.id))
    throw new Error('Esta factura ya tiene pagos registrados. Para cambiar su tipo de cambio, primero quita esos pagos (en Estado de pago o en Cobranza).');
  const equiv = mc === 'USD' ? redondea(f.total / tc) : redondea(f.total * tc);
  const otros = db.prepare('SELECT COALESCE(SUM(CASE WHEN total_equiv IS NOT NULL THEN total_equiv ELSE total END),0) s FROM documentos WHERE id_cotizacion=? AND id<>? AND COALESCE(eliminado,0)=0').get(c.id, f.id).s;
  const sm = mc === 'USD' ? 'US$' : '$';
  if (otros + equiv > (Number(c.total) || 0) + 1) throw new Error('Con ese tipo de cambio la factura equivale a ' + sm + equiv.toFixed(2) + ' y rebasaría el 100% de ' + c.id + ' (' + sm + Number(c.total || 0).toFixed(2) + ').');
  db.prepare('UPDATE documentos SET tc_factura=?, total_equiv=? WHERE id=?').run(tc, equiv, f.id);
  return { ok: true, tc, equiv };
};
api.quitarFactura = (token, id, motivo) => {
  const u = exigir(token);
  if (!(u.accesos && u.accesos.personal)) throw new Error('Solo un administrador puede quitar una factura.');
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(id);
  if (!f) throw new Error('No encuentro esa factura.');
  const dir = storage.clave('facturas', String(f.id_proyecto).replace(/[^\w.-]/g, '_')), dest = storage.clave('facturas', '_eliminadas');   /* fase2-storage-v1 */
  storage.asegurarCarpetaSync(dest);
  const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  [f.archivo_xml, f.archivo_pdf].forEach(n => { if (!n) return; const o = storage.clave(dir, n); if (storage.existeArchivoSync(o)) storage.moverSync(o, storage.clave(dest, sello + '_' + n)); });
  db.prepare('UPDATE documentos SET eliminado=1, eliminado_por=?, fecha_eliminado=?, motivo_eliminado=? WHERE id=?').run(u.nombre || '', _ahoraMx(), String(motivo || ''), id);
  return { ok: true };
};

/* cobranza-desde-factura-v1: la cuenta de Cobranza del proyecto nace con la PRIMERA factura; el estado de pago de Proyectos se registra como pago en esa cuenta */
function _estadoPagoDoc(d) {
  const cta = db.prepare('SELECT id FROM cobranza WHERE id_proyecto=?').get(d.id_proyecto);
  if (!cta) return d.pago_estado || 'Pendiente';
  const cobrado = _cobradoDocCob(d), total = Number(d.total) || 0;
  return cobrado <= 0.005 ? 'Pendiente' : (total - cobrado <= 1 ? 'Pagada' : 'Parcial');
}
/* Si reportes del proyecto estaban en cuentas "por reportes", la cuenta del proyecto lo deja anotado (la cotización se cobra solo en la del proyecto). */
function _avisaCuentasPorReportes(p, idCuenta) {
  const cs = db.prepare(`SELECT DISTINCT c.id FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio JOIN cobranza c ON c.id=x.id_cobranza
                         WHERE r.id_proyecto=? AND c.id<>? AND c.tipo<>'proyecto'`).all(p.id, idCuenta);
  if (!cs.length) return;
  const conPagos = cs.filter(c => db.prepare('SELECT 1 FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0').get(c.id));
  let nota = '⚠ Reportes de este proyecto están en la(s) cuenta(s) ' + cs.map(c => c.id).join(', ') + ' (por reportes): la cotización se cobra solo en esta cuenta.';
  if (conPagos.length) nota += ' ' + conPagos.map(c => c.id).join(', ') + ' ya tiene(n) pagos: revisa que este proyecto no se haya cobrado ya allá.';
  const act = db.prepare('SELECT notas FROM cobranza WHERE id=?').get(idCuenta);
  db.prepare('UPDATE cobranza SET notas=? WHERE id=?').run(((act && act.notas) ? act.notas + '\n' : '') + nota, idCuenta);
}
/* Estado de pago de una factura: Pendiente / Parcial / Pagada. Con cuenta de Cobranza (la normal) se registra como PAGO de la cuenta. */
api.facturaEstadoPago = (token, d) => {
  const u = exigirAdministrativo(token);
  d = d || {};
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(Number(d.id));
  if (!f || !f.id_proyecto) throw new Error('No encuentro esa factura.');
  const est = _ESTADOS_PAGO[String(d.estado || '').toLowerCase()];
  if (!est) throw new Error('Elige el estado de pago: Pendiente, Parcial o Pagada.');
  const total = Number(f.total) || 0;
  let monto = 0, fecha = '', tc = 0;
  if (est !== 'Pendiente') {
    fecha = String(d.fecha || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Captura la fecha del pago.');
    monto = est === 'Pagada' ? total : redondea(d.monto);
    if (!(monto > 0)) throw new Error('El monto pagado debe ser mayor a cero.');
    if (est === 'Parcial' && monto >= total - 0.005) throw new Error('El monto alcanza el total de la factura: márcala como Pagada.');
    if (monto > total + 0.005) throw new Error('El monto es mayor al total de la factura.');
    if (String(f.moneda || 'MXN').toUpperCase() === 'USD') {
      tc = Number(d.tc);
      if (!(tc > 0)) throw new Error('La factura es en USD: captura el tipo de cambio del pago.');
    }
  }
  try { sincronizarCobranza(u); } catch (e) { console.error('cobranza-desde-factura:', e.message); }
  const cta = db.prepare('SELECT * FROM cobranza WHERE id_proyecto=?').get(f.id_proyecto);
  if (!cta) {   // sin cuenta (no debería pasar): se guarda en la factura y pasa a Cobranza cuando exista la cuenta
    if (est === 'Pendiente') db.prepare('UPDATE documentos SET pago_estado=NULL, pago_monto=NULL, pago_fecha=NULL, pago_tc=NULL, pago_por=NULL, pago_trasladado=0 WHERE id=?').run(f.id);
    else db.prepare('UPDATE documentos SET pago_estado=?, pago_monto=?, pago_fecha=?, pago_tc=?, pago_por=?, pago_trasladado=0 WHERE id=?').run(est, monto, fecha, tc || null, u.nombre || '', f.id);
    return { ok: true };
  }
  const previos = db.prepare('SELECT id, comentario FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0').all(f.id);
  if (previos.some(p => p.comentario !== 'Capturado en Proyectos'))
    throw new Error('Los pagos de esta factura ya se registran en Cobranza: ahí se modifican.');
  db.transaction(() => {
    previos.forEach(p => db.prepare('UPDATE cobranza_pagos SET anulado=1, anulado_por=?, anulado_fecha=?, motivo_anulacion=? WHERE id=?')
      .run(u.nombre || '', _hoyMx(), 'Cambio de estado de pago desde Proyectos', p.id));
    if (est !== 'Pendiente') {
      const cal = calcCuenta(cta);
      if (cal.total <= 0) throw new Error('La cuenta del proyecto aún no tiene monto (necesita una cotización autorizada).');
      if (cal.saldo <= 0.005) throw new Error('La cuenta de Cobranza del proyecto ya está liquidada.');
      /* factura-moneda-tc-v1: factura en pesos de una cuenta en dólares → se descuenta su equivalente al TC de la factura */
      let _mxnF = null, _tcF = 0;
      if (cal.moneda === 'USD' && String(f.moneda || 'MXN').toUpperCase() !== 'USD') {
        _tcF = Number(f.tc_factura) || 0;
        if (!(_tcF > 0)) throw new Error('La factura es en pesos y la cuenta en dólares: falta el tipo de cambio de la factura (captúralo con "Cambiar TC").');
        _mxnF = monto; monto = redondea(monto / _tcF); d.__montoDoc = _mxnF;
      }
      if (monto > cal.saldo) monto = cal.saldo;       // por diferencias de IVA o redondeo no se rebasa el saldo
      let tipo;
      if (cal.nPagos === 0) tipo = monto >= cal.total - 0.5 ? 'Pago total' : 'Anticipo';
      else tipo = (cal.saldo - monto) <= 0.5 ? 'Finiquito' : 'Abono';
      const usd = cal.moneda === 'USD', tcp = usd ? (_mxnF !== null ? _tcF : tc) : 0, mxn = _mxnF !== null ? _mxnF : (usd ? redondea(monto * tcp) : monto);   /* factura-moneda-tc-v1 */
      const id = siguienteId('pagoCobro');
      db.prepare('INSERT INTO cobranza_pagos(id,id_cobranza,tipo,fecha,monto,tc,monto_mxn,comentario,registro,fecha_alta) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(id, cta.id, tipo, fecha, monto, tcp, mxn, 'Capturado en Proyectos', u.nombre || '', _ahoraMx());
      db.prepare('UPDATE cobranza_pagos SET id_documento=? WHERE id=?').run(f.id, id);
    }
    db.prepare('UPDATE documentos SET pago_estado=?, pago_monto=?, pago_fecha=?, pago_tc=?, pago_por=?, pago_trasladado=1 WHERE id=?')
      .run(est === 'Pendiente' ? null : est, est === 'Pendiente' ? null : (d.__montoDoc != null ? d.__montoDoc : monto), est === 'Pendiente' ? null : fecha, est === 'Pendiente' ? null : (tc || null), est === 'Pendiente' ? null : (u.nombre || ''), f.id);
  })();
  return { ok: true };
};
/* adminProyecto: dice si el estado de pago de cada factura se puede cambiar desde Proyectos (no si ya hay pagos capturados en Cobranza). */
const _adminBaseDF = api.adminProyecto;
api.adminProyecto = (token, idProyecto) => {
  const r = _adminBaseDF(token, idProyecto);
  const cta = db.prepare('SELECT id FROM cobranza WHERE id_proyecto=?').get(idProyecto);
  r.cuentaCobranza = cta ? cta.id : '';
  r.documentos = r.documentos.map(x => {
    const pr = db.prepare("SELECT comentario FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0").all(x.id);
    return { ...x, pago: { ...(x.pago || {}), editable: !pr.some(p => p.comentario !== 'Capturado en Proyectos') } };
  });
  return r;
};
/* Al registrar una factura, la cuenta de Cobranza del proyecto nace de inmediato (con su saldo por cobrar). */
const _guardaFacturaDF = api.guardarFacturaAnticipo;
api.guardarFacturaAnticipo = (token, d) => {
  const r = _guardaFacturaDF(token, d);
  try { sincronizarCobranza(exigirAdministrativo(token)); } catch (e) { console.error('cobranza-desde-factura: no pude crear la cuenta:', e.message); }
  return r;
};

/* segunda-factura-v1: una cotización admite varias facturas hasta sumar el 100%; al llegar al 100% se cierra la subida */
function _factInfo(idCot) {
  const c = db.prepare('SELECT total FROM cotizaciones WHERE id=?').get(idCot) || {};
  const total = Number(c.total) || 0;
  const fact = db.prepare('SELECT COALESCE(SUM(CASE WHEN total_equiv IS NOT NULL THEN total_equiv ELSE total END),0) s, COUNT(*) n FROM documentos WHERE id_cotizacion=? AND COALESCE(eliminado,0)=0').get(idCot);
  const facturado = Math.round((fact.s || 0) * 100) / 100;
  const restante = Math.max(0, Math.round((total - facturado) * 100) / 100);
  return { total, facturado, restante, n: fact.n || 0, cerrada: fact.n > 0 && restante <= 1,
           pctFact: total > 0 ? Math.round(facturado * 10000 / total) / 100 : 0, pctResta: total > 0 ? Math.round(restante * 10000 / total) / 100 : 0 };
}
const _adminBaseSF = api.adminProyecto;
api.adminProyecto = (token, idProyecto) => {
  const r = _adminBaseSF(token, idProyecto);
  r.cotizaciones = r.cotizaciones.map(c => {
    const f = _factInfo(c.id);
    return { ...c, facturado: f.facturado, restante: f.restante, pctFact: f.pctFact, pctResta: f.pctResta, cerrada: f.cerrada, nFacturas: f.n, pendiente: !f.cerrada };
  });
  return r;
};

/* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════
   Marca una orden (OE/OS con todos sus renglones) como ANULADA. Los renglones
   anulados dejan de contar en el inventario (ver stockDe en db.js): anular una
   entrada descuenta lo que sumó; anular una salida regresa lo que restó.

   - Admin: anula al instante.
   - Almacén (no admin): crea una SOLICITUD que un admin debe autorizar. */
function marcarOrdenAnulada(tabla, idOrden, idUsuario, motivo) {
  return db.prepare(
    `UPDATE ${tabla} SET anulada=1, anulada_por=?, anulada_fecha=?, motivo_anulacion=?
     WHERE id_orden=? AND COALESCE(anulada,0)=0`
  ).run(idUsuario, hoy(), motivo || '', idOrden).changes;
}

/* Materiales que quedarían en negativo tras anular (aviso, no bloqueo). */
function negativosTras(idOrden, tabla) {
  const ids = db.prepare(`SELECT DISTINCT id_material FROM ${tabla} WHERE id_orden=?`).all(idOrden).map(r => r.id_material);
  const neg = [];
  ids.forEach(id => { if (id) { const s = stockDe(id); if (s < 0) {
    const nom = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(id) || {}).nombre || id;
    neg.push({ id, nombre: nom, stock: s });
  }}});
  return neg;
}

/* ═══════ SOLICITUDES DE CAMBIO DE COSTO EN COTIZACIÓN ═════════════
   Flujo: usuario solicita → admin autoriza → costo se actualiza.
   Igual al flujo de anulación de órdenes. */
db.exec(`CREATE TABLE IF NOT EXISTS solicitudes_costo(
  id TEXT PRIMARY KEY,
  id_cotizacion TEXT, id_partida TEXT,
  costo_actual REAL, costo_nuevo REAL,
  solicita TEXT, fecha TEXT, motivo TEXT,
  estatus TEXT DEFAULT 'Pendiente',
  resuelta_por TEXT, resuelta_fecha TEXT)`);

/* solicitudes-costo-quitado-v1: se quitaron solicitarCambioCosto, solicitudesCostoPendientes y resolverCambioCosto (nunca estuvieron conectados). La tabla solicitudes_costo se conserva. */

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

api.anularOrden = (token, tipo, idOrden, motivo) => {
  const u = exigir(token);
  if (!u.accesos.almacen) throw new Error('No tienes acceso a Almacén.');
  const tabla = tipo === 'entradas' ? 'entradas' : (tipo === 'salidas' ? 'salidas' : null);
  if (!tabla) throw new Error('Tipo desconocido: ' + tipo);
  const orden = String(idOrden || '');
  const filas = db.prepare(`SELECT COALESCE(anulada,0) anulada FROM ${tabla} WHERE id_orden=?`).all(orden);
  if (!filas.length) throw new Error('No encontré la orden ' + orden);
  if (filas.every(f => f.anulada)) throw new Error('La orden ' + orden + ' ya está anulada.');

  /* Usuario de almacén sin ser admin: se registra una solicitud pendiente. */
  if (!u.accesos.personal) {
    const yaPend = db.prepare("SELECT id FROM solicitudes_anulacion WHERE id_orden=? AND estatus='Pendiente'").get(orden);
    if (yaPend) return { ok: true, solicitada: true, yaExistia: true, idSolicitud: yaPend.id };
    const id = siguienteId('solicitud');
    db.prepare(`INSERT INTO solicitudes_anulacion(id,tipo,id_orden,solicita,fecha,motivo,estatus)
                VALUES(?,?,?,?,?,?, 'Pendiente')`).run(id, tabla, orden, u.id, hoy(), motivo || '');
    return { ok: true, solicitada: true, idSolicitud: id };
  }

  /* Admin: anula directo. */
  const n = marcarOrdenAnulada(tabla, orden, u.id, motivo);
  /* Si había una solicitud pendiente de esta orden, queda resuelta. */
  db.prepare("UPDATE solicitudes_anulacion SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id_orden=? AND estatus='Pendiente'").run(u.id, hoy(), orden);
  return { ok: true, anulada: true, renglones: n, negativos: negativosTras(orden, tabla) };
};

/* Lista de solicitudes pendientes, para el admin. */
api.solicitudesAnulacion = (token) => {
  const u = exigir(token);
  if (!u.accesos.personal) throw new Error('Solo un administrador puede ver las solicitudes.');
  const per = nombreMap('personal');
  const filas = db.prepare("SELECT * FROM solicitudes_anulacion WHERE estatus='Pendiente' ORDER BY rowid DESC").all();
  return filas.map(s => {
    if (s.tipo === 'reportes') {
      const i = db.prepare('SELECT COUNT(*) renglones, SUM(cantidad) piezas FROM reporte_materiales WHERE folio=?').get(s.id_orden) || {};
      return { id: s.id, tipo: 'reportes', orden: s.id_orden, fecha: s.fecha, motivo: s.motivo || '',
               solicita: per[s.solicita] || s.solicita, renglones: i.renglones || 0, piezas: redondea(i.piezas || 0, 2) };
    }
    const tabla = s.tipo === 'entradas' ? 'entradas' : 'salidas';
    const info = db.prepare(`SELECT COUNT(*) renglones, SUM(cantidad) piezas FROM ${tabla} WHERE id_orden=?`).get(s.id_orden) || {};
    return { id: s.id, tipo: s.tipo, orden: s.id_orden, fecha: s.fecha, motivo: s.motivo || '',
             solicita: per[s.solicita] || s.solicita, renglones: info.renglones || 0, piezas: redondea(info.piezas || 0, 2) };
  });
};

/* El admin autoriza (aprobar=true) o rechaza una solicitud. */
api.resolverAnulacion = (token, idSolicitud, aprobar) => {
  const u = exigir(token);
  if (!u.accesos.personal) throw new Error('Solo un administrador puede resolver solicitudes.');
  const s = db.prepare("SELECT * FROM solicitudes_anulacion WHERE id=?").get(String(idSolicitud || ''));
  if (!s) throw new Error('No encontré la solicitud ' + idSolicitud);
  if (s.estatus !== 'Pendiente') throw new Error('Esa solicitud ya fue ' + s.estatus.toLowerCase() + '.');
  if (s.tipo === 'reportes') {   /* reportes-eliminar-v1 */
    if (aprobar) {
      _eliminarReporte(s.id_orden, s.solicita, s.motivo);
      db.prepare("UPDATE solicitudes_anulacion SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
      return { ok: true, eliminado: true, orden: s.id_orden, folio: s.id_orden };
    }
    db.prepare("UPDATE solicitudes_anulacion SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
    return { ok: true, rechazada: true, orden: s.id_orden, folio: s.id_orden };
  }
  const tabla = s.tipo === 'entradas' ? 'entradas' : 'salidas';
  if (aprobar) {
    const n = marcarOrdenAnulada(tabla, s.id_orden, s.solicita, s.motivo);
    db.prepare("UPDATE solicitudes_anulacion SET estatus='Autorizada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
    return { ok: true, anulada: true, orden: s.id_orden, renglones: n, negativos: negativosTras(s.id_orden, tabla) };
  } else {
    db.prepare("UPDATE solicitudes_anulacion SET estatus='Rechazada', resuelta_por=?, resuelta_fecha=? WHERE id=?").run(u.id, hoy(), s.id);
    return { ok: true, rechazada: true, orden: s.id_orden };
  }
};

api.detalleOrden = (token, tipo, idOrden) => {
  const u = exigir(token);
  if (!u.accesos.consultas) throw new Error('No tienes acceso a Consultas.');
  const esE = tipo === 'entradas';
  if (!esE && tipo !== 'salidas') throw new Error('Tipo desconocido: ' + tipo);
  const vePrecios = !!(u.accesos && u.accesos.cotizacion);
  const orden = String(idOrden || '');
  const filas = db.prepare(`SELECT * FROM ${esE ? 'entradas' : 'salidas'}
                            WHERE id_orden=? ORDER BY rowid`).all(orden);
  if (!filas.length) throw new Error('No encontré la orden ' + orden);

  const per = nombreMap('personal'), cli = nombreMap('clientes'), prov = nombreMap('proveedores');
  const pry = {}; db.prepare('SELECT id,nombre FROM proyectos').all().forEach(p => pry[p.id] = p.nombre);
  const p = filas[0];

  let solicitudPend = null;
  try {
    solicitudPend = db.prepare("SELECT s.*, per.nombre quien FROM solicitudes_anulacion s LEFT JOIN personal per ON per.id=s.solicita WHERE s.id_orden=? AND s.estatus='Pendiente' ORDER BY s.rowid DESC LIMIT 1").get(orden) || null;
  } catch (e) {}

  return {
    orden, tipo, fecha: p.fecha,
    anulada: !!p.anulada,
    anuladaPor: p.anulada_por ? (per[p.anulada_por] || p.anulada_por) : '',
    anuladaFecha: p.anulada_fecha || '',
    motivoAnulacion: p.motivo_anulacion || '',
    esAdmin: !!u.accesos.personal,
    puedeAnular: !!u.accesos.almacen,
    solicitudPendiente: solicitudPend ? { id: solicitudPend.id, quien: solicitudPend.quien || solicitudPend.solicita, fecha: solicitudPend.fecha, motivo: solicitudPend.motivo } : null,
    contraparte: esE ? (prov[p.id_proveedor] || p.id_proveedor || '')
                     : (cli[p.id_cliente] || p.id_cliente || ''),
    etiquetaContraparte: esE ? 'Proveedor' : 'Cliente',
    registro: per[p.registro] || p.registro || '',
    proyecto: p.id_proyecto ? (pry[p.id_proyecto] || p.id_proyecto) : (esE ? '' : (p.proyecto || '')),
    notas: p.notas || '',
    total: vePrecios && esE
      ? redondea(filas.reduce((s, f) => s + (Number(f.costo) || 0) * (Number(f.cantidad) || 0), 0), 2)
      : null,
    renglones: filas.map(f => ({
      material: f.descripcion || f.id_material, id: f.id_material,
      cantidad: redondea(f.cantidad, 2), unidad: f.unidad || '',
      costo: (vePrecios && esE) ? (Number(f.costo) || 0) : null,
      notas: f.notas || ''
    }))
  };
};
api.getConsulta = (token, tipo) => {
  const u = exigir(token);
  if (!u.accesos.consultas) throw new Error('No tienes acceso a Consultas.');
  const per = nombreMap('personal'), cli = nombreMap('clientes'), prov = nombreMap('proveedores');
  if (tipo === 'reportes') {
    const filas = db.prepare('SELECT * FROM reportes WHERE COALESCE(eliminado,0)=0 ORDER BY rowid DESC').all().map(r => ({
      folio: r.folio, fecha: r.fecha, tecnico: per[r.id_tecnico] || r.id_tecnico, cliente: cli[r.id_cliente] || r.id_cliente,
      direccion: r.direccion, tipo: r.tipo_trabajo, estatus: r.estatus, pdf: r.url_pdf
    }));
    return { tipo, agrupable: false, filtroTecnico: true, columnas: [['folio', 'Folio'], ['fecha', 'Fecha'], ['tecnico', 'Técnico'], ['cliente', 'Cliente'], ['direccion', 'Dirección'], ['tipo', 'Tipo'], ['estatus', 'Estatus']], filas };
  }
  if (tipo === 'entradas' || tipo === 'salidas') {
    const esE = tipo === 'entradas';
    const filas = db.prepare(`SELECT * FROM ${tipo} ORDER BY rowid DESC`).all().map(r => {
      const f = { orden: r.id_orden, fecha: r.fecha, material: r.descripcion, cantidad: r.cantidad, unidad: r.unidad, cliente: cli[r.id_cliente] || r.id_cliente, registro: per[r.registro] || r.registro };
      if (esE) f.proveedor = prov[r.id_proveedor] || r.id_proveedor; else f.proyecto = r.proyecto;
      return f;
    });
    const cols = [['orden', 'Orden'], ['fecha', 'Fecha'], ['material', 'Material'], ['cantidad', 'Cantidad'], ['unidad', 'Unidad'], ['cliente', 'Cliente']];
    cols.push(esE ? ['proveedor', 'Proveedor'] : ['proyecto', 'Proyecto']); cols.push(['registro', 'Registró']);
    return { tipo, agrupable: true, grupo: 'orden', columnas: cols, filas };
  }
  if (tipo === 'inventario') {
    const filas = db.prepare('SELECT * FROM materiales').all().map(m => ({ codigo: m.codigo, producto: m.nombre, categoria: m.categoria, unidad: m.unidad, stockMin: m.stock_min, stock: stockDe(m.id), bajo: stockDe(m.id) <= m.stock_min }));
    return { tipo, agrupable: false, columnas: [['codigo', 'Código'], ['producto', 'Producto'], ['categoria', 'Categoría'], ['unidad', 'Unidad'], ['stockMin', 'Stock mín.'], ['stock', 'Stock']], filas };
  }
  if (tipo === 'clientes') {
    const filas = db.prepare('SELECT * FROM clientes ORDER BY rowid DESC').all().map(c => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, contacto: c.contacto, telefono: c.telefono, correo: c.correo, direccion: c.direccion }));
    return { tipo, agrupable: false, columnas: [['id', 'ID'], ['nombre', 'Nombre'], ['tipo', 'Tipo'], ['contacto', 'Contacto'], ['telefono', 'Teléfono'], ['correo', 'Correo'], ['direccion', 'Dirección']], filas };
  }
  if (tipo === 'personal') {
    const filas = db.prepare('SELECT * FROM personal ORDER BY rowid DESC').all().map(r => ({ id: r.id, nombre: r.nombre, rol: r.rol, nivel: r.nivel, usuario: r.usuario, telefono: r.telefono, almacen: r.acceso_almacen, estatus: r.estatus }));
    return { tipo, agrupable: false, columnas: [['id', 'ID'], ['nombre', 'Nombre'], ['rol', 'Rol'], ['nivel', 'Nivel'], ['usuario', 'Usuario'], ['telefono', 'Teléfono'], ['almacen', 'Almacén'], ['estatus', 'Estatus']], filas };
  }
  if (tipo === 'proveedores') {
    const filas = db.prepare('SELECT * FROM proveedores ORDER BY rowid DESC').all().map(p => ({ id: p.id, nombre: p.nombre, tipo: p.tipo, contacto: p.contacto, telefono: p.telefono, correo: p.correo, direccion: p.direccion }));
    return { tipo, agrupable: false, columnas: [['id', 'ID'], ['nombre', 'Nombre'], ['tipo', 'Tipo'], ['contacto', 'Contacto'], ['telefono', 'Teléfono'], ['correo', 'Correo'], ['direccion', 'Dirección']], filas };
  }
  throw new Error('Tipo desconocido: ' + tipo);
};

/* ===================== TABLERO =====================
 * Números para la pantalla de inicio. Todo se calcula de la base en vivo:
 * aquí NO se guarda nada ni se cachea, para que el tablero no pueda
 * contradecir a las pantallas de detalle.
 *
 * El desfase sale del mismo comparativoCompras que usa Proyectos, y por eso
 * respeta las dos separaciones que costó trabajo dejar claras:
 *   - la mano de obra no se compra, así que no cuenta como faltante;
 *   - lo cotizado y aún no comprado es compromiso pendiente, no ahorro.
 */
api.getTablero = (token) => {
  const u = exigir(token);
  /* El tablero enseña dinero: venta, utilidad y sobrecosto. Eso NO puede
     viajar al navegador de quien no tiene el módulo, aunque la pantalla
     luego lo esconda: esconder en el frontend no es proteger. Se recorta
     aquí, del lado del servidor. */
  const vePrecios   = !!(u.accesos && u.accesos.cotizacion);
  const veProyectos = !!(u.accesos && u.accesos.proyectos);
  const veAlmacen   = !!(u.accesos && u.accesos.almacen);

  const puede = { precios: vePrecios, proyectos: veProyectos, almacen: veAlmacen };

  if (!vePrecios && !veProyectos && !veAlmacen) {
    return { puede, cotizaciones: null, proyectos: null, almacen: null,
             recientes: { cotizaciones: [], movimientos: [] } };
  }

  const cot = db.prepare(`
    SELECT estatus, COUNT(*) n, COALESCE(SUM(subtotal*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) venta,
           COALESCE(SUM(costo*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) costo, COALESCE(SUM(utilidad*(CASE WHEN COALESCE(c.moneda,'MXN')='USD' THEN COALESCE(NULLIF(c.tipo_cambio,0),1) ELSE 1 END)),0) utilidad
    FROM cotizaciones c WHERE COALESCE(estatus,'')<>'Cancelada' GROUP BY estatus`).all();
  const porEstatus = {};
  cot.forEach(r => porEstatus[r.estatus || 'Sin estatus'] = r.n);
  const aut = cot.find(r => r.estatus === 'Autorizada') || { n: 0, venta: 0, costo: 0, utilidad: 0 };
  const autUSD = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(subtotal),0) venta FROM cotizaciones WHERE estatus='Autorizada' AND moneda='USD'").get();   /* cotizacion-moneda-v2 */

  const proyectos = veProyectos
    ? db.prepare('SELECT id,nombre,cliente,estatus,fecha_inicio FROM proyectos ORDER BY fecha_inicio DESC').all()
    : [];

  /* Un comparativo por proyecto. Son pocos y la consulta es barata; si algún
     día crece, aquí es donde habría que paginar. */
  let impactoTotal = 0, pendienteTotal = 0, sinCostoTotal = 0;
  const filas = proyectos.map(p => {
    const c = api.comparativoCompras(token, p.id);
    impactoTotal += c.impactoPrecio;
    pendienteTotal += c.pendienteComprar;
    sinCostoTotal += c.renglonesSinCosto;
    return {
      id: p.id, nombre: p.nombre, cliente: p.cliente, estatus: p.estatus,
      totalCotizado: c.totalCotizado, totalReal: c.totalReal,
      impactoPrecio: c.impactoPrecio, impactoPct: c.impactoPct,
      pendienteComprar: c.pendienteComprar, costoServicio: c.costoServicio,
      renglonesSinCosto: c.renglonesSinCosto
    };
  });

  /* Inventario valuado al COSTO del material, no al precio de venta. */
  const mats = veAlmacen
    ? db.prepare('SELECT id,nombre,unidad,stock_min,costo FROM materiales WHERE COALESCE(es_servicio,0)=0').all()
    : [];
  let valorInventario = 0;
  const bajoMinimo = [];
  mats.forEach(m => {
    const s = stockDe(m.id);
    valorInventario += s * (m.costo || 0);
    if ((m.stock_min || 0) > 0 && s < m.stock_min)
      bajoMinimo.push({ id: m.id, nombre: m.nombre, unidad: m.unidad, stock: s, minimo: m.stock_min });
  });

  const movs = veAlmacen ? db.prepare(`
    SELECT id, fecha, descripcion, cantidad, unidad, 'Entrada' tipo, costo, id_proyecto
      FROM entradas
    UNION ALL
    SELECT id, fecha, descripcion, cantidad, unidad, 'Salida' tipo, NULL costo, id_proyecto
      FROM salidas
    ORDER BY fecha DESC, id DESC LIMIT 8`).all() : [];

  const ultimasCot = vePrecios ? db.prepare(`
    SELECT id, fecha, cliente, descripcion, total, estatus, id_proyecto
    FROM cotizaciones WHERE COALESCE(estatus,'')<>'Cancelada' ORDER BY fecha DESC, id DESC LIMIT 6`).all() : [];

  return {
    puede,
    cotizaciones: !vePrecios ? null : {
      total: cot.reduce((a, r) => a + r.n, 0),
      porEstatus,
      autorizadas: aut.n, autorizadasUSD: autUSD.n, ventaAutorizadaUSD: redondea(autUSD.venta),
      ventaAutorizada: redondea(aut.venta),
      utilidadAutorizada: redondea(aut.utilidad),
      utilidadPct: aut.venta > 0 ? redondea(aut.utilidad * 100 / aut.venta, 1) : null
    },
    proyectos: !veProyectos ? null : {
      total: proyectos.length,
      abiertos: proyectos.filter(p => p.estatus === 'Abierto').length,
      impactoPrecio: redondea(impactoTotal),
      pendienteComprar: redondea(pendienteTotal),
      renglonesSinCosto: sinCostoTotal,
      filas
    },
    /* El valor del inventario es dinero: se manda solo a quien ve precios.
       El conteo de materiales y el bajo mínimo sí los necesita almacén. */
    almacen: !veAlmacen ? null : {
      materiales: mats.length,
      valorInventario: vePrecios ? redondea(valorInventario) : null,
      bajoMinimo
    },
    recientes: { cotizaciones: ultimasCot, movimientos: movs }
  };
};

/* ===================== EXPRESS ===================== */
const app = express();
app.use(express.json({ limit: '15mb' }));

/* Ruteo de pantallas por ?p= (reaprovecha la navegación del frontend).
 *
 * El tablero es la pantalla principal. Se logra aquí, mapeando 'inicio' al
 * archivo tablero.html, en vez de editar Login.html y los tres botones de
 * "volver" de almacén, cotización y proyectos: todos apuntan a ?p=inicio y
 * así siguen funcionando sin tocarlos. Un solo lugar que cambiar, y ninguna
 * liga vieja o marcador del navegador se rompe.
 *
 * El menú anterior de tarjetas no se borra: queda en ?p=menu por si hace
 * falta volver a él mientras las demás pantallas se rehacen. */
const RUTAS = { login: 'login', inicio: 'tablero', tablero: 'tablero', menu: 'inicio', reportes: 'reportes', almacen: 'almacen', inventario: 'inventario', clientes: 'clientes', personal: 'personal', proveedores: 'proveedores', consultas: 'consultas', cotizacion: 'cotizacion', proyectos: 'proyectos', calendario: 'calendario', cobranza: 'cobranza', polizas: 'polizas', avisos: 'avisos', test_ios: 'test_ios' };
app.get('/', (req, res) => {
  const p = RUTAS[req.query.p] || 'login';
  res.sendFile(path.join(__dirname, 'public', p + '.html'));
});
app.use(express.static(path.join(__dirname, 'public')));
/* Fotos de los reportes. Van en su propia carpeta y no dentro de public/
   para que no se mezclen con el código de las pantallas al respaldar o
   al desplegar. */
app.use('/fotos', express.static(DIR_FOTOS, { fallthrough: true, maxAge: '7d' }));
/* PDFs de los reportes. Se generan al crear el reporte; este endpoint permite
   además (re)generar el PDF de cualquier folio existente bajo demanda. */
/* permisos-fase2-v1: descargas (/pdfs y /descargar/*, menos las de factura que ya traen su propia guardia).
   Piden sesión (?t=) y Ver en el módulo de la ruta. Sin sesión válida responden una página mínima que toma od_token
   del navegador y reintenta con ?t= (así siguen sirviendo las ligas de Slack); si no hay sesión, pide iniciarla.
   En modo 'registro' la falta de permiso solo se anota; en modo 'bloqueo' responde 403. */
app.use((req, res, next) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const p = String(req.path || '');
    if (!/^\/(pdfs|descargar)(\/|$)/.test(p)) return next();
    if (/^\/descargar\/(factura|factura-cobranza)(\/|$)/.test(p)) return next();
    let t = req.query ? req.query.t : '';
    if (Array.isArray(t)) t = t[0];
    t = String(t || '').split('?')[0].trim();
    if (!t) t = _dsCookie(req, 'od_token');   /* descargas-sesion-v1: también por cookie */
    const u = t ? validarSesion(t) : null;
    if (!u) return res.status(401).set('Cache-Control', 'no-store').type('html').send(_dsAbsoluta(req, _permPaginaDoc('sesion', '')));
    const ruta = _permRutaDescarga(p);
    if (ruta && ruta.m && ruta.m.length) {
      const fallo = _permRevisaDescarga(u, ruta, _permPantalla(req));
      if (fallo) return res.status(403).set('Cache-Control', 'no-store').type('html').send(_dsAbsoluta(req, _permPaginaDoc('permiso', fallo)));
    }
  } catch (e) { console.error('[permisos-fase2] descarga:', e.message); }
  next();
});
/* /permisos-fase2-v1 (descargas) */
app.use('/pdfs', express.static(DIR_PDF, { fallthrough: true, maxAge: 0, setHeaders: res => res.set('Cache-Control', 'no-cache') }));   /* rapidos-v1: antes maxAge '7d' */
app.get('/descargar/orden/:tipo/:folio', (req, res) => {
  const tipo = req.params.tipo === 'entradas' ? 'entradas' : 'salidas';
  const folio = String(req.params.folio || '').replace(/[^A-Za-z0-9-]/g, '');
  try {
    const ruta = _ruta('pdfs', folio + '.pdf');   /* fase2-storage-v1 */
    generarPdfOrden(db, tipo, folio, ruta);
    res.sendFile(ruta);
  } catch (e) {
    res.status(404).send('No se pudo generar el PDF: ' + e.message);
  }
});
app.get('/descargar/reporte/:folio', async (req, res) => {   /* fase2-async-v1 */
  const folio = String(req.params.folio || '').replace(/[^A-Za-z0-9-]/g, '');
  try {
    const kRuta = storage.clave('pdfs', folio + '.pdf');   /* fase2-storage-v1 */
    await _enColaDocs(() => _pdfReporteCompleto(folio, kRuta));
    db.prepare('UPDATE reportes SET url_pdf=? WHERE folio=?').run('/pdfs/' + folio + '.pdf', folio);
    res.sendFile(storage.rutaLocal(kRuta));
  } catch (e) {
    res.status(404).send('No se pudo generar el PDF: ' + e.message);
  }
});

/* ===================== COBRANZA =====================
 * Seguimiento de lo que falta por cobrar de proyectos CERRADOS y de
 * servicios sueltos. Una CUENTA (COB-###) tiene PAGOS (PAG-####) de tipo
 * Anticipo o Abono. El saldo NUNCA se guarda: se calcula siempre como
 * (presupuesto + adicionales, con IVA) − pagos vigentes.
 * Los montos base se capturan SIN IVA y el sistema calcula el IVA.
 * La moneda es de la cuenta; si es USD cada pago lleva su tipo de cambio. */
const DIR_EC = storage.rutaLocal('estados-cuenta');   /* fase2-storage-v1 */
const LEYENDA_IVA = pct => 'El sistema calcula el IVA (' + pct + '%) sobre el monto base; los importes de este estado de cuenta ya lo incluyen.';
function exigirCobranza(token) {
  const u = exigir(token);
  if (!(u.accesos && u.accesos.cobranza)) throw new Error('No tienes acceso a Cobranza.');
  return u;
}
/* Todo proyecto en estatus Cerrado tiene su cuenta. Se crea sola la primera vez. */
function sincronizarCobranza(u) {
  const faltan = db.prepare(`SELECT p.* FROM proyectos p WHERE (p.estatus='Cerrado' OR EXISTS (SELECT 1 FROM documentos d WHERE d.id_proyecto=p.id AND COALESCE(d.eliminado,0)=0))
    AND NOT EXISTS (SELECT 1 FROM cobranza c WHERE c.id_proyecto=p.id)`).all();
  for (const p of faltan) {
    const iva = db.prepare(`SELECT MAX(iva_pct) v FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'`).get(p.id).v;
    db.prepare(`INSERT INTO cobranza(id,tipo,id_proyecto,id_cliente,cliente,concepto,ref,moneda,monto_base,iva_pct,adicionales,notas,fecha_alta,creado_por)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(siguienteId('cuentaCobro'), 'proyecto', p.id, p.id_cliente || '', p.cliente || '', p.nombre || p.id, p.id,
           _monedaProy(p.id), 0, iva == null ? 16 : iva, 0, '', _hoyMx(), u ? u.nombre : 'sistema');
    try { const _c = db.prepare('SELECT id FROM cobranza WHERE id_proyecto=? ORDER BY rowid DESC').get(p.id); if (_c) { _trasladaPagosProy(p, _c.id); _avisaCuentasPorReportes(p, _c.id); } } catch (e) { console.error('cierre-proyectos: no pude pasar los pagos a Cobranza:', e.message); }
  }
}
function calcCuenta(c) {
  const pagos = db.prepare(`SELECT * FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 ORDER BY fecha, id`).all(c.id);
  let base = Number(c.monto_base) || 0, cotizacion = '', nOT = 0, nRep = 0, sinMontoRep = 0, montoCotPry = 0, nPry = 0;
  if (c.tipo === 'proyecto') {
    const r = db.prepare(`SELECT COALESCE(SUM(subtotal),0) s, GROUP_CONCAT(id, ', ') ids
                          FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'`).get(c.id_proyecto);
    base = r.s; cotizacion = r.ids || '';
  } else if (c.tipo === 'mensual') {
    /* Servicio mensual: el monto sale de los reportes vinculados (cada uno con su monto, sin IVA). */
    const r = db.prepare(`SELECT COALESCE(SUM(x.monto),0) s, COUNT(*) n,
                                 SUM(CASE WHEN COALESCE(x.monto,0)<=0 AND (LOWER(r.tipo_trabajo) LIKE '%servicio%' OR r.tipo_trabajo='Ambos' OR COALESCE(r.id_proyecto,'')='') THEN 1 ELSE 0 END) sm
                                 FROM cobranza_reportes x LEFT JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=?`).get(c.id);
    base = r.s; nRep = r.n; sinMontoRep = r.sm || 0;
    /* Reportes de proyecto: suma la cotización autorizada de cada proyecto (una vez por proyecto). */
    const pr = proyectosDeCuenta(c.id);
    montoCotPry = 0; nPry = Object.keys(pr).length;
    Object.keys(pr).forEach(idP => { montoCotPry += montoCotProyecto(idP).monto; });
    base = redondea(base + montoCotPry);
    const ots = db.prepare('SELECT id_ot FROM cobranza_ot WHERE id_cobranza=? ORDER BY id_ot').all(c.id).map(x => x.id_ot);
    nOT = ots.length;
    cotizacion = ots.length ? ots.join(', ')
      : db.prepare('SELECT folio FROM cobranza_reportes WHERE id_cobranza=? ORDER BY folio').all(c.id).map(x => x.folio).join(', ');
  }
  const iva = c.iva_pct == null ? 16 : Number(c.iva_pct), f = 1 + iva / 100;
  const presupuesto = redondea(base * f), adicionalesIva = redondea((Number(c.adicionales) || 0) * f);
  const total = redondea(presupuesto + adicionalesIva);
  const pagado = redondea(pagos.reduce((s, p) => s + p.monto, 0));
  const pagadoMxn = redondea(pagos.reduce((s, p) => s + (p.monto_mxn || 0), 0));
  const saldo = redondea(total - pagado);
  const conAnt = pagos.some(p => p.tipo === 'Anticipo'), nAbonos = pagos.filter(p => p.tipo === 'Abono').length;
  let etapa = 'Sin pagos';
  if (total > 0 && saldo <= 0.005) etapa = 'Liquidada';
  else if (nAbonos > 0) etapa = 'Abonando';
  else if (conAnt) etapa = 'Con anticipo';
  const proy = c.id_proyecto ? db.prepare('SELECT fecha_fin FROM proyectos WHERE id=?').get(c.id_proyecto) : null;
  return {
    id: c.id, tipo: c.tipo, idProyecto: c.id_proyecto || '', idCliente: c.id_cliente || '', cliente: c.cliente || '',
    concepto: c.concepto || '', ref: c.ref || '', moneda: c.moneda || 'MXN', ivaPct: iva,
    montoBase: redondea(base), adicionales: Number(c.adicionales) || 0, adicionalesIva, presupuesto, total,
    pagado, pagadoMxn, saldo, etapa, cotizacion, notas: c.notas || '', nPagos: pagos.length,
    fechaFin: (proy && proy.fecha_fin) || c.fecha_alta || '', ultimoPago: pagos.length ? pagos[pagos.length - 1].fecha : '',
    sinMonto: total <= 0, leyendaIva: LEYENDA_IVA(iva), periodo: c.periodo || '', nOT, nRep, sinMontoRep, montoCotPry, nPry
  };
}
function pagoPub(p) {
  return { id: p.id, tipo: p.tipo, fecha: p.fecha, monto: p.monto, tc: p.tc || 0, montoMxn: p.monto_mxn || 0,
           comentario: p.comentario || '', registro: p.registro || '', anulado: !!p.anulado };
}
api.cobranzaListar = (token) => {
  const u = exigirCobranza(token);
  sincronizarCobranza(u);
  const cuentas = db.prepare('SELECT * FROM cobranza ORDER BY id DESC').all().map(calcCuenta);
  const mes = _hoyMx().slice(0, 7);
  const k = { porCobrarMXN: 0, porCobrarUSD: 0, anticiposMXN: 0, abonosMesMXN: 0, conSaldo: 0 };
  for (const c of cuentas) {
    if (c.saldo > 0.005) { k.conSaldo++; if (c.moneda === 'USD') k.porCobrarUSD += c.saldo; else k.porCobrarMXN += c.saldo; }
  }
  const pg = db.prepare(`SELECT tipo, fecha, monto_mxn FROM cobranza_pagos WHERE COALESCE(anulado,0)=0`).all();
  for (const p of pg) {
    if (p.tipo === 'Anticipo') k.anticiposMXN += p.monto_mxn || 0;
    if (p.tipo !== 'Anticipo' && String(p.fecha).slice(0, 7) === mes) k.abonosMesMXN += p.monto_mxn || 0;
  }
  Object.keys(k).forEach(x => { k[x] = redondea(k[x]); });
  return { puedeEliminar: u.nivel === 'Administrador total', cuentas, kpis: k, clientes: db.prepare('SELECT id,nombre FROM clientes ORDER BY nombre').all() };
};
api.cobranzaDetalle = (token, id) => {
  exigirCobranza(token);
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const pagos = db.prepare(`SELECT * FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 ORDER BY fecha, id`).all(id);
  const det = { cuenta: calcCuenta(c), pagos: pagos.map(pagoPub), ots: [], sueltos: [] };
  if (c.tipo === 'mensual') {
    const ots = db.prepare(`SELECT o.id, o.fecha, o.estatus, o.descripcion, COALESCE(cl.nombre, o.cliente_temporal, '') cliente
                            FROM cobranza_ot x JOIN ordenes_trabajo o ON o.id=x.id_ot LEFT JOIN clientes cl ON cl.id=o.id_cliente
                            WHERE x.id_cobranza=? ORDER BY o.fecha, o.id`).all(id);
    const reps = db.prepare(`SELECT x.folio, x.id_ot, x.monto, x.desc_corta, r.fecha, r.tipo_trabajo, r.descripcion, r.id_proyecto,
                                    COALESCE(p.nombre,'') tecnico
                             FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio LEFT JOIN personal p ON p.id=r.id_tecnico
                             WHERE x.id_cobranza=? ORDER BY r.fecha, x.folio`).all(id);
    const matMap = materialesDe(reps.map(r => r.folio));
    const primeroPry = proyectosDeCuenta(id);
    for (const k in _cachePry) delete _cachePry[k];
    const pubRep = r => ({
      folio: r.folio, fecha: r.fecha, tipo: r.tipo_trabajo || '', tecnico: r.tecnico, idProyecto: r.id_proyecto || '',
      descripcion: String(r.descripcion || '').slice(0, 140), descCorta: r.desc_corta || descPorOmision(r), materiales: matMap[r.folio] || [], proyecto: infoProyecto(r.id_proyecto),
      cot: r.id_proyecto ? { suma: primeroPry[r.id_proyecto] === r.folio, incluidaEn: primeroPry[r.id_proyecto] === r.folio ? '' : primeroPry[r.id_proyecto], monto: montoCotProyecto(r.id_proyecto).monto } : null,
      monto: r.monto || 0, cobrable: reporteCobrable(r.tipo_trabajo, r.id_proyecto)
    });
    det.ots = ots.map(o => ({
      id: o.id, fecha: o.fecha, estatus: o.estatus || '', descripcion: o.descripcion || '', cliente: o.cliente,
      reportes: reps.filter(r => r.id_ot === o.id).map(pubRep)
    }));
    /* Los reportes se pueden ligar directo a la cuenta, sin OT (las OT del calendario aún no se usan a fondo). */
    det.sueltos = reps.filter(r => !r.id_ot).map(pubRep);
  }
  return det;
};
/* Solo un reporte ligado a un PROYECTO no lleva monto (ya hay una cotización detrás).
   Servicio y Ambos se cobran siempre; una instalación que NO está en un proyecto también se cobra, con el monto que captures. */
function reporteCobrable(tipo, idProyecto) { return /Servicio/i.test(tipo || '') || tipo === 'Ambos' || !String(idProyecto || '').trim(); }
/* Servicio suelto (sin proyecto): se captura el monto SIN IVA. */
api.cobranzaNuevaCuenta = (token, d) => {
  const u = exigirCobranza(token);
  d = d || {};
  /* Lo normal: una cuenta "por reportes" (tipo mensual): cliente + nombre; se le vinculan los reportes del técnico y
     se va acumulando. Un cliente puede tener varias cuentas abiertas. 'servicio' (monto manual) queda solo por compatibilidad. */
  const legado = d.tipo === 'servicio';
  const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const hoy = _hoyMx();
  const periodo = /^\d{4}-\d{2}$/.test(String(d.periodo || '')) ? String(d.periodo) : hoy.slice(0, 7);
  let concepto = String(d.concepto || '').trim();
  if (!concepto && !legado) concepto = 'Servicios de ' + MESES[parseInt(periodo.slice(5), 10) - 1] + ' ' + periodo.slice(0, 4);
  const monto = legado ? Number(d.montoBase) : 0;
  if (legado && !(monto > 0)) throw new Error('Captura el monto del servicio (sin IVA).');
  if (!concepto) throw new Error('Describe el servicio.');
  const cli = d.idCliente ? db.prepare('SELECT id,nombre FROM clientes WHERE id=?').get(d.idCliente) : null;
  const nombre = cli ? cli.nombre : String(d.cliente || '').trim();
  if (!nombre) throw new Error('Elige o escribe el cliente.');
  if (!legado && !cli) throw new Error('Elige un cliente de la lista.');
  const moneda = d.moneda === 'USD' ? 'USD' : 'MXN';
  const iva = d.ivaPct == null || d.ivaPct === '' ? 16 : Number(d.ivaPct);
  if (!(iva >= 0 && iva <= 100)) throw new Error('IVA no válido.');
  const id = siguienteId('cuentaCobro');
  db.prepare(`INSERT INTO cobranza(id,tipo,id_proyecto,id_cliente,cliente,concepto,ref,moneda,monto_base,iva_pct,adicionales,notas,fecha_alta,creado_por,periodo)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, legado ? 'servicio' : 'mensual', '', cli ? cli.id : '', nombre, concepto, String(d.ref || '').trim(), moneda, monto, iva, 0, '',
         hoy, u.nombre, periodo);
  return { id };
};
/* Eliminar una cuenta de servicio (solo administrador). Libera sus reportes y OT para poder cobrarlos en otra cuenta.
   Las cuentas de proyecto no se eliminan: nacen solas de un proyecto Cerrado y se volverían a crear. */
api.cobranzaEliminarCuenta = (token, id) => {
  const u = exigirCobranza(token);
  if (u.nivel !== 'Administrador total') throw new Error('Solo el administrador puede eliminar cuentas.');
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
  if (!c) throw new Error('No encuentro esa cuenta.');
  if (c.tipo === 'proyecto') throw new Error('Las cuentas de proyecto no se eliminan: nacen solas con la primera factura del proyecto y solo se manejan desde Administración.');
  db.transaction(() => {
    db.prepare('DELETE FROM cobranza_reportes WHERE id_cobranza=?').run(id);
    db.prepare('DELETE FROM cobranza_ot WHERE id_cobranza=?').run(id);
    db.prepare('DELETE FROM cobranza_pagos WHERE id_cobranza=?').run(id);
    db.prepare('DELETE FROM cobranza WHERE id=?').run(id);
  })();
  return { ok: true };
};
/* Adicionales, notas, moneda y (solo servicios) concepto, monto base e IVA. */
api.cobranzaGuardarCuenta = (token, id, d) => {
  exigirCobranza(token);
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
  if (!c) throw new Error('No encuentro esa cuenta.');
  d = d || {};
  const hayPagos = db.prepare(`SELECT COUNT(*) n FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0`).get(id).n;
  const adic = d.adicionales === '' || d.adicionales == null ? 0 : Number(d.adicionales);
  if (!(adic >= 0)) throw new Error('Los adicionales no pueden ser negativos.');
  const moneda = d.moneda === 'USD' ? 'USD' : 'MXN';
  if (moneda !== (c.moneda || 'MXN') && hayPagos) throw new Error('No se puede cambiar la moneda: la cuenta ya tiene pagos. Anúlalos primero.');
  const notas = String(d.notas || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 4).join('\n');
  let concepto = c.concepto, monto = c.monto_base, iva = c.iva_pct, cliente = c.cliente;
  if (c.tipo === 'mensual') {
    concepto = String(d.concepto || '').trim() || c.concepto;
    iva = d.ivaPct == null || d.ivaPct === '' ? c.iva_pct : Number(d.ivaPct);
    if (!(iva >= 0 && iva <= 100)) throw new Error('IVA no válido.');
  }
  if (c.tipo === 'servicio') {
    concepto = String(d.concepto || '').trim() || c.concepto;
    monto = Number(d.montoBase);
    if (!(monto > 0)) throw new Error('El monto del servicio debe ser mayor a cero.');
    iva = d.ivaPct == null || d.ivaPct === '' ? 16 : Number(d.ivaPct);
    if (!(iva >= 0 && iva <= 100)) throw new Error('IVA no válido.');
  }
  db.transaction(() => {
    db.prepare('UPDATE cobranza SET concepto=?, monto_base=?, iva_pct=?, adicionales=?, moneda=?, notas=? WHERE id=?')
      .run(concepto, monto, iva, adic, moneda, notas, id);
    const nuevo = calcCuenta(db.prepare('SELECT * FROM cobranza WHERE id=?').get(id));
    if (nuevo.saldo < -0.005) throw new Error('Con ese cambio los pagos registrados superarían el total de la cuenta.');   // deshace todo
  })();
  return { ok: true };
};
/* ---- OT y reportes de una cuenta mensual ---- */
function cuentaMensual(id) {
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
  if (!c) throw new Error('No encuentro esa cuenta.');
  if (c.tipo !== 'mensual') throw new Error('Solo las cuentas de servicio mensual llevan OT y reportes.');
  return c;
}
function revisaSaldo(id) {
  const cal = calcCuenta(db.prepare('SELECT * FROM cobranza WHERE id=?').get(id));
  if (cal.saldo < -0.005) throw new Error('Con ese cambio los pagos registrados superarían el total de la cuenta.');
}
/* OT disponibles (las que aún no están en ninguna cuenta). Se filtran por cliente en pantalla. */
api.cobranzaOTDisponibles = (token) => {
  exigirCobranza(token);
  return db.prepare(`SELECT o.id, o.fecha, o.estatus, o.descripcion, o.id_cliente idCliente,
                            COALESCE(cl.nombre, o.cliente_temporal, '') cliente
                     FROM ordenes_trabajo o LEFT JOIN clientes cl ON cl.id=o.id_cliente
                     WHERE o.id NOT IN (SELECT id_ot FROM cobranza_ot) ORDER BY o.fecha DESC, o.id DESC`).all()
    .map(o => ({ ...o, descripcion: String(o.descripcion || '').slice(0, 140), estatus: o.estatus || '' }));
};
/* Reportes que aún no están ligados a ninguna cuenta. */
api.cobranzaReportesDisponibles = (token, idCuenta, todos) => {
  exigirCobranza(token);
  let filtro = '', par = [];
  if (idCuenta && !todos) {
    const c = cuentaMensual(idCuenta);
    /* Los reportes del cliente de la cuenta (por id o, si el cliente está duplicado, por el mismo nombre). */
    filtro = ` AND (r.id_cliente=? OR (cl.nombre IS NOT NULL AND LOWER(TRIM(cl.nombre))=LOWER(TRIM(?))))`;
    par = [c.id_cliente || '', c.cliente || ''];
  }
  const lista = db.prepare(`SELECT r.folio, r.fecha, r.tipo_trabajo tipo, r.descripcion, r.id_cliente idCliente, r.id_proyecto idProyecto,
                            COALESCE(cl.nombre,'') cliente, COALESCE(p.nombre,'') tecnico
                     FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente LEFT JOIN personal p ON p.id=r.id_tecnico
                     WHERE r.folio NOT IN (SELECT folio FROM cobranza_reportes) AND COALESCE(r.eliminado,0)=0` + filtro + ` ORDER BY r.fecha DESC, r.folio DESC`).all(...par)
    .map(r => ({ ...r, descripcion: String(r.descripcion || '').slice(0, 140), cobrable: reporteCobrable(r.tipo, r.idProyecto) }));
  const mm = materialesDe(lista.map(r => r.folio));
  for (const k in _cachePry) delete _cachePry[k];
  return lista.map(r => ({ ...r, materiales: mm[r.folio] || [], proyecto: infoProyecto(r.idProyecto) }));
};
api.cobranzaAgregarOT = (token, idCuenta, idOt) => {
  const u = exigirCobranza(token);
  cuentaMensual(idCuenta);
  const o = db.prepare('SELECT id FROM ordenes_trabajo WHERE id=?').get(String(idOt || ''));
  if (!o) throw new Error('No encuentro esa OT.');
  const ya = db.prepare('SELECT id_cobranza FROM cobranza_ot WHERE id_ot=?').get(o.id);
  if (ya) throw new Error(o.id + ' ya está en la cuenta ' + ya.id_cobranza + '.');
  db.prepare('INSERT INTO cobranza_ot(id_cobranza,id_ot,fecha_alta,registro) VALUES(?,?,?,?)')
    .run(idCuenta, o.id, _hoyMx(), u.nombre);
  return { ok: true };
};
api.cobranzaQuitarOT = (token, idCuenta, idOt) => {
  exigirCobranza(token);
  cuentaMensual(idCuenta);
  db.transaction(() => {
    db.prepare('DELETE FROM cobranza_reportes WHERE id_cobranza=? AND id_ot=?').run(idCuenta, idOt);
    db.prepare('DELETE FROM cobranza_ot WHERE id_cobranza=? AND id_ot=?').run(idCuenta, idOt);
    revisaSaldo(idCuenta);          // si falla, se deshace todo
  })();
  return { ok: true };
};
function vinculaUno(u, idCuenta, idOt, folio, monto) {
  if (idOt && !db.prepare('SELECT 1 FROM cobranza_ot WHERE id_cobranza=? AND id_ot=?').get(idCuenta, idOt)) throw new Error('Esa OT no está en la cuenta.');
  const r = db.prepare('SELECT folio, tipo_trabajo, id_proyecto FROM reportes WHERE folio=?').get(String(folio || ''));
  if (!r) throw new Error('No encuentro el reporte ' + folio + '.');
  const ya = db.prepare('SELECT id_cobranza FROM cobranza_reportes WHERE folio=?').get(r.folio);
  if (ya) throw new Error(r.folio + ' ya está en la cuenta ' + ya.id_cobranza + '.');
  /* cobranza-desde-factura-v1: candado, un reporte de proyecto se cobra en la cuenta del proyecto */
  if (r.id_proyecto && !reporteCobrable(r.tipo_trabajo, r.id_proyecto)) {
    const cp = db.prepare("SELECT id FROM cobranza WHERE tipo='proyecto' AND id_proyecto=?").get(r.id_proyecto);
    if (cp) throw new Error(r.folio + ' es del proyecto ' + r.id_proyecto + ', que se cobra en su propia cuenta (' + cp.id + '). No se vincula a una cuenta por reportes para no cobrarlo dos veces.');
  }
  let m = 0;
  if (reporteCobrable(r.tipo_trabajo, r.id_proyecto)) {
    m = monto === '' || monto == null ? 0 : redondea(monto);
    if (!(m >= 0)) throw new Error('El monto no puede ser negativo.');
  }
  db.prepare('INSERT INTO cobranza_reportes(folio,id_cobranza,id_ot,monto,fecha_alta,registro) VALUES(?,?,?,?,?,?)')
    .run(r.folio, idCuenta, idOt || '', m, _hoyMx(), u.nombre);
}
/* Vincula un reporte (idOt es opcional: '' = directo a la cuenta). */
api.cobranzaVincularReporte = (token, idCuenta, idOt, folio, monto) => {
  const u = exigirCobranza(token);
  cuentaMensual(idCuenta);
  vinculaUno(u, idCuenta, idOt, folio, monto);
  return { ok: true };
};
/* Varios a la vez: items = [{folio, monto}]. Todo o nada. */
api.cobranzaVincularReportes = (token, idCuenta, items, idOt) => {
  const u = exigirCobranza(token);
  cuentaMensual(idCuenta);
  if (!Array.isArray(items) || !items.length) throw new Error('No elegiste ningún reporte.');
  db.transaction(() => { items.forEach(x => vinculaUno(u, idCuenta, idOt || '', x.folio, x.monto)); })();
  return { ok: true, n: items.length };
};
api.cobranzaDesvincularReporte = (token, idCuenta, folio) => {
  exigirCobranza(token);
  cuentaMensual(idCuenta);
  db.transaction(() => {
    db.prepare('DELETE FROM cobranza_reportes WHERE id_cobranza=? AND folio=?').run(idCuenta, folio);
    revisaSaldo(idCuenta);
  })();
  return { ok: true };
};
/* Descripción corta para el renglón del estado de cuenta: primera frase, sin muletillas, cortada en palabra completa. */
/* Monto (sin IVA) de las cotizaciones AUTORIZADAS de un proyecto. */
function montoCotProyecto(idP) {
  const r = db.prepare(`SELECT COALESCE(SUM(subtotal),0) s, GROUP_CONCAT(id, ', ') ids FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'`).get(idP);
  return { monto: Number(r.s) || 0, ids: r.ids || '' };
}
/* Nombre de la cotización del proyecto (la autorizada primero): título, o descripción, o folio + proyecto. */
function nombreCotProyecto(idP) {
  if (!idP) return '';
  const c = db.prepare(`SELECT c.id, c.titulo, c.descripcion, p.nombre pn FROM cotizaciones c LEFT JOIN proyectos p ON p.id=c.id_proyecto
                        WHERE c.id_proyecto=? ORDER BY CASE WHEN c.estatus='Autorizada' THEN 0 ELSE 1 END, c.id LIMIT 1`).get(idP);
  if (!c) return '';
  const t = String(c.titulo || '').replace(/\s+/g, ' ').trim() || String(c.descripcion || '').replace(/\s+/g, ' ').trim() || (c.id + (c.pn ? ' ' + c.pn : ''));
  return t.length > 56 ? t.slice(0, 55).replace(/\s+\S*$/, '').replace(/[\s,:\-–]+$/, '') + '…' : t;
}
/* Descripción que lleva el reporte en el estado de cuenta si nadie la escribió: reporte de proyecto = nombre de su cotización. */
function descPorOmision(r) {
  return (r.id_proyecto && nombreCotProyecto(r.id_proyecto)) || cortaDesc(r.descripcion || r.tipo_trabajo);
}
/* Proyectos cuyos reportes están en la cuenta: la cotización de cada proyecto se suma UNA vez (en su primer reporte). */
function proyectosDeCuenta(idCuenta) {
  const filas = db.prepare(`SELECT x.folio, r.id_proyecto FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio
                            WHERE x.id_cobranza=? ORDER BY r.fecha, x.folio`).all(idCuenta);
  const primero = {};
  filas.forEach(f => { if (f.id_proyecto && !primero[f.id_proyecto]) primero[f.id_proyecto] = f.folio; });
  /* cotizacion-una-vez-v1: la cotización de un proyecto se cobra en UNA sola cuenta: la más antigua que trae un reporte de ese proyecto. */
  Object.keys(primero).forEach(idP => {
    const dueno = db.prepare(`SELECT c.id FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio JOIN cobranza c ON c.id=x.id_cobranza
                              WHERE r.id_proyecto=? GROUP BY c.id ORDER BY c.fecha_alta, c.id LIMIT 1`).get(idP);
    if (dueno && dueno.id !== idCuenta) delete primero[idP];
    /* cobranza-desde-factura-v1: si el proyecto tiene su propia cuenta, esta cuenta no suma su cotización */
    else if (db.prepare("SELECT 1 FROM cobranza WHERE tipo='proyecto' AND id_proyecto=? AND id<>?").get(idP, idCuenta)) delete primero[idP];
  });
  return primero;   // { idProyecto: folioDelPrimerReporte }
}
/* Proyecto de un reporte con su(s) cotización(es) y, si ya existe, la cuenta de cobranza del proyecto (solo informativo). */
const _cachePry = {};
function infoProyecto(idP) {
  if (!idP) return null;
  if (_cachePry[idP] !== undefined) return _cachePry[idP];
  const p = db.prepare('SELECT id, nombre, estatus FROM proyectos WHERE id=?').get(idP);
  if (!p) return (_cachePry[idP] = null);
  const cot = db.prepare(`SELECT id, fecha, estatus, subtotal, iva, total FROM cotizaciones WHERE id_proyecto=? ORDER BY CASE WHEN estatus='Autorizada' THEN 0 ELSE 1 END, id`).all(idP);
  const cta = db.prepare(`SELECT id FROM cobranza WHERE tipo='proyecto' AND id_proyecto=? LIMIT 1`).get(idP);
  return (_cachePry[idP] = { id: p.id, nombre: p.nombre || '', estatus: p.estatus || '',
    cotizaciones: cot.map(c => ({ id: c.id, fecha: c.fecha, estatus: c.estatus || '', subtotal: Number(c.subtotal) || 0, total: Number(c.total) || 0 })),
    cuenta: cta ? cta.id : '' });
}
/* Materiales de los reportes (reporte_materiales): { folio: [{material, cantidad, unidad}] } */
function materialesDe(folios) {
  const out = {};
  if (!folios.length) return out;
  try {
    const q = db.prepare('SELECT folio, id_material, descripcion, cantidad, unidad FROM reporte_materiales WHERE folio IN (' + folios.map(() => '?').join(',') + ') ORDER BY rowid').all(...folios);
    q.forEach(m => { (out[m.folio] = out[m.folio] || []).push({ material: m.descripcion || m.id_material || '', cantidad: Math.round((Number(m.cantidad) || 0) * 100) / 100, unidad: m.unidad || '' }); });
  } catch (e) { /* base sin reporte_materiales */ }
  return out;
}
function cortaDesc(t, max) {
  max = max || 44;
  let s = String(t || '').replace(/\s+/g, ' ').trim();
  s = s.split(/[.;\n]/)[0].trim();
  s = s.replace(/^(se\s+(realiz[oó]|procedi[oó]\s+a|llev[oó]\s+a\s+cabo|efectu[oó]|hizo)\s+|realizaci[oó]n\s+de\s+|se\s+)/i, '').trim();
  if (s.length > max) { const c = s.slice(0, max + 1); const i = c.lastIndexOf(' '); s = (i > max * 0.5 ? c.slice(0, i) : s.slice(0, max)).replace(/[\s,:\-–]+$/, '') + '…'; }
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}
api.cobranzaDescCorta = (token, idCuenta, folio, texto) => {
  exigirCobranza(token);
  cuentaMensual(idCuenta);
  const x = db.prepare('SELECT folio FROM cobranza_reportes WHERE id_cobranza=? AND folio=?').get(idCuenta, folio);
  if (!x) throw new Error('Ese reporte no está en la cuenta.');
  const t = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 56);
  db.prepare('UPDATE cobranza_reportes SET desc_corta=? WHERE id_cobranza=? AND folio=?').run(t || null, idCuenta, folio);
  return { ok: true };
};
api.cobranzaMontoReporte = (token, idCuenta, folio, monto) => {
  exigirCobranza(token);
  cuentaMensual(idCuenta);
  const x = db.prepare('SELECT x.folio, r.tipo_trabajo, r.id_proyecto FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? AND x.folio=?').get(idCuenta, folio);
  if (!x) throw new Error('Ese reporte no está en la cuenta.');
  if (!reporteCobrable(x.tipo_trabajo, x.id_proyecto)) throw new Error('Un reporte ligado a un proyecto no lleva monto: ya tiene su cotización.');
  const m = monto === '' || monto == null ? 0 : redondea(monto);
  if (!(m >= 0)) throw new Error('El monto no puede ser negativo.');
  db.transaction(() => {
    db.prepare('UPDATE cobranza_reportes SET monto=? WHERE id_cobranza=? AND folio=?').run(m, idCuenta, folio);
    revisaSaldo(idCuenta);
  })();
  return { ok: true };
};
api.cobranzaRegistrarPago = (token, idCuenta, d) => {
  const u = exigirCobranza(token);
  d = d || {};
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const cal = calcCuenta(c);
  if (cal.total <= 0) throw new Error('La cuenta no tiene monto a cobrar todavía. Captura el presupuesto (cotización autorizada) o el monto del servicio.');
  /* cobranza-finiquito-v1 */
  const tipo = ({ 'Anticipo': 'Anticipo', 'Abono': 'Abono', 'Finiquito': 'Finiquito', 'Pago total': 'Pago total' })[d.tipo] || '';
  if (!tipo) throw new Error('Elige el tipo de pago: Anticipo, Abono, Finiquito o Pago total.');
  const fecha = String(d.fecha || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Fecha no válida.');
  /* cobranza-factura-v1: cuentas en USD -> el cliente paga en pesos: monto MXN + tipo de cambio = USD que se descuentan */
  let _mxnIn = null, _tcIn = 0;
  if (cal.moneda === 'USD' && d.montoMxn !== undefined && d.montoMxn !== null && d.montoMxn !== '') {
    _tcIn = Number(d.tc);
    if (!(_tcIn > 0)) throw new Error('Captura el tipo de cambio de este pago.');
    _mxnIn = redondea(d.montoMxn);
    if (!(_mxnIn > 0)) throw new Error('El monto debe ser mayor a cero.');
  }
  let monto = _mxnIn !== null ? redondea(_mxnIn / _tcIn) : redondea(d.monto);
  if (_mxnIn !== null && tipo === 'Finiquito' && Math.abs(monto - cal.saldo) <= 1) monto = cal.saldo;   // redondeo del tipo de cambio
  let idDoc = null;
  if (d.idDocumento !== undefined && d.idDocumento !== null && d.idDocumento !== '') {
    idDoc = Number(d.idDocumento);
    if (!_docsDeCuentaCob(c).some(x => x.id === idDoc)) throw new Error('Esa factura no pertenece a esta cuenta.');
  }
  if (!(monto > 0)) throw new Error('El monto debe ser mayor a cero.');
  if (monto > cal.saldo + 0.005) throw new Error('El pago (' + monto.toFixed(2) + ') es mayor al saldo pendiente (' + cal.saldo.toFixed(2) + ').');
  if ((tipo === 'Finiquito' || tipo === 'Pago total') && monto < cal.saldo - 0.005)
    throw new Error('Un ' + tipo.toLowerCase() + ' debe liquidar el saldo completo (' + cal.saldo.toFixed(2) + '). Si es un pago parcial, regístralo como Abono.');
  if (tipo === 'Pago total' && cal.nPagos > 0) throw new Error('El pago total es para una cuenta sin pagos. Esta ya tiene pagos: usa Finiquito.');
  let tc = 0, mxn = monto;
  if (cal.moneda === 'USD') {
    tc = Number(d.tc);
    if (!(tc > 0)) throw new Error('Captura el tipo de cambio de este pago.');
    mxn = redondea(monto * tc);
  }
  if (_mxnIn !== null) mxn = _mxnIn;
  const id = siguienteId('pagoCobro');
  db.prepare(`INSERT INTO cobranza_pagos(id,id_cobranza,tipo,fecha,monto,tc,monto_mxn,comentario,registro,fecha_alta)
              VALUES(?,?,?,?,?,?,?,?,?,?)`)
    .run(id, idCuenta, tipo, fecha, monto, tc, mxn, String(d.comentario || '').trim().slice(0, 120), u.nombre,
         _ahoraMx());
  if (idDoc !== null) db.prepare('UPDATE cobranza_pagos SET id_documento=? WHERE id=?').run(idDoc, id);
  return { id };
};
/* cobranza-factura-v1: facturas ligadas a los pagos de Cobranza */
const DIR_FACT_COB = storage.rutaLocal('facturas');   /* fase2-storage-v1 */
db.exec(`CREATE TABLE IF NOT EXISTS documentos(
  id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT, id_proyecto TEXT, id_cotizacion TEXT, id_cobranza TEXT,
  uuid TEXT, serie TEXT, folio TEXT, fecha TEXT, subtotal REAL, iva REAL, total REAL, rfc_receptor TEXT, moneda TEXT,
  archivo_xml TEXT, archivo_pdf TEXT, sha_xml TEXT, sha_pdf TEXT, subido_por TEXT, fecha_subida TEXT,
  eliminado INTEGER DEFAULT 0, eliminado_por TEXT, fecha_eliminado TEXT, motivo_eliminado TEXT)`);
try { db.exec('ALTER TABLE cobranza_pagos ADD COLUMN id_documento INTEGER'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE documentos ADD COLUMN id_cobranza TEXT'); } catch (e) { /* ya existe */ }
function _cfdiAtrib(tag, nombre) { const m = String(tag || '').match(new RegExp('\\b' + nombre + '="([^"]*)"')); return m ? m[1] : ''; }
function _cfdiCob(xml) {
  xml = String(xml || '');
  const comp = (xml.match(/<(?:\w+:)?Comprobante\b[^>]*>/) || [''])[0];
  if (!comp) throw new Error('Ese XML no parece un CFDI (no encuentro el Comprobante).');
  const rec = (xml.match(/<(?:\w+:)?Receptor\b[^>]*>/) || [''])[0];
  const tim = (xml.match(/<(?:\w+:)?TimbreFiscalDigital\b[^>]*>/) || [''])[0];
  const uuid = _cfdiAtrib(tim, 'UUID').toUpperCase();
  if (!uuid) throw new Error('El XML no está timbrado (no trae UUID).');
  const subtotal = parseFloat(_cfdiAtrib(comp, 'SubTotal')) || 0, total = parseFloat(_cfdiAtrib(comp, 'Total')) || 0;
  const trasl = (xml.match(/<(?:\w+:)?Impuestos\b[^>]*TotalImpuestosTrasladados="([^"]*)"/) || [])[1];
  const iva = trasl != null ? (parseFloat(trasl) || 0) : Math.round((total - subtotal) * 100) / 100;
  return { uuid, serie: _cfdiAtrib(comp, 'Serie'), folio: _cfdiAtrib(comp, 'Folio'), fecha: _cfdiAtrib(comp, 'Fecha').slice(0, 10),
           subtotal, iva, total, rfc: _cfdiAtrib(rec, 'Rfc'), moneda: _cfdiAtrib(comp, 'Moneda') || 'MXN' };
}
function _pryCuentaCob(c) {
  const s = new Set(); if (c.id_proyecto) s.add(c.id_proyecto);
  db.prepare(`SELECT DISTINCT r.id_proyecto p FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? AND COALESCE(r.id_proyecto,'')<>''`)
    .all(c.id).forEach(x => s.add(x.p));
  return [...s];
}
/* Facturas de la cuenta: las que se subieron a ella + las de sus proyectos (pestaña Administrativo). */
function _docsDeCuentaCobBase(c) {
  const pr = _pryCuentaCob(c);
  return db.prepare(`SELECT * FROM documentos WHERE COALESCE(eliminado,0)=0 AND (id_cobranza=?` + (pr.length ? ` OR id_proyecto IN (` + pr.map(() => '?').join(',') + `)` : '') + `) ORDER BY fecha, id`)
    .all(c.id, ...pr);
}
function _etiquetaDocCob(d) { return (d.serie ? d.serie + '-' : '') + (d.folio || String(d.uuid || '').slice(0, 8)); }
function _cobradoDocCob(d) {
  return redondea(db.prepare(`SELECT COALESCE(SUM(CASE WHEN ?='MXN' THEN monto_mxn ELSE monto END),0) s FROM cobranza_pagos WHERE id_documento=? AND COALESCE(anulado,0)=0`).get(d.moneda || 'MXN', d.id).s);
}
api.cobranzaFacturas = (token, idCuenta) => {
  const u = exigirCobranza(token);
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const docs = _docsDeCuentaCob(c).map(d => {
    const cobrado = _cobradoDocCob(d), total = Number(d.total) || 0, falta = Math.max(0, redondea(total - cobrado));
    return { id: d.id, tipo: d.tipo || 'Factura', etiqueta: _etiquetaDocCob(d), uuid: d.uuid || '', fecha: d.fecha || '', total, moneda: d.moneda || 'MXN',
             cobrado, falta, estado: cobrado <= 0.005 ? 'Pendiente' : (falta <= 1 ? 'Pagada' : 'Parcial'),
             origen: d.id_cobranza === c.id ? 'cuenta' : 'proyecto', idProyecto: d.id_proyecto || '', pdf: !!d.archivo_pdf, xml: !!d.archivo_xml };
  });
  const pagos = {};
  db.prepare(`SELECT id, id_documento FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0`).all(idCuenta).forEach(p => {
    const d = p.id_documento ? docs.find(x => x.id === p.id_documento) : null;
    pagos[p.id] = d ? d.etiqueta : (p.id_documento ? '(factura quitada)' : '');
  });
  const sinFactura = redondea(db.prepare(`SELECT COALESCE(SUM(monto_mxn),0) s FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 AND id_documento IS NULL`).get(idCuenta).s);
  return { docs, pagos, resumen: { facturado: redondea(docs.reduce((s, d) => s + d.total, 0)), cobrado: redondea(docs.reduce((s, d) => s + d.cobrado, 0)), sinFactura },
           puedeQuitar: u.nivel === 'Administrador total' };
};
api.cobranzaLeerFactura = (token, d) => {
  exigirCobranza(token);
  const x = _cfdiCob(Buffer.from(String((d || {}).xmlB64 || ''), 'base64').toString('utf8'));
  const dup = db.prepare('SELECT id_proyecto, id_cobranza FROM documentos WHERE uuid=? AND COALESCE(eliminado,0)=0').get(x.uuid);
  return { ...x, duplicada: dup ? ('Ya está registrada en ' + (dup.id_cobranza || dup.id_proyecto || '—') + '.') : '' };
};
api.cobranzaSubirFactura = (token, idCuenta, d) => {
  const u = exigirCobranza(token);
  d = d || {};
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const xml = Buffer.from(String(d.xmlB64 || ''), 'base64'), pdf = Buffer.from(String(d.pdfB64 || ''), 'base64');
  const x = _cfdiCob(xml.toString('utf8'));
  const dup = db.prepare('SELECT id_proyecto, id_cobranza FROM documentos WHERE uuid=? AND COALESCE(eliminado,0)=0').get(x.uuid);
  if (dup) throw new Error('Esa factura ya está registrada (UUID repetido) en ' + (dup.id_cobranza || dup.id_proyecto || '—') + '.');
  if (!pdf.length || pdf.slice(0, 5).toString() !== '%PDF-') throw new Error('El PDF no es válido (elige el PDF de la factura).');
  const dir = storage.clave('facturas', String(idCuenta).replace(/[^\w.-]/g, '_'));   /* fase2-storage-v1 */
  storage.asegurarCarpetaSync(dir);
  const stem = [idCuenta, 'factura', x.uuid].join('_').replace(/[^\w.-]/g, '_');
  storage.guardarArchivoSync(storage.clave(dir, stem + '.xml'), xml); storage.guardarArchivoSync(storage.clave(dir, stem + '.pdf'), pdf);
  const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const info = db.prepare(`INSERT INTO documentos(tipo,id_proyecto,id_cotizacion,id_cobranza,uuid,serie,folio,fecha,subtotal,iva,total,rfc_receptor,moneda,archivo_xml,archivo_pdf,sha_xml,sha_pdf,subido_por,fecha_subida)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run('Factura', '', '', idCuenta, x.uuid, x.serie, x.folio, x.fecha, x.subtotal, x.iva, x.total, x.rfc, x.moneda,
      stem + '.xml', stem + '.pdf', sha(xml), sha(pdf), u.nombre || '', new Date().toISOString());
  return { ok: true, id: info.lastInsertRowid };
};
api.cobranzaQuitarFactura = (token, id, motivo) => {
  const u = exigirCobranza(token);
  if (u.nivel !== 'Administrador total') throw new Error('Solo el administrador puede quitar una factura.');
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(id);
  if (!f) throw new Error('No encuentro esa factura.');
  if (!f.id_cobranza) throw new Error('Esa factura es de un proyecto: se quita desde la pestaña Administrativo del proyecto.');
  const dir = storage.clave('facturas', String(f.id_cobranza).replace(/[^\w.-]/g, '_')), dest = storage.clave('facturas', '_eliminadas');   /* fase2-storage-v1 */
  storage.asegurarCarpetaSync(dest);
  const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  db.transaction(() => {
    [f.archivo_xml, f.archivo_pdf].forEach(n => { if (!n) return; const o = storage.clave(dir, n); if (storage.existeArchivoSync(o)) storage.moverSync(o, storage.clave(dest, sello + '_' + n)); });
    db.prepare('UPDATE cobranza_pagos SET id_documento=NULL WHERE id_documento=?').run(id);
    db.prepare('UPDATE documentos SET eliminado=1, eliminado_por=?, fecha_eliminado=?, motivo_eliminado=? WHERE id=?').run(u.nombre || '', new Date().toISOString(), String(motivo || '').slice(0, 160), id);
  })();
  return { ok: true };
};
app.get('/descargar/factura-cobranza/:id/:tipo', (req, res) => {
  const u = validarSesion(String(req.query.t || ''));
  if (!(u && u.accesos && u.accesos.cobranza)) return res.status(403).send('Sin acceso.');
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(+req.params.id);
  if (!f) return res.status(404).send('No encuentro esa factura.');
  const n = req.params.tipo === 'xml' ? f.archivo_xml : f.archivo_pdf;
  const k = n ? storage.clave('facturas', String(f.id_cobranza || f.id_proyecto || '').replace(/[^\w.-]/g, '_'), n) : null;   /* fase2-storage-v1 */
  if (!k || !storage.existeArchivoSync(k)) return res.status(404).send('El archivo no está en el servidor.');
  res.download(storage.rutaLocal(k), n);
});
api.cobranzaAnularPago = (token, idPago, motivo) => {
  const u = exigirCobranza(token);
  const p = db.prepare('SELECT * FROM cobranza_pagos WHERE id=?').get(idPago);
  if (!p) throw new Error('No encuentro ese pago.');
  db.prepare(`UPDATE cobranza_pagos SET anulado=1, anulado_por=?, anulado_fecha=?, motivo_anulacion=? WHERE id=?`)
    .run(u.nombre, _ahoraMx(), String(motivo || '').slice(0, 160), idPago);
  return { ok: true };
};
/* Estado de cuenta sobre la plantilla real. formato: 'xlsx' | 'pdf' */
/* Une varios PDF en uno: pdfunite (poppler-utils), qpdf o Python (pypdf/PyPDF2), lo que haya en el servidor. */
/* cobranza-factura-multi-v1: una factura que cubre varias cuentas del mismo cliente */
db.exec(`CREATE TABLE IF NOT EXISTS cobranza_factura_cuentas(
  id INTEGER PRIMARY KEY AUTOINCREMENT, id_documento INTEGER NOT NULL, id_cobranza TEXT NOT NULL, monto REAL DEFAULT 0, UNIQUE(id_documento, id_cobranza))`);
try { db.exec('ALTER TABLE cobranza_pagos ADD COLUMN grupo TEXT'); } catch (e) { /* ya existe */ }
function _docsDeCuentaCob(c) {
  const a = _docsDeCuentaCobBase(c), ids = new Set(a.map(d => d.id));
  db.prepare(`SELECT d.* FROM documentos d JOIN cobranza_factura_cuentas l ON l.id_documento=d.id
              WHERE l.id_cobranza=? AND COALESCE(d.eliminado,0)=0 ORDER BY d.fecha, d.id`).all(c.id).forEach(d => { if (!ids.has(d.id)) a.push(d); });
  return a;
}
function _mismoClienteCob(a, b) {
  const na = String(a.cliente || '').trim().toLowerCase(), nb = String(b.cliente || '').trim().toLowerCase();
  return !!((a.id_cliente && a.id_cliente === b.id_cliente) || (na && na === nb));
}
function _xmlDeSolicitudCob(d) { return Buffer.from(String((d || {}).xmlB64 || ''), 'base64').toString('utf8'); }
/* Cuentas del mismo cliente (en pesos, abiertas) que una factura puede cubrir junto con la cuenta actual. */
api.cobranzaFacturaCandidatas = (token, idCuenta, d) => {
  exigirCobranza(token);
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const x = _cfdiCob(_xmlDeSolicitudCob(d)), cal = calcCuenta(c);
  const out = { total: x.total, moneda: x.moneda, actual: { id: c.id, concepto: c.concepto || '', cotizacion: cal.cotizacion || '', saldo: cal.saldo }, cuentas: [], aviso: '' };
  if (x.moneda !== 'MXN' || cal.moneda !== 'MXN') { out.aviso = 'Solo se puede repartir una factura en pesos entre cuentas en pesos.'; return out; }
  db.prepare('SELECT * FROM cobranza WHERE id<>? ORDER BY id').all(c.id).forEach(o => {
    if (!_mismoClienteCob(c, o)) return;
    const k = calcCuenta(o);
    if (k.moneda !== 'MXN' || k.total <= 0 || k.saldo <= 0.005) return;
    out.cuentas.push({ id: o.id, concepto: o.concepto || '', cotizacion: k.cotizacion || '', saldo: k.saldo });
  });
  return out;
};
/* Subir factura con reparto: valida ANTES de guardar archivos; si trae menos de 2 cuentas, es la subida de siempre. */
const _subirFacturaBase = api.cobranzaSubirFactura;
api.cobranzaSubirFactura = (token, idCuenta, d) => {
  const rep = Array.isArray((d || {}).reparto) ? d.reparto : [];
  if (rep.length < 2) return _subirFacturaBase(token, idCuenta, d);
  exigirCobranza(token);
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const x = _cfdiCob(_xmlDeSolicitudCob(d));
  if (x.moneda !== 'MXN') throw new Error('Solo se puede repartir una factura en pesos.');
  const vistos = new Set(), filas = [];
  rep.forEach(r => {
    const id = String((r || {}).id || ''), monto = redondea((r || {}).monto);
    if (!id || vistos.has(id)) throw new Error('El reparto trae una cuenta repetida o vacía.');
    vistos.add(id);
    if (!(monto > 0)) throw new Error('El monto de ' + id + ' debe ser mayor a cero.');
    const o = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
    if (!o) throw new Error('No encuentro la cuenta ' + id + '.');
    if (o.id !== c.id && !_mismoClienteCob(c, o)) throw new Error('La cuenta ' + id + ' es de otro cliente.');
    if ((o.moneda || 'MXN') !== 'MXN') throw new Error('La cuenta ' + id + ' está en dólares: no se puede repartir con una factura en pesos.');
    filas.push({ id, monto });
  });
  if (!vistos.has(c.id)) throw new Error('El reparto debe incluir la cuenta desde la que subes la factura.');
  const suma = redondea(filas.reduce((s, f) => s + f.monto, 0));
  if (Math.abs(suma - x.total) > 0.02) throw new Error('Lo repartido (' + suma.toFixed(2) + ') no es igual al total de la factura (' + x.total.toFixed(2) + ').');
  const r = _subirFacturaBase(token, idCuenta, { xmlB64: d.xmlB64, pdfB64: d.pdfB64 });
  const ins = db.prepare('INSERT OR REPLACE INTO cobranza_factura_cuentas(id_documento,id_cobranza,monto) VALUES(?,?,?)');
  db.transaction(() => { filas.forEach(f => ins.run(r.id, f.id, f.monto)); })();
  return { ...r, cuentas: filas.length };
};
/* Pago único repartido entre las cuentas que cubre una factura: un pago por cuenta, ligados entre sí (grupo). */
api.cobranzaRegistrarPagoRepartido = (token, d) => {
  exigirCobranza(token);
  d = d || {};
  const idDoc = Number(d.idDocumento);
  const doc = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(idDoc);
  if (!doc) throw new Error('No encuentro esa factura.');
  const links = db.prepare('SELECT id_cobranza FROM cobranza_factura_cuentas WHERE id_documento=?').all(idDoc).map(l => l.id_cobranza);
  const rep = (Array.isArray(d.reparto) ? d.reparto : []).map(r => ({ id: String((r || {}).id || ''), monto: redondea((r || {}).monto) })).filter(r => r.monto > 0);
  if (!rep.length) throw new Error('Captura cuánto se aplica a cada cuenta.');
  const vistos = new Set();
  rep.forEach(r => {
    if (vistos.has(r.id)) throw new Error('El reparto trae una cuenta repetida (' + r.id + ').');
    vistos.add(r.id);
    if (!links.includes(r.id)) throw new Error('La cuenta ' + r.id + ' no está cubierta por esa factura.');
  });
  const grupo = 'PG-' + Date.now().toString(36).toUpperCase();
  db.transaction(() => {
    rep.forEach(r => {
      let res;
      try { res = api.cobranzaRegistrarPago(token, r.id, { tipo: d.tipo, fecha: d.fecha, monto: r.monto, comentario: d.comentario, idDocumento: idDoc }); }
      catch (e) { throw new Error(r.id + ': ' + (e && e.message ? e.message : e)); }
      db.prepare('UPDATE cobranza_pagos SET grupo=? WHERE id=?').run(grupo, res.id);
    });
  })();
  return { ok: true, grupo, cuentas: rep.length };
};
/* Las cuentas ven la factura compartida y los pagos repartidos. */
const _facturasBase = api.cobranzaFacturas;
api.cobranzaFacturas = (token, idCuenta) => {
  const r = _facturasBase(token, idCuenta);
  r.docs.forEach(d => {
    const ls = db.prepare('SELECT id_cobranza, monto FROM cobranza_factura_cuentas WHERE id_documento=? ORDER BY id_cobranza').all(d.id);
    if (ls.length < 2) return;
    d.cubre = ls.map(l => {
      const o = db.prepare('SELECT * FROM cobranza WHERE id=?').get(l.id_cobranza), k = o ? calcCuenta(o) : null;
      return { id: l.id_cobranza, concepto: o ? (o.concepto || '') : '', cotizacion: k ? (k.cotizacion || '') : '', monto: l.monto, saldo: k ? k.saldo : 0, etapa: k ? k.etapa : '' };
    });
    if (d.origen === 'proyecto' && ls.some(l => l.id_cobranza === idCuenta)) d.origen = 'compartida';
  });
  r.grupos = {};
  db.prepare(`SELECT id, grupo FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 AND COALESCE(grupo,'')<>''`).all(idCuenta).forEach(p => {
    const cuentas = db.prepare('SELECT id_cobranza FROM cobranza_pagos WHERE grupo=? AND COALESCE(anulado,0)=0').all(p.grupo).map(x => x.id_cobranza);
    if (cuentas.length < 2) return;
    r.grupos[p.id] = { n: cuentas.length, cuentas };
    if (r.pagos && r.pagos[p.id]) r.pagos[p.id] += ' · repartido en ' + cuentas.length + ' cuentas';
  });
  return r;
};
const _quitarFacturaBase = api.cobranzaQuitarFactura;
api.cobranzaQuitarFactura = (token, id, motivo) => {
  const r = _quitarFacturaBase(token, id, motivo);
  db.prepare('DELETE FROM cobranza_factura_cuentas WHERE id_documento=?').run(id);
  return r;
};
const _anularPagoBase = api.cobranzaAnularPago;
api.cobranzaAnularPago = (token, idPago, motivo) => {
  const p = db.prepare('SELECT grupo FROM cobranza_pagos WHERE id=?').get(idPago);
  if (!p || !p.grupo) return _anularPagoBase(token, idPago, motivo);
  const ids = db.prepare('SELECT id FROM cobranza_pagos WHERE grupo=? AND COALESCE(anulado,0)=0').all(p.grupo).map(x => x.id);
  db.transaction(() => { ids.forEach(i => _anularPagoBase(token, i, motivo)); })();
  return { ok: true, anulados: ids.length };
};
/* anexos-pdf-sync-v1: genera el PDF de un reporte COMPLETO antes de seguir (el generador escribe de forma asíncrona) */
/* fase2-async-v1: antes _pdfReporteSync (execFileSync); ahora espera al proceso hijo sin bloquear. */
/* fase2-storage-v1: recibe la CLAVE del PDF ('pdfs/REP-0001.pdf'), no la ruta. */
async function _pdfReporteCompleto(folio, kRuta) {
  try { await storage.eliminarArchivo(kRuta); } catch (e) { /* se sobrescribe */ }
  await execFileP(process.execPath, ['-e', "const { db } = require('./db'); require('./pdf-reporte').generarPdfReporte(db, process.argv[1], process.argv[2]);", String(folio), storage.rutaLocal(kRuta)],
    { cwd: __dirname, timeout: 60000, maxBuffer: 10 * 1024 * 1024 });
  const inf = await storage.info(kRuta);
  if (!inf || inf.tamano < 200) throw new Error('El PDF de ' + folio + ' no quedó generado.');
}
async function unePdf(kPartes, kSalida) {   /* fase2-async-v1 · fase2-storage-v1: recibe CLAVES */
  const partes = kPartes.map(k => storage.rutaLocal(k)), salida = storage.rutaLocal(kSalida);
  const intentos = [
    ['pdfunite', [...partes, salida]],
    ['qpdf', ['--empty', '--pages', ...partes, '--', salida]],
    ['python3', ['-c', 'import sys\ntry:\n    from pypdf import PdfWriter\nexcept ImportError:\n    from PyPDF2 import PdfWriter\nw = PdfWriter()\nfor p in sys.argv[2:]:\n    w.append(p)\nw.write(sys.argv[1])', salida, ...partes]]
  ];
  for (const [cmd, args] of intentos) {
    try { await storage.eliminarArchivo(kSalida); await execFileP(cmd, args, { timeout: 120000 }); if (await storage.existeArchivo(kSalida)) return; } catch (e) { /* prueba el siguiente */ }
  }
  throw new Error('No hay con qué unir los PDF en el servidor. Instala poppler-utils (apt-get install -y poppler-utils).');
}
api.cobranzaEstadoCuenta = (token, idCuenta, formato, anexar) => _enColaDocs(async () => {   /* fase2-async-v1 */
  /* elaborado-iva-v1 */
  const _uEC = exigirCobranza(token);
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(idCuenta);
  if (!c) throw new Error('No encuentro esa cuenta.');
  const cal = calcCuenta(c);
  const pagos = db.prepare(`SELECT * FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0 ORDER BY fecha, id`).all(idCuenta);
  const plantilla = path.join(__dirname, 'plantilla-estado-cuenta.xlsx');
  if (!fs.existsSync(plantilla)) throw new Error('Falta plantilla-estado-cuenta.xlsx en /root/orange-local/');
  await storage.asegurarCarpeta('estados-cuenta');   /* fase2-storage-v1 */
  const datos = {
    plantilla, fechaActualizacion: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }),
    cliente: cal.cliente, proyecto: cal.concepto, cotizacion: cal.tipo === 'mensual' ? (cal.cotizacion || '').slice(0, 60) : (cal.cotizacion || cal.ref),
    presupuesto: cal.presupuesto, adicionales: cal.adicionalesIva, moneda: cal.moneda,
    elaboradoPor: (_uEC && _uEC.nombre) || '', ivaPct: cal.ivaPct == null ? 16 : Number(cal.ivaPct),
    leyendaIva: cal.leyendaIva,
    notas: (cal.tipo === 'mensual'
      ? [(cal.nOT ? 'OT incluidas: ' + cal.nOT + ' · ' : '') + 'Reportes: ' + cal.nRep + (cal.montoCotPry > 0 ? ' · Cotizaciones de proyecto: $' + cal.montoCotPry.toLocaleString('en-US', { minimumFractionDigits: 2 }) : '') + ' · Subtotal sin IVA: $' + cal.montoBase.toLocaleString('en-US', { minimumFractionDigits: 2 })]
      : []).concat(String(cal.notas || '').split('\n')),
    /* Servicios realizados: un renglón por reporte vinculado (solo cuentas por reportes). */
    servicios: cal.tipo !== 'mensual' ? [] : (() => { const pr = proyectosDeCuenta(idCuenta); return db.prepare(`SELECT x.folio, x.monto, x.desc_corta, r.fecha, r.tipo_trabajo, r.descripcion, r.id_proyecto
                  FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? ORDER BY r.fecha, x.folio`).all(idCuenta)
      .map(r => ({ folio: r.folio, fecha: r.fecha,
                   monto: reporteCobrable(r.tipo_trabajo, r.id_proyecto) ? (r.monto || 0) : (r.id_proyecto && pr[r.id_proyecto] === r.folio && montoCotProyecto(r.id_proyecto).monto > 0 ? montoCotProyecto(r.id_proyecto).monto : null),
                   incluido: !!(r.id_proyecto && !reporteCobrable(r.tipo_trabajo, r.id_proyecto) && pr[r.id_proyecto] !== r.folio),
                   descripcion: r.desc_corta || descPorOmision(r) })); })(),
    pagos: pagos.map(p => ({ fecha: p.fecha, monto: p.monto, tc: p.tc || 0, montoMxn: p.monto_mxn || 0,
                             tipo: p.tipo, comentario: p.comentario || '' }))
  };
  const base = 'ESTADO-DE-CUENTA-' + idCuenta;
  const kTmp = storage.clave('estados-cuenta', '.' + idCuenta + '.json'), tmp = storage.rutaLocal(kTmp);
  const xlsx = _ruta('estados-cuenta', base + '.xlsx');
  await storage.guardarArchivo(kTmp, JSON.stringify(datos), { encoding: 'utf8' });
  try {
    await execFileP('python3', [path.join(__dirname, 'generar-estado-cuenta.py'), tmp, xlsx], { encoding: 'utf8', timeout: 60000 });
  } catch (e) {
    throw new Error('No se pudo generar el Excel: ' + String(e.stderr || e.message).slice(0, 400));
  } finally { await storage.eliminarArchivo(kTmp); }
  if (formato === 'pdf') {
    const lo = fmt => ['-env:UserInstallation=file://' + path.join(DIR_EC, '.lo'), '--headless', '--convert-to', fmt, '--outdir', DIR_EC, xlsx];
    const kPdfEsperado = storage.clave('estados-cuenta', base + '.pdf');
    try {
      /* Logos nítidos: sin comprimir con pérdida ni reducir la resolución de las imágenes (LibreOffice 7.4 o más nuevo). */
      try {
        await storage.eliminarArchivo(kPdfEsperado);
        await execFileP('soffice', lo('pdf:calc_pdf_Export:{"UseLosslessCompression":{"type":"boolean","value":"true"},"ReduceImageResolution":{"type":"boolean","value":"false"}}'),
                     { encoding: 'utf8', timeout: 120000 });
        if (!(await storage.existeArchivo(kPdfEsperado))) throw new Error('sin PDF');
      } catch (e1) {
        await execFileP('soffice', lo('pdf'), { encoding: 'utf8', timeout: 120000 });     // LibreOffice más viejo: PDF normal
      }
    } catch (e) {
      throw new Error('No se pudo generar el PDF (¿está instalado LibreOffice?): ' + String(e.stderr || e.message).slice(0, 300));
    }
    const pdfBase = storage.clave('estados-cuenta', base + '.pdf');
    if (anexar && cal.tipo === 'mensual' && datos.servicios.length) {
      /* Anexos: el PDF de cada reporte vinculado, en orden, detrás del estado de cuenta. */
      const partes = [pdfBase], faltan = [];
      for (const sv of datos.servicios) {
        try {
          const r = storage.clave('pdfs', String(sv.folio).replace(/[^A-Za-z0-9-]/g, '') + '.pdf');
          await _pdfReporteCompleto(sv.folio, r);
          if (await storage.existeArchivo(r)) partes.push(r); else faltan.push(sv.folio);
        } catch (e) { faltan.push(sv.folio); }
      }
      if (partes.length > 1) {
        const conAnexos = storage.clave('estados-cuenta', base + '-con-reportes.pdf');
        await unePdf(partes, conAnexos);
        return { url: '/descargar/estado-cuenta/' + base + '-con-reportes.pdf', anexados: partes.length - 1, faltan };
      }
      return { url: '/descargar/estado-cuenta/' + base + '.pdf', anexados: 0, faltan };
    }
    return { url: '/descargar/estado-cuenta/' + base + '.pdf' };
  }
  return { url: '/descargar/estado-cuenta/' + base + '.xlsx' };
});
app.get('/descargar/estado-cuenta/:archivo', (req, res) => {
  const kf = _kDescarga('estados-cuenta', req.params.archivo);   /* fase2-storage-v1 */
  if (!kf || !/\.(xlsx|pdf)$/.test(kf) || !storage.existeArchivoSync(kf)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
  const f = storage.rutaLocal(kf);
  /* cobranza-nombre-archivo-v1: ESTADO DE CUENTA - COT-(folio) - CLIENTE */
  let nombreDescarga = path.basename(f);
  try {
    const m = path.basename(f).match(/^ESTADO-DE-CUENTA-(.+?)(?:-con-reportes)?\.(xlsx|pdf)$/);
    const c = m && db.prepare('SELECT * FROM cobranza WHERE id=?').get(m[1]);
    if (c) {
      const pr = new Set(); if (c.id_proyecto) pr.add(c.id_proyecto);
      db.prepare("SELECT DISTINCT r.id_proyecto p FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio WHERE x.id_cobranza=? AND COALESCE(r.id_proyecto,'')<>''").all(c.id).forEach(x => pr.add(x.p));
      const cots = [];
      pr.forEach(p => db.prepare("SELECT id FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada' ORDER BY id").all(p).forEach(x => { if (!cots.includes(x.id)) cots.push(x.id); }));
      const limpia = t => String(t || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
      const partes = ['ESTADO DE CUENTA', limpia(cots.length ? cots.join(', ') : c.id), limpia(c.cliente).toUpperCase()].filter(Boolean);
      nombreDescarga = partes.join(' - ').slice(0, 150).replace(/[. ]+$/, '') + path.extname(f);
    }
  } catch (e) { /* si algo falla se baja con el nombre de siempre */ }
  res.download(f, nombreDescarga);
});

/* consultas-excel-sat-v1 */
app.get('/descargar/cotizacion-sat/:archivo', (req, res) => {
  const kf = _kDescarga('cotizaciones-sat', req.params.archivo);   /* fase2-storage-v1 */
  if (!kf || !/\.xlsx$/.test(kf) || !storage.existeArchivoSync(kf)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
  res.download(storage.rutaLocal(kf));
});

/* administrativo-facturas-v1: descarga de factura (requiere sesión) */
app.get('/descargar/factura/:id/:tipo', (req, res) => {
  const u = validarSesion(String(req.query.t || ''));
  if (!_puedeAdmin(u)) return res.status(403).send('Sin acceso.');
  const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(+req.params.id);
  if (!f) return res.status(404).send('No encuentro esa factura.');
  const n = req.params.tipo === 'xml' ? f.archivo_xml : f.archivo_pdf;
  const k = n ? storage.clave('facturas', String(f.id_proyecto).replace(/[^\w.-]/g, '_'), n) : null;   /* fase2-storage-v1 */
  if (!k || !storage.existeArchivoSync(k)) return res.status(404).send('El archivo no está en el servidor.');
  res.download(storage.rutaLocal(k), n);
});
app.get('/descargar/cotizacion/:archivo', (req, res) => {
  res.set('Cache-Control', 'no-store'); /* cotizacion-refrescar-pdf-v1 */
  const kf = _kDescarga('cotizaciones', req.params.archivo);   /* fase2-storage-v1 */
  if (!kf || !storage.existeArchivoSync(kf)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
  const f = storage.rutaLocal(kf);
  if (req.query.ver) {   /* cotizacion-imprimir-v1: para imprimir se abre en el navegador, no se descarga */
    res.set('Content-Disposition', 'inline; filename="' + path.basename(f) + '"');
    return res.sendFile(f);
  }
  /* aplicar-cotizacion-nombre-archivo: COT-0060 CLIENTE Descripción.ext */
  let nombreDescarga = path.basename(f);
  try {
    const ext = path.extname(f), _bas = path.basename(f, ext), esCat = /-catalogo$/i.test(_bas), id = _bas.replace(/-catalogo$/i, '');   /* cotizacion-catalogo-v1 */
    const c = db.prepare('SELECT c.cliente AS cli, c.descripcion AS des, k.nombre AS nom FROM cotizaciones c LEFT JOIN clientes k ON k.id=c.id_cliente WHERE c.id=?').get(id);
    if (c) {
      const limpia = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
      const partes = [id, esCat ? 'CATALOGO DE CONCEPTOS' : '', limpia(c.cli || c.nom), limpia(c.des).slice(0, 70).trim()].filter(Boolean);
      nombreDescarga = partes.join(' ').replace(/[. ]+$/, '') + ext;
    }
  } catch (e) { /* si algo falla se baja con el nombre de siempre */ }
  res.download(f, nombreDescarga);
});

// Dispatcher: POST /api/<funcion> con body = [arg1, arg2, ...]
/* Usuario monitor (accesos.calendario = 'solo'): únicas funciones permitidas. */
/* aplicar-calendario-monitor */
const FN_MONITOR = new Set(['getSesion', 'cerrarSesion', 'eventosCalendario', 'iniciarSesion']);
function esMonitor(args) {
  try { const t = args[0]; if (typeof t !== 'string') return false; const u = validarSesion(t); return !!(u && u.accesos && u.accesos.calendario === 'solo'); } catch (e) { return false; }
}
/* mayusculas-al-guardar-v2: todo lo que se capture se guarda en MAYÚSCULAS (solo los campos de texto de esta lista; ver aplicar-mayusculas-al-guardar.js).
   Índice = posición del argumento (0 = token). 'S' = el argumento es el texto mismo. */
const _ENLACE = v => /https?:\/\//i.test(v) || /^\s*\//.test(v) || /drive\.google/i.test(v);
const _MAY = v => (typeof v === 'string' && v && !_ENLACE(v)) ? v.toUpperCase() : v;
function _mayusObj(o, spec) {
  if (!o || typeof o !== 'object') return o;
  const c = Array.isArray(o) ? o.slice() : Object.assign({}, o);
  (spec.campos || []).forEach(k => { if (typeof c[k] === 'string') c[k] = _MAY(c[k]); });
  Object.keys(spec.hijos || {}).forEach(k => { if (Array.isArray(c[k])) c[k] = c[k].map(x => _mayusObj(x, spec.hijos[k])); });
  return c;
}
const _S = 'S';
const _P = { campos: ['nombre', 'contacto', 'direccion', 'notas'] };
const _COT = { campos: ['cliente', 'ciudad', 'atencion', 'descripcion', 'notas'],
  hijos: { bloques: { campos: ['nombre'], hijos: { partidas: { campos: ['descripcion', 'unidad'] } } } } };
const _PROD = { campos: ['nombre', 'categoria', 'unidad', 'notas'] };
const MAYUS_AL_GUARDAR = {
  crearCliente: { 1: _P }, actualizarCliente: { 2: _P },
  crearDireccion: { 1: { campos: ['etiqueta', 'direccion', 'notas'] } },
  crearProveedor: { 1: _P }, actualizarProveedor: { 2: _P },
  crearPersonal: { 1: { campos: ['nombre'] } }, actualizarPersonal: { 2: { campos: ['nombre'] } },
  crearProducto: { 1: _PROD }, actualizarProducto: { 2: _PROD },
  agregarCategoria: { 1: _S }, agregarUnidad: { 1: _S }, agregarBloque: { 1: _S },
  guardarCotizacion: { 1: _COT }, crearCotizacion: { 1: _COT },
  eliminarCotizacion: { 2: _S },
  actualizarProyecto: { 2: { campos: ['nombre', 'direccion', 'responsable', 'notas'] } },
  registrarOrdenEntrada: { 1: { hijos: { lineas: { campos: ['notas', 'unidad'] } } } },
  registrarOrdenSalida: { 1: { hijos: { lineas: { campos: ['notas', 'unidad', 'proyecto'] } } } },
  registrarDevolucion: { 1: { hijos: { lineas: { campos: ['notas', 'unidad'] } } } },
  crearReporte: { 1: { campos: ['direccion', 'descripcion'], hijos: { materiales: { campos: ['unidad'] } } } },
  anularOrden: { 3: _S },
  crearEvento: { 1: { campos: ['titulo', 'descripcion'] } }, actualizarEvento: { 2: { campos: ['titulo', 'descripcion'] } },
  cobranzaNuevaCuenta: { 1: { campos: ['concepto', 'ref', 'cliente'] } },
  cobranzaGuardarCuenta: { 2: { campos: ['concepto', 'notas'] } },
  cobranzaAnularPago: { 2: _S }, cobranzaDescCorta: { 3: _S }, vincularSustituto: { 4: _S },
};
function _mayusArgs(fn, args) {
  const reglas = MAYUS_AL_GUARDAR[fn]; if (!reglas) return args;
  const a = args.slice();
  Object.keys(reglas).forEach(i => { const r = reglas[i]; if (+i < a.length) a[i] = (r === _S) ? _MAY(a[i]) : _mayusObj(a[i], r); });
  return a;
}

/* permisos-fase2-v1: antes del despachador. Guarda qué función pidió la pantalla y desde qué pantalla (Referer),
   para que el candado (al final del archivo) revise SOLO esa llamada y no las internas entre funciones api.*.
   Las funciones que no están en el mapa se anotan como 'sin_mapa' (nunca se bloquean). */
/* seguridad-v1: el contexto de la petición vive en AsyncLocalStorage (antes: variable global _permReq, que podía
   mezclarse entre peticiones concurrentes). Cada petición /api lleva su propio { fn, pantalla, hecho }. */
const { AsyncLocalStorage } = require('node:async_hooks');
const _permAls = new AsyncLocalStorage();
function _permPantalla(req) {
  try {
    const ref = String((req && req.headers && (req.headers.referer || req.headers.referrer)) || '');
    if (!ref) return '';
    const u = new URL(ref, 'http://x');
    const p = u.searchParams.get('p');
    if (p) return String(p).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30);
    const m = u.pathname.match(/\/([A-Za-z0-9_-]+)\.html?$/);
    return m ? m[1].toLowerCase().slice(0, 30) : '';
  } catch (e) { return ''; }
}
app.use('/api', (req, res, next) => {
  let q = null;
  try {
    const fn = String(req.path || '').replace(/^\/+/, '').split('/')[0];
    q = { fn, pantalla: _permPantalla(req), hecho: false };
    if (fn && Object.prototype.hasOwnProperty.call(api, fn) && typeof _permSinMapa === 'function') _permSinMapa(fn, Array.isArray(req.body) ? req.body[0] : '', q.pantalla);
  } catch (e) { q = null; console.error('[permisos-fase2]', e.message); }
  if (q) return _permAls.run(q, next);   /* seguridad-v1: el resto de la petición corre con SU contexto */
  next();
});
/* /permisos-fase2-v1 (despachador) */

app.post('/api/:fn', async (req, res) => {   /* fase2-async-v1 */
  const fn = api[req.params.fn];
  if (!fn) return res.json({ __error: 'Función no encontrada: ' + req.params.fn });
  try {
    const args = Array.isArray(req.body) ? req.body : [];
    if (!FN_MONITOR.has(req.params.fn) && esMonitor(args)) throw new Error('Este usuario es solo monitor del calendario.');
    /* fase2-async-v1: await da el mismo valor si la función es síncrona y espera la promesa si es async.
       El contexto de _permAls (AsyncLocalStorage) sigue vivo después del await; el filtro de costos se aplica al valor ya resuelto. */
    const r = await fn.apply(null, _mayusArgs(req.params.fn, args));
    res.json(_costosFiltra(req.params.fn, args[0], r));   /* seguridad-v1: costos */
  } catch (e) {
    res.json({ __error: e.message });
  }
});

const PORT = process.env.PORT || 3000;
/* ═══════ IA: transcripción de voz -> reporte estructurado (Gemini) ═══════ */
const GEMINI_MODEL = 'gemini-3.6-flash';

/* Endpoint para que el navegador llame DIRECTO a Gemini (sin pasar por Cloudflare).
   Solo devuelve la llave y el modelo actual — el audio nunca toca este servidor. */



/* ═══════ TABLA DE EVENTOS CALENDARIO ═══════════════════════════════ */
db.exec(`CREATE TABLE IF NOT EXISTS eventos_calendario(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT, tipo TEXT, id_cliente TEXT, id_tecnico TEXT, tecnicos TEXT,
  fecha_inicio TEXT, fecha_fin TEXT, todo_dia INTEGER DEFAULT 0,
  descripcion TEXT, estatus TEXT DEFAULT 'Agendado',
  creado_por TEXT, fecha_alta TEXT)`);

/* ═══════ TABLA DE SUSTITUCIONES ═══════════════════════════════════ */
db.exec(`CREATE TABLE IF NOT EXISTS sustituciones(
  id TEXT PRIMARY KEY, id_proyecto TEXT, id_cotizado TEXT, id_sustituto TEXT,
  motivo TEXT, creado_por TEXT, fecha TEXT,
  UNIQUE(id_proyecto, id_sustituto))`);

/* ═══════ EVENTOS DEL CALENDARIO ═══════════════════════════════════ */
api.eventosCalendario = (token, inicio, fin) => {
  exigir(token);
  const cli = nombreMap('clientes'), per = nombreMap('personal');
  const filas = db.prepare(
    `SELECT * FROM eventos_calendario WHERE fecha_inicio < ? AND fecha_fin > ? ORDER BY fecha_inicio`
  ).all(fin || '9999', inicio || '0000');
  return filas.map(e => ({
    id: e.id, titulo: e.titulo, tipo: e.tipo,
    idCliente: e.id_cliente, cliente: cli[e.id_cliente] || e.id_cliente || '',
    idTecnico: e.id_tecnico, tecnicoNombre: String(e.id_tecnico || '').split(',').map(x => per[x.trim()] || x.trim()).filter(Boolean).join(', '), /* calendario-varios-tecnicos-v1 */ tecnicos: e.tecnicos || '',
    fechaInicio: e.fecha_inicio, fechaFin: e.fecha_fin, todoDia: !!e.todo_dia,
    descripcion: e.descripcion || '', estatus: e.estatus, creadoPor: e.creado_por
  }));
};

api.crearEvento = (token, datos) => {
  const u = exigir(token);
  if (!datos.titulo || !datos.fechaInicio) throw new Error('El evento necesita título y fecha.');
  const id = db.prepare(
    `INSERT INTO eventos_calendario(titulo,tipo,id_cliente,id_tecnico,tecnicos,fecha_inicio,fecha_fin,todo_dia,descripcion,estatus,creado_por,fecha_alta)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(datos.titulo, datos.tipo||'Servicio', datos.idCliente||'', datos.idTecnico||'',
        datos.tecnicos||'', datos.fechaInicio, datos.fechaFin||datos.fechaInicio,
        datos.todoDia?1:0, datos.descripcion||'', datos.estatus||'Agendado', u.id, hoy()).lastInsertRowid;
  return { id, ok: true };
};

api.actualizarEvento = (token, id, datos) => {
  exigir(token);
  const ev = db.prepare('SELECT * FROM eventos_calendario WHERE id=?').get(id);
  if (!ev) throw new Error('Evento no encontrado.');
  db.prepare(
    `UPDATE eventos_calendario SET titulo=?,tipo=?,id_cliente=?,id_tecnico=?,tecnicos=?,
     fecha_inicio=?,fecha_fin=?,todo_dia=?,descripcion=?,estatus=? WHERE id=?`
  ).run(datos.titulo??ev.titulo, datos.tipo??ev.tipo,
        datos.idCliente??ev.id_cliente, datos.idTecnico??ev.id_tecnico,
        datos.tecnicos??ev.tecnicos, datos.fechaInicio??ev.fecha_inicio,
        datos.fechaFin??ev.fecha_fin, datos.todoDia!=null?(datos.todoDia?1:0):ev.todo_dia,
        datos.descripcion??ev.descripcion, datos.estatus??ev.estatus, id);
  return { ok: true };
};

api.eliminarEvento = (token, id) => {
  exigir(token);
  db.prepare('DELETE FROM eventos_calendario WHERE id=?').run(id);
  return { ok: true };
};

api.eventosCliente = (token, idCliente) => {
  exigir(token);
  return db.prepare(`SELECT * FROM eventos_calendario WHERE id_cliente=? ORDER BY fecha_inicio DESC`).all(idCliente)
    .map(e => ({ id:e.id, titulo:e.titulo, tipo:e.tipo, fechaInicio:e.fecha_inicio, fechaFin:e.fecha_fin, estatus:e.estatus, tecnicos:e.tecnicos }));
};

/* ═══════ SUSTITUCIONES DE MODELO POR PROYECTO ═════════════════════ */
api.vincularSustituto = (token, idProyecto, idCotizado, idSustituto, motivo) => {
  const u = exigir(token);
  if (!idProyecto || !idCotizado || !idSustituto) throw new Error('Faltan datos para la vinculación.');
  if (idCotizado === idSustituto) throw new Error('El material cotizado y el sustituto no pueden ser el mismo.');
  const nom = id => (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(id) || {}).nombre || id;
  let mx = 0;
  db.prepare("SELECT id FROM sustituciones WHERE id LIKE 'SUS-%'").all().forEach(x => {
    const n = parseInt(String(x.id).slice(4), 10); if (!isNaN(n) && n > mx) mx = n;
  });
  const id = 'SUS-' + String(mx + 1).padStart(4, '0');
  db.prepare(`INSERT INTO sustituciones(id,id_proyecto,id_cotizado,id_sustituto,motivo,creado_por,fecha)
              VALUES(?,?,?,?,?,?,?)
              ON CONFLICT(id_proyecto,id_sustituto) DO UPDATE SET id_cotizado=excluded.id_cotizado, motivo=excluded.motivo`)
    .run(id, idProyecto, idCotizado, idSustituto, motivo || '', u.id, hoy());
  return { ok: true, cotizado: nom(idCotizado), sustituto: nom(idSustituto) };
};

api.quitarSustituto = (token, idProyecto, idSustituto) => {
  exigir(token);
  const n = db.prepare('DELETE FROM sustituciones WHERE id_proyecto=? AND id_sustituto=?').run(idProyecto, idSustituto).changes;
  return { ok: true, quitadas: n };
};

api.sustitucionesProyecto = (token, idProyecto) => {
  exigir(token);
  const nom = id => (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(id) || {}).nombre || id;
  return db.prepare('SELECT * FROM sustituciones WHERE id_proyecto=? ORDER BY rowid').all(idProyecto)
    .map(s => ({ id: s.id, idCotizado: s.id_cotizado, cotizado: nom(s.id_cotizado),
                 idSustituto: s.id_sustituto, sustituto: nom(s.id_sustituto), motivo: s.motivo, fecha: s.fecha }));
};

/* ═══════ DESGLOSE DE ÓRDENES POR MATERIAL EN PROYECTO ════════════ */
api.entradasDeMaterialEnProyecto = (token, idProyecto, idMaterial) => {
  exigir(token);
  if (!idProyecto || !idMaterial) return { idMaterial, nombre: '', ordenes: [] };
  const subs = db.prepare('SELECT id_sustituto FROM sustituciones WHERE id_proyecto=? AND id_cotizado=?')
    .all(idProyecto, idMaterial).map(s => s.id_sustituto);
  const ids = [idMaterial, ...subs];
  const ph = ids.map(() => '?').join(',');
  const filas = db.prepare(
    `SELECT id_orden, fecha, id_material, cantidad, unidad, costo, id_proveedor
     FROM entradas WHERE id_proyecto=? AND COALESCE(anulada,0)=0 AND id_material IN (${ph})
     ORDER BY fecha, id_orden`).all(idProyecto, ...ids);
  const prov = nombreMap('proveedores');
  const nomMat = id => (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(id) || {}).nombre || id;
  const porOrden = new Map();
  filas.forEach(f => {
    const o = porOrden.get(f.id_orden) || {
      orden: f.id_orden, fecha: f.fecha, proveedor: prov[f.id_proveedor] || f.id_proveedor || '',
      cantidad: 0, unidad: f.unidad || '', renglones: []
    };
    o.cantidad = redondea(o.cantidad + Number(f.cantidad || 0), 2);
    o.renglones.push({
      material: nomMat(f.id_material), esSustituto: f.id_material !== idMaterial,
      cantidad: f.cantidad, unidad: f.unidad || '', costo: redondea(f.costo || 0)
    });
    porOrden.set(f.id_orden, o);
  });
  return { idMaterial, nombre: nomMat(idMaterial), ordenes: [...porOrden.values()] };
};

/* ═══════ DEVOLUCIONES ══════════════════════════════════════════════ */
api.registrarDevolucion = (token, orden) => {
  const u = exigir(token);
  if (!orden.lineas || !orden.lineas.length) throw new Error('La devolución no tiene materiales.');
  let mx = 0;
  db.prepare("SELECT DISTINCT id_orden FROM entradas WHERE id_orden LIKE 'DEV-%'").all().forEach(r => {
    const n = parseInt(String(r.id_orden).replace(/^DEV-/, ''), 10); if (!isNaN(n) && n > mx) mx = n;
  });
  const idOrden = 'DEV-' + String(mx + 1).padStart(4, '0');
  const ins = db.prepare(`INSERT INTO entradas(id,fecha,id_material,descripcion,cantidad,unidad,
                            id_orden,id_cliente,id_proveedor,registro,notas,costo,id_proyecto,tipo_entrada)
                          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?, 'Devolución')`);
  const tx = db.transaction(() => {
    orden.lineas.forEach((l, i) => {
      const m = db.prepare('SELECT nombre,costo FROM materiales WHERE id=?').get(l.idMaterial) || {};
      ins.run(idOrden + '-' + (i + 1), hoy(), l.idMaterial, m.nombre || '', Number(l.cantidad),
              l.unidad, idOrden, l.idCliente || '', 'DEVOLUCION', orden.registro || '',
              l.notas || '', numOpc(m.costo), orden.idProyecto || l.idProyecto || '');
    });
  });
  tx();
  let urlPdf = '';
  try { generarPdfOrden(db, 'devolucion', idOrden, _ruta('pdfs', idOrden + '.pdf')); urlPdf = '/pdfs/' + idOrden + '.pdf'; }
  catch (e) { console.error('[' + idOrden + '] PDF no generado:', e.message); }
  return { idOrden, renglones: orden.lineas.length, urlPdf };
};

/* ═══════ ASIGNAR CÓDIGO DE BARRAS A MATERIAL EXISTENTE ════════════ */
api.asignarCodigoMaterial = (token, idMaterial, codigo) => {
  exigir(token);
  if (!idMaterial || !codigo) throw new Error('Faltan datos para vincular el código.');
  const m = db.prepare('SELECT id, nombre, codigo FROM materiales WHERE id=?').get(idMaterial);
  if (!m) throw new Error('Material no encontrado: ' + idMaterial);
  const otro = db.prepare('SELECT id, nombre FROM materiales WHERE codigo=? AND id<>?').get(String(codigo), idMaterial);
  if (otro) throw new Error('El código «' + codigo + '» ya está asignado a: ' + otro.nombre);
  db.prepare('UPDATE materiales SET codigo=? WHERE id=?').run(String(codigo), idMaterial);
  return { ok: true, id: idMaterial, nombre: m.nombre, codigoAnterior: m.codigo || '', codigoNuevo: codigo };
};


/* ia-resiliente-v1 */
const _sleep = ms => new Promise(r => setTimeout(r, ms));
const GROQ_BASE = process.env.GROQ_BASE || 'https://api.groq.com/openai/v1';
const GEMINI_BASE = process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta';
const _lista = (env, def) => String(process.env[env] || def).split(',').map(x => x.trim()).filter(Boolean);
async function _fetchReintenta(url, opts, intentos) {
  let ult = null;
  for (let k = 0; k < (intentos || 3); k++) {
    try {
      const r = await fetch(url, opts);
      if (r.status !== 429 && r.status < 500) return r;
      ult = r;
      const ra = parseFloat(r.headers.get('retry-after'));
      await _sleep(Math.min(isNaN(ra) ? 700 * (k + 1) : ra * 1000, 3000));
    } catch (e) { ult = null; await _sleep(700 * (k + 1)); }
  }
  return ult;
}
function _promptReporte(dictado) {
  return [
    'Eres redactor técnico de Orange Domotics (CCTV, redes, domótica, control de acceso, electricidad y TI).',
    'Convierte el dictado del técnico en viñetas del trabajo realizado.',
    'Reglas:',
    '- Español de México, tercera persona, verbos en pasado ("Se instaló", "Se configuró").',
    '- Una viñeta por acción, empezando con "- ".',
    '- Usa solo lo que dice el dictado. No inventes marcas, cantidades ni resultados.',
    '- Corrige muletillas y errores de dictado, pero respeta nombres de equipos y modelos.',
    '- Responde únicamente con las viñetas.',
    '',
    'Ejemplo:',
    'Dictado: "cambié dos cámaras en la entrada reconfiguré el grabador y probé la grabación"',
    'Respuesta:',
    '- Se sustituyeron dos cámaras en el acceso principal.',
    '- Se reconfiguró el grabador.',
    '- Se verificó el funcionamiento de la grabación.',
    '',
    'Dictado: "' + dictado + '"',
    'Respuesta:'
  ].join('\n');
}
function _soloViñetas(t) {
  t = String(t || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const l = t.split(/\r?\n/).map(x => x.trim()).filter(x => /^[-•*]\s+\S/.test(x)).map(x => '- ' + x.replace(/^[-•*]\s+/, ''));
  return l.join('\n');
}
async function _transcribe(KEY, audioBuffer, mime) {
  const ext = (mime || '').includes('mp4') || (mime || '').includes('m4a') ? 'm4a' : 'webm';
  for (const modelo of _lista('IA_MODELOS_VOZ', 'whisper-large-v3,whisper-large-v3-turbo')) {
    const boundary = '----FormBoundary' + Date.now().toString(16) + Math.random().toString(16).slice(2);
    const nl = '\r\n';
    const head = Buffer.from('--' + boundary + nl + 'Content-Disposition: form-data; name="file"; filename="audio.' + ext + '"' + nl + 'Content-Type: ' + (mime || 'audio/mp4') + nl + nl);
    const campo = (n, v) => '--' + boundary + nl + 'Content-Disposition: form-data; name="' + n + '"' + nl + nl + v + nl;
    const tail = Buffer.from(nl + campo('model', modelo) + campo('language', 'es') + campo('response_format', 'text') + '--' + boundary + '--' + nl);
    const body = Buffer.concat([head, audioBuffer, tail]);
    const r = await _fetchReintenta(GROQ_BASE + '/audio/transcriptions', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'multipart/form-data; boundary=' + boundary, 'Content-Length': String(body.length) },
      body: body
    }, 2);
    if (r && r.ok) { const t = (await r.text()).trim(); if (t) { console.log('[IA] voz con', modelo); return t; } }
    console.error('[IA] voz falló con', modelo, r ? r.status : 'sin respuesta');
  }
  return null;
}
async function _redacta(KEY, transcripcion) {
  const prompt = _promptReporte(transcripcion);
  for (const modelo of _lista('IA_MODELOS_TEXTO', 'openai/gpt-oss-20b,llama-3.3-70b-versatile,llama-3.1-8b-instant')) {
    try {
      const r = await _fetchReintenta(GROQ_BASE + '/chat/completions', {
        method: 'POST', headers: { 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelo, messages: [{ role: 'user', content: prompt }], temperature: 0.2, max_tokens: 800 })
      }, 3);
      if (r && r.ok) {
        const d = await r.json();
        const txt = _soloViñetas(((d.choices || [])[0] || {}).message && d.choices[0].message.content);
        if (txt) { console.log('[IA] texto con', modelo); return txt; }
        console.error('[IA] respuesta sin viñetas con', modelo);
      } else console.error('[IA] texto falló con', modelo, r ? r.status : 'sin respuesta');
    } catch (e) { console.error('[IA] texto excepción con', modelo, e.message); }
  }
  if (process.env.GEMINI_API_KEY) {
    try {
      const r = await _fetchReintenta(GEMINI_BASE + '/models/' + (process.env.GEMINI_MODELO_TEXTO || GEMINI_MODEL) + ':generateContent?key=' + encodeURIComponent(process.env.GEMINI_API_KEY), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } })
      }, 2);
      if (r && r.ok) {
        const d = await r.json();
        const txt = _soloViñetas((((d.candidates || [])[0] || {}).content || {}).parts && d.candidates[0].content.parts.map(p => p.text || '').join('\n'));
        if (txt) { console.log('[IA] texto con Gemini'); return txt; }
      } else console.error('[IA] Gemini falló', r ? r.status : 'sin respuesta');
    } catch (e) { console.error('[IA] Gemini excepción', e.message); }
  }
  return '';
}
app.post('/ia/transcribir-reporte', async (req, res) => {
  try {
    const KEY = process.env.GROQ_API_KEY;
    if (!KEY) return res.status(500).json({ error: 'Falta GROQ_API_KEY en el .env.' });
    const { audio, mime } = req.body || {};
    if (!audio) return res.status(400).json({ error: 'No llegó audio.' });
    const transcripcion = await _transcribe(KEY, Buffer.from(audio, 'base64'), mime);
    if (transcripcion === null) return res.status(502).json({ error: 'El servicio de voz está saturado. Intenta de nuevo en unos segundos.' });
    console.log('[IA] transcripcion:', transcripcion.slice(0, 100));
    if (!transcripcion) return res.json({ descripcion: '', materiales: [] });
    let descripcion = await _redacta(KEY, transcripcion);
    if (!descripcion) {
      const oraciones = transcripcion.split(/(?<=[.!?])\s+/).map(x => x.trim()).filter(x => x.length > 2);
      descripcion = oraciones.length ? oraciones.map(x => '- ' + x.charAt(0).toUpperCase() + x.slice(1)).join('\n') : '- ' + transcripcion;
    }
    res.json({ descripcion, materiales: [] });
  } catch (e) {
    console.error('IA transcribir error:', e);
    res.status(500).json({ error: e.message });
  }
});

/* ═══════════ polizas-v1: PÓLIZAS DE MANTENIMIENTO ═══════════
   Una póliza = cliente + importe (IVA incluido) + calendario (cuándo se factura, cuándo se paga, qué periodo cubre, cada cuánto).
   Al registrar la factura de un periodo nace su cuenta en Cobranza (tipo servicio) con el importe de la póliza. */
db.exec(`CREATE TABLE IF NOT EXISTS polizas(
  id TEXT PRIMARY KEY, id_cliente TEXT, cliente TEXT, concepto TEXT, importe REAL, iva_pct REAL DEFAULT 16, moneda TEXT DEFAULT 'MXN',
  inicio TEXT, estatus TEXT DEFAULT 'Activa', cada_meses INTEGER DEFAULT 1, primera_factura TEXT, f_regla TEXT, p_regla TEXT, cubre TEXT,
  anticipacion INTEGER DEFAULT 5, visitas TEXT, notas TEXT, creado_por TEXT, fecha_alta TEXT)`);
db.exec(`CREATE TABLE IF NOT EXISTS poliza_omitidas(id_poliza TEXT, clave TEXT, motivo TEXT, por TEXT, fecha TEXT, PRIMARY KEY(id_poliza, clave))`);
['id_poliza TEXT', 'poliza_clave TEXT', 'fecha_pago_esp TEXT'].forEach(c => { try { db.exec('ALTER TABLE cobranza ADD COLUMN ' + c); } catch (e) { /* ya existe */ } });
const _PZ_MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const _PZ_DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const _pzD = (y, m, d) => new Date(Date.UTC(y, m, d));
const _pzIso = dt => dt.toISOString().slice(0, 10);
function _pzNthDow(y, m, dow, n) {
  if (n > 0) { const w = _pzD(y, m, 1).getUTCDay(); return _pzD(y, m, 1 + ((dow - w + 7) % 7) + (n - 1) * 7); }
  const ult = _pzD(y, m + 1, 0), ld = ult.getUTCDate(), lw = ult.getUTCDay();
  return _pzD(y, m, ld - ((lw - dow + 7) % 7) + (n + 1) * 7);
}
function _pzHabilAnt(dt) { while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) dt = new Date(dt.getTime() - 86400000); return dt; }
function _pzRestaHabiles(dt, n) { let k = 0; while (k < n) { dt = new Date(dt.getTime() - 86400000); const w = dt.getUTCDay(); if (w !== 0 && w !== 6) k++; } return dt; }
/* regla de fecha: {t:'dow',dow,n} (n>0: n-ésimo; -1 último; -2 penúltimo) o {t:'dia',dia} (a más tardar: si cae en fin de semana, el hábil anterior) */
function _pzFecha(r, y, m) {
  const b = _pzD(y, m, 1); y = b.getUTCFullYear(); m = b.getUTCMonth();
  if (r.t === 'dow') return _pzNthDow(y, m, r.dow, r.n);
  return _pzHabilAnt(_pzD(y, m, Math.min(Number(r.dia) || 1, _pzD(y, m + 1, 0).getUTCDate())));
}
function _pzPeriodo(y, m, n) {
  const a = _pzD(y, m, 1), z = _pzD(y, m + n - 1, 1);
  if (n <= 1) return _PZ_MESES[a.getUTCMonth()] + ' ' + a.getUTCFullYear();
  return a.getUTCFullYear() === z.getUTCFullYear() ? _PZ_MESES[a.getUTCMonth()] + '–' + _PZ_MESES[z.getUTCMonth()] + ' ' + z.getUTCFullYear()
    : _PZ_MESES[a.getUTCMonth()] + ' ' + a.getUTCFullYear() + '–' + _PZ_MESES[z.getUTCMonth()] + ' ' + z.getUTCFullYear();
}
function _pzOcurrencias(p, lim) {
  const f = JSON.parse(p.f_regla), pg = JSON.parse(p.p_regla), cu = JSON.parse(p.cubre);
  const y0 = Number(String(p.primera_factura).slice(0, 4)), m0 = Number(String(p.primera_factura).slice(5, 7)) - 1;
  const cada = Math.max(1, Number(p.cada_meses) || 1), ant = Number(p.anticipacion) || 5, out = [];
  for (let k = 0; k < 600; k++) {
    const mi = m0 + k * cada, clave = _pzD(y0, mi, 1).toISOString().slice(0, 7);
    if ((lim.hasta && clave > lim.hasta) || (lim.max && out.length >= lim.max)) break;
    const fF = _pzFecha(f, y0, mi), fP = _pzFecha(pg, y0, mi + (Number(pg.mes) || 0));
    out.push({ k, clave, fFactura: _pzIso(fF), fPago: _pzIso(fP), periodo: _pzPeriodo(y0, mi + (Number(cu.off) || 0), Number(cu.n) || 1),
               avisoDesde: _pzIso(_pzRestaHabiles(fF, ant)) });
  }
  return out;
}
const _pzOrd = ['primer', 'segundo', 'tercer', 'cuarto', 'quinto'];
function _pzTxtRegla(r, tipo) {
  if (!r) return '';
  if (r.t === 'dow') {
    const d = _PZ_DIAS[r.dow];
    return (r.n === -1 ? 'último ' : r.n === -2 ? 'penúltimo ' : (_pzOrd[r.n - 1] || r.n + '.º') + ' ') + d + (tipo === 'pago' ? (r.mes === 1 ? ' del mes siguiente' : r.mes > 1 ? ' de ' + r.mes + ' meses después' : ' del mes') : '');
  }
  return tipo === 'pago' ? 'a más tardar el día ' + r.dia + (r.mes === 1 ? ' del mes siguiente' : ' del mes de la factura') : 'día ' + r.dia + ' (a más tardar)';
}
function _pzTxtCubre(c) {
  if (c.n <= 1) return c.off ? 'el mes siguiente' : 'el mes de la factura';
  return c.off ? 'los ' + c.n + ' meses siguientes' : 'los ' + c.n + ' meses desde el mes de la factura';
}
function _pzEstadoOc(p, o, hoy, cuenta) {
  if (db.prepare('SELECT 1 FROM poliza_omitidas WHERE id_poliza=? AND clave=?').get(p.id, o.clave)) return { estado: 'Omitida' };
  if (cuenta) {
    const cal = calcCuenta(cuenta);
    const est = cal.total > 0 && cal.saldo <= 0.005 ? 'Pagada' : (cuenta.fecha_pago_esp && cuenta.fecha_pago_esp < hoy ? 'Vencida' : 'Por cobrar');
    return { estado: est, idCuenta: cuenta.id, saldo: cal.saldo, total: cal.total };
  }
  if (p.estatus !== 'Activa') return { estado: 'En pausa' };
  if (hoy < o.avisoDesde) return { estado: 'Programada' };
  return { estado: hoy <= o.fFactura ? 'Toca facturar' : 'Factura atrasada' };
}
function _pzPub(p, completo) {
  const hoy = _hoyMx(), h = _pzD(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 1 + 14, 1).toISOString().slice(0, 7);
  const f = JSON.parse(p.f_regla), pg = JSON.parse(p.p_regla), cu = JSON.parse(p.cubre);
  const cuentas = db.prepare('SELECT * FROM cobranza WHERE id_poliza=?').all(p.id), porClave = {};
  cuentas.forEach(c => { porClave[c.poliza_clave] = c; });
  const ocs = _pzOcurrencias(p, { hasta: h }).map(o => ({ ...o, ..._pzEstadoOc(p, o, hoy, porClave[o.clave]) }));
  const claves = new Set(ocs.map(o => o.clave));
  cuentas.filter(c => !claves.has(c.poliza_clave)).forEach(c => {
    const cal = calcCuenta(c);
    ocs.push({ k: -1, clave: c.poliza_clave, fFactura: '', fPago: c.fecha_pago_esp || '', periodo: String(c.concepto || '').replace(/^P[ÓO]LIZA DE MANTENIMIENTO\s*/i, ''), avisoDesde: '',
               estado: cal.total > 0 && cal.saldo <= 0.005 ? 'Pagada' : 'Por cobrar', idCuenta: c.id, saldo: cal.saldo, total: cal.total, fueraCalendario: true });
  });
  ocs.sort((a, b) => a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0);
  const proxima = ocs.find(o => ['Toca facturar', 'Factura atrasada', 'Programada'].includes(o.estado)) || null;
  const cobro = ocs.find(o => ['Vencida', 'Por cobrar'].includes(o.estado)) || null;
  const iva = p.iva_pct == null ? 16 : Number(p.iva_pct), importe = Number(p.importe) || 0;
  const r = {
    id: p.id, idCliente: p.id_cliente, cliente: p.cliente, concepto: p.concepto, importe, ivaPct: iva, base: redondea(importe / (1 + iva / 100)),
    iva: redondea(importe - importe / (1 + iva / 100)), moneda: p.moneda || 'MXN', inicio: p.inicio, estatus: p.estatus, cadaMeses: Number(p.cada_meses) || 1,
    renueva: (() => { if (!p.inicio) return ''; let y = Number(p.inicio.slice(0, 4)) + 1; while (y + '-' + p.inicio.slice(5) <= hoy) y++; return y + '-' + p.inicio.slice(5); })(),
    fTxt: _pzTxtRegla(f, 'factura'), pTxt: _pzTxtRegla(pg, 'pago'), cTxt: _pzTxtCubre(cu), anticipacion: Number(p.anticipacion) || 5,
    proxima, cobro, aviso: !!(proxima && ['Toca facturar', 'Factura atrasada'].includes(proxima.estado)) || !!(cobro && cobro.estado === 'Vencida')
  };
  if (completo) {
    r.fRegla = f; r.pRegla = pg; r.cubre = cu; r.primeraFactura = p.primera_factura; r.notas = p.notas || ''; r.hoy = hoy;
    const desde = _pzD(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 1 - 3, 1).toISOString().slice(0, 7);
    r.ocurrencias = ocs.filter(o => o.clave >= desde || o.idCuenta).slice(0, 9);
    const _o0 = _pzOcurrencias(p, { max: 1 })[0] || {}; r.primeraPago = _o0.fPago || ''; r.primeraFFactura = _o0.fFactura || '';
    r.conCuentas = cuentas.length > 0;
  }
  return r;
}
function _pzExigirVer(token) { const u = exigir(token); if (!(u.accesos && (u.accesos.cobranza || u.accesos.personal))) throw new Error('No tienes acceso a Pólizas.'); return u; }
function _pzExigirAdmin(token) { const u = exigir(token); if (!(u.accesos && u.accesos.personal)) throw new Error('Solo el administrador da de alta o cambia pólizas.'); return u; }
api.polizaListar = (token) => {
  const u = _pzExigirVer(token);
  const l = db.prepare('SELECT * FROM polizas ORDER BY cliente, id').all().map(p => _pzPub(p, false));
  return { polizas: l, esAdmin: !!u.accesos.personal, hoy: _hoyMx() };
};
api.polizaDetalle = (token, id) => {
  const u = _pzExigirVer(token);
  const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(id);
  if (!p) throw new Error('No encuentro esa póliza.');
  return { ..._pzPub(p, true), esAdmin: !!u.accesos.personal, puedeFacturar: !!u.accesos.cobranza };
};
function _pzLimpiaRegla(r, tipo) {
  r = r || {};
  if (r.t === 'dow') {
    const dow = Number(r.dow), n = Number(r.n), mes = tipo === 'pago' ? Math.max(0, Math.min(3, Number(r.mes) || 0)) : 0;
    if (!(dow >= 0 && dow <= 6) || !([-2, -1, 1, 2, 3, 4, 5].includes(n))) throw new Error('La regla de ' + tipo + ' no es válida.');
    return tipo === 'pago' ? { t: 'dow', dow, n, mes } : { t: 'dow', dow, n };
  }
  if (r.t === 'dia') {
    const dia = Number(r.dia), mes = tipo === 'pago' ? Math.max(0, Math.min(3, Number(r.mes) || 0)) : 0;
    if (!(dia >= 1 && dia <= 31)) throw new Error('La regla de ' + tipo + ' no es válida.');
    return tipo === 'pago' ? { t: 'dia', dia, mes } : { t: 'dia', dia };
  }
  throw new Error('Falta elegir cómo se repite ' + (tipo === 'pago' ? 'el pago' : 'la factura') + '.');
}
function _pzArma(d) {
  d = d || {};
  const cada = Number(d.cadaMeses);
  if (![1, 2, 3, 4, 6, 12].includes(cada)) throw new Error('Elige cada cuánto se factura.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.primeraFactura || ''))) throw new Error('Toca en el calendario el día de la factura.');
  const cu = d.cubre || {}, n = Number(cu.n), off = Number(cu.off) ? 1 : 0;
  if (!(n >= 1 && n <= 12)) throw new Error('Elige qué periodo cubre cada factura.');
  const ant = d.anticipacion == null || d.anticipacion === '' ? 5 : Number(d.anticipacion);
  if (!(ant >= 0 && ant <= 30)) throw new Error('Los días de aviso no son válidos.');
  return { cada_meses: cada, primera_factura: String(d.primeraFactura), f_regla: JSON.stringify(_pzLimpiaRegla(d.fRegla, 'factura')),
           p_regla: JSON.stringify(_pzLimpiaRegla(d.pRegla, 'pago')), cubre: JSON.stringify({ off, n }), anticipacion: Math.round(ant) };
}
api.polizaFechas = (token, d) => {
  _pzExigirVer(token);
  const a = _pzArma(d);
  return { ocurrencias: _pzOcurrencias(a, { max: Math.max(1, Math.min(24, Number((d || {}).max) || 8)) }) };
};
api.polizaGuardar = (token, d) => {
  const u = _pzExigirAdmin(token);
  d = d || {};
  const a = _pzArma(d);
  const importe = redondea(d.importe);
  if (!(importe > 0)) throw new Error('Captura el importe de la póliza (IVA incluido).');
  const iva = d.ivaPct == null || d.ivaPct === '' ? 16 : Number(d.ivaPct);
  if (!(iva >= 0 && iva <= 100)) throw new Error('IVA no válido.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.inicio || ''))) throw new Error('Captura la fecha de inicio de la póliza.');
  const notas = String(d.notas || '').trim();
  const concepto = (String(d.concepto || '').trim() || 'PÓLIZA DE MANTENIMIENTO').toUpperCase();
  if (d.id) {
    const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(d.id);
    if (!p) throw new Error('No encuentro esa póliza.');
    const hay = db.prepare('SELECT COUNT(*) n FROM cobranza WHERE id_poliza=?').get(p.id).n;
    if (hay && (a.cada_meses !== p.cada_meses)) throw new Error('No se puede cambiar cada cuánto se factura: la póliza ya tiene cobros. Termina esta póliza y crea otra.');
    if (hay) a.primera_factura = p.primera_factura;   // el mes ancla no se mueve si ya hay cuentas
    db.prepare(`UPDATE polizas SET concepto=?, importe=?, iva_pct=?, inicio=?, cada_meses=?, primera_factura=?, f_regla=?, p_regla=?, cubre=?, anticipacion=?, notas=?, area=? WHERE id=?`)
      .run(concepto, importe, iva, d.inicio, a.cada_meses, a.primera_factura, a.f_regla, a.p_regla, a.cubre, a.anticipacion, notas, String(d.area||'').trim().toUpperCase(), p.id);
    return { id: p.id };
  }
  const cli = d.idCliente ? db.prepare('SELECT id,nombre FROM clientes WHERE id=?').get(d.idCliente) : null;
  if (!cli) throw new Error('Elige un cliente de la lista.');
  const mx = db.prepare("SELECT MAX(CAST(SUBSTR(id,5) AS INTEGER)) m FROM polizas").get().m || 0;
  const id = 'POL-' + String(mx + 1).padStart(3, '0');
  db.prepare(`INSERT INTO polizas(id,id_cliente,cliente,concepto,importe,iva_pct,moneda,inicio,estatus,cada_meses,primera_factura,f_regla,p_regla,cubre,anticipacion,notas,creado_por,fecha_alta,area)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, cli.id, cli.nombre, concepto, importe, iva, 'MXN', d.inicio, 'Activa', a.cada_meses, a.primera_factura, a.f_regla, a.p_regla, a.cubre, a.anticipacion, notas, u.nombre, _hoyMx(), String(d.area||'').trim().toUpperCase());
  return { id };
};
api.polizaEstatus = (token, id, estatus) => {
  _pzExigirAdmin(token);
  if (!['Activa', 'Pausada', 'Terminada'].includes(estatus)) throw new Error('Estatus no válido.');
  if (!db.prepare('SELECT 1 FROM polizas WHERE id=?').get(id)) throw new Error('No encuentro esa póliza.');
  db.prepare('UPDATE polizas SET estatus=? WHERE id=?').run(estatus, id);
  return { ok: true };
};
api.polizaOmitir = (token, id, clave, motivo, quitar) => {
  const u = _pzExigirAdmin(token);
  if (quitar) { db.prepare('DELETE FROM poliza_omitidas WHERE id_poliza=? AND clave=?').run(id, clave); return { ok: true }; }
  if (db.prepare('SELECT 1 FROM cobranza WHERE id_poliza=? AND poliza_clave=?').get(id, clave)) throw new Error('Ese periodo ya tiene su cuenta en Cobranza.');
  db.prepare('INSERT OR REPLACE INTO poliza_omitidas(id_poliza,clave,motivo,por,fecha) VALUES(?,?,?,?,?)').run(id, clave, String(motivo || '').trim().toUpperCase(), u.nombre || '', _hoyMx());
  return { ok: true };
};
api.polizaLeerFactura = (token, d) => {
  _pzExigirVer(token);
  d = d || {};
  const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(d.id);
  if (!p) throw new Error('No encuentro esa póliza.');
  const x = api.cobranzaLeerFactura(token, { xmlB64: d.xmlB64 });
  return { ...x, importe: Number(p.importe) || 0, coincide: Math.abs((Number(x.total) || 0) - (Number(p.importe) || 0)) <= 1 };
};
api.polizaFacturar = (token, d) => {
  const u = exigirCobranza(token);
  d = d || {};
  const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(d.id);
  if (!p) throw new Error('No encuentro esa póliza.');
  const o = _pzOcurrencias(p, { hasta: String(d.clave || '') }).find(x => x.clave === d.clave);
  if (!o) throw new Error('Ese periodo no pertenece al calendario de la póliza.');
  if (db.prepare('SELECT 1 FROM cobranza WHERE id_poliza=? AND poliza_clave=?').get(p.id, o.clave)) throw new Error('Ese periodo ya tiene su cuenta en Cobranza.');
  if (db.prepare('SELECT 1 FROM poliza_omitidas WHERE id_poliza=? AND clave=?').get(p.id, o.clave)) throw new Error('Ese periodo está omitido.');
  const x = api.cobranzaLeerFactura(token, { xmlB64: d.xmlB64 });
  if (x.duplicada) throw new Error(x.duplicada);
  const iva = p.iva_pct == null ? 16 : Number(p.iva_pct), base = redondea(Number(p.importe) / (1 + iva / 100));
  const id = siguienteId('cuentaCobro');
  db.prepare(`INSERT INTO cobranza(id,tipo,id_proyecto,id_cliente,cliente,concepto,ref,moneda,monto_base,iva_pct,adicionales,notas,fecha_alta,creado_por,periodo,id_poliza,poliza_clave,fecha_pago_esp)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, 'servicio', '', p.id_cliente || '', p.cliente || '', (String(p.concepto || 'PÓLIZA DE MANTENIMIENTO') + ' ' + o.periodo).toUpperCase(), p.id, p.moneda || 'MXN', base, iva, 0, '',
         _hoyMx(), u.nombre, o.clave, p.id, o.clave, o.fPago);
  try { api.cobranzaSubirFactura(token, id, { xmlB64: d.xmlB64, pdfB64: d.pdfB64 }); }
  catch (e) { db.prepare('DELETE FROM cobranza WHERE id=?').run(id); throw e; }
  return { ok: true, idCuenta: id, venceEl: o.fPago };
};
/* La cuenta de una póliza no cambia su concepto, monto ni IVA desde Cobranza: eso lo define la póliza. */
const _guardaCuentaPz = api.cobranzaGuardarCuenta;
api.cobranzaGuardarCuenta = (token, id, d) => {
  const c = db.prepare('SELECT * FROM cobranza WHERE id=?').get(id);
  if (c && c.id_poliza) d = { ...(d || {}), concepto: c.concepto, montoBase: c.monto_base, ivaPct: c.iva_pct };
  return _guardaCuentaPz(token, id, d);
};
/* Cobranza ve de qué póliza es cada cuenta y cuándo debe pagarse. */
const _listarCobPz = api.cobranzaListar;
api.cobranzaListar = (token) => {
  const r = _listarCobPz(token), hoy = _hoyMx();
  const lista = Array.isArray(r) ? r : (r && r.cuentas) || [];
  lista.forEach(c => {
    const x = db.prepare('SELECT id_poliza, fecha_pago_esp FROM cobranza WHERE id=?').get(c.id);
    if (x && x.id_poliza) { c.poliza = x.id_poliza; c.venceEl = x.fecha_pago_esp || ''; c.vencida = !!(x.fecha_pago_esp && x.fecha_pago_esp < hoy && c.saldo > 0.005); }
  });
  return r;
};


/* ═══════════ avisos-v2: AVISOS POR SLACK ═══════════
   Cada grupo de avisos = un canal de Slack + los tipos de aviso que recibe. Los envíos van en segundo plano:
   nunca frenan la operación que los origina. */
db.exec(`CREATE TABLE IF NOT EXISTS aviso_config(clave TEXT PRIMARY KEY, valor TEXT);
CREATE TABLE IF NOT EXISTS aviso_grupos(id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT, activo INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS aviso_personas(id INTEGER PRIMARY KEY AUTOINCREMENT, id_grupo INTEGER, nombre TEXT, telefono TEXT);
CREATE TABLE IF NOT EXISTS aviso_grupo_tipos(id_grupo INTEGER, tipo TEXT, PRIMARY KEY(id_grupo, tipo));
CREATE TABLE IF NOT EXISTS aviso_eventos(id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT, tipo TEXT, ref TEXT, texto TEXT, id_grupo INTEGER, grupo TEXT, estado TEXT, ok INTEGER DEFAULT 0, fallos INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS aviso_destinos(id INTEGER PRIMARY KEY AUTOINCREMENT, id_evento INTEGER, nombre TEXT, telefono TEXT, estado TEXT DEFAULT 'Pendiente', error TEXT, wamid TEXT);`);
try { db.exec('ALTER TABLE aviso_grupos ADD COLUMN canal TEXT'); } catch (e) { /* ya existe */ }
const AV_TIPOS = [
  { k: 'cot_enviada', n: 'Cotización enviada' }, { k: 'cot_autorizada', n: 'Cotización autorizada (facturar anticipo)' },
  { k: 'orden_entrada', n: 'Orden de entrada registrada' }, { k: 'orden_salida', n: 'Orden de salida registrada' },
  { k: 'reporte', n: 'Reporte generado' }, { k: 'servicio', n: 'Servicio agendado' }, { k: 'cierre', n: 'Proyecto listo para cerrar' },
  { k: 'solicitud', n: 'Solicitud de eliminar reporte o cotización' }, { k: 'poliza', n: 'Póliza: toca facturar / pago vencido' }, { k: 'pago', n: 'Pago registrado en Cobranza' },
  { k: 'reporte_mensual', n: 'Reporte mensual de póliza' }];
const _avHora = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 16);
function _avCfg() { const o = {}; db.prepare('SELECT clave, valor FROM aviso_config').all().forEach(r => { o[r.clave] = r.valor; }); return o; }
function _avListo(c) { return !!c.token; }
function _avTel(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('521')) d = '52' + d.slice(3);
  if (d.length === 10) d = '52' + d;
  return d.length >= 11 && d.length <= 15 ? d : '';
}
function _avCanal(t) { t = String(t || '').trim(); if (/^[CGD][A-Z0-9]{8,}$/.test(t)) return t; return t.replace(/^#/, '').toLowerCase().replace(/\s+/g, '-'); }
const _avEsc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const _AV_ICO = { cot_enviada: ':outbox_tray:', cot_autorizada: ':white_check_mark:', orden_entrada: ':package:', orden_salida: ':truck:', reporte: ':memo:', servicio: ':calendar:', cierre: ':checkered_flag:', solicitud: ':raising_hand:', poliza: ':shield:', pago: ':moneybag:', reporte_mensual: ':memo:', prueba: ':bell:' };
const _avPesos = n => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(n) || 0);
const _avLimpia = t => String(t == null ? '' : t).replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 600);
/* Registra un aviso para cada grupo activo que lo recibe. opts.unaVez: nunca repetir el mismo aviso (misma clave). */
function avisar(tipo, texto, ref, opts) {
  try {
    texto = _avLimpia(texto); ref = String(ref || '');
    if (ref) {
      const q = (opts && opts.unaVez) ? db.prepare('SELECT 1 FROM aviso_eventos WHERE tipo=? AND ref=?').get(tipo, ref)
        : db.prepare("SELECT 1 FROM aviso_eventos WHERE tipo=? AND ref=? AND texto=? AND fecha>=?").get(tipo, ref, texto, new Date(Date.now() - 120000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 16));
      if (q) return;
    }
    const cfg = _avCfg(), listo = _avListo(cfg);
    const grupos = db.prepare(`SELECT g.* FROM aviso_grupos g JOIN aviso_grupo_tipos t ON t.id_grupo=g.id WHERE g.activo=1 AND t.tipo=?`).all(tipo);
    grupos.forEach(g => {
      if (!g.canal) return;
      const idE = db.prepare('INSERT INTO aviso_eventos(fecha,tipo,ref,texto,id_grupo,grupo,estado,archivo,creado_ms) VALUES(?,?,?,?,?,?,?,?,?)').run(_avHora(), tipo, ref, texto, g.id, g.nombre, listo ? 'Pendiente' : 'Sin configurar', _avArchivo(tipo, ref), Date.now()).lastInsertRowid;   /* avisos-adjunto-v1 */
      db.prepare('INSERT INTO aviso_destinos(id_evento,nombre,telefono,estado) VALUES(?,?,?,?)').run(idE, '#' + g.canal, g.canal, listo ? 'Pendiente' : 'Sin enviar');
    });
    if (grupos.length) setImmediate(_avProcesa);
  } catch (e) { console.error('[avisos] no pude registrar el aviso:', e.message); }
}
function _avHttp(base, ruta, token, cuerpo) {
  return new Promise((ok, mal) => {
    const u = new URL(base.replace(/\/+$/, '') + '/' + ruta), lib = u.protocol === 'http:' ? require('http') : require('https');
    const data = JSON.stringify(cuerpo);
    const rq = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(data), Authorization: 'Bearer ' + token }, timeout: 20000 }, rs => {
      let b = ''; rs.on('data', d => { b += d; });
      rs.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch (e) { /* respuesta no JSON */ } ok({ status: rs.statusCode, json: j }); });
    });
    rq.on('timeout', () => rq.destroy(new Error('Meta no respondió a tiempo.')));
    rq.on('error', mal); rq.write(data); rq.end();
  });
}
const _AV_ERR = { channel_not_found: 'No encuentro ese canal en Slack. Revisa el nombre; si es privado, invita al bot con /invite.', not_in_channel: 'El bot no está en ese canal: invítalo con /invite @NombreDelBot.',
  is_archived: 'Ese canal está archivado.', invalid_auth: 'El token de Slack no es válido.', not_authed: 'Falta el token de Slack.', token_revoked: 'El token de Slack fue revocado: genera uno nuevo.',
  account_inactive: 'La cuenta del token está desactivada.', missing_scope: 'Al bot le falta el permiso chat:write (y chat:write.public para canales públicos).', ratelimited: 'Slack pidió esperar un momento: usa Reintentar.', restricted_action: 'Slack no permite al bot escribir en ese canal.' };
/* avisos-adjunto-v1 (01/12/2026): el aviso lleva pegado su PDF cuando lo hay (un solo mensaje con texto + archivo):
     cotización enviada / autorizada → cotizaciones/COT-xxxxx.pdf · orden de entrada/salida → pdfs/OE|OS-xxxx.pdf
     reporte generado → pdfs/REP-xxxx.pdf
   Espera a que el PDF esté listo (hasta 2 min; la cotización espera uno nuevo hasta 90 s). Si no hay PDF o Slack
   no deja subirlo (falta el permiso files:write), manda el texto solo, como antes. */
try { db.exec('ALTER TABLE aviso_eventos ADD COLUMN archivo TEXT'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE aviso_eventos ADD COLUMN creado_ms INTEGER'); } catch (e) { /* ya existe */ }
function _avArchivo(tipo, ref) {
  let m;
  if ((tipo === 'cot_enviada' || tipo === 'cot_autorizada') && (m = String(ref).match(/^cot:([^:]+):/))) return _ruta('cotizaciones', path.basename(m[1]) + '.pdf');
  if ((tipo === 'orden_entrada' || tipo === 'orden_salida') && (m = String(ref).match(/^ord:(.+)$/))) return _ruta('pdfs', path.basename(m[1]) + '.pdf');
  if (tipo === 'reporte' && (m = String(ref).match(/^rep:(.+)$/))) return _ruta('pdfs', path.basename(m[1]) + '.pdf');
  return '';
}
/* ¿El PDF ya se puede mandar? 'si' | 'espera' | 'no' (sin archivo) */
function _avListoArchivo(e) {
  if (!e.archivo) return 'no';
  const edad = Date.now() - (Number(e.creado_ms) || 0);
  const st = storage.infoSync(storage.claveDeRuta(e.archivo));   /* fase2-storage-v1: null si no existe */
  const esCot = /^cot_/.test(e.tipo);
  if (st && Date.now() - st.modificadoMs >= 3000) {
    if (!esCot || st.modificadoMs >= (Number(e.creado_ms) || 0) - 60000 || edad > 90000) return 'si';
  }
  return edad > 120000 ? (st ? 'si' : 'no') : 'espera';
}
function _avForm(base, ruta, token, campos) {
  return new Promise((ok, mal) => {
    const u = new URL(base.replace(/\/+$/, '') + '/' + ruta), lib = u.protocol === 'http:' ? require('http') : require('https');
    const data = new URLSearchParams(campos).toString();
    const rq = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8', 'Content-Length': Buffer.byteLength(data), Authorization: 'Bearer ' + token }, timeout: 30000 }, rs => {
      let b = ''; rs.on('data', d => { b += d; });
      rs.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch (e) { /* no JSON */ } ok({ status: rs.statusCode, json: j }); });
    });
    rq.on('timeout', () => rq.destroy(new Error('Slack no respondió a tiempo.')));
    rq.on('error', mal); rq.write(data); rq.end();
  });
}
function _avSubeBytes(url, buf) {
  return new Promise((ok, mal) => {
    const u = new URL(url), lib = u.protocol === 'http:' ? require('http') : require('https');
    const rq = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length }, timeout: 60000 }, rs => {
      rs.resume(); rs.on('end', () => ok(rs.statusCode));
    });
    rq.on('timeout', () => rq.destroy(new Error('Slack no respondió a tiempo al subir el archivo.')));
    rq.on('error', mal); rq.write(buf); rq.end();
  });
}
function _avIdCanal(canal) {
  if (/^[CGD][A-Z0-9]{8,}$/.test(canal)) return canal;
  try { const r = db.prepare('SELECT valor FROM aviso_config WHERE clave=?').get('slack_id:' + canal); return r ? r.valor : ''; } catch (e) { return ''; }
}
function _avGuardaIdCanal(canal, id) {
  if (!canal || !id || canal === id) return;
  try { db.prepare('INSERT OR REPLACE INTO aviso_config(clave, valor) VALUES(?,?)').run('slack_id:' + canal, id); } catch (e) { /* no importa */ }
}
/* Sube el archivo a Slack. Con hilo (ts) va como respuesta del mensaje; sin hilo, el texto va como comentario del archivo. */
async function _avSubeArchivo(cfg, idCanal, archivo, comentario, ts) {
  const base = cfg.api_base || 'https://slack.com/api';
  const kArch = storage.claveDeRuta(archivo);   /* fase2-storage-v1 */
  if (!kArch) throw new Error('El archivo no está en el almacenamiento del sistema: ' + path.basename(String(archivo || '')));
  const buf = await storage.leerArchivo(kArch), nombre = path.basename(archivo);
  const r1 = await _avForm(base, 'files.getUploadURLExternal', cfg.token, { filename: nombre, length: String(buf.length) });
  if (!(r1.json && r1.json.ok)) throw new Error((r1.json && r1.json.error) || ('http_' + r1.status));
  const st = await _avSubeBytes(r1.json.upload_url, buf);
  if (st !== 200) throw new Error('subida http_' + st);
  const campos = { files: JSON.stringify([{ id: r1.json.file_id, title: nombre }]), channel_id: idCanal };
  if (comentario) campos.initial_comment = comentario;
  if (ts) campos.thread_ts = ts;
  const r3 = await _avForm(base, 'files.completeUploadExternal', cfg.token, campos);
  if (!(r3.json && r3.json.ok)) throw new Error((r3.json && r3.json.error) || ('http_' + r3.status));
  return true;
}
async function _avManda(cfg, canal, texto, tipo, archivo) {
  const t = (AV_TIPOS.filter(x => x.k === tipo)[0] || { n: 'Prueba de avisos' }).n;
  const msg = (_AV_ICO[tipo] || ':bell:') + ' *' + _avEsc(t) + '*\n' + _avEsc(texto);
  let nota = '';
  /* 1) Canal ya conocido + archivo listo → un solo mensaje con el PDF pegado */
  const idCanal = _avIdCanal(canal);
  if (archivo && idCanal) {
    try { await _avSubeArchivo(cfg, idCanal, archivo, msg, ''); return { ok: true, wamid: '', nota: '' }; }
    catch (e) { nota = 'Sin adjunto: ' + (String(e.message) === 'missing_scope' ? 'a la app de Slack le falta el permiso files:write.' : String(e.message).slice(0, 120)); }
  }
  /* 2) Texto (como antes) */
  const r = await _avHttp(cfg.api_base || 'https://slack.com/api', 'chat.postMessage', cfg.token, { channel: canal, text: msg, unfurl_links: false });
  if (r.json && r.json.ok) {
    _avGuardaIdCanal(canal, r.json.channel);
    /* primera vez en ese canal: el PDF va como respuesta del mensaje */
    if (archivo && !nota && r.json.channel) {
      try { await _avSubeArchivo(cfg, r.json.channel, archivo, '', r.json.ts); }
      catch (e) { nota = 'Sin adjunto: ' + (String(e.message) === 'missing_scope' ? 'a la app de Slack le falta el permiso files:write.' : String(e.message).slice(0, 120)); }
    }
    return { ok: true, wamid: r.json.ts || '', nota };
  }
  const code = (r.json && r.json.error) || ('http_' + r.status);
  return { ok: false, error: (_AV_ERR[code] || ('Slack respondió: ' + code)).slice(0, 300) };
}
let _avOcupado = false;
async function _avProcesa() {
  if (_avOcupado) return; _avOcupado = true;
  let esperan = 0, hechos = 0;
  try {
    const cfg = _avCfg(); if (!_avListo(cfg)) return;
    const evs = db.prepare("SELECT * FROM aviso_eventos WHERE estado='Pendiente' ORDER BY id LIMIT 20").all();
    for (const e of evs) {
      const lis = _avListoArchivo(e);
      if (lis === 'espera') { esperan++; continue; }
      const archivo = lis === 'si' ? e.archivo : '';
      const dest = db.prepare("SELECT * FROM aviso_destinos WHERE id_evento=? AND estado='Pendiente'").all(e.id);
      for (const d of dest) {
        try {
          const r = await _avManda(cfg, d.telefono, e.texto, e.tipo, archivo);
          db.prepare('UPDATE aviso_destinos SET estado=?, error=?, wamid=? WHERE id=?').run(r.ok ? 'Enviado' : 'Falló', r.ok ? (r.nota || '') : r.error, r.wamid || '', d.id);
          if (r.nota) console.error('[avisos]', e.ref, r.nota);
        } catch (er) { db.prepare("UPDATE aviso_destinos SET estado='Falló', error=? WHERE id=?").run(String(er.message || er).slice(0, 300), d.id); }
      }
      const c = db.prepare("SELECT SUM(estado='Enviado') ok, SUM(estado='Falló') mal FROM aviso_destinos WHERE id_evento=?").get(e.id);
      db.prepare('UPDATE aviso_eventos SET estado=?, ok=?, fallos=? WHERE id=?').run(c.mal ? (c.ok ? 'Parcial' : 'Falló') : 'Enviado', c.ok || 0, c.mal || 0, e.id);
      hechos++;
    }
  } catch (e) { console.error('[avisos] envío:', e.message); }
  finally {
    _avOcupado = false;
    try {
      if (_avListo(_avCfg())) {
        const pend = db.prepare("SELECT COUNT(*) n FROM aviso_eventos WHERE estado='Pendiente'").get().n;
        if (pend > esperan && hechos) setTimeout(_avProcesa, 300);       /* quedan listos por mandar */
        else if (esperan) setTimeout(_avProcesa, 5000);                   /* esperan su PDF */
      }
    } catch (e) { /* sin pendientes */ }
  }
}
setInterval(_avProcesa, 15000).unref();
/* /avisos-adjunto-v1 */


/* ── Hooks: cada operación avisa DESPUÉS de hacerse bien; si el aviso falla, la operación no se entera ── */
function _avUser(token) { try { return exigir(token).nombre || ''; } catch (e) { return ''; } }
function _avCotCambio(id, antes) {
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(id); if (!c || c.estatus === antes) return;
  const quien = c.cliente || 'el cliente', cot = c.id + (c.titulo ? ' (' + c.titulo + ')' : '');
  if (c.estatus === 'Enviada') avisar('cot_enviada', 'Cotización ' + cot + ' enviada a ' + quien + ' por ' + _avPesos(c.total) + ' con IVA.', 'cot:' + c.id + ':env');
  if (c.estatus === 'Autorizada') avisar('cot_autorizada', 'Cotización ' + cot + ' de ' + quien + ' AUTORIZADA por ' + _avPesos(c.total) + ' con IVA. Toca facturar el anticipo al cliente.', 'cot:' + c.id + ':aut');
}
const _avEstCot = id => (db.prepare('SELECT estatus FROM cotizaciones WHERE id=?').get(id) || {}).estatus;
const _avBaseCamb = api.cambiarEstatusCotizacion;
api.cambiarEstatusCotizacion = (...a) => { const antes = _avEstCot(a[1]); const r = _avBaseCamb(...a); try { _avCotCambio(a[1], antes); } catch (e) { console.error('[avisos]', e.message); } return r; };
const _avBaseGuarda = api.guardarCotizacion;
api.guardarCotizacion = (...a) => {
  const d = a[1] || {}, antes = d.id ? _avEstCot(d.id) : undefined, r = _avBaseGuarda(...a);
  try { const id = d.id || (r && (r.id || (r.cotizacion && r.cotizacion.id))); if (id) _avCotCambio(id, antes); } catch (e) { console.error('[avisos]', e.message); }
  return r;
};
['Entrada:entradas:orden_entrada', 'Salida:salidas:orden_salida'].forEach(s => {
  const [n, tabla, tipo] = s.split(':'), f = 'registrarOrden' + n, base = api[f];
  api[f] = (...a) => {
    const r = base(...a);
    try {
      const nom = _avUser(a[0]), nl = r.renglones || ((a[1] || {}).lineas || []).length;
      avisar(tipo, 'Orden de ' + n.toLowerCase() + ' ' + r.idOrden + ' registrada: ' + nl + ' renglón(es)' + (nom ? ' por ' + nom : '') + '.', 'ord:' + r.idOrden);
    } catch (e) { console.error('[avisos]', e.message); }
    return r;
  };
});
const _avBaseRep = api.crearReporte;
api.crearReporte = (...a) => {
  const r = _avBaseRep(...a);
  try {
    const rep = db.prepare('SELECT r.*, c.nombre cliente, p.nombre tecnico FROM reportes r LEFT JOIN clientes c ON c.id=r.id_cliente LEFT JOIN personal p ON p.id=r.id_tecnico WHERE r.folio=?').get(r.folio) || {};
    avisar('reporte', 'Reporte ' + r.folio + ' generado' + (rep.cliente ? ' · ' + rep.cliente : '') + (rep.tecnico ? ' · técnico ' + rep.tecnico : '') + (rep.tipo_trabajo ? ' · ' + rep.tipo_trabajo : '') + '.', 'rep:' + r.folio);
  } catch (e) { console.error('[avisos]', e.message); }
  return r;
};
const _avBaseEv = api.crearEvento;
api.crearEvento = (...a) => {
  const r = _avBaseEv(...a);
  try {
    const d = a[1] || {}, cli = d.idCliente ? (db.prepare('SELECT nombre FROM clientes WHERE id=?').get(d.idCliente) || {}).nombre : '';
    if (String(d.tipo || 'Servicio').toLowerCase().indexOf('servicio') >= 0)
      avisar('servicio', 'Servicio agendado: ' + d.titulo + (cli ? ' · ' + cli : '') + ' · ' + String(d.fechaInicio).replace('T', ' ').slice(0, 16) + '.', 'ev:' + r.id);
  } catch (e) { console.error('[avisos]', e.message); }
  return r;
};
const _avBaseElRep = api.eliminarReporte;
api.eliminarReporte = (...a) => {
  const r = _avBaseElRep(...a);
  try { if (r && r.solicitada && !r.yaExistia) avisar('solicitud', _avUser(a[0]) + ' pide eliminar el reporte ' + r.folio + '. Motivo: ' + String(a[2] || '') + '. Falta autorizarlo.', 'sol:rep:' + r.idSolicitud); } catch (e) { console.error('[avisos]', e.message); }
  return r;
};
const _avBaseElCot = api.eliminarCotizacion;
api.eliminarCotizacion = (...a) => {
  const r = _avBaseElCot(...a);
  try { if (r && r.solicitada && !r.yaExistia) avisar('solicitud', _avUser(a[0]) + ' pide eliminar la cotización ' + r.id + '. Motivo: ' + String(a[2] || '') + '. Falta autorizarlo.', 'sol:cot:' + r.idSolicitud); } catch (e) { console.error('[avisos]', e.message); }
  return r;
};
function _avPago(r, idCuenta, monto) {
  const c = db.prepare('SELECT cliente, moneda FROM cobranza WHERE id=?').get(idCuenta) || {};
  const m = c.moneda === 'USD' ? 'US$' + (Number(monto) || 0).toFixed(2) : _avPesos(monto);
  avisar('pago', 'Pago de ' + m + ' registrado en la cuenta ' + idCuenta + (c.cliente ? ' de ' + c.cliente : '') + '.', 'pago:' + idCuenta + ':' + Date.now());
}
const _avBasePago = api.cobranzaRegistrarPago;
api.cobranzaRegistrarPago = (...a) => { const r = _avBasePago(...a); try { _avPago(r, a[1], (a[2] || {}).monto || (a[2] || {}).montoMxn); } catch (e) { console.error('[avisos]', e.message); } return r; };
const _avBasePagoRep = api.cobranzaRegistrarPagoRepartido;
api.cobranzaRegistrarPagoRepartido = (...a) => {
  const r = _avBasePagoRep(...a);
  try { ((a[1] || {}).reparto || []).forEach(x => { if (Number(x.monto) > 0) _avPago(r, x.id, x.monto); }); } catch (e) { console.error('[avisos]', e.message); }
  return r;
};
/* Proyecto listo para cerrar: se avisa la primera vez que alguien abre Proyectos y el proyecto ya cumple todo. */
const _avBaseXCerrar = api.proyectosPorCerrar;
api.proyectosPorCerrar = (...a) => {
  const r = _avBaseXCerrar(...a);
  try { (r || []).forEach(p => avisar('cierre', 'El proyecto ' + p.id + (p.nombre ? ' (' + p.nombre + ')' : '') + (p.cliente ? ' de ' + p.cliente : '') + ' ya cumple todo para cerrarse.', 'cierre:' + p.id, { unaVez: true })); } catch (e) { console.error('[avisos]', e.message); }
  return r;
};
/* Pólizas: una vez cuando toca facturar, una vez si la factura se atrasa y una vez si el pago vence. */
function _avRevisaPolizas() {
  try {
    if (typeof _pzPub !== 'function') return;
    const f = s => { const d = new Date(s + 'T12:00:00Z'); return ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getUTCDay()] + ' ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1); };
    db.prepare("SELECT * FROM polizas WHERE estatus='Activa'").all().forEach(row => {
      const p = _pzPub(row, false), x = p.proxima, c = p.cobro;
      if (x && x.estado === 'Toca facturar') avisar('poliza', 'Póliza ' + p.cliente + ': toca facturar ' + String(x.periodo).toLowerCase() + ' (' + _avPesos(p.importe) + ' con IVA) a más tardar el ' + f(x.fFactura) + '.', 'pz:' + p.id + ':' + x.clave + ':toca', { unaVez: true });
      if (x && x.estado === 'Factura atrasada') avisar('poliza', 'Póliza ' + p.cliente + ': FACTURA ATRASADA de ' + String(x.periodo).toLowerCase() + ' (debía facturarse el ' + f(x.fFactura) + ').', 'pz:' + p.id + ':' + x.clave + ':atr', { unaVez: true });
      if (c && c.estado === 'Vencida') avisar('poliza', 'Póliza ' + p.cliente + ': PAGO VENCIDO de ' + String(c.periodo).toLowerCase() + ' (debía pagar el ' + f(c.fPago) + ').', 'pz:' + p.id + ':' + c.clave + ':venc', { unaVez: true });
    });
  } catch (e) { console.error('[avisos] pólizas:', e.message); }
}
setInterval(_avRevisaPolizas, 30 * 60 * 1000).unref(); setTimeout(_avRevisaPolizas, 20000).unref();
setInterval(_avRevisaReportesMensuales, 30 * 60 * 1000).unref(); setTimeout(_avRevisaReportesMensuales, 20000).unref();

/* ── API de la pantalla Avisos (solo administrador) ── */
function _avAdmin(token) { const u = exigir(token); if (!(u.accesos && u.accesos.personal)) throw new Error('Solo el administrador maneja los avisos.'); return u; }
function _avEnmascara(t) { t = String(t || ''); return t ? '••••' + t.slice(-4) : ''; }
api.avisosEstado = (token) => {
  _avAdmin(token);
  const cfg = _avCfg();
  const grupos = db.prepare('SELECT * FROM aviso_grupos ORDER BY id').all().map(g => ({
    id: g.id, nombre: g.nombre, activo: !!g.activo, canal: g.canal || '',
    tipos: db.prepare('SELECT tipo FROM aviso_grupo_tipos WHERE id_grupo=?').all(g.id).map(t => t.tipo) }));
  const envios = db.prepare('SELECT * FROM aviso_eventos ORDER BY id DESC LIMIT 40').all().map(e => ({
    id: e.id, fecha: e.fecha, tipo: e.tipo, texto: e.texto, grupo: e.grupo, estado: e.estado, ok: e.ok, fallos: e.fallos,
    canal: (db.prepare('SELECT nombre FROM aviso_destinos WHERE id_evento=? LIMIT 1').get(e.id) || {}).nombre || '',
    errores: e.fallos ? db.prepare("SELECT nombre, error FROM aviso_destinos WHERE id_evento=? AND estado='Falló'").all(e.id) : [] }));
  return { tipos: AV_TIPOS, grupos, envios, conexion: { listo: _avListo(cfg), token: _avEnmascara(cfg.token), apiBase: cfg.api_base || '' } };
};
api.avisosGuardarConexion = (token, d) => {
  _avAdmin(token); d = d || {};
  const put = (k, v) => db.prepare('INSERT OR REPLACE INTO aviso_config(clave,valor) VALUES(?,?)').run(k, String(v == null ? '' : v).trim());
  if (String(d.token || '').trim() && !/^•/.test(String(d.token))) {
    if (!/^xox[a-z]-/.test(String(d.token).trim())) throw new Error('Ese no parece un token de bot de Slack (empieza con xoxb-).');
    put('token', d.token);
  }
  if (!_avCfg().token) throw new Error('Pega el token del bot de Slack.');
  if (d.apiBase !== undefined) put('api_base', d.apiBase);
  return { ok: true };
};
api.avisosPrueba = (token, canal) => {
  _avAdmin(token);
  const cfg = _avCfg(); if (!_avListo(cfg)) throw new Error('Primero guarda el token de Slack.');
  canal = _avCanal(canal); if (!canal) throw new Error('Escribe el canal donde mandar la prueba (por ejemplo #avisos).');
  const idE = db.prepare("INSERT INTO aviso_eventos(fecha,tipo,ref,texto,id_grupo,grupo,estado) VALUES(?,?,?,?,0,'PRUEBA','Pendiente')")
    .run(_avHora(), 'prueba', 'prueba:' + Date.now(), 'Prueba de avisos del sistema Orange Domotics. Si lo lees, la conexión funciona.').lastInsertRowid;
  db.prepare("INSERT INTO aviso_destinos(id_evento,nombre,telefono,estado) VALUES(?,?,?,'Pendiente')").run(idE, '#' + canal, canal);
  setImmediate(_avProcesa);
  return { id: idE };
};
api.avisosResultado = (token, id) => {
  _avAdmin(token);
  const e = db.prepare('SELECT estado, ok, fallos FROM aviso_eventos WHERE id=?').get(id) || {};
  return { estado: e.estado || '', ok: e.ok || 0, fallos: e.fallos || 0, error: (db.prepare("SELECT error FROM aviso_destinos WHERE id_evento=? AND estado='Falló'").get(id) || {}).error || '' };
};
api.avisosGuardarGrupo = (token, d) => {
  _avAdmin(token); d = d || {};
  const nombre = String(d.nombre || '').trim().toUpperCase(); if (!nombre) throw new Error('Ponle nombre al grupo.');
  const canal = _avCanal(d.canal);
  if (d.id) { db.prepare('UPDATE aviso_grupos SET nombre=?, canal=? WHERE id=?').run(nombre, canal, d.id); return { id: d.id }; }
  return { id: db.prepare('INSERT INTO aviso_grupos(nombre,activo,canal) VALUES(?,1,?)').run(nombre, canal).lastInsertRowid };
};
api.avisosActivarGrupo = (token, id, activo) => { _avAdmin(token); db.prepare('UPDATE aviso_grupos SET activo=? WHERE id=?').run(activo ? 1 : 0, id); return { ok: true }; };
api.avisosEliminarGrupo = (token, id) => {
  _avAdmin(token);
  db.transaction(() => { db.prepare('DELETE FROM aviso_personas WHERE id_grupo=?').run(id); db.prepare('DELETE FROM aviso_grupo_tipos WHERE id_grupo=?').run(id); db.prepare('DELETE FROM aviso_grupos WHERE id=?').run(id); })();
  return { ok: true };
};
api.avisosMarcarTipo = (token, idGrupo, tipo, on) => {
  _avAdmin(token);
  if (!AV_TIPOS.some(t => t.k === tipo)) throw new Error('Tipo de aviso desconocido.');
  if (on) db.prepare('INSERT OR IGNORE INTO aviso_grupo_tipos(id_grupo,tipo) VALUES(?,?)').run(idGrupo, tipo);
  else db.prepare('DELETE FROM aviso_grupo_tipos WHERE id_grupo=? AND tipo=?').run(idGrupo, tipo);
  return { ok: true };
};
api.avisosReintentar = (token, idEvento) => {
  _avAdmin(token);
  db.prepare("UPDATE aviso_destinos SET estado='Pendiente', error='' WHERE id_evento=? AND estado IN ('Falló','Sin enviar')").run(idEvento);
  db.prepare("UPDATE aviso_eventos SET estado='Pendiente' WHERE id=?").run(idEvento);
  setImmediate(_avProcesa);
  return { ok: true };
};
/* /avisos-v2 */

/* ═══════════ polizas-e2a-v1: REPORTES CUBIERTOS POR PÓLIZA ═══════════
   Un reporte "cubierto por póliza" no se cobra: no sale en Cobranza como disponible ni se puede vincular a una cuenta.
   La oficina lo marca/desmarca en Pólizas › Reportes del cliente. Si la póliza tiene encendido "los reportes nuevos
   nacen cubiertos", todo reporte NUEVO del cliente que no sea de proyecto nace marcado. */
try { db.exec('ALTER TABLE reportes ADD COLUMN cubierto_poliza INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE reportes ADD COLUMN id_poliza TEXT'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE reportes ADD COLUMN cubierto_por TEXT'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE reportes ADD COLUMN cubierto_fecha TEXT'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE polizas ADD COLUMN reportes_cubiertos INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
/* Reportes del cliente de la póliza: por id o, si el cliente está duplicado, por el mismo nombre (criterio de cobranzaReportesDisponibles).
   Requiere "LEFT JOIN clientes cl ON cl.id=r.id_cliente" en la consulta. */
const _e2aClienteSql = '(r.id_cliente=? OR (cl.nombre IS NOT NULL AND LOWER(TRIM(cl.nombre))=LOWER(TRIM(?))))';
const _e2aClientePar = p => [p.id_cliente || '', p.cliente || ''];
const _e2aSi = v => v === true || v === 1 || v === '1' || v === 'true';
function _e2aPoliza(id) {
  const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(String(id == null ? '' : id));
  if (!p) throw new Error('No encuentro esa póliza.');
  return p;
}
/* Póliza activa con "nacen cubiertos" encendido que corresponde al cliente del reporte, o null. */
function _e2aPolizaQueCubre(idCliente) {
  const id = String(idCliente == null ? '' : idCliente);
  if (!id) return null;
  const cli = db.prepare('SELECT nombre FROM clientes WHERE id=?').get(id);
  const nom = cli && cli.nombre ? String(cli.nombre).trim() : '';
  return db.prepare("SELECT * FROM polizas WHERE estatus='Activa' AND COALESCE(reportes_cubiertos,0)=1 AND (id_cliente=? OR (?<>'' AND LOWER(TRIM(COALESCE(cliente,'')))=LOWER(TRIM(?)))) ORDER BY id LIMIT 1").get(id, nom, nom) || null;
}
/* Si el reporte está cubierto, no se puede vincular a una cuenta. */
function _e2aNoCubierto(folio) {
  const x = db.prepare('SELECT folio, id_poliza FROM reportes WHERE folio=? AND COALESCE(cubierto_poliza,0)=1').get(String(folio == null ? '' : folio));
  if (x) throw new Error(x.folio + ' está cubierto por la póliza ' + (x.id_poliza || '') + ' y no se cobra. Si se va a cobrar aparte, quítale la marca en Pólizas › Reportes del cliente.');
}
/* crearReporte (ya envuelta por avisos-v2): tras crear, si el cliente tiene póliza con "nacen cubiertos", se marca. */
const _e2aBaseRep = api.crearReporte;
api.crearReporte = (...a) => {
  const r = _e2aBaseRep(...a);
  try {
    const rep = r && r.folio ? db.prepare('SELECT folio, id_cliente, id_proyecto FROM reportes WHERE folio=?').get(r.folio) : null;
    if (rep && !String(rep.id_proyecto == null ? '' : rep.id_proyecto).trim()) {
      const p = _e2aPolizaQueCubre(rep.id_cliente);
      if (p) db.prepare("UPDATE reportes SET cubierto_poliza=1, id_poliza=?, cubierto_por='SISTEMA', cubierto_fecha=? WHERE folio=?").run(p.id, _hoyMx(), rep.folio);
    }
  } catch (e) { console.error('[polizas-e2a]', e.message); }
  return r;
};
/* Cobranza: los cubiertos no aparecen como disponibles. */
const _e2aBaseDisp = api.cobranzaReportesDisponibles;
api.cobranzaReportesDisponibles = (...a) => {
  const r = _e2aBaseDisp(...a);
  if (!Array.isArray(r)) return r;
  let cub;
  try { cub = new Set(db.prepare('SELECT folio FROM reportes WHERE COALESCE(cubierto_poliza,0)=1').all().map(x => x.folio)); }
  catch (e) { console.error('[polizas-e2a]', e.message); return r; }
  if (!cub.size) return r;
  return r.filter(x => !(x && cub.has(x.folio)));
};
/* Cobranza: candado al vincular (uno o varios). */
const _e2aBaseVinc = api.cobranzaVincularReporte;
api.cobranzaVincularReporte = (token, idCuenta, idOt, folio, monto) => {
  exigirCobranza(token);
  _e2aNoCubierto(folio);
  return _e2aBaseVinc(token, idCuenta, idOt, folio, monto);
};
const _e2aBaseVincs = api.cobranzaVincularReportes;
api.cobranzaVincularReportes = (token, idCuenta, items, idOt) => {
  exigirCobranza(token);
  if (Array.isArray(items)) items.forEach(x => _e2aNoCubierto((x || {}).folio));
  return _e2aBaseVincs(token, idCuenta, items, idOt);
};
/* Pólizas › Reportes del cliente. mes = 'YYYY-MM' | 'anteriores' | '' (el más reciente). */
api.polizaReportes = (token, idPoliza, mes) => {
  const u = _pzExigirVer(token);
  const p = _e2aPoliza(idPoliza);
  const par = _e2aClientePar(p);
  const meses = db.prepare('SELECT DISTINCT substr(r.fecha,1,7) m FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente WHERE COALESCE(r.eliminado,0)=0 AND ' + _e2aClienteSql + ' ORDER BY m DESC')
    .all(...par).map(x => String(x.m || '')).filter(m => /^\d{4}-\d{2}$/.test(m));
  const recientes = meses.slice(0, 3), hayAnteriores = meses.length > 3;
  let m = String(mes == null ? '' : mes);
  if (!(m === 'anteriores' ? hayAnteriores : meses.indexOf(m) >= 0)) m = meses[0] || '';
  let filas = [];
  if (m) {
    const ant = m === 'anteriores';
    filas = db.prepare("SELECT r.folio, r.fecha, r.tipo_trabajo tipo, r.descripcion, r.id_proyecto, COALESCE(r.cubierto_poliza,0) cub, COALESCE(pe.nombre,'') tecnico, " +
        "(SELECT cr.id_cobranza FROM cobranza_reportes cr WHERE cr.folio=r.folio LIMIT 1) cuenta " +
        'FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente LEFT JOIN personal pe ON pe.id=r.id_tecnico ' +
        'WHERE COALESCE(r.eliminado,0)=0 AND ' + _e2aClienteSql + (ant ? ' AND substr(r.fecha,1,7) < ?' : ' AND substr(r.fecha,1,7) = ?') +
        ' ORDER BY r.fecha, r.folio')
      .all(...par, ant ? recientes[recientes.length - 1] : m);
  }
  const reportes = filas.map(x => {
    const idProyecto = String(x.id_proyecto == null ? '' : x.id_proyecto).trim(), cuenta = x.cuenta ? String(x.cuenta) : '';
    const cubierto = Number(x.cub) === 1;
    return { folio: x.folio, fecha: x.fecha || '', tecnico: x.tecnico || '', tipo: x.tipo || '', descripcion: String(x.descripcion || '').slice(0, 140),
             idProyecto, cuenta, cubierto, puede: !idProyecto && (cubierto || !cuenta),
             motivo: idProyecto ? 'Proyecto ' + idProyecto : (cuenta ? 'En cuenta ' + cuenta : '') };
  });
  const resumen = { cubiertos: 0, aparte: 0, proyecto: 0 };
  reportes.forEach(x => { if (x.cubierto) resumen.cubiertos++; else if (x.idProyecto) resumen.proyecto++; else resumen.aparte++; });
  return { idPoliza: p.id, cliente: p.cliente || '', mes: m, recientes, hayAnteriores, nacenCubiertos: Number(p.reportes_cubiertos) === 1,
           esAdmin: !!(u.accesos && u.accesos.personal), reportes, resumen };
};
api.polizaMarcarReporte = (token, idPoliza, folio, on) => {
  const u = _pzExigirVer(token);
  const p = _e2aPoliza(idPoliza);
  const x = db.prepare('SELECT r.folio, r.id_proyecto, (SELECT cr.id_cobranza FROM cobranza_reportes cr WHERE cr.folio=r.folio LIMIT 1) cuenta ' +
      'FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente WHERE r.folio=? AND COALESCE(r.eliminado,0)=0 AND ' + _e2aClienteSql)
    .get(String(folio == null ? '' : folio), ..._e2aClientePar(p));
  if (!x) throw new Error('Ese reporte no es de este cliente.');
  if (_e2aSi(on)) {
    const idP = String(x.id_proyecto == null ? '' : x.id_proyecto).trim();
    if (idP) throw new Error(x.folio + ' es del proyecto ' + idP + ': se cobra en su proyecto, no entra a la póliza.');
    if (x.cuenta) throw new Error(x.folio + ' ya está en la cuenta ' + x.cuenta + '. Quítalo de esa cuenta antes de marcarlo como cubierto por póliza.');
    db.prepare('UPDATE reportes SET cubierto_poliza=1, id_poliza=?, cubierto_por=?, cubierto_fecha=? WHERE folio=?').run(p.id, u.nombre || '', _hoyMx(), x.folio);
  } else {
    db.prepare("UPDATE reportes SET cubierto_poliza=0, id_poliza='', cubierto_por=?, cubierto_fecha=? WHERE folio=?").run(u.nombre || '', _hoyMx(), x.folio);
  }
  return { ok: true };
};
api.polizaMarcarMes = (token, idPoliza, mes) => {
  const u = _pzExigirVer(token);
  const p = _e2aPoliza(idPoliza);
  const m = String(mes == null ? '' : mes);
  if (!/^\d{4}-\d{2}$/.test(m)) throw new Error('Elige un mes.');
  const hoy = _hoyMx();
  let n = 0;
  db.transaction(() => {
    const folios = db.prepare("SELECT r.folio FROM reportes r LEFT JOIN clientes cl ON cl.id=r.id_cliente WHERE COALESCE(r.eliminado,0)=0 AND COALESCE(r.cubierto_poliza,0)=0 " +
        "AND TRIM(COALESCE(r.id_proyecto,''))='' AND NOT EXISTS (SELECT 1 FROM cobranza_reportes cr WHERE cr.folio=r.folio) AND substr(r.fecha,1,7)=? AND " + _e2aClienteSql)
      .all(m, ..._e2aClientePar(p)).map(x => x.folio);
    const up = db.prepare('UPDATE reportes SET cubierto_poliza=1, id_poliza=?, cubierto_por=?, cubierto_fecha=? WHERE folio=?');
    folios.forEach(f => { up.run(p.id, u.nombre || '', hoy, f); n++; });
  })();
  return { ok: true, n };
};
api.polizaReportesNacen = (token, idPoliza, on) => {
  _pzExigirAdmin(token);
  const p = _e2aPoliza(idPoliza);
  db.prepare('UPDATE polizas SET reportes_cubiertos=? WHERE id=?').run(_e2aSi(on) ? 1 : 0, p.id);
  return { ok: true };
};
/* /polizas-e2a-v1 */

/* ═══════════ polizas-e2b-v1: REPORTE MENSUAL DE PÓLIZAS ═══════════
   Reporte mensual de actividades (Condocasa y Acre) que elabora la oficina a partir de los
   reportes de técnico "cubiertos por póliza" (polizas-e2a-v1) + actividades de Administración
   de TI capturadas a mano. Al terminar, genera un Excel/PDF con el formato real de Sara
   (plantilla-reporte-mensual.xlsx + generar-reporte-mensual.py, mismo mecanismo que ya usa
   el estado de cuenta: Python/openpyxl llena la plantilla y luego 'soffice' la convierte a PDF). */
try { db.exec('ALTER TABLE polizas ADD COLUMN area TEXT'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE polizas ADD COLUMN reporte_mensual INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE clientes ADD COLUMN logo_url TEXT'); } catch (e) { /* ya existe */ }
db.exec("CREATE TABLE IF NOT EXISTS reportes_mensuales(id TEXT PRIMARY KEY, id_poliza TEXT NOT NULL, mes TEXT NOT NULL, resumen TEXT, elaborado_por TEXT, fecha_generado TEXT, enviado INTEGER DEFAULT 0, enviado_por TEXT, enviado_fecha TEXT, url_pdf TEXT, url_xlsx TEXT, fecha_alta TEXT NOT NULL, UNIQUE(id_poliza, mes))");
db.exec("CREATE TABLE IF NOT EXISTS reportes_mensuales_items(id INTEGER PRIMARY KEY AUTOINCREMENT, id_reporte_mensual TEXT NOT NULL, folio TEXT NOT NULL, incluir INTEGER DEFAULT 1, seccion TEXT, texto TEXT, estatus TEXT NOT NULL DEFAULT 'COMPLETADO', UNIQUE(id_reporte_mensual, folio))");
db.exec("CREATE TABLE IF NOT EXISTS reportes_mensuales_ti(id INTEGER PRIMARY KEY AUTOINCREMENT, id_reporte_mensual TEXT NOT NULL, fecha TEXT, seccion TEXT, descripcion TEXT NOT NULL, estatus TEXT NOT NULL DEFAULT 'COMPLETADO')");
/* Condocasa y Acre nacen con reporte mensual (decisión de Rodolfo, 13/11/2026); Aurum no, de momento. */
db.prepare("UPDATE polizas SET area='SISTEMAS / TI', reporte_mensual=1 WHERE reporte_mensual=0 AND UPPER(cliente) IN ('CONDOCASA','ACRE')").run();

const DIR_RM = storage.rutaLocal('reportes-mensuales');   /* fase2-storage-v1 */
storage.asegurarCarpetaSync('reportes-mensuales');
const DIR_LOGOS_CLIENTE = storage.rutaLocal('logos-clientes');
storage.asegurarCarpetaSync('logos-clientes');
app.use('/logos-clientes', express.static(DIR_LOGOS_CLIENTE, { fallthrough: true, maxAge: '7d' }));

/* primer día HÁBIL de un mes 'YYYY-MM' (hacia adelante desde el día 1); análoga a _pzHabilAnt/_pzRestaHabiles, que van hacia atrás */
function _rmPrimerHabilDeMes(mesIso) {
  let dt = new Date(mesIso + '-01T12:00:00Z');
  while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) dt = new Date(dt.getTime() + 86400000);
  return dt;
}
function _rmMesSiguiente(mesIso) { const y = Number(mesIso.slice(0, 4)), m = Number(mesIso.slice(5, 7)); const d = new Date(Date.UTC(y, m, 1)); return d.toISOString().slice(0, 7); }
function _rmMesTexto(mesIso) { return _PZ_MESES[Number(mesIso.slice(5, 7)) - 1] + ' ' + mesIso.slice(0, 4); }
/* El último mes calendario YA TERMINADO (hoy es cualquier día de diciembre → noviembre). */
function _rmMesAnteriorCompleto() {
  const hoy = _hoyMx(), y = Number(hoy.slice(0, 4)), mm = Number(hoy.slice(5, 7)) - 1;
  return new Date(Date.UTC(y, mm - 1, 1)).toISOString().slice(0, 7);
}
/* Estatus derivado del mes (nunca se guarda en BD): En curso / Toca enviar / Atrasado / PDF listo / Enviado. */
function _rmEstatusMes(mesIso, fila) {
  const hoy = _hoyMx(), mesActual = hoy.slice(0, 7);
  if (mesIso >= mesActual) return 'En curso';
  if (fila && fila.fecha_generado) return fila.enviado ? 'Enviado' : 'PDF listo';
  const limite = _rmMesSiguiente(mesIso) + '-07';
  return hoy <= limite ? 'Toca enviar' : 'Atrasado';
}
function _rmPoliza(idPoliza) {
  const p = db.prepare('SELECT * FROM polizas WHERE id=?').get(String(idPoliza == null ? '' : idPoliza));
  if (!p) throw new Error('No encuentro esa póliza.');
  if (!Number(p.reporte_mensual)) throw new Error('Esta póliza no lleva reporte mensual.');
  return p;
}
function _rmSiguienteFolio() {
  const mx = db.prepare("SELECT MAX(CAST(SUBSTR(id,5) AS INTEGER)) m FROM reportes_mensuales").get().m || 0;
  return 'RPM-' + String(mx + 1).padStart(4, '0');
}
/* Ordena las filas del reporte final: primero sin sección (TI por id, luego técnico por fecha),
   después cada sección distinta (en el orden en que aparece) con el mismo orden TI-luego-técnico. */
function _rmArmaFilas(items, tis) {
  const secciones = [], vistos = new Set();
  const marcaSeccion = s => { s = String(s || '').trim(); if (s && !vistos.has(s)) { vistos.add(s); secciones.push(s); } };
  tis.forEach(x => marcaSeccion(x.seccion));
  items.forEach(x => marcaSeccion(x.seccion));
  const filas = [];
  const grupo = s => {
    tis.filter(x => String(x.seccion || '').trim() === s).forEach(x => filas.push({ tipo: 'dato', fecha: fmtDiaMes(x.fecha), folio: null, texto: x.descripcion, estatus: x.estatus }));
    items.filter(x => String(x.seccion || '').trim() === s).sort((a, b) => (a.fecha || '') < (b.fecha || '') ? -1 : 1)
      .forEach(x => filas.push({ tipo: 'dato', fecha: fmtDiaMes(x.fecha), folio: x.folio, texto: x.texto, estatus: x.estatus }));
  };
  grupo('');
  secciones.forEach(s => { if (s) { filas.push({ tipo: 'seccion', texto: s }); grupo(s); } });
  return filas;
}
function fmtDiaMes(iso) { iso = String(iso || ''); return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : ''; }
/* Reportes de técnico candidatos de una póliza+mes (cubiertos por póliza, aún vigentes). */
function _rmCandidatos(idPoliza, mes) {
  return db.prepare("SELECT folio, fecha, descripcion FROM reportes WHERE id_poliza=? AND COALESCE(cubierto_poliza,0)=1 AND COALESCE(eliminado,0)=0 AND substr(fecha,1,7)=? ORDER BY fecha, folio").all(idPoliza, mes);
}
api.polizaReporteMensualDetalle = (token, idPoliza, mes) => {
  _pzExigirVer(token);
  const p = _rmPoliza(idPoliza);
  let m = String(mes || '');
  if (!/^\d{4}-\d{2}$/.test(m)) m = _rmMesAnteriorCompleto();
  const fila = db.prepare('SELECT * FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(p.id, m);
  const cand = _rmCandidatos(p.id, m);
  const overrides = fila ? db.prepare('SELECT * FROM reportes_mensuales_items WHERE id_reporte_mensual=?').all(fila.id) : [];
  const porFolio = {}; overrides.forEach(x => { porFolio[x.folio] = x; });
  const items = cand.map(r => {
    const o = porFolio[r.folio];
    return { folio: r.folio, fecha: r.fecha, incluir: o ? !!o.incluir : true, seccion: o ? (o.seccion || '') : '', texto: o && o.texto != null ? o.texto : r.descripcion, estatus: o ? o.estatus : 'COMPLETADO' };
  });
  const ti = fila ? db.prepare('SELECT * FROM reportes_mensuales_ti WHERE id_reporte_mensual=? ORDER BY id').all(fila.id) : [];
  const cli = db.prepare('SELECT logo_url FROM clientes WHERE id=?').get(p.id_cliente);
  return {
    idPoliza: p.id, cliente: p.cliente, area: p.area || '', mes: m, mesTexto: _rmMesTexto(m),
    estatus: _rmEstatusMes(m, fila), items, ti, resumen: fila ? (fila.resumen || '') : '',
    elaboradoPor: fila ? fila.elaborado_por : '', fechaGenerado: fila ? fila.fecha_generado : '',
    enviado: !!(fila && fila.enviado), enviadoPor: fila ? fila.enviado_por : '', enviadoFecha: fila ? fila.enviado_fecha : '',
    urlPdf: fila ? fila.url_pdf : '', urlXlsx: fila ? fila.url_xlsx : '', logoUrl: (cli && cli.logo_url) || ''
  };
};
function _rmGuardaBorrador(u, p, mes, payload) {
  payload = payload || {};
  let fila = db.prepare('SELECT * FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(p.id, mes);
  if (!fila) {
    const id = _rmSiguienteFolio();
    db.prepare('INSERT INTO reportes_mensuales(id,id_poliza,mes,fecha_alta) VALUES(?,?,?,?)').run(id, p.id, mes, _hoyMx());
    fila = db.prepare('SELECT * FROM reportes_mensuales WHERE id=?').get(id);
  }
  db.prepare('UPDATE reportes_mensuales SET resumen=? WHERE id=?').run(String(payload.resumen || '').trim().toUpperCase() || null, fila.id);
  const validos = new Set(_rmCandidatos(p.id, mes).map(x => x.folio));
  db.transaction(() => {
    db.prepare('DELETE FROM reportes_mensuales_items WHERE id_reporte_mensual=?').run(fila.id);
    db.prepare('DELETE FROM reportes_mensuales_ti WHERE id_reporte_mensual=?').run(fila.id);
    (Array.isArray(payload.items) ? payload.items : []).forEach(x => {
      if (!x || !validos.has(x.folio)) return;
      db.prepare('INSERT INTO reportes_mensuales_items(id_reporte_mensual,folio,incluir,seccion,texto,estatus) VALUES(?,?,?,?,?,?)')
        .run(fila.id, x.folio, x.incluir === false ? 0 : 1, String(x.seccion || '').trim().toUpperCase(), x.texto == null ? null : String(x.texto).toUpperCase(), String(x.estatus || 'COMPLETADO').toUpperCase());
    });
    (Array.isArray(payload.ti) ? payload.ti : []).forEach(x => {
      if (!x || !String(x.descripcion || '').trim()) return;
      db.prepare('INSERT INTO reportes_mensuales_ti(id_reporte_mensual,fecha,seccion,descripcion,estatus) VALUES(?,?,?,?,?)')
        .run(fila.id, String(x.fecha || '').trim(), String(x.seccion || '').trim().toUpperCase(), String(x.descripcion).trim().toUpperCase(), String(x.estatus || 'COMPLETADO').toUpperCase());
    });
  })();
  return db.prepare('SELECT * FROM reportes_mensuales WHERE id=?').get(fila.id);
}
api.polizaReporteMensualGuardar = (token, idPoliza, mes, payload) => {
  const u = _pzExigirVer(token);
  const p = _rmPoliza(idPoliza);
  if (!/^\d{4}-\d{2}$/.test(String(mes))) throw new Error('Mes no válido.');
  _rmGuardaBorrador(u, p, mes, payload);
  return { ok: true };
};
api.polizaReporteMensualGenerar = (token, idPoliza, mes, payload) => _enColaDocs(async () => {   /* fase2-async-v1 */
  const u = _pzExigirVer(token);
  const p = _rmPoliza(idPoliza);
  if (!/^\d{4}-\d{2}$/.test(String(mes))) throw new Error('Mes no válido.');
  const fila = _rmGuardaBorrador(u, p, mes, payload);
  const cli = db.prepare('SELECT id, nombre, logo_url FROM clientes WHERE id=?').get(p.id_cliente);
  if (!cli || !cli.logo_url) return { faltaLogo: true, idCliente: p.id_cliente };
  const cand = _rmCandidatos(p.id, mes);
  const overrides = db.prepare('SELECT * FROM reportes_mensuales_items WHERE id_reporte_mensual=? AND incluir=1').all(fila.id);
  const porFolio = {}; cand.forEach(r => { porFolio[r.folio] = r; });
  const items = overrides.filter(o => porFolio[o.folio]).map(o => ({ folio: o.folio, fecha: porFolio[o.folio].fecha, seccion: o.seccion, texto: o.texto != null ? o.texto : porFolio[o.folio].descripcion, estatus: o.estatus }));
  const ti = db.prepare('SELECT * FROM reportes_mensuales_ti WHERE id_reporte_mensual=?').all(fila.id);
  const filas = _rmArmaFilas(items, ti);
  const plantilla = path.join(__dirname, 'plantilla-reporte-mensual.xlsx');
  if (!fs.existsSync(plantilla)) throw new Error('Falta plantilla-reporte-mensual.xlsx en /root/orange-local/');
  const datos = { plantilla, mes: _rmMesTexto(mes), area: p.area || '', logoCliente: _ruta('logos-clientes', path.basename(cli.logo_url)), resumen: fila.resumen || '', elaboradoPor: u.nombre || '', filas };
  const base = fila.id, kTmp = storage.clave('reportes-mensuales', '.' + base + '.json'), tmp = storage.rutaLocal(kTmp), xlsx = _ruta('reportes-mensuales', base + '.xlsx'), kPdf = storage.clave('reportes-mensuales', base + '.pdf');   /* fase2-storage-v1 */
  await storage.guardarArchivo(kTmp, JSON.stringify(datos), { encoding: 'utf8' });
  try {
    await execFileP('python3', [path.join(__dirname, 'generar-reporte-mensual.py'), tmp, xlsx], { encoding: 'utf8', timeout: 60000 });
  } catch (e) {
    throw new Error('No se pudo generar el Excel: ' + String(e.stderr || e.message).slice(0, 400));
  } finally { await storage.eliminarArchivo(kTmp); }
  const lo = fmt => ['-env:UserInstallation=file://' + path.join(DIR_RM, '.lo'), '--headless', '--convert-to', fmt, '--outdir', DIR_RM, xlsx];
  try {
    await storage.eliminarArchivo(kPdf);
    try {
      await execFileP('soffice', lo('pdf:calc_pdf_Export:{"UseLosslessCompression":{"type":"boolean","value":"true"},"ReduceImageResolution":{"type":"boolean","value":"false"}}'), { encoding: 'utf8', timeout: 120000 });
      if (!(await storage.existeArchivo(kPdf))) throw new Error('sin PDF');
    } catch (e1) {
      await execFileP('soffice', lo('pdf'), { encoding: 'utf8', timeout: 120000 });
    }
  } catch (e) {
    throw new Error('No se pudo generar el PDF (¿está instalado LibreOffice?): ' + String(e.stderr || e.message).slice(0, 300));
  }
  const urlPdf = '/descargar/reporte-mensual/' + base + '.pdf', urlXlsx = '/descargar/reporte-mensual/' + base + '.xlsx';
  db.prepare('UPDATE reportes_mensuales SET elaborado_por=?, fecha_generado=?, url_pdf=?, url_xlsx=? WHERE id=?').run(u.nombre || '', _hoyMx(), urlPdf, urlXlsx, fila.id);
  return { ok: true, urlPdf, urlXlsx };
});
api.polizaReporteMensualMarcarEnviado = (token, idPoliza, mes) => {
  const u = _pzExigirVer(token);
  const p = _rmPoliza(idPoliza);
  const fila = db.prepare('SELECT * FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(p.id, String(mes));
  if (!fila || !fila.fecha_generado) throw new Error('Primero genera el PDF de este mes.');
  db.prepare('UPDATE reportes_mensuales SET enviado=1, enviado_por=?, enviado_fecha=? WHERE id=?').run(u.nombre || '', _hoyMx(), fila.id);
  return { ok: true };
};
api.clienteLogoGuardar = (token, idCliente, dataUrl) => {
  _pzExigirVer(token);
  const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('El logotipo debe ser una imagen PNG o JPG.');
  const cli = db.prepare('SELECT id FROM clientes WHERE id=?').get(idCliente);
  if (!cli) throw new Error('No encuentro ese cliente.');
  const ext = m[1] === 'png' ? 'png' : 'jpg';
  const archivo = String(idCliente).replace(/[^A-Za-z0-9-]/g, '') + '.' + ext;
  storage.guardarArchivoSync(storage.clave('logos-clientes', archivo), Buffer.from(m[2], 'base64'));   /* fase2-storage-v1 */
  const logoUrl = '/logos-clientes/' + archivo;
  db.prepare('UPDATE clientes SET logo_url=? WHERE id=?').run(logoUrl, cli.id);
  return { ok: true, logoUrl };
};
app.get('/descargar/reporte-mensual/:archivo', (req, res) => {
  const kf = _kDescarga('reportes-mensuales', req.params.archivo);   /* fase2-storage-v1 */
  if (!kf || !/\.(xlsx|pdf)$/.test(kf) || !storage.existeArchivoSync(kf)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
  const f = storage.rutaLocal(kf);
  res.download(f, 'REPORTE MENSUAL - ' + path.basename(f));
});
/* Detalle de póliza: área, si lleva reporte mensual y los últimos meses con su estatus derivado. */
const _rmBaseDetalle = api.polizaDetalle;
api.polizaDetalle = (token, id) => {
  const r = _rmBaseDetalle(token, id);
  try {
    const row = db.prepare('SELECT area, reporte_mensual FROM polizas WHERE id=?').get(id);
    r.area = (row && row.area) || '';
    r.reporteMensual = !!(row && Number(row.reporte_mensual));
    if (r.reporteMensual) {
      const mesAnterior = _rmMesAnteriorCompleto(), mesActual = _hoyMx().slice(0, 7);
      r.reporteMensualRecientes = [mesAnterior, mesActual].map(mes => {
        const fila = db.prepare('SELECT * FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(id, mes);
        const nTec = _rmCandidatos(id, mes).length, nTi = fila ? db.prepare('SELECT COUNT(*) n FROM reportes_mensuales_ti WHERE id_reporte_mensual=?').get(fila.id).n : 0;
        const estatus = _rmEstatusMes(mes, fila);
        const detalle = estatus === 'En curso'
          ? nTec + ' reporte(s) de técnico · ' + nTi + ' actividad(es) de TI hasta hoy'
          : (estatus === 'Toca enviar' ? 'Enviar a más tardar el ' + (_rmMesSiguiente(mes) + '-07').slice(8, 10) + '/' + (_rmMesSiguiente(mes) + '-07').slice(5, 7) + ' · ' : '')
            + nTec + ' reporte(s) de técnico · ' + nTi + ' actividad(es) de TI';
        return { mes, estatus, detalle };
      }).reverse();
    }
  } catch (e) { console.error('[polizas-e2b]', e.message); }
  return r;
};
/* Tablero de Pólizas: aviso de reporte mensual pendiente, por póliza. */
const _rmBaseListar = api.polizaListar;
api.polizaListar = (token) => {
  const r = _rmBaseListar(token);
  try {
    const mesAnterior = _rmMesAnteriorCompleto();
    (r.polizas || []).forEach(p => {
      const row = db.prepare('SELECT reporte_mensual FROM polizas WHERE id=?').get(p.id);
      if (!row || !Number(row.reporte_mensual)) return;
      const fila = db.prepare('SELECT fecha_generado FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(p.id, mesAnterior);
      if (fila && fila.fecha_generado) return;
      const est = _rmEstatusMes(mesAnterior, fila);
      if (est === 'Toca enviar' || est === 'Atrasado') p.reporteMensualPendiente = { mes: mesAnterior, mesTexto: _rmMesTexto(mesAnterior), estatus: est, limite: _rmMesSiguiente(mesAnterior) + '-07' };
    });
  } catch (e) { console.error('[polizas-e2b]', e.message); }
  return r;
};
/* Aviso por Slack: una vez cuando toca enviar, una vez si se atrasa (igual que el de "toca facturar"). */
function _avRevisaReportesMensuales() {
  try {
    const hoy = _hoyMx(), mes = _rmMesAnteriorCompleto();
    const mesEnvio = _rmMesSiguiente(mes), primerHabil = _rmPrimerHabilDeMes(mesEnvio).toISOString().slice(0, 10), limite = mesEnvio + '-07';
    db.prepare("SELECT * FROM polizas WHERE estatus='Activa' AND COALESCE(reporte_mensual,0)=1").all().forEach(p => {
      const fila = db.prepare('SELECT fecha_generado FROM reportes_mensuales WHERE id_poliza=? AND mes=?').get(p.id, mes);
      if (fila && fila.fecha_generado) return;
      if (hoy >= primerHabil) avisar('reporte_mensual', 'Toca enviar el reporte mensual de ' + p.cliente + ' (' + _rmMesTexto(mes) + ').', 'rm:' + p.id + ':' + mes + ':toca', { unaVez: true });
      if (hoy > limite) avisar('reporte_mensual', 'Reporte mensual atrasado de ' + p.cliente + ' (' + _rmMesTexto(mes) + ', debía enviarse el ' + limite.slice(8, 10) + '/' + limite.slice(5, 7) + ').', 'rm:' + p.id + ':' + mes + ':atr', { unaVez: true });
    });
  } catch (e) { console.error('[avisos] reportes mensuales:', e.message); }
}
/* /polizas-e2b-v1 */


/* ═══════════ cot-editar-autorizada-v1: COTIZACIÓN AUTORIZADA = SOLO LECTURA ═══════════
   El administrador (accesos.personal, mismo criterio que eliminarCotizacion) la edita directo: se avisa por Slack con el
   total anterior y el nuevo y queda en la bitácora. Los demás piden autorización con motivo; si se autoriza, pueden guardar
   UNA vez (la solicitud pasa a "Usada") y se vuelve a bloquear. Estatus de solicitud: Pendiente | Autorizada | Rechazada | Usada. */
db.exec("CREATE TABLE IF NOT EXISTS cotizacion_ediciones(id TEXT PRIMARY KEY, id_cotizacion TEXT, solicita TEXT, fecha TEXT, motivo TEXT, estatus TEXT, resuelta_por TEXT, resuelta_fecha TEXT, usada_fecha TEXT, total_antes REAL, total_despues REAL)");
/* el índice va DESPUÉS de crear la tabla */
try { db.exec("CREATE INDEX IF NOT EXISTS idx_cot_ediciones_cot ON cotizacion_ediciones(id_cotizacion, estatus)"); } catch (e) { console.error('[cot-editar-autorizada] índice:', e.message); }
/* el motivo se guarda en MAYÚSCULAS (argumento 2: token, id, motivo) */
try { MAYUS_AL_GUARDAR.solicitarEditarCot = { 2: _S }; } catch (e) { console.error('[cot-editar-autorizada] mayúsculas:', e.message); }
function _idEdc() { return 'EDC-' + String(db.prepare("SELECT COALESCE(MAX(CAST(SUBSTR(id,5) AS INTEGER)),0) m FROM cotizacion_ediciones").get().m + 1).padStart(4, '0'); }
function _edcEsAdmin(u) { return !!(u && u.accesos && u.accesos.personal); }
/* Total con IVA en texto: pesos con el formato de avisos; dólares como lo hace el aviso de pagos. */
function _edcMonto(c) {
  const n = Number(c && c.total) || 0;
  if (c && c.moneda === 'USD') return 'US$' + n.toFixed(2);
  return (typeof _avPesos === 'function') ? _avPesos(n) : '$' + n.toFixed(2);
}
function _edcAvisa(texto, ref) {
  try { if (typeof avisar === 'function') avisar('solicitud', texto, ref); }
  catch (e) { console.error('[cot-editar-autorizada] aviso:', e.message); }
}
function _edcCot(id) { return db.prepare('SELECT id, estatus, total, moneda FROM cotizaciones WHERE id=?').get(String(id == null ? '' : id)); }

/* Pedir autorización para editar una cotización autorizada. */
api.solicitarEditarCot = (token, id, motivo) => {
  const u = exigir(token);
  id = String(id == null ? '' : id); motivo = String(motivo == null ? '' : motivo).trim();
  const c = _edcCot(id);
  if (!c) throw new Error('No encontré la cotización ' + id + '.');
  if (c.estatus !== 'Autorizada') throw new Error('La cotización ' + id + ' no está AUTORIZADA (está ' + (c.estatus || 'sin estatus') + '): solo las autorizadas piden permiso para editarse.');
  if (_edcEsAdmin(u)) return { id, admin: true };
  if (!u.accesos.cotizacion) throw new Error('No tienes acceso a Cotizaciones.');
  if (!motivo) throw new Error('Escribe el motivo del cambio para pedir la autorización.');
  const pend = db.prepare("SELECT id FROM cotizacion_ediciones WHERE id_cotizacion=? AND solicita=? AND estatus='Pendiente' ORDER BY rowid DESC LIMIT 1").get(id, u.id);
  if (pend) return { id, solicitada: true, yaExistia: true, idSolicitud: pend.id };
  const aut = db.prepare("SELECT id FROM cotizacion_ediciones WHERE id_cotizacion=? AND solicita=? AND estatus='Autorizada' ORDER BY rowid DESC LIMIT 1").get(id, u.id);
  if (aut) return { id, yaAutorizada: true, idSolicitud: aut.id };
  const idS = _idEdc();
  db.prepare("INSERT INTO cotizacion_ediciones(id,id_cotizacion,solicita,fecha,motivo,estatus) VALUES(?,?,?,?,?,'Pendiente')").run(idS, id, u.id, hoy(), motivo);
  _edcAvisa((u.nombre || '') + ' pide editar la cotización ' + id + ' (AUTORIZADA, ' + _edcMonto(c) + ' con IVA). Motivo: ' + motivo + '. Falta autorizarlo.', 'sol:edc:' + idS);
  return { id, solicitada: true, idSolicitud: idS };
};
/* Solicitudes de edición pendientes, solo para el administrador (misma forma que solicitudesEliminarCot + tipo). */
api.solicitudesEditarCot = (token) => {
  const u = exigir(token);
  if (!_edcEsAdmin(u)) throw new Error('Solo un administrador puede ver las solicitudes.');
  const per = nombreMap('personal');
  return db.prepare("SELECT e.id, e.id_cotizacion, e.solicita, e.fecha, e.motivo, c.cliente, c.total, c.estatus est, c.id_proyecto " +
                    "FROM cotizacion_ediciones e LEFT JOIN cotizaciones c ON c.id=e.id_cotizacion " +
                    "WHERE e.estatus='Pendiente' ORDER BY e.rowid DESC").all()
    .map(s => ({ id: s.id, cotizacion: s.id_cotizacion, cliente: s.cliente || '', total: s.total || 0, estatusCot: s.est || '', idProyecto: s.id_proyecto || '',
                 solicita: per[s.solicita] || s.solicita, fecha: s.fecha, motivo: s.motivo || '', tipo: 'editar' }));
};
api.resolverEditarCot = (token, idSolicitud, aprobar) => {
  const u = exigir(token);
  if (!_edcEsAdmin(u)) throw new Error('Solo un administrador puede resolver solicitudes.');
  const s = db.prepare('SELECT * FROM cotizacion_ediciones WHERE id=?').get(String(idSolicitud == null ? '' : idSolicitud));
  if (!s) throw new Error('No encontré la solicitud ' + idSolicitud + '.');
  if (s.estatus !== 'Pendiente') throw new Error('Esa solicitud ya fue ' + String(s.estatus || '').toLowerCase() + '.');
  db.prepare('UPDATE cotizacion_ediciones SET estatus=?, resuelta_por=?, resuelta_fecha=? WHERE id=?').run(aprobar ? 'Autorizada' : 'Rechazada', u.id, hoy(), s.id);
  return aprobar ? { ok: true, autorizada: true, id: s.id_cotizacion } : { ok: true, rechazada: true, id: s.id_cotizacion };
};
/* Lo que la pantalla necesita para pintar la tarjeta de Estatus. ultima = la solicitud más reciente de ESTE usuario
   para esa cotización, salvo que ya esté Usada (entonces no hay solicitud vigente). */
api.estadoEdicionCot = (token, id) => {
  const u = exigir(token);
  id = String(id == null ? '' : id);
  const c = _edcCot(id);
  if (!c) throw new Error('No encontré la cotización ' + id + '.');
  const esAdmin = _edcEsAdmin(u), estatus = c.estatus || '';
  const s = db.prepare('SELECT * FROM cotizacion_ediciones WHERE id_cotizacion=? AND solicita=? ORDER BY rowid DESC LIMIT 1').get(id, u.id);
  let ultima = null;
  if (s && s.estatus !== 'Usada') {
    const per = nombreMap('personal');
    ultima = { id: s.id, estatus: s.estatus || '', fecha: s.fecha || '', motivo: s.motivo || '',
               resueltaPor: s.resuelta_por ? (per[s.resuelta_por] || s.resuelta_por) : '', resueltaFecha: s.resuelta_fecha || '' };
  }
  const bloqueada = estatus === 'Autorizada' && !esAdmin && !(ultima && ultima.estatus === 'Autorizada');
  return { esAdmin, estatus, bloqueada, ultima };
};
/* guardarCotizacion (ya envuelta por avisos-v2): candado para las autorizadas. Misma firma y misma respuesta. */
const _edcBaseGuarda = api.guardarCotizacion;
api.guardarCotizacion = (token, d, ...resto) => {
  const id = d && d.id ? String(d.id) : '';
  const c = id ? _edcCot(id) : null;
  /* Una CANCELADA tampoco la modifica un no-admin: si no, "Guardar y enviar" la regresaba a Enviada
     y de ahí se podía editar y volver a autorizar sin nadie (hallazgo del revisor, 18/11/2026). */
  if (c && c.estatus === 'Cancelada') {
    const uc = exigir(token);
    if (!_edcEsAdmin(uc)) throw new Error('La cotización ' + id + ' está CANCELADA: solo un administrador puede restaurarla o modificarla.');
  }
  if (!c || c.estatus !== 'Autorizada') return _edcBaseGuarda(token, d, ...resto);
  const u = exigir(token);
  const antes = { total: c.total, moneda: c.moneda };
  if (_edcEsAdmin(u)) {
    const r = _edcBaseGuarda(token, d, ...resto);
    let despues = antes;
    try { despues = _edcCot(id) || antes; } catch (e) { console.error('[cot-editar-autorizada]', e.message); }
    try {
      db.prepare("INSERT INTO cotizacion_ediciones(id,id_cotizacion,solicita,fecha,motivo,estatus,resuelta_por,resuelta_fecha,usada_fecha,total_antes,total_despues) VALUES(?,?,?,?,?,'Usada',?,?,?,?,?)")
        .run(_idEdc(), id, u.id, hoy(), 'EDICIÓN DIRECTA DE ADMINISTRADOR', u.id, hoy(), hoy(), Number(antes.total) || 0, Number(despues.total) || 0);
    } catch (e) { console.error('[cot-editar-autorizada] bitácora:', e.message); }
    _edcAvisa((u.nombre || '') + ' editó la cotización AUTORIZADA ' + id + ': total antes ' + _edcMonto(antes) + ', ahora ' + _edcMonto(despues) + '.', 'edc:adm:' + id + ':' + Date.now());
    return r;
  }
  const sol = db.prepare("SELECT id FROM cotizacion_ediciones WHERE id_cotizacion=? AND solicita=? AND estatus='Autorizada' ORDER BY rowid DESC LIMIT 1").get(id, u.id);
  if (!sol) throw new Error('La cotización ' + id + ' está AUTORIZADA y no se puede modificar. Usa "Solicitar edición" para pedir autorización al administrador.');
  const r = _edcBaseGuarda(token, d, ...resto);   /* si truena, la autorización sigue vigente */
  let despues = antes;
  try { despues = _edcCot(id) || antes; } catch (e) { console.error('[cot-editar-autorizada]', e.message); }
  try {
    db.prepare("UPDATE cotizacion_ediciones SET estatus='Usada', usada_fecha=?, total_antes=?, total_despues=? WHERE id=? AND estatus='Autorizada'")
      .run(hoy(), Number(antes.total) || 0, Number(despues.total) || 0, sol.id);
  } catch (e) { console.error('[cot-editar-autorizada] marcar usada:', e.message); }
  _edcAvisa((u.nombre || '') + ' editó la cotización ' + id + ' con autorización: total antes ' + _edcMonto(antes) + ', ahora ' + _edcMonto(despues) + '.', 'edc:usa:' + sol.id);
  return r;
};
/* cambiarEstatusCotizacion (ya envuelta por proyecto-adicional y avisos-v2): un no administrador no saca una cotización
   de Autorizada (si la pasara a Borrador/Enviada/Rechazada podría editarla y volver a autorizarla). */
const _edcBaseCamb = api.cambiarEstatusCotizacion;
api.cambiarEstatusCotizacion = (...a) => {
  const c = _edcCot(a[1]);
  if (c && c.estatus === 'Autorizada' && a[2] !== 'Autorizada') {
    const u = exigir(a[0]);
    if (!_edcEsAdmin(u)) throw new Error('La cotización ' + c.id + ' está AUTORIZADA: solo un administrador puede cambiarle el estatus.');
  }
  return _edcBaseCamb(...a);
};
/* /cot-editar-autorizada-v1 */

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

/* ═══════════ proyecto-sin-factura-v1: proyecto pagado en efectivo, sin factura ═══════════
   La casilla vive en proyectos (sin_factura). Se cobra en la CUENTA DUEÑA si la cotización ya se cobra en una cuenta por
   reportes (regla de cotizacion-una-vez); si no, en la cuenta propia del proyecto (con IVA, como con la 1ª factura). */
try { db.exec('ALTER TABLE proyectos ADD COLUMN sin_factura INTEGER DEFAULT 0'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE proyectos ADD COLUMN sin_factura_por TEXT'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE proyectos ADD COLUMN sin_factura_fecha TEXT'); } catch (e) { /* ya existe */ }
try { db.exec('ALTER TABLE proyectos ADD COLUMN estatus_antes_archivo TEXT'); } catch (e) { /* ya existe */ }
const _PY_MSG_FACT = 'Este proyecto está marcado como "Sin factura (pago en efectivo)". Desmarca la casilla en Proyectos › Administrativo antes de subir una factura.';
/* estatus: sin caracteres invisibles (ancho cero, BOM, espacio duro) y sin espacios a los lados */
const _pyNormEst = s => String(s == null ? '' : s).replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '').trim();
const _pyEs = (s, v) => _pyNormEst(s).toLowerCase() === v;
/* lista blanca de estatus de proyecto (los que hay en la BD y en el desplegable al 18/11/2026); "Cerrado" solo con el botón */
const _PY_ESTATUS = ['Abierto', 'En proceso de cierre', 'Archivado', 'Cerrado'];
const _pyCanonEst = s => { const n = _pyNormEst(s).toLowerCase(); return _PY_ESTATUS.find(x => x.toLowerCase() === n) || ''; };
function _pySinFactura(idProyecto) {
  if (!idProyecto) return false;
  const p = db.prepare('SELECT sin_factura FROM proyectos WHERE id=?').get(String(idProyecto));
  return !!(p && Number(p.sin_factura) === 1);
}
/* Cuenta PROPIA del proyecto (tipo proyecto). */
function _pyCuenta(idProyecto) {
  if (!idProyecto) return null;
  return db.prepare("SELECT * FROM cobranza WHERE tipo='proyecto' AND id_proyecto=? ORDER BY rowid LIMIT 1").get(String(idProyecto)) || null;
}
/* Cómo se cobra la cotización del proyecto:
   'propia'  = tiene cuenta propia y ninguna cuenta por reportes lo trae;
   'duena'   = no tiene cuenta propia y una cuenta por reportes suma su cotización (la misma consulta de proyectosDeCuenta);
   'doble'   = tiene cuenta propia Y alguna cuenta mensual que trae un reporte del proyecto (de cualquier tipo y fecha)
               tiene saldo negativo. En caso de duda se marca doble (decisión del director 19/11): un falso positivo solo
               frena el cierre y los pagos en efectivo hasta revisar a mano; un falso negativo cobraría dos veces;
   'ninguna' = ninguna de las dos. */
function _pyCobro(idProyecto) {
  const id = String(idProyecto || '');
  const own = _pyCuenta(id);
  if (own) {
    const ms = db.prepare("SELECT DISTINCT c.* FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio JOIN cobranza c ON c.id=x.id_cobranza WHERE r.id_proyecto=? AND c.tipo='mensual' AND c.id<>? ORDER BY c.fecha_alta, c.id").all(id, own.id);
    for (const m of ms) { const cal = calcCuenta(m); if (cal.saldo < -0.005) return { modo: 'doble', propia: own, otra: m, saldoOtra: cal.saldo, monedaOtra: cal.moneda }; }
    return { modo: 'propia', cuenta: own };
  }
  const d = id ? db.prepare('SELECT c.id FROM cobranza_reportes x JOIN reportes r ON r.folio=x.folio JOIN cobranza c ON c.id=x.id_cobranza WHERE r.id_proyecto=? GROUP BY c.id ORDER BY c.fecha_alta, c.id LIMIT 1').get(id) : null;
  const otra = d ? db.prepare('SELECT * FROM cobranza WHERE id=?').get(d.id) : null;
  const otraCobra = !!(otra && otra.tipo === 'mensual');
  if (otraCobra && proyectosDeCuenta(otra.id)[id]) return { modo: 'duena', cuenta: otra };
  return { modo: 'ninguna' };
}
/* Facturas activas del proyecto: las de Administrativo (id_proyecto), las subidas a su cuenta propia (id_cobranza)
   y las que cubren su cuenta propia por reparto (cobranza_factura_cuentas). */
function _pyFacturasActivas(idProyecto) {
  if (!idProyecto) return 0;
  const id = String(idProyecto);
  return db.prepare("SELECT COUNT(*) n FROM documentos d WHERE COALESCE(d.eliminado,0)=0 AND (d.id_proyecto=?" +
    " OR d.id_cobranza IN (SELECT c.id FROM cobranza c WHERE c.tipo='proyecto' AND c.id_proyecto=?)" +
    " OR d.id IN (SELECT l.id_documento FROM cobranza_factura_cuentas l JOIN cobranza c ON c.id=l.id_cobranza WHERE c.tipo='proyecto' AND c.id_proyecto=?))").get(id, id, id).n;
}
function _pyMon(n, moneda) {
  const v = redondea(Number(n) || 0), s = Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (v < 0 ? '-' : '') + (moneda === 'USD' ? 'US$' : '$') + s;
}
/* Mensaje del caso 'doble' (requisito, candado de pago y pantalla). */
function _pyMsgDoble(cb) {
  return 'La cotización puede estar cobrada en dos cuentas: ' + cb.propia.id + ' (del proyecto) y ' + cb.otra.id +
    ' (saldo negativo ' + _pyMon(Math.abs(cb.saldoOtra), cb.monedaOtra) + '). Revisa en Cobranza antes de registrar más pagos o cerrar.';
}
/* Requisitos 4 y 5 del cierre cuando el proyecto va sin factura (misma forma de respuesta). */
const _pyBaseCierre = _cierreEvalua;
_cierreEvalua = function (token, p) {
  const r = _pyBaseCierre(token, p);
  try {
    if (!p || !p.id) return r;
    let sf = p.sin_factura;
    if (sf === undefined) { const x = db.prepare('SELECT sin_factura FROM proyectos WHERE id=?').get(p.id); sf = x ? x.sin_factura : 0; }
    if (!Number(sf)) return r;
    const nAut = db.prepare("SELECT COUNT(*) n FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'").get(p.id).n;
    const okF = nAut > 0;
    const reqF = { k: 'factura', ok: okF, txt: okF ? 'Sin factura (pago en efectivo)' : 'Sin factura (no hay cotización autorizada)' };
    let reqP;
    const cb = _pyCobro(p.id);
    if (cb.modo === 'doble') reqP = { k: 'pago', ok: false, txt: _pyMsgDoble(cb) };
    else if (cb.modo === 'duena') {
      const cal = calcCuenta(cb.cuenta), ok = cal.total > 0 && cal.saldo <= 0.005;
      reqP = { k: 'pago', ok, txt: ok ? 'Pagado al 100%' : 'Falta cobrar ' + _pyMon(cal.saldo, cal.moneda) + ' en ' + cb.cuenta.id + ' (pagado ' + _pyMon(cal.pagado, cal.moneda) + ' de ' + _pyMon(cal.total, cal.moneda) + ')' };
    } else if (cb.modo === 'propia') {
      const cal = calcCuenta(cb.cuenta), ok = cal.total > 0 && cal.saldo <= 1;
      reqP = { k: 'pago', ok, txt: ok ? 'Pagado al 100%' : 'Falta cobrar ' + _pyMon(cal.saldo, cal.moneda) + ' (pagado ' + _pyMon(cal.pagado, cal.moneda) + ' de ' + _pyMon(cal.total, cal.moneda) + ')' };
    } else reqP = { k: 'pago', ok: false, txt: 'Falta registrar el pago en Cobranza' };
    const req = r.req.map(x => x.k === 'factura' ? reqF : (x.k === 'pago' ? reqP : x));
    return { ...r, req, listo: req.every(x => x.ok) };
  } catch (e) { console.error('[proyecto-sin-factura] cierre:', e.message); return r; }
};
/* sincronizarCobranza: la misma lógica que la original (huella comprobada por el parche) más dos reglas:
   - un proyecto "sin factura" cuya cotización se cobra en otra cuenta (dueña) NO recibe cuenta propia, ni al cerrarse;
   - un proyecto "sin factura" sin cuenta dueña recibe su cuenta propia con los mismos valores que pone la original. */
sincronizarCobranza = function (u) {
  const base = db.prepare("SELECT p.* FROM proyectos p WHERE (p.estatus='Cerrado' OR EXISTS (SELECT 1 FROM documentos d WHERE d.id_proyecto=p.id AND COALESCE(d.eliminado,0)=0))" +
    " AND NOT EXISTS (SELECT 1 FROM cobranza c WHERE c.id_proyecto=p.id)").all();
  const extra = db.prepare('SELECT p.* FROM proyectos p WHERE COALESCE(p.sin_factura,0)=1 AND NOT EXISTS (SELECT 1 FROM cobranza c WHERE c.id_proyecto=p.id)').all();
  const vistos = new Set(), faltan = [];
  base.concat(extra).forEach(p => {
    if (vistos.has(p.id)) return; vistos.add(p.id);
    if (Number(p.sin_factura) === 1 && _pyCobro(p.id).modo !== 'ninguna') return;
    faltan.push(p);
  });
  for (const p of faltan) {
    const iva = db.prepare("SELECT MAX(iva_pct) v FROM cotizaciones WHERE id_proyecto=? AND estatus='Autorizada'").get(p.id).v;
    db.prepare('INSERT INTO cobranza(id,tipo,id_proyecto,id_cliente,cliente,concepto,ref,moneda,monto_base,iva_pct,adicionales,notas,fecha_alta,creado_por) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(siguienteId('cuentaCobro'), 'proyecto', p.id, p.id_cliente || '', p.cliente || '', p.nombre || p.id, p.id,
           _monedaProy(p.id), 0, iva == null ? 16 : iva, 0, '', _hoyMx(), u ? u.nombre : 'sistema');
    try { const _c = db.prepare('SELECT id FROM cobranza WHERE id_proyecto=? ORDER BY rowid DESC').get(p.id); if (_c) { _trasladaPagosProy(p, _c.id); _avisaCuentasPorReportes(p, _c.id); } } catch (e) { console.error('cierre-proyectos: no pude pasar los pagos a Cobranza:', e.message); }
  }
};
/* Lo que Proyectos › Administrativo muestra del cobro (de la cuenta propia o de la dueña, con el IVA que esa cuenta tenga). */
function _pyCobroPub(idProyecto) {
  const cb = _pyCobro(idProyecto);
  if (cb.modo === 'doble') return { modo: 'doble', idCuenta: cb.propia.id, cuentas: [cb.propia.id, cb.otra.id], mensaje: _pyMsgDoble(cb) };
  if (cb.modo === 'ninguna') return null;
  const cal = calcCuenta(cb.cuenta);
  return { modo: cb.modo, idCuenta: cb.cuenta.id, total: cal.total, pagado: cal.pagado, saldo: cal.saldo, moneda: cal.moneda, ivaPct: cal.ivaPct };
}
function _pyPagosPropia(idProyecto) {
  const own = _pyCuenta(idProyecto);
  if (!own) return { id: '', n: 0 };
  return { id: own.id, n: db.prepare('SELECT COUNT(*) n FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0').get(own.id).n };
}
/* Pagos vigentes de la cuenta DUEÑA (solo en modo 'duena'): si los hay, la cotización ya se cobró ahí. */
function _pyPagosDuena(idProyecto) {
  const cb = _pyCobro(idProyecto);
  if (cb.modo !== 'duena') return { id: '', n: 0 };
  return { id: cb.cuenta.id, n: db.prepare('SELECT COUNT(*) n FROM cobranza_pagos WHERE id_cobranza=? AND COALESCE(anulado,0)=0').get(cb.cuenta.id).n };
}
/* Marcar / desmarcar la casilla (Administración y Cobranza). */
api.proyectoSinFactura = (token, idProyecto, marcar) => {
  const u = exigirAdministrativo(token);
  const id = String(idProyecto || '');
  const p = db.prepare('SELECT * FROM proyectos WHERE id=?').get(id);
  if (!p) throw new Error('No encuentro ese proyecto.');
  /* Decisión 19/11 (opción A): también se marca en un proyecto Cerrado sin facturas; el estatus NO se toca. */
  const on =marcar === true || marcar === 1 || marcar === '1' || marcar === 'true';
  if (on) {
    if (_pyFacturasActivas(id) > 0) throw new Error('No se puede: este proyecto ya tiene facturas registradas.');
    db.transaction(() => {
      if (Number(p.sin_factura) !== 1) db.prepare('UPDATE proyectos SET sin_factura=1, sin_factura_por=?, sin_factura_fecha=? WHERE id=?').run(u.nombre || '', _hoyMx(), id);
      if (_pyCobro(id).modo === 'ninguna') {
        sincronizarCobranza(u);
        if (!_pyCuenta(id)) throw new Error('No se pudo crear la cuenta de Cobranza del proyecto. No se guardó la marca.');
      }
    })();
  } else if (Number(p.sin_factura) === 1) {
    const pg = _pyPagosPropia(id);   /* solo la cuenta PROPIA del proyecto; los pagos de una cuenta dueña no cuentan */
    if (pg.n > 0) throw new Error('No se puede quitar la marca: la cuenta ' + pg.id + ' del proyecto ya tiene pagos registrados sin factura.');
    const pd = _pyPagosDuena(id);   /* cuenta dueña con pagos: si se desmarca y luego se factura, se cobraría dos veces */
    if (pd.n > 0) throw new Error('No se puede quitar la marca: la cotización de este proyecto se cobra en ' + pd.id + ' y esa cuenta ya tiene pagos registrados. Si el cliente ahora quiere factura, revisa esa cuenta en Cobranza y anula los pagos que correspondan a este proyecto.');
    db.prepare('UPDATE proyectos SET sin_factura=0, sin_factura_por=NULL, sin_factura_fecha=NULL WHERE id=?').run(id);
  }
  const q = db.prepare('SELECT sin_factura_por, sin_factura_fecha FROM proyectos WHERE id=?').get(id) || {};
  const cp = on ? _pyCobroPub(id) : null;
  return { ok: true, sinFactura: on, por: on ? (q.sin_factura_por || '') : '', fecha: on ? (q.sin_factura_fecha || '') : '', idCuenta: cp ? cp.idCuenta : '' };
};
/* adminProyecto: estado de la casilla y, si está marcada, cómo va el cobro (campos nuevos; no se quita nada). */
const _pyBaseAdm = api.adminProyecto;
api.adminProyecto = (token, idProyecto) => {
  const r = _pyBaseAdm(token, idProyecto);
  try {
    const p = db.prepare('SELECT estatus, sin_factura, sin_factura_por, sin_factura_fecha FROM proyectos WHERE id=?').get(String(idProyecto || ''));
    if (p && r && typeof r === 'object') {
      const activo = Number(p.sin_factura) === 1, nFact = _pyFacturasActivas(idProyecto), cerrado = _pyEs(p.estatus, 'cerrado');
      const pg = activo ? _pyPagosPropia(idProyecto) : { id: '', n: 0 };
      const pd = activo ? _pyPagosDuena(idProyecto) : { id: '', n: 0 };
      r.sinFactura = { activo, por: activo ? (p.sin_factura_por || '') : '', fecha: activo ? (p.sin_factura_fecha || '') : '',
                       puede: nFact === 0, facturas: nFact, cerrado, pagosPropia: pg.n, cuentaPropia: pg.id,
                       pagosDuena: pd.n, cuentaDuena: pd.id };
      if (activo) { const cp = _pyCobroPub(idProyecto); if (cp) r.cobroEfectivo = cp; }
    }
  } catch (e) { console.error('[proyecto-sin-factura] adminProyecto:', e.message); }
  return r;
};
/* Con la casilla marcada no se sube factura al proyecto (ni en Administrativo ni en su cuenta propia de Cobranza). */
const _pyBaseGFA = api.guardarFacturaAnticipo;
api.guardarFacturaAnticipo = (token, d) => {
  exigirAdministrativo(token);
  d = d || {};
  if (_pySinFactura(d.idProyecto)) throw new Error(_PY_MSG_FACT);
  const cot = d.idCotizacion ? db.prepare('SELECT id_proyecto FROM cotizaciones WHERE id=?').get(String(d.idCotizacion)) : null;
  if (cot && _pySinFactura(cot.id_proyecto)) throw new Error(_PY_MSG_FACT);
  return _pyBaseGFA(token, d);
};
const _pyBaseCSF = api.cobranzaSubirFactura;
api.cobranzaSubirFactura = (token, idCuenta, d) => {
  exigirCobranza(token);
  const rep = Array.isArray((d || {}).reparto) ? d.reparto : [];
  const ids = [idCuenta].concat(rep.map(x => (x || {}).id));
  ids.forEach((idc, i) => {
    const c = db.prepare('SELECT id, tipo, id_proyecto FROM cobranza WHERE id=?').get(String(idc || ''));
    if (!c || c.tipo !== 'proyecto' || !_pySinFactura(c.id_proyecto)) return;
    if (i === 0 || String(idc) === String(idCuenta)) throw new Error(_PY_MSG_FACT);
    throw new Error('La cuenta ' + c.id + ' (proyecto ' + c.id_proyecto + ') está marcada como "Sin factura (pago en efectivo)": quítala del reparto o desmarca la casilla en Proyectos › Administrativo.');
  });
  return _pyBaseCSF(token, idCuenta, d);
};
/* En la cuenta PROPIA de un proyecto que se factura, cada pago va ligado a una factura. */
const _pyBasePago = api.cobranzaRegistrarPago;
api.cobranzaRegistrarPago = (token, idCuenta, d) => {
  exigirCobranza(token);
  const c = db.prepare('SELECT tipo, id_proyecto FROM cobranza WHERE id=?').get(String(idCuenta || ''));
  const conFactura = !!(d && d.idDocumento !== undefined && d.idDocumento !== null && d.idDocumento !== '');
  if (c && c.tipo === 'proyecto' && !conFactura && !_pySinFactura(c.id_proyecto))
    throw new Error('Esta cuenta es de un proyecto que se factura: el pago debe ligarse a una de sus facturas. Si el cliente paga sin factura, marca "Sin factura (pago en efectivo)" en Proyectos › Administrativo.');
  if (c && c.tipo === 'proyecto' && !conFactura) {   /* marcado sin factura pero con posible cobro doble: no se aceptan más pagos en efectivo */
    const cb = _pyCobro(c.id_proyecto);
    if (cb.modo === 'doble') throw new Error(_pyMsgDoble(cb));
  }
  return _pyBasePago(token, idCuenta, d);
};
/* Estatus: "Cerrado" solo con el botón "Cerrar proyecto"; archivar guarda el estatus anterior y desarchivar lo restaura;
   si no llega estatus se conserva el actual. */
const _pyBaseAct = api.actualizarProyecto;
api.actualizarProyecto = (token, id, d) => {
  exigir(token);
  d = d || {};
  const act = db.prepare('SELECT estatus, estatus_antes_archivo FROM proyectos WHERE id=?').get(id);
  let est = _pyNormEst(d.estatus);
  if (act) {
    if (d.restaurarEstatus && _pyEs(act.estatus, 'archivado')) est = _pyCanonEst(act.estatus_antes_archivo) || 'Abierto';
    else if (!est) est = act.estatus || 'Abierto';
    else {
      const canon = _pyCanonEst(est);
      if (!canon) throw new Error('Estatus no válido: "' + est + '". Elige Abierto, En proceso de cierre o Archivado.');
      if (canon === 'Cerrado' && !_pyEs(act.estatus, 'cerrado')) throw new Error('Para cerrar el proyecto usa el botón "Cerrar proyecto" cuando cumpla los requisitos.');
      est = canon;
    }
    d = { ...d, estatus: est };
  }
  const r = _pyBaseAct(token, id, d);
  try {
    if (act && _pyEs(est, 'archivado') && !_pyEs(act.estatus, 'archivado')) db.prepare('UPDATE proyectos SET estatus_antes_archivo=? WHERE id=?').run(act.estatus || 'Abierto', id);
    else if (act && !_pyEs(est, 'archivado') && _pyEs(act.estatus, 'archivado')) db.prepare('UPDATE proyectos SET estatus_antes_archivo=NULL WHERE id=?').run(id);
  } catch (e) { console.error('[proyecto-sin-factura] archivo:', e.message); }
  return r;
};
/* Cobranza: la cuenta propia dice si su proyecto va sin factura (la pantalla muestra entonces "Registrar pago"). */
const _pyBaseDet = api.cobranzaDetalle;
api.cobranzaDetalle = (token, id) => {
  const r = _pyBaseDet(token, id);
  try { if (r && r.cuenta && r.cuenta.tipo === 'proyecto' && _pySinFactura(r.cuenta.idProyecto)) r.cuenta.sinFactura = true; }
  catch (e) { console.error('[proyecto-sin-factura] cobranzaDetalle:', e.message); }
  return r;
};
const _pyBaseListar = api.cobranzaListar;
api.cobranzaListar = (token) => {
  const r = _pyBaseListar(token);
  try {
    const sf = new Set(db.prepare('SELECT id FROM proyectos WHERE COALESCE(sin_factura,0)=1').all().map(x => x.id));
    const lista = Array.isArray(r) ? r : (r && r.cuentas) || [];
    if (sf.size) lista.forEach(c => { if (c && c.tipo === 'proyecto' && sf.has(c.idProyecto)) c.sinFactura = true; });
  } catch (e) { console.error('[proyecto-sin-factura] cobranzaListar:', e.message); }
  return r;
};
/* /proyecto-sin-factura-v1 */

/* ═══ permisos-fase2-v1: Fase 2 de Permisos — candado en el servidor por módulo y acción (aplicar-permisos-fase2.js) ═══
   Cada api.* que llama una pantalla hereda los módulos de esas pantallas (PERM_FN). Leer pide Ver (1) en alguno de
   ellos; escribir pide Editar (2); algunas piden además un permiso especial. El administrador siempre pasa.
   Modo 'registro' (por defecto): no bloquea nada, solo anota en permisos_registro lo que habría bloqueado.
   Modo 'bloqueo': anota y responde "No tienes permiso…". Las guardias que ya había se quedan: esto se revisa ANTES.
   Solo se revisa la función que pidió la pantalla (no las llamadas internas entre funciones api.*).
   "Ver costos y utilidad" queda fuera de esta fase. "Administrar usuarios" lo sigue cubriendo la Fase 0. */
try {
  db.exec('CREATE TABLE IF NOT EXISTS permisos_registro(fecha TEXT NOT NULL, id_personal TEXT NOT NULL, usuario TEXT, fn TEXT NOT NULL, modulos TEXT, falta TEXT, pantalla TEXT, modo TEXT NOT NULL, veces INTEGER DEFAULT 0, ultima TEXT, PRIMARY KEY(fecha, id_personal, fn, modo))');
  db.exec('CREATE TABLE IF NOT EXISTS permisos_config(clave TEXT PRIMARY KEY, valor TEXT)');
} catch (e) { console.error('[permisos-fase2] no pude crear las tablas:', e.message); }
/* índices DESPUÉS de crear las tablas */
try { db.exec('CREATE INDEX IF NOT EXISTS ix_permisos_registro_fecha ON permisos_registro(fecha)'); } catch (e) { console.error('[permisos-fase2] índice:', e.message); }
/* modo por defecto: registro, desde el día en que arrancó por primera vez con este parche */
try {
  db.prepare("INSERT OR IGNORE INTO permisos_config(clave, valor) VALUES('modo', 'registro')").run();
  db.prepare("INSERT OR IGNORE INTO permisos_config(clave, valor) VALUES('modo_desde', ?)").run(_hoyMx());
} catch (e) { console.error('[permisos-fase2] config:', e.message); }

/* Mapa de funciones (generado de inv-api/api.csv + ocurrencias en public/*.html del vivo 2026-11-19_1833).
   m = módulos de las pantallas que la llaman (basta el nivel en UNO de ellos) · a = ver (Ver ≥1) | editar (Editar 2) · e = permiso especial además. */
const PERM_FN = {
  /* ── Tablero ── */
  getTablero: { m: ['tablero'], a: 'ver' },
  /* ── Calendario ── */
  eventosCalendario: { m: ['calendario'], a: 'ver' },
  crearEvento: { m: ['calendario'], a: 'editar' },
  actualizarEvento: { m: ['calendario'], a: 'editar' },
  eliminarEvento: { m: ['calendario'], a: 'editar' },
  /* ── Cotizaciones ── */
  getDatosCotizacion: { m: ['cotizacion'], a: 'ver' },
  listarCotizaciones: { m: ['cotizacion'], a: 'ver' },
  getCotizacion: { m: ['cotizacion'], a: 'ver' },
  crearCotizacion: { m: ['cotizacion'], a: 'editar' },
  setConfiguracion: { m: ['cotizacion'], a: 'editar' },
  exportarCotizacion: { m: ['cotizacion', 'proyectos'], a: 'ver' },
  nasPreparar: { m: ['cotizacion', 'proyectos'], a: 'editar' },   /* proyecto-carpeta-nas-v1 */
  nasDestino: { m: ['cotizacion', 'proyectos'], a: 'editar' },
  nasCrearCarpeta: { m: ['cotizacion', 'proyectos'], a: 'editar' },
  nasEstadoProyecto: { m: ['proyectos', 'cotizacion'], a: 'ver' },
  nasPendientes: { m: ['proyectos', 'cotizacion'], a: 'ver' },   /* proyecto-carpeta-nas-mandar-v1 */
  nasMandar: { m: ['proyectos', 'cotizacion'], a: 'editar' },
  exportarCatalogo: { m: ['cotizacion', 'proyectos'], a: 'ver' },   /* cotizacion-catalogo-v1 */
  cambiarEstatusCotizacion: { m: ['cotizacion'], a: 'editar' },
  proyectosParaAdicional: { m: ['cotizacion'], a: 'ver' },
  duplicarCotizacion: { m: ['cotizacion'], a: 'editar' },
  infoCancelarCot: { m: ['cotizacion'], a: 'ver' },
  eliminarCotizacion: { m: ['cotizacion'], a: 'editar' },
  solicitudesEliminarCot: { m: ['cotizacion'], a: 'ver', e: 'autorizar' },
  resolverEliminarCot: { m: ['cotizacion'], a: 'editar', e: 'autorizar' },
  restaurarCotizacion: { m: ['cotizacion'], a: 'editar' },
  solicitarEditarCot: { m: ['cotizacion'], a: 'editar' },
  solicitudesEditarCot: { m: ['cotizacion'], a: 'ver', e: 'autorizar' },
  resolverEditarCot: { m: ['cotizacion'], a: 'editar', e: 'autorizar' },
  estadoEdicionCot: { m: ['cotizacion'], a: 'ver' },
  /* ── Proyectos ── */
  listarProyectos: { m: ['proyectos'], a: 'ver' },
  verCotizacionProyecto: { m: ['proyectos'], a: 'ver' },
  getProyecto: { m: ['proyectos'], a: 'ver' },
  actualizarProyecto: { m: ['proyectos'], a: 'editar' },
  comparativoCompras: { m: ['proyectos'], a: 'ver' },
  adicionalAgregar: { m: ['proyectos'], a: 'editar' },
  adicionalQuitar: { m: ['proyectos'], a: 'editar' },
  datosDeProyecto: { m: ['proyectos', 'reportes'], a: 'ver' },
  trabajoDeProyecto: { m: ['proyectos'], a: 'ver' },
  leerFacturaXml: { m: ['proyectos'], a: 'ver' },
  adminProyecto: { m: ['proyectos'], a: 'ver' },
  cierreProyecto: { m: ['proyectos'], a: 'ver' },
  proyectosPorCerrar: { m: ['proyectos'], a: 'ver' },
  cerrarProyecto: { m: ['proyectos'], a: 'editar', e: 'cerrar' },
  facturaEstadoPago: { m: ['proyectos'], a: 'editar' },
  guardarFacturaAnticipo: { m: ['proyectos'], a: 'editar' },
  cambiarTcFactura: { m: ['proyectos'], a: 'editar' },
  quitarFactura: { m: ['proyectos'], a: 'editar', e: 'facturas' },
  vincularSustituto: { m: ['proyectos'], a: 'editar' },
  quitarSustituto: { m: ['proyectos'], a: 'editar' },
  entradasDeMaterialEnProyecto: { m: ['proyectos'], a: 'ver' },
  proyectoSinFactura: { m: ['proyectos'], a: 'editar' },
  /* ── Reportes ── */
  getDatosIniciales: { m: ['reportes'], a: 'ver' },
  crearReporte: { m: ['reportes'], a: 'editar' },
  /* ── Almacén ── */
  getDatosProductos: { m: ['almacen'], a: 'ver' },
  crearProducto: { m: ['almacen', 'cotizacion'], a: 'editar' },
  actualizarProducto: { m: ['almacen'], a: 'editar' },
  aplicarMargen: { m: ['almacen'], a: 'editar' },
  eliminarProducto: { m: ['almacen'], a: 'editar' },
  agregarCategoria: { m: ['almacen'], a: 'editar' },
  agregarUnidad: { m: ['almacen'], a: 'editar' },
  getDatosAlmacen: { m: ['almacen'], a: 'ver' },
  buscarMaterialPorCodigo: { m: ['almacen', 'reportes'], a: 'ver' },
  registrarOrdenEntrada: { m: ['almacen'], a: 'editar' },
  registrarOrdenSalida: { m: ['almacen'], a: 'editar' },
  registrarDevolucion: { m: ['almacen'], a: 'editar' },
  asignarCodigoMaterial: { m: ['almacen'], a: 'editar' },
  /* ── Inventario ── */
  getInventario: { m: ['inventario'], a: 'ver' },
  movimientosDeMaterial: { m: ['inventario'], a: 'ver' },
  /* ── Consultas ── */
  consultasResumen: { m: ['consultas'], a: 'ver' },
  detalleReporte: { m: ['consultas', 'proyectos'], a: 'ver' },
  eliminarReporte: { m: ['consultas'], a: 'editar' },
  restaurarReporte: { m: ['consultas'], a: 'editar' },
  consultasCotizaciones: { m: ['consultas'], a: 'ver' },
  detalleCotizacionConsulta: { m: ['consultas'], a: 'ver' },
  excelCotizacionConsulta: { m: ['consultas'], a: 'ver' },
  anularOrden: { m: ['consultas'], a: 'editar' },
  solicitudesAnulacion: { m: ['consultas'], a: 'ver', e: 'autorizar' },
  resolverAnulacion: { m: ['consultas'], a: 'editar', e: 'autorizar' },
  detalleOrden: { m: ['consultas'], a: 'ver' },
  /* ── Cobranza ── */
  cobranzaListar: { m: ['cobranza'], a: 'ver' },
  cobranzaDetalle: { m: ['cobranza'], a: 'ver' },
  cobranzaNuevaCuenta: { m: ['cobranza'], a: 'editar' },
  cobranzaEliminarCuenta: { m: ['cobranza'], a: 'editar', e: 'cuentas' },
  cobranzaGuardarCuenta: { m: ['cobranza'], a: 'editar' },
  cobranzaOTDisponibles: { m: ['cobranza'], a: 'ver' },
  cobranzaReportesDisponibles: { m: ['cobranza'], a: 'ver' },
  cobranzaAgregarOT: { m: ['cobranza'], a: 'editar' },
  cobranzaQuitarOT: { m: ['cobranza'], a: 'editar' },
  cobranzaVincularReportes: { m: ['cobranza'], a: 'editar' },
  cobranzaDesvincularReporte: { m: ['cobranza'], a: 'editar' },
  cobranzaDescCorta: { m: ['cobranza'], a: 'editar' },
  cobranzaMontoReporte: { m: ['cobranza'], a: 'editar' },
  cobranzaRegistrarPago: { m: ['cobranza'], a: 'editar' },
  cobranzaFacturas: { m: ['cobranza'], a: 'ver' },
  cobranzaLeerFactura: { m: ['cobranza'], a: 'ver' },
  cobranzaSubirFactura: { m: ['cobranza'], a: 'editar' },
  cobranzaQuitarFactura: { m: ['cobranza'], a: 'editar', e: 'facturas' },
  cobranzaAnularPago: { m: ['cobranza'], a: 'editar' },
  cobranzaFacturaCandidatas: { m: ['cobranza'], a: 'ver' },
  cobranzaRegistrarPagoRepartido: { m: ['cobranza'], a: 'editar' },
  cobranzaEstadoCuenta: { m: ['cobranza'], a: 'ver' },
  /* ── Pólizas ── */
  polizaListar: { m: ['polizas'], a: 'ver' },
  polizaDetalle: { m: ['polizas'], a: 'ver' },
  polizaFechas: { m: ['polizas'], a: 'ver' },
  polizaGuardar: { m: ['polizas'], a: 'editar' },
  polizaEstatus: { m: ['polizas'], a: 'editar' },
  polizaOmitir: { m: ['polizas'], a: 'editar' },
  polizaLeerFactura: { m: ['polizas'], a: 'ver' },
  polizaFacturar: { m: ['polizas'], a: 'editar' },
  polizaReportes: { m: ['polizas'], a: 'ver' },
  polizaMarcarReporte: { m: ['polizas'], a: 'editar' },
  polizaMarcarMes: { m: ['polizas'], a: 'editar' },
  polizaReportesNacen: { m: ['polizas'], a: 'editar' },
  polizaReporteMensualDetalle: { m: ['polizas'], a: 'ver' },
  polizaReporteMensualGuardar: { m: ['polizas'], a: 'editar' },
  polizaReporteMensualGenerar: { m: ['polizas'], a: 'editar' },
  polizaReporteMensualMarcarEnviado: { m: ['polizas'], a: 'editar' },
  clienteLogoGuardar: { m: ['polizas'], a: 'editar' },
  /* ── Clientes ── */
  getDatosClientes: { m: ['clientes', 'calendario', 'polizas'], a: 'ver' },
  crearCliente: { m: ['clientes'], a: 'editar' },
  actualizarCliente: { m: ['clientes'], a: 'editar' },
  usoDeCliente: { m: ['clientes'], a: 'ver' },
  eliminarCliente: { m: ['clientes'], a: 'editar' },
  crearDireccion: { m: ['clientes'], a: 'editar' },
  eliminarDireccion: { m: ['clientes'], a: 'editar' },
  /* ── Proveedores ── */
  getDatosProveedores: { m: ['proveedores'], a: 'ver' },
  crearProveedor: { m: ['proveedores'], a: 'editar' },
  actualizarProveedor: { m: ['proveedores'], a: 'editar' },
  usoDeProveedor: { m: ['proveedores'], a: 'ver' },
  eliminarProveedor: { m: ['proveedores'], a: 'editar' },
  /* ── Personal ── */
  getDatosPersonal: { m: ['personal', 'calendario'], a: 'ver' },
  crearPersonal: { m: ['personal'], a: 'editar' },
  actualizarPersonal: { m: ['personal'], a: 'editar' },
  cambiarEstatusPersonal: { m: ['personal'], a: 'editar' },
  usoDePersonal: { m: ['personal'], a: 'ver' },
  eliminarPersonal: { m: ['personal'], a: 'editar' },
  /* ── Avisos ── */
  avisosEstado: { m: ['avisos'], a: 'ver' },
  avisosGuardarConexion: { m: ['avisos'], a: 'editar' },
  avisosPrueba: { m: ['avisos'], a: 'editar' },
  avisosResultado: { m: ['avisos'], a: 'ver' },
  avisosGuardarGrupo: { m: ['avisos'], a: 'editar' },
  avisosActivarGrupo: { m: ['avisos'], a: 'editar' },
  avisosEliminarGrupo: { m: ['avisos'], a: 'editar' },
  avisosMarcarTipo: { m: ['avisos'], a: 'editar' },
  avisosReintentar: { m: ['avisos'], a: 'editar' }
};
/* Nunca se revisan aquí (mantienen su guardia): sesión, contraseña propia, Fase 1 de Personal y las de este candado. */
const PERM_FN_FUERA = new Set(['iniciarSesion', 'getSesion', 'cerrarSesion', 'establecerContrasena', 'permisosCatalogo', 'guardarPermisos', 'permisosCandadoEstado', 'permisosCandadoModo']);
/* Frase corta para el panel "Candado de permisos" (si falta, se muestra el nombre de la función). */
const PERM_DESC = {
  getDatosClientes: 'Ver la lista de clientes',
  crearCliente: 'Dar de alta un cliente',
  actualizarCliente: 'Guardar cambios de un cliente',
  usoDeCliente: 'Revisar si un cliente se puede borrar',
  eliminarCliente: 'Borrar un cliente',
  crearDireccion: 'Agregar una dirección de cliente',
  eliminarDireccion: 'Quitar una dirección de cliente',
  getDatosProveedores: 'Ver la lista de proveedores',
  crearProveedor: 'Dar de alta un proveedor',
  actualizarProveedor: 'Guardar cambios de un proveedor',
  usoDeProveedor: 'Revisar si un proveedor se puede borrar',
  eliminarProveedor: 'Borrar un proveedor',
  getDatosPersonal: 'Ver la lista de personal',
  crearPersonal: 'Dar de alta a una persona',
  actualizarPersonal: 'Guardar cambios de una persona',
  cambiarEstatusPersonal: 'Activar o desactivar a una persona',
  usoDePersonal: 'Revisar si una persona se puede borrar',
  eliminarPersonal: 'Borrar a una persona',
  getDatosProductos: 'Ver el catálogo de materiales',
  crearProducto: 'Dar de alta un material',
  actualizarProducto: 'Guardar cambios de un material',
  aplicarMargen: 'Aplicar margen a los precios del catálogo',
  eliminarProducto: 'Borrar un material',
  agregarCategoria: 'Agregar una categoría',
  agregarUnidad: 'Agregar una unidad',
  getDatosCotizacion: 'Abrir el cotizador',
  listarCotizaciones: 'Ver la lista de cotizaciones',
  getCotizacion: 'Abrir una cotización',
  crearCotizacion: 'Guardar una cotización',
  setConfiguracion: 'Guardar las condiciones comerciales',
  exportarCotizacion: 'Generar PDF o Excel de una cotización',
  nasPreparar: 'Crear la carpeta del proyecto en el NAS',
  nasDestino: 'Ver dónde quedará la carpeta del proyecto en el NAS',
  nasCrearCarpeta: 'Crear la carpeta del proyecto en el NAS',
  nasEstadoProyecto: 'Ver la carpeta del proyecto en el NAS',
  nasPendientes: 'Ver qué documentos del proyecto faltan en el NAS',
  nasMandar: 'Mandar compras, salidas y facturas a la carpeta del NAS',
  exportarCatalogo: 'Bajar el catálogo de conceptos (sin precios) de una cotización',
  cambiarEstatusCotizacion: 'Cambiar el estatus de una cotización',
  listarProyectos: 'Ver la lista de proyectos',
  verCotizacionProyecto: 'Ver la cotización de un proyecto',
  getProyecto: 'Abrir un proyecto',
  actualizarProyecto: 'Guardar cambios de un proyecto',
  proyectosParaAdicional: 'Ver proyectos para un adicional',
  comparativoCompras: 'Ver las compras del proyecto',
  adicionalAgregar: 'Agregar un adicional al proyecto',
  adicionalQuitar: 'Quitar un adicional del proyecto',
  duplicarCotizacion: 'Duplicar una cotización',
  infoCancelarCot: 'Revisar si una cotización se puede cancelar',
  eliminarCotizacion: 'Eliminar o pedir eliminar una cotización',
  solicitudesEliminarCot: 'Ver solicitudes para eliminar cotizaciones',
  resolverEliminarCot: 'Autorizar o rechazar eliminar una cotización',
  restaurarCotizacion: 'Restaurar una cotización',
  getDatosAlmacen: 'Consultar existencias de almacén',
  buscarMaterialPorCodigo: 'Buscar un material por código',
  registrarOrdenEntrada: 'Registrar una entrada de almacén',
  registrarOrdenSalida: 'Registrar una salida de almacén',
  getInventario: 'Ver el inventario',
  movimientosDeMaterial: 'Ver los movimientos de un material',
  getDatosIniciales: 'Abrir la pantalla de reportes',
  crearReporte: 'Guardar un reporte',
  datosDeProyecto: 'Ver los materiales de un proyecto',
  trabajoDeProyecto: 'Ver el trabajo de un proyecto',
  consultasResumen: 'Ver el resumen de Consultas',
  detalleReporte: 'Ver el detalle de un reporte',
  eliminarReporte: 'Eliminar un reporte',
  restaurarReporte: 'Restaurar un reporte',
  consultasCotizaciones: 'Ver cotizaciones en Consultas',
  detalleCotizacionConsulta: 'Ver el detalle de una cotización',
  excelCotizacionConsulta: 'Descargar el Excel SAT de una cotización',
  leerFacturaXml: 'Leer el XML de una factura',
  adminProyecto: 'Ver la pestaña Administrativo',
  cierreProyecto: 'Revisar los requisitos de cierre',
  proyectosPorCerrar: 'Ver proyectos listos para cerrar',
  cerrarProyecto: 'Cerrar proyecto',
  facturaEstadoPago: 'Guardar el estado de pago de una factura',
  guardarFacturaAnticipo: 'Subir una factura al proyecto',
  cambiarTcFactura: 'Cambiar el tipo de cambio de una factura',
  quitarFactura: 'Quitar una factura del proyecto',
  anularOrden: 'Anular o pedir anular una orden',
  solicitudesAnulacion: 'Ver solicitudes de anulación',
  resolverAnulacion: 'Autorizar o rechazar una anulación',
  detalleOrden: 'Ver el detalle de una orden',
  getTablero: 'Ver el tablero',
  cobranzaListar: 'Ver las cuentas de Cobranza',
  cobranzaDetalle: 'Abrir una cuenta de Cobranza',
  cobranzaNuevaCuenta: 'Crear una cuenta de Cobranza',
  cobranzaEliminarCuenta: 'Eliminar una cuenta de Cobranza',
  cobranzaGuardarCuenta: 'Guardar cambios de una cuenta',
  cobranzaOTDisponibles: 'Ver órdenes de trabajo disponibles',
  cobranzaReportesDisponibles: 'Ver reportes disponibles para cobrar',
  cobranzaAgregarOT: 'Agregar una orden de trabajo a la cuenta',
  cobranzaQuitarOT: 'Quitar una orden de trabajo de la cuenta',
  cobranzaVincularReportes: 'Agregar reportes a la cuenta',
  cobranzaDesvincularReporte: 'Quitar un reporte de la cuenta',
  cobranzaDescCorta: 'Cambiar la descripción de un reporte cobrado',
  cobranzaMontoReporte: 'Cambiar el monto de un reporte cobrado',
  cobranzaRegistrarPago: 'Registrar un pago',
  cobranzaFacturas: 'Ver las facturas de la cuenta',
  cobranzaLeerFactura: 'Leer el XML de una factura',
  cobranzaSubirFactura: 'Subir una factura a la cuenta',
  cobranzaQuitarFactura: 'Quitar una factura',
  cobranzaAnularPago: 'Anular un pago',
  cobranzaFacturaCandidatas: 'Ver facturas para ligar un pago',
  cobranzaRegistrarPagoRepartido: 'Registrar un pago repartido',
  cobranzaEstadoCuenta: 'Generar el estado de cuenta',
  eventosCalendario: 'Ver el calendario',
  crearEvento: 'Crear un evento en el calendario',
  actualizarEvento: 'Cambiar un evento del calendario',
  eliminarEvento: 'Borrar un evento del calendario',
  vincularSustituto: 'Ligar un material sustituto',
  quitarSustituto: 'Quitar un material sustituto',
  entradasDeMaterialEnProyecto: 'Ver las entradas de material del proyecto',
  registrarDevolucion: 'Registrar una devolución al almacén',
  asignarCodigoMaterial: 'Asignar código a un material',
  polizaListar: 'Ver la lista de pólizas',
  polizaDetalle: 'Abrir una póliza',
  polizaFechas: 'Ver las fechas de una póliza',
  polizaGuardar: 'Guardar una póliza',
  polizaEstatus: 'Cambiar el estatus de una póliza',
  polizaOmitir: 'Omitir un mes de la póliza',
  polizaLeerFactura: 'Leer el XML de la factura de una póliza',
  polizaFacturar: 'Registrar la factura de una póliza',
  avisosEstado: 'Ver la configuración de avisos',
  avisosGuardarConexion: 'Guardar la conexión de Slack',
  avisosPrueba: 'Mandar un aviso de prueba',
  avisosResultado: 'Ver el resultado de la prueba',
  avisosGuardarGrupo: 'Guardar un grupo de avisos',
  avisosActivarGrupo: 'Activar o pausar un grupo de avisos',
  avisosEliminarGrupo: 'Borrar un grupo de avisos',
  avisosMarcarTipo: 'Cambiar los tipos de aviso de un grupo',
  avisosReintentar: 'Reintentar avisos fallidos',
  polizaReportes: 'Ver los reportes de una póliza',
  polizaMarcarReporte: 'Marcar un reporte como cubierto por póliza',
  polizaMarcarMes: 'Marcar los reportes de un mes',
  polizaReportesNacen: 'Cambiar si los reportes nacen cubiertos',
  polizaReporteMensualDetalle: 'Ver el reporte mensual',
  polizaReporteMensualGuardar: 'Guardar el reporte mensual',
  polizaReporteMensualGenerar: 'Generar el reporte mensual',
  polizaReporteMensualMarcarEnviado: 'Marcar el reporte mensual como enviado',
  clienteLogoGuardar: 'Guardar el logo de un cliente',
  solicitarEditarCot: 'Pedir editar una cotización autorizada',
  solicitudesEditarCot: 'Ver solicitudes para editar cotizaciones',
  resolverEditarCot: 'Autorizar o rechazar editar una cotización',
  estadoEdicionCot: 'Revisar si una cotización se puede editar',
  proyectoSinFactura: 'Marcar o desmarcar "Sin factura"',
  contarMargen: 'Contar materiales para aplicar margen',
  getHistorialCostos: 'Ver el historial de costos',
  agregarBloque: 'Agregar un bloque de cotización',
  guardarCotizacion: 'Guardar una cotización (directo)',
  getConfiguracion: 'Ver las condiciones comerciales',
  stockActual: 'Ver la existencia de un material',
  actualizarAccesos: 'Panel viejo de accesos',
  getConsulta: 'Consulta antigua',
  cobranzaVincularReporte: 'Agregar un reporte a la cuenta',
  eventosCliente: 'Ver los eventos de un cliente',
  sustitucionesProyecto: 'Ver las sustituciones del proyecto',
  '/descargar/orden': 'Descargar PDF de orden',
  '/descargar/reporte': 'Descargar PDF de reporte',
  '/descargar/estado-cuenta': 'Descargar estado de cuenta',
  '/descargar/cotizacion': 'Descargar cotización',
  '/descargar/cotizacion-sat': 'Descargar Excel SAT de cotización',
  '/descargar/reporte-mensual': 'Descargar reporte mensual',
  '/pdfs': 'Abrir un PDF guardado'
};

/* Descargas: ruta -> módulo que se pide en Ver. /pdfs se resuelve por el folio del archivo. */
const PERM_DESCARGAS = [
  { re: /^\/descargar\/orden\//, fn: '/descargar/orden', m: ['almacen', 'consultas', 'proyectos'] },
  { re: /^\/descargar\/reporte-mensual\//, fn: '/descargar/reporte-mensual', m: ['polizas'] },
  { re: /^\/descargar\/reporte\//, fn: '/descargar/reporte', m: ['reportes', 'consultas', 'proyectos'] },
  { re: /^\/descargar\/estado-cuenta\//, fn: '/descargar/estado-cuenta', m: ['cobranza'] },
  { re: /^\/descargar\/cotizacion-sat\//, fn: '/descargar/cotizacion-sat', m: ['cotizacion', 'proyectos'] },
  { re: /^\/descargar\/cotizacion\//, fn: '/descargar/cotizacion', m: ['cotizacion', 'proyectos'] }
];
const _PERM_NIV = ['Sin acceso', 'Ver', 'Editar'];
const _PERM_ESP_TXT = { cerrar: 'cerrar proyectos', facturas: 'quitar facturas', cuentas: 'eliminar cuentas de Cobranza', autorizar: 'autorizar solicitudes' };
function _permNomMod(k) { const x = PERM_MODULOS.find(y => y.clave === k); return x ? x.nombre : String(k); }
function _permNomEsp(k) { const x = PERM_ESPECIALES.find(y => y.clave === k); return x ? x.nombre : String(k); }
const _permEscHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* El administrador al que se le piden permisos: la persona activa con 'usuarios', la primera por id (su primer nombre). */
function _permAdminNombre() {
  try {
    const filas = db.prepare("SELECT id, nombre, permisos_v2 FROM personal WHERE COALESCE(estatus,'Activo')='Activo' AND permisos_v2 IS NOT NULL ORDER BY id").all();
    const a = filas.find(r => { const q = _permLee(r.permisos_v2); return q && Array.isArray(q.e) && q.e.includes('usuarios'); });
    const n = a ? String(a.nombre || '').trim().split(/\s+/)[0] : '';
    return n ? n.toUpperCase() : 'EL ADMINISTRADOR';
  } catch (e) { return 'EL ADMINISTRADOR'; }
}
function _permModo() {
  const o = { modo: 'registro', desde: '', por: '' };
  try {
    db.prepare('SELECT clave, valor FROM permisos_config').all().forEach(r => {
      if (r.clave === 'modo') o.modo = r.valor === 'bloqueo' ? 'bloqueo' : 'registro';
      else if (r.clave === 'modo_desde') o.desde = r.valor || '';
      else if (r.clave === 'modo_por') o.por = r.valor || '';
    });
  } catch (e) { /* sin config: registro (nunca bloquea por un error propio) */ }
  return o;
}
/* ¿Le alcanza? info = {m:[módulos], a:'ver'|'editar', e:'<especial>'}.
   Devuelve {ok:true} · {sinV2:true} · {ok:false, falta:'Ver en Almacén' | 'Especial: Cerrar proyectos', msg:'No tienes permiso…'} */
function _permEvalua(u, info) {
  const f = db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(u.id);
  const p = _permLee(f && f.permisos_v2);
  if (!p) return { sinV2: true };
  const e = Array.isArray(p.e) ? p.e : [];
  if (_usrEsAdmin(u) || e.includes('usuarios')) return { ok: true };
  const mods = (info.m || []).filter(k => PERM_CLAVES.includes(k));
  if (mods.length) {
    let mejor = mods[0], nivel = -1;
    mods.forEach(k => { const v = Number(p.m && p.m[k]) || 0; if (v > nivel) { nivel = v; mejor = k; } });
    const pide = info.a === 'editar' ? 2 : 1;
    if (nivel < pide) {
      const nom = _permNomMod(mejor), tiene = _PERM_NIV[Math.max(0, Math.min(2, nivel))];
      return { ok: false, falta: (pide === 2 ? 'Editar' : 'Ver') + ' en ' + nom,
        msg: 'No tienes permiso para ' + (pide === 2 ? 'editar' : 'ver') + ' en ' + nom + ' (tienes "' + tiene + '"). Si lo necesitas, pídeselo a ' + _permAdminNombre() + '.' };
    }
  }
  if (info.e && !e.includes(info.e)) {
    return { ok: false, falta: 'Especial: ' + _permNomEsp(info.e),
      msg: 'No tienes permiso para ' + (_PERM_ESP_TXT[info.e] || _permNomEsp(info.e).toLowerCase()) + '. Si lo necesitas, pídeselo a ' + _permAdminNombre() + '.' };
  }
  return { ok: true };
}
/* Anota (upsert que suma veces). Nunca rompe la función. */
function _permAnota(u, fn, mods, falta, pantalla, modo) {
  try {
    const usr = (db.prepare('SELECT usuario FROM personal WHERE id=?').get(u.id) || {}).usuario || '';
    db.prepare('INSERT INTO permisos_registro(fecha, id_personal, usuario, fn, modulos, falta, pantalla, modo, veces, ultima) VALUES(?,?,?,?,?,?,?,?,1,?) ' +
      'ON CONFLICT(fecha, id_personal, fn, modo) DO UPDATE SET veces = veces + 1, ultima = excluded.ultima, falta = excluded.falta, usuario = excluded.usuario, ' +
      "modulos = excluded.modulos, pantalla = CASE WHEN COALESCE(excluded.pantalla,'') <> '' THEN excluded.pantalla ELSE pantalla END")
      .run(_hoyMx(), String(u.id), String(usr), String(fn).slice(0, 80), (mods || []).join(','), String(falta || ''), String(pantalla || '').slice(0, 40), modo === 'bloqueo' ? 'bloqueo' : 'registro', _ahoraMx());
  } catch (e) { console.error('[permisos-fase2] registro:', e.message); }
}
/* La revisión de cada api.* del mapa (se llama ANTES de la función y de sus guardias). */
function _permRevisa(fn, token) {
  let fallo = '';
  try {
    const q = _permAls.getStore();                     /* seguridad-v1: contexto de ESTA petición */
    if (!q || q.fn !== fn || q.hecho) return;          /* solo la función que pidió la pantalla, una vez */
    q.hecho = true;
    const info = Object.prototype.hasOwnProperty.call(PERM_FN, fn) ? PERM_FN[fn] : null;
    if (!info) return;
    const u = typeof token === 'string' && token ? validarSesion(token) : null;
    if (!u) return;                                     /* sin sesión: la guardia original responde como hoy */
    const ev = _permEvalua(u, info);
    if (ev.ok) return;
    const cfg = _permModo();
    if (ev.sinV2) { _permAnota(u, fn, info.m, 'sin_v2', q.pantalla, cfg.modo); return; }
    _permAnota(u, fn, info.m, ev.falta, q.pantalla, cfg.modo);
    if (cfg.modo === 'bloqueo') fallo = ev.msg;
  } catch (e) { console.error('[permisos-fase2]', fn, e.message); }
  if (fallo) throw new Error(fallo);
}
/* Funciones que no están en el mapa (ninguna pantalla las llama): se anotan, nunca se bloquean. */
function _permSinMapa(fn, token, pantalla) {
  try {
    if (Object.prototype.hasOwnProperty.call(PERM_FN, fn) || PERM_FN_FUERA.has(fn)) return;
    const u = typeof token === 'string' && token ? validarSesion(token) : null;
    if (!u) return;
    _permAnota(u, fn, [], 'sin_mapa', pantalla, _permModo().modo);
  } catch (e) { console.error('[permisos-fase2] sin_mapa:', e.message); }
}
/* Descargas */
function _permRutaDescarga(p) {
  const d = PERM_DESCARGAS.find(x => x.re.test(p));
  if (d) return d;
  if (/^\/pdfs\//.test(p)) {
    let nom = '';
    try { nom = decodeURIComponent(p.slice(6)).split('/').pop().replace(/\.pdf$/i, ''); } catch (e) { nom = ''; }
    if (!nom) return { fn: '/pdfs', m: [] };
    try {
      if (db.prepare('SELECT 1 FROM reportes WHERE folio=?').get(nom)) return { fn: '/pdfs', m: ['reportes', 'consultas', 'proyectos'] };
      if (db.prepare('SELECT 1 FROM entradas WHERE id_orden=? LIMIT 1').get(nom) || db.prepare('SELECT 1 FROM salidas WHERE id_orden=? LIMIT 1').get(nom)) return { fn: '/pdfs', m: ['almacen', 'consultas', 'proyectos'] };
    } catch (e) { /* si no se puede saber, basta la sesión */ }
    return { fn: '/pdfs', m: [] };
  }
  return { fn: p.split('/').slice(0, 3).join('/'), m: [] };
}
/* Devuelve '' si pasa (o si es modo registro); el mensaje si se bloquea. */
function _permRevisaDescarga(u, ruta, pantalla) {
  try {
    const info = { m: ruta.m, a: 'ver' };
    const ev = _permEvalua(u, info);
    if (ev.ok) return '';
    const cfg = _permModo();
    if (ev.sinV2) { _permAnota(u, ruta.fn, ruta.m, 'sin_v2', pantalla, cfg.modo); return ''; }
    _permAnota(u, ruta.fn, ruta.m, ev.falta, pantalla, cfg.modo);
    return cfg.modo === 'bloqueo' ? ev.msg : '';
  } catch (e) { console.error('[permisos-fase2] descarga:', e.message); return ''; }
}
/* Página mínima para las descargas: 'sesion' (reintenta con od_token o pide iniciar sesión) o 'permiso' (403). */
function _permPaginaDoc(tipo, msg) {
  const css = [
    ':root{--naranja:#F98419;--naranja-d:#E0710B;--rojo:#dc2626;--texto:#16191c;--texto-2:#5f6672;--texto-3:#8b929c;--linea:#e6e9ed;--fondo:#f4f6f8;--sup:#ffffff;--s1:0 1px 2px rgba(16,19,22,.05)}',
    '*{box-sizing:border-box;margin:0;padding:0}',
    "body{font-family:'Poppins',system-ui,sans-serif;background:var(--fondo);color:var(--texto);font-size:14px;line-height:1.5;padding:22px;min-height:100vh;display:flex;align-items:center;justify-content:center}",
    '.tarjeta{background:var(--sup);border:1px solid var(--linea);border-radius:12px;box-shadow:var(--s1);max-width:520px;width:100%;padding:22px;text-align:center}',
    '.t{font-weight:800;font-size:15px;margin-bottom:6px}',
    'p{font-size:12.5px;color:var(--texto-2);margin-bottom:12px}',
    '.aviso{margin:0 0 12px;padding:10px 12px;border-radius:10px;font-size:12px;background:rgba(220,38,38,.07);border:1px solid rgba(220,38,38,.3);color:#991b1b}',
    '.btn{display:inline-block;border:none;font-family:inherit;font-weight:700;font-size:12.5px;padding:9px 14px;border-radius:8px;cursor:pointer;text-decoration:none;background:var(--naranja);color:#fff;box-shadow:0 5px 14px rgba(249,132,25,.28)}',
    '.oculto{display:none}'
  ].join('');
  const cab = '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">' +
    '<title>Orange Domotics · Documento</title><link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700;800&display=swap" rel="stylesheet"><style>' + css + '</style></head><body>';
  if (tipo === 'permiso') {
    return cab + '<div class="tarjeta"><div class="t">No se puede abrir este documento</div><div class="aviso">' + _permEscHtml(msg) + '</div>' +
      '<a class="btn" href="/?p=inicio">Ir al sistema</a></div></body></html>';
  }
  const js = [
    '(function(){',
    "  var t = ''; try { t = localStorage.getItem('od_token') || ''; } catch (e) {}",
    '  var u; try { u = new URL(location.href); } catch (e) { u = null; }',
    "  if (t && u && u.searchParams.get('r') !== '1') {",
    "    u.searchParams.set('t', t); u.searchParams.set('r', '1');",
    '    location.replace(u.pathname + u.search + u.hash); return;',
    '  }',
    "  document.getElementById('abriendo').className = 'oculto';",
    "  document.getElementById('pideSesion').className = '';",
    '})();'
  ].join('\n');
  return cab + '<div class="tarjeta"><div id="abriendo"><div class="t">Abriendo documento…</div><p>Un momento.</p></div>' +
    '<div id="pideSesion" class="oculto"><div class="t">Documento del sistema</div><div class="aviso">Para abrir este documento inicia sesión en el sistema.</div>' +
    '<a class="btn" href="/">Iniciar sesión</a></div>' +
    '<noscript><div class="aviso">Para abrir este documento inicia sesión en el sistema.</div><a class="btn" href="/">Iniciar sesión</a></noscript></div>' +
    '<script>' + js + '</script></body></html>';
}

/* Envoltura: cada api.* del mapa revisa permisos ANTES de su propia guardia (que se queda igual). Va al final, por fuera
   de todas las envolturas anteriores (avisos, pólizas, proyecto-sin-factura, Fase 0/1…). Misma firma y misma respuesta. */
Object.keys(PERM_FN).forEach(fn => {
  const base = api[fn];
  if (typeof base !== 'function') { console.error('[permisos-fase2] no existe api.' + fn + ': queda sin candado.'); return; }
  api[fn] = function () { _permRevisa(fn, arguments[0]); return base.apply(this, arguments); };
});

/* Panel "Candado de permisos" (solo el administrador). filtro = {idPersonal, dias: 1 | 7 | 0 (todo)} */
api.permisosCandadoEstado = (token, filtro) => {
  _usrExigeAdmin(token, 'ver el candado de permisos');
  const f = (filtro && typeof filtro === 'object') ? filtro : {};
  const d0 = Number(f.dias);
  const dias = (d0 === 0 || d0 === 1 || d0 === 7) ? d0 : 7;
  const idP = f.idPersonal ? String(f.idPersonal) : '';
  const cfg = _permModo();
  const hoyF = _hoyMx();
  let desdeF = '';
  if (dias === 1) desdeF = hoyF;
  else if (dias === 7) { const x = new Date(hoyF + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - 6); desdeF = x.toISOString().slice(0, 10); }
  const w = ['r.modo = ?'], args = [cfg.modo];
  if (desdeF) { w.push('r.fecha >= ?'); args.push(desdeF); }
  if (idP) { w.push('r.id_personal = ?'); args.push(idP); }
  const filasBD = db.prepare('SELECT r.id_personal, r.fn, r.falta, r.modulos, SUM(r.veces) veces, MAX(r.ultima) ultima, r.pantalla, p.nombre, p.usuario, p.permisos_v2 ' +
    'FROM permisos_registro r LEFT JOIN personal p ON p.id = r.id_personal WHERE ' + w.join(' AND ') +
    ' GROUP BY r.id_personal, r.fn, r.falta ORDER BY ultima DESC').all(...args);
  const nomPantalla = k => {
    if (!k) return '';
    const arch = Object.prototype.hasOwnProperty.call(RUTAS, k) ? RUTAS[k] : k;
    if (arch === 'inicio') return 'Menú';
    const m = PERM_MODULOS.find(x => x.clave === arch);
    return m ? m.nombre : k;
  };
  const filas = [], sinPantalla = [];
  filasBD.forEach(r => {
    const nombre = r.nombre || r.usuario || r.id_personal;
    if (r.falta === 'sin_mapa' || r.falta === 'sin_v2') {
      sinPantalla.push({ fn: r.fn, nombre, idPersonal: r.id_personal, veces: r.veces, falta: r.falta });
      return;
    }
    const q = _permLee(r.permisos_v2);
    let tipo = '', detalle = String(r.falta || ''), otros = '';
    const me = detalle.match(/^(Ver|Editar) en (.+)$/);
    if (me) {
      tipo = me[1]; detalle = 'en ' + me[2];
      const resto = String(r.modulos || '').split(',').filter(Boolean).map(_permNomMod).filter(n => n !== me[2]);
      if (resto.length) otros = 'o ' + tipo + ' en ' + resto.join(' o ');
    } else if (/^Especial: /.test(detalle)) { tipo = 'Especial'; detalle = detalle.slice(10); }
    filas.push({ idPersonal: r.id_personal, nombre, perfil: q ? (q.perfil || '') : '', fn: r.fn,
      descripcion: Object.prototype.hasOwnProperty.call(PERM_DESC, r.fn) ? PERM_DESC[r.fn] : r.fn,
      pantalla: nomPantalla(r.pantalla), falta: r.falta, tipoFalta: tipo, detalleFalta: detalle, otrosFalta: otros,
      veces: r.veces, ultima: r.ultima || '', descarga: /^\//.test(r.fn) });
  });
  const personas = db.prepare('SELECT DISTINCT r.id_personal id, p.nombre FROM permisos_registro r LEFT JOIN personal p ON p.id = r.id_personal WHERE r.modo = ? ORDER BY p.nombre').all(cfg.modo)
    .map(x => ({ id: x.id, nombre: x.nombre || x.id }));
  const cifras = {
    veces: filas.reduce((s, x) => s + (Number(x.veces) || 0), 0),
    personas: new Set(filas.map(x => x.idPersonal)).size,
    acciones: new Set(filas.map(x => x.fn)).size,
    sinPantalla: new Set(sinPantalla.filter(x => x.falta === 'sin_mapa').map(x => x.fn)).size
  };
  return { modo: cfg.modo, desde: cfg.desde, por: cfg.por, hoy: hoyF, dias, idPersonal: idP, cifras, filas, sinPantalla, personas, admin: _permAdminNombre() };
};
/* Cambiar el modo: 'registro' o 'bloqueo' (solo el administrador). Guarda la fecha en que empezó. */
api.permisosCandadoModo = (token, modo) => {
  const u = _usrExigeAdmin(token, 'cambiar el modo del candado');
  if (modo !== 'registro' && modo !== 'bloqueo') throw new Error('Modo no válido: elige registro o bloqueo.');
  const cfg = _permModo();
  if (cfg.modo !== modo || !cfg.desde) {
    const put = db.prepare('INSERT INTO permisos_config(clave, valor) VALUES(?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor');
    db.transaction(() => { put.run('modo', modo); put.run('modo_desde', _hoyMx()); put.run('modo_por', u.nombre || ''); })();
    console.log('[permisos-fase2] modo del candado: ' + modo + ' (' + (u.nombre || u.id) + ')');
  }
  const n = _permModo();
  return { ok: true, modo: n.modo, desde: n.desde };
};
/* ═══ /permisos-fase2-v1 ═══ */

/* menu-oculto-v1: accesos_json se vuelve a calcular UNA vez desde permisos_v2 para que el menú use el permiso Tablero.
   Solo cambia accesos_json cuando el valor calculado es distinto; no toca nivel ni acceso_almacen. */
try {
  const _moFilas = db.prepare('SELECT id, accesos_json, permisos_v2 FROM personal WHERE permisos_v2 IS NOT NULL').all();
  const _moUpd = db.prepare('UPDATE personal SET accesos_json = ? WHERE id = ?');
  let _moN = 0;
  db.transaction(() => {
    _moFilas.forEach(r => {
      const v = _permLee(r.permisos_v2);
      if (!v) return;
      const j = JSON.stringify(_permDeriva(v).accesos);
      if (j !== r.accesos_json) { _moUpd.run(j, r.id); _moN++; }
    });
  })();
  if (_moN) console.log('[menu-oculto] recalculé el menú de ' + _moN + ' persona(s).');
} catch (e) { console.error('[menu-oculto] no pude recalcular accesos:', e.message); }
/* /menu-oculto-v1 */

/* permisos-cierre-v1: las 11 funciones que ninguna pantalla llama también pasan por el candado de la Fase 2.
   Mismo mecanismo que las demás: solo se revisa la función que pidió /api, una vez, y el modo (registro o bloqueo) es el del Candado. */
(function () {
  const extra = {
    guardarCotizacion: { m: ['cotizacion'], a: 'editar' },
    agregarBloque: { m: ['cotizacion'], a: 'editar' },
    getConfiguracion: { m: ['cotizacion'], a: 'ver' },
    getHistorialCostos: { m: ['almacen', 'inventario', 'cotizacion'], a: 'ver' },
    contarMargen: { m: ['almacen', 'inventario'], a: 'ver' },
    stockActual: { m: ['almacen', 'inventario', 'cotizacion', 'proyectos'], a: 'ver' },
    getConsulta: { m: ['consultas'], a: 'ver' },
    eventosCliente: { m: ['calendario', 'clientes'], a: 'ver' },
    sustitucionesProyecto: { m: ['proyectos'], a: 'ver' },
    cobranzaVincularReporte: { m: ['cobranza', 'polizas'], a: 'editar' },
    actualizarAccesos: { m: ['personal'], a: 'editar' }
  };
  Object.keys(extra).forEach(fn => {
    const base = api[fn];
    if (typeof base !== 'function') { console.error('[permisos-cierre] no existe api.' + fn + ': queda sin candado.'); return; }
    if (Object.prototype.hasOwnProperty.call(PERM_FN, fn) || PERM_FN_FUERA.has(fn)) return;
    PERM_FN[fn] = extra[fn];
    api[fn] = function () { _permRevisa(fn, arguments[0]); return base.apply(this, arguments); };
  });
})();
/* /permisos-cierre-v1 */

/* descargas-sesion-v1: ayudas del candado de descargas. La sesión también llega en la cookie od_token (la pone gas-shim.js);
   la página de aviso lleva la dirección completa del servidor en sus botones. */
function _dsCookie(req, nombre) {
  try {
    const partes = String((req && req.headers && req.headers.cookie) || '').split(';');
    for (let i = 0; i < partes.length; i++) {
      const p = partes[i], k = p.indexOf('=');
      if (k < 0) continue;
      if (p.slice(0, k).trim() === nombre) return decodeURIComponent(p.slice(k + 1).trim());
    }
  } catch (e) { /* cookie rara: como si no hubiera */ }
  return '';
}
function _dsBase(req) {
  try {
    const host = String((req && req.get && req.get('host')) || '');
    if (!/^[A-Za-z0-9.\-:\[\]]+$/.test(host)) return '';
    let proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim().toLowerCase();
    if (proto !== 'http' && proto !== 'https') proto = req.protocol === 'https' ? 'https' : 'http';
    return proto + '://' + host;
  } catch (e) { return ''; }
}
function _dsAbsoluta(req, html) {
  const b = _dsBase(req);
  if (!b) return html;
  return String(html).split('href="/?p=inicio"').join('href="' + b + '/?p=inicio"').split('href="/"').join('href="' + b + '/"');
}
/* /descargas-sesion-v1 */

/* cotizacion-lista-moneda-v1: la lista de cotizaciones guardadas también trae la moneda (MXN o USD) */
(function () {
  const _baseLista = api.listarCotizaciones;
  api.listarCotizaciones = function () {
    const r = _baseLista.apply(this, arguments);
    try {
      if (Array.isArray(r) && r.length) {
        const m = {}; db.prepare("SELECT id, COALESCE(moneda,'MXN') moneda FROM cotizaciones").all().forEach(x => { m[x.id] = x.moneda === 'USD' ? 'USD' : 'MXN'; });
        r.forEach(c => { if (c && c.moneda == null) c.moneda = m[c.id] || 'MXN'; });
      }
    } catch (e) { console.error('[cotizacion-lista-moneda]', e.message); }
    return r;
  };
})();
/* /cotizacion-lista-moneda-v1 */

/* seguridad-v1 (costos): el permiso especial "Ver costos y utilidad" se respeta en el SERVIDOR.
   - Quien no lo tiene recibe null en costo, utilidad, margen, impacto y costos de partidas/entradas.
   - El recorte se hace solo en la respuesta que sale al navegador (_costosFiltra, en el despachador /api/:fn):
     las llamadas internas entre funciones api.* siguen viendo los números completos.
   - Al guardar, si un usuario sin el permiso manda el costo vacío o en 0 (porque no lo vio), se conserva el costo
     que ya estaba (o el del catálogo, como haría la pantalla), para que consultar y guardar no borre costos. */
function tienePermisoCostos(usr) {
  try {
    const u = (typeof usr === 'string') ? validarSesion(usr) : usr;
    if (!u || !u.id) return false;
    if (u.nivel === 'Administrador total' || _usrEsAdmin(u)) return true;
    const f = db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(u.id);
    const p = _permLee(f && f.permisos_v2);
    /* sin permisos_v2 todavía: misma regla que la migración (Cotización o Almacén => costos) */
    if (!p) return !!(u.accesos && (u.accesos.cotizacion || u.accesos.almacen));
    const e = Array.isArray(p.e) ? p.e : [];
    return e.includes('costos') || e.includes('usuarios');
  } catch (e) { console.error('[costos-servidor] permiso:', e.message); return false; }
}
function _cNull(o, claves) {
  if (!o || typeof o !== 'object') return;
  claves.forEach(k => { if (Object.prototype.hasOwnProperty.call(o, k)) o[k] = null; });
}
function _cCada(a, claves) { if (Array.isArray(a)) a.forEach(x => _cNull(x, claves)); }
function _cCotizacion(c) {
  _cNull(c, ['costo', 'utilidad', 'utilidadPct', 'margen_pct']);
  if (c && Array.isArray(c.bloques)) c.bloques.forEach(b => _cCada(b && b.partidas, ['costo']));
}
function _cProductos(r) {
  _cCada(r && r.productos, ['costo', 'margenPct']);
  _cNull(r && r.producto, ['costo', 'margenPct']);
}
function _cMeta(m) { _cNull(m, ['costo', 'utilidad', 'utilidadPct', 'costoMaterial', 'costoServicio']); }
function _cProyecto(p) {
  if (!p || typeof p !== 'object') return;
  _cCada(p.cotizaciones, ['costo', 'utilidad']);
  _cCada(p.entradas, ['costo']);
  _cMeta(p.meta);
  _cNull(p.comprado, ['importe']);
}
const _COSTOS_FILTROS = {
  listarCotizaciones: r => _cCada(r, ['costo', 'utilidad', 'utilidadPct']),
  getCotizacion: _cCotizacion, guardarCotizacion: _cCotizacion, crearCotizacion: _cCotizacion, duplicarCotizacion: _cCotizacion,
  getDatosCotizacion: r => { _cCada(r.productos, ['costo']); _cCada(r.materiales, ['costo', 'margenPct']); },
  verCotizacionProyecto: r => _cNull(r, ['costo', 'utilidad']),
  getProyecto: _cProyecto, actualizarProyecto: _cProyecto,
  listarProyectos: r => { if (Array.isArray(r)) r.forEach(p => { _cMeta(p && p.meta); _cNull(p && p.comprado, ['importe']); _cNull(p, ['desfase']); }); },
  comparativoCompras: r => {
    _cCada(r.filas, ['costoCotizado', 'costoReal', 'difUnitario', 'difPct', 'importeCotizado', 'importeReal', 'impactoPrecio', 'pendiente']);
    _cNull(r, ['costoServicio', 'totalCotizado', 'totalReal', 'impactoPrecio', 'impactoPct', 'pendienteComprar', 'adicionalesAparte']);
  },
  getDatosProductos: _cProductos, aplicarMargen: _cProductos, crearProducto: _cProductos, actualizarProducto: _cProductos,
  getHistorialCostos: r => _cCada(r, ['costo']),
  getTablero: r => {
    _cNull(r.cotizaciones, ['utilidadAutorizada', 'utilidadPct']);
    if (r.proyectos) {
      _cNull(r.proyectos, ['impactoPrecio', 'pendienteComprar']);
      _cCada(r.proyectos.filas, ['totalCotizado', 'totalReal', 'impactoPrecio', 'impactoPct', 'pendienteComprar', 'costoServicio']);
    }
    _cNull(r.almacen, ['valorInventario']);
    _cCada(r.recientes && r.recientes.movimientos, ['costo']);
  },
  registrarOrdenEntrada: r => _cCada(r.cambiosDeCosto, ['antes', 'ahora'])
};
/* Se llama desde el despachador con la respuesta YA calculada; solo recorta si el usuario no tiene el permiso. */
function _costosFiltra(fn, token, r) {
  if (r == null || typeof r !== 'object' || !Object.prototype.hasOwnProperty.call(_COSTOS_FILTROS, fn)) return r;
  if (tienePermisoCostos(token)) return r;
  try { _COSTOS_FILTROS[fn](r); } catch (e) { console.error('[costos-servidor]', fn, e.message); }
  return r;
}
/* Guardado: costos que el usuario sin permiso no vio (llegan vacíos o en 0) se conservan. */
(function () {
  const _vacio = v => !(Number(v) > 0);
  const _baseGC = api.guardarCotizacion;
  api.guardarCotizacion = function (token, d) {
    try {
      if (d && typeof d === 'object' && Array.isArray(d.bloques) && !tienePermisoCostos(token)) {
        const prev = d.id ? db.prepare('SELECT id_material, descripcion, costo FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(String(d.id)) : [];
        const porClave = {}, porMat = {};
        prev.forEach(x => {
          const k = (x.id_material || '') + '|' + String(x.descripcion || '').trim().toUpperCase();
          if (!(k in porClave)) porClave[k] = x.costo;
          if (x.id_material && !(x.id_material in porMat)) porMat[x.id_material] = x.costo;
        });
        /* en dólares el catálogo (en pesos) no sirve de respaldo: solo se conserva lo ya guardado */
        const ant = d.id ? db.prepare('SELECT moneda FROM cotizaciones WHERE id=?').get(String(d.id)) : null;
        const usd = !!(d.condiciones && /usd/i.test(String(d.condiciones.codigoMoneda || ''))) || !!(ant && ant.moneda === 'USD');
        d = Object.assign({}, d, { bloques: d.bloques.map(b => Object.assign({}, b, { partidas: ((b && b.partidas) || []).map(p => {
          if (!p || typeof p !== 'object' || !_vacio(p.costo)) return p;
          const k = (p.idMaterial || '') + '|' + String(p.descripcion || '').trim().toUpperCase();
          let c = null;
          if (k in porClave) c = porClave[k];                                   /* la misma partida ya guardada */
          else if (p.idMaterial && !usd) { const m = db.prepare('SELECT costo FROM materiales WHERE id=?').get(p.idMaterial); if (m) c = m.costo; }   /* lo que pone la pantalla */
          if (c == null && p.idMaterial && (p.idMaterial in porMat)) c = porMat[p.idMaterial];   /* respaldo: mismo material en esta cotización */
          return c == null ? p : Object.assign({}, p, { costo: Number(c) || 0 });
        }) })) });
      }
    } catch (e) { console.error('[costos-servidor] guardarCotizacion:', e.message); }
    return _baseGC.apply(this, [token, d].concat(Array.prototype.slice.call(arguments, 2)));
  };
  const _baseAP = api.actualizarProducto;
  api.actualizarProducto = function (token, id, d) {
    try {
      if (d && typeof d === 'object' && !tienePermisoCostos(token)) {
        const m = db.prepare('SELECT costo, margen_pct FROM materiales WHERE id=?').get(id);
        if (m) {
          d = Object.assign({}, d);
          if (numOpc(d.costo) === null) d.costo = m.costo;
          if (numOpc(d.margenPct) === null) d.margenPct = m.margen_pct;
        }
      }
    } catch (e) { console.error('[costos-servidor] actualizarProducto:', e.message); }
    return _baseAP.apply(this, [token, id, d].concat(Array.prototype.slice.call(arguments, 3)));
  };
  const _baseOE = api.registrarOrdenEntrada;
  api.registrarOrdenEntrada = function (token, orden) {
    try {
      if (orden && typeof orden === 'object' && Array.isArray(orden.lineas) && !tienePermisoCostos(token)) {
        orden = Object.assign({}, orden, { lineas: orden.lineas.map(l => {
          if (!l || typeof l !== 'object' || numOpc(l.costo) !== null) return l;
          const m = db.prepare('SELECT costo FROM materiales WHERE id=?').get(l.idMaterial);
          return (m && Number(m.costo) > 0) ? Object.assign({}, l, { costo: Number(m.costo) }) : l;   /* lo que la pantalla prellenaba */
        }) });
      }
    } catch (e) { console.error('[costos-servidor] registrarOrdenEntrada:', e.message); }
    return _baseOE.apply(this, [token, orden].concat(Array.prototype.slice.call(arguments, 2)));
  };
})();
/* /seguridad-v1 (costos) */

/* seguridad-v1 (sesiones): borra las sesiones vencidas al arrancar y cada 6 horas. */
function _limpiarSesionesVencidas() {
  try {
    const r = db.prepare('DELETE FROM sesiones WHERE expira < ?').run(Date.now());
    if (r.changes) console.log('[sesiones] vencidas borradas: ' + r.changes);
  } catch (e) { console.error('[sesiones] limpieza:', e.message); }
}
_limpiarSesionesVencidas();
setInterval(_limpiarSesionesVencidas, 6 * 3600 * 1000).unref();
/* /seguridad-v1 (sesiones) */

app.listen(PORT, () => console.log('Orange Domotics local en http://localhost:' + PORT));
/* aplicar-inventario-servicio */
