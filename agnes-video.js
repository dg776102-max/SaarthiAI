'use strict';
// Long AI video: plan scenes, generate each clip with Agnes Video (agnes-video-2.5-flash by default; AGNES_VIDEO_MODEL=agnes-video-2.5 is the paid one), start each scene from the last
// frame of the previous one, then join everything into one MP4 with ffmpeg. Fully automatic.
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
const BASE = String(process.env.AGNES_API_BASE_URL || 'https://apihub.agnes-ai.com').replace(/\/+$/, '');
const MODEL = process.env.AGNES_VIDEO_MODEL || 'agnes-video-2.5-flash';
const FPS = +process.env.AGNES_FPS || 24;
const CLIP_SEC = Math.max(4, Math.min(12, +process.env.AGNES_CLIP_SECONDS || 10)); // the API allows 4-12 s per clip
const FLASH = /flash/i.test(MODEL); // the flash model only renders 720P
const frames = new Map(); // short-lived last frames, fetched by the video service through /api/video/frame
const publicBase = () => String(process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const DIR = path.join(os.tmpdir(), 'saarthi-video');
const jobs = new Map();
const key = () => String(process.env.AGNES_API_KEY || '').trim();
const enabled = () => !!key();
let FFMPEG = 'ffmpeg'; try { FFMPEG = require('ffmpeg-static') || 'ffmpeg'; } catch (_) {}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const POLL_MS = +process.env.AGNES_POLL_MS || 5000;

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
async function createClip(prompt, aspect, resolution, seconds, image) {
  const size = !FLASH && resolution === '1080p' ? '1080P' : '720P';
  const body = { model: MODEL, prompt, mode: image ? 'keyframe' : 'text', seconds: String(seconds), size, aspect_ratio: ASPECTS[aspect] ? aspect : '16:9', n: 1 };
  if (image) body.first_frame = image;
  let r = await api('POST', BASE + '/v1/videos', body);
  if (!r.ok && image && r.status === 400) { delete body.first_frame; body.mode = 'text'; r = await api('POST', BASE + '/v1/videos', body); } // frame refused: still make the scene
  if (!r.ok) throw new Error(`Video create HTTP ${r.status} ${r.text}`);
  const id = r.json && (r.json.video_id || r.json.id || r.json.task_id);
  if (!id) throw new Error('No video id in response');
  return String(id);
}
async function waitClip(id) {
  const t0 = Date.now();
  while (Date.now() - t0 < 15 * 60000) {
    await sleep(POLL_MS);
    const r = await api('GET', BASE + '/agnesapi?video_id=' + encodeURIComponent(id) + '&model_name=' + encodeURIComponent(MODEL));
    if (!r.ok && r.status !== 202) { if (r.status >= 500 || r.status === 429) continue; throw new Error(`Video status HTTP ${r.status} ${r.text}`); }
    const j = r.json || {};
    if (j.status === 'failed') throw new Error('Video clip failed: ' + JSON.stringify(j.error || j).slice(0, 160));
    if (j.status === 'completed' && /^https?:\/\//i.test(j.url || '')) return j.url;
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
  const want = Math.min(120, Math.max(4, Math.round(seconds)));
  const total = Math.max(1, Math.ceil(want / CLIP_SEC));
  const each = Math.max(4, Math.min(12, Math.ceil(want / total)));
  const [w, h] = dims(aspect, resolution);
  const job = { id, status: 'planning', step: 'Planning the scenes…', done: 0, total, seconds: total * each, aspect, resolution, width: w, height: h, created: Date.now() };
  jobs.set(id, job);
  (async () => {
    const work = path.join(DIR, id); fs.mkdirSync(work, { recursive: true });
    try {
      const plan = await planScenes({ idea, count: total, secsPerClip: each, aspect, nvidia });
      job.status = 'rendering'; const files = []; let image = '';
      for (let i = 0; i < total; i++) {
        job.step = `Making scene ${i + 1} of ${total}…`;
        const prompt = (plan.style ? `Style: ${plan.style}. ` : '') + plan.scenes[i];
        const cid = await createClip(prompt, aspect, resolution, each, image);
        const url = await waitClip(cid);
        const f = path.join(work, `c${i}.mp4`); await download(url, f); files.push(f); job.done = i + 1;
        if (i < total - 1) { // last frame becomes the first frame of the next scene so the shots match
          try { const jpg = path.join(work, `l${i}.jpg`); await run(FFMPEG, ['-y', '-sseof', '-0.2', '-i', f, '-frames:v', '1', '-q:v', '3', jpg], 60000); const jpeg = fs.readFileSync(jpg);
            if (publicBase()) { const t = crypto.randomBytes(16).toString('hex'); frames.set(t, jpeg); setTimeout(() => frames.delete(t), 30 * 60000).unref(); image = publicBase() + '/api/video/frame?t=' + t; }
            else image = 'data:image/jpeg;base64,' + jpeg.toString('base64'); } catch (_) { image = ''; }
        }
      }
      job.step = 'Joining the scenes…'; job.status = 'joining';
      const out = path.join(DIR, id + '.mp4');
      if (files.length === 1 && resolution === '720p') fs.copyFileSync(files[0], out);
      else {
        const join = async audio => {
          const args = ['-y']; files.forEach(f => args.push('-i', f));
          const chain = files.map((_, i) => `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${FPS}[v${i}]` + (audio ? `;[${i}:a]aresample=44100,aformat=channel_layouts=stereo[a${i}]` : '')).join(';') + ';' + files.map((_, i) => `[v${i}]` + (audio ? `[a${i}]` : '')).join('') + `concat=n=${files.length}:v=1:a=${audio ? 1 : 0}[v]` + (audio ? '[a]' : '');
          args.push('-filter_complex', chain, '-map', '[v]');
          if (audio) args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '128k');
          args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out);
          await run(FFMPEG, args, 600000);
        };
        try { await join(true); } catch (_) { await join(false); } // keep the sound when every clip has it
      }
      job.file = out; job.status = 'done'; job.step = 'Your video is ready.';
    } catch (e) { job.status = 'error'; job.error = String(e.message || e).replace(/sk-[A-Za-z0-9_-]+/g, '***').slice(0, 300); job.step = 'Could not finish the video.'; console.warn('[VIDEO]', job.error); }
    finally { try { fs.rmSync(work, { recursive: true, force: true }); } catch (_) {} }
  })();
  return job;
}
setInterval(() => { for (const [id, j] of jobs) if (Date.now() - j.created > 3600000) { try { j.file && fs.unlinkSync(j.file); } catch (_) {} jobs.delete(id); } }, 600000).unref();
module.exports = { enabled, start, jobs, publicJob, dims, frames, flash: FLASH };
