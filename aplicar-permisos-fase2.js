/* aplicar-permisos-fase2.js  (marca: permisos-fase2-v1)
   — va DESPUÉS de: usuarios-solo-admin (Fase 0), permisos-fase1 (marca permisos-v2-v1), cot-editar-autorizada y
     proyecto-sin-factura (proyecto-sin-factura-v1). Exige permisos-v2-v1 y proyecto-sin-factura-v1; su bloque principal
     queda justo antes de app.listen, por fuera de TODAS las envolturas existentes.
   QUÉ HACE (Fase 2 de Permisos, diseño del 19/11/2026):
     1) server.js: candado por módulo y acción. 138 funciones api.* que llaman las pantallas (PERM_FN) revisan, ANTES de
        su guardia de siempre (que se queda), si la persona tiene Ver (leer) o Editar (escribir) en el módulo y, en
        algunas, el permiso especial (cerrar proyectos, quitar facturas, eliminar cuentas de Cobranza, autorizar
        solicitudes). El administrador siempre pasa. Empieza en MODO REGISTRO: no bloquea, solo anota en la tabla
        permisos_registro. En modo bloqueo responde "No tienes permiso para … Si lo necesitas, pídeselo a RODOLFO."
        Las funciones que no llama ninguna pantalla solo se anotan ('sin_mapa'); nunca se bloquean.
     2) server.js: descargas /pdfs y /descargar/* (menos las de factura) piden sesión (?t=) y Ver en su módulo; sin
        sesión, una página mínima toma la sesión del navegador y reintenta (ligas de Slack) o pide iniciar sesión.
     3) server.js: APIs nuevas solo para el administrador: permisosCandadoEstado y permisosCandadoModo.
        Tablas nuevas: permisos_registro y permisos_config (modo y fecha de inicio).
     4) public/gas-shim.js: aviso flotante propio arriba a la derecha cuando llega "No tienes permiso…" (se cierra a los
        6 s o con ×) y ligas de descarga con la sesión (?t=) en clics, window.open y el campo url de las respuestas.
     5) public/personal.html: botón "Candado de permisos" (solo el administrador) arriba de la lista, con su panel.
   Toca: server.js, public/gas-shim.js y public/personal.html (respaldos *.backup-permisos-fase2-<sello>).
   Aborta sin escribir si algo no coincide (anclas, marcas previas, estados mezclados, sintaxis).
   Uso (en /root/orange-local):  node aplicar-permisos-fase2.js --simular
                                 node aplicar-permisos-fase2.js ; pm2 restart orange   (luego Ctrl+F5)
   Reversa: copiar los tres *.backup-permisos-fase2-<sello> sobre los originales y pm2 restart orange.
            (Las tablas permisos_registro y permisos_config pueden quedarse: nadie más las usa.) */
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const SIM = process.argv.includes('--simular');
const MARCA = 'permisos-fase2-v1', TAG = 'permisos-fase2';
const DIR = process.argv.slice(2).find(a => !a.startsWith('--')) || __dirname;
const SRV = path.join(DIR, 'server.js'), SHIM = path.join(DIR, 'public', 'gas-shim.js'), HTM = path.join(DIR, 'public', 'personal.html');
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

/* ══════════ código que se inserta (no editar a mano: lo genera armar-parche.js) ══════════ */
const SRV_MW_DESC = String.raw`/* permisos-fase2-v1: descargas (/pdfs y /descargar/*, menos las de factura que ya traen su propia guardia).
   Piden sesión (?t=) y Ver en el módulo de la ruta. Sin sesión válida responden una página mínima que toma od_token
   del navegador y reintenta con ?t= (así siguen sirviendo las ligas de Slack); si no hay sesión, pide iniciarla.
   En modo 'registro' la falta de permiso solo se anota; en modo 'bloqueo' responde 403. */
app.use((req, res, next) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const p = String(req.path || '');
    if (!/^\/(pdfs|descargar)(\/|$)/.test(p)) return next();
    if (/^\/descargar\/(factura|factura-cobranza)(\/|$)/.test(p)) return next();
    let t = req.query ? req.query.t : '';
    if (Array.isArray(t)) t = t[0];
    t = String(t || '').split('?')[0].trim();
    const u = t ? validarSesion(t) : null;
    if (!u) return res.status(200).set('Cache-Control', 'no-store').type('html').send(_permPaginaDoc('sesion', ''));
    const ruta = _permRutaDescarga(p);
    if (ruta && ruta.m && ruta.m.length) {
      const fallo = _permRevisaDescarga(u, ruta, _permPantalla(req));
      if (fallo) return res.status(403).set('Cache-Control', 'no-store').type('html').send(_permPaginaDoc('permiso', fallo));
    }
  } catch (e) { console.error('[permisos-fase2] descarga:', e.message); }
  next();
});
/* /permisos-fase2-v1 (descargas) */
`;

const SRV_MW_API = String.raw`/* permisos-fase2-v1: antes del despachador. Guarda qué función pidió la pantalla y desde qué pantalla (Referer),
   para que el candado (al final del archivo) revise SOLO esa llamada y no las internas entre funciones api.*.
   Las funciones que no están en el mapa se anotan como 'sin_mapa' (nunca se bloquean). */
let _permReq = null;
function _permPantalla(req) {
  try {
    const ref = String((req && req.headers && (req.headers.referer || req.headers.referrer)) || '');
    if (!ref) return '';
    const u = new URL(ref, 'http://x');
    const p = u.searchParams.get('p');
    if (p) return String(p).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30);
    const m = u.pathname.match(/\/([A-Za-z0-9_-]+)\.html?$/);
    return m ? m[1].toLowerCase().slice(0, 30) : '';
  } catch (e) { return ''; }
}
app.use('/api', (req, res, next) => {
  try {
    const fn = String(req.path || '').replace(/^\/+/, '').split('/')[0];
    const q = { fn, pantalla: _permPantalla(req), hecho: false };
    _permReq = q;
    res.on('finish', () => { if (_permReq === q) _permReq = null; });
    if (fn && Object.prototype.hasOwnProperty.call(api, fn) && typeof _permSinMapa === 'function') _permSinMapa(fn, Array.isArray(req.body) ? req.body[0] : '', q.pantalla);
  } catch (e) { _permReq = null; console.error('[permisos-fase2]', e.message); }
  next();
});
/* /permisos-fase2-v1 (despachador) */

`;

const SRV_FINAL = String.raw`/* ═══ permisos-fase2-v1: Fase 2 de Permisos — candado en el servidor por módulo y acción (aplicar-permisos-fase2.js) ═══
   Cada api.* que llama una pantalla hereda los módulos de esas pantallas (PERM_FN). Leer pide Ver (1) en alguno de
   ellos; escribir pide Editar (2); algunas piden además un permiso especial. El administrador siempre pasa.
   Modo 'registro' (por defecto): no bloquea nada, solo anota en permisos_registro lo que habría bloqueado.
   Modo 'bloqueo': anota y responde "No tienes permiso…". Las guardias que ya había se quedan: esto se revisa ANTES.
   Solo se revisa la función que pidió la pantalla (no las llamadas internas entre funciones api.*).
   "Ver costos y utilidad" queda fuera de esta fase. "Administrar usuarios" lo sigue cubriendo la Fase 0. */
try {
  db.exec('CREATE TABLE IF NOT EXISTS permisos_registro(fecha TEXT NOT NULL, id_personal TEXT NOT NULL, usuario TEXT, fn TEXT NOT NULL, modulos TEXT, falta TEXT, pantalla TEXT, modo TEXT NOT NULL, veces INTEGER DEFAULT 0, ultima TEXT, PRIMARY KEY(fecha, id_personal, fn, modo))');
  db.exec('CREATE TABLE IF NOT EXISTS permisos_config(clave TEXT PRIMARY KEY, valor TEXT)');
} catch (e) { console.error('[permisos-fase2] no pude crear las tablas:', e.message); }
/* índices DESPUÉS de crear las tablas */
try { db.exec('CREATE INDEX IF NOT EXISTS ix_permisos_registro_fecha ON permisos_registro(fecha)'); } catch (e) { console.error('[permisos-fase2] índice:', e.message); }
/* modo por defecto: registro, desde el día en que arrancó por primera vez con este parche */
try {
  db.prepare("INSERT OR IGNORE INTO permisos_config(clave, valor) VALUES('modo', 'registro')").run();
  db.prepare("INSERT OR IGNORE INTO permisos_config(clave, valor) VALUES('modo_desde', ?)").run(_hoyMx());
} catch (e) { console.error('[permisos-fase2] config:', e.message); }

/* Mapa de funciones (generado de inv-api/api.csv + ocurrencias en public/*.html del vivo 2026-11-19_1833).
   m = módulos de las pantallas que la llaman (basta el nivel en UNO de ellos) · a = ver (Ver ≥1) | editar (Editar 2) · e = permiso especial además. */
const PERM_FN = {
  /* ── Tablero ── */
  getTablero: { m: ['tablero'], a: 'ver' },
  /* ── Calendario ── */
  eventosCalendario: { m: ['calendario'], a: 'ver' },
  crearEvento: { m: ['calendario'], a: 'editar' },
  actualizarEvento: { m: ['calendario'], a: 'editar' },
  eliminarEvento: { m: ['calendario'], a: 'editar' },
  /* ── Cotizaciones ── */
  getDatosCotizacion: { m: ['cotizacion'], a: 'ver' },
  listarCotizaciones: { m: ['cotizacion'], a: 'ver' },
  getCotizacion: { m: ['cotizacion'], a: 'ver' },
  crearCotizacion: { m: ['cotizacion'], a: 'editar' },
  setConfiguracion: { m: ['cotizacion'], a: 'editar' },
  exportarCotizacion: { m: ['cotizacion', 'proyectos'], a: 'ver' },
  cambiarEstatusCotizacion: { m: ['cotizacion'], a: 'editar' },
  proyectosParaAdicional: { m: ['cotizacion'], a: 'ver' },
  duplicarCotizacion: { m: ['cotizacion'], a: 'editar' },
  infoCancelarCot: { m: ['cotizacion'], a: 'ver' },
  eliminarCotizacion: { m: ['cotizacion'], a: 'editar' },
  solicitudesEliminarCot: { m: ['cotizacion'], a: 'ver', e: 'autorizar' },
  resolverEliminarCot: { m: ['cotizacion'], a: 'editar', e: 'autorizar' },
  restaurarCotizacion: { m: ['cotizacion'], a: 'editar' },
  solicitarEditarCot: { m: ['cotizacion'], a: 'editar' },
  solicitudesEditarCot: { m: ['cotizacion'], a: 'ver', e: 'autorizar' },
  resolverEditarCot: { m: ['cotizacion'], a: 'editar', e: 'autorizar' },
  estadoEdicionCot: { m: ['cotizacion'], a: 'ver' },
  /* ── Proyectos ── */
  listarProyectos: { m: ['proyectos'], a: 'ver' },
  verCotizacionProyecto: { m: ['proyectos'], a: 'ver' },
  getProyecto: { m: ['proyectos'], a: 'ver' },
  actualizarProyecto: { m: ['proyectos'], a: 'editar' },
  comparativoCompras: { m: ['proyectos'], a: 'ver' },
  adicionalAgregar: { m: ['proyectos'], a: 'editar' },
  adicionalQuitar: { m: ['proyectos'], a: 'editar' },
  datosDeProyecto: { m: ['proyectos', 'reportes'], a: 'ver' },
  trabajoDeProyecto: { m: ['proyectos'], a: 'ver' },
  leerFacturaXml: { m: ['proyectos'], a: 'ver' },
  adminProyecto: { m: ['proyectos'], a: 'ver' },
  cierreProyecto: { m: ['proyectos'], a: 'ver' },
  proyectosPorCerrar: { m: ['proyectos'], a: 'ver' },
  cerrarProyecto: { m: ['proyectos'], a: 'editar', e: 'cerrar' },
  facturaEstadoPago: { m: ['proyectos'], a: 'editar' },
  guardarFacturaAnticipo: { m: ['proyectos'], a: 'editar' },
  quitarFactura: { m: ['proyectos'], a: 'editar', e: 'facturas' },
  vincularSustituto: { m: ['proyectos'], a: 'editar' },
  quitarSustituto: { m: ['proyectos'], a: 'editar' },
  entradasDeMaterialEnProyecto: { m: ['proyectos'], a: 'ver' },
  proyectoSinFactura: { m: ['proyectos'], a: 'editar' },
  /* ── Reportes ── */
  getDatosIniciales: { m: ['reportes'], a: 'ver' },
  crearReporte: { m: ['reportes'], a: 'editar' },
  /* ── Almacén ── */
  getDatosProductos: { m: ['almacen'], a: 'ver' },
  crearProducto: { m: ['almacen', 'cotizacion'], a: 'editar' },
  actualizarProducto: { m: ['almacen'], a: 'editar' },
  aplicarMargen: { m: ['almacen'], a: 'editar' },
  eliminarProducto: { m: ['almacen'], a: 'editar' },
  agregarCategoria: { m: ['almacen'], a: 'editar' },
  agregarUnidad: { m: ['almacen'], a: 'editar' },
  getDatosAlmacen: { m: ['almacen'], a: 'ver' },
  buscarMaterialPorCodigo: { m: ['almacen', 'reportes'], a: 'ver' },
  registrarOrdenEntrada: { m: ['almacen'], a: 'editar' },
  registrarOrdenSalida: { m: ['almacen'], a: 'editar' },
  registrarDevolucion: { m: ['almacen'], a: 'editar' },
  asignarCodigoMaterial: { m: ['almacen'], a: 'editar' },
  /* ── Inventario ── */
  getInventario: { m: ['inventario'], a: 'ver' },
  movimientosDeMaterial: { m: ['inventario'], a: 'ver' },
  /* ── Consultas ── */
  consultasResumen: { m: ['consultas'], a: 'ver' },
  detalleReporte: { m: ['consultas', 'proyectos'], a: 'ver' },
  eliminarReporte: { m: ['consultas'], a: 'editar' },
  restaurarReporte: { m: ['consultas'], a: 'editar' },
  consultasCotizaciones: { m: ['consultas'], a: 'ver' },
  detalleCotizacionConsulta: { m: ['consultas'], a: 'ver' },
  excelCotizacionConsulta: { m: ['consultas'], a: 'ver' },
  anularOrden: { m: ['consultas'], a: 'editar' },
  solicitudesAnulacion: { m: ['consultas'], a: 'ver', e: 'autorizar' },
  resolverAnulacion: { m: ['consultas'], a: 'editar', e: 'autorizar' },
  detalleOrden: { m: ['consultas'], a: 'ver' },
  /* ── Cobranza ── */
  cobranzaListar: { m: ['cobranza'], a: 'ver' },
  cobranzaDetalle: { m: ['cobranza'], a: 'ver' },
  cobranzaNuevaCuenta: { m: ['cobranza'], a: 'editar' },
  cobranzaEliminarCuenta: { m: ['cobranza'], a: 'editar', e: 'cuentas' },
  cobranzaGuardarCuenta: { m: ['cobranza'], a: 'editar' },
  cobranzaOTDisponibles: { m: ['cobranza'], a: 'ver' },
  cobranzaReportesDisponibles: { m: ['cobranza'], a: 'ver' },
  cobranzaAgregarOT: { m: ['cobranza'], a: 'editar' },
  cobranzaQuitarOT: { m: ['cobranza'], a: 'editar' },
  cobranzaVincularReportes: { m: ['cobranza'], a: 'editar' },
  cobranzaDesvincularReporte: { m: ['cobranza'], a: 'editar' },
  cobranzaDescCorta: { m: ['cobranza'], a: 'editar' },
  cobranzaMontoReporte: { m: ['cobranza'], a: 'editar' },
  cobranzaRegistrarPago: { m: ['cobranza'], a: 'editar' },
  cobranzaFacturas: { m: ['cobranza'], a: 'ver' },
  cobranzaLeerFactura: { m: ['cobranza'], a: 'ver' },
  cobranzaSubirFactura: { m: ['cobranza'], a: 'editar' },
  cobranzaQuitarFactura: { m: ['cobranza'], a: 'editar', e: 'facturas' },
  cobranzaAnularPago: { m: ['cobranza'], a: 'editar' },
  cobranzaFacturaCandidatas: { m: ['cobranza'], a: 'ver' },
  cobranzaRegistrarPagoRepartido: { m: ['cobranza'], a: 'editar' },
  cobranzaEstadoCuenta: { m: ['cobranza'], a: 'ver' },
  /* ── Pólizas ── */
  polizaListar: { m: ['polizas'], a: 'ver' },
  polizaDetalle: { m: ['polizas'], a: 'ver' },
  polizaFechas: { m: ['polizas'], a: 'ver' },
  polizaGuardar: { m: ['polizas'], a: 'editar' },
  polizaEstatus: { m: ['polizas'], a: 'editar' },
  polizaOmitir: { m: ['polizas'], a: 'editar' },
  polizaLeerFactura: { m: ['polizas'], a: 'ver' },
  polizaFacturar: { m: ['polizas'], a: 'editar' },
  polizaReportes: { m: ['polizas'], a: 'ver' },
  polizaMarcarReporte: { m: ['polizas'], a: 'editar' },
  polizaMarcarMes: { m: ['polizas'], a: 'editar' },
  polizaReportesNacen: { m: ['polizas'], a: 'editar' },
  polizaReporteMensualDetalle: { m: ['polizas'], a: 'ver' },
  polizaReporteMensualGuardar: { m: ['polizas'], a: 'editar' },
  polizaReporteMensualGenerar: { m: ['polizas'], a: 'editar' },
  polizaReporteMensualMarcarEnviado: { m: ['polizas'], a: 'editar' },
  clienteLogoGuardar: { m: ['polizas'], a: 'editar' },
  /* ── Clientes ── */
  getDatosClientes: { m: ['clientes', 'calendario', 'polizas'], a: 'ver' },
  crearCliente: { m: ['clientes'], a: 'editar' },
  actualizarCliente: { m: ['clientes'], a: 'editar' },
  usoDeCliente: { m: ['clientes'], a: 'ver' },
  eliminarCliente: { m: ['clientes'], a: 'editar' },
  crearDireccion: { m: ['clientes'], a: 'editar' },
  eliminarDireccion: { m: ['clientes'], a: 'editar' },
  /* ── Proveedores ── */
  getDatosProveedores: { m: ['proveedores'], a: 'ver' },
  crearProveedor: { m: ['proveedores'], a: 'editar' },
  actualizarProveedor: { m: ['proveedores'], a: 'editar' },
  usoDeProveedor: { m: ['proveedores'], a: 'ver' },
  eliminarProveedor: { m: ['proveedores'], a: 'editar' },
  /* ── Personal ── */
  getDatosPersonal: { m: ['personal', 'calendario'], a: 'ver' },
  crearPersonal: { m: ['personal'], a: 'editar' },
  actualizarPersonal: { m: ['personal'], a: 'editar' },
  cambiarEstatusPersonal: { m: ['personal'], a: 'editar' },
  usoDePersonal: { m: ['personal'], a: 'ver' },
  eliminarPersonal: { m: ['personal'], a: 'editar' },
  /* ── Avisos ── */
  avisosEstado: { m: ['avisos'], a: 'ver' },
  avisosGuardarConexion: { m: ['avisos'], a: 'editar' },
  avisosPrueba: { m: ['avisos'], a: 'editar' },
  avisosResultado: { m: ['avisos'], a: 'ver' },
  avisosGuardarGrupo: { m: ['avisos'], a: 'editar' },
  avisosActivarGrupo: { m: ['avisos'], a: 'editar' },
  avisosEliminarGrupo: { m: ['avisos'], a: 'editar' },
  avisosMarcarTipo: { m: ['avisos'], a: 'editar' },
  avisosReintentar: { m: ['avisos'], a: 'editar' }
};
/* Nunca se revisan aquí (mantienen su guardia): sesión, contraseña propia, Fase 1 de Personal y las de este candado. */
const PERM_FN_FUERA = new Set(['iniciarSesion', 'getSesion', 'cerrarSesion', 'establecerContrasena', 'permisosCatalogo', 'guardarPermisos', 'permisosCandadoEstado', 'permisosCandadoModo']);
/* Frase corta para el panel "Candado de permisos" (si falta, se muestra el nombre de la función). */
const PERM_DESC = {
  getDatosClientes: 'Ver la lista de clientes',
  crearCliente: 'Dar de alta un cliente',
  actualizarCliente: 'Guardar cambios de un cliente',
  usoDeCliente: 'Revisar si un cliente se puede borrar',
  eliminarCliente: 'Borrar un cliente',
  crearDireccion: 'Agregar una dirección de cliente',
  eliminarDireccion: 'Quitar una dirección de cliente',
  getDatosProveedores: 'Ver la lista de proveedores',
  crearProveedor: 'Dar de alta un proveedor',
  actualizarProveedor: 'Guardar cambios de un proveedor',
  usoDeProveedor: 'Revisar si un proveedor se puede borrar',
  eliminarProveedor: 'Borrar un proveedor',
  getDatosPersonal: 'Ver la lista de personal',
  crearPersonal: 'Dar de alta a una persona',
  actualizarPersonal: 'Guardar cambios de una persona',
  cambiarEstatusPersonal: 'Activar o desactivar a una persona',
  usoDePersonal: 'Revisar si una persona se puede borrar',
  eliminarPersonal: 'Borrar a una persona',
  getDatosProductos: 'Ver el catálogo de materiales',
  crearProducto: 'Dar de alta un material',
  actualizarProducto: 'Guardar cambios de un material',
  aplicarMargen: 'Aplicar margen a los precios del catálogo',
  eliminarProducto: 'Borrar un material',
  agregarCategoria: 'Agregar una categoría',
  agregarUnidad: 'Agregar una unidad',
  getDatosCotizacion: 'Abrir el cotizador',
  listarCotizaciones: 'Ver la lista de cotizaciones',
  getCotizacion: 'Abrir una cotización',
  crearCotizacion: 'Guardar una cotización',
  setConfiguracion: 'Guardar las condiciones comerciales',
  exportarCotizacion: 'Generar PDF o Excel de una cotización',
  cambiarEstatusCotizacion: 'Cambiar el estatus de una cotización',
  listarProyectos: 'Ver la lista de proyectos',
  verCotizacionProyecto: 'Ver la cotización de un proyecto',
  getProyecto: 'Abrir un proyecto',
  actualizarProyecto: 'Guardar cambios de un proyecto',
  proyectosParaAdicional: 'Ver proyectos para un adicional',
  comparativoCompras: 'Ver las compras del proyecto',
  adicionalAgregar: 'Agregar un adicional al proyecto',
  adicionalQuitar: 'Quitar un adicional del proyecto',
  duplicarCotizacion: 'Duplicar una cotización',
  infoCancelarCot: 'Revisar si una cotización se puede cancelar',
  eliminarCotizacion: 'Eliminar o pedir eliminar una cotización',
  solicitudesEliminarCot: 'Ver solicitudes para eliminar cotizaciones',
  resolverEliminarCot: 'Autorizar o rechazar eliminar una cotización',
  restaurarCotizacion: 'Restaurar una cotización',
  getDatosAlmacen: 'Consultar existencias de almacén',
  buscarMaterialPorCodigo: 'Buscar un material por código',
  registrarOrdenEntrada: 'Registrar una entrada de almacén',
  registrarOrdenSalida: 'Registrar una salida de almacén',
  getInventario: 'Ver el inventario',
  movimientosDeMaterial: 'Ver los movimientos de un material',
  getDatosIniciales: 'Abrir la pantalla de reportes',
  crearReporte: 'Guardar un reporte',
  datosDeProyecto: 'Ver los materiales de un proyecto',
  trabajoDeProyecto: 'Ver el trabajo de un proyecto',
  consultasResumen: 'Ver el resumen de Consultas',
  detalleReporte: 'Ver el detalle de un reporte',
  eliminarReporte: 'Eliminar un reporte',
  restaurarReporte: 'Restaurar un reporte',
  consultasCotizaciones: 'Ver cotizaciones en Consultas',
  detalleCotizacionConsulta: 'Ver el detalle de una cotización',
  excelCotizacionConsulta: 'Descargar el Excel SAT de una cotización',
  leerFacturaXml: 'Leer el XML de una factura',
  adminProyecto: 'Ver la pestaña Administrativo',
  cierreProyecto: 'Revisar los requisitos de cierre',
  proyectosPorCerrar: 'Ver proyectos listos para cerrar',
  cerrarProyecto: 'Cerrar proyecto',
  facturaEstadoPago: 'Guardar el estado de pago de una factura',
  guardarFacturaAnticipo: 'Subir una factura al proyecto',
  quitarFactura: 'Quitar una factura del proyecto',
  anularOrden: 'Anular o pedir anular una orden',
  solicitudesAnulacion: 'Ver solicitudes de anulación',
  resolverAnulacion: 'Autorizar o rechazar una anulación',
  detalleOrden: 'Ver el detalle de una orden',
  getTablero: 'Ver el tablero',
  cobranzaListar: 'Ver las cuentas de Cobranza',
  cobranzaDetalle: 'Abrir una cuenta de Cobranza',
  cobranzaNuevaCuenta: 'Crear una cuenta de Cobranza',
  cobranzaEliminarCuenta: 'Eliminar una cuenta de Cobranza',
  cobranzaGuardarCuenta: 'Guardar cambios de una cuenta',
  cobranzaOTDisponibles: 'Ver órdenes de trabajo disponibles',
  cobranzaReportesDisponibles: 'Ver reportes disponibles para cobrar',
  cobranzaAgregarOT: 'Agregar una orden de trabajo a la cuenta',
  cobranzaQuitarOT: 'Quitar una orden de trabajo de la cuenta',
  cobranzaVincularReportes: 'Agregar reportes a la cuenta',
  cobranzaDesvincularReporte: 'Quitar un reporte de la cuenta',
  cobranzaDescCorta: 'Cambiar la descripción de un reporte cobrado',
  cobranzaMontoReporte: 'Cambiar el monto de un reporte cobrado',
  cobranzaRegistrarPago: 'Registrar un pago',
  cobranzaFacturas: 'Ver las facturas de la cuenta',
  cobranzaLeerFactura: 'Leer el XML de una factura',
  cobranzaSubirFactura: 'Subir una factura a la cuenta',
  cobranzaQuitarFactura: 'Quitar una factura',
  cobranzaAnularPago: 'Anular un pago',
  cobranzaFacturaCandidatas: 'Ver facturas para ligar un pago',
  cobranzaRegistrarPagoRepartido: 'Registrar un pago repartido',
  cobranzaEstadoCuenta: 'Generar el estado de cuenta',
  eventosCalendario: 'Ver el calendario',
  crearEvento: 'Crear un evento en el calendario',
  actualizarEvento: 'Cambiar un evento del calendario',
  eliminarEvento: 'Borrar un evento del calendario',
  vincularSustituto: 'Ligar un material sustituto',
  quitarSustituto: 'Quitar un material sustituto',
  entradasDeMaterialEnProyecto: 'Ver las entradas de material del proyecto',
  registrarDevolucion: 'Registrar una devolución al almacén',
  asignarCodigoMaterial: 'Asignar código a un material',
  polizaListar: 'Ver la lista de pólizas',
  polizaDetalle: 'Abrir una póliza',
  polizaFechas: 'Ver las fechas de una póliza',
  polizaGuardar: 'Guardar una póliza',
  polizaEstatus: 'Cambiar el estatus de una póliza',
  polizaOmitir: 'Omitir un mes de la póliza',
  polizaLeerFactura: 'Leer el XML de la factura de una póliza',
  polizaFacturar: 'Registrar la factura de una póliza',
  avisosEstado: 'Ver la configuración de avisos',
  avisosGuardarConexion: 'Guardar la conexión de Slack',
  avisosPrueba: 'Mandar un aviso de prueba',
  avisosResultado: 'Ver el resultado de la prueba',
  avisosGuardarGrupo: 'Guardar un grupo de avisos',
  avisosActivarGrupo: 'Activar o pausar un grupo de avisos',
  avisosEliminarGrupo: 'Borrar un grupo de avisos',
  avisosMarcarTipo: 'Cambiar los tipos de aviso de un grupo',
  avisosReintentar: 'Reintentar avisos fallidos',
  polizaReportes: 'Ver los reportes de una póliza',
  polizaMarcarReporte: 'Marcar un reporte como cubierto por póliza',
  polizaMarcarMes: 'Marcar los reportes de un mes',
  polizaReportesNacen: 'Cambiar si los reportes nacen cubiertos',
  polizaReporteMensualDetalle: 'Ver el reporte mensual',
  polizaReporteMensualGuardar: 'Guardar el reporte mensual',
  polizaReporteMensualGenerar: 'Generar el reporte mensual',
  polizaReporteMensualMarcarEnviado: 'Marcar el reporte mensual como enviado',
  clienteLogoGuardar: 'Guardar el logo de un cliente',
  solicitarEditarCot: 'Pedir editar una cotización autorizada',
  solicitudesEditarCot: 'Ver solicitudes para editar cotizaciones',
  resolverEditarCot: 'Autorizar o rechazar editar una cotización',
  estadoEdicionCot: 'Revisar si una cotización se puede editar',
  proyectoSinFactura: 'Marcar o desmarcar "Sin factura"',
  contarMargen: 'Contar materiales para aplicar margen',
  getHistorialCostos: 'Ver el historial de costos',
  agregarBloque: 'Agregar un bloque de cotización',
  guardarCotizacion: 'Guardar una cotización (directo)',
  getConfiguracion: 'Ver las condiciones comerciales',
  stockActual: 'Ver la existencia de un material',
  actualizarAccesos: 'Panel viejo de accesos',
  getConsulta: 'Consulta antigua',
  cobranzaVincularReporte: 'Agregar un reporte a la cuenta',
  eventosCliente: 'Ver los eventos de un cliente',
  sustitucionesProyecto: 'Ver las sustituciones del proyecto',
  '/descargar/orden': 'Descargar PDF de orden',
  '/descargar/reporte': 'Descargar PDF de reporte',
  '/descargar/estado-cuenta': 'Descargar estado de cuenta',
  '/descargar/cotizacion': 'Descargar cotización',
  '/descargar/cotizacion-sat': 'Descargar Excel SAT de cotización',
  '/descargar/reporte-mensual': 'Descargar reporte mensual',
  '/pdfs': 'Abrir un PDF guardado'
};

/* Descargas: ruta -> módulo que se pide en Ver. /pdfs se resuelve por el folio del archivo. */
const PERM_DESCARGAS = [
  { re: /^\/descargar\/orden\//, fn: '/descargar/orden', m: ['almacen', 'consultas', 'proyectos'] },
  { re: /^\/descargar\/reporte-mensual\//, fn: '/descargar/reporte-mensual', m: ['polizas'] },
  { re: /^\/descargar\/reporte\//, fn: '/descargar/reporte', m: ['reportes', 'consultas', 'proyectos'] },
  { re: /^\/descargar\/estado-cuenta\//, fn: '/descargar/estado-cuenta', m: ['cobranza'] },
  { re: /^\/descargar\/cotizacion-sat\//, fn: '/descargar/cotizacion-sat', m: ['cotizacion', 'proyectos'] },
  { re: /^\/descargar\/cotizacion\//, fn: '/descargar/cotizacion', m: ['cotizacion', 'proyectos'] }
];
const _PERM_NIV = ['Sin acceso', 'Ver', 'Editar'];
const _PERM_ESP_TXT = { cerrar: 'cerrar proyectos', facturas: 'quitar facturas', cuentas: 'eliminar cuentas de Cobranza', autorizar: 'autorizar solicitudes' };
function _permNomMod(k) { const x = PERM_MODULOS.find(y => y.clave === k); return x ? x.nombre : String(k); }
function _permNomEsp(k) { const x = PERM_ESPECIALES.find(y => y.clave === k); return x ? x.nombre : String(k); }
const _permEscHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* El administrador al que se le piden permisos: la persona activa con 'usuarios', la primera por id (su primer nombre). */
function _permAdminNombre() {
  try {
    const filas = db.prepare("SELECT id, nombre, permisos_v2 FROM personal WHERE COALESCE(estatus,'Activo')='Activo' AND permisos_v2 IS NOT NULL ORDER BY id").all();
    const a = filas.find(r => { const q = _permLee(r.permisos_v2); return q && Array.isArray(q.e) && q.e.includes('usuarios'); });
    const n = a ? String(a.nombre || '').trim().split(/\s+/)[0] : '';
    return n ? n.toUpperCase() : 'EL ADMINISTRADOR';
  } catch (e) { return 'EL ADMINISTRADOR'; }
}
function _permModo() {
  const o = { modo: 'registro', desde: '', por: '' };
  try {
    db.prepare('SELECT clave, valor FROM permisos_config').all().forEach(r => {
      if (r.clave === 'modo') o.modo = r.valor === 'bloqueo' ? 'bloqueo' : 'registro';
      else if (r.clave === 'modo_desde') o.desde = r.valor || '';
      else if (r.clave === 'modo_por') o.por = r.valor || '';
    });
  } catch (e) { /* sin config: registro (nunca bloquea por un error propio) */ }
  return o;
}
/* ¿Le alcanza? info = {m:[módulos], a:'ver'|'editar', e:'<especial>'}.
   Devuelve {ok:true} · {sinV2:true} · {ok:false, falta:'Ver en Almacén' | 'Especial: Cerrar proyectos', msg:'No tienes permiso…'} */
function _permEvalua(u, info) {
  const f = db.prepare('SELECT permisos_v2 FROM personal WHERE id=?').get(u.id);
  const p = _permLee(f && f.permisos_v2);
  if (!p) return { sinV2: true };
  const e = Array.isArray(p.e) ? p.e : [];
  if (_usrEsAdmin(u) || e.includes('usuarios')) return { ok: true };
  const mods = (info.m || []).filter(k => PERM_CLAVES.includes(k));
  if (mods.length) {
    let mejor = mods[0], nivel = -1;
    mods.forEach(k => { const v = Number(p.m && p.m[k]) || 0; if (v > nivel) { nivel = v; mejor = k; } });
    const pide = info.a === 'editar' ? 2 : 1;
    if (nivel < pide) {
      const nom = _permNomMod(mejor), tiene = _PERM_NIV[Math.max(0, Math.min(2, nivel))];
      return { ok: false, falta: (pide === 2 ? 'Editar' : 'Ver') + ' en ' + nom,
        msg: 'No tienes permiso para ' + (pide === 2 ? 'editar' : 'ver') + ' en ' + nom + ' (tienes "' + tiene + '"). Si lo necesitas, pídeselo a ' + _permAdminNombre() + '.' };
    }
  }
  if (info.e && !e.includes(info.e)) {
    return { ok: false, falta: 'Especial: ' + _permNomEsp(info.e),
      msg: 'No tienes permiso para ' + (_PERM_ESP_TXT[info.e] || _permNomEsp(info.e).toLowerCase()) + '. Si lo necesitas, pídeselo a ' + _permAdminNombre() + '.' };
  }
  return { ok: true };
}
/* Anota (upsert que suma veces). Nunca rompe la función. */
function _permAnota(u, fn, mods, falta, pantalla, modo) {
  try {
    const usr = (db.prepare('SELECT usuario FROM personal WHERE id=?').get(u.id) || {}).usuario || '';
    db.prepare('INSERT INTO permisos_registro(fecha, id_personal, usuario, fn, modulos, falta, pantalla, modo, veces, ultima) VALUES(?,?,?,?,?,?,?,?,1,?) ' +
      'ON CONFLICT(fecha, id_personal, fn, modo) DO UPDATE SET veces = veces + 1, ultima = excluded.ultima, falta = excluded.falta, usuario = excluded.usuario, ' +
      "modulos = excluded.modulos, pantalla = CASE WHEN COALESCE(excluded.pantalla,'') <> '' THEN excluded.pantalla ELSE pantalla END")
      .run(_hoyMx(), String(u.id), String(usr), String(fn).slice(0, 80), (mods || []).join(','), String(falta || ''), String(pantalla || '').slice(0, 40), modo === 'bloqueo' ? 'bloqueo' : 'registro', _ahoraMx());
  } catch (e) { console.error('[permisos-fase2] registro:', e.message); }
}
/* La revisión de cada api.* del mapa (se llama ANTES de la función y de sus guardias). */
function _permRevisa(fn, token) {
  let fallo = '';
  try {
    const q = _permReq;
    if (!q || q.fn !== fn || q.hecho) return;          /* solo la función que pidió la pantalla, una vez */
    q.hecho = true;
    const info = Object.prototype.hasOwnProperty.call(PERM_FN, fn) ? PERM_FN[fn] : null;
    if (!info) return;
    const u = typeof token === 'string' && token ? validarSesion(token) : null;
    if (!u) return;                                     /* sin sesión: la guardia original responde como hoy */
    const ev = _permEvalua(u, info);
    if (ev.ok) return;
    const cfg = _permModo();
    if (ev.sinV2) { _permAnota(u, fn, info.m, 'sin_v2', q.pantalla, cfg.modo); return; }
    _permAnota(u, fn, info.m, ev.falta, q.pantalla, cfg.modo);
    if (cfg.modo === 'bloqueo') fallo = ev.msg;
  } catch (e) { console.error('[permisos-fase2]', fn, e.message); }
  if (fallo) throw new Error(fallo);
}
/* Funciones que no están en el mapa (ninguna pantalla las llama): se anotan, nunca se bloquean. */
function _permSinMapa(fn, token, pantalla) {
  try {
    if (Object.prototype.hasOwnProperty.call(PERM_FN, fn) || PERM_FN_FUERA.has(fn)) return;
    const u = typeof token === 'string' && token ? validarSesion(token) : null;
    if (!u) return;
    _permAnota(u, fn, [], 'sin_mapa', pantalla, _permModo().modo);
  } catch (e) { console.error('[permisos-fase2] sin_mapa:', e.message); }
}
/* Descargas */
function _permRutaDescarga(p) {
  const d = PERM_DESCARGAS.find(x => x.re.test(p));
  if (d) return d;
  if (/^\/pdfs\//.test(p)) {
    let nom = '';
    try { nom = decodeURIComponent(p.slice(6)).split('/').pop().replace(/\.pdf$/i, ''); } catch (e) { nom = ''; }
    if (!nom) return { fn: '/pdfs', m: [] };
    try {
      if (db.prepare('SELECT 1 FROM reportes WHERE folio=?').get(nom)) return { fn: '/pdfs', m: ['reportes', 'consultas', 'proyectos'] };
      if (db.prepare('SELECT 1 FROM entradas WHERE id_orden=? LIMIT 1').get(nom) || db.prepare('SELECT 1 FROM salidas WHERE id_orden=? LIMIT 1').get(nom)) return { fn: '/pdfs', m: ['almacen', 'consultas', 'proyectos'] };
    } catch (e) { /* si no se puede saber, basta la sesión */ }
    return { fn: '/pdfs', m: [] };
  }
  return { fn: p.split('/').slice(0, 3).join('/'), m: [] };
}
/* Devuelve '' si pasa (o si es modo registro); el mensaje si se bloquea. */
function _permRevisaDescarga(u, ruta, pantalla) {
  try {
    const info = { m: ruta.m, a: 'ver' };
    const ev = _permEvalua(u, info);
    if (ev.ok) return '';
    const cfg = _permModo();
    if (ev.sinV2) { _permAnota(u, ruta.fn, ruta.m, 'sin_v2', pantalla, cfg.modo); return ''; }
    _permAnota(u, ruta.fn, ruta.m, ev.falta, pantalla, cfg.modo);
    return cfg.modo === 'bloqueo' ? ev.msg : '';
  } catch (e) { console.error('[permisos-fase2] descarga:', e.message); return ''; }
}
/* Página mínima para las descargas: 'sesion' (reintenta con od_token o pide iniciar sesión) o 'permiso' (403). */
function _permPaginaDoc(tipo, msg) {
  const css = [
    ':root{--naranja:#F98419;--naranja-d:#E0710B;--rojo:#dc2626;--texto:#16191c;--texto-2:#5f6672;--texto-3:#8b929c;--linea:#e6e9ed;--fondo:#f4f6f8;--sup:#ffffff;--s1:0 1px 2px rgba(16,19,22,.05)}',
    '*{box-sizing:border-box;margin:0;padding:0}',
    "body{font-family:'Poppins',system-ui,sans-serif;background:var(--fondo);color:var(--texto);font-size:14px;line-height:1.5;padding:22px;min-height:100vh;display:flex;align-items:center;justify-content:center}",
    '.tarjeta{background:var(--sup);border:1px solid var(--linea);border-radius:12px;box-shadow:var(--s1);max-width:520px;width:100%;padding:22px;text-align:center}',
    '.t{font-weight:800;font-size:15px;margin-bottom:6px}',
    'p{font-size:12.5px;color:var(--texto-2);margin-bottom:12px}',
    '.aviso{margin:0 0 12px;padding:10px 12px;border-radius:10px;font-size:12px;background:rgba(220,38,38,.07);border:1px solid rgba(220,38,38,.3);color:#991b1b}',
    '.btn{display:inline-block;border:none;font-family:inherit;font-weight:700;font-size:12.5px;padding:9px 14px;border-radius:8px;cursor:pointer;text-decoration:none;background:var(--naranja);color:#fff;box-shadow:0 5px 14px rgba(249,132,25,.28)}',
    '.oculto{display:none}'
  ].join('');
  const cab = '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">' +
    '<title>Orange Domotics · Documento</title><link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700;800&display=swap" rel="stylesheet"><style>' + css + '</style></head><body>';
  if (tipo === 'permiso') {
    return cab + '<div class="tarjeta"><div class="t">No se puede abrir este documento</div><div class="aviso">' + _permEscHtml(msg) + '</div>' +
      '<a class="btn" href="/?p=inicio">Ir al sistema</a></div></body></html>';
  }
  const js = [
    '(function(){',
    "  var t = ''; try { t = localStorage.getItem('od_token') || ''; } catch (e) {}",
    '  var u; try { u = new URL(location.href); } catch (e) { u = null; }',
    "  if (t && u && u.searchParams.get('r') !== '1') {",
    "    u.searchParams.set('t', t); u.searchParams.set('r', '1');",
    '    location.replace(u.pathname + u.search + u.hash); return;',
    '  }',
    "  document.getElementById('abriendo').className = 'oculto';",
    "  document.getElementById('pideSesion').className = '';",
    '})();'
  ].join('\n');
  return cab + '<div class="tarjeta"><div id="abriendo"><div class="t">Abriendo documento…</div><p>Un momento.</p></div>' +
    '<div id="pideSesion" class="oculto"><div class="t">Documento del sistema</div><div class="aviso">Para abrir este documento inicia sesión en el sistema.</div>' +
    '<a class="btn" href="/">Iniciar sesión</a></div>' +
    '<noscript><div class="aviso">Para abrir este documento inicia sesión en el sistema.</div><a class="btn" href="/">Iniciar sesión</a></noscript></div>' +
    '<script>' + js + '</script></body></html>';
}

/* Envoltura: cada api.* del mapa revisa permisos ANTES de su propia guardia (que se queda igual). Va al final, por fuera
   de todas las envolturas anteriores (avisos, pólizas, proyecto-sin-factura, Fase 0/1…). Misma firma y misma respuesta. */
Object.keys(PERM_FN).forEach(fn => {
  const base = api[fn];
  if (typeof base !== 'function') { console.error('[permisos-fase2] no existe api.' + fn + ': queda sin candado.'); return; }
  api[fn] = function () { _permRevisa(fn, arguments[0]); return base.apply(this, arguments); };
});

/* Panel "Candado de permisos" (solo el administrador). filtro = {idPersonal, dias: 1 | 7 | 0 (todo)} */
api.permisosCandadoEstado = (token, filtro) => {
  _usrExigeAdmin(token, 'ver el candado de permisos');
  const f = (filtro && typeof filtro === 'object') ? filtro : {};
  const d0 = Number(f.dias);
  const dias = (d0 === 0 || d0 === 1 || d0 === 7) ? d0 : 7;
  const idP = f.idPersonal ? String(f.idPersonal) : '';
  const cfg = _permModo();
  const hoyF = _hoyMx();
  let desdeF = '';
  if (dias === 1) desdeF = hoyF;
  else if (dias === 7) { const x = new Date(hoyF + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - 6); desdeF = x.toISOString().slice(0, 10); }
  const w = ['r.modo = ?'], args = [cfg.modo];
  if (desdeF) { w.push('r.fecha >= ?'); args.push(desdeF); }
  if (idP) { w.push('r.id_personal = ?'); args.push(idP); }
  const filasBD = db.prepare('SELECT r.id_personal, r.fn, r.falta, r.modulos, SUM(r.veces) veces, MAX(r.ultima) ultima, r.pantalla, p.nombre, p.usuario, p.permisos_v2 ' +
    'FROM permisos_registro r LEFT JOIN personal p ON p.id = r.id_personal WHERE ' + w.join(' AND ') +
    ' GROUP BY r.id_personal, r.fn, r.falta ORDER BY ultima DESC').all(...args);
  const nomPantalla = k => {
    if (!k) return '';
    const arch = Object.prototype.hasOwnProperty.call(RUTAS, k) ? RUTAS[k] : k;
    if (arch === 'inicio') return 'Menú';
    const m = PERM_MODULOS.find(x => x.clave === arch);
    return m ? m.nombre : k;
  };
  const filas = [], sinPantalla = [];
  filasBD.forEach(r => {
    const nombre = r.nombre || r.usuario || r.id_personal;
    if (r.falta === 'sin_mapa' || r.falta === 'sin_v2') {
      sinPantalla.push({ fn: r.fn, nombre, idPersonal: r.id_personal, veces: r.veces, falta: r.falta });
      return;
    }
    const q = _permLee(r.permisos_v2);
    let tipo = '', detalle = String(r.falta || ''), otros = '';
    const me = detalle.match(/^(Ver|Editar) en (.+)$/);
    if (me) {
      tipo = me[1]; detalle = 'en ' + me[2];
      const resto = String(r.modulos || '').split(',').filter(Boolean).map(_permNomMod).filter(n => n !== me[2]);
      if (resto.length) otros = 'o ' + tipo + ' en ' + resto.join(' o ');
    } else if (/^Especial: /.test(detalle)) { tipo = 'Especial'; detalle = detalle.slice(10); }
    filas.push({ idPersonal: r.id_personal, nombre, perfil: q ? (q.perfil || '') : '', fn: r.fn,
      descripcion: Object.prototype.hasOwnProperty.call(PERM_DESC, r.fn) ? PERM_DESC[r.fn] : r.fn,
      pantalla: nomPantalla(r.pantalla), falta: r.falta, tipoFalta: tipo, detalleFalta: detalle, otrosFalta: otros,
      veces: r.veces, ultima: r.ultima || '', descarga: /^\//.test(r.fn) });
  });
  const personas = db.prepare('SELECT DISTINCT r.id_personal id, p.nombre FROM permisos_registro r LEFT JOIN personal p ON p.id = r.id_personal WHERE r.modo = ? ORDER BY p.nombre').all(cfg.modo)
    .map(x => ({ id: x.id, nombre: x.nombre || x.id }));
  const cifras = {
    veces: filas.reduce((s, x) => s + (Number(x.veces) || 0), 0),
    personas: new Set(filas.map(x => x.idPersonal)).size,
    acciones: new Set(filas.map(x => x.fn)).size,
    sinPantalla: new Set(sinPantalla.filter(x => x.falta === 'sin_mapa').map(x => x.fn)).size
  };
  return { modo: cfg.modo, desde: cfg.desde, por: cfg.por, hoy: hoyF, dias, idPersonal: idP, cifras, filas, sinPantalla, personas, admin: _permAdminNombre() };
};
/* Cambiar el modo: 'registro' o 'bloqueo' (solo el administrador). Guarda la fecha en que empezó. */
api.permisosCandadoModo = (token, modo) => {
  const u = _usrExigeAdmin(token, 'cambiar el modo del candado');
  if (modo !== 'registro' && modo !== 'bloqueo') throw new Error('Modo no válido: elige registro o bloqueo.');
  const cfg = _permModo();
  if (cfg.modo !== modo || !cfg.desde) {
    const put = db.prepare('INSERT INTO permisos_config(clave, valor) VALUES(?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor');
    db.transaction(() => { put.run('modo', modo); put.run('modo_desde', _hoyMx()); put.run('modo_por', u.nombre || ''); })();
    console.log('[permisos-fase2] modo del candado: ' + modo + ' (' + (u.nombre || u.id) + ')');
  }
  const n = _permModo();
  return { ok: true, modo: n.modo, desde: n.desde };
};
/* ═══ /permisos-fase2-v1 ═══ */

`;

const SHIM_FINAL = String.raw`
/* permisos-fase2-v1: (1) aviso flotante propio cuando el servidor responde "No tienes permiso…" (además del manejo de
   error de cada pantalla; sin ventanitas del navegador). (2) Las ligas de descarga (/descargar/*, /pdfs/*) salen con la
   sesión (?t=), para que el candado de descargas no tenga que rebotarlas: clic en ligas, window.open y el campo url
   de las respuestas del servidor. Las de factura ya traen su ?t= y no se tocan. */
(function(){
  var caja = null, reloj = null;
  function cierra(){ clearTimeout(reloj); if (caja) { caja.style.display = 'none'; caja.innerHTML = ''; } }
  function muestra(msg){
    try {
      if (!document.body) return;
      if (!caja) {
        caja = document.createElement('div');
        caja.id = 'odPermAviso';
        caja.setAttribute('role', 'alert');
        caja.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483000;max-width:420px;max-width:min(420px,calc(100vw - 32px));' +
          'background:var(--sup,#ffffff);border-radius:10px;box-shadow:var(--s3,0 12px 32px rgba(16,19,22,.10));font-family:Poppins,system-ui,sans-serif';
        document.body.appendChild(caja);
      }
      caja.innerHTML = '';
      var d = document.createElement('div');
      d.style.cssText = 'display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:10px;background:rgba(220,38,38,.07);' +
        'border:1px solid rgba(220,38,38,.3);color:#991b1b;font-size:12.5px;line-height:1.45';
      var t = document.createElement('div'); t.style.flex = '1'; t.textContent = String(msg || '');
      var x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', 'Cerrar'); x.textContent = '×';
      x.style.cssText = 'border:none;background:none;color:inherit;font-size:18px;line-height:1;cursor:pointer;padding:0 2px;font-family:inherit';
      x.onclick = cierra;
      d.appendChild(t); d.appendChild(x); caja.appendChild(d);
      caja.style.display = '';
      clearTimeout(reloj); reloj = setTimeout(cierra, 6000);
    } catch (e) {}
  }
  window.__odPermAviso = muestra;

  function conToken(u){
    try {
      if (typeof u !== 'string' || !u) return u;
      var tok = ''; try { tok = localStorage.getItem('od_token') || ''; } catch (e) {}
      if (!tok) return u;
      var a = new URL(u, location.href);
      if (a.origin !== location.origin) return u;
      if (!/^\/(descargar|pdfs)\//.test(a.pathname)) return u;
      if (/^\/descargar\/(factura|factura-cobranza)\//.test(a.pathname)) return u;
      if (a.searchParams.has('t')) return u;
      a.searchParams.set('t', tok);
      return /^[a-z]+:/i.test(u) ? a.href : (a.pathname + a.search + a.hash);
    } catch (e) { return u; }
  }
  window.__odLigaConToken = conToken;

  function alClic(e){
    try {
      var el = e.target; if (el && el.nodeType !== 1) el = el.parentNode;
      var a = (el && el.closest) ? el.closest('a[href]') : null;
      if (!a) return;
      var h = a.getAttribute('href'), n = conToken(h);
      if (n !== h) a.setAttribute('href', n);
    } catch (x) {}
  }
  document.addEventListener('click', alClic, true);
  document.addEventListener('auxclick', alClic, true);

  var abre = window.open;
  if (typeof abre === 'function') {
    window.open = function(){
      var args = Array.prototype.slice.call(arguments);
      if (typeof args[0] === 'string') args[0] = conToken(args[0]);
      return abre.apply(window, args);
    };
  }
})();
`;

const HTM_FINAL = String.raw`<!-- permisos-fase2-v1: Candado de permisos (solo el administrador), copia de la maqueta aprobada el 19/11/2026 -->
<style>
  .candZona{margin-bottom:14px}
  .candBarra{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .candPanel{margin-top:12px}
  .candPanel .cab{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;padding:18px;flex-wrap:wrap}
  .candPanel .cab .t{font-weight:800;font-size:16px}
  .candPanel .cab .m{font-size:12px;color:var(--texto-2);margin-top:4px;max-width:620px}
  .candPanel .cab .der{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .candPanel .btn.chico{font-size:11.5px;padding:6px 10px}
  .candPanel .btn:disabled{opacity:.5;cursor:not-allowed;box-shadow:none;transform:none}
  .candPanel .cifras{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;padding:0 18px 14px;margin:0}
  .candPanel .cifra{border:1px solid var(--linea);background:var(--sup-2);border-radius:10px;padding:10px 12px;box-shadow:none;transform:none}
  .candPanel .cifra:hover{transform:none;box-shadow:none}
  .candPanel .cifra b{display:block;font-size:20px;font-weight:800;line-height:1.2}
  .candPanel .cifra span{font-size:11.5px;color:var(--texto-3)}
  .candPanel .subtitulo{display:block;font-size:10.5px;font-weight:700;color:var(--texto-3);text-transform:uppercase;letter-spacing:.08em;padding:14px 18px 6px;border-top:1px solid var(--linea)}
  .candPanel .filtros{display:flex;gap:8px;flex-wrap:wrap;padding:0 18px 10px;border-bottom:none}
  .candPanel .filtros select{font-family:inherit;font-size:12.5px;border:1px solid var(--linea);border-radius:8px;padding:7px 10px;background:var(--sup);color:var(--texto)}
  .candPanel .envoltura{overflow-x:auto;padding:0 18px 14px}
  .candPanel table.reg{width:100%;border-collapse:collapse;font-size:12.5px;min-width:760px}
  .candPanel table.reg th{font-size:10.5px;text-transform:uppercase;color:var(--texto-3);background:var(--sup-2);text-align:left;padding:7px 8px;border-bottom:1px solid var(--linea);letter-spacing:.04em}
  .candPanel table.reg td{padding:8px;border-bottom:1px solid var(--linea);vertical-align:top}
  .candPanel table.reg tr:hover{background:none}
  .candPanel table.reg td small{display:block;color:var(--texto-3);font-size:11px}
  .candPanel table.reg td.num{text-align:right;font-weight:700}
  .candPanel .confirma{margin:0 18px 14px;padding:12px 14px;border-radius:10px;background:var(--naranja-suave);border:1px solid rgba(249,132,25,.35);font-size:12.5px;display:none}
  .candPanel .confirma.on{display:block}
  .candPanel .confirma .acc{margin-top:10px;display:flex;gap:8px}
  .candPanel .aviso{display:block;margin:0 18px 12px;padding:10px 12px;border-radius:10px;font-size:12px}
  .candPanel .aviso.ojo{background:rgba(217,119,6,.10);border:1px solid rgba(217,119,6,.3);color:#8a4d06}
  .candPanel .aviso.info{background:rgba(79,168,196,.10);border:1px solid rgba(79,168,196,.3);color:#25657c}
  .candPanel .errorForma{margin:0 18px 12px}
  .candPanel .candCarga{padding:14px 18px;font-size:12.5px;color:var(--texto-3)}
  html[data-tema="oscuro"] .candPanel .aviso.ojo{color:var(--ambar)}
  html[data-tema="oscuro"] .candPanel .aviso.info{color:#7cc9e3}
  @media (prefers-color-scheme: dark){
    html:not([data-tema="claro"]) .candPanel .aviso.ojo{color:var(--ambar)}
    html:not([data-tema="claro"]) .candPanel .aviso.info{color:#7cc9e3}
  }
</style>
<script>
/* ═══ permisos-fase2-v1: botón "Candado de permisos" arriba de la lista (solo el administrador) y su panel.
   Datos: permisosCandadoEstado · cambio de modo: permisosCandadoModo (confirmación en línea, sin ventanitas). ═══ */
var CAND = { abierto: false, datos: null, cargando: false, err: '', quiere: null, cambiando: false, filtro: { idPersonal: '', dias: 7 } };

function candEsAdmin(){ return typeof permEsAdmin === 'function' && permEsAdmin(); }
function candZona(){
  var z = $('candZona'); if (!z) return;
  if (!esPersonal() || !candEsAdmin()) { z.innerHTML = ''; z.style.display = 'none'; z.removeAttribute('data-listo'); return; }
  z.style.display = '';
  if (z.getAttribute('data-listo')) return;
  z.setAttribute('data-listo', '1');
  z.innerHTML = '<div class="candBarra"><button type="button" class="btn sec" id="candBtn">Candado de permisos</button></div><div id="candPanel"></div>';
  $('candBtn').addEventListener('click', candAlterna);
  if (CAND.abierto) candCarga();
}
var _candPintaBase = pinta;
pinta = function(d){ _candPintaBase(d); try { candZona(); } catch (e) {} };

function candAlterna(){
  CAND.abierto = !CAND.abierto;
  if (CAND.abierto) candCarga(); else { var p = $('candPanel'); if (p) p.innerHTML = ''; }
}
function candCarga(){
  if (!CAND.abierto) return;
  CAND.cargando = true; CAND.err = ''; candPinta();
  google.script.run
    .withSuccessHandler(function(r){ CAND.cargando = false; CAND.datos = r || null; candPinta(); })
    .withFailureHandler(function(e){ CAND.cargando = false; CAND.err = (e && e.message) ? e.message : String(e); candPinta(); })
    .permisosCandadoEstado(TOKEN, { idPersonal: CAND.filtro.idPersonal, dias: CAND.filtro.dias });
}
function candFecha(f){ var m = String(f || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (m[3] + '/' + m[2] + '/' + m[1]) : String(f || ''); }
function candCorta(f){ var m = String(f || '').match(/^\d{4}-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/); return m ? (m[2] + '/' + m[1] + ' ' + m[3]) : String(f || ''); }
function candHace(desde, hoy){
  var a = Date.parse(String(desde || '') + 'T12:00:00Z'), b = Date.parse(String(hoy || '') + 'T12:00:00Z');
  if (isNaN(a) || isNaN(b)) return '';
  var n = Math.round((b - a) / 86400000);
  if (n <= 0) return ' (hoy)';
  return ' (hace ' + n + (n === 1 ? ' día)' : ' días)');
}
function candDiasTxt(d){ return d === 1 ? 'hoy' : (d === 0 ? 'todo' : '7 días'); }

function candPinta(){
  var p = $('candPanel'); if (!p || !CAND.abierto) return;
  var d = CAND.datos;
  if (!d) {
    p.innerHTML = '<div class="tarjeta candPanel">' + (CAND.err ? '<div class="subtitulo" style="border-top:none">Candado de permisos</div><div class="errorForma">' + esc(CAND.err) + '</div>' : '<div class="candCarga">Cargando…</div>') + '</div>';
    return;
  }
  var activo = d.modo === 'bloqueo';
  var h = '<div class="tarjeta candPanel">';
  h += '<div class="cab"><div><div class="t">Candado de permisos ' +
       (activo ? '<span class="pill ok">Candado activo</span>' : '<span class="pill ojo">Modo registro</span>') + '</div>' +
       '<div class="m">' + (activo
         ? 'Activo desde el <b>' + esc(candFecha(d.desde)) + '</b>. Quien no tenga permiso ve un mensaje de error. La lista de abajo ahora muestra lo que <b>sí se bloqueó</b>.'
         : 'Desde el <b>' + esc(candFecha(d.desde)) + '</b>' + esc(candHace(d.desde, d.hoy)) + '. Nadie se queda bloqueado: el servidor solo anota lo que habría bloqueado con los permisos de cada persona. Revisa la lista y ajusta los permisos antes de activar el candado.') +
       '</div></div><div class="der">' +
       (activo ? '<button type="button" class="btn sec" data-cand="pide-registro">Volver a modo registro</button>'
               : '<button type="button" class="btn pri" data-cand="pide-bloqueo">Activar candado</button>') +
       '</div></div>';
  var q = CAND.quiere;
  h += '<div class="confirma' + (q !== null ? ' on' : '') + '">' +
       '<b>' + (q ? '¿Activar el candado?' : '¿Volver a modo registro?') + '</b>' +
       '<div>' + (q ? 'A partir de ahora, quien no tenga permiso verá un mensaje de error en lugar de hacer la acción. Tú, como administrador, sigues pudiendo todo. Puedes volver a modo registro en cualquier momento.'
                    : 'El servidor dejará de bloquear y solo anotará lo que habría bloqueado.') + '</div>' +
       '<div class="acc"><button type="button" class="btn pri chico" data-cand="cambia"' + (CAND.cambiando ? ' disabled' : '') + '>' +
       (CAND.cambiando ? 'Guardando…' : (q ? 'Sí, activar' : 'Sí, volver a registro')) + '</button>' +
       '<button type="button" class="btn sec chico" data-cand="cancela"' + (CAND.cambiando ? ' disabled' : '') + '>Cancelar</button></div></div>';
  if (CAND.err) h += '<div class="errorForma">' + esc(CAND.err) + '</div>';

  var c = d.cifras || {};
  h += '<div class="cifras">' +
       '<div class="cifra"><b>' + esc(c.veces || 0) + '</b><span>' + (activo ? 'veces que se bloqueó' : 'veces que se habría bloqueado') + ' (' + candDiasTxt(d.dias) + ')</span></div>' +
       '<div class="cifra"><b>' + esc(c.personas || 0) + '</b><span>personas afectadas</span></div>' +
       '<div class="cifra"><b>' + esc(c.acciones || 0) + '</b><span>acciones distintas</span></div>' +
       '<div class="cifra"><b>' + esc(c.sinPantalla || 0) + '</b><span>funciones sin pantalla usadas</span></div></div>';

  h += '<div class="subtitulo">' + (activo ? 'Lo que se bloqueó' : 'Lo que se habría bloqueado') + '</div>';
  h += '<div class="filtros"><select id="candPersona"><option value="">Todas las personas</option>' +
       (d.personas || []).map(function(x){ return '<option value="' + esc(x.id) + '"' + (x.id === CAND.filtro.idPersonal ? ' selected' : '') + '>' + esc(x.nombre) + '</option>'; }).join('') +
       '</select><select id="candDias">' +
       [[7, 'Últimos 7 días'], [1, 'Hoy'], [0, 'Todo']].map(function(o){ return '<option value="' + o[0] + '"' + (o[0] === CAND.filtro.dias ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
       '</select></div>';

  var filas = d.filas || [];
  h += '<div class="envoltura"><table class="reg"><thead><tr><th>Persona</th><th>Qué intentó</th><th>Pantalla</th><th>Le falta</th><th style="text-align:right">Veces</th><th>Última vez</th><th></th></tr></thead><tbody>';
  if (!filas.length) {
    h += '<tr><td colspan="7"><div class="vacio"><b>' + (activo ? 'No se bloqueó nada' : 'Nada se habría bloqueado') + '</b>en este periodo.</div></td></tr>';
  } else {
    h += filas.map(function(r){
      var pill = r.tipoFalta === 'Especial' ? '<span class="pill ojo">Especial</span> ' : (r.tipoFalta === 'Editar' ? '<span class="pill ok">Editar</span> ' : (r.tipoFalta === 'Ver' ? '<span class="pill info">Ver</span> ' : ''));
      var pant = r.pantalla || (r.descarga ? 'Liga directa' : '—');
      return '<tr><td><b>' + esc(r.nombre) + '</b>' + (r.perfil ? '<small>' + esc(r.perfil) + '</small>' : '') + '</td>' +
             '<td>' + esc(r.descripcion) + '<small>' + esc(r.fn) + '</small></td>' +
             '<td>' + esc(pant) + '</td>' +
             '<td>' + pill + esc(r.tipoFalta ? r.detalleFalta : r.falta) + (r.otrosFalta ? ' <small>' + esc(r.otrosFalta) + '</small>' : '') + '</td>' +
             '<td class="num">' + esc(r.veces) + '</td>' +
             '<td>' + esc(candCorta(r.ultima)) + '</td>' +
             '<td><button type="button" class="btn sec chico" data-cand-id="' + esc(r.idPersonal) + '">Ajustar permisos</button></td></tr>';
    }).join('');
  }
  h += '</tbody></table></div>';
  h += '<div class="aviso info">Si algo de esta lista <b>sí debe poder hacerlo</b>, usa "Ajustar permisos": se abre su ficha y le das el nivel o el especial que le falta. Si <b>no debe hacerlo</b>, déjalo así: con el candado activo ya no podrá.</div>';

  var sp = (d.sinPantalla || []).filter(function(x){ return x.falta === 'sin_mapa'; });
  var sv = (d.sinPantalla || []).filter(function(x){ return x.falta === 'sin_v2'; });
  h += '<div class="subtitulo">Funciones que no usa ninguna pantalla</div>';
  h += '<div class="aviso ojo">Solo piden sesión, sin revisar módulo. Se anotan para saber si alguien las usa: ' +
       (sp.length ? sp.map(function(x){ return '<b>' + esc(x.fn) + '</b> (' + esc(x.nombre) + ', ' + esc(x.veces) + (Number(x.veces) === 1 ? ' vez' : ' veces') + ')'; }).join(' · ')
                  : 'nadie las usó en este periodo.') + '</div>';
  if (sv.length) {
    h += '<div class="aviso ojo">Sin permisos del modelo nuevo (no se les revisa nada): ' +
         sv.map(function(x){ return '<b>' + esc(x.nombre) + '</b> · ' + esc(x.fn) + ' (' + esc(x.veces) + (Number(x.veces) === 1 ? ' vez' : ' veces') + ')'; }).join(' · ') + '</div>';
  }
  h += '</div>';
  p.innerHTML = h;

  p.querySelectorAll('[data-cand]').forEach(function(b){
    b.addEventListener('click', function(){
      var a = b.getAttribute('data-cand');
      if (a === 'pide-bloqueo') { CAND.quiere = true; CAND.err = ''; candPinta(); }
      else if (a === 'pide-registro') { CAND.quiere = false; CAND.err = ''; candPinta(); }
      else if (a === 'cancela') { CAND.quiere = null; candPinta(); }
      else if (a === 'cambia') candCambia();
    });
  });
  p.querySelectorAll('[data-cand-id]').forEach(function(b){
    b.addEventListener('click', function(){ candAjusta(b.getAttribute('data-cand-id')); });
  });
  var sP = $('candPersona'), sD = $('candDias');
  if (sP) sP.addEventListener('change', function(){ CAND.filtro.idPersonal = sP.value; candCarga(); });
  if (sD) sD.addEventListener('change', function(){ CAND.filtro.dias = Number(sD.value); candCarga(); });
}
function candCambia(){
  if (CAND.quiere === null || CAND.cambiando) return;
  CAND.cambiando = true; CAND.err = ''; candPinta();
  google.script.run
    .withSuccessHandler(function(){ CAND.cambiando = false; CAND.quiere = null; candCarga(); })
    .withFailureHandler(function(e){ CAND.cambiando = false; CAND.err = (e && e.message) ? e.message : String(e); candPinta(); })
    .permisosCandadoModo(TOKEN, CAND.quiere ? 'bloqueo' : 'registro');
}
/* "Ajustar permisos": abre la ficha de esa persona con la misma función que usa la lista (elegir). */
function candAjusta(id){
  if (!reg(id)) { CAND.err = 'No encontré a esa persona en la lista. Pulsa Actualizar.'; candPinta(); return; }
  FILTRO = 'todos'; var bq = $('q'); if (bq) bq.value = '';
  pintaFiltros();
  elegir(id);
  var f = $('ficha'); if (f && f.scrollIntoView) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
</script>
`;

/* ══════════ revisión y aplicación ══════════ */
const fallo = m => { console.error('ABORTO: ' + m + ' No escribí nada.'); process.exit(1); };
for (const f of [SRV, SHIM, HTM]) if (!fs.existsSync(f)) fallo('No encuentro ' + f + '.');
let srv = fs.readFileSync(SRV, 'utf8'), shim = fs.readFileSync(SHIM, 'utf8'), htm = fs.readFileSync(HTM, 'utf8');

/* idempotencia: los tres marcados = nada que hacer; mezcla = estados distintos */
const marcados = [srv, shim, htm].map(t => t.includes(MARCA));
if (marcados.every(Boolean)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
if (marcados.some(Boolean)) fallo('Los archivos no están en el mismo estado (server.js ' + (marcados[0] ? 'sí' : 'no') + ', gas-shim.js ' + (marcados[1] ? 'sí' : 'no') + ', personal.html ' + (marcados[2] ? 'sí' : 'no') + ' tienen ' + MARCA + ').');

const veces = (t, s) => t.split(s).length - 1;
function unico(t, s, etiqueta) { const n = veces(t, s); if (n !== 1) fallo('"' + etiqueta + '" aparece ' + n + ' veces (esperaba 1). Tu archivo es distinto al que conozco.'); }

/* parches previos obligatorios */
if (!srv.includes('permisos-v2-v1')) fallo('server.js no trae permisos-v2-v1 (Fase 1). Aplica antes aplicar-permisos-fase1.js.');
if (!srv.includes('proyecto-sin-factura-v1')) fallo('server.js no trae proyecto-sin-factura-v1. Aplica antes aplicar-proyecto-sin-factura.js.');
if (!htm.includes('permisos-v2-v1')) fallo('personal.html no trae permisos-v2-v1 (Fase 1).');
if (!shim.includes('mayusculas-todo-v1')) fallo('gas-shim.js no trae mayusculas-todo-v1: no es la versión esperada.');
['function _usrEsAdmin(', 'function _usrExigeAdmin(', 'function _permLee(', 'const PERM_MODULOS = [', 'const PERM_ESPECIALES = [', 'const PERM_CLAVES = ',
 'const _ahoraMx = ', 'const _hoyMx = ', 'function validarSesion(', 'const RUTAS = {'].forEach(s => unico(srv, s, s));
['function permEsAdmin()', 'function pinta(d)', 'function elegir(id)', 'function pintaFiltros()', 'function esc(t)', 'function reg(id)', 'function esPersonal()'].forEach(s => unico(htm, s, 'personal.html: ' + s));
if (srv.includes('api.permisosCandadoEstado') || srv.includes('permisos_registro')) fallo('server.js ya trae algo del candado (permisosCandadoEstado/permisos_registro) sin la marca.');

/* cada función del mapa debe existir en server.js */
const nombresMapa = [...SRV_FINAL.split('const PERM_FN = {')[1].split('\n};')[0].matchAll(/^\s+(\w+): \{ m: /gm)].map(m => m[1]);
if (nombresMapa.length !== 138) fallo('el mapa interno tiene ' + nombresMapa.length + ' funciones (esperaba 138).');
const faltan = nombresMapa.filter(n => !srv.includes('api.' + n + ' ='));
if (faltan.length) fallo('server.js no define estas funciones del mapa: ' + faltan.join(', ') + '.');

/* anclas (exactamente 1 vez) */
const A_LISTEN = 'app.listen(PORT,', A_DISP = "app.post('/api/:fn'", A_PDFS = "app.use('/pdfs'";
unico(srv, A_LISTEN, A_LISTEN); unico(srv, A_DISP, A_DISP); unico(srv, A_PDFS, A_PDFS);
/* orden: el bloque principal queda después de proyecto-sin-factura; ninguna ruta /descargar antes de /pdfs */
unico(srv, '/* /proyecto-sin-factura-v1 */', 'fin de proyecto-sin-factura-v1');
if (srv.indexOf('/* /proyecto-sin-factura-v1 */') > srv.indexOf(A_LISTEN)) fallo('proyecto-sin-factura-v1 quedó después de app.listen: orden inesperado.');
const iPdfs = srv.indexOf(A_PDFS);
[/app\.(get|use|all)\(\s*'\/descargar/g, /app\.(get|use|all)\(\s*'\/pdfs/g].forEach(re => {
  for (const m of srv.matchAll(re)) if (m.index < iPdfs) fallo('hay una ruta de descarga registrada antes de app.use(\'/pdfs\'): el candado no la cubriría.');
});
if (srv.indexOf(A_DISP) < iPdfs) fallo('el despachador /api está antes que /pdfs: orden inesperado.');
const A_SHIM_ERR = 'if (res && res.__error) { if (fail) fail(new Error(res.__error)); }';
const A_SHIM_OK = 'else { if (succ) succ(res); }';
unico(shim, A_SHIM_ERR, 'gas-shim.js: manejo de __error'); unico(shim, A_SHIM_OK, 'gas-shim.js: manejo de éxito');
const A_HTM_ZONA = '<div class="conFicha">', A_HTM_FIN = '</body>';
unico(htm, A_HTM_ZONA, 'personal.html: <div class="conFicha">'); unico(htm, A_HTM_FIN, 'personal.html: </body>');

/* aplicar en memoria (reemplazo por FUNCIÓN para que $& y $1 del código no se interpreten) */
srv = srv.replace(A_PDFS, () => SRV_MW_DESC + A_PDFS);
srv = srv.replace(A_DISP, () => SRV_MW_API + A_DISP);
srv = srv.replace(A_LISTEN, () => SRV_FINAL + A_LISTEN);
shim = shim.replace(A_SHIM_ERR, () => 'if (res && res.__error) { try { if (window.__odPermAviso && /^No tienes permiso/.test(String(res.__error))) window.__odPermAviso(String(res.__error)); } catch (x) {} if (fail) fail(new Error(res.__error)); }');
shim = shim.replace(A_SHIM_OK, () => 'else { try { if (res && typeof res.url === \'string\' && window.__odLigaConToken) res.url = window.__odLigaConToken(res.url); } catch (x) {} if (succ) succ(res); }');
shim = shim.replace(/\s*$/, '\n') + SHIM_FINAL;
htm = htm.replace(A_HTM_ZONA, () => '<div id="candZona" class="candZona" style="display:none"></div><!-- permisos-fase2-v1 -->\n      ' + A_HTM_ZONA);
htm = htm.replace(A_HTM_FIN, () => HTM_FINAL + A_HTM_FIN);

/* comprobación: cada bloque quedó una sola vez y en su lugar */
if (veces(srv, MARCA) < 3 || veces(srv, 'let _permReq = null;') !== 1 || veces(srv, 'api.permisosCandadoEstado =') !== 1) fallo('server.js no quedó como esperaba.');
if (srv.indexOf('/* /permisos-fase2-v1 (descargas) */') > srv.indexOf(A_PDFS)) fallo('el candado de descargas no quedó antes de /pdfs.');
if (srv.indexOf('/* ═══ /permisos-fase2-v1 ═══ */') > srv.indexOf(A_LISTEN)) fallo('el bloque principal no quedó antes de app.listen.');

/* sintaxis antes de escribir */
try { new vm.Script(Module.wrap(srv), { filename: 'server.js' }); } catch (e) { fallo('server.js quedaría con error de sintaxis: ' + e.message + '.'); }
try { new vm.Script(shim, { filename: 'gas-shim.js' }); } catch (e) { fallo('gas-shim.js quedaría con error de sintaxis: ' + e.message + '.'); }
let nScripts = 0;
[...htm.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type=["'](?!text\/javascript)[^"']+["'])[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  nScripts++;
  try { new vm.Script(m[1], { filename: 'personal.html#script' + i }); } catch (e) { fallo('un <script> de personal.html quedaría con error de sintaxis: ' + e.message + '.'); }
});
if (!nScripts) fallo('no encontré scripts en personal.html.');

/* escribir (o simular) */
const cambios = [[SRV, srv], [SHIM, shim], [HTM, htm]];
if (SIM) {
  console.log('SIMULACRO (' + MARCA + '): todo coincide. Se modificarían server.js (+' + (srv.length - fs.readFileSync(SRV, 'utf8').length) + ' caracteres), public/gas-shim.js y public/personal.html. No escribí nada.');
  console.log('  Funciones con candado: ' + nombresMapa.length + '. Modo inicial: registro (no bloquea).');
  process.exit(0);
}
cambios.forEach(([f]) => fs.copyFileSync(f, f + '.backup-' + TAG + '-' + sello));
cambios.forEach(([f, t]) => { fs.writeFileSync(f, t); console.log('✓ ' + path.relative(DIR, f) + ' (respaldo .backup-' + TAG + '-' + sello + ')'); });
console.log('Listo. Reinicia Orange: pm2 restart orange y recarga las pantallas con Ctrl+F5.');
console.log('El candado arranca en MODO REGISTRO: no bloquea nada; revisa Personal > "Candado de permisos".');
