'use strict';
const drawings = require('./drawings');
/*
 * Saarthi built-in engines.
 *
 * Saarthi Image Creator and Saarthi Coder do NOT call Ollama (or any other AI model). They are made by
 * Saarthi itself and run entirely inside this server:
 *
 *   - Image Creator: a procedural scene painter. It reads your description (colours, time of day,
 *     scenery such as sun, moon, mountains, sea, forest, city...) and draws an original SVG picture.
 *     The same description always gives the same picture; add words to change it.
 *   - Coder: a template-based code writer. It recognises common programming tasks and writes complete,
 *     runnable files for them, and it can give a quick structural review of code you paste.
 *
 * Swift and Smart are the only models that use the Ollama API.
 */

// ===================================================================================================
// Shared helpers
// ===================================================================================================
function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const f1 = n => Math.round(n * 10) / 10;

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
}
function mix(a, b, t) {
  const x = hexToRgb(a), y = hexToRgb(b);
  return rgbToHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
}
const lighten = (c, t) => mix(c, '#ffffff', t);
const darken = (c, t) => mix(c, '#000000', t);

// ===================================================================================================
// IMAGE CREATOR - procedural scene painter (outputs SVG)
// ===================================================================================================
const COLOR_WORDS = {
  red: '#d6402f', crimson: '#b3202f', orange: '#f08a24', amber: '#f0a81e', yellow: '#f4cf3b', gold: '#e3b23c', golden: '#e3b23c',
  green: '#3da35d', emerald: '#1f9d6b', lime: '#8fcf3c', teal: '#1a9a98', cyan: '#2cc2d9', turquoise: '#2cc2b5',
  blue: '#2f6fed', navy: '#1c2f6e', indigo: '#4b3fb5', purple: '#7c4dcc', violet: '#8a5cf0', lavender: '#b9a4f0',
  pink: '#ee6fa3', magenta: '#d03ba6', rose: '#e85d86', brown: '#8a5a3a', white: '#f4f4f4', black: '#15161a',
  grey: '#7d8492', gray: '#7d8492', silver: '#b8bec9', saffron: '#f4882a', maroon: '#7a1f33', peach: '#f9b48f', mint: '#8fe3c0'
};
const MOODS = [
  { re: /\b(sunset|dusk|evening|golden hour|twilight)\b/, name: 'sunset', sky: ['#2b1d5a', '#a23c78', '#f0703c', '#ffc46b'], sun: '#fff1b8', ground: '#2a1a3d', water: '#c44a68', stars: 0.25 },
  { re: /\b(sunrise|dawn|morning)\b/, name: 'sunrise', sky: ['#4d6fb8', '#e98fa8', '#ffb877', '#ffe6a8'], sun: '#fff6cf', ground: '#2e3f5a', water: '#e9a28c', stars: 0 },
  { re: /\b(night|midnight|moonlit|starry|stars?|galaxy|space|cosmic)\b/, name: 'night', sky: ['#070b1e', '#121b3f', '#22306a', '#3b4a8c'], sun: '#f4f1d6', ground: '#0c1226', water: '#1a2750', stars: 1 },
  { re: /\b(storm|stormy|thunder|rain|rainy|dark|gloomy|moody)\b/, name: 'storm', sky: ['#1b2230', '#33405a', '#56657f', '#7b8aa3'], sun: '#cfd6e3', ground: '#1a2230', water: '#33425c', stars: 0 },
  { re: /\b(snow|snowy|winter|frozen|ice|icy|arctic)\b/, name: 'winter', sky: ['#7fa4cf', '#a9c6e6', '#d3e4f3', '#eef5fb'], sun: '#fff9e0', ground: '#e8eff7', water: '#9ec3e0', stars: 0 },
  { re: /\b(desert|dune|sahara|sand|canyon)\b/, name: 'desert', sky: ['#3f78c4', '#78a9dc', '#f2c98a', '#fbe3b0'], sun: '#fff3c4', ground: '#c9884a', water: '#8cc3d6', stars: 0 },
  { re: /\b(neon|cyberpunk|synthwave|retro|vaporwave|futuristic)\b/, name: 'neon', sky: ['#0b0630', '#3a0f6e', '#c2208f', '#ff7b54'], sun: '#ffd1f0', ground: '#10062b', water: '#5a1a8a', stars: 0.5 },
  { re: /\b(pastel|dreamy|soft|cute|kawaii|candy)\b/, name: 'pastel', sky: ['#bcd0ff', '#e2c8ff', '#ffd1e6', '#fff0d6'], sun: '#fffbe3', ground: '#8fcfb7', water: '#a8d8f0', stars: 0 },
  { re: /\b(forest|jungle|woods?|nature|green|spring|garden|meadow)\b/, name: 'day-green', sky: ['#3a86d6', '#6fb0e8', '#a7d3f2', '#dff0fb'], sun: '#fffbd0', ground: '#2f7d47', water: '#4aa6c4', stars: 0 },
  { re: /\b(autumn|fall|harvest)\b/, name: 'autumn', sky: ['#4f7fb8', '#9fbfd9', '#f4cf9a', '#fbe6c0'], sun: '#fff0c0', ground: '#a8541e', water: '#6aa0b8', stars: 0 },
  { re: /\b(ocean|sea|beach|tropical|island|lake|river|water|coast)\b/, name: 'day-sea', sky: ['#2f80d8', '#62aee9', '#a6d8f4', '#e4f4fc'], sun: '#fffbd0', ground: '#d9c28f', water: '#1f8fc0', stars: 0 }
];
const DEFAULT_MOOD = { name: 'day', sky: ['#2f80d8', '#62aee9', '#a6d8f4', '#e4f4fc'], sun: '#fffbd0', ground: '#3f8f52', water: '#2b8dc4', stars: 0 };

function pickColors(text) {
  const found = [];
  for (const [word, hex] of Object.entries(COLOR_WORDS)) {
    if (new RegExp('\\b' + word + '\\b').test(text)) found.push(hex);
  }
  return found;
}
function detectScene(text) {
  const has = re => re.test(text);
  return {
    sun: has(/\b(sun|sunny|sunset|sunrise|dawn|dusk|daylight|morning|golden hour)\b/),
    moon: has(/\b(moon|moonlit|night|midnight|lunar)\b/),
    stars: has(/\b(stars?|starry|night|galaxy|space|cosmic|midnight)\b/),
    mountains: has(/\b(mountains?|peaks?|hills?|alps|himalaya\w*|valley|range|canyon|volcano)\b/),
    sea: has(/\b(sea|ocean|water|lake|river|beach|waves?|coast|island|harbou?r|reflection|bay)\b/),
    trees: has(/\b(trees?|forest|woods?|jungle|pines?|palm|garden|meadow|nature)\b/),
    city: has(/\b(city|town|skyline|skyscrapers?|buildings?|urban|cyberpunk|downtown|street)\b/),
    clouds: has(/\b(clouds?|cloudy|sky|storm|stormy|fog|mist|misty|rain|rainy)\b/),
    house: has(/\b(house|home|cottage|cabin|hut|village)\b/),
    flowers: has(/\b(flowers?|blossom|tulips?|garden|meadow|spring|lotus)\b/),
    birds: has(/\b(birds?|flock|seagulls?|eagle|flying)\b/),
    rain: has(/\b(rain|rainy|storm|stormy|drizzle|monsoon)\b/),
    snow: has(/\b(snow|snowy|snowfall|winter|blizzard)\b/),
    boat: has(/\b(boat|ship|sail\w*|yacht|canoe)\b/),
    palm: has(/\b(palm|tropical|beach|island)\b/),
    abstract: has(/\b(abstract|pattern|geometric|mandala|gradient|wallpaper|texture|swirl|fluid)\b/),
    wide: has(/\b(wide|landscape|panorama|panoramic|banner|wallpaper|desktop|16:9)\b/),
    tall: has(/\b(portrait|vertical|poster|phone|mobile|9:16|story)\b/)
  };
}

function skyGradient(id, stops) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">` +
    stops.map((c, i) => `<stop offset="${f1(i / (stops.length - 1) * 100)}%" stop-color="${c}"/>`).join('') + '</linearGradient>';
}
function mountainPath(r, W, baseY, minH, maxH, steps, jag) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const x = (W / steps) * i;
    const wave = Math.sin(i * 0.9 + r() * 2) * 0.35 + 0.65;
    const h = minH + (maxH - minH) * clamp(wave * (0.55 + r() * jag), 0.05, 1);
    pts.push([x, baseY - h]);
  }
  let d = `M0 ${f1(baseY + 4)} L${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i], [px, py] = pts[i - 1];
    const mx = (px + x) / 2, my = (py + y) / 2 - (r() * jag * 18);
    d += ` L${f1(mx)} ${f1(my)} L${f1(x)} ${f1(y)}`;
  }
  return d + ` L${W} ${f1(baseY + 4)} Z`;
}
function drawPine(x, y, h, color, shade) {
  const w = h * 0.42;
  return `<g><rect x="${f1(x - h * 0.03)}" y="${f1(y - h * 0.12)}" width="${f1(h * 0.06)}" height="${f1(h * 0.14)}" fill="${shade}"/>` +
    [0, 1, 2].map(i => {
      const ty = y - h * 0.12 - h * 0.3 * i, tw = w * (1 - i * 0.22), th = h * 0.42;
      return `<polygon points="${f1(x)},${f1(ty - th)} ${f1(x - tw / 2)},${f1(ty)} ${f1(x + tw / 2)},${f1(ty)}" fill="${i % 2 ? shade : color}"/>`;
    }).join('') + '</g>';
}
function drawRoundTree(x, y, h, color, trunk) {
  const r = h * 0.3;
  return `<g><rect x="${f1(x - h * 0.035)}" y="${f1(y - h * 0.45)}" width="${f1(h * 0.07)}" height="${f1(h * 0.45)}" fill="${trunk}"/>` +
    `<circle cx="${f1(x)}" cy="${f1(y - h * 0.62)}" r="${f1(r)}" fill="${color}"/>` +
    `<circle cx="${f1(x - r * 0.7)}" cy="${f1(y - h * 0.5)}" r="${f1(r * 0.7)}" fill="${darken(color, 0.12)}"/>` +
    `<circle cx="${f1(x + r * 0.7)}" cy="${f1(y - h * 0.52)}" r="${f1(r * 0.72)}" fill="${lighten(color, 0.1)}"/></g>`;
}
function drawPalm(x, y, h, color, trunk, r) {
  const topX = x + (r() - 0.5) * h * 0.3, topY = y - h;
  let s = `<path d="M${f1(x)} ${f1(y)} Q${f1(x + (topX - x) * 0.2)} ${f1(y - h * 0.6)} ${f1(topX)} ${f1(topY)}" stroke="${trunk}" stroke-width="${f1(h * 0.05)}" fill="none" stroke-linecap="round"/>`;
  for (let i = 0; i < 6; i++) {
    const a = (-Math.PI / 2) + (i - 2.5) * 0.55;
    const ex = topX + Math.cos(a) * h * 0.5, ey = topY + Math.sin(a) * h * 0.35 + h * 0.12;
    s += `<path d="M${f1(topX)} ${f1(topY)} Q${f1(topX + Math.cos(a) * h * 0.3)} ${f1(topY + Math.sin(a) * h * 0.4 - h * 0.1)} ${f1(ex)} ${f1(ey)}" stroke="${color}" stroke-width="${f1(h * 0.07)}" fill="none" stroke-linecap="round"/>`;
  }
  return `<g>${s}</g>`;
}
function drawCity(r, W, baseY, color, windowColor, lit) {
  let s = '', x = -10;
  while (x < W) {
    const w = 40 + r() * 70, h = 90 + r() * 330 * (0.4 + r() * 0.6);
    const c = mix(color, '#000000', r() * 0.25);
    s += `<rect x="${f1(x)}" y="${f1(baseY - h)}" width="${f1(w)}" height="${f1(h + 4)}" fill="${c}"/>`;
    if (r() > 0.6) s += `<rect x="${f1(x + w * 0.45)}" y="${f1(baseY - h - 26)}" width="3" height="26" fill="${c}"/>`;
    if (lit) {
      for (let wy = baseY - h + 14; wy < baseY - 12; wy += 20) {
        for (let wx = x + 8; wx < x + w - 10; wx += 14) {
          if (r() > 0.55) s += `<rect x="${f1(wx)}" y="${f1(wy)}" width="6" height="9" fill="${windowColor}" opacity="${f1(0.45 + r() * 0.5)}"/>`;
        }
      }
    }
    x += w + 2 + r() * 8;
  }
  return s;
}
function drawHouse(x, y, s, wall, roof, window) {
  return `<g><rect x="${f1(x)}" y="${f1(y - s * 0.6)}" width="${f1(s)}" height="${f1(s * 0.6)}" fill="${wall}"/>` +
    `<polygon points="${f1(x - s * 0.1)},${f1(y - s * 0.6)} ${f1(x + s / 2)},${f1(y - s * 1.05)} ${f1(x + s * 1.1)},${f1(y - s * 0.6)}" fill="${roof}"/>` +
    `<rect x="${f1(x + s * 0.12)}" y="${f1(y - s * 0.42)}" width="${f1(s * 0.2)}" height="${f1(s * 0.2)}" fill="${window}"/>` +
    `<rect x="${f1(x + s * 0.62)}" y="${f1(y - s * 0.42)}" width="${f1(s * 0.2)}" height="${f1(s * 0.2)}" fill="${window}"/>` +
    `<rect x="${f1(x + s * 0.4)}" y="${f1(y - s * 0.3)}" width="${f1(s * 0.2)}" height="${f1(s * 0.3)}" fill="${darken(roof, 0.25)}"/></g>`;
}
function drawBird(x, y, s, color) {
  return `<path d="M${f1(x - s)} ${f1(y)} Q${f1(x - s / 2)} ${f1(y - s * 0.7)} ${f1(x)} ${f1(y)} Q${f1(x + s / 2)} ${f1(y - s * 0.7)} ${f1(x + s)} ${f1(y)}" stroke="${color}" stroke-width="${f1(Math.max(1.5, s * 0.14))}" fill="none" stroke-linecap="round"/>`;
}
function drawCloud(x, y, s, color, op) {
  return `<g fill="${color}" opacity="${op}"><ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(s)}" ry="${f1(s * 0.38)}"/>` +
    `<ellipse cx="${f1(x - s * 0.45)}" cy="${f1(y + s * 0.08)}" rx="${f1(s * 0.6)}" ry="${f1(s * 0.3)}"/>` +
    `<ellipse cx="${f1(x + s * 0.5)}" cy="${f1(y + s * 0.06)}" rx="${f1(s * 0.65)}" ry="${f1(s * 0.32)}"/>` +
    `<ellipse cx="${f1(x + s * 0.05)}" cy="${f1(y - s * 0.22)}" rx="${f1(s * 0.5)}" ry="${f1(s * 0.3)}"/></g>`;
}
function drawFlower(x, y, size, petal, center) {
  let s = `<line x1="${f1(x)}" y1="${f1(y)}" x2="${f1(x)}" y2="${f1(y + size * 2.6)}" stroke="#2c7a3f" stroke-width="${f1(size * 0.18)}"/>`;
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * 2 / 6) * i;
    s += `<circle cx="${f1(x + Math.cos(a) * size * 0.6)}" cy="${f1(y + Math.sin(a) * size * 0.6)}" r="${f1(size * 0.45)}" fill="${petal}"/>`;
  }
  return s + `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(size * 0.38)}" fill="${center}"/>`;
}

function abstractArt(prompt, W, H, palette, r) {
  const bg = palette[0];
  let defs = `<radialGradient id="bgA" cx="30%" cy="25%" r="90%"><stop offset="0%" stop-color="${lighten(palette[1], 0.15)}"/><stop offset="100%" stop-color="${darken(bg, 0.4)}"/></radialGradient>`;
  let body = `<rect width="${W}" height="${H}" fill="url(#bgA)"/>`;
  const n = 7 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const c = palette[Math.floor(r() * palette.length)];
    const cx = r() * W, cy = r() * H, rad = 120 + r() * 340;
    defs += `<radialGradient id="orb${i}"><stop offset="0%" stop-color="${lighten(c, 0.25)}" stop-opacity="0.95"/><stop offset="100%" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
    body += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(rad)}" fill="url(#orb${i})"/>`;
  }
  for (let i = 0; i < 6; i++) {
    const c = palette[Math.floor(r() * palette.length)];
    const y0 = H * (0.1 + i * 0.15), amp = 40 + r() * 120;
    let d = `M0 ${f1(y0)}`;
    for (let x = 0; x <= W; x += W / 8) d += ` Q${f1(x + W / 16)} ${f1(y0 + (r() - 0.5) * amp * 2)} ${f1(x + W / 8)} ${f1(y0 + (r() - 0.5) * amp)}`;
    body += `<path d="${d}" stroke="${lighten(c, 0.3)}" stroke-width="${f1(2 + r() * 5)}" fill="none" opacity="${f1(0.25 + r() * 0.4)}" stroke-linecap="round"/>`;
  }
  for (let i = 0; i < 30; i++) {
    body += `<circle cx="${f1(r() * W)}" cy="${f1(r() * H)}" r="${f1(2 + r() * 8)}" fill="#ffffff" opacity="${f1(0.15 + r() * 0.5)}"/>`;
  }
  return { defs, body };
}

function buildImage(userPrompt) {
  const prompt = String(userPrompt || '').replace(/\s+/g, ' ').trim().slice(0, 1600);
  const text = prompt.toLowerCase();
  const seed = hashString(text);
  const r = rng(seed);
  const scene = detectScene(text);
  const userColors = pickColors(text);

  // Canvas size
  let W = 1024, H = 1024;
  if (scene.wide) { W = 1280; H = 720; } else if (scene.tall) { W = 720; H = 1280; }

  // Mood (sky/ground palette): first matching mood wins, plain "day" otherwise.
  let mood = MOODS.find(m => m.re.test(text)) || DEFAULT_MOOD;
  mood = { ...mood, sky: mood.sky.slice() };
  if (userColors.length) { // a colour in the prompt tints the scene so "a red sunset" really is red
    const tint = userColors[0];
    mood.sky = mood.sky.map((c, i) => mix(c, tint, 0.18 + i * 0.12));
    mood.sun = lighten(tint, 0.7);
    if (userColors[1]) mood.ground = mix(mood.ground, userColors[1], 0.55);
  }
  const night = mood.stars >= 0.5;
  const anyScene = scene.sun || scene.moon || scene.stars || scene.mountains || scene.sea || scene.trees || scene.city || scene.clouds || scene.house || scene.flowers || scene.birds || scene.boat;
  const subjects = drawings.findSubjects(text);
  if (subjects.length) {
    const sr = rng(seed ^ 0x9e3779b9);
    const composed = drawings.composeSubjects(subjects, { W, H, mood, night, r: sr, text });
    const vig = `<radialGradient id="vigS" cx="50%" cy="50%" r="75%"><stop offset="62%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="${night ? 0.4 : 0.22}"/></radialGradient>`;
    return { svg: wrapSvg(W, H, composed.defs + vig, composed.body + `<rect width="${W}" height="${H}" fill="url(#vigS)"/>`, prompt), kind: 'subject', subjects: subjects.map(x => x.id) };
  }
  const forceAbstract = scene.abstract || !anyScene && !MOODS.some(m => m.re.test(text));

  const palette = userColors.length >= 2 ? userColors.slice(0, 5)
    : userColors.length === 1 ? [darken(userColors[0], 0.55), userColors[0], lighten(userColors[0], 0.35), mix(userColors[0], '#7c4dcc', 0.5), mix(userColors[0], '#ffb347', 0.5)]
    : mood.sky.concat([mood.ground]);

  let defs = '', body = '';
  if (forceAbstract) {
    const ab = abstractArt(prompt, W, H, userColors.length || scene.abstract ? palette.concat(mood.sky.slice(1)) : (() => {
      const hue = r() * 360;
      return [0, 40, 90, 150, 210].map(o => `hsl(${Math.round((hue + o) % 360)} 70% ${40 + Math.round(r() * 20)}%)`);
    })(), r);
    return { svg: wrapSvg(W, H, ab.defs, ab.body, prompt), kind: scene.abstract ? 'abstract' : 'unknown', subjects: [] };
  }

  const horizon = H * (scene.sea ? 0.62 : 0.68);
  defs += skyGradient('sky', mood.sky);
  body += `<rect width="${W}" height="${H}" fill="url(#sky)"/>`;

  // Stars
  if (scene.stars || night || mood.stars > 0) {
    const count = Math.round((night ? 160 : 70) * (W * H) / (1024 * 1024));
    for (let i = 0; i < count; i++) {
      const x = r() * W, y = r() * horizon * 0.85, s = 0.6 + r() * (night ? 2 : 1.4);
      body += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(s)}" fill="#fff" opacity="${f1(0.3 + r() * 0.7)}"/>`;
    }
  }
  // Sun / moon with glow
  const sunX = W * (0.25 + r() * 0.5);
  const lowSun = /sunset|sunrise|dusk|dawn|golden/.test(text);
  const bodyY = lowSun ? horizon - H * 0.07 : H * (0.16 + r() * 0.12);
  if (scene.sun && !night || (!scene.moon && !night && !scene.stars && mood.name.startsWith('day')) || lowSun) {
    defs += `<radialGradient id="sunGlow"><stop offset="0%" stop-color="${mood.sun}" stop-opacity="0.95"/><stop offset="35%" stop-color="${mood.sun}" stop-opacity="0.35"/><stop offset="100%" stop-color="${mood.sun}" stop-opacity="0"/></radialGradient>`;
    body += `<circle cx="${f1(sunX)}" cy="${f1(bodyY)}" r="${f1(W * 0.26)}" fill="url(#sunGlow)"/><circle cx="${f1(sunX)}" cy="${f1(bodyY)}" r="${f1(W * 0.055)}" fill="${mood.sun}"/>`;
  }
  if (scene.moon || night) {
    const mx = W * (0.2 + r() * 0.6), my = H * (0.14 + r() * 0.12);
    defs += `<radialGradient id="moonGlow"><stop offset="0%" stop-color="#f4f1d6" stop-opacity="0.6"/><stop offset="100%" stop-color="#f4f1d6" stop-opacity="0"/></radialGradient>`;
    body += `<circle cx="${f1(mx)}" cy="${f1(my)}" r="${f1(W * 0.14)}" fill="url(#moonGlow)"/><circle cx="${f1(mx)}" cy="${f1(my)}" r="${f1(W * 0.05)}" fill="#f4f1d6"/>` +
      `<circle cx="${f1(mx - W * 0.012)}" cy="${f1(my - W * 0.008)}" r="${f1(W * 0.009)}" fill="#dcd8b8" opacity="0.7"/><circle cx="${f1(mx + W * 0.014)}" cy="${f1(my + W * 0.013)}" r="${f1(W * 0.012)}" fill="#dcd8b8" opacity="0.6"/>`;
  }
  // Clouds
  if (scene.clouds || scene.rain || mood.name === 'storm' || (!scene.stars && !night && r() > 0.45)) {
    const cc = night ? '#4a5890' : mood.name === 'storm' ? '#8c97ab' : lowSun ? '#ffd0b0' : '#ffffff';
    const n = mood.name === 'storm' ? 7 : 3 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) body += drawCloud(r() * W, H * (0.08 + r() * 0.3), 70 + r() * 110, cc, f1(night ? 0.25 : 0.55 + r() * 0.35));
  }
  // Birds
  if (scene.birds) {
    for (let i = 0; i < 5 + Math.floor(r() * 4); i++) body += drawBird(W * (0.15 + r() * 0.7), H * (0.12 + r() * 0.28), 9 + r() * 14, night ? '#dfe3f5' : '#2b2d3a');
  }
  // Mountains (far, then near)
  if (scene.mountains || (!scene.city && !scene.sea && r() > 0.35)) {
    const far = mix(mood.sky[2], mood.ground, night ? 0.75 : 0.35), near = mix(mood.sky[1], mood.ground, night ? 0.9 : 0.6);
    body += `<path d="${mountainPath(r, W, horizon + 4, H * 0.14, H * 0.34, 9, 0.6)}" fill="${far}" opacity="0.9"/>`;
    body += `<path d="${mountainPath(r, W, horizon + 14, H * 0.1, H * 0.27, 7, 0.9)}" fill="${near}"/>`;
    if (/snow|winter|himalaya|alps|arctic|ice/.test(text)) {
      body += `<path d="${mountainPath(r, W, horizon - H * 0.12, 8, H * 0.1, 9, 0.5)}" fill="#ffffff" opacity="0.55"/>`;
    }
  }
  // City
  if (scene.city) {
    const c = night || mood.name === 'neon' ? mix('#0c1226', mood.sky[2], 0.2) : mix(mood.ground, mood.sky[1], 0.35);
    body += drawCity(r, W, horizon + 6, c, mood.name === 'neon' ? '#ff9ee8' : '#ffe9a0', night || lowSun || mood.name === 'neon');
  }
  // Water or ground
  if (scene.sea) {
    defs += skyGradient('sea', [lighten(mood.water, 0.12), darken(mood.water, 0.35)]);
    body += `<rect x="0" y="${f1(horizon)}" width="${W}" height="${f1(H - horizon)}" fill="url(#sea)"/>`;
    if (scene.sun || lowSun || night || scene.moon) { // light reflection
      const cx = night ? W * 0.5 : sunX;
      for (let i = 0; i < 14; i++) {
        const y = horizon + 10 + i * ((H - horizon) / 15), w = (30 + r() * 120) * (1 + i * 0.14);
        body += `<rect x="${f1(cx - w / 2)}" y="${f1(y)}" width="${f1(w)}" height="${f1(2 + i * 0.35)}" rx="2" fill="${night ? '#f4f1d6' : mood.sun}" opacity="${f1(0.55 - i * 0.03)}"/>`;
      }
    }
    for (let i = 0; i < 18; i++) {
      const y = horizon + 14 + r() * (H - horizon - 20), x = r() * W, w = 30 + r() * 90;
      body += `<path d="M${f1(x)} ${f1(y)} q${f1(w / 4)} -6 ${f1(w / 2)} 0 t${f1(w / 2)} 0" stroke="#ffffff" stroke-width="2" fill="none" opacity="0.28" stroke-linecap="round"/>`;
    }
    if (scene.boat) {
      const bx = W * (0.18 + r() * 0.6), by = horizon + (H - horizon) * 0.28;
      body += `<path d="M${f1(bx - 60)} ${f1(by)} L${f1(bx + 60)} ${f1(by)} L${f1(bx + 42)} ${f1(by + 22)} L${f1(bx - 42)} ${f1(by + 22)} Z" fill="${night ? '#2a2f55' : '#7a3b24'}"/>` +
        `<rect x="${f1(bx - 2)}" y="${f1(by - 90)}" width="4" height="90" fill="${night ? '#2a2f55' : '#4a2a1a'}"/>` +
        `<polygon points="${f1(bx + 4)},${f1(by - 86)} ${f1(bx + 4)},${f1(by - 8)} ${f1(bx + 56)},${f1(by - 8)}" fill="${night ? '#cfd3ee' : '#ffffff'}"/>` +
        `<polygon points="${f1(bx - 6)},${f1(by - 76)} ${f1(bx - 6)},${f1(by - 8)} ${f1(bx - 42)},${f1(by - 8)}" fill="${night ? '#aab0d8' : '#f4d6a0'}"/>`;
    }
  } else {
    defs += skyGradient('ground', [lighten(mood.ground, 0.06), darken(mood.ground, 0.4)]);
    body += `<rect x="0" y="${f1(horizon)}" width="${W}" height="${f1(H - horizon)}" fill="url(#ground)"/>`;
    // rolling hill
    body += `<path d="M0 ${f1(horizon + 20)} Q${f1(W * 0.25)} ${f1(horizon - 36)} ${f1(W * 0.55)} ${f1(horizon + 14)} T${W} ${f1(horizon + 6)} V${H} H0 Z" fill="${lighten(mood.ground, 0.05)}"/>`;
  }
  // Trees
  if (scene.trees || scene.palm) {
    const count = scene.trees ? 9 + Math.floor(r() * 6) : 3;
    const leaf = mood.name === 'autumn' ? '#d9772b' : mood.name === 'winter' ? '#cfe3e8' : night ? '#14402f' : '#2f8f4d';
    const shade = darken(leaf, 0.25), trunk = night ? '#1a1410' : '#5a3a22';
    const pine = /pine|forest|winter|snow|arctic|woods/.test(text);
    const trees = [];
    for (let i = 0; i < count; i++) trees.push({ x: r() * W, y: horizon + (scene.sea ? 6 : 24) + r() * (H - horizon) * 0.5, h: 110 + r() * 190 });
    trees.sort((a, b) => a.y - b.y).forEach(t => {
      const sc = 0.55 + (t.y - horizon) / (H - horizon);
      body += scene.palm ? drawPalm(t.x, t.y, t.h * sc, leaf, trunk, r) : pine ? drawPine(t.x, t.y, t.h * sc, leaf, shade) : drawRoundTree(t.x, t.y, t.h * sc, leaf, trunk);
    });
  }
  // House
  if (scene.house) {
    const hs = 120 + r() * 50, hx = W * (0.15 + r() * 0.55), hy = horizon + (H - horizon) * 0.3;
    body += drawHouse(hx, hy, hs, night ? '#4a4660' : '#f1dfc0', night ? '#3a2430' : '#b5472f', night ? '#ffd773' : '#9fd0ee');
    if (night) body += `<circle cx="${f1(hx + hs * 0.22)}" cy="${f1(hy - hs * 0.32)}" r="${f1(hs * 0.3)}" fill="#ffd773" opacity="0.15"/>`;
  }
  // Flowers
  if (scene.flowers) {
    const cols = userColors.length ? userColors : ['#ee6fa3', '#f4cf3b', '#ffffff', '#b9a4f0'];
    for (let i = 0; i < 22; i++) {
      const y = horizon + (H - horizon) * (0.45 + r() * 0.5);
      body += drawFlower(r() * W, y, 8 + (y - horizon) / (H - horizon) * 16, cols[Math.floor(r() * cols.length)], '#f4cf3b');
    }
  }
  // Weather
  if (scene.rain) {
    for (let i = 0; i < 160; i++) {
      const x = r() * W, y = r() * H, l = 14 + r() * 22;
      body += `<line x1="${f1(x)}" y1="${f1(y)}" x2="${f1(x - 5)}" y2="${f1(y + l)}" stroke="#cfe0f5" stroke-width="1.4" opacity="0.4"/>`;
    }
  }
  if (scene.snow) {
    for (let i = 0; i < 140; i++) body += `<circle cx="${f1(r() * W)}" cy="${f1(r() * H)}" r="${f1(1.5 + r() * 3.5)}" fill="#ffffff" opacity="${f1(0.4 + r() * 0.5)}"/>`;
  }
  // Soft vignette for depth
  defs += `<radialGradient id="vig" cx="50%" cy="50%" r="75%"><stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="${night ? 0.45 : 0.28}"/></radialGradient>`;
  body += `<rect width="${W}" height="${H}" fill="url(#vig)"/>`;
  return { svg: wrapSvg(W, H, defs, body, prompt), kind: anyScene ? 'scene' : 'unknown', subjects: [] };
}
function createImageSvg(userPrompt) { return buildImage(userPrompt).svg; }
function wrapSvg(W, H, defs, body, prompt) {
  const title = String(prompt || 'Generated image').replace(/[<>&"']/g, ' ').slice(0, 120);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${title}"><title>${title}</title><defs>${defs}</defs>${body}</svg>`;
}

// ===================================================================================================
// CODER - template-based code writer and quick code reviewer
// ===================================================================================================
const LANGS = [
  { id: 'python', ext: 'py', re: /\b(python|py|python3|flask|django|pandas)\b/, fence: 'python' },
  { id: 'javascript', ext: 'js', re: /\b(javascript|js|node(?:\.?js)?|express)\b/, fence: 'javascript' },
  { id: 'typescript', ext: 'ts', re: /\b(typescript|ts)\b/, fence: 'typescript' },
  { id: 'java', ext: 'java', re: /\bjava\b/, fence: 'java' },
  { id: 'cpp', ext: 'cpp', re: /(?:\bc\+\+|\bcpp\b)/, fence: 'cpp' },
  { id: 'c', ext: 'c', re: /(?:\bin c\b|\bc language\b|\bc program\b|\bc code\b|\bansi c\b)/, fence: 'c' },
  { id: 'go', ext: 'go', re: /\b(golang|go language|in go)\b/, fence: 'go' },
  { id: 'rust', ext: 'rs', re: /\brust\b/, fence: 'rust' },
  { id: 'php', ext: 'php', re: /\bphp\b/, fence: 'php' },
  { id: 'bash', ext: 'sh', re: /\b(bash|shell|sh script)\b/, fence: 'bash' },
  { id: 'sql', ext: 'sql', re: /\bsql\b/, fence: 'sql' },
  { id: 'html', ext: 'html', re: /\b(html|webpage|web page|website|landing page|css)\b/, fence: 'html' }
];
const langById = Object.fromEntries(LANGS.map(l => [l.id, l]));

// Each task: keyword test + implementations by language. "web" tasks are single self-contained HTML files.
const TASKS = [
  {
    id: 'hello', title: 'Hello, World', test: /\bhello[ ,-]*world\b|\bprint hello\b/,
    impl: {
      python: ['hello.py', 'print("Hello, World!")\n'],
      javascript: ['hello.js', 'console.log("Hello, World!");\n'],
      typescript: ['hello.ts', 'const message: string = "Hello, World!";\nconsole.log(message);\n'],
      java: ['Main.java', 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello, World!");\n    }\n}\n'],
      cpp: ['hello.cpp', '#include <iostream>\n\nint main() {\n    std::cout << "Hello, World!" << std::endl;\n    return 0;\n}\n'],
      c: ['hello.c', '#include <stdio.h>\n\nint main(void) {\n    printf("Hello, World!\\n");\n    return 0;\n}\n'],
      go: ['main.go', 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello, World!")\n}\n'],
      rust: ['main.rs', 'fn main() {\n    println!("Hello, World!");\n}\n'],
      php: ['hello.php', '<?php\necho "Hello, World!\\n";\n'],
      bash: ['hello.sh', '#!/usr/bin/env bash\necho "Hello, World!"\n'],
      sql: ['hello.sql', "SELECT 'Hello, World!' AS greeting;\n"],
      html: ['index.html', '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>Hello</title>\n</head>\n<body>\n  <h1>Hello, World!</h1>\n</body>\n</html>\n']
    },
    run: { python: 'python hello.py', javascript: 'node hello.js', typescript: 'npx tsx hello.ts', java: 'javac Main.java && java Main', cpp: 'g++ hello.cpp -o hello && ./hello', c: 'gcc hello.c -o hello && ./hello', go: 'go run main.go', rust: 'rustc main.rs && ./main', php: 'php hello.php', bash: 'bash hello.sh' }
  },
  {
    id: 'fizzbuzz', title: 'FizzBuzz', test: /fizz\s*buzz/,
    impl: {
      python: ['fizzbuzz.py', 'def fizzbuzz(n):\n    for i in range(1, n + 1):\n        if i % 15 == 0:\n            print("FizzBuzz")\n        elif i % 3 == 0:\n            print("Fizz")\n        elif i % 5 == 0:\n            print("Buzz")\n        else:\n            print(i)\n\n\nif __name__ == "__main__":\n    fizzbuzz(100)\n'],
      javascript: ['fizzbuzz.js', 'function fizzbuzz(n) {\n  for (let i = 1; i <= n; i++) {\n    if (i % 15 === 0) console.log("FizzBuzz");\n    else if (i % 3 === 0) console.log("Fizz");\n    else if (i % 5 === 0) console.log("Buzz");\n    else console.log(i);\n  }\n}\n\nfizzbuzz(100);\n'],
      java: ['FizzBuzz.java', 'public class FizzBuzz {\n    public static void main(String[] args) {\n        for (int i = 1; i <= 100; i++) {\n            if (i % 15 == 0) System.out.println("FizzBuzz");\n            else if (i % 3 == 0) System.out.println("Fizz");\n            else if (i % 5 == 0) System.out.println("Buzz");\n            else System.out.println(i);\n        }\n    }\n}\n'],
      c: ['fizzbuzz.c', '#include <stdio.h>\n\nint main(void) {\n    for (int i = 1; i <= 100; i++) {\n        if (i % 15 == 0) printf("FizzBuzz\\n");\n        else if (i % 3 == 0) printf("Fizz\\n");\n        else if (i % 5 == 0) printf("Buzz\\n");\n        else printf("%d\\n", i);\n    }\n    return 0;\n}\n'],
      cpp: ['fizzbuzz.cpp', '#include <iostream>\n\nint main() {\n    for (int i = 1; i <= 100; ++i) {\n        if (i % 15 == 0) std::cout << "FizzBuzz\\n";\n        else if (i % 3 == 0) std::cout << "Fizz\\n";\n        else if (i % 5 == 0) std::cout << "Buzz\\n";\n        else std::cout << i << "\\n";\n    }\n}\n'],
      go: ['main.go', 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfor i := 1; i <= 100; i++ {\n\t\tswitch {\n\t\tcase i%15 == 0:\n\t\t\tfmt.Println("FizzBuzz")\n\t\tcase i%3 == 0:\n\t\t\tfmt.Println("Fizz")\n\t\tcase i%5 == 0:\n\t\t\tfmt.Println("Buzz")\n\t\tdefault:\n\t\t\tfmt.Println(i)\n\t\t}\n\t}\n}\n'],
      rust: ['main.rs', 'fn main() {\n    for i in 1..=100 {\n        match (i % 3, i % 5) {\n            (0, 0) => println!("FizzBuzz"),\n            (0, _) => println!("Fizz"),\n            (_, 0) => println!("Buzz"),\n            _ => println!("{}", i),\n        }\n    }\n}\n']
    }
  },
  {
    id: 'factorial', title: 'Factorial', test: /\bfactorial\b/,
    impl: {
      python: ['factorial.py', 'def factorial(n):\n    """Return n! for a non-negative integer n."""\n    if n < 0:\n        raise ValueError("factorial is not defined for negative numbers")\n    result = 1\n    for i in range(2, n + 1):\n        result *= i\n    return result\n\n\nif __name__ == "__main__":\n    n = int(input("Enter a non-negative integer: "))\n    print(f"{n}! = {factorial(n)}")\n'],
      javascript: ['factorial.js', 'function factorial(n) {\n  if (!Number.isInteger(n) || n < 0) throw new RangeError("n must be a non-negative integer");\n  let result = 1n; // BigInt so large values stay exact\n  for (let i = 2n; i <= BigInt(n); i++) result *= i;\n  return result;\n}\n\nconst n = Number(process.argv[2] ?? 10);\nconsole.log(`${n}! = ${factorial(n)}`);\n'],
      java: ['Factorial.java', 'import java.math.BigInteger;\n\npublic class Factorial {\n    static BigInteger factorial(int n) {\n        if (n < 0) throw new IllegalArgumentException("n must be non-negative");\n        BigInteger result = BigInteger.ONE;\n        for (int i = 2; i <= n; i++) result = result.multiply(BigInteger.valueOf(i));\n        return result;\n    }\n\n    public static void main(String[] args) {\n        int n = args.length > 0 ? Integer.parseInt(args[0]) : 10;\n        System.out.println(n + "! = " + factorial(n));\n    }\n}\n'],
      c: ['factorial.c', '#include <stdio.h>\n\nunsigned long long factorial(int n) {\n    unsigned long long result = 1;\n    for (int i = 2; i <= n; i++) result *= i;\n    return result;\n}\n\nint main(void) {\n    int n;\n    printf("Enter a number (0-20): ");\n    if (scanf("%d", &n) != 1 || n < 0 || n > 20) {\n        printf("Please enter a number between 0 and 20.\\n");\n        return 1;\n    }\n    printf("%d! = %llu\\n", n, factorial(n));\n    return 0;\n}\n']
    }
  },
  {
    id: 'fibonacci', title: 'Fibonacci sequence', test: /fibonacci|fibo\b/,
    impl: {
      python: ['fibonacci.py', 'def fibonacci(count):\n    """Return the first `count` Fibonacci numbers."""\n    sequence = []\n    a, b = 0, 1\n    for _ in range(count):\n        sequence.append(a)\n        a, b = b, a + b\n    return sequence\n\n\nif __name__ == "__main__":\n    n = int(input("How many numbers? "))\n    print(fibonacci(n))\n'],
      javascript: ['fibonacci.js', 'function fibonacci(count) {\n  const sequence = [];\n  let [a, b] = [0n, 1n];\n  for (let i = 0; i < count; i++) {\n    sequence.push(a);\n    [a, b] = [b, a + b];\n  }\n  return sequence;\n}\n\nconst count = Number(process.argv[2] ?? 15);\nconsole.log(fibonacci(count).join(", "));\n'],
      java: ['Fibonacci.java', 'public class Fibonacci {\n    public static void main(String[] args) {\n        int count = args.length > 0 ? Integer.parseInt(args[0]) : 15;\n        long a = 0, b = 1;\n        for (int i = 0; i < count; i++) {\n            System.out.print(a + (i < count - 1 ? ", " : "\\n"));\n            long next = a + b;\n            a = b;\n            b = next;\n        }\n    }\n}\n'],
      c: ['fibonacci.c', '#include <stdio.h>\n\nint main(void) {\n    int count;\n    printf("How many numbers? ");\n    if (scanf("%d", &count) != 1 || count < 1) return 1;\n    unsigned long long a = 0, b = 1;\n    for (int i = 0; i < count; i++) {\n        printf("%llu%s", a, i < count - 1 ? ", " : "\\n");\n        unsigned long long next = a + b;\n        a = b;\n        b = next;\n    }\n    return 0;\n}\n']
    }
  },
  {
    id: 'prime', title: 'Prime numbers', test: /\bprime\b/,
    impl: {
      python: ['primes.py', 'import math\n\n\ndef is_prime(n):\n    if n < 2:\n        return False\n    if n % 2 == 0:\n        return n == 2\n    for d in range(3, math.isqrt(n) + 1, 2):\n        if n % d == 0:\n            return False\n    return True\n\n\ndef primes_up_to(limit):\n    """Sieve of Eratosthenes."""\n    sieve = [True] * (limit + 1)\n    sieve[:2] = [False, False]\n    for i in range(2, math.isqrt(limit) + 1):\n        if sieve[i]:\n            sieve[i * i::i] = [False] * len(sieve[i * i::i])\n    return [i for i, ok in enumerate(sieve) if ok]\n\n\nif __name__ == "__main__":\n    n = int(input("Enter a number: "))\n    print(f"{n} is {\'prime\' if is_prime(n) else \'not prime\'}")\n    print("Primes up to 100:", primes_up_to(100))\n'],
      javascript: ['primes.js', 'function isPrime(n) {\n  if (n < 2) return false;\n  if (n % 2 === 0) return n === 2;\n  for (let d = 3; d * d <= n; d += 2) if (n % d === 0) return false;\n  return true;\n}\n\nfunction primesUpTo(limit) {\n  const sieve = new Array(limit + 1).fill(true);\n  sieve[0] = sieve[1] = false;\n  for (let i = 2; i * i <= limit; i++) {\n    if (sieve[i]) for (let j = i * i; j <= limit; j += i) sieve[j] = false;\n  }\n  return sieve.map((ok, i) => (ok ? i : null)).filter(x => x !== null);\n}\n\nconst n = Number(process.argv[2] ?? 97);\nconsole.log(`${n} is ${isPrime(n) ? "prime" : "not prime"}`);\nconsole.log("Primes up to 100:", primesUpTo(100).join(", "));\n']
    }
  },
  {
    id: 'palindrome', title: 'Palindrome check', test: /palindrome/,
    impl: {
      python: ['palindrome.py', 'import re\n\n\ndef is_palindrome(text):\n    cleaned = re.sub(r"[^a-z0-9]", "", text.lower())\n    return cleaned == cleaned[::-1]\n\n\nif __name__ == "__main__":\n    text = input("Enter text: ")\n    print("Palindrome!" if is_palindrome(text) else "Not a palindrome.")\n'],
      javascript: ['palindrome.js', 'function isPalindrome(text) {\n  const cleaned = text.toLowerCase().replace(/[^a-z0-9]/g, "");\n  return cleaned === [...cleaned].reverse().join("");\n}\n\nconst text = process.argv.slice(2).join(" ") || "A man, a plan, a canal: Panama";\nconsole.log(isPalindrome(text) ? "Palindrome!" : "Not a palindrome.");\n']
    }
  },
  {
    id: 'reverse', title: 'Reverse a string', test: /reverse (a |the )?(string|text|word|sentence)|string reversal/,
    impl: {
      python: ['reverse.py', 'def reverse_string(text):\n    return text[::-1]\n\n\ndef reverse_words(text):\n    return " ".join(reversed(text.split()))\n\n\nif __name__ == "__main__":\n    text = input("Enter text: ")\n    print("Reversed:", reverse_string(text))\n    print("Words reversed:", reverse_words(text))\n'],
      javascript: ['reverse.js', 'const reverseString = text => [...text].reverse().join("");\nconst reverseWords = text => text.split(/\\s+/).reverse().join(" ");\n\nconst text = process.argv.slice(2).join(" ") || "Hello Saarthi";\nconsole.log("Reversed:", reverseString(text));\nconsole.log("Words reversed:", reverseWords(text));\n']
    }
  },
  {
    id: 'sort', title: 'Sorting algorithms', test: /\b(bubble|selection|insertion|merge|quick)\s*sort\b|\bsorting\b|\bsort (a |an |the )?(list|array|numbers)/,
    impl: {
      python: ['sorting.py', 'def bubble_sort(items):\n    items = list(items)\n    for i in range(len(items)):\n        swapped = False\n        for j in range(len(items) - i - 1):\n            if items[j] > items[j + 1]:\n                items[j], items[j + 1] = items[j + 1], items[j]\n                swapped = True\n        if not swapped:\n            break\n    return items\n\n\ndef merge_sort(items):\n    if len(items) <= 1:\n        return list(items)\n    mid = len(items) // 2\n    left, right = merge_sort(items[:mid]), merge_sort(items[mid:])\n    merged, i, j = [], 0, 0\n    while i < len(left) and j < len(right):\n        if left[i] <= right[j]:\n            merged.append(left[i]); i += 1\n        else:\n            merged.append(right[j]); j += 1\n    return merged + left[i:] + right[j:]\n\n\ndef quick_sort(items):\n    if len(items) <= 1:\n        return list(items)\n    pivot, rest = items[len(items) // 2], list(items)\n    rest.pop(len(items) // 2)\n    return quick_sort([x for x in rest if x < pivot]) + [pivot] + quick_sort([x for x in rest if x >= pivot])\n\n\nif __name__ == "__main__":\n    data = [64, 34, 25, 12, 22, 11, 90]\n    print("Bubble:", bubble_sort(data))\n    print("Merge: ", merge_sort(data))\n    print("Quick: ", quick_sort(data))\n'],
      javascript: ['sorting.js', 'function bubbleSort(items) {\n  const a = [...items];\n  for (let i = 0; i < a.length; i++) {\n    let swapped = false;\n    for (let j = 0; j < a.length - i - 1; j++) {\n      if (a[j] > a[j + 1]) { [a[j], a[j + 1]] = [a[j + 1], a[j]]; swapped = true; }\n    }\n    if (!swapped) break;\n  }\n  return a;\n}\n\nfunction mergeSort(a) {\n  if (a.length <= 1) return [...a];\n  const mid = Math.floor(a.length / 2);\n  const left = mergeSort(a.slice(0, mid)), right = mergeSort(a.slice(mid));\n  const out = [];\n  let i = 0, j = 0;\n  while (i < left.length && j < right.length) out.push(left[i] <= right[j] ? left[i++] : right[j++]);\n  return out.concat(left.slice(i), right.slice(j));\n}\n\nfunction quickSort(a) {\n  if (a.length <= 1) return [...a];\n  const pivot = a[Math.floor(a.length / 2)];\n  const rest = a.filter((_, i) => i !== Math.floor(a.length / 2));\n  return [...quickSort(rest.filter(x => x < pivot)), pivot, ...quickSort(rest.filter(x => x >= pivot))];\n}\n\nconst data = [64, 34, 25, 12, 22, 11, 90];\nconsole.log("Bubble:", bubbleSort(data));\nconsole.log("Merge: ", mergeSort(data));\nconsole.log("Quick: ", quickSort(data));\n']
    }
  },
  {
    id: 'binsearch', title: 'Binary search', test: /binary search/,
    impl: {
      python: ['binary_search.py', 'def binary_search(sorted_items, target):\n    """Return the index of target, or -1 if it is not present."""\n    lo, hi = 0, len(sorted_items) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if sorted_items[mid] == target:\n            return mid\n        if sorted_items[mid] < target:\n            lo = mid + 1\n        else:\n            hi = mid - 1\n    return -1\n\n\nif __name__ == "__main__":\n    data = [1, 3, 5, 7, 9, 11, 13]\n    print(binary_search(data, 7))   # 3\n    print(binary_search(data, 4))   # -1\n'],
      javascript: ['binarySearch.js', 'function binarySearch(sortedItems, target) {\n  let lo = 0, hi = sortedItems.length - 1;\n  while (lo <= hi) {\n    const mid = Math.floor((lo + hi) / 2);\n    if (sortedItems[mid] === target) return mid;\n    if (sortedItems[mid] < target) lo = mid + 1;\n    else hi = mid - 1;\n  }\n  return -1;\n}\n\nconst data = [1, 3, 5, 7, 9, 11, 13];\nconsole.log(binarySearch(data, 7)); // 3\nconsole.log(binarySearch(data, 4)); // -1\n']
    }
  },
  {
    id: 'wordcount', title: 'Word counter', test: /word (count|frequency|counter)|count (the )?words|word frequenc/,
    impl: {
      python: ['wordcount.py', 'import re\nimport sys\nfrom collections import Counter\n\n\ndef word_frequencies(text):\n    return Counter(re.findall(r"[\\w\']+", text.lower()))\n\n\nif __name__ == "__main__":\n    path = sys.argv[1] if len(sys.argv) > 1 else None\n    if path:\n        with open(path, encoding="utf-8") as handle:\n            text = handle.read()\n    else:\n        text = sys.stdin.read()\n    counts = word_frequencies(text)\n    print(f"Total words: {sum(counts.values())}   Unique words: {len(counts)}")\n    for word, n in counts.most_common(10):\n        print(f"{n:>5}  {word}")\n'],
      javascript: ['wordcount.js', 'const fs = require("fs");\n\nfunction wordFrequencies(text) {\n  const counts = new Map();\n  for (const w of text.toLowerCase().match(/[\\p{L}\\p{N}\']+/gu) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);\n  return counts;\n}\n\nconst path = process.argv[2];\nconst text = path ? fs.readFileSync(path, "utf8") : fs.readFileSync(0, "utf8");\nconst counts = wordFrequencies(text);\nconsole.log(`Total words: ${[...counts.values()].reduce((a, b) => a + b, 0)}   Unique words: ${counts.size}`);\nfor (const [word, n] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(String(n).padStart(5), word);\n']
    }
  },
  {
    id: 'rename', title: 'Bulk file renamer', test: /renam(e|ing).{0,25}files?|files?.{0,25}renam|bulk rename|batch rename/,
    impl: {
      python: ['rename_files.py', '"""Rename every file in a folder to a numbered pattern, e.g. photo_001.jpg.\n\nUsage:\n    python rename_files.py <folder> <prefix> [--dry-run]\n"""\nimport argparse\nimport os\n\n\ndef main():\n    parser = argparse.ArgumentParser(description="Bulk rename files in a folder")\n    parser.add_argument("folder", help="folder that contains the files")\n    parser.add_argument("prefix", help="new name prefix, e.g. photo")\n    parser.add_argument("--dry-run", action="store_true", help="only show what would change")\n    args = parser.parse_args()\n\n    files = sorted(f for f in os.listdir(args.folder) if os.path.isfile(os.path.join(args.folder, f)))\n    width = max(3, len(str(len(files))))\n    for index, name in enumerate(files, start=1):\n        extension = os.path.splitext(name)[1]\n        new_name = f"{args.prefix}_{index:0{width}d}{extension}"\n        source, target = os.path.join(args.folder, name), os.path.join(args.folder, new_name)\n        if os.path.exists(target) and source != target:\n            print(f"SKIP  {name} -> {new_name} (target already exists)")\n            continue\n        print(f"{\'WOULD RENAME\' if args.dry_run else \'RENAME\'}  {name} -> {new_name}")\n        if not args.dry_run:\n            os.rename(source, target)\n\n\nif __name__ == "__main__":\n    main()\n'],
      javascript: ['renameFiles.js', '// Usage: node renameFiles.js <folder> <prefix> [--dry-run]\nconst fs = require("fs");\nconst path = require("path");\n\nconst [folder, prefix, flag] = process.argv.slice(2);\nif (!folder || !prefix) {\n  console.error("Usage: node renameFiles.js <folder> <prefix> [--dry-run]");\n  process.exit(1);\n}\nconst dry = flag === "--dry-run";\nconst files = fs.readdirSync(folder).filter(f => fs.statSync(path.join(folder, f)).isFile()).sort();\nconst width = Math.max(3, String(files.length).length);\n\nfiles.forEach((name, i) => {\n  const next = `${prefix}_${String(i + 1).padStart(width, "0")}${path.extname(name)}`;\n  const from = path.join(folder, name), to = path.join(folder, next);\n  if (fs.existsSync(to) && from !== to) return console.log(`SKIP  ${name} -> ${next} (target exists)`);\n  console.log(`${dry ? "WOULD RENAME" : "RENAME"}  ${name} -> ${next}`);\n  if (!dry) fs.renameSync(from, to);\n});\n']
    }
  },
  {
    id: 'passgen', title: 'Password generator', test: /password (generator|maker|creator)|generate (a )?(random )?password/,
    impl: {
      python: ['password_generator.py', 'import secrets\nimport string\n\n\ndef generate_password(length=16, symbols=True):\n    alphabet = string.ascii_letters + string.digits + (string.punctuation if symbols else "")\n    while True:\n        password = "".join(secrets.choice(alphabet) for _ in range(length))\n        # make sure every character type is really present\n        if (any(c.islower() for c in password) and any(c.isupper() for c in password)\n                and any(c.isdigit() for c in password)\n                and (not symbols or any(c in string.punctuation for c in password))):\n            return password\n\n\nif __name__ == "__main__":\n    length = int(input("Password length (min 8): ") or 16)\n    print(generate_password(max(8, length)))\n'],
      javascript: ['passwordGenerator.js', 'const crypto = require("crypto");\n\nfunction generatePassword(length = 16, symbols = true) {\n  const sets = ["abcdefghijklmnopqrstuvwxyz", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "0123456789"];\n  if (symbols) sets.push("!@#$%^&*()-_=+[]{};:,.?");\n  const all = sets.join("");\n  const chars = sets.map(s => s[crypto.randomInt(s.length)]); // one of each type\n  while (chars.length < length) chars.push(all[crypto.randomInt(all.length)]);\n  for (let i = chars.length - 1; i > 0; i--) { // shuffle\n    const j = crypto.randomInt(i + 1);\n    [chars[i], chars[j]] = [chars[j], chars[i]];\n  }\n  return chars.join("");\n}\n\nconsole.log(generatePassword(Math.max(8, Number(process.argv[2]) || 16)));\n']
    }
  },
  {
    id: 'guess', title: 'Number guessing game', test: /guess(ing)? (the |a )?(number|game)|number guessing/,
    impl: {
      python: ['guess_the_number.py', 'import random\n\n\ndef play(low=1, high=100):\n    secret = random.randint(low, high)\n    attempts = 0\n    print(f"I\'m thinking of a number between {low} and {high}.")\n    while True:\n        raw = input("Your guess: ").strip()\n        if not raw.lstrip("-").isdigit():\n            print("Please type a whole number.")\n            continue\n        attempts += 1\n        guess = int(raw)\n        if guess < secret:\n            print("Too low!")\n        elif guess > secret:\n            print("Too high!")\n        else:\n            print(f"Correct! You got it in {attempts} attempts.")\n            return\n\n\nif __name__ == "__main__":\n    play()\n'],
      javascript: ['guess.js', 'const readline = require("readline");\n\nconst low = 1, high = 100;\nconst secret = Math.floor(Math.random() * (high - low + 1)) + low;\nlet attempts = 0;\nconst rl = readline.createInterface({ input: process.stdin, output: process.stdout });\n\nconsole.log(`I\'m thinking of a number between ${low} and ${high}.`);\nfunction ask() {\n  rl.question("Your guess: ", answer => {\n    const guess = Number(answer);\n    if (!Number.isInteger(guess)) { console.log("Please type a whole number."); return ask(); }\n    attempts++;\n    if (guess < secret) console.log("Too low!");\n    else if (guess > secret) console.log("Too high!");\n    else { console.log(`Correct! You got it in ${attempts} attempts.`); return rl.close(); }\n    ask();\n  });\n}\nask();\n']
    }
  },
  {
    id: 'rps', title: 'Rock Paper Scissors', test: /rock[ ,-]*paper[ ,-]*scissors/,
    impl: {
      python: ['rock_paper_scissors.py', 'import random\n\nCHOICES = ["rock", "paper", "scissors"]\nBEATS = {"rock": "scissors", "paper": "rock", "scissors": "paper"}\n\n\ndef play():\n    score = {"you": 0, "computer": 0}\n    while True:\n        mine = input("rock, paper, scissors (or q to quit): ").strip().lower()\n        if mine == "q":\n            break\n        if mine not in CHOICES:\n            print("Please pick rock, paper or scissors.")\n            continue\n        theirs = random.choice(CHOICES)\n        print(f"Computer chose {theirs}.")\n        if mine == theirs:\n            print("It\'s a tie.")\n        elif BEATS[mine] == theirs:\n            score["you"] += 1\n            print("You win this round!")\n        else:\n            score["computer"] += 1\n            print("Computer wins this round.")\n        print(f"Score - you: {score[\'you\']}  computer: {score[\'computer\']}")\n\n\nif __name__ == "__main__":\n    play()\n']
    }
  },
  {
    id: 'api', title: 'Simple REST API server', test: /\b(rest(ful)? )?api (server|endpoint)|\bexpress (server|app)|http server|web server|backend server|\bcrud api\b/,
    impl: {
      javascript: ['server.js', '// A small REST API with no dependencies. Run: node server.js\nconst http = require("http");\n\nlet nextId = 3;\nconst items = [{ id: 1, name: "First item" }, { id: 2, name: "Second item" }];\n\nfunction send(res, status, data) {\n  res.writeHead(status, { "Content-Type": "application/json" });\n  res.end(JSON.stringify(data));\n}\nfunction readJson(req) {\n  return new Promise((resolve, reject) => {\n    let raw = "";\n    req.on("data", c => { raw += c; if (raw.length > 1e6) req.destroy(); });\n    req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); } });\n  });\n}\n\nconst server = http.createServer(async (req, res) => {\n  const url = new URL(req.url, "http://localhost");\n  const match = url.pathname.match(/^\\/items(?:\\/(\\d+))?$/);\n  if (!match) return send(res, 404, { error: "Not found" });\n  const id = match[1] ? Number(match[1]) : null;\n  try {\n    if (req.method === "GET" && id === null) return send(res, 200, items);\n    if (req.method === "GET") {\n      const item = items.find(i => i.id === id);\n      return item ? send(res, 200, item) : send(res, 404, { error: "Item not found" });\n    }\n    if (req.method === "POST" && id === null) {\n      const body = await readJson(req);\n      if (!body.name) return send(res, 400, { error: "name is required" });\n      const item = { id: nextId++, name: String(body.name) };\n      items.push(item);\n      return send(res, 201, item);\n    }\n    if (req.method === "PUT" && id !== null) {\n      const item = items.find(i => i.id === id);\n      if (!item) return send(res, 404, { error: "Item not found" });\n      const body = await readJson(req);\n      if (body.name) item.name = String(body.name);\n      return send(res, 200, item);\n    }\n    if (req.method === "DELETE" && id !== null) {\n      const index = items.findIndex(i => i.id === id);\n      if (index < 0) return send(res, 404, { error: "Item not found" });\n      return send(res, 200, items.splice(index, 1)[0]);\n    }\n    send(res, 405, { error: "Method not allowed" });\n  } catch (e) {\n    send(res, 400, { error: "Invalid JSON body" });\n  }\n});\n\nserver.listen(3000, () => console.log("API running at http://localhost:3000/items"));\n'],
      python: ['app.py', '# pip install flask    then run: python app.py\nfrom flask import Flask, jsonify, request, abort\n\napp = Flask(__name__)\nitems = [{"id": 1, "name": "First item"}, {"id": 2, "name": "Second item"}]\n\n\ndef find(item_id):\n    return next((i for i in items if i["id"] == item_id), None)\n\n\n@app.get("/items")\ndef list_items():\n    return jsonify(items)\n\n\n@app.get("/items/<int:item_id>")\ndef get_item(item_id):\n    item = find(item_id)\n    if item is None:\n        abort(404)\n    return jsonify(item)\n\n\n@app.post("/items")\ndef create_item():\n    data = request.get_json(silent=True) or {}\n    if not data.get("name"):\n        abort(400, "name is required")\n    item = {"id": max((i["id"] for i in items), default=0) + 1, "name": str(data["name"])}\n    items.append(item)\n    return jsonify(item), 201\n\n\n@app.delete("/items/<int:item_id>")\ndef delete_item(item_id):\n    item = find(item_id)\n    if item is None:\n        abort(404)\n    items.remove(item)\n    return jsonify(item)\n\n\nif __name__ == "__main__":\n    app.run(debug=True, port=3000)\n']
    }
  }
];

// Single-file web pages. Used whenever the request is for a web app / page of one of these kinds.
const WEB_BASE_STYLE = ':root{--bg:#f6f7f9;--card:#fff;--tx:#161a23;--mu:#6b7280;--bd:#dfe2e9;--ac:#e8871e}\n@media(prefers-color-scheme:dark){:root{--bg:#13151a;--card:#1b1e25;--tx:#e9ebf0;--mu:#8b92a0;--bd:#2a2e38}}\n*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--tx);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}\n.card{width:100%;max-width:420px;background:var(--card);border:1px solid var(--bd);border-radius:18px;padding:24px;box-shadow:0 10px 30px rgba(0,0,0,.08)}\nh1{margin:0 0 16px;font-size:24px}button{cursor:pointer;border:0;border-radius:10px;padding:10px 14px;background:var(--ac);color:#1f1e1d;font:inherit;font-weight:600}button:hover{filter:brightness(1.06)}\ninput{width:100%;padding:10px 12px;border:1px solid var(--bd);border-radius:10px;background:var(--bg);color:var(--tx);font:inherit}';
function htmlPage(title, style, body, script) {
  return `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${title}</title>\n<style>\n${WEB_BASE_STYLE}\n${style}\n</style>\n</head>\n<body>\n${body}\n<script>\n${script}\n</script>\n</body>\n</html>\n`;
}
const WEB_TASKS = [
  {
    id: 'todo', title: 'To-do list app', test: /to[- ]?do|task (list|manager|app)|checklist app/,
    build: () => ['todo.html', htmlPage('To-do list',
      '.row{display:flex;gap:8px;margin-bottom:14px}ul{list-style:none;margin:0;padding:0}li{display:flex;align-items:center;gap:10px;padding:10px 4px;border-bottom:1px solid var(--bd)}li span{flex:1}li.done span{text-decoration:line-through;color:var(--mu)}li button{background:none;color:var(--mu);padding:2px 8px}.count{margin-top:12px;color:var(--mu);font-size:14px}',
      '<div class="card">\n  <h1>To-do list</h1>\n  <form class="row" id="form">\n    <input id="text" placeholder="Add a task…" maxlength="120" autocomplete="off" required>\n    <button>Add</button>\n  </form>\n  <ul id="list"></ul>\n  <div class="count" id="count"></div>\n</div>',
      'let tasks = [];\ntry { tasks = JSON.parse(localStorage.getItem("tasks") || "[]"); } catch (_) {}\nconst list = document.getElementById("list"), count = document.getElementById("count");\n\nfunction save() { try { localStorage.setItem("tasks", JSON.stringify(tasks)); } catch (_) {} }\nfunction render() {\n  list.innerHTML = "";\n  tasks.forEach((t, i) => {\n    const li = document.createElement("li");\n    li.className = t.done ? "done" : "";\n    const box = document.createElement("input");\n    box.type = "checkbox"; box.checked = t.done; box.style.width = "auto";\n    box.onchange = () => { t.done = box.checked; save(); render(); };\n    const label = document.createElement("span");\n    label.textContent = t.text;\n    const del = document.createElement("button");\n    del.textContent = "✕"; del.setAttribute("aria-label", "Delete task");\n    del.onclick = () => { tasks.splice(i, 1); save(); render(); };\n    li.append(box, label, del);\n    list.append(li);\n  });\n  const left = tasks.filter(t => !t.done).length;\n  count.textContent = tasks.length ? left + " of " + tasks.length + " tasks left" : "Nothing to do yet.";\n}\ndocument.getElementById("form").onsubmit = e => {\n  e.preventDefault();\n  const input = document.getElementById("text");\n  const text = input.value.trim();\n  if (!text) return;\n  tasks.push({ text, done: false });\n  input.value = "";\n  save(); render();\n};\nrender();')]
  },
  {
    id: 'calculator', title: 'Calculator', test: /calculator/,
    build: () => ['calculator.html', htmlPage('Calculator',
      '.card{max-width:320px}#screen{background:var(--bg);border:1px solid var(--bd);border-radius:12px;padding:14px;text-align:right;font-size:30px;min-height:64px;overflow:hidden;margin-bottom:12px;font-variant-numeric:tabular-nums}.keys{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.keys button{background:var(--bg);color:var(--tx);border:1px solid var(--bd);padding:14px 0;font-size:18px}.keys .op{background:var(--ac);color:#1f1e1d;border-color:var(--ac)}.keys .wide{grid-column:span 2}',
      '<div class="card">\n  <div id="screen">0</div>\n  <div class="keys" id="keys"></div>\n</div>',
      'const screen = document.getElementById("screen");\nconst keys = ["C","⌫","%","÷","7","8","9","×","4","5","6","−","1","2","3","+","0",".","="];\nlet expr = "";\n\nconst ops = { "÷": "/", "×": "*", "−": "-", "+": "+" };\nfunction evaluate(text) {\n  // Safe evaluation: only numbers and + - * / % are allowed, then a tiny parser handles precedence.\n  const tokens = text.match(/\\d+\\.?\\d*|\\.\\d+|[+\\-*\\/%]/g) || [];\n  let pos = 0;\n  const peek = () => tokens[pos], next = () => tokens[pos++];\n  function factor() {\n    const t = next();\n    if (t === "-") return -factor();\n    const n = parseFloat(t);\n    if (Number.isNaN(n)) throw new Error("bad");\n    return n;\n  }\n  function term() {\n    let v = factor();\n    while (["*", "/", "%"].includes(peek())) {\n      const o = next(), r = factor();\n      v = o === "*" ? v * r : o === "/" ? v / r : v % r;\n    }\n    return v;\n  }\n  function sum() {\n    let v = term();\n    while (["+", "-"].includes(peek())) { const o = next(), r = term(); v = o === "+" ? v + r : v - r; }\n    return v;\n  }\n  const result = sum();\n  if (pos < tokens.length) throw new Error("bad");\n  return result;\n}\nfunction press(k) {\n  if (k === "C") expr = "";\n  else if (k === "⌫") expr = expr.slice(0, -1);\n  else if (k === "=") {\n    try {\n      const v = evaluate(expr);\n      expr = Number.isFinite(v) ? String(Math.round(v * 1e10) / 1e10) : "";\n      if (!Number.isFinite(v)) { screen.textContent = "Error"; return; }\n    } catch (_) { screen.textContent = "Error"; expr = ""; return; }\n  } else expr += ops[k] ?? k;\n  screen.textContent = expr.replace(/\\*/g, "×").replace(/\\//g, "÷") || "0";\n}\nkeys.forEach(k => {\n  const b = document.createElement("button");\n  b.textContent = k;\n  if (["÷", "×", "−", "+", "="].includes(k)) b.className = "op";\n  if (k === "0") b.className = "wide";\n  b.onclick = () => press(k);\n  document.getElementById("keys").append(b);\n});\ndocument.addEventListener("keydown", e => {\n  if (/[0-9.]/.test(e.key)) press(e.key);\n  else if ("+-*/%".includes(e.key)) press({ "*": "×", "/": "÷", "-": "−" }[e.key] ?? e.key);\n  else if (e.key === "Enter") press("=");\n  else if (e.key === "Backspace") press("⌫");\n  else if (e.key === "Escape") press("C");\n});')]
  },
  {
    id: 'counter', title: 'Counter / timer', test: /\b(counter|stopwatch|timer|countdown)\b/,
    build: () => ['timer.html', htmlPage('Stopwatch',
      '.card{text-align:center}#time{font-size:52px;font-variant-numeric:tabular-nums;margin:6px 0 18px}.btns{display:flex;gap:8px;justify-content:center}.btns button.alt{background:var(--bg);color:var(--tx);border:1px solid var(--bd)}',
      '<div class="card">\n  <h1>Stopwatch</h1>\n  <div id="time">00:00.0</div>\n  <div class="btns">\n    <button id="toggle">Start</button>\n    <button id="reset" class="alt">Reset</button>\n  </div>\n</div>',
      'let elapsed = 0, startedAt = 0, handle = null;\nconst out = document.getElementById("time"), toggle = document.getElementById("toggle");\nconst pad = n => String(n).padStart(2, "0");\nfunction show() {\n  const total = elapsed + (handle ? performance.now() - startedAt : 0);\n  const tenths = Math.floor(total / 100) % 10, secs = Math.floor(total / 1000) % 60, mins = Math.floor(total / 60000);\n  out.textContent = pad(mins) + ":" + pad(secs) + "." + tenths;\n}\ntoggle.onclick = () => {\n  if (handle) { elapsed += performance.now() - startedAt; clearInterval(handle); handle = null; toggle.textContent = "Start"; }\n  else { startedAt = performance.now(); handle = setInterval(show, 50); toggle.textContent = "Pause"; }\n};\ndocument.getElementById("reset").onclick = () => { clearInterval(handle); handle = null; elapsed = 0; toggle.textContent = "Start"; show(); };\nshow();')]
  },
  {
    id: 'login', title: 'Login form', test: /login (form|page)|sign[- ]?in (form|page)|signup form|registration form/,
    build: () => ['login.html', htmlPage('Sign in',
      'label{display:block;font-size:14px;color:var(--mu);margin:12px 0 4px}.err{color:#c0392b;font-size:13px;min-height:18px;margin-top:8px}.card button{width:100%;margin-top:14px}',
      '<form class="card" id="form" novalidate>\n  <h1>Sign in</h1>\n  <label for="email">Email</label>\n  <input id="email" type="email" autocomplete="email" required>\n  <label for="password">Password</label>\n  <input id="password" type="password" autocomplete="current-password" minlength="8" required>\n  <div class="err" id="err" role="alert"></div>\n  <button>Log in</button>\n</form>',
      'document.getElementById("form").onsubmit = e => {\n  e.preventDefault();\n  const email = document.getElementById("email").value.trim();\n  const password = document.getElementById("password").value;\n  const err = document.getElementById("err");\n  if (!/^\\S+@\\S+\\.\\S+$/.test(email)) return err.textContent = "Enter a valid email address.";\n  if (password.length < 8) return err.textContent = "Password must be at least 8 characters.";\n  err.textContent = "";\n  // TODO: send { email, password } to your server over HTTPS, e.g. fetch("/api/login", { method: "POST", ... })\n  alert("Form is valid - connect it to your backend.");\n};')]
  },
  {
    id: 'ttt', title: 'Tic-tac-toe game', test: /tic[ -]?tac[ -]?toe|noughts and crosses/,
    build: () => ['tictactoe.html', htmlPage('Tic-tac-toe',
      '.card{max-width:340px;text-align:center}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0}.cell{aspect-ratio:1;font-size:40px;background:var(--bg);color:var(--tx);border:1px solid var(--bd)}.cell.win{background:var(--ac);color:#1f1e1d}#status{min-height:26px;color:var(--mu)}',
      '<div class="card">\n  <h1>Tic-tac-toe</h1>\n  <div id="status"></div>\n  <div class="grid" id="grid"></div>\n  <button id="again">New game</button>\n</div>',
      'const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];\nlet board, turn, over;\nconst grid = document.getElementById("grid"), status = document.getElementById("status");\n\nfunction winner() {\n  for (const l of lines) if (board[l[0]] && board[l[0]] === board[l[1]] && board[l[1]] === board[l[2]]) return l;\n  return null;\n}\nfunction render() {\n  const win = winner();\n  grid.querySelectorAll("button").forEach((b, i) => {\n    b.textContent = board[i] || "";\n    b.classList.toggle("win", !!win && win.includes(i));\n  });\n  if (win) { over = true; status.textContent = board[win[0]] + " wins!"; }\n  else if (board.every(Boolean)) { over = true; status.textContent = "It\'s a draw."; }\n  else status.textContent = "Turn: " + turn;\n}\nfunction reset() { board = Array(9).fill(""); turn = "X"; over = false; render(); }\nfor (let i = 0; i < 9; i++) {\n  const b = document.createElement("button");\n  b.className = "cell";\n  b.setAttribute("aria-label", "Cell " + (i + 1));\n  b.onclick = () => { if (over || board[i]) return; board[i] = turn; turn = turn === "X" ? "O" : "X"; render(); };\n  grid.append(b);\n}\ndocument.getElementById("again").onclick = reset;\nreset();')]
  },
  {
    id: 'landing', title: 'Landing page', test: /landing page|portfolio|home ?page|business (site|website)|personal (site|website)|website/,
    build: (ctx) => {
      const name = ctx.brand || 'Your Brand';
      return ['index.html', `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${name}</title>\n<style>\n:root{--bg:#faf9f5;--tx:#1f1e1d;--mu:#6b6a64;--ac:#e8871e;--card:#fff;--bd:#e3e0d5}\n@media(prefers-color-scheme:dark){:root{--bg:#1b1b19;--tx:#f0eee6;--mu:#a09e96;--card:#262624;--bd:#3a3936}}\n*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--tx);font:17px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}\na{color:inherit}.wrap{max-width:1040px;margin:0 auto;padding:0 20px}\nnav{display:flex;align-items:center;justify-content:space-between;padding:18px 0}nav b{font:700 22px Georgia,serif}nav a{margin-left:18px;text-decoration:none;color:var(--mu)}nav a:hover{color:var(--tx)}\n.hero{text-align:center;padding:90px 0 70px}.hero h1{font:400 clamp(36px,6vw,64px)/1.1 Georgia,serif;margin:0 0 16px}.hero p{max-width:560px;margin:0 auto 28px;color:var(--mu);font-size:19px}\n.btn{display:inline-block;padding:13px 26px;border-radius:999px;background:var(--ac);color:#1f1e1d;font-weight:600;text-decoration:none}.btn:hover{filter:brightness(1.07)}\n.features{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px;padding:30px 0 70px}\n.feature{background:var(--card);border:1px solid var(--bd);border-radius:18px;padding:24px}.feature h3{margin:0 0 6px;font:600 20px Georgia,serif}.feature p{margin:0;color:var(--mu)}\nfooter{border-top:1px solid var(--bd);padding:26px 0;color:var(--mu);font-size:14px;text-align:center}\n</style>\n</head>\n<body>\n<div class="wrap">\n  <nav><b>${name}</b><div><a href="#features">Features</a><a href="#contact">Contact</a></div></nav>\n  <section class="hero">\n    <h1>One clear headline that explains what you do</h1>\n    <p>A short supporting sentence about who it helps and why it matters.</p>\n    <a class="btn" href="#contact">Get started</a>\n  </section>\n  <section class="features" id="features">\n    <div class="feature"><h3>Fast</h3><p>Describe the first benefit in one or two lines.</p></div>\n    <div class="feature"><h3>Simple</h3><p>Describe the second benefit in one or two lines.</p></div>\n    <div class="feature"><h3>Reliable</h3><p>Describe the third benefit in one or two lines.</p></div>\n  </section>\n</div>\n<footer id="contact">© <span id="year"></span> ${name} · hello@example.com</footer>\n<script>document.getElementById("year").textContent = new Date().getFullYear();</script>\n</body>\n</html>\n`];
    }
  }
];

function detectLanguage(text) {
  for (const l of LANGS) if (l.re.test(text)) return l;
  return null;
}
function codeBlock(lang, file, code) {
  return '```' + lang + ' filename=' + file + '\n' + code.replace(/\n+$/, '') + '\n```';
}
function listSupported() {
  return 'Here is what I can build on my own right now:\n' +
    TASKS.concat(WEB_TASKS).map(t => '- ' + t.title).join('\n');
}

// ---- quick structural review of pasted code ----
function findCodeBlocks(text) {
  const out = [];
  const re = /```([^\n`]*)\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(text))) out.push({ head: m[1].trim(), code: m[2] });
  return out;
}
function guessLangFromCode(head, code) {
  const h = String(head || '').toLowerCase().split(/\s+/)[0];
  const byHead = LANGS.find(l => l.id === h || l.ext === h || l.fence === h);
  if (byHead) return byHead.id;
  if (/^\s*(def |import |from \w+ import |class \w+.*:|print\()/m.test(code)) return 'python';
  if (/^\s*(const |let |var |function |console\.log|require\()/m.test(code) || /=>/.test(code)) return 'javascript';
  if (/public\s+(static\s+)?(class|void)/.test(code)) return 'java';
  if (/#include\s*</.test(code)) return /std::|iostream/.test(code) ? 'cpp' : 'c';
  if (/^\s*package main/m.test(code)) return 'go';
  if (/<html|<div|<body/i.test(code)) return 'html';
  if (/\bfn main\b/.test(code)) return 'rust';
  return 'unknown';
}
function reviewCode(code, lang) {
  const lines = code.split('\n');
  const found = [];
  const note = (n, msg) => found.push(`- Line ${n}: ${msg}`);
  const funcs = [], classes = [], imports = [];
  lines.forEach((line, i) => {
    const n = i + 1;
    if (lang === 'python') {
      let m;
      if ((m = /^\s*def\s+(\w+)\s*\(/.exec(line))) funcs.push(m[1]);
      if ((m = /^\s*class\s+(\w+)/.exec(line))) classes.push(m[1]);
      if (/^\s*(import|from)\s+\w+/.test(line)) imports.push(line.trim());
      if (/^\s*print\s+[^(\s=]/.test(line)) note(n, '`print` used like Python 2 - use `print(...)` with parentheses.');
      if (/[=!]=\s*None\b/.test(line)) note(n, 'compare with `is None` / `is not None` instead of `== None`.');
      if (/def\s+\w+\s*\([^)]*=\s*(\[\]|\{\})/.test(line)) note(n, 'mutable default argument - it is shared between calls. Use `None` and create the list/dict inside the function.');
      if (/^\s*except\s*:/.test(line)) note(n, 'bare `except:` hides every error (even Ctrl+C). Catch a specific exception.');
      if (/^\s*(if|elif|else|for|while|def|class|try|except|finally|with)\b[^#]*[^:\s#,(\[{\\]\s*$/.test(line) && !/:\s*(#.*)?$/.test(line) && !/^\s*(else|try|finally)\s*$/.test(line.trim() + '') ) {
        if (!/[:,(\[{\\]\s*$/.test(line.trim()) && !/"""|'''/.test(line)) note(n, 'this line probably needs a `:` at the end.');
      }
      if (/\t/.test(line) && /^ +/.test(line)) note(n, 'tabs and spaces are mixed in the indentation.');
    } else if (lang === 'javascript' || lang === 'typescript') {
      let m;
      if ((m = /\bfunction\s+(\w+)\s*\(/.exec(line)) || (m = /\b(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/.exec(line))) funcs.push(m[1]);
      if ((m = /\bclass\s+(\w+)/.exec(line))) classes.push(m[1]);
      if (/^\s*(import\s.+from|const\s.+=\s*require\()/.test(line)) imports.push(line.trim());
      if (/\bvar\s+\w+/.test(line)) note(n, '`var` is function-scoped; prefer `const` or `let`.');
      if (/[^=!]==[^=]/.test(line.replace(/(["'`]).*?\1/g, '""'))) note(n, 'loose `==` can give surprising results; use `===`.');
      if (/console\.log\(/.test(line)) note(n, '`console.log` - remember to remove debug output before shipping.');
      if (/\.innerHTML\s*=/.test(line)) note(n, 'assigning `innerHTML` with user data allows XSS; use `textContent` unless the HTML is trusted.');
      if (/\beval\(/.test(line)) note(n, '`eval` is dangerous - avoid it.');
    } else if (lang === 'java') {
      let m;
      if ((m = /\b(?:public|private|protected|static)\s+[\w<>\[\]]+\s+(\w+)\s*\(/.exec(line))) funcs.push(m[1]);
      if ((m = /\bclass\s+(\w+)/.exec(line))) classes.push(m[1]);
      if (/^\s*import\s/.test(line)) imports.push(line.trim());
      if (/\.equals\(/.test(line) === false && /"\s*==\s*\w|\w\s*==\s*"/.test(line)) note(n, 'strings should be compared with `.equals()`, not `==`.');
    } else if (lang === 'c' || lang === 'cpp') {
      if (/\bgets\s*\(/.test(line)) note(n, '`gets` is unsafe and removed from C11 - use `fgets`.');
      if (/\bscanf\s*\(\s*"%s"/.test(line)) note(n, '`scanf("%s")` can overflow the buffer - add a width, e.g. `%49s`.');
      if (/\bstrcpy\s*\(/.test(line)) note(n, '`strcpy` has no bounds check - consider `strncpy` / `snprintf`.');
      if (/^\s*#include/.test(line)) imports.push(line.trim());
    }
  });
  // bracket balance (ignores strings and comments only roughly)
  const stripped = code.replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""').replace(/\/\/.*$|#.*$/gm, '');
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const stack = [];
  let unbalanced = null;
  if (lang !== 'python' || true) {
    stripped.split('\n').forEach((line, i) => {
      for (const ch of line) {
        if (pairs[ch]) stack.push({ ch, line: i + 1 });
        else if (Object.values(pairs).includes(ch)) {
          const top = stack.pop();
          if (!top || pairs[top.ch] !== ch) { if (!unbalanced) unbalanced = `Line ${i + 1}: unexpected \`${ch}\`.`; }
        }
      }
    });
    if (!unbalanced && stack.length) unbalanced = `Line ${stack[stack.length - 1].line}: \`${stack[stack.length - 1].ch}\` is never closed.`;
  }
  if (unbalanced && lang !== 'html') found.unshift('- ' + unbalanced + ' (brackets do not match - this is usually the cause of a syntax error)');
  return { lines: lines.length, funcs, classes, imports, issues: found.slice(0, 12) };
}

function coderReply(messages) {
  const last = messages[messages.length - 1];
  const raw = String(last && (last.display !== undefined ? last.display : last.content) || '');
  const request = raw.replace(/<attached_file\b[\s\S]*?<\/attached_file>/gi, ' ').trim();
  const lower = request.toLowerCase();
  const attached = [...String(last && last.content || '').matchAll(/<attached_file name="([^"]*)">\n([\s\S]*?)\n<\/attached_file>/g)].map(m => ({ name: m[1], code: m[2] }));
  const blocks = findCodeBlocks(request);
  const review = /\b(explain|review|check|what does|what is wrong|what's wrong|bug|error|fix|debug|why (does|is|isn)|not working|improve|optimi[sz]e|refactor)\b/.test(lower);
  const lang = detectLanguage(lower);

  // 1) Review mode: the user pasted or attached code and asked about it.
  const toReview = blocks.length ? blocks.map(b => ({ code: b.code, lang: guessLangFromCode(b.head, b.code), name: '' })) : attached.map(a => ({ code: a.code, lang: guessLangFromCode((a.name.split('.').pop() || ''), a.code), name: a.name }));
  if (toReview.length && (review || !TASKS.concat(WEB_TASKS).some(t => t.test.test(lower)))) {
    const parts = ['I read your code with my built-in code checker. I look at its structure and at common mistakes; I do not run it, so treat this as a quick review rather than a full debug.\n'];
    toReview.slice(0, 3).forEach((item, idx) => {
      const r = reviewCode(item.code, item.lang);
      const label = item.name || (toReview.length > 1 ? `Snippet ${idx + 1}` : 'Your code');
      parts.push(`### ${label} (${item.lang === 'unknown' ? 'language not recognised' : item.lang}, ${r.lines} lines)`);
      const outline = [];
      if (r.imports.length) outline.push(`- Imports/includes: ${r.imports.length}`);
      if (r.classes.length) outline.push(`- Classes: ${r.classes.slice(0, 8).map(c => '`' + c + '`').join(', ')}`);
      if (r.funcs.length) outline.push(`- Functions: ${r.funcs.slice(0, 12).map(c => '`' + c + '`').join(', ')}`);
      if (outline.length) parts.push(outline.join('\n'));
      if (r.issues.length) parts.push('**Things to look at:**\n' + r.issues.join('\n'));
      else parts.push('I did not spot any of the common problems I check for. If it still misbehaves, tell me the exact error message and the line it points to.');
    });
    parts.push('\nFor a deeper explanation or a fix that needs real reasoning about your logic, switch to **Saarthi Smart**, which can read and reason about the whole program.');
    return parts.join('\n\n');
  }

  // 2) Pictures cannot be read by the built-in coder.
  if (/<attached_image|\[image\]/i.test(raw)) return 'I cannot look at pictures. Please attach the image with **Saarthi Smart**.';

  // 3) Web page tasks - only when the user did not insist on another programming language.
  const wantsWeb = (!lang || lang.id === 'html' || lang.id === 'javascript');
  const webTask = wantsWeb ? WEB_TASKS.find(t => t.test.test(lower)) : null;
  // Games and algorithm tasks that also exist as scripts take the language the user asked for.
  const algoTask = TASKS.find(t => t.test.test(lower));
  const preferWeb = webTask && (!algoTask || /\b(html|web|page|app|browser|website|site)\b/.test(lower) || webTask.id === 'ttt' || webTask.id === 'calculator' || webTask.id === 'todo' || webTask.id === 'counter');

  if (preferWeb) {
    const brandMatch = /\b(?:for|called|named)\s+(?:my\s+|a\s+|an\s+|the\s+)?([A-Z][\w&' -]{1,30})/.exec(request);
    const [file, code] = webTask.build({ brand: brandMatch && brandMatch[1].trim() });
    return `Here is a complete **${webTask.title}** as one self-contained file. It has no dependencies - save it as \`${file}\` and open it in any browser.\n\n` +
      codeBlock('html', file, code) +
      `\n\n**What it does:** ${describeWeb(webTask.id)}\n\nTell me what to change (colours, text, extra features) and I will adjust it.`;
  }

  if (algoTask) {
    const wanted = lang && lang.id !== 'html' ? lang.id : (algoTask.impl.python ? 'python' : Object.keys(algoTask.impl)[0]);
    let use = wanted, note = '';
    if (!algoTask.impl[wanted]) {
      use = algoTask.impl.python ? 'python' : Object.keys(algoTask.impl)[0];
      note = `I do not have a ${langById[wanted] ? langById[wanted].id : wanted} version of this one yet, so here it is in **${use}**. Versions available: ${Object.keys(algoTask.impl).join(', ')}.\n\n`;
    }
    const [file, code] = algoTask.impl[use];
    const run = algoTask.run && algoTask.run[use] ? algoTask.run[use] : defaultRun(use, file);
    return `${note}Here is **${algoTask.title}** in ${use}. Save it as \`${file}\`.\n\n` + codeBlock(langById[use].fence, file, code) +
      (run ? `\n\n**Run it:**\n\n\`\`\`bash\n${run}\n\`\`\`` : '') +
      `\n\nTell me if you want changes, another language, or extra features.`;
  }

  // 4) Nothing recognised: be honest and show what is supported, plus a starting skeleton if a language was named.
  const intro = 'I am the built-in Saarthi Coder: I write code from my own library of tasks instead of using an AI model, so I only handle things I know how to build, and I would rather say so than guess.\n\n';
  let skeleton = '';
  if (lang && langById[lang.id] && TASKS[0].impl[lang.id]) {
    const [file, code] = TASKS[0].impl[lang.id];
    skeleton = `\n\nIn the meantime, here is a working ${lang.id} starter you can build on:\n\n` + codeBlock(lang.fence, file, code);
  }
  return intro + listSupported() + '\n\nTry asking for one of these (add a language such as Python, JavaScript, Java or C), paste code you want reviewed, or choose **Saarthi Smart** for open-ended programming help.' + skeleton;
}
function defaultRun(lang, file) {
  const base = file.replace(/\.[^.]+$/, '');
  return ({ python: `python ${file}`, javascript: `node ${file}`, typescript: `npx tsx ${file}`, java: `javac ${file} && java ${base}`, c: `gcc ${file} -o ${base} && ./${base}`, cpp: `g++ ${file} -o ${base} && ./${base}`, go: `go run ${file}`, rust: `rustc ${file} && ./${base}`, php: `php ${file}`, bash: `bash ${file}` })[lang] || '';
}
function describeWeb(id) {
  return ({
    todo: 'add, tick off and delete tasks; your list is remembered in the browser between visits.',
    calculator: 'buttons and keyboard input, correct operator precedence, and a safe parser (it never uses `eval`).',
    counter: 'a stopwatch with start/pause and reset, updating every 50 ms.',
    login: 'validates the email and password length in the browser; the marked TODO is where you connect your server.',
    ttt: 'two-player game with win highlighting and a draw message.',
    landing: 'a responsive page with navigation, hero, three feature cards and footer; it follows the visitor\'s light/dark setting.'
  })[id] || 'a complete working page.';
}

// Split a reply into small chunks so it streams in like a normal answer.
function* chunkText(text, size = 60) {
  const s = String(text);
  for (let i = 0; i < s.length; i += size) yield s.slice(i, i + size);
}

module.exports = { createImageSvg, buildImage, coderReply, chunkText };
