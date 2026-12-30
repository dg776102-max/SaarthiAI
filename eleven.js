'use strict';
// ElevenLabs voices for Saarthi: account voices, the public voice library, speech with word timings, and speech-to-text.
// The key is read from ELEVENLABS_API_KEY and never leaves the server.
const BASE = 'https://api.elevenlabs.io';
const FORMATS = ['mp3_44100_128', 'mp3_44100_64', 'mp3_22050_32', 'mp3_44100_192'];
const FALLBACK_MODELS = [
  { id: 'eleven_v3', name: 'Eleven v3', limit: 5000 },
  { id: 'eleven_multilingual_v2', name: 'Multilingual v2', limit: 10000 },
  { id: 'eleven_flash_v2_5', name: 'Flash v2.5', limit: 40000 },
];
const VOICE_ID = /^[A-Za-z0-9]{10,64}$/;
const num = (v, lo, hi, dflt) => Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Number(v))) : dflt;
const tagged = model => /^eleven_v[34]/.test(model);
const stripTags = text => String(text).replace(/\[[^\[\]\n]{1,40}\]/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();

function createEleven({ key = process.env.ELEVENLABS_API_KEY, fetchImpl = fetch } = {}) {
  key = String(key || '').trim();
  const cache = new Map();
  const enabled = () => Boolean(key);

  async function call(path, { method = 'GET', body, form, timeout = 30000 } = {}) {
    if (!key) throw Object.assign(new Error('Voices are not set up yet on this server.'), { status: 503 });
    const headers = { 'xi-api-key': key };
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetchImpl(BASE + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined), signal: AbortSignal.timeout(timeout) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const d = data && data.detail;
      const code = String((d && (d.status || d.code)) || '');
      const message = String((d && (d.message || (typeof d === 'string' ? d : ''))) || (Array.isArray(d) && d[0] && d[0].msg) || 'ElevenLabs request failed (' + res.status + ').');
      throw Object.assign(new Error(message.split(key).join('[key]').slice(0, 240)), { status: res.status === 429 ? 429 : 502, code, upstream: res.status });
    }
    return data;
  }
  async function cached(name, ms, make) {
    const hit = cache.get(name);
    if (hit && Date.now() - hit.at < ms) return hit.value;
    const value = await make();
    cache.set(name, { at: Date.now(), value });
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    return value;
  }
  const voiceOf = v => ({
    id: v.voice_id, name: v.name, preview: v.preview_url || '', category: v.category || '',
    description: v.description || '', owner: v.public_owner_id || '',
    labels: Object.values(Object.assign({}, v.labels || { gender: v.gender, age: v.age, accent: v.accent, use: v.use_case, style: v.descriptive, language: v.language })).filter(Boolean).map(x => String(x).replace(/_/g, ' ')).slice(0, 6),
    gender: (v.labels && v.labels.gender) || v.gender || '', accent: (v.labels && v.labels.accent) || v.accent || '',
    settings: v.settings || null,
  });

  async function voices() {
    return cached('voices', 5 * 60000, async () => {
      const out = [];
      let token = '';
      for (let i = 0; i < 20; i++) {
        const data = await call('/v2/voices?page_size=100' + (token ? '&next_page_token=' + encodeURIComponent(token) : ''));
        out.push(...(data.voices || []).map(voiceOf));
        token = data.has_more ? data.next_page_token : '';
        if (!token) break;
      }
      return out;
    });
  }
  async function library(query = {}) {
    const params = new URLSearchParams({ page_size: '48', page: String(Math.floor(num(query.page, 0, 2000, 0))) });
    for (const name of ['search', 'gender', 'age', 'accent', 'language', 'category', 'use_cases']) {
      const value = String(query[name] || '').trim().slice(0, 60);
      if (value) params.set(name, value);
    }
    return cached('lib:' + params, 5 * 60000, async () => {
      const data = await call('/v1/shared-voices?' + params);
      return { voices: (data.voices || []).map(voiceOf), more: Boolean(data.has_more), total: data.total_count || 0 };
    });
  }
  async function models() {
    return cached('models', 30 * 60000, async () => {
      const data = await call('/v1/models').catch(() => null);
      const list = (Array.isArray(data) ? data : []).filter(m => m.can_do_text_to_speech).map(m => ({
        id: m.model_id, name: m.name, about: m.description || '',
        style: m.can_use_style !== false, boost: m.can_use_speaker_boost !== false,
        limit: m.maximum_text_length_per_request || m.max_characters_request_free_user || 5000,
        languages: (m.languages || []).map(l => ({ id: l.language_id, name: l.name })),
      }));
      const all = list.length ? list : FALLBACK_MODELS.map(m => Object.assign({ about: '', style: true, boost: true, languages: [] }, m));
      return all.map(m => Object.assign(m, { tags: tagged(m.id) }));
    });
  }
  async function speak(input = {}, { mayAddVoice = false } = {}) {
    const voiceId = String(input.voiceId || '');
    if (!VOICE_ID.test(voiceId)) throw Object.assign(new Error('Pick a voice first.'), { status: 400 });
    const model = /^eleven_[a-z0-9_]{2,40}$/.test(input.modelId || '') ? input.modelId : 'eleven_flash_v2_5';
    let text = String(input.text || '').trim();
    if (!tagged(model)) text = stripTags(text);
    if (!text) throw Object.assign(new Error('There is nothing to say.'), { status: 400 });
    const s = input.settings || {};
    let stability = num(s.stability, 0, 1, 0.5);
    if (model === 'eleven_v3') stability = Math.round(stability * 2) / 2;
    const body = { text, model_id: model, voice_settings: {
      stability, similarity_boost: num(s.similarity, 0, 1, 0.75), style: num(s.style, 0, 1, 0),
      speed: num(s.speed, 0.7, 1.2, 1), use_speaker_boost: s.boost !== false,
    } };
    if (/^[a-z]{2,3}$/.test(input.language || '') && !/multilingual/.test(model)) body.language_code = input.language;
    if (Number.isInteger(input.seed) && input.seed >= 0) body.seed = input.seed;
    if (['auto', 'on', 'off'].includes(input.normalize)) body.apply_text_normalization = input.normalize;
    const format = FORMATS.includes(input.format) ? input.format : 'mp3_44100_128';
    const path = '/v1/text-to-speech/' + voiceId + '/with-timestamps?output_format=' + format;
    let data;
    try { data = await call(path, { method: 'POST', body, timeout: 90000 }); }
    catch (err) {
      // A library voice sometimes has to be saved to the account before it can speak.
      const missing = /voice_not_found|voice_does_not_exist/i.test(err.code + ' ' + err.message);
      if (!missing || !mayAddVoice || !/^[A-Za-z0-9]{10,128}$/.test(input.owner || '')) throw err;
      await call('/v1/voices/add/' + input.owner + '/' + voiceId, { method: 'POST', body: { new_name: String(input.name || 'Saarthi voice').slice(0, 80) } });
      cache.delete('voices');
      data = await call(path, { method: 'POST', body, timeout: 90000 });
    }
    if (!data.audio_base64) throw Object.assign(new Error('No audio came back.'), { status: 502 });
    return { audio: data.audio_base64, mime: 'audio/mpeg', alignment: data.alignment || data.normalized_alignment || null, characters: text.length };
  }
  async function transcribe(audio, mime, language) {
    if (!Buffer.isBuffer(audio) || audio.length < 800) return '';
    let last;
    for (const model of ['scribe_v2', 'scribe_v1']) {
      const form = new FormData();
      form.append('model_id', model);
      form.append('file', new Blob([audio], { type: mime || 'audio/webm' }), 'speech.' + (/mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : 'webm'));
      form.append('tag_audio_events', 'false');
      if (/^[a-z]{2,3}$/.test(language || '')) form.append('language_code', language);
      try { return String((await call('/v1/speech-to-text', { method: 'POST', form, timeout: 45000 })).text || '').trim(); }
      catch (err) { last = err; if (err.upstream !== 400 && err.upstream !== 422) break; }
    }
    throw last;
  }
  return { enabled, voices, library, models, speak, transcribe };
}
module.exports = { createEleven, stripTags, tagged };
