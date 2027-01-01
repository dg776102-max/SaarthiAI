'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const start = server.indexOf('async function tinyFishImages(');
const end = server.indexOf('\n}\n\nasync function findImages', start) + 2;
assert.ok(start >= 0 && end > start, 'TinyFish image search function must exist');
const source = server.slice(start, end);

function loadTinyFishImageSearch() {
  const fakeTinyFish = {
    fetchPages: async urls => urls.map(url => ({
      url,
      final_url: url,
      title: 'Example image page',
      text: '',
      image_links: ['https://images.unsplash.com/photo-12345']
    }))
  };
  const isHttpUrl = value => {
    try { return ['http:', 'https:'].includes(new URL(value).protocol); }
    catch (_) { return false; }
  };
  const plainText = value => String(value || '').replace(/<[^>]*>/g, '').trim();
  return new Function('TINYFISH_KEY', 'fetch', 'require', 'isHttpUrl', 'plainText', 'console', 'URL', 'AbortSignal',
    source + '\nreturn tinyFishImages;')(
      'test-key',
      async () => ({ ok: true, json: async () => ({ results: [{ url: 'https://example.com/gallery', title: 'Example' }] }) }),
      name => name === './tinyfish' ? fakeTinyFish : require(name),
      isHttpUrl,
      plainText,
      { log() {} },
      URL,
      AbortSignal
    );
}

test('TinyFish image search extracts image_links without a temporal-dead-zone crash', async () => {
  const search = loadTinyFishImageSearch();
  const images = await search('cats', 4);
  assert.equal(images.length, 1);
  assert.equal(images[0].url, 'https://images.unsplash.com/photo-12345');
  assert.equal(images[0].credit, 'example.com');
  assert.equal(images[0].title, 'Example image page');
});
