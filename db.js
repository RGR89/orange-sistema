/**********************************************************************
 * ORANGE DOMOTICS LOCAL — Base de datos (SQLite)
 * --------------------------------------------------------------------
 * Este archivo es la FUENTE DE VERDAD del esquema. Si datos.db se pierde
 * o se restaura en una instalación limpia, todo se reconstruye desde aquí.
 *
 *   init()     crea las tablas que falten
 *   migrar()   agrega columnas y renombres que falten en una BD ya existente
 *   seed()     init + migrar + datos iniciales (se llama al arrancar server.js)
 *
 * Al agregar algo nuevo en una fase futura: declararlo en init() Y en
 * COLUMNAS_ESPERADAS, para que las bases viejas también lo reciban.
 **********************************************************************/
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');

const db = new Database(path.join(__dirname, 'datos.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/* ==================================================================
 * CONVENCIONES DE ID — un solo lugar para todos los consecutivos.
 * Cambiar el ancho aquí cambia cómo se numera de aquí en adelante.
 * ================================================================== */
const CONVENCIONES = {
  usuario:      { tabla: 'personal',            col: 'id',       prefijo: 'USR-', ancho: 3 },
  cliente:      { tabla: 'clientes',            col: 'id',       prefijo: 'CLI-', ancho: 3 },
  proveedor:    { tabla: 'proveedores',         col: 'id',       prefijo: 'PRV-', ancho: 3 },
  direccion:    { tabla: 'direcciones',         col: 'id',       prefijo: 'DIR-', ancho: 4 },
  material:     { tabla: 'materiales',          col: 'id',       prefijo: 'MAT-', ancho: 3 },
  ordenEntrada: { tabla: 'entradas',            col: 'id_orden', prefijo: 'OE-',  ancho: 4 },
  ordenSalida:  { tabla: 'salidas',             col: 'id_orden', prefijo: 'OS-',  ancho: 4 },
  reporte:      { tabla: 'reportes',            col: 'folio',    prefijo: 'REP-', ancho: 4 },
  ot:           { tabla: 'ordenes_trabajo',     col: 'id',       prefijo: 'OT-',  ancho: 4 },
  movimiento:   { tabla: 'movimientos_almacen', col: 'id',       prefijo: 'MOV-', ancho: 5 },
  costo:        { tabla: 'historial_costos',    col: 'id',       prefijo: 'HC-',  ancho: 4 },
  // Apartados para las fases 2 a 6. Las tablas todavía no existen;
  // siguienteId() lo maneja sin tronar y arranca en 1.
  cotizacion:   { tabla: 'cotizaciones',        col: 'id',       prefijo: 'COT-', ancho: 4 },
  proyecto:     { tabla: 'proyectos',           col: 'id',       prefijo: 'PRY-', ancho: 3 },
  almacenTec:   { tabla: 'almacenes_tecnico',   col: 'id',       prefijo: 'ALM-', ancho: 3 },
  conciliacion: { tabla: 'conciliaciones',      col: 'id',       prefijo: 'CON-', ancho: 3 },
  solicitud:    { tabla: 'solicitudes_anulacion', col: 'id',    prefijo: 'SOL-', ancho: 4 },
  cuentaCobro:  { tabla: 'cobranza',            col: 'id',       prefijo: 'COB-', ancho: 3 },
  pagoCobro:    { tabla: 'cobranza_pagos',      col: 'id',       prefijo: 'PAG-', ancho: 4 },
  levantamiento: { tabla: 'levantamientos',     col: 'id',       prefijo: 'LEV-', ancho: 3 },   /* levantamientos-v1 */
};

function existeTabla(nombre) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(nombre);
}
function columnas(tabla) {
  if (!existeTabla(tabla)) return [];
  return db.prepare(`PRAGMA table_info(${tabla})`).all().map(c => c.name);
}

/* Número más alto que existe HOY en la tabla de un concepto.
 *
 * Solo cuentan los ids que REALMENTE empiezan con el prefijo. Si no se
 * valida eso, un id en otro formato envenena la secuencia: la hoja vieja
 * de Historial_Costos usaba sellos de tiempo (20260805183708) como id, y
 * sin este filtro el siguiente folio habría sido HC-20260805183709. */
function maxVivo(concepto) {
  const c = CONVENCIONES[concepto];
  let max = 0;
  if (existeTabla(c.tabla)) {
    for (const r of db.prepare(`SELECT DISTINCT ${c.col} v FROM ${c.tabla}`).all()) {
      const v = String(r.v == null ? '' : r.v);
      if (!v.startsWith(c.prefijo)) continue;
      const n = parseInt(v.slice(c.prefijo.length), 10);
      if (!isNaN(n) && n > max) max = n;
    }
  }
  return max;
}

/* Siguiente consecutivo: siguienteId('cliente') → 'CLI-037'
 *
 * Un folio NUNCA se reutiliza, aunque su renglón se haya borrado o anulado.
 * Para eso existe la tabla folios_maximos: guarda la marca más alta que
 * alguna vez se emitió por concepto. Sin eso, borrar el último registro
 * haría que el siguiente naciera con un folio ya usado — que es justo lo
 * que pasó con las salidas anuladas.
 *
 * Tolera anchos mezclados en los datos viejos: toma el número, no el formato.
 */
function siguienteId(concepto) {
  const c = CONVENCIONES[concepto];
  if (!c) throw new Error('Concepto de ID desconocido: ' + concepto);
  let max = maxVivo(concepto);
  const marca = db.prepare('SELECT maximo FROM folios_maximos WHERE concepto=?').get(concepto);
  if (marca && marca.maximo > max) max = marca.maximo;
  const n = max + 1;
  db.prepare(`INSERT INTO folios_maximos(concepto,maximo) VALUES(?,?)
              ON CONFLICT(concepto) DO UPDATE SET maximo=excluded.maximo`).run(concepto, n);
  return c.prefijo + String(n).padStart(c.ancho, '0');
}

/* Sube la marca de un concepto si el valor dado es mayor. */
function marcarFolio(concepto, n) {
  if (!(n > 0)) return;
  const actual = db.prepare('SELECT maximo FROM folios_maximos WHERE concepto=?').get(concepto);
  if (!actual || n > actual.maximo) {
    db.prepare(`INSERT INTO folios_maximos(concepto,maximo) VALUES(?,?)
                ON CONFLICT(concepto) DO UPDATE SET maximo=excluded.maximo`).run(concepto, n);
  }
}

/* Compatibilidad con la firma vieja nextId('clientes','id','CLI-',3).
 * Se conserva para no romper llamadas que queden por ahí. */
function nextId(tabla, col, prefijo, ancho) {
  let max = 0;
  if (existeTabla(tabla)) {
    for (const r of db.prepare(`SELECT ${col} v FROM ${tabla}`).all()) {
      const v = String(r.v == null ? '' : r.v);
      if (!v.startsWith(prefijo)) continue;
      const n = parseInt(v.slice(prefijo.length), 10);
      if (!isNaN(n) && n > max) max = n;
    }
  }
  return prefijo + String(max + 1).padStart(ancho, '0');
}

/* ==================================================================
 * ESQUEMA
 * ================================================================== */
/* Los índices se crean APARTE y DESPUÉS de la migración de columnas.
 * Dentro de init() fallaban: en una base que ya existía, CREATE TABLE IF NOT
 * EXISTS no agrega columnas nuevas, así que el índice apuntaba a una columna
 * que todavía no había sido creada por el ALTER TABLE. */
function crearIndices() {
  try {
    db.exec(`
  CREATE INDEX IF NOT EXISTS ix_entradas_material ON entradas(id_material);
  CREATE INDEX IF NOT EXISTS ix_salidas_material  ON salidas(id_material);
  CREATE INDEX IF NOT EXISTS ix_repmat_material   ON reporte_materiales(id_material);
  CREATE INDEX IF NOT EXISTS ix_direcciones_cli   ON direcciones(id_cliente);
  CREATE INDEX IF NOT EXISTS ix_ot_fecha          ON ordenes_trabajo(fecha);
  CREATE INDEX IF NOT EXISTS ix_cotpart_cot       ON cotizacion_partidas(id_cotizacion);
  CREATE INDEX IF NOT EXISTS ix_cot_cliente       ON cotizaciones(id_cliente);
  CREATE INDEX IF NOT EXISTS ix_cot_proyecto      ON cotizaciones(id_proyecto);
  CREATE INDEX IF NOT EXISTS ix_entradas_proy     ON entradas(id_proyecto);
  CREATE INDEX IF NOT EXISTS ix_salidas_proy      ON salidas(id_proyecto);
  CREATE INDEX IF NOT EXISTS ix_cobpagos_cuenta   ON cobranza_pagos(id_cobranza);
  CREATE INDEX IF NOT EXISTS ix_cobot_cuenta      ON cobranza_ot(id_cobranza);
  CREATE INDEX IF NOT EXISTS ix_cobrep_cuenta     ON cobranza_reportes(id_cobranza);
  CREATE INDEX IF NOT EXISTS ix_cobranza_proy     ON cobranza(id_proyecto);
  CREATE INDEX IF NOT EXISTS ix_lev_estatus       ON levantamientos(estatus);
  CREATE INDEX IF NOT EXISTS ix_lev_asignado      ON levantamientos(asignado_a);
  CREATE INDEX IF NOT EXISTS ix_lev_cotizacion    ON levantamientos(cotizacion_id);
  CREATE INDEX IF NOT EXISTS ix_levbit_lev        ON levantamiento_bitacora(id_levantamiento);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_levsem_arch ON levantamiento_sembrados(id_levantamiento, archivo);
  CREATE INDEX IF NOT EXISTS ix_pplanos_proy      ON proyecto_planos(id_proyecto);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_pplano_capas ON proyecto_plano_capas(id_plano);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_pplano_fotos ON proyecto_plano_fotos(id_plano, archivo);
    `);
  } catch (e) {
    console.log('Aviso: no se pudieron crear algunos índices: ' + e.message);
  }
}

function init() {
  db.exec(`
  CREATE TABLE IF NOT EXISTS personal(
    id TEXT PRIMARY KEY, nombre TEXT, rol TEXT, nivel TEXT, usuario TEXT,
    telefono TEXT, acceso_almacen TEXT, estatus TEXT, fecha_alta TEXT, contrasena TEXT,
    permisos TEXT);

  CREATE TABLE IF NOT EXISTS clientes(
    id TEXT PRIMARY KEY, nombre TEXT, tipo TEXT, contacto TEXT, telefono TEXT,
    correo TEXT, direccion TEXT, fecha_alta TEXT, notas TEXT);

  CREATE TABLE IF NOT EXISTS proveedores(
    id TEXT PRIMARY KEY, nombre TEXT, tipo TEXT, contacto TEXT, telefono TEXT,
    correo TEXT, direccion TEXT, fecha_alta TEXT, notas TEXT);

  CREATE TABLE IF NOT EXISTS direcciones(
    id TEXT PRIMARY KEY, id_cliente TEXT, etiqueta TEXT, direccion TEXT, notas TEXT, fecha_alta TEXT);

  CREATE TABLE IF NOT EXISTS materiales(
    id TEXT PRIMARY KEY, codigo TEXT, nombre TEXT, categoria TEXT, unidad TEXT,
    stock_min INTEGER DEFAULT 0, notas TEXT,
    tipo_almacen TEXT, id_cliente TEXT, id_ubicacion TEXT,
    precio_venta REAL, costo REAL, clave_sat TEXT, requiere_serie TEXT, tipo_default TEXT,
    margen_pct REAL);

  CREATE TABLE IF NOT EXISTS entradas(
    id TEXT PRIMARY KEY, fecha TEXT, id_material TEXT, descripcion TEXT, cantidad REAL,
    unidad TEXT, id_orden TEXT, id_cliente TEXT, id_proveedor TEXT, registro TEXT, notas TEXT,
    tipo_entrada TEXT, id_cotizacion TEXT, estado_reserva TEXT,
    /* costo: lo que se pagó EN ESTA COMPRA. Sin esto no se puede comparar
       el costo real contra el cotizado — el del catálogo es solo el vigente. */
    costo REAL, id_proyecto TEXT,
    anulada INTEGER DEFAULT 0, anulada_por TEXT, anulada_fecha TEXT, motivo_anulacion TEXT);

  CREATE TABLE IF NOT EXISTS salidas(
    id TEXT PRIMARY KEY, fecha TEXT, id_material TEXT, descripcion TEXT, cantidad REAL,
    unidad TEXT, id_orden TEXT, id_cliente TEXT, proyecto TEXT, registro TEXT, notas TEXT,
    tipo_salida TEXT, id_cotizacion TEXT, id_serie TEXT, id_proyecto TEXT,
    anulada INTEGER DEFAULT 0, anulada_por TEXT, anulada_fecha TEXT, motivo_anulacion TEXT);

  CREATE TABLE IF NOT EXISTS reportes(
    folio TEXT PRIMARY KEY, fecha TEXT, id_tecnico TEXT, id_cliente TEXT, direccion TEXT,
    tipo_trabajo TEXT, descripcion TEXT, estatus TEXT, url_pdf TEXT,
    link_fotos TEXT);

  CREATE TABLE IF NOT EXISTS reporte_materiales(
    id TEXT PRIMARY KEY, folio TEXT, id_material TEXT, descripcion TEXT, cantidad REAL, unidad TEXT);

  /* Órdenes de trabajo. origen = 'proyecto' | 'servicio' | 'garantia'.
     id_tecnicos guarda uno o varios USR- separados por coma. */
  CREATE TABLE IF NOT EXISTS ordenes_trabajo(
    id TEXT PRIMARY KEY, fecha TEXT, id_cliente TEXT, direccion TEXT,
    id_tecnicos TEXT, descripcion TEXT, estatus TEXT, creado_por TEXT,
    folio_reporte TEXT, fecha_fin TEXT, cliente_temporal TEXT,
    origen TEXT DEFAULT 'servicio', id_proyecto TEXT, folio_anterior TEXT);

  /* Marca de agua de folios. Garantiza que un consecutivo no se reutilice
     aunque su renglón desaparezca (anulado, borrado o migrado). */
  CREATE TABLE IF NOT EXISTS folios_maximos(concepto TEXT PRIMARY KEY, maximo INTEGER);

  /* Solicitudes de anulación: cuando un usuario de almacén (no admin) pide
     anular una orden, queda aquí como Pendiente hasta que un admin la resuelva. */
  CREATE TABLE IF NOT EXISTS solicitudes_anulacion(
    id TEXT PRIMARY KEY, tipo TEXT, id_orden TEXT, solicita TEXT, fecha TEXT,
    motivo TEXT, estatus TEXT DEFAULT 'Pendiente', resuelta_por TEXT, resuelta_fecha TEXT);

  CREATE TABLE IF NOT EXISTS movimientos_almacen(
    id TEXT PRIMARY KEY, fecha TEXT, id_os TEXT, tipo TEXT, id_material TEXT,
    descripcion TEXT, cantidad REAL, unidad TEXT, registro TEXT);

  CREATE TABLE IF NOT EXISTS historial_costos(
    id TEXT PRIMARY KEY, fecha TEXT, id_material TEXT, costo REAL, origen TEXT, usuario TEXT);

  /* ---- Cotizaciones (Fase 2) ----
     Una cotización se arma por BLOQUES con nombre, y cada bloque tiene
     partidas. Una partida es material (jalada del catálogo, con su costo)
     o servicio (mano de obra: descripción, precio y costo capturados a mano).
     El costo del servicio es lo que permite calcular utilidad NETA real. */
  CREATE TABLE IF NOT EXISTS cotizaciones(
    id TEXT PRIMARY KEY, fecha TEXT, id_cliente TEXT, cliente TEXT, ciudad TEXT,
    atencion TEXT, descripcion TEXT, titulo TEXT,
    subtotal REAL DEFAULT 0, iva REAL DEFAULT 0, total REAL DEFAULT 0,
    costo REAL DEFAULT 0, utilidad REAL DEFAULT 0, iva_pct REAL DEFAULT 16,
    notas TEXT, estatus TEXT DEFAULT 'Borrador', creado_por TEXT, fecha_alta TEXT,
    id_proyecto TEXT, ruta_archivo TEXT, fecha_generado TEXT,
    /* Snapshot de las condiciones comerciales con las que se envió esta
       cotización. Se congela al guardar: si mañana cambias las condiciones
       generales, las cotizaciones viejas siguen diciendo lo que dijeron. */
    condiciones TEXT);

  CREATE TABLE IF NOT EXISTS configuracion(clave TEXT PRIMARY KEY, valor TEXT);

  CREATE TABLE IF NOT EXISTS cotizacion_partidas(
    id TEXT PRIMARY KEY, id_cotizacion TEXT, bloque TEXT, orden INTEGER,
    tipo TEXT DEFAULT 'material', id_material TEXT, marca TEXT, modelo TEXT,
    descripcion TEXT, unidad TEXT, cantidad REAL DEFAULT 0, precio REAL DEFAULT 0,
    costo REAL DEFAULT 0, importe REAL DEFAULT 0, clave_sat TEXT);

  CREATE TABLE IF NOT EXISTS bloques(nombre TEXT PRIMARY KEY);

  /* ---- Proyectos (Fase 3) ----
     Nace solo al autorizar una cotización. Su META es la suma de las
     cotizaciones autorizadas que se le liguen (una obra puede crecer con
     ampliaciones). Contra esa meta se compara lo que realmente pasó. */
  CREATE TABLE IF NOT EXISTS proyectos(
    id TEXT PRIMARY KEY, nombre TEXT, id_cliente TEXT, cliente TEXT, direccion TEXT,
    fecha_inicio TEXT, fecha_fin TEXT, estatus TEXT DEFAULT 'Abierto',
    responsable TEXT, notas TEXT, fecha_alta TEXT, creado_por TEXT);

  /* ---- Cobranza ----
     Una cuenta por proyecto CERRADO o por servicio suelto. Los montos base se capturan
     SIN IVA; el saldo nunca se guarda, se calcula (total con IVA − pagos vigentes). */
  CREATE TABLE IF NOT EXISTS cobranza(
    id TEXT PRIMARY KEY, tipo TEXT, id_proyecto TEXT, id_cliente TEXT, cliente TEXT, concepto TEXT,
    ref TEXT, moneda TEXT DEFAULT 'MXN', monto_base REAL DEFAULT 0, iva_pct REAL DEFAULT 16,
    adicionales REAL DEFAULT 0, notas TEXT, fecha_alta TEXT, creado_por TEXT);

  /* Cuentas mensuales: OT incluidas y reportes ligados (cada reporte con su monto sin IVA). */
  CREATE TABLE IF NOT EXISTS cobranza_ot(
    id_cobranza TEXT, id_ot TEXT PRIMARY KEY, fecha_alta TEXT, registro TEXT);

  CREATE TABLE IF NOT EXISTS cobranza_reportes(
    folio TEXT PRIMARY KEY, id_cobranza TEXT, id_ot TEXT, monto REAL DEFAULT 0, fecha_alta TEXT, registro TEXT);

  /* Cuentas mensuales: OT incluidas y reportes ligados (cada reporte con su monto sin IVA). */
  CREATE TABLE IF NOT EXISTS cobranza_ot(
    id_cobranza TEXT, id_ot TEXT PRIMARY KEY, fecha_alta TEXT, registro TEXT);

  CREATE TABLE IF NOT EXISTS cobranza_reportes(
    folio TEXT PRIMARY KEY, id_cobranza TEXT, id_ot TEXT, monto REAL DEFAULT 0, fecha_alta TEXT, registro TEXT, desc_corta TEXT);

  CREATE TABLE IF NOT EXISTS cobranza_pagos(
    id TEXT PRIMARY KEY, id_cobranza TEXT, tipo TEXT, fecha TEXT, monto REAL, tc REAL DEFAULT 0,
    monto_mxn REAL, comentario TEXT, registro TEXT, fecha_alta TEXT,
    anulado INTEGER DEFAULT 0, anulado_por TEXT, anulado_fecha TEXT, motivo_anulacion TEXT);

  CREATE TABLE IF NOT EXISTS categorias(nombre TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS unidades(nombre TEXT PRIMARY KEY);

  CREATE TABLE IF NOT EXISTS sesiones(token TEXT PRIMARY KEY, id_personal TEXT, expira INTEGER);

  /* ---- Levantamientos (levantamientos-v1) ----
     Prospecto o cliente del catálogo + obra a visitar. Flujo de estatus:
     Nuevo → En levantamiento → En ingeniería → Cotizado (o Descartado).
     ruta_nas = carpeta de la obra en el NAS, relativa a "01 Orange Domotics Operaciones" (como proyectos.carpeta_nas);
     adentro vive la subcarpeta Levantamiento con planos, fotos y PDFs. Al autorizar la cotización ligada,
     el proyecto hereda esa misma carpeta. */
  CREATE TABLE IF NOT EXISTS levantamientos(
    id TEXT PRIMARY KEY, id_cliente TEXT, cliente TEXT, es_prospecto INTEGER DEFAULT 0,
    obra TEXT, direccion TEXT, ciudad TEXT, contacto TEXT, telefono TEXT, correo TEXT,
    estatus TEXT DEFAULT 'Nuevo', creado_por TEXT, asignado_a TEXT,
    fecha_visita TEXT, hora_visita TEXT, notas TEXT, requerimientos TEXT,
    ruta_nas TEXT, carpeta_cliente TEXT, cotizacion_id TEXT, id_proyecto TEXT,
    fecha_alta TEXT, actualizado TEXT);

  /* Bitácora del levantamiento: notas de campo y cambios (estatus, responsable, archivos). Solo se agrega. */
  CREATE TABLE IF NOT EXISTS levantamiento_bitacora(
    id INTEGER PRIMARY KEY AUTOINCREMENT, id_levantamiento TEXT, fecha TEXT, id_personal TEXT, tipo TEXT, texto TEXT);

  /* Sembrado en plano (levantamientos-sembrado-v1): equipos y trazos dibujados sobre un PDF de la subcarpeta Levantamiento.
     Una fila por levantamiento + nombre del PDF. datos = JSON con coordenadas normalizadas (0 a 1) por página.
     version sube en cada guardado (para no pisar lo que otro guardó); equipos/trazos son el conteo para la ficha. */
  CREATE TABLE IF NOT EXISTS levantamiento_sembrados(
    id INTEGER PRIMARY KEY AUTOINCREMENT, id_levantamiento TEXT NOT NULL, archivo TEXT NOT NULL, datos TEXT,
    version INTEGER DEFAULT 0, equipos INTEGER DEFAULT 0, trazos INTEGER DEFAULT 0,
    creado TEXT, actualizado TEXT, actualizado_por TEXT);

  /* ---- Planos del proyecto (proyectos-planos-v1) ----
     Un renglón por PDF subido: área (PLANTA BAJA, AZOTEA…), revisión por área, estatus Vigente / Obsoleto, archivo
     original en el área local 'planos' (nunca se reescribe) y estado de la copia a "06 PLANOS" del NAS.
     Las anotaciones de recorrido (pines con fotos, marcas) y el sembrado de equipos van en proyecto_plano_capas
     (una capa editable por plano/revisión, JSON con coordenadas 0 a 1, versión, fecha y usuario). */
  CREATE TABLE IF NOT EXISTS proyecto_planos(
    id INTEGER PRIMARY KEY AUTOINCREMENT, id_proyecto TEXT NOT NULL, area TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
    estatus TEXT NOT NULL DEFAULT 'Vigente', archivo TEXT NOT NULL, nombre_original TEXT, tamano INTEGER DEFAULT 0, sha1 TEXT,
    notas TEXT, fecha TEXT, subido_por TEXT, estatus_fecha TEXT, estatus_por TEXT,
    nas_estado TEXT DEFAULT 'pendiente', nas_nombre TEXT, nas_error TEXT, nas_fecha TEXT);
  CREATE TABLE IF NOT EXISTS proyecto_plano_capas(
    id INTEGER PRIMARY KEY AUTOINCREMENT, id_plano INTEGER NOT NULL, datos TEXT, version INTEGER DEFAULT 0,
    pines INTEGER DEFAULT 0, marcas INTEGER DEFAULT 0, equipos INTEGER DEFAULT 0, trazos INTEGER DEFAULT 0,
    creado TEXT, actualizado TEXT, actualizado_por TEXT);
  CREATE TABLE IF NOT EXISTS proyecto_plano_fotos(
    id INTEGER PRIMARY KEY AUTOINCREMENT, id_plano INTEGER NOT NULL, archivo TEXT NOT NULL, tamano INTEGER DEFAULT 0,
    fecha TEXT, subido_por TEXT, nas_estado TEXT DEFAULT 'pendiente', nas_error TEXT);

  `);
}

/* ==================================================================
 * MIGRACIÓN — para bases que ya existen y vienen de una versión previa.
 * Todo aquí es idempotente: correrlo mil veces da el mismo resultado.
 * ================================================================== */
const COLUMNAS_ESPERADAS = {
  /* proyecto-excluir-tablero-v1: 1 = proyecto histórico/heredado, fuera de KPIs, gráficas y conteos del Tablero */
  proyectos:  [['excluir_tablero', 'INTEGER DEFAULT 0']],
  personal:   [['permisos', 'TEXT']],
  cobranza:   [['periodo', 'TEXT']],
  cobranza_reportes: [['desc_corta', 'TEXT']],
  cobranza:   [['periodo', 'TEXT']],
  materiales: [['tipo_almacen', 'TEXT'], ['id_cliente', 'TEXT'], ['id_ubicacion', 'TEXT'],
               ['precio_venta', 'REAL'], ['costo', 'REAL'], ['clave_sat', 'TEXT'],
               ['requiere_serie', 'TEXT'], ['tipo_default', 'TEXT'], ['margen_pct', 'REAL'], ['es_servicio', 'INTEGER DEFAULT 0'],
               ['proveedor', 'TEXT']],   /* importar-catalogo-v1: proveedor de la lista de precios importada */
  entradas:   [['tipo_entrada', 'TEXT'], ['id_cotizacion', 'TEXT'], ['estado_reserva', 'TEXT'],
               ['costo', 'REAL'], ['id_proyecto', 'TEXT'],
               ['anulada', 'INTEGER DEFAULT 0'], ['anulada_por', 'TEXT'], ['anulada_fecha', 'TEXT'], ['motivo_anulacion', 'TEXT']],
  salidas:    [['tipo_salida', 'TEXT'], ['id_cotizacion', 'TEXT'], ['id_serie', 'TEXT'],
               ['id_proyecto', 'TEXT'],
               ['anulada', 'INTEGER DEFAULT 0'], ['anulada_por', 'TEXT'], ['anulada_fecha', 'TEXT'], ['motivo_anulacion', 'TEXT']],
  /* hora_inicio / hora_fin van como 'HH:MM'. Las horas trabajadas NO se
     guardan: se calculan al leer. Si alguien corrige una hora, el total no
     puede quedar contradiciendo a sus propias horas.
     id_proyecto liga el trabajo ejecutado con el proyecto, igual que ya lo
     hacen entradas y salidas. Sin esto, un proyecto sabe qué material se le
     compró pero no qué trabajo se le hizo. */
  reportes:   [['link_fotos', 'TEXT'], ['hora_inicio', 'TEXT'], ['hora_fin', 'TEXT'],
               ['id_proyecto', 'TEXT'], ['fecha_instalacion', 'TEXT']],
  /* adicional: de la cantidad reportada, cuánta iba MÁS ALLÁ de lo cotizado.
     Esta sí se guarda, al revés que las horas: depende de cuánto quedaba
     pendiente en el momento de capturar, y ese momento no se puede
     reconstruir después sin adivinar el orden de los reportes. */
  reporte_materiales: [['adicional', 'REAL']],
  ordenes_trabajo: [['origen', "TEXT DEFAULT 'servicio'"], ['id_proyecto', 'TEXT'], ['folio_anterior', 'TEXT']],
  cotizaciones: [['condiciones', 'TEXT']],
  /* levantamientos-v1: la tabla nace completa en init(); la lista sirve para las columnas que se agreguen después */
  levantamientos: [['ciudad', 'TEXT'], ['hora_visita', 'TEXT'], ['carpeta_cliente', 'TEXT'], ['id_proyecto', 'TEXT'], ['actualizado', 'TEXT']],
};

/* Lee los id_orden de un CSV de anulados para recuperar folios que ya no
 * están en la base. Si el archivo no existe, no pasa nada. */
function foliosDeCSV(archivo, prefijo) {
  const ruta = path.join(__dirname, archivo);
  if (!fs.existsSync(ruta)) return 0;
  let max = 0;
  for (const linea of fs.readFileSync(ruta, 'utf8').split('\n')) {
    for (const m of linea.matchAll(new RegExp(prefijo + '(\\d+)', 'g'))) {
      const n = parseInt(m[1], 10);
      if (!isNaN(n) && n > max) max = n;
    }
  }
  return max;
}

function migrar() {
  const hechos = [];

  // 1) 'servicios' se llama ahora 'ordenes_trabajo'
  if (existeTabla('servicios') && !existeTabla('ordenes_trabajo')) {
    db.exec('ALTER TABLE servicios RENAME TO ordenes_trabajo');
    hechos.push('tabla servicios → ordenes_trabajo');
  }

  // 2) init() crea lo que falte (incluida ordenes_trabajo si no existía)
  init();

  // 3) columnas faltantes en tablas que ya existían
  for (const [tabla, cols] of Object.entries(COLUMNAS_ESPERADAS)) {
    if (!existeTabla(tabla)) continue;
    const ya = columnas(tabla);
    for (const [nombre, tipo] of cols) {
      if (!ya.includes(nombre)) {
        db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${nombre} ${tipo}`);
        hechos.push(`${tabla}.${nombre}`);
      }
    }
  }

  // 3b) historial_costos venía de la hoja con ids de sello de tiempo
  //     (HC-20260805183708): prefijo correcto, numeración que no es un
  //     consecutivo. Se renumeran a HC-#### como todo lo demás. Nada en el
  //     sistema apunta a esos ids, así que renumerar no rompe ninguna liga.
  if (existeTabla('historial_costos')) {
    const raros = db.prepare('SELECT COUNT(*) c FROM historial_costos WHERE length(id) > 12').get().c;
    if (raros) {
      const filas = db.prepare('SELECT rowid, id FROM historial_costos ORDER BY fecha, rowid').all();
      const renumerar = db.transaction(() => {
        for (const f of filas) db.prepare('UPDATE historial_costos SET id=? WHERE rowid=?').run('@' + f.rowid, f.rowid);
        filas.forEach((f, i) => db.prepare('UPDATE historial_costos SET id=? WHERE rowid=?')
          .run('HC-' + String(i + 1).padStart(CONVENCIONES.costo.ancho, '0'), f.rowid));
        db.prepare(`INSERT INTO folios_maximos(concepto,maximo) VALUES('costo',?)
                    ON CONFLICT(concepto) DO UPDATE SET maximo=excluded.maximo`).run(filas.length);
      });
      renumerar();
      hechos.push(`${filas.length} registros de historial_costos renumerados a HC-####`);
    }
  }

  // 3c) Margen inicial (Fase 1): los materiales que ya traen costo Y precio de
  //     la hoja pueden deducir con qué margen se estaban vendiendo. Se siembra
  //     una sola vez y solo donde está vacío; capturar 443 a mano no tiene caso.
  if (existeTabla('materiales') && columnas('materiales').includes('margen_pct')) {
    const r = db.prepare(`UPDATE materiales
        SET margen_pct = ROUND((precio_venta - costo) * 100.0 / costo, 1)
        WHERE margen_pct IS NULL AND costo > 0 AND precio_venta > 0`).run();
    if (r.changes) hechos.push(`margen inicial deducido en ${r.changes} materiales`);
  }

  // 4) Marcas de folio: rescatar el consecutivo más alto que ALGUNA VEZ se
  //    emitió, antes de que la renumeración del paso 5 borre las pistas.
  //    Los OS- que quedaron capturados por error en la agenda son la huella
  //    de salidas de almacén que se anularon; los CSV de anulados también.
  if (existeTabla('ordenes_trabajo')) {
    let maxOS = 0;
    for (const r of db.prepare("SELECT id FROM ordenes_trabajo WHERE id LIKE 'OS-%'").all()) {
      const n = parseInt(String(r.id).replace('OS-', ''), 10);
      if (!isNaN(n) && n > maxOS) maxOS = n;
    }
    marcarFolio('ordenSalida', maxOS);
  }
  marcarFolio('ordenSalida', foliosDeCSV('anuladas-salidas.csv', 'OS-'));
  marcarFolio('ordenEntrada', foliosDeCSV('anuladas-entradas.csv', 'OE-'));
  for (const k of Object.keys(CONVENCIONES)) marcarFolio(k, maxVivo(k));

  //    Corrección de marcas contaminadas por ids en otro formato (sellos de
  //    tiempo, folios externos). En este sistema ninguna secuencia legítima
  //    llega a 100 000, así que una marca por arriba de eso es basura.
  for (const r of db.prepare('SELECT concepto,maximo FROM folios_maximos').all()) {
    if (!CONVENCIONES[r.concepto]) continue;
    const real = maxVivo(r.concepto);
    if (r.maximo > 100000 && r.maximo > real) {
      db.prepare('UPDATE folios_maximos SET maximo=? WHERE concepto=?').run(real, r.concepto);
      hechos.push(`marca de ${r.concepto} corregida (${r.maximo} → ${real})`);
    }
  }

  // 5) Un solo prefijo para las órdenes de trabajo.
  //    Convivían SRV- (viejo), OS- (capturado por error) y PEN- (pendientes
  //    de antes del flujo de OT). Se renumeran todas a OT- por fecha y se
  //    conserva el folio viejo en folio_anterior para poder rastrearlas.
  if (existeTabla('ordenes_trabajo')) {
    const mezclados = db.prepare(
      "SELECT COUNT(*) c FROM ordenes_trabajo WHERE id NOT LIKE 'OT-%'").get().c;
    if (mezclados) {
      const filas = db.prepare(
        'SELECT rowid, id, fecha FROM ordenes_trabajo ORDER BY fecha, id').all();
      const mapa = new Map();
      filas.forEach((f, i) => mapa.set(f.id, 'OT-' + String(i + 1).padStart(CONVENCIONES.ot.ancho, '0')));

      const renumerar = db.transaction(() => {
        // dos pasos, para no chocar con folios que aún no se liberan
        db.exec("UPDATE ordenes_trabajo SET folio_anterior = COALESCE(NULLIF(folio_anterior,''), id)");
        for (const f of filas) {
          db.prepare('UPDATE ordenes_trabajo SET id=? WHERE rowid=?').run('@' + f.rowid, f.rowid);
        }
        for (const f of filas) {
          db.prepare('UPDATE ordenes_trabajo SET id=? WHERE rowid=?').run(mapa.get(f.id), f.rowid);
        }
        if (existeTabla('movimientos_almacen')) {
          for (const [viejo, nuevo] of mapa) {
            db.prepare('UPDATE movimientos_almacen SET id_os=? WHERE id_os=?').run(nuevo, viejo);
          }
        }
      });
      renumerar();
      marcarFolio('ot', filas.length);
      hechos.push(`${filas.length} órdenes de trabajo renumeradas a OT- (${mezclados} traían otro prefijo)`);
    }
    db.exec("UPDATE ordenes_trabajo SET origen='servicio' WHERE origen IS NULL OR origen=''");
  }

  crearIndices();   // hasta aquí, cuando todas las columnas ya existen

  if (hechos.length) console.log('Migración aplicada: ' + hechos.join(', '));
  return hechos;
}

/* ==================================================================
 * DATOS INICIALES
 * ================================================================== */
function seed() {
  migrar();
  const hoy = new Date().toISOString().slice(0, 10);
  const existe = db.prepare('SELECT COUNT(*) c FROM personal').get().c;
  if (!existe) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare(`INSERT INTO personal(id,nombre,rol,nivel,usuario,telefono,acceso_almacen,estatus,fecha_alta,contrasena)
      VALUES(?,?,?,?,?,?,?,?,?,?)`)
      .run('USR-001', 'Rodolfo (Dirección)', 'Administrativo', 'Administrador total', 'rodolfo', '', 'Sí', 'Activo', hoy, hash);
    console.log('Usuario inicial: rodolfo / admin123  (cámbialo pronto)');
  }
  /* Condiciones comerciales por omisión, tomadas de la plantilla real.
     Se editan desde el sistema y cada cotización congela las suyas al guardar. */
  const insCfg = db.prepare('INSERT OR IGNORE INTO configuracion(clave,valor) VALUES(?,?)');
  ([
    ['moneda', "MONEDA NACIONAL"],
    ['codigoMoneda', "MXN"],
    ['condComerciales', "SE REQUIERE ORDEN DE COMPRA Y APROBACIÓN DE LA PROPUESTA POR PARTE DEL CLIENTE PARA INICIO DE LOS TRABAJOS. EL PAGO SE HARÁ EN LA MONEDA COTIZADA, EN CASO DE PAGO EN PESOS DE PRESUPUESTOS EN DÓLARES SE DEBE TOMAR EL TIPO DE CAMBIO DE VENTA DE BANCOMER."],
    ['vigencia', "15 DÍAS NATURALES"],
    ['tiempoEntrega', "5 A 7 DÍAS HÁBILES"],
    ['instalacion', "INCLUIDA"],
    ['jornada', "HORARIOS HABILES"],
    ['garantia', "1 AÑO"],
    ['entrega', "EN SITIO"],
    ['elaboro', ""],
    ['reviso', ""],
    ['correo', ""],
    ['puesto', ""],
    ['notasProyecto', "EL ALCANCE DE ESTA COTIZACIÓN SOLO ABARCA LO DESCRITO EN LA MISMA, EN CASO DE SOLICITAR ALGUN OTRO REQUERIMIENTO SE COTIZARÁ POR SEPARADO."],
  ]).forEach(([k, v]) => insCfg.run(k, v));

  const bloq = ['CCTV', 'Control de acceso', 'Redes', 'Domótica', 'Audio y video',
                'Cableado estructurado', 'Energía y respaldo', 'Mano de obra', 'Materiales varios'];
  const insB = db.prepare('INSERT OR IGNORE INTO bloques(nombre) VALUES(?)');
  bloq.forEach(b => insB.run(b));
  const cats = ['Cámaras', 'Fuentes de poder', 'Cable', 'NVR/DVR', 'Control de acceso', 'Accesorios'];
  const unis = ['Pieza', 'Metro lineal', 'Caja', 'Rollo', 'Juego'];
  const insC = db.prepare('INSERT OR IGNORE INTO categorias(nombre) VALUES(?)');
  const insU = db.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)');
  cats.forEach(c => insC.run(c));
  unis.forEach(u => insU.run(u));
  console.log('Base de datos lista: ' + path.join(__dirname, 'datos.db'));
}

/* Stock = entradas - salidas. NUNCA sale del alta del producto.
 *
 * Lo que el técnico reporta NO se resta aquí, y eso fue una decisión, no un
 * olvido. El material que instala salió antes del almacén con su salida
 * registrada: si además restáramos el reporte, la misma pieza se descontaría
 * dos veces. Eso era exactamente lo que tenía cuatro materiales en negativo
 * con entradas = salidas = reportado.
 *
 * El reporte sigue sirviendo, pero como cruce y no como movimiento: cuando un
 * técnico reporta MÁS de lo que salió, ese sobrante significa que falta
 * capturar la salida. Un aviso que alguien puede corregir vale más que una
 * existencia imposible. */
function stockDe(idMaterial) {
  const e = db.prepare("SELECT COALESCE(SUM(cantidad),0) s FROM entradas WHERE id_material=? AND COALESCE(anulada,0)=0").get(idMaterial).s;
  const s = db.prepare("SELECT COALESCE(SUM(cantidad),0) s FROM salidas  WHERE id_material=? AND COALESCE(anulada,0)=0").get(idMaterial).s;
  return (e - s);
}

/* Los tres totales de un jalón, para las pantallas que los piden de los 444
 * materiales a la vez. stockDe() hace 2 consultas por material; a 444 eso son
 * 888 viajes a la base cada vez que alguien abre Inventario. */
function totalesDeMovimientos() {
  const mapa = new Map();
  const acumula = (sql, campo) => {
    let filas;
    try { filas = db.prepare(sql).all(); }
    catch (e) { return; }   /* base vieja sin la tabla: el cruce no se ofrece */
    filas.forEach(r => {
      const t = mapa.get(r.id_material) || { entradas: 0, salidas: 0, reportado: 0 };
      t[campo] = r.total || 0;
      mapa.set(r.id_material, t);
    });
  };
  acumula("SELECT id_material, SUM(cantidad) total FROM entradas WHERE COALESCE(anulada,0)=0 GROUP BY id_material", 'entradas');
  acumula("SELECT id_material, SUM(cantidad) total FROM salidas  WHERE COALESCE(anulada,0)=0 GROUP BY id_material", 'salidas');
  acumula('SELECT rm.id_material id_material, SUM(rm.cantidad) total FROM reporte_materiales rm LEFT JOIN reportes r ON r.folio = rm.folio WHERE COALESCE(r.eliminado,0)=0 GROUP BY rm.id_material', 'reportado');   /* reportes-eliminar-v1 */
  return mapa;
}

if (require.main === module) {
  if (process.argv.includes('--seed')) seed();
  if (process.argv.includes('--migrar')) { migrar(); console.log('Migración terminada.'); }
}

module.exports = { db, init, migrar, seed, nextId, siguienteId, stockDe, totalesDeMovimientos, CONVENCIONES };
/* aplicar-inventario-servicio */
