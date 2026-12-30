'use strict';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/yt-analytics.readonly'
];

function createGoogleOAuth({ clientId = '', clientSecret = '', fetchImpl = (...args) => fetch(...args) } = {}) {
  const id = String(clientId || '').trim();
  const secret = String(clientSecret || '').trim();
  const configured = Boolean(id && secret);
  function authorizationUrl({ state, redirectUri }) {
    if (!configured) throw new Error('Google OAuth is not configured on this server.');
    const url = new URL(AUTH);
    url.searchParams.set('client_id', id);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', SCOPES.join(' '));
    url.searchParams.set('state', String(state || ''));
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('include_granted_scopes', 'true');
    return url.toString();
  }
  async function request(url, options = {}) {
    let response;
    try { response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(15000) }); }
    catch (_) { throw new Error('Google could not be reached. Please try connecting again.'); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error('Google authorization failed. Please try connecting again.');
    return data;
  }
  async function exchange({ code, redirectUri }) {
    if (!configured) throw new Error('Google OAuth is not configured on this server.');
    if (!code) throw new Error('Google did not return an authorization code.');
    const data = await request(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirectUri, grant_type: 'authorization_code' }).toString() });
    if (!data.access_token || data.error) throw new Error('Google authorization was not completed. Please try connecting again.');
    return { accessToken: String(data.access_token), refreshToken: String(data.refresh_token || ''), expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000, scope: String(data.scope || '') };
  }
  async function getUser(accessToken) {
    const data = await request(USERINFO, { headers: { Authorization: 'Bearer ' + accessToken } });
    if (!data.sub || !data.email) throw new Error('Google did not return a valid account.');
    return { subject: String(data.sub), email: String(data.email), name: String(data.name || data.email), picture: String(data.picture || '') };
  }
  async function refresh(refreshToken) {
    if (!configured || !refreshToken) throw new Error('Google connection has expired. Please connect again.');
    const data = await request(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: refreshToken, grant_type: 'refresh_token' }).toString() });
    if (!data.access_token) throw new Error('Google connection has expired. Please connect again.');
    return { accessToken: String(data.access_token), expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000 };
  }
  return { configured, authorizationUrl, exchange, getUser, refresh };
}
module.exports = { createGoogleOAuth };
