'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const runner = require('../runner');

test('runner executes a small Node program and returns its output', async () => {
  const result = await runner.run({ language: 'node', code: 'console.log(2 + 3);' });
  assert.equal(result.ok, true);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /5/);
});

test('runner executes Python when available', async (t) => {
  if (!runner.capabilities().python) return t.skip('Python is unavailable on this host');
  const result = await runner.run({ language: 'python', code: 'print("hello from python")' });
  assert.equal(result.ok, true);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /hello from python/);
});

test('runner reports a timed-out process', async () => {
  const result = await runner.run({ language: 'node', code: 'setInterval(() => {}, 1000);', timeoutSec: 5 });
  assert.equal(result.ok, true);
  assert.equal(result.timedOut, true);
});

test('runner rejects unsupported languages and empty programs', async () => {
  assert.equal((await runner.run({ language: 'rust', code: 'fn main() {}' })).ok, false);
  assert.equal((await runner.run({ language: 'node', code: '   ' })).ok, false);
});

test('runner detects only declared external packages', () => {
  assert.deepEqual(runner.detectNodePackages("const fs=require('fs'); const x=require('left-pad');"), ['left-pad']);
  assert.deepEqual(runner.detectPipPackages('# pip: requests pandas\nprint(1)'), ['requests', 'pandas']);
});
