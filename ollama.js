'use strict';
/*
 * Ollama client with backup API keys.
 *
 * Put up to 10 keys in .env:
 *   OLLAMA_API_KEY=...          (primary)
 *   OLLAMA_API_KEY_2=...        (backup 1)  ... OLLAMA_API_KEY_9
 *   OLLAMA_API_KEYS=k1,k2,k3    (alternative: one comma-separated line)
 *
 * Saarthi always tries the first healthy key. If Ollama answers a key with "invalid key", "payment required",
 * "forbidden" (account problem) or "rate limit / quota reached", that key is parked for a while and the SAME request is
 * immediately repeated with the next key, so people never see the failure unless every key is used up.
 * Keys are never logged; only the last 4 characters are shown (…abcd) in the server log.
 */

function stripQuotes(v) { return String(v || '').trim().replace(/^["']+|["']+$/g, '').trim(); }

function collectKeys(env) {
  const out = [];
  const add = v => { v = stripQuotes(v); if (v && !out.includes(v)) out.push(v); };
  add(env.OLLAMA_API_KEY);
  for (let i = 1; i <= 9; i++) add(env['OLLAMA_API_KEY_' + i]);
  String(env.OLLAMA_API_KEYS || '').split(/[,;\s]+/).forEach(add);
  add(env.AI_API_KEY); // old alias
  return out.slice(0, 10);
}

const MODEL_PROBLEM = /rolled out|rollout|not yet available|model.{0,160}(?:not available|not enabled|unavailable|not found|not accessible|access denied|not allowed|permission)|not entitled to use.{0,40}model|unknown model/i;
const KEY_PROBLEM_TEXT = /invalid (?:api )?key|unauthori[sz]ed|authentication|invalid token|api key|rate.?limit|too many requests|quota|usage limit|limit (?:reached|exceeded)|billing|payment|insufficient|suspended|disabled|expired|credit/i;

function isKeyProblem(status, detail) {
  if (status === 401 || status === 402 || status === 429) return true;
  if (status === 403) return !MODEL_PROBLEM.test(String(detail || '')); // a 403 about one model is not a key problem
  return false;
}
function isKeyProblemText(text) { return KEY_PROBLEM_TEXT.test(String(text || '')) && !MODEL_PROBLEM.test(String(text || '')); }

// Preference lists, best first. Matched against whatever models the account really has.
const CODER_PREFS = [/qwen3-coder/i, /kimi-k\d/i, /code|coder|devstral/i, /gpt-oss:120b/i, /deepseek/i, /glm/i, /minimax/i, /gpt-oss/i, /qwen3/i, /mistral-large/i, /llama3\.3|llama4/i, /gemma/i];
const NOT_CHAT = /embed|rerank|whisper|tts|bge-|nomic|minilm|all-minilm|-vl\b|vision|llava|moondream|ocr/i;

function createOllamaClient({ baseUrl, keys, log = console, searchBase = 'https://ollama.com', fallback = null }) {
  const root = String(baseUrl || '').replace(/\/+$/, '');
  const state = keys.map(() => ({ badUntil: 0, used: 0, failures: 0, lastStatus: 0 }));
  const mask = i => (i >= 0 && keys[i]) ? '…' + keys[i].slice(-4) : 'no key';
  const redact = text => keys.reduce((t, k) => (k ? t.split(k).join('[redacted]') : t), String(text == null ? '' : text));

  function order() {
    const now = Date.now();
    const all = keys.map((_, i) => i);
    const healthy = all.filter(i => state[i].badUntil <= now);
    const cooling = all.filter(i => state[i].badUntil > now).sort((a, b) => state[a].badUntil - state[b].badUntil);
    return healthy.concat(cooling); // when everything is cooling, still try (it may have recovered)
  }
  function markBad(i, status, retryAfter) {
    if (i < 0 || !state[i]) return;
    const ra = Number(retryAfter);
    let ms;
    if (status === 429) ms = Math.min(3600e3, Math.max(30e3, Number.isFinite(ra) && ra > 0 ? ra * 1000 : 90e3));
    else ms = 30 * 60e3; // 401 / 402 / 403: account or key problem, retry in 30 minutes
    state[i].badUntil = Date.now() + ms;
    state[i].failures++;
    state[i].lastStatus = status;
    const next = order().find(j => j !== i && state[j].badUntil <= Date.now());
    log.warn(`[OLLAMA_KEY] key ${mask(i)} failed (HTTP ${status}); parked for ${Math.round(ms / 60000 * 10) / 10} min. ` +
      (next !== undefined ? `Switching to key ${mask(next)}.` : 'No other healthy key is left.'));
  }

  // fetch against the Ollama server, rotating keys on key problems. Returns a Response (response.keyIndex = key used).
  async function request(path, init = {}, base = root) {
    const url = String(base).replace(/\/+$/, '') + path;
    if (!keys.length) { if (fallback && path === '/api/chat') { const fb = await viaFallback(path, init, null); if (fb) return fb; } const r = await fetch(url, init); r.keyIndex = -1; return r; } // local Ollama needs no key
    let last = null;
    for (const i of order()) {
      const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${keys[i]}` } });
      r.keyIndex = i;
      if (r.ok) { state[i].used++; return r; }
      let detail = '';
      if ([401, 402, 403, 429].includes(r.status)) { try { detail = (await r.clone().text()).slice(0, 600); } catch (_) {} }
      if (isKeyProblem(r.status, detail)) { markBad(i, r.status, r.headers.get('retry-after')); last = r; continue; }
      return r;
    }
    return await viaFallback(path, init, last);
  }
  // When every Ollama key is refused (402 / 401 / 403 / 429), let the optional fallback (Cloudflare Workers AI) answer chat requests.
  let fallbackNoted = 0;
  async function viaFallback(path, init, failed) {
    if (!fallback || path !== '/api/chat') return failed;
    try {
      const r = await fallback(path, init);
      if (r) { if (Date.now() - fallbackNoted > 60e3) { fallbackNoted = Date.now(); log.warn('[CHAT_FALLBACK] Ollama refused every key, answering with Cloudflare Workers AI instead.'); } return r; }
    } catch (e) { if (init && init.signal && init.signal.aborted) throw e; }
    return failed;
  }

  const jsonHeaders = { 'Content-Type': 'application/json', Accept: 'application/json' };

  // ---- models the account can really use (fixes "model not found" for good) ----
  let modelCache = { at: 0, names: [] };
  async function listModels(force = false) {
    if (!force && Date.now() - modelCache.at < 10 * 60e3 && modelCache.names.length) return modelCache.names;
    try {
      const r = await request('/api/tags', { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
      if (r && r.ok) {
        const data = await r.json();
        const names = (data.models || []).map(m => String(m.name || m.model || '')).filter(Boolean);
        if (names.length) modelCache = { at: Date.now(), names };
      }
    } catch (_) { /* offline or blocked: callers fall back to static names */ }
    return modelCache.names;
  }
  // role: 'coder' | 'any'. Returns up to `max` model names the account has, best first.
  async function discover(role = 'coder', max = 4) {
    const names = (await listModels()).filter(n => !NOT_CHAT.test(n));
    const picked = [];
    for (const re of CODER_PREFS) {
      // prefer the biggest variant of a family: sort by trailing size tag descending
      const hits = names.filter(n => re.test(n) && !picked.includes(n)).sort((a, b) => sizeOf(b) - sizeOf(a));
      for (const h of hits) { picked.push(h); if (picked.length >= max) return picked; }
    }
    return picked;
  }
  function sizeOf(name) {
    const m = /:(\d+(?:\.\d+)?)(b|t|m)\b/i.exec(name);
    if (!m) return 0;
    return Number(m[1]) * ({ m: 0.001, b: 1, t: 1000 })[m[2].toLowerCase()];
  }

  // ---- one-shot (non-streaming) chat with model fallback ----
  async function chatOnce({ models, messages, think, signal, timeoutMs = 90000, options }) {
    let lastError = null;
    for (const model of models) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      const onAbort = () => ctl.abort();
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      try {
        const call = t => request('/api/chat', {
          method: 'POST', signal: ctl.signal, headers: jsonHeaders,
          body: JSON.stringify({ model, messages, stream: false, ...(t ? { think: t } : {}), ...(options ? { options } : {}) })
        });
        let r = await call(think);
        if (r && r.status === 400 && think) r = await call('');
        if (!r) throw new Error('No Ollama key could be used.');
        if (!r.ok) {
          const detail = redact((await r.text()).slice(0, 400));
          lastError = Object.assign(new Error(`Ollama returned ${r.status} for ${model}: ${detail}`), { status: r.status, keyProblem: isKeyProblem(r.status, detail) });
          if (lastError.keyProblem) throw lastError; // every key failed: another model will not help
          continue;
        }
        const data = await r.json();
        if (data && data.error) {
          lastError = Object.assign(new Error(`Ollama error for ${model}: ${redact(data.error)}`), { status: 0 });
          if (isKeyProblemText(data.error) && r.keyIndex >= 0) markBad(r.keyIndex, 429); // switch key next time
          continue;
        }
        const text = data && data.message && typeof data.message.content === 'string' ? data.message.content : '';
        if (!text.trim()) { lastError = new Error(`Ollama returned an empty answer for ${model}.`); continue; }
        return { text, model };
      } catch (e) {
        if (signal && signal.aborted) throw e;
        lastError = e;
        if (e && e.keyProblem) throw e;
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      }
    }
    throw lastError || new Error('No Ollama model answered.');
  }

  // ---- Ollama's own web search / page fetch (uses the same keys, free account) ----
  async function webSearch(query, max = 6) {
    const r = await request('/api/web_search', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ query, max_results: Math.min(10, max) }), signal: AbortSignal.timeout(15000) }, searchBase);
    if (!r || !r.ok) throw new Error(`Ollama web search returned ${r ? r.status : 'no response'}.`);
    const data = await r.json();
    return (data.results || []).map(x => ({ title: x.title, url: x.url, snippet: x.content }));
  }
  async function webFetch(url) {
    const r = await request('/api/web_fetch', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ url }), signal: AbortSignal.timeout(20000) }, searchBase);
    if (!r || !r.ok) throw new Error(`Ollama web fetch returned ${r ? r.status : 'no response'}.`);
    const data = await r.json();
    return { title: String(data.title || ''), content: String(data.content || ''), links: Array.isArray(data.links) ? data.links.slice(0, 40) : [] };
  }

  return {
    request, listModels, discover, chatOnce, webSearch, webFetch, redact, mask,
    hasKeys: keys.length > 0, keyCount: keys.length,
    reportStreamFailure(keyIndex, status) { markBad(keyIndex, status || 429); },
    hasHealthyKeyBesides(keyIndex) { return order().some(j => j !== keyIndex && state[j].badUntil <= Date.now()); },
    status() { return keys.map((_, i) => ({ key: mask(i), parked: state[i].badUntil > Date.now(), failures: state[i].failures, used: state[i].used })); }
  };
}

module.exports = { createOllamaClient, collectKeys, isKeyProblem, isKeyProblemText };
