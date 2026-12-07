/* aplicar-polizas-e2a.js  (marca: polizas-e2a-v1)  — va DESPUÉS de polizas (polizas-v1) y avisos-slack (avisos-v2)
   QUÉ HACE (en español, para Rodolfo):
     1) Agrega a cada reporte de técnico la marca "cubierto por póliza" (columnas nuevas en reportes y en polizas).
        Un reporte cubierto NO se cobra: deja de salir en Cobranza como disponible y no se puede vincular a una cuenta.
     2) En Pólizas › detalle aparece la tarjeta "Reportes del cliente": por mes (los 3 más recientes + Anteriores),
        con una casilla por reporte para marcar/desmarcar, y un botón "Marcar todos los del mes".
        Los reportes de proyecto no se marcan (se cobran en su proyecto) y los que ya están en una cuenta tampoco.
     3) El administrador puede encender por póliza "Los reportes nuevos de este cliente nacen cubiertos por la póliza".
        Nace APAGADO en todas las pólizas. Este parche NO marca ningún reporte existente.
     El técnico no ve nada: reportes.html no cambia.
   Toca: server.js y public/polizas.html (respaldos *.backup-polizas-e2a-<sello>). Aborta sin escribir si algo no coincide.
   NO toca: reportes.html, cobranza.html, db.js ni ningún otro archivo.
   Uso (en /root/orange-local):  node aplicar-polizas-e2a.js --simular
                                 node aplicar-polizas-e2a.js ; pm2 restart orange   (luego Ctrl+F5 en Pólizas)
   Reversa: copiar los *.backup-polizas-e2a-<sello> sobre server.js y public/polizas.html y pm2 restart orange.
            (Las columnas nuevas quedan en la BD sin efecto; no estorban.) */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'polizas-e2a-v1', TAG = 'polizas-e2a';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js'), HTM = path.join(DIR, 'public', 'polizas.html');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
for (const f of [SRV, HTM]) if (!fs.existsSync(f)) fallo('No encuentro ' + f + '.');
let srv = fs.readFileSync(SRV, 'utf8'), htm = fs.readFileSync(HTM, 'utf8');

/* ── idempotencia: todos marcados = nada que hacer; mezcla = estados distintos ── */
const marcados = [srv, htm].map(t => t.includes(MARCA));
if (marcados.every(Boolean)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.some(Boolean)) fallo('Los archivos no están en el mismo estado (uno ya tiene ' + MARCA + ' y otro no).');

/* ── dependencias: polizas-v1 y avisos-v2 deben estar aplicados ── */
if (!srv.includes('polizas-v1')) fallo('server.js no trae polizas-v1: aplica primero aplicar-polizas.js.');
if (!srv.includes('avisos-v2')) fallo('server.js no trae avisos-v2: aplica primero aplicar-avisos-slack.js.');
['function _pzExigirVer(', 'function _pzExigirAdmin(', 'function exigirCobranza(', 'const _hoyMx =',
 'api.crearReporte =', 'api.cobranzaReportesDisponibles =', 'api.cobranzaVincularReporte =', 'api.cobranzaVincularReportes =']
  .forEach(f => { if (!srv.includes(f)) fallo('server.js no trae "' + f + '": no es la versión esperada.'); });
['pzRep', 'PZREP'].forEach(n => { if (htm.includes(n)) fallo('polizas.html ya usa el nombre ' + n + ': no es la versión esperada.'); });
['function esc(', 'function fmt(', 'function llama(', 'function capa(', 'function aviso(', 'function emsg(', 'function modal(', 'function cierraModal(', 'var MES =']
  .forEach(f => { if (!htm.includes(f)) fallo('polizas.html no trae "' + f + '": no es la versión esperada.'); });

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) {
  const n = veces(t, s);
  if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.');
}

/* ── código del servidor. OJO: sin comillas invertidas ni "${" dentro de String.raw ── */
const SRV_SNIPPET = String.raw`/* ═══════════ polizas-e2a-v1: REPORTES CUBIERTOS POR PÓLIZA ═══════════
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
`;

/* ── pantalla: CSS ── */
const HTM_CSS = '  /* polizas-e2a-v1 */\n'
  + '  .pzChk{accent-color:var(--naranja);width:17px;height:17px;cursor:pointer}\n'
  + '  .pzChk:disabled{cursor:not-allowed;opacity:.5}\n';

/* ── pantalla: tarjeta vacía al final del detalle ── */
const HTM_DET = "  h += '<div class=\"tarjeta\" style=\"margin-top:16px\" id=\"pzRepTar\"></div>';\n"
  + "  $('vistaDet').innerHTML = h;\n"
  + "  pzRepCarga('');";

/* ── pantalla: funciones nuevas (sin alert/confirm/prompt; modal propio) ── */
const HTM_JS = String.raw`/* ── polizas-e2a-v1: reportes del cliente (cubierto por póliza) ── */
var PZREP = null, PZREP_SEQ = 0;
var PZREP_TIT = '<h3 class="tituloTarj">Reportes del cliente</h3>';
function pzRepAttr(s){ return esc(String(s==null?'':s).replace(/\\/g,'\\\\').replace(/'/g,"\\'")); }
function pzRepNomMes(k, conAnio){ k=String(k||''); var m=MES[(+k.slice(5,7))-1]||k; m=m.charAt(0).toUpperCase()+m.slice(1); return conAnio ? m+' '+k.slice(0,4) : m; }
function pzRepFecha(f){ return /^\d{4}-\d{2}-\d{2}/.test(String(f||'')) ? fmt(String(f).slice(0,10)) : esc(f||'—'); }
function pzRepCarga(mes){
  var t=$('pzRepTar'); if(!t||!DET) return;
  var id=DET.id, n=++PZREP_SEQ;
  t.innerHTML = PZREP_TIT+'<div class="vacio">Cargando reportes…</div>';
  llama('polizaReportes',[TOKEN, id, mes||''], function(r){
    if(n!==PZREP_SEQ||!DET||DET.id!==id) return;
    PZREP=r; pzRepPinta();
  }, function(e){
    if(n!==PZREP_SEQ) return;
    var t2=$('pzRepTar'); if(!t2||!DET||DET.id!==id) return;
    t2.innerHTML = PZREP_TIT+'<div class="vacio">'+esc(emsg(e))+'</div>';
  });
}
function pzRepPinta(){
  var t=$('pzRepTar'); if(!t||!PZREP) return;
  var R=PZREP, rec=R.recientes||[], L=R.reportes||[];
  var h = PZREP_TIT+'<div style="padding:0 18px 8px;font-size:12px;color:var(--texto-2)">Solo oficina. El técnico no ve ni toca esta casilla. Un reporte cubierto por póliza no aparece en Cobranza para cobrarse.</div>';
  if(R.esAdmin) h += '<label style="font-size:12.5px;color:var(--texto-2);padding:0 18px 10px;display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" class="pzChk"'+(R.nacenCubiertos?' checked':'')+' onchange="pzRepNacen(this.checked)">Los reportes nuevos de este cliente nacen cubiertos por la póliza</label>';
  if(rec.length||R.hayAnteriores){
    h += '<div class="pzModo" style="padding-bottom:10px">';
    rec.forEach(function(k){ h += '<button'+(R.mes===k?' class="on"':'')+' onclick="pzRepCarga(\''+pzRepAttr(k)+'\')">'+esc(pzRepNomMes(k, String(k).slice(0,4)!==String(rec[0]).slice(0,4)))+'</button>'; });
    if(R.hayAnteriores) h += '<button'+(R.mes==='anteriores'?' class="on"':'')+' onclick="pzRepCarga(\'anteriores\')">Anteriores</button>';
    h += '</div>';
  }
  if(!L.length){
    h += '<div class="vacio"><b>Sin reportes</b>Este cliente no tiene reportes en este periodo.</div>';
  } else {
    h += '<div class="tablaWrap"><table><thead><tr><th>Fecha</th><th>Folio</th><th>Técnico</th><th>Tipo</th><th>Qué se hizo</th><th style="text-align:center">Cubierto por póliza</th><th></th></tr></thead><tbody>';
    L.forEach(function(x){
      var cas = x.idProyecto ? '—' : '<input type="checkbox" class="pzChk"'+(x.cubierto?' checked':'')+(x.puede?'':' disabled')+' onchange="pzRepMarca(\''+pzRepAttr(x.folio)+'\', this.checked)">';
      h += '<tr><td class="fecha">'+pzRepFecha(x.fecha)+'</td><td><b>'+esc(x.folio)+'</b></td><td>'+esc(x.tecnico)+'</td><td>'+esc(x.tipo)+'</td><td>'+esc(x.descripcion)+'</td>'
        + '<td style="text-align:center">'+cas+'</td><td><span class="pzSub">'+esc(x.motivo)+'</span></td></tr>';
    });
    h += '</tbody></table></div>';
  }
  var S=R.resumen||{}, nC=+S.cubiertos||0, nA=+S.aparte||0, nP=+S.proyecto||0;
  var marcables = L.some(function(x){ return x.puede && !x.cubierto; });
  h += '<div style="padding:12px 18px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="pzSub" style="flex:1">'
    + nC+' cubiertos por póliza · '+nA+' se cobra'+(nA===1?'':'n')+' aparte · '+nP+' de proyecto</span>'
    + (/^\d{4}-\d{2}$/.test(String(R.mes||'')) && marcables ? '<button class="btnMini" onclick="pzRepMes()">Marcar todos los del mes</button>' : '')
    + '</div>';
  t.innerHTML = h;
}
function pzRepMarca(folio, on){
  if(!PZREP||!DET) return;
  capa(true,'Guardando…');
  llama('polizaMarcarReporte',[TOKEN, DET.id, folio, !!on], function(){ capa(false); pzRepCarga(PZREP.mes); }, function(e){ capa(false); aviso(emsg(e),'mal'); pzRepPinta(); });
}
function pzRepMes(){
  if(!PZREP) return;
  modal('<h3>Marcar todos los del mes</h3><p>Se marcarán como cubiertos por póliza todos los reportes de <b>'+esc(pzRepNomMes(PZREP.mes, true))+'</b> que no son de proyecto ni están en una cuenta de Cobranza.</p>'
    + '<div class="fila"><button class="btn sec" onclick="cierraModal()">Cancelar</button><button class="btn pri" onclick="pzRepMesOk()">Sí, marcar</button></div>');
}
function pzRepMesOk(){
  cierraModal();
  if(!PZREP||!DET) return;
  capa(true,'Guardando…');
  llama('polizaMarcarMes',[TOKEN, DET.id, PZREP.mes], function(r){ capa(false); aviso(r.n + ' reporte(s) marcados.','ok'); pzRepCarga(PZREP.mes); }, function(e){ capa(false); aviso(emsg(e),'mal'); pzRepPinta(); });
}
function pzRepNacen(on){
  if(!DET) return;
  capa(true,'Guardando…');
  llama('polizaReportesNacen',[TOKEN, DET.id, !!on], function(){
    capa(false); if(PZREP) PZREP.nacenCubiertos = !!on;
    aviso(on ? 'Los reportes nuevos de este cliente nacerán cubiertos por la póliza.' : 'Los reportes nuevos ya no nacen cubiertos.','ok');
  }, function(e){ capa(false); aviso(emsg(e),'mal'); pzRepPinta(); });
}
`;

/* ── anclas: cada una debe aparecer EXACTAMENTE 1 vez ── */
const ANC_SRV = 'app.listen(PORT,';
const ANC_CSS = '  .btn.peli{background:var(--rojo);color:#fff}';
const ANC_DET = "  $('vistaDet').innerHTML = h;";
const ANC_FN = 'function cambiaEstatus(est){';
unico(srv, ANC_SRV, 'app.listen(PORT,');
unico(htm, ANC_CSS, '.btn.peli{background:var(--rojo);color:#fff}');
unico(htm, ANC_DET, "$('vistaDet').innerHTML = h;");
unico(htm, ANC_FN, 'function cambiaEstatus(est){');

/* ── aplicar en memoria (reemplazo por FUNCIÓN) ── */
srv = srv.replace(ANC_SRV, () => SRV_SNIPPET + '\n' + ANC_SRV);
htm = htm.replace(ANC_CSS, () => HTM_CSS + ANC_CSS);
htm = htm.replace(ANC_DET, () => HTM_DET);
htm = htm.replace(ANC_FN, () => HTM_JS + ANC_FN);

/* ── comprobación de que cada inserción quedó una sola vez ── */
if (veces(srv, 'polizas-e2a-v1: REPORTES CUBIERTOS') !== 1) fallo('el bloque del servidor no quedó insertado una sola vez.');
if (veces(htm, "pzRepCarga('');") !== 1 || veces(htm, 'id="pzRepTar"') !== 1 || veces(htm, 'function pzRepPinta(') !== 1 || veces(htm, '.pzChk{') !== 1)
  fallo('los cambios de polizas.html no quedaron insertados una sola vez.');

/* ── sintaxis antes de escribir ── */
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }
[...htm.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=["'](?!text\/javascript)[^"']+["'])[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  try { new vm.Script(m[1], { filename: 'polizas.html#script' + i }); } catch (e) { fallo('un <script> de polizas.html quedaría con error de sintaxis: ' + e.message + '.'); }
});

/* ── escribir (o simular) ── */
const cambios = [[SRV, srv], [HTM, htm]];
if (SIM) { console.log('SIMULACRO (' + MARCA + '): todas las anclas coinciden y la sintaxis es válida; se modificarían ' + cambios.map(c => path.basename(c[0])).join(', ') + '. No escribí nada.'); process.exit(0); }
cambios.forEach(([f, t]) => { fs.copyFileSync(f, f + '.backup-' + TAG + '-' + sello); });
cambios.forEach(([f, t]) => { fs.writeFileSync(f, t); console.log('✓ ' + path.basename(f) + ' (respaldo .backup-' + TAG + '-' + sello + ')'); });
console.log('Listo (' + MARCA + '). Reinicia Orange: pm2 restart orange y recarga Pólizas con Ctrl+F5.');
