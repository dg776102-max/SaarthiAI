'use strict';
/*
 * Saarthi Image Creator, AI part: asks an Ollama model to WRITE SVG code for the picture, then cleans it.
 * The cleaner is a whitelist: only drawing elements and harmless attributes survive. Scripts, event handlers,
 * external links, embedded pages and raster <image> tags are all removed, so a generated picture can never run code
 * or load anything from the internet.
 */

const ALLOWED_TAGS = new Set(['svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'lineargradient', 'radialgradient', 'stop',
  'clippath', 'mask', 'filter', 'fegaussianblur', 'feoffset', 'feblend', 'fecolormatrix', 'feflood', 'fecomposite', 'femerge', 'femergenode', 'feturbulence', 'fedisplacementmap',
  'fedropshadow', 'pattern', 'symbol', 'use', 'title', 'desc', 'style', 'marker']);
const TEXT_TAGS = new Set(['text', 'tspan', 'title', 'desc', 'style']);
const CANON = {}; // lower-case -> proper camelCase tag name
['linearGradient', 'radialGradient', 'clipPath', 'feGaussianBlur', 'feOffset', 'feBlend', 'feColorMatrix', 'feFlood', 'feComposite', 'feMerge', 'feMergeNode', 'feTurbulence', 'feDisplacementMap', 'feDropShadow']
  .forEach(n => { CANON[n.toLowerCase()] = n; });
const CAMEL_ATTR = { viewbox: 'viewBox', gradientunits: 'gradientUnits', gradienttransform: 'gradientTransform', preserveaspectratio: 'preserveAspectRatio', clippathunits: 'clipPathUnits', stddeviation: 'stdDeviation', patternunits: 'patternUnits', patterntransform: 'patternTransform', maskunits: 'maskUnits', basefrequency: 'baseFrequency', numoctaves: 'numOctaves', spreadmethod: 'spreadMethod', textlength: 'textLength', flooropacity: 'flood-opacity', markerwidth: 'markerWidth', markerheight: 'markerHeight', refx: 'refX', refy: 'refY', colorinterpolationfilters: 'color-interpolation-filters' };

const entities = s => s.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;').replace(/</g, '&lt;');
const attrEsc = s => String(s).replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function safeValue(name, value) {
  const v = String(value);
  if (/javascript:|vbscript:|data:text\/html|<\s*script/i.test(v)) return false;
  if ((name === 'href' || name === 'xlink:href') && !/^#[\w.-]+$/.test(v.trim())) return false;      // only local #references
  if (/url\(\s*(?!["']?#)/i.test(v)) return false;                                                    // url(http...) etc.
  if (/expression\s*\(|@import/i.test(v)) return false;
  return v.length <= 6000;
}
function cleanCss(css) {
  return String(css).replace(/@import[^;]*;?/gi, '').replace(/expression\s*\([^)]*\)/gi, '').replace(/url\(\s*(?!["']?#)[^)]*\)/gi, 'none').replace(/<\/?[a-z][^>]*>/gi, '').slice(0, 20000);
}

// Pulls "<svg ...>...</svg>" out of whatever the model wrote (code fences, chatter before/after).
function extractSvg(raw) {
  let t = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  const fence = /```(?:svg|xml|html)?\s*\n([\s\S]*?)```/i.exec(t);
  if (fence && /<svg[\s>]/i.test(fence[1])) t = fence[1];
  const start = t.search(/<svg[\s>]/i);
  if (start < 0) return null;
  t = t.slice(start);
  const end = t.toLowerCase().lastIndexOf('</svg>');
  return end >= 0 ? t.slice(0, end + 6) : t; // truncated answers are repaired below
}

// Rebuilds the SVG from a whitelist. Returns { svg } or { error }.
function sanitizeSvg(raw, opts = {}) {
  const src = extractSvg(raw);
  if (!src) return { error: 'No <svg> found in the answer.' };
  if (src.length > 900000) return { error: 'SVG is too large.' };
  const tagRe = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([a-zA-Z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>/g;
  const stack = [];
  let out = '';
  let last = 0;
  let m;
  let shapes = 0;
  let sawRoot = false;
  let skipDepth = 0; // inside a removed element (e.g. <script>): drop everything until it closes
  let skipName = '';
  const emitText = (txt) => {
    if (!txt || skipDepth) return;
    const top = stack[stack.length - 1];
    if (top && TEXT_TAGS.has(top)) out += top === 'style' ? cleanCss(txt) : entities(txt);
  };
  while ((m = tagRe.exec(src))) {
    emitText(src.slice(last, m.index));
    last = tagRe.lastIndex;
    if (m[2] === undefined) continue; // comment / cdata / doctype / pi: dropped
    const closing = m[1] === '/';
    const lower = m[2].toLowerCase().replace(/^svg:/, '');
    const selfClose = m[4] === '/';
    if (skipDepth) {
      if (lower === skipName) { if (closing) skipDepth--; else if (!selfClose) skipDepth++; }
      continue;
    }
    if (!ALLOWED_TAGS.has(lower)) { if (!closing && !selfClose) { skipDepth = 1; skipName = lower; } continue; }
    if (closing) {
      const idx = stack.lastIndexOf(lower);
      if (idx < 0) continue; // stray closer
      while (stack.length - 1 > idx) { const n = stack.pop(); out += `</${CANON[n] || n}>`; }
      stack.pop();
      out += `</${CANON[lower] || lower}>`;
      continue;
    }
    if (lower === 'svg') { if (sawRoot) continue; sawRoot = true; }
    else if (!sawRoot) continue;
    // attributes
    let attrs = '';
    const attrRe = /([^\s=\/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let a;
    const seen = new Set();
    while ((a = attrRe.exec(m[3] || ''))) {
      let name = a[1];
      const value = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '';
      const ln = name.toLowerCase();
      if (/^on/.test(ln) || /^xmlns:(?!xlink)/.test(ln) || ln === 'xmlns' || ln.startsWith('xml:') && ln !== 'xml:space') continue;
      if (!/^[a-zA-Z][\w:.-]*$/.test(name)) continue;
      if (!safeValue(ln, value) || seen.has(ln)) continue;
      seen.add(ln);
      name = CAMEL_ATTR[ln] || (/^[a-z-]+$/.test(ln) ? ln : name);
      attrs += ` ${name}="${attrEsc(value)}"`;
    }
    if (lower === 'svg') {
      const vb = /viewBox="([^"]*)"/.exec(attrs);
      const wide = opts.wide ? '0 0 1280 720' : '0 0 1024 1024';
      attrs = attrs.replace(/\s(width|height)="[^"]*"/g, '');
      if (!vb || !/^\s*-?[\d.]+[\s,]+-?[\d.]+[\s,]+[\d.]+[\s,]+[\d.]+\s*$/.test(vb[1])) attrs = attrs.replace(/\sviewBox="[^"]*"/, '') + ` viewBox="${wide}"`;
      attrs = ' xmlns="http://www.w3.org/2000/svg"' + attrs;
    } else if (!/^(g|defs|lineargradient|radialgradient|stop|clippath|mask|filter|title|desc|style|pattern|symbol|marker)$/.test(lower) && !/^fe/.test(lower)) {
      shapes++;
      if (shapes > 4000) return { error: 'Too many shapes.' };
    }
    const name = CANON[lower] || lower;
    if (selfClose) { out += `<${name}${attrs}/>`; }
    else { out += `<${name}${attrs}>`; stack.push(lower); }
  }
  emitText(src.slice(last));
  if (!sawRoot) return { error: 'No usable <svg> element.' };
  while (stack.length) { const n = stack.pop(); out += `</${CANON[n] || n}>`; } // repair truncated output
  if (shapes < 3) return { error: 'The drawing has almost no shapes.', shapes };
  if (out.length < 200) return { error: 'The drawing is too small.', shapes };
  return { svg: out, shapes };
}

function buildPrompt(userPrompt, wide) {
  const size = wide ? '1280 x 720 (viewBox="0 0 1280 720")' : '1024 x 1024 (viewBox="0 0 1024 1024")';
  const system = [
    'You are a master vector illustrator who draws pictures by writing SVG code.',
    'Reply with ONE complete SVG document and nothing else: no explanation, no markdown fences.',
    `Canvas: ${size}. Start with <svg xmlns="http://www.w3.org/2000/svg" viewBox="...">.`,
    'Quality rules:',
    '- Build the picture in layers: sky/background, ground/setting, main subject, details, shadows and highlights, then a soft vignette or light effect.',
    '- Make the main subject big (about 60-75% of the canvas), centred, with correct proportions and an instantly recognisable silhouette. Use <path> with curves (C, Q, A) rather than only rectangles and circles.',
    '- Use <defs> with linearGradient / radialGradient for volume and lighting; add a ground shadow under the subject; use a harmonious 5-8 colour palette.',
    '- Include the characteristic parts of the subject (for a car: body, windows, wheels with rims, lights; for an animal: eyes, ears, nose, limbs, tail; and so on) - no placeholder blobs.',
    '- 60 to 200 shapes is the right amount of detail. Do not write any text/letters in the picture unless the user asked for words.',
    '- Absolutely no <script>, <image>, <foreignObject>, external links, fonts or url(http...). Only shapes, gradients, filters and <g> groups.',
    'Follow the user\'s colours, style and mood exactly. If the request is vague, make a beautiful, well-composed choice.'
  ].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: `Draw: ${userPrompt}` }];
}

// chat: (messages, models) => Promise<{ text, model }>
async function generateSvg(userPrompt, { chat, models, signal, log = () => {} }) {
  const wide = /\b(wide|landscape|panorama|panoramic|banner|wallpaper|desktop|16:9)\b/i.test(userPrompt);
  const messages = buildPrompt(String(userPrompt).slice(0, 1500), wide);
  let lastProblem = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const msgs = attempt === 0 ? messages : messages.concat([{ role: 'user', content: `Your previous answer could not be used (${lastProblem}). Reply again with ONLY the complete, valid SVG for: ${userPrompt}` }]);
    let res;
    try { res = await chat(msgs, models, signal); }
    catch (e) { lastProblem = e.message || 'model error'; log('svg attempt failed: ' + lastProblem); if (signal && signal.aborted) throw e; if (e && e.keyProblem) throw e; continue; }
    const cleaned = sanitizeSvg(res.text, { wide });
    if (cleaned.svg) return { svg: cleaned.svg, model: res.model, shapes: cleaned.shapes };
    lastProblem = cleaned.error || 'invalid SVG';
    log('svg rejected: ' + lastProblem);
  }
  throw new Error('The AI did not return a usable drawing' + (lastProblem ? ` (${lastProblem})` : '') + '.');
}

module.exports = { sanitizeSvg, extractSvg, generateSvg, buildPrompt };
