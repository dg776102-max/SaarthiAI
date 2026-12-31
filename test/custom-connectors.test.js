'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateManifest, publicHost, privateAddress, normalizeAttachment } = require('../custom-connectors');

const good = { id: 'my-hook', name: 'My Hook', author: 'Dev', description: 'Send a message to my service.', websiteUrl: 'https://example.com', endpointUrl: 'https://api.example.com/hooks/saarthi', method: 'POST' };

test('accepts a declarative HTTPS connector manifest', () => {
  assert.equal(validateManifest(good).id, 'my-hook');
});
test('rejects non-HTTPS and local/private destinations', () => {
  for (const endpointUrl of ['http://example.com/hook', 'https://localhost/hook', 'https://127.0.0.1/hook', 'https://192.168.1.2/hook', 'https://example.local/hook']) {
    assert.throws(() => validateManifest({ ...good, endpointUrl }));
  }
});
test('rejects executable or malformed manifest data', () => {
  assert.throws(() => validateManifest(null));
  assert.throws(() => validateManifest({ ...good, method: 'GET' }));
  assert.throws(() => validateManifest({ ...good, id: 'x' }));
});
test('blocks private and reserved IP ranges', () => {
  for (const address of ['127.0.0.1','10.0.0.2','172.16.0.1','192.168.1.1','169.254.1.2','::1','fc00::1','fe80::1','::ffff:192.168.1.1','::ffff:127.0.0.1']) assert.equal(privateAddress(address), true);
  assert.equal(privateAddress('8.8.8.8'), false);
});
test('requires a normal public DNS hostname', () => {
  assert.equal(publicHost('api.example.com'), true);
  assert.equal(publicHost('localhost'), false);
  assert.equal(publicHost('127.0.0.1'), false);
});

test('accepts a small file attachment and normalizes its metadata', () => {
  const data = Buffer.from('hello custom connector').toString('base64');
  const attachment = normalizeAttachment({ name: 'notes file.txt', mimeType: 'text/plain; charset=utf-8', base64: data });
  assert.equal(attachment.name, 'notes_file.txt');
  assert.equal(attachment.mimeType, 'text/plain');
  assert.equal(attachment.size, Buffer.from(data, 'base64').length);
  assert.equal(Buffer.from(attachment.base64, 'base64').toString(), 'hello custom connector');
});
test('rejects empty, malformed and oversized file attachments', () => {
  assert.throws(() => normalizeAttachment({ name: 'empty.txt', base64: '' }));
  assert.throws(() => normalizeAttachment({ name: 'bad.txt', base64: 'not base64!' }));
  assert.throws(() => normalizeAttachment({ name: 'big.bin', base64: Buffer.alloc(1024 * 1024 + 1).toString('base64') }));
});
