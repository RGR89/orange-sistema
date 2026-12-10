/* ═══════════ Sembrado en plano — PDF sembrado con pdf-lib (levantamientos-sembrado-v1) ═══════════
   Estampa sobre las páginas originales los trazos, conos de cámara, símbolos y etiquetas, y agrega al final la hoja
   «Simbología y Resumen de Cantidades». Las coordenadas guardadas (0 a 1 sobre la página como se ve) se pasan al
   espacio del PDF con el viewport de PDF.js (convertToPdfPoint), así respeta páginas giradas (/Rotate) y CropBox. */
import { PDFDocument, StandardFonts, rgb, degrees, LineCapStyle } from 'pdf-lib';
import { DISCIPLINAS, EQUIPOS, EQ, TRAZOS, colorDe, tamBase, unidadTrazo, etiquetaDe, rutaCono, capaDe } from './catalogo';

const hex = (h) => { const n = parseInt(String(h || '#64748b').slice(1), 16); return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
const BLANCO = rgb(1, 1, 1), TINTA = rgb(0.09, 0.1, 0.11), GRIS = rgb(0.37, 0.4, 0.45), LINEA = rgb(0.86, 0.88, 0.9), NARANJA = rgb(0.976, 0.518, 0.098);
/* Helvetica estándar = WinAnsi: acentos y ñ sí; lo demás se cambia para que pdf-lib no truene. */
const WIN = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export const winAnsi = (t) => String(t == null ? '' : t).replace(/[\r\n\t]+/g, ' ').split('')
  .map((c) => { const k = c.charCodeAt(0); return (k >= 32 && k <= 126) || (k >= 160 && k <= 255) || WIN.includes(c) ? c : (c === '→' ? '->' : c === '≈' ? '~' : '?'); }).join('');

/* Largo de una polilínea en coordenadas de página (para poner la etiqueta a la mitad del trazo) */
function mitad(pts) {
  let total = 0; const seg = [];
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); total += d; }
  let r = total / 2;
  for (let i = 1; i < pts.length; i++) {
    if (r <= seg[i - 1] || i === pts.length - 1) { const f = seg[i - 1] ? Math.min(1, r / seg[i - 1]) : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]; }
    r -= seg[i - 1];
  }
  return pts[0];
}
export { mitad };

/* Etiqueta derecha (sin girar con el equipo): recuadro blanco con borde de color y texto. (cx, cy) = centro en la vista. */
function etiquetaPdf(page, font, conv, R, cx, cy, texto, tam, color) {
  const t = winAnsi(texto);
  const w = font.widthOfTextAtSize(t, tam), pad = tam * 0.35, bw = w + pad * 2, bh = tam * 1.35;
  const [x0, y0] = conv(cx - bw / 2, cy + bh / 2);
  page.drawRectangle({ x: x0, y: y0, width: bw, height: bh, rotate: degrees(R), color: BLANCO, opacity: 0.92, borderColor: color, borderWidth: tam * 0.09 });
  const [tx, ty] = conv(cx - w / 2, cy + tam * 0.36);
  page.drawText(t, { x: tx, y: ty, size: tam, font, color: TINTA, rotate: degrees(R) });
}

/* bytes = PDF original; pdf = documento de PDF.js ya abierto; doc = sembrado; capas = { cctv:true, …, trazos:true } */
export async function exportarPdf({ bytes, pdf, doc, capas, meta }) {
  const out = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const font = await out.embedFont(StandardFonts.Helvetica);
  const fontB = await out.embedFont(StandardFonts.HelveticaBold);
  const visible = (it, esT) => capas[capaDe(it, esT)] !== false;
  const paginas = out.getPages();

  for (let i = 0; i < paginas.length; i++) {
    const nPag = i + 1;
    const eqs = doc.equipos.filter((e) => e.pag === nPag && visible(e, false));
    const trs = doc.trazos.filter((t) => t.pag === nPag && visible(t, true));
    if (!eqs.length && !trs.length) continue;
    const page = paginas[i];
    const vp = (await pdf.getPage(nPag)).getViewport({ scale: 1 });
    const W = vp.width, H = vp.height, R = vp.rotation || 0;
    const conv = (x, y) => vp.convertToPdfPoint(x, y);
    const convN = (p) => conv(p[0] * W, p[1] * H);
    const tam = tamBase(W, H) * (doc.tamIcono || 1), u = unidadTrazo(W, H);
    const ruta = (pts) => pts.map((p, k) => { const [X, Y] = convN(p); return (k ? 'L' : 'M') + X.toFixed(2) + ' ' + (-Y).toFixed(2); }).join('');

    /* trazos */
    for (const t of trs) {
      const r = ruta(t.pts), g = t.grosor || 2;
      if (t.tipo === 'ranura') {
        page.drawSvgPath(r, { x: 0, y: 0, borderColor: BLANCO, borderWidth: g * u * 1.0 + u * 1.6, borderOpacity: 0.9, borderLineCap: LineCapStyle.Round });
        page.drawSvgPath(r, { x: 0, y: 0, borderColor: hex(t.color || TRAZOS.ranura.color), borderWidth: g * u, borderDashArray: [g * u * 2.4, g * u * 1.4], borderLineCap: LineCapStyle.Butt });
      } else {
        page.drawSvgPath(r, { x: 0, y: 0, borderColor: hex(t.color || TRAZOS.canal.color), borderWidth: g * u * 2.2, borderOpacity: 0.38, borderLineCap: LineCapStyle.Round });
      }
    }
    /* conos de cámara */
    for (const e of eqs) {
      const def = EQ[e.tipo]; if (!def || !def.cono) continue;
      const [X, Y] = convN([e.x, e.y]);
      page.drawSvgPath(rutaCono(def.cono, 24 * 3.2), { x: X, y: Y, scale: tam / 24, rotate: degrees(R - (e.rot || 0)), color: hex(colorDe(e.tipo)), opacity: 0.14, borderColor: hex(colorDe(e.tipo)), borderOpacity: 0.45, borderWidth: 0.8 });
    }
    /* símbolos */
    for (const e of eqs) {
      const [X, Y] = convN([e.x, e.y]);
      const col = hex(colorDe(e.tipo));
      page.drawCircle({ x: X, y: Y, size: tam * 10.5 / 24, color: col, borderColor: BLANCO, borderWidth: tam * 1.3 / 24 });
      const def = EQ[e.tipo];
      if (def) page.drawSvgPath(def.g, { x: X, y: Y, scale: tam / 24, rotate: degrees(R - (e.rot || 0)), borderColor: BLANCO, borderWidth: 1.6, borderLineCap: LineCapStyle.Round });
    }
    /* etiquetas */
    const tt = tam * 0.4;
    for (const t of trs) {
      const [mx, my] = mitad(t.pts.map((p) => [p[0] * W, p[1] * H]));
      etiquetaPdf(page, fontB, conv, R, mx, my, etiquetaDe(t, true) + (t.nota ? ' · ' + t.nota : ''), tt * 0.9, hex(t.color || TRAZOS[t.tipo === 'ranura' ? 'ranura' : 'canal'].color));
    }
    for (const e of eqs) {
      etiquetaPdf(page, fontB, conv, R, e.x * W, e.y * H + tam * 0.62 + tt * 0.7, etiquetaDe(e, false), tt, hex(colorDe(e.tipo)));
    }
  }

  hojaResumen(out, font, fontB, doc, visible, meta || {});
  return out.save();
}

/* ── Hoja de Simbología y Resumen de Cantidades (carta vertical; sigue en otra hoja si no cabe) ── */
function hojaResumen(out, font, fontB, doc, visible, meta) {
  const PW = 612, PH = 792, M = 42;
  let page, y;
  const nueva = (cont) => {
    page = out.addPage([PW, PH]);
    page.drawRectangle({ x: 0, y: PH - 6, width: PW, height: 6, color: NARANJA });
    page.drawText(winAnsi('Simbología y Resumen de Cantidades' + (cont ? ' (continuación)' : '')), { x: M, y: PH - 44, size: 16, font: fontB, color: TINTA });
    const sub = [meta.idLev, meta.obra, meta.cliente].filter(Boolean).join(' · ');
    page.drawText(winAnsi(sub), { x: M, y: PH - 62, size: 9.5, font, color: GRIS, maxWidth: PW - 2 * M });
    page.drawText(winAnsi('Plano: ' + (meta.archivo || '') + '   ·   Generado: ' + (meta.fecha || '')), { x: M, y: PH - 76, size: 8.5, font, color: GRIS, maxWidth: PW - 2 * M });
    page.drawLine({ start: { x: M, y: PH - 86 }, end: { x: PW - M, y: PH - 86 }, thickness: 0.8, color: LINEA });
    y = PH - 106;
  };
  const sitio = (h) => { if (y - h < M + 20) nueva(true); };
  nueva(false);

  const eqs = doc.equipos.filter((e) => visible(e, false));
  const trs = doc.trazos.filter((t) => visible(t, true));
  const cuenta = {}; eqs.forEach((e) => { cuenta[e.tipo] = (cuenta[e.tipo] || 0) + 1; });

  /* encabezado de tabla */
  const col = { sim: M + 4, nom: M + 40, pre: PW - M - 150, cant: PW - M - 40 };
  const encabezado = () => {
    page.drawText(winAnsi('SÍMBOLO'), { x: col.sim - 4, y, size: 7.5, font: fontB, color: GRIS });
    page.drawText('EQUIPO', { x: col.nom, y, size: 7.5, font: fontB, color: GRIS });
    page.drawText('CLAVE', { x: col.pre, y, size: 7.5, font: fontB, color: GRIS });
    page.drawText('CANT.', { x: col.cant, y, size: 7.5, font: fontB, color: GRIS });
    y -= 8; page.drawLine({ start: { x: M, y }, end: { x: PW - M, y }, thickness: 0.6, color: LINEA }); y -= 16;
  };
  if (!eqs.length && !trs.length) {
    page.drawText(winAnsi('Este plano aún no tiene equipos ni trazos sembrados.'), { x: M, y, size: 10, font, color: GRIS });
    return;
  }
  encabezado();
  let total = 0;
  for (const d of DISCIPLINAS) {
    const tipos = EQUIPOS.filter((e) => e.disc === d.clave && cuenta[e.clave]);
    if (!tipos.length) continue;
    sitio(22 + tipos.length * 22);
    const c = hex(d.color);
    page.drawRectangle({ x: M, y: y - 4, width: 4, height: 13, color: c });
    const sub = tipos.reduce((s, e) => s + cuenta[e.clave], 0);
    page.drawText(winAnsi(d.nombre.toUpperCase()), { x: M + 10, y: y - 1, size: 9, font: fontB, color: c });
    page.drawText(String(sub), { x: col.cant, y: y - 1, size: 9, font: fontB, color: c });
    y -= 20;
    for (const e of tipos) {
      sitio(22);
      page.drawCircle({ x: col.sim + 8, y: y + 3, size: 8.5, color: c, borderColor: BLANCO, borderWidth: 1 });
      page.drawSvgPath(e.g, { x: col.sim + 8, y: y + 3, scale: 17 / 24, borderColor: BLANCO, borderWidth: 1.4, borderLineCap: LineCapStyle.Round });
      page.drawText(winAnsi(e.nombre), { x: col.nom, y, size: 9.5, font, color: TINTA });
      page.drawText(e.pre + '-##', { x: col.pre, y, size: 9, font, color: GRIS });
      page.drawText(String(cuenta[e.clave]), { x: col.cant, y, size: 10, font: fontB, color: TINTA });
      total += cuenta[e.clave];
      y -= 22;
    }
    y -= 4;
  }
  if (total) {
    sitio(26);
    page.drawLine({ start: { x: M, y: y + 10 }, end: { x: PW - M, y: y + 10 }, thickness: 0.6, color: LINEA });
    page.drawText('TOTAL DE EQUIPOS', { x: col.nom, y: y - 4, size: 9.5, font: fontB, color: TINTA });
    page.drawText(String(total), { x: col.cant, y: y - 4, size: 11, font: fontB, color: NARANJA });
    y -= 30;
  }
  /* trazos */
  for (const tipo of ['canal', 'ranura']) {
    const lista = trs.filter((t) => (t.tipo === 'ranura' ? 'ranura' : 'canal') === tipo);
    if (!lista.length) continue;
    const def = TRAZOS[tipo];
    sitio(30);
    if (tipo === 'ranura') {
      page.drawLine({ start: { x: col.sim - 4, y: y + 3 }, end: { x: col.sim + 22, y: y + 3 }, thickness: 4, color: BLANCO });
      page.drawLine({ start: { x: col.sim - 4, y: y + 3 }, end: { x: col.sim + 22, y: y + 3 }, thickness: 2.4, color: hex(def.color), dashArray: [5, 3] });
    } else {
      page.drawLine({ start: { x: col.sim - 2, y: y + 3 }, end: { x: col.sim + 20, y: y + 3 }, thickness: 7, color: hex(def.color), opacity: 0.38, lineCap: LineCapStyle.Round });
    }
    page.drawText(winAnsi(def.nombre), { x: col.nom, y, size: 9.5, font: fontB, color: TINTA });
    page.drawText(def.pre + '-##', { x: col.pre, y, size: 9, font, color: GRIS });
    page.drawText(String(lista.length), { x: col.cant, y, size: 10, font: fontB, color: TINTA });
    y -= 22;
  }
  /* notas técnicas */
  const notas = [...eqs.map((e) => ({ k: etiquetaDe(e, false), n: e.nota, pag: e.pag, nombre: EQ[e.tipo] ? EQ[e.tipo].nombre : '' })),
    ...trs.map((t) => ({ k: etiquetaDe(t, true), n: t.nota, pag: t.pag, nombre: (TRAZOS[t.tipo] || TRAZOS.canal).nombre }))].filter((x) => x.n);
  if (notas.length) {
    sitio(40); y -= 8;
    page.drawText(winAnsi('NOTAS TÉCNICAS / OBRA CIVIL'), { x: M, y, size: 9, font: fontB, color: GRIS });
    y -= 8; page.drawLine({ start: { x: M, y }, end: { x: PW - M, y }, thickness: 0.6, color: LINEA }); y -= 16;
    for (const x of notas) {
      const lineas = partir(winAnsi(x.n), font, 9, PW - M - (col.nom + 40));
      sitio(14 * lineas.length + 6);
      page.drawText(x.k, { x: M, y, size: 9, font: fontB, color: TINTA });
      page.drawText(winAnsi('pág. ' + x.pag), { x: M + 46, y, size: 7.5, font, color: GRIS });
      lineas.forEach((l, i) => page.drawText(l, { x: col.nom + 40, y: y - i * 13, size: 9, font, color: TINTA }));
      y -= 13 * lineas.length + 6;
    }
  }
}

function partir(t, font, tam, ancho) {
  const pal = t.split(' '), out = []; let l = '';
  for (const p of pal) { const c = l ? l + ' ' + p : p; if (font.widthOfTextAtSize(c, tam) > ancho && l) { out.push(l); l = p; } else l = c; }
  if (l) out.push(l);
  return out.length ? out : [''];
}
