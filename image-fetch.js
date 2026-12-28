'use strict';
// Fetch a picture from an internet link (direct image, or a page's preview image).
// Every request goes through safeFetch, which blocks private network addresses.
const { safeFetch, decodeEntities } = require('./urlreview');

const ASK = /\b(?:fetch|download|grab|get|save|import|show)\b[\s\S]{0,60}?\b(?:image|picture|photo|pic)s?\b/i;
const DIRECT = /\.(?:png|jpe?g|webp|gif)(?:\?[^\s]*)?$/i;

function imageLinkFrom(text) {
  const t = String(text || '');
  const m = t.match(/https?:\/\/[^\s<>"')\]]+/i);
  if (!m) return null;
  const url = m[0].replace(/[.,!?;:]+$/, '');
  const rest = t.replace(m[0], ' ').trim();
  // A link pasted on its own also counts: show its picture (the caller carries on as normal if the page has none).
  if (ASK.test(rest) || !rest) return url;
  return null;
}

function kindOf(b) {
  if (b.length < 32) return '';
  if (b.slice(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return 'webp';
  if (/^GIF8[79]a/.test(b.slice(0, 6).toString())) return 'gif';
  return ''; // SVG is refused on purpose: it can carry scripts
}

async function fetchImage(url, { fetchImpl = safeFetch } = {}) {
  let target = url;
  for (let step = 0; step < 2; step++) {
    const r = await fetchImpl(target, { accept: 'image/png,image/jpeg,image/webp,image/gif,text/html;q=0.8' });
    if (r.status !== 200) throw new Error(`That link answered HTTP ${r.status}.`);
    if (r.truncated) throw new Error('That file is larger than 6 MB.');
    const ext = kindOf(r.body);
    if (ext) return { buffer: r.body, ext, sourceUrl: r.finalUrl || target };
    if (step || !/text\/html/i.test(r.headers['content-type'] || '')) break;
    const html = r.body.toString('utf8');
    const tag = (html.match(/<meta\b[^>]*(?:og:image|twitter:image)["'][^>]*>/i) || [])[0] || '';
    const src = (tag.match(/\bcontent=["']([^"']+)["']/i) || [])[1];
    if (!src) break;
    target = new URL(decodeEntities(src), r.finalUrl || target).href;
  }
  throw new Error('I could not find a PNG, JPG, WEBP or GIF picture at that link.');
}

module.exports = { imageLinkFrom, fetchImage, kindOf };
