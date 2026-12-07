/* app-instalable-v1 — service worker mínimo: sin caché; sólo muestra un aviso si no hay conexión al abrir una página. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
const OFFLINE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin conexión</title>' +
  '<body style="font-family:system-ui,sans-serif;background:#FCF9E3;color:#1B1E1E;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:24px">' +
  '<div><img src="/icons/icon-192.png" width="96" height="96" alt=""><h2 style="margin:12px 0 6px">Sin conexión</h2><p style="color:#6b6f72;margin-bottom:16px">No se pudo llegar al servidor de Orange. Revisa tu internet e intenta de nuevo.</p>' +
  '<button onclick="location.reload()" style="background:#F98419;color:#fff;border:0;border-radius:10px;padding:10px 20px;font-size:16px">Reintentar</button></div></body>';
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
