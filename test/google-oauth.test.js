'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGoogleOAuth } = require('../google-oauth');

test('Google authorization requests offline access and YouTube read scopes', () => {
  const oauth = createGoogleOAuth({ clientId: 'client-id', clientSecret: 'secret' });
  const url = new URL(oauth.authorizationUrl({ state: 'state123', redirectUri: 'https://example.com/callback' }));
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('state'), 'state123');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('prompt'), 'consent');
  assert.match(url.searchParams.get('scope'), /youtube\.readonly/);
  assert.match(url.searchParams.get('scope'), /yt-analytics\.readonly/);
});

test('Google code exchange retains refresh token and expiry', async () => {
  const oauth = createGoogleOAuth({ clientId: 'id', clientSecret: 'secret', fetchImpl: async () => ({ ok: true, json: async () => ({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600, scope: 'openid' }) }) });
  const result = await oauth.exchange({ code: 'code', redirectUri: 'https://example.com/callback' });
  assert.equal(result.accessToken, 'access');
  assert.equal(result.refreshToken, 'refresh');
  assert.ok(result.expiresAt > Date.now());
});

test('Google OAuth refuses to start without server credentials', () => {
  const oauth = createGoogleOAuth({});
  assert.equal(oauth.configured, false);
  assert.throws(() => oauth.authorizationUrl({ state: 'x', redirectUri: 'https://example.com/callback' }), /not configured/);
});
