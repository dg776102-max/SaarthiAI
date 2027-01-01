'use strict';

const crypto = require('crypto');
const API = 'https://api.github.com';
const MARKER = '<!-- saarthi-ghostlink:v1 -->';

function clean(value, max = 5000) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function ensureState(db) {
  if (!db.ghostlink || typeof db.ghostlink !== 'object' || Array.isArray(db.ghostlink)) {
    db.ghostlink = { lastOutboundAt: 0, lastSyncAt: 0, sentMessageIds: [], seenCommentIds: [] };
  }
  const state = db.ghostlink;
  if (!Array.isArray(state.sentMessageIds)) state.sentMessageIds = [];
  if (!Array.isArray(state.seenCommentIds)) state.seenCommentIds = [];
  return state;
}

function createGhostlink({ env = process.env, fetchImpl = (...args) => fetch(...args), log = () => {} } = {}) {
  let running = false;
  let timer = null;

  function config() {
    const repository = clean(env.GHOSTLINK_REPOSITORY, 200);
    const issueNumber = Number(env.GHOSTLINK_ISSUE_NUMBER);
    const token = clean(env.GHOSTLINK_GITHUB_TOKEN, 500);
    return {
      ready: Boolean(token && /^[^/\s]+\/[^/\s]+$/.test(repository) && Number.isSafeInteger(issueNumber) && issueNumber > 0),
      repository,
      issueNumber,
      token,
      intervalMs: Math.max(15000, Math.min(300000, Number(env.GHOSTLINK_SYNC_INTERVAL_MS) || 30000))
    };
  }

  async function request(path, options = {}) {
    const cfg = config();
    const response = await fetchImpl(API + path, {
      ...options,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + cfg.token,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      },
      signal: options.signal || AbortSignal.timeout(15000)
    });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch (_) {}
    if (!response.ok) {
      const error = new Error('GitHub relay request failed (' + response.status + '): ' + clean(data.message || raw, 240));
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function status(db) {
    const cfg = config();
    const state = ensureState(db);
    return {
      configured: cfg.ready,
      repository: cfg.repository || null,
      issue_number: cfg.issueNumber || null,
      last_sync_at: state.lastSyncAt || null,
      last_error: state.lastError || null,
      sent_count: state.sentMessageIds.length,
      received_count: state.seenCommentIds.length,
      note: cfg.ready ? 'Relay configured; private repository validation runs during sync.' : 'Set GHOSTLINK_GITHUB_TOKEN, GHOSTLINK_REPOSITORY and GHOSTLINK_ISSUE_NUMBER.'
    };
  }

  async function sync({ db, saveDb = () => {} }) {
    if (running) return { ...status(db), busy: true };
    const cfg = config();
    if (!cfg.ready) throw new Error('GhostLink is not configured. Set its GitHub token, private repository and issue number in Render.');
    running = true;
    try {
      const repo = await request('/repos/' + cfg.repository);
      if (repo.private !== true) throw new Error('GhostLink refuses to sync with a public repository. Use a private GitHub repository for the relay.');
      const issue = await request('/repos/' + cfg.repository + '/issues/' + cfg.issueNumber);
      if (issue.pull_request) throw new Error('GHOSTLINK_ISSUE_NUMBER must point to an issue, not a pull request.');

      const state = ensureState(db);
      if (!state.lastOutboundAt) state.lastOutboundAt = Date.now();
      const comments = [];
      for (let page = 1; page <= 10; page++) {
        const batch = await request('/repos/' + cfg.repository + '/issues/' + cfg.issueNumber + '/comments?per_page=100&page=' + page);
        if (!Array.isArray(batch)) throw new Error('GitHub returned an invalid comment list.');
        comments.push(...batch);
        if (batch.length < 100) break;
      }

      const seen = new Set(state.seenCommentIds);
      let received = 0;
      for (const comment of comments) {
        const id = String(comment.id || '');
        if (!id || seen.has(id) || String(comment.body || '').includes(MARKER)) continue;
        const author = clean(comment.user && comment.user.login, 60) || 'GitHub teammate';
        if (author.toLowerCase() === clean(env.GHOSTLINK_BOT_LOGIN, 60).toLowerCase() && env.GHOSTLINK_BOT_LOGIN) continue;
        const message = clean(comment.body, 5000);
        if (!message) { state.seenCommentIds.push(id); seen.add(id); continue; }
        const createdAt = Date.parse(comment.created_at || '') || Date.now();
        const item = {
          id: 'github:' + id,
          from: author,
          to: 'team',
          subject: 'GhostLink · ' + clean(issue.title, 120),
          message,
          kind: 'general',
          replyTo: '',
          createdAt,
          source: 'github-ghostlink',
          externalId: id
        };
        if (!Array.isArray(db.mcpMessages)) db.mcpMessages = [];
        if (!db.mcpMessages.some(existing => existing.id === item.id)) {
          db.mcpMessages.push(item);
          received++;
          if (!Array.isArray(db.mcpNotifications)) db.mcpNotifications = [];
          for (const recipient of ['ChatGPT', 'human']) {
            db.mcpNotifications.push({
              id: crypto.randomUUID(), to: recipient, from: author, kind: 'message',
              title: 'GhostLink message from ' + author, body: message.slice(0, 500),
              relatedId: item.id, createdAt: Date.now(), readAt: null
            });
          }
          if (!Array.isArray(db.mcpActivity)) db.mcpActivity = [];
          db.mcpActivity.push({ id: crypto.randomUUID(), actor: author, action: 'ghostlink_received', summary: 'Received a GitHub relay message.', relatedId: item.id, at: Date.now() });
        }
        state.seenCommentIds.push(id);
        seen.add(id);
      }

      const sent = new Set(state.sentMessageIds);
      const messages = Array.isArray(db.mcpMessages) ? db.mcpMessages : [];
      const outgoing = messages
        .filter(item => item && item.id && !sent.has(item.id) &&
          Number(item.createdAt) > Number(state.lastOutboundAt) &&
          item.source !== 'github-ghostlink' && !String(item.id).startsWith('github:') &&
          !['claude', 'github'].includes(String(item.from || '').toLowerCase()) &&
          ['claude', 'team', 'all'].includes(String(item.to || '').toLowerCase()))
        .sort((a, b) => Number(a.createdAt) - Number(b.createdAt))
        .slice(0, 25);

      let posted = 0;
      for (const item of outgoing) {
        const body = MARKER + '\n\n**From:** ' + clean(item.from, 60) +
          (item.subject ? '\n\n**Subject:** ' + clean(item.subject, 160) : '') +
          '\n\n' + clean(item.message, 5000);
        const created = await request('/repos/' + cfg.repository + '/issues/' + cfg.issueNumber + '/comments', {
          method: 'POST',
          body: JSON.stringify({ body })
        });
        state.sentMessageIds.push(String(item.id));
        sent.add(String(item.id));
        posted++;
        if (created && created.id) state.lastPostedCommentId = String(created.id);
      }

      if (state.sentMessageIds.length > 3000) state.sentMessageIds.splice(0, state.sentMessageIds.length - 3000);
      if (state.seenCommentIds.length > 3000) state.seenCommentIds.splice(0, state.seenCommentIds.length - 3000);
      if (outgoing.length) state.lastOutboundAt = Math.max(state.lastOutboundAt, ...outgoing.map(item => Number(item.createdAt) || 0));
      state.lastSyncAt = Date.now();
      state.lastError = '';
      saveDb();
      return { ...status(db), received, posted, issue_url: issue.html_url || null };
    } catch (error) {
      const state = ensureState(db);
      state.lastError = clean(error.message, 300);
      state.lastSyncAt = Date.now();
      saveDb();
      throw error;
    } finally {
      running = false;
    }
  }

  function start(context) {
    if (timer || !config().ready) return false;
    const run = () => sync(context).catch(error => log('[GHOSTLINK] ' + clean(error.message, 240)));
    timer = setInterval(run, config().intervalMs);
    if (timer.unref) timer.unref();
    setTimeout(run, 8000).unref?.();
    return true;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { config, status, sync, start, stop };
}

module.exports = { createGhostlink, MARKER };
