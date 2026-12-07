/* aplicar-proyecto-sin-factura.js  (marca: proyecto-sin-factura-v1)
   Va DESPUÉS de: cierre-proyectos-v1, cobranza-desde-factura-v1, cobranza-pantalla-proyecto-v1, segunda-factura-v1,
                  cotizacion-una-vez-v1, cobranza-factura-v1, cobranza-factura-multi-v1, polizas (envoltura de cobranzaListar),
                  avisos-v2 (envoltura de cobranzaRegistrarPago), cot-editar-autorizada-v1 y usuarios-solo-admin-v1
                  (base: vivo del 18/11/2026 con esos dos encima).
   Es INDEPENDIENTE de aplicar-permisos-fase1.js (permisos-v2-v1): no usa ni toca las líneas del menú
   (data-ruta/data-permiso); los dos insertan antes de app.listen y antes de </body>, se aplican en cualquier orden.
   QUÉ HACE (en español, para Rodolfo):
     1) Proyectos › Administrativo: casilla "Sin factura (pago en efectivo)" arriba de "Registrar factura".
        La marca cualquiera con acceso a Administrativo. No se puede marcar si el proyecto ya tiene facturas.
        También se marca en un proyecto Cerrado (decisión 19/11): su estatus no cambia y su cuenta empieza a aceptar
        pagos "Sin factura / efectivo". Mientras está marcada se ocultan los controles para subir XML/PDF.
     2) CUENTA DUEÑA (decisión 19/11, opción A): si la cotización del proyecto ya se cobra en otra cuenta (por reportes,
        la misma regla de cotizacion-una-vez: la cuenta más antigua con un reporte del proyecto), NO se crea cuenta nueva:
        se cobra en ESA cuenta, con su IVA tal como está. Solo si no se cobra en ninguna, nace la cuenta del proyecto
        (igual que con la 1ª factura, con IVA). Si el proyecto tiene cuenta propia Y alguna cuenta por reportes con un reporte
        suyo quedó con saldo negativo (posible cobro doble; en duda se toma como doble), no se crea nada, el requisito avisa
        "La cotización puede estar cobrada en dos cuentas: … Revisa en Cobranza antes de registrar más pagos o cerrar." y
        la cuenta del proyecto no acepta pagos en efectivo hasta que se revise.
     3) Requisitos para cerrar con la casilla: el 4 dice "Sin factura (pago en efectivo)"; el 5 dice "Pagado al 100%"
        o "Falta cobrar $X (pagado $Y de $Z)" (cuenta propia, margen $1) / "Falta cobrar $X en COB-NNN (pagado $Y de $Z)"
        (cuenta dueña: pagado cuando TODA la cuenta queda en cero).
     4) Cobranza: la cuenta propia de un proyecto marcado muestra "Registrar pago" y la etiqueta "Sin factura · efectivo",
        sin el botón "+ Subir" factura. Cobranza abre una cuenta directo con /?p=cobranza&cuenta=COB-NNN
        (lo usa el botón "Registrar pago en Cobranza →").
     5) No se sube factura a un proyecto marcado (ni en Proyectos ni en su cuenta propia de Cobranza). En la cuenta propia
        de un proyecto NO marcado ya no se aceptan pagos sin factura. No se puede desmarcar si su cuenta propia ya tiene pagos.
     6) "Cerrado" ya no se elige en el desplegable de estatus (solo aparece si el proyecto ya está cerrado); el servidor
        rechaza pasar a Cerrado por edición. Archivar guarda el estatus anterior y Desarchivar lo restaura
        (si no hay registro, queda "Abierto"). Si al editar no llega estatus, se conserva el actual. El estatus se guarda
        en su forma oficial (Abierto, En proceso de cierre, Archivado; Cerrado solo si ya lo estaba) y cualquier otro se rechaza.
        No se puede desmarcar si la cotización ya se cobró en la cuenta dueña (evita cobrar dos veces al facturar después).
   Toca: server.js, public/proyectos.html y public/cobranza.html (respaldos *.backup-proyecto-sin-factura-<sello>).
   Nuevo en server.js: columnas proyectos.sin_factura / sin_factura_por / sin_factura_fecha / estatus_antes_archivo;
     api.proyectoSinFactura; reasigna _cierreEvalua (envolviendo la original) y sincronizarCobranza (misma lógica que la
     original, comprobada por huella, + regla de cuenta dueña); envuelve api.adminProyecto, api.guardarFacturaAnticipo,
     api.cobranzaSubirFactura, api.cobranzaRegistrarPago, api.actualizarProyecto, api.cobranzaDetalle y api.cobranzaListar.
   Aborta sin escribir si algo no coincide.
   Uso (en /root/orange-local):  node aplicar-proyecto-sin-factura.js --simular
                                 node aplicar-proyecto-sin-factura.js ; node --check server.js ; pm2 restart orange   (luego Ctrl+F5)
   Reversa: copiar los *.backup-proyecto-sin-factura-<sello> sobre los originales y pm2 restart orange.
            (Las 4 columnas nuevas se quedan en la BD sin estorbar; las cuentas de Cobranza creadas por la casilla
             y sus pagos se quedan como estén.) */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module'), crypto = require('crypto');
const SIM = process.argv.includes('--simular');
const MARCA = 'proyecto-sin-factura-v1', TAG = 'proyecto-sin-factura';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js');
const PRY = path.join(DIR, 'public', 'proyectos.html');
const COB = path.join(DIR, 'public', 'cobranza.html');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
for (const f of [SRV, PRY, COB]) if (!fs.existsSync(f)) fallo('No encuentro ' + f + '.');
let srv = fs.readFileSync(SRV, 'utf8'), pry = fs.readFileSync(PRY, 'utf8'), cob = fs.readFileSync(COB, 'utf8');

/* ── idempotencia: todos marcados = nada que hacer; mezcla = estados distintos ── */
const estado = [['server.js', srv], ['proyectos.html', pry], ['cobranza.html', cob]].map(([n, t]) => [n, t.includes(MARCA)]);
if (estado.every(x => x[1])) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (estado.some(x => x[1])) fallo('Los archivos no están en el mismo estado: con ' + MARCA + ' = ' + estado.filter(x => x[1]).map(x => x[0]).join(', ') +
  '; sin ella = ' + estado.filter(x => !x[1]).map(x => x[0]).join(', ') + '.');

const veces = (t, s) => t.split(s).length - 1;
const anclas = [];
function unico(t, s, etiqueta) {
  const n = veces(t, s);
  if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.');
  anclas.push(etiqueta);
}
/* reemplazo exacto de un fragmento que aparece 1 vez (por función: $& y $1 no se interpretan) */
function cambia(t, viejo, nuevo, etiqueta) { unico(t, viejo, etiqueta); return t.replace(viejo, () => nuevo); }

/* ── lo que debe existir (se comprueba, no se modifica) ── */
[
  'function _cierreEvalua(token, p) {',
  'function sincronizarCobranza(u) {',
  'function calcCuenta(c) {',
  'function proyectosDeCuenta(idCuenta) {',
  'function _trasladaPagosProy(p, idCuenta) {',
  'function _avisaCuentasPorReportes(p, idCuenta) {',
  'WHERE r.id_proyecto=? GROUP BY c.id ORDER BY c.fecha_alta, c.id LIMIT 1',   /* regla de cuenta dueña (cotizacion-una-vez-v1) */
  'function exigirAdministrativo(token)',
  'function exigirCobranza(token)',
  'api.actualizarProyecto = (token, id, d) => {',
  'api.cobranzaDetalle = (token, id) => {',
  'const _adminBaseSF = api.adminProyecto;',             /* la versión efectiva de adminProyecto (segunda-factura-v1) */
  'const _guardaFacturaDF = api.guardarFacturaAnticipo;', /* la efectiva de guardarFacturaAnticipo (cobranza-desde-factura-v1) */
  'const _subirFacturaBase = api.cobranzaSubirFactura;',  /* la efectiva de cobranzaSubirFactura (cobranza-factura-multi-v1) */
  'const _avBasePago = api.cobranzaRegistrarPago;',       /* la efectiva de cobranzaRegistrarPago (avisos-v2) */
  'const _listarCobPz = api.cobranzaListar;',             /* la efectiva de cobranzaListar (polizas) */
  'CREATE TABLE IF NOT EXISTS cobranza_factura_cuentas'
].forEach(a => unico(srv, a, 'server.js: ' + a));
/* sincronizarCobranza se reemplaza por una copia con la regla de cuenta dueña: solo si la original es EXACTAMENTE la conocida */
{
  const a = srv.indexOf('function sincronizarCobranza(u) {'), b = srv.indexOf('function calcCuenta(c) {');
  const h = (a >= 0 && b > a) ? crypto.createHash('sha1').update(srv.slice(a, b), 'utf8').digest('hex') : '';
  if (h !== '4d897e153457ae073ec786ce8ca5c61f4138ed7c') fallo('sincronizarCobranza no es la versión conocida (huella ' + (h || 'no encontrada') + ').');
  anclas.push('server.js: sincronizarCobranza (huella sha1 4d897e15…)');
}
['function pintaAdmin(){', 'function cargarAdmin(){', 'function toggleEditar(){', '<select id="edEst">', '<div id="vistaLista">',
 'window.cierreRefresca = refrescaChk;', '/* segunda-factura-v1 */'].forEach(a => unico(pry, a, 'proyectos.html: ' + a));
['function pintaCentro(){', 'function cuentaDe(){', 'function cargar(){ recarga(ELEGIDO); }', "FILTRO = 'cobrar', ELEGIDO = '',",
 'onclick="fcAbreSubir()">+ Subir</button>'].forEach(a => unico(cob, a, 'cobranza.html: ' + a));

/* ══════════════════════════ server.js: bloque antes de app.listen ══════════════════════════
   OJO: dentro de String.raw no hay comillas invertidas ni "${". */
const SRV_SNIPPET = String.raw`/* ═══════════ proyecto-sin-factura-v1: proyecto pagado en efectivo, sin factura ═══════════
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

`;

/* ══════════════════════════ proyectos.html ══════════════════════════ */
const PRY_SNIPPET = String.raw`<!-- proyecto-sin-factura-v1 -->
<style>
  /* proyecto-sin-factura-v1 (maqueta aprobada 18/11) */
  .sinFact{display:flex;gap:10px;align-items:flex-start;border:1px solid var(--linea);border-radius:11px;padding:11px 13px;background:var(--sup-2);font-size:13px;margin:12px 0;cursor:pointer}
  .sinFact input{margin-top:4px;accent-color:var(--naranja);width:16px;height:16px;flex-shrink:0}
  .sinFact small{display:block;color:var(--texto-3);font-size:11.5px}
  .sinFact.on{border-color:var(--naranja);background:var(--naranja-suave)}
</style>
<script>
/* proyecto-sin-factura-v1: casilla "Sin factura (pago en efectivo)" en Administrativo, "Cerrado" fuera del desplegable,
   franja de listos para cerrar sin "factura pagada" en los proyectos sin factura */
(function(){
  var SF = { ocupado: false };
  function g(id){ return document.getElementById(id); }
  function fechaDMA(f){ var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : String(f || ''); }
  function dinero(n, mon){ return (mon === 'USD' ? 'US$' : '$') + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function oculta(el){ if (el) el.style.display = 'none'; }

  /* ── Administrativo: se pinta encima de lo que ya pinta pintaAdmin (no se reescribe la original) ── */
  var _pa = window.pintaAdmin;
  window.pintaAdmin = function(){
    var r = _pa.apply(this, arguments);
    try { sfPinta(); } catch (e) { if (window.console) console.error('proyecto-sin-factura', e); }
    return r;
  };
  function sfPinta(){
    if (!ADM || !ADM.sinFactura) return;
    var sec = g('secAdministrativo'); if (!sec) return;
    var left = sec.querySelector('.tarjeta'); if (!left || !left.children.length) return;
    var S = ADM.sinFactura, on = !!S.activo;
    var conPagos = on && S.pagosPropia > 0, conPagosDuena = on && S.pagosDuena > 0;
    var bloq = on ? (conPagos || conPagosDuena) : !S.puede;
    var txt;
    if (on) txt = 'Marcado' + (S.por ? ' por ' + esc(S.por) : '') + (S.fecha ? ' el ' + esc(fechaDMA(S.fecha)) : '') + '.' +
                  (conPagos ? ' Ya hay pagos registrados en ' + esc(S.cuentaPropia) + ': no se puede desmarcar.' :
                   conPagosDuena ? ' No se puede quitar la marca: la cotización de este proyecto se cobra en ' + esc(S.cuentaDuena) + ' y esa cuenta ya tiene pagos registrados. Si el cliente ahora quiere factura, revisa esa cuenta en Cobranza y anula los pagos que correspondan a este proyecto.' : '');
    else if (!S.puede) txt = 'No se puede marcar: este proyecto ya tiene facturas registradas.';
    else txt = 'Márcalo si el cliente paga sin factura. Ya no se pedirá factura para cerrar el proyecto: se pedirá que esté <b>pagado al 100%</b>. Se cobra el total con IVA.';
    var h = '<label class="sinFact' + (on ? ' on' : '') + '" id="sfCasilla"' + (bloq ? ' style="opacity:.55;cursor:not-allowed"' : '') + '>' +
            '<input type="checkbox" id="sfChk"' + (on ? ' checked' : '') + (bloq || SF.ocupado ? ' disabled' : '') + '>' +
            '<div><b>Sin factura (pago en efectivo)</b><small>' + txt + '</small></div></label>' +
            '<div class="admAviso mal" id="sfErr" style="display:none;margin:-4px 0 10px"></div>';
    left.children[0].insertAdjacentHTML('afterend', h);
    var chk = g('sfChk');
    if (chk) chk.onchange = function(){ sfCambia(this.checked); };
    if (!on) return;
    /* marcado: pill, se ocultan los controles de factura y el "ESPERADO", se muestra cómo va el cobro */
    var pill = left.children[0].querySelector('.pill');
    if (pill) { pill.className = 'pill info'; pill.textContent = 'Sin factura · efectivo'; }
    var t = g('admTipo'); if (t) oculta(t.parentElement);
    oculta(left.querySelector('.admGrid'));
    oculta(g('admLect'));
    var bg = g('admGuarda'); if (bg) oculta(bg.parentElement);
    oculta(g('admBarra'));
    var esp = g('admEspEt'); if (esp && esp.closest) oculta(esp.closest('.tarjeta'));
    var ce = ADM.cobroEfectivo, a = '', idc = '';
    if (ce && ce.modo === 'doble') {
      idc = ce.idCuenta;
      a = '<div class="admAviso ojo" id="sfAviso"><b>' + esc(ce.mensaje || '') + '</b></div>';
    } else if (ce && ce.modo === 'duena') {
      idc = ce.idCuenta;
      a = '<div class="admAviso ok" id="sfAviso"><b>Este proyecto se cobra sin factura.</b> Su cotización se cobra en la cuenta <b>' + esc(ce.idCuenta) + '</b>, junto con lo demás de esa cuenta. ' +
          'Total de la cuenta' + (Number(ce.ivaPct) > 0 ? ' con IVA' : ' sin IVA') + ': <b>' + dinero(ce.total, ce.moneda) + '</b> · Pagado: <b>' + dinero(ce.pagado, ce.moneda) + '</b> · Falta: <b>' + dinero(ce.saldo, ce.moneda) + '</b></div>';
    } else if (ce) {
      idc = ce.idCuenta;
      a = '<div class="admAviso ok" id="sfAviso"><b>Este proyecto se cobra sin factura.</b> Total a cobrar con IVA: <b>' + dinero(ce.total, ce.moneda) + '</b> · Pagado: <b>' + dinero(ce.pagado, ce.moneda) + '</b> · Falta: <b>' + dinero(ce.saldo, ce.moneda) + '</b></div>';
    } else {
      a = '<div class="admAviso ojo" id="sfAviso"><b>Este proyecto se cobra sin factura.</b> Todavía no tiene cuenta en Cobranza: vuelve a abrir esta pestaña en un momento.</div>';
    }
    a += '<div style="display:flex;gap:8px;align-items:center;margin-top:12px;flex-wrap:wrap">' +
         '<button class="btn pri" type="button" onclick="sfIrCobranza(\'' + esc(idc) + '\')">Registrar pago en Cobranza →</button>' +
         '<span style="font-size:12px;color:var(--texto-3)">Para quitar la marca, desmarca la casilla (solo si después sí habrá factura).</span></div>';
    left.insertAdjacentHTML('beforeend', a);
  }
  function sfCambia(marcar){
    if (SF.ocupado || !PROY) return;
    SF.ocupado = true;
    var chk = g('sfChk'); if (chk) chk.disabled = true;
    var er = g('sfErr'); if (er) { er.textContent = ''; er.style.display = 'none'; }
    var id = PROY.id;
    google.script.run
      .withSuccessHandler(function(){
        SF.ocupado = false;
        if (!PROY || PROY.id !== id) return;
        cargarAdmin();
        if (window.cierreRefresca) window.cierreRefresca();
      })
      .withFailureHandler(function(e){
        SF.ocupado = false;
        var c = g('sfChk'); if (c) { c.checked = !marcar; c.disabled = false; }
        var x = g('sfErr'); if (x) { x.textContent = (e && e.message) ? e.message : String(e); x.style.display = ''; }
      })
      .proyectoSinFactura(TOKEN, id, !!marcar);
  }
  /* Cobranza abre la cuenta con ?cuenta=COB-NNN */
  window.sfIrCobranza = function(idc){ window.location.href = '/?p=cobranza' + (idc ? '&cuenta=' + encodeURIComponent(idc) : ''); };

  /* ── Editar proyecto: "Cerrado" solo aparece si el proyecto ya está cerrado ── */
  var _te = window.toggleEditar;
  window.toggleEditar = function(){
    var r = _te.apply(this, arguments);
    try { sfEstatus(); } catch (e) { if (window.console) console.error('proyecto-sin-factura', e); }
    return r;
  };
  function sfEstatus(){
    var s = g('edEst'); if (!s || !EDITANDO || !PROY) return;
    var cerrado = String(PROY.estatus || '').trim().toLowerCase() === 'cerrado', opt = null, i;
    for (i = 0; i < s.options.length; i++) if (s.options[i].value === 'Cerrado') opt = s.options[i];
    if (cerrado && !opt) {
      var o = document.createElement('option'); o.textContent = 'Cerrado'; o.value = 'Cerrado';
      var arch = null; for (i = 0; i < s.options.length; i++) if (s.options[i].value === 'Archivado') arch = s.options[i];
      s.insertBefore(o, arch);
    } else if (!cerrado && opt) opt.remove();
    s.value = cerrado ? 'Cerrado' : (PROY.estatus || 'Abierto');
    if (!g('sfEstNota')) s.insertAdjacentHTML('afterend', '<div id="sfEstNota" style="flex-basis:100%;padding-left:90px;font-size:11.5px;color:var(--texto-3)">Para cerrar el proyecto usa el botón "Cerrar proyecto" cuando cumpla los requisitos.</div>');
  }

  /* ── Franja "Proyectos listos para cerrar": en un proyecto sin factura no dice "factura pagada" ── */
  function sfFranja(){
    var el = g('cierreAviso'); if (!el) return;
    var sf = {}; (LISTA || []).forEach(function(p){ if (Number(p.sin_factura) === 1) sf[p.id] = 1; });
    el.querySelectorAll('.cierreFila .nom').forEach(function(n){
      var m = (n.getAttribute('onclick') || '').match(/abrirProyecto\('([^']+)'\)/), s = n.querySelector('small');
      if (m && s && sf[m[1]] && s.textContent.indexOf('factura pagada') >= 0) s.textContent = s.textContent.replace('factura pagada', 'pagado en efectivo');
    });
  }
  var vl = g('vistaLista');
  if (vl && window.MutationObserver) new MutationObserver(function(){ try { sfFranja(); } catch (e) {} }).observe(vl, { childList: true, subtree: true });
})();
</script>
`;
const ANC_DESARCH = "    estatus: archivar ? 'Archivado' : 'Cerrado',";
const NUE_DESARCH = "    estatus: archivar ? 'Archivado' : 'Abierto', restaurarEstatus: !archivar,   /* proyecto-sin-factura-v1: desarchivar restaura el estatus que tenía al archivarse (lo decide el servidor) */";

/* ══════════════════════════ cobranza.html ══════════════════════════ */
const ANC_RAMA = "} else if (c.tipo === 'proyecto') {   /* cobranza-pantalla-proyecto-v1 */";
const NUE_RAMA = "} else if (c.tipo === 'proyecto' && !c.sinFactura) {   /* cobranza-pantalla-proyecto-v1 · proyecto-sin-factura-v1: sin factura = formulario de pago normal */";
const COB_SNIPPET = String.raw`<!-- proyecto-sin-factura-v1 -->
<style>
  /* proyecto-sin-factura-v1: la cuenta de un proyecto sin factura no sube facturas */
  body.sfCuenta #fcCard button[onclick="fcAbreSubir()"]{display:none}
</style>
<script>
/* proyecto-sin-factura-v1: etiqueta "Sin factura · efectivo" y apertura directa de una cuenta con ?cuenta=COB-NNN */
(function(){
  try {
    var q = new URLSearchParams(location.search).get('cuenta');
    if (q && /^[A-Z]+-\d+$/i.test(q)) { ELEGIDO = q.toUpperCase(); try { history.replaceState(null, '', '/?p=cobranza'); } catch (e) {} }
  } catch (e) { /* sin parámetro */ }
  var orig = window.pintaCentro;
  if (typeof orig !== 'function') return;
  window.pintaCentro = function(){
    var r = orig.apply(this, arguments);
    try {
      var c = (typeof cuentaDe === 'function') ? cuentaDe() : null;
      var sf = !!(c && c.tipo === 'proyecto' && c.sinFactura);
      document.body.classList.toggle('sfCuenta', sf);
      var k = document.querySelector('#centro .cab2 .k');
      if (sf && k && !k.querySelector('.sfPill')) k.insertAdjacentHTML('beforeend', ' <span class="pill info sfPill" style="margin-left:6px;vertical-align:middle">Sin factura · efectivo</span>');
    } catch (e) { /* queda la pantalla de siempre */ }
    return r;
  };
})();
</script>
`;

/* ── aplicar en memoria ── */
const ANC_SRV = 'app.listen(PORT,';
unico(srv, ANC_SRV, 'server.js: app.listen(PORT,');
srv = srv.replace(ANC_SRV, () => SRV_SNIPPET + ANC_SRV);

pry = cambia(pry, ANC_DESARCH, NUE_DESARCH, 'proyectos.html: ' + ANC_DESARCH.trim());
unico(pry, '</body>', 'proyectos.html: </body>');
pry = pry.replace('</body>', () => PRY_SNIPPET + '</body>');

cob = cambia(cob, ANC_RAMA, NUE_RAMA, 'cobranza.html: ' + ANC_RAMA);
unico(cob, '</body>', 'cobranza.html: </body>');
cob = cob.replace('</body>', () => COB_SNIPPET + '</body>');

/* ── comprobaciones en memoria ── */
[['server.js', srv], ['proyectos.html', pry], ['cobranza.html', cob]].forEach(([n, t]) => { if (!t.includes(MARCA)) fallo(n + ' quedaría sin la marca ' + MARCA + '.'); });
if (veces(pry, '</body>') !== 1 || veces(cob, '</body>') !== 1) fallo('Quedaría más de un </body>.');
if (/\balert\(|\bconfirm\(|\bprompt\(/.test(PRY_SNIPPET + COB_SNIPPET)) fallo('El código nuevo de pantalla trae alert/confirm/prompt.');
if (veces(srv, '_cierreEvalua = function (token, p) {') !== 1 || veces(srv, 'sincronizarCobranza = function (u) {') !== 1) fallo('Las reasignaciones no quedaron una sola vez.');
if (srv.indexOf(SRV_SNIPPET) > srv.indexOf(ANC_SRV)) fallo('El bloque del servidor no quedó antes de app.listen.');

/* ── sintaxis antes de escribir ── */
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }
const RX_SCRIPT = /<script(?![^>]*\bsrc=)(?![^>]*type=["'](?!text\/javascript)[^"']+["'])[^>]*>([\s\S]*?)<\/script>/gi;
[['proyectos.html', pry], ['cobranza.html', cob]].forEach(([n, t]) => {
  [...t.matchAll(RX_SCRIPT)].forEach((m, i) => {
    try { new vm.Script(m[1], { filename: n + '#script' + i }); } catch (e) { fallo('un <script> de ' + n + ' quedaría con error de sintaxis: ' + e.message + '.'); }
  });
});

/* ── escribir (o simular) ── */
const cambios = [[SRV, srv], [PRY, pry], [COB, cob]];
console.log('Anclas verificadas (1 vez cada una): ' + anclas.length);
anclas.forEach(a => console.log('  · ' + a));
if (SIM) { console.log('SIMULACRO (' + MARCA + '): se modificarían ' + cambios.map(c => path.basename(c[0])).join(', ') + '. No escribí nada.'); process.exit(0); }
cambios.forEach(([f]) => fs.copyFileSync(f, f + '.backup-' + TAG + '-' + sello));
cambios.forEach(([f, t]) => { fs.writeFileSync(f, t); console.log('✓ ' + path.basename(f) + ' (respaldo .backup-' + TAG + '-' + sello + ')'); });
console.log('Listo. Revisa con: node --check server.js ; luego pm2 restart orange y recarga Proyectos y Cobranza con Ctrl+F5.');
