/* lib/importar-materiales.js — lectura de listas de precios (.xlsx / .csv) y limpieza de descripciones (importar-catalogo-v1)
   Sin estado y sin base de datos: lo usa modules/catalogo.js (materialesPrevisualizarImport / materialesImportarMasivo).
   - leerTabla(buffer, nombre)  → { hoja, filas: [[celda, ...], ...] }   (celda = número o texto)
   - detectarEncabezado(filas)  → { fila, columnas, mapeo, formato }      (SYSCOM se reconoce solo)
   - limpiarDescripcion(desc, modelo) → la descripción sin el modelo y sin signos sobrantes
   - claveSat8(v), numeroDe(v), normaTxt(v) */
const ExcelJS = require('exceljs');

const MAX_FILAS = 60000;

/* minúsculas, sin acentos, espacios simples: para comparar encabezados */
function normaTxt(v) {
  return String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[ ​-‍⁠﻿]/g, ' ').toLowerCase().replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/* ── Celdas de ExcelJS → número o texto ── */
function valorCelda(v) {
  if (v == null) return '';
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'SI' : 'NO';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text || '').join('');
    if ('result' in v) return valorCelda(v.result);            /* fórmula: su resultado */
    if ('text' in v) return valorCelda(v.text);                /* hipervínculo */
    if ('error' in v) return '';
  }
  return String(v);
}

async function leerXlsx(buf) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch (e) { throw new Error('No pude abrir el Excel (' + e.message + '). Guárdalo como .xlsx o .csv e intenta de nuevo.'); }
  /* la hoja con más renglones (las exportaciones a veces traen una portada) */
  let mejor = null;
  wb.eachSheet(ws => { if (!mejor || ws.actualRowCount > mejor.actualRowCount) mejor = ws; });
  if (!mejor) throw new Error('El archivo no tiene hojas.');
  const filas = [];
  mejor.eachRow({ includeEmpty: true }, (row, n) => {
    if (n > MAX_FILAS + 50) return;
    const a = [];
    const vals = row.values || [];                 /* ExcelJS: índice 1 = columna A */
    for (let i = 1; i < vals.length; i++) a[i - 1] = valorCelda(vals[i]);
    for (let i = 0; i < a.length; i++) if (a[i] === undefined) a[i] = '';
    filas[n - 1] = a;
  });
  for (let i = 0; i < filas.length; i++) if (!filas[i]) filas[i] = [];
  return { hoja: mejor.name, filas };
}

/* ── CSV: UTF-8 o Windows-1252, separador , ; o tabulador, comillas RFC 4180 ── */
function decodificarTexto(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); }
  catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
function separadorCsv(txt) {
  const muestra = txt.split(/\r?\n/).slice(0, 15);
  let mejor = ',', puntos = -1;
  [',', ';', '\t', '|'].forEach(sep => {
    let total = 0;
    muestra.forEach(l => { let q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) total++; } });
    if (total > puntos) { puntos = total; mejor = sep; }
  });
  return mejor;
}
function leerCsv(buf) {
  const txt = decodificarTexto(buf), sep = separadorCsv(txt);
  const filas = []; let fila = [], campo = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) {
      if (ch === '"') { if (txt[i + 1] === '"') { campo += '"'; i++; } else q = false; }
      else campo += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { fila.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && txt[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
      if (filas.length > MAX_FILAS + 50) break;
    } else campo += ch;
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return { hoja: '', filas };
}

async function leerTabla(buf, nombre) {
  if (!buf || !buf.length) throw new Error('El archivo está vacío.');
  const ext = String(nombre || '').toLowerCase().split('.').pop();
  const esZip = buf[0] === 0x50 && buf[1] === 0x4B;           /* PK: .xlsx */
  if (ext === 'xls' && !esZip) throw new Error('El formato .xls (Excel 97-2003) no se puede leer. Ábrelo en Excel y guárdalo como .xlsx o .csv.');
  const r = esZip ? await leerXlsx(buf) : leerCsv(buf);
  /* quita renglones vacíos del final */
  while (r.filas.length && r.filas[r.filas.length - 1].every(c => String(c).trim() === '')) r.filas.pop();
  if (r.filas.length > MAX_FILAS) throw new Error('El archivo tiene más de ' + MAX_FILAS + ' renglones. Pártelo en varios.');
  return r;
}

/* ── Encabezados conocidos (el orden importa: el primero que coincide gana) ── */
const CAMPOS = ['modelo', 'marca', 'descripcion', 'costo', 'claveSat', 'unidad', 'categoria'];
const ALIAS = {
  modelo: ['modelo', 'model', 'no. de parte', 'no de parte', 'numero de parte', 'num. de parte', 'part number', 'part no', 'mpn', 'sku', 'clave del fabricante', 'codigo del fabricante'],
  marca: ['marca', 'brand', 'fabricante', 'manufacturer'],
  descripcion: ['titulo', 'descripcion', 'descripcion del producto', 'description', 'title', 'nombre', 'producto', 'nombre del producto'],
  costo: ['su precio', 'precio distribuidor', 'precio de distribuidor', 'costo', 'precio neto', 'precio especial', 'precio unitario', 'precio', 'cost', 'price', 'precio lista', 'precio de lista'],
  claveSat: ['codigo fiscal', 'clave sat', 'clave prod serv', 'clave prodserv', 'claveprodserv', 'clave producto sat', 'clave de producto sat', 'clave producto servicio', 'sat'],
  unidad: ['unidad', 'unidad de medida', 'u.m.', 'um', 'uom', 'unit'],
  categoria: ['categoria', 'category', 'linea', 'familia', 'subcategoria']
};
function mapeoDe(enc) {
  const n = enc.map(normaTxt), usado = new Set(), m = {};
  CAMPOS.forEach(k => {
    for (const a of ALIAS[k]) {
      const i = n.findIndex((h, j) => h === a && !usado.has(j));
      if (i >= 0) { m[k] = i; usado.add(i); return; }
    }
    m[k] = -1;
  });
  return m;
}
/* El renglón de encabezados: el de los primeros 40 con más nombres conocidos (SYSCOM trae a veces un título arriba). */
function detectarEncabezado(filas, fija) {
  let mejor = 0, pts = -1;
  for (let i = 0; i < Math.min(40, filas.length); i++) {
    const m = mapeoDe(filas[i] || []);
    const p = CAMPOS.filter(k => m[k] >= 0).length;
    if (p > pts) { pts = p; mejor = i; }
  }
  if (Number.isInteger(fija) && fija >= 0 && fija < Math.max(filas.length, 1)) { mejor = fija; const m = mapeoDe(filas[fija] || []); pts = CAMPOS.filter(k => m[k] >= 0).length; }
  const enc = filas[mejor] || [];
  const mapeo = mapeoDe(enc);
  const n = enc.map(normaTxt);
  const formato = (n.includes('modelo') && n.includes('marca') && n.includes('titulo') && n.includes('su precio')) ? 'SYSCOM' : 'OTRO';
  const ancho = filas.slice(mejor, mejor + 200).reduce((a, f) => Math.max(a, (f || []).length), 0);
  const columnas = [];
  for (let i = 0; i < ancho; i++) {
    const nom = String(enc[i] == null ? '' : enc[i]).trim();
    let ej = '';
    for (let r = mejor + 1; r < Math.min(filas.length, mejor + 30) && !ej; r++) ej = String((filas[r] || [])[i] == null ? '' : filas[r][i]).trim();
    columnas.push({ i, nombre: nom || ('Columna ' + letraCol(i)), ejemplo: ej.slice(0, 60) });
  }
  return { fila: mejor, columnas, mapeo, formato, reconocidos: pts };
}
function letraCol(i) { let s = ''; i++; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }

/* ── Números y clave SAT ── */
function numeroDe(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = String(v == null ? '' : v).replace(/[\s$ ]|MXN|USD|US/gi, '');
  if (!s) return null;
  /* 1.234,56 (coma decimal) → 1234.56 ; 1,234.56 → 1234.56 */
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) || /^-?\d+,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return isFinite(n) ? n : null;
}
function claveSat8(v) {
  let s = (typeof v === 'number') ? String(Math.round(v)) : String(v == null ? '' : v);
  s = s.replace(/[​-‍⁠﻿\s]/g, '').replace(/\.0+$/, '');
  if (s === '1010101') s = '01010101';              /* la única clave que empieza en 0 y Excel le come el cero */
  return /^\d{8}$/.test(s) ? s : '';
}

/* ── Limpieza de la descripción: quita el modelo ──
   El modelo se parte en trozos (en guiones, espacios, puntos y en el cambio letra↔número) y se busca con
   cualquier separador entre trozos, sin importar mayúsculas: U7-LITE encuentra "U7 Lite", "u7lite", "U7-LITE";
   LOCO5AC encuentra "Loco5AC" y "LOCO 5AC". Solo cuenta si no está pegado a otra letra o número. */
const _ALNUM = 'A-Za-z0-9\\u00C0-\\u024F';   /* letras latinas con acento, ñ, ü */
const _ESC = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function reModelo(modelo) {
  const m = String(modelo == null ? '' : modelo).trim();
  if (!m) return null;
  const trozos = m.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .flatMap(t => t.match(/\p{L}+|\p{N}+/gu) || []);
  if (!trozos.length) return null;
  const cuerpo = trozos.map(_ESC).join('[\\s\\-_./]*');
  /* sin \\p{..} ni bandera u: compilar 15,000 expresiones con clases Unicode tarda ~1 ms cada una */
  return new RegExp('(?<![' + _ALNUM + '])' + cuerpo + '(?![' + _ALNUM + '])', 'gi');
}
function limpiarSignos(s) {
  let t = s, antes;
  do {
    antes = t;
    t = t.replace(/\(\s*[-–—,;:/|.]*\s*\)/g, ' ')        /* paréntesis vacíos */
      .replace(/\[\s*[-–—,;:/|.]*\s*\]/g, ' ')
      .replace(/\{\s*[-–—,;:/|.]*\s*\}/g, ' ')
      .replace(/\s+([,;:.)\]])/g, '$1')                   /* "palabra ," → "palabra," */
      .replace(/([(\[])\s+/g, '$1')
      .replace(/([,;:])(?:\s*[,;:])+/g, '$1')             /* ", ," → "," */
      .replace(/\s+[-–—/|](?:\s*[-–—/|])+\s+/g, ' - ')    /* " - - " → " - " */
      .replace(/([,;:])\s*[-–—]\s+/g, '$1 ')              /* ", - " → ", " */
      .replace(/\s+[-–—]\s*([,;:])/g, '$1')
      .replace(/^[\s\-–—,;:/|.]+/, '')                    /* signos al inicio */
      .replace(/[\s\-–—,;:/|]+$/, '')                     /* signos al final (el punto final se respeta) */
      .replace(/\s{2,}/g, ' ')
      .trim();
  } while (t !== antes);
  return t;
}
function limpiarDescripcion(desc, modelo) {
  const original = String(desc == null ? '' : desc).replace(/[ ​-‍⁠﻿]/g, ' ').replace(/\s+/g, ' ').trim();
  const re = reModelo(modelo);
  let t = re ? original.replace(re, ' ') : original;
  t = limpiarSignos(t);
  return t || limpiarSignos(original);
}

module.exports = { leerTabla, detectarEncabezado, limpiarDescripcion, claveSat8, numeroDe, normaTxt, CAMPOS, MAX_FILAS };
