/* Agrega "Fecha de instalación" junto al horario del reporte técnico.
 * Edita IN SITU los archivos que ya están en el servidor (no los reemplaza),
 * así no pisa cambios hechos directamente allá. Es idempotente y, si una
 * pieza no se encuentra o aparece más de una vez, NO escribe nada.
 *
 *   node aplicar-fecha-instalacion.js [carpeta-del-servidor]   (por defecto: .)
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');

const CAMBIOS = {
  'db.js': [
    ["['hora_fin', 'TEXT'],\n               ['id_proyecto', 'TEXT']],",
     "['hora_fin', 'TEXT'],\n               ['id_proyecto', 'TEXT'], ['fecha_instalacion', 'TEXT']],"]
  ],
  'server.js': [
    ["descripcion,estatus,url_pdf,link_fotos,hora_inicio,hora_fin,id_proyecto)\n              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)",
     "descripcion,estatus,url_pdf,link_fotos,hora_inicio,hora_fin,id_proyecto,fecha_instalacion)\n              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)"],
    ["datos.horaInicio || '', datos.horaFin || '', datos.idProyecto || '');",
     "datos.horaInicio || '', datos.horaFin || '', datos.idProyecto || '',\n         /^\\d{4}-\\d{2}-\\d{2}$/.test(String(datos.fechaInstalacion || '')) ? datos.fechaInstalacion : '');"],
    ["horaInicio: r.hora_inicio || '', horaFin: r.hora_fin || '',\n    minutos:",
     "horaInicio: r.hora_inicio || '', horaFin: r.hora_fin || '',\n    fechaInstalacion: r.fecha_instalacion || '',\n    minutos:"]
  ],
  'public/reportes.html': [
    ['<div><label>Hora de salida</label><input id="hFin" type="time" onchange="pintaHoras()"></div>',
     '<div><label>Hora de salida</label><input id="hFin" type="time" onchange="pintaHoras()"></div>\n                <div><label>Fecha de instalaci&oacute;n</label><input id="fInst" type="date"></div>'],
    ["  pintaHoras();\n  render();\n  $('overlay').classList.add('hide');",
     "  if (!$('fInst').value) $('fInst').value = hoyLocal();\n  pintaHoras();\n  render();\n  $('overlay').classList.add('hide');"],
    ["/* ── Horas ── */\n",
     "/* ── Fecha de instalación (por omisión hoy, hora LOCAL, no UTC) ── */\nfunction hoyLocal(){ var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth()+1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }\n\n/* ── Horas ── */\n"],
    ["    horaFin: $('hFin').value,\n",
     "    horaFin: $('hFin').value,\n    fechaInstalacion: $('fInst').value,\n"],
    ["$('desc').value = ''; $('hIni').value = ''; $('hFin').value = '';",
     "$('desc').value = ''; $('hIni').value = ''; $('hFin').value = ''; $('fInst').value = hoyLocal();"]
  ],
  'public/consultas.html': [
    ["    '<dt>Técnico</dt><dd>' + esc(r.tecnico) + '</dd>' +\n    '<dt>Dirección</dt>",
     "    '<dt>Técnico</dt><dd>' + esc(r.tecnico) + '</dd>' +\n    (r.fechaInstalacion ? '<dt>Fecha de instalación</dt><dd>' + esc(dia(r.fechaInstalacion)) + '</dd>' : '') +\n    '<dt>Dirección</dt>"]
  ],
  'pdf-reporte.js': [
    ['filaDatos("Tipo de trabajo", rep.tipo_trabajo, null, null);',
     'filaDatos("Tipo de trabajo", rep.tipo_trabajo, rep.fecha_instalacion ? "Fecha instalación" : null, rep.fecha_instalacion);']
  ]
};

const cuenta = (t, s) => t.split(s).length - 1;
const plan = [];
for (const [rel, pares] of Object.entries(CAMBIOS)) {
  const ruta = path.join(base, rel);
  if (!fs.existsSync(ruta)) { console.error('FALTA el archivo ' + ruta); process.exit(1); }
  let t = fs.readFileSync(ruta, 'utf8'), huboCambio = false;
  const crlf = t.includes('\r\n');
  if (crlf) t = t.replace(/\r\n/g, '\n');
  for (const [viejo, nuevo] of pares) {
    if (t.includes(nuevo)) continue;                       // ya aplicado
    const n = cuenta(t, viejo);
    if (n !== 1) { console.error(`ABORTO: en ${rel} el fragmento aparece ${n} veces (debe ser 1):\n${viejo}`); process.exit(1); }
    t = t.replace(viejo, () => nuevo); huboCambio = true;
  }
  plan.push([ruta, crlf ? t.replace(/\n/g, '\r\n') : t, huboCambio]);
}
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
for (const [ruta, texto, hubo] of plan) {
  if (!hubo) { console.log('sin cambios (ya aplicado): ' + ruta); continue; }
  fs.copyFileSync(ruta, ruta + '.backup-fechainst-' + sello);
  fs.writeFileSync(ruta, texto);
  console.log('parchado: ' + ruta);
}
