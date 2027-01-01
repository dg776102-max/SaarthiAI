'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const worker = fs.readFileSync(path.join(__dirname, '..', 'static', 'sw.js'), 'utf8');

test('main service worker only removes caches owned by the main app', () => {
  assert.match(worker, /const CACHE = 'saarthi-shell-v2'/);
  assert.match(worker, /ks\.filter\(k => k\.startsWith\('saarthi-shell-'\) && k !== CACHE\)/);
  assert.doesNotMatch(worker, /ks\.filter\(k => k !== CACHE\)/);
});
