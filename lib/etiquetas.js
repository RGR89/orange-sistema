/* lib/etiquetas.js — etiquetas adhesivas de 100 × 50 mm para las Órdenes de Entrada (etiquetas-entradas-v1)
   Sin estado. Un solo acomodo (en mm) que se dibuja de dos formas:
     · zplEtiqueta(etq, cfg, copias) → ZPL II para la impresora térmica (Honeywell PC42E-T en ZSim2, 203/300 dpi)
     · pdfEtiquetas([{etq, copias}]) → PDF con páginas de 100 × 50 mm, una por etiqueta (respaldo sin impresora)
     · enviarZpl(host, puerto, zpl)  → manda el ZPL por TCP (puerto 9100) con tiempo límite y error claro
   etq = { stock, cliente, proyecto, folioProyecto, folioCotizacion, orden, marcaModelo }
   Las medidas de texto salen de las métricas de Helvetica (pdfkit). La fuente 0 de ZPL es más angosta,
   así que lo que cabe en el PDF cabe también en la etiqueta impresa. */
const net = require('net');
const PDFDocument = require('pdfkit');

const ANCHO_MM = 100, ALTO_MM = 50;
const MARGEN_MM = 3;
const UTIL_MM = ANCHO_MM - 2 * MARGEN_MM;
const PT_MM = 72 / 25.4;

/* Medidor con las métricas de Helvetica (no escribe nada). */
let _medidor = null;
function medidor() {
  if (!_medidor) _medidor = new PDFDocument({ size: [10, 10], margin: 0, autoFirstPage: true });
  return _medidor;
}
/* Ancho en mm de un texto con altura de letra h (mm). */
function anchoMm(txt, h, negrita) {
  const d = medidor();
  d.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(h * PT_MM);
  return d.widthOfString(String(txt)) / PT_MM;
}

const limpia = (v) => String(v == null ? '' : v).normalize('NFC').replace(/[…]/g, '...').replace(/[‘’]/g, "'")
  .replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();

/* Corta texto en hasta maxLineas renglones de ancho w (mm), probando alturas de hMax a hMin (paso 0.25 mm).
   Si ni con hMin cabe, la última línea se recorta con "...". */
function acomoda(texto, w, hMax, hMin, maxLineas, negrita) {
  const t = limpia(texto);
  if (!t) return { h: hMax, lineas: [] };
  for (let h = hMax; h >= hMin - 1e-9; h -= 0.25) {
    const l = envuelve(t, w, h, negrita);
    if (l && l.length <= maxLineas) return { h: +h.toFixed(2), lineas: l };
  }
  const h = hMin;
  const l = envuelve(t, w, h, negrita, true) || [t];
  const out = l.slice(0, maxLineas);
  if (l.length > maxLineas || anchoMm(out[out.length - 1], h, negrita) > w) {
    let u = out[out.length - 1];
    while (u.length > 1 && anchoMm(u + '...', h, negrita) > w) u = u.slice(0, -1);
    out[out.length - 1] = u.replace(/\s+$/, '') + '...';
  }
  return { h, lineas: out };
}
/* Reparte palabras en renglones. Una palabra más ancha que w: null (no cabe), salvo forzar (se parte por letras). */
function envuelve(t, w, h, negrita, forzar) {
  const pal = t.split(' ');
  const lineas = [];
  let act = '';
  for (let p of pal) {
    if (anchoMm(p, h, negrita) > w) {
      if (!forzar) return null;
      while (p && anchoMm(p, h, negrita) > w) {
        let k = p.length;
        while (k > 1 && anchoMm((act ? act + ' ' : '') + p.slice(0, k), h, negrita) > w) k--;
        if (act && anchoMm(act + ' ' + p.slice(0, k), h, negrita) > w) { lineas.push(act); act = ''; continue; }
        const corte = Math.max(p.lastIndexOf('-', k - 1), p.lastIndexOf('/', k - 1));
        if (corte > k / 2 && k < p.length) k = corte + 1;   /* mejor cortar después de un guion o diagonal */
        lineas.push((act ? act + ' ' : '') + p.slice(0, k)); act = ''; p = p.slice(k);
      }
      if (!p) continue;
    }
    const prueba = act ? act + ' ' + p : p;
    if (anchoMm(prueba, h, negrita) <= w) act = prueba;
    else { if (act) lineas.push(act); act = p; }
  }
  if (act) lineas.push(act);
  return lineas;
}

/* Acomodo de la etiqueta: lista de elementos en mm.
   {t:'txt', x, y, h, txt, negrita, centro?} · {t:'linea', x, y, w, grosor} */
function acomodo(etq) {
  const el = [];
  const X = MARGEN_MM, W = UTIL_MM;
  const SEP = 1.12;   /* interlineado */
  /* ── Bloque superior (2.5 a 19.5 mm) ── */
  const yS = 2.5, hS = 17;
  if (etq.stock) {
    const a = acomoda('STOCK ALMACÉN', W, 10, 6, 1, true);
    el.push({ t: 'txt', x: X, y: yS + (hS - a.h) / 2, h: a.h, txt: a.lineas[0], negrita: true, centro: true, w: W });
  } else {
    /* Cliente en un renglón (7 a 4.5 mm); si es muy largo, en dos (5 a 4 mm) y al proyecto le queda uno. */
    const cliTxt = limpia(etq.cliente);
    let cli = acomoda(cliTxt, W, 7, 4.5, 1, true);
    if (cliTxt && anchoMm(cliTxt, 4.5, true) > W) cli = acomoda(cliTxt, W, 5, 4, 2, true);
    const pry = acomoda(etq.proyecto || '', W, 4.2, 3.2, cli.lineas.length > 1 ? 1 : 2, false);
    const altoCli = cli.lineas.length ? (cli.lineas.length - 1) * cli.h * SEP + cli.h : 0;
    const altoPry = pry.lineas.length ? pry.lineas.length * pry.h * SEP : 0;
    const gap = (altoCli && altoPry) ? 1.2 : 0;
    let y = yS + Math.max(0, (hS - (altoCli + gap + altoPry)) / 2);
    cli.lineas.forEach((l, i) => { el.push({ t: 'txt', x: X, y, h: cli.h, txt: l, negrita: true }); y += (i < cli.lineas.length - 1) ? cli.h * SEP : cli.h + gap; });
    pry.lineas.forEach((l) => { el.push({ t: 'txt', x: X, y, h: pry.h, txt: l, negrita: false }); y += pry.h * SEP; });
  }
  el.push({ t: 'linea', x: X, y: 20.2, w: W, grosor: 0.4 });
  /* ── Bloque central (20.6 a 33.2 mm): solo folios, sin rótulos ──
     Con proyecto y/o cotización: "PRY-012  |  COT-0045" y abajo "OE-0001", ambos en negritas.
     STOCK (o sin proyecto ni cotización): solo el folio de la orden, más grande y centrado en la franja. */
  const pry = (!etq.stock && etq.folioProyecto) ? limpia(etq.folioProyecto) : '';
  const cot = (!etq.stock && etq.folioCotizacion) ? limpia(etq.folioCotizacion) : '';
  const oe = limpia(etq.orden);
  const yC = 20.6, hC = 12.6, CAP = 0.72;   /* y = arriba de la letra; las mayúsculas miden ~0.72 de la altura */
  if (pry || cot) {
    /* PRY y COT se dibujan por separado con una barra en medio (el espacio no se pierde en la impresora) */
    const HUECO = 2.6;
    const piezas = [pry, cot].filter(Boolean);
    const anchoL1 = (h) => piezas.reduce((t, x) => t + anchoMm(x, h, true), 0) + (piezas.length - 1) * (2 * HUECO + anchoMm('|', h, true));
    let h = 5.2;
    while (h > 3.4 && (anchoL1(h) > W || anchoMm(oe, h, true) > W)) h = +(h - 0.2).toFixed(2);
    const sep = 1.1;
    const y0 = yC + (hC - (h + sep + CAP * h)) / 2;
    let x = X;
    piezas.forEach((txt, i) => {
      if (i) {
        x += HUECO;
        el.push({ t: 'txt', x, y: y0, h, txt: '|', negrita: false, soloPdf: true });
        x += anchoMm('|', h, true) + HUECO;
      }
      /* En ZPL la fuente 0 es más angosta que Helvetica: allá va todo el renglón en un solo campo (ZPL respeta
         los espacios dobles), así la barra queda pareja. Las demás piezas son solo para PDF y vista previa. */
      el.push(i ? { t: 'txt', x, y: y0, h, txt, negrita: true, soloPdf: true }
                : { t: 'txt', x, y: y0, h, txt, negrita: true, zpl: piezas.join('   |   ') });
      x += anchoMm(txt, h, true);
    });
    const l2 = acomoda(oe, W, h, 3.4, 1, true);
    if (l2.lineas.length) el.push({ t: 'txt', x: X, y: y0 + h + sep, h: l2.h, txt: l2.lineas[0], negrita: true });
  } else {
    const l2 = acomoda(oe, W, 7.5, 4, 1, true);
    if (l2.lineas.length) el.push({ t: 'txt', x: X, y: yC + (hC - CAP * l2.h) / 2, h: l2.h, txt: l2.lineas[0], negrita: true });
  }
  el.push({ t: 'linea', x: X, y: 33.2, w: W, grosor: 0.4 });
  /* ── Bloque inferior (34.2 a 48.5 mm): MARCA · MODELO ── */
  const yI = 34.2, hI = 14.3;
  let mm = acomoda(etq.marcaModelo || '', W, 7, 4.6, 1, true);
  if (limpia(etq.marcaModelo) && anchoMm(limpia(etq.marcaModelo), 4.6, true) > W) mm = acomoda(etq.marcaModelo, W, 5.6, 3.6, 2, true);
  const altoMM = mm.lineas.length ? (mm.lineas.length - 1) * mm.h * SEP + mm.h : 0;
  let y = yI + Math.max(0, (hI - altoMM) / 2);
  mm.lineas.forEach((l) => { el.push({ t: 'txt', x: X, y, h: mm.h, txt: l, negrita: true }); y += mm.h * SEP; });
  return el;
}

/* ═══════ ZPL ═══════ */
/* Bytes de un carácter según la codificación de la impresora. ^FH_ los manda como _XX (hexadecimal):
   así los acentos y la Ñ no dependen de cómo viaje el socket. */
const CP1252_EXTRA = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9A, '›': 0x9B, 'œ': 0x9C, 'ž': 0x9E, 'Ÿ': 0x9F, 'Š': 0x8A, 'Œ': 0x8C, 'Ž': 0x8E };
function campoZpl(txt, codif) {
  let s = '';
  for (const ch of String(txt)) {
    const c = ch.codePointAt(0);
    if (c >= 0x20 && c <= 0x7E && ch !== '^' && ch !== '~' && ch !== '_' && ch !== '\\') { s += ch; continue; }
    let bytes;
    if (codif === 'cp1252') {
      if (c >= 0xA0 && c <= 0xFF) bytes = [c];
      else if (CP1252_EXTRA[ch]) bytes = [CP1252_EXTRA[ch]];
      else if (c < 0x80) bytes = [c];
      else bytes = [0x3F];   /* ? */
    } else bytes = Array.from(Buffer.from(ch, 'utf8'));
    s += bytes.map((b) => '_' + b.toString(16).toUpperCase().padStart(2, '0')).join('');
  }
  return s;
}
function zplEtiqueta(etq, cfg, copias) {
  cfg = cfg || {};
  const dpi = Number(cfg.dpi) === 300 ? 300 : 203;
  const dpm = dpi / 25.4;
  const codif = cfg.codificacion === 'cp1252' ? 'cp1252' : 'utf8';
  const dx = Number(cfg.ajusteX) || 0, dy = Number(cfg.ajusteY) || 0;
  const d = (mm) => Math.max(0, Math.round(mm * dpm));
  const n = Math.max(1, Math.min(999, Math.floor(Number(copias) || 1)));
  const z = ['^XA', codif === 'cp1252' ? '^CI27' : '^CI28', '^PW' + d(ANCHO_MM), '^LL' + d(ALTO_MM), '^LH0,0', '^MTD', '^PON', '^FWN'];
  const negr = dpi === 300 ? 3 : 2;   /* negritas: la fuente 0 se imprime dos veces, corrida unos puntos */
  acomodo(etq).forEach((e) => {
    if (e.t === 'linea') { z.push('^FO' + d(e.x + dx) + ',' + d(e.y + dy) + '^GB' + d(e.w) + ',' + Math.max(2, d(e.grosor)) + ',' + Math.max(2, d(e.grosor)) + '^FS'); return; }
    if (e.soloPdf) return;
    const h = d(e.h);
    const fd = campoZpl(e.zpl || e.txt, codif);
    const fb = e.centro ? '^FB' + d(e.w) + ',1,0,C,0' : '';
    const uno = (xx) => '^FO' + xx + ',' + d(e.y + dy) + '^A0N,' + h + ',' + h + fb + '^FH_^FD' + fd + '^FS';
    z.push(uno(d(e.x + dx)));
    if (e.negrita) z.push(uno(d(e.x + dx) + negr));
  });
  z.push('^PQ' + n + ',0,1,Y', '^XZ');
  return z.join('\n') + '\n';
}

/* ═══════ PDF ═══════ */
function pdfEtiquetas(lista) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [ANCHO_MM * PT_MM, ALTO_MM * PT_MM], margin: 0, autoFirstPage: false,
      info: { Title: 'Etiquetas de orden de entrada', Producer: 'Orange Domotics' } });
    const partes = [];
    doc.on('data', (b) => partes.push(b));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    try {
      lista.forEach(({ etq, copias }) => {
        const el = acomodo(etq);
        const n = Math.max(1, Math.floor(Number(copias) || 1));
        for (let i = 0; i < n; i++) {
          doc.addPage({ size: [ANCHO_MM * PT_MM, ALTO_MM * PT_MM], margin: 0 });
          el.forEach((e) => {
            if (e.t === 'linea') { doc.rect(e.x * PT_MM, e.y * PT_MM, e.w * PT_MM, e.grosor * PT_MM).fill('#000'); return; }
            doc.font(e.negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(e.h * PT_MM).fillColor('#000');
            /* y de ZPL = arriba de la letra; en pdfkit el texto arranca arriba de la caja: se sube un poco el ascendente */
            const y = e.y * PT_MM - e.h * PT_MM * 0.06;
            if (e.centro) doc.text(e.txt, e.x * PT_MM, y, { width: e.w * PT_MM, align: 'center', lineBreak: false });
            else doc.text(e.txt, e.x * PT_MM, y, { lineBreak: false });
          });
        }
      });
      doc.end();
    } catch (e) { reject(e); }
  });
}

/* ═══════ Envío por red (puerto 9100, "raw") ═══════ */
function enviarZpl(host, puerto, zpl, msLimite) {
  const limite = Number(msLimite) || 6000;
  return new Promise((resolve, reject) => {
    if (!host) return reject(new Error('No hay impresora de etiquetas configurada. Escribe su IP en "Impresora" o en ETIQUETAS_IP del .env.'));
    const donde = host + ':' + puerto;
    let listo = false;
    const fin = (err) => {
      if (listo) return; listo = true;
      try { sock.destroy(); } catch (e) { /* nada */ }
      if (err) reject(err); else resolve({ ok: true, bytes: Buffer.byteLength(zpl) });
    };
    const sock = net.createConnection({ host, port: puerto });
    const reloj = setTimeout(() => fin(new Error('La impresora de etiquetas (' + donde + ') no respondió en ' + Math.round(limite / 1000) + ' s. Revisa que esté encendida, conectada a la red y que la IP sea la correcta.')), limite);
    sock.on('connect', () => {
      sock.end(Buffer.from(zpl, 'latin1'), () => { clearTimeout(reloj); setTimeout(() => fin(null), 150); });
    });
    sock.on('error', (e) => {
      clearTimeout(reloj);
      const c = e && e.code;
      let m;
      if (c === 'ECONNREFUSED') m = 'La impresora de etiquetas (' + donde + ') rechazó la conexión. ¿Es la IP correcta y el puerto ' + puerto + ' está activo?';
      else if (c === 'EHOSTUNREACH' || c === 'ENETUNREACH' || c === 'ETIMEDOUT' || c === 'EHOSTDOWN') m = 'No se pudo llegar a la impresora de etiquetas (' + donde + '). Revisa que esté encendida y conectada a la red.';
      else if (c === 'ENOTFOUND' || c === 'EAI_AGAIN') m = 'No se encontró la impresora "' + host + '". Revisa la IP configurada.';
      else m = 'No se pudo imprimir en ' + donde + ': ' + (e && e.message ? e.message : String(e));
      fin(new Error(m));
    });
  });
}

module.exports = { ANCHO_MM, ALTO_MM, acomodo, zplEtiqueta, pdfEtiquetas, enviarZpl, campoZpl, limpia };
