'use strict';

const fs = require('fs');
const path = require('path');

const baseUrl = String(process.env.QWEN_COMFY_URL || 'http://127.0.0.1:8188').replace(/\/+$/, '');
const workflowFile = String(process.env.QWEN_COMFY_WORKFLOW_FILE || '').trim();
const promptNodeId = String(process.env.QWEN_COMFY_PROMPT_NODE_ID || '').trim();
const timeoutMs = Math.max(30000, Math.min(900000, Number(process.env.QWEN_COMFY_TIMEOUT_MS || 300000)));

async function request(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new Error(`ComfyUI returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  return response;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(Object.assign(new Error('Image generation cancelled.'), { name: 'AbortError' }));
    const done = () => { if (signal) signal.removeEventListener('abort', abort); resolve(); };
    const timer = setTimeout(done, ms);
    const abort = () => { clearTimeout(timer); reject(Object.assign(new Error('Image generation cancelled.'), { name: 'AbortError' })); };
    if (signal) signal.addEventListener('abort', abort, { once: true });
  });
}

function buildWorkflow(prompt) {
  if (!workflowFile) {
    throw new Error('Qwen-Image 2.1 is not configured. Set QWEN_COMFY_WORKFLOW_FILE to an API-format ComfyUI workflow exported from the official Qwen-Image-2.1 workflow.');
  }
  const file = path.resolve(workflowFile);
  let graph;
  try { graph = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`Cannot read Qwen ComfyUI API workflow at ${file}: ${error.message}`); }
  if (!graph || typeof graph !== 'object' || Array.isArray(graph)) throw new Error('The configured ComfyUI workflow must be an API-format JSON object.');
  const targets = promptNodeId ? [graph[promptNodeId]].filter(Boolean) : Object.values(graph);
  let injected = 0;
  for (const node of targets) {
    if (!node || typeof node !== 'object' || !node.inputs || typeof node.inputs !== 'object') continue;
    for (const key of Object.keys(node.inputs)) {
      if (/^(prompt|text|positive_prompt)$/i.test(key) && typeof node.inputs[key] === 'string') {
        node.inputs[key] = prompt;
        injected++;
      }
    }
  }
  if (!injected) throw new Error(promptNodeId
    ? `No text prompt input found in ComfyUI node ${promptNodeId}; check QWEN_COMFY_PROMPT_NODE_ID.`
    : 'No prompt/text input found in the ComfyUI API workflow. Set QWEN_COMFY_PROMPT_NODE_ID to the Qwen prompt node ID.');
  return graph;
}

async function generate({ prompt, signal }) {
  const workflow = buildWorkflow(String(prompt || '').slice(0, 4000));
  let queue;
  try {
    const r = await request(`${baseUrl}/prompt`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: workflow }), signal
    });
    queue = await r.json();
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error(`Cannot reach local ComfyUI at ${baseUrl}. Start ComfyUI with its API enabled and configure Qwen-Image 2.1. (${error.message})`);
  }
  if (!queue.prompt_id) throw new Error(`ComfyUI did not return a prompt ID: ${JSON.stringify(queue).slice(0, 400)}`);
  const deadline = Date.now() + timeoutMs;
  let image = null;
  while (Date.now() < deadline) {
    if (signal && signal.aborted) throw Object.assign(new Error('Image generation cancelled.'), { name: 'AbortError' });
    await sleep(1200, signal);
    const r = await request(`${baseUrl}/history/${encodeURIComponent(queue.prompt_id)}`, { signal });
    const history = await r.json();
    const record = history[queue.prompt_id];
    if (!record) continue;
    const outputs = record.outputs || {};
    for (const node of Object.values(outputs)) {
      if (!node || !Array.isArray(node.images)) continue;
      image = node.images.find(item => item && item.filename);
      if (image) break;
    }
    if (image) break;
    const status = record.status && record.status.status_str;
    if (status === 'error') throw new Error('ComfyUI reported an error while generating the Qwen image. Check the ComfyUI console and model files.');
  }
  if (!image) throw new Error(`ComfyUI image generation exceeded ${Math.round(timeoutMs / 1000)} seconds.`);
  const params = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '', type: image.type || 'output' });
  const out = await request(`${baseUrl}/view?${params}`, { signal });
  const buffer = Buffer.from(await out.arrayBuffer());
  const ext = path.extname(image.filename).replace(/^\./, '').toLowerCase() || 'png';
  return { buffer, ext, size: { width: Number(image.width) || 1024, height: Number(image.height) || 1024 } };
}

async function check() {
  if (!workflowFile) return { ok: false, reason: 'workflow_not_configured' };
  try {
    const response = await fetch(`${baseUrl}/system_stats`, { signal: AbortSignal.timeout(3000) });
    return { ok: response.ok, reason: response.ok ? '' : `http_${response.status}` };
  } catch (_) { return { ok: false, reason: 'comfyui_unavailable' }; }
}

module.exports = { generate, check, buildWorkflow };
