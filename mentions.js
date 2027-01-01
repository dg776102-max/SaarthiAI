'use strict';
/* "@" mentions: plugins, connectors, skills and the person's devices. A mention changes what the model is told. */
const SKILLS = [
  { id: 'video-editor', name: 'Video editor', about: 'Edit your videos and photos', prompt: 'The user can edit videos in the Video editor (sidebar): upload clips or photos and say what to do. Point them there.' },
  { id: 'code-review', name: 'Code review', about: 'Find bugs and risks in code', prompt: 'Review the code. List real bugs first with the line and a fix, then risks, then style. Say so if you find nothing.' },
  { id: 'debug', name: 'Debug', about: 'Find the cause before fixing', prompt: 'Debug step by step: restate the failure, find the root cause from the evidence, then give the smallest fix and how to check it. Ask for the missing error text only if you cannot proceed.' },
  { id: 'website', name: 'Website builder', about: 'A complete one-file website', prompt: 'Build one complete, responsive HTML file with its CSS and JavaScript inside, real section content, and working buttons.' },
  { id: 'study', name: 'Study helper', about: 'Teach, then quiz me', prompt: 'Teach the topic simply with one example, then ask three short questions and wait for the answers.' },
  { id: 'simple', name: 'Explain simply', about: 'Plain words, no jargon', prompt: 'Explain in plain words a 12 year old follows, with one everyday example.' },
  { id: 'email', name: 'Email writer', about: 'Short, clear emails', prompt: 'Write the email with a subject line. Short, polite and direct.' },
  { id: 'youtube-script', name: 'YouTube script', about: 'Hook, sections, ending', prompt: 'Write a video script: a hook in the first two sentences, clear sections with what to show, and a short ending. Give three title options.' },
  { id: 'hinglish', name: 'Hinglish', about: 'Reply in Hinglish', prompt: 'Reply in friendly Hinglish (Hindi written in English letters).' },
  { id: 'resume', name: 'Resume', about: 'Tighten a resume or profile', prompt: 'Write resume content with action verbs and measurable results. Never invent facts; mark gaps in [brackets].' }
];
const GROUPS = ['plugins', 'skills', 'connectors', 'devices'];
const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

// Everything that can be mentioned: {id, name, type, about, connected}.
function catalog({ plugins = [], custom = [], devices = [] } = {}) {
  return [
    ...plugins.map(p => ({ id: p.id, name: p.name, type: 'plugin', about: p.about, connected: Boolean(p.connected) })),
    ...custom.map(c => ({ id: c.id, name: c.name, type: 'connector', about: c.description || 'Your connector', connected: true })),
    ...devices.map(d => ({ id: slug(d.name) || d.id, name: d.name, type: 'device', about: d.online ? 'Your device, online' : 'Your device, offline', connected: d.online })),
    ...SKILLS.map(s => ({ id: s.id, name: s.name, type: 'skill', about: s.about, connected: true }))
  ];
}

const parse = text => [...new Set((String(text || '').match(/(?<![\w.@])@[a-z0-9][a-z0-9-]*/gi) || []).map(m => m.slice(1).toLowerCase()))].slice(0, 6);

function note(text, items) {
  const lines = [];
  for (const id of parse(text)) {
    if (GROUPS.includes(id)) {
      const type = id.slice(0, -1);
      const mine = items.filter(x => x.type === type);
      lines.push(`@${id}: the ${id} are: ` + (mine.map(x => `@${x.id} (${x.name}${x.type !== 'skill' && !x.connected ? ', not connected' : ''})`).join(', ') || 'none yet'));
      continue;
    }
    const item = items.find(x => x.id === id);
    if (!item) continue;
    if (item.type === 'skill') lines.push(`Skill @${id} is on for this message. ${SKILLS.find(s => s.id === id).prompt}`);
    else if (item.type === 'device') lines.push(`@${id} is the user's own device "${item.name}" (${item.connected ? 'online' : 'offline'}). It is used through the terminal with "device" commands.`);
    else lines.push(`@${id} is the ${item.type} "${item.name}" (${item.about}). ` + (item.connected ? 'It is connected.' : 'It is NOT connected: tell the user to connect it in the Plugins tab, and do not pretend to use it.'));
  }
  return lines.length ? '\n\nThe user mentioned:\n' + lines.join('\n') : '';
}

module.exports = { SKILLS, catalog, parse, note, slug };
