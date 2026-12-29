'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { createClerk, frontendApiFrom } = require('../clerk-auth');

const host = 'demo-app-1.clerk.accounts.dev';
const pk = 'pk_test_' + Buffer.from(host + '$').toString('base64');
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function sign(claims, key = privateKey) {
  const body = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64(claims)}`;
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}
const fetchImpl = async url => ({ ok: true, json: async () => url.endsWith('jwks.json')
  ? { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] }
  : { username: 'asha', primary_email_address_id: 'e1', email_addresses: [{ id: 'e1', email_address: 'A@x.com', verification: { status: 'unverified' } }] } });
const clerk = createClerk({ publishableKey: pk, secretKey: 'sk_test_x', fetchImpl });
const now = () => Math.floor(Date.now() / 1000);
const good = () => ({ sub: 'user_abc', iss: `https://${host}`, azp: 'https://app.test', exp: now() + 60, nbf: now() - 5 });

test('reads the frontend API from the publishable key', () => {
  assert.strictEqual(frontendApiFrom(pk), host);
  assert.strictEqual(frontendApiFrom('nonsense'), '');
});
test('accepts a good token and rejects forged, expired and foreign ones', async () => {
  assert.strictEqual((await clerk.verifyToken(sign(good()), ['https://app.test'])).sub, 'user_abc');
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  for (const bad of [sign(good(), other), sign({ ...good(), exp: now() - 60 }), sign({ ...good(), azp: 'https://evil.test' }), sign({ ...good(), iss: 'https://evil.test' })])
    await assert.rejects(clerk.verifyToken(bad, ['https://app.test']));
});
test('an unverified email is never used to match an account', async () => {
  const p = await clerk.profile({ sub: 'user_abc' });
  assert.strictEqual(p.email, '');
  assert.strictEqual(p.name, 'asha');
});

test('without a secret key the profile comes from the signed claims', async () => {
  const open = createClerk({ publishableKey: pk, fetchImpl });
  assert.strictEqual(open.enabled, true);
  const claims = { sub: 'user_abc', email: 'A@x.com', email_verified: true, name: 'Asha', picture: 'javascript:1' };
  const p = await open.profile(claims);
  assert.deepStrictEqual([p.email, p.name, p.picture], ['a@x.com', 'Asha', '']);
  assert.strictEqual((await open.profile({ ...claims, email_verified: false })).email, '');
});
