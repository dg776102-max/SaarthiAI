'use strict';
// NVIDIA Cosmos 3 Nano video generation (hosted). The hosted request/response shape is not fully documented,
// so the probe tries several payload shapes and logs what the API says; generate() uses the first shape that worked.
const URL_ = process.env.NVIDIA_VIDEO_URL || 'https://ai.api.nvidia.com/v1/cosmos/nvidia/cosmos3-nano';
const STATUS = 'https://api.nvcf.nvidia.com/v2/nvcf/pexec/status/';
let shape = process.env.NVIDIA_VIDEO_SHAPE || '';
const SHAPES = {
  official: (p) => ({ model_mode: 'text2video', prompt: p.prompt, resolution: p.res || '480_16_9', num_frames: p.frames, num_inference_steps: 35, fps: p.fps }),
  chat: (p) => ({ messages: [{ role: 'user', content: p.prompt }] }),
  chatx: (p) => ({ messages: [{ role: 'user', content: p.prompt }], size: p.size, num_frames: p.frames, fps: p.fps }),
  flat: (p) => ({ prompt: p.prompt, size: p.size, num_frames: p.frames, fps: p.fps }),
  flatimg: (p) => ({ prompt: p.prompt, size: p.size, num_frames: p.frames, fps: p.fps, ...(p.image ? { image: p.image } : {}) }),
  parts: (p) => ({ messages: [{ role: 'user', content: [{ type: 'text', text: p.prompt }, ...(p.image ? [{ type: 'image_url', image_url: { url: p.image } }] : [])] }], size: p.size, num_frames: p.frames, fps: p.fps })
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
function findVideo(j) { // look for base64 / url in any plausible place
  const seen = [];
  (function walk(v) {
    if (typeof v === 'string') { if (/^https?:\/\/\S+\.(mp4|webm)/i.test(v) || (v.length > 5000 && /^[A-Za-z0-9+/=\s]+$/.test(v.slice(0, 200))) || /^data:video\//.test(v)) seen.push(v); return; }
    if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  })(j);
  return seen[0] || '';
}
async function call(key, body, timeoutMs) {
  let r = await fetch(URL_, { method: 'POST', signal: AbortSignal.timeout(timeoutMs || 120000), headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json', 'NVCF-POLL-SECONDS': '30' }, body: JSON.stringify(body) });
  const t0 = Date.now();
  while (r.status === 202 && Date.now() - t0 < (timeoutMs || 120000)) {
    const id = r.headers.get('nvcf-reqid'); if (!id) break;
    await sleep(3000);
    r = await fetch(STATUS + id, { signal: AbortSignal.timeout(60000), headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' } });
  }
  return r;
}
async function toBuffer(r) {
  const ct = r.headers.get('content-type') || '';
  if (/video|octet-stream/.test(ct)) return Buffer.from(await r.arrayBuffer());
  if (/zip/.test(ct)) throw new Error('zip response (unsupported)');
  const j = await r.json(); const v = (j && j.b64_video) || findVideo(j);
  if (!v) throw new Error('no video in response: ' + JSON.stringify(j).slice(0, 200));
  if (/^https?:/.test(v)) { const d = await fetch(v, { signal: AbortSignal.timeout(120000) }); return Buffer.from(await d.arrayBuffer()); }
  return Buffer.from(v.replace(/^data:video\/\w+;base64,/, '').replace(/\s+/g, ''), 'base64');
}
async function generate({ key, prompt, width = 832, height = 480, seconds = 5, fps = 24, image, timeoutMs }) {
  const p = { prompt, size: `${width}x${height}`, frames: Math.max(5, Math.round(seconds * fps)), fps, image, res: undefined };
  const order = shape ? [shape] : Object.keys(SHAPES);
  let lastErr;
  for (const s of order) {
    try {
      const r = await call(key, SHAPES[s](p), timeoutMs);
      if (!r.ok) { lastErr = new Error(`${s}: HTTP ${r.status} ${(await r.text()).replace(/\s+/g, ' ').slice(0, 160)}`); if (r.status === 401 || r.status === 403 || r.status === 429) throw lastErr; continue; }
      const buf = await toBuffer(r); if (buf.length < 1000) throw new Error('tiny video'); shape = s; return buf;
    } catch (e) { lastErr = e; if (/HTTP (401|403|429)/.test(e.message)) break; }
  }
  throw lastErr || new Error('video failed');
}
async function probe2({ key, log }) {
  const tries = [
    ['https://integrate.api.nvidia.com/v1/chat/completions', { model: 'nvidia/cosmos3-nano', messages: [{ role: 'user', content: 'A red ball rolling on a wooden floor' }], max_tokens: 50 }],
    ['https://integrate.api.nvidia.com/v1/videos', { model: 'nvidia/cosmos3-nano', prompt: 'A red ball rolling on a wooden floor', size: '832x480' }],
    ['https://integrate.api.nvidia.com/v1/videos/sync', { model: 'nvidia/cosmos3-nano', prompt: 'A red ball rolling on a wooden floor', size: '832x480' }],
    ['https://ai.api.nvidia.com/v1/genai/nvidia/cosmos3-nano', { prompt: 'A red ball rolling on a wooden floor' }],
    ['https://ai.api.nvidia.com/v1/cosmos/nvidia/cosmos-3-nano', { messages: [{ role: 'user', content: 'A red ball rolling' }] }],
    ['https://ai.api.nvidia.com/v1/vlm/nvidia/cosmos3-nano', { messages: [{ role: 'user', content: 'A red ball rolling' }] }]
  ];
  for (const [u, b] of tries) {
    try { const r = await fetch(u, { method: 'POST', signal: AbortSignal.timeout(60000), headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(b) }); log(`[VIDEO_PROBE2] ${u.replace('https://', '')}: HTTP ${r.status} ${(await r.text()).replace(/[A-Za-z0-9+/=]{200,}/g, '<b64>').replace(/\s+/g, ' ').slice(0, 220)}`); }
    catch (e) { log(`[VIDEO_PROBE2] ${u}: ${String(e.message).slice(0, 80)}`); }
  }
  try { const r = await fetch('https://integrate.api.nvidia.com/v1/models', { headers: { Authorization: 'Bearer ' + key } }); const j = await r.json(); log('[VIDEO_PROBE2] models with cosmos/video: ' + (j.data || []).map(m => m.id).filter(i => /cosmos|video|wan|veo/i.test(i)).join(', ')); } catch (e) { log('[VIDEO_PROBE2] models ' + e.message); }
}
async function probe({ key, log }) {
  for (const [res, frames] of [['480_16_9', 25], ['480_16_9', 121]]) {
    const t0 = Date.now();
    try {
      const r = await call(key, SHAPES.official({ prompt: 'A red ball rolling on a wooden floor, cinematic', res, frames, fps: 24 }), 300000);
      const ct = r.headers.get('content-type') || ''; const txt = (await r.text()).replace(/[A-Za-z0-9+/=]{200,}/g, '<b64>').replace(/\s+/g, ' ').slice(0, 260);
      log(`[VIDEO_PROBE] official ${res} frames=${frames}: HTTP ${r.status} ${ct} ${Date.now() - t0}ms ${txt}`);
      if (!r.ok) break;
    } catch (e) { log(`[VIDEO_PROBE] official ${frames}: ${String(e.message).slice(0, 120)}`); break; }
  }
  return;
  await probe2({ key, log });
  for (const s of Object.keys(SHAPES)) {
    const t0 = Date.now();
    try {
      const r = await call(key, SHAPES[s]({ prompt: 'A red ball rolling on a wooden floor, cinematic', size: '832x480', frames: 49, fps: 24 }), 240000);
      const ct = r.headers.get('content-type') || '';
      let sn; if (r.ok && /video|octet/.test(ct)) sn = `video bytes ${(await r.arrayBuffer()).byteLength}`; else sn = (await r.text()).replace(/[A-Za-z0-9+/=]{200,}/g, '<base64…>').replace(/\s+/g, ' ').slice(0, 300);
      log(`[VIDEO_PROBE] ${s}: HTTP ${r.status} ${ct} ${Date.now() - t0}ms ${sn}`);
      if (r.ok) break;
    } catch (e) { log(`[VIDEO_PROBE] ${s}: ${String(e.message).slice(0, 120)}`); }
  }
}
module.exports = { generate, probe };
