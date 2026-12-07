/* aplicar-cotizacion-autorizada-bloqueo.js  (marca: cot-editar-autorizada-v1)
   Va DESPUÉS de: cot-eliminar-autorizacion-v1 (solicitudesEliminarCot/resolverEliminarCot), proyecto-adicional-v1,
                  cotizacion-refrescar-pdf-v1, avisos-slack (avisos-v2: avisar, _avPesos, envoltura de guardarCotizacion
                  y cambiarEstatusCotizacion) y polizas-e2a-v1. Se inserta antes de app.listen, así envuelve a las ya envueltas.
   QUÉ HACE (en español, para Rodolfo):
     1) Una cotización AUTORIZADA queda en solo lectura. El administrador (permiso Personal) la edita directo; al guardar
        se avisa por Slack (tipo "solicitud") con el total anterior y el nuevo, y queda en la bitácora cotizacion_ediciones.
     2) Los demás usuarios piden "Solicitar edición" con motivo; el administrador la autoriza o rechaza desde la misma
        bandeja roja de la lista de cotizaciones (junto a las de eliminar). Con la autorización se puede guardar UNA vez
        y la cotización se vuelve a bloquear.
     3) Un usuario que no es administrador ya no puede sacar una cotización de "Autorizada" (cambiar su estatus).
     4) Pantalla Cotización: tarjeta de Estatus con los estados de la maqueta aprobada, cajas en solo lectura, botones de
        partidas/bloques y Guardar deshabilitados; bandeja del administrador con confirmación dentro de la fila (sin ventanitas).
   Toca: server.js y public/cotizacion.html (respaldos *.backup-cot-editar-autorizada-<sello>). Aborta sin escribir si algo no coincide.
   Nuevo en server.js: tabla cotizacion_ediciones (+ índice), api.solicitarEditarCot, api.solicitudesEditarCot,
     api.resolverEditarCot, api.estadoEdicionCot; envuelve api.guardarCotizacion y api.cambiarEstatusCotizacion;
     agrega solicitarEditarCot a MAYUS_AL_GUARDAR (el motivo se guarda en MAYÚSCULAS).
   Uso (en /root/orange-local):  node aplicar-cotizacion-autorizada-bloqueo.js --simular
                                 node aplicar-cotizacion-autorizada-bloqueo.js ; pm2 restart orange   (luego Ctrl+F5)
   Reversa: copiar los *.backup-cot-editar-autorizada-<sello> sobre los originales y pm2 restart orange.
            (La tabla cotizacion_ediciones se queda en la BD; no estorba.) */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'cot-editar-autorizada-v1', TAG = 'cot-editar-autorizada';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js'), HTM = path.join(DIR, 'public', 'cotizacion.html');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
for (const f of [SRV, HTM]) if (!fs.existsSync(f)) fallo('No encuentro ' + f + '.');
let srv = fs.readFileSync(SRV, 'utf8'), htm = fs.readFileSync(HTM, 'utf8');

/* ── idempotencia: todos marcados = nada que hacer; mezcla = estados distintos ── */
const marcados = [srv, htm].map(t => t.includes(MARCA));
if (marcados.every(Boolean)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.some(Boolean)) fallo('Los archivos no están en el mismo estado (uno ya tiene ' + MARCA + ' y otro no).');

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) {
  const n = veces(t, s);
  if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.');
}

/* ══════════════════════ SERVIDOR ══════════════════════
   OJO: dentro de String.raw no hay comillas invertidas ni "dólar-llave". */
const SRV_SNIPPET = String.raw`/* ═══════════ cot-editar-autorizada-v1: COTIZACIÓN AUTORIZADA = SOLO LECTURA ═══════════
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

`;

/* ══════════════════════ PANTALLA cotizacion.html ══════════════════════ */
const HTML_SNIPPET = String.raw`<!-- cot-editar-autorizada-v1 -->
<style>
  /* cot-editar-autorizada-v1: partidas de una cotización autorizada se ven como texto */
  .edc-bloq #bloques td input[readonly],.edc-bloq #bloques td input[readonly]:focus{background:transparent;border-color:transparent;color:var(--texto-2);box-shadow:none}
  .edc-bloq #bloques td select:disabled{background-color:transparent;border-color:transparent;color:var(--texto-2);background-image:none;cursor:default;opacity:1}
  .edc-bloq #bloques .bcab .bn{pointer-events:none;cursor:default}
</style>
<script>
/* cot-editar-autorizada-v1: cotización autorizada en solo lectura + solicitud de edición + bandeja del administrador */
var COT_BLOQ = false;
(function(){
  var EDC_ULT = null, EDC_SEQ = 0, SOLS = [], SOLEST = {};
  var CH = 'font-size:11px;color:var(--texto-3);margin-top:8px';
  var P_AUT = '<span class="pill ok">Autorizada</span>';
  var P_BLOQ = ' <span class="pill info">🔒 Solo lectura</span>';
  var BTN_SOL = '<div style="margin-top:10px"><button class="btn sec mini" type="button" onclick="edcPideForm()">Solicitar edición</button></div>';
  function caja(){ return document.getElementById('edcCaja'); }
  function todos(sel){ return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function msgDe(e){ return e && e.message ? e.message : String(e); }
  function fechaMx(s){ var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : String(s || ''); }

  /* ── Tarjeta de Estatus (estados de la maqueta) ── */
  function htmlEstado(e){
    if (!e) return P_AUT + P_BLOQ;
    if (e.esAdmin) return P_AUT + '<div style="' + CH + '">Autorizada. Como administrador puedes editarla; al guardar se avisa por Slack con el total anterior y el nuevo, y queda registrado.</div>';
    var u = e.ultima;
    if (u && u.estatus === 'Pendiente')
      return P_AUT + ' <span class="pill ojo">Edición pendiente</span><div style="' + CH + '">Pediste editarla el ' + esc(fechaMx(u.fecha)) + ': “' + esc(u.motivo) + '”. Cuando el administrador responda, lo verás aquí al abrir la cotización.</div>';
    if (u && u.estatus === 'Autorizada')
      return P_AUT + ' <span class="pill ok">✏️ Edición autorizada</span><div style="' + CH + '">' + esc(u.resueltaPor || 'El administrador') + ' autorizó un cambio. Puedes editar y <b>guardar una vez</b>; al guardar se vuelve a bloquear. El proyecto y la cobranza toman los cambios.</div>';
    if (u && u.estatus === 'Rechazada')
      return P_AUT + P_BLOQ + '<div style="' + CH + ';color:var(--rojo)">El administrador rechazó tu solicitud de edición del ' + esc(fechaMx(u.fecha)) + '.</div>' + BTN_SOL;
    return P_AUT + P_BLOQ + '<div style="' + CH + '">Está autorizada; no se puede modificar. Si necesitas cambiarla, pide autorización al administrador.</div>' + BTN_SOL;
  }
  function pinta(extra){ var c = caja(); if (c) c.innerHTML = htmlEstado(EDC_ULT) + (extra || ''); }

  /* ── Solo lectura: marca lo que bloquea para poder soltar exactamente eso ── */
  function marca(el, prop){
    if (!el || el[prop]) return;
    el[prop] = true; el.setAttribute(prop === 'readOnly' ? 'data-edc-ro' : 'data-edc-dis', '1');
  }
  function edcAplica(){
    var on = !!COT_BLOQ;
    if (document.body) document.body.classList.toggle('edc-bloq', on);
    if (!on) {
      todos('[data-edc-ro]').forEach(function(el){ el.readOnly = false; el.removeAttribute('data-edc-ro'); });
      todos('[data-edc-dis]').forEach(function(el){ el.disabled = false; el.removeAttribute('data-edc-dis'); });
      return;
    }
    ['cliBuscar', 'atencion', 'ciudad', 'desc', 'tc', 'nombreBloque', 'notas'].forEach(function(i){ marca(document.getElementById(i), 'readOnly'); });
    marca(document.getElementById('moneda'), 'disabled');
    todos('#condForma input, #condForma textarea, #bloques input, #bloques textarea').forEach(function(el){ marca(el, 'readOnly'); });
    todos('#bloques select, #bloques button').forEach(function(el){ marca(el, 'disabled'); });
    todos('button[onclick^="addBloque"], button[onclick^="guardar("], button[onclick^="condPred(false"]').forEach(function(el){ marca(el, 'disabled'); });
    var rs = document.getElementById('cliRes'); if (rs) rs.style.display = 'none';
  }
  window.edcAplica = edcAplica;

  /* ── Consulta al servidor si este usuario puede editar ── */
  function consulta(){
    var id = COT_ID, seq = ++EDC_SEQ;
    if (!id) return;
    google.script.run.withSuccessHandler(function(e){
      if (seq !== EDC_SEQ || COT_ID !== id || ESTATUS !== 'Autorizada') return;
      e = e || {};
      if (e.estatus && e.estatus !== 'Autorizada') { COT_BLOQ = false; edcAplica(); window.pintaEstatus(e.estatus); return; }
      EDC_ULT = e; COT_BLOQ = !!e.bloqueada; edcAplica(); pinta();
    }).withFailureHandler(function(er){
      if (seq !== EDC_SEQ || COT_ID !== id) return;
      EDC_ULT = { esAdmin: !!ES_ADMIN, bloqueada: !ES_ADMIN, ultima: null };
      COT_BLOQ = !ES_ADMIN; edcAplica();
      pinta('<div style="font-size:11px;color:var(--rojo);margin-top:6px">No pude consultar el permiso de edición: ' + esc(msgDe(er)) + '</div>');
    }).estadoEdicionCot(TOKEN, id);
  }

  var _pe0 = window.pintaEstatus;
  window.pintaEstatus = function(est){
    var r = _pe0.apply(this, arguments);
    try {
      EDC_SEQ++;
      if (est === 'Autorizada' && COT_ID) {
        EDC_ULT = ES_ADMIN ? { esAdmin: true } : null;
        COT_BLOQ = !ES_ADMIN;
        var bar = document.getElementById('estatusBar');
        if (bar) bar.innerHTML = '<div id="edcCaja">' + htmlEstado(EDC_ULT) + '</div>';
        edcAplica();
        consulta();
      } else {
        EDC_ULT = null; COT_BLOQ = false; edcAplica();
      }
    } catch (x) { if (window.console) console.error('[cot-editar-autorizada]', x); }
    return r;
  };

  /* ── Formulario de solicitud dentro de la tarjeta ── */
  window.edcPideForm = function(){
    var c = caja(); if (!c) return;
    c.innerHTML = P_AUT + P_BLOQ + '<div style="margin-top:10px"><label>Motivo del cambio</label><textarea id="edcMotivo"></textarea>' +
      '<div id="edcErr" style="font-size:11.5px;color:var(--rojo);margin-top:6px;display:none"></div>' +
      '<div style="display:flex;gap:6px;margin-top:8px"><button class="btn pri mini" type="button" id="edcEnviar" onclick="edcEnvia()">Enviar solicitud</button>' +
      '<button class="btn sec mini" type="button" id="edcCancelar" onclick="edcCancela()">Cancelar</button></div></div>';
    var t = document.getElementById('edcMotivo'); if (t) t.focus();
  };
  window.edcCancela = function(){ pinta(); };
  window.edcEnvia = function(){
    var t = document.getElementById('edcMotivo'), err = document.getElementById('edcErr');
    var b1 = document.getElementById('edcEnviar'), b2 = document.getElementById('edcCancelar');
    function muestra(m){ if (err) { err.textContent = m || ''; err.style.display = m ? 'block' : 'none'; } }
    function botones(on){ if (b1) b1.disabled = !on; if (b2) b2.disabled = !on; }
    var motivo = t ? String(t.value || '').trim().toUpperCase() : '';
    if (!motivo) { muestra('Escribe el motivo del cambio.'); if (t) t.focus(); return; }
    var id = COT_ID; if (!id) return;
    muestra(''); botones(false);
    google.script.run.withSuccessHandler(function(){ if (COT_ID === id) consulta(); })
      .withFailureHandler(function(e){ botones(true); muestra(msgDe(e)); })
      .solicitarEditarCot(TOKEN, id, motivo);
  };

  /* ── Guardar: si está bloqueada no se manda nada y se avisa en la tarjeta ── */
  var _g0 = window.guardar;
  window.guardar = function(){
    if (COT_BLOQ) {
      var c = caja();
      if (c) {
        var m = document.getElementById('edcMsg');
        if (!m) { c.insertAdjacentHTML('beforeend', '<div id="edcMsg" style="font-size:11px;color:var(--rojo);margin-top:8px"></div>'); m = document.getElementById('edcMsg'); }
        if (m) m.textContent = 'La cotización ' + (COT_ID || '') + ' está AUTORIZADA y no se puede modificar. Usa "Solicitar edición" para pedir autorización al administrador.';
        try { c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (x) {}
      }
      return;
    }
    return _g0.apply(this, arguments);
  };
  /* Tras cada render (y al repintar condiciones) se vuelve a poner el solo lectura */
  var _r0 = window.render;
  window.render = function(){ var r = _r0.apply(this, arguments); try { if (COT_BLOQ) edcAplica(); } catch (x) {} return r; };
  var _pc0 = window.pintaCond;
  if (typeof _pc0 === 'function') window.pintaCond = function(){ var r = _pc0.apply(this, arguments); try { if (COT_BLOQ) edcAplica(); } catch (x) {} return r; };

  /* ── Bandeja del administrador: editar + eliminar en una sola caja; confirmación dentro de la fila ── */
  function filaSol(s, i){
    var st = SOLEST[i] || {};
    var h = '<div style="margin-top:8px;font-size:12.5px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:220px">' +
      (s.tipo === 'editar' ? '<span class="pill info">Editar</span> ' : '<span class="pill mal">Eliminar</span> ') +
      '<b>' + esc(s.cotizacion) + '</b> · ' + esc(s.cliente) + ' · ' + fmt.format(s.total || 0) + (s.estatusCot === 'Autorizada' ? ' · <b style="color:var(--rojo)">AUTORIZADA</b>' : '') +
      '<div style="color:var(--texto-3);font-size:11.5px">' + esc(s.solicita) + ' · ' + esc(fechaMx(s.fecha)) + ' — “' + esc(s.motivo) + '”</div></div>';
    if (st.aviso) {
      h += '<span style="font-size:12px;font-weight:600">' + esc(st.aviso) + '</span><button class="btn sec mini" type="button" onclick="edcSolListo()">Entendido</button>';
    } else if (st.pide) {
      var dis = st.enviando ? ' disabled' : '';
      var preg = st.ap ? (s.tipo === 'editar' ? '¿Autorizar la edición?' : '¿Autorizar? La cotización se cancelará (se puede restaurar).') : '¿Rechazar la solicitud?';
      h += '<span style="font-size:12px;font-weight:600">' + esc(preg) + '</span>' +
        (st.ap ? '<button class="btn verde mini" type="button"' + dis + ' onclick="edcSolSi(' + i + ')">Sí, autorizar</button>'
               : '<button class="btn sec mini" type="button" style="color:var(--rojo)"' + dis + ' onclick="edcSolSi(' + i + ')">Sí, rechazar</button>') +
        '<button class="btn sec mini" type="button"' + dis + ' onclick="edcSolNo(' + i + ')">No</button>';
    } else {
      h += '<button class="btn sec mini" type="button" onclick="edcSolPide(' + i + ',true)">Autorizar</button>' +
           '<button class="btn sec mini" type="button" onclick="edcSolPide(' + i + ',false)">Rechazar</button>';
    }
    if (st.err) h += '<div style="flex-basis:100%;font-size:11.5px;color:var(--rojo)">' + esc(st.err) + '</div>';
    return h + '</div>';
  }
  function pintaSol(){
    var d = document.getElementById('lSol'); if (!d) return;
    if (!SOLS.length) { d.innerHTML = ''; return; }
    var n = SOLS.length;
    d.innerHTML = '<div style="margin:0 18px 8px;padding:10px 12px;border-radius:10px;background:rgba(220,38,38,.08);border:1px solid rgba(220,38,38,.25)">' +
      '<b style="color:var(--rojo);font-size:12.5px">' + n + (n === 1 ? ' solicitud pendiente' : ' solicitudes pendientes') + '</b>' +
      SOLS.map(filaSol).join('') + '</div>';
  }
  window.cargaSol = function(){
    var d = document.getElementById('lSol'); if (!d || !ES_ADMIN) return;
    var faltan = 2, ed = [], el = [];
    function fin(){
      faltan--; if (faltan > 0) return;
      SOLS = ed.map(function(s){ s.tipo = 'editar'; return s; }).concat(el.map(function(s){ s.tipo = 'eliminar'; return s; }));
      SOLEST = {}; pintaSol();
    }
    function una(fn){ var ya = false; return function(x){ if (ya) return; ya = true; fn(x); }; }
    var listoEd = una(function(a){ ed = Array.isArray(a) ? a : []; fin(); });
    var listoEl = una(function(a){ el = Array.isArray(a) ? a : []; fin(); });
    google.script.run.withSuccessHandler(listoEd).withFailureHandler(function(){ listoEd(null); }).solicitudesEditarCot(TOKEN);
    google.script.run.withSuccessHandler(listoEl).withFailureHandler(function(){ listoEl(null); }).solicitudesEliminarCot(TOKEN);
  };
  window.edcSolPide = function(i, ap){ if (!SOLS[i]) return; SOLEST[i] = { pide: true, ap: !!ap }; pintaSol(); };
  window.edcSolNo = function(i){ SOLEST[i] = {}; pintaSol(); };
  window.edcSolListo = function(){ cerrarLista(); abrirLista(); };
  window.edcSolSi = function(i){
    var s = SOLS[i], st = SOLEST[i];
    if (!s || !st || !st.pide || st.enviando) return;
    st.enviando = true; pintaSol();
    var run = google.script.run.withSuccessHandler(function(r){
      if (r && r.aviso) { SOLEST[i] = { aviso: String(r.aviso) }; pintaSol(); return; }
      cerrarLista(); abrirLista();
    }).withFailureHandler(function(e){ SOLEST[i] = { err: msgDe(e) }; pintaSol(); });
    if (s.tipo === 'editar') run.resolverEditarCot(TOKEN, s.id, !!st.ap);
    else run.resolverEliminarCot(TOKEN, s.id, !!st.ap);
  };
  /* Compatibilidad: resuelveElim(id, ap) ya no usa confirm/alert; pide la confirmación en su fila */
  window.resuelveElim = function(idSol, ap){
    for (var i = 0; i < SOLS.length; i++) {
      if (SOLS[i].tipo === 'eliminar' && SOLS[i].id === idSol) { window.edcSolPide(i, ap); return; }
    }
    google.script.run.withSuccessHandler(function(r){
      if (r && r.aviso) { var d = document.getElementById('lSol'); if (d) d.insertAdjacentHTML('afterbegin', '<div style="margin:0 18px 8px;font-size:11.5px;color:var(--texto-2)">' + esc(r.aviso) + '</div>'); return; }
      cerrarLista(); abrirLista();
    }).withFailureHandler(function(e){
      var d = document.getElementById('lSol'); if (d) d.insertAdjacentHTML('afterbegin', '<div style="margin:0 18px 8px;font-size:11.5px;color:var(--rojo)">' + esc(msgDe(e)) + '</div>');
    }).resolverEliminarCot(TOKEN, idSol, !!ap);
  };

  /* Por si la cotización ya se había abierto antes de que cargara este bloque */
  try { if (COT_ID && ESTATUS === 'Autorizada') window.pintaEstatus(ESTATUS); } catch (x) {}
})();
</script>
`;

/* ── dependencias: el código vivo debe traer lo que este parche envuelve o usa ── */
unico(srv, 'function avisar(tipo, texto, ref, opts)', 'function avisar(…) de avisos-slack');
unico(srv, 'const _avPesos = ', 'const _avPesos de avisos-slack');
unico(srv, 'const _avBaseGuarda = api.guardarCotizacion;', 'envoltura de guardarCotizacion de avisos-slack');
unico(srv, 'api.solicitudesEliminarCot = (token) => {', 'api.solicitudesEliminarCot de cot-eliminar-autorizacion');
unico(srv, 'const MAYUS_AL_GUARDAR = {', 'const MAYUS_AL_GUARDAR');
unico(srv, 'function nombreMap(table)', 'function nombreMap');
unico(htm, 'function pintaEstatus(est){', 'function pintaEstatus(est){');
unico(htm, 'function guardar(generar){', 'function guardar(generar){');
unico(htm, 'function render(){', 'function render(){');
unico(htm, 'function cargaSol(){', 'function cargaSol(){');
unico(htm, 'function resuelveElim(idSol, ap){', 'function resuelveElim(idSol, ap){');
unico(htm, '<div id="estatusBar">', '<div id="estatusBar">');
unico(htm, '<div id="lSol"></div>', '<div id="lSol"></div>');
unico(htm, 'COT_ID=null, ESTATUS=null, ES_ADMIN=false;', 'globales COT_ID/ESTATUS/ES_ADMIN');

/* ── anclas de inserción: cada una EXACTAMENTE 1 vez ── */
const ANC_SRV = 'app.listen(PORT,';
unico(srv, ANC_SRV, 'app.listen(PORT,');
const ANC_HTM = '</body>';
unico(htm, ANC_HTM, '</body>');

/* ── aplicar en memoria (reemplazo por FUNCIÓN para que $& y $1 del código no se interpreten) ── */
srv = srv.replace(ANC_SRV, () => SRV_SNIPPET + ANC_SRV);
htm = htm.replace(ANC_HTM, () => HTML_SNIPPET + ANC_HTM);
if (!srv.includes(MARCA) || !htm.includes(MARCA)) fallo('No quedó la marca ' + MARCA + ' en los dos archivos.');

/* ── sintaxis antes de escribir ── */
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }
[...htm.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=["'](?!text\/javascript)[^"']+["'])[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  try { new vm.Script(m[1], { filename: 'cotizacion.html#script' + i }); } catch (e) { fallo('un <script> de cotizacion.html (#' + i + ') quedaría con error de sintaxis: ' + e.message + '.'); }
});

/* ── escribir (o simular) ── */
const cambios = [[SRV, srv], [HTM, htm]];
if (SIM) {
  console.log('SIMULACRO (' + MARCA + '): todas las anclas coinciden y la sintaxis queda bien.');
  console.log('  server.js: +' + SRV_SNIPPET.split('\n').length + ' líneas antes de app.listen (tabla cotizacion_ediciones, 4 funciones nuevas, envuelve guardarCotizacion y cambiarEstatusCotizacion).');
  console.log('  public/cotizacion.html: +' + HTML_SNIPPET.split('\n').length + ' líneas antes de </body> (estilo + script).');
  console.log('No escribí nada.');
  process.exit(0);
}
cambios.forEach(([f, t]) => { fs.copyFileSync(f, f + '.backup-' + TAG + '-' + sello); });
cambios.forEach(([f, t]) => { fs.writeFileSync(f, t); console.log('✓ ' + path.relative(DIR, f) + ' (respaldo .backup-' + TAG + '-' + sello + ')'); });
console.log('Listo (' + MARCA + '). Reinicia Orange: pm2 restart orange y recarga Cotización con Ctrl+F5.');
