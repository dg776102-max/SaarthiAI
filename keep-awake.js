'use strict';
// A sleeping Render free service answers /robots.txt with "Disallow: /" without reaching this app, so Google reports the
// sitemap as "Couldn't fetch". Calling our own public address every 10 minutes keeps the service awake. KEEP_AWAKE=off stops it.
function keepAwake({ url = process.env.RENDER_EXTERNAL_URL, off = process.env.KEEP_AWAKE === 'off', fetchImpl = (...a) => fetch(...a), every = 10 * 60000 } = {}) {
  if (off || !/^https:\/\//.test(url || '')) return null;
  const target = url.replace(/\/+$/, '') + '/robots.txt';
  const timer = setInterval(() => { Promise.resolve(fetchImpl(target, { signal: AbortSignal.timeout(30000) })).catch(() => {}); }, every);
  if (timer.unref) timer.unref();
  return timer;
}
module.exports = { keepAwake };
