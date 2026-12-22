'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const coding = require('../coding');

test('isCodingRequest recognizes common coding tasks and errors', () => {
  assert.equal(coding.isCodingRequest('Build a Python API endpoint that returns JSON'), true);
  assert.equal(coding.isCodingRequest('Fix this TypeError: cannot read properties of undefined'), true);
  assert.equal(coding.isCodingRequest('```js\nconsole.log(1)\n```'), true);
  assert.equal(coding.isCodingRequest('What is the weather today?'), false);
});

test('runnerLanguage normalizes supported aliases and rejects unknown languages', () => {
  assert.equal(coding.runnerLanguage('javascript'), 'node');
  assert.equal(coding.runnerLanguage('PYTHON'), 'python');
  assert.equal(coding.runnerLanguage('shell'), 'bash');
  assert.equal(coding.runnerLanguage('rust'), null);
});

test('fencedBlocks and extractFixedCode preserve the largest matching block', () => {
  const markdown = '```python\nprint(1)\n```\n\n```python\nprint(1)\nprint(2)\n```';
  assert.equal(coding.fencedBlocks(markdown).length, 2);
  assert.equal(coding.extractFixedCode(markdown, 'python'), 'print(1)\nprint(2)');
});

test('fix and review prompts are bounded and parse review output', () => {
  const messages = coding.fixMessages({ task: 'add numbers', language: 'python', code: 'print(x)', stderr: 'NameError', exitCode: 1 });
  assert.equal(messages.length, 2);
  assert.match(messages[1].content, /NameError/);
  assert.deepEqual(coding.parseReview('- missing input validation\n- unsafe file access\nOK'), ['missing input validation', 'unsafe file access']);
});
