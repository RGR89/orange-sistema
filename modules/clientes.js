/* modules/clientes.js — clientes, direcciones y proveedores (con avisos de duplicados y uso antes de borrar)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db, siguienteId } = require('../db');
const { hoy } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api } = ctx;
  Object.assign(ctx, { direccionesMapa, clienteIgual, usoDe });   /* funciones (declaradas abajo) */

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
};
