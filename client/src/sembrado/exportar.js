/* ═══════════ Sembrado en plano — PDF sembrado con pdf-lib (levantamientos-sembrado-v1) ═══════════
   Estampa sobre las páginas originales los trazos, conos de cámara, símbolos y etiquetas, y agrega al final la hoja
   «Simbología y Resumen de Cantidades». Las coordenadas guardadas (0 a 1 sobre la página como se ve) se pasan al
   espacio del PDF con el viewport de PDF.js (convertToPdfPoint), así respeta páginas giradas (/Rotate) y CropBox. */
import { PDFDocument, StandardFonts, rgb, degrees, LineCapStyle } from 'pdf-lib';
import { DISCIPLINAS, EQUIPOS, EQ, TRAZOS, colorDe, tamBase, unidadTrazo, etiquetaDe, rutaCono, capaDe } from './catalogo';
import { COLOR_PIN, COLOR_RESALTADO, etiquetaPin, puntaFlecha, puntosElipse } from './anotaciones';   /* proyectos-planos-v1 */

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
/* proyectos-planos-v1: doc puede traer pines y marcas (anotaciones de recorrido); leerFoto(nombre) → bytes de la foto
   para la hoja de anotaciones. Las capas 'pines' y 'marcas' ocultas tampoco salen. */
export async function exportarPdf({ bytes, pdf, doc, capas, meta, leerFoto }) {
  const out = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const font = await out.embedFont(StandardFonts.Helvetica);
  const fontB = await out.embedFont(StandardFonts.HelveticaBold);
  const visible = (it, esT) => capas[capaDe(it, esT)] !== false;
  const paginas = out.getPages();

  for (let i = 0; i < paginas.length; i++) {
    const nPag = i + 1;
    const eqs = doc.equipos.filter((e) => e.pag === nPag && visible(e, false));
    const trs = doc.trazos.filter((t) => t.pag === nPag && visible(t, true));
    const pns = capas.pines !== false ? (doc.pines || []).filter((p) => p.pag === nPag) : [];
    const mcs = capas.marcas !== false ? (doc.marcas || []).filter((m) => m.pag === nPag) : [];
    if (!eqs.length && !trs.length && !pns.length && !mcs.length) continue;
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
    /* marcas rápidas (proyectos-planos-v1) */
    for (const m of mcs) {
      const P = (m.pts || []).map((q) => [q[0] * W, q[1] * H]), col = hex(m.color || '#dc2626'), g = (m.grosor || 2.5) * u * 1.25;
      const rutaV = (pts) => pts.map((p, k) => { const [X, Y] = conv(p[0], p[1]); return (k ? 'L' : 'M') + X.toFixed(2) + ' ' + (-Y).toFixed(2); }).join('');
      if (m.tipo === 'texto' && P.length) {
        const tt = tam * 0.55, t = winAnsi(m.texto || ''); if (!t) continue;
        const w = fontB.widthOfTextAtSize(t, tt);
        const [x0, y0] = conv(P[0][0] - tt * 0.4, P[0][1] + tt * 0.4);
        page.drawRectangle({ x: x0, y: y0, width: w + tt * 0.8, height: tt * 1.45, rotate: degrees(R), color: BLANCO, opacity: 0.9, borderColor: col, borderWidth: tt * 0.08 });
        const [tx, ty] = conv(P[0][0], P[0][1]);
        page.drawText(t, { x: tx, y: ty, size: tt, font: fontB, color: col, rotate: degrees(R) });
        continue;
      }
      if (P.length < 2) continue;
      const [a, b] = P;
      if (m.tipo === 'circulo') page.drawSvgPath(rutaV(puntosElipse(a, b)), { x: 0, y: 0, borderColor: col, borderWidth: g, borderLineCap: LineCapStyle.Round });
      else if (m.tipo === 'flecha') {
        const largo = Math.max(g * 4.5, Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.35, tam * 0.9));
        const pf = puntaFlecha(a, b, largo);
        page.drawSvgPath(rutaV([a, [(pf[1][0] + pf[2][0]) / 2, (pf[1][1] + pf[2][1]) / 2]]), { x: 0, y: 0, borderColor: col, borderWidth: g, borderLineCap: LineCapStyle.Round });
        page.drawSvgPath(rutaV(pf) + 'Z', { x: 0, y: 0, color: col, borderColor: col, borderWidth: g * 0.4 });
      } else if (m.tipo === 'resaltado') page.drawSvgPath(rutaV([a, b]), { x: 0, y: 0, borderColor: hex(m.color || COLOR_RESALTADO), borderWidth: g * 4.5, borderOpacity: 0.42, borderLineCap: LineCapStyle.Butt });
      else page.drawSvgPath(rutaV([a, b]), { x: 0, y: 0, borderColor: col, borderWidth: g * 1.2, borderLineCap: LineCapStyle.Round });
    }
    /* pines: gota con el número (la punta marca el punto exacto) */
    for (const p of pns) {
      const k = tam * 1.15 / 24, X = p.x * W, Y = p.y * H;
      const gota = [[0, 0], [-6.93, -11]];
      for (let i = 0; i <= 24; i++) { const t = Math.PI * (210 - i * 240 / 24) / 180; gota.push([8 * Math.cos(t), -15 - 8 * Math.sin(t)]); }
      gota.push([6.93, -11]);
      const ruta = gota.map((q, i) => { const [x1, y1] = conv(X + q[0] * k, Y + q[1] * k); return (i ? 'L' : 'M') + x1.toFixed(2) + ' ' + (-y1).toFixed(2); }).join('') + 'Z';
      page.drawSvgPath(ruta, { x: 0, y: 0, color: hex(COLOR_PIN), borderColor: BLANCO, borderWidth: 1.4 * k });
      const t = String(p.num || ''), ts = 9 * k, w = fontB.widthOfTextAtSize(t, ts);
      const [tx, ty] = conv(X - w / 2, Y + (-15 + 3.2) * k);
      page.drawText(t, { x: tx, y: ty, size: ts, font: fontB, color: BLANCO, rotate: degrees(R) });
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

  if (capas.pines !== false && (doc.pines || []).length) await hojaRecorrido(out, font, fontB, doc, meta || {}, leerFoto);
  if (doc.equipos.length || doc.trazos.length || !(doc.pines || []).length) hojaResumen(out, font, fontB, doc, visible, meta || {});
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
    const sub = [meta.idLev || meta.ref, meta.obra, meta.cliente].filter(Boolean).join(' · ');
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

/* ── Hoja de Anotaciones de recorrido: cada pin con su nota, quién y cuándo, y sus fotos (proyectos-planos-v1) ── */
async function hojaRecorrido(out, font, fontB, doc, meta, leerFoto) {
  const PW = 612, PH = 792, M = 42;
  let page, y;
  const nueva = (cont) => {
    page = out.addPage([PW, PH]);
    page.drawRectangle({ x: 0, y: PH - 6, width: PW, height: 6, color: NARANJA });
    page.drawText(winAnsi('Anotaciones del recorrido' + (cont ? ' (continuación)' : '')), { x: M, y: PH - 44, size: 16, font: fontB, color: TINTA });
    page.drawText(winAnsi([meta.idLev || meta.ref, meta.obra, meta.cliente].filter(Boolean).join(' · ')), { x: M, y: PH - 62, size: 9.5, font, color: GRIS, maxWidth: PW - 2 * M });
    page.drawText(winAnsi('Plano: ' + (meta.archivo || '') + '   ·   Generado: ' + (meta.fecha || '')), { x: M, y: PH - 76, size: 8.5, font, color: GRIS, maxWidth: PW - 2 * M });
    page.drawLine({ start: { x: M, y: PH - 86 }, end: { x: PW - M, y: PH - 86 }, thickness: 0.8, color: LINEA });
    y = PH - 106;
  };
  const sitio = (h) => { if (y - h < M) nueva(true); };
  nueva(false);
  const pines = [...(doc.pines || [])].sort((a, b) => a.pag - b.pag || a.num - b.num);
  const cache = {};
  for (const p of pines) {
    const lineas = partir(winAnsi(p.nota || 'Sin nota'), font, 10, PW - 2 * M - 40);
    sitio(34 + lineas.length * 13);
    page.drawCircle({ x: M + 11, y: y - 2, size: 11, color: hex(COLOR_PIN) });
    const t = String(p.num || ''), w = fontB.widthOfTextAtSize(t, 10);
    page.drawText(t, { x: M + 11 - w / 2, y: y - 5.5, size: 10, font: fontB, color: BLANCO });
    page.drawText(winAnsi(etiquetaPin(p) + '  ·  pág. ' + p.pag + (p.por ? '  ·  ' + p.por : '') + (p.fecha ? '  ·  ' + p.fecha : '')), { x: M + 32, y: y + 2, size: 8.5, font, color: GRIS });
    lineas.forEach((l, i) => page.drawText(l, { x: M + 32, y: y - 12 - i * 13, size: 10, font: i === 0 ? fontB : font, color: TINTA }));
    y -= 22 + lineas.length * 13;
    const fotos = (p.fotos || []).filter(Boolean);
    if (fotos.length && leerFoto) {
      const FW = 162, FH = 122, G = 10;
      let col = 0;
      for (const f of fotos) {
        if (col === 0) sitio(FH + 8);
        let img = cache[f];
        if (img === undefined) {
          try {
            const b = await leerFoto(f), u8 = new Uint8Array(b);
            img = u8[0] === 0xFF && u8[1] === 0xD8 ? await out.embedJpg(u8) : u8[0] === 0x89 && u8[1] === 0x50 ? await out.embedPng(u8) : null;
          } catch { img = null; }
          cache[f] = img;
        }
        const x = M + 32 + col * (FW + G);
        if (img) {
          const k = Math.min(FW / img.width, FH / img.height), iw = img.width * k, ih = img.height * k;
          page.drawRectangle({ x, y: y - FH, width: FW, height: FH, color: rgb(0.96, 0.97, 0.98), borderColor: LINEA, borderWidth: 0.6 });
          page.drawImage(img, { x: x + (FW - iw) / 2, y: y - FH + (FH - ih) / 2, width: iw, height: ih });
        } else {
          page.drawRectangle({ x, y: y - FH, width: FW, height: FH, borderColor: LINEA, borderWidth: 0.6 });
          page.drawText(winAnsi('(foto no disponible)'), { x: x + 10, y: y - FH / 2, size: 8, font, color: GRIS });
        }
        col++;
        if (col === 3) { col = 0; y -= FH + G; }
      }
      if (col) y -= FH + G;
    }
    y -= 8;
    page.drawLine({ start: { x: M, y: y + 4 }, end: { x: PW - M, y: y + 4 }, thickness: 0.4, color: LINEA });
    y -= 10;
  }
}
