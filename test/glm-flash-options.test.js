'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveEffort, reasoningEffort, requestOptions, firstResponseTimeoutMs } = require('../glm-flash-options');

test('Auto uses low for simple questions and high for complex tasks', () => {
  assert.equal(resolveEffort('auto', 'What is the capital of France?'), 'low');
  assert.equal(resolveEffort('auto', 'Hi, how are you?'), 'low');
  assert.equal(resolveEffort('auto', 'Debug this code, find the race condition, and refactor the architecture with tests.'), 'high');
  assert.equal(resolveEffort('auto', 'Compare these approaches and analyze the tradeoffs in detail.'), 'high');
  assert.equal(resolveEffort('auto', 'Please explain every edge case and provide a comprehensive deep dive.'), 'high');
});

test('Manual Low and High always override Auto classification', () => {
  assert.equal(resolveEffort('low', 'Build a complex application with tests'), 'low');
  assert.equal(resolveEffort('high', 'Hi'), 'high');
  assert.equal(reasoningEffort('low'), 'low');
  assert.equal(reasoningEffort('high'), 'high');
  assert.equal(reasoningEffort('auto', 'What time is it?'), 'low');
  assert.equal(reasoningEffort('auto', 'Implement and debug this multi-step algorithm'), 'high');
});

test('GLM request options use the resolved reasoning mode and clear internal thinking', () => {
  assert.deepEqual(requestOptions('low'), { max_tokens: 16384, reasoning_effort: 'low', chat_template_kwargs: { clear_thinking: true } });
  assert.deepEqual(requestOptions('high'), { max_tokens: 16384, reasoning_effort: 'high', chat_template_kwargs: { clear_thinking: true } });
  assert.deepEqual(requestOptions('auto', 'What is 2 + 2?'), { max_tokens: 16384, reasoning_effort: 'low', chat_template_kwargs: { clear_thinking: true } });
  assert.deepEqual(requestOptions('auto', 'Design a system and compare three architectures'), { max_tokens: 16384, reasoning_effort: 'high', chat_template_kwargs: { clear_thinking: true } });
});

test('GLM gets at least 45 seconds to begin its reasoning stream', () => {
  assert.equal(firstResponseTimeoutMs(6000), 45000);
  assert.equal(firstResponseTimeoutMs(20000), 45000);
  assert.equal(firstResponseTimeoutMs(60000), 60000);
});
