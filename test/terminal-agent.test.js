'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const agent = require('../terminal-agent');
const fence = String.fromCharCode(96).repeat(3);

test('parses a standard bash command block', () => {
  const step = agent.parseStep(['I will inspect the project.', '', fence + 'bash', 'pwd', 'ls -la', fence].join('\n'));
  assert.equal(step.type, 'run');
  assert.match(step.command, /pwd/);
  assert.match(step.command, /ls -la/);
});

test('parses bash fences with descriptive info strings', () => {
  const step = agent.parseStep(['Inspect the workspace.', '', fence + 'bash   commands to run now', 'pwd', fence].join('\n'));
  assert.equal(step.type, 'run');
  assert.equal(step.command, 'pwd');
});

test('parses web research actions and final answers', () => {
  assert.equal(agent.parseStep(['Search.', fence + 'search', 'node child_process sandbox', fence].join('\n')).type, 'search');
  assert.deepEqual(agent.parseStep('FINAL: Done and verified.'), { type: 'final', summary: 'Done and verified.' });
});

test('remote agent access requires an explicit registered-account allowlist', () => {
  assert.equal(agent.allowedUser('owner@example.com', true, ['owner@example.com']), true);
  assert.equal(agent.allowedUser('other@example.com', true, ['owner@example.com']), false);
  assert.equal(agent.allowedUser('owner@example.com', false, ['owner@example.com']), false);
  assert.equal(agent.allowedUser('owner@example.com', true, []), false);
});
test('blocks common secret and destructive command access', () => {
  assert.ok(agent.blocked('cat .env'));
  assert.ok(agent.blocked('sudo rm -rf /'));
});


test('plain terminal commands route to one online desktop with explicit device approval', () => {
  const result = agent.deviceRunCommand('ls -la', [{ id: 'd1', name: 'My Mac', platform: 'macOS', online: true }]);
  assert.equal(result.ok, true);
  assert.equal(result.command, 'device run "ls -la" on="My Mac"');
});

test('mobile companions are not treated as arbitrary shell terminals', () => {
  const result = agent.deviceRunCommand('pwd', [{ id: 'd1', name: 'My iPhone', platform: 'iOS', online: true }]);
  assert.equal(result.ok, false);
  assert.match(result.error, /mobile companions cannot run arbitrary terminal commands/);
});

test('terminal routing does not guess between multiple online desktops', () => {
  const result = agent.deviceRunCommand('pwd', [
    { id: 'd1', name: 'Mac', platform: 'macOS', online: true },
    { id: 'd2', name: 'PC', platform: 'Windows', online: true }
  ]);
  assert.equal(result.ok, false);
  assert.match(result.error, /More than one desktop is online/);
});
