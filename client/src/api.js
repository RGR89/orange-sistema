const TOKEN_KEY = 'od_token';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

export function setToken(token) {
  const t = token || '';
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {}
  try {
    const seg = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = t
      ? `od_token=${encodeURIComponent(t)}; path=/; SameSite=Lax${seg}`
      : `od_token=; path=/; max-age=0; SameSite=Lax${seg}`;
  } catch {}
}

export function urlConToken(u) {
  try {
    if (typeof u !== 'string' || !u) return u;
    const tok = getToken();
    if (!tok) return u;
    const a = new URL(u, location.href);
    if (a.origin !== location.origin) return u;
    if (!/^\/(descargar|pdfs)\//.test(a.pathname)) return u;
    if (/^\/descargar\/(factura|factura-cobranza)\//.test(a.pathname)) return u;
    if (a.searchParams.has('t')) return u;
    a.searchParams.set('t', tok);
    return /^[a-z]+:/i.test(u) ? a.href : (a.pathname + a.search + a.hash);
  } catch {
    return u;
  }
}

export async function api(fn, ...args) {
  const res = await fetch(`/api/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const data = await res.json();
  if (data && data.__error) throw new Error(data.__error);
  if (data && typeof data.url === 'string') data.url = urlConToken(data.url);
  return data;
}
