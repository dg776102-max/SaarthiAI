'use strict';
// Entry point: restores the saved database from Redis first (when REDIS_URL is set), then starts the server.
const path = require('path');
if (process.env.NODE_ENV !== 'production') {
  try { require('dotenv').config({ path: path.join(__dirname, '.env') }); } catch (_) {}
}
const persist = require('./persist');
(async () => {
  if (persist.enabled()) {
    const file = path.resolve(process.env.DB_FILE || path.join(__dirname, 'db.json'));
    const r = await persist.restore(file);
    console.log(r.error ? `Saved data: could not reach Redis (${r.error}). Using local db.json.` : r.restored ? `Saved data: restored from Redis (${r.bytes} bytes).` : 'Saved data: Redis connected, nothing saved yet.');
  }
  require('./server.js');
})();
