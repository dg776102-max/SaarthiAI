// User-authored Saarthi connectors. Uploaded plugins are declarative JSON manifests;
// arbitrary JavaScript is never evaluated on the Saarthi server.
'use strict';
const dns = require('node:dns').promises;
const net = require('node:net');

const slug = value => /^[a-z0-9][a-z0-9_-]{2,39}$/.test(String(value || ''));
const clean = (value, max) => String(value || '').trim().slice(0, max);
function publicHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.test')) return false;
  if (net.isIP(h)) return false;
  return /^[a-z0-9.-]+$/.test(h) && h.includes('.') && !h.startsWith('.') && !h.endsWith('.');
}
function validateManifest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Upload a valid JSON plugin manifest.');
  const manifest = {
    id: clean(input.id, 40).toLowerCase(),
    name: clean(input.name, 60),
    author: clean(input.author, 60),
    description: clean(input.description, 240),
    websiteUrl: clean(input.websiteUrl, 500),
    endpointUrl: clean(input.endpointUrl, 1000),
    method: String(input.method || 'POST').toUpperCase()
  };
  if (!slug(manifest.id)) throw new Error('Plugin ID must be 3–40 lowercase letters, numbers, _ or -.');
  if (!manifest.name || !manifest.author || !manifest.description) throw new Error('Plugin name, author and description are required.');
  let website, endpoint;
  try { website = new URL(manifest.websiteUrl); endpoint = new URL(manifest.endpointUrl); } catch (_) { throw new Error('Enter valid website and endpoint URLs.'); }
  if (website.protocol !== 'https:' || !publicHost(website.hostname)) throw new Error('Website URL must be a public HTTPS website.');
  if (endpoint.protocol !== 'https:' || !publicHost(endpoint.hostname) || endpoint.username || endpoint.password || endpoint.hash) throw new Error('Connector endpoint must be a public HTTPS URL without embedded credentials or fragments.');
  if (manifest.method !== 'POST') throw new Error('Only POST connectors are supported in this version.');
  manifest.websiteUrl = website.toString();
  manifest.endpointUrl = endpoint.toString();
  return manifest;
}
function privateAddress(address) {
  const a = String(address || '').toLowerCase();
  if (net.isIPv4(a)) {
    const [x,y] = a.split('.').map(Number);
    return x === 0 || x === 10 || x === 127 || x >= 224 || (x === 169 && y === 254) ||
      (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127);
  }
  if (net.isIPv6(a)) {
    const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return privateAddress(mapped[1]);
    return a === '::' || a === '::1' || a.startsWith('fc') || a.startsWith('fd') || a.startsWith('fe8') || a.startsWith('fe9') || a.startsWith('fea') || a.startsWith('feb') || a.startsWith('ff');
  }
  return true;
}
async function assertPublicDestination(endpointUrl) {
  const u = new URL(endpointUrl);
  if (!publicHost(u.hostname)) throw new Error('Connector host is not allowed.');
  let addresses;
  try { addresses = await dns.lookup(u.hostname, { all: true, verbatim: true }); } catch (_) { throw new Error('Connector host could not be resolved.'); }
  if (!addresses.length || addresses.some(x => privateAddress(x.address))) throw new Error('Connector endpoint resolves to a private or reserved network and was blocked.');
}
async function readResponseLimited(response, maxBytes = 32768) {
  if (!response.body || typeof response.body.getReader !== 'function') return '';
  const reader = response.body.getReader(), chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const part = await reader.read();
      if (part.done) break;
      const chunk = Buffer.from(part.value).subarray(0, maxBytes - total);
      chunks.push(chunk); total += chunk.length;
      if (total >= maxBytes) { await reader.cancel().catch(() => {}); break; }
    }
  } finally { try { reader.releaseLock(); } catch (_) {} }
  return Buffer.concat(chunks).toString('utf8');
}
function normalizeAttachment(input) {
  if (input == null) return null;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('The attached file is invalid.');
  const base64 = String(input.base64 || '');
  if (!base64 || base64.length > 1400000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('Choose a file smaller than 1 MB.');
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length || bytes.length > 1024 * 1024 || bytes.toString('base64').replace(/=+$/, '') !== base64.replace(/=+$/, '')) throw new Error('Choose a file smaller than 1 MB.');
  const name = clean(input.name, 120).replace(/[^A-Za-z0-9._-]/g, '_') || 'attachment';
  const mimeType = clean(input.mimeType, 100).split(';')[0] || 'application/octet-stream';
  return { name, mimeType, size: bytes.length, base64 };
}
async function runConnector(manifest, token, message, attachment = null, fetchImpl = (...args) => fetch(...args)) {
  const m = validateManifest(manifest);
  await assertPublicDestination(m.endpointUrl);
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/plain' };
  if (token) headers.Authorization = 'Bearer ' + String(token).slice(0, 2000);
  const file = normalizeAttachment(attachment);
  let response;
  try {
    response = await fetchImpl(m.endpointUrl, {
      method: 'POST', headers,
      body: JSON.stringify({ message: clean(message, 8000), attachment: file, source: 'Saarthi AI', plugin: { id: m.id, name: m.name, author: m.author } }),
      redirect: 'error', signal: AbortSignal.timeout(15000)
    });
  } catch (_) { throw new Error('Could not reach the connector endpoint. Check its URL and try again.'); }
  const raw = await readResponseLimited(response);
  if (!response.ok) throw new Error('Connector returned HTTP ' + response.status + '.');
  let result = raw;
  try { const parsed = JSON.parse(raw); result = typeof parsed === 'string' ? parsed : (parsed.message || parsed.text || parsed.result || JSON.stringify(parsed)); } catch (_) {}
  return { success: true, result: clean(result, 4000) || 'Connector completed successfully.' };
}
module.exports = { validateManifest, publicHost, privateAddress, assertPublicDestination, normalizeAttachment, runConnector };
