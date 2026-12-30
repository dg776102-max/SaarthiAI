'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGithubOAuth } = require('../github-oauth');

test('GitHub OAuth authorization URL contains state, callback and least-privilege public repo scope', () => {
  const oauth = createGithubOAuth({ clientId: 'Ov23example', clientSecret: 'secret' });
  const url = new URL(oauth.authorizationUrl({ state: 'random-state', redirectUri: 'https://example.com/api/oauth/github/callback' }));
  assert.equal(url.origin, 'https://github.com');
  assert.equal(url.pathname, '/login/oauth/authorize');
  assert.equal(url.searchParams.get('client_id'), 'Ov23example');
  assert.equal(url.searchParams.get('state'), 'random-state');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://example.com/api/oauth/github/callback');
  assert.equal(url.searchParams.get('scope'), 'read:user public_repo');
});

test('GitHub OAuth exchange returns the access token without exposing the client secret', async () => {
  let request;
  const oauth = createGithubOAuth({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ access_token: 'gho_example', scope: 'read:user,public_repo' }) };
    }
  });
  const result = await oauth.exchange({ code: 'one-time-code', redirectUri: 'https://example.com/callback' });
  assert.equal(result.accessToken, 'gho_example');
  assert.equal(result.scope, 'read:user,public_repo');
  assert.equal(request.url, 'https://github.com/login/oauth/access_token');
  const sent = JSON.parse(request.options.body);
  assert.equal(sent.client_secret, 'client-secret');
  assert.equal(sent.code, 'one-time-code');
});

test('GitHub OAuth rejects missing configuration and invalid account responses', async () => {
  const missing = createGithubOAuth({});
  assert.equal(missing.configured, false);
  assert.throws(() => missing.authorizationUrl({ state: 'x', redirectUri: 'https://example.com/callback' }), /not configured/);
  const oauth = createGithubOAuth({ clientId: 'id', clientSecret: 'secret', fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
  await assert.rejects(oauth.getUser('token'), /valid account/);
});
