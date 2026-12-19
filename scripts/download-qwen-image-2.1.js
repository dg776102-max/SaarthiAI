'use strict';
// Usage: node scripts/download-qwen-image-2.1.js /path/to/ComfyUI
// Downloads large model weights directly to the standard ComfyUI directories.
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

const root = path.resolve(process.argv[2] || '');
if (!process.argv[2]) {
  console.error('Usage: node scripts/download-qwen-image-2.1.js /path/to/ComfyUI');
  process.exit(2);
}
const repo = 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/main/';
const files = [
  ['diffusion_models', 'qwen_image_2.1_int8_convrot.safetensors'],
  ['text_encoders', 'qwen3vl_8b_int8_convrot.safetensors'],
  ['vae', 'qwen_image_2.1_vae_bf16.safetensors']
];

function download(url, destination, redirects = 0) {
  if (redirects > 10) return Promise.reject(new Error('Too many redirects.'));
  return new Promise((resolve, reject) => {
    const transport = url.startsWith('https:') ? https : http;
    const temp = `${destination}.part`;
    const out = fs.createWriteStream(temp);
    const req = transport.get(url, response => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        out.close(() => { try { fs.unlinkSync(temp); } catch (_) {} });
        response.resume();
        const next = new URL(response.headers.location, url).toString();
        download(next, destination, redirects + 1).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        out.close(() => { try { fs.unlinkSync(temp); } catch (_) {} });
        response.resume();
        reject(new Error(`HTTP ${response.statusCode} while downloading ${url}`));
        return;
      }
      const total = Number(response.headers['content-length']) || 0;
      let received = 0;
      response.on('data', chunk => {
        received += chunk.length;
        if (total) process.stderr.write(`\r  ${(received / 1048576).toFixed(0)} / ${(total / 1048576).toFixed(0)} MiB`);
      });
      response.pipe(out);
      out.on('finish', () => out.close(() => {
        process.stderr.write('\n');
        fs.renameSync(temp, destination);
        resolve();
      }));
      out.on('error', error => { try { fs.unlinkSync(temp); } catch (_) {} reject(error); });
    });
    req.on('error', error => { out.destroy(); try { fs.unlinkSync(temp); } catch (_) {} reject(error); });
  });
}

(async () => {
  for (const [folder, name] of files) {
    const destDir = path.join(root, 'models', folder);
    const dest = path.join(destDir, name);
    fs.mkdirSync(destDir, { recursive: true });
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1024 * 1024) {
      console.log(`Already present: ${dest}`);
      continue;
    }
    console.log(`Downloading ${name} to ${dest}`);
    await download(repo + folder + '/' + name + '?download=true', dest);
  }
  console.log('Model files downloaded. Restart ComfyUI and load the official Qwen-Image-2.1 text-to-image template.');
})().catch(error => { console.error(`Download failed: ${error.message}`); process.exitCode = 1; });
