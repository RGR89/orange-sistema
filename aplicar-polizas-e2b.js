/* aplicar-polizas-e2b.js  (marca: polizas-e2b-v1)
   QUÉ HACE (en español, para Rodolfo):
     Construye el "reporte mensual" de actividades de Pólizas Etapa 2b: la oficina (Sara u otra
     persona con acceso a Pólizas o Cobranza) elabora, para Condocasa y Acre, un recuento mensual
     con los reportes de técnico "cubiertos por póliza" (ya existentes desde polizas-e2a-v1) más
     las actividades de Administración de TI que no tienen reporte de técnico. Al terminar, genera
     un Excel y un PDF con el formato real que ya usa Sara (Reporte_Actividades.xlsx), con el mismo
     mecanismo que ya usa el estado de cuenta: Python/openpyxl llena la plantilla y "soffice" la
     convierte a PDF.
     - Nuevo en Pólizas: columna "Reporte mensual" y avisos en el tablero; en el detalle de la
       póliza, el dato "Área del reporte mensual" (editable desde "Editar") y una tarjeta con los
       últimos meses; una pantalla nueva "Elaborar reporte mensual" (reportes de técnico + TI +
       resumen + Terminar y generar PDF); un modal para subir el logotipo del cliente la primera vez
       (se guarda y no se vuelve a pedir).
     - Nuevo aviso por Slack "Reporte mensual de póliza": una vez desde el primer día hábil del mes
       en que toca enviarlo, y una vez más si se atrasa (día 7), igual que ya avisa "Toca facturar".
     - NO cambia nada de Cobranza ni del estado de cuenta (eso es una entrega aparte, sobre esta
       misma base); no toca Aurum (de momento solo Condocasa y Acre); no marca nada de reportes
       anteriores (eso sigue siendo manual, como ya lo es "cubierto por póliza").
     Permisos: igual que el resto de Pólizas › Reportes del cliente (accesos.cobranza o
     accesos.personal); el campo ÁREA solo se edita desde "Editar póliza" (solo administrador,
     como todo lo demás de ese formulario).
   Toca: server.js, public/polizas.html (respaldo *.backup-polizas-e2b-<sello> de cada uno).
   Además ESCRIBE dos archivos nuevos en la raíz de /root/orange-local/ (embebidos en este mismo
   parchador, para que solo haya que copiar y correr un archivo):
     - generar-reporte-mensual.py   (genera el Excel desde la plantilla; mismo patrón que ya usa
                                      generar-estado-cuenta.py)
     - plantilla-reporte-mensual.xlsx (copia limpia del formato real de Sara: se le quitaron sus
                                      datos de un mes ya pasado y el logo de Condocasa que tenía
                                      puesto; se deja el logo de Orange y 76 filas en blanco listas
                                      para los datos de cada mes)
   Aborta sin escribir nada si alguna de las anclas no coincide EXACTO con tu archivo.
   Uso (en /root/orange-local):  node aplicar-polizas-e2b.js --simular
                                 node aplicar-polizas-e2b.js    (luego: node --check server.js && pm2 restart orange)
   Reversa: copiar los *.backup-polizas-e2b-<sello> sobre server.js y public/polizas.html, y borrar
            (si quieres) generar-reporte-mensual.py y plantilla-reporte-mensual.xlsx. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const { execSync } = require('child_process');
const SIM = process.argv.includes('--simular');
const MARCA = 'polizas-e2b-v1', TAG = 'polizas-e2b';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js');
const HTM = path.join(DIR, 'public', 'polizas.html');
const PY = path.join(DIR, 'generar-reporte-mensual.py');
const PLANTILLA_XLSX = path.join(DIR, 'plantilla-reporte-mensual.xlsx');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
if (!fs.existsSync(SRV)) fallo('No encuentro ' + SRV + '.');
if (!fs.existsSync(HTM)) fallo('No encuentro ' + HTM + '.');
let srv = fs.readFileSync(SRV, 'utf8');
let htm = fs.readFileSync(HTM, 'utf8');

if (srv.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) {
  const n = veces(t, s);
  if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.');
}

/* ── anclas de server.js ── */
const S_GUARDAR_UPDATE = "db.prepare(`UPDATE polizas SET concepto=?, importe=?, iva_pct=?, inicio=?, cada_meses=?, primera_factura=?, f_regla=?, p_regla=?, cubre=?, anticipacion=?, notas=? WHERE id=?`)\n      .run(concepto, importe, iva, d.inicio, a.cada_meses, a.primera_factura, a.f_regla, a.p_regla, a.cubre, a.anticipacion, notas, p.id);";
const S_GUARDAR_INSERT = "db.prepare(`INSERT INTO polizas(id,id_cliente,cliente,concepto,importe,iva_pct,moneda,inicio,estatus,cada_meses,primera_factura,f_regla,p_regla,cubre,anticipacion,notas,creado_por,fecha_alta)\n              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)\n    .run(id, cli.id, cli.nombre, concepto, importe, iva, 'MXN', d.inicio, 'Activa', a.cada_meses, a.primera_factura, a.f_regla, a.p_regla, a.cubre, a.anticipacion, notas, u.nombre, _hoyMx());";
const S_AV_TIPOS = `const AV_TIPOS = [
  { k: 'cot_enviada', n: 'Cotización enviada' }, { k: 'cot_autorizada', n: 'Cotización autorizada (facturar anticipo)' },
  { k: 'orden_entrada', n: 'Orden de entrada registrada' }, { k: 'orden_salida', n: 'Orden de salida registrada' },
  { k: 'reporte', n: 'Reporte generado' }, { k: 'servicio', n: 'Servicio agendado' }, { k: 'cierre', n: 'Proyecto listo para cerrar' },
  { k: 'solicitud', n: 'Solicitud de eliminar reporte o cotización' }, { k: 'poliza', n: 'Póliza: toca facturar / pago vencido' }, { k: 'pago', n: 'Pago registrado en Cobranza' }];`;
const S_AV_ICO = `const _AV_ICO = { cot_enviada: ':outbox_tray:', cot_autorizada: ':white_check_mark:', orden_entrada: ':package:', orden_salida: ':truck:', reporte: ':memo:', servicio: ':calendar:', cierre: ':checkered_flag:', solicitud: ':raising_hand:', poliza: ':shield:', pago: ':moneybag:', prueba: ':bell:' };`;
const S_AV_TIMER = `setInterval(_avRevisaPolizas, 30 * 60 * 1000).unref(); setTimeout(_avRevisaPolizas, 20000).unref();`;
const S_LISTEN = `/* /polizas-e2a-v1 */

app.listen(PORT, () => console.log('Orange Domotics local en http://localhost:' + PORT));`;
[['UPDATE de polizaGuardar', S_GUARDAR_UPDATE], ['INSERT de polizaGuardar', S_GUARDAR_INSERT], ['AV_TIPOS', S_AV_TIPOS], ['_AV_ICO', S_AV_ICO], ['temporizador de _avRevisaPolizas', S_AV_TIMER], ['app.listen final', S_LISTEN]]
  .forEach(([etq, anc]) => unico(srv, anc, etq));

/* ── anclas de public/polizas.html ── */
const H_SKELETON = `      <div id="vistaForm" style="display:none"></div>`;
const H_VISTA_FN = `function vista(v){
  $('vistaLista').style.display = v==='lista'?'':'none';
  $('vistaDet').style.display = v==='det'?'':'none';
  $('vistaForm').style.display = v==='form'?'':'none';
  $('cabLista').style.display = v==='lista'?'':'none';
  $('expCab').style.display = v==='lista'?'none':'flex';
  window.scrollTo(0,0);
}`;
const H_AVISOS = `    if(p.cobro && p.cobro.estado==='Vencida'){
      av += '<div class="pzAv mal"><span>⏰</span><span><b>Pago vencido</b> · '+esc(p.cliente)+' · '+esc(p.cobro.periodo)+' · debía pagar el '+fmt(p.cobro.fPago)+'</span><span class="crece"></span><button class="btn sec" onclick="ir(\\'cobranza\\')">Ir a Cobranza</button></div>';
    }
  });`;
const H_TABLA = `    h += '<div class="tablaWrap"><table><thead><tr><th>Cliente</th><th>Importe</th><th>Calendario</th><th>Próxima factura</th><th>Estado</th></tr></thead><tbody>';
    LISTA.forEach(function(p){
      var x = p.proxima, est = p.estatus!=='Activa' ? p.estatus : (x ? x.estado : (p.cobro?p.cobro.estado:'—'));
      h += '<tr class="pzFila" onclick="abrir(\\''+p.id+'\\')"><td><b>'+esc(p.cliente)+'</b><div class="pzSub">'+esc(p.id)+' · '+esc(p.concepto)+'</div></td>'
        + '<td><b>'+pesosC.format(p.importe)+'</b><div class="pzSub">'+porPeriodo(p)+' · IVA incl.</div></td>'
        + '<td>Factura: '+esc(p.fTxt)+'<div class="pzSub">Paga: '+esc(p.pTxt)+' · cubre '+esc(p.cTxt)+'</div></td>'
        + '<td>'+(x?fmt(x.fFactura)+'<div class="pzSub">'+esc(x.periodo)+'</div>':'—')+'</td><td>'+pillEstado(est)+'</td></tr>';
    });
    h += '</tbody></table></div>';`;
const H_GRID_FIN = `   + '<div class="pzDato"><small>Vigencia</small><b>Desde '+fmtL(d.inicio)+'</b><span>Renueva el '+fmtL(d.renueva)+' · sigue corriendo mientras el cliente pague</span></div>'
   + '</div>'+(d.notas?'<div style="padding:0 18px 16px;font-size:12.5px;color:var(--texto-2)">'+esc(d.notas)+'</div>':'')+'</div>';`;
const H_DET_FIN = `  h += '</div>';
  h += '<div class="tarjeta" style="margin-top:16px" id="pzRepTar"></div>';
  $('vistaDet').innerHTML = h;
  pzRepCarga('');
}`;
const H_PZREPNACEN = `function pzRepNacen(on){
  if(!DET) return;
  capa(true,'Guardando…');
  llama('polizaReportesNacen',[TOKEN, DET.id, !!on], function(){
    capa(false); if(PZREP) PZREP.nacenCubiertos = !!on;
    aviso(on ? 'Los reportes nuevos de este cliente nacerán cubiertos por la póliza.' : 'Los reportes nuevos ya no nacen cubiertos.','ok');
  }, function(e){ capa(false); aviso(emsg(e),'mal'); pzRepPinta(); });
}`;
const H_PAYLOAD = `  return { id:F.id||undefined, idCliente:F.idCliente, concepto:F.concepto, importe:F.importe, ivaPct:F.ivaPct, inicio:F.inicio, cadaMeses:F.cadaMeses, anticipacion:F.anticipacion, notas:F.notas,
           cubre:F.cubre, primeraFactura:F.fecha, fRegla:r.fRegla, pRegla:r.pRegla };`;
const H_NOTAS_ROW = `   + '<div class="editRow"><label>Notas</label><input type="text" id="fNot" value="'+esc(F.notas)+'" style="flex:1;min-width:220px" oninput="F.notas=this.value"></div></div>';`;
const H_F_EDIT = `      F = { id:d.id, idCliente:d.idCliente, cliente:d.cliente, concepto:d.concepto, importe:d.importe, ivaPct:d.ivaPct, inicio:d.inicio, cadaMeses:d.cadaMeses, anticipacion:d.anticipacion, notas:d.notas||'',
            cubre:d.cubre, fecha:d.primeraFactura, pago:d.primeraPago||'', modo:'f', mesVista:(d.primeraFactura||hoy).slice(0,7), bloq:!!d.conCuentas,
            fSel:JSON.stringify(d.fRegla), pSel:JSON.stringify(d.pRegla) };`;
const H_F_NUEVA = `      F = { id:'', idCliente:'', cliente:'', concepto:'PÓLIZA DE MANTENIMIENTO', importe:'', ivaPct:16, inicio:hoy.slice(0,4)+'-01-01', cadaMeses:1, anticipacion:5, notas:'',
            cubre:{off:0,n:1}, fecha:'', pago:'', modo:'f', mesVista:hoy.slice(0,7), bloq:false, fSel:'', pSel:'' };`;
[['esqueleto vistaForm', H_SKELETON], ['función vista()', H_VISTA_FN], ['avisos de pintaLista (pago vencido)', H_AVISOS], ['tabla de pintaLista', H_TABLA],
 ['fin de grid de Condiciones', H_GRID_FIN], ['fin de pintaDet', H_DET_FIN], ['función pzRepNacen', H_PZREPNACEN], ['payload()', H_PAYLOAD],
 ['renglón de Notas en pintaForm', H_NOTAS_ROW], ['F= al editar', H_F_EDIT], ['F= al crear', H_F_NUEVA]]
  .forEach(([etq, anc]) => unico(htm, anc, etq));

/* ── reemplazos de server.js (por función, para que $& no se interprete) ── */
srv = srv.replace(S_GUARDAR_UPDATE, () =>
  "db.prepare(`UPDATE polizas SET concepto=?, importe=?, iva_pct=?, inicio=?, cada_meses=?, primera_factura=?, f_regla=?, p_regla=?, cubre=?, anticipacion=?, notas=?, area=? WHERE id=?`)\n      .run(concepto, importe, iva, d.inicio, a.cada_meses, a.primera_factura, a.f_regla, a.p_regla, a.cubre, a.anticipacion, notas, String(d.area||'').trim().toUpperCase(), p.id);");
srv = srv.replace(S_GUARDAR_INSERT, () =>
  "db.prepare(`INSERT INTO polizas(id,id_cliente,cliente,concepto,importe,iva_pct,moneda,inicio,estatus,cada_meses,primera_factura,f_regla,p_regla,cubre,anticipacion,notas,creado_por,fecha_alta,area)\n              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)\n    .run(id, cli.id, cli.nombre, concepto, importe, iva, 'MXN', d.inicio, 'Activa', a.cada_meses, a.primera_factura, a.f_regla, a.p_regla, a.cubre, a.anticipacion, notas, u.nombre, _hoyMx(), String(d.area||'').trim().toUpperCase());");
srv = srv.replace(S_AV_TIPOS, () => S_AV_TIPOS.slice(0, -2) + `,
  { k: 'reporte_mensual', n: 'Reporte mensual de póliza' }];`);
srv = srv.replace(S_AV_ICO, () => S_AV_ICO.replace(", prueba:", ", reporte_mensual: ':memo:', prueba:"));
srv = srv.replace(S_AV_TIMER, () => S_AV_TIMER + `
setInterval(_avRevisaReportesMensuales, 30 * 60 * 1000).unref(); setTimeout(_avRevisaReportesMensuales, 20000).unref();`);

const BLOQUE_SERVER = `/* ═══════════ polizas-e2b-v1: REPORTE MENSUAL DE PÓLIZAS ═══════════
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

const DIR_RM = path.join(__dirname, 'reportes-mensuales');
if (!fs.existsSync(DIR_RM)) fs.mkdirSync(DIR_RM, { recursive: true });
const DIR_LOGOS_CLIENTE = path.join(__dirname, 'logos-clientes');
if (!fs.existsSync(DIR_LOGOS_CLIENTE)) fs.mkdirSync(DIR_LOGOS_CLIENTE, { recursive: true });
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
function fmtDiaMes(iso) { iso = String(iso || ''); return /^\\d{4}-\\d{2}-\\d{2}/.test(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : ''; }
/* Reportes de técnico candidatos de una póliza+mes (cubiertos por póliza, aún vigentes). */
function _rmCandidatos(idPoliza, mes) {
  return db.prepare("SELECT folio, fecha, descripcion FROM reportes WHERE id_poliza=? AND COALESCE(cubierto_poliza,0)=1 AND COALESCE(eliminado,0)=0 AND substr(fecha,1,7)=? ORDER BY fecha, folio").all(idPoliza, mes);
}
api.polizaReporteMensualDetalle = (token, idPoliza, mes) => {
  _pzExigirVer(token);
  const p = _rmPoliza(idPoliza);
  let m = String(mes || '');
  if (!/^\\d{4}-\\d{2}$/.test(m)) m = _rmMesAnteriorCompleto();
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
  if (!/^\\d{4}-\\d{2}$/.test(String(mes))) throw new Error('Mes no válido.');
  _rmGuardaBorrador(u, p, mes, payload);
  return { ok: true };
};
api.polizaReporteMensualGenerar = (token, idPoliza, mes, payload) => {
  const u = _pzExigirVer(token);
  const p = _rmPoliza(idPoliza);
  if (!/^\\d{4}-\\d{2}$/.test(String(mes))) throw new Error('Mes no válido.');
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
  const datos = { plantilla, mes: _rmMesTexto(mes), area: p.area || '', logoCliente: path.join(DIR_LOGOS_CLIENTE, path.basename(cli.logo_url)), resumen: fila.resumen || '', elaboradoPor: u.nombre || '', filas };
  const base = fila.id, tmp = path.join(DIR_RM, '.' + base + '.json'), xlsx = path.join(DIR_RM, base + '.xlsx'), pdf = path.join(DIR_RM, base + '.pdf');
  fs.writeFileSync(tmp, JSON.stringify(datos), 'utf8');
  try {
    execFileSync('python3', [path.join(__dirname, 'generar-reporte-mensual.py'), tmp, xlsx], { encoding: 'utf8', timeout: 60000 });
  } catch (e) {
    throw new Error('No se pudo generar el Excel: ' + String(e.stderr || e.message).slice(0, 400));
  } finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
  const lo = fmt => ['-env:UserInstallation=file://' + path.join(DIR_RM, '.lo'), '--headless', '--convert-to', fmt, '--outdir', DIR_RM, xlsx];
  try {
    if (fs.existsSync(pdf)) fs.unlinkSync(pdf);
    try {
      execFileSync('soffice', lo('pdf:calc_pdf_Export:{"UseLosslessCompression":{"type":"boolean","value":"true"},"ReduceImageResolution":{"type":"boolean","value":"false"}}'), { encoding: 'utf8', timeout: 120000 });
      if (!fs.existsSync(pdf)) throw new Error('sin PDF');
    } catch (e1) {
      execFileSync('soffice', lo('pdf'), { encoding: 'utf8', timeout: 120000 });
    }
  } catch (e) {
    throw new Error('No se pudo generar el PDF (¿está instalado LibreOffice?): ' + String(e.stderr || e.message).slice(0, 300));
  }
  const urlPdf = '/descargar/reporte-mensual/' + base + '.pdf', urlXlsx = '/descargar/reporte-mensual/' + base + '.xlsx';
  db.prepare('UPDATE reportes_mensuales SET elaborado_por=?, fecha_generado=?, url_pdf=?, url_xlsx=? WHERE id=?').run(u.nombre || '', _hoyMx(), urlPdf, urlXlsx, fila.id);
  return { ok: true, urlPdf, urlXlsx };
};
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
  const m = /^data:image\\/(png|jpe?g);base64,([A-Za-z0-9+\\/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('El logotipo debe ser una imagen PNG o JPG.');
  const cli = db.prepare('SELECT id FROM clientes WHERE id=?').get(idCliente);
  if (!cli) throw new Error('No encuentro ese cliente.');
  const ext = m[1] === 'png' ? 'png' : 'jpg';
  const archivo = String(idCliente).replace(/[^A-Za-z0-9-]/g, '') + '.' + ext;
  fs.writeFileSync(path.join(DIR_LOGOS_CLIENTE, archivo), Buffer.from(m[2], 'base64'));
  const logoUrl = '/logos-clientes/' + archivo;
  db.prepare('UPDATE clientes SET logo_url=? WHERE id=?').run(logoUrl, cli.id);
  return { ok: true, logoUrl };
};
app.get('/descargar/reporte-mensual/:archivo', (req, res) => {
  const f = path.join(DIR_RM, path.basename(req.params.archivo));
  if (!/\\.(xlsx|pdf)$/.test(f) || !fs.existsSync(f)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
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
`;
srv = srv.replace(S_LISTEN, () => "/* /polizas-e2a-v1 */\n\n" + BLOQUE_SERVER + "\n\napp.listen(PORT, () => console.log('Orange Domotics local en http://localhost:' + PORT));");

/* ── reemplazos de public/polizas.html ── */
htm = htm.replace(H_SKELETON, () => H_SKELETON + `
      <div id="vistaRM" style="display:none"></div>`);
htm = htm.replace(H_VISTA_FN, () => H_VISTA_FN.replace("window.scrollTo(0,0);", "$('vistaRM').style.display = v==='rm'?'':'none';\n  window.scrollTo(0,0);"));
htm = htm.replace(H_AVISOS, () => H_AVISOS.replace("  });", `    if(p.reporteMensualPendiente){
      var rp = p.reporteMensualPendiente, atr = rp.estatus==='Atrasado';
      av += '<div class="pzAv'+(atr?' mal':'')+'"><span>'+(atr?'⚠️':'📝')+'</span><span><b>'+(atr?'Reporte mensual atrasado':'Toca enviar el reporte mensual')+'</b> · '+esc(p.cliente)+' · '+esc(rp.mesTexto)+' · '+(atr?'debía enviarse el ':'a más tardar ')+fmt(rp.limite)+'</span><span class="crece"></span><button class="btn pri" onclick="abrir(\\''+p.id+'\\')">Ver póliza</button></div>';
    }
  });`));
htm = htm.replace(H_TABLA, () => H_TABLA
  .replace('<th>Estado</th></tr>', '<th>Estado</th><th>Reporte mensual</th></tr>')
  .replace("+'</td><td>'+pillEstado(est)+'</td></tr>';", `+'</td><td>'+pillEstado(est)+'</td><td>'+(p.reporteMensualPendiente?pillEstado(p.reporteMensualPendiente.estatus)+'<div class="pzSub">'+esc(p.reporteMensualPendiente.mesTexto)+'</div>':(p.reporteMensual?'<span class="pzSub">Al día</span>':'<span class="pzSub">No lleva</span>'))+'</td></tr>';`));
htm = htm.replace(H_GRID_FIN, () => `   + '<div class="pzDato"><small>Vigencia</small><b>Desde '+fmtL(d.inicio)+'</b><span>Renueva el '+fmtL(d.renueva)+' · sigue corriendo mientras el cliente pague</span></div>'
   + (d.reporteMensual?'<div class="pzDato"><small>Área del reporte mensual</small><b>'+esc(d.area||'—')+'</b><span>Se cambia desde "Editar" · es propia de esta póliza</span></div>':'')
   + '</div>'+(d.notas?'<div style="padding:0 18px 16px;font-size:12.5px;color:var(--texto-2)">'+esc(d.notas)+'</div>':'')+'</div>';`);
htm = htm.replace(H_DET_FIN, () => `  h += '</div>';
  h += pzRMCardHtml(d);
  h += '<div class="tarjeta" style="margin-top:16px" id="pzRepTar"></div>';
  $('vistaDet').innerHTML = h;
  pzRepCarga('');
}`);
const BLOQUE_HTML = `/* ── polizas-e2b-v1: reporte mensual ── */
function pzRMPill(est){
  var m = {'En curso':'gris','Toca enviar':'ojo','Atrasado':'mal','PDF listo':'info','Enviado':'ok'};
  return '<span class="pill '+(m[est]||'gris')+'">'+esc(est)+'</span>';
}
function pzRMCardHtml(d){
  if(!d.reporteMensual) return '';
  var h = '<div class="tarjeta" style="margin-top:16px"><h3 class="tituloTarj">Reporte mensual</h3>'
    + '<div class="sub" style="padding:0 18px 12px;font-size:12px;color:var(--texto-2)">Lo que se hizo en el mes. Se envía al cliente la primera semana del mes siguiente, sin importar cuándo se factura.</div>';
  (d.reporteMensualRecientes||[]).forEach(function(m){
    var btn = m.estatus==='Enviado' ? '<button class="btn sec" onclick="pzRMAbrir(\\''+m.mes+'\\')">Ver</button>'
      : m.estatus==='PDF listo' ? '<button class="btn pri" onclick="pzRMAbrir(\\''+m.mes+'\\')">Ver / enviar</button>'
      : m.estatus==='En curso' ? '<button class="btn sec" onclick="pzRMAbrir(\\''+m.mes+'\\')">Ir capturando</button>'
      : '<button class="btn pri" onclick="pzRMAbrir(\\''+m.mes+'\\')">Elaborar reporte</button>';
    h += '<div class="pzOc'+(m.estatus==='Toca enviar'||m.estatus==='Atrasado'?' hoy':'')+'"><div class="per">'+m.mes+'</div>'
      + '<div class="mes"><div class="per" style="text-transform:capitalize">'+esc(pzRepNomMes(m.mes,true).toLowerCase())+'</div><div class="fech">'+esc(m.detalle||'')+'</div></div>'
      + '<div class="acc">'+pzRMPill(m.estatus)+btn+'</div></div>';
  });
  h += '</div>';
  return h;
}
var RM = null;
function pzRMAbrir(mes){
  if(!DET) return;
  capa(true,'Abriendo reporte mensual…');
  llama('polizaReporteMensualDetalle',[TOKEN, DET.id, mes||''], function(r){ capa(false); RM=r; pzRMPinta(); vista('rm'); }, function(e){ capa(false); aviso(emsg(e),'mal'); });
}
function pzRMVolver(){ abrir(DET.id); }
function pzRMEstado(txt, sel){
  var ops=['COMPLETADO','PENDIENTE','PROGRAMADO','EN PROCESO','EN SEGUIMIENTO'];
  return '<select class="rmIn" style="width:150px" '+sel+'>'+ops.map(function(o){ return '<option'+(o===txt?' selected':'')+'>'+o+'</option>'; }).join('')+'</select>';
}
function pzRMPinta(){
  var r = RM; if(!r) return;
  var listo = !!r.fechaGenerado;
  var h = '<div class="expCab" style="display:flex"><button class="btn sec" onclick="pzRMVolver()">←<span class="rotulo"> Póliza</span></button>'
    + '<div><div class="nom">'+esc(r.cliente)+' · Reporte mensual</div><div class="meta">'+esc(r.mesTexto)+' · '+pzRMPill(r.estatus)+'</div></div><div class="crece"></div>'
    + '<span>'+(listo?'<a class="btn sec" href="'+r.urlPdf+'" target="_blank">⇩ PDF</a> <a class="btn sec" href="'+r.urlXlsx+'" target="_blank">⇩ Excel</a> '+(r.enviado?'':'<button class="btn sec" onclick="pzRMMarcarEnviado()">Marcar como enviado</button>'):'')
    + ' <button class="btn sec" onclick="pzRMGuardar(false)">Guardar borrador</button> <button class="btn pri" onclick="pzRMGuardar(true)">Terminar y generar PDF</button></span></div>';
  h += '<main class="lienzo">';
  h += '<div class="tarjeta"><h3 class="tituloTarj">Reportes de técnicos</h3>'
    + '<div class="sub" style="padding:0 18px 12px;font-size:12px;color:var(--texto-2)">Salen los reportes del mes cubiertos por póliza. Quita la palomita al que no deba ir. La sección es el título bajo el que sale en el reporte.</div>';
  if(!r.items.length){
    h += '<div class="vacio"><b>Sin reportes cubiertos por póliza en este mes</b></div>';
  } else {
    h += '<div class="tablaWrap"><table><thead><tr><th style="text-align:center;width:70px">Va en el reporte</th><th style="width:90px">Fecha / Folio</th><th style="width:170px">Sección</th><th>Texto para el cliente</th><th style="width:170px">Estado</th></tr></thead><tbody>';
    r.items.forEach(function(x,i){
      h += '<tr><td style="text-align:center"><input type="checkbox" class="rmIn" data-i="'+i+'" data-f="incluir"'+(x.incluir?' checked':'')+' onchange="pzRMItemCambia('+i+',\\'incluir\\',this.checked)"></td>'
        + '<td class="fecha">'+fmt(x.fecha)+'<div class="pzSub"><b>'+esc(x.folio)+'</b></div></td>'
        + '<td><input class="rmIn" type="text" value="'+esc(x.seccion)+'" style="width:150px" placeholder="(general)" oninput="pzRMItemCambia('+i+',\\'seccion\\',this.value)"></td>'
        + '<td><textarea class="rmIn" rows="3" oninput="pzRMItemCambia('+i+',\\'texto\\',this.value)">'+esc(x.texto)+'</textarea></td>'
        + '<td>'+pzRMEstado(x.estatus,'onchange="pzRMItemCambia('+i+',\\'estatus\\',this.value)"')+'</td></tr>';
    });
    h += '</tbody></table></div>';
  }
  h += '</div>';
  h += '<div class="tarjeta" style="margin-top:16px"><h3 class="tituloTarj">Administración de TI</h3>'
    + '<div class="sub" style="padding:0 18px 12px;font-size:12px;color:var(--texto-2)">Lo que hace la oficina y no tiene reporte de técnico: altas de usuarios, respaldos, licencias, monitoreo, soporte remoto…</div>'
    + '<div class="tablaWrap"><table><thead><tr><th style="width:170px">Fecha</th><th style="width:170px">Sección</th><th>Actividad</th><th style="width:170px">Estado</th><th></th></tr></thead><tbody>';
  r.ti.forEach(function(x,i){
    h += '<tr><td><input class="rmIn" type="date" value="'+esc(x.fecha||'')+'" style="width:150px" oninput="pzRMTiCambia('+i+',\\'fecha\\',this.value)"></td>'
      + '<td><input class="rmIn" type="text" value="'+esc(x.seccion||'')+'" placeholder="(general)" style="width:150px" oninput="pzRMTiCambia('+i+',\\'seccion\\',this.value)"></td>'
      + '<td><input class="rmIn" type="text" value="'+esc(x.descripcion)+'" oninput="pzRMTiCambia('+i+',\\'descripcion\\',this.value)"></td>'
      + '<td>'+pzRMEstado(x.estatus,'onchange="pzRMTiCambia('+i+',\\'estatus\\',this.value)"')+'</td>'
      + '<td style="text-align:right"><button class="btnMini" onclick="pzRMTiQuitar('+i+')">Quitar</button></td></tr>';
  });
  h += '<tr><td colspan="5" style="text-align:right"><button class="btn sec" onclick="pzRMTiAgregar()">＋ Agregar</button></td></tr>';
  h += '</tbody></table></div></div>';
  h += '<div class="tarjeta" style="margin-top:16px"><h3 class="tituloTarj">Resumen ejecutivo / notas</h3>'
    + '<div style="padding:0 18px 16px"><textarea class="rmIn" rows="4" placeholder="Opcional. Sale en el recuadro del final del reporte." oninput="RM.resumen=this.value">'+esc(r.resumen||'')+'</textarea>'
    + (r.elaboradoPor?'<div class="pzSub" style="margin-top:8px">Elaborado por: '+esc(r.elaboradoPor)+(r.enviado?' · Enviado por '+esc(r.enviadoPor)+' el '+fmt(r.enviadoFecha):'')+'</div>':'')
    + '</div></div>';
  h += '</main>';
  $('vistaRM').innerHTML = h;
}
function pzRMItemCambia(i,campo,val){ RM.items[i][campo]=val; }
function pzRMTiCambia(i,campo,val){ RM.ti[i][campo]=val; }
function pzRMTiAgregar(){ RM.ti.push({fecha:'',seccion:'',descripcion:'',estatus:'COMPLETADO'}); pzRMPinta(); }
function pzRMTiQuitar(i){ RM.ti.splice(i,1); pzRMPinta(); }
function pzRMPayload(){
  return { resumen: RM.resumen||'', items: RM.items.map(function(x){ return {folio:x.folio, incluir:!!x.incluir, seccion:x.seccion, texto:x.texto, estatus:x.estatus}; }),
           ti: RM.ti.filter(function(x){ return String(x.descripcion||'').trim(); }) };
}
function pzRMGuardar(generar){
  if(!RM||!DET) return;
  capa(true, generar?'Generando…':'Guardando…');
  var fn = generar ? 'polizaReporteMensualGenerar' : 'polizaReporteMensualGuardar';
  llama(fn,[TOKEN, DET.id, RM.mes, pzRMPayload()], function(r){
    capa(false);
    if(r.faltaLogo){ pzRMLogoModal(r.idCliente); return; }
    aviso(generar?'Reporte generado.':'Borrador guardado.','ok');
    pzRMAbrir(RM.mes);
  }, function(e){ capa(false); aviso(emsg(e),'mal'); });
}
function pzRMMarcarEnviado(){
  if(!RM||!DET) return;
  capa(true,'Guardando…');
  llama('polizaReporteMensualMarcarEnviado',[TOKEN, DET.id, RM.mes], function(){ capa(false); aviso('Reporte marcado como enviado.','ok'); pzRMAbrir(RM.mes); }, function(e){ capa(false); aviso(emsg(e),'mal'); });
}
function pzRMLogoModal(idCliente){
  modal('<h3>Falta el logotipo del cliente</h3><p>Es necesario para generar el reporte; se guarda una sola vez y no se vuelve a pedir.</p>'
    + '<label class="l">Imagen del logotipo (PNG o JPG)</label><input type="file" id="rmLogoArch" accept="image/png,image/jpeg">'
    + '<div class="fila"><button class="btn sec" onclick="cierraModal()">Cancelar</button><button class="btn pri" onclick="pzRMLogoGuardar(\\''+idCliente+'\\')">Guardar y generar PDF</button></div>');
}
function pzRMLogoGuardar(idCliente){
  var inp = $('rmLogoArch'); var f = inp && inp.files && inp.files[0];
  if(!f){ aviso('Elige una imagen.','mal'); return; }
  var lec = new FileReader();
  lec.onload = function(){
    cierraModal(); capa(true,'Guardando logotipo…');
    llama('clienteLogoGuardar',[TOKEN, idCliente, lec.result], function(){ capa(false); pzRMGuardar(true); }, function(e){ capa(false); aviso(emsg(e),'mal'); });
  };
  lec.readAsDataURL(f);
}
`;
htm = htm.replace(H_PZREPNACEN, () => H_PZREPNACEN + "\n" + BLOQUE_HTML);
htm = htm.replace(H_PAYLOAD, () => H_PAYLOAD.replace("notas:F.notas,", "notas:F.notas, area:F.area,"));
htm = htm.replace(H_NOTAS_ROW, () => `   + '<div class="editRow"><label>Notas</label><input type="text" id="fNot" value="'+esc(F.notas)+'" style="flex:1;min-width:220px" oninput="F.notas=this.value"></div>'
   + '<div class="editRow"><label>Área del reporte mensual</label><input type="text" id="fArea" value="'+esc(F.area||'')+'" style="flex:1;min-width:220px" oninput="F.area=this.value" placeholder="Ej. SISTEMAS / TI"></div></div>';`);
htm = htm.replace(H_F_EDIT, () => H_F_EDIT.replace("notas:d.notas||'',", "notas:d.notas||'', area:d.area||'',"));
htm = htm.replace(H_F_NUEVA, () => H_F_NUEVA.replace("notas:'',", "notas:'', area:'',"));

if (veces(srv, 'polizas-e2b-v1') < 1) fallo('el bloque nuevo de server.js no quedó insertado.');
if (veces(htm, 'polizas-e2b-v1') < 1) fallo('el bloque nuevo de polizas.html no quedó insertado.');

/* ── sintaxis antes de escribir ── */
if (process.env.PZB_DEBUG) fs.writeFileSync(require('path').join(require('os').tmpdir(), 'debug-srv.js'), srv);
try { new vm.Script(require('module').wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }
[...htm.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=["'](?!text\/javascript)[^"']+["'])[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  try { new vm.Script(m[1], { filename: 'polizas.html#script' + i }); } catch (e) { fallo('un <script> de polizas.html quedaría con error de sintaxis: ' + e.message + '.'); }
});

const PY_B64 = 'IyEvdXNyL2Jpbi9lbnYgcHl0aG9uMwojIC0qLSBjb2Rpbmc6IHV0Zi04IC0qLQoiIiIKT1JBTkdFIERPTU9USUNTIOKAlCBHZW5lcmEgZWwgUkVQT1JURSBNRU5TVUFMIERFIEFDVElWSURBREVTIChQw7NsaXphcyBFdGFwYSAyYikgc29icmUgbGEKcGxhbnRpbGxhIHJlYWwgKGZvcm1hdG8gZGUgU2FyYSwgUmVwb3J0ZV9BY3RpdmlkYWRlcy54bHN4LCBzaW4gc3VzIGRhdG9zIGRlIGVqZW1wbG8pLgoKICBweXRob24zIGdlbmVyYXItcmVwb3J0ZS1tZW5zdWFsLnB5IGRhdG9zLmpzb24gc2FsaWRhLnhsc3gKCkxhIHBsYW50aWxsYSB0cmFlIGVsIGVuY2FiZXphZG8gKGRvcyBsb2dvcywgdMOtdHVsbywgTUVTLCDDgVJFQSwgZW5jYWJlemFkbyBkZSB0YWJsYSkgZW4gbGFzCmZpbGFzIDEtOCwgNzYgZmlsYXMgZW4gYmxhbmNvIHJlc2VydmFkYXMgcGFyYSBkYXRvcyAoOS04NCkgeSBlbCBwaWUgKFJFU1VNRU4gRUpFQ1VUSVZPL05PVEFTCisgZmlybWFzKSBlbiBsYXMgZmlsYXMgODUtOTQuIFNpIGxhcyBmaWxhcyBxdWUgbGxlZ2FuIGVuIGBkYXRvcy5qc29uYCBubyBjYWJlbiBlbiBlc2FzIDc2LApzZSBpbnNlcnRhbiBsYXMgcXVlIGZhbHRlbiBBTlRFUyBkZSBsYSBmaWxhIGRlbCBwaWUgeSBzZSByZWNvcnJlIHRvZG8gbG8gZGUgYWJham8gKG1pc21vCm3DqXRvZG8gYGRlc3BsYXphcigpYCBxdWUgeWEgdXNhIGdlbmVyYXItZXN0YWRvLWN1ZW50YS5weTogdmFsb3JlcywgZXN0aWxvcywgY29tYmluYWNpb25lcywKYWx0dXJhcyBlIGltw6FnZW5lcykuCiIiIgppbXBvcnQganNvbgppbXBvcnQgc3lzCmltcG9ydCBtYXRoCmZyb20gY29weSBpbXBvcnQgY29weQoKaW1wb3J0IG9wZW5weXhsCmZyb20gb3BlbnB5eGwuc3R5bGVzIGltcG9ydCBGb250LCBQYXR0ZXJuRmlsbCwgQWxpZ25tZW50CmZyb20gb3BlbnB5eGwuZHJhd2luZy5pbWFnZSBpbXBvcnQgSW1hZ2UgYXMgWExJbWFnZQpmcm9tIG9wZW5weXhsLmRyYXdpbmcuc3ByZWFkc2hlZXRfZHJhd2luZyBpbXBvcnQgVHdvQ2VsbEFuY2hvcgpmcm9tIG9wZW5weXhsLndvcmtzaGVldC5jZWxsX3JhbmdlIGltcG9ydCBDZWxsUmFuZ2UKClBSSU1FUkEgPSA5ICAgICAgICAgICMgcHJpbWVyYSBmaWxhIGRlIGRhdG9zIGVuIGxhIHBsYW50aWxsYQpSRVNFUlZBREFTID0gNzYgICAgICAjIGZpbGFzIGVuIGJsYW5jbyByZXNlcnZhZGFzICg5Li44NCkgYW50ZXMgZGVsIHBpZQpQSUVfSU5JQ0lPID0gODUgICAgICAgIyBmaWxhIGRlbCBwaWUgZW4gbGEgcGxhbnRpbGxhIChSRVNVTUVOIEVKRUNVVElWTyAvIE5PVEFTKQoKIyBDb2xvcmVzIEVYQUNUT1MgdG9tYWRvcyBkZWwgYXJjaGl2byByZWFsIGRlIFNhcmEgKFJlcG9ydGVfQWN0aXZpZGFkZXMueGxzeCk6CiMgQ09NUExFVEFETyB5IFRFUk1JTkFETyBjb21wYXJ0ZW4gZWwgdmVyZGUgKHNlIHVuaWZpY2FuKTsgRU4gUFJPQ0VTTyB5IEVOIFNFR1VJTUlFTlRPCiMgbm8gbGxldmFuIGNvbG9yIGVuIGVsIGZvcm1hdG8gZGUgU2FyYSAodGV4dG8gbm9ybWFsLCBzaW4gcmVsbGVubykg4oCUIHNlIHJlc3BldGEgdGFsIGN1YWwuCl9FU1RJTE9fRVNUQURPID0gewogICAgJ0NPTVBMRVRBRE8nOiAgICAoJ0ZGQzZFRkNFJywgJ0ZGMDA2MTAwJywgVHJ1ZSksCiAgICAnVEVSTUlOQURPJzogICAgICgnRkZDNkVGQ0UnLCAnRkYwMDYxMDAnLCBUcnVlKSwKICAgICdQRU5ESUVOVEUnOiAgICAgKCdGRkZGRUI5QycsICdGRjlDNTcwMCcsIFRydWUpLAogICAgJ1BST0dSQU1BRE8nOiAgICAoJ0ZGQjRDNkU3JywgJ0ZGMUY0OTdEJywgVHJ1ZSksCiAgICAnRU4gUFJPQ0VTTyc6ICAgIChOb25lLCBOb25lLCBGYWxzZSksCiAgICAnRU4gU0VHVUlNSUVOVE8nOiAoTm9uZSwgTm9uZSwgRmFsc2UpLAp9CgoKZGVmIGRlc3BsYXphcih3cywgZGVzZGUsIGspOgogICAgIiIiQmFqYSBrIGZpbGFzIHRvZG8gbG8gcXVlIGVzdMOhIGVuIGxhIGZpbGEgYGRlc2RlYCBvIG3DoXMgYWJham8gKHZhbG9yZXMsIGVzdGlsb3MsCiAgICBjb21iaW5hY2lvbmVzLCBhbHR1cmFzIGUgaW3DoWdlbmVzKS4gSWd1YWwgcXVlIGVuIGdlbmVyYXItZXN0YWRvLWN1ZW50YS5weS4iIiIKICAgIGlmIGsgPD0gMDoKICAgICAgICByZXR1cm4KICAgIHVsdGltYSA9IHdzLm1heF9yb3cKICAgIG1lcmdlcyA9IFtDZWxsUmFuZ2Uoc3RyKG0pKSBmb3IgbSBpbiB3cy5tZXJnZWRfY2VsbHMucmFuZ2VzXQogICAgZm9yIG0gaW4gbGlzdCh3cy5tZXJnZWRfY2VsbHMucmFuZ2VzKToKICAgICAgICBpZiBtLm1pbl9yb3cgPj0gZGVzZGU6CiAgICAgICAgICAgIHdzLnVubWVyZ2VfY2VsbHMoc3RyKG0pKQogICAgYWx0dXJhcyA9IHtyOiB3cy5yb3dfZGltZW5zaW9uc1tyXS5oZWlnaHQgZm9yIHIgaW4gcmFuZ2UoZGVzZGUsIHVsdGltYSArIDEpfQogICAgZm9yIHIgaW4gcmFuZ2UodWx0aW1hLCBkZXNkZSAtIDEsIC0xKToKICAgICAgICBmb3IgYyBpbiByYW5nZSgxLCA2KToKICAgICAgICAgICAgbyA9IHdzLmNlbGwocm93PXIsIGNvbHVtbj1jKQogICAgICAgICAgICBkID0gd3MuY2VsbChyb3c9ciArIGssIGNvbHVtbj1jKQogICAgICAgICAgICBkLnZhbHVlID0gby52YWx1ZQogICAgICAgICAgICBkLl9zdHlsZSA9IGNvcHkoby5fc3R5bGUpCiAgICAgICAgd3Mucm93X2RpbWVuc2lvbnNbciArIGtdLmhlaWdodCA9IGFsdHVyYXMuZ2V0KHIpCiAgICBmb3IgciBpbiByYW5nZShkZXNkZSwgZGVzZGUgKyBrKToKICAgICAgICBmb3IgYyBpbiByYW5nZSgxLCA2KToKICAgICAgICAgICAgd3MuY2VsbChyb3c9ciwgY29sdW1uPWMpLnZhbHVlID0gTm9uZQogICAgZm9yIG0gaW4gbWVyZ2VzOgogICAgICAgIGlmIG0ubWluX3JvdyA+PSBkZXNkZToKICAgICAgICAgICAgd3MubWVyZ2VfY2VsbHMoc3RhcnRfcm93PW0ubWluX3JvdyArIGssIGVuZF9yb3c9bS5tYXhfcm93ICsgaywKICAgICAgICAgICAgICAgICAgICAgICAgICAgIHN0YXJ0X2NvbHVtbj1tLm1pbl9jb2wsIGVuZF9jb2x1bW49bS5tYXhfY29sKQogICAgZm9yIGltIGluIHdzLl9pbWFnZXM6CiAgICAgICAgYSA9IGltLmFuY2hvcgogICAgICAgIGlmIGlzaW5zdGFuY2UoYSwgVHdvQ2VsbEFuY2hvcik6CiAgICAgICAgICAgIGlmIGEuX2Zyb20ucm93ICsgMSA+PSBkZXNkZToKICAgICAgICAgICAgICAgIGEuX2Zyb20ucm93ICs9IGsKICAgICAgICAgICAgICAgIGEudG8ucm93ICs9IGsKICAgICAgICAgICAgZWxpZiBhLnRvLnJvdyArIDEgPj0gZGVzZGU6CiAgICAgICAgICAgICAgICBhLnRvLnJvdyArPSBrCgoKZGVmIF9hbHR1cmEodGV4dG8sIGFuY2hvX2NvbD03OCk6CiAgICAiIiJBbHRvIGFwcm94aW1hZG8gKHB1bnRvcykgZGUgdW5hIGNlbGRhIGNvbiB3cmFwX3RleHQsIGEgfjc4IGNhcmFjdGVyZXMgcG9yIGzDrW5lYQogICAgKGNvbHVtbmEgREVTQ1JJUENJw5NOLCBDZW50dXJ5IEdvdGhpYyAxMCwgYW5jaG8gZGUgY29sdW1uYSA4NSkuIE1pc21vIHJlbmdsw7NuIGJhc2UKICAgIGRlIDEzLjIgcHQgcXVlIHlhIHVzYSBnZW5lcmFyLWVzdGFkby1jdWVudGEucHkuIiIiCiAgICB0ZXh0byA9IHN0cih0ZXh0byBvciAnJykKICAgIGxpbmVhcyA9IDAKICAgIGZvciBsaW5lYSBpbiB0ZXh0by5zcGxpdCgnXG4nKToKICAgICAgICBsaW5lYXMgKz0gbWF4KDEsIG1hdGguY2VpbChsZW4obGluZWEpIC8gYW5jaG9fY29sKSkKICAgIHJldHVybiBtYXgoMTUuMCwgbGluZWFzICogMTMuMiArIDYpCgoKZGVmIF9waW50YV9kYXRvKHdzLCByLCBmaWxhKToKICAgIGZlY2hhID0gZmlsYS5nZXQoJ2ZlY2hhJykgb3IgJycKICAgIGZvbGlvID0gZmlsYS5nZXQoJ2ZvbGlvJykKICAgIHRleHRvID0gZmlsYS5nZXQoJ3RleHRvJykgb3IgJycKICAgIGVzdGF0dXMgPSBzdHIoZmlsYS5nZXQoJ2VzdGF0dXMnKSBvciAnQ09NUExFVEFETycpLnVwcGVyKCkKICAgIGZpbGxfaGV4LCBjb2xvcl9oZXgsIG5lZ3JpdGEgPSBfRVNUSUxPX0VTVEFETy5nZXQoZXN0YXR1cywgKE5vbmUsIE5vbmUsIEZhbHNlKSkKCiAgICBjQiA9IHdzLmNlbGwocm93PXIsIGNvbHVtbj0yKQogICAgY0IudmFsdWUgPSAoZmVjaGEgKyAoJ1xuJyArIGZvbGlvIGlmIGZvbGlvIGVsc2UgJycpKQogICAgY0IuZm9udCA9IEZvbnQobmFtZT0nQ2VudHVyeSBHb3RoaWMnLCBzaXplPTEwLCBib2xkPWJvb2woZm9saW8pKQogICAgY0IuYWxpZ25tZW50ID0gQWxpZ25tZW50KGhvcml6b250YWw9J2NlbnRlcicsIHZlcnRpY2FsPSdjZW50ZXInLCB3cmFwX3RleHQ9VHJ1ZSkKCiAgICBjQyA9IHdzLmNlbGwocm93PXIsIGNvbHVtbj0zKQogICAgY0MudmFsdWUgPSB0ZXh0bwogICAgY0MuZm9udCA9IEZvbnQobmFtZT0nQ2VudHVyeSBHb3RoaWMnLCBzaXplPTEwKQogICAgY0MuYWxpZ25tZW50ID0gQWxpZ25tZW50KHZlcnRpY2FsPSdjZW50ZXInLCB3cmFwX3RleHQ9VHJ1ZSkKCiAgICBjRCA9IHdzLmNlbGwocm93PXIsIGNvbHVtbj00KQogICAgY0QudmFsdWUgPSBlc3RhdHVzCiAgICBjRC5mb250ID0gRm9udChuYW1lPSdDZW50dXJ5IEdvdGhpYycsIHNpemU9MTAsIGJvbGQ9bmVncml0YSwgY29sb3I9Y29sb3JfaGV4KQogICAgaWYgZmlsbF9oZXg6CiAgICAgICAgY0QuZmlsbCA9IFBhdHRlcm5GaWxsKGZpbGxfdHlwZT0nc29saWQnLCBmZ0NvbG9yPWZpbGxfaGV4LCBiZ0NvbG9yPWZpbGxfaGV4KQogICAgY0QuYWxpZ25tZW50ID0gQWxpZ25tZW50KGhvcml6b250YWw9J2NlbnRlcicsIHZlcnRpY2FsPSdjZW50ZXInKQoKICAgIHdzLnJvd19kaW1lbnNpb25zW3JdLmhlaWdodCA9IG1heChfYWx0dXJhKHRleHRvKSwgX2FsdHVyYShmZWNoYSwgMTQpKQoKCmRlZiBfcGludGFfc2VjY2lvbih3cywgciwgdGV4dG8pOgogICAgYyA9IHdzLmNlbGwocm93PXIsIGNvbHVtbj0zKQogICAgYy52YWx1ZSA9IHRleHRvCiAgICBjLmZvbnQgPSBGb250KG5hbWU9J0NlbnR1cnkgR290aGljJywgc2l6ZT0xMCkKICAgIHdzLnJvd19kaW1lbnNpb25zW3JdLmhlaWdodCA9IDE1LjAKCgpkZWYgbWFpbihydXRhX2pzb24sIHNhbGlkYSk6CiAgICBkID0ganNvbi5sb2FkKG9wZW4ocnV0YV9qc29uLCBlbmNvZGluZz0ndXRmLTgnKSkKICAgIHdiID0gb3BlbnB5eGwubG9hZF93b3JrYm9vayhkWydwbGFudGlsbGEnXSkKICAgIHdzID0gd2IuYWN0aXZlCgogICAgZmlsYXMgPSBkLmdldCgnZmlsYXMnLCBbXSkKICAgIG4gPSBsZW4oZmlsYXMpCiAgICBleHRyYSA9IG1heCgwLCBuIC0gUkVTRVJWQURBUykKICAgIGlmIGV4dHJhOgogICAgICAgIGRlc3BsYXphcih3cywgUElFX0lOSUNJTywgZXh0cmEpCgogICAgZm9yIGksIGZpbGEgaW4gZW51bWVyYXRlKGZpbGFzKToKICAgICAgICByID0gUFJJTUVSQSArIGkKICAgICAgICBpZiBmaWxhLmdldCgndGlwbycpID09ICdzZWNjaW9uJzoKICAgICAgICAgICAgX3BpbnRhX3NlY2Npb24od3MsIHIsIGZpbGEuZ2V0KCd0ZXh0bycpIG9yICcnKQogICAgICAgIGVsc2U6CiAgICAgICAgICAgIF9waW50YV9kYXRvKHdzLCByLCBmaWxhKQoKICAgIHdzWydCNSddID0gJ01FUzogJyArIHN0cihkLmdldCgnbWVzJykgb3IgJycpCiAgICB3c1snQjYnXSA9ICfDgVJFQTogJyArIHN0cihkLmdldCgnYXJlYScpIG9yICcnKQoKICAgIG5vdGFzMCA9IFBJRV9JTklDSU8gKyAxICsgZXh0cmEgICAgICAgICMgZmlsYSA4NiArIGV4dHJhOiBjYWphIGRlIFJFU1VNRU4gRUpFQ1VUSVZPL05PVEFTCiAgICByX2VsYWIgPSBQSUVfSU5JQ0lPICsgNiArIGV4dHJhICAgICAgICAjIGZpbGEgOTEgKyBleHRyYTogIkVsYWJvcmFkbyBwb3I6IgogICAgd3NbJ0InICsgc3RyKG5vdGFzMCldID0gZC5nZXQoJ3Jlc3VtZW4nKSBvciBOb25lCiAgICB3c1snQicgKyBzdHIocl9lbGFiKV0gPSAnRWxhYm9yYWRvIHBvcjogJyArIHN0cihkLmdldCgnZWxhYm9yYWRvUG9yJykgb3IgJycpLnVwcGVyKCkKCiAgICBsb2dvID0gZC5nZXQoJ2xvZ29DbGllbnRlJykKICAgIGlmIGxvZ286CiAgICAgICAgdHJ5OgogICAgICAgICAgICBpbWcgPSBYTEltYWdlKGxvZ28pCiAgICAgICAgICAgICMgbWlzbW8gdGFtYcOxbyBhcHJveGltYWRvIHF1ZSB0cmFlIGxhIHBsYW50aWxsYSBwYXJhIGVsIGxvZ28gZGUgT3JhbmdlCiAgICAgICAgICAgIGltZy53aWR0aCwgaW1nLmhlaWdodCA9IDI4MCwgODAKICAgICAgICAgICAgd3MuYWRkX2ltYWdlKGltZywgJ0MxJykKICAgICAgICBleGNlcHQgRXhjZXB0aW9uOgogICAgICAgICAgICBwYXNzICAgIyBlbCByZXBvcnRlIHNlIGdlbmVyYSBpZ3VhbCBzaW4gbG9nbyBzaSBlbCBhcmNoaXZvIG5vIGVzIHVuYSBpbWFnZW4gdsOhbGlkYQoKICAgIHVsdGltYV9maWxhID0gUElFX0lOSUNJTyArIDkgKyBleHRyYSAgICAjIGZpbGEgOTQgKyBleHRyYTogw7psdGltYSBkZWwgcGllIChmaXJtYSkKICAgIHdzLnByaW50X2FyZWEgPSAnQTE6RCcgKyBzdHIodWx0aW1hX2ZpbGEpCiAgICB3cy5wYWdlX3NldHVwLnBhcGVyU2l6ZSA9IDEgICAgICAgICAgICAgIyBDYXJ0YQogICAgd3MucGFnZV9zZXR1cC5maXRUb1dpZHRoID0gMQogICAgd3MucGFnZV9zZXR1cC5maXRUb0hlaWdodCA9IDAKICAgIHdzLnNoZWV0X3Byb3BlcnRpZXMucGFnZVNldFVwUHIgPSBvcGVucHl4bC53b3Jrc2hlZXQucHJvcGVydGllcy5QYWdlU2V0dXBQcm9wZXJ0aWVzKGZpdFRvUGFnZT1UcnVlKQoKICAgIHdiLnNhdmUoc2FsaWRhKQoKCmlmIF9fbmFtZV9fID09ICdfX21haW5fXyc6CiAgICBtYWluKHN5cy5hcmd2WzFdLCBzeXMuYXJndlsyXSkK';
const XLSX_B64 = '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';

if (SIM) { console.log('SIMULACRO (' + MARCA + '): las anclas coinciden y la sintaxis es válida; se modificarían server.js y polizas.html, y se escribirían generar-reporte-mensual.py y plantilla-reporte-mensual.xlsx. No escribí nada.'); process.exit(0); }

fs.copyFileSync(SRV, SRV + '.backup-' + TAG + '-' + sello);
fs.copyFileSync(HTM, HTM + '.backup-' + TAG + '-' + sello);
fs.writeFileSync(SRV, srv);
fs.writeFileSync(HTM, htm);
fs.writeFileSync(PY, Buffer.from(PY_B64, 'base64'));
fs.writeFileSync(PLANTILLA_XLSX, Buffer.from(XLSX_B64, 'base64'));

/* Verificación de sintaxis del .py recién escrito, EN ESTE SERVIDOR (que sí tiene python3). Si
   python3 no está disponible aquí (p. ej. una prueba en Windows), se omite con un aviso. */
let pyOk = true, pyMotivo = '';
try {
  execSync('python3 --version', { stdio: 'ignore' });
  try {
    execSync('python3 -c "import ast,sys; ast.parse(open(sys.argv[1], encoding=\'utf-8\').read())" ' + JSON.stringify(PY), { stdio: 'pipe' });
  } catch (e2) {
    pyOk = false; pyMotivo = String((e2.stderr && e2.stderr.toString()) || e2.message).slice(0, 400);
  }
} catch (e1) {
  console.log('Aviso: no encontré python3 en este entorno; no pude validar la sintaxis de generar-reporte-mensual.py aquí (sí se valida igual al generar el primer reporte real).');
}
if (!pyOk) {
  fs.copyFileSync(SRV + '.backup-' + TAG + '-' + sello, SRV);
  fs.copyFileSync(HTM + '.backup-' + TAG + '-' + sello, HTM);
  fs.unlinkSync(PY); fs.unlinkSync(PLANTILLA_XLSX);
  fallo('generar-reporte-mensual.py quedaría con error de sintaxis (' + pyMotivo + '); deshice todos los cambios.');
}

console.log('✓ server.js (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('✓ public/polizas.html (respaldo .backup-' + TAG + '-' + sello + ')');
console.log('✓ generar-reporte-mensual.py');
console.log('✓ plantilla-reporte-mensual.xlsx');
console.log('Listo (' + MARCA + '). Falta: node --check server.js && pm2 restart orange (toca server.js); Ctrl+F5 en Pólizas.');
console.log('Pendiente para ti: generar UN reporte mensual real (Condocasa o Acre) y revisar que el PDF/Excel salgan bien — no pude probar esa parte en mi equipo porque no tengo Python/LibreOffice instalados ahí.');
