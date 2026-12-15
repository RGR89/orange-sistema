/* modules/permisos-candado.js — candado de permisos en el servidor (permisos-fase2-v1), menú, permisos-cierre y ayudas de descargas
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const { db } = require('../db');
const { _hoyMx, _ahoraMx } = require('../lib/fechas');
const { validarSesion } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { api, _permAls, RUTAS, _usrEsAdmin, _usrExigeAdmin, PERM_MODULOS, PERM_ESPECIALES, PERM_CLAVES,
    _permDeriva, _permLee } = ctx;
  Object.assign(ctx, { _permSinMapa, _permRutaDescarga, _permRevisaDescarga, _permPaginaDoc, _dsCookie,
    _dsAbsoluta, _permRevisaSubida, _permExigeSiempre });   /* funciones (declaradas abajo) */

  /* ═══ permisos-fase2-v1: Fase 2 de Permisos — candado en el servidor por módulo y acción (aplicar-permisos-fase2.js) ═══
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
    nasPreparar: { m: ['cotizacion', 'proyectos'], a: 'editar' },   /* proyecto-carpeta-nas-v1 */
    nasDestino: { m: ['cotizacion', 'proyectos'], a: 'editar' },
    nasCrearCarpeta: { m: ['cotizacion', 'proyectos'], a: 'editar' },
    nasEstadoProyecto: { m: ['proyectos', 'cotizacion'], a: 'ver' },
    nasPendientes: { m: ['proyectos', 'cotizacion'], a: 'ver' },   /* proyecto-carpeta-nas-mandar-v1 */
    nasMandar: { m: ['proyectos', 'cotizacion'], a: 'editar' },
    exportarCatalogo: { m: ['cotizacion', 'proyectos'], a: 'ver' },   /* cotizacion-catalogo-v1 */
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
    cambiarTcFactura: { m: ['proyectos'], a: 'editar' },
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
    materialesPrevisualizarImport: { m: ['almacen'], a: 'editar', e: 'costos' },   /* importar-catalogo-v1 */
    materialesImportarMasivo: { m: ['almacen'], a: 'editar', e: 'costos' },
    eliminarProducto: { m: ['almacen'], a: 'editar' },
    agregarCategoria: { m: ['almacen'], a: 'editar' },
    agregarUnidad: { m: ['almacen'], a: 'editar' },
    getDatosAlmacen: { m: ['almacen'], a: 'ver' },
    buscarMaterialPorCodigo: { m: ['almacen', 'reportes'], a: 'ver' },
    registrarOrdenEntrada: { m: ['almacen'], a: 'editar' },
    etqOrden: { m: ['almacen', 'consultas'], a: 'ver' },          /* etiquetas-entradas-v1 */
    etqImprimir: { m: ['almacen', 'consultas'], a: 'ver' },
    etqPrueba: { m: ['almacen', 'consultas'], a: 'ver' },
    etqConfig: { m: ['almacen', 'consultas'], a: 'ver' },
    etqGuardarConfig: { m: ['almacen'], a: 'editar' },             /* el módulo lo exige siempre (también en modo registro) */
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
    avisosReintentar: { m: ['avisos'], a: 'editar' },
    /* ── Levantamientos (levantamientos-v1) ── levNota pide Ver: el módulo revisa que sea el asignado o quien tiene Editar */
    levListar: { m: ['levantamientos'], a: 'ver' },
    levDetalle: { m: ['levantamientos'], a: 'ver' },
    levArchivos: { m: ['levantamientos'], a: 'ver' },
    levNota: { m: ['levantamientos'], a: 'ver' },
    levCrear: { m: ['levantamientos'], a: 'editar' },
    levActualizar: { m: ['levantamientos'], a: 'editar' },
    levCambiarEstatus: { m: ['levantamientos'], a: 'editar' },
    levAsignar: { m: ['levantamientos'], a: 'editar' },
    levEliminarArchivo: { m: ['levantamientos'], a: 'editar' },
    levNasOpciones: { m: ['levantamientos'], a: 'editar' },
    levCrearCarpeta: { m: ['levantamientos'], a: 'editar' },
    levSembradoLeer: { m: ['levantamientos'], a: 'ver' },        /* levantamientos-sembrado-v1 */
    levSembradoGuardar: { m: ['levantamientos'], a: 'ver' },     /* el módulo exige Editar o ser el responsable asignado */
    /* ── Planos del proyecto (proyectos-planos-v1) ── el módulo además trae su propia guardia (siempre) */
    planosListar: { m: ['proyectos'], a: 'ver' },
    planoCapasLeer: { m: ['proyectos'], a: 'ver' },
    planoCapasGuardar: { m: ['proyectos'], a: 'editar' },
    planoEstatus: { m: ['proyectos'], a: 'editar' },
    planoReintentarNas: { m: ['proyectos'], a: 'editar' },
    levParaCotizacion: { m: ['cotizacion'], a: 'editar' }
  };
  /* Nunca se revisan aquí (mantienen su guardia): sesión, contraseña propia, Fase 1 de Personal y las de este candado. */
  const PERM_FN_FUERA = new Set(['iniciarSesion', 'getSesion', 'cerrarSesion', 'establecerContrasena', 'permisosCatalogo', 'guardarPermisos', 'permisosCandadoEstado', 'permisosCandadoModo', 'iaModelos', 'cotFinanciera', 'cotFinancieraPuede']);   /* cotizacion-financiera-v1: traen su propia guardia de Ver costos (siempre, aun en modo registro) */   /* ia-modelos-auto-v1: iaModelos trae su propia guardia de administrador */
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
    materialesPrevisualizarImport: 'Revisar una lista de precios en Excel antes de importarla',
    materialesImportarMasivo: 'Importar una lista de precios en Excel al catálogo',
    eliminarProducto: 'Borrar un material',
    agregarCategoria: 'Agregar una categoría',
    agregarUnidad: 'Agregar una unidad',
    getDatosCotizacion: 'Abrir el cotizador',
    listarCotizaciones: 'Ver la lista de cotizaciones',
    getCotizacion: 'Abrir una cotización',
    crearCotizacion: 'Guardar una cotización',
    setConfiguracion: 'Guardar las condiciones comerciales',
    exportarCotizacion: 'Generar PDF o Excel de una cotización',
    nasPreparar: 'Crear la carpeta del proyecto en el NAS',
    nasDestino: 'Ver dónde quedará la carpeta del proyecto en el NAS',
    nasCrearCarpeta: 'Crear la carpeta del proyecto en el NAS',
    nasEstadoProyecto: 'Ver la carpeta del proyecto en el NAS',
    nasPendientes: 'Ver qué documentos del proyecto faltan en el NAS',
    nasMandar: 'Mandar compras, salidas y facturas a la carpeta del NAS',
    exportarCatalogo: 'Bajar el catálogo de conceptos (sin precios) de una cotización',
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
    etqOrden: 'Ver las partidas para imprimir etiquetas',
    etqImprimir: 'Imprimir etiquetas de una orden de entrada',
    etqPrueba: 'Imprimir una etiqueta de prueba',
    etqConfig: 'Ver la impresora de etiquetas',
    etqGuardarConfig: 'Cambiar la impresora de etiquetas',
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
    cambiarTcFactura: 'Cambiar el tipo de cambio de una factura',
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
    levListar: 'Ver la lista de levantamientos',
    levDetalle: 'Abrir un levantamiento',
    levArchivos: 'Ver los archivos de un levantamiento en el NAS',
    levNota: 'Anotar en la bitácora de un levantamiento',
    levCrear: 'Dar de alta un levantamiento',
    levActualizar: 'Guardar cambios de un levantamiento',
    levCambiarEstatus: 'Cambiar el estatus de un levantamiento',
    levAsignar: 'Asignar el responsable de un levantamiento',
    levEliminarArchivo: 'Borrar un archivo del levantamiento en el NAS',
    levNasOpciones: 'Ver qué carpeta del NAS le toca a un levantamiento',
    levCrearCarpeta: 'Crear la carpeta del levantamiento en el NAS',
    levSembradoLeer: 'Abrir el sembrado de un plano PDF del levantamiento',
    levSembradoGuardar: 'Guardar el sembrado de equipos y trazos sobre un plano PDF',
    planosListar: 'Ver los planos de un proyecto',
    planoCapasLeer: 'Abrir las anotaciones y el sembrado de un plano del proyecto',
    planoCapasGuardar: 'Guardar anotaciones, fotos y sembrado sobre un plano del proyecto',
    planoEstatus: 'Marcar un plano del proyecto como Vigente u Obsoleto',
    planoReintentarNas: 'Reintentar la copia de un plano a 06 PLANOS en el NAS',
    levParaCotizacion: 'Llenar una cotización con los datos de un levantamiento',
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
    '/pdfs': 'Abrir un PDF guardado',
    '/descargar/levantamiento': 'Ver o descargar un archivo de levantamiento',
    '/subir/levantamiento': 'Subir un archivo al levantamiento',
    '/descargar/plano': 'Ver o descargar un plano del proyecto',
    '/subir/plano': 'Subir un plano PDF al proyecto',
    '/subir/plano-foto': 'Subir una foto de recorrido a un plano',
    '/subir/plano-exportado': 'Guardar el plano anotado en el NAS'
  };

  /* Descargas: ruta -> módulo que se pide en Ver. /pdfs se resuelve por el folio del archivo. */
  const PERM_DESCARGAS = [
    { re: /^\/descargar\/orden\//, fn: '/descargar/orden', m: ['almacen', 'consultas', 'proyectos'] },
    { re: /^\/descargar\/levantamiento\//, fn: '/descargar/levantamiento', m: ['levantamientos'] },   /* levantamientos-v1 */
    { re: /^\/descargar\/plano(-foto)?\//, fn: '/descargar/plano', m: ['proyectos'] },   /* proyectos-planos-v1 */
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
      const q = _permAls.getStore();                     /* seguridad-v1: contexto de ESTA petición */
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
  /* importar-catalogo-v1: para lo que escribe en masa (carga de listas de precios) el permiso se exige SIEMPRE,
     también con el candado en modo registro. Sin permisos_v2 todavía: misma regla que la migración (Almacén). */
  function _permExigeSiempre(u, fn) {
    const info = Object.prototype.hasOwnProperty.call(PERM_FN, fn) ? PERM_FN[fn] : null;
    if (!u || !u.id) throw new Error('Sesión no válida.');
    if (!info) return;
    const ev = _permEvalua(u, info);
    if (ev.sinV2) { if (u.accesos && u.accesos.almacen) return; throw new Error('No tienes permiso para editar el catálogo.'); }
    if (!ev.ok) throw new Error(ev.msg);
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
  /* levantamientos-v1: la subida de archivos (POST /subir/levantamiento) no pasa por /api: misma revisión que una función
     con Ver o Editar (accion), pero el modo sigue siendo el del Candado (registro solo anota). Devuelve '' si pasa; el mensaje si se bloquea. */
  function _permRevisaSubida(u, fn, mods, accion, pantalla) {
    try {
      const ev = _permEvalua(u, { m: mods, a: accion === 'ver' ? 'ver' : 'editar' });
      if (ev.ok) return '';
      const cfg = _permModo();
      if (ev.sinV2) { _permAnota(u, fn, mods, 'sin_v2', pantalla, cfg.modo); return ''; }
      _permAnota(u, fn, mods, ev.falta, pantalla, cfg.modo);
      return cfg.modo === 'bloqueo' ? ev.msg : '';
    } catch (e) { console.error('[permisos-fase2] subida:', e.message); return ''; }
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

  /* menu-oculto-v1: accesos_json se vuelve a calcular UNA vez desde permisos_v2 para que el menú use el permiso Tablero.
     Solo cambia accesos_json cuando el valor calculado es distinto; no toca nivel ni acceso_almacen. */
  try {
    const _moFilas = db.prepare('SELECT id, accesos_json, permisos_v2 FROM personal WHERE permisos_v2 IS NOT NULL').all();
    const _moUpd = db.prepare('UPDATE personal SET accesos_json = ? WHERE id = ?');
    let _moN = 0;
    db.transaction(() => {
      _moFilas.forEach(r => {
        const v = _permLee(r.permisos_v2);
        if (!v) return;
        const j = JSON.stringify(_permDeriva(v).accesos);
        if (j !== r.accesos_json) { _moUpd.run(j, r.id); _moN++; }
      });
    })();
    if (_moN) console.log('[menu-oculto] recalculé el menú de ' + _moN + ' persona(s).');
  } catch (e) { console.error('[menu-oculto] no pude recalcular accesos:', e.message); }
  /* /menu-oculto-v1 */

  /* permisos-cierre-v1: las 11 funciones que ninguna pantalla llama también pasan por el candado de la Fase 2.
     Mismo mecanismo que las demás: solo se revisa la función que pidió /api, una vez, y el modo (registro o bloqueo) es el del Candado. */
  (function () {
    const extra = {
      guardarCotizacion: { m: ['cotizacion'], a: 'editar' },
      agregarBloque: { m: ['cotizacion'], a: 'editar' },
      getConfiguracion: { m: ['cotizacion'], a: 'ver' },
      getHistorialCostos: { m: ['almacen', 'inventario', 'cotizacion'], a: 'ver' },
      contarMargen: { m: ['almacen', 'inventario'], a: 'ver' },
      stockActual: { m: ['almacen', 'inventario', 'cotizacion', 'proyectos'], a: 'ver' },
      getConsulta: { m: ['consultas'], a: 'ver' },
      eventosCliente: { m: ['calendario', 'clientes'], a: 'ver' },
      sustitucionesProyecto: { m: ['proyectos'], a: 'ver' },
      cobranzaVincularReporte: { m: ['cobranza', 'polizas'], a: 'editar' },
      actualizarAccesos: { m: ['personal'], a: 'editar' }
    };
    Object.keys(extra).forEach(fn => {
      const base = api[fn];
      if (typeof base !== 'function') { console.error('[permisos-cierre] no existe api.' + fn + ': queda sin candado.'); return; }
      if (Object.prototype.hasOwnProperty.call(PERM_FN, fn) || PERM_FN_FUERA.has(fn)) return;
      PERM_FN[fn] = extra[fn];
      api[fn] = function () { _permRevisa(fn, arguments[0]); return base.apply(this, arguments); };
    });
  })();
  /* /permisos-cierre-v1 */

  /* descargas-sesion-v1: ayudas del candado de descargas. La sesión también llega en la cookie od_token (la pone gas-shim.js);
     la página de aviso lleva la dirección completa del servidor en sus botones. */
  function _dsCookie(req, nombre) {
    try {
      const partes = String((req && req.headers && req.headers.cookie) || '').split(';');
      for (let i = 0; i < partes.length; i++) {
        const p = partes[i], k = p.indexOf('=');
        if (k < 0) continue;
        if (p.slice(0, k).trim() === nombre) return decodeURIComponent(p.slice(k + 1).trim());
      }
    } catch (e) { /* cookie rara: como si no hubiera */ }
    return '';
  }
  function _dsBase(req) {
    try {
      const host = String((req && req.get && req.get('host')) || '');
      if (!/^[A-Za-z0-9.\-:\[\]]+$/.test(host)) return '';
      let proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim().toLowerCase();
      if (proto !== 'http' && proto !== 'https') proto = req.protocol === 'https' ? 'https' : 'http';
      return proto + '://' + host;
    } catch (e) { return ''; }
  }
  function _dsAbsoluta(req, html) {
    const b = _dsBase(req);
    if (!b) return html;
    return String(html).split('href="/?p=inicio"').join('href="' + b + '/?p=inicio"').split('href="/"').join('href="' + b + '/"');
  }
  /* /descargas-sesion-v1 */
};
