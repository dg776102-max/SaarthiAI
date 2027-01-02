'use strict';
// Public-facing cloud runner. It has no Saarthi application credentials; requests require
// short-lived Ed25519-signed tokens from the main Saarthi server.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 8787);
const MAIN_URL = String(process.env.SAARTHI_MAIN_URL || '').trim().replace(/\/+$/, '');
let publicKeyCache = { value: '', at: 0 };
const usedTokens = new Map();
const MAX_BODY = 7 * 1024 * 1024;
const MAX_OUTPUT = 180 * 1024;
const MAX_FILES = 20;
const MAX_FILE = 2 * 1024 * 1024;
const MAX_TOTAL = 4 * 1024 * 1024;
let busy = false;
const NETWORK = /(?:\bcurl\b|\bwget\b|\bssh\b|\bscp\b|\bnc\b|\bnetcat\b|\bftp\b|\bping\b|\bpython(?:3)?\s+-c[\s\S]*(?:urllib|requests|socket)|\bnode\s+-e[\s\S]*(?:fetch|https?\.|net\.))/i;

function b64url(value) { return Buffer.from(value).toString('base64url'); }
async function verify(token) {
  if (!MAIN_URL || !token || token.length > 4096) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const now = Math.floor(Date.now() / 1000);
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (payload.aud !== 'saarthi-cloud-runner' || !Number.isFinite(payload.exp) || payload.exp < now || payload.exp > now + 180 || typeof payload.jti !== 'string' || payload.jti.length < 16) return false;
    if (!publicKeyCache.value || Date.now() - publicKeyCache.at > 1000) {
      const response = await fetch(MAIN_URL + '/api/cloud-runner/public-key', { signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } });
      if (!response.ok) return false;
      const data = await response.json();
      if (!data || typeof data.publicKey !== 'string' || !data.publicKey.includes('BEGIN PUBLIC KEY')) return false;
      publicKeyCache = { value: data.publicKey, at: Date.now() };
    }
    const fingerprint = crypto.createHash('sha256').update(token).digest('hex');
    for (const [key, expiry] of usedTokens) if (expiry < now) usedTokens.delete(key);
    if (usedTokens.has(fingerprint)) return false;
    const valid = crypto.verify(null, Buffer.from(parts[0] + '.' + parts[1]), publicKeyCache.value, Buffer.from(parts[2], 'base64url'));
    if (valid) usedTokens.set(fingerprint, payload.exp);
    return valid;
  } catch (_) { return false; }
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '', size = 0;
    req.on('data', chunk => { size += chunk.length; if (size > MAX_BODY) { reject(new Error('Request too large')); req.destroy(); } else data += chunk; });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (_) { reject(new Error('Invalid JSON')); } });
    req.on('error', reject);
  });
}
function collect(dir) {
  const skip = new Set(['node_modules', '.npm', '.cache', 'task.sh']);
  const found = [];
  function walk(folder, depth) {
    for (const ent of fs.readdirSync(folder, { withFileTypes: true })) {
      if (ent.name.startsWith('.') || skip.has(ent.name)) continue;
      const full = path.join(folder, ent.name);
      if (ent.isDirectory() && depth < 2) walk(full, depth + 1);
      else if (ent.isFile()) found.push(full);
    }
  }
  walk(dir, 0);
  let total = 0;
  return found.sort().slice(0, MAX_FILES).map(file => {
    const stat = fs.statSync(file);
    if (stat.size > MAX_FILE || total + stat.size > MAX_TOTAL) return { name: path.relative(dir, file), size: stat.size, skipped: 'too large' };
    total += stat.size;
    return { name: path.relative(dir, file).replace(/\\/g, '/'), size: stat.size, b64: fs.readFileSync(file).toString('base64') };
  });
}
function run(body) {
  return new Promise(resolve => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saarthi-cloud-'));
    let finished = false, timer = null, stdout = '', stderr = '', size = 0, truncated = false;
    const finish = result => {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      try { result.files = collect(dir); } catch (_) { result.files = []; }
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
      resolve(result);
    };
    try {
      const files = Array.isArray(body.files) ? body.files.slice(0, MAX_FILES) : [];
      let total = 0;
      for (const file of files) {
        if (!file || typeof file.name !== 'string' || typeof file.b64 !== 'string' ||
            !/^[\w./-]{1,120}$/.test(file.name) || file.name.includes('..') || path.isAbsolute(file.name) ||
            file.name.split('/').some(part => !part || part.startsWith('.'))) continue;
        const target = path.resolve(dir, file.name);
        if (!target.startsWith(dir + path.sep)) continue;
        const data = Buffer.from(file.b64, 'base64');
        total += data.length;
        if (data.length > MAX_FILE || total > MAX_TOTAL) continue;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, data);
      }
      const code = String(body.code || '');
      if (!code.trim() || code.length > 180000) return finish({ ok: false, error: 'Code is empty or too large.' });
      if (NETWORK.test(code)) return finish({ ok: false, error: 'Network commands are disabled in the cloud runner.' });
      const script = path.join(dir, 'task.sh');
      fs.writeFileSync(script, code, { mode: 0o700 });
      const env = {
        PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
        HOME: dir, TMPDIR: dir, TEMP: dir, TMP: dir, LANG: 'C.UTF-8', CI: '1',
        PYTHONUNBUFFERED: '1', PYTHONDONTWRITEBYTECODE: '1', npm_config_update_notifier: 'false'
      };
      const child = spawn('/bin/bash', ['--noprofile', '--norc', script], {
        cwd: dir, env, detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe']
      });
      const take = (target, chunk) => {
        if (size >= MAX_OUTPUT) { truncated = true; return; }
        const value = chunk.toString('utf8').slice(0, MAX_OUTPUT - size);
        size += value.length;
        if (target === 'out') stdout += value; else stderr += value;
        if (size >= MAX_OUTPUT) { truncated = true; try { child.kill('SIGKILL'); } catch (_) {} }
      };
      child.stdout.on('data', chunk => take('out', chunk));
      child.stderr.on('data', chunk => take('err', chunk));
      const timeout = Math.min(120, Math.max(5, Number(body.timeoutSec) || 60));
      timer = setTimeout(() => {
        try { process.kill(-child.pid, 'SIGKILL'); } catch (_) { try { child.kill('SIGKILL'); } catch (_) {} }
        finish({ ok: false, exitCode: -1, stdout, stderr, timedOut: true, truncated });
      }, timeout * 1000);
      child.on('error', error => finish({ ok: false, error: String(error.message || error).slice(0, 200), stdout, stderr }));
      child.on('close', code => finish({ ok: code === 0, exitCode: code == null ? -1 : code, stdout, stderr, timedOut: false, truncated }));
    } catch (error) {
      finish({ ok: false, error: String(error.message || error).slice(0, 200), stdout, stderr });
    }
  });
}
const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET' && req.url === '/healthz') return res.end(JSON.stringify({ ok: true, service: 'saarthi-cloud-runner' }));
  if (req.method !== 'POST' || req.url !== '/v1/run') { res.writeHead(404); return res.end(JSON.stringify({ error: 'Not found' })); }
  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Bearer ') || !(await verify(auth.slice(7)))) { res.writeHead(401); return res.end(JSON.stringify({ error: 'Unauthorized' })); }
  if (busy) { res.writeHead(429); return res.end(JSON.stringify({ error: 'The cloud runner is busy. Try again shortly.' })); }
  busy = true;
  try {
    const body = await readBody(req);
    const result = await run(body);
    res.writeHead(result.ok ? 200 : 400);
    res.end(JSON.stringify(result));
  } catch (error) {
    res.writeHead(/too large/i.test(error.message) ? 413 : 400);
    res.end(JSON.stringify({ error: String(error.message || error).slice(0, 160) }));
  } finally { busy = false; }
});
server.listen(PORT, '0.0.0.0', () => console.log('[cloud-runner] listening on', PORT));
