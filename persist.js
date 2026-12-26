'use strict';
/*
 * Keeps Saarthi's accounts and chats when the host wipes its disk (Render's free plan does this on every restart, deploy and
 * after 15 minutes of no visitors). Set REDIS_URL (a Redis / Valkey address, for example from Render "Key Value") and the whole
 * database is copied there after every save and restored at start. Without REDIS_URL nothing changes: the db.json file is used.
 */
const net = require('net');
const tls = require('tls');
const fs = require('fs');
const path = require('path');

const KEY = process.env.REDIS_DB_KEY || 'saarthi:db';
function redisUrl() { return String(process.env.REDIS_URL || process.env.KEYVALUE_URL || process.env.KEY_VALUE_URL || '').trim(); }
function enabled() { return /^rediss?:\/\//i.test(redisUrl()); }

function encode(args) {
  const parts = [`*${args.length}\r\n`];
  const bufs = [];
  for (const a of args) { const b = Buffer.isBuffer(a) ? a : Buffer.from(String(a), 'utf8'); bufs.push(Buffer.from(`$${b.length}\r\n`), b, Buffer.from('\r\n')); }
  return Buffer.concat([Buffer.from(parts[0]), ...bufs]);
}
// Reads one RESP reply from buf; returns { value, used } or null when more data is needed.
function parseReply(buf, off = 0) {
  if (off >= buf.length) return null;
  const type = String.fromCharCode(buf[off]);
  const eol = buf.indexOf('\r\n', off);
  if (eol === -1) return null;
  const line = buf.toString('utf8', off + 1, eol);
  if (type === '+') return { value: line, used: eol + 2 - off };
  if (type === '-') return { error: line, used: eol + 2 - off };
  if (type === ':') return { value: Number(line), used: eol + 2 - off };
  if (type === '$') {
    const n = Number(line);
    if (n === -1) return { value: null, used: eol + 2 - off };
    if (buf.length < eol + 2 + n + 2) return null;
    return { value: buf.subarray(eol + 2, eol + 2 + n), used: eol + 2 + n + 2 - off };
  }
  return { error: 'unsupported reply', used: buf.length - off };
}

function command(commands, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const u = new URL(redisUrl());
    const opts = { host: u.hostname, port: Number(u.port) || 6379 };
    const secure = u.protocol === 'rediss:';
    const sock = secure ? tls.connect({ ...opts, servername: u.hostname }) : net.connect(opts);
    const all = [];
    const user = decodeURIComponent(u.username || ''), pass = decodeURIComponent(u.password || '');
    const db = u.pathname && /^\/\d+$/.test(u.pathname) ? u.pathname.slice(1) : '';
    const queue = [];
    if (pass) queue.push(user ? ['AUTH', user, pass] : ['AUTH', pass]);
    if (db) queue.push(['SELECT', db]);
    const authCount = queue.length;
    queue.push(...commands);
    const timer = setTimeout(() => { sock.destroy(); reject(new Error('Redis timed out')); }, timeoutMs);
    let buf = Buffer.alloc(0), got = 0, done = false;
    const finish = (err, val) => { if (done) return; done = true; clearTimeout(timer); sock.destroy(); err ? reject(err) : resolve(val); };
    sock.on('error', e => finish(e));
    sock.on(secure ? 'secureConnect' : 'connect', () => sock.write(Buffer.concat(queue.map(encode))));
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const r = parseReply(buf);
        if (!r) return;
        buf = buf.subarray(r.used);
        if (r.error) return finish(new Error('Redis: ' + r.error));
        if (got >= authCount) all.push(r.value);
        got++;
        if (got === queue.length) return finish(null, all);
      }
    });
  });
}

async function restore(file) {
  if (!enabled()) return { used: false };
  try {
    const [val] = await command([['GET', KEY]]);
    if (val && val.length > 2) {
      JSON.parse(val.toString('utf8')); // refuse to restore anything that is not valid JSON
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, val, { mode: 0o600 });
      return { used: true, restored: true, bytes: val.length };
    }
    return { used: true, restored: false };
  } catch (e) { return { used: true, error: String(e.message || e) }; }
}

let timer = null, pending = null, inflight = Promise.resolve(), warned = false;
function push(text) {
  if (!enabled()) return;
  pending = text;
  if (timer) return;
  timer = setTimeout(() => { timer = null; flush(); }, 1500);
  if (timer.unref) timer.unref();
}
function flush() {
  if (!enabled() || pending == null) return inflight;
  const text = pending; pending = null;
  inflight = inflight.then(() => command([['SET', KEY, text]])).then(() => { warned = false; }).catch(e => { if (!warned) console.warn('[persist] could not save to Redis:', String(e.message || e).slice(0, 120)); warned = true; });
  return inflight;
}

module.exports = { command, enabled, restore, push, flush, KEY };
