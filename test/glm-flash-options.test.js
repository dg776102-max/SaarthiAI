'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { requestOptions, firstResponseTimeoutMs } = require('../glm-flash-options');

test('GLM-5.3-Flash coder requests use supported reasoning controls and enough output budget', () => {
  assert.deepEqual(requestOptions('low'), { max_tokens: 16384, reasoning_effort: 'low' });
  assert.deepEqual(requestOptions('medium'), { max_tokens: 16384, reasoning_effort: 'high' });
  assert.deepEqual(requestOptions(''), { max_tokens: 16384, reasoning_effort: 'high' });
});

test('GLM-5.3-Flash gets at least 45 seconds to begin its reasoning stream', () => {
  assert.equal(firstResponseTimeoutMs(6000), 45000);
  assert.equal(firstResponseTimeoutMs(20000), 45000);
  assert.equal(firstResponseTimeoutMs(60000), 60000);
});
