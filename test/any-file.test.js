const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { Readable } = require('stream');
const anyFile = require('../any-file');
const { ffmpegPath } = require('../video-editor');

const upload = (name, buf, opts) => anyFile.receive(name, Object.assign(Readable.from([buf]), { headers: {} }), opts);

test('a video in an old format gives frames and its spoken words', async () => {
  const file = path.join(os.tmpdir(), `any-${process.pid}.avi`);
  execFileSync(ffmpegPath(), ['-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:duration=3', '-f', 'lavfi', '-i', 'sine=duration=3', '-shortest', file], { stdio: 'ignore' });
  const got = await upload('clip.avi', fs.readFileSync(file), { transcribe: async () => 'hello there' });
  fs.rmSync(file);
  assert.strictEqual(got.kind, 'video');
  assert.strictEqual(got.frames.length, 2);
  assert.match(got.text, /hello there/);
});

test('project files and unknown binaries are described, never refused', () => {
  assert.strictEqual(anyFile.describe('edit.prproj', zlib.gzipSync('<Project name="Trip"/>')).kind, 'archive');
  const bin = anyFile.describe('level.uasset', Buffer.concat([Buffer.alloc(64), Buffer.from('PlayerCharacter')]));
  assert.strictEqual(bin.kind, 'binary');
  assert.match(bin.text, /PlayerCharacter/);
});

test('playlists are not handed to ffmpeg', async () => {
  const got = await upload('trick.mp4', Buffer.from('#EXTM3U\n#EXTINF:1,\n/etc/passwd\n'));
  assert.strictEqual(got.kind, 'text');
  assert.deepStrictEqual(got.frames, []);
});
