'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const hubModule = require('../device-hub');
const connect = require('../static/saarthi-connect');

const setup = () => { const db = { users: { 'a@x.com': {}, 'b@x.com': {} } }; return { db, hub: hubModule.createDeviceHub({ db, saveDb() {}, jobTimeout: 500 }) }; };

test('a code pairs one device once, and the token is only stored hashed', () => {
  const { db, hub } = setup();
  const code = hub.pair('a@x.com');
  assert.strictEqual(hub.owner(code).email, 'a@x.com');
  const made = hub.redeem(code.toLowerCase(), 'Laptop', 'Mac');
  assert.throws(() => hub.redeem(code, 'Again'));
  assert.ok(!JSON.stringify(db).includes(made.token));
  assert.strictEqual(hub.auth(made.token).email, 'a@x.com');
  assert.strictEqual(hub.auth('wrong'), null);
  assert.strictEqual(hub.list('b@x.com').length, 0);
  assert.strictEqual(hub.remove('b@x.com', made.id), false);
  assert.strictEqual(hub.remove('a@x.com', made.id), true);
  assert.strictEqual(hub.auth(made.token), null);
});
test('a device command reaches the device and its answer comes back', async () => {
  const { hub } = setup();
  const made = hub.redeem(hub.pair('a@x.com'), 'Laptop');
  const polled = hub.poll(made.id, 1000);
  const done = hubModule.run("device run 'echo hi'", { hub, email: 'a@x.com', workdir: os.tmpdir(), fs, path });
  const job = await polled;
  assert.deepStrictEqual([job.action, job.args.command], ['run', 'echo hi']);
  assert.strictEqual(hub.result('someone-else', job.id, { ok: true }), false);
  hub.result(made.id, job.id, { ok: true, output: 'hi' });
  assert.match((await done).output, /Laptop: hi/);
});
test('the connector refuses passwords, keys and Google account data', () => {
  for (const p of ['~/.ssh/id_rsa', '~/Library/Keychains/login.keychain-db', '~/.env', '~/Library/Application Support/Google/Chrome/Default/Login Data', 'C:/Users/me/AppData/Local/Google/Chrome/User Data/Default/Cookies', '~/Documents/passwords.txt', '~/.config/gcloud/credentials.db'])
    assert.ok(connect.isSecretPath(p), p);
  for (const p of ['~/Documents/homework.docx', '~/Pictures/trip.jpg', '~/Library/CloudStorage/GoogleDrive-me/My Drive/notes.txt', '~/code/app/server.js'])
    assert.ok(!connect.isSecretPath(p), p);
  for (const c of ['cat ~/.ssh/id_rsa', 'sudo ls', 'security find-generic-password -wa x', 'printenv', 'cp "Login Data" /tmp'])
    assert.ok(connect.badCommand(c), c);
  assert.ok(!connect.badCommand('ls -la ~/Desktop && git status'));
});
test('nothing happens on the device unless the person types y', async () => {
  const file = path.join(os.tmpdir(), 'saarthi-connect-test-' + process.pid + '.txt');
  const asked = [];
  const no = await connect.handle({ action: 'write', args: { path: file, text: 'x' } }, async q => { asked.push(q); return ''; });
  assert.strictEqual(no.ok, false);
  assert.ok(!fs.existsSync(file));
  assert.match(asked[0], /Create the file/);
  assert.strictEqual((await connect.handle({ action: 'write', args: { path: file, text: 'x' } }, async () => 'y')).ok, true);
  assert.strictEqual((await connect.handle({ action: 'read', args: { path: file } }, async () => 'yes')).output, 'x');
  fs.unlinkSync(file);
});

test('code with quotes goes through heredocs into edit and write', () => {
  const [w, e] = hubModule.parse("device write ~/a.js <<'END'\nconst a = 'x \"y\"';\nEND\ndevice edit ~/a.js <<'OLD' <<'NEW'\nconst a\nOLD\nlet a\nNEW");
  assert.strictEqual(w.rest[1], "const a = 'x \"y\"';");
  assert.deepStrictEqual(e.rest.slice(1), ['const a', 'let a']);
});
test('edit, search and a running program work on the device; only reading can be allowed for good', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saarthi-dev-'));
  const file = path.join(dir, 'app.js');
  fs.writeFileSync(file, 'let port = 3000;\n');
  fs.writeFileSync(path.join(dir, '.env'), 'port=secret');
  const yes = async () => 'y';
  assert.strictEqual((await connect.handle({ action: 'edit', args: { path: file, from: '3000', to: '4000' } }, yes)).ok, true);
  const found = await connect.handle({ action: 'search', args: { path: dir, word: 'port' } }, async () => 'a');
  assert.match(found.output, /app\.js:1: let port = 4000/);
  assert.ok(!found.output.includes('secret'));
  let asked = 0;
  await connect.handle({ action: 'read', args: { path: file } }, async () => { asked++; return ''; });
  assert.strictEqual(asked, 0);
  assert.strictEqual((await connect.handle({ action: 'run', args: { command: 'echo hi' } }, async () => { asked++; return 'a'; })).ok, false);
  assert.strictEqual(asked, 1);
  const started = await connect.handle({ action: 'start', args: { command: 'node -e "console.log(42); setInterval(()=>{},1000)"' } }, yes);
  assert.match(started.output, /is running[\s\S]*42/);
  const n = /Program (\d+)/.exec(started.output)[1];
  assert.strictEqual((await connect.handle({ action: 'stop', args: { id: n } }, yes)).ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
});
