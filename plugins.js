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
    fields: [['url', 'Channel webhook URL', true, /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,200}$/]] }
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

  async function call(url, options) {
    let r;
    try { r = await fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) }); }
    catch (_) { throw new Error('Could not reach the service. Try again.'); }
    if (!r.ok) throw new Error(`The service refused this (${r.status}). Check the details you entered.`);
  }
  const post = (url, body, headers = {}) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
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
    throw new Error('Unknown plugin.');
  }

  // Proves the keys work before they are saved.
  async function verify(id, v) {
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
