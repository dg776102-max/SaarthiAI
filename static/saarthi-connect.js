#!/usr/bin/env node
'use strict';
/*
 * Saarthi Connect. Run this on YOUR OWN computer so Saarthi can work on it:
 *   node saarthi-connect.js https://your-saarthi-site ABCD-EFGH      (first time, code from Plugins > Your devices)
 *   node saarthi-connect.js                                           (afterwards)
 * Every action is shown here and happens only if you type y. Close this window to disconnect.
 * Passwords, keys, browser profiles and Google account data are refused. Commands are checked for them too, but a
 * command can do anything you can, so read it before you type y. Needs Node 18 or newer, no other installs.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { exec, execFile, spawn } = require('child_process');

const CONFIG = path.join(os.homedir(), '.saarthi-connect.json');
const MAX_FILE = 4 * 1024 * 1024;

// Matched against full paths (forward slashes, lower case) and against command text.
const SECRET = [
  /(^|[\/\s"'=~])\.(ssh|gnupg|aws|azure|kube|docker|password-store)($|[\/\s"'*])/,
  /(^|[\/\s"'=~])\.(netrc|git-credentials|npmrc|pypirc|pgpass|saarthi-connect\.json)\b/,
  /(^|[\/\s"'=~])\.env(\.[\w-]+)?($|[\s"'*])/,
  /\.(pem|key|p12|pfx|kdbx?|keychain(-db)?|jks|ppk|ovpn)($|[\s"'])/,
  /\bid_(rsa|dsa|ecdsa|ed25519)\b/,
  /keychains?($|[\/\s"'])/,
  /(login data|cookies|web data|local state|key[34]\.db|logins\.json|signons)/,
  /(google[\/\\ ]+chrome|chromium|bravesoftware|microsoft[\/\\ ]+edge|microsoft\/edge|mozilla|firefox\/profiles|\.mozilla|library\/safari|opera software|vivaldi)/,
  /(\.config\/gcloud|appdata\/[^\s]*\/gcloud|drivefs|application support\/google|appdata\/[^\s]*\/google($|\/)|\.config\/google|application_default_credentials|client_secret)/,
  /(passwords?|passwd|credentials?|secrets?|recovery[ _-]?codes?)[^\/]*\.(txt|csv|json|xlsx?|docx?|pdf|md|ya?ml)($|[\s"'])/,
  /\/etc\/(shadow|sudoers)|microsoft\/(credentials|protect|vault)|\/proc\//
];
const BAD_COMMAND = [/\bsudo\b/, /\brunas\b/, /\bsecurity\s+(find|dump|export)/, /\b(cmdkey|vaultcmd|secret-tool|mimikatz)\b/, /\bgcloud\s+auth\b/, /\bprintenv\b/, /(^|[;&|])\s*(env|set)\s*($|[|;&>])/, /\breg\s+(save|export)\b/];
const norm = s => String(s).replace(/\\/g, '/').toLowerCase();
const isSecretPath = p => SECRET.some(re => re.test(norm(p)));
const badCommand = c => (BAD_COMMAND.some(re => re.test(norm(c))) || SECRET.some(re => re.test(norm(c))));

function resolvePath(p) {
  let full = path.resolve(os.homedir(), String(p || '~').replace(/^~(?=$|[\/\\])/, os.homedir()));
  try { full = fs.realpathSync(full); }
  catch (_) { try { full = path.join(fs.realpathSync(path.dirname(full)), path.basename(full)); } catch (_) {} }
  if (isSecretPath(full)) throw new Error('Refused: that is password, key or account data.');
  return full;
}

// Control characters could repaint the question and hide what is really being asked.
const shown = s => String(s).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '?');

const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/key|token|secret|passw|credential|auth|cookie/i.test(k)));

function find(root, word) {
  const out = [], queue = [[root, 0]];
  let seen = 0;
  const want = String(word).toLowerCase();
  while (queue.length && out.length < 100 && seen < 40000) {
    const [dir, depth] = queue.shift();
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of entries) {
      seen++;
      const full = path.join(dir, e.name);
      if (isSecretPath(full)) continue;
      if (e.name.toLowerCase().includes(want)) out.push(full + (e.isDirectory() ? path.sep : ''));
      if (e.isDirectory() && depth < 8 && !/^(node_modules|\.git|\.cache|\.Trash)$/.test(e.name)) queue.push([full, depth + 1]);
    }
  }
  return out.slice(0, 100).join('\n') || 'Nothing found.';
}

// Text search through a folder, like grep. Secret files are never opened.
function search(root, text) {
  const out = [], queue = [[root, 0]];
  const want = String(text).toLowerCase();
  let seen = 0;
  while (queue.length && out.length < 100 && seen < 20000) {
    const [dir, depth] = queue.shift();
    let entries = [];
    try { entries = fs.statSync(dir).isFile() ? [null] : fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of entries) {
      const full = e ? path.join(dir, e.name) : dir;
      if (isSecretPath(full)) continue;
      if (e && e.isDirectory()) { if (depth < 8 && !/^(node_modules|\.git|\.cache|\.Trash|Library|AppData)$/.test(e.name)) queue.push([full, depth + 1]); continue; }
      if (e && !e.isFile()) continue;
      seen++;
      let data;
      try { if (fs.statSync(full).size > 500000) continue; data = fs.readFileSync(full); } catch (_) { continue; }
      if (data.includes(0) || /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(data.toString('latin1'))) continue;
      data.toString('utf8').split('\n').forEach((line, i) => { if (out.length < 100 && line.toLowerCase().includes(want)) out.push(full + ':' + (i + 1) + ': ' + line.trim().slice(0, 200)); });
    }
  }
  return out.join('\n') || 'Nothing found.';
}

// Programs left running (a dev server, a build watcher). They stop when this window closes.
const running = new Map();
let nextRun = 1;
function startBackground(command) {
  if (running.size >= 5) throw new Error('Five programs are already running. Stop one first.');
  const child = spawn(command, { shell: true, cwd: os.homedir(), env: cleanEnv(), detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  const entry = { child, command, log: '', done: null };
  const take = c => { entry.log = (entry.log + c).slice(-8000); };
  child.stdout.on('data', take); child.stderr.on('data', take);
  child.on('error', e => { entry.done = e.message; });
  child.on('exit', code => { entry.done = 'exit ' + code; });
  const id = String(nextRun++);
  running.set(id, entry);
  return id;
}
function stopBackground(id) {
  const entry = running.get(id);
  if (!entry) throw new Error('No program with number ' + id + '.');
  try { if (process.platform === 'win32') execFile('taskkill', ['/pid', String(entry.child.pid), '/T', '/F']); else process.kill(-entry.child.pid, 'SIGTERM'); } catch (_) {}
  running.delete(id);
}
process.on('exit', () => { for (const id of [...running.keys()]) try { stopBackground(id); } catch (_) {} });

const runFile = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { timeout: 30000 }, e => e ? reject(e) : resolve()));
// No shell here, so a file name or address cannot smuggle in a second command.
function openIt(target) {
  const opener = { darwin: 'open', win32: 'explorer.exe', android: 'termux-open' }[process.platform] || 'xdg-open';
  return runFile(opener, [target]).catch(e => { if (process.platform !== 'win32') throw e; });
}
async function screenshot() {
  const file = path.join(os.tmpdir(), 'saarthi-screen-' + process.pid + '.jpg');
  try {
    if (process.platform === 'darwin') await runFile('screencapture', ['-x', '-t', 'jpg', file]);
    else if (process.platform === 'win32') await runFile('powershell', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('" + file.replace(/'/g, "''") + "',[System.Drawing.Imaging.ImageFormat]::Jpeg)"]);
    else await runFile('gnome-screenshot', ['-f', file]).catch(() => runFile('import', ['-window', 'root', file]));
    const data = fs.readFileSync(file);
    if (data.length > MAX_FILE) throw new Error('The screenshot is too large.');
    return { ok: true, name: 'screenshot.jpg', base64: data.toString('base64') };
  } finally { try { fs.unlinkSync(file); } catch (_) {} }
}

// What will happen, in one place, so the question shown and the thing done cannot differ.
function plan(job) {
  const a = job.args || {};
  if (job.action === 'start') {
    const command = String(a.command || '');
    if (!command.trim()) throw new Error('No command.');
    if (badCommand(command)) throw new Error('Refused: that command reaches password, key or account data, or needs administrator rights.');
    return { ask: 'Start this and leave it running:\n    ' + shown(command), go: async () => { const id = startBackground(command); await new Promise(r => setTimeout(r, 2500)); const e = running.get(id); return { ok: !e.done, output: 'Program ' + id + (e.done ? ' ended (' + e.done + ')' : ' is running') + '\n' + e.log.slice(-2000) }; } };
  }
  if (job.action === 'logs' || job.action === 'stop') {
    const id = String(a.id || '');
    const entry = running.get(id);
    if (!entry) throw new Error('No program with number ' + id + '.');
    if (job.action === 'logs') return { read: true, ask: 'Show the output of program ' + id + ' (' + shown(entry.command) + ')', go: () => ({ ok: true, output: (entry.done ? '[' + entry.done + ']\n' : '[running]\n') + (entry.log || '(no output yet)') }) };
    return { ask: 'Stop program ' + id + ' (' + shown(entry.command) + ')', go: () => { stopBackground(id); return { ok: true, output: 'Stopped program ' + id }; } };
  }
  if (job.action === 'screenshot') return { ask: 'Take a picture of your screen and send it to Saarthi. Close anything private first.', go: screenshot };
  if (job.action === 'open' && /^https?:\/\//i.test(String(a.path))) {
    const url = new URL(a.path).href;
    return { ask: 'Open this link in your browser:\n    ' + shown(url), go: async () => { await openIt(url); return { ok: true, output: 'Opened ' + url }; } };
  }
  if (job.action === 'run') {
    const command = String(a.command || '');
    if (!command.trim()) throw new Error('No command.');
    if (badCommand(command)) throw new Error('Refused: that command reaches password, key or account data, or needs administrator rights.');
    return { ask: 'Run this command:\n    ' + shown(command), go: () => new Promise(resolve => exec(command, { cwd: os.homedir(), env: cleanEnv(), timeout: 120000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ ok: !err, output: ((stdout || '') + (stderr ? '\n[stderr]\n' + stderr : '')).trim().slice(-8000) || (err ? String(err.message).slice(0, 300) : '(no output)') }))) };
  }
  const full = resolvePath(a.path);
  if (job.action === 'open') return { ask: 'Open ' + shown(full) + ' on your screen', go: async () => { fs.statSync(full); await openIt(full); return { ok: true, output: 'Opened ' + full }; } };
  if (job.action === 'search') return { read: true, ask: 'Search inside files in ' + shown(full) + ' for "' + shown(a.word) + '"', go: () => ({ ok: true, output: search(full, a.word) }) };
  if (job.action === 'edit') {
    const before = fs.readFileSync(full, 'utf8'), from = String(a.from || ''), to = String(a.to || '');
    const count = from ? before.split(from).length - 1 : 0;
    if (count !== 1) throw new Error('The text to replace must appear exactly once; it appears ' + count + ' times.');
    const block = (sign, t) => shown(t.slice(0, 800)).split('\n').map(l => '    ' + sign + ' ' + l).join('\n');
    return { ask: 'Change the file ' + shown(full) + '\n' + block('-', from) + '\n' + block('+', to), go: () => { fs.writeFileSync(full, before.replace(from, () => to)); return { ok: true, output: 'Edited ' + full }; } };
  }
  if (job.action === 'ls') return { read: true, ask: 'List the folder ' + shown(full), go: () => ({ ok: true, output: fs.readdirSync(full, { withFileTypes: true }).filter(e => !isSecretPath(path.join(full, e.name))).slice(0, 300).map(e => e.name + (e.isDirectory() ? '/' : '')).join('\n') || '(empty)' }) };
  if (job.action === 'find') return { read: true, ask: 'Search ' + shown(full) + ' for names containing "' + shown(a.word) + '"', go: () => ({ ok: true, output: find(full, a.word) }) };
  if (job.action === 'read' || job.action === 'get') {
    return { read: true, ask: (job.action === 'read' ? 'Send the text of ' : 'Send a copy of ') + shown(full) + ' to Saarthi', go: () => {
      const size = fs.statSync(full).size;
      if (size > (job.action === 'read' ? 200000 : MAX_FILE)) throw new Error('That file is too large.');
      const data = fs.readFileSync(full);
      if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(data.toString('latin1'))) throw new Error('Refused: that file holds a private key.');
      if (job.action === 'get') return { ok: true, name: path.basename(full), base64: data.toString('base64') };
      if (data.includes(0)) throw new Error('That is not a text file. Use: device get');
      return { ok: true, output: data.toString('utf8') };
    } };
  }
  if (job.action === 'write') {
    const data = typeof a.base64 === 'string' ? Buffer.from(a.base64, 'base64') : Buffer.from(String(a.text || ''), 'utf8');
    const exists = fs.existsSync(full);
    const preview = typeof a.base64 === 'string' ? '' : '\n    ' + shown(String(a.text || '').slice(0, 600)).replace(/\n/g, '\n    ') + (String(a.text || '').length > 600 ? '\n    ...' : '');
    return { ask: (exists ? 'REPLACE the file ' : 'Create the file ') + shown(full) + ' (' + data.length + ' bytes)' + preview, go: () => { fs.writeFileSync(full, data); return { ok: true, output: 'Saved ' + full }; } };
  }
  throw new Error('Unknown request.');
}

function question(text, ms = 150000) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const timer = setTimeout(() => { rl.close(); console.log('\n(no answer, refused)'); resolve(''); }, ms);
    rl.question(text, answer => { clearTimeout(timer); rl.close(); resolve(answer.trim()); });
  });
}

// "a" at a looking-only question stops asking for looking until this window closes. Changes and commands always ask.
const session = { reading: false };
async function handle(job, ask = question) {
  try {
    const p = plan(job);
    if (p.read && session.reading) { console.log('\nAllowed (reading): ' + p.ask); return await p.go(); }
    const answer = await ask('\nSaarthi wants to: ' + p.ask + '\nAllow? (y/N' + (p.read ? ', a = allow all reading until you close this' : '') + ') ');
    if (p.read && /^a(ll)?$/i.test(answer)) session.reading = true;
    else if (!/^y(es)?$/i.test(answer)) return { ok: false, output: 'The person said no to this.' };
    return await p.go();
  } catch (e) { console.log('\n' + e.message); return { ok: false, output: String(e.message || e).slice(0, 300) }; }
}

async function main() {
  let config = {};
  try { config = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch (_) {}
  const [server, code] = process.argv.slice(2);
  const base = String(server || config.server || '').replace(/\/+$/, '');
  if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(base)) { console.log('Use: node saarthi-connect.js https://your-saarthi-site ABCD-EFGH'); process.exit(1); }
  const call = async (route, body, token) => {
    const r = await fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Device-Token': token } : {}) }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(90000) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || 'Server error ' + r.status); e.status = r.status; throw e; }
    return data;
  };
  if (code) {
    const { account } = await call('/api/device/peek', { code });
    const yes = await question('This connects this computer to the Saarthi account ' + shown(account) + '.\nOnly continue if that is YOUR account and you made the code yourself. Continue? (y/N) ');
    if (!/^y(es)?$/i.test(yes)) process.exit(0);
    const name = await question('Name for this device [' + os.hostname() + ']: ') || os.hostname();
    const made = await call('/api/device/redeem', { code, name, platform: ({ darwin: 'Mac', win32: 'Windows', android: 'Android' })[process.platform] || 'Linux' });
    config = { server: base, token: made.token };
    fs.writeFileSync(CONFIG, JSON.stringify(config), { mode: 0o600 });
  }
  if (!config.token) { console.log('Not paired yet. Get a code in Saarthi: Plugins > Your devices.'); process.exit(1); }
  console.log('Connected to ' + base + '. Waiting. You will be asked before anything happens. Press Ctrl+C to disconnect.');
  for (;;) {
    try {
      const { job } = await call('/api/device/poll', {}, config.token);
      if (job) {
        // Keep polling while the person reads the question, so the device still shows as online.
        const beat = setInterval(() => { call('/api/device/ping', {}, config.token).catch(() => {}); }, 20000);
        try { await call('/api/device/result', { id: job.id, result: await handle(job) }, config.token); }
        finally { clearInterval(beat); }
      }
    } catch (e) {
      if (e.status === 401) { console.log('This device was removed. Pair it again with a new code.'); process.exit(1); }
      await new Promise(r => setTimeout(r, 5000));
    }
  }
}

module.exports = { session, plan, handle, isSecretPath, badCommand, resolvePath };
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
