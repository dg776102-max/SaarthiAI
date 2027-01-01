'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { keepAwake } = require('../keep-awake');

test('pings the public robots.txt, only when there is a public address', async () => {
  assert.strictEqual(keepAwake({ url: '' }), null);
  assert.strictEqual(keepAwake({ url: 'https://a.test', off: true }), null);
  const hit = await new Promise(resolve => { const t = keepAwake({ url: 'https://a.test/', off: false, every: 5, fetchImpl: async u => { clearInterval(t); resolve(u); } }); t.ref(); });
  assert.strictEqual(hit, 'https://a.test/robots.txt');
});
