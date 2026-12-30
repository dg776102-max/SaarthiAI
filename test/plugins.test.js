'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createPlugins } = require('../plugins');

const sent = [];
const p = createPlugins({ secret: 'a-long-test-secret-value', fetchImpl: async (url, o) => { sent.push([url, o]); return { ok: true, status: 200 }; } });
const slack = { url: 'https://hooks.slack.com/services/T000/B000/abcdefghijklmnop' };

test('keys are stored encrypted and only open for their owner', () => {
  const sealed = p.seal('a@x.com', 'slack', slack);
  assert.ok(!sealed.includes('hooks.slack'));
  assert.deepStrictEqual(p.open('a@x.com', 'slack', sealed), slack);
  assert.throws(() => p.open('b@x.com', 'slack', sealed));
});
test('only the real service address is accepted', () => {
  assert.throws(() => p.check('slack', { url: 'http://127.0.0.1/hook' }));
  assert.throws(() => p.check('discord', { url: 'https://evil.test/api/webhooks/1/abcdefghijklmnopqrstu' }));
  assert.deepStrictEqual(p.check('slack', slack), slack);
});
test('messages go out and the catalogue never carries keys', async () => {
  await p.send('slack', slack, { message: 'hi' });
  assert.strictEqual(sent.at(-1)[0], slack.url);
  await assert.rejects(p.send('twilio', {}, { to: '98123', message: 'x' }), /country code/);
  assert.ok(!JSON.stringify(p.catalog({ slack: 'sealed-value' })).includes('sealed-value'));
});

test('every plugin sends only to its own service', async () => {
  const { DEFS } = require('../plugins');
  const hosts = /^https:\/\/(api\.(brevo|resend|twilio|telegram|sendgrid|mailgun|notion)\.[a-z]+|graph\.facebook\.com|ntfy\.sh|x\.test)/;
  for (const d of DEFS.filter(x => x.kind !== 'social' && x.kind !== 'developer')) {
    const v = Object.fromEntries(d.fields.map(f => [f[0], f[0] === 'url' ? 'https://x.test/h' : 'abc']));
    await p.send(d.id, v, { to: d.kind === 'phone' ? '+919812345678' : 'c@x.com', message: 'hi' });
    assert.match(sent.at(-1)[0], hosts, d.id);
  }
});

test('social plugins read only from their own services and drop unsafe links', async () => {
  const urls = [];
  const q = createPlugins({ secret: 'a-long-test-secret-value', fetchImpl: async url => { urls.push(url); return { ok: true, status: 200, json: async () => ({ access_token: 't', items: [{ id: 'v', snippet: { title: 'c', resourceId: { videoId: 'v' } }, statistics: {}, contentDetails: { relatedPlaylists: { uploads: 'UU' } } }], data: url.includes('/media?') ? [{ permalink: 'javascript:alert(1)' }] : {} }) }; } });
  const hosts = /^https:\/\/(www\.googleapis\.com|oauth2\.googleapis\.com|youtubeanalytics\.googleapis\.com|graph\.facebook\.com|graph\.instagram\.com|open\.tiktokapis\.com)\//;
  const v = { apiKey: 'k', channel: '@abc', accessToken: 't', expiresAt: Date.now() + 3600000, token: 'tok', userId: '123456', accessToken: 't', expiresAt: Date.now() + 3600000, clientId: 'c', clientSecret: 's', refreshToken: 'r' };
  for (const id of ['youtube', 'ytstudio', 'instagram', 'tiktok']) await q.read(id, v);
  assert.ok(urls.length >= 8);
  for (const u of urls) assert.match(u, hosts);
  assert.strictEqual((await q.read('instagram', v)).items[0].url, '');
});
