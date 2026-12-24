'use strict';

const endpoint = String(process.env.NVIDIA_IMAGE_ENDPOINT || 'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-dev').trim();
const timeoutMs = Math.max(1000, Math.min(300000, Number(process.env.NVIDIA_IMAGE_TIMEOUT_MS || 120000)));

function abortError() {
  return Object.assign(new Error('NVIDIA image generation cancelled.'), { name: 'AbortError' });
}

function safeProviderMessage(payload) {
  // Never include provider-controlled response text: it could echo credentials or sensitive input.
  const status = payload && typeof payload === 'object' && typeof payload.status === 'string'
    ? payload.status.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40)
    : '';
  return status ? ` Provider status: ${status}.` : '';
}

function imageDimensions(buffer) {
  if (buffer.length > 24 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  // JPEG SOF markers carry the image dimensions. Scan safely without a dependency.
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < buffer.length) {
    if (buffer[offset] !== 0xff) { offset++; continue; }
    while (offset < buffer.length && buffer[offset] === 0xff) offset++;
    if (offset >= buffer.length) break;
    const marker = buffer[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if ([0xd8, 0x01, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7].includes(marker)) continue;
    if (offset + 1 >= buffer.length) break;
    const length = buffer.readUInt16BE(offset);
    if (length < 2 || offset + length > buffer.length) break;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 7) return null;
      return { height: buffer.readUInt16BE(offset + 3), width: buffer.readUInt16BE(offset + 5) };
    }
    offset += length;
  }
  return null;
}

// NVIDIA retires hosted models from time to time (HTTP 410/404), so several are tried in order.
const BASE = 'https://ai.api.nvidia.com/v1/genai/';
const ENDPOINTS = [
  { url: BASE + 'black-forest-labs/flux.1-schnell', kind: 'flux', steps: 4 },
  { url: BASE + 'black-forest-labs/flux.2-klein-4b', kind: 'klein', steps: 4 },
  { url: BASE + 'black-forest-labs/flux.1-dev', kind: 'flux', steps: 30 },
  { url: BASE + 'stabilityai/stable-diffusion-3-5-large', kind: 'sd3', steps: 40 },
  { url: BASE + 'stabilityai/stable-diffusion-3-medium', kind: 'sd3', steps: 28 }
];
function endpointList() {
  const forced = String(process.env.NVIDIA_IMAGE_ENDPOINT || '').split(',').map(x => x.trim()).filter(x => /^https:\/\/[\w.-]+\/[\w./-]+$/.test(x));
  if (!forced.length) return ENDPOINTS;
  return forced.map(url => ({ url, kind: /stable-diffusion/.test(url) ? 'sd3' : /flux\.2-klein/.test(url) ? 'klein' : 'flux', steps: /schnell|klein/.test(url) ? 4 : 30 }));
}
function bodiesFor(ep, prompt, target) {
  const dims = target && target.dims || [1024, 1024];
  const ratio = target && target.ratio || '1:1';
  if (ep.kind === 'klein') { const ok = v => [768, 832, 896, 960, 1024, 1088, 1152, 1216, 1280, 1344].includes(v); return [{ prompt, width: ok(dims[0]) ? dims[0] : 1024, height: ok(dims[1]) ? dims[1] : 1024, seed: 0, steps: ep.steps }]; }
  if (ep.kind === 'sd3') return [{ prompt, cfg_scale: 5, aspect_ratio: ratio, seed: 0, steps: ep.steps, negative_prompt: '' }];
  return [
    { prompt, mode: 'base', cfg_scale: 3.5, width: dims[0], height: dims[1], seed: 0, steps: ep.steps },
    { text_prompts: [{ text: prompt, weight: 1 }], mode: 'base', steps: ep.steps, cfg_scale: 3.5, seed: 0 } // older request shape
  ];
}
function pictureFrom(data) {
  const artifact = data && Array.isArray(data.artifacts) ? data.artifacts[0] : null;
  const reason = String((artifact && artifact.finishReason) || (data && data.finish_reason) || '').toLowerCase();
  if (reason && !['success', 'finished', 'complete', 'completed', 'stop'].includes(reason)) {
    throw new Error(/filter|safety/.test(reason) ? 'NVIDIA filtered the image request.' : 'NVIDIA image generation did not complete successfully.');
  }
  if (artifact && artifact.error) throw new Error('NVIDIA reported an image generation error.');
  const raw = (artifact && artifact.base64) || (data && (data.image || (data.data && data.data[0] && data.data[0].b64_json))) || '';
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('NVIDIA did not return image data.');
  const encoded = raw.replace(/^data:image\/\w+;base64,/i, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) || encoded.length % 4 === 1) throw new Error('NVIDIA returned invalid image data.');
  const buffer = Buffer.from(encoded, 'base64');
  const size = buffer.length ? imageDimensions(buffer) : null;
  if (!size) throw new Error('NVIDIA image data was not a valid picture.');
  return { buffer, ext: buffer[0] === 0x89 ? 'png' : 'jpg', size };
}

async function callOnce(ep, body, apiKey, signal) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try {
    let response;
    try {
      response = await fetch(ep.url, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
    } catch (error) {
      if (signal && signal.aborted) throw abortError();
      if (controller.signal.aborted) throw Object.assign(new Error(`NVIDIA image generation timed out after ${Math.round(timeoutMs / 1000)} seconds.`), { retryNext: true });
      throw Object.assign(new Error('Could not reach the NVIDIA image generation service.'), { retryNext: true });
    }
    let data = null;
    try { data = await response.json(); } catch (_) { /* handled below */ }
    if (!response.ok) throw Object.assign(new Error(`NVIDIA image generation failed (HTTP ${response.status}).${safeProviderMessage(data)}`), { status: response.status });
    if (!data) throw new Error(`NVIDIA returned an invalid JSON response (HTTP ${response.status}).`);
    return pictureFrom(data);
  } finally {
    clearTimeout(timeout);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

async function generate({ prompt, signal, target, log = () => {} } = {}) {
  const apiKey = String(process.env.NVIDIA_API_KEY || '').trim();
  if (!apiKey) throw new Error('NVIDIA image generation is not configured. Set NVIDIA_API_KEY.');
  if (signal && signal.aborted) throw abortError();
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('A non-empty image prompt is required.');
  let lastErr = null;
  for (const ep of endpointList()) {
    const name = ep.url.split('/genai/')[1] || ep.url;
    for (const body of bodiesFor(ep, prompt, target)) {
      try { const out = await callOnce(ep, body, apiKey, signal); out.model = name; return out; }
      catch (e) {
        if (signal && signal.aborted) throw e;
        lastErr = e; log(`${name}: ${e.message}`);
        if (e.status === 422 || e.status === 400) continue;        // wrong request shape: try the other one
        break;                                                        // 404/410/401/429/5xx/timeouts: next model
      }
    }
    if (lastErr && (lastErr.status === 401 || lastErr.status === 403)) break; // key problem: other models will not help
  }
  throw lastErr || new Error('NVIDIA image generation failed.');
}

function check() {
  return { ok: Boolean(String(process.env.NVIDIA_API_KEY || '').trim()) };
}

module.exports = { generate, check };
