'use strict';

const API = 'https://api.github.com';
const AUTH = 'https://github.com/login/oauth/authorize';
const TOKEN = 'https://github.com/login/oauth/access_token';

function createGithubOAuth({ clientId = '', clientSecret = '', fetchImpl = (...args) => fetch(...args) } = {}) {
  const id = String(clientId || '').trim();
  const secret = String(clientSecret || '').trim();
  const configured = Boolean(id && secret);

  function authorizationUrl({ state, redirectUri }) {
    if (!configured) throw new Error('GitHub OAuth is not configured on this server.');
    const url = new URL(AUTH);
    url.searchParams.set('client_id', id);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', 'read:user public_repo');
    url.searchParams.set('state', String(state || ''));
    url.searchParams.set('allow_signup', 'true');
    return url.toString();
  }

  async function request(url, options = {}) {
    let response;
    try {
      response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(15000) });
    } catch (_) {
      throw new Error('GitHub could not be reached. Please try connecting again.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error('GitHub authorization failed. Please try connecting again.');
    return data;
  }

  async function exchange({ code, redirectUri }) {
    if (!configured) throw new Error('GitHub OAuth is not configured on this server.');
    if (!code) throw new Error('GitHub did not return an authorization code.');
    const data = await request(TOKEN, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: id, client_secret: secret, code, redirect_uri: redirectUri })
    });
    if (!data.access_token || data.error) throw new Error('GitHub authorization was not completed. Please try again.');
    return { accessToken: String(data.access_token), scope: String(data.scope || '') };
  }

  async function getUser(accessToken) {
    const data = await request(API + '/user', {
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
    });
    if (!data.login) throw new Error('GitHub did not return a valid account.');
    return { login: String(data.login), name: String(data.name || data.login), avatarUrl: String(data.avatar_url || ''), profileUrl: String(data.html_url || '') };
  }

  return { configured, authorizationUrl, exchange, getUser };
}

module.exports = { createGithubOAuth };
