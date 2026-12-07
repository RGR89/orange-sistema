#!/usr/bin/env node
/**********************************************************************
 * ORANGE DOMOTICS — Importador de Google Sheets → SQLite
 * ---------------------------------------------------------------
 * Lee las pestañas de la hoja "Orange_Domotics_BaseDeDatos" y las
 * carga en datos.db.
 *
 * USO:
 *   node importar-sheets.js              → SIMULACIÓN (no toca la BD)
 *   node importar-sheets.js --aplicar    → importa de verdad
 *   node importar-sheets.js --aplicar --forzar
 *                                        → importa aunque los encabezados
 *                                          de la hoja hayan cambiado
 *
 * REGLAS DE NEGOCIO:
 *  - Los renglones marcados ANULADA (Tipo_Entrada / Tipo_Salida) NO se
 *    importan: la fórmula de Sheets tampoco los contaba para el stock.
 *    Se guardan en anuladas-entradas.csv y anuladas-salidas.csv.
 *  - Si un movimiento apunta a un material que ya no está en el catálogo,
 *    el material se da de alta con la descripción del propio movimiento.
 *
 * Si el servidor no puede salir a internet, descarga cada pestaña como
 * CSV y déjalas en una carpeta ./csv con el nombre de la pestaña
 * (csv/Clientes.csv, csv/Materiales.csv, ...). El script las usará
 * en lugar de bajarlas.
 *
 * Colocar en /root/orange-local/ junto a db.js
 **********************************************************************/

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');

// ─────────────────────────────────────────────────────────────────────
// CONFIGURACIÓN
// ─────────────────────────────────────────────────────────────────────
const HOJA_ID = '18pxqmh4yzvcsZI2Q5P-zgofwPAEAIw7LueFCTh3mJjw';

// Contraseña temporal que se asigna a TODO el personal importado.
// Los hashes SHA-256 de la hoja no son convertibles a bcrypt.
// CÁMBIALA aquí antes de correr con --aplicar.
const PASS_TEMPORAL = 'Orange2026';

const APLICAR = process.argv.includes('--aplicar');
const FORZAR = process.argv.includes('--forzar');
const DIR = __dirname;
const DB_PATH = path.join(DIR, 'datos.db');
const DIR_CSV = path.join(DIR, 'csv');

// ─────────────────────────────────────────────────────────────────────
// UTILIDADES
// ─────────────────────────────────────────────────────────────────────
const avisos = [];
function aviso(t) { avisos.push(t); }

function parseCSV(texto) {
  const filas = [];
  let fila = [], campo = '', enComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (enComillas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i++; }
        else enComillas = false;
      } else campo += c;
    } else {
      if (c === '"') enComillas = true;
      else if (c === ',') { fila.push(campo); campo = ''; }
      else if (c === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = ''; }
      else if (c === '\r') { /* ignorar */ }
      else campo += c;
    }
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return filas;
}

function txt(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

// "$2,307.38" → 2307.38 ; "" → null
function num(v, porDefecto = null) {
  const s = txt(v).replace(/[^0-9.\-]/g, '');
  if (s === '' || s === '-' || s === '.') return porDefecto;
  const n = parseFloat(s);
  return isNaN(n) ? porDefecto : n;
}

// gviz a veces devuelve fechas como Date(2026,6,3)
function fecha(v) {
  const s = txt(v);
  const m = s.match(/^Date\((\d+),(\d+),(\d+)/);
  if (m) {
    const a = m[1], me = String(+m[2] + 1).padStart(2, '0'), d = String(+m[3]).padStart(2, '0');
    return `${a}-${me}-${d}`;
  }
  return s;
}

async function bajarHoja(nombre) {
  const local = path.join(DIR_CSV, nombre + '.csv');
  if (fs.existsSync(local)) {
    console.log(`  · ${nombre}: leyendo archivo local csv/${nombre}.csv`);
    return parseCSV(fs.readFileSync(local, 'utf8'));
  }
  if (typeof fetch !== 'function') {
    throw new Error('Este Node no tiene fetch (se necesita Node 18+). ' +
      'Alternativa: descarga las pestañas como CSV y déjalas en ./csv/');
  }
  const url = `https://docs.google.com/spreadsheets/d/${HOJA_ID}/gviz/tq` +
    `?tqx=out:csv&headers=1&sheet=${encodeURIComponent(nombre)}`;
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`No se pudo bajar la pestaña "${nombre}" (HTTP ${r.status}). ` +
    `Revisa que la hoja siga compartida como "cualquiera con el enlace".`);
  const t = await r.text();
  if (/<html/i.test(t.slice(0, 300))) {
    throw new Error(`Google devolvió HTML en vez de CSV para "${nombre}". ` +
      `Casi siempre significa que la hoja dejó de ser pública.`);
  }
  console.log(`  · ${nombre}: descargada`);
  return parseCSV(t);
}

// Igual que bajarHoja pero no truena si la pestaña no existe.
async function bajarHojaOpcional(nombre) {
  try { return await bajarHoja(nombre); }
  catch (e) { aviso(`Pestaña "${nombre}" no disponible: ${e.message}`); return null; }
}

// Localiza columnas por NOMBRE de encabezado (acepta variantes).
// Se usa en las hojas cuyo encabezado exacto no está confirmado.
function porNombre(nombreHoja, tabla, alias) {
  const enc = (tabla[0] || []).map(c => txt(c).toLowerCase());
  const idx = {};
  const faltan = [];
  for (const [campo, variantes] of Object.entries(alias)) {
    idx[campo] = -1;
    for (const v of variantes) {
      const i = enc.indexOf(v.toLowerCase());
      if (i >= 0) { idx[campo] = i; break; }
    }
    if (idx[campo] < 0) faltan.push(campo);
  }
  if (faltan.length) {
    aviso(`En "${nombreHoja}" no encontré columna para: ${faltan.join(', ')}. ` +
      `Encabezados reales: ${(tabla[0] || []).join(' | ')}`);
  }
  return idx;
}

// Compara encabezados reales contra los esperados
function verificarEncabezados(nombre, reales, esperados) {
  const norm = a => a.map(x => txt(x).toLowerCase());
  const r = norm(reales), e = norm(esperados);
  const iguales = e.every((col, i) => r[i] === col);
  if (!iguales) {
    const msg = `Encabezados distintos en "${nombre}".\n` +
      `    esperado: ${esperados.join(' | ')}\n` +
      `    real:     ${reales.join(' | ')}`;
    if (FORZAR) { aviso('⚠ ' + msg); }
    else {
      console.error('\n✖ ' + msg);
      console.error('\n  La hoja cambió desde que se armó este script. Revisa el mapeo,');
      console.error('  o corre con --forzar si sabes que las primeras columnas siguen igual.\n');
      process.exit(1);
    }
  }
}

function filasDatos(tabla) {
  // quita encabezado y filas totalmente vacías
  return tabla.slice(1).filter(f => f.some(c => txt(c) !== ''));
}

// ─────────────────────────────────────────────────────────────────────
// ESQUEMA: columnas nuevas que hay que agregar
// ─────────────────────────────────────────────────────────────────────
const COLUMNAS_NUEVAS = {
  personal: [['permisos', 'TEXT']],
  materiales: [
    ['tipo_almacen', 'TEXT'], ['id_cliente', 'TEXT'], ['id_ubicacion', 'TEXT'],
    ['precio_venta', 'REAL'], ['costo', 'REAL'], ['clave_sat', 'TEXT'],
    ['requiere_serie', 'TEXT'], ['tipo_default', 'TEXT'],
  ],
  entradas: [['tipo_entrada', 'TEXT'], ['id_cotizacion', 'TEXT'], ['estado_reserva', 'TEXT']],
  salidas: [['tipo_salida', 'TEXT'], ['id_cotizacion', 'TEXT'], ['id_serie', 'TEXT']],
  reportes: [['link_fotos', 'TEXT']],
};

// Tablas que no existen en db.js todavía (módulo de calendario)
function crearTablasNuevas(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS servicios(
    id TEXT PRIMARY KEY, fecha TEXT, id_cliente TEXT, direccion TEXT,
    id_tecnicos TEXT, descripcion TEXT, estatus TEXT, creado_por TEXT,
    folio_reporte TEXT, fecha_fin TEXT, cliente_temporal TEXT);
  CREATE TABLE IF NOT EXISTS movimientos_almacen(
    id TEXT PRIMARY KEY, fecha TEXT, id_os TEXT, tipo TEXT, id_material TEXT,
    descripcion TEXT, cantidad REAL, unidad TEXT, registro TEXT);
  CREATE TABLE IF NOT EXISTS historial_costos(
    id TEXT PRIMARY KEY, fecha TEXT, id_material TEXT, costo REAL, origen TEXT, usuario TEXT);
  `);
}

function agregarColumnas(db) {
  const agregadas = [];
  for (const [tabla, cols] of Object.entries(COLUMNAS_NUEVAS)) {
    const existentes = db.prepare(`PRAGMA table_info(${tabla})`).all().map(c => c.name);
    for (const [nombre, tipo] of cols) {
      if (!existentes.includes(nombre)) {
        db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${nombre} ${tipo}`);
        agregadas.push(`${tabla}.${nombre}`);
      }
    }
  }
  return agregadas;
}

// ─────────────────────────────────────────────────────────────────────
// PRINCIPAL
// ─────────────────────────────────────────────────────────────────────
(async () => {
  console.log('\n═══ IMPORTACIÓN GOOGLE SHEETS → SQLITE ═══');
  console.log(APLICAR ? '  MODO: APLICAR (se escribirá en datos.db)\n'
    : '  MODO: SIMULACIÓN (no se toca datos.db)\n');

  // ── 1. Descargar todas las pestañas ────────────────────────────────
  console.log('1) Leyendo la hoja de cálculo…');
  const H = {};
  for (const n of ['Clientes', 'Proveedores', 'Personal', 'Materiales',
    'Entradas', 'Salidas', 'Reportes', 'Reporte_Materiales', 'Listas']) {
    H[n] = await bajarHoja(n);
  }
  // Hojas del módulo de calendario y auxiliares (si alguna no existe, se omite)
  for (const n of ['Direcciones', 'Servicios', 'Movimientos_Almacen', 'Historial_Costos']) {
    H[n] = await bajarHojaOpcional(n);
  }

  verificarEncabezados('Clientes', H.Clientes[0],
    ['ID_Cliente', 'Nombre', 'Tipo', 'Contacto', 'Teléfono', 'Correo', 'Dirección', 'Fecha_Alta', 'Notas']);
  verificarEncabezados('Proveedores', H.Proveedores[0],
    ['ID_Proveedor', 'Nombre', 'Tipo', 'Contacto', 'Teléfono', 'Correo', 'Dirección', 'Fecha_Alta', 'Notas']);
  verificarEncabezados('Personal', H.Personal[0],
    ['ID_Personal', 'Nombre', 'Rol', 'Nivel_Acceso', 'Usuario', 'Teléfono', 'Acceso_Almacén', 'Estatus', 'Fecha_Alta', 'Contraseña']);
  verificarEncabezados('Materiales', H.Materiales[0],
    ['ID_Material', 'Código_QR_Barras', 'Descripción', 'Categoría', 'Unidad', 'Tipo_Almacén',
      'ID_Cliente', 'ID_Ubicación', 'Stock_Mínimo', 'Stock_Actual', 'Notas', 'Precio_Venta',
      'Costo', 'Clave_SAT', 'Requiere_Serie', 'Tipo_Default']);
  verificarEncabezados('Entradas', H.Entradas[0],
    ['ID_Renglón', 'Fecha', 'ID_Material', 'Descripción', 'Cantidad', 'Unidad', 'ID_Orden',
      'ID_Cliente', 'ID_Proveedor', 'Registró', 'Notas', 'Tipo_Entrada', 'idCotizacion', 'Estado_Reserva']);
  verificarEncabezados('Salidas', H.Salidas[0],
    ['ID_Renglón', 'Fecha', 'ID_Material', 'Descripción', 'Cantidad', 'Unidad', 'ID_Orden',
      'ID_Cliente', 'Proyecto/Reporte', 'Registró', 'Notas', 'Tipo_Salida', 'idCotizacion', 'idSerie']);
  verificarEncabezados('Reportes', H.Reportes[0],
    ['ID_Reporte', 'Fecha', 'ID_Técnico', 'ID_Cliente', 'Dirección', 'Tipo_Trabajo',
      'Descripción_Trabajo', 'Estatus', 'Link_PDF', 'Link_Fotos']);
  verificarEncabezados('Reporte_Materiales', H.Reporte_Materiales[0],
    ['ID_Detalle', 'ID_Reporte', 'ID_Material', 'Descripción', 'Cantidad', 'Unidad']);

  // ── 2. Transformar a registros ─────────────────────────────────────
  console.log('\n2) Preparando registros…');

  const clientes = filasDatos(H.Clientes).map(f => ({
    id: txt(f[0]), nombre: txt(f[1]), tipo: txt(f[2]), contacto: txt(f[3]),
    telefono: txt(f[4]), correo: txt(f[5]), direccion: txt(f[6]),
    fecha_alta: fecha(f[7]), notas: txt(f[8]),
  })).filter(r => r.id);

  const proveedores = filasDatos(H.Proveedores).map(f => ({
    id: txt(f[0]), nombre: txt(f[1]), tipo: txt(f[2]), contacto: txt(f[3]),
    telefono: txt(f[4]), correo: txt(f[5]), direccion: txt(f[6]),
    fecha_alta: fecha(f[7]), notas: txt(f[8]),
  })).filter(r => r.id);

  const hashTemporal = bcrypt.hashSync(PASS_TEMPORAL, 10);
  const personal = filasDatos(H.Personal).map(f => ({
    id: txt(f[0]), nombre: txt(f[1]), rol: txt(f[2]), nivel: txt(f[3]),
    usuario: txt(f[4]), telefono: txt(f[5]), acceso_almacen: txt(f[6]),
    estatus: txt(f[7]), fecha_alta: fecha(f[8]),
    contrasena: hashTemporal,           // los SHA-256 de la hoja no sirven en bcrypt
    permisos: txt(f[10]),               // columna sin encabezado en la hoja
  })).filter(r => r.id);

  const materiales = filasDatos(H.Materiales).map(f => ({
    id: txt(f[0]), codigo: txt(f[1]), nombre: txt(f[2]), categoria: txt(f[3]),
    unidad: txt(f[4]), tipo_almacen: txt(f[5]), id_cliente: txt(f[6]),
    id_ubicacion: txt(f[7]), stock_min: num(f[8], 0), notas: txt(f[10]),
    precio_venta: num(f[11]), costo: num(f[12]), clave_sat: txt(f[13]),
    requiere_serie: txt(f[14]), tipo_default: txt(f[15]),
    _stock_hoja: num(f[9]),             // solo para verificar, NO se importa
  })).filter(r => r.id);

  let entradas = filasDatos(H.Entradas).map(f => ({
    id: txt(f[0]), fecha: fecha(f[1]), id_material: txt(f[2]), descripcion: txt(f[3]),
    cantidad: num(f[4], 0), unidad: txt(f[5]), id_orden: txt(f[6]), id_cliente: txt(f[7]),
    id_proveedor: txt(f[8]), registro: txt(f[9]), notas: txt(f[10]),
    tipo_entrada: txt(f[11]), id_cotizacion: txt(f[12]), estado_reserva: txt(f[13]),
  })).filter(r => r.id);

  let salidas = filasDatos(H.Salidas).map(f => ({
    id: txt(f[0]), fecha: fecha(f[1]), id_material: txt(f[2]), descripcion: txt(f[3]),
    cantidad: num(f[4], 0), unidad: txt(f[5]), id_orden: txt(f[6]), id_cliente: txt(f[7]),
    proyecto: txt(f[8]), registro: txt(f[9]), notas: txt(f[10]),
    tipo_salida: txt(f[11]), id_cotizacion: txt(f[12]), id_serie: txt(f[13]),
  })).filter(r => r.id);

  const reportes = filasDatos(H.Reportes).map(f => ({
    folio: txt(f[0]), fecha: fecha(f[1]), id_tecnico: txt(f[2]), id_cliente: txt(f[3]),
    direccion: txt(f[4]), tipo_trabajo: txt(f[5]), descripcion: txt(f[6]),
    estatus: txt(f[7]), url_pdf: txt(f[8]), link_fotos: txt(f[9]),
  })).filter(r => r.folio);

  const repMat = filasDatos(H.Reporte_Materiales).map(f => ({
    id: txt(f[0]), folio: txt(f[1]), id_material: txt(f[2]),
    descripcion: txt(f[3]), cantidad: num(f[4], 0), unidad: txt(f[5]),
  })).filter(r => r.id);

  // ── Renglones ANULADA: no se importan ──────────────────────────────
  // La fórmula de Sheets tampoco los contaba para el stock.
  const esAnulada = v => txt(v).toUpperCase() === 'ANULADA';
  const entradasAnuladas = entradas.filter(e => esAnulada(e.tipo_entrada));
  const salidasAnuladas = salidas.filter(s => esAnulada(s.tipo_salida));
  entradas = entradas.filter(e => !esAnulada(e.tipo_entrada));
  salidas = salidas.filter(s => !esAnulada(s.tipo_salida));

  function guardarCSV(archivo, encabezados, filas) {
    if (!filas.length) return;
    const esc = v => `"${String(v === null || v === undefined ? '' : v).replace(/"/g, '""')}"`;
    const cuerpo = [encabezados.map(esc).join(',')]
      .concat(filas.map(f => encabezados.map(h => esc(f[h])).join(',')))
      .join('\n');
    fs.writeFileSync(path.join(DIR, archivo), '﻿' + cuerpo, 'utf8');
    console.log(`   · ${filas.length} renglones guardados en ${archivo}`);
  }
  if (entradasAnuladas.length || salidasAnuladas.length) {
    console.log(`   Renglones ANULADA (no se importan):`);
    guardarCSV('anuladas-entradas.csv',
      ['id', 'fecha', 'id_material', 'descripcion', 'cantidad', 'unidad', 'id_orden',
        'id_cliente', 'id_proveedor', 'registro', 'notas'], entradasAnuladas);
    guardarCSV('anuladas-salidas.csv',
      ['id', 'fecha', 'id_material', 'descripcion', 'cantidad', 'unidad', 'id_orden',
        'id_cliente', 'proyecto', 'registro', 'notas'], salidasAnuladas);
  }

  // ── Materiales fantasma: tienen movimientos pero ya no están en el
  //    catálogo. Se dan de alta con la descripción del movimiento.
  const enCatalogo = new Set(materiales.map(m => m.id));
  const fantasmas = new Map();
  [...entradas, ...salidas, ...repMat].forEach(r => {
    const id = r.id_material;
    if (!id || enCatalogo.has(id) || fantasmas.has(id)) return;
    fantasmas.set(id, {
      id, codigo: '', nombre: r.descripcion || '(sin descripción)',
      categoria: 'SIN CATEGORÍA', unidad: r.unidad || '', stock_min: 0,
      notas: 'Creado en la importación: tenía movimientos pero ya no estaba en el catálogo de la hoja. Revísalo.',
      tipo_almacen: '', id_cliente: '', id_ubicacion: '',
      precio_venta: null, costo: null, clave_sat: '', requiere_serie: '', tipo_default: '',
      _stock_hoja: null,
    });
  });
  if (fantasmas.size) {
    console.log(`   Materiales dados de alta automáticamente (tenían movimientos, no catálogo):`);
    [...fantasmas.values()].forEach(m =>
      console.log(`     ${m.id.padEnd(10)} ${m.nombre.slice(0, 60)}`));
    materiales.push(...fantasmas.values());
  }

  // ── Hojas del módulo de calendario y auxiliares ────────────────────
  // Estas se mapean por NOMBRE de encabezado, no por posición.
  function leerHoja(nombre, alias, transformar) {
    if (!H[nombre]) return [];
    const i = porNombre(nombre, H[nombre], alias);
    return filasDatos(H[nombre]).map(f => transformar(f, i)).filter(r => r.id);
  }

  const direcciones = leerHoja('Direcciones', {
    id: ['ID_Dirección', 'ID_Direccion', 'ID'],
    id_cliente: ['ID_Cliente', 'Cliente'],
    etiqueta: ['Etiqueta'],
    direccion: ['Dirección', 'Direccion'],
    notas: ['Notas'],
    fecha_alta: ['Fecha_Alta', 'Fecha'],
  }, (f, i) => ({
    id: txt(f[i.id]), id_cliente: txt(f[i.id_cliente]), etiqueta: txt(f[i.etiqueta]) || 'Otra',
    direccion: txt(f[i.direccion]), notas: txt(f[i.notas]), fecha_alta: fecha(f[i.fecha_alta]),
  }));

  const servicios = leerHoja('Servicios', {
    id: ['ID', 'ID_Servicio', 'ID_OS'],
    fecha: ['Fecha'],
    id_cliente: ['Cliente', 'ID_Cliente'],
    direccion: ['Dirección', 'Direccion'],
    id_tecnicos: ['Técnico_Asignado', 'Tecnico_Asignado', 'Técnico', 'Tecnico'],
    descripcion: ['Descripción', 'Descripcion'],
    estatus: ['Estatus', 'Estado'],
    creado_por: ['Creado_por', 'Creado_Por'],
    folio_reporte: ['Folio_Reporte'],
    fecha_fin: ['Fecha_Fin'],
    cliente_temporal: ['Cliente_Temporal'],
  }, (f, i) => ({
    id: txt(f[i.id]), fecha: fecha(f[i.fecha]), id_cliente: txt(f[i.id_cliente]),
    direccion: txt(f[i.direccion]), id_tecnicos: txt(f[i.id_tecnicos]),
    descripcion: txt(f[i.descripcion]), estatus: txt(f[i.estatus]) || 'Pendiente',
    creado_por: txt(f[i.creado_por]), folio_reporte: txt(f[i.folio_reporte]),
    fecha_fin: fecha(f[i.fecha_fin]), cliente_temporal: txt(f[i.cliente_temporal]),
  }));

  const movimientos = leerHoja('Movimientos_Almacen', {
    id: ['ID'], fecha: ['Fecha'], id_os: ['idOS', 'ID_OS'], tipo: ['Tipo'],
    id_material: ['idMaterial', 'ID_Material'], descripcion: ['Descripción', 'Descripcion'],
    cantidad: ['Cantidad'], unidad: ['Unidad'], registro: ['Registró', 'Registro'],
  }, (f, i) => ({
    id: txt(f[i.id]), fecha: txt(f[i.fecha]), id_os: txt(f[i.id_os]), tipo: txt(f[i.tipo]),
    id_material: txt(f[i.id_material]), descripcion: txt(f[i.descripcion]),
    cantidad: num(f[i.cantidad], 0), unidad: txt(f[i.unidad]), registro: txt(f[i.registro]),
  }));

  const costos = leerHoja('Historial_Costos', {
    id: ['ID_Registro', 'ID'], fecha: ['Fecha'], id_material: ['ID_Material', 'idMaterial'],
    costo: ['Costo'], origen: ['Origen'], usuario: ['Usuario'],
  }, (f, i) => ({
    id: txt(f[i.id]), fecha: fecha(f[i.fecha]), id_material: txt(f[i.id_material]),
    costo: num(f[i.costo]), origen: txt(f[i.origen]), usuario: txt(f[i.usuario]),
  }));

  // Listas → catálogos de categorías y unidades
  const listas = filasDatos(H.Listas);
  const iCat = H.Listas[0].findIndex(c => txt(c).toLowerCase().startsWith('categor'));
  const iUni = H.Listas[0].findIndex(c => txt(c).toLowerCase().startsWith('unidad'));
  const catsHoja = iCat >= 0 ? [...new Set(listas.map(f => txt(f[iCat])).filter(Boolean))] : [];
  const unisHoja = iUni >= 0 ? [...new Set(listas.map(f => txt(f[iUni])).filter(Boolean))] : [];
  // más las que realmente se usan en Materiales
  const categorias = [...new Set([...catsHoja, ...materiales.map(m => m.categoria).filter(Boolean)])];
  const unidades = [...new Set([...unisHoja, ...materiales.map(m => m.unidad).filter(Boolean)])];

  const resumen = {
    clientes: clientes.length, proveedores: proveedores.length, personal: personal.length,
    materiales: materiales.length, entradas: entradas.length, salidas: salidas.length,
    reportes: reportes.length, reporte_materiales: repMat.length,
    categorias: categorias.length, unidades: unidades.length,
    direcciones: direcciones.length, servicios: servicios.length,
    movimientos_almacen: movimientos.length, historial_costos: costos.length,
  };
  console.log('   Registros que se van a importar:');
  for (const [k, v] of Object.entries(resumen)) console.log(`     ${k.padEnd(20)} ${v}`);
  console.log(`     ${'(anuladas fuera)'.padEnd(20)} ${entradasAnuladas.length} entradas, ${salidasAnuladas.length} salidas`);
  console.log(`     ${'(mat. recreados)'.padEnd(20)} ${fantasmas.size}`);

  // ── 3. Validaciones de integridad ──────────────────────────────────
  console.log('\n3) Revisando integridad referencial…');
  const setMat = new Set(materiales.map(m => m.id));
  const setCli = new Set(clientes.map(c => c.id));
  const setPrv = new Set(proveedores.map(p => p.id));
  const setUsr = new Set(personal.map(p => p.id));
  const setRep = new Set(reportes.map(r => r.folio));
  const problemas = [];

  function revisar(lista, campo, conjunto, etiqueta, origen) {
    const malos = [...new Set(lista.map(r => r[campo]).filter(v => v && !conjunto.has(v)))];
    if (malos.length) problemas.push(`${origen}.${campo}: ${malos.length} ${etiqueta} inexistentes → ${malos.slice(0, 12).join(', ')}${malos.length > 12 ? ' …' : ''}`);
  }
  revisar(entradas, 'id_material', setMat, 'materiales', 'Entradas');
  revisar(entradas, 'id_cliente', setCli, 'clientes', 'Entradas');
  revisar(entradas, 'id_proveedor', setPrv, 'proveedores', 'Entradas');
  revisar(salidas, 'id_material', setMat, 'materiales', 'Salidas');
  revisar(salidas, 'id_cliente', setCli, 'clientes', 'Salidas');
  revisar(reportes, 'id_tecnico', setUsr, 'usuarios', 'Reportes');
  revisar(reportes, 'id_cliente', setCli, 'clientes', 'Reportes');
  revisar(repMat, 'id_material', setMat, 'materiales', 'Reporte_Materiales');
  revisar(repMat, 'folio', setRep, 'reportes', 'Reporte_Materiales');
  revisar(direcciones, 'id_cliente', setCli, 'clientes', 'Direcciones');
  // en Servicios el cliente puede ser un prospecto sin alta: eso no es un error
  revisar(servicios.filter(s => !s.cliente_temporal && s.id_cliente.toUpperCase() !== 'PROSPECTO'),
    'id_cliente', setCli, 'clientes', 'Servicios');
  revisar(movimientos, 'id_material', setMat, 'materiales', 'Movimientos_Almacen');
  revisar(costos, 'id_material', setMat, 'materiales', 'Historial_Costos');

  // IDs duplicados
  function duplicados(lista, campo, origen) {
    const vistos = new Set(), dup = new Set();
    lista.forEach(r => { if (vistos.has(r[campo])) dup.add(r[campo]); vistos.add(r[campo]); });
    if (dup.size) problemas.push(`${origen}: ${dup.size} IDs repetidos → ${[...dup].slice(0, 12).join(', ')}`);
  }
  duplicados(clientes, 'id', 'Clientes'); duplicados(proveedores, 'id', 'Proveedores');
  duplicados(personal, 'id', 'Personal'); duplicados(materiales, 'id', 'Materiales');
  duplicados(entradas, 'id', 'Entradas'); duplicados(salidas, 'id', 'Salidas');
  duplicados(reportes, 'folio', 'Reportes'); duplicados(repMat, 'id', 'Reporte_Materiales');

  // Usuarios repetidos (rompe el login)
  const usuariosVistos = new Map();
  personal.forEach(p => {
    const u = p.usuario.toLowerCase();
    if (!u) { problemas.push(`Personal ${p.id} (${p.nombre}) no tiene usuario → no podrá entrar`); return; }
    if (usuariosVistos.has(u)) problemas.push(`Usuario "${p.usuario}" repetido: ${usuariosVistos.get(u)} y ${p.id}`);
    usuariosVistos.set(u, p.id);
  });

  if (problemas.length) { console.log('   ⚠ Encontré esto:'); problemas.forEach(p => console.log('     - ' + p)); }
  else console.log('   ✔ Sin problemas de integridad.');

  // ── 4. Stock calculado vs stock de la hoja ─────────────────────────
  console.log('\n4) Comparando stock calculado contra el de la hoja…');
  const mov = new Map();
  const suma = (id, n) => mov.set(id, (mov.get(id) || 0) + n);
  entradas.forEach(e => suma(e.id_material, e.cantidad));
  salidas.forEach(s => suma(s.id_material, -s.cantidad));
  repMat.forEach(r => suma(r.id_material, -r.cantidad));

  const desajustes = materiales
    .map(m => ({ id: m.id, nombre: m.nombre.slice(0, 45), hoja: m._stock_hoja, calc: mov.get(m.id) || 0 }))
    .filter(m => m.hoja !== null && Math.abs(m.hoja - m.calc) > 0.001);

  if (!desajustes.length) console.log('   ✔ Todos los materiales cuadran.');
  else {
    console.log(`   ⚠ ${desajustes.length} de ${materiales.length} materiales no cuadran (primeros 25):`);
    console.log('     ' + 'ID'.padEnd(10) + 'HOJA'.padStart(8) + 'CALC'.padStart(8) + '  DESCRIPCIÓN');
    desajustes.slice(0, 25).forEach(d =>
      console.log('     ' + d.id.padEnd(10) + String(d.hoja).padStart(8) + String(d.calc).padStart(8) + '  ' + d.nombre));
    console.log('\n   Esto casi siempre significa que en Sheets el stock inicial se capturó');
    console.log('   a mano y nunca hubo una entrada que lo respalde. Al pasar a SQLite el');
    console.log('   stock SOLO sale de movimientos, así que esos materiales arrancarían en');
    console.log('   el número calculado, no en el de la hoja.');
  }

  // ── 5. Consecutivos ────────────────────────────────────────────────
  const maxOrden = lista => lista.map(r => r.id_orden).filter(Boolean).sort().pop() || '(ninguno)';
  console.log('\n5) Últimos consecutivos que quedarán en la base:');
  console.log(`     cliente     ${clientes.map(c => c.id).sort().pop()}`);
  console.log(`     proveedor   ${proveedores.map(c => c.id).sort().pop()}`);
  console.log(`     material    ${materiales.map(c => c.id).sort().pop()}`);
  console.log(`     reporte     ${reportes.map(c => c.folio).sort().pop()}`);
  console.log(`     servicio    ${servicios.map(c => c.id).sort().pop() || '(ninguno)'}`);
  console.log(`     movimiento  ${movimientos.map(c => c.id).sort().pop() || '(ninguno)'}`);
  console.log(`     orden entr. ${maxOrden(entradas)}`);
  console.log(`     orden sal.  ${maxOrden(salidas)}`);
  console.log('   → Verifica en server.js que el siguiente folio/orden se calcule a partir');
  console.log('     de estos valores y no reinicie en 1.');

  if (avisos.length) { console.log('\n   Avisos:'); avisos.forEach(a => console.log('     ' + a)); }

  // ── 6. Escribir ────────────────────────────────────────────────────
  if (!APLICAR) {
    console.log('\n═══ SIMULACIÓN TERMINADA — no se tocó datos.db ═══');
    console.log('    Si todo lo de arriba se ve bien:  node importar-sheets.js --aplicar\n');
    return;
  }

  console.log('\n6) Escribiendo en datos.db…');
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');

  // respaldo
  db.pragma('wal_checkpoint(TRUNCATE)');
  const dirResp = path.join(DIR, 'respaldos');
  if (!fs.existsSync(dirResp)) fs.mkdirSync(dirResp);
  const sello = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const respaldo = path.join(dirResp, `datos-${sello}.db`);
  fs.copyFileSync(DB_PATH, respaldo);
  console.log(`   ✔ Respaldo: ${respaldo}`);

  crearTablasNuevas(db);
  const nuevas = agregarColumnas(db);
  if (nuevas.length) console.log(`   ✔ Columnas agregadas: ${nuevas.join(', ')}`);

  const ins = (tabla, campos) => db.prepare(
    `INSERT INTO ${tabla}(${campos.join(',')}) VALUES(${campos.map(c => '@' + c).join(',')})`);

  const todo = db.transaction(() => {
    ['sesiones', 'movimientos_almacen', 'historial_costos', 'servicios',
      'reporte_materiales', 'reportes', 'salidas', 'entradas',
      'materiales', 'direcciones', 'personal', 'proveedores', 'clientes',
      'categorias', 'unidades'].forEach(t => db.exec(`DELETE FROM ${t}`));

    const cC = ['id', 'nombre', 'tipo', 'contacto', 'telefono', 'correo', 'direccion', 'fecha_alta', 'notas'];
    const sC = ins('clientes', cC); clientes.forEach(r => sC.run(r));
    const sP = ins('proveedores', cC); proveedores.forEach(r => sP.run(r));

    const sU = ins('personal', ['id', 'nombre', 'rol', 'nivel', 'usuario', 'telefono',
      'acceso_almacen', 'estatus', 'fecha_alta', 'contrasena', 'permisos']);
    personal.forEach(r => sU.run(r));

    const sM = ins('materiales', ['id', 'codigo', 'nombre', 'categoria', 'unidad', 'stock_min', 'notas',
      'tipo_almacen', 'id_cliente', 'id_ubicacion', 'precio_venta', 'costo', 'clave_sat',
      'requiere_serie', 'tipo_default']);
    materiales.forEach(r => { const { _stock_hoja, ...x } = r; sM.run(x); });

    const sE = ins('entradas', ['id', 'fecha', 'id_material', 'descripcion', 'cantidad', 'unidad',
      'id_orden', 'id_cliente', 'id_proveedor', 'registro', 'notas',
      'tipo_entrada', 'id_cotizacion', 'estado_reserva']);
    entradas.forEach(r => sE.run(r));

    const sS = ins('salidas', ['id', 'fecha', 'id_material', 'descripcion', 'cantidad', 'unidad',
      'id_orden', 'id_cliente', 'proyecto', 'registro', 'notas',
      'tipo_salida', 'id_cotizacion', 'id_serie']);
    salidas.forEach(r => sS.run(r));

    const sR = ins('reportes', ['folio', 'fecha', 'id_tecnico', 'id_cliente', 'direccion',
      'tipo_trabajo', 'descripcion', 'estatus', 'url_pdf', 'link_fotos']);
    reportes.forEach(r => sR.run(r));

    const sRM = ins('reporte_materiales', ['id', 'folio', 'id_material', 'descripcion', 'cantidad', 'unidad']);
    repMat.forEach(r => sRM.run(r));

    const sD = ins('direcciones', ['id', 'id_cliente', 'etiqueta', 'direccion', 'notas', 'fecha_alta']);
    direcciones.forEach(r => sD.run(r));

    const sSrv = ins('servicios', ['id', 'fecha', 'id_cliente', 'direccion', 'id_tecnicos',
      'descripcion', 'estatus', 'creado_por', 'folio_reporte', 'fecha_fin', 'cliente_temporal']);
    servicios.forEach(r => sSrv.run(r));

    const sMov = ins('movimientos_almacen', ['id', 'fecha', 'id_os', 'tipo', 'id_material',
      'descripcion', 'cantidad', 'unidad', 'registro']);
    movimientos.forEach(r => sMov.run(r));

    const sHC = ins('historial_costos', ['id', 'fecha', 'id_material', 'costo', 'origen', 'usuario']);
    costos.forEach(r => sHC.run(r));

    const sCat = db.prepare('INSERT OR IGNORE INTO categorias(nombre) VALUES(?)');
    categorias.forEach(c => sCat.run(c));
    const sUni = db.prepare('INSERT OR IGNORE INTO unidades(nombre) VALUES(?)');
    unidades.forEach(u => sUni.run(u));
  });
  todo();

  console.log('   ✔ Importación terminada. Conteos finales:');
  ['clientes', 'proveedores', 'personal', 'materiales', 'entradas', 'salidas',
    'reportes', 'reporte_materiales', 'categorias', 'unidades',
    'direcciones', 'servicios', 'movimientos_almacen', 'historial_costos'].forEach(t => {
      const n = db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
      console.log(`     ${t.padEnd(20)} ${n}`);
    });
  db.close();

  console.log(`\n   Contraseña temporal de TODOS los usuarios: ${PASS_TEMPORAL}`);
  console.log('   Cámbiala desde el módulo de Personal en cuanto entres.');
  console.log('\n   Reinicia el servidor:  pm2 restart orange\n');
})().catch(e => {
  console.error('\n✖ ERROR: ' + e.message + '\n');
  process.exit(1);
});
