'use strict';
// VEXYL-TTS (open-source Indian-language TTS, self-hosted). Used for voice when VEXYL_TTS_URL is set.
const BASE = String(process.env.VEXYL_TTS_URL || '').replace(/\/+$/, '');
const KEY = String(process.env.VEXYL_TTS_API_KEY || '').trim();
const enabled = () => !!BASE;
function detectLang(text, hint) {
  if (typeof hint === 'string' && /^[a-z]{2}-[A-Z]{2}$/.test(hint)) return hint;
  const t = String(text);
  const map = [[/[\u0900-\u097F]/, 'hi-IN'], [/[\u0980-\u09FF]/, 'bn-IN'], [/[\u0B80-\u0BFF]/, 'ta-IN'], [/[\u0C00-\u0C7F]/, 'te-IN'], [/[\u0D00-\u0D7F]/, 'ml-IN'], [/[\u0C80-\u0CFF]/, 'kn-IN'], [/[\u0A80-\u0AFF]/, 'gu-IN'], [/[\u0A00-\u0A7F]/, 'pa-IN'], [/[\u0B00-\u0B7F]/, 'or-IN']];
  for (const [re, l] of map) if (re.test(t)) return l;
  return 'en-US';
}
async function synth(text, { lang, style } = {}) {
  const h = { 'Content-Type': 'application/json', ...(KEY ? { 'X-API-Key': KEY } : {}) };
  const r = await fetch(BASE + '/batch/synthesize', { method: 'POST', headers: h, signal: AbortSignal.timeout(20000), body: JSON.stringify({ text: String(text).slice(0, 5000), lang: detectLang(text, lang), style: ['default', 'warm', 'formal'].includes(style) ? style : 'default' }) });
  if (!r.ok) throw new Error('VEXYL submit HTTP ' + r.status);
  const { job_id } = await r.json();
  const t0 = Date.now();
  while (Date.now() - t0 < 80000) {
    await new Promise(ok => setTimeout(ok, 700));
    const g = await fetch(BASE + '/batch/result/' + encodeURIComponent(job_id), { headers: h, signal: AbortSignal.timeout(20000) });
    if (g.status === 202) continue;
    if (!g.ok) throw new Error('VEXYL result HTTP ' + g.status);
    const j = await g.json();
    if (!j.audio_b64) throw new Error('VEXYL returned no audio');
    return Buffer.from(j.audio_b64, 'base64');
  }
  throw new Error('VEXYL timed out');
}
module.exports = { enabled, synth, detectLang };
