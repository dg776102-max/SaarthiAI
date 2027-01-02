'use strict';
/*
 * Reads whatever is attached in the chat bar. Video, audio and pictures go through ffmpeg (a few frames and the
 * spoken words); archives and project files are listed and their text read; other files are described.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { probe, ffmpegPath } = require('./video-editor');

const MAX_BYTES = 90 * 1024 * 1024, MAX_TEXT = 60000;
const MEDIA = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpg|mpeg|mts|m2ts|3gp|3g2|ogv|vob|mxf|rm|rmvb|asf|f4v|divx|m2v|y4m|mp3|wav|m4a|aac|ogg|oga|flac|amr|aiff|wma|opus|ac3|mka|caf|jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?)$/i;

const looksLikeText = buf => {
  const s = buf.subarray(0, 8000);
  if (!s.length) return false;
  let zeros = 0, odd = 0;
  for (const b of s) { if (b === 0) zeros++; else if (b < 9 || (b > 13 && b < 32)) odd++; }
  return zeros <= s.length * 0.005 && odd <= s.length * 0.05 && (s.toString('utf8').match(/\uFFFD/g) || []).length <= s.length * 0.02;
};
const size = n => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

// The readable words inside a binary file (project settings, asset names, version strings).
function words(buf, max = 8000) {
  const seen = new Set();
  let total = 0;
  for (const m of buf.subarray(0, 4 * 1048576).toString('latin1').matchAll(/[\x20-\x7e]{5,200}/g)) {
    const w = m[0].trim();
    if (w.length < 5 || !/[A-Za-z]{3}/.test(w) || seen.has(w)) continue;
    seen.add(w); total += w.length + 1;
    if (total > max) break;
  }
  return [...seen].join('\n');
}

function describe(name, buf, readZip, depth = 0) {
  const head = `File: ${name} (${size(buf.length)})`;
  if (looksLikeText(buf)) return { kind: 'text', text: buf.toString('utf8') };
  if (readZip && buf.length > 22 && buf.readUInt32LE(0) === 0x04034b50) {
    try {
      const zip = readZip(buf), names = zip.names.filter(n => !n.endsWith('/'));
      let out = `${head}\nA zip-based package with ${names.length} files:\n${names.slice(0, 300).join('\n')}\n`, read = 0;
      for (const n of names) {
        if (out.length > MAX_TEXT || read >= 40) break;
        if (!/\.(txt|md|json|xml|ya?ml|csv|js|ts|py|cs|cpp|h|java|html|css|ini|cfg|gradle|toml|kts|gd|lua|shader|srt|vtt|fcpxml|edl)$/i.test(n)) continue;
        try { const t = zip.text(n); if (t && t.length < 200000) { out += `\n--- ${n} ---\n${t.slice(0, 8000)}\n`; read++; } } catch (_) {}
      }
      return { kind: 'archive', text: out };
    } catch (_) {}
  }
  if (!depth && buf[0] === 0x1f && buf[1] === 0x8b) {
    try {
      const inner = zlib.gunzipSync(buf, { maxOutputLength: 16 * 1048576 });
      const got = describe(name.replace(/\.gz$/i, ''), inner, readZip, 1);
      return { kind: 'archive', text: `${head}\nCompressed with gzip. Inside:\n${got.text}` };
    } catch (_) {}
  }
  return { kind: 'binary', text: `${head}\nThis is a binary file, so only its first bytes and the readable words inside it are shown.\nFirst bytes: ${buf.subarray(0, 16).toString('hex')}\n\n${words(buf)}` };
}

// ffmpeg may only read this one local file: no playlists that point at other files or at the network.
function safeForFfmpeg(file) {
  const fd = fs.openSync(file, 'r'), b = Buffer.alloc(512);
  const n = fs.readSync(fd, b, 0, 512, 0);
  fs.closeSync(fd);
  return !/^\s*(#EXTM3U|ffconcat|<\?xml|<MPD|v=0\r?\n)/.test(b.subarray(0, n).toString('latin1').replace(/^\uFEFF|^\xef\xbb\xbf/, ''));
}
function ffmpeg(args) {
  return new Promise(resolve => {
    const child = spawn(ffmpegPath(), ['-hide_banner', '-nostdin', '-y', '-protocol_whitelist', 'file', ...args], { stdio: 'ignore' });
    const timer = setTimeout(() => child.kill('SIGKILL'), 90000);
    child.on('error', () => { clearTimeout(timer); resolve(false); });
    child.on('close', code => { clearTimeout(timer); resolve(code === 0); });
  });
}

async function readMedia(name, file, dir, transcribe) {
  if (!safeForFfmpeg(file)) return null;
  const info = await probe(file);
  if (!info.hasVideo && !info.hasAudio) return null;
  const still = /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?)$/i.test(name) || (info.hasVideo && !info.duration);
  const frames = [];
  if (info.hasVideo) {
    const times = still || info.duration < 1 ? [0] : (info.duration < 6 ? [0.2, 0.75] : [0.1, 0.5, 0.88]).map(f => f * info.duration);
    const edge = still ? 1568 : 768;
    for (const [i, at] of times.entries()) {
      const out = path.join(dir, i + '.jpg');
      if (await ffmpeg(['-ss', at.toFixed(2), '-i', file, '-frames:v', '1', '-vf', `scale='min(${edge},iw)':'min(${edge},ih)':force_original_aspect_ratio=decrease`, '-q:v', '4', '-threads', '1', out]) && fs.existsSync(out)) {
        frames.push('data:image/jpeg;base64,' + fs.readFileSync(out).toString('base64'));
      }
    }
  }
  if (still) return frames.length ? { kind: 'image', text: `Picture: ${name} (${info.width}x${info.height}). It is attached as an image.`, frames } : null;
  const kind = info.hasVideo ? 'video' : 'audio';
  let text = `${kind === 'video' ? 'Video' : 'Audio'} file: ${name}. Length ${info.duration.toFixed(1)} seconds.`;
  if (info.hasVideo) text += ` Picture ${info.width}x${info.height}. ${frames.length} still frame(s) from it are attached as images, in order.`;
  if (!info.hasAudio) text += ' It has no sound.';
  else {
    let spoken = '';
    const mp3 = path.join(dir, 'sound.mp3');
    if (transcribe && await ffmpeg(['-i', file, '-vn', '-t', '600', '-ac', '1', '-ar', '16000', '-b:a', '48k', mp3])) {
      try { spoken = String(await transcribe(fs.readFileSync(mp3)) || '').trim(); } catch (_) {}
    }
    text += spoken ? `\n\nWords spoken in it (first 10 minutes):\n${spoken}` : ' No spoken words could be written out from its sound.';
  }
  return { kind, text, frames };
}

let chain = Promise.resolve(), waiting = 0;
async function receive(rawName, req, { readZip, transcribe } = {}) {
  const name = path.basename(String(rawName || 'file')).replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(-120) || 'file';
  if (Number(req.headers && req.headers['content-length']) > MAX_BYTES) throw new Error('Files can be up to 90 MB.');
  if (waiting >= 4) throw new Error('Saarthi is still reading other files. Try again in a minute.');
  waiting++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saarthi-attach-'));
  try {
    const file = path.join(dir, crypto.randomBytes(8).toString('hex') + path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, ''));
    let got = 0;
    const { Transform } = require('stream');
    const { pipeline } = require('stream/promises');
    await pipeline(req, new Transform({ transform(chunk, _, done) { got += chunk.length; done(got > MAX_BYTES ? new Error('Files can be up to 90 MB.') : null, chunk); } }), fs.createWriteStream(file));
    if (!got) throw new Error('That file is empty.');
    const work = chain.then(async () => {
      let result = MEDIA.test(name) ? await readMedia(name, file, dir, transcribe) : null;
      if (!result) result = describe(name, fs.readFileSync(file), readZip);
      return { name, frames: [], ...result, text: result.text.slice(0, MAX_TEXT) };
    });
    chain = work.catch(() => {});
    return await work;
  } finally {
    waiting--;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { receive, describe, safeForFfmpeg };
