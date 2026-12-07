/* aplicar-calendario-monitor.js
 * Usuario "calendario" (monitor) + opción SOLO en Accesos > Calendario.
 *   · SOLO = pantalla completa del calendario, sin edición: solo ampliar el día para ver lo asignado.
 *   · El servidor bloquea todo lo demás a ese usuario (no solo la pantalla).
 *   · Crea el usuario "calendario" si no existe (rol Monitor).
 * Uso:  node aplicar-calendario-monitor.js [carpeta-del-servidor] [--clave=CONTRASEÑA]
 * Idempotente. Si un fragmento no aparece exactamente una vez, ABORTA sin escribir nada. Respaldo .backup-calmon-<sello>.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const args = process.argv.slice(2);
const base = path.resolve(args.find(a => !a.startsWith('--')) || '.');
const claveArg = (args.find(a => a.startsWith('--clave=')) || '').slice(8);
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const cuenta = (t, s) => t.split(s).length - 1;

const CAMBIOS = {
 'server.js': [
  /* 1. El acceso SOLO deja al usuario únicamente con el calendario */
  ["  if (esAdmin && accesos.cobranza === undefined) accesos.cobranza = true;\n",
   "  if (esAdmin && accesos.cobranza === undefined) accesos.cobranza = true;\n" +
   "  /* Monitor de calendario (\"SOLO\"): solo ve el calendario, nada más. */\n" +
   "  if (accesos.calendario === 'solo') accesos = { tablero: true, calendario: 'solo' };\n"],
  /* 2. Candado en el servidor: un monitor solo puede pedir sesión y eventos */
  ["    const args = Array.isArray(req.body) ? req.body : [];\n    res.json(fn.apply(null, args));",
   "    const args = Array.isArray(req.body) ? req.body : [];\n" +
   "    if (!FN_MONITOR.has(req.params.fn) && esMonitor(args)) throw new Error('Este usuario es solo monitor del calendario.');\n" +
   "    res.json(fn.apply(null, args));"],
  ["app.post('/api/:fn', (req, res) => {",
   "/* Usuario monitor (accesos.calendario = 'solo'): únicas funciones permitidas. */\n" +
   "const FN_MONITOR = new Set(['getSesion', 'cerrarSesion', 'eventosCalendario', 'iniciarSesion']);\n" +
   "function esMonitor(args) {\n  try { const t = args[0]; if (typeof t !== 'string') return false; const u = validarSesion(t); return !!(u && u.accesos && u.accesos.calendario === 'solo'); } catch (e) { return false; }\n}\n" +
   "app.post('/api/:fn', (req, res) => {"],
  /* 3. Nombre del técnico en cada evento */
  ["  const cli = nombreMap('clientes');\n  const filas = db.prepare(\n    `SELECT * FROM eventos_calendario WHERE fecha_inicio < ?",
   "  const cli = nombreMap('clientes'), per = nombreMap('personal');\n  const filas = db.prepare(\n    `SELECT * FROM eventos_calendario WHERE fecha_inicio < ?"],
  ["    idCliente: e.id_cliente, cliente: cli[e.id_cliente] || e.id_cliente || '',\n    idTecnico: e.id_tecnico, tecnicos: e.tecnicos || '',",
   "    idCliente: e.id_cliente, cliente: cli[e.id_cliente] || e.id_cliente || '',\n    idTecnico: e.id_tecnico, tecnicoNombre: per[e.id_tecnico] || '', tecnicos: e.tecnicos || '',"]
 ],
 'public/gas-shim.js': [],
 'public/personal.html': [
  ['"opciones": ["Técnico", "Administrativo", "Almacén", "Dirección"]', '"opciones": ["Técnico", "Administrativo", "Almacén", "Dirección", "Monitor"]'],
  ["esc(m.et) + '</label>';\n    });\n    h += '</div>';",
   "esc(m.et) + '</label>';\n" +
   "      if (m.k === 'calendario') {\n" +
   "        h += '<label title=\"Monitor: calendario a pantalla completa, solo lectura. Quita los demás accesos.\" style=\"display:flex;align-items:center;gap:5px;font-size:13px;font-weight:700;cursor:pointer;' +\n" +
   "             'background:var(--naranja-suave,#fff1e3);color:var(--naranja-d,#c2570a);border-radius:8px;padding:5px 10px;border:1px solid var(--naranja,#f98419)\">' +\n" +
   "             '<input type=\"checkbox\" id=\"acc_calendario_solo\" ' + (acc.calendario === 'solo' ? 'checked' : '') + ' onchange=\"cambiaSolo(\\'' + esc(r.id) + '\\')\"> SOLO</label>';\n" +
   "      }\n    });\n    h += '</div>';"],
  ["  acc.tablero = true; /* tablero siempre activo */\n",
   "  acc.tablero = true; /* tablero siempre activo */\n" +
   "  var sl = document.getElementById('acc_calendario_solo');\n" +
   "  if (sl && sl.checked && acc.calendario) acc.calendario = 'solo';\n"],
  ["function cambiaAcceso(idPersonal){",
   "/* SOLO = monitor del calendario: deja marcado únicamente Calendario (y el tablero fijo). */\n" +
   "function cambiaSolo(idPersonal){\n" +
   "  var sl = document.getElementById('acc_calendario_solo');\n" +
   "  if (sl && sl.checked) {\n" +
   "    ['cotizacion','proyectos','almacen','inventario','reportes','consultas','clientes','proveedores','personal','cobranza'].forEach(function(k){\n" +
   "      var el = document.getElementById('acc_' + k); if (el) el.checked = false; });\n" +
   "    var c = document.getElementById('acc_calendario'); if (c) c.checked = true;\n" +
   "  }\n" +
   "  cambiaAcceso(idPersonal);\n}\n" +
   "function cambiaAcceso(idPersonal){"]
 ],
 'public/calendario.html': [
  /* CSS monitor */
  [".cabCal .titulo{font-size:17px;font-weight:700;margin-right:auto}\n</style>",
   ".cabCal .titulo{font-size:17px;font-weight:700;margin-right:auto}\n" +
   "/* ── Modo monitor (acceso SOLO): pantalla completa, solo lectura ── */\n" +
   "#btnSalirMon{display:none}\n" +
   "body.monitor .lateral,body.monitor .hamb,body.monitor .velo{display:none!important}\n" +
   "body.monitor .app{height:100vh;height:100dvh;overflow:hidden}\n" +
   "body.monitor .principal{height:100vh;height:100dvh}\n" +
   "body.monitor .cabecera{padding:8px 20px}\n" +
   "body.monitor .cabecera .btn.pri{display:none}\n" +
   "body.monitor #btnSalirMon{display:inline-flex}\n" +
   "body.monitor .cabCal .titulo{font-size:22px}\n" +
   "body.monitor .leyCal{font-size:13px}\n" +
   "body.monitor .lienzo{padding:8px 14px 12px!important;overflow:hidden;display:flex;flex-direction:column}\n" +
   "body.monitor #cal{flex:1;min-height:0}\n" +
   "body.monitor .fc{height:100%}\n" +
   "body.monitor .fc .fc-toolbar-title{font-size:26px}\n" +
   "body.monitor .fc .fc-button{font-size:14px;padding:7px 14px}\n" +
   "body.monitor .fc .fc-col-header-cell-cushion{font-size:15px;padding:6px}\n" +
   "body.monitor .fc .fc-daygrid-day-number{font-size:16px;font-weight:700;padding:5px 8px}\n" +
   "body.monitor .fc-event{font-size:13.5px!important;cursor:pointer;padding:1px 5px!important;color:#fff!important;font-weight:600}\n" +
   "body.monitor .fc-event *{color:#fff}\n" +
   "body.monitor .fc .fc-daygrid-day{cursor:zoom-in}\n" +
   "body.monitor .fc .fc-daygrid-more-link{font-size:13px;font-weight:700;color:var(--naranja-d,#c2570a)}\n" +
   "body.monitor .fc-list-event{cursor:pointer}\n" +
   ".evM{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n" +
   ".evM .tec{opacity:.92;font-weight:600}\n" +
   ".modalDia{background:var(--sup);border-radius:18px;max-width:960px;width:100%;max-height:92vh;display:flex;flex-direction:column;box-shadow:var(--s3)}\n" +
   ".modalDia .hdr{padding:20px 26px 14px;border-bottom:1px solid var(--linea);display:flex;align-items:center;gap:14px}\n" +
   ".modalDia .hdr h3{margin:0;font-size:26px;font-weight:800;flex:1}\n" +
   ".modalDia .hdr .cnt{font-size:15px;color:var(--texto-2);font-weight:600}\n" +
   ".modalDia .cuerpo{padding:16px 26px 24px;overflow-y:auto;display:grid;gap:12px}\n" +
   ".diaEv{display:grid;grid-template-columns:150px 1fr;gap:18px;border:1px solid var(--linea);border-left:7px solid var(--c,#888);border-radius:12px;padding:14px 18px;background:var(--sup)}\n" +
   ".diaEv .hr{font-size:20px;font-weight:800;line-height:1.2}\n" +
   ".diaEv .hr small{display:block;font-size:12.5px;font-weight:600;color:var(--texto-2);margin-top:3px}\n" +
   ".diaEv .tt{font-size:20px;font-weight:800;line-height:1.25}\n" +
   ".diaEv .meta{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:6px;font-size:16px;color:var(--texto-2)}\n" +
   ".diaEv .meta b{color:var(--texto)}\n" +
   ".diaEv .tipo{display:inline-block;font-size:12.5px;font-weight:700;color:#fff;background:var(--c,#888);border-radius:99px;padding:2px 11px;margin-right:6px;vertical-align:middle}\n" +
   ".diaEv .est{display:inline-block;font-size:12.5px;font-weight:700;border:1px solid var(--linea);border-radius:99px;padding:2px 11px;vertical-align:middle}\n" +
   ".diaEv .nota{margin-top:8px;font-size:15px;color:var(--texto);white-space:pre-wrap}\n" +
   ".diaVacio{padding:40px;text-align:center;color:var(--texto-2);font-size:18px}\n" +
   "@media (max-width:640px){.diaEv{grid-template-columns:1fr}}\n</style>"],
  /* botón salir (solo monitor) */
  ['      <button class="btn pri" onclick="abrirNuevo()">+ Nuevo evento</button>\n    </header>',
   '      <button class="btn pri" onclick="abrirNuevo()">+ Nuevo evento</button>\n      <button class="btn sec" id="btnSalirMon" onclick="salir()">Salir</button>\n    </header>'],
  /* modal del día */
  ["<!-- Modal crear/editar evento -->",
   '<!-- Día ampliado (monitor, solo lectura) -->\n<div class="ovCal oculta" id="ovDia" onclick="if(event.target===this)cierraDia()">\n  <div class="modalDia">\n    <div class="hdr"><h3 id="diaTit">—</h3><span class="cnt" id="diaCnt"></span><button class="btn sec" onclick="cierraDia()">✕ Cerrar</button></div>\n    <div class="cuerpo" id="diaLista"></div>\n  </div>\n</div>\n\n<!-- Modal crear/editar evento -->'],
  /* estado + arranque */
  ["var YO       = null;", "var YO       = null;\nvar MONITOR  = false;   /* acceso SOLO: pantalla completa, sin edición */"],
  ["      var u=res.usuario; YO=u;\n",
   "      var u=res.usuario; YO=u;\n      if(u.accesos&&u.accesos.calendario==='solo'){ MONITOR=true; document.body.classList.add('monitor'); }\n"],
  ["      cargarCatalogos();\n    })\n    .withFailureHandler(expirada)",
   "      if(MONITOR){ $('capa').classList.add('oculta'); iniciarCalendario(); } else cargarCatalogos();\n    })\n    .withFailureHandler(expirada)"],
  ["PERSONAL.filter(function(p){return p.estatus==='Activo';})",
   "PERSONAL.filter(function(p){return p.estatus==='Activo' && String(p.accesosJson||'').indexOf('\"solo\"')<0;})"],
  /* calendario */
  ["    headerToolbar: {\n      left:   'prev,next today',\n      center: 'title',\n      right:  'dayGridMonth,timeGridWeek,listWeek'\n    },\n    buttonText: {today:'Hoy',month:'Mes',week:'Semana',list:'Lista'},\n    height: 'auto',\n    editable: true,\n    selectable: true,",
   "    headerToolbar: {\n      left:   'prev,next today',\n      center: 'title',\n      right:  (MONITOR?'pantalla ':'')+'dayGridMonth,timeGridWeek,listWeek'\n    },\n    customButtons: { pantalla: { text:'⛶ Pantalla completa', click: pantallaCompleta } },\n    buttonText: {today:'Hoy',month:'Mes',week:'Semana',list:'Lista'},\n    height: MONITOR ? '100%' : 'auto',\n    dayMaxEvents: MONITOR ? true : false,\n    eventDisplay: MONITOR ? 'block' : 'auto',\n    moreLinkText: function(n){ return '+'+n+' más'; },\n    moreLinkClick: function(a){ if(MONITOR){ verDia(a.date); return 'none'; } return 'popover'; },\n    eventContent: function(a){\n      if(!MONITOR) return undefined;\n      var p=a.event.extendedProps||{}, t=p.tecnicoNombre||p.tecnicos||'';\n      return { html:'<div class=\"evM\">'+(a.timeText?'<b>'+esc(a.timeText)+'</b> ':'')+esc(a.event.title)+(t?' · <span class=\"tec\">'+esc(t)+'</span>':'')+'</div>' };\n    },\n    editable: !MONITOR,\n    selectable: !MONITOR,"],
  ["    dateClick: function(info){ abrirNuevo(info.dateStr); },\n    eventClick: function(info){ abrirEditar(info.event); },",
   "    dateClick: function(info){ if(MONITOR){ verDia(info.date); return; } abrirNuevo(info.dateStr); },\n    eventClick: function(info){ if(MONITOR){ verDia(info.event.start); return; } abrirEditar(info.event); },"],
  ["  CAL.render();\n}\n",
   "  CAL.render();\n  if(MONITOR){ setInterval(function(){ CAL.refetchEvents(); }, 120000); }   /* el monitor se actualiza solo */\n}\n\n" +
   "/* ── Monitor: día ampliado, solo lectura ── */\n" +
   "function pantallaCompleta(){\n  try{ var d=document.documentElement; if(document.fullscreenElement){ document.exitFullscreen(); } else if(d.requestFullscreen){ d.requestFullscreen(); } }catch(e){}\n}\n" +
   "function hh(d){ return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }\n" +
   "function verDia(fecha){\n" +
   "  var d0=new Date(fecha); d0=new Date(d0.getFullYear(),d0.getMonth(),d0.getDate());\n" +
   "  var d1=new Date(d0.getFullYear(),d0.getMonth(),d0.getDate()+1);\n" +
   "  var evs=CAL.getEvents().filter(function(e){ var s=e.start, f=e.end||e.start; return s<d1 && (f>d0 || (+f===+s && s>=d0)); })\n" +
   "    .sort(function(a,b){ return a.start-b.start; });\n" +
   "  var tt=d0.toLocaleDateString('es-MX',{weekday:'long',day:'numeric',month:'long',year:'numeric'}); $('diaTit').textContent=tt.charAt(0).toUpperCase()+tt.slice(1);\n" +
   "  $('diaCnt').textContent=evs.length+(evs.length===1?' actividad':' actividades');\n" +
   "  $('diaLista').innerHTML=evs.length?evs.map(function(e){\n" +
   "    var p=e.extendedProps||{}, c=COLORES[p.tipo]||'#888', t=p.tecnicoNombre||p.tecnicos||'', f=e.end||e.start;\n" +
   "    var hr=e.allDay?'Todo el día':hh(e.start)+(+f!==+e.start?' – '+hh(f):'');\n" +
   "    return '<div class=\"diaEv\" style=\"--c:'+c+'\"><div class=\"hr\">'+esc(hr)+'</div><div>'+\n" +
   "      '<div class=\"tt\"><span class=\"tipo\">'+esc(p.tipo||'')+'</span>'+esc(e.title)+' <span class=\"est\">'+esc(p.estatus||'')+'</span></div>'+\n" +
   "      '<div class=\"meta\">'+(t?'<span>Técnico: <b>'+esc(t)+'</b></span>':'<span>Técnico: <b>sin asignar</b></span>')+(p.cliente?'<span>Cliente: <b>'+esc(p.cliente)+'</b></span>':'')+'</div>'+\n" +
   "      (p.descripcion?'<div class=\"nota\">'+esc(p.descripcion)+'</div>':'')+'</div></div>';\n" +
   "  }).join(''):'<div class=\"diaVacio\">No hay nada programado este día.</div>';\n" +
   "  $('ovDia').classList.remove('oculta');\n}\n" +
   "function cierraDia(){ $('ovDia').classList.add('oculta'); }\n" +
   "document.addEventListener('keydown',function(e){ if(e.key==='Escape') cierraDia(); });\n"]
 ]
};

/* ── 1) leer todo y validar ANTES de escribir ── */
const nuevos = {}, errores = [];
for (const rel of Object.keys(CAMBIOS)) {
  const ruta = path.join(base, rel);
  if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
  let t = fs.readFileSync(ruta, 'utf8');
  if (t.includes('aplicar-calendario-monitor */') || t.includes('<!-- aplicar-calendario-monitor -->')) { nuevos[rel] = null; continue; }
  for (const [a, b] of CAMBIOS[rel]) {
    const n = cuenta(t, a);
    if (n !== 1) { errores.push('en ' + rel + ' el fragmento aparece ' + n + ' veces (debe ser 1):\n    ' + a.slice(0, 140).replace(/\n/g, '\n    ')); continue; }
    t = t.replace(a, () => b);
  }
  if (errores.length) continue;
  if (rel === 'public/gas-shim.js') t += "\n/* aplicar-calendario-monitor */\n(function(){ var f = window.fetch; if (!f) return; window.fetch = function(u){ var p = f.apply(this, arguments); try { if (String(u).indexOf('/api/getSesion') >= 0) { p.then(function(r){ r.clone().json().then(function(j){ if (j && j.usuario && j.usuario.accesos && j.usuario.accesos.calendario === 'solo' && new URLSearchParams(location.search).get('p') !== 'calendario') location.replace('/?p=calendario'); }).catch(function(){}); }).catch(function(){}); } } catch (e) {} return p; }; })();\n";
  else if (rel === 'server.js') t = t.replace('const FN_MONITOR', '/* aplicar-calendario-monitor */\nconst FN_MONITOR');
  else if (rel.endsWith('.html')) t = t.replace('</body>', '<!-- aplicar-calendario-monitor -->\n</body>');
  if (rel.endsWith('.js')) { try { new vm.Script(t, { filename: rel }); } catch (e) { console.error('ABORTO: sintaxis en ' + rel + ': ' + e.message); process.exit(1); } }
  else {
    const m = [...t.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(x => x[1]).join('\n;\n');
    try { new vm.Script(m, { filename: rel }); } catch (e) { console.error('ABORTO: sintaxis en ' + rel + ': ' + e.message); process.exit(1); }
  }
  nuevos[rel] = t;
}
if (errores.length) { console.error('ABORTO (no se escribió nada):\n- ' + errores.join('\n- ')); process.exit(1); }
/* ── 2) respaldo + escribir ── */
for (const rel of Object.keys(nuevos)) {
  const ruta = path.join(base, rel);
  if (nuevos[rel] === null) { console.log('sin cambios (ya aplicado): ' + rel); continue; }
  fs.copyFileSync(ruta, ruta + '.backup-calmon-' + sello);
  fs.writeFileSync(ruta, nuevos[rel], 'utf8');
  console.log('cambios: ' + rel + '   (respaldo .backup-calmon-' + sello + ')');
}

/* ── 3) usuario "calendario" ── */
try {
  const { db, siguienteId } = require(path.join(base, 'db.js'));
  const bcrypt = require(path.join(base, 'node_modules', 'bcryptjs'));
  const accesos = JSON.stringify({ tablero: true, calendario: 'solo' });
  const ya = db.prepare("SELECT id FROM personal WHERE lower(usuario)='calendario'").get();
  if (ya) {
    db.prepare('UPDATE personal SET accesos_json=?, rol=?, nivel=? WHERE id=?').run(accesos, 'Monitor', 'Solo reportes', ya.id);
    console.log('usuario "calendario" ya existía (' + ya.id + '): lo dejé como monitor (SOLO). Contraseña sin cambios.');
  } else {
    const clave = claveArg || require('crypto').randomBytes(6).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 8) + '7';
    const id = siguienteId('usuario');
    db.prepare('INSERT INTO personal(id,nombre,rol,nivel,usuario,telefono,acceso_almacen,estatus,fecha_alta,contrasena,accesos_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, 'Calendario', 'Monitor', 'Solo reportes', 'calendario', '', 'No', 'Activo', new Date().toISOString().slice(0, 10), bcrypt.hashSync(clave, 10), accesos);
    console.log('usuario creado: calendario  (' + id + ')\nCONTRASEÑA: ' + clave + '   ← anótala; la puedes cambiar en Personal > Editar');
  }
  db.close();
} catch (e) { console.error('No pude crear el usuario: ' + e.message + '\nLas pantallas SÍ se actualizaron; créalo desde Personal con rol Monitor y marca Calendario > SOLO.'); }
console.log('\nListo. Reinicia: pm2 restart orange');
