'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { reasoningEffort, requestOptions, firstResponseTimeoutMs } = require('../glm-flash-options');

test('GLM maps every UI thinking choice to a supported reasoning mode', () => {
  assert.equal(reasoningEffort('low'), 'low');
  assert.equal(reasoningEffort('medium'), 'high');
  assert.equal(reasoningEffort('high'), 'high');
  assert.equal(reasoningEffort('max'), 'max');
  assert.equal(reasoningEffort('auto'), 'max');
  assert.equal(reasoningEffort(''), 'max');
});

test('GLM requests reserve output tokens and clear internal thinking from chat output', () => {
  assert.deepEqual(requestOptions('low'), { max_tokens: 16384, reasoning_effort: 'low', chat_template_kwargs: { clear_thinking: true } });
  assert.deepEqual(requestOptions('medium'), { max_tokens: 16384, reasoning_effort: 'high', chat_template_kwargs: { clear_thinking: true } });
  assert.deepEqual(requestOptions('max'), { max_tokens: 16384, reasoning_effort: 'max', chat_template_kwargs: { clear_thinking: true } });
});

test('GLM gets at least 45 seconds to begin its reasoning stream', () => {
  assert.equal(firstResponseTimeoutMs(6000), 45000);
  assert.equal(firstResponseTimeoutMs(20000), 45000);
  assert.equal(firstResponseTimeoutMs(60000), 60000);
});
