/* modules/calendario.js — calendario de eventos
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db } = require('../db');
const { hoy } = require('../lib/fechas');
const { exigir } = require('../lib/sesion');
const { nombreMap } = require('../lib/nombres');

module.exports = function cargar(ctx) {
  const { api } = ctx;

  /* ═══════ TABLA DE EVENTOS CALENDARIO ═══════════════════════════════ */
  db.exec(`CREATE TABLE IF NOT EXISTS eventos_calendario(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT, tipo TEXT, id_cliente TEXT, id_tecnico TEXT, tecnicos TEXT,
  fecha_inicio TEXT, fecha_fin TEXT, todo_dia INTEGER DEFAULT 0,
  descripcion TEXT, estatus TEXT DEFAULT 'Agendado',
  creado_por TEXT, fecha_alta TEXT)`);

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
};
