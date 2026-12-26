'use strict';
// "My files" for the terminal agent: each signed-in user's files are kept between tasks.
// Stored in Redis when REDIS_URL is set (survives restarts and deploys of the web service), otherwise next to db.json.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const persist = require('./persist');
const USER_MAX = 1024 * 1024;       // bytes of files per user
const TOTAL_MAX = 8 * 1024 * 1024;  // all users together: the same small Redis also holds accounts and chats
const MAX_FILES = 40;
const INDEX = 'saarthi:ws-index';
const DIR = path.join(path.dirname(path.resolve(process.env.DB_FILE || path.join(__dirname, 'db.json'))), 'workspaces');
const id = email => crypto.createHash('sha256').update(String(email).toLowerCase()).digest('hex').slice(0, 32);

async function read(key) {
  if (persist.enabled()) { const [v] = await persist.command([['GET', key]]); return v ? v.toString('utf8') : ''; }
  try { return fs.readFileSync(path.join(DIR, key.replace(/[^\w-]/g, '_')), 'utf8'); } catch (_) { return ''; }
}
async function write(key, text) {
  if (persist.enabled()) { await persist.command([['SET', key, text]]); return; }
  fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, key.replace(/[^\w-]/g, '_')), text, { mode: 0o600 });
}
const safeName = n => typeof n === 'string' && n.length <= 200 && !path.isAbsolute(n) && !n.split(/[\\/]/).some(p => !p || p.startsWith('.'));

async function load(email) {
  const t = await read('saarthi:ws:' + id(email));
  try { return (JSON.parse(t || '[]')).filter(f => safeName(f.name) && typeof f.b64 === 'string'); } catch (_) { return []; }
}
// Reads the task folder (regular files only, never links) and saves it. Returns { saved, skipped }.
async function saveDir(email, dir) {
  const files = []; let total = 0, skipped = 0;
  const walk = (d, depth) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.') || ['node_modules', '__pycache__', '_pylib', 'main.sh'].includes(e.name)) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 3) walk(full, depth + 1); continue; }
      if (!e.isFile()) continue;
      const size = fs.statSync(full).size;
      if (files.length >= MAX_FILES || total + size > USER_MAX) { skipped++; continue; }
      total += size;
      files.push({ name: path.relative(dir, full).replace(/\\/g, '/'), size, b64: fs.readFileSync(full).toString('base64') });
    }
  };
  walk(dir, 0);
  const key = id(email);
  let index = {}; try { index = JSON.parse(await read(INDEX) || '{}'); } catch (_) {}
  const others = Object.entries(index).reduce((n, [k, v]) => n + (k === key ? 0 : v), 0);
  const text = JSON.stringify(files);
  if (others + text.length > TOTAL_MAX) return { saved: 0, skipped: files.length + skipped, full: true };
  await write('saarthi:ws:' + key, text);
  index[key] = text.length; await write(INDEX, JSON.stringify(index));
  return { saved: files.length, skipped };
}
function restore(dir, files) {
  for (const f of files) { const to = path.join(dir, f.name); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, Buffer.from(f.b64, 'base64')); }
}
async function clear(email) {
  const key = id(email);
  await write('saarthi:ws:' + key, '[]');
  let index = {}; try { index = JSON.parse(await read(INDEX) || '{}'); } catch (_) {}
  delete index[key]; await write(INDEX, JSON.stringify(index));
}
module.exports = { load, saveDir, restore, clear, USER_MAX };
