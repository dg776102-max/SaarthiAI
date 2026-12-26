'use strict';
// Long AI video: plan scenes, generate each clip with Agnes Video (agnes-video-v2.0), start each scene from the last
// frame of the previous one, then join everything into one MP4 with ffmpeg. Fully automatic.
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
const BASE = String(process.env.AGNES_API_BASE_URL || 'https://apihub.agnes-ai.com').replace(/\/+$/, '');
const MODEL = process.env.AGNES_VIDEO_MODEL || 'agnes-video-v2.0';
const FPS = +process.env.AGNES_FPS || 24;
const CLIP_FRAMES = +process.env.AGNES_CLIP_FRAMES || 121; // ~5 s per clip
const DIR = path.join(os.tmpdir(), 'saarthi-video');
const jobs = new Map();
let imageField = process.env.AGNES_IMAGE_FIELD || '';
const key = () => String(process.env.AGNES_API_KEY || '').trim();
const enabled = () => !!key();
let FFMPEG = 'ffmpeg'; try { FFMPEG = require('ffmpeg-static') || 'ffmpeg'; } catch (_) {}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const ASPECTS = { '16:9': [16, 9], '9:16': [9, 16], '1:1': [1, 1], '4:3': [4, 3], '3:4': [3, 4], '21:9': [21, 9] };
function dims(aspect, res) {
  const [aw, ah] = ASPECTS[aspect] || ASPECTS['16:9'];
  const short = { '360p': 384, '480p': 480, '720p': 720, '1080p': 1080 }[res] || 720;
  const r32 = n => Math.max(64, Math.round(n / 32) * 32);
  return aw >= ah ? [r32(short * aw / ah), r32(short)] : [r32(short), r32(short * ah / aw)];
}
function run(cmd, args, timeoutMs = 180000) {
  return new Promise((ok, no) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] }); let err = '';
    p.stderr.on('data', d => { err = (err + d).slice(-600); });
    const t = setTimeout(() => { p.kill('SIGKILL'); no(new Error('ffmpeg timed out')); }, timeoutMs);
    p.on('error', e => { clearTimeout(t); no(e); });
    p.on('close', c => { clearTimeout(t); c === 0 ? ok() : no(new Error('ffmpeg failed: ' + err.replace(/\s+/g, ' ').slice(-200))); });
  });
}
function findDeep(o, test, depth = 0) {
  if (depth > 6 || o == null) return '';
  if (typeof o === 'string') return test(o) ? o : '';
  if (Array.isArray(o)) { for (const v of o) { const r = findDeep(v, test, depth + 1); if (r) return r; } return ''; }
  if (typeof o === 'object') { for (const v of Object.values(o)) { const r = findDeep(v, test, depth + 1); if (r) return r; } }
  return '';
}
async function api(method, url, body) {
  const r = await fetch(url, { method, signal: AbortSignal.timeout(60000), headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {}
  return { status: r.status, ok: r.ok, json: j, text: t.slice(0, 300) };
}
async function createClip(prompt, w, h, image) {
  const body = { model: MODEL, prompt, width: w, height: h, num_frames: CLIP_FRAMES, frame_rate: FPS };
  const tryFields = image ? (imageField ? [imageField] : ['image', 'image_url', 'first_frame', 'input_reference']) : [null];
  let last;
  for (const f of [...tryFields, ...(image ? [null] : [])]) {
    const b = { ...body }; if (f) b[f] = image;
    const r = await api('POST', BASE + '/v1/videos', b);
    if (r.ok) { if (f) imageField = f; const id = findDeep(r.json, s => false) || (r.json && (r.json.video_id || r.json.id || r.json.task_id || (r.json.data && (r.json.data.video_id || r.json.data.id)))); if (!id) throw new Error('No video id in response'); return String(id); }
    last = new Error(`Video create HTTP ${r.status} ${r.text}`);
    if (r.status === 401 || r.status === 403 || r.status === 402 || r.status === 429) throw last;
  }
  throw last;
}
async function waitClip(id, onTick) {
  const t0 = Date.now();
  while (Date.now() - t0 < 15 * 60000) {
    await sleep(5000);
    const r = await api('GET', BASE + '/agnesapi?video_id=' + encodeURIComponent(id));
    if (!r.ok && r.status !== 202) { if (r.status >= 500) continue; throw new Error(`Video status HTTP ${r.status} ${r.text}`); }
    const j = r.json || {}; const st = String(findDeep(j, s => /^(queued|pending|processing|running|in_progress|completed|succeeded|success|failed|error|cancel)/i.test(s) && s.length < 20) || '').toLowerCase();
    if (/fail|error|cancel/.test(st)) throw new Error('Video clip failed: ' + JSON.stringify(j).slice(0, 160));
    const url = findDeep(j, s => /^https?:\/\/\S+/i.test(s) && /(\.mp4|\.webm|\.mov|video|download|cdn|oss|storage)/i.test(s));
    if (url && (/complet|succe|success|done/.test(st) || !st)) return url;
    onTick && onTick();
  }
  throw new Error('Video clip timed out');
}
async function download(url, file) {
  const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (!r.ok) throw new Error('Clip download HTTP ' + r.status);
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}
async function planScenes({ idea, count, secsPerClip, aspect, nvidia }) {
  const fallback = () => ({ style: 'cinematic, consistent look, natural lighting', scenes: Array.from({ length: count }, (_, i) => `${idea} — part ${i + 1} of ${count}, the story continues naturally from the previous shot`) });
  if (!nvidia || !nvidia.key) return fallback();
  try {
    const ask = `You are a film director. Turn this video idea into exactly ${count} consecutive scenes of about ${secsPerClip} seconds each that tell one continuous story with the same characters, setting and art style. Aspect ratio ${aspect}.\nIdea: ${idea}\n\nReply with ONLY JSON: {"style":"one sentence describing the shared visual style, characters and setting that every scene must keep","scenes":["scene 1 prompt","scene 2 prompt", ...]}. Each scene prompt: one concrete visual shot with camera movement and action, under 60 words, no dialogue, and it must continue from the end of the previous scene.`;
    const r = await fetch(nvidia.url + '/chat/completions', { method: 'POST', signal: AbortSignal.timeout(40000), headers: { Authorization: 'Bearer ' + nvidia.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'qwen/qwen4-35b-a3b', messages: [{ role: 'user', content: ask }], max_tokens: 3500, stream: false }) });
    if (!r.ok) return fallback();
    const t = String((await r.json()).choices[0].message.content || '').replace(/<(thought|think)>[\s\S]*?<\/\1>/g, '');
    const m = /\{[\s\S]*\}/.exec(t); const j = JSON.parse(m[0]);
    if (!Array.isArray(j.scenes) || j.scenes.length < 1) return fallback();
    const scenes = j.scenes.map(String).slice(0, count); while (scenes.length < count) scenes.push(scenes[scenes.length - 1]);
    return { style: String(j.style || '').slice(0, 400), scenes };
  } catch (_) { return fallback(); }
}
function publicJob(j) { return { id: j.id, status: j.status, step: j.step, done: j.done, total: j.total, error: j.error || '', seconds: j.seconds, aspect: j.aspect, resolution: j.resolution, width: j.width, height: j.height, ready: j.status === 'done' }; }
function start({ idea, seconds, aspect, resolution, nvidia }) {
  fs.mkdirSync(DIR, { recursive: true });
  const id = crypto.randomBytes(8).toString('hex');
  const clipSec = CLIP_FRAMES / FPS;
  const total = Math.max(1, Math.min(25, Math.ceil(Math.min(120, Math.max(4, seconds)) / clipSec)));
  const [w, h] = dims(aspect, resolution);
  const job = { id, status: 'planning', step: 'Planning the scenes…', done: 0, total, seconds: Math.round(total * clipSec), aspect, resolution, width: w, height: h, created: Date.now() };
  jobs.set(id, job);
  (async () => {
    const work = path.join(DIR, id); fs.mkdirSync(work, { recursive: true });
    try {
      const plan = await planScenes({ idea, count: total, secsPerClip: Math.round(clipSec), aspect, nvidia });
      job.status = 'rendering'; const files = []; let image = '';
      for (let i = 0; i < total; i++) {
        job.step = `Making scene ${i + 1} of ${total}…`;
        const prompt = (plan.style ? `Style: ${plan.style}. ` : '') + plan.scenes[i];
        const cid = await createClip(prompt, w, h, image);
        const url = await waitClip(cid);
        const f = path.join(work, `c${i}.mp4`); await download(url, f); files.push(f); job.done = i + 1;
        if (i < total - 1) { // last frame becomes the first frame of the next scene so the shots match
          try { const jpg = path.join(work, `l${i}.jpg`); await run(FFMPEG, ['-y', '-sseof', '-0.2', '-i', f, '-frames:v', '1', '-q:v', '3', jpg], 60000); image = 'data:image/jpeg;base64,' + fs.readFileSync(jpg).toString('base64'); } catch (_) { image = ''; }
        }
      }
      job.step = 'Joining the scenes…'; job.status = 'joining';
      const out = path.join(DIR, id + '.mp4');
      if (files.length === 1) fs.copyFileSync(files[0], out);
      else {
        const args = ['-y']; files.forEach(f => args.push('-i', f));
        const chain = files.map((_, i) => `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${FPS}[v${i}]`).join(';') + ';' + files.map((_, i) => `[v${i}]`).join('') + `concat=n=${files.length}:v=1:a=0[v]`;
        args.push('-filter_complex', chain, '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out);
        await run(FFMPEG, args, 600000);
      }
      job.file = out; job.status = 'done'; job.step = 'Your video is ready.';
    } catch (e) { job.status = 'error'; job.error = String(e.message || e).replace(/sk-[A-Za-z0-9_-]+/g, '***').slice(0, 300); job.step = 'Could not finish the video.'; console.warn('[VIDEO]', job.error); }
    finally { try { fs.rmSync(work, { recursive: true, force: true }); } catch (_) {} }
  })();
  return job;
}
setInterval(() => { for (const [id, j] of jobs) if (Date.now() - j.created > 3600000) { try { j.file && fs.unlinkSync(j.file); } catch (_) {} jobs.delete(id); } }, 600000).unref();
module.exports = { enabled, start, jobs, publicJob, dims };
