/* ═══════════ Sembrado en plano — catálogo de equipos (levantamientos-sembrado-v1) ═══════════
   Disciplinas con su color y equipos con su prefijo de numeración (CAM-01, NOD-01…).
   g = trazos del pictograma en una caja de 24 (de -12 a 12, centro en 0,0), en blanco sobre el círculo de color.
   Los mismos trazos los usa la pantalla (SVG) y el PDF exportado (pdf-lib drawSvgPath), así que solo llevan
   M, L, H, V, Z y arcos A, y la rotación siempre es alrededor del centro.
   cono = ángulo de visión (grados) que se dibuja delante del equipo (cámaras); rot 0 = mirando a la derecha. */

export const DISCIPLINAS = [
  { clave: 'cctv', nombre: 'CCTV', color: '#2563eb' },
  { clave: 'acceso', nombre: 'Control de Acceso', color: '#7c3aed' },
  { clave: 'redes', nombre: 'Redes y Wi-Fi', color: '#16a34a' },
  { clave: 'incendio', nombre: 'Detección de Incendio', color: '#dc2626' },
  { clave: 'electrico', nombre: 'Infraestructura y Eléctrico', color: '#d97706' },
  { clave: 'domotica', nombre: 'Domótica y VoIP', color: '#0891b2' },
];

const C = (cx, cy, r) => `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}`;

export const EQUIPOS = [
  /* CCTV */
  { clave: 'cam_bala', nombre: 'Cámara Bala', disc: 'cctv', pre: 'CAM', cono: 60, g: 'M-6.5 -3H2.5V3H-6.5Z M2.5 -1.5L7 -3.5V3.5L2.5 1.5 M-4 3V6' },
  { clave: 'cam_domo', nombre: 'Cámara Domo', disc: 'cctv', pre: 'DOM', cono: 90, g: 'M-6.5 -1.5H6.5 M-5.5 -1.5A5.5 5.5 0 0 0 5.5 -1.5 M2 1.5L4.5 2.5' },
  { clave: 'cam_ptz', nombre: 'PTZ', disc: 'cctv', pre: 'PTZ', g: 'M-6 -4.5H6 M-4.5 -4.5A4.5 4.5 0 0 0 4.5 -4.5 M-7.5 3.5H7.5 M-7.5 3.5L-5.5 1.8 M-7.5 3.5L-5.5 5.2 M7.5 3.5L5.5 1.8 M7.5 3.5L5.5 5.2' },
  { clave: 'cam_lpr', nombre: 'LPR / Placas', disc: 'cctv', pre: 'LPR', cono: 40, g: 'M-7 -4H7V4H-7Z M-4.5 -1V1 M-2 -1V1 M1 -1V1 M3.5 -1V1' },
  /* Control de acceso */
  { clave: 'lectora', nombre: 'Lectora / Facial', disc: 'acceso', pre: 'LEC', g: 'M-4.5 -7H4.5V7H-4.5Z M-2.2 -4.5H2.2 M-2.2 -2.3H2.2 ' + C(0, 3, 1.7) },
  { clave: 'boton_salida', nombre: 'Botonera / Botón de salida', disc: 'acceso', pre: 'BOT', g: 'M-5.5 -5.5H5.5V5.5H-5.5Z ' + C(0, 0, 2.6) },
  { clave: 'chapa', nombre: 'Chapa / Electroimán', disc: 'acceso', pre: 'CHP', g: 'M-5 -1H5V6H-5Z M-3 -1V-3.5A3 3 0 0 1 3 -3.5V-1 M0 1.8V3.6' },
  { clave: 'barrera', nombre: 'Barrera vehicular', disc: 'acceso', pre: 'BAR', g: 'M-6 6.5V-3 M-8 6.5H-4 M-6 -2.5H7.5 M-2 -2.5L-0.5 -1 M1.5 -2.5L3 -1 M5 -2.5L6.5 -1' },
  { clave: 'torniquete', nombre: 'Torniquete', disc: 'acceso', pre: 'TOR', g: 'M-6.5 6.5H6.5 M0 6.5V0 M0 0L6 -3.5 M0 0L-6 -3.5 M0 0V-7' },
  /* Redes y Wi-Fi */
  { clave: 'nodo', nombre: 'Nodo / Servicio de red (PC)', disc: 'redes', pre: 'NOD', g: 'M-7 -6H7V3H-7Z M-3 7H3 M0 3V7' },
  { clave: 'ap', nombre: 'Access Point (AP)', disc: 'redes', pre: 'AP', g: 'M-7 -1A10 10 0 0 1 7 -1 M-4.5 2A6.2 6.2 0 0 1 4.5 2 M-2 5A2.8 2.8 0 0 1 2 5' },
  { clave: 'switch', nombre: 'Switch', disc: 'redes', pre: 'SW', g: 'M-7.5 -3.5H7.5V3.5H-7.5Z M-4.8 0H-4 M-1.6 0H-0.8 M1.6 0H2.4 M4.4 0H5.2' },
  { clave: 'antena_ptp', nombre: 'Antena Enlace (PtP)', disc: 'redes', pre: 'PTP', g: 'M0 -1V7 M-4 7L0 -1L4 7 M-4 -4.5A5.6 5.6 0 0 1 4 -4.5 M-6.6 -7A9.3 9.3 0 0 1 6.6 -7' },
  /* Detección de incendio */
  { clave: 'panel_incendio', nombre: 'Panel de incendio', disc: 'incendio', pre: 'PNL', g: 'M-6.5 -6.5H6.5V6.5H-6.5Z M-3.5 -3.5H3.5 M-3.5 -0.5H3.5 M-3.5 2.5H0.5' },
  { clave: 'humo', nombre: 'Detector de humo', disc: 'incendio', pre: 'HUM', g: C(0, 0, 6.5) + ' ' + C(0, 0, 2.6) },
  { clave: 'termico', nombre: 'Detector térmico', disc: 'incendio', pre: 'TER', g: C(0, 0, 6.5) + ' M-3 -2.8H3 M0 -2.8V3.6' },
  { clave: 'estacion_manual', nombre: 'Estación manual', disc: 'incendio', pre: 'EM', g: 'M-5 -6.5H5V6.5H-5Z M-2 -3H2V0.5H-2Z M0 0.5V3.8' },
  { clave: 'sirena', nombre: 'Sirena / Estrobo', disc: 'incendio', pre: 'SIR', g: 'M-6.5 -3H-3L2.5 -7V7L-3 3H-6.5Z M5 -3L7.5 -4.5 M5.3 0H8 M5 3L7.5 4.5' },
  { clave: 'modulo', nombre: 'Módulo de control/monitoreo', disc: 'incendio', pre: 'MOD', g: 'M-6 -4.5H6V4.5H-6Z M-3 -4.5V-7 M3 -4.5V-7 M-3 4.5V7 M3 4.5V7 M-2.5 0H2.5' },
  /* Infraestructura y eléctrico */
  { clave: 'site', nombre: 'Site Principal / Rack', disc: 'electrico', pre: 'SITE', g: 'M-5 -7.5H5V7.5H-5Z M-5 -2.5H5 M-5 2.5H5 M-3 -5H-1.5 M-3 0H-1.5 M-3 5H-1.5' },
  { clave: 'gabinete', nombre: 'Gabinete secundario', disc: 'electrico', pre: 'GAB', g: 'M-6.5 -5H6.5V5H-6.5Z M-6.5 0H6.5 M-4.5 -2.5H-3 M-4.5 2.5H-3' },
  { clave: 'contacto', nombre: 'Contacto eléctrico', disc: 'electrico', pre: 'CTO', g: C(0, 0, 6.5) + ' M-2.6 -3V0 M2.6 -3V0 M0 2.5V4' },
  { clave: 'ups', nombre: 'UPS / Energía', disc: 'electrico', pre: 'UPS', g: 'M-7.5 -4H5V4H-7.5Z M5 -1.6H7.2V1.6H5 M-0.5 -3L-3 0.5H0L-2 3.2' },
  /* Domótica y VoIP */
  { clave: 'keypad', nombre: 'Keypad / Dimmer', disc: 'domotica', pre: 'KP', g: 'M-5 -7H5V7H-5Z M-2.6 -4H-1.8 M-0.4 -4H0.4 M1.8 -4H2.6 M-2.6 -1H-1.8 M-0.4 -1H0.4 M1.8 -1H2.6 M-2.6 3H2.6' },
  { clave: 'pir', nombre: 'Sensor de movimiento', disc: 'domotica', pre: 'PIR', g: C(0, 0, 1.6) + ' M-4 -4A5.7 5.7 0 0 0 -4 4 M4 -4A5.7 5.7 0 0 1 4 4 M-6.6 -6.6A9.3 9.3 0 0 0 -6.6 6.6 M6.6 -6.6A9.3 9.3 0 0 1 6.6 6.6' },
  { clave: 'portero', nombre: 'Video Portero / Intercom', disc: 'domotica', pre: 'VP', g: 'M-5 -7.5H5V7.5H-5Z M-3 -5.5H3V0H-3Z M-2.2 3.5H2.2 M-2.2 5.3H2.2' },
];

/* Trazos: canalización (sombreado translúcido) y ranura de obra civil (línea punteada destacada). */
export const TRAZOS = {
  canal: { nombre: 'Canalización / Cableado', pre: 'CAN', color: '#f97316' },
  ranura: { nombre: 'Ranura de obra civil', pre: 'RAN', color: '#78350f' },
};
/* Colores que se pueden elegir para la canalización (el de cada disciplina + gris) */
export const COLORES_CANAL = ['#f97316', '#2563eb', '#7c3aed', '#16a34a', '#dc2626', '#d97706', '#0891b2', '#475569'];

export const DISC = Object.fromEntries(DISCIPLINAS.map((d) => [d.clave, d]));
export const EQ = Object.fromEntries(EQUIPOS.map((e) => [e.clave, e]));
export const colorDe = (tipo) => (EQ[tipo] ? DISC[EQ[tipo].disc].color : '#64748b');

/* Tamaños en unidades de la página (puntos PDF a escala 1), proporcionales al lado menor: el sembrado se ve igual
   en pantalla y en el PDF exportado, en una hoja carta o en un plano A0. */
export const tamBase = (W, H) => Math.max(8, Math.min(W, H) * 0.024);
export const unidadTrazo = (W, H) => Math.max(0.5, Math.min(W, H) * 0.0016);

export const etiqueta = (pre, num) => pre + '-' + String(num || 0).padStart(2, '0');
export function etiquetaDe(item, esTrazo) {
  const pre = esTrazo ? (TRAZOS[item.tipo] || TRAZOS.canal).pre : (EQ[item.tipo] ? EQ[item.tipo].pre : 'EQ');
  return etiqueta(pre, item.num);
}
/* Siguiente número para un prefijo (no se reutilizan huecos: CAM-03 sigue siendo CAM-03 aunque se borre CAM-02). */
export function siguienteNum(doc, pre, esTrazo) {
  let max = 0;
  if (esTrazo) doc.trazos.forEach((t) => { if ((TRAZOS[t.tipo] || TRAZOS.canal).pre === pre && t.num > max) max = t.num; });
  else doc.equipos.forEach((e) => { if (EQ[e.tipo] && EQ[e.tipo].pre === pre && e.num > max) max = e.num; });
  return max + 1;
}
/* Renumera 1..n por prefijo, de arriba a abajo y de izquierda a derecha por página. */
export function renumerar(doc) {
  const orden = (a, b) => a.pag - b.pag || (a.y0 - b.y0) || (a.x0 - b.x0);
  const cuenta = {};
  const eqs = doc.equipos.map((e) => ({ e, pag: e.pag, y0: Math.round(e.y * 40), x0: e.x })).sort(orden)
    .map(({ e }) => { const pre = EQ[e.tipo] ? EQ[e.tipo].pre : 'EQ'; cuenta[pre] = (cuenta[pre] || 0) + 1; return { ...e, num: cuenta[pre] }; });
  const trs = doc.trazos.map((t) => ({ t, pag: t.pag, y0: Math.round(t.pts[0][1] * 40), x0: t.pts[0][0] })).sort(orden)
    .map(({ t }) => { const pre = (TRAZOS[t.tipo] || TRAZOS.canal).pre; cuenta[pre] = (cuenta[pre] || 0) + 1; return { ...t, num: cuenta[pre] }; });
  return { ...doc, equipos: eqs, trazos: trs };
}

/* Cono de visión en la caja de 24 (radio en unidades de la caja). */
export function rutaCono(grados, radio) {
  const a = (grados / 2) * Math.PI / 180;
  const x = (radio * Math.cos(a)).toFixed(2), y = (radio * Math.sin(a)).toFixed(2);
  return `M0 0L${x} ${-y}A${radio} ${radio} 0 0 1 ${x} ${y}Z`;
}

export const capaDe = (item, esTrazo) => (esTrazo ? 'trazos' : (EQ[item.tipo] ? EQ[item.tipo].disc : 'cctv'));
export const docVacio = () => ({ v: 1, tamIcono: 1, equipos: [], trazos: [] });
export const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
