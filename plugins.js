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
    fields: [['topic', 'Your secret topic name (12+ characters)', true, /^[A-Za-z0-9_-]{12,64}$/]] }
];
const byId = id => DEFS.find(d => d.id === id);

function createPlugins({ secret, fetchImpl = (...a) => fetch(...a) }) {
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

  async function send(id, v, { to = '', subject = '', message = '' }) {
    const def = byId(id);
    if (!def) throw new Error('Unknown plugin.');
    if (!message) throw new Error('Write a message first.');
    let number = '';
    if (def.kind === 'email' && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) throw new Error('Enter a valid customer email address.');
    if (def.kind === 'phone') {
      number = String(to).replace(/[\s()-]/g, '');
      if (!/^\+\d{8,15}$/.test(number)) throw new Error('Enter the phone number with its country code, like +919812345678.');
    }
    const title = subject || 'Message';
    if (id === 'brevo') return post('https://api.brevo.com/v3/smtp/email', { sender: { email: v.from }, to: [{ email: to }], subject: title, textContent: message }, { 'api-key': v.apiKey });
    if (id === 'resend') return post('https://api.resend.com/emails', { from: v.from, to: [to], subject: title, text: message }, { Authorization: `Bearer ${v.apiKey}` });
    if (id === 'whatsapp') return post(`https://graph.facebook.com/v23.0/${v.numberId}/messages`, { messaging_product: 'whatsapp', to: number.slice(1), type: 'text', text: { body: message.slice(0, 4000) } }, { Authorization: `Bearer ${v.token}` });
    if (id === 'twilio') return call(`https://api.twilio.com/2010-04-01/Accounts/${v.sid}/Messages.json`, { method: 'POST', headers: { ...twilioAuth(v), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ To: number, From: v.from, Body: message.slice(0, 1500) }).toString() });
    if (id === 'telegram') return post(`https://api.telegram.org/bot${v.token}/sendMessage`, { chat_id: v.chatId, text: message.slice(0, 4000) });
    if (id === 'slack') return post(v.url, { text: message.slice(0, 4000) });
    if (id === 'discord') return post(v.url, { content: message.slice(0, 2000), allowed_mentions: { parse: [] } });
    if (id === 'sendgrid') return post('https://api.sendgrid.com/v3/mail/send', { personalizations: [{ to: [{ email: to }] }], from: { email: v.from }, subject: title, content: [{ type: 'text/plain', value: message }] }, { Authorization: `Bearer ${v.apiKey}` });
    if (id === 'mailgun') return call(`https://api.mailgun.net/v3/${v.domain}/messages`, { method: 'POST', headers: { ...mailgunAuth(v), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ from: v.from, to, subject: title, text: message }).toString() });
    if (id === 'facebook') return post(`https://graph.facebook.com/v23.0/${v.pageId}/feed`, { message }, { Authorization: `Bearer ${v.token}` });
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

  const catalog = saved => DEFS.map(d => ({ id: d.id, name: d.name, kind: d.kind, about: d.about, link: d.link, connected: Boolean((saved || {})[d.id]),
    fields: d.fields.map(([name, label, hidden]) => ({ name, label, hidden })) }));

  return { enabled, seal, open, check, verify, send, catalog };
}

module.exports = { createPlugins, DEFS };
