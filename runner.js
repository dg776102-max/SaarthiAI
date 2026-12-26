'use strict';
/*
 * Saarthi server runner: executes code that the AI wrote (Node.js, Python or shell) in a throw-away folder, with network
 * and external package access disabled by default, a time limit and an output limit, and hands back stdout, stderr and files
 * created (pictures, videos, CSV...). This is what lets Saarthi "work like Manus": write code, run it, look at the result.
 *
 * IMPORTANT, read before turning it on (AGENT_RUN=true in .env):
 *   Running code is as powerful as a terminal. This is NOT a container or a virtual machine: the program runs as the same
 *   user as the server, can read the files that user can read (including your .env!). This is not a security sandbox. Do NOT
 *   enable it on a public website. server.js therefore only allows runs from the same
 *   computer (AGENT_RUN_ALLOW=local, the default) unless you explicitly choose AGENT_RUN_ALLOW=users.
 *   What it does to limit damage: scrubbed environment (no API keys are passed on), own temp folder per run (deleted after),
 *   hard time limit, process-group kill, output cap, file-size caps, at most 2 runs at once, npm scripts disabled, and default
 *   deny checks for common network APIs and package downloads. Explicitly opt in only in a trusted private deployment.
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const BUILTIN = new Set(require('module').builtinModules.map(m => m.replace(/^node:/, '').split('/')[0]));
const MAX_OUTPUT = 200 * 1024;
const MAX_FILES = 20;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_FILE_BYTES = 12 * 1024 * 1024;
const ALLOW_NETWORK = /^(1|true|yes)$/i.test(String(process.env.SAARTHI_RUNNER_ALLOW_NETWORK || ''));
const ALLOW_PACKAGES = ALLOW_NETWORK && /^(1|true|yes)$/i.test(String(process.env.SAARTHI_RUNNER_ALLOW_PACKAGES || ''));
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', json: 'application/json', csv: 'text/csv', html: 'text/html', zip: 'application/zip' };

let busy = 0;
const MAX_PARALLEL = 2;

function which(cmd) {
  try {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { encoding: 'utf8', timeout: 4000 });
    return r.status === 0 ? String(r.stdout).split(/\r?\n/)[0].trim() : '';
  } catch (_) { return ''; }
}
let capsCache = null;
function capabilities() {
  if (capsCache) return capsCache;
  const python = which('python3') || which('python');
  capsCache = { node: true, npm: Boolean(which('npm')), python: Boolean(python), pythonPath: python, bash: Boolean(which('bash')), ffmpeg: Boolean(which('ffmpeg')) };
  return capsCache;
}

function packageNameOk(n) { return /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(n) && n.length <= 70; }
function detectNodePackages(code) {
  const names = new Set();
  const re = /(?:require\(\s*|\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(code))) {
    const spec = m[1];
    if (spec.startsWith('.') || spec.startsWith('/') || /^[a-z]+:/i.test(spec)) continue;
    const parts = spec.split('/');
    const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
    if (BUILTIN.has(name) || !packageNameOk(name)) continue;
    names.add(name);
  }
  const hint = /^\s*\/\/\s*npm:\s*(.+)$/im.exec(code);
  if (hint) hint[1].split(/[\s,]+/).filter(packageNameOk).forEach(n => names.add(n));
  return [...names].slice(0, 8);
}
function detectPipPackages(code) {
  const names = new Set();
  const hint = /^\s*#\s*pip:\s*(.+)$/im.exec(code);
  if (hint) hint[1].split(/[\s,]+/).filter(n => /^[A-Za-z0-9._-]+(?:[=<>~!]=?[\w.*]+)?$/.test(n) && n.length <= 60).forEach(n => names.add(n));
  return [...names].slice(0, 8);
}
function networkUse(language, code) {
  const patterns = language === 'node'
    ? [/\bfetch\s*\(/i, /\bWebSocket\s*\(/i, /\b(?:http|https|net|tls|dns)\s*\.\s*(?:request|get|connect|lookup)/i, /(?:require|import)\s*\(?(?:\s*['"])(?:node:)?(?:http|https|net|tls|dns)(?:['"])/i]
    : language === 'python'
      ? [/\b(?:requests|urllib|urllib3|socket|http\.client)\b/i, /\burlopen\s*\(/i]
      : [/(?:^|[;&|\s])(curl|wget|nc|netcat|ssh|scp)\b/i];
  return patterns.find(re => re.test(code)) || null;
}

function cleanEnv(dir, extra = {}) {
  const env = { PATH: process.env.PATH || '', HOME: dir, TMPDIR: dir, TEMP: dir, TMP: dir, LANG: 'C.UTF-8', CI: '1', npm_config_cache: path.join(dir, '.npm'), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', PYTHONUNBUFFERED: '1', PYTHONDONTWRITEBYTECODE: '1', NODE_NO_WARNINGS: '1', ...extra };
  if (process.platform === 'win32') { env.SystemRoot = process.env.SystemRoot; env.USERPROFILE = dir; env.PATHEXT = process.env.PATHEXT; }
  return env;
}

// Runs a command and collects capped output. Kills the whole process group on timeout.
function exec(cmd, args, { cwd, env, timeoutMs, onTimeout }) {
  return new Promise(resolve => {
    const started = Date.now();
    let out = '', err = '', size = 0, truncated = false, timedOut = false, settled = false;
    let child;
    try { child = spawn(cmd, args, { cwd, env, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch (e) { return resolve({ code: -1, stdout: '', stderr: String(e.message || e), timedOut: false, truncated: false, ms: 0 }); }
    const kill = () => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']); else process.kill(-child.pid, 'SIGKILL'); } catch (_) { try { child.kill('SIGKILL'); } catch (_) {} } };
    const timer = setTimeout(() => { timedOut = true; if (onTimeout) onTimeout(); kill(); }, timeoutMs);
    const take = (which, chunk) => {
      if (size >= MAX_OUTPUT) { truncated = true; return; }
      const piece = chunk.toString('utf8').slice(0, MAX_OUTPUT - size); size += piece.length;
      if (which === 'o') out += piece; else err += piece;
      if (size >= MAX_OUTPUT) { truncated = true; kill(); }
    };
    child.stdout.on('data', c => take('o', c));
    child.stderr.on('data', c => take('e', c));
    const done = code => { if (settled) return; settled = true; clearTimeout(timer); resolve({ code: code == null ? -1 : code, stdout: out, stderr: err, timedOut, truncated, ms: Date.now() - started }); };
    child.on('error', e => { err += String(e.message || e); done(-1); });
    child.on('close', done);
  });
}

function collectFiles(dir) {
  const skip = new Set(['node_modules', '_pylib', '.npm', '.cache', 'package.json', 'package-lock.json', 'main.js', 'main.mjs', 'main.py', 'main.sh']);
  const found = [];
  const walk = (d, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      if (skip.has(e.name) || e.name.startsWith('.')) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 2) walk(full, depth + 1); }
      else if (e.isFile()) found.push(full);
    }
  };
  walk(dir, 0);
  const files = [];
  let total = 0;
  for (const f of found.sort()) {
    if (files.length >= MAX_FILES) break;
    let st; try { st = fs.statSync(f); } catch (_) { continue; }
    if (st.size > MAX_FILE_BYTES || total + st.size > MAX_TOTAL_FILE_BYTES) { files.push({ name: path.relative(dir, f).replace(/\\/g, '/'), size: st.size, skipped: 'too large to send back' }); continue; }
    total += st.size;
    const ext = path.extname(f).slice(1).toLowerCase();
    files.push({ name: path.relative(dir, f).replace(/\\/g, '/').slice(0, 120), size: st.size, mime: MIME[ext] || 'application/octet-stream', b64: fs.readFileSync(f).toString('base64') });
  }
  return files;
}

// language: 'node' | 'python' | 'bash'
// workdir: keep files between calls (terminal agent). allowNetwork: owner accounts only.
async function run({ language, code, timeoutSec = 60, installTimeoutSec = 120, workdir = '', allowNetwork = false, log = () => {} }) {
  const caps = capabilities();
  if (busy >= MAX_PARALLEL) return { ok: false, busy: true, error: 'The runner is busy with other programs. Try again in a moment.' };
  code = String(code || '');
  if (!code.trim()) return { ok: false, error: 'There is no code to run.' };
  if (code.length > 200000) return { ok: false, error: 'The code is too long to run.' };
  if (language === 'python' && !caps.python) return { ok: false, error: 'Python is not installed on this server.' };
  if (language === 'bash' && !caps.bash) return { ok: false, error: 'bash is not available on this server.' };
  if (!['node', 'python', 'bash'].includes(language)) return { ok: false, error: 'Unsupported language.' };
  if (!ALLOW_NETWORK && !allowNetwork && networkUse(language, code)) return { ok: false, error: 'Network access is disabled in the Saarthi runner.' };
  busy++;
  const dir = workdir || fs.mkdtempSync(path.join(os.tmpdir(), 'saarthi-run-'));
  const notes = [];
  try {
    let result;
    const limit = Math.min(300, Math.max(5, Number(timeoutSec) || 60)) * 1000;
    if (language === 'node') {
      const esm = /^\s*(import\s|export\s)/m.test(code);
      const file = esm ? 'main.mjs' : 'main.js';
      fs.writeFileSync(path.join(dir, file), code);
      const pkgs = detectNodePackages(code);
      if (pkgs.length) {
        if (!ALLOW_PACKAGES) notes.push('External npm packages are disabled in the Saarthi runner.');
        else if (!caps.npm) notes.push('npm is not installed on this server, so packages were not downloaded.');
        else {
          fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'saarthi-run', private: true, version: '1.0.0' }));
          const inst = await exec(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund', '--no-package-lock', '--ignore-scripts', '--loglevel=error', ...pkgs], { cwd: dir, env: cleanEnv(dir), timeoutMs: installTimeoutSec * 1000 });
          notes.push(inst.code === 0 ? `Downloaded npm packages: ${pkgs.join(', ')}.` : `npm install failed (${pkgs.join(', ')}): ${(inst.stderr || inst.stdout).slice(0, 300).trim()}`);
        }
      }
      result = await exec(process.execPath, ['--max-old-space-size=768', file], { cwd: dir, env: cleanEnv(dir), timeoutMs: limit });
    } else if (language === 'python') {
      fs.writeFileSync(path.join(dir, 'main.py'), code);
      const pkgs = detectPipPackages(code);
      const extra = {};
      if (pkgs.length && !ALLOW_PACKAGES) notes.push('External Python packages are disabled in the Saarthi runner.');
      if (pkgs.length && ALLOW_PACKAGES) {
        const inst = await exec(caps.pythonPath, ['-m', 'pip', 'install', '--target', path.join(dir, '_pylib'), '--no-input', '--disable-pip-version-check', '-q', ...pkgs], { cwd: dir, env: cleanEnv(dir), timeoutMs: installTimeoutSec * 1000 });
        notes.push(inst.code === 0 ? `Installed Python packages: ${pkgs.join(', ')}.` : `pip install failed (${pkgs.join(', ')}): ${(inst.stderr || inst.stdout).slice(0, 300).trim()}`);
        extra.PYTHONPATH = path.join(dir, '_pylib');
      }
      result = await exec(caps.pythonPath, ['main.py'], { cwd: dir, env: cleanEnv(dir, extra), timeoutMs: limit });
    } else {
      fs.writeFileSync(path.join(dir, 'main.sh'), code);
      result = await exec('bash', ['main.sh'], { cwd: dir, env: cleanEnv(dir), timeoutMs: limit });
    }
    const files = collectFiles(dir);
    return { ok: true, exitCode: result.code, stdout: result.stdout, stderr: result.stderr, timedOut: result.timedOut, truncated: result.truncated, ms: result.ms, notes, files };
  } catch (e) {
    log('run failed: ' + (e && e.message));
    return { ok: false, error: 'The program could not be started: ' + String(e && e.message || e).slice(0, 200) };
  } finally {
    busy--;
    if (!workdir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
  }
}

module.exports = { run, capabilities, detectNodePackages, detectPipPackages, networkUse };
