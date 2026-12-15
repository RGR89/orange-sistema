/* ═══════════ Anotaciones de recorrido sobre el plano (proyectos-planos-v1) ═══════════
   Pines con nota y fotos de obra, y marcas rápidas (círculo, flecha, texto, tachado y resaltado) que se guardan en la misma
   capa del plano que el sembrado de equipos, con coordenadas 0 a 1 de la página (así no se mueven con el zoom).
   Solo se usan cuando el visor Sembrado se abre con una fuente que trae anotar:true (Proyectos › Planos). */

export const MARCAS = [
  { clave: 'circulo', nombre: 'Círculo', ayuda: 'Arrastra para encerrar una zona' },
  { clave: 'flecha', nombre: 'Flecha', ayuda: 'Arrastra desde la cola hasta la punta' },
  { clave: 'texto', nombre: 'Texto', ayuda: 'Toca donde va el texto' },
  { clave: 'tachado', nombre: 'Tachado', ayuda: 'Arrastra sobre lo que se cancela' },
  { clave: 'resaltado', nombre: 'Resaltado', ayuda: 'Arrastra sobre lo que se destaca' },
];
export const MARCA = Object.fromEntries(MARCAS.map((m) => [m.clave, m]));
export const COLORES_MARCA = ['#dc2626', '#F98419', '#2563eb', '#16a34a', '#7c3aed', '#111827'];
export const COLOR_RESALTADO = '#facc15';
export const COLOR_PIN = '#F98419';

export const etiquetaPin = (p) => 'P-' + String(p.num || 0).padStart(2, '0');
export function siguientePin(doc) {
  let max = 0; (doc.pines || []).forEach((p) => { if (p.num > max) max = p.num; });
  return max + 1;
}
/* Pin en una caja de 24: la punta en (0,0) y la cabeza (círculo r 8) centrada en (0,-15). */
export const RUTA_PIN = 'M0 0L-6.93 -11A8 8 0 1 1 6.93 -11Z';
export const PIN_CABEZA = -15;

/* Punta de flecha (en coordenadas de página): triángulo en p1 apuntando de p0 a p1 */
export function puntaFlecha(p0, p1, largo) {
  const a = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]), ab = 0.45;
  return [p1, [p1[0] - largo * Math.cos(a - ab), p1[1] - largo * Math.sin(a - ab)], [p1[0] - largo * Math.cos(a + ab), p1[1] - largo * Math.sin(a + ab)]];
}
/* Elipse dentro del rectángulo p0-p1 como polilínea (para el PDF; respeta páginas giradas al pasar por convertToPdfPoint) */
export function puntosElipse(p0, p1, n = 56) {
  const cx = (p0[0] + p1[0]) / 2, cy = (p0[1] + p1[1]) / 2, rx = Math.abs(p1[0] - p0[0]) / 2, ry = Math.abs(p1[1] - p0[1]) / 2;
  const out = [];
  for (let i = 0; i <= n; i++) { const t = (i / n) * Math.PI * 2; out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]); }
  return out;
}

/* Foto de cámara o galería → JPEG de máximo 2000 px (las del iPad pesan 3-6 MB y vienen en HEIC: Safari las entrega
   como JPEG al leerlas). Si el navegador no la puede leer, se manda tal cual (el servidor acepta JPG, PNG y WEBP). */
export async function reduceFoto(file, max = 2000, calidad = 0.82) {
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', calidad));
      cv.width = cv.height = 0;
      if (blob && blob.size) return blob;
    } finally { URL.revokeObjectURL(url); }
  } catch { /* se manda el original */ }
  return file;
}
