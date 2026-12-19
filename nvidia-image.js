'use strict';

const endpoint = String(process.env.NVIDIA_IMAGE_ENDPOINT || 'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-dev').trim();
const timeoutMs = Math.max(1000, Math.min(300000, Number(process.env.NVIDIA_IMAGE_TIMEOUT_MS || 120000)));

function abortError() {
  return Object.assign(new Error('NVIDIA image generation cancelled.'), { name: 'AbortError' });
}

function safeProviderMessage(payload) {
  // Never include provider-controlled response text: it could echo credentials or sensitive input.
  const status = payload && typeof payload === 'object' && typeof payload.status === 'string'
    ? payload.status.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40)
    : '';
  return status ? ` Provider status: ${status}.` : '';
}

function imageDimensions(buffer) {
  // JPEG SOF markers carry the image dimensions. Scan safely without a dependency.
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < buffer.length) {
    if (buffer[offset] !== 0xff) { offset++; continue; }
    while (offset < buffer.length && buffer[offset] === 0xff) offset++;
    if (offset >= buffer.length) break;
    const marker = buffer[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if ([0xd8, 0x01, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7].includes(marker)) continue;
    if (offset + 1 >= buffer.length) break;
    const length = buffer.readUInt16BE(offset);
    if (length < 2 || offset + length > buffer.length) break;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 7) return null;
      return { height: buffer.readUInt16BE(offset + 3), width: buffer.readUInt16BE(offset + 5) };
    }
    offset += length;
  }
  return null;
}

async function generate({ prompt, signal } = {}) {
  const apiKey = String(process.env.NVIDIA_API_KEY || '').trim();
  if (!apiKey) throw new Error('NVIDIA image generation is not configured. Set NVIDIA_API_KEY.');
  if (signal && signal.aborted) throw abortError();
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('A non-empty image prompt is required.');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try {
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          text_prompts: [{ text: prompt, weight: 1 }],
          mode: 'base',
          steps: 50,
          cfg_scale: 3.5,
          seed: 0
        }),
        signal: controller.signal
      });
    } catch (error) {
      if (signal && signal.aborted) throw abortError();
      if (controller.signal.aborted) throw new Error(`NVIDIA image generation timed out after ${Math.round(timeoutMs / 1000)} seconds.`);
      throw new Error('Could not reach the NVIDIA image generation service.');
    }

    let data;
    try { data = await response.json(); }
    catch (_) { throw new Error(`NVIDIA returned an invalid JSON response (HTTP ${response.status}).`); }
    if (!response.ok) throw new Error(`NVIDIA image generation failed (HTTP ${response.status}).${safeProviderMessage(data)}`);

    const artifact = data && Array.isArray(data.artifacts) ? data.artifacts[0] : null;
    const finishReason = artifact && typeof artifact.finishReason === 'string' ? artifact.finishReason.toLowerCase() : '';
    if (finishReason && !['success', 'finished', 'complete', 'completed', 'stop'].includes(finishReason)) {
      throw new Error(finishReason.includes('filter') || finishReason.includes('safety')
        ? 'NVIDIA filtered the image request.'
        : 'NVIDIA image generation did not complete successfully.');
    }
    if (artifact && artifact.error) throw new Error('NVIDIA reported an image generation error.');
    if (!artifact || typeof artifact.base64 !== 'string' || !artifact.base64.trim()) {
      throw new Error('NVIDIA did not return image data.');
    }
    const encoded = artifact.base64.replace(/^data:image\/jpeg;base64,/i, '');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) || encoded.length % 4 === 1) throw new Error('NVIDIA returned invalid JPEG image data.');
    const buffer = Buffer.from(encoded, 'base64');
    if (!buffer.length) throw new Error('NVIDIA returned empty image data.');
    const size = imageDimensions(buffer);
    if (!size) throw new Error('NVIDIA image data was not a valid JPEG with readable dimensions.');
    return { buffer, ext: 'jpg', size };
  } finally {
    clearTimeout(timeout);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

function check() {
  return { ok: Boolean(String(process.env.NVIDIA_API_KEY || '').trim()) };
}

module.exports = { generate, check };
