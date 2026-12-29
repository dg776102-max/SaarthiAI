'use strict';
// Voice with ElevenLabs-style [tags] on Cloudflare Workers AI (Deepgram Aura 2). The voice model has no tag
// support, so each tag is applied by changing speed, pitch and loudness of that part with ffmpeg.
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process');
const { config } = require('./cloudflare');
const FFMPEG = process.env.FFMPEG_PATH || require('ffmpeg-static');
const MODEL = '@cf/deepgram/aura-2-en';
const SPEAKERS = {};
const voices = (prefix, names, speakers) => names.split(' ').forEach((n, i) => { SPEAKERS[prefix + n] = speakers.split(' ')[i]; });
voices('af_', 'bella nicole sarah sky nova alloy jessica river aoede kore', 'asteria luna athena hera thalia andromeda helena aurora cora iris');
voices('am_', 'adam michael echo eric fenrir liam onyx puck santa', 'arcas orion orpheus apollo aries atlas hermes mars zeus');
voices('bf_', 'emma isabella alice lily', 'pandora vesta ophelia callista');
voices('bm_', 'george lewis daniel fable', 'draco hyperion janus odysseus');
const shape = (speed, pitch, volume, extra) => [`asetrate=${Math.round(24000 * pitch)}`, 'aresample=24000', `atempo=${(speed / pitch).toFixed(3)}`, `volume=${volume}`, extra].filter(Boolean).join(',');
const TAGS = {
  excited: shape(1.12, 1.06, 1.25), happy: shape(1.05, 1.04, 1.1), sad: shape(0.86, 0.95, 0.8), angry: shape(1.08, 0.97, 1.6),
  calm: shape(0.93, 0.99, 0.85), serious: shape(0.95, 0.96, 1), whispers: shape(0.92, 1, 0.4, 'highpass=f=450,treble=g=6'),
  shouts: shape(1.05, 1.05, 2.2), slow: shape(0.8, 1, 1), fast: shape(1.25, 1, 1), deep: shape(1, 0.88, 1.05), high: shape(1, 1.14, 1), normal: ''
};
const ALIAS = { whisper: 'whispers', whispering: 'whispers', shout: 'shouts', shouting: 'shouts', slowly: 'slow', quickly: 'fast', excitedly: 'excited', sadly: 'sad', angrily: 'angry', calmly: 'calm' };
const SOUNDS = { pause: ['', 0.8], 'long pause': ['', 1.8], laughs: ['Ha ha, ha ha!', 0], sighs: ['Hhh.', 0.3] };

function parse(text) {
  const parts = []; let filter = '';
  for (const piece of String(text).split(/(\[[a-z ]{3,12}\])/i)) {
    const tag = /^\[([a-z ]+)\]$/i.exec(piece);
    if (tag) {
      const t = ALIAS[tag[1].toLowerCase()] || tag[1].toLowerCase();
      if (t in TAGS) { filter = TAGS[t]; continue; }
      if (t in SOUNDS) { const [say, gap] = SOUNDS[t]; if (say) parts.push({ text: say, filter }); if (gap) parts.push({ gap }); continue; }
    }
    const words = piece.trim();
    if (!/[\p{L}\p{N}]/u.test(words)) continue;
    for (const chunk of words.match(/[\s\S]{1,1500}(?:\s|$)|[\s\S]{1,1500}/g)) parts.push({ text: chunk.trim(), filter });
  }
  return parts;
}
const enabled = () => config().ready && !!FFMPEG;
const supports = text => !/[\u0900-\u0D7F\u0600-\u06FF\u4E00-\u9FFF\u3040-\u30FF]/.test(text); // this model speaks English only
const run = args => new Promise((ok, no) => execFile(FFMPEG, args, { timeout: 60000 }, (e, _o, err) => e ? no(new Error(String(err).slice(-200))) : ok()));

// The voice studio sends ready-made pieces ({text, rate, pitch, vol, whisper} or {gap}) built from its tags and sliders.
function fromStudio(list) {
  const num = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 1));
  let total = 0;
  return (Array.isArray(list) ? list : []).slice(0, 25).map(p => {
    if (p && p.gap) return { gap: num(p.gap, 0.05, 10) };
    const text = String((p && p.say) || '').trim().slice(0, 1500);
    total += text.length;
    if (!text || total > 5000) return null;
    const pitch = num(p.pitch, 0.7, 1.4), rate = Math.min(pitch * 2, Math.max(pitch * 0.5, num(p.rate, 0.5, 2)));
    return { text, filter: shape(rate, pitch, num(p.vol, 0.1, 2.2).toFixed(2), p.whisper ? 'highpass=f=450,treble=g=6,volume=0.6' : '') };
  }).filter(Boolean);
}

async function synth(text, voice, studio) {
  const c = config(), parts = studio ? fromStudio(studio) : parse(text);
  if (!parts.some(p => p.text) || parts.length > 24) throw new Error('Nothing to say, or too many tags.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'));
  try {
    const args = ['-y'], chains = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.gap) args.push('-f', 'lavfi', '-t', String(p.gap), '-i', 'anullsrc=r=24000:cl=mono');
      else {
        const r = await fetch(`${c.base}/accounts/${c.accountId}/ai/run/${MODEL}`, { method: 'POST', signal: AbortSignal.timeout(45000), headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: p.text, speaker: SPEAKERS[voice] || 'asteria', encoding: 'mp3' }) });
        if (!r.ok) throw new Error(`Cloudflare voice HTTP ${r.status} ${(await r.text()).slice(0, 160)}`);
        let audio = Buffer.from(await r.arrayBuffer());
        if (/json/.test(r.headers.get('content-type') || '')) audio = Buffer.from(JSON.parse(audio).result.audio, 'base64');
        const f = path.join(dir, i + '.mp3'); fs.writeFileSync(f, audio); args.push('-i', f);
      }
      chains.push(`[${i}:a]aresample=24000,aformat=channel_layouts=mono${p.filter ? ',' + p.filter : ''}[a${i}]`);
    }
    const out = path.join(dir, 'out.mp3');
    args.push('-filter_complex', chains.join(';') + ';' + parts.map((_, i) => `[a${i}]`).join('') + `concat=n=${parts.length}:v=0:a=1,alimiter=limit=0.95[a]`, '-map', '[a]', '-b:a', '96k', out);
    await run(args);
    return fs.readFileSync(out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
module.exports = { enabled, supports, synth, parse };
