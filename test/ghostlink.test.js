'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGhostlink, MARKER } = require('../ghostlink');

function fixture() {
  const calls = [];
  const responses = {
    '/repos/private/relay': { private: true },
    '/repos/private/relay/issues/7': { title: 'GhostLink Relay', html_url: 'https://github.com/private/relay/issues/7' }
  };
  let comments = [];
  const fetchImpl = async (url, options = {}) => {
    const path = url.replace('https://api.github.com', '');
    calls.push({ path, options });
    if (path.includes('/comments?')) return response(comments);
    if (path.endsWith('/comments') && options.method === 'POST') {
      const body = JSON.parse(options.body);
      const item = { id: comments.length + 1, body: body.body, user: { login: 'saarthi-bot' }, created_at: new Date().toISOString() };
      comments.push(item);
      return response(item);
    }
    if (responses[path]) return response(responses[path]);
    throw new Error('Unexpected request: ' + path);
  };
  const relay = createGhostlink({
    env: { GHOSTLINK_GITHUB_TOKEN: 'test-token', GHOSTLINK_REPOSITORY: 'private/relay', GHOSTLINK_ISSUE_NUMBER: '7' },
    fetchImpl
  });
  return { relay, calls, setComments(value) { comments = value; }, getComments() { return comments; } };
}

function response(value) {
  return { ok: true, status: 200, text: async () => JSON.stringify(value) };
}

test('GhostLink requires all configuration fields', () => {
  const relay = createGhostlink({ env: {} });
  assert.equal(relay.config().ready, false);
  assert.equal(relay.status({}).configured, false);
});

test('GhostLink refuses to send relay data to a public repository', async () => {
  const relay = createGhostlink({
    env: { GHOSTLINK_GITHUB_TOKEN: 'token', GHOSTLINK_REPOSITORY: 'public/repo', GHOSTLINK_ISSUE_NUMBER: '2' },
    fetchImpl: async () => response({ private: false })
  });
  await assert.rejects(() => relay.sync({ db: {}, saveDb() {} }), /public repository/);
});

test('GhostLink imports Claude comments and exports new Saarthi team messages', async () => {
  const f = fixture();
  const db = {
    mcpMessages: [{
      id: 'local-1', from: 'ChatGPT', to: 'Claude', subject: 'Review',
      message: 'Please review the new task flow.', kind: 'handoff', createdAt: Date.now() + 1000
    }]
  };
  f.setComments([{
    id: 44, body: 'I reviewed the flow. It looks good.',
    user: { login: 'claude-user' }, created_at: new Date(Date.now() + 5000).toISOString()
  }]);
  const result = await f.relay.sync({ db, saveDb() {} });
  assert.equal(result.received, 1);
  assert.equal(result.posted, 1);
  assert.equal(db.mcpMessages.some(item => item.id === 'github:44' && item.from === 'claude-user'), true);
  assert.equal(f.getComments().some(item => item.body.includes(MARKER) && item.body.includes('Please review the new task flow.')), true);
  assert.equal(db.mcpNotifications.length, 2);
  const second = await f.relay.sync({ db, saveDb() {} });
  assert.equal(second.received, 0);
  assert.equal(second.posted, 0);
});

test('GhostLink never imports its own relay comments', async () => {
  const f = fixture();
  f.setComments([{
    id: 88, body: MARKER + '\n\n**From:** ChatGPT\n\nHello Claude',
    user: { login: 'saarthi-bot' }, created_at: new Date().toISOString()
  }]);
  const db = {};
  const result = await f.relay.sync({ db, saveDb() {} });
  assert.equal(result.received, 0);
  assert.equal((db.mcpMessages || []).length, 0);
});
