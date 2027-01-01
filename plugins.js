'use strict';
// Business workspace plugins. Each user connects their own services. Keys are encrypted with
// PLUGIN_SECRET_KEY before they are stored, and are never sent back to the browser or to the AI.
const crypto = require('crypto');

const DEFS = [
  { id: 'brevo', name: 'Brevo email', kind: 'email', about: 'Send email from your own address. Free plan available.', link: 'https://app.brevo.com/settings/keys/api',
    fields: [['apiKey', 'API key', true, /^xkeysib-[A-Za-z0-9-]{20,200}$/], ['from', 'Sender email you verified in Brevo', false, /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/]] },
  { id: 'resend', name: 'Resend email', kind: 'email', about: 'Send email from a domain you verified in Resend.', link: 'https://resend.com/api-keys',
    fields: [['apiKey', 'API key', true, /^re_[A-Za-z0-9_]{10,200}$/], ['from', 'Sender email on your domain', false, /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/]] },
  { id: 'whatsapp', name: 'WhatsApp Business', kind: 'phone', about: 'Meta Cloud API. A free-text message reaches customers who wrote to you in the last 24 hours.', link: 'https://developers.facebook.com/apps',
    fields: [['token', 'Access token', true, /^[A-Za-z0-9]{20,600}$/], ['numberId', 'Phone number ID', false, /^\d{5,25}$/]] },
  { id: 'twilio', name: 'Twilio SMS', kind: 'phone', about: 'Send text messages from your Twilio number.', link: 'https://console.twilio.com',
    fields: [['sid', 'Account SID', false, /^AC[0-9a-fA-F]{32}$/], ['token', 'Auth token', true, /^[0-9a-fA-F]{32}$/], ['from', 'Twilio number, with +country code', false, /^\+\d{6,15}$/]] },
  { id: 'telegram', name: 'Telegram', kind: 'post', about: 'Post updates to your Telegram chat or channel with your own bot.', link: 'https://t.me/BotFather',
    fields: [['token', 'Bot token', true, /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/], ['chatId', 'Chat ID or @channel', false, /^(-?\d{3,20}|@[A-Za-z0-9_]{4,40})$/]] },
  { id: 'slack', name: 'Slack', kind: 'post', about: 'Post to one Slack channel.', link: 'https://api.slack.com/messaging/webhooks',
    fields: [['url', 'Incoming webhook URL', true, /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]{20,200}$/]] },
  { id: 'discord', name: 'Discord', kind: 'post', about: 'Post to one Discord channel.', link: 'https://support.discord.com/hc/en-us/articles/228383668',
    fields: [['url', 'Channel webhook URL', true, /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,200}$/]] },
  { id: 'sendgrid', name: 'SendGrid email', kind: 'email', about: 'Send email from a sender verified in SendGrid.', link: 'https://app.sendgrid.com/settings/api_keys',
    fields: [['apiKey', 'API key', true, /^SG\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}$/], ['from', 'Verified sender email', false, /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/]] },
  { id: 'mailgun', name: 'Mailgun email', kind: 'email', about: 'Send email from your Mailgun domain (US region).', link: 'https://app.mailgun.com/settings/api_security',
    fields: [['apiKey', 'API key', true, /^[A-Za-z0-9-]{20,100}$/], ['domain', 'Sending domain', false, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i], ['from', 'Sender email on that domain', false, /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/]] },
  { id: 'facebook', name: 'Facebook Page', kind: 'post', about: 'Publish campaign posts to your Page. Posts are public.', link: 'https://developers.facebook.com/tools/explorer',
    fields: [['token', 'Page access token', true, /^[A-Za-z0-9]{20,600}$/], ['pageId', 'Page ID', false, /^\d{5,25}$/]] },
  { id: 'teams', name: 'Microsoft Teams', kind: 'post', about: 'Post to a Teams channel.', link: 'https://support.microsoft.com/en-us/office/create-incoming-webhooks-with-workflows-for-microsoft-teams-8ae491c7-0394-4861-ba59-055e33f75498',
    fields: [['url', 'Webhook URL', true, /^https:\/\/[a-z0-9.-]+\.(webhook\.office\.com|logic\.azure\.com|api\.powerplatform\.com)(:443)?\/\S{20,700}$/i]] },
  { id: 'googlechat', name: 'Google Chat', kind: 'post', about: 'Post to a Google Chat space.', link: 'https://developers.google.com/workspace/chat/quickstart/webhooks',
    fields: [['url', 'Webhook URL', true, /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[A-Za-z0-9_-]+\/messages\?[A-Za-z0-9_%=&-]{20,500}$/]] },
  { id: 'sheets', name: 'Google Sheets', kind: 'post', about: 'Add a row to your sheet through your own Apps Script web app.', link: 'https://developers.google.com/apps-script/guides/web',
    fields: [['url', 'Web app URL (ends with /exec)', true, /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{30,200}\/exec$/]] },
  { id: 'notion', name: 'Notion', kind: 'post', about: 'Add notes to one Notion page you share with your integration.', link: 'https://www.notion.so/my-integrations',
    fields: [['token', 'Integration secret', true, /^(ntn_|secret_)[A-Za-z0-9]{30,100}$/], ['pageId', 'Page ID', false, /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i]] },
  { id: 'zapier', name: 'Zapier', kind: 'post', about: 'Start a Zap and reach thousands of other apps.', link: 'https://zapier.com/apps/webhook/integrations',
    fields: [['url', 'Catch Hook URL', true, /^https:\/\/hooks\.zapier\.com\/hooks\/catch\/\d+\/[A-Za-z0-9]+\/?$/]] },
  { id: 'make', name: 'Make', kind: 'post', about: 'Start a Make scenario.', link: 'https://www.make.com/en/help/tools/webhooks',
    fields: [['url', 'Webhook URL', true, /^https:\/\/hook\.(eu1|eu2|us1|us2)\.make\.com\/[A-Za-z0-9]{15,100}$/]] },
  { id: 'ntfy', name: 'Phone alerts (ntfy)', kind: 'post', about: 'Free push alerts to your own phone with the ntfy app.', link: 'https://ntfy.sh',
    fields: [['topic', 'Your secret topic name (12+ characters)', true, /^[A-Za-z0-9_-]{12,64}$/]] },
  { id: 'youtube', name: 'YouTube', kind: 'social', about: 'View your channel and upload videos or Shorts after granting YouTube upload access.', link: 'https://console.cloud.google.com/apis/credentials', fields: [], oauth: true },
  { id: 'ytstudio', name: 'YouTube Studio', kind: 'social', about: 'Connect your Google account to view private YouTube analytics. Authorization happens on Google.', link: 'https://console.cloud.google.com/apis/credentials', fields: [], oauth: true },
  { id: 'instagram', name: 'Instagram', kind: 'social', about: 'See your profile and publish feed photos or Reels from a public media URL.', link: 'https://developers.facebook.com/apps',
    fields: [['token', 'Access token (professional account)', true, /^[A-Za-z0-9_-]{20,600}$/], ['userId', 'Instagram user ID', false, /^\d{5,25}$/]] },
  { id: 'igstudio', name: 'Instagram Studio', kind: 'social', about: 'Insights for the last 28 days and your best posts.', link: 'https://developers.facebook.com/apps',
    fields: [['token', 'Access token with insights permission', true, /^[A-Za-z0-9_-]{20,600}$/], ['userId', 'Instagram user ID', false, /^\d{5,25}$/]] },
  { id: 'tiktok', name: 'TikTok', kind: 'social', about: 'See your account and publish videos using TikTok Content Posting API.', link: 'https://developers.tiktok.com/apps',
    fields: [['token', 'Access token (user.info, video.list and video.publish)', true, /^[A-Za-z0-9._!*-]{20,600}$/]] },
  { id: 'github', name: 'GitHub', kind: 'developer', about: 'Connect your GitHub account securely to view your profile and repositories. Authorization happens on GitHub.', link: 'https://github.com/settings/applications', fields: [], oauth: true },
  { id: 'windsor', name: 'Windsor.ai', kind: 'data', about: 'Bring your ad and marketing numbers from Windsor.ai: spend, clicks and impressions for the last 30 days.', link: 'https://onboard.windsor.ai',
    fields: [['apiKey', 'Windsor.ai API key', true, /^[A-Za-z0-9_-]{16,200}$/]] }
];
const SITES = { brevo: 'brevo.com', resend: 'resend.com', whatsapp: 'whatsapp.com', twilio: 'twilio.com', telegram: 'telegram.org', slack: 'slack.com', discord: 'discord.com', sendgrid: 'sendgrid.com', mailgun: 'mailgun.com', facebook: 'facebook.com', teams: 'teams.microsoft.com', googlechat: 'chat.google.com', sheets: 'sheets.google.com', notion: 'notion.so', zapier: 'zapier.com', make: 'make.com', ntfy: 'ntfy.sh', youtube: 'youtube.com', ytstudio: 'studio.youtube.com', instagram: 'instagram.com', igstudio: 'business.instagram.com', tiktok: 'tiktok.com', github: 'github.com', windsor: 'windsor.ai' };
const igBase = v => (/^IG/.test(v.token) ? 'https://graph.instagram.com' : 'https://graph.facebook.com') + '/v23.0/';
const byId = id => DEFS.find(d => d.id === id);

function createPlugins({ secret, googleClientId = '', googleClientSecret = '', fetchImpl = (...a) => fetch(...a) }) {
  const enabled = String(secret || '').length >= 16;
  const key = enabled ? crypto.createHash('sha256').update(String(secret)).digest() : null;

  function seal(owner, id, values) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(`${owner}\n${id}`));
    const data = Buffer.concat([c.update(JSON.stringify(values), 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), data].map(b => b.toString('base64')).join('.');
  }
  function open(owner, id, sealed) {
    const [iv, tag, data] = String(sealed).split('.').map(s => Buffer.from(s, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(Buffer.from(`${owner}\n${id}`)); d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(data), d.final()]).toString('utf8'));
  }

  // Returns the cleaned values, or throws a message that is safe to show.
  function check(id, input) {
    const def = byId(id);
    if (!def) throw new Error('Unknown plugin.');
    const out = {};
    for (const [name, label, , pattern] of def.fields) {
      const v = String((input || {})[name] || '').trim();
      if (!pattern.test(v)) throw new Error(`Check the “${label}” field.`);
      out[name] = v;
    }
    return out;
  }

  async function call(url, options, redirectIsOk) {
    let r;
    try { r = await fetchImpl(url, { ...options, redirect: redirectIsOk ? 'manual' : 'error', signal: AbortSignal.timeout(20000) }); }
    catch (_) { throw new Error('Could not reach the service. Try again.'); }
    if (!r.ok && !(redirectIsOk && r.status === 302)) throw new Error(`The service refused this (${r.status}). Check the details you entered.`);
  }
  const post = (url, body, headers = {}) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const mailgunAuth = v => ({ Authorization: 'Basic ' + Buffer.from(`api:${v.apiKey}`).toString('base64') });
  const notionHeaders = v => ({ Authorization: `Bearer ${v.token}`, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' });
  const twilioAuth = v => ({ Authorization: 'Basic ' + Buffer.from(`${v.sid}:${v.token}`).toString('base64') });

  async function json(url, options = {}) {
    let r;
    try { r = await fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) }); }
    catch (_) { throw new Error('Could not reach the service. Try again.'); }
    if (!r.ok) {
      // Google says exactly what is wrong (API switched off, permission box left unticked); show that instead of a guess.
      const why = /^https:\/\/(www|youtubeanalytics)\.googleapis\.com\//.test(url) ? String((await r.json().catch(() => ({})))?.error?.message || '').replace(/<[^>]*>/g, '').slice(0, 220) : '';
      const error = new Error(why ? `Google refused this (${r.status}): ${why}` : `The service refused this (${r.status}). Check the details you entered, or get a fresh token.`);
      error.status = r.status;
      throw error;
    }
    return r.json().catch(() => ({}));
  }
  // Google access tokens last one hour. Use the saved refresh token to get a new one, and keep it until it expires.
  const googleTokens = new Map();
  async function googleToken(v, force = false) {
    const cached = v.refreshToken && googleTokens.get(v.refreshToken);
    if (!force && cached && cached.expiresAt > Date.now() + 60000) return cached.token;
    if (!force && v.accessToken && Number(v.expiresAt || 0) > Date.now() + 60000) return v.accessToken;
    const again = 'Your Google connection has expired. Open Plugins and connect YouTube again.';
    if (!googleClientId || !googleClientSecret || !v.refreshToken) throw new Error(again);
    let refreshed;
    try { refreshed = await json('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: googleClientId, client_secret: googleClientSecret, refresh_token: v.refreshToken, grant_type: 'refresh_token' }).toString() }); }
    catch (_) { throw new Error(again); }
    if (!refreshed.access_token) throw new Error(again);
    if (googleTokens.size > 500) googleTokens.clear();
    googleTokens.set(v.refreshToken, { token: refreshed.access_token, expiresAt: Date.now() + Number(refreshed.expires_in || 3600) * 1000 });
    return refreshed.access_token;
  }
  const num = n => Number(n || 0).toLocaleString('en-IN');
  const stat = (label, value) => ({ label, value: num(value) });
  const item = (title, image, url, meta) => ({ title: String(title || 'Untitled').slice(0, 140), image: /^https:\/\//.test(image || '') ? image : '', url: /^https:\/\//.test(url || '') ? url : '', meta });

  // Reads for the social plugins: a title, a few numbers and recent posts.
  async function read(id, v) {
    if (id !== 'youtube' && id !== 'ytstudio') return readOne(id, v);
    const token = await googleToken(v);
    try { return await readOne(id, v, token); }
    catch (e) {
      // Google can drop a token before its hour is up: refresh once and try again.
      if (e.status !== 401 || !v.refreshToken) throw e;
      return readOne(id, v, await googleToken(v, true));
    }
  }
  async function readOne(id, v, token) {
    if (id === 'github') {
      const headers = { headers: { Authorization: `Bearer ${v.accessToken}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } };
      const me = await json('https://api.github.com/user', headers);
      const repos = await json('https://api.github.com/user/repos?visibility=public&affiliation=owner&sort=updated&per_page=8', headers);
      return { title: me.name || me.login || 'GitHub account', stats: [stat('Public repositories', me.public_repos), stat('Followers', me.followers), stat('Following', me.following)], items: (Array.isArray(repos) ? repos : []).map(r => item(r.full_name, '', r.html_url, [r.language, r.stargazers_count + ' stars', r.private ? 'Private' : 'Public'].filter(Boolean).join(' · '))) };
    }
    if (id === 'windsor') {
      const rows = (await json(`https://connectors.windsor.ai/all?api_key=${encodeURIComponent(v.apiKey)}&date_preset=last_30d&fields=datasource,account_name,spend,clicks,impressions`)).data || [];
      const total = { spend: 0, clicks: 0, impressions: 0 }, sources = new Map();
      for (const r of Array.isArray(rows) ? rows : []) {
        const name = [r.datasource, r.account_name].filter(Boolean).join(': ') || 'Data source';
        const s = sources.get(name) || { spend: 0, clicks: 0, impressions: 0 };
        for (const k of Object.keys(total)) { const n = Number(r[k]) || 0; s[k] += n; total[k] += n; }
        sources.set(name, s);
      }
      const n2 = n => Math.round(n * 100) / 100;
      return { title: 'Windsor.ai: last 30 days', stats: [stat('Spend', n2(total.spend)), stat('Clicks', total.clicks), stat('Impressions', total.impressions)],
        items: [...sources].sort((a, b) => b[1].spend - a[1].spend).slice(0, 20).map(([name, s]) => item(name, '', '', `Spend ${num(n2(s.spend))}, ${num(s.clicks)} clicks, ${num(s.impressions)} impressions`)) };
    }
    const yt = 'https://www.googleapis.com/youtube/v3/';
    if (id === 'youtube') {
      const h = { headers: { Authorization: `Bearer ${token}` } };
      const c = (await json(`${yt}channels?part=snippet,statistics,contentDetails&mine=true`, h)).items?.[0];
      if (!c) throw new Error('No YouTube channel was found for this Google account.');
      const list = await json(`${yt}playlistItems?part=snippet&maxResults=12&playlistId=${encodeURIComponent(c.contentDetails.relatedPlaylists.uploads)}`, h).catch(() => ({ items: [] }));
      const ids = (list.items || []).map(x => x.snippet.resourceId.videoId).join(',');
      const videos = ids ? (await json(`${yt}videos?part=snippet,statistics&id=${ids}`, h)).items || [] : [];
      return { title: c.snippet.title, stats: [stat('Subscribers', c.statistics.subscriberCount), stat('Views', c.statistics.viewCount), stat('Videos', c.statistics.videoCount)],
        items: videos.map(x => item(x.snippet.title, x.snippet.thumbnails?.medium?.url, 'https://www.youtube.com/watch?v=' + x.id, `${num(x.statistics.viewCount)} views, ${num(x.statistics.likeCount)} likes`)) };
    }
    if (id === 'ytstudio') {
      const h = { headers: { Authorization: `Bearer ${token}` } };
      const c = (await json(`${yt}channels?part=snippet&mine=true`, h)).items?.[0];
      const day = t => new Date(t).toISOString().slice(0, 10);
      const metrics = 'views,estimatedMinutesWatched,averageViewDuration,subscribersGained,likes,comments';
      const report = await json(`https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${day(Date.now() - 28 * 864e5)}&endDate=${day(Date.now())}&metrics=${metrics}`, h);
      const row = report.rows?.[0] || [];
      const names = ['Views', 'Minutes watched', 'Average view (seconds)', 'New subscribers', 'Likes', 'Comments'];
      return { title: `${c?.snippet?.title || 'Your channel'}: last 28 days`, stats: names.map((n, i) => stat(n, row[i])), items: [] };
    }
    if (id === 'instagram' || id === 'igstudio') {
      const base = igBase(v) + v.userId, h = { headers: { Authorization: `Bearer ${v.token}` } };
      const me = await json(`${base}?fields=username,followers_count,follows_count,media_count`, h);
      const media = (await json(`${base}/media?fields=caption,media_type,media_url,thumbnail_url,permalink,like_count,comments_count&limit=12`, h).catch(() => ({ data: [] }))).data || [];
      const posts = list => list.map(m => item(m.caption || m.media_type, m.thumbnail_url || (m.media_type === 'VIDEO' ? '' : m.media_url), m.permalink, `${num(m.like_count)} likes, ${num(m.comments_count)} comments`));
      if (id === 'instagram') return { title: '@' + me.username, stats: [stat('Followers', me.followers_count), stat('Following', me.follows_count), stat('Posts', me.media_count)], items: posts(media) };
      const since = Math.floor(Date.now() / 1000) - 28 * 86400, until = Math.floor(Date.now() / 1000);
      const insights = (await json(`${base}/insights?metric=reach,views,accounts_engaged,total_interactions&period=day&metric_type=total_value&since=${since}&until=${until}`, h)).data || [];
      const best = [...media].sort((a, b) => (b.like_count + b.comments_count || 0) - (a.like_count + a.comments_count || 0));
      return { title: `@${me.username}: last 28 days`, stats: insights.map(x => stat(x.title || x.name, x.total_value?.value)), items: posts(best) };
    }
    if (id === 'tiktok') {
      const h = { Authorization: `Bearer ${v.token}` };
      const me = (await json('https://open.tiktokapis.com/v2/user/info/?fields=display_name,follower_count,following_count,likes_count,video_count', { headers: h })).data?.user || {};
      const videos = (await json('https://open.tiktokapis.com/v2/video/list/?fields=title,video_description,cover_image_url,share_url,view_count,like_count', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ max_count: 12 }) }).catch(() => ({ data: {} }))).data?.videos || [];
      return { title: me.display_name || 'TikTok', stats: [stat('Followers', me.follower_count), stat('Likes', me.likes_count), stat('Videos', me.video_count)],
        items: videos.map(x => item(x.title || x.video_description, x.cover_image_url, x.share_url, `${num(x.view_count)} views, ${num(x.like_count)} likes`)) };
    }
    throw new Error('This plugin only sends.');
  }

  async function send(id, v, { to = '', subject = '', message = '', mediaUrl = '', mediaBase64 = '', mediaMime = '', mediaName = '', mediaType = 'text', tags = '', privacyStatus = 'private' }) {
    const def = byId(id);
    if (!def) throw new Error('Unknown plugin.');
    if (!message) throw new Error('Write a caption or message first.');
    const media = String(mediaUrl || '').trim();
    if (media) {
      let u; try { u = new URL(media); } catch (_) { throw new Error('Enter a valid public HTTPS media URL.'); }
      const host = u.hostname.toLowerCase();
      if (u.protocol !== 'https:' || u.username || u.password || host === 'localhost' || host.endsWith('.local') || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host)) throw new Error('Media must be hosted at a public HTTPS URL.');
    }
    const mediaKind = String(mediaType || 'text').toLowerCase();
    const tagList = [...new Set(String(tags || '').split(/[,#\s]+/).map(x => x.replace(/^#/, '').trim()).filter(x => /^[\p{L}\p{N}_-]{1,30}$/u.test(x)))].slice(0, 30);
    const description = (message.slice(0, 4700) + (tagList.length ? '\n\n' + tagList.map(x => '#' + x).join(' ') : '')).slice(0, 5000);
    let mediaBytes = null;
    if (mediaBase64) {
      if (typeof mediaBase64 !== 'string' || mediaBase64.length > 28 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(mediaBase64)) throw new Error('Choose a media file smaller than 20 MB.');
      mediaBytes = Buffer.from(mediaBase64, 'base64');
      if (!mediaBytes.length || mediaBytes.length > 20 * 1024 * 1024) throw new Error('Choose a media file smaller than 20 MB.');
    }
    const mime = String(mediaMime || 'video/mp4').split(';')[0].slice(0, 100);
    const fileName = String(mediaName || 'saarthi-upload.mp4').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100);
    let number = '';
    if (def.kind === 'email' && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) throw new Error('Enter a valid customer email address.');
    if (def.kind === 'phone') {
      number = String(to).replace(/[\s()-]/g, '');
      if (!/^\+\d{8,15}$/.test(number)) throw new Error('Enter the phone number with its country code, like +919812345678.');
    }
    const title = subject || 'Message';
    if (id === 'youtube') {
      if (!media && !mediaBytes) throw new Error('Choose a video file or add a public HTTPS video URL. YouTube Shorts are uploaded as videos; YouTube classifies eligible vertical videos as Shorts.');
      if (mediaKind === 'community') throw new Error('YouTube Community posts are not supported by the public YouTube Data API. Video and Shorts uploads are supported.');
      const accessToken = await googleToken(v);
      let bytes = mediaBytes;
      let uploadMime = mime;
      if (!bytes) {
        const file = await fetchImpl(media, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(120000) });
        if (!file.ok) throw new Error('Saarthi could not download the video from that URL.');
        bytes = Buffer.from(await file.arrayBuffer());
        uploadMime = String(file.headers?.get?.('content-type') || 'video/mp4').split(';')[0];
      }
      if (!bytes.length || bytes.length > 256 * 1024 * 1024) throw new Error('YouTube video must be between 1 byte and 256 MB for this uploader. Local file uploads are limited to 20 MB.');
      const metadata = { snippet: { title: title.slice(0, 100), description, tags: tagList }, status: { privacyStatus: ['public','unlisted','private'].includes(privacyStatus) ? privacyStatus : 'private' } };
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
      form.append('media', new Blob([bytes], { type: uploadMime }), fileName);
      const uploaded = await json('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status', { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, body: form });
      return uploaded;
    }
    if (id === 'instagram') {
      if (!media) throw new Error('Instagram needs a public HTTPS image or video URL that Meta can fetch. Upload your media to a public host first.');
      const base = igBase(v) + v.userId, h = { 'Content-Type': 'application/json', Authorization: `Bearer ${v.token}` };
      const video = ['video','reel','short'].includes(mediaKind);
      const payload = video ? { media_type: 'REELS', video_url: media, caption: description.slice(0, 2200), share_to_feed: true } : { image_url: media, caption: description.slice(0, 2200) };
      const made = await json(`${base}/media`, { method: 'POST', headers: h, body: JSON.stringify(payload) });
      if (!made.id) throw new Error('Instagram did not create a media container. Check the account permissions and media URL.');
      if (video) {
        let ready = false;
        for (let i = 0; i < 12; i++) {
          const status = await json(`${base}/${made.id}?fields=status_code`, { headers: h });
          if (status.status_code === 'FINISHED') { ready = true; break; }
          if (status.status_code === 'ERROR' || status.status_code === 'EXPIRED') throw new Error('Instagram could not process this Reel video.');
          await new Promise(resolve => setTimeout(resolve, 1500));
        }
        if (!ready) throw new Error('Instagram is still processing this Reel. Try again in a moment.');
      }
      return json(`${base}/media_publish`, { method: 'POST', headers: h, body: JSON.stringify({ creation_id: made.id }) });
    }
    if (id === 'tiktok') {
      if (!media && !mediaBytes) throw new Error('Choose a video file or add a public HTTPS video URL for TikTok.');
      if (!['video','reel','short'].includes(mediaKind)) throw new Error('TikTok publishing currently supports video posts.');
      const sourceInfo = mediaBytes ? { source: 'FILE_UPLOAD', video_size: mediaBytes.length, chunk_size: mediaBytes.length, total_chunk_count: 1 } : { source: 'PULL_FROM_URL', video_url: media };
      const privacyLevel = privacyStatus === 'public' ? 'PUBLIC_TO_EVERYONE' : privacyStatus === 'unlisted' ? 'MUTUAL_FOLLOW_FRIENDS' : 'SELF_ONLY';
      const creatorInfo = await json('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', { method: 'POST', headers: { Authorization: `Bearer ${v.token}`, 'Content-Type': 'application/json' }, body: '{}' }).catch(() => ({ data: {} }));
      const availablePrivacy = creatorInfo.data?.privacy_level_options || [];
      if (availablePrivacy.length && !availablePrivacy.includes(privacyLevel)) throw new Error('TikTok does not allow the selected privacy setting for this account.');
      if (!availablePrivacy.length && privacyLevel !== 'SELF_ONLY') throw new Error('TikTok did not return the allowed privacy settings. Choose Private or reconnect TikTok.');
      const started = await json('https://open.tiktokapis.com/v2/post/publish/video/init/', { method: 'POST', headers: { Authorization: `Bearer ${v.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ post_info: { title: description.slice(0, 150), privacy_level: privacyLevel, disable_comment: false, disable_duet: false, disable_stitch: false }, source_info: sourceInfo }) });
      if (mediaBytes) {
        const uploadUrl = started.data?.upload_url;
        if (!uploadUrl) throw new Error('TikTok did not provide a file upload URL. Check video.publish permission and app approval.');
        const uploaded = await fetchImpl(uploadUrl, { method: 'PUT', headers: { 'Content-Type': mime, 'Content-Length': String(mediaBytes.length), 'Content-Range': `bytes 0-${mediaBytes.length - 1}/${mediaBytes.length}` }, body: mediaBytes, redirect: 'error', signal: AbortSignal.timeout(120000) });
        if (!uploaded.ok) throw new Error('TikTok could not receive the video file (' + uploaded.status + ').');
      }
      return started;
    }
    if (id === 'facebook' && (media || mediaBytes)) {
      const h = { Authorization: `Bearer ${v.token}` };
      if (['video','reel','short'].includes(mediaKind)) {
        if (mediaBytes) { const form = new FormData();form.append('source',new Blob([mediaBytes],{type:mime}),fileName);form.append('title',title.slice(0,100));form.append('description',description);return json(`https://graph.facebook.com/v23.0/${v.pageId}/videos`,{method:'POST',headers:h,body:form}); }
        return json(`https://graph.facebook.com/v23.0/${v.pageId}/videos`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ file_url: media, title: title.slice(0, 100), description }) });
      }
      if (mediaBytes) { const form = new FormData();form.append('source',new Blob([mediaBytes],{type:mime}),fileName);form.append('caption',description);return json(`https://graph.facebook.com/v23.0/${v.pageId}/photos`,{method:'POST',headers:h,body:form}); }
      return json(`https://graph.facebook.com/v23.0/${v.pageId}/photos`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ url: media, caption: description }) });
    }
    if (def.kind === 'social' || def.kind === 'data') throw new Error('This social provider does not support publishing through its current connection.');
    if (id === 'facebook') return post(`https://graph.facebook.com/v23.0/${v.pageId}/feed`, { message: description }, { Authorization: `Bearer ${v.token}` });
    if (id === 'brevo') return post('https://api.brevo.com/v3/smtp/email', { sender: { email: v.from }, to: [{ email: to }], subject: title, textContent: message }, { 'api-key': v.apiKey });
    if (id === 'resend') return post('https://api.resend.com/emails', { from: v.from, to: [to], subject: title, text: message }, { Authorization: `Bearer ${v.apiKey}` });
    if (id === 'whatsapp') return post(`https://graph.facebook.com/v23.0/${v.numberId}/messages`, { messaging_product: 'whatsapp', to: number.slice(1), type: 'text', text: { body: message.slice(0, 4000) } }, { Authorization: `Bearer ${v.token}` });
    if (id === 'twilio') return call(`https://api.twilio.com/2010-04-01/Accounts/${v.sid}/Messages.json`, { method: 'POST', headers: { ...twilioAuth(v), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ To: number, From: v.from, Body: message.slice(0, 1500) }).toString() });
    if (id === 'telegram') return post(`https://api.telegram.org/bot${v.token}/sendMessage`, { chat_id: v.chatId, text: message.slice(0, 4000) });
    if (id === 'slack') return post(v.url, { text: message.slice(0, 4000) });
    if (id === 'discord') return post(v.url, { content: message.slice(0, 2000), allowed_mentions: { parse: [] } });
    if (id === 'sendgrid') return post('https://api.sendgrid.com/v3/mail/send', { personalizations: [{ to: [{ email: to }] }], from: { email: v.from }, subject: title, content: [{ type: 'text/plain', value: message }] }, { Authorization: `Bearer ${v.apiKey}` });
    if (id === 'mailgun') return call(`https://api.mailgun.net/v3/${v.domain}/messages`, { method: 'POST', headers: { ...mailgunAuth(v), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ from: v.from, to, subject: title, text: message }).toString() });
    if (id === 'facebook') return post(`https://graph.facebook.com/v23.0/${v.pageId}/feed`, { message: description }, { Authorization: `Bearer ${v.token}` });
    if (id === 'teams') return post(v.url, { type: 'message', text: message.slice(0, 4000), attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { type: 'AdaptiveCard', version: '1.4', body: [{ type: 'TextBlock', text: message.slice(0, 4000), wrap: true }] } }] });
    if (id === 'googlechat') return post(v.url, { text: message.slice(0, 4000) });
    // Apps Script answers a successful POST with a redirect, which is not followed.
    if (id === 'sheets') return call(v.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ time: new Date().toISOString(), title, message }) }, true);
    if (id === 'notion') return call(`https://api.notion.com/v1/blocks/${v.pageId}/children`, { method: 'PATCH', headers: notionHeaders(v), body: JSON.stringify({ children: [{ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: message.slice(0, 2000) } }] } }] }) });
    if (id === 'zapier' || id === 'make') return post(v.url, { title, message, source: 'Saarthi AI' });
    if (id === 'ntfy') return post('https://ntfy.sh/', { topic: v.topic, title, message: message.slice(0, 4000) });
    throw new Error('Unknown plugin.');
  }

  // Proves the keys work before they are saved.
  async function verify(id, v) {
    if (['developer', 'social', 'data'].includes(byId(id).kind)) return read(id, v);
    // Facebook posts are public and Notion pages are shared, so these two are only read, not written.
    if (id === 'facebook') return call(`https://graph.facebook.com/v23.0/${v.pageId}?fields=name`, { headers: { Authorization: `Bearer ${v.token}` } });
    if (id === 'notion') return call(`https://api.notion.com/v1/blocks/${v.pageId}`, { headers: notionHeaders(v) });
    if (id === 'sendgrid') return call('https://api.sendgrid.com/v3/scopes', { headers: { Authorization: `Bearer ${v.apiKey}` } });
    if (id === 'mailgun') return call(`https://api.mailgun.net/v3/domains/${v.domain}`, { headers: mailgunAuth(v) });
    if (byId(id).kind === 'post') return send(id, v, { message: 'Saarthi AI is connected.' });
    if (id === 'brevo') return call('https://api.brevo.com/v3/account', { headers: { 'api-key': v.apiKey } });
    if (id === 'resend') return send(id, v, { to: v.from, subject: 'Saarthi AI is connected', message: 'This test confirms your Resend plugin works.' });
    if (id === 'whatsapp') return call(`https://graph.facebook.com/v23.0/${v.numberId}`, { headers: { Authorization: `Bearer ${v.token}` } });
    if (id === 'twilio') return call(`https://api.twilio.com/2010-04-01/Accounts/${v.sid}.json`, { headers: twilioAuth(v) });
  }

  const catalog = saved => DEFS.map(d => ({ id: d.id, name: d.name, author: d.author || 'Saarthi AI', kind: d.kind, about: d.about, link: d.link, site: SITES[d.id], oauth: Boolean(d.oauth), oauthProvider: d.id === 'github' ? 'github' : (d.id === 'ytstudio' || d.id === 'youtube') ? 'google' : '', sends: d.kind !== 'developer' && d.kind !== 'data' && (d.kind !== 'social' || ['youtube','instagram','tiktok'].includes(d.id)), reads: ['social', 'developer', 'data'].includes(d.kind), connected: Boolean((saved || {})[d.id]),
    fields: d.fields.map(([name, label, hidden]) => ({ name, label, hidden })) }));

  return { enabled, seal, open, check, verify, send, read, catalog };
}

module.exports = { createPlugins, DEFS };
