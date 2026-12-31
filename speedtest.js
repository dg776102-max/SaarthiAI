'use strict';
// Speed test for chosen NVIDIA models. Runs once at startup only when MODEL_SPEED_TEST lists model ids.
// It never changes which models Saarthi uses.
const PROMPT = 'Write a Python function that merges overlapping intervals. Reply with the code only.';

async function once({ url, key, model, fetchImpl = fetch, timeoutMs = 120000 }) {
  const t0 = Date.now();
  let first = 0, text = '';
  try {
    const r = await fetchImpl(url + '/chat/completions', { method: 'POST', signal: AbortSignal.timeout(timeoutMs),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: PROMPT }], max_tokens: 700, temperature: 0.2, stream: true }) });
    if (r.status !== 200) return { status: r.status, total: Date.now() - t0 };
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of r.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n'); buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
        let delta; try { delta = JSON.parse(line.slice(5)).choices?.[0]?.delta; } catch (_) { continue; }
        const piece = (delta && (delta.content || delta.reasoning_content || delta.reasoning)) || '';
        if (piece && !first) first = Date.now() - t0;
        text += piece;
      }
    }
    return { status: 200, first, total: Date.now() - t0, chars: text.length };
  } catch (e) { return { status: e && e.name === 'TimeoutError' ? 'timeout' : 'error', first, total: Date.now() - t0 }; }
}

async function speedTest({ url, key, models, log, rounds = 4, fetchImpl }) {
  const show = x => `status=${x.status} firstWord=${x.first || '-'}ms total=${x.total}ms chars=${x.chars || 0}`;
  for (const model of models) {
    for (let i = 1; i <= rounds; i++) log(`[SPEED] ${model} one-at-a-time #${i} ${show(await once({ url, key, model, fetchImpl }))}`);
    const burst = await Promise.all([1, 2, 3].map(() => once({ url, key, model, fetchImpl })));
    burst.forEach((x, i) => log(`[SPEED] ${model} three-at-once #${i + 1} ${show(x)}`));
  }
  log('[SPEED] done');
}

module.exports = { once, speedTest };
