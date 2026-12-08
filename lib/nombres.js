/* lib/nombres.js — nombreMap(tabla): mapa id → nombre de una tabla
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. */
const { db } = require('../db');

function nombreMap(table) { const m = {}; db.prepare(`SELECT id,nombre FROM ${table}`).all().forEach(r => m[r.id] = r.nombre); return m; }

module.exports = { nombreMap };
