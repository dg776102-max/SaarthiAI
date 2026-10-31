'use strict';
/*
 * Saarthi built-in drawing library.
 * Used by the Image Creator when no AI model is reachable (and as a safety net). Every subject is drawn in a
 * 400 x 400 box with its "ground" at y = 340, in a flat vector style with soft shading.
 */

function hexToRgb(hex) {
  let h = String(hex).replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (r, g, b) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
function mix(a, b, t) { const x = hexToRgb(a), y = hexToRgb(b); return toHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t); }
const lighten = (c, t) => mix(c, '#ffffff', t);
const darken = (c, t) => mix(c, '#000000', t);
const f = n => Math.round(n * 10) / 10;

function lg(id, stops, x2 = 0, y2 = 1) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">` +
    stops.map((c, i) => `<stop offset="${Math.round(i / (stops.length - 1) * 100)}%" stop-color="${c}"/>`).join('') + '</linearGradient>';
}
function rg(id, inner, outer) {
  return `<radialGradient id="${id}" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="${inner}"/><stop offset="100%" stop-color="${outer}"/></radialGradient>`;
}
const shadow = (cx = 200, rx = 150) => `<ellipse cx="${cx}" cy="342" rx="${rx}" ry="10" fill="#000" opacity=".22"/>`;
function wheel(x, y, r = 38) {
  let spokes = '';
  for (let i = 0; i < 5; i++) {
    const a = (Math.PI * 2 / 5) * i - Math.PI / 2;
    spokes += `<line x1="${f(x)}" y1="${f(y)}" x2="${f(x + Math.cos(a) * r * 0.58)}" y2="${f(y + Math.sin(a) * r * 0.58)}" stroke="#8a909c" stroke-width="${f(r * 0.1)}" stroke-linecap="round"/>`;
  }
  return `<path d="M${f(x - r - 8)} ${f(y)} A${f(r + 8)} ${f(r + 8)} 0 0 1 ${f(x + r + 8)} ${f(y)} Z" fill="#111317"/>` +
    `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="#1a1c21"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.62)}" fill="#d3d7de"/>${spokes}<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.2)}" fill="#6e7480"/>`;
}

// Each subject: { re, kind (ground type), color (default main), accent, draw(ctx) } ----------------------------------
const SUBJECTS = {
  car: {
    re: /\b(cars?|sedans?|automobiles?|taxis?|cabs?|hatchbacks?|suv|jeeps?|sports? ?cars?|supercars?|racing cars?|vehicles?)\b/, ground: 'road', color: '#d83a34',
    draw({ c, u, defs }) {
      defs.push(lg(u + 'b', [lighten(c, .3), c, darken(c, .3)]), lg(u + 'w', ['#e4f6fd', '#86bfdd']));
      const d = darken(c, .3);
      return shadow(205, 170) +
        `<path d="M32 300 L32 266 Q32 250 50 246 L112 236 L142 194 Q150 182 166 182 L260 182 Q276 182 286 194 L316 234 L356 242 Q376 246 376 266 L376 300 Z" fill="url(#${u}b)"/>` +
        `<path d="M124 232 L148 201 Q152 196 160 196 L202 196 L202 232 Z" fill="url(#${u}w)"/>` +
        `<path d="M212 196 L256 196 Q264 196 270 202 L292 232 L212 232 Z" fill="url(#${u}w)"/>` +
        `<path d="M207 192 L207 296" stroke="${d}" stroke-width="3"/><rect x="222" y="244" width="26" height="6" rx="3" fill="${d}"/><rect x="144" y="244" width="26" height="6" rx="3" fill="${d}"/>` +
        `<path d="M32 284 L376 284 L376 300 L32 300 Z" fill="${d}" opacity=".5"/>` +
        `<rect x="30" y="256" width="12" height="16" rx="4" fill="#e53935"/><path d="M350 252 Q376 250 376 262 L350 268 Z" fill="#fff4b8"/><rect x="368" y="278" width="10" height="8" rx="2" fill="#ffd54f"/>` +
        `<path d="M120 188 L160 186" stroke="#fff" stroke-width="3" opacity=".35" stroke-linecap="round"/>` +
        wheel(116, 300) + wheel(296, 300);
    }
  },
  bus: {
    re: /\b(bus(?:es)?|school ?bus|coach)\b/, ground: 'road', color: '#f2b01e',
    draw({ c, u, defs }) {
      defs.push(lg(u + 'b', [lighten(c, .25), c, darken(c, .25)]), lg(u + 'w', ['#e4f6fd', '#86bfdd']));
      let win = '';
      for (let i = 0; i < 5; i++) win += `<rect x="${44 + i * 50}" y="146" width="40" height="52" rx="6" fill="url(#${u}w)"/>`;
      return shadow(200, 175) +
        `<rect x="22" y="116" width="356" height="194" rx="26" fill="url(#${u}b)"/><rect x="22" y="236" width="356" height="14" fill="${darken(c, .35)}" opacity=".6"/>` +
        win + `<rect x="298" y="146" width="34" height="140" rx="6" fill="url(#${u}w)"/><line x1="315" y1="146" x2="315" y2="286" stroke="${darken(c, .3)}" stroke-width="3"/>` +
        `<rect x="338" y="146" width="30" height="72" rx="8" fill="url(#${u}w)"/><circle cx="368" cy="264" r="8" fill="#fff4b8"/><rect x="20" y="256" width="10" height="16" rx="3" fill="#e53935"/>` +
        `<rect x="150" y="124" width="100" height="14" rx="4" fill="#1c1e24"/><text x="200" y="135" font-size="11" font-family="Arial,sans-serif" font-weight="700" fill="#ffd54f" text-anchor="middle">BUS</text>` +
        wheel(104, 310) + wheel(296, 310);
    }
  },
  truck: {
    re: /\b(trucks?|lorry|lorries|pick-?up|tipper|van|delivery)\b/, ground: 'road', color: '#2f7de1',
    draw({ c, u, defs }) {
      defs.push(lg(u + 'b', [lighten(c, .25), c, darken(c, .3)]), lg(u + 'w', ['#e4f6fd', '#86bfdd']));
      return shadow(205, 175) +
        `<rect x="18" y="124" width="228" height="170" rx="8" fill="#eceff4"/><rect x="18" y="124" width="228" height="170" rx="8" fill="none" stroke="#b7bdc9" stroke-width="3"/>` +
        `<path d="M18 262 H246 V294 H18 Z" fill="#c9cfdb"/><text x="132" y="212" font-size="34" font-family="Arial,sans-serif" font-weight="800" fill="${c}" text-anchor="middle">CARGO</text>` +
        `<path d="M250 294 V176 Q250 166 260 164 L322 164 Q332 164 338 172 L372 224 Q378 232 378 242 V294 Z" fill="url(#${u}b)"/>` +
        `<path d="M266 178 H320 L352 222 H266 Z" fill="url(#${u}w)"/><rect x="262" y="236" width="24" height="6" rx="3" fill="${darken(c, .35)}"/>` +
        `<rect x="366" y="258" width="14" height="14" rx="4" fill="#fff4b8"/><rect x="238" y="140" width="10" height="150" fill="#9aa1af"/>` +
        wheel(88, 302, 34) + wheel(184, 302, 34) + wheel(312, 302, 34);
    }
  },
  bicycle: {
    re: /\b(bicycles?|bikes?|cycles?|cycling)\b/, ground: 'road', color: '#e6492d',
    draw({ c }) {
      const tyre = (x) => `<circle cx="${x}" cy="272" r="62" fill="none" stroke="#1d1f24" stroke-width="7"/><circle cx="${x}" cy="272" r="55" fill="none" stroke="#9aa1af" stroke-width="1.5"/><circle cx="${x}" cy="272" r="7" fill="#6e7480"/>` +
        [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4; return `<line x1="${x}" y1="272" x2="${f(x + Math.cos(a) * 55)}" y2="${f(272 + Math.sin(a) * 55)}" stroke="#b8bec9" stroke-width="1"/>`; }).join('');
      return shadow(200, 150) + tyre(110) + tyre(292) +
        `<g stroke="${c}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M110 272 L168 188 L262 188 L292 272"/><path d="M110 272 L196 272 L168 188"/><path d="M196 272 L262 188"/><path d="M262 188 L254 160 L286 156"/></g>` +
        `<line x1="148" y1="182" x2="190" y2="182" stroke="#1d1f24" stroke-width="10" stroke-linecap="round"/><circle cx="196" cy="272" r="13" fill="none" stroke="#1d1f24" stroke-width="5"/>` +
        `<line x1="196" y1="272" x2="176" y2="294" stroke="#1d1f24" stroke-width="5" stroke-linecap="round"/><line x1="196" y1="272" x2="216" y2="250" stroke="#1d1f24" stroke-width="5" stroke-linecap="round"/><line x1="254" y1="160" x2="292" y2="152" stroke="#1d1f24" stroke-width="6" stroke-linecap="round"/>`;
    }
  },
  airplane: {
    re: /\b(air ?planes?|aeroplanes?|planes?|jets?|aircrafts?|airliners?)\b/, ground: 'sky', color: '#f4f6fa',
    draw({ c, u, defs, a }) {
      defs.push(lg(u + 'b', ['#ffffff', c, darken(c, .22)]));
      let win = ''; for (let i = 0; i < 9; i++) win += `<circle cx="${112 + i * 20}" cy="196" r="5" fill="#6aa7cf"/>`;
      return `<path d="M64 206 Q60 176 110 170 L318 168 Q380 170 388 200 Q380 226 318 230 L110 232 Q66 232 64 206 Z" fill="url(#${u}b)"/>` +
        `<path d="M64 206 Q60 176 110 170 L130 170 L120 232 L110 232 Q66 232 64 206Z" fill="${darken(c, .1)}" opacity=".5"/>` +
        `<path d="M330 172 Q374 176 386 200 Q372 188 330 188 Z" fill="#6aa7cf"/>` + win +
        `<path d="M70 190 L36 118 Q34 108 48 108 L82 108 Q92 108 96 118 L126 182 Z" fill="${a}"/>` +
        `<path d="M168 214 L120 300 Q114 312 128 312 L172 312 Q184 312 192 300 L252 218 Z" fill="${darken(c, .15)}"/>` +
        `<path d="M168 178 L214 98 Q220 88 230 88 L254 88 Q262 88 258 98 L230 178 Z" fill="${darken(c, .08)}"/>` +
        `<ellipse cx="214" cy="248" rx="26" ry="11" fill="${darken(c, .35)}"/><ellipse cx="240" cy="248" rx="8" ry="11" fill="${darken(c, .5)}"/>` +
        `<line x1="112" y1="206" x2="340" y2="206" stroke="${a}" stroke-width="5" opacity=".9"/>`;
    }
  },
  rocket: {
    re: /\b(rockets?|space ?ships?|space ?craft|shuttles?|missiles?)\b/, ground: 'sky', color: '#eef1f7',
    draw({ c, u, defs, a }) {
      defs.push(lg(u + 'b', ['#ffffff', c, darken(c, .25)], 1, 0), rg(u + 'f', '#fff6a8', '#ff7a1a'));
      return `<path d="M200 330 C170 360 200 392 200 392 C200 392 230 360 200 330Z" fill="url(#${u}f)"/><path d="M200 330 C186 346 200 368 200 368 C200 368 214 346 200 330Z" fill="#fff6a8"/>` +
        `<path d="M200 36 C250 80 262 160 258 266 L142 266 C138 160 150 80 200 36 Z" fill="url(#${u}b)"/>` +
        `<path d="M200 36 C222 56 236 82 244 108 L156 108 C164 82 178 56 200 36Z" fill="${a}"/>` +
        `<circle cx="200" cy="168" r="30" fill="${darken(c, .3)}"/><circle cx="200" cy="168" r="23" fill="#7cc4ee"/><path d="M186 156 Q196 150 206 154" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" opacity=".8"/>` +
        `<path d="M142 214 L96 290 L142 280 Z" fill="${a}"/><path d="M258 214 L304 290 L258 280 Z" fill="${a}"/><path d="M178 266 H222 L214 296 H186 Z" fill="${darken(c, .4)}"/>` +
        `<rect x="142" y="236" width="116" height="10" fill="${a}" opacity=".85"/>`;
    }
  },
  boat: {
    re: /\b(boats?|sail ?boats?|yachts?|canoe|dinghy)\b/, ground: 'water', color: '#e8e2d3',
    draw({ c, a }) {
      return `<path d="M60 262 L340 262 Q330 312 290 322 L110 322 Q70 312 60 262 Z" fill="${a}"/><path d="M62 272 L338 272" stroke="#fff" stroke-width="5" opacity=".5"/>` +
        `<rect x="196" y="58" width="8" height="206" rx="3" fill="#5b4636"/><path d="M208 66 Q300 150 296 250 L208 250 Z" fill="${c}"/><path d="M192 90 Q130 160 118 250 L192 250 Z" fill="${darken(c, .06)}"/>` +
        `<path d="M204 58 L204 38 L232 48 L204 58Z" fill="#e53935"/>`;
    }, accent: '#2c5f9e'
  },
  ship: {
    re: /\b(ships?|cruise|steamers?|liners?|ferry|titanic)\b/, ground: 'water', color: '#f3f5f9',
    draw({ c, a }) {
      let win = ''; for (let i = 0; i < 7; i++) win += `<rect x="${112 + i * 30}" y="214" width="16" height="14" rx="3" fill="#6aa7cf"/>`;
      let win2 = ''; for (let i = 0; i < 5; i++) win2 += `<rect x="${140 + i * 30}" y="176" width="16" height="14" rx="3" fill="#6aa7cf"/>`;
      return `<path d="M36 252 L364 252 L330 318 L72 318 Z" fill="${a}"/><rect x="48" y="252" width="304" height="10" fill="#e53935"/>` +
        `<rect x="96" y="200" width="214" height="52" rx="6" fill="${c}"/>` + win +
        `<rect x="126" y="162" width="156" height="40" rx="6" fill="${darken(c, .05)}"/>` + win2 +
        `<rect x="172" y="108" width="28" height="56" rx="4" fill="#e53935"/><rect x="214" y="108" width="28" height="56" rx="4" fill="#e53935"/><rect x="172" y="108" width="28" height="12" fill="#1c1e24"/><rect x="214" y="108" width="28" height="12" fill="#1c1e24"/>` +
        `<path d="M186 96 Q176 80 190 66 Q198 56 190 44" stroke="#cfd5de" stroke-width="7" fill="none" stroke-linecap="round" opacity=".7"/>`;
    }, accent: '#25354f'
  },
  train: {
    re: /\b(trains?|locomotives?|railway|metro|rail ?engine|bullet train)\b/, ground: 'road', color: '#2b6cc4',
    draw({ c, u, defs }) {
      defs.push(lg(u + 'b', [lighten(c, .25), c, darken(c, .3)]), lg(u + 'w', ['#e4f6fd', '#86bfdd']));
      let win = ''; for (let i = 0; i < 4; i++) win += `<rect x="${130 + i * 58}" y="164" width="42" height="42" rx="6" fill="url(#${u}w)"/>`;
      return shadow(200, 180) + `<path d="M20 300 V190 Q20 150 60 150 H330 Q380 150 384 220 V300 Z" fill="url(#${u}b)"/>` +
        `<path d="M312 156 Q372 160 378 214 L312 214 Z" fill="url(#${u}w)"/>` + win + `<rect x="62" y="164" width="52" height="64" rx="6" fill="url(#${u}w)"/>` +
        `<rect x="20" y="236" width="364" height="12" fill="#f0c419"/><rect x="368" y="262" width="14" height="14" rx="4" fill="#fff4b8"/>` +
        `<rect x="150" y="132" width="100" height="10" rx="3" fill="#5a606c"/><line x1="170" y1="132" x2="170" y2="150" stroke="#5a606c" stroke-width="5"/><line x1="230" y1="132" x2="230" y2="150" stroke="#5a606c" stroke-width="5"/>` +
        [70, 150, 250, 330].map(x => `<circle cx="${x}" cy="308" r="26" fill="#1a1c21"/><circle cx="${x}" cy="308" r="13" fill="#9aa1af"/><circle cx="${x}" cy="308" r="4" fill="#5a606c"/>`).join('') +
        `<rect x="14" y="334" width="372" height="6" fill="#6b7280"/>`;
    }
  },
  house: {
    re: /\b(houses?|homes?|cottages?|villas?|huts?|cabins?|bungalows?)\b/, ground: 'grass', color: '#f2e2c4',
    draw({ c, a }) {
      return shadow(200, 175) + `<rect x="80" y="190" width="240" height="150" fill="${c}"/><rect x="80" y="318" width="240" height="22" fill="${darken(c, .12)}"/>` +
        `<path d="M50 196 L200 78 L350 196 Z" fill="${a}"/><path d="M200 78 L350 196 L316 196 L200 104Z" fill="${darken(a, .18)}" opacity=".7"/>` +
        `<rect x="268" y="96" width="30" height="64" fill="#8a5a44"/><rect x="262" y="90" width="42" height="12" fill="#6e4636"/>` +
        `<rect x="172" y="240" width="56" height="100" rx="4" fill="#7a4b32"/><circle cx="218" cy="292" r="4" fill="#f0c419"/>` +
        [[102, 218], [250, 218]].map(([x, y]) => `<rect x="${x}" y="${y}" width="48" height="52" rx="3" fill="#8fd0f0" stroke="#fff" stroke-width="5"/><line x1="${x + 24}" y1="${y}" x2="${x + 24}" y2="${y + 52}" stroke="#fff" stroke-width="3"/><line x1="${x}" y1="${y + 26}" x2="${x + 48}" y2="${y + 26}" stroke="#fff" stroke-width="3"/>`).join('') +
        `<path d="M172 340 L228 340 L248 360 L152 360 Z" fill="#c9b58f" opacity=".0"/>`;
    }, accent: '#b5472f'
  },
  castle: {
    re: /\b(castles?|forts?|fortress|palace|kingdom)\b/, ground: 'grass', color: '#b9bfcc',
    draw({ c, a }) {
      const tower = (x, w, top) => `<rect x="${x}" y="${top}" width="${w}" height="${340 - top}" fill="${c}"/><rect x="${x}" y="${top}" width="${w}" height="${340 - top}" fill="${darken(c, .1)}" opacity=".3"/>` +
        Array.from({ length: Math.floor(w / 18) }, (_, i) => `<rect x="${x + 2 + i * 18}" y="${top - 14}" width="12" height="16" fill="${c}"/>`).join('') +
        `<rect x="${x + w / 2 - 6}" y="${top + 28}" width="12" height="26" rx="6" fill="#2a3040"/>`;
      return shadow(200, 175) + tower(40, 64, 150) + tower(296, 64, 150) + `<rect x="100" y="190" width="200" height="150" fill="${darken(c, .06)}"/>` +
        Array.from({ length: 10 }, (_, i) => `<rect x="${104 + i * 20}" y="176" width="14" height="16" fill="${darken(c, .06)}"/>`).join('') +
        tower(150, 100, 100) + `<path d="M150 100 L200 40 L250 100 Z" fill="${a}"/><rect x="199" y="14" width="3" height="30" fill="#5b4636"/><path d="M202 14 L226 22 L202 30Z" fill="#e53935"/>` +
        `<path d="M168 340 V280 Q168 250 200 250 Q232 250 232 280 V340 Z" fill="#4a3322"/><line x1="200" y1="252" x2="200" y2="340" stroke="#2a1d12" stroke-width="3"/>` +
        `<path d="M40 150 L72 112 L104 150Z" fill="${a}"/><path d="M296 150 L328 112 L360 150Z" fill="${a}"/>`;
    }, accent: '#b5472f'
  },
  tree: {
    re: /\b(trees?|oak|pine trees?|apple trees?|mango trees?|banyan)\b/, ground: 'grass', color: '#3e9a4d',
    draw({ c, u, defs }) {
      defs.push(rg(u + 'l', lighten(c, .25), darken(c, .25)));
      return shadow(200, 120) + `<path d="M186 340 Q190 270 180 220 L220 220 Q210 270 214 340 Z" fill="#7a5237"/><path d="M200 250 L156 206 M200 240 L246 196" stroke="#7a5237" stroke-width="10" stroke-linecap="round"/>` +
        `<circle cx="200" cy="130" r="86" fill="url(#${u}l)"/><circle cx="130" cy="176" r="58" fill="url(#${u}l)"/><circle cx="272" cy="178" r="60" fill="url(#${u}l)"/><circle cx="200" cy="200" r="60" fill="${darken(c, .08)}"/>` +
        `<circle cx="170" cy="120" r="9" fill="#e8453c"/><circle cx="236" cy="156" r="9" fill="#e8453c"/><circle cx="140" cy="190" r="9" fill="#e8453c"/><circle cx="264" cy="204" r="9" fill="#e8453c"/>`;
    }
  },
  flower: {
    re: /\b(flowers?|sunflowers?|roses?|tulips?|daisy|daisies|lotus|blossom)\b/, ground: 'grass', color: '#f4c20d', accent: '#7a4a1e',
    draw({ c, a }) {
      let petals = ''; for (let i = 0; i < 14; i++) { petals += `<ellipse cx="200" cy="74" rx="19" ry="48" fill="${i % 2 ? c : lighten(c, .12)}" transform="rotate(${i * 360 / 14} 200 150)"/>`; }
      return shadow(200, 90) + `<path d="M200 340 Q206 260 200 190" stroke="#3e9a4d" stroke-width="12" fill="none" stroke-linecap="round"/>` +
        `<path d="M203 290 Q260 260 290 290 Q250 320 203 290Z" fill="#46a756"/><path d="M200 270 Q148 240 116 268 Q156 298 200 270Z" fill="#3e9a4d"/>` +
        petals + `<circle cx="200" cy="150" r="42" fill="${a}"/>` +
        Array.from({ length: 18 }, (_, i) => { const t = i * 2.4, rr = 6 + 30 * Math.sqrt(i / 18); return `<circle cx="${f(200 + Math.cos(t) * rr)}" cy="${f(150 + Math.sin(t) * rr)}" r="3" fill="${darken(a, .35)}"/>`; }).join('');
    }
  },
  cat: {
    re: /\b(cats?|kittens?|kitty|kitties)\b/, ground: 'grass', color: '#e8913a', accent: '#ffffff',
    draw({ c, a }) {
      const d = darken(c, .22);
      return shadow(200, 110) + `<path d="M270 330 Q372 330 352 220 Q344 190 322 204" stroke="${c}" stroke-width="26" fill="none" stroke-linecap="round"/>` +
        `<path d="M120 336 Q110 230 150 210 H250 Q290 230 280 336 Z" fill="${c}"/><ellipse cx="200" cy="300" rx="42" ry="36" fill="${lighten(c, .55)}"/>` +
        `<ellipse cx="156" cy="336" rx="26" ry="12" fill="${lighten(c, .15)}"/><ellipse cx="244" cy="336" rx="26" ry="12" fill="${lighten(c, .15)}"/>` +
        `<path d="M134 120 L128 52 L176 92 Z" fill="${c}"/><path d="M266 120 L272 52 L224 92 Z" fill="${c}"/><path d="M142 106 L140 72 L164 94Z" fill="#f6a9b4"/><path d="M258 106 L260 72 L236 94Z" fill="#f6a9b4"/>` +
        `<ellipse cx="200" cy="148" rx="82" ry="70" fill="${c}"/>` +
        `<path d="M200 80 V104 M174 84 L180 106 M226 84 L220 106" stroke="${d}" stroke-width="7" stroke-linecap="round"/><path d="M122 150 H146 M124 172 H148 M278 150 H254 M276 172 H252" stroke="${d}" stroke-width="6" stroke-linecap="round"/>` +
        `<ellipse cx="170" cy="140" rx="14" ry="17" fill="#f4f1a8"/><ellipse cx="230" cy="140" rx="14" ry="17" fill="#f4f1a8"/><ellipse cx="170" cy="142" rx="5" ry="14" fill="#1b1d22"/><ellipse cx="230" cy="142" rx="5" ry="14" fill="#1b1d22"/>` +
        `<path d="M192 166 H208 L200 176 Z" fill="#f0828f"/><path d="M200 176 Q194 190 182 188 M200 176 Q206 190 218 188" stroke="#3a2a22" stroke-width="3" fill="none" stroke-linecap="round"/>` +
        `<path d="M150 170 L100 160 M150 178 L102 184 M250 170 L300 160 M250 178 L298 184" stroke="#fff" stroke-width="2" opacity=".9"/>` +
        `<path d="M150 258 Q200 276 250 258" stroke="#e5484d" stroke-width="12" fill="none" stroke-linecap="round"/>`;
    }
  },
  dog: {
    re: /\b(dogs?|pupp(?:y|ies)|doggy|doggo)\b/, ground: 'grass', color: '#c68642', accent: '#ffffff',
    draw({ c }) {
      const d = darken(c, .3);
      return shadow(200, 115) + `<path d="M272 322 Q352 310 340 244" stroke="${c}" stroke-width="22" fill="none" stroke-linecap="round"/>` +
        `<path d="M118 336 Q104 238 150 214 H250 Q296 238 282 336 Z" fill="${c}"/><ellipse cx="200" cy="296" rx="40" ry="40" fill="${lighten(c, .5)}"/>` +
        `<ellipse cx="154" cy="336" rx="28" ry="12" fill="${lighten(c, .2)}"/><ellipse cx="246" cy="336" rx="28" ry="12" fill="${lighten(c, .2)}"/>` +
        `<path d="M132 78 Q86 82 90 170 Q94 200 128 176 Z" fill="${d}"/><path d="M268 78 Q314 82 310 170 Q306 200 272 176 Z" fill="${d}"/>` +
        `<ellipse cx="200" cy="140" rx="78" ry="72" fill="${c}"/><ellipse cx="200" cy="176" rx="46" ry="36" fill="${lighten(c, .55)}"/>` +
        `<circle cx="170" cy="128" r="11" fill="#1b1d22"/><circle cx="230" cy="128" r="11" fill="#1b1d22"/><circle cx="173" cy="124" r="3.6" fill="#fff"/><circle cx="233" cy="124" r="3.6" fill="#fff"/>` +
        `<path d="M170 106 Q180 98 190 104 M210 104 Q220 98 230 106" stroke="${d}" stroke-width="5" fill="none" stroke-linecap="round"/>` +
        `<ellipse cx="200" cy="160" rx="16" ry="11" fill="#1b1d22"/><path d="M200 170 V186 M200 186 Q186 202 172 190 M200 186 Q214 202 228 190" stroke="#1b1d22" stroke-width="4" fill="none" stroke-linecap="round"/>` +
        `<path d="M192 196 Q200 222 208 196 Z" fill="#ef6f84"/><path d="M146 252 Q200 274 254 252" stroke="#2f7de1" stroke-width="12" fill="none" stroke-linecap="round"/><circle cx="200" cy="268" r="9" fill="#f0c419"/>`;
    }
  },
  bird: {
    re: /\b(birds?|sparrows?|parrots?|robins?|bluebirds?|songbirds?|finch|canary)\b/, ground: 'grass', color: '#3fa7e0', accent: '#f4c20d',
    draw({ c, a }) {
      return `<path d="M30 300 Q200 276 372 300" stroke="#6b4a33" stroke-width="14" fill="none" stroke-linecap="round"/><path d="M300 288 q30 -30 62 -22" stroke="#4fa35a" stroke-width="6" fill="none"/>` +
        `<path d="M110 232 L40 266 L118 250 Z" fill="${darken(c, .2)}"/><path d="M130 236 L60 238 L124 222Z" fill="${darken(c, .1)}"/>` +
        `<ellipse cx="214" cy="212" rx="96" ry="72" fill="${c}"/><ellipse cx="236" cy="236" rx="62" ry="40" fill="${lighten(c, .6)}"/>` +
        `<circle cx="292" cy="150" r="52" fill="${c}"/><path d="M336 142 L378 156 L336 168 Z" fill="${a}"/><circle cx="304" cy="142" r="9" fill="#fff"/><circle cx="306" cy="142" r="5" fill="#1b1d22"/>` +
        `<path d="M130 196 Q170 150 236 192 Q214 262 150 244 Q124 228 130 196Z" fill="${darken(c, .22)}"/><path d="M146 206 Q180 176 220 198" stroke="${lighten(c, .2)}" stroke-width="4" fill="none" opacity=".6"/>` +
        `<line x1="206" y1="278" x2="206" y2="298" stroke="${a}" stroke-width="5"/><line x1="236" y1="278" x2="236" y2="298" stroke="${a}" stroke-width="5"/>`;
    }
  },
  fish: {
    re: /\b(fish(?:es)?|goldfish|shark|dolphin|whale)\b/, ground: 'water', color: '#ff8a3d', accent: '#ffd166',
    draw({ c, u, defs, a }) {
      defs.push(lg(u + 'b', [lighten(c, .3), c, darken(c, .2)]));
      let sc = ''; for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) sc += `<path d="M${150 + i * 26} ${176 + j * 34} q14 -2 14 14" stroke="${darken(c, .25)}" stroke-width="3" fill="none" opacity=".6"/>`;
      return `<path d="M108 200 Q40 140 40 90 Q100 110 132 160 Q164 130 232 140 Q330 150 352 210 Q330 280 232 280 Q164 280 132 250 Q100 290 40 310 Q40 260 108 200 Z" fill="url(#${u}b)" transform="translate(0 0)"/>` +
        `<path d="M180 142 Q210 98 252 122 Q236 140 232 142Z" fill="${a}"/><path d="M200 278 Q226 318 258 300 Q240 284 238 278Z" fill="${a}"/>` + sc +
        `<circle cx="300" cy="190" r="15" fill="#fff"/><circle cx="304" cy="190" r="8" fill="#1b1d22"/><path d="M342 220 Q326 228 312 220" stroke="${darken(c, .4)}" stroke-width="4" fill="none" stroke-linecap="round"/>` +
        `<circle cx="352" cy="140" r="8" fill="none" stroke="#fff" stroke-width="3" opacity=".8"/><circle cx="372" cy="104" r="12" fill="none" stroke="#fff" stroke-width="3" opacity=".8"/><circle cx="360" cy="70" r="6" fill="none" stroke="#fff" stroke-width="3" opacity=".8"/>`;
    }
  },
  butterfly: {
    re: /\b(butterfl(?:y|ies)|moth)\b/, ground: 'grass', color: '#7c4dff', accent: '#ffb347',
    draw({ c, a }) {
      const wing = (s) => `<g transform="translate(200 190) scale(${s} 1)"><path d="M0 -10 Q80 -150 160 -110 Q190 -60 120 0 Q150 30 110 90 Q50 110 0 30Z" fill="${c}"/><path d="M0 20 Q70 20 100 80 Q60 120 10 70Z" fill="${darken(c, .12)}"/>` +
        `<circle cx="100" cy="-70" r="22" fill="${a}"/><circle cx="100" cy="-70" r="10" fill="#fff" opacity=".9"/><circle cx="64" cy="50" r="14" fill="${a}"/></g>`;
      return wing(1) + wing(-1) + `<ellipse cx="200" cy="200" rx="9" ry="64" fill="#2a2230"/><circle cx="200" cy="126" r="13" fill="#2a2230"/>` +
        `<path d="M196 116 Q176 80 160 78 M204 116 Q224 80 240 78" stroke="#2a2230" stroke-width="4" fill="none" stroke-linecap="round"/>`;
    }
  },
  owl: {
    re: /\b(owls?)\b/, ground: 'grass', color: '#8a6a4a', accent: '#f4c20d',
    draw({ c, a }) {
      let feathers = ''; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) feathers += `<path d="M${156 + j * 30} ${252 + i * 24} q14 14 28 0" stroke="${darken(c, .25)}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
      return `<path d="M20 316 H380" stroke="#6b4a33" stroke-width="16" stroke-linecap="round"/><ellipse cx="200" cy="224" rx="92" ry="100" fill="${c}"/><ellipse cx="200" cy="258" rx="58" ry="62" fill="${lighten(c, .45)}"/>` + feathers +
        `<path d="M118 96 L100 40 L158 78Z" fill="${c}"/><path d="M282 96 L300 40 L242 78Z" fill="${c}"/><circle cx="200" cy="134" r="86" fill="${c}"/>` +
        `<circle cx="164" cy="132" r="34" fill="${lighten(c, .6)}"/><circle cx="236" cy="132" r="34" fill="${lighten(c, .6)}"/><circle cx="164" cy="132" r="22" fill="${a}"/><circle cx="236" cy="132" r="22" fill="${a}"/><circle cx="164" cy="132" r="11" fill="#1b1d22"/><circle cx="236" cy="132" r="11" fill="#1b1d22"/><circle cx="168" cy="127" r="3.6" fill="#fff"/><circle cx="240" cy="127" r="3.6" fill="#fff"/>` +
        `<path d="M186 156 L214 156 L200 184Z" fill="#f08a24"/><path d="M110 220 Q80 270 112 306 Q136 270 138 222Z" fill="${darken(c, .22)}"/><path d="M290 220 Q320 270 288 306 Q264 270 262 222Z" fill="${darken(c, .22)}"/>` +
        `<path d="M170 316 l-10 14 M184 316 l-4 14 M216 316 l4 14 M230 316 l10 14" stroke="#f08a24" stroke-width="5" stroke-linecap="round"/>`;
    }
  },
  robot: {
    re: /\b(robots?|androids?|droids?|cyborg|bots?)\b/, ground: 'grass', color: '#9fb0c8', accent: '#37d6c0',
    draw({ c, a, u, defs }) {
      defs.push(lg(u + 'b', [lighten(c, .35), c, darken(c, .25)]));
      return shadow(200, 110) + `<rect x="188" y="30" width="24" height="34" fill="#6e7a8c"/><circle cx="200" cy="26" r="13" fill="#e8453c"/>` +
        `<rect x="116" y="62" width="168" height="122" rx="28" fill="url(#${u}b)"/><rect x="138" y="86" width="124" height="62" rx="18" fill="#17202e"/><circle cx="170" cy="117" r="15" fill="${a}"/><circle cx="230" cy="117" r="15" fill="${a}"/><circle cx="174" cy="112" r="4" fill="#fff"/><circle cx="234" cy="112" r="4" fill="#fff"/>` +
        `<rect x="164" y="160" width="72" height="12" rx="6" fill="#17202e"/><rect x="180" y="184" width="40" height="20" fill="#6e7a8c"/>` +
        `<rect x="122" y="202" width="156" height="104" rx="20" fill="url(#${u}b)"/><circle cx="200" cy="254" r="22" fill="${a}"/><circle cx="200" cy="254" r="10" fill="#17202e"/>` +
        `<rect x="66" y="210" width="40" height="84" rx="18" fill="${darken(c, .1)}"/><rect x="294" y="210" width="40" height="84" rx="18" fill="${darken(c, .1)}"/>` +
        `<rect x="140" y="306" width="40" height="34" rx="8" fill="${darken(c, .2)}"/><rect x="220" y="306" width="40" height="34" rx="8" fill="${darken(c, .2)}"/><rect x="128" y="330" width="62" height="12" rx="6" fill="#3a4354"/><rect x="210" y="330" width="62" height="12" rx="6" fill="#3a4354"/>`;
    }
  },
  heart: {
    re: /\b(hearts?|love)\b/, ground: 'none', color: '#e63462',
    draw({ c, u, defs }) {
      defs.push(rg(u + 'h', lighten(c, .35), darken(c, .2)));
      return `<path d="M200 340 C60 240 40 140 100 96 C150 62 190 84 200 124 C210 84 250 62 300 96 C360 140 340 240 200 340 Z" fill="url(#${u}h)"/><path d="M110 120 Q140 92 168 108" stroke="#fff" stroke-width="10" fill="none" stroke-linecap="round" opacity=".55"/>`;
    }
  },
  star: {
    re: /\b(stars?)\b/, ground: 'none', color: '#ffc928',
    draw({ c, u, defs }) {
      defs.push(rg(u + 's', lighten(c, .5), darken(c, .12)));
      const pts = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 78 : 170, a = -Math.PI / 2 + i * Math.PI / 5; pts.push(`${f(200 + Math.cos(a) * r)},${f(210 + Math.sin(a) * r)}`); }
      return `<polygon points="${pts.join(' ')}" fill="url(#${u}s)" stroke="${darken(c, .15)}" stroke-width="6" stroke-linejoin="round"/>`;
    }
  },
  apple: {
    re: /\b(apples?|fruits?|tomato|cherry|cherries)\b/, ground: 'table', color: '#d92d2d',
    draw({ c, u, defs }) {
      defs.push(rg(u + 'a', lighten(c, .4), darken(c, .22)));
      return shadow(200, 110) + `<path d="M200 130 C150 70 60 110 70 210 C78 290 140 346 200 322 C260 346 322 290 330 210 C340 110 250 70 200 130Z" fill="url(#${u}a)"/>` +
        `<path d="M200 132 Q204 100 222 78" stroke="#5b3d24" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M214 96 Q262 56 306 84 Q268 130 214 96Z" fill="#46a756"/><path d="M110 160 Q116 134 142 124" stroke="#fff" stroke-width="10" fill="none" stroke-linecap="round" opacity=".5"/>`;
    }
  },
  cup: {
    re: /\b(cups?|coffee|tea|mugs?|latte|cappuccino|chai)\b/, ground: 'table', color: '#f4f4f1',
    draw({ c, a }) {
      return `<ellipse cx="200" cy="330" rx="150" ry="20" fill="${darken(c, .1)}"/><ellipse cx="200" cy="322" rx="150" ry="20" fill="${c}"/>` +
        `<path d="M96 160 H304 Q304 320 200 320 Q96 320 96 160Z" fill="${c}"/><path d="M96 160 H304 Q304 320 200 320 Q96 320 96 160Z" fill="${darken(c, .12)}" opacity=".25"/>` +
        `<path d="M300 190 Q372 190 366 244 Q360 290 290 276" stroke="${c}" stroke-width="20" fill="none" stroke-linecap="round"/>` +
        `<ellipse cx="200" cy="160" rx="104" ry="22" fill="${darken(c, .12)}"/><ellipse cx="200" cy="162" rx="92" ry="16" fill="#6b3f26"/><ellipse cx="200" cy="160" rx="54" ry="8" fill="#8a5636" opacity=".8"/>` +
        `<path d="M160 120 Q140 90 164 64 Q184 40 164 14 M230 124 Q212 96 236 72 Q254 50 238 22" stroke="#cfd5de" stroke-width="9" fill="none" stroke-linecap="round" opacity=".85"/>` +
        `<path d="M122 190 Q124 260 160 300" stroke="#fff" stroke-width="10" fill="none" stroke-linecap="round" opacity=".6"/><rect x="150" y="226" width="100" height="40" rx="12" fill="${a}" opacity=".0"/>`;
    }, accent: '#c0392b'
  },
  book: {
    re: /\b(books?|novel|diary|notebook|textbook)\b/, ground: 'table', color: '#2f6fed',
    draw({ c }) {
      let pages = ''; for (let i = 0; i < 6; i++) pages += `<line x1="86" y1="${290 + i * 5}" x2="326" y2="${290 + i * 5}" stroke="#d7d0be" stroke-width="2"/>`;
      return shadow(206, 150) + `<path d="M70 120 L300 96 L334 130 L334 296 L104 322 L70 290 Z" fill="${darken(c, .3)}"/>` +
        `<path d="M70 120 L300 96 L334 130 L104 156 Z" fill="${lighten(c, .15)}"/><path d="M70 120 L104 156 L104 322 L70 290Z" fill="${darken(c, .45)}"/>` +
        `<path d="M104 156 L334 130 L334 296 L104 322 Z" fill="${c}"/><path d="M126 200 L312 180" stroke="#fff" stroke-width="10" opacity=".85" stroke-linecap="round"/><path d="M126 228 L270 213" stroke="#fff" stroke-width="6" opacity=".6" stroke-linecap="round"/>` +
        `<path d="M104 322 L334 296 L334 308 L104 336 Z" fill="#f1ead8"/>` + pages;
    }
  },
  laptop: {
    re: /\b(laptops?|computers?|macbook|notebook pc|pc)\b/, ground: 'table', color: '#aeb6c4',
    draw({ c, a }) {
      return shadow(200, 170) + `<rect x="82" y="70" width="236" height="170" rx="14" fill="${darken(c, .35)}"/><rect x="94" y="82" width="212" height="146" rx="6" fill="#16233a"/>` +
        `<rect x="106" y="96" width="90" height="10" rx="5" fill="#37d6c0"/><rect x="106" y="116" width="150" height="8" rx="4" fill="#4a6fa5"/><rect x="106" y="134" width="120" height="8" rx="4" fill="#4a6fa5"/><rect x="106" y="152" width="170" height="8" rx="4" fill="#4a6fa5"/><rect x="226" y="176" width="64" height="38" rx="6" fill="#2f6fed" opacity=".8"/>` +
        `<path d="M50 252 H350 L372 310 Q374 326 356 326 H44 Q26 326 28 310 Z" fill="${c}"/><path d="M50 252 H350 L356 270 H44Z" fill="${lighten(c, .3)}"/><rect x="164" y="304" width="72" height="8" rx="4" fill="${darken(c, .2)}"/>` +
        Array.from({ length: 3 }, (_, r) => Array.from({ length: 11 }, (_, k) => `<rect x="${72 + k * 22}" y="${274 + r * 9}" width="18" height="6" rx="1.5" fill="${darken(c, .25)}"/>`).join('')).join('');
    }
  },
  clock: {
    re: /\b(clocks?|watch(?:es)?|alarm clock)\b/, ground: 'none', color: '#ffffff', accent: '#e8453c',
    draw({ c, a }) {
      let marks = ''; for (let i = 0; i < 12; i++) { const t = i * Math.PI / 6; marks += `<line x1="${f(200 + Math.cos(t) * 128)}" y1="${f(190 + Math.sin(t) * 128)}" x2="${f(200 + Math.cos(t) * (i % 3 ? 144 : 154))}" y2="${f(190 + Math.sin(t) * (i % 3 ? 144 : 154))}" stroke="#2a3040" stroke-width="${i % 3 ? 5 : 9}" stroke-linecap="round"/>`; }
      return `<circle cx="200" cy="190" r="178" fill="#2a3040"/><circle cx="200" cy="190" r="164" fill="${c}"/>` + marks +
        `<line x1="200" y1="190" x2="200" y2="96" stroke="#2a3040" stroke-width="10" stroke-linecap="round"/><line x1="200" y1="190" x2="264" y2="228" stroke="#2a3040" stroke-width="14" stroke-linecap="round"/><line x1="200" y1="190" x2="146" y2="274" stroke="${a}" stroke-width="5" stroke-linecap="round"/><circle cx="200" cy="190" r="12" fill="${a}"/>`;
    }
  },
  umbrella: {
    re: /\b(umbrellas?|parasol)\b/, ground: 'none', color: '#e8453c',
    draw({ c }) {
      return `<path d="M40 190 Q40 40 200 40 Q360 40 360 190 Q330 160 300 190 Q270 160 240 190 Q220 160 200 190 Q180 160 160 190 Q130 160 100 190 Q70 160 40 190Z" fill="${c}"/>` +
        `<path d="M200 40 Q160 60 160 190 M200 40 Q240 60 240 190 M200 40 Q100 70 100 190 M200 40 Q300 70 300 190" stroke="${darken(c, .25)}" stroke-width="4" fill="none" opacity=".7"/><path d="M200 24 V40" stroke="#5a606c" stroke-width="8" stroke-linecap="round"/>` +
        `<path d="M200 190 V320 Q200 352 168 346" stroke="#3a4354" stroke-width="12" fill="none" stroke-linecap="round"/>`;
    }
  },
  lighthouse: {
    re: /\b(light ?houses?)\b/, ground: 'water', color: '#f4f4f1', accent: '#e8453c',
    draw({ c, a }) {
      return `<path d="M30 340 Q120 290 200 300 Q290 290 370 340Z" fill="#6b7280"/><path d="M150 310 L170 130 H230 L250 310Z" fill="${c}"/><path d="M160 250 L164 200 H236 L240 250Z" fill="${a}"/><path d="M168 178 L172 140 H228 L232 178Z" fill="${a}"/>` +
        `<rect x="158" y="118" width="84" height="14" fill="#3a4354"/><rect x="170" y="78" width="60" height="42" fill="#fff4b8"/><rect x="170" y="78" width="60" height="42" fill="none" stroke="#3a4354" stroke-width="5"/><path d="M160 78 L200 42 L240 78Z" fill="${a}"/>` +
        `<path d="M170 98 L20 60 L20 140Z" fill="#fff4b8" opacity=".4"/><path d="M230 98 L380 60 L380 140Z" fill="#fff4b8" opacity=".4"/><rect x="188" y="276" width="24" height="34" rx="12" fill="#3a4354"/>`;
    }
  },
  tent: {
    re: /\b(tents?|camp(?:ing|site)?)\b/, ground: 'grass', color: '#f08a24',
    draw({ c }) {
      return shadow(200, 175) + `<path d="M30 340 L200 70 L370 340Z" fill="${c}"/><path d="M200 70 L370 340 L270 340Z" fill="${darken(c, .22)}"/><path d="M200 70 L154 340 L246 340Z" fill="${darken(c, .5)}"/><path d="M200 70 L200 340" stroke="${darken(c, .6)}" stroke-width="3"/>` +
        `<path d="M200 60 V40 L226 50 L200 60Z" fill="#e53935"/>` +
        `<path d="M330 340 Q320 306 340 292 Q344 310 356 304 Q362 330 350 340Z" fill="#f4c20d"/><path d="M338 340 Q334 322 344 312 Q350 328 346 340Z" fill="#e8453c"/>`;
    }
  },
  snowman: {
    re: /\b(snow ?m[ae]n|snow ?man)\b/, ground: 'snow', color: '#ffffff',
    draw({ c }) {
      return shadow(200, 110) + `<circle cx="200" cy="270" r="76" fill="#eef4fb"/><circle cx="200" cy="170" r="56" fill="#f4f8fd"/><circle cx="200" cy="96" r="42" fill="#fff"/>` +
        `<rect x="164" y="30" width="72" height="34" fill="#2a3040"/><rect x="148" y="58" width="104" height="10" rx="5" fill="#2a3040"/><rect x="164" y="48" width="72" height="8" fill="#e8453c"/>` +
        `<circle cx="186" cy="88" r="5" fill="#1b1d22"/><circle cx="214" cy="88" r="5" fill="#1b1d22"/><path d="M200 98 L246 106 L200 112Z" fill="#f08a24"/><path d="M180 116 Q200 130 220 116" stroke="#1b1d22" stroke-width="3" fill="none"/>` +
        `<path d="M160 132 H240 V148 H160Z" fill="#e8453c"/><path d="M146 168 L84 130 M254 168 L316 130" stroke="#6b4a33" stroke-width="8" stroke-linecap="round"/><circle cx="200" cy="170" r="7" fill="#2a3040"/><circle cx="200" cy="204" r="7" fill="#2a3040"/><circle cx="200" cy="262" r="8" fill="#2a3040"/>`;
    }
  }
};

const ORDER = Object.keys(SUBJECTS);

// Find the things to draw, in the order they appear in the prompt (max 3).
function findSubjects(text) {
  const t = String(text || '').toLowerCase();
  const hits = [];
  for (const id of ORDER) {
    const m = SUBJECTS[id].re.exec(t);
    if (m) hits.push({ id, at: m.index, word: m[0] });
  }
  // "bike" inside "motorbike" etc. is fine; a bigger word can swallow a smaller one ("school bus" vs "bus")
  hits.sort((a, b) => a.at - b.at);
  // "star fish" / "love bird": a concrete thing wins over the abstract ones
  const concrete = hits.filter(h => !['heart', 'star'].includes(h.id));
  const list = concrete.length ? concrete : hits;
  const seen = new Set(); const out = [];
  for (const h of list) { if (!seen.has(h.id)) { seen.add(h.id); out.push(h); } }
  return out.slice(0, 3);
}

// Colour words next to a subject: "a red car", "blue sports car", "car in yellow"
const COLOR_WORDS = {
  red: '#d83a34', crimson: '#b3202f', orange: '#f08a24', yellow: '#f4c20d', gold: '#e3b23c', golden: '#e3b23c', green: '#3da35d', lime: '#8fcf3c', teal: '#1a9a98',
  cyan: '#2cc2d9', blue: '#2f6fed', navy: '#1c2f6e', indigo: '#4b3fb5', purple: '#7c4dcc', violet: '#8a5cf0', pink: '#ee6fa3', magenta: '#d03ba6', brown: '#8a5a3a',
  white: '#f4f4f4', black: '#2a2d35', grey: '#8a919f', gray: '#8a919f', silver: '#b8bec9', maroon: '#7a1f33', peach: '#f9b48f', mint: '#8fe3c0', saffron: '#f4882a'
};
function colorFor(text, subjectWord) {
  const t = String(text || '').toLowerCase();
  const i = t.indexOf(subjectWord);
  const before = t.slice(Math.max(0, i - 28), i).split(/[\s,]+/).reverse();
  for (const w of before.slice(0, 3)) if (COLOR_WORDS[w]) return COLOR_WORDS[w];
  const after = /^\s*(?:in|coloured|colored|painted)\s+(\w+)/.exec(t.slice(i + subjectWord.length));
  if (after && COLOR_WORDS[after[1]]) return COLOR_WORDS[after[1]];
  return null;
}

// Draws the subjects on a scene. ctx: { W, H, mood, night, r, text }
function composeSubjects(subjects, ctx) {
  const { W, H, mood, text } = ctx;
  const defs = [];
  let body = '';
  const kinds = subjects.map(s => SUBJECTS[s.id].ground);
  const kind = kinds.find(k => k === 'road') || kinds.find(k => k === 'water') || kinds.find(k => k === 'sky') || kinds.find(k => k === 'table') || kinds.find(k => k === 'snow') || kinds.find(k => k === 'grass') || 'none';
  const night = Boolean(ctx.night);
  const horizon = H * (kind === 'sky' ? 0.9 : kind === 'table' ? 0.74 : 0.7);

  // ---------- backdrop ----------
  defs.push(lg('bgSky', mood.sky));
  if (kind === 'table') {
    defs.push(lg('bgWall', [lighten(mood.sky[2], .45), lighten(mood.sky[1], .55)]), lg('bgTable', ['#c79a68', '#a97c4e']));
    body += `<rect width="${W}" height="${H}" fill="url(#bgWall)"/><rect x="0" y="${f(horizon)}" width="${W}" height="${f(H - horizon)}" fill="url(#bgTable)"/><rect x="0" y="${f(horizon)}" width="${W}" height="6" fill="#8d6638" opacity=".5"/>` +
      `<circle cx="${f(W * .82)}" cy="${f(H * .2)}" r="${f(W * .12)}" fill="#fff" opacity=".35"/>`;
  } else {
    body += `<rect width="${W}" height="${H}" fill="url(#bgSky)"/>`;
    if (night || mood.stars > 0.4) for (let i = 0; i < 90; i++) body += `<circle cx="${f(ctx.r() * W)}" cy="${f(ctx.r() * horizon * 0.8)}" r="${f(0.6 + ctx.r() * 1.6)}" fill="#fff" opacity="${f(0.3 + ctx.r() * 0.7)}"/>`;
    const sx = W * 0.78, sy = H * 0.17;
    if (night) body += `<circle cx="${f(sx)}" cy="${f(sy)}" r="${f(W * .12)}" fill="#f4f1d6" opacity=".18"/><circle cx="${f(sx)}" cy="${f(sy)}" r="${f(W * .045)}" fill="#f4f1d6"/>`;
    else body += `<circle cx="${f(sx)}" cy="${f(sy)}" r="${f(W * .16)}" fill="${mood.sun}" opacity=".35"/><circle cx="${f(sx)}" cy="${f(sy)}" r="${f(W * .05)}" fill="${mood.sun}"/>`;
    if (!night) for (let i = 0; i < 3; i++) {
      const cx = ctx.r() * W, cy = H * (0.08 + ctx.r() * 0.2), s = 50 + ctx.r() * 70;
      body += `<g fill="#fff" opacity=".8"><ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(s)}" ry="${f(s * .36)}"/><ellipse cx="${f(cx - s * .4)}" cy="${f(cy + 5)}" rx="${f(s * .55)}" ry="${f(s * .28)}"/><ellipse cx="${f(cx + s * .45)}" cy="${f(cy + 4)}" rx="${f(s * .6)}" ry="${f(s * .3)}"/></g>`;
    }
    if (kind !== 'sky') {
      // distant hills
      body += `<path d="M0 ${f(horizon)} Q${f(W * .2)} ${f(horizon - H * .12)} ${f(W * .4)} ${f(horizon - H * .03)} T${f(W * .8)} ${f(horizon - H * .06)} T${W} ${f(horizon - H * .02)} V${H} H0Z" fill="${darken(mood.ground, night ? .1 : -0)}" opacity=".55"/>`;
    }
    if (kind === 'sky') {
      body += `<g fill="#fff" opacity=".75">` + Array.from({ length: 5 }, () => { const cx = ctx.r() * W, cy = H * (0.5 + ctx.r() * 0.45), s = 60 + ctx.r() * 90; return `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(s)}" ry="${f(s * .3)}"/>`; }).join('') + `</g>`;
    }
  }

  // ---------- ground ----------
  if (kind === 'road') {
    defs.push(lg('gRoad', ['#4a4f5a', '#2d3038']), lg('gGrass', [lighten(mood.ground, .1), darken(mood.ground, .25)]));
    body += `<rect x="0" y="${f(horizon - 4)}" width="${W}" height="${f(H - horizon + 4)}" fill="url(#gGrass)"/><rect x="0" y="${f(horizon + H * .06)}" width="${W}" height="${f(H * .3)}" fill="url(#gRoad)"/>`;
    for (let x = 10; x < W; x += 110) body += `<rect x="${x}" y="${f(horizon + H * .06 + H * .14)}" width="64" height="7" rx="3" fill="#f4f1d6" opacity=".85"/>`;
  } else if (kind === 'water') {
    defs.push(lg('gWater', [lighten(mood.water, .15), darken(mood.water, .35)]));
    body += `<rect x="0" y="${f(horizon)}" width="${W}" height="${f(H - horizon)}" fill="url(#gWater)"/>`;
    for (let i = 0; i < 22; i++) { const y = horizon + 10 + ctx.r() * (H - horizon - 14), x = ctx.r() * W, w = 36 + ctx.r() * 90; body += `<path d="M${f(x)} ${f(y)} q${f(w / 4)} -7 ${f(w / 2)} 0 t${f(w / 2)} 0" stroke="#fff" stroke-width="2.2" fill="none" opacity=".3" stroke-linecap="round"/>`; }
  } else if (kind === 'grass' || kind === 'snow') {
    const g = kind === 'snow' ? '#e8eff7' : mood.ground;
    defs.push(lg('gGrass', [lighten(g, .12), darken(g, .28)]));
    body += `<rect x="0" y="${f(horizon)}" width="${W}" height="${f(H - horizon)}" fill="url(#gGrass)"/>`;
    if (kind === 'grass') for (let i = 0; i < 40; i++) { const x = ctx.r() * W, y = horizon + 14 + ctx.r() * (H - horizon - 24); body += `<path d="M${f(x)} ${f(y)} l-3 -12 M${f(x)} ${f(y)} l1 -14 M${f(x)} ${f(y)} l4 -11" stroke="${lighten(mood.ground, .25)}" stroke-width="2" opacity=".55" stroke-linecap="round"/>`; }
  }

  // ---------- subjects ----------
  const n = subjects.length;
  const size = n === 1 ? Math.min(W, H) * 0.78 : n === 2 ? Math.min(W / 2, H) * 0.86 : Math.min(W / 3, H) * 0.9;
  const scale = size / 400;
  const groundY = kind === 'sky' ? H * 0.5 : kind === 'table' ? horizon + H * 0.06 : horizon + (H - horizon) * (kind === 'road' ? 0.52 : 0.55);
  subjects.forEach((s, i) => {
    const def = SUBJECTS[s.id];
    const own = colorFor(text, s.word);
    const c = own || def.color;
    const a = def.accent || (own ? darken(own, .3) : darken(def.color, .3));
    const u = `s${i}`;
    const sub = def.draw({ c, a, u, defs, r: ctx.r });
    const cx = n === 1 ? W / 2 : W * ((i + 0.5) / n);
    const ty = def.ground === 'none' || def.ground === 'sky' ? (H - size) / 2 - 10 : groundY - 340 * scale;
    body += `<g transform="translate(${f(cx - 200 * scale)} ${f(ty)}) scale(${f(scale * 1000) / 1000})">${sub}</g>`;
  });
  return { defs: defs.join(''), body, kind };
}

module.exports = { SUBJECTS, findSubjects, composeSubjects, COLOR_WORDS };
