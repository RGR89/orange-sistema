/* PDF.js para el sembrado (levantamientos-sembrado-v1).
   Se usa la versión "legacy" de pdfjs-dist: la normal pide funciones de JavaScript muy nuevas que Safari de iPads con
   iPadOS anterior no tiene. cMaps, fuentes estándar, wasm (JPEG 2000) e ICC los copia vite.config.js a /app/pdfjs/
   al compilar: los planos de AutoCAD suelen traer fuentes sin incrustar y sin eso salen sin texto. */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const BASE = (import.meta.env.BASE_URL || '/') + 'pdfjs/';

export function abrirPdf(url) {
  return pdfjs.getDocument({
    url,
    cMapUrl: BASE + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: BASE + 'standard_fonts/',
    wasmUrl: BASE + 'wasm/',
    iccUrl: BASE + 'iccs/',
    isEvalSupported: false,
    enableXfa: false,
  });
}

/* Píxeles máximos de un lienzo: Safari de iPad no dibuja lienzos de más de ~16.7 M de píxeles (y con varios se queda
   sin memoria), así que la hoja completa va a resolución limitada y el detalle se dibuja aparte solo para lo visible. */
export const MAX_PX_HOJA = 5000000;
