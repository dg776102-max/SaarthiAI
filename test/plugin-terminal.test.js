'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const terminal = require('../plugin-terminal');
const { createPlugins } = require('../plugins');

function setup() {
  const calls = [], held = [];
  const plugins = createPlugins({ secret: 'a-long-test-secret-value', fetchImpl: async (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, json: async () => ({ ok: true, data: [] }), text: async () => 'ok' }; } });
  const saved = { slack: plugins.seal('a@b.com', 'slack', { url: 'https://hooks.slack.com/services/T000/B000/secretvalue123456' }), windsor: plugins.seal('a@b.com', 'windsor', { apiKey: 'k'.repeat(20) }) };
  const state = { sends: 0, tainted: false };
  const go = command => terminal.run(command, { plugins, email: 'a@b.com', saved, state, hold: x => held.push(x) });
  return { calls, held, state, go };
}

test('plugin commands are parsed with quotes and never mixed with shell commands', () => {
  assert.deepEqual(terminal.parse('plugin send slack message="Hi \\"all\\"\nsecond line"')[0].args, { message: 'Hi "all"\nsecond line' });
  assert.equal(terminal.isPluginCommand('# post it\nplugin list'), true);
  assert.equal(terminal.isPluginCommand('ls plugin'), false);
  assert.throws(() => terminal.parse('plugin list\ncat /etc/hosts'));
});

test('a plugin send runs on the server and no key is printed', async () => {
  const { calls, go } = setup();
  const out = await go('plugin list\nplugin send slack message="Hello team"');
  assert.equal(out.ok, true);
  assert.match(out.output, /Slack: sent/);
  assert.equal(calls.length, 1);
  assert.doesNotMatch(out.output, /secretvalue|kkkk/);
});

test('after outside text is read, a send waits for the person', async () => {
  const { calls, held, go } = setup();
  await go('plugin read windsor');
  const out = await go('plugin send slack message="Report"');
  assert.equal(out.ok, true);
  assert.equal(held.length, 1);
  assert.equal(calls.length, 1);
});

test('unconnected plugins are refused', async () => {
  const out = await setup().go('plugin send discord message="x"');
  assert.equal(out.ok, false);
});

test('custom connectors are listed and run with their answer shown', async () => {
  const custom = { mytool: { manifest: { id: 'mytool', name: 'My tool' } } };
  const { plugins } = { plugins: createPlugins({ secret: 'a-long-test-secret-value' }) };
  const sent = [];
  const out = await terminal.run('plugin list\nplugin send mytool message="ping"', { plugins, email: 'a@b.com', saved: {}, custom, state: { sends: 0, tainted: false }, runCustom: async (item, payload) => { sent.push(payload.message); return { result: 'pong' }; } });
  assert.match(out.output, /mytool \(My tool\): send/);
  assert.match(out.output, /pong/);
  assert.deepEqual(sent, ['ping']);
});
