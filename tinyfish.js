'use strict';
// TinyFish tools: Fetch (read pages, JS rendered), Agent (does a goal on a live website), Research (deep report with citations).
const crypto = require('crypto');
const key = () => String(process.env.TINYFISH_API_KEY || '').trim();
const enabled = () => !!key();
const H = () => ({ 'X-API-Key': key(), 'Content-Type': 'application/json', Accept: 'application/json' });
const jobs = new Map();
const clean = s => String(s || '').replace(/sk-[A-Za-z0-9_-]{10,}/g, '***');

function pickText(o, depth = 0) {
  if (!o || depth > 4) return '';
  if (typeof o === 'string') return o;
  for (const k of ['markdown', 'content', 'text', 'html', 'body']) if (typeof o[k] === 'string' && o[k]) return o[k];
  return '';
}
async function fetchPages(urls, format = 'markdown') {
  const list = (Array.isArray(urls) ? urls : [urls]).map(String).filter(u => /^https?:\/\//i.test(u)).slice(0, 5);
  if (!list.length) throw new Error('Give at least one http(s) link.');
  const r = await fetch((process.env.TINYFISH_FETCH_URL || 'https://api.fetch.tinyfish.ai'), { method: 'POST', headers: H(), signal: AbortSignal.timeout(60000), body: JSON.stringify({ urls: list, format }) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {}
  if (!r.ok) throw new Error(`TinyFish Fetch HTTP ${r.status} ${clean(t).slice(0, 160)}`);
  const arr = Array.isArray(j) ? j : (j && (j.results || j.pages || j.data)) || [];
  return arr.map((p, i) => ({
    url: p.url || p.final_url || list[i] || '',
    final_url: p.final_url || p.url || list[i] || '',
    title: p.title || (p.metadata && p.metadata.title) || '',
    text: clean(pickText(p) || pickText(p.result) || pickText(p.document)).slice(0, 20000),
    image_links: Array.isArray(p.image_links) ? p.image_links.slice(0, 30).map(x => typeof x === 'string' ? x : (x.url || x.src || '')).filter(Boolean) : [],
    error: p.error ? (p.error.message || String(p.error.code || p.error)) : ''
  }));
}
async function runAgent({ url, goal }, onStep) {
  const r = await fetch(((process.env.TINYFISH_AGENT_URL || 'https://agent.tinyfish.ai') + '/v1/automation/run-sse'), { method: 'POST', headers: { ...H(), Accept: 'text/event-stream' }, signal: AbortSignal.timeout(10 * 60000), body: JSON.stringify({ url, goal }) });
  if (!r.ok) throw new Error(`TinyFish Agent HTTP ${r.status} ${clean(await r.text()).slice(0, 160)}`);
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', result = null, status = '';
  for (;;) {
    const x = await rd.read(); if (x.done) break;
    buf += dec.decode(x.value, { stream: true });
    let i; while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      try { const e = JSON.parse(line.slice(5)); const ty = String(e.type || e.event || '').toUpperCase();
        if (onStep && (e.purpose || e.message || e.action)) onStep(String(e.purpose || e.message || e.action).slice(0, 140));
        if (ty === 'COMPLETE' || e.result !== undefined) { result = e.result !== undefined ? e.result : e; status = String(e.status || ''); }
        if (/ERROR|FAILED/.test(ty) || /FAIL/i.test(String(e.status || ''))) throw new Error(clean(JSON.stringify(e.error || e.message || e)).slice(0, 200));
      } catch (err) { if (err instanceof SyntaxError) continue; throw err; }
    }
  }
  if (result == null) throw new Error('The agent finished without a result.');
  return { status, result };
}
async function runResearch({ query }, onStep) {
  const r = await fetch(((process.env.TINYFISH_AGENT_URL || 'https://agent.tinyfish.ai') + '/v1/automation/run-research'), { method: 'POST', headers: H(), signal: AbortSignal.timeout(15 * 60000), body: JSON.stringify({ query, mode: 'deep' }) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {}
  if (!r.ok || !j) throw new Error(`TinyFish Research HTTP ${r.status} ${clean(t).slice(0, 160)}`);
  const d = j.deep_result || j.result || j;
  if (!d || (j.status && /fail|error/i.test(j.status) && !d.result)) throw new Error(clean(JSON.stringify(j.error || j)).slice(0, 200));
  return { report: typeof d.result === 'string' ? d.result : JSON.stringify(d.result || d, null, 2), citations: d.citations || [] };
}
function startJob(kind, params, fn, owner) {
  const id = crypto.randomBytes(8).toString('hex');
  const job = { id, kind, owner, status: 'running', step: 'Starting…', created: Date.now() };
  jobs.set(id, job);
  fn(params, s => { job.step = s; }).then(res => { job.result = res; job.status = 'done'; job.step = 'Done'; }, e => { job.status = 'error'; job.error = clean(e.message).slice(0, 300); job.step = 'Failed'; });
  return job;
}
const pub = j => ({ id: j.id, kind: j.kind, status: j.status, step: j.step, error: j.error || '', result: j.status === 'done' ? j.result : undefined });
setInterval(() => { for (const [id, j] of jobs) if (Date.now() - j.created > 3600000) jobs.delete(id); }, 600000).unref();
module.exports = { enabled, fetchPages, runAgent, runResearch, startJob, jobs, pub };
