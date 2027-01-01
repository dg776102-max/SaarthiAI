'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { Readable } = require('stream');
const v = require('../video-editor');

const files = [{ name: 'a.mp4', kind: 'video', duration: 10, width: 640, height: 360, hasAudio: true }, { name: 'p.jpg', kind: 'image', width: 400, height: 400 }];
test('a plan is clamped to the files and limits', () => {
  const p = v.normalize({ aspect: '7:3', clips: [{ file: 0, start: -5, end: 999, speed: 99 }, { file: 9 }], texts: [{ text: 'hi', color: "white:enable=0" }], music: { query: 'lofi; rm -rf /', volume: 50 } }, files);
  assert.deepStrictEqual([p.aspect, p.clips.length, p.clips[0].start, p.clips[0].speed, p.seconds], ['16:9', 1, 0, 4, 2.5]);
  assert.strictEqual(p.texts[0].color, 'white');
  assert.ok(!/[;\/]/.test(p.music.query));
  assert.strictEqual(p.music.volume, 1.5);
});
test('without a model the words still make an edit', async () => {
  const { plan, usedModel } = await v.makePlan('make a vertical reel with happy music and title "My trip"', files, async () => 'sorry');
  assert.strictEqual(usedModel, false);
  assert.deepStrictEqual([plan.aspect, plan.clips.length, plan.texts[0].text, plan.music.query], ['9:16', 2, 'My trip', 'happy']);
});
test('upload, render with text and music, and read it back', { timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saarthi-vt-'));
  const ff = args => execFileSync(v.ffmpegPath(), ['-y', '-loglevel', 'error', ...args]);
  ff(['-f', 'lavfi', '-i', 'testsrc=s=320x240:d=3', '-f', 'lavfi', '-i', 'sine=d=3', '-shortest', '-pix_fmt', 'yuv420p', path.join(dir, 'a.mp4')]);
  ff(['-f', 'lavfi', '-i', 'color=red:s=200x200:d=1', '-frames:v', '1', path.join(dir, 'p.png')]);
  ff(['-f', 'lavfi', '-i', 'sine=f=300:d=2', path.join(dir, 's.mp3')]);
  const editor = v.createVideoEditor({ root: path.join(dir, 'store'), safeFetch: async () => ({ status: 500 }), ask: async () => JSON.stringify({ fade: true, clips: [{ file: 0, start: 1, end: 3 }, { file: 1, seconds: 2 }], texts: [{ text: "100% 'quoted': text" }], music: { query: 'x' } }) });
  const ids = [];
  for (const name of ['a.mp4', 'p.png', 's.mp3']) ids.push((await editor.receive('me', name, Readable.from([fs.readFileSync(path.join(dir, name))]))).id);
  assert.throws(() => editor.start('someone-else', ids, 'x'), /Upload/);
  const id = editor.start('me', ids, 'join them');
  await editor.idle();
  const s = editor.status('me', id);
  assert.strictEqual(s.status, 'done', s.note);
  assert.strictEqual(editor.status('other', id), null);
  const out = path.join(dir, 'store', 'job-' + id, 'saarthi-video.mp4');
  const info = await v.probe(out);
  assert.ok(info.hasAudio && Math.abs(info.duration - 4) < 0.4, 'duration ' + info.duration);
  assert.strictEqual(info.width, 854);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pauses are cut, clips cross-fade, photos zoom and music ducks', { timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saarthi-vt2-'));
  const ff = args => execFileSync(v.ffmpegPath(), ['-y', '-loglevel', 'error', ...args]);
  // 6 s of picture with sound only in the first and last 2 s
  ff(['-f', 'lavfi', '-i', 'testsrc=s=320x180:d=6', '-f', 'lavfi', '-i', 'sine=d=6', '-af', "volume=enable='between(t,2,4)':volume=0", '-shortest', '-pix_fmt', 'yuv420p', path.join(dir, 'a.mp4')]);
  ff(['-f', 'lavfi', '-i', 'color=green:s=200x300:d=1', '-frames:v', '1', path.join(dir, 'p.png')]);
  ff(['-f', 'lavfi', '-i', 'sine=f=300:d=2', path.join(dir, 's.mp3')]);
  const list = [];
  for (const [name, kind] of [['a.mp4', 'video'], ['p.png', 'image'], ['s.mp3', 'audio']]) list.push({ path: path.join(dir, name), name, kind, ...(await v.probe(path.join(dir, name))) });
  const plan = v.normalize({ cutSilence: true, transition: 'crossfade', look: 'cinematic', zoom: true, fill: true, aspect: '9:16', clips: [{ file: 0 }, { file: 1, seconds: 2 }], texts: [{ text: 'Hi' }] }, list);
  const out = path.join(dir, 'o.mp4');
  await v.render(plan, list, { dir, out, musicPath: list[2].path });
  const info = await v.probe(out);
  // 8 s minus about 1.8 s of silence minus two half-second cross-fades
  assert.ok(info.duration > 4.6 && info.duration < 5.9, 'duration ' + info.duration);
  assert.deepStrictEqual([info.width, info.height, info.hasAudio], [480, 854, true]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('video editor accepts files larger than 10 MB and common video extensions', () => {
  assert.ok(v.limits.maxFileBytes >= 10 * 1024 * 1024);
  assert.ok(v.limits.maxFileBytes <= 100 * 1024 * 1024);
  for (const ext of ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts', '3gp', '3g2', 'flv', 'ogv']) {
    assert.ok(v.supportedExtensions.includes(ext), 'missing video extension: ' + ext);
  }
});
