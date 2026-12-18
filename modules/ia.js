/* modules/ia.js — IA: dictado por voz -> reporte técnico en viñetas
   fase2-modulos-v1: extraído de server.js. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse).

   ia-voz-contexto-v1 (10/12/2026):
   - POST /ia/transcribir-reporte recibe { audio, mime, borradorTexto?, contexto? }.
     contexto = { cliente, proyecto, tipoTrabajo, materiales[], descripcionActual }.
   - Motor principal: Gemini, en un solo paso (audio inline_data + prompt técnico + contexto -> viñetas).
     Modelo: el primero que sirva de la lista descubierta (ia-modelos-auto-v1, abajo).
   - Respaldo automático: Groq (Whisper con vocabulario técnico + materiales, luego redacción con contexto).
   - Plan B final: la transcripción (o el borrador del navegador) en viñetas limpias; el dictado nunca se pierde.
   - Cada fetch lleva AbortSignal.timeout (IA_TIMEOUT_MS, 18 s): un proveedor lento brinca al respaldo.

   ia-modelos-auto-v1 (10/12/2026): ya no hay nombres de modelo fijos que caduquen.
   - Al arrancar y cada 6 h se consulta GET {GEMINI_BASE}/models y GET {GROQ_BASE}/models y se arma una lista
     ordenada de candidatos: Gemini (flash/flash-lite primero, versión más nueva primero), Groq voz (whisper*)
     y Groq texto (gpt-oss / llama / qwen activos, versión más nueva primero). Si la consulta falla se queda la lista anterior
     (o la de reserva de abajo).
   - Si un modelo responde 404 / retirado: se marca como malo (6 h), se recarga el catálogo al momento (máx. una vez cada 5 min)
     y se reintenta con el siguiente candidato.
   - .env opcional: GEMINI_MODELO_VOZ / GEMINI_MODELO_TEXTO (vacío o 'auto' = el más nuevo descubierto) e
     IA_MODELOS_VOZ / IA_MODELOS_TEXTO (Groq, separados por coma) van como primer intento; si dan 404 se cae a la lista descubierta.
   - Ver el modelo activo: GET /ia/modelos (solo administrador; ?refrescar=1 fuerza la recarga) o api.iaModelos(token). */

module.exports = function cargar(ctx) {
  const { app } = ctx;

  /* ia-resiliente-v1 */
  const _sleep = ms => new Promise(r => setTimeout(r, ms));
  const GROQ_BASE = process.env.GROQ_BASE || 'https://api.groq.com/openai/v1';
  const GEMINI_BASE = process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta';
  const _lista = (env) => String(process.env[env] || '').split(',').map(x => x.trim()).filter(x => x && x.toLowerCase() !== 'auto');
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

  /* ═══════ ia-modelos-auto-v1: catálogo de modelos descubierto ═══════ */
  const CADA_MS = 6 * 60 * 60 * 1000;          /* revisión programada */
  const ENFRIA_MS = 5 * 60 * 1000;             /* recarga forzada por 404: como mucho una vez cada 5 min */
  const MALO_MS = 6 * 60 * 60 * 1000;          /* un modelo que dio 404 se salta durante 6 h */
  /* Reserva por si nunca se ha podido consultar la lista (sin red al arrancar). */
  const RESERVA = {
    gemini: ['gemini-flash-latest', 'gemini-flash-lite-latest'],
    groqVoz: ['whisper-large-v3', 'whisper-large-v3-turbo'],
    groqTexto: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant']
  };
  const cat = {
    gemini: [], groqVoz: [], groqTexto: [],
    actualizado: null, proxima: null, origen: null, errores: {},
    ultimaForzada: 0, enCurso: null,
    usados: {},                 /* tipo -> { proveedor, modelo, fecha } del último que respondió bien */
    malos: new Map()            /* 'gemini:modelo' -> ms en que dio 404 */
  };

  /* Versión numérica de un nombre: 'gemini-3.5-flash' -> [3,5]; 'llama-3.3-70b' -> [3,3]; 'whisper-large-v3' -> [3]. */
  function _version(nombre, re) {
    const m = String(nombre).match(re);
    return m ? m[1].split('.').map(n => parseInt(n, 10) || 0) : [];
  }
  function _cmpVer(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (b[i] || 0) - (a[i] || 0); if (d) return d; }
    return 0;
  }
  const _tam = n => { const m = String(n).match(/(\d+(?:\.\d+)?)b\b/i); return m ? parseFloat(m[1]) : 0; };

  /* Gemini: solo generateContent, sin embeddings/imagen/video/TTS/robotics/exp/deprecated ni variantes que no sirven aquí. */
  const GEM_FUERA = /embed|imagen|image|veo|video|tts|robotic|(^|-)exp(-|$)|experimental|deprecat|aqa|gemma|learnlm|live|native-audio|computer-use|nano-banana|lyria|audio-dialog|thinking/i;
  function _ordenaGemini(modelos) {
    const lista = [];
    for (const m of modelos || []) {
      const id = String(m.name || '').replace(/^models\//, '');
      if (!/^gemini-/i.test(id)) continue;
      const metodos = m.supportedGenerationMethods || m.supported_generation_methods || [];
      if (!metodos.includes('generateContent')) continue;
      if (GEM_FUERA.test(id) || /deprecat|discontinu|retir/i.test((m.displayName || '') + ' ' + (m.description || ''))) continue;
      const alias = /-latest$/.test(id);
      const ver = _version(id, /^gemini-(\d+(?:\.\d+)?)/);
      if (!alias && !ver.length) continue;
      const familia = /flash-lite/.test(id) ? 1 : /flash/.test(id) ? 0 : /pro/.test(id) ? 2 : 3;
      lista.push({ id, ver, familia, alias, preview: /preview/.test(id) });
    }
    lista.sort((a, b) =>
      (a.alias - b.alias) ||                                 /* los alias -latest van al final, como red de seguridad */
      ((a.familia > 1) - (b.familia > 1)) ||                  /* flash y flash-lite antes que pro y otros */
      _cmpVer(a.ver, b.ver) ||                                /* versión más nueva primero: 3.5 > 3.0 > 2.5 */
      (a.familia - b.familia) ||                              /* a igual versión: flash antes que flash-lite */
      (a.preview - b.preview) ||                              /* estable antes que preview */
      b.id.localeCompare(a.id));                              /* previews con fecha: la más reciente primero */
    return lista.map(x => x.id);
  }

  /* Groq: whisper* para voz; gpt-oss / llama / qwen para texto. Se descartan inactivos, guardias, TTS y compuestos. */
  function _ordenaGroq(modelos) {
    const act = (modelos || []).filter(m => m && m.id && m.active !== false);
    const voz = act.filter(m => /whisper/i.test(m.id) && !/distil/i.test(m.id))
      .sort((a, b) => _cmpVer(_version(a.id, /v(\d+(?:\.\d+)?)/i), _version(b.id, /v(\d+(?:\.\d+)?)/i)) ||
        (/turbo/i.test(a.id) - /turbo/i.test(b.id)) || a.id.localeCompare(b.id))
      .map(m => m.id);
    const FAM = [/gpt-oss/i, /llama/i, /qwen/i];
    const fam = id => { const i = FAM.findIndex(re => re.test(id)); return i < 0 ? 9 : i; };
    const texto = act.filter(m => fam(m.id) < 9 && !/guard|safeguard|tts|whisper|compound|vision|embed/i.test(m.id))
      .sort((a, b) => (fam(a.id) - fam(b.id)) ||
        _cmpVer(_version(a.id, /(?:llama|qwen)-?(\d+(?:\.\d+)?)/i), _version(b.id, /(?:llama|qwen)-?(\d+(?:\.\d+)?)/i)) ||
        (_tam(b.id) - _tam(a.id)) || a.id.localeCompare(b.id))
      .map(m => m.id);
    return { voz, texto };
  }

  async function _listaGemini() {
    const KEY = process.env.GEMINI_API_KEY;
    if (!KEY) return null;
    const todos = [];
    let token = '';
    for (let pag = 0; pag < 10; pag++) {
      const r = await fetch(GEMINI_BASE + '/models?pageSize=1000' + (token ? '&pageToken=' + encodeURIComponent(token) : ''),
        { headers: { 'x-goog-api-key': KEY }, signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      todos.push(...(d.models || []));
      token = d.nextPageToken || '';
      if (!token) break;
    }
    return _ordenaGemini(todos);
  }
  async function _listaGroq() {
    const KEY = process.env.GROQ_API_KEY;
    if (!KEY) return null;
    const r = await fetch(GROQ_BASE + '/models', { headers: { 'Authorization': 'Bearer ' + KEY }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    return _ordenaGroq(d.data || []);
  }

  const _corta = l => '[' + l.slice(0, 4).join(', ') + (l.length > 4 ? ', +' + (l.length - 4) : '') + ']';
  /* Consulta ambos proveedores. Una sola consulta a la vez: si ya hay una en curso se espera esa. */
  function _actualizaCatalogo(motivo) {
    if (cat.enCurso) return cat.enCurso;
    cat.enCurso = (async () => {
      const [g, q] = await Promise.allSettled([_listaGemini(), _listaGroq()]);
      cat.errores = {};
      if (g.status === 'fulfilled' && g.value && g.value.length) cat.gemini = g.value;
      else if (g.status === 'rejected') cat.errores.gemini = String(g.reason && g.reason.message || g.reason);
      if (q.status === 'fulfilled' && q.value) {
        if (q.value.voz.length) cat.groqVoz = q.value.voz;
        if (q.value.texto.length) cat.groqTexto = q.value.texto;
      } else if (q.status === 'rejected') cat.errores.groq = String(q.reason && q.reason.message || q.reason);
      cat.actualizado = new Date().toISOString();
      cat.origen = motivo;
      if (motivo !== 'arranque' && motivo !== 'programada') {
        console.log('[IA] Modelos recargados (' + motivo + ') → Gemini: ' + _corta(_cands('gemini')) +
          ' | Groq voz: ' + _corta(_cands('groqVoz')) + ' | Groq texto: ' + _corta(_cands('groqTexto')));
      } else {
        console.log('[IA] Modelos actualizados (próxima revisión en 6h) → Gemini: ' + _corta(_cands('gemini')) +
          ' | Groq: voz ' + _corta(_cands('groqVoz')) + ' texto ' + _corta(_cands('groqTexto')));
      }
      const err = Object.keys(cat.errores).map(k => k + ' ' + cat.errores[k]).join('; ');
      if (err) console.error('[IA] No se pudo consultar la lista de modelos (' + err + '): se conserva la lista anterior.');
    })().catch(e => console.error('[IA] actualizar modelos:', e.message)).finally(() => { cat.enCurso = null; });
    return cat.enCurso;
  }

  /* Recarga forzada por un 404: respeta el enfriamiento para no entrar en bucle. Devuelve true si recargó. */
  async function _recargaPor404(prov, modelo) {
    const ahora = Date.now();
    if (ahora - cat.ultimaForzada < ENFRIA_MS) {
      console.error('[IA] ' + prov + ' ' + modelo + ' ya no existe; recarga de modelos en enfriamiento, sigo con el siguiente de la lista.');
      return false;
    }
    cat.ultimaForzada = ahora;
    await _actualizaCatalogo('404 de ' + prov + ' ' + modelo);
    return true;
  }

  const _esMalo = (prov, m) => { const t = cat.malos.get(prov + ':' + m); if (!t) return false; if (Date.now() - t > MALO_MS) { cat.malos.delete(prov + ':' + m); return false; } return true; };
  /* Candidatos en orden: lo que diga el .env (si no está vacío ni en 'auto'), luego lo descubierto, luego la reserva. */
  function _cands(tipo) {
    const env = tipo === 'gemini' ? [] : tipo === 'groqVoz' ? _lista('IA_MODELOS_VOZ') : _lista('IA_MODELOS_TEXTO');
    const base = cat[tipo].length ? cat[tipo] : RESERVA[tipo];
    return [...new Set([...env, ...base])];
  }
  function _candsGemini(uso) {
    const env = _lista(uso === 'voz' ? 'GEMINI_MODELO_VOZ' : 'GEMINI_MODELO_TEXTO');
    return [...new Set([...env, ..._cands('gemini')])];
  }

  /* ¿La respuesta dice que el modelo ya no existe / fue retirado? */
  const _textoRetirado = /model_not_found|model_decommissioned|decommission|deprecat|no longer (available|supported)|retired|is not found|not found for api version|does not exist|not supported for generatecontent/i;
  const _retirado = (status, cuerpo) => status === 404 || status === 410 || ((status === 400 || status === 403) && _textoRetirado.test(cuerpo || ''));

  /* Prueba candidatos en orden. intenta(modelo) devuelve:
       { ok: true, valor }            -> listo
       { retirado: true }             -> 404 / modelo retirado: se marca malo, se recarga la lista y sigue con el siguiente
       { seguir: true|false }         -> otra falla: seguir=true prueba el siguiente, false se rinde (el que llama brinca de proveedor)
     max = tope de modelos a probar en una sola petición. */
  async function _conRotacion(prov, tipo, lista, max, intenta) {
    const probados = new Set();
    let recargo = false;
    while (probados.size < max) {
      const modelo = lista().find(m => !probados.has(m) && !_esMalo(prov, m));
      if (!modelo) break;
      probados.add(modelo);
      let res;
      try { res = await intenta(modelo); } catch (e) { console.error('[IA]', prov, 'excepción con', modelo, e.message); res = { seguir: true }; }
      if (res && res.ok) {
        const ant = cat.usados[tipo];
        if (!ant || ant.modelo !== modelo) console.log('[IA] Modelo activo ' + tipo + ': ' + prov + ' ' + modelo);
        cat.usados[tipo] = { proveedor: prov, modelo, fecha: new Date().toISOString() };
        return res.valor;
      }
      if (res && res.retirado) {
        cat.malos.set(prov + ':' + modelo, Date.now());
        console.error('[IA] ' + prov + ' ' + modelo + ' respondió 404/retirado: lo salto y pruebo el siguiente.');
        if (!recargo) recargo = await _recargaPor404(prov, modelo);
        continue;
      }
      if (!(res && res.seguir)) break;
    }
    return null;
  }

  /* Al arrancar y cada 6 h. unref(): el temporizador no detiene el cierre de Node. */
  cat.proxima = new Date(Date.now() + CADA_MS).toISOString();
  setTimeout(() => _actualizaCatalogo('arranque'), 0).unref();
  setInterval(() => { cat.proxima = new Date(Date.now() + CADA_MS).toISOString(); _actualizaCatalogo('programada'); }, CADA_MS).unref();

  /* Estado para el administrador (nunca incluye llaves). */
  function _estadoModelos() {
    const malos = [];
    for (const [k, t] of cat.malos) if (Date.now() - t <= MALO_MS) malos.push({ modelo: k, desde: new Date(t).toISOString() });
    return {
      actualizado: cat.actualizado, proximaRevision: cat.proxima, origen: cat.origen, errores: cat.errores,
      llaves: { gemini: !!process.env.GEMINI_API_KEY, groq: !!process.env.GROQ_API_KEY },
      env: {
        GEMINI_MODELO_VOZ: process.env.GEMINI_MODELO_VOZ || '(auto)', GEMINI_MODELO_TEXTO: process.env.GEMINI_MODELO_TEXTO || '(auto)',
        IA_MODELOS_VOZ: process.env.IA_MODELOS_VOZ || '(auto)', IA_MODELOS_TEXTO: process.env.IA_MODELOS_TEXTO || '(auto)'
      },
      siguienteIntento: {
        geminiVoz: _candsGemini('voz').find(m => !_esMalo('gemini', m)) || null,
        groqVoz: _cands('groqVoz').find(m => !_esMalo('groq', m)) || null,
        groqTexto: _cands('groqTexto').find(m => !_esMalo('groq', m)) || null
      },
      ultimoUsado: cat.usados,
      candidatos: { geminiVoz: _candsGemini('voz'), geminiTexto: _candsGemini('texto'), groqVoz: _cands('groqVoz'), groqTexto: _cands('groqTexto') },
      saltados404: malos
    };
  }
  ctx.api.iaModelos = async (token, refrescar) => {
    ctx._usrExigeAdmin(token, 'ver los modelos de IA');
    if (refrescar) { if (Date.now() - cat.ultimaForzada >= ENFRIA_MS) { cat.ultimaForzada = Date.now(); await _actualizaCatalogo('manual'); } }
    return _estadoModelos();
  };
  app.get('/ia/modelos', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    let t = req.query && req.query.t; if (Array.isArray(t)) t = t[0];
    t = String(t || req.get('x-token') || (typeof ctx._dsCookie === 'function' ? ctx._dsCookie(req, 'od_token') : '') || '').trim();
    try {
      res.json(await ctx.api.iaModelos(t, req.query && req.query.refrescar === '1'));
    } catch (e) { res.status(/administrador/.test(e.message) ? 403 : 401).json({ error: e.message }); }
  });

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
     Devuelve { texto } (texto '' = SIN_CONTENIDO) o null si falló.
     ia-modelos-auto-v1: prueba los candidatos en orden; solo un 404/retirado pasa al siguiente modelo de Gemini,
     cualquier otra falla brinca directo a Groq (igual que antes). */
  async function _geminiVoz(audioB64, mime, cx, borrador) {
    const mt = String(mime || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const cuerpo = JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: _promptReporte('', cx, 'audio', borrador) }, { inline_data: { mime_type: mt, data: audioB64 } }] }],
      generationConfig: { temperature: 0.2 }
    });
    return _conRotacion('gemini', 'voz', () => _candsGemini('voz'), 4, async modelo => {
      const r = await _fetchReintenta(GEMINI_BASE + '/models/' + encodeURIComponent(modelo) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: cuerpo
      }, 2);
      if (!r) { console.error('[IA] Gemini voz sin respuesta con', modelo); return { seguir: false }; }
      if (!r.ok) {
        let det = ''; try { det = (await r.text()).slice(0, 300).replace(/\s+/g, ' '); } catch (e) { /* sin cuerpo */ }
        console.error('[IA] Gemini voz falló con', modelo, r.status, det.slice(0, 200));
        return _retirado(r.status, det) ? { retirado: true } : { seguir: false };
      }
      const d = await r.json();
      const partes = ((((d.candidates || [])[0] || {}).content || {}).parts || []).filter(p => !p.thought).map(p => p.text || '').join('\n');
      if (_sinContenido(partes)) return { ok: true, valor: { texto: '' } };
      const txt = _soloViñetas(partes);
      if (txt) return { ok: true, valor: { texto: txt } };
      console.error('[IA] Gemini voz sin viñetas con', modelo, String(partes).slice(0, 120));
      return { seguir: false };
    });
  }

  /* ═══════ Groq: Whisper ═══════ */
  async function _transcribe(KEY, audioBuffer, mime, pista) {
    const ext = (mime || '').includes('mp4') || (mime || '').includes('m4a') ? 'm4a' : 'webm';
    return _conRotacion('groq', 'groqVoz', () => _cands('groqVoz'), 3, async modelo => {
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
      if (r && r.ok) { const t = (await r.text()).trim(); console.log('[IA] voz con', modelo); return { ok: true, valor: t }; }
      let det = ''; if (r) { try { det = (await r.text()).slice(0, 300); } catch (e) { /* sin cuerpo */ } }
      console.error('[IA] voz falló con', modelo, r ? r.status : 'sin respuesta', det.replace(/\s+/g, ' ').slice(0, 160));
      return r && _retirado(r.status, det) ? { retirado: true } : { seguir: true };
    });
  }

  /* ═══════ Redacción (Groq, y Gemini texto como último intento) ═══════
     Devuelve { texto } (texto '' = nada nuevo) o null si fallaron todos. */
  async function _redacta(KEY, transcripcion, cx) {
    const prompt = _promptReporte(transcripcion, cx, 'texto');
    if (KEY) {
      const g = await _conRotacion('groq', 'groqTexto', () => _cands('groqTexto'), 4, async modelo => {
        const r = await _fetchReintenta(GROQ_BASE + '/chat/completions', {
          method: 'POST', headers: { 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: modelo, messages: [{ role: 'user', content: prompt }], temperature: 0.2, max_tokens: 1200 })
        }, 3);
        if (r && r.ok) {
          const d = await r.json();
          const crudo = ((d.choices || [])[0] || {}).message && d.choices[0].message.content;
          if (_sinContenido(crudo)) { console.log('[IA] texto con', modelo, '(sin contenido nuevo)'); return { ok: true, valor: { texto: '' } }; }
          const txt = _soloViñetas(crudo);
          if (txt) { console.log('[IA] texto con', modelo); return { ok: true, valor: { texto: txt } }; }
          console.error('[IA] respuesta sin viñetas con', modelo);
          return { seguir: true };
        }
        let det = ''; if (r) { try { det = (await r.text()).slice(0, 300); } catch (e) { /* sin cuerpo */ } }
        console.error('[IA] texto falló con', modelo, r ? r.status : 'sin respuesta', det.replace(/\s+/g, ' ').slice(0, 160));
        return r && _retirado(r.status, det) ? { retirado: true } : { seguir: true };
      });
      if (g) return g;
    }
    if (process.env.GEMINI_API_KEY) {
      const g = await _conRotacion('gemini', 'texto', () => _candsGemini('texto'), 3, async modelo => {
        const r = await _fetchReintenta(GEMINI_BASE + '/models/' + encodeURIComponent(modelo) + ':generateContent', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } })
        }, 2);
        if (r && r.ok) {
          const d = await r.json();
          const crudo = ((((d.candidates || [])[0] || {}).content || {}).parts || []).filter(p => !p.thought).map(p => p.text || '').join('\n');
          if (_sinContenido(crudo)) return { ok: true, valor: { texto: '' } };
          const txt = _soloViñetas(crudo);
          if (txt) { console.log('[IA] texto con Gemini', modelo); return { ok: true, valor: { texto: txt } }; }
          return { seguir: false };
        }
        let det = ''; if (r) { try { det = (await r.text()).slice(0, 300); } catch (e) { /* sin cuerpo */ } }
        console.error('[IA] Gemini texto falló con', modelo, r ? r.status : 'sin respuesta', det.replace(/\s+/g, ' ').slice(0, 160));
        return r && _retirado(r.status, det) ? { retirado: true } : { seguir: false };
      });
      if (g) return g;
    }
    return null;
  }

  /* ia-voz-sesion-v1 (18/12/2026): el dictado exige sesión válida (X-Od-Token o cookie od_token), igual que los demás endpoints protegidos. */
  const { validarSesion } = require('../lib/sesion');
  app.post('/ia/transcribir-reporte', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      let t = String(req.get('x-od-token') || '').trim();
      if (!t && typeof ctx._dsCookie === 'function') t = String(ctx._dsCookie(req, 'od_token') || '').trim();
      if (!t || !validarSesion(t)) return res.status(401).json({ error: 'Sesión no válida. Inicia sesión de nuevo.' });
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
