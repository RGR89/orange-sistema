/* modules/ia.js — IA: dictado por voz -> reporte técnico en viñetas
   fase2-modulos-v1: extraído de server.js. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse).

   ia-voz-contexto-v1 (10/12/2026):
   - POST /ia/transcribir-reporte recibe { audio, mime, borradorTexto?, contexto? }.
     contexto = { cliente, proyecto, tipoTrabajo, materiales[], descripcionActual }.
   - Motor principal: Gemini, en un solo paso (audio inline_data + prompt técnico + contexto -> viñetas).
     Modelo: GEMINI_MODELO_VOZ || GEMINI_MODELO_TEXTO || 'gemini-2.5-flash'.
   - Respaldo automático: Groq (Whisper con vocabulario técnico + materiales, luego redacción con contexto).
   - Plan B final: la transcripción (o el borrador del navegador) en viñetas limpias; el dictado nunca se pierde.
   - Cada fetch lleva AbortSignal.timeout (IA_TIMEOUT_MS, 18 s): un proveedor lento brinca al respaldo. */

module.exports = function cargar(ctx) {
  const { app } = ctx;

  const GEMINI_MODEL = 'gemini-3.6-flash';            /* modelo de texto de respaldo dentro de _redacta */
  const GEMINI_MODELO_VOZ = () => process.env.GEMINI_MODELO_VOZ || process.env.GEMINI_MODELO_TEXTO || 'gemini-2.5-flash';

  /* ia-resiliente-v1 */
  const _sleep = ms => new Promise(r => setTimeout(r, ms));
  const GROQ_BASE = process.env.GROQ_BASE || 'https://api.groq.com/openai/v1';
  const GEMINI_BASE = process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta';
  const _lista = (env, def) => String(process.env[env] || def).split(',').map(x => x.trim()).filter(Boolean);
  const TIMEOUT_MS = () => parseInt(process.env.IA_TIMEOUT_MS, 10) || 18000;

  /* Reintenta 429/5xx y errores de red. Un timeout NO se reintenta con el mismo proveedor:
     se regresa null para que el que llama brinque al respaldo. */
  async function _fetchReintenta(url, opts, intentos) {
    let ult = null;
    for (let k = 0; k < (intentos || 3); k++) {
      try {
        const r = await fetch(url, Object.assign({}, opts, { signal: AbortSignal.timeout(TIMEOUT_MS()) }));
        if (r.status !== 429 && r.status < 500) return r;
        ult = r;
        const ra = parseFloat(r.headers.get('retry-after'));
        await _sleep(Math.min(isNaN(ra) ? 700 * (k + 1) : ra * 1000, 3000));
      } catch (e) {
        ult = null;
        if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
          console.error('[IA] timeout de', TIMEOUT_MS(), 'ms con', String(url).split('?')[0].split('/').slice(-2).join('/'));
          return null;
        }
        await _sleep(700 * (k + 1));
      }
    }
    return ult;
  }

  /* ═══════ Contexto de la visita ═══════ */
  const VOCABULARIO = 'Dahua, Hikvision, VIVOTEK, ZKTeco, Control4, Crestron, Ubiquiti, UniFi, Grandstream, Yealink, ' +
    'NVR, DVR, PoE, UTP, Cat6, VLAN, SIP, IP, rack, patch panel, switch, access point, router, firewall, ' +
    'cámara bala, cámara domo, PTZ, lectora, chapa magnética, botón de salida, conmutador, extensión, UPS, ' +
    'centro de carga, interruptor termomagnético, canaleta, tubería conduit, registro, fibra óptica';
  const _txt = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  function _limpiaCtx(c) {
    c = c && typeof c === 'object' ? c : {};
    const mats = (Array.isArray(c.materiales) ? c.materiales : []).map(m => _txt(m, 90)).filter(Boolean).slice(0, 15);
    return {
      cliente: _txt(c.cliente, 120), proyecto: _txt(c.proyecto, 160), tipoTrabajo: _txt(c.tipoTrabajo, 40),
      materiales: mats,
      descripcionActual: String(c.descripcionActual == null ? '' : c.descripcionActual).trim().slice(0, 4000)
    };
  }

  /* Prompt técnico. modo 'audio': Gemini escucha el audio adjunto; modo 'texto': redacta una transcripción. */
  function _promptReporte(dictado, cx, modo, borrador) {
    cx = cx || _limpiaCtx(null);
    const L = [
      'Eres redactor técnico de Orange Domotics, integrador de CCTV, redes, domótica, control de acceso, telefonía, electricidad y TI.',
      modo === 'audio'
        ? 'Escucha el audio adjunto: es el dictado de un técnico al terminar su visita. Conviértelo en el reporte del trabajo realizado.'
        : 'Convierte el dictado del técnico en el reporte del trabajo realizado.',
      '',
      'Reglas estrictas:',
      '- Español de México, tercera persona, verbos en pasado ("Se instaló", "Se configuró", "Se verificó", "Se sustituyó").',
      '- Una viñeta por actividad, cada una empezando con "- ". Agrupa u ordena las viñetas por trabajo o área, en el orden en que se hicieron.',
      '- Tono técnico profesional, claro y breve. Corrige muletillas, repeticiones y errores de dictado.',
      '- NO inventes trabajos, cantidades, marcas, modelos ni resultados que el técnico no haya dicho.',
      '- El contexto de abajo sirve solo para escribir bien nombres de clientes, marcas y equipos; no es trabajo realizado. No agregues una actividad solo porque un material aparece en la lista.',
      '- Escribe correctamente marcas y términos técnicos: ' + VOCABULARIO + '.',
      '- Responde únicamente con las viñetas, sin títulos, saludos ni comentarios.',
      '- Si el dictado no describe ningún trabajo nuevo (silencio, ruido o solo repite lo ya escrito), responde exactamente: SIN_CONTENIDO'
    ];
    const datos = [];
    if (cx.cliente) datos.push('- Cliente: ' + cx.cliente);
    if (cx.proyecto) datos.push('- Proyecto: ' + cx.proyecto);
    if (cx.tipoTrabajo) datos.push('- Tipo de trabajo: ' + cx.tipoTrabajo);
    if (cx.materiales.length) datos.push('- Materiales del proyecto o agregados al reporte: ' + cx.materiales.join('; '));
    if (datos.length) L.push('', 'Contexto de la visita:', ...datos);
    if (cx.descripcionActual) {
      L.push('', 'Esto YA está escrito en el reporte. No lo repitas: redacta únicamente las viñetas nuevas.',
        '"""', cx.descripcionActual, '"""');
    }
    L.push('', 'Ejemplo:',
      'Dictado: "cambié dos cámaras dahua en la entrada eh reconfiguré el grabador y probé la grabación"',
      'Respuesta:',
      '- Se sustituyeron dos cámaras Dahua en el acceso principal.',
      '- Se reconfiguró el grabador (NVR).',
      '- Se verificó el funcionamiento de la grabación.');
    if (modo === 'audio') {
      if (borrador) L.push('', 'Transcripción preliminar del navegador (puede tener errores; manda lo que se oye en el audio):', '"' + borrador + '"');
      L.push('', 'Respuesta:');
    } else {
      L.push('', 'Dictado: "' + dictado + '"', 'Respuesta:');
    }
    return L.join('\n');
  }

  /* Pista para Whisper (Groq): vocabulario + materiales. Whisper acepta ~224 tokens: se corta a 700 caracteres. */
  function _promptWhisper(cx) {
    let p = 'Reporte técnico de Orange Domotics. ' + VOCABULARIO + '.';
    if (cx && cx.materiales.length) p += ' Materiales: ' + cx.materiales.join(', ') + '.';
    return p.slice(0, 700);
  }

  function _soloViñetas(t) {
    t = String(t || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const l = t.split(/\r?\n/).map(x => x.trim()).filter(x => /^[-•*]\s+\S/.test(x)).map(x => '- ' + x.replace(/^[-•*]\s+/, '').replace(/\*\*/g, ''));
    return l.join('\n');
  }
  const _sinContenido = t => /^\s*SIN_CONTENIDO\s*\.?\s*$/i.test(String(t || '').replace(/<think>[\s\S]*?<\/think>/gi, ''));

  /* Quita viñetas que ya están escritas en el reporte (por si la IA las repite). */
  const _norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^[-•*\s]+/, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  function _sinRepetir(viñetas, actual) {
    if (!actual || !viñetas) return viñetas;
    const ya = new Set(String(actual).split(/\r?\n/).map(_norm).filter(Boolean));
    return viñetas.split('\n').filter(l => !ya.has(_norm(l))).join('\n');
  }

  /* Plan B final: oraciones -> viñetas limpias */
  function _viñetasPlanas(texto) {
    const t = String(texto || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    const oraciones = t.split(/(?<=[.!?])\s+/).map(x => x.replace(/^[-•*]\s*/, '').trim()).filter(x => x.length > 2);
    return (oraciones.length ? oraciones : [t]).map(x => '- ' + x.charAt(0).toUpperCase() + x.slice(1)).join('\n');
  }

  /* ═══════ Gemini: audio + contexto -> viñetas en un solo paso ═══════
     Devuelve { texto } (texto '' = SIN_CONTENIDO) o null si falló. */
  async function _geminiVoz(audioB64, mime, cx, borrador) {
    const modelo = GEMINI_MODELO_VOZ();
    const mt = String(mime || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    try {
      const r = await _fetchReintenta(GEMINI_BASE + '/models/' + encodeURIComponent(modelo) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: _promptReporte('', cx, 'audio', borrador) }, { inline_data: { mime_type: mt, data: audioB64 } }] }],
          generationConfig: { temperature: 0.2 }
        })
      }, 2);
      if (!r) { console.error('[IA] Gemini voz sin respuesta con', modelo); return null; }
      if (!r.ok) {
        let det = ''; try { det = (await r.text()).slice(0, 200).replace(/\s+/g, ' '); } catch (e) { /* sin cuerpo */ }
        console.error('[IA] Gemini voz falló con', modelo, r.status, det);
        return null;
      }
      const d = await r.json();
      const partes = ((((d.candidates || [])[0] || {}).content || {}).parts || []).filter(p => !p.thought).map(p => p.text || '').join('\n');
      if (_sinContenido(partes)) return { texto: '' };
      const txt = _soloViñetas(partes);
      if (txt) return { texto: txt };
      console.error('[IA] Gemini voz sin viñetas con', modelo, String(partes).slice(0, 120));
      return null;
    } catch (e) { console.error('[IA] Gemini voz excepción', e.message); return null; }
  }

  /* ═══════ Groq: Whisper ═══════ */
  async function _transcribe(KEY, audioBuffer, mime, pista) {
    const ext = (mime || '').includes('mp4') || (mime || '').includes('m4a') ? 'm4a' : 'webm';
    for (const modelo of _lista('IA_MODELOS_VOZ', 'whisper-large-v3,whisper-large-v3-turbo')) {
      try {
        const boundary = '----FormBoundary' + Date.now().toString(16) + Math.random().toString(16).slice(2);
        const nl = '\r\n';
        const head = Buffer.from('--' + boundary + nl + 'Content-Disposition: form-data; name="file"; filename="audio.' + ext + '"' + nl + 'Content-Type: ' + (mime || 'audio/mp4') + nl + nl);
        const campo = (n, v) => '--' + boundary + nl + 'Content-Disposition: form-data; name="' + n + '"' + nl + nl + v + nl;
        const tail = Buffer.from(nl + campo('model', modelo) + campo('language', 'es') + campo('response_format', 'text') +
          (pista ? campo('prompt', pista) : '') + '--' + boundary + '--' + nl);
        const body = Buffer.concat([head, audioBuffer, tail]);
        const r = await _fetchReintenta(GROQ_BASE + '/audio/transcriptions', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'multipart/form-data; boundary=' + boundary, 'Content-Length': String(body.length) },
          body: body
        }, 2);
        if (r && r.ok) { const t = (await r.text()).trim(); console.log('[IA] voz con', modelo); return t; }
        console.error('[IA] voz falló con', modelo, r ? r.status : 'sin respuesta');
      } catch (e) { console.error('[IA] voz excepción con', modelo, e.message); }
    }
    return null;
  }

  /* ═══════ Redacción (Groq, y Gemini texto como último intento) ═══════
     Devuelve { texto } (texto '' = nada nuevo) o null si fallaron todos. */
  async function _redacta(KEY, transcripcion, cx) {
    const prompt = _promptReporte(transcripcion, cx, 'texto');
    if (KEY) {
      for (const modelo of _lista('IA_MODELOS_TEXTO', 'openai/gpt-oss-20b,llama-3.3-70b-versatile,llama-3.1-8b-instant')) {
        try {
          const r = await _fetchReintenta(GROQ_BASE + '/chat/completions', {
            method: 'POST', headers: { 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: modelo, messages: [{ role: 'user', content: prompt }], temperature: 0.2, max_tokens: 1200 })
          }, 3);
          if (r && r.ok) {
            const d = await r.json();
            const crudo = ((d.choices || [])[0] || {}).message && d.choices[0].message.content;
            if (_sinContenido(crudo)) { console.log('[IA] texto con', modelo, '(sin contenido nuevo)'); return { texto: '' }; }
            const txt = _soloViñetas(crudo);
            if (txt) { console.log('[IA] texto con', modelo); return { texto: txt }; }
            console.error('[IA] respuesta sin viñetas con', modelo);
          } else console.error('[IA] texto falló con', modelo, r ? r.status : 'sin respuesta');
        } catch (e) { console.error('[IA] texto excepción con', modelo, e.message); }
      }
    }
    if (process.env.GEMINI_API_KEY) {
      try {
        const r = await _fetchReintenta(GEMINI_BASE + '/models/' + (process.env.GEMINI_MODELO_TEXTO || GEMINI_MODEL) + ':generateContent', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } })
        }, 2);
        if (r && r.ok) {
          const d = await r.json();
          const crudo = ((((d.candidates || [])[0] || {}).content || {}).parts || []).filter(p => !p.thought).map(p => p.text || '').join('\n');
          if (_sinContenido(crudo)) return { texto: '' };
          const txt = _soloViñetas(crudo);
          if (txt) { console.log('[IA] texto con Gemini'); return { texto: txt }; }
        } else console.error('[IA] Gemini texto falló', r ? r.status : 'sin respuesta');
      } catch (e) { console.error('[IA] Gemini texto excepción', e.message); }
    }
    return null;
  }

  app.post('/ia/transcribir-reporte', async (req, res) => {
    try {
      const b = req.body || {};
      const audio = typeof b.audio === 'string' ? b.audio : '';
      const mime = String(b.mime || '');
      const borrador = _txt(b.borradorTexto, 4000);
      const cx = _limpiaCtx(b.contexto);
      const GEM = process.env.GEMINI_API_KEY, GROQ = process.env.GROQ_API_KEY;
      if (!audio && !borrador) return res.status(400).json({ error: 'No llegó audio.' });
      const fin = (texto, motor) => res.json({ descripcion: _sinRepetir(texto || '', cx.descripcionActual), materiales: [], motor });

      /* 1) Gemini: audio + contexto -> viñetas */
      if (GEM && audio) {
        const g = await _geminiVoz(audio, mime, cx, borrador);
        if (g) { console.log('[IA] voz+texto con Gemini'); return fin(g.texto, 'gemini'); }
        console.error('[IA] Gemini no respondió bien: paso a Groq');
      }

      /* 2) Groq: Whisper con vocabulario -> redacción con contexto */
      let transcripcion = null;
      if (GROQ && audio) {
        transcripcion = await _transcribe(GROQ, Buffer.from(audio, 'base64'), mime, _promptWhisper(cx));
        if (transcripcion != null) console.log('[IA] transcripcion:', transcripcion.slice(0, 100));
      }
      const base = transcripcion || borrador;
      if (!base) {
        if (transcripcion === '') return fin('', 'groq');                  /* se oyó silencio */
        if (!GEM && !GROQ) return res.status(500).json({ error: 'Falta GEMINI_API_KEY o GROQ_API_KEY en el .env.' });
        return res.status(502).json({ error: 'El servicio de voz no respondió. Tu audio sigue guardado: toca Reintentar.' });
      }
      const red = await _redacta(GROQ, base, cx);
      if (red) return fin(red.texto, transcripcion ? 'groq' : 'groq-borrador');

      /* 3) Plan B final: el dictado en viñetas limpias, para no perderlo */
      console.error('[IA] redacción falló en todos los modelos: se entregan viñetas sin redactar');
      return fin(_viñetasPlanas(base), 'sin-redactar');
    } catch (e) {
      console.error('IA transcribir error:', e);
      res.status(500).json({ error: e.message });
    }
  });
};
