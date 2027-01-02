'use strict';
/*
 * Saarthi's video editor. A model (or the fallback below) turns a sentence into a small edit plan; only the checked
 * plan reaches ffmpeg, and text is passed in files, so nothing the person or a model writes becomes part of a command.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const FONTS = path.join(__dirname, 'static', 'video-fonts');
const EXT = { mp4: 'video', m4v: 'video', mov: 'video', webm: 'video', mkv: 'video', avi: 'video', mpg: 'video', mpeg: 'video', ts: 'video', mts: 'video', m2ts: 'video', '3gp': 'video', '3g2': 'video', flv: 'video', ogv: 'video', jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', mp3: 'audio', m4a: 'audio', wav: 'audio', ogg: 'audio', aac: 'audio' };
// Keep below Render's request-size ceiling while leaving room for HTTP overhead.
const MAX_FILE = 90 * 1024 * 1024, MAX_USER = 250 * 1024 * 1024, MAX_FILES = 12, MAX_SECONDS = 90, KEEP = 60 * 60000;
const SIZES = { '16:9': [854, 480, 1280, 720], '9:16': [480, 854, 720, 1280], '1:1': [480, 480, 720, 720] };
const LOOKS = {
  warm: 'colorbalance=rs=0.08:gs=0.02:bs=-0.08,eq=saturation=1.08',
  cool: 'colorbalance=rs=-0.07:bs=0.09',
  bw: 'hue=s=0,eq=contrast=1.08',
  cinematic: 'eq=contrast=1.1:saturation=0.9:brightness=-0.02,colorbalance=rs=0.05:bs=-0.03:rh=0.04:bh=-0.04',
  vivid: 'eq=contrast=1.06:saturation=1.35'
};
const CROSS = 0.5;
const num = (v, min, max, fallback) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; };
const COLORS = { white: 'ffffff', black: '000000', yellow: 'ffe600', red: 'ff3b30', blue: '2f7bff', green: '34c759', orange: 'ff9500', pink: 'ff5fa2', cyan: '32d7e0' };
const color = v => (COLORS[String(v).toLowerCase()] ? String(v).toLowerCase() : /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v).toLowerCase() : 'white');

function ffmpegPath() {
  try { const p = require('ffmpeg-static'); if (p && fs.existsSync(p)) return p; } catch (_) {}
  return 'ffmpeg';
}

function run(args, { timeout = 15 * 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), ['-hide_banner', '-nostdin', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', d => { err = (err + d).slice(-6000); });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('error', e => { clearTimeout(timer); reject(new Error('ffmpeg is not available: ' + e.message)); });
    child.on('close', code => { clearTimeout(timer); resolve({ code, err }); });
  });
}
async function ff(args) {
  const r = await run(args);
  if (r.code !== 0) throw new Error('The video could not be rendered. ' + (r.err.split('\n').filter(l => /error|invalid|no such|failed/i.test(l)).pop() || '').slice(0, 200));
}
async function probe(file) {
  const { err } = await run(['-i', file], { timeout: 60000 });
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(err), v = /Stream #[^\n]*Video:[^\n]*?, (\d{2,5})x(\d{2,5})/.exec(err);
  return { duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, width: v ? +v[1] : 0, height: v ? +v[2] : 0, hasVideo: Boolean(v), hasAudio: /Stream #[^\n]*Audio:/.test(err) };
}

// Turns whatever the model wrote into a plan that is safe to render.
function normalize(plan, files) {
  const p = plan && typeof plan === 'object' ? plan : {};
  const visual = files.filter(f => f.kind !== 'audio');
  if (!visual.length) throw new Error('Add at least one video or picture.');
  const pick = n => (Number.isInteger(+n) && files[+n] && files[+n].kind !== 'audio' ? +n : -1);
  let clips = (Array.isArray(p.clips) ? p.clips : []).slice(0, 20).map(c => ({ c, i: pick(c && c.file) })).filter(x => x.i >= 0);
  if (!clips.length) clips = files.map((f, i) => ({ c: {}, i })).filter(x => files[x.i].kind !== 'audio');
  let total = 0;
  const out = [];
  for (const { c, i } of clips) {
    const f = files[i];
    const speed = f.kind === 'video' ? num(c.speed, 0.25, 4, 1) : 1;
    const start = f.kind === 'video' ? num(c.start, 0, Math.max(0, f.duration - 0.2), 0) : 0;
    const end = f.kind === 'video' ? num(c.end, start + 0.2, f.duration || MAX_SECONDS, f.duration || MAX_SECONDS) : num(c.seconds ?? c.end, 1, 20, 3);
    let seconds = (end - start) / speed;
    seconds = Math.min(seconds, MAX_SECONDS - total);
    if (seconds < 0.2) break;
    total += seconds;
    out.push({ file: i, start, speed, seconds: +seconds.toFixed(3), mute: Boolean(c.mute), zoom: Boolean(c.zoom ?? p.zoom) });
  }
  const texts = (Array.isArray(p.texts) ? p.texts : []).slice(0, 12).filter(t => t && String(t.text || '').trim()).map(t => {
    const start = num(t.start, 0, Math.max(0, total - 0.2), 0);
    return { text: String(t.text).replace(/[\x00-\x09\x0b-\x1f]/g, ' ').trim().slice(0, 200), start, end: num(t.end, start + 0.2, total, total),
      position: ['top', 'center', 'bottom'].includes(t.position) ? t.position : 'bottom', size: ['small', 'medium', 'big'].includes(t.size) ? t.size : 'medium', color: color(t.color) };
  });
  const m = p.music && typeof p.music === 'object' ? p.music : null;
  const audioFile = files.findIndex(f => f.kind === 'audio');
  const music = m || audioFile >= 0 ? { query: String((m && m.query) || '').replace(/[^\p{L}\p{N} -]/gu, '').trim().slice(0, 60), file: audioFile, volume: num(m && m.volume, 0.05, 1.5, 0.35) } : null;
  if (music && music.file < 0 && !music.query) music.query = 'calm background';
  const transition = ['cut', 'fade', 'crossfade'].includes(p.transition) ? p.transition : p.fade ? 'fade' : 'cut';
  return { transition, look: LOOKS[p.look] ? p.look : '', fill: Boolean(p.fill), cutSilence: Boolean(p.cutSilence), aspect: SIZES[p.aspect] ? p.aspect : (() => { const f = files[out[0].file]; return f.height > f.width ? '9:16' : '16:9'; })(), hd: Boolean(p.hd), clips: out, texts, music, originalVolume: num(p.originalVolume, 0, 2, 1), seconds: +total.toFixed(2) };
}

function planPrompt(instruction, files) {
  return [
    { role: 'system', content: 'You are a video editor. Reply with ONLY one JSON object, no other text:\n{"aspect":"16:9"|"9:16"|"1:1","hd":false,"transition":"cut"|"fade"|"crossfade","look":""|"warm"|"cool"|"bw"|"cinematic"|"vivid","zoom":false,"fill":false,"cutSilence":false,"originalVolume":1,"clips":[{"file":0,"start":0,"end":5,"speed":1,"mute":false}],"texts":[{"text":"...","start":0,"end":3,"position":"top"|"center"|"bottom","size":"small"|"medium"|"big","color":"white"}],"music":{"query":"lofi","volume":0.35}}\nfile is the number in the list. clips play in the order written; a picture uses "seconds". start and end are seconds inside that file. Text times are seconds of the finished video. Leave "music" out unless music is wanted; query is 1 or 2 words for a music search. Keep everything under ' + MAX_SECONDS + ' seconds. Edit like a good human editor: cutSilence true for someone talking, fill true to turn wide video into vertical, zoom true for slow movement on photos, short captions that follow the story. If asked to make it nice without details, use crossfade, a fitting look and soft music. Otherwise add only what was asked for.' },
    { role: 'user', content: 'FILES:\n' + files.map((f, i) => `${i}: ${f.name} (${f.kind}${f.kind === 'video' ? `, ${f.duration.toFixed(1)} s, ${f.width}x${f.height}${f.hasAudio ? ', has sound' : ', silent'}` : f.kind === 'audio' ? `, ${f.duration.toFixed(1)} s` : ''})`).join('\n') + '\n\nEDIT: ' + instruction }
  ];
}
// Used when no model answers: every clip in order, quoted words as a title, music if it was mentioned.
function simplePlan(instruction) {
  const t = String(instruction || ''), quoted = /["“']([^"”']{1,120})["”']/.exec(t), mood = /\b(lofi|happy|calm|epic|sad|romantic|party|cinematic|funny)\b/i.exec(t);
  return { aspect: /vertical|short|reel|9:16|tiktok/i.test(t) ? '9:16' : /square|1:1/i.test(t) ? '1:1' : undefined, transition: /cross ?fade|smooth|transition/i.test(t) ? 'crossfade' : /\bfade/i.test(t) ? 'fade' : 'cut', look: (/\b(warm|cool|cinematic|vivid)\b/i.exec(t) || [])[1]?.toLowerCase() || (/black (and|&) white|\bb&w\b/i.test(t) ? 'bw' : ''), zoom: /\bzoom/i.test(t), fill: /\b(fill|crop)\b/i.test(t), cutSilence: /silence|pause|jump ?cut/i.test(t), hd: /\bhd\b|720/i.test(t),
    texts: quoted ? [{ text: quoted[1], start: 0, end: 4, position: 'bottom' }] : [], music: /music|song|gaana/i.test(t) ? { query: mood ? mood[1].toLowerCase() : 'calm background' } : undefined };
}
async function makePlan(instruction, files, ask) {
  try {
    const reply = await ask(planPrompt(instruction, files));
    const json = /\{[\s\S]*\}/.exec(String(reply || '').replace(/<(think|thought)>[\s\S]*?<\/\1>/g, ''));
    return { plan: normalize(JSON.parse(json[0]), files), usedModel: true };
  } catch (_) { return { plan: normalize(simplePlan(instruction), files), usedModel: false }; }
}

// Captions are drawn from a subtitle file, so the words never appear in the ffmpeg command.
const stamp = t => { const c = Math.max(0, Math.round(t * 100)); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
function subtitles(texts, w, h) {
  const lines = texts.map(t => {
    const hex = COLORS[t.color] || t.color.slice(1), bgr = hex.slice(4, 6) + hex.slice(2, 4) + hex.slice(0, 2);
    const size = Math.round(Math.min(w, h) * { small: 0.06, medium: 0.09, big: 0.13 }[t.size]);
    const font = /[\u0900-\u097F]/.test(t.text) ? '\\fnFreeSans' : ''; // Hindi letters
    const words = t.text.replace(/[{}]/g, '').replace(/\\/g, '/').replace(/\n/g, '\\N');
    return `Dialogue: 0,${stamp(t.start)},${stamp(t.end)},T,,0,0,0,,{${font}\\an${{ top: 8, center: 5, bottom: 2 }[t.position]}\\fs${size}\\1c&H${bgr}&\\bord${Math.max(2, Math.round(size / 14))}}${words}`;
  });
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${w}\nPlayResY: ${h}\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV\nStyle: T,DejaVu Sans,40,&H00FFFFFF,&H00000000,-1,1,3,0,2,${Math.round(w * 0.05)},${Math.round(w * 0.05)},${Math.round(h * 0.08)}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${lines.join('\n')}\n`;
}
const tempo = speed => { const parts = []; let s = speed; while (s > 2) { parts.push('atempo=2'); s /= 2; } while (s < 0.5) { parts.push('atempo=0.5'); s *= 2; } parts.push('atempo=' + s.toFixed(4)); return parts.join(','); };
const ENCODE = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p', '-threads', '1', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2'];

// Jump cuts: split talking clips where nobody is speaking, the way an editor trims dead air.
async function withoutSilence(clips, files) {
  const out = [];
  for (const c of clips) {
    const f = files[c.file], span = c.seconds * c.speed;
    if (f.kind !== 'video' || !f.hasAudio || c.mute) { out.push(c); continue; }
    const { err } = await run(['-ss', String(c.start), '-t', String(span), '-i', f.path, '-vn', '-af', 'silencedetect=noise=-35dB:d=0.6', '-f', 'null', '-']);
    const starts = [...err.matchAll(/silence_start: (-?[\d.]+)/g)].map(m => Math.max(0, +m[1])), ends = [...err.matchAll(/silence_end: ([\d.]+)/g)].map(m => +m[1]);
    const keep = [];
    let at = 0;
    starts.forEach((from, i) => { if (from - at > 0.3) keep.push([at, Math.min(span, from + 0.12)]); at = Math.max(at, (ends[i] ?? span) - 0.12); });
    if (span - at > 0.3) keep.push([at, span]);
    if (!keep.length) { out.push(c); continue; }
    for (const [from, to] of keep) out.push({ ...c, start: c.start + from, seconds: +((to - from) / c.speed).toFixed(3) });
  }
  return out.slice(0, 60);
}

// files: [{path, kind, duration, width, height, hasAudio}], plan from normalize(). Writes the finished MP4 to `out`.
async function render(plan, files, { dir, out, musicPath = '', progress = () => {} }) {
  const [w, h] = SIZES[plan.aspect].slice(plan.hd ? 2 : 0);
  let clips = plan.clips;
  if (plan.cutSilence) { progress('Cutting out the pauses'); clips = await withoutSilence(clips, files); }
  const cross = plan.transition === 'crossfade' && clips.length > 1 && clips.length <= 8 && clips.every(c => c.seconds > CROSS * 2.2);
  const dip = plan.transition === 'fade' || (plan.transition === 'crossfade' && !cross);
  const seconds = +(clips.reduce((a, c) => a + c.seconds, 0) - (cross ? CROSS * (clips.length - 1) : 0)).toFixed(2);
  const parts = [];
  for (const [n, c] of clips.entries()) {
    progress(`Cutting clip ${n + 1} of ${clips.length}`);
    const f = files[c.file], part = path.join(dir, `part${n}.mp4`);
    const fade = dip && c.seconds > 1 ? `,fade=t=in:d=0.4,fade=t=out:st=${(c.seconds - 0.4).toFixed(3)}:d=0.4` : '';
    const frame = plan.fill ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}` : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`;
    const zoom = c.zoom ? `,scale=w='trunc(${w}*(1+0.12*min(t/${c.seconds},1))/2)*2':h=-2:eval=frame,crop=${w}:${h}` : '';
    const video = `[0:v]setpts=PTS/${c.speed},${frame},setsar=1,fps=30${zoom}${plan.look ? ',' + LOOKS[plan.look] : ''}${fade},format=yuv420p[v]`;
    const sound = f.kind === 'video' && f.hasAudio && !c.mute;
    const input = f.kind === 'image' ? ['-loop', '1', '-i', f.path] : ['-ss', String(c.start), '-i', f.path];
    const audio = sound ? `[0:a]${tempo(c.speed)},volume=${plan.originalVolume},aresample=44100,apad[a]` : '[1:a]anull[a]';
    await ff([...input, ...(sound ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo']), '-filter_complex', video + ';' + audio, '-map', '[v]', '-map', '[a]', '-t', String(c.seconds), ...ENCODE, part]);
    parts.push(part);
  }
  const joined = path.join(dir, 'joined.mp4');
  progress('Joining the clips');
  if (cross) {
    const graph = [];
    let v = '[0:v]', a = '[0:a]', length = clips[0].seconds;
    for (let i = 1; i < parts.length; i++) {
      graph.push(`${v}[${i}:v]xfade=transition=fade:duration=${CROSS}:offset=${(length - CROSS).toFixed(3)}[v${i}]`, `${a}[${i}:a]acrossfade=d=${CROSS}[a${i}]`);
      v = `[v${i}]`; a = `[a${i}]`; length += clips[i].seconds - CROSS;
    }
    await ff([...parts.flatMap(p => ['-i', p]), '-filter_complex', graph.join(';'), '-map', v, '-map', a, ...ENCODE, joined]);
  } else {
    const list = path.join(dir, 'parts.txt');
    fs.writeFileSync(list, parts.map(p => `file '${p}'`).join('\n'));
    await ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', joined]);
  }
  const texts = plan.texts.filter(t => t.start < seconds);
  if (!texts.length && !musicPath) { fs.copyFileSync(joined, out); return; }
  progress(texts.length ? 'Adding text' + (musicPath ? ' and music' : '') : 'Adding music');
  const draws = [];
  if (texts.length) {
    const file = path.join(dir, 'text.ass');
    fs.writeFileSync(file, subtitles(texts, w, h));
    draws.push(`ass=filename=${file}:fontsdir=${FONTS}`);
  }
  const args = ['-i', joined];
  const graph = [];
  if (draws.length) graph.push(`[0:v]${draws.join(',')}[v]`);
  if (musicPath) {
    args.push('-stream_loop', '-1', '-i', musicPath);
    const fadeAt = Math.max(0, seconds - 2).toFixed(2);
    // The music ducks under speech, then the mix is levelled like a finished video.
    graph.push(`[1:a]aresample=44100,volume=${plan.music.volume},afade=t=out:st=${fadeAt}:d=2[m];[0:a]asplit[voice][key];[m][key]sidechaincompress=threshold=0.04:ratio=8:attack=20:release=500[duck];[voice][duck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,loudnorm=I=-16:TP=-1.5,aresample=44100[a]`);
  }
  await ff([...args, '-filter_complex', graph.join(';'), '-map', draws.length ? '[v]' : '0:v', '-map', musicPath ? '[a]' : '0:a', '-t', String(seconds), ...ENCODE, '-movflags', '+faststart', out]);
}

// Free-to-use music (CC0 or CC BY) from Openverse. Returns {path, credit} or null.
async function findMusic(query, dir, safeFetch) {
  const url = 'https://api.openverse.org/v1/audio/?page_size=8&license=cc0,by&q=' + encodeURIComponent(query);
  const found = await safeFetch(url, { accept: 'application/json', maxBytes: 2 * 1024 * 1024 });
  if (found.status !== 200) return null;
  const results = (JSON.parse(found.body.toString('utf8')).results || []).filter(r => /^https:\/\//.test(r.url || ''));
  for (const r of results.slice(0, 4)) {
    try {
      const got = await safeFetch(r.url, { accept: 'audio/*', maxBytes: 15 * 1024 * 1024 });
      if (got.status !== 200 || got.truncated) continue;
      const file = path.join(dir, 'music.audio');
      fs.writeFileSync(file, got.body);
      if (!(await probe(file)).hasAudio) continue;
      const clip = s => String(s || '').replace(/\s+/g, ' ').slice(0, 80);
      return { path: file, credit: `Music: "${clip(r.title)}" by ${clip(r.creator) || 'unknown'}, CC ${String(r.license || '').toUpperCase()}${r.foreign_landing_url ? ' - ' + r.foreign_landing_url : ''}` };
    } catch (_) {}
  }
  return null;
}

function createVideoEditor({ ask, safeFetch, root = path.join(os.tmpdir(), 'saarthi-video') }) {
  const files = new Map(), jobs = new Map();
  let chain = Promise.resolve(), waiting = 0;
  const drop = (map, id, target) => { try { fs.rmSync(target, { recursive: true, force: true }); } catch (_) {} map.delete(id); };
  function clean() {
    for (const [id, f] of files) if (Date.now() - f.at > KEEP) drop(files, id, f.path);
    for (const [id, j] of jobs) if (j.status !== 'working' && Date.now() - j.at > KEEP) drop(jobs, id, j.dir);
  }
  const mine = email => [...files.values()].filter(f => f.email === email);

  // Stream uploads to disk with backpressure; large videos never accumulate in RAM.
  async function receive(email, name, req) {
    clean();
    const safe = path.basename(String(name || 'clip.mp4')).replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(-80);
    const ext = path.extname(safe).slice(1).toLowerCase();
    if (!EXT[ext]) throw new Error('Use a supported video (MP4, MOV, WebM, MKV, AVI, 3GP), picture or audio file.');
    const old = mine(email);
    let used = old.reduce((a, f) => a + f.size, 0);
    if (old.length >= MAX_FILES) { old.sort((a, b) => a.at - b.at); used -= old[0].size; drop(files, old[0].id, old[0].path); }
    const declared = Number(req.headers && req.headers['content-length']);
    if (Number.isFinite(declared) && declared > MAX_FILE) throw new Error('Each video or media file can be up to 90 MB.');
    fs.mkdirSync(root, { recursive: true });
    const id = crypto.randomBytes(12).toString('hex'), file = path.join(root, id + '.' + ext);
    let size = 0;
    const { Transform } = require('stream');
    const { pipeline } = require('stream/promises');
    const limit = new Transform({
      transform(chunk, encoding, callback) {
        size += chunk.length;
        if (size > MAX_FILE) return callback(new Error('Each video or media file can be up to 90 MB.'));
        if (used + size > MAX_USER) return callback(new Error('Your uploads are full. Remove an older upload or try again later.'));
        callback(null, chunk);
      }
    });
    try {
      await pipeline(req, limit, fs.createWriteStream(file));
      if (!require('./any-file').safeForFfmpeg(file)) throw new Error('Playlists are not supported. Upload the video itself.');
      const info = await probe(file);
      const kind = EXT[ext];
      if (!size || (kind === 'audio' ? !info.hasAudio : !info.hasVideo)) throw new Error('That file is not a readable video, picture or audio file.');
      const record = { id, email, name: safe, kind, path: file, size, at: Date.now(), ...info };
      files.set(id, record);
      return { id, name: safe, kind, duration: info.duration };
    } catch (error) {
      await fs.promises.rm(file, { force: true }).catch(() => {});
      throw error;
    }
  }
  function start(email, ids, instruction) {
    clean();
    const chosen = (Array.isArray(ids) ? ids : []).slice(0, MAX_FILES).map(id => files.get(String(id))).filter(f => f && f.email === email);
    if (!chosen.length) throw new Error('Upload your videos or pictures first.');
    const what = String(instruction || '').trim().slice(0, 2000);
    if (!what) throw new Error('Say how to edit it.');
    if ([...jobs.values()].some(j => j.email === email && j.status === 'working')) throw new Error('Your last video is still rendering.');
    if (waiting >= 3) throw new Error('The editor is busy. Try again in a few minutes.');
    const id = crypto.randomBytes(12).toString('hex'), dir = path.join(root, 'job-' + id);
    const job = { id, email, dir, status: 'working', note: waiting ? 'Waiting for another video to finish' : 'Planning the edit', at: Date.now(), key: crypto.randomBytes(16).toString('hex'), out: path.join(dir, 'saarthi-video.mp4'), credit: '', plan: null };
    jobs.set(id, job);
    waiting++;
    chain = chain.then(async () => {
      try {
        fs.mkdirSync(dir, { recursive: true });
        job.note = 'Planning the edit';
        const { plan, usedModel } = await makePlan(what, chosen, ask);
        job.plan = plan; job.usedModel = usedModel;
        let musicPath = '';
        if (plan.music) {
          if (plan.music.file >= 0) musicPath = chosen[plan.music.file].path;
          else {
            job.note = 'Finding music';
            const music = await findMusic(plan.music.query, dir, safeFetch).catch(() => null);
            if (music) { musicPath = music.path; job.credit = music.credit; }
            else job.warning = 'No music could be downloaded, so the video has none. Upload a song to use it.';
          }
        }
        await render(plan, chosen, { dir, out: job.out, musicPath, progress: note => { job.note = note; } });
        job.status = 'done'; job.note = 'Ready';
      } catch (e) { job.status = 'failed'; job.note = String(e.message || e).slice(0, 300); }
      finally { waiting--; job.at = Date.now(); }
    });
    return id;
  }

  function status(email, id) {
    const j = jobs.get(id);
    if (!j || j.email !== email) return null;
    return { status: j.status, note: j.note, plan: j.plan, usedModel: j.usedModel, credit: j.credit, warning: j.warning || '', url: j.status === 'done' ? `/api/video/out/${j.id}?key=${j.key}` : '' };
  }
  // A <video> tag cannot send a login header, so the link carries its own unguessable key. Safari needs byte ranges.
  function send(id, key, req, res) {
    const j = jobs.get(id);
    if (!j || j.status !== 'done' || j.key !== key || !fs.existsSync(j.out)) { res.writeHead(404); return res.end(); }
    const size = fs.statSync(j.out).size, range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let from = 0, to = size - 1;
    if (range && (range[1] || range[2])) {
      if (range[1]) { from = +range[1]; if (range[2]) to = Math.min(+range[2], size - 1); }
      else from = Math.max(0, size - +range[2]);
      if (from > to) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    }
    res.writeHead(range ? 206 : 200, { 'Content-Type': 'video/mp4', 'Content-Length': to - from + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ...(range ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}) });
    fs.createReadStream(j.out, { start: from, end: to }).pipe(res);
  }
  return { receive, start, status, send, idle: () => chain };
}

module.exports = { createVideoEditor, subtitles, normalize, simplePlan, makePlan, render, probe, findMusic, ffmpegPath, limits: { maxFileBytes: MAX_FILE, maxUserBytes: MAX_USER }, supportedExtensions: Object.keys(EXT) };
