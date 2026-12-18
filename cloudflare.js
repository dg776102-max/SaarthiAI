'use strict';
/*
 * Saarthi Imagine: real picture generation with Cloudflare Workers AI (free daily allowance, no card needed).
 * Set in .env:   CLOUDFLARE_ACCOUNT_ID=...   CLOUDFLARE_API_TOKEN=...   (token needs the "Workers AI" permission)
 * Only models from the free-tier list below are used. If one fails, the next one is tried.
 */
const DEFAULT_MODELS = [
  '@cf/black-forest-labs/flux-2-dev',          // best quality
  '@cf/black-forest-labs/flux-2-klein-9b',
  '@cf/black-forest-labs/flux-2-klein-4b',     // fast and light
  '@cf/leonardo/lucid-origin',
  '@cf/black-forest-labs/flux-1-schnell',
  '@cf/bytedance/stable-diffusion-xl-lightning',
  '@cf/stabilityai/stable-diffusion-xl-base-1.0'
];

// Finds the Cloudflare settings even if they were saved under a slightly different name (CLOUDFLARE_ACCOUNT_ID, CF_ACCOUNT_ID,
// CLOUDFLARE_ACCOUNT, ACCOUNT_ID, CLOUDFLARE_API_TOKEN, CF_API_TOKEN, CLOUDFLARE_TOKEN, CLOUDFLARE_API_KEY ...).
const tidy = v => String(v == null ? '' : v).trim().replace(/^[A-Z][A-Z0-9_]*\s*=\s*/, '').replace(/^["'`]+|["'`]+$/g, '').replace(/\s+/g, '').trim();
function pick(env, exact, test) {
  for (const k of exact) if (tidy(env[k])) return tidy(env[k]);
  for (const k of Object.keys(env)) if (/cloudflare|(^|_)cf(_|$)|workers_?ai/i.test(k) && test(k, tidy(env[k]))) return tidy(env[k]);
  return '';
}
function config(env = process.env) {
  const accountId = pick(env, ['CLOUDFLARE_ACCOUNT_ID', 'CF_ACCOUNT_ID', 'CLOUDFLARE_ACCOUNT', 'ACCOUNT_ID'], (k, v) => /^[0-9a-f]{32}$/i.test(v));
  const token = pick(env, ['CLOUDFLARE_API_TOKEN', 'CF_API_TOKEN', 'CLOUDFLARE_TOKEN', 'CLOUDFLARE_API_KEY', 'CF_TOKEN'], (k, v) => /token|key|secret/i.test(k) && v.length > 20 && !/^[0-9a-f]{32}$/i.test(v));
  const base = String(env.CF_API_BASE || 'https://api.cloudflare.com/client/v4').replace(/\/+$/, '');
  const models = String(env.CF_IMAGE_MODELS || '').split(/[,\n]/).map(s => s.trim()).filter(m => /^@cf\/[\w./-]+$/.test(m));
  return { accountId, token, base, models: models.length ? models : DEFAULT_MODELS, ready: /^[0-9a-f]{32}$/i.test(accountId) && token.length > 20 };
}

function sizeFor(prompt) {
  const t = String(prompt || '').toLowerCase();
  if (/\b(portrait|vertical|phone wallpaper|9:16|poster|story|reel)\b/.test(t)) return { width: 768, height: 1024, label: 'portrait' };
  if (/\b(landscape|wide|banner|widescreen|16:9|desktop wallpaper|cinematic|thumbnail)\b/.test(t)) return { width: 1024, height: 576, label: 'wide' };
  return { width: 1024, height: 1024, label: 'square' };
}

// Quick, no-AI prompt upgrade used when the Ollama writer is unavailable.
function localEnhance(prompt) {
  const p = String(prompt || '').replace(/\s+/g, ' ').trim();
  const has = re => re.test(p);
  const bits = [p.replace(/[.\s]+$/, '')];
  if (!has(/\b(style|painting|photo|render|illustration|anime|cartoon|3d|sketch|watercolor|pixel|realistic)\b/i)) bits.push('highly detailed digital illustration, rich textures, sharp focus');
  if (!has(/\b(light|lighting|sunset|sunrise|neon|glow|moonlight|studio)\b/i)) bits.push('cinematic lighting, soft depth of field');
  if (!has(/\b(color|colour|palette|vibrant|pastel|dark|bright)\b/i)) bits.push('balanced vibrant colour palette');
  bits.push('well composed, professional quality, no text, no watermark');
  return bits.join(', ');
}

async function runOne({ cfg, model, prompt, size, signal, fetchImpl = fetch }) {
  const url = `${cfg.base}/accounts/${cfg.accountId}/ai/run/${model}`;
  const isFlux2 = /flux-2/i.test(model);
  const isFlux = /flux/i.test(model);
  let res;
  if (isFlux2) {
    // FLUX.2 models take multipart/form-data (the Content-Type header with its boundary is set by fetch)
    const form = new FormData();
    form.append('prompt', prompt); form.append('width', String(size.width)); form.append('height', String(size.height));
    res = await fetchImpl(url, { method: 'POST', headers: { Authorization: `Bearer ${cfg.token}` }, body: form, signal });
  } else {
    const body = isFlux ? { prompt, steps: 6 } : { prompt, width: size.width, height: size.height, num_steps: /lightning/i.test(model) ? 6 : /lcm/i.test(model) ? 8 : 20 };
    res = await fetchImpl(url, { method: 'POST', headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  }
  const type = res.headers.get('content-type') || '';
  if (/^image\//i.test(type)) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok || buf.length < 500) throw new Error(`Cloudflare returned an empty picture (HTTP ${res.status}).`);
    return { buffer: buf, ext: /jpe?g/i.test(type) ? 'jpg' : 'png' };
  }
  let data = null;
  try { data = await res.json(); } catch (_) {}
  if (!res.ok || !data || data.success === false) {
    const first = data && data.errors && data.errors[0] || {};
    const msg = first.message || `HTTP ${res.status}`;
    const e = new Error(String(msg).slice(0, 200)); e.status = res.status; e.code = first.code; throw e;
  }
  const b64 = data.result && (data.result.image || data.result.images && data.result.images[0]);
  if (!b64 || typeof b64 !== 'string') throw new Error('Cloudflare did not return a picture.');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 500) throw new Error('Cloudflare returned an empty picture.');
  const ext = buf[0] === 0xff && buf[1] === 0xd8 ? 'jpg' : 'png';
  return { buffer: buf, ext };
}

async function generate({ prompt, signal, log = () => {}, env = process.env, fetchImpl }) {
  const cfg = config(env);
  if (!cfg.ready) throw Object.assign(new Error('Cloudflare is not set up. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to your .env file and restart the server.'), { notConfigured: true });
  const size = sizeFor(prompt);
  let lastErr = null;
  for (const model of cfg.models) {
    try {
      const out = await runOne({ cfg, model, prompt, size, signal, fetchImpl });
      return { ...out, model, size };
    } catch (e) {
      if (signal && signal.aborted) throw e;
      lastErr = e;
      log(`${model}: ${String(e && e.message || e).slice(0, 160)}`);
      // 5035 = "this model needs a Workers Paid plan": skip it and try the next free model.
      const paidOnly = e && e.code === 5035;
      if (e && (e.status === 401 || e.status === 403) && !paidOnly) break; // wrong token/permission: other models will not help
    }
  }
  const code = lastErr && lastErr.code;
  const text = String(lastErr && lastErr.message || '');
  const msg = code === 9109
    ? 'This Cloudflare token is not allowed to use this account. In the Cloudflare dashboard, edit the token and set Account Resources to this account.'
    : (lastErr && (lastErr.status === 401 || lastErr.status === 403))
      ? 'Cloudflare refused the token. It needs the "Workers AI: Read" and "Workers AI: Edit" permissions (Read alone only lists models) for this account, and the Account ID must match.'
      : /daily free allocation|neurons|quota/i.test(text) ? 'Today\'s free Cloudflare image allowance is used up. It resets daily; try again later.'
      : /capacity/i.test(text) ? 'Cloudflare is busy right now (model capacity). Try again in a minute.'
      : 'Cloudflare could not make the picture just now: ' + text.slice(0, 160);
  throw Object.assign(new Error(msg), { cloudflare: true });
}

// Startup self-test: confirms this computer can reach Cloudflare and that the token can really use Workers AI.
// It only reads (no picture is made here, so no free allowance is used).
async function check({ env = process.env, fetchImpl = fetch } = {}) {
  const cfg = config(env);
  if (!cfg.ready) return { ok: false, reason: 'not set up (add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to .env)' };

  // 1. Is the token string accepted by Cloudflare? User tokens verify on /user/tokens/verify,
  //    account tokens on /accounts/<id>/tokens/verify, so both are tried.
  let tokenOk = false, tokenReason = '', scopeProblem = false;
  for (const path of ['/user/tokens/verify', `/accounts/${cfg.accountId}/tokens/verify`]) {
    try {
      const res = await fetchImpl(cfg.base + path, { headers: { Authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(12000) });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.success !== false) { tokenOk = true; break; }
      const first = (data && data.errors && data.errors[0]) || {};
      tokenReason = first.message || `HTTP ${res.status}`;
      if (first.code === 9109) { scopeProblem = true; break; }
    } catch (e) {
      return { ok: false, reason: 'cannot reach Cloudflare from this computer (' + String(e && (e.cause && e.cause.code || e.message) || e).slice(0, 80) + '). Check the internet connection or firewall.' };
    }
  }

  // 2. Can this token use Workers AI on this account? (a read: it lists models, it does not draw anything)
  let aiErr = null;
  try {
    const res = await fetchImpl(`${cfg.base}/accounts/${cfg.accountId}/ai/models/search`, { headers: { Authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(12000) });
    const data = await res.json().catch(() => null);
    if (res.ok && data && data.success !== false) return { ok: true };
    if (res.status === 429) return { ok: true }; // busy right now, but the token was accepted
    const first = (data && data.errors && data.errors[0]) || {};
    aiErr = { status: res.status, code: first.code, message: first.message || `HTTP ${res.status}` };
  } catch (e) {
    if (!tokenOk) return { ok: false, reason: 'Cloudflare refused the token: ' + (tokenReason || 'unknown error') };
    return { ok: true }; // the token verified fine; the extra read failed for another reason
  }

  if (aiErr && (aiErr.code === 9109 || scopeProblem)) {
    return { ok: false, reason: 'this token is not allowed to use Account ' + cfg.accountId.slice(0, 6) + '… . In the Cloudflare dashboard, edit the token and set Account Resources to that account.' };
  }
  if (!tokenOk) {
    // Cloudflare does not recognise this token at all (revoked, expired or rolled after it leaked).
    return { ok: false, reason: 'Cloudflare refused the token: ' + (tokenReason || 'unknown error') + '. Create a new token with the "Workers AI: Read" and "Workers AI: Edit" permissions, put it in .env and restart.' };
  }
  if (aiErr && (aiErr.code === 10000 || /auth/i.test(aiErr.message))) {
    return { ok: false, reason: 'the token is valid but Cloudflare refuses Workers AI with it (' + aiErr.message + '). Give it the "Workers AI: Read" and "Workers AI: Edit" permissions, then restart the server.' };
  }
  return { ok: false, reason: 'Cloudflare would not let this token use Workers AI: ' + String(aiErr && aiErr.message || 'unknown error') };
}

// Says what is missing without showing any secret (used by /api/health).
function status(env = process.env) {
  const c = config(env);
  return { accountId: /^[0-9a-f]{32}$/i.test(c.accountId) ? 'ok' : c.accountId ? 'wrong format (must be 32 letters/digits)' : 'missing', token: c.token.length > 20 ? 'ok' : c.token ? 'too short' : 'missing', tokenStartsWith: c.token ? c.token.slice(0, 8) : '', tokenLength: c.token.length };
}


// ---- Free chat fallback: when Ollama refuses every key (HTTP 402 and similar), answer with Cloudflare Workers AI instead ----
const CHAT_GENERAL = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct'];
const CHAT_FAST = ['@cf/meta/llama-3.1-8b-instruct', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'];
const CHAT_CODE = ['@cf/qwen/qwen2.5-coder-32b-instruct', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'];
function chatModelsFor(ollamaModel, env = process.env) {
  const forced = String(env.CF_CHAT_MODELS || '').split(/[,\n]/).map(x => x.trim()).filter(m => /^@cf\/[\w./-]+$/.test(m));
  if (forced.length) return forced;
  const n = String(ollamaModel || '').toLowerCase();
  if (/coder|code|devstral/.test(n)) return CHAT_CODE;
  if (/20b|12b|8b|7b|mini|small|swift/.test(n)) return CHAT_FAST;
  return CHAT_GENERAL;
}
const ndjsonLine = o => new TextEncoder().encode(JSON.stringify(o) + '\n');

// Same shape as the Ollama request() helper: returns a Response in Ollama's format, or null when this fallback cannot help.
async function chatFallback(path, init = {}, { env = process.env, fetchImpl = fetch, log = () => {} } = {}) {
  if (path !== '/api/chat') return null;
  const cfg = config(env);
  if (!cfg.ready || String(env.CF_CHAT_FALLBACK || 'true').toLowerCase() === 'false') return null;
  let body; try { body = JSON.parse(init.body || '{}'); } catch (_) { return null; }
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  if (msgs.some(m => m && Array.isArray(m.images) && m.images.length)) return null; // pictures need a vision model; leave the original error
  const messages = msgs.map(m => ({ role: ['system', 'assistant'].includes(m.role) ? m.role : 'user', content: String(m.content == null ? '' : m.content) }));
  const stream = body.stream !== false;
  const max = Math.min(8192, Math.max(256, Number(body.options && body.options.num_predict) || 4096));
  const url = `${cfg.base}/accounts/${cfg.accountId}/ai/v1/chat/completions`;
  let lastErr = null;
  for (const model of chatModelsFor(body.model, env)) {
    try {
      const res = await fetchImpl(url, {
        method: 'POST', signal: init.signal,
        headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, stream, max_tokens: max, temperature: 0.7 })
      });
      if (!res.ok) { lastErr = new Error(`HTTP ${res.status}`); log(`chat ${model}: HTTP ${res.status}`); if (res.status === 401 || res.status === 403) break; continue; }
      const meta = { 'x-saarthi-provider': 'cloudflare', 'x-saarthi-model': model };
      if (!stream) {
        const data = await res.json();
        const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content || (data.result && data.result.response) || '';
        if (!String(text).trim()) { lastErr = new Error('empty'); continue; }
        const r = new Response(JSON.stringify({ model, message: { role: 'assistant', content: String(text) }, done: true }), { status: 200, headers: { 'Content-Type': 'application/json', ...meta } });
        r.keyIndex = -1; return r;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '', sent = false, closed = false;
      const out = new ReadableStream({
        async pull(ctl) {
          try {
            for (;;) {
              const nl = buf.indexOf('\n');
              if (nl === -1) {
                const { done, value } = await reader.read();
                if (done) { if (!closed) { closed = true; ctl.enqueue(ndjsonLine({ model, message: { role: 'assistant', content: '' }, done: true })); } return ctl.close(); }
                buf += dec.decode(value, { stream: true }); continue;
              }
              const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
              if (!line.startsWith('data:')) continue;
              const payload = line.slice(5).trim();
              if (payload === '[DONE]') { closed = true; ctl.enqueue(ndjsonLine({ model, message: { role: 'assistant', content: '' }, done: true })); return ctl.close(); }
              let j; try { j = JSON.parse(payload); } catch (_) { continue; }
              const d = j.choices && j.choices[0] && j.choices[0].delta || {};
              const think = d.reasoning_content || d.reasoning || '';
              const text = d.content || '';
              if (think) { sent = true; ctl.enqueue(ndjsonLine({ model, message: { role: 'assistant', thinking: think }, done: false })); return; }
              if (text) { sent = true; ctl.enqueue(ndjsonLine({ model, message: { role: 'assistant', content: text }, done: false })); return; }
            }
          } catch (e) { ctl.error(e); }
        },
        cancel() { try { reader.cancel(); } catch (_) {} }
      });
      const r = new Response(out, { status: 200, headers: { 'Content-Type': 'application/x-ndjson', ...meta } });
      r.keyIndex = -1; return r;
    } catch (e) { if (init.signal && init.signal.aborted) throw e; lastErr = e; log(`chat ${model}: ${String(e && e.message || e).slice(0, 120)}`); }
  }
  log('Cloudflare chat fallback failed: ' + String(lastErr && lastErr.message || lastErr));
  return null;
}

module.exports = { config, status, check, generate, chatFallback, chatModelsFor, localEnhance, sizeFor, DEFAULT_MODELS };
