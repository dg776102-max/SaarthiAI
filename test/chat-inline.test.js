'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'Saarthi_AI.html'), 'utf8');
const start = html.indexOf('const esc=s=>String');
const inline = new Function(html.slice(start, html.indexOf('function cleanFileName', start)) + ';return inline')();

test('keyword emphasis keeps links, images, code, addresses and entities intact', () => {
  assert.match(inline('See [Google Search](https://www.google.com/search?q=python) now.'), /href="https:\/\/www\.google\.com\/search\?q=python"/);
  assert.match(inline('![cat](https://images.example.com/photo.png)'), /src="https:\/\/images\.example\.com\/photo\.png"/);
  assert.match(inline('Run `npm install express` today.'), /<code>npm install express<\/code>/);
  assert.match(inline('Visit https://render.com/docs today.'), /https:\/\/render\.com\/docs/);
  assert.match(inline('Say "quot" now.'), /&quot;<strong class="kw-em">quot<\/strong>&quot;/);
});
