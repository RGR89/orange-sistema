/* modules/facturacion.js — Facturación CFDI 4.0 con Facturapi (facturacion-f1, 14/12/2026)
   Fase 1: datos fiscales del cliente (receptor) + guardia propia del módulo "facturacion".
     · Columnas nuevas en clientes (idempotente): rfc, razon_social, regimen_fiscal, cp_fiscal, uso_cfdi,
       correo_facturacion, facturapi_id.
     · Envuelve getDatosClientes / crearCliente / actualizarCliente: lee y guarda los datos fiscales junto con
       el cliente. Solo se tocan si el campo viene en la petición (las llamadas internas, p. ej. Cotizaciones
       al crear un cliente al vuelo, no los borran).
     · Guardia propia (no depende del modo del Candado, que puede estar en "registro"):
       cambiar datos fiscales pide Editar en Clientes o en Facturación (o ser administrador).
     · facturacionEstado: dice si hay llave de Facturapi (sandbox o producción) y qué puede hacer el usuario.
   La llave va en .env (FACTURAPI_KEY=sk_test_… en .81). Nunca se guarda en la BD ni se devuelve a la pantalla.
   server.js lo carga ANTES de 'permisos-candado' (el candado envuelve las funciones al cargar). */
const { db } = require('../db');
const { exigir } = require('../lib/sesion');

/* c_RegimenFiscal (SAT). f = aplica a persona física, m = a persona moral. */
const REGIMENES = [
  { c: '601', t: 'General de Ley Personas Morales', f: 0, m: 1 },
  { c: '603', t: 'Personas Morales con Fines no Lucrativos', f: 0, m: 1 },
  { c: '605', t: 'Sueldos y Salarios e Ingresos Asimilados a Salarios', f: 1, m: 0 },
  { c: '606', t: 'Arrendamiento', f: 1, m: 0 },
  { c: '607', t: 'Régimen de Enajenación o Adquisición de Bienes', f: 1, m: 0 },
  { c: '608', t: 'Demás ingresos', f: 1, m: 0 },
  { c: '610', t: 'Residentes en el Extranjero sin Establecimiento Permanente en México', f: 1, m: 1 },
  { c: '611', t: 'Ingresos por Dividendos (socios y accionistas)', f: 1, m: 0 },
  { c: '612', t: 'Personas Físicas con Actividades Empresariales y Profesionales', f: 1, m: 0 },
  { c: '614', t: 'Ingresos por intereses', f: 1, m: 0 },
  { c: '615', t: 'Régimen de los ingresos por obtención de premios', f: 1, m: 0 },
  { c: '616', t: 'Sin obligaciones fiscales', f: 1, m: 0 },
  { c: '620', t: 'Sociedades Cooperativas de Producción que optan por diferir sus ingresos', f: 0, m: 1 },
  { c: '621', t: 'Incorporación Fiscal', f: 1, m: 0 },
  { c: '622', t: 'Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras', f: 0, m: 1 },
  { c: '623', t: 'Opcional para Grupos de Sociedades', f: 0, m: 1 },
  { c: '624', t: 'Coordinados', f: 0, m: 1 },
  { c: '625', t: 'Actividades Empresariales con ingresos a través de Plataformas Tecnológicas', f: 1, m: 0 },
  { c: '626', t: 'Régimen Simplificado de Confianza', f: 1, m: 1 }
];
/* c_UsoCFDI (SAT) que puede elegir el receptor. CP01 (pagos) y CN01 (nómina) los pone el sistema, no el cliente. */
const USOS = [
  { c: 'G01', t: 'Adquisición de mercancías' },
  { c: 'G02', t: 'Devoluciones, descuentos o bonificaciones' },
  { c: 'G03', t: 'Gastos en general' },
  { c: 'I01', t: 'Construcciones' },
  { c: 'I02', t: 'Mobiliario y equipo de oficina por inversiones' },
  { c: 'I03', t: 'Equipo de transporte' },
  { c: 'I04', t: 'Equipo de cómputo y accesorios' },
  { c: 'I05', t: 'Dados, troqueles, moldes, matrices y herramental' },
  { c: 'I06', t: 'Comunicaciones telefónicas' },
  { c: 'I07', t: 'Comunicaciones satelitales' },
  { c: 'I08', t: 'Otra maquinaria y equipo' },
  { c: 'D01', t: 'Honorarios médicos, dentales y gastos hospitalarios' },
  { c: 'D02', t: 'Gastos médicos por incapacidad o discapacidad' },
  { c: 'D03', t: 'Gastos funerales' },
  { c: 'D04', t: 'Donativos' },
  { c: 'D05', t: 'Intereses reales por créditos hipotecarios (casa habitación)' },
  { c: 'D06', t: 'Aportaciones voluntarias al SAR' },
  { c: 'D07', t: 'Primas por seguros de gastos médicos' },
  { c: 'D08', t: 'Gastos de transportación escolar obligatoria' },
  { c: 'D09', t: 'Depósitos en cuentas para el ahorro, primas de pensiones' },
  { c: 'D10', t: 'Pagos por servicios educativos (colegiaturas)' },
  { c: 'S01', t: 'Sin efectos fiscales' }
];
const CAMPOS_FISCALES = ['rfc', 'razon_social', 'regimen_fiscal', 'cp_fiscal', 'uso_cfdi', 'correo_facturacion'];
const RFC_GENERICOS = ['XAXX010101000', 'XEXX010101000'];

module.exports = function cargar(ctx) {
  const { api } = ctx;

  /* ───────── migración (idempotente) ───────── */
  (function columnasFiscales() {
    const cols = [['rfc', 'TEXT'], ['razon_social', 'TEXT'], ['regimen_fiscal', 'TEXT'], ['cp_fiscal', 'TEXT'],
      ['uso_cfdi', "TEXT DEFAULT 'G03'"], ['correo_facturacion', 'TEXT'], ['facturapi_id', 'TEXT']];
    try {
      const ya = db.prepare('PRAGMA table_info(clientes)').all().map(c => c.name);
      const nuevas = cols.filter(([n]) => ya.indexOf(n) < 0);
      nuevas.forEach(([n, t]) => db.exec('ALTER TABLE clientes ADD COLUMN ' + n + ' ' + t));
      if (nuevas.length) console.log('[facturacion] columnas fiscales agregadas a clientes: ' + nuevas.map(c => c[0]).join(', '));
    } catch (e) { console.error('[facturacion] columnas fiscales:', e.message); }
  })();

  /* ───────── permisos (guardia propia) ───────── */
  function _permV2(u) {
    try { const r = db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(u.id); const q = r && r.permisos_v2 ? JSON.parse(r.permisos_v2) : null; return q && q.m ? q : null; }
    catch (e) { return null; }
  }
  function _esAdmin(u) { return !!(u && u.nivel === 'Administrador total' && u.accesos && u.accesos.personal); }
  /* 0 Sin acceso · 1 Ver · 2 Editar en el módulo pedido. Sin permisos_v2: Facturación solo el administrador;
     los demás módulos, lo que diga accesos (como antes de la Fase 1). */
  function _nivel(u, modulo) {
    if (_esAdmin(u)) return 2;
    const q = _permV2(u);
    if (q) { if (Array.isArray(q.e) && q.e.includes('usuarios')) return 2; const n = Number(q.m[modulo]); return n === 1 || n === 2 ? n : 0; }
    if (modulo === 'facturacion') return 0;
    return (u.accesos || {})[modulo] ? 2 : 0;
  }
  function _especial(u, clave) {
    if (_esAdmin(u)) return true;
    const q = _permV2(u);
    return !!(q && Array.isArray(q.e) && (q.e.includes('usuarios') || q.e.includes(clave)));
  }
  /* Para las fases siguientes: exigirFacturacion(token, 'ver' | 'editar' | 'cancelar'). */
  function exigirFacturacion(token, pide) {
    const u = exigir(token), n = _nivel(u, 'facturacion');
    if (n < 1) throw new Error('No tienes acceso a Facturación.');
    if ((pide === 'editar' || pide === 'cancelar') && n < 2) throw new Error('Tu permiso en Facturación es solo de consulta.');
    if (pide === 'cancelar' && !_especial(u, 'cancelarCfdi')) throw new Error('No tienes permiso para cancelar CFDI ante el SAT. Si lo necesitas, pídeselo al administrador.');
    return u;
  }
  function _puedeEditarFiscales(u) { return Math.max(_nivel(u, 'clientes'), _nivel(u, 'facturacion')) >= 2; }

  /* ───────── validación de datos fiscales ───────── */
  const _txt = v => String(v == null ? '' : v).trim();
  /* Lo que viene en la petición, normalizado. Solo las claves presentes (undefined = no se toca). */
  function _fiscalesDe(d) {
    const o = {};
    if (!d || typeof d !== 'object') return o;
    CAMPOS_FISCALES.forEach(k => { if (Object.prototype.hasOwnProperty.call(d, k)) o[k] = _txt(d[k]); });
    if (o.rfc !== undefined) o.rfc = o.rfc.toUpperCase().replace(/[\s-]/g, '');
    if (o.razon_social !== undefined) o.razon_social = o.razon_social.toUpperCase().replace(/\s+/g, ' ');
    if (o.correo_facturacion !== undefined) o.correo_facturacion = o.correo_facturacion.replace(/\s+/g, '').toLowerCase();
    if (o.regimen_fiscal !== undefined) o.regimen_fiscal = o.regimen_fiscal.slice(0, 3);
    if (o.uso_cfdi !== undefined) o.uso_cfdi = o.uso_cfdi.toUpperCase().slice(0, 3);
    return o;
  }
  /* Revisa formato y congruencia con lo que quedaría guardado (lo nuevo encima de lo actual). */
  function _validaFiscales(nuevo, actual) {
    const x = Object.assign({}, actual || {}, nuevo);
    const rfc = _txt(x.rfc), reg = _txt(x.regimen_fiscal), cp = _txt(x.cp_fiscal), uso = _txt(x.uso_cfdi), cor = _txt(x.correo_facturacion);
    if (rfc && !/^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/.test(rfc)) throw new Error('El RFC «' + rfc + '» no tiene formato válido (12 caracteres persona moral, 13 persona física).');
    if (reg) {
      const r = REGIMENES.find(z => z.c === reg);
      if (!r) throw new Error('El régimen fiscal «' + reg + '» no está en el catálogo del SAT.');
      if (rfc && RFC_GENERICOS.indexOf(rfc) < 0) {
        const moral = rfc.length === 12;
        if (moral && !r.m) throw new Error('El régimen ' + r.c + ' (' + r.t + ') es de persona física, pero el RFC ' + rfc + ' es de persona moral.');
        if (!moral && !r.f) throw new Error('El régimen ' + r.c + ' (' + r.t + ') es de persona moral, pero el RFC ' + rfc + ' es de persona física.');
      }
    }
    if (cp && !/^\d{5}$/.test(cp)) throw new Error('El código postal fiscal debe tener 5 dígitos.');
    if (uso && !USOS.find(z => z.c === uso)) throw new Error('El uso de CFDI «' + uso + '» no está en el catálogo.');
    if (cor && !/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(cor)) throw new Error('El correo de facturación «' + cor + '» no es válido.');
    if (rfc === 'XAXX010101000' && ((reg && reg !== '616') || (uso && uso !== 'S01')))
      throw new Error('Con el RFC genérico XAXX010101000 (público en general) el régimen debe ser 616 y el uso de CFDI S01.');
  }
  function _leeFiscales(id) {
    try { return db.prepare('SELECT rfc, razon_social, regimen_fiscal, cp_fiscal, uso_cfdi, correo_facturacion, facturapi_id FROM clientes WHERE id=?').get(id) || null; }
    catch (e) { return null; }
  }
  function _cambia(nuevo, actual) { return Object.keys(nuevo).some(k => _txt(nuevo[k]) !== _txt(actual && actual[k])); }
  /* Guarda; si cambia algo que Facturapi conoce, se olvida el facturapi_id para volver a sincronizar en la Fase 2. */
  function _guardaFiscales(id, nuevo, actual) {
    const ks = Object.keys(nuevo); if (!ks.length) return;
    const sync = ['rfc', 'razon_social', 'regimen_fiscal', 'cp_fiscal', 'correo_facturacion'].some(k => k in nuevo && _txt(nuevo[k]) !== _txt(actual && actual[k]));
    const sets = ks.map(k => k + '=?').concat(sync ? ['facturapi_id=NULL'] : []);
    db.prepare('UPDATE clientes SET ' + sets.join(', ') + ' WHERE id=?').run(...ks.map(k => nuevo[k] || null), id);
  }
  function _fiscalesPub(f) {
    f = f || {};
    return { rfc: f.rfc || '', razon_social: f.razon_social || '', regimen_fiscal: f.regimen_fiscal || '', cp_fiscal: f.cp_fiscal || '',
      uso_cfdi: f.uso_cfdi || '', correo_facturacion: f.correo_facturacion || '', facturapi_sincronizado: !!f.facturapi_id };
  }

  /* ───────── envolturas de Clientes ───────── */
  const _baseDatos = api.getDatosClientes, _baseCrear = api.crearCliente, _baseActualizar = api.actualizarCliente;
  if (typeof _baseDatos === 'function') {
    api.getDatosClientes = function (token) {
      const r = _baseDatos.apply(this, arguments);
      try {
        const mapa = new Map(db.prepare('SELECT id, rfc, razon_social, regimen_fiscal, cp_fiscal, uso_cfdi, correo_facturacion, facturapi_id FROM clientes').all().map(f => [f.id, f]));
        if (r && Array.isArray(r.clientes)) r.clientes = r.clientes.map(c => Object.assign({}, c, _fiscalesPub(mapa.get(c.id))));
        const u = exigir(token);
        r.fiscal = { regimenes: REGIMENES.map(z => ({ c: z.c, t: z.t, f: z.f, m: z.m })), usos: USOS.slice(), puedeEditar: _puedeEditarFiscales(u) };
      } catch (e) { console.error('[facturacion] datos fiscales en la lista:', e.message); }
      return r;
    };
  }
  if (typeof _baseCrear === 'function') {
    api.crearCliente = function (token, d) {
      const nuevo = _fiscalesDe(d), hay = Object.keys(nuevo).some(k => nuevo[k] !== '');
      if (hay) {
        const u = exigir(token);
        if (!_puedeEditarFiscales(u)) throw new Error('No tienes permiso para capturar datos fiscales (se necesita Editar en Clientes o en Facturación).');
        _validaFiscales(nuevo, null);
      }
      const args = arguments, self = this;
      return db.transaction(() => {
        const r = _baseCrear.apply(self, args);
        if (hay && r && r.id) { _guardaFiscales(r.id, nuevo, null); if (r.cliente) Object.assign(r.cliente, _fiscalesPub(_leeFiscales(r.id))); }
        return r;
      })();
    };
  }
  if (typeof _baseActualizar === 'function') {
    api.actualizarCliente = function (token, id, d) {
      const nuevo = _fiscalesDe(d), actual = _leeFiscales(id);
      const cambia = Object.keys(nuevo).length && _cambia(nuevo, actual);
      if (cambia) {
        const u = exigir(token);
        if (!_puedeEditarFiscales(u)) throw new Error('No tienes permiso para cambiar datos fiscales (se necesita Editar en Clientes o en Facturación).');
        _validaFiscales(nuevo, actual);
      }
      const args = arguments, self = this;
      return db.transaction(() => {
        const r = _baseActualizar.apply(self, args);
        if (cambia) _guardaFiscales(id, nuevo, actual);
        if (r && r.cliente) Object.assign(r.cliente, _fiscalesPub(_leeFiscales(id)));
        return r;
      })();
    };
  }

  /* ───────── estado del módulo ───────── */
  api.facturacionEstado = (token) => {
    const u = exigirFacturacion(token, 'ver');
    const k = String(process.env.FACTURAPI_KEY || '').trim();
    const modo = !k ? 'sin llave' : /^sk_test_/.test(k) ? 'sandbox' : /^sk_live_/.test(k) ? 'produccion' : 'llave desconocida';
    return { modo, nivel: _nivel(u, 'facturacion'), puedeCancelar: _especial(u, 'cancelarCfdi'),
      clientesConRfc: db.prepare("SELECT COUNT(*) c FROM clientes WHERE COALESCE(rfc,'')<>''").get().c,
      clientesCompletos: db.prepare("SELECT COUNT(*) c FROM clientes WHERE COALESCE(rfc,'')<>'' AND COALESCE(razon_social,'')<>'' AND COALESCE(regimen_fiscal,'')<>'' AND COALESCE(cp_fiscal,'')<>''").get().c };
  };

  Object.assign(ctx, { exigirFacturacion, _factNivel: _nivel, _factEspecial: _especial,
    _fact: { REGIMENES, USOS, _fiscalesDe, _validaFiscales, _leeFiscales } });
};
