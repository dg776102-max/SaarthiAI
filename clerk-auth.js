'use strict';
// Clerk sign-in: checks the browser's Clerk session token, then reads the profile from Clerk.
const crypto = require('crypto');

function frontendApiFrom(publishableKey) {
  const m = /^pk_(test|live)_([A-Za-z0-9+/=_-]+)$/.exec(publishableKey || '');
  if (!m) return '';
  const host = Buffer.from(m[2], 'base64').toString('utf8').replace(/\$$/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host) ? host : '';
}

function createClerk({ publishableKey, secretKey, fetchImpl = fetch }) {
  const frontendApi = frontendApiFrom(publishableKey);
  const enabled = Boolean(frontendApi); // the secret key is optional, see profile()
  let keys = new Map(), keysAt = 0;

  async function signingKey(kid) {
    if (!keys.has(kid) && Date.now() - keysAt > 60000 || Date.now() - keysAt > 3600000) {
      const r = await fetchImpl(`https://${frontendApi}/.well-known/jwks.json`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`JWKS ${r.status}`);
      keys = new Map(((await r.json()).keys || []).map(k => [k.kid, crypto.createPublicKey({ key: k, format: 'jwk' })]));
      keysAt = Date.now();
    }
    const key = keys.get(kid);
    if (!key) throw new Error('unknown signing key');
    return key;
  }

  async function verifyToken(token, allowedOrigins) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) throw new Error('not a token');
    const decode = s => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
    const header = decode(parts[0]), claims = decode(parts[1]);
    if (header.alg !== 'RS256') throw new Error('wrong algorithm');
    const ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), await signingKey(header.kid), Buffer.from(parts[2], 'base64url'));
    if (!ok) throw new Error('bad signature');
    const now = Math.floor(Date.now() / 1000);
    if (!(claims.exp > now - 5)) throw new Error('expired');
    if (claims.nbf && claims.nbf > now + 5) throw new Error('not active yet');
    if (claims.iss !== `https://${frontendApi}`) throw new Error('wrong issuer');
    if (claims.azp && !allowedOrigins.includes(claims.azp)) throw new Error('wrong website');
    if (!/^user_[A-Za-z0-9]+$/.test(claims.sub || '')) throw new Error('no user');
    return claims;
  }

  // Only a verified email is returned, because it is used to match existing Saarthi accounts.
  // With a secret key the profile comes from Clerk's API. Without one it comes from the signed
  // token, using the claims set in Clerk under Sessions > Customize session token:
  // email, email_verified, username, name, picture.
  async function profile(claims) {
    const userId = claims.sub;
    let email, username, name, picture;
    if (secretKey) {
      const r = await fetchImpl(`https://api.clerk.com/v1/users/${userId}`, { headers: { Authorization: `Bearer ${secretKey}` }, signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`Clerk user lookup ${r.status}`);
      const u = await r.json();
      const verified = (u.email_addresses || []).filter(e => e.verification && e.verification.status === 'verified');
      const found = verified.find(e => e.id === u.primary_email_address_id) || verified[0];
      email = found && found.email_address;
      username = u.username;
      name = [u.first_name, u.last_name].filter(Boolean).join(' ');
      picture = u.image_url;
    } else {
      email = claims.email_verified === true || claims.email_verified === 'true' ? claims.email : '';
      ({ username, name, picture } = claims);
    }
    const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    username = text(username, 64);
    return {
      id: userId,
      email: text(email, 254).toLowerCase(),
      username,
      name: text(name, 80) || username,
      picture: /^https:\/\//.test(picture || '') ? picture : ''
    };
  }

  return { enabled, frontendApi, publishableKey: enabled ? publishableKey : '', verifyToken, profile };
}

module.exports = { createClerk, frontendApiFrom };
