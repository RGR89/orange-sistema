/* lib/fechas.js — fechas y horas en hora de la Ciudad de México
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. */

/* fecha-mexico-v1: fechas y horas en hora de la Ciudad de México (no en UTC) */
const _hoyMx = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const _ahoraMx = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 16);
const hoy = () => _hoyMx();

module.exports = { _hoyMx, _ahoraMx, hoy };
