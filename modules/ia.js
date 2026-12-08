/* modules/ia.js — IA: transcripción de voz a reporte (Groq/Gemini)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */

module.exports = function cargar(ctx) {
  const { app } = ctx;

  /* ═══════ IA: transcripción de voz -> reporte estructurado (Gemini) ═══════ */
  const GEMINI_MODEL = 'gemini-3.6-flash';

  /* Endpoint para que el navegador llame DIRECTO a Gemini (sin pasar por Cloudflare).
     Solo devuelve la llave y el modelo actual — el audio nunca toca este servidor. */

  /* ia-resiliente-v1 */
  const _sleep = ms => new Promise(r => setTimeout(r, ms));
  const GROQ_BASE = process.env.GROQ_BASE || 'https://api.groq.com/openai/v1';
  const GEMINI_BASE = process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta';
  const _lista = (env, def) => String(process.env[env] || def).split(',').map(x => x.trim()).filter(Boolean);
  async function _fetchReintenta(url, opts, intentos) {
    let ult = null;
    for (let k = 0; k < (intentos || 3); k++) {
      try {
        const r = await fetch(url, opts);
        if (r.status !== 429 && r.status < 500) return r;
        ult = r;
        const ra = parseFloat(r.headers.get('retry-after'));
        await _sleep(Math.min(isNaN(ra) ? 700 * (k + 1) : ra * 1000, 3000));
      } catch (e) { ult = null; await _sleep(700 * (k + 1)); }
    }
    return ult;
  }
  function _promptReporte(dictado) {
    return [
      'Eres redactor técnico de Orange Domotics (CCTV, redes, domótica, control de acceso, electricidad y TI).',
      'Convierte el dictado del técnico en viñetas del trabajo realizado.',
      'Reglas:',
      '- Español de México, tercera persona, verbos en pasado ("Se instaló", "Se configuró").',
      '- Una viñeta por acción, empezando con "- ".',
      '- Usa solo lo que dice el dictado. No inventes marcas, cantidades ni resultados.',
      '- Corrige muletillas y errores de dictado, pero respeta nombres de equipos y modelos.',
      '- Responde únicamente con las viñetas.',
      '',
      'Ejemplo:',
      'Dictado: "cambié dos cámaras en la entrada reconfiguré el grabador y probé la grabación"',
      'Respuesta:',
      '- Se sustituyeron dos cámaras en el acceso principal.',
      '- Se reconfiguró el grabador.',
      '- Se verificó el funcionamiento de la grabación.',
      '',
      'Dictado: "' + dictado + '"',
      'Respuesta:'
    ].join('\n');
  }
  function _soloViñetas(t) {
    t = String(t || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const l = t.split(/\r?\n/).map(x => x.trim()).filter(x => /^[-•*]\s+\S/.test(x)).map(x => '- ' + x.replace(/^[-•*]\s+/, ''));
    return l.join('\n');
  }
  async function _transcribe(KEY, audioBuffer, mime) {
    const ext = (mime || '').includes('mp4') || (mime || '').includes('m4a') ? 'm4a' : 'webm';
    for (const modelo of _lista('IA_MODELOS_VOZ', 'whisper-large-v3,whisper-large-v3-turbo')) {
      const boundary = '----FormBoundary' + Date.now().toString(16) + Math.random().toString(16).slice(2);
      const nl = '\r\n';
      const head = Buffer.from('--' + boundary + nl + 'Content-Disposition: form-data; name="file"; filename="audio.' + ext + '"' + nl + 'Content-Type: ' + (mime || 'audio/mp4') + nl + nl);
      const campo = (n, v) => '--' + boundary + nl + 'Content-Disposition: form-data; name="' + n + '"' + nl + nl + v + nl;
      const tail = Buffer.from(nl + campo('model', modelo) + campo('language', 'es') + campo('response_format', 'text') + '--' + boundary + '--' + nl);
      const body = Buffer.concat([head, audioBuffer, tail]);
      const r = await _fetchReintenta(GROQ_BASE + '/audio/transcriptions', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'multipart/form-data; boundary=' + boundary, 'Content-Length': String(body.length) },
        body: body
      }, 2);
      if (r && r.ok) { const t = (await r.text()).trim(); if (t) { console.log('[IA] voz con', modelo); return t; } }
      console.error('[IA] voz falló con', modelo, r ? r.status : 'sin respuesta');
    }
    return null;
  }
  async function _redacta(KEY, transcripcion) {
    const prompt = _promptReporte(transcripcion);
    for (const modelo of _lista('IA_MODELOS_TEXTO', 'openai/gpt-oss-20b,llama-3.3-70b-versatile,llama-3.1-8b-instant')) {
      try {
        const r = await _fetchReintenta(GROQ_BASE + '/chat/completions', {
          method: 'POST', headers: { 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: modelo, messages: [{ role: 'user', content: prompt }], temperature: 0.2, max_tokens: 800 })
        }, 3);
        if (r && r.ok) {
          const d = await r.json();
          const txt = _soloViñetas(((d.choices || [])[0] || {}).message && d.choices[0].message.content);
          if (txt) { console.log('[IA] texto con', modelo); return txt; }
          console.error('[IA] respuesta sin viñetas con', modelo);
        } else console.error('[IA] texto falló con', modelo, r ? r.status : 'sin respuesta');
      } catch (e) { console.error('[IA] texto excepción con', modelo, e.message); }
    }
    if (process.env.GEMINI_API_KEY) {
      try {
        const r = await _fetchReintenta(GEMINI_BASE + '/models/' + (process.env.GEMINI_MODELO_TEXTO || GEMINI_MODEL) + ':generateContent?key=' + encodeURIComponent(process.env.GEMINI_API_KEY), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } })
        }, 2);
        if (r && r.ok) {
          const d = await r.json();
          const txt = _soloViñetas((((d.candidates || [])[0] || {}).content || {}).parts && d.candidates[0].content.parts.map(p => p.text || '').join('\n'));
          if (txt) { console.log('[IA] texto con Gemini'); return txt; }
        } else console.error('[IA] Gemini falló', r ? r.status : 'sin respuesta');
      } catch (e) { console.error('[IA] Gemini excepción', e.message); }
    }
    return '';
  }
  app.post('/ia/transcribir-reporte', async (req, res) => {
    try {
      const KEY = process.env.GROQ_API_KEY;
      if (!KEY) return res.status(500).json({ error: 'Falta GROQ_API_KEY en el .env.' });
      const { audio, mime } = req.body || {};
      if (!audio) return res.status(400).json({ error: 'No llegó audio.' });
      const transcripcion = await _transcribe(KEY, Buffer.from(audio, 'base64'), mime);
      if (transcripcion === null) return res.status(502).json({ error: 'El servicio de voz está saturado. Intenta de nuevo en unos segundos.' });
      console.log('[IA] transcripcion:', transcripcion.slice(0, 100));
      if (!transcripcion) return res.json({ descripcion: '', materiales: [] });
      let descripcion = await _redacta(KEY, transcripcion);
      if (!descripcion) {
        const oraciones = transcripcion.split(/(?<=[.!?])\s+/).map(x => x.trim()).filter(x => x.length > 2);
        descripcion = oraciones.length ? oraciones.map(x => '- ' + x.charAt(0).toUpperCase() + x.slice(1)).join('\n') : '- ' + transcripcion;
      }
      res.json({ descripcion, materiales: [] });
    } catch (e) {
      console.error('IA transcribir error:', e);
      res.status(500).json({ error: e.message });
    }
  });
};
